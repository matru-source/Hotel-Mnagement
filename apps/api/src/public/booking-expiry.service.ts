import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  BookingPaymentEventType,
  BookingPaymentStatus,
  BookingStatus,
  Prisma,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import {
  lockAttemptsForGroupAsc,
  lockBookingGroupRow,
  lockBookingsForGroupAsc,
  lockRoomsAsc,
  runWithLockRetry,
  StaleBookingRoomLockError,
} from '../common/utils/booking-locks.util';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

@Injectable()
export class BookingExpiryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BookingExpiryService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly realtimeGateway: RealtimeGateway,
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test' && process.env.SKIP_DB_CONNECT === 'true') {
      return;
    }

    // Background 60s expiry sweep so abandoned holds release inventory even without searches
    this.timer = setInterval(() => {
      void this.sweepOverdueHoldsSafe();
    }, 60_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async sweepOverdueHoldsSafe(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.expireOverdueHolds();
    } catch (err) {
      this.logger.warn(
        `Background booking hold expiry sweep skipped: ${err instanceof Error ? err.message : 'unknown error'}`,
      );
    } finally {
      this.running = false;
    }
  }

  /**
   * Expires all overdue PENDING_PAYMENT BookingGroups atomically (1 transaction per group)
   * using the global lock hierarchy: rooms -> booking_groups -> bookings -> booking_payment_attempts.
   */
  async expireOverdueHolds(filters?: {
    organizationId?: string;
    propertyId?: string;
    roomIds?: string[];
  }): Promise<number> {
    const now = new Date();
    const overdueBookings = await this.prisma.booking.findMany({
      where: {
        status: BookingStatus.PENDING_PAYMENT,
        paymentExpiresAt: { lte: now },
        bookingGroupId: { not: null },
        ...(filters?.organizationId ? { organizationId: filters.organizationId } : {}),
        ...(filters?.propertyId ? { propertyId: filters.propertyId } : {}),
        ...(filters?.roomIds && filters.roomIds.length > 0
          ? { roomId: { in: filters.roomIds } }
          : {}),
      },
      select: {
        organizationId: true,
        propertyId: true,
        bookingGroupId: true,
      },
      distinct: ['bookingGroupId'],
    });

    let expiredGroupCount = 0;
    for (const entry of overdueBookings) {
      if (!entry.bookingGroupId) continue;
      const didExpire = await this.expireSingleBookingGroup(
        entry.organizationId,
        entry.propertyId,
        entry.bookingGroupId,
      );
      if (didExpire) {
        expiredGroupCount += 1;
      }
    }

    return expiredGroupCount;
  }

  async expireSingleBookingGroup(
    organizationId: string,
    propertyId: string,
    bookingGroupId: string,
  ): Promise<boolean> {
    const expired = await runWithLockRetry(async () => {
      const preChildren = await this.prisma.booking.findMany({
        where: {
          bookingGroupId,
          organizationId,
          propertyId,
        },
        select: { id: true, roomId: true },
        orderBy: { id: 'asc' },
      });

      if (preChildren.length === 0) {
        return false;
      }

      const preRoomIds = Array.from(new Set(preChildren.map((b) => b.roomId))).sort();

      return this.prisma.$transaction(async (tx) => {
        await lockRoomsAsc(tx, organizationId, propertyId, preRoomIds);
        const group = await lockBookingGroupRow(tx, organizationId, propertyId, bookingGroupId);
        if (!group) {
          return false;
        }

        const lockedBookings = await lockBookingsForGroupAsc(
          tx,
          organizationId,
          propertyId,
          bookingGroupId,
        );
        const lockedRoomIds = Array.from(new Set(lockedBookings.map((b) => b.room_id))).sort();

        if (
          lockedRoomIds.length !== preRoomIds.length ||
          lockedRoomIds.some((id, idx) => id !== preRoomIds[idx])
        ) {
          throw new StaleBookingRoomLockError();
        }

        const lockedAttempts = await lockAttemptsForGroupAsc(
          tx,
          organizationId,
          propertyId,
          bookingGroupId,
        );

        const now = new Date();
        const hasVerifiedOrRefundAttempt = lockedAttempts.some(
          (a) =>
            a.status === BookingPaymentStatus.VERIFIED ||
            a.status === BookingPaymentStatus.REFUND_REQUIRED ||
            a.status === BookingPaymentStatus.REFUNDED,
        );
        if (hasVerifiedOrRefundAttempt) {
          return false;
        }

        const allPendingOverdue =
          lockedBookings.length === group.room_count &&
          lockedBookings.every(
            (b) =>
              b.status === BookingStatus.PENDING_PAYMENT &&
              b.payment_expires_at !== null &&
              b.payment_expires_at <= now,
          );

        if (!allPendingOverdue) {
          return false;
        }

        const updatedBookings = await tx.booking.updateMany({
          where: {
            bookingGroupId,
            organizationId,
            propertyId,
            status: BookingStatus.PENDING_PAYMENT,
          },
          data: {
            status: BookingStatus.CANCELLED,
            paymentExpiresAt: null,
            cancellationReason: 'Online payment hold expired',
          },
        });

        if (updatedBookings.count !== group.room_count) {
          throw new Error(
            `Atomic group expiry aborted: expected ${group.room_count} bookings, updated ${updatedBookings.count}`,
          );
        }

        const expirableAttemptIds = lockedAttempts
          .filter(
            (a) =>
              a.status === BookingPaymentStatus.PENDING ||
              a.status === BookingPaymentStatus.ORDER_CREATION_UNCERTAIN,
          )
          .map((a) => a.id);

        if (expirableAttemptIds.length > 0) {
          await tx.bookingPaymentAttempt.updateMany({
            where: {
              id: { in: expirableAttemptIds },
              bookingGroupId,
              organizationId,
              propertyId,
              status: {
                in: [BookingPaymentStatus.PENDING, BookingPaymentStatus.ORDER_CREATION_UNCERTAIN],
              },
            },
            data: {
              status: BookingPaymentStatus.EXPIRED,
            },
          });
        }

        await tx.bookingPaymentEvent.create({
          data: {
            organizationId,
            propertyId,
            bookingGroupId,
            attemptId: expirableAttemptIds[0] ?? null,
            eventType: BookingPaymentEventType.HOLD_EXPIRED,
            amount: new Prisma.Decimal(group.total_amount),
            currency: group.currency,
            payloadSummary: {
              groupReference: group.group_reference,
              expiredRoomsCount: updatedBookings.count,
              expiredAttemptCount: expirableAttemptIds.length,
            },
          },
        });

        await this.auditService.log(
          {
            organizationId,
            propertyId,
            actorUserId: null,
            action: 'ONLINE_BOOKING_HOLD_EXPIRED',
            entityType: 'BookingGroup',
            entityId: bookingGroupId,
            metadata: {
              groupReference: group.group_reference,
              expiredRoomCount: updatedBookings.count,
              expiredAttemptCount: expirableAttemptIds.length,
            },
          },
          tx,
        );

        return true;
      });
    });

    if (expired) {
      this.realtimeGateway.emitToProperty(propertyId, 'booking:updated', {
        bookingGroupId,
        status: BookingStatus.CANCELLED,
      });
    }

    return expired;
  }
}
