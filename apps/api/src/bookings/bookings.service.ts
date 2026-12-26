import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { JwtUserPayload, SYSTEM_ROLE_CODES } from '@hrms/shared';
import {
  BookingPaymentEventType,
  BookingPaymentStatus,
  BookingSource,
  BookingStatus,
  FolioChargeSource,
  FolioStatus,
  Prisma,
  PropertyType,
  RoomCleaningStatus,
  RoomOccupancyStatus,
} from '@prisma/client';
import { randomBytes } from 'crypto';
import { AuditService } from '../audit/audit.service';
import {
  isPostgresExclusionViolation,
  lockAttemptsForGroupAsc,
  lockBookingGroupRow,
  lockBookingsForGroupAsc,
  lockRoomsAsc,
  runWithLockRetry,
  StaleBookingRoomLockError,
} from '../common/utils/booking-locks.util';
import { calculateFolioLedger } from '../common/utils/folio-ledger.util';
import {
  buildRoomNightChargeReference,
  calculateStayNightsFromDates,
} from '../common/utils/room-night.util';
import { PrismaService } from '../prisma/prisma.service';
import { BookingExpiryService } from '../public/booking-expiry.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import {
  CancelBookingDto,
  CheckAvailabilityDto,
  CheckOutBookingDto,
  CreateBookingDto,
  PostRoomNightChargeDto,
  UpdateBookingDto,
} from './dto/booking.dto';

interface LockedRoomRow {
  id: string;
  room_type_id: string;
  room_number: string;
  occupancy_status: RoomOccupancyStatus;
  cleaning_status: RoomCleaningStatus;
  is_active: boolean;
}

interface LockedBookingRow {
  id: string;
  status: BookingStatus;
  room_id: string;
  guest_id: string;
  booking_number: string;
  booking_source?: BookingSource;
  booking_group_id?: string | null;
  check_in_date: Date;
  check_out_date: Date;
  nightly_rate: Prisma.Decimal;
}

interface LockedFolioRow {
  id: string;
  status: FolioStatus;
}

function toUtcDateOnly(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function generateReferenceCode(prefix: string, dateStr: string): string {
  const compactDate = dateStr.replace(/-/g, '');
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${compactDate}-${suffix}`;
}

@Injectable()
export class BookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly realtimeGateway: RealtimeGateway,
    @Optional() private readonly bookingExpiryService?: BookingExpiryService,
  ) {}

  async checkAvailability(
    organizationId: string,
    propertyId: string,
    query: CheckAvailabilityDto,
  ) {
    const stay = calculateStayNightsFromDates(query.checkInDate, query.checkOutDate);
    const checkIn = toUtcDateOnly(stay.checkInDate);
    const checkOut = toUtcDateOnly(stay.checkOutDate);

    const property = await this.prisma.property.findFirst({
      where: { id: propertyId, organizationId },
      select: { id: true, type: true, currency: true, timezone: true, isActive: true },
    });
    if (!property) {
      throw new NotFoundException('Property not found');
    }
    if (!property.isActive || property.type === PropertyType.RESTAURANT) {
      throw new BadRequestException('Property is not active for hotel room bookings');
    }

    await this.bookingExpiryService?.expireOverdueHolds({ organizationId, propertyId });

    const rooms = await this.prisma.room.findMany({
      where: {
        organizationId,
        propertyId,
        isActive: true,
        occupancyStatus: { not: RoomOccupancyStatus.OUT_OF_SERVICE },
        ...(query.roomTypeId ? { roomTypeId: query.roomTypeId } : {}),
        roomType: { isActive: true },
        bookings: {
          none: {
            status: {
              in: [
                BookingStatus.RESERVED,
                BookingStatus.CHECKED_IN,
                BookingStatus.PENDING_PAYMENT,
              ],
            },
            checkInDate: { lt: checkOut },
            checkOutDate: { gt: checkIn },
            ...(query.excludeBookingId ? { id: { not: query.excludeBookingId } } : {}),
          },
        },
      },
      orderBy: [{ floor: 'asc' }, { roomNumber: 'asc' }],
      include: {
        roomType: {
          select: {
            id: true,
            code: true,
            name: true,
            baseRate: true,
            maxOccupancy: true,
          },
        },
      },
    });

    return {
      checkInDate: stay.checkInDate,
      checkOutDate: stay.checkOutDate,
      nights: stay.nights,
      nightDates: stay.nightDates,
      currency: property.currency,
      timezone: property.timezone,
      availableRooms: rooms,
    };
  }

  async listBookings(
    organizationId: string,
    propertyId: string,
    filters: { status?: BookingStatus; search?: string } = {},
  ) {
    const search = filters.search?.trim();
    const bookings = await this.prisma.booking.findMany({
      where: {
        organizationId,
        propertyId,
        ...(filters.status ? { status: filters.status } : {}),
        ...(search
          ? {
              OR: [
                { bookingNumber: { contains: search, mode: 'insensitive' } },
                { room: { roomNumber: { contains: search, mode: 'insensitive' } } },
                { guest: { firstName: { contains: search, mode: 'insensitive' } } },
                { guest: { lastName: { contains: search, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      orderBy: [{ checkInDate: 'asc' }, { createdAt: 'desc' }],
      include: {
        guest: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            phone: true,
            email: true,
          },
        },
        room: {
          select: {
            id: true,
            roomNumber: true,
            floor: true,
            occupancyStatus: true,
            cleaningStatus: true,
          },
        },
        roomType: {
          select: {
            id: true,
            code: true,
            name: true,
            baseRate: true,
            maxOccupancy: true,
          },
        },
        bookingGroup: {
          select: {
            id: true,
            groupReference: true,
            roomCount: true,
            totalAmount: true,
            currency: true,
            paymentAttempts: {
              orderBy: { createdAt: 'desc' },
              take: 3,
              select: {
                id: true,
                status: true,
                amount: true,
                capturedAmount: true,
                capturedCurrency: true,
                refundedAmount: true,
                verifiedAt: true,
              },
            },
          },
        },
        folio: {
          select: {
            id: true,
            folioNumber: true,
            status: true,
            currency: true,
            balanceSnapshot: true,
          },
        },
      },
    });

    return bookings.map((b) => this.serializeBooking(b));
  }

  async getBooking(organizationId: string, propertyId: string, bookingId: string) {
    const booking = await this.prisma.booking.findFirst({
      where: { id: bookingId, organizationId, propertyId },
      include: {
        guest: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            phone: true,
            email: true,
          },
        },
        room: {
          select: {
            id: true,
            roomNumber: true,
            floor: true,
            occupancyStatus: true,
            cleaningStatus: true,
          },
        },
        roomType: {
          select: {
            id: true,
            code: true,
            name: true,
            baseRate: true,
            maxOccupancy: true,
          },
        },
        bookingGroup: {
          select: {
            id: true,
            groupReference: true,
            roomCount: true,
            totalAmount: true,
            currency: true,
            paymentAttempts: {
              orderBy: { createdAt: 'desc' },
              select: {
                id: true,
                status: true,
                provider: true,
                amount: true,
                capturedAmount: true,
                capturedCurrency: true,
                refundedAmount: true,
                verifiedAt: true,
                refundReason: true,
              },
            },
          },
        },
        folio: {
          include: {
            lineItems: { orderBy: { postedAt: 'asc' } },
            payments: { orderBy: { paidAt: 'asc' } },
          },
        },
      },
    });

    if (!booking) {
      throw new NotFoundException('Booking not found');
    }

    const ledger = booking.folio
      ? calculateFolioLedger(booking.folio.lineItems, booking.folio.payments)
      : null;

    return {
      ...this.serializeBooking(booking),
      folioLedger: ledger
        ? {
            totalCharges: ledger.totalCharges.toFixed(2),
            totalPayments: ledger.totalPayments.toFixed(2),
            totalRefunds: ledger.totalRefunds.toFixed(2),
            netPayments: ledger.netPayments.toFixed(2),
            balanceDue: ledger.balanceDue.toFixed(2),
          }
        : null,
    };
  }

  async createBooking(
    organizationId: string,
    propertyId: string,
    actorUserId: string,
    dto: CreateBookingDto,
  ) {
    const stay = calculateStayNightsFromDates(dto.checkInDate, dto.checkOutDate);
    const checkIn = toUtcDateOnly(stay.checkInDate);
    const checkOut = toUtcDateOnly(stay.checkOutDate);

    const [property, guest] = await Promise.all([
      this.prisma.property.findFirst({
        where: { id: propertyId, organizationId },
        select: { id: true, type: true, isActive: true },
      }),
      this.prisma.guest.findFirst({
        where: { id: dto.guestId, organizationId },
        select: { id: true },
      }),
    ]);

    if (!property || !property.isActive || property.type === PropertyType.RESTAURANT) {
      throw new BadRequestException('Property is not eligible for hotel room bookings');
    }
    if (!guest) {
      throw new NotFoundException('Guest profile not found in this organization');
    }

    await this.bookingExpiryService?.expireOverdueHolds({
      organizationId,
      propertyId,
      roomIds: [dto.roomId],
    });

    const createdId = await runWithLockRetry(async () => {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const room = await this.lockRoomRow(tx, organizationId, propertyId, dto.roomId);
          if (!room.is_active || room.occupancy_status === RoomOccupancyStatus.OUT_OF_SERVICE) {
            throw new ConflictException('Selected room is inactive or out of service');
          }

          const roomType = await tx.roomType.findFirst({
            where: { id: room.room_type_id, organizationId, propertyId },
            select: { id: true, baseRate: true, maxOccupancy: true, isActive: true },
          });
          if (!roomType || !roomType.isActive) {
            throw new ConflictException('Assigned room type is inactive');
          }

          const totalGuests = (dto.adults ?? 1) + (dto.children ?? 0);
          if (totalGuests > roomType.maxOccupancy) {
            throw new BadRequestException(
              `Guest count (${totalGuests}) exceeds room type max occupancy (${roomType.maxOccupancy})`,
            );
          }

          await this.assertNoOverlappingBookings(
            tx,
            organizationId,
            propertyId,
            dto.roomId,
            checkIn,
            checkOut,
          );

          const nightlyRate =
            dto.nightlyRate !== undefined
              ? new Prisma.Decimal(dto.nightlyRate).toDecimalPlaces(2)
              : roomType.baseRate;

          const bookingNumber = generateReferenceCode('BK', stay.checkInDate);

          const booking = await tx.booking.create({
            data: {
              organizationId,
              propertyId,
              bookingNumber,
              guestId: dto.guestId,
              roomId: dto.roomId,
              roomTypeId: roomType.id,
              bookingSource: BookingSource.STAFF,
              bookingGroupId: null,
              status: BookingStatus.RESERVED,
              checkInDate: checkIn,
              checkOutDate: checkOut,
              adults: dto.adults ?? 1,
              children: dto.children ?? 0,
              nightlyRate,
              specialRequests: dto.specialRequests?.trim() ?? null,
              createdByUserId: actorUserId,
            },
          });

          await this.auditService.log(
            {
              organizationId,
              propertyId,
              actorUserId,
              action: 'BOOKING_CREATED',
              entityType: 'Booking',
              entityId: booking.id,
              metadata: {
                bookingNumber,
                roomNumber: room.room_number,
                checkInDate: stay.checkInDate,
                checkOutDate: stay.checkOutDate,
                nights: stay.nights,
              },
            },
            tx,
          );

          return booking.id;
        });
      } catch (err) {
        if (isPostgresExclusionViolation(err)) {
          throw new ConflictException(
            'Room already has an overlapping reservation or active hold for the selected dates',
          );
        }
        throw err;
      }
    });

    this.realtimeGateway.emitToProperty(propertyId, 'booking:updated', {
      bookingId: createdId,
      status: BookingStatus.RESERVED,
    });

    return this.getBooking(organizationId, propertyId, createdId);
  }

  async updateBooking(
    organizationId: string,
    propertyId: string,
    bookingId: string,
    actorUserId: string,
    dto: UpdateBookingDto,
  ) {
    if (dto.roomId) {
      await this.bookingExpiryService?.expireOverdueHolds({
        organizationId,
        propertyId,
        roomIds: [dto.roomId],
      });
    }

    await runWithLockRetry(async () => {
      // 1. Pre-read booking room_id without locking
      const preRead = await this.prisma.booking.findFirst({
        where: { id: bookingId, organizationId, propertyId },
        select: { id: true, roomId: true, bookingSource: true, bookingGroupId: true },
      });
      if (!preRead) {
        throw new NotFoundException('Booking not found in this property');
      }

      const nextRoomId = dto.roomId ?? preRead.roomId;
      // 2-3. Determine involved rooms and lock in ascending ID order BEFORE locking booking
      const roomIdsToLock = Array.from(new Set([preRead.roomId, nextRoomId])).sort();

      try {
        await this.prisma.$transaction(async (tx) => {
          let targetRoom!: LockedRoomRow;
          for (const id of roomIdsToLock) {
            const locked = await this.lockRoomRow(tx, organizationId, propertyId, id);
            if (id === nextRoomId) targetRoom = locked;
          }

          // 4. Lock booking after rooms
          const booking = await this.lockBookingRow(tx, organizationId, propertyId, bookingId);

          // 5-6. Verify pre-read room_id still matches; rollback & retry if moved concurrently
          if (booking.room_id !== preRead.roomId) {
            throw new StaleBookingRoomLockError();
          }

          if (
            booking.status !== BookingStatus.RESERVED &&
            booking.status !== BookingStatus.CHECKED_IN
          ) {
            throw new ConflictException(`Cannot modify booking in status ${booking.status}`);
          }

          if (booking.status === BookingStatus.CHECKED_IN) {
            if (dto.roomId && dto.roomId !== booking.room_id) {
              throw new ConflictException('Cannot change room on an already checked-in booking');
            }
            if (
              dto.checkInDate &&
              dto.checkInDate !== formatDateOnly(booking.check_in_date)
            ) {
              throw new ConflictException('Cannot change check-in date after check-in');
            }
          }

          const nextCheckInStr = dto.checkInDate ?? formatDateOnly(booking.check_in_date);
          const nextCheckOutStr = dto.checkOutDate ?? formatDateOnly(booking.check_out_date);
          const stay = calculateStayNightsFromDates(nextCheckInStr, nextCheckOutStr);
          const nextCheckIn = toUtcDateOnly(stay.checkInDate);
          const nextCheckOut = toUtcDateOnly(stay.checkOutDate);

          if (
            !targetRoom.is_active ||
            targetRoom.occupancy_status === RoomOccupancyStatus.OUT_OF_SERVICE
          ) {
            throw new ConflictException('Selected room is inactive or out of service');
          }

          const targetRoomType = await tx.roomType.findFirst({
            where: { id: targetRoom.room_type_id, organizationId, propertyId, isActive: true },
            select: { id: true, maxOccupancy: true },
          });
          if (!targetRoomType) {
            throw new ConflictException('Target room type is inactive');
          }

          const currentBooking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
          const nextAdults = dto.adults ?? currentBooking.adults;
          const nextChildren = dto.children ?? currentBooking.children;
          if (nextAdults + nextChildren > targetRoomType.maxOccupancy) {
            throw new BadRequestException(
              `Guest count (${nextAdults + nextChildren}) exceeds room type max occupancy (${targetRoomType.maxOccupancy})`,
            );
          }

          await this.assertNoOverlappingBookings(
            tx,
            organizationId,
            propertyId,
            nextRoomId,
            nextCheckIn,
            nextCheckOut,
            bookingId,
          );

          await tx.booking.update({
            where: { id: bookingId },
            data: {
              roomId: nextRoomId,
              roomTypeId: targetRoomType.id,
              checkInDate: nextCheckIn,
              checkOutDate: nextCheckOut,
              adults: nextAdults,
              children: nextChildren,
              ...(dto.nightlyRate !== undefined
                ? { nightlyRate: new Prisma.Decimal(dto.nightlyRate).toDecimalPlaces(2) }
                : {}),
              ...(dto.specialRequests !== undefined
                ? { specialRequests: dto.specialRequests?.trim() || null }
                : {}),
            },
          });

          await this.auditService.log(
            {
              organizationId,
              propertyId,
              actorUserId,
              action: 'BOOKING_UPDATED',
              entityType: 'Booking',
              entityId: bookingId,
              metadata: {
                bookingNumber: booking.booking_number,
                updatedFields: Object.keys(dto),
              },
            },
            tx,
          );
        });
      } catch (err) {
        if (isPostgresExclusionViolation(err)) {
          throw new ConflictException(
            'Target room already has an overlapping reservation or active hold for the selected dates',
          );
        }
        throw err;
      }
    }, 3);

    this.realtimeGateway.emitToProperty(propertyId, 'booking:updated', { bookingId });
    return this.getBooking(organizationId, propertyId, bookingId);
  }

  async saveIdScan(
    organizationId: string,
    propertyId: string,
    bookingId: string,
    actorUserId: string,
    payload: {
      idType: 'AADHAAR' | 'PAN';
      idNumber?: string;
      nameMatchStatus: 'MATCHED' | 'MISMATCH' | 'MANUAL_OVERRIDE';
      manualApproved?: boolean;
      ocrText?: string;
      imageDataUrl: string;
    },
  ) {
    const booking = await this.prisma.booking.findFirst({
      where: { id: bookingId, organizationId, propertyId },
      select: { id: true, bookingNumber: true },
    });
    if (!booking) {
      throw new NotFoundException('Booking not found in this property');
    }

    const scanMetadata = {
      bookingNumber: booking.bookingNumber,
      idType: payload.idType,
      idNumber: payload.idNumber?.trim() || null,
      nameMatchStatus: payload.nameMatchStatus,
      manualApproved: Boolean(payload.manualApproved),
      ocrText: payload.ocrText ? payload.ocrText.slice(0, 600) : null,
      imageDataUrl: payload.imageDataUrl,
      scannedAt: new Date().toISOString(),
    };

    await this.auditService.log({
      organizationId,
      propertyId,
      actorUserId,
      action: 'BOOKING_ID_SCANNED',
      entityType: 'Booking',
      entityId: bookingId,
      metadata: scanMetadata,
    });

    this.realtimeGateway.emitToProperty(propertyId, 'booking:updated', {
      bookingId,
      idScanned: true,
    });

    return { ok: true, scan: scanMetadata };
  }

  async getIdScan(organizationId: string, propertyId: string, bookingId: string) {
    const booking = await this.prisma.booking.findFirst({
      where: { id: bookingId, organizationId, propertyId },
      select: { id: true },
    });
    if (!booking) {
      throw new NotFoundException('Booking not found in this property');
    }

    const log = await this.prisma.auditLog.findFirst({
      where: {
        organizationId,
        propertyId,
        entityType: 'Booking',
        entityId: bookingId,
        action: 'BOOKING_ID_SCANNED',
      },
      orderBy: { createdAt: 'desc' },
      select: { metadata: true, createdAt: true },
    });

    return { scan: log?.metadata ?? null };
  }

  async checkIn(
    organizationId: string,
    propertyId: string,
    bookingId: string,
    actorUserId: string,
    idVerification?: {
      idType?: string;
      idNumber?: string;
      nameMatchStatus?: string;
      manualApproved?: boolean;
    },
  ) {
    const now = new Date();
    let roomNumberForEvent = '';

    // Enforce Guest ID Scan verification server-side before check-in
    const latestScan = await this.prisma.auditLog.findFirst({
      where: {
        organizationId,
        propertyId,
        entityType: 'Booking',
        entityId: bookingId,
        action: 'BOOKING_ID_SCANNED',
      },
      orderBy: { createdAt: 'desc' },
      select: { metadata: true },
    });
    const scanMeta = (latestScan?.metadata ?? null) as {
      nameMatchStatus?: string;
      manualApproved?: boolean;
    } | null;

    const bodyApproved =
      Boolean(idVerification?.idType) &&
      (idVerification?.nameMatchStatus === 'MATCHED' || Boolean(idVerification?.manualApproved));
    const scanApproved =
      Boolean(scanMeta) &&
      (scanMeta?.nameMatchStatus === 'MATCHED' || Boolean(scanMeta?.manualApproved));

    if (!latestScan || (!bodyApproved && !scanApproved)) {
      throw new BadRequestException(
        'Guest ID scan (Aadhaar/PAN) with name match or manual approval is required before check-in',
      );
    }

    await runWithLockRetry(async () => {
      const preRead = await this.prisma.booking.findFirst({
        where: { id: bookingId, organizationId, propertyId },
        select: { id: true, roomId: true },
      });
      if (!preRead) {
        throw new NotFoundException('Booking not found in this property');
      }

      await this.prisma.$transaction(async (tx) => {
        // Lock room first, then booking, then verify room_id did not change concurrently
        const room = await this.lockRoomRow(tx, organizationId, propertyId, preRead.roomId);
        const booking = await this.lockBookingRow(tx, organizationId, propertyId, bookingId);
        if (booking.room_id !== preRead.roomId) {
          throw new StaleBookingRoomLockError();
        }

        if (booking.status !== BookingStatus.RESERVED) {
          throw new ConflictException(
            `Only RESERVED bookings can be checked in (current status: ${booking.status})`,
          );
        }

        roomNumberForEvent = room.room_number;

        if (!room.is_active || room.occupancy_status !== RoomOccupancyStatus.VACANT) {
          throw new ConflictException(
            `Room ${room.room_number} is not vacant (status: ${room.occupancy_status})`,
          );
        }

        if (
          room.cleaning_status !== RoomCleaningStatus.CLEAN &&
          room.cleaning_status !== RoomCleaningStatus.INSPECTED
        ) {
          throw new ConflictException(
            `Room ${room.room_number} must be CLEAN or INSPECTED before check-in (current: ${room.cleaning_status})`,
          );
        }

        await this.assertNoOverlappingBookings(
          tx,
          organizationId,
          propertyId,
          booking.room_id,
          booking.check_in_date,
          booking.check_out_date,
          bookingId,
        );

        const property = await tx.property.findUniqueOrThrow({
          where: { id: propertyId },
          select: { currency: true },
        });

        const checkInStr = formatDateOnly(booking.check_in_date);
        const checkOutStr = formatDateOnly(booking.check_out_date);
        const stay = calculateStayNightsFromDates(checkInStr, checkOutStr);
        const night1Date = stay.nightDates[0];
        const nightlyRate = new Prisma.Decimal(booking.nightly_rate).toDecimalPlaces(2);
        const totalRoomAmount = nightlyRate.mul(stay.nightDates.length).toDecimalPlaces(2);

        const bookingDetails = await tx.booking.findUnique({
          where: { id: bookingId },
          select: { specialRequests: true },
        });
        const mealMatch = bookingDetails?.specialRequests?.match(
          /Advance Meals:\s*([^()]+)\(([^)]*?=\s*([\d.]+))\)/i,
        );
        const advanceMealAmount =
          mealMatch && Number(mealMatch[3]) > 0
            ? new Prisma.Decimal(mealMatch[3]).toDecimalPlaces(2)
            : null;
        const initialBalance = advanceMealAmount
          ? totalRoomAmount.add(advanceMealAmount).toDecimalPlaces(2)
          : totalRoomAmount;

        const folio = await tx.roomFolio.create({
          data: {
            organizationId,
            propertyId,
            bookingId,
            guestId: booking.guest_id,
            folioNumber: generateReferenceCode('FOL', checkInStr),
            status: FolioStatus.OPEN,
            currency: 'INR',
            balanceSnapshot: initialBalance,
            openedAt: now,
          },
        });

        for (let idx = 0; idx < stay.nightDates.length; idx++) {
          const nightDate = stay.nightDates[idx];
          const nightRef = buildRoomNightChargeReference(bookingId, nightDate);
          await tx.folioLineItem.create({
            data: {
              organizationId,
              propertyId,
              folioId: folio.id,
              sourceType: FolioChargeSource.ROOM_NIGHT,
              sourceReferenceId: nightRef,
              serviceDate: toUtcDateOnly(nightDate),
              description: `Room ${room.room_number} - Night ${idx + 1} (${nightDate})`,
              quantity: 1,
              unitAmount: nightlyRate,
              totalAmount: nightlyRate,
              postedByUserId: actorUserId,
              postedAt: now,
            },
          });
        }

        if (advanceMealAmount && mealMatch) {
          await tx.folioLineItem.create({
            data: {
              organizationId,
              propertyId,
              folioId: folio.id,
              sourceType: FolioChargeSource.ADVANCE_MEAL,
              sourceReferenceId: `ADV-MEAL:${bookingId}`,
              serviceDate: toUtcDateOnly(night1Date),
              description: `Advance Meals (${mealMatch[1].trim()})`,
              quantity: 1,
              unitAmount: advanceMealAmount,
              totalAmount: advanceMealAmount,
              postedByUserId: actorUserId,
              postedAt: now,
            },
          });
        }

        await tx.room.update({
          where: { id: room.id },
          data: {
            occupancyStatus: RoomOccupancyStatus.OCCUPIED,
            cleaningStatus: RoomCleaningStatus.CLEAN,
          },
        });

        const uniqueStayId = `STY-${Math.floor(1000 + Math.random() * 9000)}`;

        await tx.booking.update({
          where: { id: bookingId },
          data: {
            status: BookingStatus.CHECKED_IN,
            checkedInAt: now,
            checkedInByUserId: actorUserId,
            uniqueStayId,
            stayIdExpiredAt: null,
          },
        });

        await this.auditService.log(
          {
            organizationId,
            propertyId,
            actorUserId,
            action: 'BOOKING_CHECKED_IN',
            entityType: 'Booking',
            entityId: bookingId,
            metadata: {
              bookingNumber: booking.booking_number,
              folioNumber: folio.folioNumber,
              roomNumber: room.room_number,
              night1Date,
              night1Charge: nightlyRate.toFixed(2),
              ...(idVerification?.idType
                ? {
                    idType: idVerification.idType,
                    idNumber: idVerification.idNumber ?? null,
                    nameMatchStatus: idVerification.nameMatchStatus ?? null,
                    manualApproved: Boolean(idVerification.manualApproved),
                  }
                : {}),
            },
          },
          tx,
        );
      });
    }, 3);

    this.realtimeGateway.emitToProperty(propertyId, 'room:status_updated', {
      roomNumber: roomNumberForEvent,
      occupancyStatus: RoomOccupancyStatus.OCCUPIED,
    });
    this.realtimeGateway.emitToProperty(propertyId, 'booking:updated', {
      bookingId,
      status: BookingStatus.CHECKED_IN,
    });

    return this.getBooking(organizationId, propertyId, bookingId);
  }

  async postRoomNightCharge(
    organizationId: string,
    propertyId: string,
    bookingId: string,
    actorUserId: string,
    dto: PostRoomNightChargeDto,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const booking = await this.lockBookingRow(tx, organizationId, propertyId, bookingId);
      if (booking.status !== BookingStatus.CHECKED_IN) {
        throw new ConflictException('Room night charges can only be posted to CHECKED_IN bookings');
      }

      const stay = calculateStayNightsFromDates(
        formatDateOnly(booking.check_in_date),
        formatDateOnly(booking.check_out_date),
      );
      if (!stay.nightDates.includes(dto.stayDate)) {
        throw new BadRequestException(
          `stayDate "${dto.stayDate}" is outside the booking stay nights (${stay.nightDates[0]} to ${stay.nightDates[stay.nightDates.length - 1]})`,
        );
      }

      const folio = await this.lockFolioByBooking(tx, organizationId, propertyId, bookingId);
      if (folio.status !== FolioStatus.OPEN) {
        throw new ConflictException(`Cannot post charge to folio in status ${folio.status}`);
      }

      const sourceRef = buildRoomNightChargeReference(bookingId, dto.stayDate);
      const duplicate = await tx.folioLineItem.findFirst({
        where: {
          folioId: folio.id,
          sourceType: FolioChargeSource.ROOM_NIGHT,
          sourceReferenceId: sourceRef,
          isVoided: false,
        },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictException(`Room night charge for "${dto.stayDate}" has already been posted`);
      }

      const room = await tx.room.findUniqueOrThrow({
        where: { id: booking.room_id },
        select: { roomNumber: true },
      });

      const nightlyRate = new Prisma.Decimal(booking.nightly_rate).toDecimalPlaces(2);
      const nightIndex = stay.nightDates.indexOf(dto.stayDate) + 1;

      await tx.folioLineItem.create({
        data: {
          organizationId,
          propertyId,
          folioId: folio.id,
          sourceType: FolioChargeSource.ROOM_NIGHT,
          sourceReferenceId: sourceRef,
          serviceDate: toUtcDateOnly(dto.stayDate),
          description: `Room ${room.roomNumber} - Night ${nightIndex} (${dto.stayDate})`,
          quantity: 1,
          unitAmount: nightlyRate,
          totalAmount: nightlyRate,
          postedByUserId: actorUserId,
        },
      });

      const [lineItems, payments] = await Promise.all([
        tx.folioLineItem.findMany({
          where: { folioId: folio.id },
          select: { totalAmount: true, isVoided: true },
        }),
        tx.payment.findMany({
          where: { folioId: folio.id },
          select: { amount: true, transactionType: true, status: true },
        }),
      ]);

      const ledger = calculateFolioLedger(lineItems, payments);
      await tx.roomFolio.update({
        where: { id: folio.id },
        data: { balanceSnapshot: ledger.balanceDue },
      });

      await this.auditService.log(
        {
          organizationId,
          propertyId,
          actorUserId,
          action: 'FOLIO_ROOM_NIGHT_POSTED',
          entityType: 'RoomFolio',
          entityId: folio.id,
          metadata: {
            bookingNumber: booking.booking_number,
            stayDate: dto.stayDate,
            amount: nightlyRate.toFixed(2),
            balanceSnapshot: ledger.balanceDue.toFixed(2),
          },
        },
        tx,
      );
    });

    return this.getBooking(organizationId, propertyId, bookingId);
  }

  async checkOut(
    organizationId: string,
    propertyId: string,
    bookingId: string,
    user: JwtUserPayload,
    dto: CheckOutBookingDto,
  ) {
    const now = new Date();
    let roomNumberForEvent = '';

    await runWithLockRetry(async () => {
      const preRead = await this.prisma.booking.findFirst({
        where: { id: bookingId, organizationId, propertyId },
        select: { id: true, roomId: true },
      });
      if (!preRead) {
        throw new NotFoundException('Booking not found in this property');
      }

      await this.prisma.$transaction(async (tx) => {
        // Strict hierarchy: rooms -> bookings -> room_folios
        const room = await this.lockRoomRow(tx, organizationId, propertyId, preRead.roomId);
        const booking = await this.lockBookingRow(tx, organizationId, propertyId, bookingId);
        if (booking.room_id !== preRead.roomId) {
          throw new StaleBookingRoomLockError();
        }

        if (booking.status !== BookingStatus.CHECKED_IN) {
          throw new ConflictException(
            `Only CHECKED_IN bookings can be checked out (current status: ${booking.status})`,
          );
        }

        if (room.cleaning_status !== RoomCleaningStatus.INSPECTED) {
          throw new ConflictException(
            `Room ${room.room_number} must be verified by Room Staff / Supervisor (Mark Room Verified & Ready) before Check-Out (current: ${room.cleaning_status}).`,
          );
        }

        roomNumberForEvent = room.room_number;
        const folio = await this.lockFolioByBooking(tx, organizationId, propertyId, bookingId);

        const [lineItems, payments] = await Promise.all([
          tx.folioLineItem.findMany({
            where: { folioId: folio.id },
            select: { totalAmount: true, isVoided: true },
          }),
          tx.payment.findMany({
            where: { folioId: folio.id },
            select: { amount: true, transactionType: true, status: true },
          }),
        ]);

        const ledger = calculateFolioLedger(lineItems, payments);
        const isSettled = ledger.balanceDue.equals(0);
        let usedOverride = false;

        if (!isSettled) {
          if (!dto.overrideUnpaidBalance) {
            throw new ConflictException(
              `Folio has an outstanding balance of ${ledger.balanceDue.toFixed(2)}. Zero balance is required before checkout.`,
            );
          }

          if (
            !user.roles.includes(SYSTEM_ROLE_CODES.MASTER_MANAGER) &&
            !user.roles.includes(SYSTEM_ROLE_CODES.SUPER_ADMIN)
          ) {
            throw new ForbiddenException(
              'Only an authorized SUPER_ADMIN or MASTER_MANAGER may override a non-zero folio balance at checkout.',
            );
          }

          const reason = dto.overrideReason?.trim();
          if (!reason || reason.length < 5) {
            throw new BadRequestException(
              'A mandatory overrideReason (minimum 5 characters) is required for non-zero balance checkout',
            );
          }

          usedOverride = true;
        }

        const nextFolioStatus = isSettled ? FolioStatus.SETTLED : FolioStatus.CLOSED_WITH_BALANCE;

        await tx.roomFolio.update({
          where: { id: folio.id },
          data: {
            status: nextFolioStatus,
            balanceSnapshot: ledger.balanceDue,
            closedAt: now,
            ...(usedOverride
              ? {
                  checkoutOverrideReason: dto.overrideReason!.trim(),
                  checkoutOverrideByUserId: user.sub,
                }
              : {}),
          },
        });

        await tx.booking.update({
          where: { id: bookingId },
          data: {
            status: BookingStatus.CHECKED_OUT,
            checkedOutAt: now,
            checkedOutByUserId: user.sub,
            stayIdExpiredAt: now,
          },
        });

        await tx.room.update({
          where: { id: room.id },
          data: {
            occupancyStatus: RoomOccupancyStatus.VACANT,
            cleaningStatus: RoomCleaningStatus.DIRTY,
          },
        });

        await tx.roomCleaningLog.create({
          data: {
            organizationId,
            propertyId,
            roomId: room.id,
            previousStatus: room.cleaning_status,
            newStatus: RoomCleaningStatus.DIRTY,
            updatedByUserId: user.sub,
            notes: `Automatically marked DIRTY upon checkout (${booking.booking_number})`,
          },
        });

        await this.auditService.log(
          {
            organizationId,
            propertyId,
            actorUserId: user.sub,
            action: usedOverride
              ? 'BOOKING_CHECKOUT_BALANCE_OVERRIDE'
              : 'BOOKING_CHECKED_OUT',
            entityType: 'Booking',
            entityId: bookingId,
            metadata: {
              bookingNumber: booking.booking_number,
              roomNumber: room.room_number,
              folioStatus: nextFolioStatus,
              outstandingBalance: ledger.balanceDue.toFixed(2),
              ...(usedOverride ? { overrideReason: dto.overrideReason!.trim() } : {}),
            },
          },
          tx,
        );
      });
    }, 3);

    this.realtimeGateway.emitToProperty(propertyId, 'room:status_updated', {
      roomNumber: roomNumberForEvent,
      occupancyStatus: RoomOccupancyStatus.VACANT,
      cleaningStatus: RoomCleaningStatus.DIRTY,
    });
    this.realtimeGateway.emitToProperty(propertyId, 'booking:updated', {
      bookingId,
      status: BookingStatus.CHECKED_OUT,
    });

    return this.getBooking(organizationId, propertyId, bookingId);
  }

  async cancelBooking(
    organizationId: string,
    propertyId: string,
    bookingId: string,
    actorUserId: string,
    dto: CancelBookingDto,
  ) {
    const reason = dto.reason.trim();

    await runWithLockRetry(async () => {
      const preTarget = await this.prisma.booking.findFirst({
        where: { id: bookingId, organizationId, propertyId },
        select: { id: true, roomId: true, bookingSource: true, bookingGroupId: true },
      });
      if (!preTarget) {
        throw new NotFoundException('Booking not found in this property');
      }

      let preRoomIds = [preTarget.roomId];
      if (preTarget.bookingGroupId) {
        const siblings = await this.prisma.booking.findMany({
          where: { bookingGroupId: preTarget.bookingGroupId, organizationId, propertyId },
          select: { roomId: true },
        });
        preRoomIds = Array.from(new Set([preTarget.roomId, ...siblings.map((s) => s.roomId)])).sort();
      }

      await this.prisma.$transaction(async (tx) => {
        // Strict global hierarchy: rooms -> booking_groups -> bookings -> booking_payment_attempts
        await lockRoomsAsc(tx, organizationId, propertyId, preRoomIds);

        let groupMeta: { id: string; room_count: number; group_reference: string } | null = null;
        if (preTarget.bookingGroupId) {
          const g = await lockBookingGroupRow(tx, organizationId, propertyId, preTarget.bookingGroupId);
          if (!g) {
            throw new NotFoundException('Booking group not found');
          }
          groupMeta = g;
        }

        let booking!: LockedBookingRow;
        if (preTarget.bookingGroupId) {
          const lockedGroupBookings = await lockBookingsForGroupAsc(
            tx,
            organizationId,
            propertyId,
            preTarget.bookingGroupId,
          );
          const found = lockedGroupBookings.find((b) => b.id === bookingId);
          const lockedRooms = Array.from(new Set(lockedGroupBookings.map((b) => b.room_id))).sort();
          if (
            !found ||
            found.room_id !== preTarget.roomId ||
            found.booking_source !== preTarget.bookingSource ||
            found.booking_group_id !== preTarget.bookingGroupId ||
            lockedRooms.length !== preRoomIds.length ||
            lockedRooms.some((id, idx) => id !== preRoomIds[idx])
          ) {
            throw new StaleBookingRoomLockError();
          }
          booking = {
            ...found,
            booking_source: found.booking_source as BookingSource,
          };
        } else {
          booking = await this.lockBookingRow(tx, organizationId, propertyId, bookingId);
          if (
            booking.room_id !== preTarget.roomId ||
            (booking.booking_source && booking.booking_source !== preTarget.bookingSource) ||
            (booking.booking_group_id ?? null) !== (preTarget.bookingGroupId ?? null)
          ) {
            throw new StaleBookingRoomLockError();
          }
        }

        if (booking.status !== BookingStatus.RESERVED) {
          throw new ConflictException(
            `Only RESERVED bookings can be cancelled (current status: ${booking.status})`,
          );
        }

        if (preTarget.bookingGroupId && groupMeta) {
          const lockedAttempts = await lockAttemptsForGroupAsc(
            tx,
            organizationId,
            propertyId,
            preTarget.bookingGroupId,
          );
          const verifiedAttempt = lockedAttempts.find(
            (a) => a.status === BookingPaymentStatus.VERIFIED,
          );
          if (verifiedAttempt && groupMeta.room_count > 1) {
            throw new ConflictException(
              `Booking belongs to paid multi-room group ${groupMeta.group_reference}; use group cancellation / refund workflow instead of single-room cancellation`,
            );
          }

          if (verifiedAttempt) {
            await tx.bookingPaymentAttempt.update({
              where: { id: verifiedAttempt.id },
              data: {
                status: BookingPaymentStatus.REFUND_REQUIRED,
                refundReason: `Staff cancelled online reservation: ${reason}`.slice(0, 255),
              },
            });

            await tx.bookingPaymentEvent.create({
              data: {
                organizationId,
                propertyId,
                bookingGroupId: groupMeta.id,
                attemptId: verifiedAttempt.id,
                eventType: BookingPaymentEventType.CANCELLATION_REFUND_REQUIRED,
                provider: verifiedAttempt.provider,
                amount: verifiedAttempt.captured_amount ?? verifiedAttempt.amount,
                currency: verifiedAttempt.captured_currency ?? verifiedAttempt.currency,
                actorUserId,
                payloadSummary: {
                  bookingNumber: booking.booking_number,
                  reason,
                },
              },
            });
          }
        }

        await tx.booking.update({
          where: { id: bookingId },
          data: {
            status: BookingStatus.CANCELLED,
            cancelledByUserId: actorUserId,
            cancellationReason: reason,
          },
        });

        await this.auditService.log(
          {
            organizationId,
            propertyId,
            actorUserId,
            action: 'BOOKING_CANCELLED',
            entityType: 'Booking',
            entityId: bookingId,
            metadata: {
              bookingNumber: booking.booking_number,
              reason,
              bookingSource: booking.booking_source ?? BookingSource.STAFF,
            },
          },
          tx,
        );
      });
    }, 3);

    this.realtimeGateway.emitToProperty(propertyId, 'booking:updated', {
      bookingId,
      status: BookingStatus.CANCELLED,
    });

    return this.getBooking(organizationId, propertyId, bookingId);
  }

  async markNoShow(
    organizationId: string,
    propertyId: string,
    bookingId: string,
    actorUserId: string,
  ) {
    await runWithLockRetry(async () => {
      const preTarget = await this.prisma.booking.findFirst({
        where: { id: bookingId, organizationId, propertyId },
        select: { id: true, roomId: true, bookingSource: true, bookingGroupId: true },
      });
      if (!preTarget) {
        throw new NotFoundException('Booking not found in this property');
      }

      await this.prisma.$transaction(async (tx) => {
        await lockRoomsAsc(tx, organizationId, propertyId, [preTarget.roomId]);
        if (preTarget.bookingGroupId) {
          await lockBookingGroupRow(tx, organizationId, propertyId, preTarget.bookingGroupId);
        }

        const booking = await this.lockBookingRow(tx, organizationId, propertyId, bookingId);
        if (
          booking.room_id !== preTarget.roomId ||
          (booking.booking_source && booking.booking_source !== preTarget.bookingSource) ||
          (booking.booking_group_id ?? null) !== (preTarget.bookingGroupId ?? null)
        ) {
          throw new StaleBookingRoomLockError();
        }

        if (booking.status !== BookingStatus.RESERVED) {
          throw new ConflictException(
            `Only RESERVED bookings can be marked NO_SHOW (current status: ${booking.status})`,
          );
        }

        if (preTarget.bookingGroupId) {
          const lockedAttempts = await lockAttemptsForGroupAsc(
            tx,
            organizationId,
            propertyId,
            preTarget.bookingGroupId,
          );
          const verifiedAttempt = lockedAttempts.find(
            (a) => a.status === BookingPaymentStatus.VERIFIED,
          );
          if (verifiedAttempt) {
            await tx.bookingPaymentEvent.create({
              data: {
                organizationId,
                propertyId,
                bookingGroupId: preTarget.bookingGroupId,
                attemptId: verifiedAttempt.id,
                eventType: BookingPaymentEventType.BOOKING_MARKED_NO_SHOW,
                provider: verifiedAttempt.provider,
                amount: verifiedAttempt.captured_amount ?? verifiedAttempt.amount,
                currency: verifiedAttempt.captured_currency ?? verifiedAttempt.currency,
                actorUserId,
                payloadSummary: {
                  bookingNumber: booking.booking_number,
                },
              },
            });
          }
        }

        await tx.booking.update({
          where: { id: bookingId },
          data: { status: BookingStatus.NO_SHOW },
        });

        await this.auditService.log(
          {
            organizationId,
            propertyId,
            actorUserId,
            action: 'BOOKING_NO_SHOW',
            entityType: 'Booking',
            entityId: bookingId,
            metadata: { bookingNumber: booking.booking_number },
          },
          tx,
        );
      });
    }, 3);

    this.realtimeGateway.emitToProperty(propertyId, 'booking:updated', {
      bookingId,
      status: BookingStatus.NO_SHOW,
    });

    return this.getBooking(organizationId, propertyId, bookingId);
  }

  private async lockRoomRow(
    tx: Prisma.TransactionClient,
    organizationId: string,
    propertyId: string,
    roomId: string,
  ): Promise<LockedRoomRow> {
    const rows = await tx.$queryRaw<LockedRoomRow[]>`
      SELECT id, room_type_id, room_number, occupancy_status, cleaning_status, is_active
      FROM rooms
      WHERE id = ${roomId}::uuid
        AND organization_id = ${organizationId}::uuid
        AND property_id = ${propertyId}::uuid
      FOR UPDATE
    `;
    if (rows.length === 0) {
      throw new NotFoundException('Room not found in this property');
    }
    return rows[0];
  }

  private async lockBookingRow(
    tx: Prisma.TransactionClient,
    organizationId: string,
    propertyId: string,
    bookingId: string,
  ): Promise<LockedBookingRow> {
    const rows = await tx.$queryRaw<LockedBookingRow[]>`
      SELECT id, status, room_id, guest_id, booking_number, booking_source, booking_group_id,
             check_in_date, check_out_date, nightly_rate
      FROM bookings
      WHERE id = ${bookingId}::uuid
        AND organization_id = ${organizationId}::uuid
        AND property_id = ${propertyId}::uuid
      FOR UPDATE
    `;
    if (rows.length === 0) {
      throw new NotFoundException('Booking not found in this property');
    }
    return rows[0];
  }

  private async lockFolioByBooking(
    tx: Prisma.TransactionClient,
    organizationId: string,
    propertyId: string,
    bookingId: string,
  ): Promise<LockedFolioRow> {
    const rows = await tx.$queryRaw<LockedFolioRow[]>`
      SELECT id, status
      FROM room_folios
      WHERE booking_id = ${bookingId}::uuid
        AND organization_id = ${organizationId}::uuid
        AND property_id = ${propertyId}::uuid
      FOR UPDATE
    `;
    if (rows.length === 0) {
      throw new NotFoundException('Room folio not found for this booking');
    }
    return rows[0];
  }

  private async assertNoOverlappingBookings(
    tx: Prisma.TransactionClient,
    organizationId: string,
    propertyId: string,
    roomId: string,
    checkInDate: Date,
    checkOutDate: Date,
    excludeBookingId?: string,
  ): Promise<void> {
    const overlap = await tx.booking.findFirst({
      where: {
        organizationId,
        propertyId,
        roomId,
        status: {
          in: [
            BookingStatus.RESERVED,
            BookingStatus.CHECKED_IN,
            BookingStatus.PENDING_PAYMENT,
          ],
        },
        checkInDate: { lt: checkOutDate },
        checkOutDate: { gt: checkInDate },
        ...(excludeBookingId ? { id: { not: excludeBookingId } } : {}),
      },
      select: { id: true, bookingNumber: true },
    });

    if (overlap) {
      throw new ConflictException(
        `Room already has an overlapping active booking (${overlap.bookingNumber}) for the selected dates`,
      );
    }
  }

  private serializeBooking<
    T extends {
      checkInDate: Date;
      checkOutDate: Date;
      nightlyRate: Prisma.Decimal;
      bookingSource?: BookingSource;
      bookingGroup?: {
        id: string;
        groupReference: string;
        roomCount: number;
        totalAmount: Prisma.Decimal;
        currency: string;
        paymentAttempts: Array<{
          id: string;
          status: BookingPaymentStatus;
          provider?: string;
          amount: Prisma.Decimal;
          capturedAmount: Prisma.Decimal | null;
          capturedCurrency: string | null;
          refundedAmount: Prisma.Decimal;
          verifiedAt: Date | null;
          refundReason?: string | null;
        }>;
      } | null;
      folio?: {
        balanceSnapshot: Prisma.Decimal;
        [key: string]: unknown;
      } | null;
    },
  >(booking: T) {
    const checkInDate = formatDateOnly(booking.checkInDate);
    const checkOutDate = formatDateOnly(booking.checkOutDate);
    const stay = calculateStayNightsFromDates(checkInDate, checkOutDate);

    const verifiedAttempt = booking.bookingGroup?.paymentAttempts.find(
      (a) => a.status === BookingPaymentStatus.VERIFIED,
    );
    const latestAttempt = booking.bookingGroup?.paymentAttempts[0] ?? null;

    return {
      ...booking,
      checkInDate,
      checkOutDate,
      nights: stay.nights,
      nightDates: stay.nightDates,
      nightlyRate: booking.nightlyRate.toFixed(2),
      onlinePaymentSummary: booking.bookingGroup
        ? {
            groupReference: booking.bookingGroup.groupReference,
            roomCount: booking.bookingGroup.roomCount,
            groupTotalAmount: booking.bookingGroup.totalAmount.toFixed(2),
            currency: booking.bookingGroup.currency,
            latestStatus: latestAttempt?.status ?? null,
            verifiedPaidAmount: verifiedAttempt?.capturedAmount
              ? verifiedAttempt.capturedAmount.toFixed(2)
              : '0.00',
            refundedAmount: latestAttempt?.refundedAmount
              ? latestAttempt.refundedAmount.toFixed(2)
              : '0.00',
          }
        : null,
      ...(booking.bookingGroup !== undefined
        ? {
            bookingGroup: booking.bookingGroup
              ? {
                  ...booking.bookingGroup,
                  totalAmount: booking.bookingGroup.totalAmount.toFixed(2),
                  paymentAttempts: booking.bookingGroup.paymentAttempts.map((a) => ({
                    ...a,
                    amount: a.amount.toFixed(2),
                    capturedAmount: a.capturedAmount ? a.capturedAmount.toFixed(2) : null,
                    refundedAmount: a.refundedAmount.toFixed(2),
                  })),
                }
              : null,
          }
        : {}),
      ...(booking.folio !== undefined
        ? {
            folio: booking.folio
              ? {
                  ...booking.folio,
                  balanceSnapshot: booking.folio.balanceSnapshot.toFixed(2),
                }
              : null,
          }
        : {}),
    };
  }
}
