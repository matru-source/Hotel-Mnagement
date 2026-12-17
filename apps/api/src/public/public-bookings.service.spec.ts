import {
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BookingPaymentEventType,
  BookingPaymentRefundStatus,
  BookingPaymentStatus,
  BookingStatus,
  PaymentMethod,
  Prisma,
  PropertyType,
  RoomCleaningStatus,
  RoomOccupancyStatus,
} from '@prisma/client';
import { createHash } from 'crypto';
import { AuditService } from '../audit/audit.service';
import { PaymentGatewayService } from '../payment-gateway/payment-gateway.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { BookingExpiryService } from './booking-expiry.service';
import { PublicBookingsService } from './public-bookings.service';

function sha256Upper(raw: string) {
  return createHash('sha256').update(raw.trim().toUpperCase()).digest('hex');
}

describe('PublicBookingsService', () => {
  let service: PublicBookingsService;
  let prismaMock: any;
  let configValues: Record<string, unknown>;
  let configMock: ConfigService;
  let auditMock: any;
  let paymentGatewayMock: any;
  let expiryMock: any;
  let realtimeMock: any;

  const orgId = 'org-1';
  const propId = 'prop-1';
  const rtId = 'rt-1';
  const groupId = 'grp-1';
  const groupRef = 'GRP-20281210-AA11BB';
  const rawCode = 'ABCDEF1234567890ABCDEF1234567890';
  const guestEmail = 'ada@example.com';

  beforeEach(() => {
    configValues = {
      nodeEnv: 'development',
      'onlineBooking.holdMinutes': 15,
      'onlineBooking.allowUnpaidHolds': true,
    };
    configMock = {
      get: jest.fn((key: string) => configValues[key]),
    } as unknown as ConfigService;

    prismaMock = {
      property: { findFirst: jest.fn() },
      roomType: { findFirst: jest.fn(), findMany: jest.fn() },
      room: { findMany: jest.fn() },
      guest: { findFirst: jest.fn(), create: jest.fn() },
      bookingGroup: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findUniqueOrThrow: jest.fn(),
        create: jest.fn(),
      },
      booking: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        updateMany: jest.fn(),
      },
      bookingPaymentAttempt: {
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      bookingPaymentRefund: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      bookingPaymentEvent: {
        findFirst: jest.fn(),
        create: jest.fn(),
      },
      $queryRaw: jest.fn(),
      $transaction: jest.fn(async (cb) => cb(prismaMock)),
    };

    auditMock = { log: jest.fn().mockResolvedValue(undefined) };
    paymentGatewayMock = {
      getStatus: jest.fn(() => ({ configured: false, provider: null })),
      isConfigured: jest.fn(() => false),
      getProviderName: jest.fn(() => {
        throw new ServiceUnavailableException('Online payment gateway is not configured');
      }),
      supportsOrderLookup: jest.fn(() => false),
      supportsCreateOrderIdempotency: jest.fn(() => false),
      supportsRefundIdempotency: jest.fn(() => false),
      createOrder: jest.fn(),
      lookupOrderByIdempotencyKey: jest.fn(),
      verifyWebhookSignatureAndParse: jest.fn(),
      refundPayment: jest.fn(),
    };
    expiryMock = {
      expireOverdueHolds: jest.fn().mockResolvedValue(0),
      expireSingleBookingGroup: jest.fn().mockResolvedValue(false),
    };
    realtimeMock = { emitToProperty: jest.fn() };

    service = new PublicBookingsService(
      prismaMock as unknown as PrismaService,
      configMock,
      auditMock as unknown as AuditService,
      paymentGatewayMock as unknown as PaymentGatewayService,
      expiryMock as unknown as BookingExpiryService,
      realtimeMock as unknown as RealtimeGateway,
    );
  });

  it('enforces environment-specific behavior when gateway is unconfigured', async () => {
    configValues.nodeEnv = 'production';
    configValues['onlineBooking.allowUnpaidHolds'] = true; // Must STILL be blocked in production!

    expect(service.getPaymentGatewayStatus()).toEqual({
      configured: false,
      provider: null,
      onlineHoldBookingsAllowed: false,
      mode: 'UNAVAILABLE',
    });

    await expect(
      service.createOnlineBookingGroup({
        propertyId: propId,
        roomTypeId: rtId,
        checkInDate: '2028-12-10',
        checkOutDate: '2028-12-12',
        adults: 2,
        children: 0,
        rooms: 1,
        firstName: 'Ada',
        lastName: 'Lovelace',
        email: guestEmail,
        phone: '+15551112222',
        idempotencyKey: 'idem-prod-block',
      }),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('rejects guest reuse when email matches an existing guest whose name and phone conflict', async () => {
    prismaMock.property.findFirst.mockResolvedValue({
      id: propId,
      organizationId: orgId,
      name: 'Grand Horizon',
      code: 'GHH-01',
      type: PropertyType.HOTEL,
      currency: 'USD',
      timezone: 'UTC',
    });
    prismaMock.roomType.findFirst.mockResolvedValue({
      id: rtId,
      code: 'DLX',
      name: 'Deluxe King',
      baseRate: new Prisma.Decimal('150.00'),
      maxOccupancy: 2,
    });
    prismaMock.bookingGroup.findUnique.mockResolvedValue(null);
    prismaMock.guest.findFirst.mockResolvedValue({
      id: 'guest-existing',
      firstName: 'Grace',
      lastName: 'Hopper',
      phone: '+15559990000',
    });

    await expect(
      service.createOnlineBookingGroup({
        propertyId: propId,
        roomTypeId: rtId,
        checkInDate: '2028-12-10',
        checkOutDate: '2028-12-12',
        adults: 2,
        children: 0,
        rooms: 1,
        firstName: 'Ada',
        lastName: 'Lovelace',
        email: guestEmail,
        phone: '+15551112222',
        idempotencyKey: 'idem-guest-mismatch',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('handles P2002 race on guest creation by re-fetching and validating identity', async () => {
    prismaMock.property.findFirst.mockResolvedValue({
      id: propId,
      organizationId: orgId,
      name: 'Grand Horizon',
      code: 'GHH-01',
      type: PropertyType.HOTEL,
      currency: 'USD',
      timezone: 'UTC',
    });
    prismaMock.roomType.findFirst.mockResolvedValue({
      id: rtId,
      code: 'DLX',
      name: 'Deluxe King',
      baseRate: new Prisma.Decimal('150.00'),
      maxOccupancy: 2,
    });
    prismaMock.bookingGroup.findUnique.mockResolvedValue(null);

    const p2002 = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: '6.19.3',
    });

    prismaMock.guest.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'guest-race-winner',
        firstName: 'Ada',
        lastName: 'Lovelace',
        phone: '+15551112222',
      });
    prismaMock.guest.create.mockRejectedValueOnce(p2002);

    prismaMock.room.findMany.mockResolvedValue([{ id: 'room-1' }]);
    prismaMock.$queryRaw.mockResolvedValue([
      {
        id: 'room-1',
        room_type_id: rtId,
        room_number: '101',
        occupancy_status: RoomOccupancyStatus.VACANT,
        cleaning_status: RoomCleaningStatus.CLEAN,
        is_active: true,
      },
    ]);
    prismaMock.booking.findFirst.mockResolvedValue(null);
    prismaMock.bookingGroup.create.mockResolvedValue({ id: groupId });
    prismaMock.bookingGroup.findUniqueOrThrow.mockResolvedValue({
      id: groupId,
      groupReference: groupRef,
      checkInDate: new Date('2028-12-10T00:00:00.000Z'),
      checkOutDate: new Date('2028-12-12T00:00:00.000Z'),
      nights: 2,
      adults: 2,
      children: 0,
      roomCount: 1,
      totalAmount: new Prisma.Decimal('300.00'),
      currency: 'USD',
      createdAt: new Date(),
      bookings: [],
      paymentAttempts: [],
    });

    const result = await service.createOnlineBookingGroup({
      propertyId: propId,
      roomTypeId: rtId,
      checkInDate: '2028-12-10',
      checkOutDate: '2028-12-12',
      adults: 2,
      children: 0,
      rooms: 1,
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: guestEmail,
      phone: '+15551112222',
      idempotencyKey: 'idem-race',
    });

    expect(result.idempotentReplay).toBe(false);
    expect(prismaMock.guest.create).toHaveBeenCalledTimes(1);
    expect(prismaMock.bookingGroup.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ guestId: 'guest-race-winner' }),
      }),
    );
  });

  it('uses constant-time code check for lookup and blocks unconfigured payment initiation with 503', async () => {
    prismaMock.bookingGroup.findFirst.mockResolvedValue({
      id: groupId,
      organizationId: orgId,
      propertyId: propId,
      groupReference: groupRef,
      lookupTokenHash: sha256Upper(rawCode),
      guest: { email: guestEmail },
    });

    await expect(
      service.lookupBookingGroup({
        bookingReference: groupRef,
        email: guestEmail,
        confirmationCode: 'WRONG-CODE-1234',
      }),
    ).rejects.toThrow(UnauthorizedException);

    await expect(
      service.initiatePaymentAttempt(groupRef, {
        email: guestEmail,
        confirmationCode: rawCode,
        method: PaymentMethod.CARD,
        idempotencyKey: 'pay-idem-1',
      }),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('transitions uncertain createOrder timeout to ORDER_CREATION_UNCERTAIN and blocks unsafe retries when lookup/idempotency unsupported', async () => {
    const future = new Date(Date.now() + 10 * 60_000);
    prismaMock.bookingGroup.findFirst.mockResolvedValue({
      id: groupId,
      organizationId: orgId,
      propertyId: propId,
      groupReference: groupRef,
      lookupTokenHash: sha256Upper(rawCode),
      guest: { email: guestEmail },
    });
    paymentGatewayMock.isConfigured.mockReturnValue(true);
    paymentGatewayMock.getProviderName.mockReturnValue('mock_gw');

    // Step 1: initial CALL_CREATE_ORDER, followed by Step 3 lock tx to save ORDER_CREATION_UNCERTAIN
    prismaMock.booking.findMany.mockResolvedValue([{ roomId: 'room-1' }]);
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: 'room-1' }])
      .mockResolvedValueOnce([
        {
          id: groupId,
          organization_id: orgId,
          property_id: propId,
          group_reference: groupRef,
          room_count: 1,
          total_amount: new Prisma.Decimal('300.00'),
          currency: 'USD',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'bk-1',
          room_id: 'room-1',
          status: BookingStatus.PENDING_PAYMENT,
          payment_expires_at: future,
        },
      ])
      .mockResolvedValueOnce([])
      // Step 3 locks:
      .mockResolvedValueOnce([{ id: 'room-1' }])
      .mockResolvedValueOnce([
        {
          id: groupId,
          organization_id: orgId,
          property_id: propId,
          group_reference: groupRef,
          room_count: 1,
          total_amount: new Prisma.Decimal('300.00'),
          currency: 'USD',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'bk-1',
          room_id: 'room-1',
          status: BookingStatus.PENDING_PAYMENT,
          payment_expires_at: future,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'att-1',
          booking_group_id: groupId,
          idempotency_key: 'pay-idem-1',
          provider: 'mock_gw',
          method: PaymentMethod.CARD,
          amount: new Prisma.Decimal('300.00'),
          currency: 'USD',
          refunded_amount: new Prisma.Decimal('0.00'),
          status: BookingPaymentStatus.PENDING,
        },
      ]);

    prismaMock.bookingPaymentAttempt.create.mockResolvedValue({
      id: 'att-1',
      bookingGroupId: groupId,
      idempotencyKey: 'pay-idem-1',
      provider: 'mock_gw',
      providerOrderId: null,
      providerPaymentId: null,
      method: PaymentMethod.CARD,
      amount: new Prisma.Decimal('300.00'),
      currency: 'USD',
      capturedAmount: null,
      capturedCurrency: null,
      refundedAmount: new Prisma.Decimal('0.00'),
      status: BookingPaymentStatus.PENDING,
      verifiedAt: null,
      refundedAt: null,
    });

    paymentGatewayMock.createOrder.mockResolvedValue({
      outcome: 'UNCERTAIN',
      provider: 'mock_gw',
      reason: 'Gateway socket timeout',
    });

    prismaMock.bookingPaymentAttempt.update.mockResolvedValue({
      id: 'att-1',
      status: BookingPaymentStatus.ORDER_CREATION_UNCERTAIN,
      idempotencyKey: 'pay-idem-1',
      provider: 'mock_gw',
      method: PaymentMethod.CARD,
      amount: new Prisma.Decimal('300.00'),
      currency: 'USD',
      refundedAmount: new Prisma.Decimal('0.00'),
    });

    const uncertainRes = await service.initiatePaymentAttempt(groupRef, {
      email: guestEmail,
      confirmationCode: rawCode,
      method: PaymentMethod.CARD,
      idempotencyKey: 'pay-idem-1',
    });

    expect(uncertainRes).toEqual(
      expect.objectContaining({
        idempotentReplay: false,
        gatewayOutcome: 'UNCERTAIN',
        attempt: expect.objectContaining({
          status: BookingPaymentStatus.ORDER_CREATION_UNCERTAIN,
          idempotencyKey: 'pay-idem-1',
        }),
      }),
    );

    expect(prismaMock.bookingPaymentAttempt.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'att-1' },
        data: expect.objectContaining({
          status: BookingPaymentStatus.ORDER_CREATION_UNCERTAIN,
        }),
      }),
    );

    // Retry when ORDER_CREATION_UNCERTAIN exists and neither lookup nor idempotency is supported -> 409 Conflict
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: 'room-1' }])
      .mockResolvedValueOnce([
        {
          id: groupId,
          organization_id: orgId,
          property_id: propId,
          group_reference: groupRef,
          room_count: 1,
          total_amount: new Prisma.Decimal('300.00'),
          currency: 'USD',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'bk-1',
          room_id: 'room-1',
          status: BookingStatus.PENDING_PAYMENT,
          payment_expires_at: future,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'att-1',
          booking_group_id: groupId,
          idempotency_key: 'pay-idem-1',
          provider: 'mock_gw',
          status: BookingPaymentStatus.ORDER_CREATION_UNCERTAIN,
        },
      ]);

    await expect(
      service.initiatePaymentAttempt(groupRef, {
        email: guestEmail,
        confirmationCode: rawCode,
        method: PaymentMethod.CARD,
        idempotencyKey: 'pay-idem-2',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('marks partial/excess/late webhook captures as REFUND_REQUIRED without confirming stay, and deduplicates repeat providerEventId', async () => {
    const future = new Date(Date.now() + 10 * 60_000);
    const past = new Date(Date.now() - 10 * 60_000);

    // 1. Partial capture (200.00 vs expected 300.00) -> REFUND_REQUIRED
    paymentGatewayMock.verifyWebhookSignatureAndParse.mockReturnValue({
      kind: 'PAYMENT',
      provider: 'mock_gw',
      providerEventId: 'evt-partial',
      providerOrderId: 'ord-1',
      providerPaymentId: 'pay-partial',
      status: 'CAPTURED',
      capturedAmount: '200.00',
      capturedCurrency: 'USD',
    });
    prismaMock.bookingPaymentAttempt.findFirst.mockResolvedValue({
      id: 'att-1',
      organizationId: orgId,
      propertyId: propId,
      bookingGroupId: groupId,
    });
    prismaMock.booking.findMany.mockResolvedValue([{ roomId: 'room-1' }]);
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: 'room-1' }])
      .mockResolvedValueOnce([
        {
          id: groupId,
          organization_id: orgId,
          property_id: propId,
          group_reference: groupRef,
          room_count: 1,
          total_amount: new Prisma.Decimal('300.00'),
          currency: 'USD',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'bk-1',
          room_id: 'room-1',
          status: BookingStatus.PENDING_PAYMENT,
          payment_expires_at: future,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'att-1',
          status: BookingPaymentStatus.PENDING,
          provider: 'mock_gw',
          amount: new Prisma.Decimal('300.00'),
          currency: 'USD',
        },
      ]);
    prismaMock.bookingPaymentEvent.findFirst.mockResolvedValue(null);

    const partialResult = await service.handlePaymentWebhook(
      'mock_gw',
      {},
      Buffer.from('{"event":"partial"}'),
    );
    expect(partialResult.status).toBe(BookingPaymentStatus.REFUND_REQUIRED);
    expect(prismaMock.bookingPaymentAttempt.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: BookingPaymentStatus.REFUND_REQUIRED,
          capturedAmount: expect.any(Prisma.Decimal),
        }),
      }),
    );

    // 2. Late full capture after hold expiry -> REFUND_REQUIRED & cancel hold
    jest.clearAllMocks();
    paymentGatewayMock.verifyWebhookSignatureAndParse.mockReturnValue({
      kind: 'PAYMENT',
      provider: 'mock_gw',
      providerEventId: 'evt-late',
      providerOrderId: 'ord-1',
      providerPaymentId: 'pay-late',
      status: 'CAPTURED',
      capturedAmount: '300.00',
      capturedCurrency: 'USD',
    });
    prismaMock.bookingPaymentAttempt.findFirst.mockResolvedValue({
      id: 'att-1',
      organizationId: orgId,
      propertyId: propId,
      bookingGroupId: groupId,
    });
    prismaMock.booking.findMany.mockResolvedValue([{ roomId: 'room-1' }]);
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: 'room-1' }])
      .mockResolvedValueOnce([
        {
          id: groupId,
          organization_id: orgId,
          property_id: propId,
          group_reference: groupRef,
          room_count: 1,
          total_amount: new Prisma.Decimal('300.00'),
          currency: 'USD',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'bk-1',
          room_id: 'room-1',
          status: BookingStatus.PENDING_PAYMENT,
          payment_expires_at: past,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'att-1',
          status: BookingPaymentStatus.PENDING,
          provider: 'mock_gw',
          amount: new Prisma.Decimal('300.00'),
          currency: 'USD',
        },
      ]);
    prismaMock.bookingPaymentEvent.findFirst.mockResolvedValue(null);

    const lateResult = await service.handlePaymentWebhook(
      'mock_gw',
      {},
      Buffer.from('{"event":"late"}'),
    );
    expect(lateResult.status).toBe(BookingPaymentStatus.REFUND_REQUIRED);
    expect(prismaMock.bookingPaymentEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: BookingPaymentEventType.LATE_PAYMENT_REFUND_REQUIRED,
        }),
      }),
    );

    // 3. Duplicate webhook providerEventId -> no-op idempotentDuplicate=true
    jest.clearAllMocks();
    paymentGatewayMock.verifyWebhookSignatureAndParse.mockReturnValue({
      kind: 'PAYMENT',
      provider: 'mock_gw',
      providerEventId: 'evt-late',
      providerOrderId: 'ord-1',
      providerPaymentId: 'pay-late',
      status: 'CAPTURED',
      capturedAmount: '300.00',
      capturedCurrency: 'USD',
    });
    prismaMock.bookingPaymentAttempt.findFirst.mockResolvedValue({
      id: 'att-1',
      organizationId: orgId,
      propertyId: propId,
      bookingGroupId: groupId,
    });
    prismaMock.booking.findMany.mockResolvedValue([{ roomId: 'room-1' }]);
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: 'room-1' }])
      .mockResolvedValueOnce([
        {
          id: groupId,
          organization_id: orgId,
          property_id: propId,
          group_reference: groupRef,
          room_count: 1,
          total_amount: new Prisma.Decimal('300.00'),
          currency: 'USD',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'bk-1',
          room_id: 'room-1',
          status: BookingStatus.CANCELLED,
          payment_expires_at: null,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'att-1',
          status: BookingPaymentStatus.REFUND_REQUIRED,
          provider: 'mock_gw',
          amount: new Prisma.Decimal('300.00'),
          currency: 'USD',
        },
      ]);
    prismaMock.bookingPaymentEvent.findFirst.mockResolvedValue({ id: 'existing-evt' });

    const dupResult = await service.handlePaymentWebhook(
      'mock_gw',
      {},
      Buffer.from('{"event":"late"}'),
    );
    expect(dupResult.idempotentDuplicate).toBe(true);
    expect(prismaMock.bookingPaymentAttempt.update).not.toHaveBeenCalled();
  });

  it('transitions attempt from REFUND_REQUIRED to REFUNDED via webhook only when full capturedAmount is refunded', async () => {
    paymentGatewayMock.verifyWebhookSignatureAndParse.mockReturnValue({
      kind: 'REFUND',
      provider: 'mock_gw',
      providerEventId: 'evt-rfd-full',
      providerPaymentId: 'pay-1',
      refundProviderId: 'rfnd-gw-1',
      status: 'CONFIRMED',
      refundedAmount: '300.00',
      refundedCurrency: 'USD',
    });

    prismaMock.bookingPaymentRefund.findFirst.mockResolvedValue({
      id: 'rfd-1',
      organizationId: orgId,
      propertyId: propId,
      bookingGroupId: groupId,
      attemptId: 'att-1',
    });
    prismaMock.booking.findMany.mockResolvedValue([{ roomId: 'room-1' }]);
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: 'room-1' }])
      .mockResolvedValueOnce([
        {
          id: groupId,
          organization_id: orgId,
          property_id: propId,
          group_reference: groupRef,
          room_count: 1,
          total_amount: new Prisma.Decimal('300.00'),
          currency: 'USD',
        },
      ])
      .mockResolvedValueOnce([{ id: 'bk-1', room_id: 'room-1', status: BookingStatus.CANCELLED }])
      .mockResolvedValueOnce([
        {
          id: 'att-1',
          status: BookingPaymentStatus.REFUND_REQUIRED,
          provider: 'mock_gw',
          captured_amount: new Prisma.Decimal('300.00'),
          captured_currency: 'USD',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'rfd-1',
          amount: new Prisma.Decimal('300.00'),
          currency: 'USD',
          status: BookingPaymentRefundStatus.PENDING,
        },
      ]);
    prismaMock.bookingPaymentEvent.findFirst.mockResolvedValue(null);

    const res = await service.handlePaymentWebhook(
      'mock_gw',
      {},
      Buffer.from('{"event":"refund.confirmed"}'),
    );
    expect(res.status).toBe(BookingPaymentStatus.REFUNDED);
    expect(prismaMock.bookingPaymentAttempt.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: BookingPaymentStatus.REFUNDED,
        }),
      }),
    );
  });

  it('rejects past checkInDate in checkAvailability using property timezone', async () => {
    prismaMock.property.findFirst.mockResolvedValue({
      id: propId,
      organizationId: orgId,
      name: 'Grand Horizon',
      code: 'GHH-01',
      type: PropertyType.HOTEL,
      currency: 'USD',
      timezone: 'UTC',
      address: null,
      phone: null,
      email: null,
    });

    await expect(
      service.checkAvailability({
        propertyId: propId,
        checkInDate: '2020-01-10',
        checkOutDate: '2020-01-12',
        adults: 2,
        children: 0,
        rooms: 1,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('serializes linked refunds inside lookupBookingGroup response', async () => {
    prismaMock.bookingGroup.findFirst.mockResolvedValue({
      id: groupId,
      organizationId: orgId,
      propertyId: propId,
      groupReference: groupRef,
      lookupTokenHash: sha256Upper(rawCode),
      guest: { email: guestEmail },
    });

    prismaMock.bookingGroup.findUniqueOrThrow.mockResolvedValue({
      id: groupId,
      groupReference: groupRef,
      roomCount: 1,
      totalAmount: new Prisma.Decimal('300.00'),
      currency: 'USD',
      createdAt: new Date('2026-12-10T00:00:00.000Z'),
      property: {
        id: propId,
        name: 'Grand Horizon',
        code: 'GHH-01',
        currency: 'USD',
        timezone: 'UTC',
        address: null,
        phone: null,
        email: null,
      },
      bookings: [
        {
          id: 'bk-1',
          bookingNumber: 'BK-20281210-1',
          status: BookingStatus.CANCELLED,
          checkInDate: new Date('2028-12-10T00:00:00.000Z'),
          checkOutDate: new Date('2028-12-12T00:00:00.000Z'),
          paymentExpiresAt: null,
          adults: 2,
          children: 0,
          nightlyRate: new Prisma.Decimal('150.00'),
          specialRequests: null,
          cancellationReason: 'Customer cancelled: change of plans',
          roomType: { code: 'DLX', name: 'Deluxe King' },
          room: { roomNumber: '101' },
        },
      ],
      paymentAttempts: [
        {
          id: 'att-1',
          idempotencyKey: 'pay-idem-1',
          provider: 'mock_gw',
          providerOrderId: 'ord-1',
          method: PaymentMethod.CARD,
          amount: new Prisma.Decimal('300.00'),
          currency: 'USD',
          capturedAmount: new Prisma.Decimal('300.00'),
          capturedCurrency: 'USD',
          refundedAmount: new Prisma.Decimal('150.00'),
          status: BookingPaymentStatus.REFUND_REQUIRED,
          verifiedAt: new Date('2026-12-10T01:00:00.000Z'),
          refundedAt: null,
          refunds: [
            {
              id: 'rfd-1',
              amount: new Prisma.Decimal('150.00'),
              currency: 'USD',
              status: BookingPaymentRefundStatus.CONFIRMED,
              refundProviderId: 'rfnd-gw-1',
              reason: 'Partial refund',
              failureReason: null,
              confirmedAt: new Date('2026-12-10T02:00:00.000Z'),
              createdAt: new Date('2026-12-10T01:55:00.000Z'),
            },
          ],
        },
      ],
    });

    const lookup = await service.lookupBookingGroup({
      bookingReference: groupRef,
      email: guestEmail,
      confirmationCode: rawCode,
    });

    expect(lookup.bookingGroup.paymentAttempts[0].refunds).toHaveLength(1);
    expect(lookup.bookingGroup.paymentAttempts[0].refunds?.[0].amount).toBe('150.00');
    expect(lookup.bookingGroup.paymentAttempts[0].refunds?.[0].status).toBe(
      BookingPaymentRefundStatus.CONFIRMED,
    );
  });
});
