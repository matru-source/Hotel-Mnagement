import { ConflictException } from '@nestjs/common';
import { BookingPaymentStatus, BookingStatus, Prisma } from '@prisma/client';

export class StaleBookingRoomLockError extends Error {
  constructor(message = 'Booking room state changed concurrently; retry required') {
    super(message);
    this.name = 'StaleBookingRoomLockError';
  }
}

export function isRetryableLockConflictError(err: unknown): boolean {
  if (err instanceof StaleBookingRoomLockError) {
    return true;
  }
  if (!err || typeof err !== 'object') {
    return false;
  }
  const maybePrisma = err as { code?: string; meta?: { code?: string } };
  const pgCode = maybePrisma.meta?.code || maybePrisma.code;
  return pgCode === '40P01' || pgCode === '40001' || pgCode === 'P2034';
}

export function isPostgresExclusionViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const maybePrisma = err as { code?: string; meta?: { code?: string }; message?: string };
  const pgCode = maybePrisma.meta?.code || maybePrisma.code;
  return (
    pgCode === '23P01' ||
    (typeof maybePrisma.message === 'string' &&
      maybePrisma.message.includes('bookings_no_room_overlap_excl'))
  );
}

export function isUniqueConstraintViolation(err: unknown, constraintHint?: string): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const maybePrisma = err as {
    code?: string;
    meta?: { code?: string; target?: string | string[] };
    message?: string;
  };
  const code = maybePrisma.meta?.code || maybePrisma.code;
  if (code !== 'P2002' && code !== '23505') {
    return false;
  }
  if (!constraintHint) {
    return true;
  }
  const target = Array.isArray(maybePrisma.meta?.target)
    ? maybePrisma.meta?.target.join(',')
    : String(maybePrisma.meta?.target || '');
  return (
    target.includes(constraintHint) ||
    (typeof maybePrisma.message === 'string' && maybePrisma.message.includes(constraintHint))
  );
}

/**
 * Retries a transaction callback when concurrent room-assignment changes or
 * PostgreSQL deadlock/serialization codes occur, throwing 409 Conflict after 3 attempts.
 */
export async function runWithLockRetry<T>(
  fn: (attempt: number) => Promise<T>,
  maxAttempts = 3,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      if (!isRetryableLockConflictError(err)) {
        throw err;
      }
      if (attempt >= maxAttempts) {
        throw new ConflictException(
          'Reservation was modified concurrently across lock attempts; please retry',
        );
      }
      // Small jittered backoff before retrying
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 15 + attempt * 15);
        timer.unref?.();
      });
    }
  }
  throw lastError;
}

export interface LockedRoomMeta {
  id: string;
  room_type_id: string;
  room_number: string;
  occupancy_status: string;
  cleaning_status: string;
  is_active: boolean;
}

export interface LockedBookingGroupMeta {
  id: string;
  organization_id: string;
  property_id: string;
  group_reference: string;
  guest_id: string;
  room_count: number;
  total_amount: Prisma.Decimal;
  currency: string;
}

export interface LockedBookingMeta {
  id: string;
  status: BookingStatus;
  room_id: string;
  guest_id: string;
  booking_number: string;
  booking_source: string;
  booking_group_id: string | null;
  check_in_date: Date;
  check_out_date: Date;
  payment_expires_at: Date | null;
  nightly_rate: Prisma.Decimal;
}

export interface LockedPaymentAttemptMeta {
  id: string;
  booking_group_id: string;
  idempotency_key: string;
  provider: string;
  provider_order_id: string | null;
  provider_payment_id: string | null;
  method: string;
  amount: Prisma.Decimal;
  currency: string;
  captured_amount: Prisma.Decimal | null;
  captured_currency: string | null;
  refunded_amount: Prisma.Decimal;
  status: BookingPaymentStatus;
  verified_at: Date | null;
  refunded_at: Date | null;
}

export async function lockRoomsAsc(
  tx: Prisma.TransactionClient,
  organizationId: string,
  propertyId: string,
  roomIds: string[],
): Promise<LockedRoomMeta[]> {
  const uniqueSorted = Array.from(new Set(roomIds)).sort();
  const locked: LockedRoomMeta[] = [];
  for (const roomId of uniqueSorted) {
    const rows = await tx.$queryRaw<LockedRoomMeta[]>`
      SELECT id, room_type_id, room_number, occupancy_status, cleaning_status, is_active
      FROM rooms
      WHERE id = ${roomId}::uuid
        AND organization_id = ${organizationId}::uuid
        AND property_id = ${propertyId}::uuid
      FOR UPDATE
    `;
    if (rows[0]) {
      locked.push(rows[0]);
    }
  }
  return locked;
}

export async function lockBookingGroupRow(
  tx: Prisma.TransactionClient,
  organizationId: string,
  propertyId: string,
  groupId: string,
): Promise<LockedBookingGroupMeta | null> {
  const rows = await tx.$queryRaw<LockedBookingGroupMeta[]>`
    SELECT id, organization_id, property_id, group_reference, guest_id, room_count, total_amount, currency
    FROM booking_groups
    WHERE id = ${groupId}::uuid
      AND organization_id = ${organizationId}::uuid
      AND property_id = ${propertyId}::uuid
    FOR UPDATE
  `;
  return rows[0] ?? null;
}

export async function lockBookingsByIdsAsc(
  tx: Prisma.TransactionClient,
  organizationId: string,
  propertyId: string,
  bookingIds: string[],
): Promise<LockedBookingMeta[]> {
  const uniqueSorted = Array.from(new Set(bookingIds)).sort();
  const locked: LockedBookingMeta[] = [];
  for (const bookingId of uniqueSorted) {
    const rows = await tx.$queryRaw<LockedBookingMeta[]>`
      SELECT id, status, room_id, guest_id, booking_number, booking_source, booking_group_id,
             check_in_date, check_out_date, payment_expires_at, nightly_rate
      FROM bookings
      WHERE id = ${bookingId}::uuid
        AND organization_id = ${organizationId}::uuid
        AND property_id = ${propertyId}::uuid
      FOR UPDATE
    `;
    if (rows[0]) {
      locked.push(rows[0]);
    }
  }
  return locked;
}

export async function lockBookingsForGroupAsc(
  tx: Prisma.TransactionClient,
  organizationId: string,
  propertyId: string,
  groupId: string,
): Promise<LockedBookingMeta[]> {
  return tx.$queryRaw<LockedBookingMeta[]>`
    SELECT id, status, room_id, guest_id, booking_number, booking_source, booking_group_id,
           check_in_date, check_out_date, payment_expires_at, nightly_rate
    FROM bookings
    WHERE booking_group_id = ${groupId}::uuid
      AND organization_id = ${organizationId}::uuid
      AND property_id = ${propertyId}::uuid
    ORDER BY id ASC
    FOR UPDATE
  `;
}

export async function lockAttemptsForGroupAsc(
  tx: Prisma.TransactionClient,
  organizationId: string,
  propertyId: string,
  groupId: string,
): Promise<LockedPaymentAttemptMeta[]> {
  return tx.$queryRaw<LockedPaymentAttemptMeta[]>`
    SELECT id, booking_group_id, idempotency_key, provider, provider_order_id, provider_payment_id,
           method, amount, currency, captured_amount, captured_currency, refunded_amount, status,
           verified_at, refunded_at
    FROM booking_payment_attempts
    WHERE booking_group_id = ${groupId}::uuid
      AND organization_id = ${organizationId}::uuid
      AND property_id = ${propertyId}::uuid
    ORDER BY id ASC
    FOR UPDATE
  `;
}
