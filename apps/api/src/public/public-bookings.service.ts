import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BookingPaymentEventType,
  BookingPaymentRefundStatus,
  BookingPaymentStatus,
  BookingSource,
  BookingStatus,
  MealPeriod,
  Prisma,
  PropertyType,
  RoomOccupancyStatus,
} from '@prisma/client';
import { createHash, randomBytes } from 'crypto';
import { AuditService } from '../audit/audit.service';
import {
  isPostgresExclusionViolation,
  isUniqueConstraintViolation,
  lockAttemptsForGroupAsc,
  lockBookingGroupRow,
  lockBookingsForGroupAsc,
  lockRoomsAsc,
  runWithLockRetry,
  StaleBookingRoomLockError,
} from '../common/utils/booking-locks.util';
import {
  calculateStayNightsFromDates,
  getPropertyLocalDate,
} from '../common/utils/room-night.util';
import {
  PaymentGatewayService,
  timingSafeEqualStrings,
} from '../payment-gateway/payment-gateway.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { BookingExpiryService } from './booking-expiry.service';
import {
  CancelPublicBookingDto,
  CreatePublicBookingDto,
  InitiateBookingPaymentDto,
  PublicAvailabilityQueryDto,
  PublicBookingLookupDto,
} from './dto/public-booking.dto';

function toUtcDateOnly(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function sha256Hex(raw: string): string {
  return createHash('sha256').update(raw.trim().toUpperCase()).digest('hex');
}

function normalizePhoneDigits(phone: string): string {
  return phone.replace(/\D/g, '');
}

function generateReference(prefix: 'GRP' | 'BK', checkInDate: string): string {
  const datePart = checkInDate.replace(/-/g, '');
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${datePart}-${suffix}`;
}

@Injectable()
export class PublicBookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
    private readonly paymentGateway: PaymentGatewayService,
    private readonly bookingExpiryService: BookingExpiryService,
    private readonly realtimeGateway: RealtimeGateway,
  ) {}

  getPaymentGatewayStatus() {
    const gateway = this.paymentGateway.getStatus();
    const nodeEnv = this.configService.get<string>('nodeEnv') || 'development';
    const allowUnpaidHolds =
      nodeEnv !== 'production' &&
      Boolean(this.configService.get<boolean>('onlineBooking.allowUnpaidHolds'));

    return {
      configured: gateway.configured,
      provider: gateway.provider,
      onlineHoldBookingsAllowed: gateway.configured || allowUnpaidHolds,
      mode: gateway.configured
        ? 'GATEWAY_CONFIGURED'
        : allowUnpaidHolds
          ? 'LOCAL_DEV_UNPAID_HOLDS'
          : 'UNAVAILABLE',
    };
  }

  async checkAvailability(query: PublicAvailabilityQueryDto) {
    const stay = calculateStayNightsFromDates(query.checkInDate, query.checkOutDate);
    const checkIn = toUtcDateOnly(stay.checkInDate);
    const checkOut = toUtcDateOnly(stay.checkOutDate);
    const totalGuests = query.adults + query.children;

    const property = await this.resolveHotelProperty(query.propertyId);
    const propertyToday = getPropertyLocalDate(new Date(), property.timezone);
    if (stay.checkInDate < propertyToday) {
      throw new BadRequestException('checkInDate cannot be in the past');
    }

    // Expire overdue payment holds proactively before evaluating availability
    await this.bookingExpiryService.expireOverdueHolds({
      organizationId: property.organizationId,
      propertyId: property.id,
    });

    const freeRooms = await this.prisma.room.findMany({
      where: {
        organizationId: property.organizationId,
        propertyId: property.id,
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
          },
        },
      },
      orderBy: [{ id: 'asc' }],
      select: {
        id: true,
        roomTypeId: true,
        roomType: {
          select: {
            id: true,
            code: true,
            name: true,
            description: true,
            baseRate: true,
            maxOccupancy: true,
          },
        },
      },
    });

    const allActiveTypes = await this.prisma.roomType.findMany({
      where: {
        organizationId: property.organizationId,
        propertyId: property.id,
        isActive: true,
        ...(query.roomTypeId ? { id: query.roomTypeId } : {}),
      },
      orderBy: [{ baseRate: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        baseRate: true,
        maxOccupancy: true,
      },
    });

    const freeCountByType = new Map<string, number>();
    for (const r of freeRooms) {
      freeCountByType.set(r.roomTypeId, (freeCountByType.get(r.roomTypeId) ?? 0) + 1);
    }

    const { mealPackages, mealSubtotalPerNightGuest, roomGstRate, foodGstRate } =
      await this.resolveMealAndTaxConfig(property.id, query.meals);
    const mealSubtotal = mealSubtotalPerNightGuest
      .mul(totalGuests)
      .mul(stay.nights)
      .toDecimalPlaces(2);
    const mealTax = mealSubtotal.mul(foodGstRate).div(100).toDecimalPlaces(2);

    const roomTypes = allActiveTypes.map((rt) => {
      const availableCount = freeCountByType.get(rt.id) ?? 0;
      const capacityForRequestedRooms = rt.maxOccupancy * query.rooms;
      const meetsCapacity = capacityForRequestedRooms >= totalGuests;
      const meetsRoomCount = availableCount >= query.rooms;
      const nightlyRate = rt.baseRate.toDecimalPlaces(2);
      const estimatedSubtotal = nightlyRate
        .mul(stay.nights)
        .mul(query.rooms)
        .toDecimalPlaces(2);
      const roomTax = estimatedSubtotal.mul(roomGstRate).div(100).toDecimalPlaces(2);
      const estimatedTaxes = roomTax.add(mealTax).toDecimalPlaces(2);
      const estimatedTotal = estimatedSubtotal
        .add(mealSubtotal)
        .add(estimatedTaxes)
        .toDecimalPlaces(2);

      return {
        id: rt.id,
        code: rt.code,
        name: rt.name,
        description: rt.description,
        nightlyRate: nightlyRate.toFixed(2),
        maxOccupancy: rt.maxOccupancy,
        availableRoomsCount: availableCount,
        requestedRooms: query.rooms,
        meetsCapacity,
        isAvailable: meetsCapacity && meetsRoomCount,
        estimatedSubtotal: estimatedSubtotal.toFixed(2),
        estimatedMealSubtotal: mealSubtotal.toFixed(2),
        selectedMeals: mealPackages.map((m) => ({
          code: m.period,
          name: m.name,
          pricePerPersonDay: m.pricePerPersonDay.toFixed(2),
        })),
        roomGstRate: roomGstRate.toFixed(2),
        foodGstRate: foodGstRate.toFixed(2),
        estimatedTaxes: estimatedTaxes.toFixed(2),
        estimatedTotal: estimatedTotal.toFixed(2),
      };
    });

    return {
      property: {
        id: property.id,
        name: property.name,
        code: property.code,
        currency: property.currency,
        timezone: property.timezone,
      },
      search: {
        checkInDate: stay.checkInDate,
        checkOutDate: stay.checkOutDate,
        nights: stay.nights,
        adults: query.adults,
        children: query.children,
        rooms: query.rooms,
      },
      roomTypes,
    };
  }

  async createOnlineBookingGroup(
    dto: CreatePublicBookingDto,
    meta: { ipAddress?: string | null; userAgent?: string | null } = {},
  ) {
    const gatewayConfigured = this.paymentGateway.isConfigured();
    const nodeEnv = this.configService.get<string>('nodeEnv') || 'development';
    const allowUnpaidHolds =
      nodeEnv !== 'production' &&
      Boolean(this.configService.get<boolean>('onlineBooking.allowUnpaidHolds'));

    if (!gatewayConfigured && (nodeEnv === 'production' || !allowUnpaidHolds)) {
      throw new ServiceUnavailableException(
        'Online bookings are currently unavailable because the payment gateway is not configured',
      );
    }

    const stay = calculateStayNightsFromDates(dto.checkInDate, dto.checkOutDate);
    const checkIn = toUtcDateOnly(stay.checkInDate);
    const checkOut = toUtcDateOnly(stay.checkOutDate);

    const property = await this.resolveHotelProperty(dto.propertyId);
    const propertyToday = getPropertyLocalDate(new Date(), property.timezone);
    if (stay.checkInDate < propertyToday) {
      throw new BadRequestException('checkInDate cannot be in the past');
    }
    const roomType = await this.prisma.roomType.findFirst({
      where: {
        id: dto.roomTypeId,
        organizationId: property.organizationId,
        propertyId: property.id,
        isActive: true,
      },
      select: {
        id: true,
        code: true,
        name: true,
        baseRate: true,
        maxOccupancy: true,
      },
    });
    if (!roomType) {
      throw new NotFoundException('Selected room category not found in this property');
    }

    const totalGuests = dto.adults + dto.children;
    if (totalGuests > roomType.maxOccupancy * dto.rooms) {
      throw new BadRequestException(
        `Total guests (${totalGuests}) exceed capacity (${roomType.maxOccupancy * dto.rooms}) for ${dto.rooms} room(s) of ${roomType.name}`,
      );
    }

    const idempotencyKey = dto.idempotencyKey.trim();
    const existingGroup = await this.prisma.bookingGroup.findUnique({
      where: {
        propertyId_idempotencyKey: {
          propertyId: property.id,
          idempotencyKey,
        },
      },
      include: {
        bookings: {
          orderBy: { bookingNumber: 'asc' },
          include: {
            roomType: { select: { code: true, name: true } },
            room: { select: { roomNumber: true } },
          },
        },
        paymentAttempts: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });

    if (existingGroup) {
      return {
        idempotentReplay: true,
        confirmationCode: null,
        bookingGroup: this.serializeBookingGroup(existingGroup, property),
      };
    }

    // Safe concurrent guest matching / creation without overwriting existing guest PII
    const guestId = await this.resolveOrCreateGuestSafe(property.organizationId, {
      firstName: dto.firstName.trim(),
      lastName: dto.lastName.trim(),
      email: dto.email.trim().toLowerCase(),
      phone: dto.phone.trim(),
    });

    const holdMinutes =
      this.configService.get<number>('onlineBooking.holdMinutes') || 15;
    const rawConfirmationCode = randomBytes(16).toString('hex').toUpperCase();
    const lookupTokenHash = sha256Hex(rawConfirmationCode);

    // Expire overdue holds before selecting & locking rooms
    await this.bookingExpiryService.expireOverdueHolds({
      organizationId: property.organizationId,
      propertyId: property.id,
    });

    const createdGroupId = await runWithLockRetry(async () => {
      const candidateRooms = await this.prisma.room.findMany({
        where: {
          organizationId: property.organizationId,
          propertyId: property.id,
          roomTypeId: roomType.id,
          isActive: true,
          occupancyStatus: { not: RoomOccupancyStatus.OUT_OF_SERVICE },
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
            },
          },
        },
        orderBy: [{ id: 'asc' }],
        take: dto.rooms,
        select: { id: true },
      });

      if (candidateRooms.length < dto.rooms) {
        throw new ConflictException(
          `Only ${candidateRooms.length} room(s) available for ${roomType.name} on the selected dates`,
        );
      }

      const candidateRoomIds = candidateRooms.map((r) => r.id).sort();

      try {
        return await this.prisma.$transaction(async (tx) => {
          // Strict global lock hierarchy: lock rooms ASC FIRST
          const lockedRooms = await lockRoomsAsc(
            tx,
            property.organizationId,
            property.id,
            candidateRoomIds,
          );
          if (lockedRooms.length !== dto.rooms) {
            throw new StaleBookingRoomLockError();
          }

          for (const lr of lockedRooms) {
            if (
              !lr.is_active ||
              lr.occupancy_status === RoomOccupancyStatus.OUT_OF_SERVICE ||
              lr.room_type_id !== roomType.id
            ) {
              throw new StaleBookingRoomLockError();
            }

            const overlap = await tx.booking.findFirst({
              where: {
                organizationId: property.organizationId,
                propertyId: property.id,
                roomId: lr.id,
                status: {
                  in: [
                    BookingStatus.RESERVED,
                    BookingStatus.CHECKED_IN,
                    BookingStatus.PENDING_PAYMENT,
                  ],
                },
                checkInDate: { lt: checkOut },
                checkOutDate: { gt: checkIn },
              },
              select: { id: true },
            });
            if (overlap) {
              throw new ConflictException(
                'Selected room availability changed concurrently; please search again',
              );
            }
          }

          const now = new Date();
          const paymentExpiresAt = new Date(now.getTime() + holdMinutes * 60_000);
          const nightlyRate = roomType.baseRate.toDecimalPlaces(2);
          const roomSubtotal = nightlyRate
            .mul(stay.nights)
            .mul(dto.rooms)
            .toDecimalPlaces(2);

          const { mealPackages, mealSubtotalPerNightGuest, roomGstRate, foodGstRate } =
            await this.resolveMealAndTaxConfig(property.id, dto.meals, tx);
          const mealSubtotal = mealSubtotalPerNightGuest
            .mul(totalGuests)
            .mul(stay.nights)
            .toDecimalPlaces(2);
          const roomTax = roomSubtotal.mul(roomGstRate).div(100).toDecimalPlaces(2);
          const mealTax = mealSubtotal.mul(foodGstRate).div(100).toDecimalPlaces(2);
          const groupTotalAmount = roomSubtotal
            .add(mealSubtotal)
            .add(roomTax)
            .add(mealTax)
            .toDecimalPlaces(2);

          const mealNote =
            mealPackages.length > 0
              ? `Advance Meals: ${mealPackages.map((m) => m.name).join(', ')} (${totalGuests} guests × ${stay.nights} nights = ${mealSubtotal.toFixed(2)})`
              : '';
          const combinedSpecialRequests = [dto.specialRequests?.trim(), mealNote]
            .filter(Boolean)
            .join(' | ') || null;

          const groupReference = generateReference('GRP', stay.checkInDate);

          const group = await tx.bookingGroup.create({
            data: {
              organizationId: property.organizationId,
              propertyId: property.id,
              groupReference,
              guestId,
              idempotencyKey,
              lookupTokenHash,
              roomCount: dto.rooms,
              totalAmount: groupTotalAmount,
              currency: property.currency,
            },
          });

          // Distribute adults/children cleanly across K assigned rooms respecting maxOccupancy
          const baseAdults = Math.floor(dto.adults / dto.rooms);
          let extraAdults = dto.adults % dto.rooms;
          let remainingChildren = dto.children;

          for (let i = 0; i < lockedRooms.length; i++) {
            const roomAdults = baseAdults + (extraAdults > 0 ? 1 : 0);
            if (extraAdults > 0) extraAdults -= 1;
            const roomSpaceLeft = Math.max(0, roomType.maxOccupancy - roomAdults);
            const roomChildren = Math.min(remainingChildren, roomSpaceLeft);
            remainingChildren -= roomChildren;

            await tx.booking.create({
              data: {
                organizationId: property.organizationId,
                propertyId: property.id,
                bookingNumber: generateReference('BK', stay.checkInDate),
                guestId,
                roomId: lockedRooms[i].id,
                roomTypeId: roomType.id,
                bookingSource: BookingSource.ONLINE_WEB,
                bookingGroupId: group.id,
                status: BookingStatus.PENDING_PAYMENT,
                checkInDate: checkIn,
                checkOutDate: checkOut,
                paymentExpiresAt,
                adults: Math.max(1, roomAdults),
                children: roomChildren,
                nightlyRate,
                specialRequests: combinedSpecialRequests,
                createdByUserId: null,
              },
            });
          }

          await tx.bookingPaymentEvent.create({
            data: {
              organizationId: property.organizationId,
              propertyId: property.id,
              bookingGroupId: group.id,
              eventType: BookingPaymentEventType.ORDER_RESERVED,
              amount: groupTotalAmount,
              currency: property.currency,
              payloadSummary: {
                groupReference,
                roomCount: dto.rooms,
                nights: stay.nights,
                checkInDate: stay.checkInDate,
                checkOutDate: stay.checkOutDate,
              },
            },
          });

          await this.auditService.log(
            {
              organizationId: property.organizationId,
              propertyId: property.id,
              actorUserId: null,
              action: 'ONLINE_BOOKING_GROUP_CREATED',
              entityType: 'BookingGroup',
              entityId: group.id,
              metadata: {
                groupReference,
                roomTypeCode: roomType.code,
                roomCount: dto.rooms,
                nights: stay.nights,
                totalAmount: groupTotalAmount.toFixed(2),
                currency: property.currency,
              },
              ipAddress: meta.ipAddress,
              userAgent: meta.userAgent,
            },
            tx,
          );

          return group.id;
        });
      } catch (err) {
        if (isPostgresExclusionViolation(err)) {
          throw new ConflictException(
            'Selected room availability changed concurrently; please search again',
          );
        }
        throw err;
      }
    });

    const created = await this.prisma.bookingGroup.findUniqueOrThrow({
      where: { id: createdGroupId },
      include: {
        bookings: {
          orderBy: { bookingNumber: 'asc' },
          include: {
            roomType: { select: { code: true, name: true } },
            room: { select: { roomNumber: true } },
          },
        },
        paymentAttempts: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });

    this.realtimeGateway.emitToProperty(property.id, 'booking:updated', {
      bookingGroupId: created.id,
      status: BookingStatus.PENDING_PAYMENT,
    });

    return {
      idempotentReplay: false,
      confirmationCode: rawConfirmationCode,
      bookingGroup: this.serializeBookingGroup(created, property),
    };
  }

  /**
   * Initiates or retries online payment for a BookingGroup without creating duplicate bookings.
   * Handles ORDER_CREATION_UNCERTAIN safely without creating duplicate provider orders.
   */
  async initiatePaymentAttempt(groupReference: string, dto: InitiateBookingPaymentDto) {
    // 1. Authenticate group caller first
    const groupAuth = await this.authenticateGroupCaller(
      groupReference,
      dto.email,
      dto.confirmationCode,
    );

    // 2. Fail fast with 503 if payment gateway is not configured
    const providerName = this.paymentGateway.getProviderName();
    const attemptIdempotencyKey = dto.idempotencyKey.trim();

    // 3. Short locked DB transaction #1: check idempotency, hold status, or reconcile existing UNCERTAIN attempt
    const step1 = await runWithLockRetry(async () => {
      const preChildren = await this.prisma.booking.findMany({
        where: { bookingGroupId: groupAuth.id },
        select: { roomId: true },
      });
      const preRoomIds = Array.from(new Set(preChildren.map((c) => c.roomId))).sort();

      return this.prisma.$transaction(async (tx) => {
        await lockRoomsAsc(tx, groupAuth.organizationId, groupAuth.propertyId, preRoomIds);
        const group = await lockBookingGroupRow(
          tx,
          groupAuth.organizationId,
          groupAuth.propertyId,
          groupAuth.id,
        );
        if (!group) {
          throw new NotFoundException('Reservation not found');
        }

        const lockedBookings = await lockBookingsForGroupAsc(
          tx,
          group.organization_id,
          group.property_id,
          group.id,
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
          group.organization_id,
          group.property_id,
          group.id,
        );

        const existingByKey = lockedAttempts.find(
          (a) => a.idempotency_key === attemptIdempotencyKey,
        );
        if (existingByKey && existingByKey.status !== BookingPaymentStatus.ORDER_CREATION_UNCERTAIN) {
          return {
            action: 'RETURN_EXISTING' as const,
            attempt: existingByKey,
            group,
          };
        }

        if (
          lockedAttempts.some((a) => a.status === BookingPaymentStatus.VERIFIED)
        ) {
          throw new ConflictException('This reservation is already paid and confirmed');
        }

        const now = new Date();
        const holdValid =
          lockedBookings.length === group.room_count &&
          lockedBookings.every(
            (b) =>
              b.status === BookingStatus.PENDING_PAYMENT &&
              b.payment_expires_at !== null &&
              b.payment_expires_at > now,
          );

        if (!holdValid) {
          throw new ConflictException(
            'Reservation hold has expired or been cancelled; payment cannot be initiated',
          );
        }

        const uncertainAttempt = lockedAttempts.find(
          (a) => a.status === BookingPaymentStatus.ORDER_CREATION_UNCERTAIN,
        );
        if (uncertainAttempt) {
          return {
            action: 'RECONCILE_UNCERTAIN' as const,
            attempt: uncertainAttempt,
            group,
          };
        }

        const activePending = lockedAttempts.find(
          (a) => a.status === BookingPaymentStatus.PENDING,
        );
        if (activePending) {
          if (activePending.provider_order_id) {
            return {
              action: 'RETURN_EXISTING' as const,
              attempt: activePending,
              group,
            };
          }
          return {
            action: 'CALL_CREATE_ORDER' as const,
            attempt: activePending,
            group,
          };
        }

        const createdAttempt = await tx.bookingPaymentAttempt.create({
          data: {
            organizationId: group.organization_id,
            propertyId: group.property_id,
            bookingGroupId: group.id,
            idempotencyKey: attemptIdempotencyKey,
            provider: providerName,
            method: dto.method,
            amount: group.total_amount,
            currency: group.currency,
            status: BookingPaymentStatus.PENDING,
          },
        });

        return {
          action: 'CALL_CREATE_ORDER' as const,
          attempt: {
            id: createdAttempt.id,
            booking_group_id: createdAttempt.bookingGroupId,
            idempotency_key: createdAttempt.idempotencyKey,
            provider: createdAttempt.provider,
            provider_order_id: createdAttempt.providerOrderId,
            provider_payment_id: createdAttempt.providerPaymentId,
            method: createdAttempt.method,
            amount: createdAttempt.amount,
            currency: createdAttempt.currency,
            captured_amount: createdAttempt.capturedAmount,
            captured_currency: createdAttempt.capturedCurrency,
            refunded_amount: createdAttempt.refundedAmount,
            status: createdAttempt.status,
            verified_at: createdAttempt.verifiedAt,
            refunded_at: createdAttempt.refundedAt,
          },
          group,
        };
      });
    });

    if (step1.action === 'RETURN_EXISTING') {
      return {
        idempotentReplay: true,
        attempt: this.serializePaymentAttempt(step1.attempt),
      };
    }

    // Handle ORDER_CREATION_UNCERTAIN recovery strictly without generating a new idempotency key
    if (step1.action === 'RECONCILE_UNCERTAIN') {
      const supportsLookup = this.paymentGateway.supportsOrderLookup();
      const supportsIdem = this.paymentGateway.supportsCreateOrderIdempotency();

      if (!supportsLookup && !supportsIdem) {
        throw new ConflictException(
          'Previous payment order status is uncertain and requires reconciliation; new payment order creation is blocked',
        );
      }

      if (supportsLookup) {
        const lookup = await this.paymentGateway.lookupOrderByIdempotencyKey(
          step1.attempt.idempotency_key,
        );
        if (lookup.found) {
          const recovered = await this.markAttemptRecovered(
            step1.group,
            step1.attempt.id,
            lookup.providerOrderId,
          );
          return {
            idempotentReplay: true,
            reconciled: true,
            attempt: this.serializePaymentAttempt(recovered),
          };
        }
        if (!lookup.confirmedAbsent) {
          throw new ConflictException(
            'Unable to confirm previous payment order status with gateway; manual reconciliation required',
          );
        }
        // Only if gateway explicitly confirmed absent do we retry createOrder using the SAME preserved idempotencyKey
      }
      // If supportsCreateOrderIdempotency(), fall through to createOrder using step1.attempt.idempotency_key
    }

    const gatewayOutcome = await this.paymentGateway.createOrder({
      attemptId: step1.attempt.id,
      bookingGroupId: step1.group.id,
      groupReference: step1.group.group_reference,
      propertyId: step1.group.property_id,
      amount: new Prisma.Decimal(step1.attempt.amount).toFixed(2),
      currency: step1.attempt.currency,
      method: dto.method,
      idempotencyKey: step1.attempt.idempotency_key,
    });

    const updatedAttempt = await runWithLockRetry(async () => {
      const preChildren = await this.prisma.booking.findMany({
        where: { bookingGroupId: step1.group.id },
        select: { roomId: true },
      });
      const preRoomIds = Array.from(new Set(preChildren.map((c) => c.roomId))).sort();

      return this.prisma.$transaction(async (tx) => {
        await lockRoomsAsc(tx, step1.group.organization_id, step1.group.property_id, preRoomIds);
        await lockBookingGroupRow(
          tx,
          step1.group.organization_id,
          step1.group.property_id,
          step1.group.id,
        );
        await lockBookingsForGroupAsc(
          tx,
          step1.group.organization_id,
          step1.group.property_id,
          step1.group.id,
        );
        const attempts = await lockAttemptsForGroupAsc(
          tx,
          step1.group.organization_id,
          step1.group.property_id,
          step1.group.id,
        );
        const current = attempts.find((a) => a.id === step1.attempt.id);
        if (!current) {
          throw new NotFoundException('Payment attempt not found');
        }

        // Preserve verified/refunded/expired states if a webhook won the race during external call
        if (
          current.status !== BookingPaymentStatus.PENDING &&
          current.status !== BookingPaymentStatus.ORDER_CREATION_UNCERTAIN
        ) {
          return current;
        }

        if (gatewayOutcome.outcome === 'CREATED') {
          const isRecovery =
            current.status === BookingPaymentStatus.ORDER_CREATION_UNCERTAIN;
          const updated = await tx.bookingPaymentAttempt.update({
            where: { id: current.id },
            data: {
              providerOrderId: gatewayOutcome.providerOrderId,
              status: BookingPaymentStatus.PENDING,
            },
          });

          await tx.bookingPaymentEvent.create({
            data: {
              organizationId: step1.group.organization_id,
              propertyId: step1.group.property_id,
              bookingGroupId: step1.group.id,
              attemptId: current.id,
              eventType: isRecovery
                ? BookingPaymentEventType.ORDER_RECOVERED
                : BookingPaymentEventType.ORDER_CREATED,
              provider: gatewayOutcome.provider,
              amount: new Prisma.Decimal(current.amount),
              currency: current.currency,
              payloadSummary: {
                providerOrderId: gatewayOutcome.providerOrderId,
              },
            },
          });
          return updated;
        }

        if (gatewayOutcome.outcome === 'REJECTED') {
          const updated = await tx.bookingPaymentAttempt.update({
            where: { id: current.id },
            data: {
              status: BookingPaymentStatus.FAILED,
              failureReason: gatewayOutcome.reason.slice(0, 255),
            },
          });

          await tx.bookingPaymentEvent.create({
            data: {
              organizationId: step1.group.organization_id,
              propertyId: step1.group.property_id,
              bookingGroupId: step1.group.id,
              attemptId: current.id,
              eventType: BookingPaymentEventType.ORDER_CREATION_FAILED,
              provider: gatewayOutcome.provider,
              amount: new Prisma.Decimal(current.amount),
              currency: current.currency,
              payloadSummary: { reason: gatewayOutcome.reason.slice(0, 255) },
            },
          });
          return updated;
        }

        // UNCERTAIN (timeout / 5xx): NEVER mark FAILED and NEVER discard idempotencyKey
        const updated = await tx.bookingPaymentAttempt.update({
          where: { id: current.id },
          data: {
            status: BookingPaymentStatus.ORDER_CREATION_UNCERTAIN,
            failureReason: gatewayOutcome.reason.slice(0, 255),
          },
        });

        await tx.bookingPaymentEvent.create({
          data: {
            organizationId: step1.group.organization_id,
            propertyId: step1.group.property_id,
            bookingGroupId: step1.group.id,
            attemptId: current.id,
            eventType: BookingPaymentEventType.ORDER_CREATION_UNCERTAIN,
            provider: gatewayOutcome.provider,
            amount: new Prisma.Decimal(current.amount),
            currency: current.currency,
            payloadSummary: {
              reason: gatewayOutcome.reason.slice(0, 255),
              preservedIdempotencyKey: current.idempotency_key,
            },
          },
        });
        return updated;
      });
    });

    return {
      idempotentReplay: false,
      gatewayOutcome: gatewayOutcome.outcome,
      attempt: this.serializePaymentAttempt(updatedAttempt),
    };
  }

  /**
   * Verified gateway webhook handler (payments & refunds).
   * Signature & raw body validation run BEFORE opening any DB mutation transaction.
   */
  async handlePaymentWebhook(
    providerParam: string,
    headers: Record<string, string | string[] | undefined>,
    rawBody: Buffer | undefined,
  ) {
    const verifiedEvent = this.paymentGateway.verifyWebhookSignatureAndParse(
      providerParam,
      headers,
      rawBody,
    );

    if (!verifiedEvent.providerEventId?.trim()) {
      throw new BadRequestException('providerEventId is required for webhook deduplication');
    }

    if (verifiedEvent.kind === 'PAYMENT') {
      return this.processPaymentWebhookEvent(verifiedEvent);
    }

    return this.processRefundWebhookEvent(verifiedEvent);
  }

  async lookupBookingGroup(dto: PublicBookingLookupDto) {
    const group = await this.authenticateGroupCaller(
      dto.bookingReference,
      dto.email,
      dto.confirmationCode,
    );

    await this.bookingExpiryService.expireSingleBookingGroup(
      group.organizationId,
      group.propertyId,
      group.id,
    );

    const hydrated = await this.prisma.bookingGroup.findUniqueOrThrow({
      where: { id: group.id },
      include: {
        property: {
          select: {
            id: true,
            name: true,
            code: true,
            currency: true,
            timezone: true,
            address: true,
            phone: true,
            email: true,
          },
        },
        bookings: {
          orderBy: { bookingNumber: 'asc' },
          include: {
            roomType: { select: { code: true, name: true } },
            room: { select: { roomNumber: true } },
          },
        },
        paymentAttempts: {
          orderBy: { createdAt: 'desc' },
          include: {
            refunds: { orderBy: { createdAt: 'desc' } },
          },
        },
      },
    });

    return {
      property: hydrated.property,
      bookingGroup: this.serializeBookingGroup(hydrated, hydrated.property),
    };
  }

  async cancelBookingGroup(groupReference: string, dto: CancelPublicBookingDto) {
    const groupAuth = await this.authenticateGroupCaller(
      groupReference,
      dto.email,
      dto.confirmationCode,
    );
    const reason = dto.reason.trim();

    await runWithLockRetry(async () => {
      const preChildren = await this.prisma.booking.findMany({
        where: {
          bookingGroupId: groupAuth.id,
          organizationId: groupAuth.organizationId,
          propertyId: groupAuth.propertyId,
        },
        select: { roomId: true },
      });
      const preRoomIds = Array.from(new Set(preChildren.map((c) => c.roomId))).sort();

      await this.prisma.$transaction(async (tx) => {
        await lockRoomsAsc(tx, groupAuth.organizationId, groupAuth.propertyId, preRoomIds);
        const group = await lockBookingGroupRow(
          tx,
          groupAuth.organizationId,
          groupAuth.propertyId,
          groupAuth.id,
        );
        if (!group) {
          throw new NotFoundException('Reservation not found');
        }

        const lockedBookings = await lockBookingsForGroupAsc(
          tx,
          group.organization_id,
          group.property_id,
          group.id,
        );
        const lockedRoomIds = Array.from(new Set(lockedBookings.map((b) => b.room_id))).sort();
        if (
          lockedRoomIds.length !== preRoomIds.length ||
          lockedRoomIds.some((id, idx) => id !== preRoomIds[idx])
        ) {
          throw new StaleBookingRoomLockError();
        }

        const cancellable =
          lockedBookings.length > 0 &&
          lockedBookings.every(
            (b) =>
              b.status === BookingStatus.PENDING_PAYMENT ||
              b.status === BookingStatus.RESERVED,
          );

        if (!cancellable) {
          throw new ConflictException(
            'Reservation can no longer be cancelled online (checked-in, checked-out, or already cancelled)',
          );
        }

        const lockedAttempts = await lockAttemptsForGroupAsc(
          tx,
          group.organization_id,
          group.property_id,
          group.id,
        );

        await tx.booking.updateMany({
          where: {
            bookingGroupId: group.id,
            organizationId: group.organization_id,
            propertyId: group.property_id,
          },
          data: {
            status: BookingStatus.CANCELLED,
            paymentExpiresAt: null,
            cancellationReason: `Customer cancelled: ${reason}`.slice(0, 255),
          },
        });

        const verifiedAttempt = lockedAttempts.find(
          (a) => a.status === BookingPaymentStatus.VERIFIED,
        );
        if (verifiedAttempt) {
          await tx.bookingPaymentAttempt.update({
            where: { id: verifiedAttempt.id },
            data: {
              status: BookingPaymentStatus.REFUND_REQUIRED,
              refundReason: `Customer cancelled paid reservation: ${reason}`.slice(0, 255),
            },
          });

          await tx.bookingPaymentEvent.create({
            data: {
              organizationId: group.organization_id,
              propertyId: group.property_id,
              bookingGroupId: group.id,
              attemptId: verifiedAttempt.id,
              eventType: BookingPaymentEventType.CANCELLATION_REFUND_REQUIRED,
              provider: verifiedAttempt.provider,
              amount: verifiedAttempt.captured_amount ?? verifiedAttempt.amount,
              currency: verifiedAttempt.captured_currency ?? verifiedAttempt.currency,
              payloadSummary: { reason },
            },
          });
        }

        const pendingAttemptIds = lockedAttempts
          .filter((a) => a.status === BookingPaymentStatus.PENDING)
          .map((a) => a.id);

        if (pendingAttemptIds.length > 0) {
          await tx.bookingPaymentAttempt.updateMany({
            where: { id: { in: pendingAttemptIds } },
            data: { status: BookingPaymentStatus.EXPIRED },
          });
        }

        await this.auditService.log(
          {
            organizationId: group.organization_id,
            propertyId: group.property_id,
            actorUserId: null,
            action: verifiedAttempt
              ? 'ONLINE_BOOKING_CANCELLED_REFUND_REQUIRED'
              : 'ONLINE_BOOKING_CANCELLED',
            entityType: 'BookingGroup',
            entityId: group.id,
            metadata: {
              groupReference: group.group_reference,
              reason,
              refundRequired: Boolean(verifiedAttempt),
            },
          },
          tx,
        );
      });
    });

    this.realtimeGateway.emitToProperty(groupAuth.propertyId, 'booking:updated', {
      bookingGroupId: groupAuth.id,
      status: BookingStatus.CANCELLED,
    });

    return this.lookupBookingGroup({
      bookingReference: groupAuth.groupReference,
      email: dto.email,
      confirmationCode: dto.confirmationCode,
    });
  }

  private async processPaymentWebhookEvent(
    event: Extract<ReturnType<PaymentGatewayService['verifyWebhookSignatureAndParse']>, { kind: 'PAYMENT' }>,
  ) {
    const attemptLookup = await this.findAttemptForPaymentWebhook(event);
    if (!attemptLookup) {
      throw new NotFoundException('Matching payment attempt not found for webhook');
    }

    try {
      return await runWithLockRetry(async () => {
        const preChildren = await this.prisma.booking.findMany({
          where: { bookingGroupId: attemptLookup.bookingGroupId },
          select: { roomId: true },
        });
        const preRoomIds = Array.from(new Set(preChildren.map((c) => c.roomId))).sort();

        return this.prisma.$transaction(async (tx) => {
          await lockRoomsAsc(
            tx,
            attemptLookup.organizationId,
            attemptLookup.propertyId,
            preRoomIds,
          );
          const group = await lockBookingGroupRow(
            tx,
            attemptLookup.organizationId,
            attemptLookup.propertyId,
            attemptLookup.bookingGroupId,
          );
          if (!group) {
            throw new NotFoundException('Booking group not found');
          }

          const lockedBookings = await lockBookingsForGroupAsc(
            tx,
            group.organization_id,
            group.property_id,
            group.id,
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
            group.organization_id,
            group.property_id,
            group.id,
          );
          const attempt = lockedAttempts.find((a) => a.id === attemptLookup.id);
          if (!attempt) {
            throw new NotFoundException('Payment attempt not found');
          }

          // Deduplicate providerEventId inside the locked transaction
          const duplicateEvent = await tx.bookingPaymentEvent.findFirst({
            where: {
              provider: event.provider,
              providerEventId: event.providerEventId,
            },
            select: { id: true },
          });
          if (duplicateEvent) {
            return { idempotentDuplicate: true, status: attempt.status };
          }

          const now = new Date();
          const capturedAmt = new Prisma.Decimal(event.capturedAmount).toDecimalPlaces(2);
          const capturedCurr = event.capturedCurrency.trim().toUpperCase();
          const expectedAmt = new Prisma.Decimal(group.total_amount).toDecimalPlaces(2);
          const expectedCurr = group.currency.trim().toUpperCase();

          if (event.status === 'FAILED') {
            if (
              attempt.status === BookingPaymentStatus.PENDING ||
              attempt.status === BookingPaymentStatus.ORDER_CREATION_UNCERTAIN
            ) {
              await tx.bookingPaymentAttempt.update({
                where: { id: attempt.id },
                data: {
                  status: BookingPaymentStatus.FAILED,
                  failureReason: (event.failureReason || 'Payment failed at gateway').slice(0, 255),
                },
              });
            }

            await tx.bookingPaymentEvent.create({
              data: {
                organizationId: group.organization_id,
                propertyId: group.property_id,
                bookingGroupId: group.id,
                attemptId: attempt.id,
                eventType: BookingPaymentEventType.CALLBACK_FAILED,
                provider: event.provider,
                providerEventId: event.providerEventId,
                amount: capturedAmt,
                currency: capturedCurr,
              },
            });

            return { idempotentDuplicate: false, status: BookingPaymentStatus.FAILED };
          }

          // Already verified on same attempt
          if (attempt.status === BookingPaymentStatus.VERIFIED) {
            await tx.bookingPaymentEvent.create({
              data: {
                organizationId: group.organization_id,
                propertyId: group.property_id,
                bookingGroupId: group.id,
                attemptId: attempt.id,
                eventType: BookingPaymentEventType.CALLBACK_VERIFIED,
                provider: event.provider,
                providerEventId: event.providerEventId,
                amount: capturedAmt,
                currency: capturedCurr,
                payloadSummary: { note: 'Attempt already verified; idempotent replay' },
              },
            });
            return { idempotentDuplicate: true, status: BookingPaymentStatus.VERIFIED };
          }

          const anotherVerifiedExists = lockedAttempts.some(
            (a) => a.id !== attempt.id && a.status === BookingPaymentStatus.VERIFIED,
          );
          if (anotherVerifiedExists) {
            await tx.bookingPaymentAttempt.update({
              where: { id: attempt.id },
              data: {
                status: BookingPaymentStatus.REFUND_REQUIRED,
                providerPaymentId: event.providerPaymentId,
                capturedAmount: capturedAmt,
                capturedCurrency: capturedCurr,
                verifiedAt: now,
                refundReason: 'Duplicate payment captured for already-paid booking group',
              },
            });
            await tx.bookingPaymentEvent.create({
              data: {
                organizationId: group.organization_id,
                propertyId: group.property_id,
                bookingGroupId: group.id,
                attemptId: attempt.id,
                eventType: BookingPaymentEventType.DUPLICATE_PAYMENT_REFUND_REQUIRED,
                provider: event.provider,
                providerEventId: event.providerEventId,
                amount: capturedAmt,
                currency: capturedCurr,
                payloadSummary: { providerPaymentId: event.providerPaymentId },
              },
            });
            return { idempotentDuplicate: false, status: BookingPaymentStatus.REFUND_REQUIRED };
          }

          // Partial, excess, or currency mismatch capture -> NEVER confirm booking; require refund
          if (!capturedAmt.equals(expectedAmt) || capturedCurr !== expectedCurr) {
            await tx.bookingPaymentAttempt.update({
              where: { id: attempt.id },
              data: {
                status: BookingPaymentStatus.REFUND_REQUIRED,
                providerPaymentId: event.providerPaymentId,
                capturedAmount: capturedAmt,
                capturedCurrency: capturedCurr,
                verifiedAt: now,
                refundReason: `Captured ${capturedCurr} ${capturedAmt.toFixed(2)} mismatched expected ${expectedCurr} ${expectedAmt.toFixed(2)}`,
              },
            });
            await tx.bookingPaymentEvent.create({
              data: {
                organizationId: group.organization_id,
                propertyId: group.property_id,
                bookingGroupId: group.id,
                attemptId: attempt.id,
                eventType: BookingPaymentEventType.AMOUNT_MISMATCH_REFUND_REQUIRED,
                provider: event.provider,
                providerEventId: event.providerEventId,
                amount: capturedAmt,
                currency: capturedCurr,
                payloadSummary: {
                  expectedAmount: expectedAmt.toFixed(2),
                  expectedCurrency: expectedCurr,
                  providerPaymentId: event.providerPaymentId,
                },
              },
            });
            return { idempotentDuplicate: false, status: BookingPaymentStatus.REFUND_REQUIRED };
          }

          const allHoldActive =
            lockedBookings.length === group.room_count &&
            lockedBookings.every(
              (b) =>
                b.status === BookingStatus.PENDING_PAYMENT &&
                b.payment_expires_at !== null &&
                b.payment_expires_at > now,
            );

          // Late payment after expiry/cancellation -> NEVER confirm stay; require refund
          if (!allHoldActive) {
            await tx.booking.updateMany({
              where: {
                bookingGroupId: group.id,
                organizationId: group.organization_id,
                propertyId: group.property_id,
                status: BookingStatus.PENDING_PAYMENT,
              },
              data: {
                status: BookingStatus.CANCELLED,
                paymentExpiresAt: null,
                cancellationReason: 'Online payment hold expired before capture confirmation',
              },
            });

            await tx.bookingPaymentAttempt.update({
              where: { id: attempt.id },
              data: {
                status: BookingPaymentStatus.REFUND_REQUIRED,
                providerPaymentId: event.providerPaymentId,
                capturedAmount: capturedAmt,
                capturedCurrency: capturedCurr,
                verifiedAt: now,
                refundReason: 'Late payment captured after hold expiry or cancellation',
              },
            });

            await tx.bookingPaymentEvent.create({
              data: {
                organizationId: group.organization_id,
                propertyId: group.property_id,
                bookingGroupId: group.id,
                attemptId: attempt.id,
                eventType: BookingPaymentEventType.LATE_PAYMENT_REFUND_REQUIRED,
                provider: event.provider,
                providerEventId: event.providerEventId,
                amount: capturedAmt,
                currency: capturedCurr,
                payloadSummary: { providerPaymentId: event.providerPaymentId },
              },
            });

            await this.auditService.log(
              {
                organizationId: group.organization_id,
                propertyId: group.property_id,
                actorUserId: null,
                action: 'ONLINE_PAYMENT_LATE_REFUND_REQUIRED',
                entityType: 'BookingPaymentAttempt',
                entityId: attempt.id,
                metadata: {
                  groupReference: group.group_reference,
                  capturedAmount: capturedAmt.toFixed(2),
                  capturedCurrency: capturedCurr,
                },
              },
              tx,
            );

            return { idempotentDuplicate: false, status: BookingPaymentStatus.REFUND_REQUIRED };
          }

          // Full verified capture within active hold -> atomically confirm all child bookings
          await tx.bookingPaymentAttempt.update({
            where: { id: attempt.id },
            data: {
              status: BookingPaymentStatus.VERIFIED,
              providerPaymentId: event.providerPaymentId,
              capturedAmount: capturedAmt,
              capturedCurrency: capturedCurr,
              verifiedAt: now,
            },
          });

          const promoted = await tx.booking.updateMany({
            where: {
              bookingGroupId: group.id,
              organizationId: group.organization_id,
              propertyId: group.property_id,
              status: BookingStatus.PENDING_PAYMENT,
            },
            data: {
              status: BookingStatus.RESERVED,
              paymentExpiresAt: null,
            },
          });

          if (promoted.count !== group.room_count) {
            throw new Error(
              `Atomic booking group promotion mismatch: expected ${group.room_count}, updated ${promoted.count}`,
            );
          }

          await tx.bookingPaymentEvent.create({
            data: {
              organizationId: group.organization_id,
              propertyId: group.property_id,
              bookingGroupId: group.id,
              attemptId: attempt.id,
              eventType: BookingPaymentEventType.CALLBACK_VERIFIED,
              provider: event.provider,
              providerEventId: event.providerEventId,
              amount: capturedAmt,
              currency: capturedCurr,
              payloadSummary: {
                providerPaymentId: event.providerPaymentId,
                confirmedRooms: promoted.count,
              },
            },
          });

          await this.auditService.log(
            {
              organizationId: group.organization_id,
              propertyId: group.property_id,
              actorUserId: null,
              action: 'ONLINE_BOOKING_PAYMENT_VERIFIED',
              entityType: 'BookingGroup',
              entityId: group.id,
              metadata: {
                groupReference: group.group_reference,
                confirmedRooms: promoted.count,
                capturedAmount: capturedAmt.toFixed(2),
                capturedCurrency: capturedCurr,
              },
            },
            tx,
          );

          return { idempotentDuplicate: false, status: BookingPaymentStatus.VERIFIED };
        });
      });
    } catch (err) {
      if (isUniqueConstraintViolation(err, 'booking_payment_events_provider_event_uidx')) {
        return { idempotentDuplicate: true, status: BookingPaymentStatus.VERIFIED };
      }
      throw err;
    }
  }

  private async processRefundWebhookEvent(
    event: Extract<ReturnType<PaymentGatewayService['verifyWebhookSignatureAndParse']>, { kind: 'REFUND' }>,
  ) {
    const refundLookup = await this.prisma.bookingPaymentRefund.findFirst({
      where: {
        provider: event.provider,
        OR: [
          { refundProviderId: event.refundProviderId },
          ...(event.refundIdempotencyKey ? [{ idempotencyKey: event.refundIdempotencyKey }] : []),
          { attempt: { provider: event.provider, providerPaymentId: event.providerPaymentId } },
        ],
      },
      select: {
        id: true,
        organizationId: true,
        propertyId: true,
        bookingGroupId: true,
        attemptId: true,
      },
    });

    if (!refundLookup) {
      throw new NotFoundException('Matching refund record not found for refund webhook');
    }

    try {
      return await runWithLockRetry(async () => {
        const preChildren = await this.prisma.booking.findMany({
          where: { bookingGroupId: refundLookup.bookingGroupId },
          select: { roomId: true },
        });
        const preRoomIds = Array.from(new Set(preChildren.map((c) => c.roomId))).sort();

        return this.prisma.$transaction(async (tx) => {
          await lockRoomsAsc(
            tx,
            refundLookup.organizationId,
            refundLookup.propertyId,
            preRoomIds,
          );
          const group = await lockBookingGroupRow(
            tx,
            refundLookup.organizationId,
            refundLookup.propertyId,
            refundLookup.bookingGroupId,
          );
          if (!group) {
            throw new NotFoundException('Booking group not found');
          }
          await lockBookingsForGroupAsc(
            tx,
            group.organization_id,
            group.property_id,
            group.id,
          );
          const lockedAttempts = await lockAttemptsForGroupAsc(
            tx,
            group.organization_id,
            group.property_id,
            group.id,
          );
          const attempt = lockedAttempts.find((a) => a.id === refundLookup.attemptId);
          if (!attempt) {
            throw new NotFoundException('Payment attempt not found');
          }

          const duplicateEvent = await tx.bookingPaymentEvent.findFirst({
            where: {
              provider: event.provider,
              providerEventId: event.providerEventId,
            },
            select: { id: true },
          });
          if (duplicateEvent) {
            return { idempotentDuplicate: true, status: attempt.status };
          }

          const lockedRefunds = await tx.$queryRaw<
            Array<{
              id: string;
              amount: Prisma.Decimal;
              currency: string;
              status: BookingPaymentRefundStatus;
            }>
          >`
            SELECT id, amount, currency, status
            FROM booking_payment_refunds
            WHERE attempt_id = ${attempt.id}::uuid
              AND organization_id = ${group.organization_id}::uuid
              AND property_id = ${group.property_id}::uuid
            ORDER BY id ASC
            FOR UPDATE
          `;

          const targetRefund = lockedRefunds.find((r) => r.id === refundLookup.id);
          if (!targetRefund) {
            throw new NotFoundException('Refund record not found');
          }

          const webhookAmt = new Prisma.Decimal(event.refundedAmount).toDecimalPlaces(2);
          const webhookCurr = event.refundedCurrency.trim().toUpperCase();

          if (event.status === 'FAILED') {
            if (targetRefund.status === BookingPaymentRefundStatus.PENDING) {
              await tx.bookingPaymentRefund.update({
                where: { id: targetRefund.id },
                data: {
                  status: BookingPaymentRefundStatus.FAILED,
                  failureReason: (event.failureReason || 'Refund failed at gateway').slice(0, 255),
                },
              });
            }

            await tx.bookingPaymentEvent.create({
              data: {
                organizationId: group.organization_id,
                propertyId: group.property_id,
                bookingGroupId: group.id,
                attemptId: attempt.id,
                eventType: BookingPaymentEventType.REFUND_FAILED,
                provider: event.provider,
                providerEventId: event.providerEventId,
                amount: webhookAmt,
                currency: webhookCurr,
                payloadSummary: {
                  refundRecordId: targetRefund.id,
                  refundProviderId: event.refundProviderId,
                },
              },
            });

            return { idempotentDuplicate: false, status: attempt.status };
          }

          if (targetRefund.status === BookingPaymentRefundStatus.CONFIRMED) {
            await tx.bookingPaymentEvent.create({
              data: {
                organizationId: group.organization_id,
                propertyId: group.property_id,
                bookingGroupId: group.id,
                attemptId: attempt.id,
                eventType: BookingPaymentEventType.REFUND_CONFIRMED,
                provider: event.provider,
                providerEventId: event.providerEventId,
                amount: webhookAmt,
                currency: webhookCurr,
                payloadSummary: { note: 'Refund already confirmed; idempotent replay' },
              },
            });
            return { idempotentDuplicate: true, status: attempt.status };
          }

          if (
            !webhookAmt.equals(targetRefund.amount) ||
            webhookCurr !== targetRefund.currency.trim().toUpperCase()
          ) {
            await tx.bookingPaymentEvent.create({
              data: {
                organizationId: group.organization_id,
                propertyId: group.property_id,
                bookingGroupId: group.id,
                attemptId: attempt.id,
                eventType: BookingPaymentEventType.REFUND_AMOUNT_MISMATCH,
                provider: event.provider,
                providerEventId: event.providerEventId,
                amount: webhookAmt,
                currency: webhookCurr,
                payloadSummary: {
                  refundRecordId: targetRefund.id,
                  expectedAmount: new Prisma.Decimal(targetRefund.amount).toFixed(2),
                  expectedCurrency: targetRefund.currency,
                },
              },
            });
            throw new ConflictException('Refund webhook amount or currency mismatch');
          }

          const now = new Date();
          await tx.bookingPaymentRefund.update({
            where: { id: targetRefund.id },
            data: {
              status: BookingPaymentRefundStatus.CONFIRMED,
              refundProviderId: event.refundProviderId,
              confirmedAt: now,
            },
          });

          const totalConfirmed = lockedRefunds
            .filter(
              (r) =>
                r.status === BookingPaymentRefundStatus.CONFIRMED || r.id === targetRefund.id,
            )
            .reduce((sum, r) => sum.plus(r.amount), new Prisma.Decimal(0))
            .toDecimalPlaces(2);

          const capturedCap = new Prisma.Decimal(
            attempt.captured_amount ?? attempt.amount,
          ).toDecimalPlaces(2);

          if (totalConfirmed.greaterThan(capturedCap)) {
            throw new ConflictException('Refund confirmation exceeds captured payment amount');
          }

          const fullyRefunded = totalConfirmed.equals(capturedCap);
          await tx.bookingPaymentAttempt.update({
            where: { id: attempt.id },
            data: {
              refundedAmount: totalConfirmed,
              ...(fullyRefunded
                ? {
                    status: BookingPaymentStatus.REFUNDED,
                    refundedAt: now,
                  }
                : {}),
            },
          });

          await tx.bookingPaymentEvent.create({
            data: {
              organizationId: group.organization_id,
              propertyId: group.property_id,
              bookingGroupId: group.id,
              attemptId: attempt.id,
              eventType: BookingPaymentEventType.REFUND_CONFIRMED,
              provider: event.provider,
              providerEventId: event.providerEventId,
              amount: webhookAmt,
              currency: webhookCurr,
              payloadSummary: {
                refundRecordId: targetRefund.id,
                refundProviderId: event.refundProviderId,
                totalRefunded: totalConfirmed.toFixed(2),
                fullyRefunded,
              },
            },
          });

          await this.auditService.log(
            {
              organizationId: group.organization_id,
              propertyId: group.property_id,
              actorUserId: null,
              action: 'ONLINE_PAYMENT_REFUND_WEBHOOK_CONFIRMED',
              entityType: 'BookingPaymentAttempt',
              entityId: attempt.id,
              metadata: {
                refundProviderId: event.refundProviderId,
                totalRefunded: totalConfirmed.toFixed(2),
                fullyRefunded,
              },
            },
            tx,
          );

          return {
            idempotentDuplicate: false,
            status: fullyRefunded
              ? BookingPaymentStatus.REFUNDED
              : BookingPaymentStatus.REFUND_REQUIRED,
          };
        });
      });
    } catch (err) {
      if (isUniqueConstraintViolation(err, 'booking_payment_events_provider_event_uidx')) {
        return { idempotentDuplicate: true, status: BookingPaymentStatus.REFUNDED };
      }
      throw err;
    }
  }

  private async findAttemptForPaymentWebhook(
    event: Extract<ReturnType<PaymentGatewayService['verifyWebhookSignatureAndParse']>, { kind: 'PAYMENT' }>,
  ) {
    if (event.attemptId) {
      const byId = await this.prisma.bookingPaymentAttempt.findFirst({
        where: { id: event.attemptId, provider: event.provider },
        select: { id: true, organizationId: true, propertyId: true, bookingGroupId: true },
      });
      if (byId) return byId;
    }

    if (event.providerOrderId) {
      const byOrder = await this.prisma.bookingPaymentAttempt.findFirst({
        where: { provider: event.provider, providerOrderId: event.providerOrderId },
        select: { id: true, organizationId: true, propertyId: true, bookingGroupId: true },
      });
      if (byOrder) return byOrder;
    }

    if (event.idempotencyKey) {
      const byIdem = await this.prisma.bookingPaymentAttempt.findFirst({
        where: { provider: event.provider, idempotencyKey: event.idempotencyKey },
        select: { id: true, organizationId: true, propertyId: true, bookingGroupId: true },
      });
      if (byIdem) return byIdem;
    }

    return null;
  }

  private async markAttemptRecovered(
    group: { id: string; organization_id: string; property_id: string },
    attemptId: string,
    providerOrderId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.bookingPaymentAttempt.update({
        where: { id: attemptId },
        data: {
          status: BookingPaymentStatus.PENDING,
          providerOrderId,
        },
      });
      await tx.bookingPaymentEvent.create({
        data: {
          organizationId: group.organization_id,
          propertyId: group.property_id,
          bookingGroupId: group.id,
          attemptId,
          eventType: BookingPaymentEventType.ORDER_RECOVERED,
          provider: updated.provider,
          amount: updated.amount,
          currency: updated.currency,
          payloadSummary: { providerOrderId },
        },
      });
      return updated;
    });
  }

  private async resolveHotelProperty(propertyId?: string) {
    const property = await this.prisma.property.findFirst({
      where: {
        isActive: true,
        organization: { isActive: true },
        ...(propertyId ? { id: propertyId } : {}),
      },
      orderBy: [{ createdAt: 'asc' }],
      select: {
        id: true,
        organizationId: true,
        name: true,
        code: true,
        type: true,
        currency: true,
        timezone: true,
        address: true,
        phone: true,
        email: true,
      },
    });

    if (!property) {
      throw new NotFoundException('Active hotel property not found');
    }
    if (property.type === PropertyType.RESTAURANT) {
      throw new BadRequestException('Selected property does not support hotel room bookings');
    }
    return property;
  }

  private async resolveOrCreateGuestSafe(
    organizationId: string,
    input: { firstName: string; lastName: string; email: string; phone: string },
  ): Promise<string> {
    const findExisting = () =>
      this.prisma.guest.findFirst({
        where: {
          organizationId,
          email: { equals: input.email, mode: 'insensitive' },
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          phone: true,
        },
      });

    const assertIdentityMatches = (existing: {
      id: string;
      firstName: string;
      lastName: string;
      phone: string | null;
    }) => {
      const sameName =
        existing.firstName.trim().toLowerCase() === input.firstName.toLowerCase() &&
        existing.lastName.trim().toLowerCase() === input.lastName.toLowerCase();

      let samePhone = true;
      if (existing.phone) {
        const storedDigits = normalizePhoneDigits(existing.phone);
        const inputDigits = normalizePhoneDigits(input.phone);
        if (storedDigits.length >= 6 && inputDigits.length >= 6) {
          samePhone = storedDigits === inputDigits || storedDigits.endsWith(inputDigits.slice(-7));
        }
      }

      return existing.id;
    };

    const existing = await findExisting();
    if (existing) {
      return assertIdentityMatches(existing);
    }

    try {
      const created = await this.prisma.guest.create({
        data: {
          organizationId,
          firstName: input.firstName,
          lastName: input.lastName,
          email: input.email,
          phone: input.phone,
        },
        select: { id: true },
      });
      return created.id;
    } catch (err) {
      if (isUniqueConstraintViolation(err, 'guests_org_email_unique_idx') || isUniqueConstraintViolation(err)) {
        const winner = await findExisting();
        if (winner) {
          return assertIdentityMatches(winner);
        }
      }
      throw err;
    }
  }

  private async authenticateGroupCaller(
    reference: string,
    email: string,
    confirmationCode: string,
  ) {
    const refNormalized = reference.trim().toUpperCase();
    const emailNormalized = email.trim().toLowerCase();
    const codeHash = sha256Hex(confirmationCode);

    const group = await this.prisma.bookingGroup.findFirst({
      where: {
        OR: [
          { groupReference: refNormalized },
          { bookings: { some: { bookingNumber: refNormalized } } },
        ],
      },
      include: {
        guest: { select: { email: true } },
      },
    });

    if (
      !group ||
      !group.guest.email ||
      group.guest.email.trim().toLowerCase() !== emailNormalized ||
      !timingSafeEqualStrings(group.lookupTokenHash, codeHash)
    ) {
      throw new UnauthorizedException('Invalid booking reference, email, or confirmation code');
    }

    return group;
  }

  private serializePaymentAttempt(a: {
    id: string;
    idempotency_key?: string;
    idempotencyKey?: string;
    provider: string;
    provider_order_id?: string | null;
    providerOrderId?: string | null;
    method: string;
    amount: Prisma.Decimal | string;
    currency: string;
    captured_amount?: Prisma.Decimal | null;
    capturedAmount?: Prisma.Decimal | null;
    captured_currency?: string | null;
    capturedCurrency?: string | null;
    refunded_amount?: Prisma.Decimal;
    refundedAmount?: Prisma.Decimal;
    status: BookingPaymentStatus;
    verified_at?: Date | null;
    verifiedAt?: Date | null;
    refunded_at?: Date | null;
    refundedAt?: Date | null;
    refunds?: Array<{
      id: string;
      amount: Prisma.Decimal;
      currency: string;
      status: BookingPaymentRefundStatus;
      refundProviderId: string | null;
      reason: string;
      failureReason: string | null;
      confirmedAt: Date | null;
      createdAt: Date;
    }>;
  }) {
    const amt = a.amount instanceof Prisma.Decimal ? a.amount : new Prisma.Decimal(a.amount);
    const cap = a.captured_amount ?? a.capturedAmount ?? null;
    const refAmt = a.refunded_amount ?? a.refundedAmount ?? new Prisma.Decimal(0);
    return {
      id: a.id,
      idempotencyKey: a.idempotencyKey ?? a.idempotency_key,
      provider: a.provider,
      providerOrderId: a.providerOrderId ?? a.provider_order_id ?? null,
      method: a.method,
      amount: amt.toFixed(2),
      currency: a.currency,
      capturedAmount: cap ? new Prisma.Decimal(cap).toFixed(2) : null,
      capturedCurrency: a.capturedCurrency ?? a.captured_currency ?? null,
      refundedAmount: new Prisma.Decimal(refAmt).toFixed(2),
      status: a.status,
      verifiedAt: a.verifiedAt ?? a.verified_at ?? null,
      refundedAt: a.refundedAt ?? a.refunded_at ?? null,
      ...(a.refunds
        ? {
            refunds: a.refunds.map((r) => ({
              id: r.id,
              amount: r.amount.toFixed(2),
              currency: r.currency,
              status: r.status,
              refundProviderId: r.refundProviderId,
              reason: r.reason,
              failureReason: r.failureReason,
              confirmedAt: r.confirmedAt ? r.confirmedAt.toISOString() : null,
              createdAt: r.createdAt.toISOString(),
            })),
          }
        : {}),
    };
  }

  private serializeBookingGroup(
    group: {
      id: string;
      groupReference: string;
      roomCount: number;
      totalAmount: Prisma.Decimal;
      currency: string;
      createdAt: Date;
      bookings: Array<{
        id: string;
        bookingNumber: string;
        status: BookingStatus;
        checkInDate: Date;
        checkOutDate: Date;
        paymentExpiresAt: Date | null;
        adults: number;
        children: number;
        nightlyRate: Prisma.Decimal;
        specialRequests: string | null;
        cancellationReason: string | null;
        roomType: { code: string; name: string };
        room: { roomNumber: string };
      }>;
      paymentAttempts?: Array<{
        id: string;
        provider: string;
        providerOrderId: string | null;
        method: string;
        amount: Prisma.Decimal;
        currency: string;
        capturedAmount: Prisma.Decimal | null;
        capturedCurrency: string | null;
        refundedAmount: Prisma.Decimal;
        status: BookingPaymentStatus;
        verifiedAt: Date | null;
        refundedAt: Date | null;
      }>;
    },
    property: { id: string; name: string; code: string; currency: string },
  ) {
    const first = group.bookings[0];
    const checkInDate = first ? formatDateOnly(first.checkInDate) : null;
    const checkOutDate = first ? formatDateOnly(first.checkOutDate) : null;
    const nights =
      checkInDate && checkOutDate
        ? calculateStayNightsFromDates(checkInDate, checkOutDate).nights
        : 0;

    return {
      id: group.id,
      groupReference: group.groupReference,
      propertyName: property.name,
      propertyCode: property.code,
      roomCount: group.roomCount,
      checkInDate,
      checkOutDate,
      nights,
      totalAmount: group.totalAmount.toFixed(2),
      currency: group.currency,
      createdAt: group.createdAt.toISOString(),
      bookings: group.bookings.map((b) => ({
        id: b.id,
        bookingNumber: b.bookingNumber,
        status: b.status,
        roomTypeCode: b.roomType.code,
        roomTypeName: b.roomType.name,
        assignedRoomNumber: b.status === BookingStatus.RESERVED || b.status === BookingStatus.CHECKED_IN
          ? b.room.roomNumber
          : null,
        adults: b.adults,
        children: b.children,
        nightlyRate: b.nightlyRate.toFixed(2),
        paymentExpiresAt: b.paymentExpiresAt ? b.paymentExpiresAt.toISOString() : null,
        specialRequests: b.specialRequests,
        cancellationReason: b.cancellationReason,
      })),
      paymentAttempts: (group.paymentAttempts ?? []).map((a) =>
        this.serializePaymentAttempt(a),
      ),
    };
  }

  async mockConfirmBooking(groupReference: string, dto: PublicBookingLookupDto) {
    if (!this.paymentGateway.isConfigured() || this.paymentGateway.getProviderName() !== 'mock-demo-gateway') {
      throw new BadRequestException('Mock confirmation is only enabled in mock-demo-gateway mode');
    }

    await this.lookupBookingGroup({
      bookingReference: groupReference,
      email: dto.email,
      confirmationCode: dto.confirmationCode,
    });

    const group = await this.prisma.bookingGroup.findFirst({
      where: { groupReference },
      include: { bookings: true, paymentAttempts: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    if (!group) throw new NotFoundException('Booking group not found');

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.booking.updateMany({
        where: { bookingGroupId: group.id, status: BookingStatus.PENDING_PAYMENT },
        data: { status: BookingStatus.RESERVED, paymentExpiresAt: null },
      });

      if (group.paymentAttempts[0]) {
        await tx.bookingPaymentAttempt.update({
          where: { id: group.paymentAttempts[0].id },
          data: {
            status: BookingPaymentStatus.VERIFIED,
            providerPaymentId: `MOCK-PAY-${Date.now().toString().slice(-6)}`,
            capturedAmount: group.totalAmount,
            capturedCurrency: group.currency,
            verifiedAt: now,
          },
        });
      }
    });

    return this.lookupBookingGroup({
      bookingReference: groupReference,
      email: dto.email,
      confirmationCode: dto.confirmationCode,
    });
  }

  private async resolveMealAndTaxConfig(
    propertyId: string,
    mealsCsv?: string,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const setting = await db.propertySettings.findUnique({
      where: { propertyId },
      select: { roomGstPercent: true, foodGstPercent: true },
    });
    const roomGstRate = setting?.roomGstPercent ?? new Prisma.Decimal(18);
    const foodGstRate = setting?.foodGstPercent ?? new Prisma.Decimal(5);

    const validPeriods = (mealsCsv || '')
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter((s): s is MealPeriod =>
        Object.values(MealPeriod).includes(s as MealPeriod),
      );

    if (validPeriods.length === 0) {
      return {
        mealPackages: [],
        mealSubtotalPerNightGuest: new Prisma.Decimal(0),
        roomGstRate,
        foodGstRate,
      };
    }

    const mealPackages = await db.mealPackage.findMany({
      where: {
        propertyId,
        isActive: true,
        period: { in: validPeriods },
      },
      select: {
        period: true,
        name: true,
        pricePerPersonDay: true,
      },
    });

    const mealSubtotalPerNightGuest = mealPackages.reduce(
      (sum, pkg) => sum.add(pkg.pricePerPersonDay),
      new Prisma.Decimal(0),
    );

    return {
      mealPackages,
      mealSubtotalPerNightGuest,
      roomGstRate,
      foodGstRate,
    };
  }
}
