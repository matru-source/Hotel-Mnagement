import { ConflictException } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  BookingPaymentEventType,
  BookingPaymentRefundStatus,
  BookingPaymentStatus,
  BookingSource,
  BookingStatus,
  PaymentMethod,
  Prisma,
  PropertyType,
  RoomCleaningStatus,
  RoomOccupancyStatus,
} from '@prisma/client';
import { AuditService } from '../src/audit/audit.service';
import { BillingService } from '../src/billing/billing.service';
import { BookingsService } from '../src/bookings/bookings.service';
import { OnlinePaymentRefundService } from '../src/bookings/online-payment-refund.service';
import configuration from '../src/config/configuration';
import {
  CreateGatewayOrderInput,
  CreateGatewayOrderOutcome,
  ExecuteGatewayRefundInput,
  ExecuteGatewayRefundOutcome,
  LookupGatewayOrderOutcome,
  PAYMENT_GATEWAY_PORT,
  PaymentGatewayPort,
  VerifiedWebhookEvent,
} from '../src/payment-gateway/payment-gateway.port';
import { PaymentGatewayService } from '../src/payment-gateway/payment-gateway.service';
import { PrintingService } from '../src/printing/printing.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { BookingExpiryService } from '../src/public/booking-expiry.service';
import { PublicBookingsService } from '../src/public/public-bookings.service';
import { RealtimeGateway } from '../src/realtime/realtime.gateway';

class ControllableTestGatewayAdapter implements PaymentGatewayPort {
  public configured = true;
  public orderLookupSupported = true;
  public createOrderIdempotencySupported = true;
  public refundIdempotencySupported = true;

  public nextCreateOrderOutcome: CreateGatewayOrderOutcome = {
    outcome: 'CREATED',
    provider: 'local_test_gw',
    providerOrderId: 'ord-default',
  };
  public nextLookupOutcome: LookupGatewayOrderOutcome = {
    found: false,
    confirmedAbsent: true,
  };
  public nextRefundOutcome: ExecuteGatewayRefundOutcome = {
    outcome: 'CONFIRMED',
    refundProviderId: 'rfnd-default',
    confirmedAmount: '100.00',
    confirmedCurrency: 'USD',
  };
  public nextWebhookEvent: VerifiedWebhookEvent | null = null;
  public onCreateOrder?: (input: CreateGatewayOrderInput) => Promise<CreateGatewayOrderOutcome>;
  public onRefundPayment?: (input: ExecuteGatewayRefundInput) => Promise<ExecuteGatewayRefundOutcome>;

  isConfigured(): boolean {
    return this.configured;
  }
  getProviderName(): string {
    return 'local_test_gw';
  }
  supportsOrderLookup(): boolean {
    return this.orderLookupSupported;
  }
  supportsCreateOrderIdempotency(): boolean {
    return this.createOrderIdempotencySupported;
  }
  supportsRefundIdempotency(): boolean {
    return this.refundIdempotencySupported;
  }
  async createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderOutcome> {
    if (this.onCreateOrder) {
      return this.onCreateOrder(input);
    }
    return {
      ...this.nextCreateOrderOutcome,
      ...(this.nextCreateOrderOutcome.outcome === 'CREATED'
        ? { providerOrderId: `ord-${input.attemptId.slice(0, 8)}` }
        : {}),
    } as CreateGatewayOrderOutcome;
  }
  async lookupOrderByIdempotencyKey(_key: string): Promise<LookupGatewayOrderOutcome> {
    return this.nextLookupOutcome;
  }
  verifyWebhookSignatureAndParse(
    _providerParam: string,
    _headers: Record<string, string | string[] | undefined>,
    _rawBody: Buffer,
  ): VerifiedWebhookEvent {
    if (!this.nextWebhookEvent) {
      throw new Error('Test webhook event not set');
    }
    return this.nextWebhookEvent;
  }
  async refundPayment(input: ExecuteGatewayRefundInput): Promise<ExecuteGatewayRefundOutcome> {
    if (this.onRefundPayment) {
      return this.onRefundPayment(input);
    }
    return this.nextRefundOutcome;
  }
}

describe('Stage 2 Real PostgreSQL Concurrency, Webhook, Expiry & Refund Integration (hrms_local_db)', () => {
  let prisma: PrismaService;
  let publicBookings: PublicBookingsService;
  let expiryService: BookingExpiryService;
  let bookingsService: BookingsService;
  let billingService: BillingService;
  let refundService: OnlinePaymentRefundService;
  let printingService: PrintingService;
  let gatewayAdapter: ControllableTestGatewayAdapter;

  let orgId = '';
  let propertyId = '';
  let roomTypeId = '';
  let roomAId = '';
  let roomBId = '';
  let roomCId = '';
  let staffUserId = '';
  const runSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;

  function assertLocalDatabaseTarget() {
    const dbUrl = new URL(process.env.DATABASE_URL || '');
    const directUrl = new URL(process.env.DIRECT_URL || '');
    for (const [label, u] of [
      ['DATABASE_URL', dbUrl],
      ['DIRECT_URL', directUrl],
    ] as const) {
      const db = u.pathname.replace(/^\//, '');
      if (
        (u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') ||
        u.port !== '5433' ||
        db !== 'hrms_local_db'
      ) {
        throw new Error(`Unsafe ${label}: ${u.hostname}:${u.port}/${db}`);
      }
    }
  }

  beforeAll(async () => {
    assertLocalDatabaseTarget();

    gatewayAdapter = new ControllableTestGatewayAdapter();
    const realtimeMock = { emitToProperty: jest.fn(), emitToOrganization: jest.fn() };

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          load: [configuration],
          ignoreEnvFile: true,
        }),
      ],
      providers: [
        PrismaService,
        AuditService,
        { provide: RealtimeGateway, useValue: realtimeMock },
        { provide: PAYMENT_GATEWAY_PORT, useValue: gatewayAdapter },
        PaymentGatewayService,
        BookingExpiryService,
        BookingsService,
        BillingService,
        OnlinePaymentRefundService,
        PrintingService,
        PublicBookingsService,
      ],
    }).compile();

    await moduleRef.init();
    prisma = moduleRef.get(PrismaService);
    publicBookings = moduleRef.get(PublicBookingsService);
    expiryService = moduleRef.get(BookingExpiryService);
    bookingsService = moduleRef.get(BookingsService);
    billingService = moduleRef.get(BillingService);
    refundService = moduleRef.get(OnlinePaymentRefundService);
    printingService = moduleRef.get(PrintingService);

    // Seed isolated test organization/property/rooms in hrms_local_db
    const org = await prisma.organization.create({
      data: {
        name: `Stage2 IT Org ${runSuffix}`,
        slug: `stage2-it-org-${runSuffix}`,
        isActive: true,
      },
    });
    orgId = org.id;

    const property = await prisma.property.create({
      data: {
        organizationId: orgId,
        name: `Stage2 IT Hotel ${runSuffix}`,
        code: `S2-${runSuffix.slice(-6)}`,
        type: PropertyType.HOTEL_AND_RESTAURANT,
        currency: 'USD',
        timezone: 'UTC',
        isActive: true,
      },
    });
    propertyId = property.id;

    const staff = await prisma.user.create({
      data: {
        organizationId: orgId,
        email: `staff-${runSuffix}@it.local`,
        username: `staff_${runSuffix}`,
        passwordHash: 'hash-not-used-in-service-it',
        firstName: 'Test',
        lastName: 'Reception',
        isActive: true,
      },
    });
    staffUserId = staff.id;

    const roomType = await prisma.roomType.create({
      data: {
        organizationId: orgId,
        propertyId,
        code: `DLX-${runSuffix.slice(-4)}`,
        name: 'Deluxe Suite IT',
        baseRate: new Prisma.Decimal('150.00'),
        maxOccupancy: 3,
        isActive: true,
      },
    });
    roomTypeId = roomType.id;

    const [roomA, roomB, roomC] = await Promise.all([
      prisma.room.create({
        data: {
          organizationId: orgId,
          propertyId,
          roomTypeId,
          roomNumber: '901',
          occupancyStatus: RoomOccupancyStatus.VACANT,
          cleaningStatus: RoomCleaningStatus.CLEAN,
          isActive: true,
        },
      }),
      prisma.room.create({
        data: {
          organizationId: orgId,
          propertyId,
          roomTypeId,
          roomNumber: '902',
          occupancyStatus: RoomOccupancyStatus.VACANT,
          cleaningStatus: RoomCleaningStatus.CLEAN,
          isActive: true,
        },
      }),
      prisma.room.create({
        data: {
          organizationId: orgId,
          propertyId,
          roomTypeId,
          roomNumber: '903',
          occupancyStatus: RoomOccupancyStatus.VACANT,
          cleaningStatus: RoomCleaningStatus.CLEAN,
          isActive: true,
        },
      }),
    ]);
    roomAId = roomA.id;
    roomBId = roomB.id;
    roomCId = roomC.id;
  });

  afterAll(async () => {
    if (prisma) {
      if (orgId) {
        // Deactivate ephemeral test org & cancel remaining holds so seeded grand-horizon remains pristine;
        // booking_payment_events remains 100% immutable as enforced by PostgreSQL trigger.
        await prisma.booking
          .updateMany({
            where: {
              organizationId: orgId,
              status: { in: [BookingStatus.PENDING_PAYMENT, BookingStatus.RESERVED, BookingStatus.CHECKED_IN] },
            },
            data: { status: BookingStatus.CANCELLED, paymentExpiresAt: null, cancellationReason: 'Test teardown' },
          })
          .catch(() => undefined);
        await prisma.room.updateMany({ where: { organizationId: orgId }, data: { isActive: false } }).catch(() => undefined);
        await prisma.roomType.updateMany({ where: { organizationId: orgId }, data: { isActive: false } }).catch(() => undefined);
        await prisma.user.updateMany({ where: { organizationId: orgId }, data: { isActive: false } }).catch(() => undefined);
        await prisma.property.updateMany({ where: { organizationId: orgId }, data: { isActive: false } }).catch(() => undefined);
        await prisma.organization.update({ where: { id: orgId }, data: { isActive: false } }).catch(() => undefined);
      }
      await prisma.$disconnect();
    }
  });

  it('enforces PostgreSQL immutability trigger and constraints on Stage 2 tables', async () => {
    // 1. bookings_source_actor_check: ONLINE_WEB with created_by_user_id must fail
    await expect(
      prisma.$executeRaw`
        INSERT INTO bookings (
          id, organization_id, property_id, booking_number, guest_id, room_id, room_type_id,
          booking_source, booking_group_id, status, check_in_date, check_out_date, nightly_rate, created_by_user_id
        ) VALUES (
          gen_random_uuid(), ${orgId}::uuid, ${propertyId}::uuid, ${'BK-BAD-' + runSuffix},
          gen_random_uuid(), ${roomAId}::uuid, ${roomTypeId}::uuid,
          'ONLINE_WEB'::"BookingSource", NULL, 'RESERVED'::"BookingStatus", '2029-01-01'::date, '2029-01-03'::date, 100.00, ${staffUserId}::uuid
        )
      `,
    ).rejects.toThrow();

    // 2. booking_payment_events immutability trigger + provider_event_check
    const guest = await prisma.guest.create({
      data: {
        organizationId: orgId,
        firstName: 'Trigger',
        lastName: 'Tester',
        email: `trigger-${runSuffix}@it.local`,
        phone: '+15550001001',
      },
    });
    const grp = await prisma.bookingGroup.create({
      data: {
        organizationId: orgId,
        propertyId,
        groupReference: `GRP-TRG-${runSuffix.slice(-6)}`,
        guestId: guest.id,
        idempotencyKey: `idem-trg-${runSuffix}`,
        lookupTokenHash: 'a'.repeat(64),
        roomCount: 1,
        totalAmount: new Prisma.Decimal('150.00'),
        currency: 'USD',
      },
    });

    // provider_event_check: non-null provider_event_id with null provider must fail
    await expect(
      prisma.$executeRaw`
        INSERT INTO booking_payment_events (
          id, organization_id, property_id, booking_group_id, event_type, provider, provider_event_id
        ) VALUES (
          gen_random_uuid(), ${orgId}::uuid, ${propertyId}::uuid, ${grp.id}::uuid,
          'ORDER_CREATED'::"BookingPaymentEventType", NULL, ${'evt-bad-' + runSuffix}
        )
      `,
    ).rejects.toThrow();

    // Insert valid event + confirm UPDATE and DELETE raise exception from PostgreSQL trigger
    const evt = await prisma.bookingPaymentEvent.create({
      data: {
        organizationId: orgId,
        propertyId,
        bookingGroupId: grp.id,
        eventType: BookingPaymentEventType.ORDER_CREATED,
        provider: 'local_test_gw',
        providerEventId: `evt-imm-${runSuffix}`,
        amount: new Prisma.Decimal('150.00'),
        currency: 'USD',
      },
    });

    await expect(
      prisma.$executeRaw`UPDATE booking_payment_events SET currency = 'EUR' WHERE id = ${evt.id}::uuid`,
    ).rejects.toThrow(/immutable/i);

    await expect(
      prisma.$executeRaw`DELETE FROM booking_payment_events WHERE id = ${evt.id}::uuid`,
    ).rejects.toThrow(/immutable/i);

    // Duplicate (provider, provider_event_id) rejected by provider_event_uidx
    await expect(
      prisma.bookingPaymentEvent.create({
        data: {
          organizationId: orgId,
          propertyId,
          bookingGroupId: grp.id,
          eventType: BookingPaymentEventType.ORDER_CREATED,
          provider: 'local_test_gw',
          providerEventId: `evt-imm-${runSuffix}`,
          amount: new Prisma.Decimal('150.00'),
          currency: 'USD',
        },
      }),
    ).rejects.toThrow();
  });

  it('prevents concurrent double-booking on the same room & safely handles concurrent guest email race', async () => {
    // Occupy roomB and roomC first on 2029-03-10..2029-03-12 so only roomA is free for public booking
    const blockerGuest = await prisma.guest.create({
      data: {
        organizationId: orgId,
        firstName: 'Blocker',
        lastName: 'Guest',
        email: `blocker-${runSuffix}@it.local`,
        phone: '+15550002001',
      },
    });
    await bookingsService.createBooking(orgId, propertyId, staffUserId, {
      guestId: blockerGuest.id,
      roomId: roomBId,
      checkInDate: '2029-03-10',
      checkOutDate: '2029-03-12',
      adults: 1,
      children: 0,
    });
    await bookingsService.createBooking(orgId, propertyId, staffUserId, {
      guestId: blockerGuest.id,
      roomId: roomCId,
      checkInDate: '2029-03-10',
      checkOutDate: '2029-03-12',
      adults: 1,
      children: 0,
    });

    const raceEmail = `race-guest-${runSuffix}@it.local`;
    const [r1, r2] = await Promise.allSettled([
      publicBookings.createOnlineBookingGroup({
        propertyId,
        roomTypeId,
        checkInDate: '2029-03-10',
        checkOutDate: '2029-03-12',
        adults: 2,
        children: 0,
        rooms: 1,
        firstName: 'Ada',
        lastName: 'Race',
        email: raceEmail,
        phone: '+15550003333',
        idempotencyKey: `race-pub-1-${runSuffix}`,
      }),
      bookingsService.createBooking(orgId, propertyId, staffUserId, {
        guestId: blockerGuest.id,
        roomId: roomAId,
        checkInDate: '2029-03-10',
        checkOutDate: '2029-03-12',
        adults: 1,
        children: 0,
      }),
    ]);

    const fulfilled = [r1, r2].filter((r) => r.status === 'fulfilled');
    const rejected = [r1, r2].filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    // Test concurrent guest email creation race with 2 simultaneous requests on free dates 2029-04-01..03 (3 rooms free)
    const concurrentEmail = `concurrent-email-${runSuffix}@it.local`;
    const [gRes1, gRes2] = await Promise.all([
      publicBookings.createOnlineBookingGroup({
        propertyId,
        roomTypeId,
        checkInDate: '2029-04-01',
        checkOutDate: '2029-04-03',
        adults: 2,
        children: 0,
        rooms: 1,
        firstName: 'Grace',
        lastName: 'Hopper',
        email: concurrentEmail,
        phone: '+15550004444',
        idempotencyKey: `race-email-1-${runSuffix}`,
      }),
      publicBookings.createOnlineBookingGroup({
        propertyId,
        roomTypeId,
        checkInDate: '2029-04-05',
        checkOutDate: '2029-04-07',
        adults: 2,
        children: 0,
        rooms: 1,
        firstName: 'Grace',
        lastName: 'Hopper',
        email: concurrentEmail.toUpperCase(),
        phone: '+15550004444',
        idempotencyKey: `race-email-2-${runSuffix}`,
      }),
    ]);

    expect(gRes1.bookingGroup.bookings).toHaveLength(1);
    expect(gRes2.bookingGroup.bookings).toHaveLength(1);

    const matchingGuests = await prisma.guest.findMany({
      where: { organizationId: orgId, email: { equals: concurrentEmail, mode: 'insensitive' } },
    });
    expect(matchingGuests).toHaveLength(1);

    // Identity mismatch on same email rejects with ConflictException
    await expect(
      publicBookings.createOnlineBookingGroup({
        propertyId,
        roomTypeId,
        checkInDate: '2029-04-10',
        checkOutDate: '2029-04-12',
        adults: 2,
        children: 0,
        rooms: 1,
        firstName: 'Wrong',
        lastName: 'Person',
        email: concurrentEmail,
        phone: '+15559998888',
        idempotencyKey: `race-email-mismatch-${runSuffix}`,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('handles concurrent updateBooking + checkIn and concurrent billing payment + Reception checkOut cleanly', async () => {
    const guest = await prisma.guest.create({
      data: {
        organizationId: orgId,
        firstName: 'Lock',
        lastName: 'Order',
        email: `lock-${runSuffix}@it.local`,
        phone: '+15550005001',
      },
    });

    const created = await bookingsService.createBooking(orgId, propertyId, staffUserId, {
      guestId: guest.id,
      roomId: roomAId,
      checkInDate: '2029-05-01',
      checkOutDate: '2029-05-03',
      adults: 1,
      children: 0,
    });

    const [updRes, cinRes] = await Promise.allSettled([
      bookingsService.updateBooking(orgId, propertyId, created.id, staffUserId, {
        roomId: roomBId,
      }),
      bookingsService.checkIn(orgId, propertyId, created.id, staffUserId),
    ]);

    // Check-in MUST succeed (either before update on roomA, or after retry on roomB) without deadlock
    expect(cinRes.status).toBe('fulfilled');
    if (updRes.status === 'rejected') {
      expect(updRes.reason).toBeInstanceOf(ConflictException);
    }

    const postState = await bookingsService.getBooking(orgId, propertyId, created.id);
    expect(postState.status).toBe(BookingStatus.CHECKED_IN);
    expect(postState.folio).toBeTruthy();

    // Concurrent Night 1 already posted (150.00). Attempt simultaneous payment of 150.00 + Reception checkout!
    const folioId = postState.folio!.id;
    const receptionActor: any = {
      sub: staffUserId,
      roles: ['RECEPTION'],
    };

    const [payRes, coutRes] = await Promise.allSettled([
      billingService.recordPayment(orgId, propertyId, folioId, staffUserId, {
        amount: 150,
        method: PaymentMethod.CARD,
        idempotencyKey: `it-pay-${runSuffix}`,
      }),
      bookingsService.checkOut(orgId, propertyId, created.id, receptionActor, {}),
    ]);

    expect(payRes.status).toBe('fulfilled');
    // If checkOut acquired lock first, it threw ConflictException (balance 150.00); if payment acquired first, checkOut succeeded!
    const finalBooking = await bookingsService.getBooking(orgId, propertyId, created.id);
    if (coutRes.status === 'fulfilled') {
      expect(finalBooking.status).toBe(BookingStatus.CHECKED_OUT);
    } else {
      expect(coutRes.reason).toBeInstanceOf(ConflictException);
      // Now Reception checkout MUST succeed cleanly with 0.00 balance
      const afterPayCheckout = await bookingsService.checkOut(
        orgId,
        propertyId,
        created.id,
        receptionActor,
        {},
      );
      expect(afterPayCheckout.status).toBe(BookingStatus.CHECKED_OUT);
    }
  });

  it('executes full multi-room payment flow: UNCERTAIN recovery -> FAILED retry -> VERIFIED webhook -> duplicate dedup', async () => {
    const email = `flow-${runSuffix}@it.local`;
    const bookingRes = await publicBookings.createOnlineBookingGroup({
      propertyId,
      roomTypeId,
      checkInDate: '2029-06-10',
      checkOutDate: '2029-06-12',
      adults: 4,
      children: 0,
      rooms: 2,
      firstName: 'Multi',
      lastName: 'Room',
      email,
      phone: '+15550006001',
      idempotencyKey: `multi-flow-${runSuffix}`,
    });

    const groupRef = bookingRes.bookingGroup.groupReference;
    const code = bookingRes.confirmationCode!;
    expect(bookingRes.bookingGroup.roomCount).toBe(2);
    expect(bookingRes.bookingGroup.totalAmount).toBe('600.00'); // 2 rooms * 2 nights * 150.00

    // 1. First initiation times out -> ORDER_CREATION_UNCERTAIN
    gatewayAdapter.nextCreateOrderOutcome = {
      outcome: 'UNCERTAIN',
      provider: 'local_test_gw',
      reason: 'Simulated gateway timeout',
    };

    const uncertainRes = await publicBookings.initiatePaymentAttempt(groupRef, {
      email,
      confirmationCode: code,
      method: PaymentMethod.CARD,
      idempotencyKey: `att-uncertain-${runSuffix}`,
    });
    expect(uncertainRes.attempt.status).toBe(BookingPaymentStatus.ORDER_CREATION_UNCERTAIN);
    expect('gatewayOutcome' in uncertainRes ? uncertainRes.gatewayOutcome : null).toBe('UNCERTAIN');

    // Also verify database partial unique index blocks creating a second PENDING attempt while UNCERTAIN exists
    gatewayAdapter.orderLookupSupported = false;
    gatewayAdapter.createOrderIdempotencySupported = false;
    await expect(
      publicBookings.initiatePaymentAttempt(groupRef, {
        email,
        confirmationCode: code,
        method: PaymentMethod.CARD,
        idempotencyKey: `att-blocked-new-key-${runSuffix}`,
      }),
    ).rejects.toThrow(ConflictException);
    gatewayAdapter.orderLookupSupported = true;
    gatewayAdapter.createOrderIdempotencySupported = true;

    // 2. Retry recovers existing order via lookupOrderByIdempotencyKey -> PENDING without duplicate order creation
    gatewayAdapter.nextLookupOutcome = {
      found: true,
      providerOrderId: `ord-recovered-${runSuffix}`,
      status: 'CREATED',
    };
    const recovered = await publicBookings.initiatePaymentAttempt(groupRef, {
      email,
      confirmationCode: code,
      method: PaymentMethod.CARD,
      idempotencyKey: `att-retry-after-uncertain-${runSuffix}`,
    });
    expect(recovered.attempt.status).toBe(BookingPaymentStatus.PENDING);
    expect(recovered.attempt.providerOrderId).toBe(`ord-recovered-${runSuffix}`);

    // 3. Gateway sends FAILED webhook -> attempt becomes FAILED, bookings stay PENDING_PAYMENT
    gatewayAdapter.nextWebhookEvent = {
      kind: 'PAYMENT',
      provider: 'local_test_gw',
      providerEventId: `evt-fail-${runSuffix}`,
      providerOrderId: `ord-recovered-${runSuffix}`,
      providerPaymentId: `pay-fail-${runSuffix}`,
      status: 'FAILED',
      capturedAmount: '0.00',
      capturedCurrency: 'USD',
      failureReason: 'Card declined',
    };
    const failWh = await publicBookings.handlePaymentWebhook('local_test_gw', {}, Buffer.from('{}'));
    expect(failWh.status).toBe(BookingPaymentStatus.FAILED);

    // 4. Customer retries within hold window -> creates 2nd attempt WITHOUT duplicating BookingGroup/Bookings
    gatewayAdapter.nextCreateOrderOutcome = {
      outcome: 'CREATED',
      provider: 'local_test_gw',
      providerOrderId: `ord-2-${runSuffix}`,
    };
    const retryRes = await publicBookings.initiatePaymentAttempt(groupRef, {
      email,
      confirmationCode: code,
      method: PaymentMethod.CARD,
      idempotencyKey: `att-retry-2-${runSuffix}`,
    });
    expect(retryRes.attempt.status).toBe(BookingPaymentStatus.PENDING);

    // 5. Concurrent duplicate CAPTURED webhooks -> exact 1 transitions all 2 rooms to RESERVED, 2nd is idempotentDuplicate
    gatewayAdapter.nextWebhookEvent = {
      kind: 'PAYMENT',
      provider: 'local_test_gw',
      providerEventId: `evt-cap-${runSuffix}`,
      providerOrderId: retryRes.attempt.providerOrderId,
      providerPaymentId: `pay-ok-${runSuffix}`,
      status: 'CAPTURED',
      capturedAmount: '600.00',
      capturedCurrency: 'USD',
    };

    const [wh1, wh2] = await Promise.all([
      publicBookings.handlePaymentWebhook('local_test_gw', {}, Buffer.from('{}')),
      publicBookings.handlePaymentWebhook('local_test_gw', {}, Buffer.from('{}')),
    ]);
    expect([wh1.idempotentDuplicate, wh2.idempotentDuplicate].sort()).toEqual([false, true]);

    const lookupAfter = await publicBookings.lookupBookingGroup({
      bookingReference: groupRef,
      email,
      confirmationCode: code,
    });
    expect(lookupAfter.bookingGroup.bookings.every((b) => b.status === BookingStatus.RESERVED)).toBe(
      true,
    );
    expect(lookupAfter.bookingGroup.bookings.every((b) => b.paymentExpiresAt === null)).toBe(true);
  });

  it('atomically expires overdue multi-room holds, routes late captures to REFUND_REQUIRED, and caps concurrent refunds', async () => {
    const email = `late-${runSuffix}@it.local`;
    const bookingRes = await publicBookings.createOnlineBookingGroup({
      propertyId,
      roomTypeId,
      checkInDate: '2029-07-10',
      checkOutDate: '2029-07-12',
      adults: 2,
      children: 0,
      rooms: 2,
      firstName: 'Late',
      lastName: 'Payer',
      email,
      phone: '+15550007001',
      idempotencyKey: `late-grp-${runSuffix}`,
    });
    const groupRef = bookingRes.bookingGroup.groupReference;
    const code = bookingRes.confirmationCode!;
    const grpId = bookingRes.bookingGroup.id;

    // Create a PENDING payment attempt before hold expiry
    gatewayAdapter.nextCreateOrderOutcome = {
      outcome: 'CREATED',
      provider: 'local_test_gw',
      providerOrderId: `ord-late-${runSuffix}`,
    };
    const payAttempt = await publicBookings.initiatePaymentAttempt(groupRef, {
      email,
      confirmationCode: code,
      method: PaymentMethod.CARD,
      idempotencyKey: `late-att-${runSuffix}`,
    });

    // Backdate paymentExpiresAt in DB so hold is overdue, then run atomic expiry
    await prisma.booking.updateMany({
      where: { bookingGroupId: grpId },
      data: { paymentExpiresAt: new Date(Date.now() - 120_000) },
    });

    const expiredGroups = await expiryService.expireOverdueHolds({
      organizationId: orgId,
      propertyId,
    });
    expect(expiredGroups).toBeGreaterThanOrEqual(1);

    const childrenAfterExpiry = await prisma.booking.findMany({
      where: { bookingGroupId: grpId },
    });
    expect(childrenAfterExpiry.every((b) => b.status === BookingStatus.CANCELLED)).toBe(true);
    const attemptAfterExpiry = await prisma.bookingPaymentAttempt.findUniqueOrThrow({
      where: { id: payAttempt.attempt.id },
    });
    expect(attemptAfterExpiry.status).toBe(BookingPaymentStatus.EXPIRED);

    // Now simulate late gateway capture webhook -> must NEVER confirm rooms; marks REFUND_REQUIRED
    gatewayAdapter.nextWebhookEvent = {
      kind: 'PAYMENT',
      provider: 'local_test_gw',
      providerEventId: `evt-late-cap-${runSuffix}`,
      providerOrderId: payAttempt.attempt.providerOrderId,
      providerPaymentId: `pay-late-${runSuffix}`,
      status: 'CAPTURED',
      capturedAmount: '600.00',
      capturedCurrency: 'USD',
    };
    const lateWh = await publicBookings.handlePaymentWebhook('local_test_gw', {}, Buffer.from('{}'));
    expect(lateWh.status).toBe(BookingPaymentStatus.REFUND_REQUIRED);

    // Concurrent staff refund requests of 400.00 each against 600.00 captured: only 1 succeeds!
    gatewayAdapter.nextRefundOutcome = {
      outcome: 'PENDING_WEBHOOK',
      refundProviderId: `rfnd-gw-${runSuffix}`,
    };
    const [rfd1, rfd2] = await Promise.allSettled([
      refundService.requestRefund(orgId, propertyId, payAttempt.attempt.id, staffUserId, {
        idempotencyKey: `rfd-conc-1-${runSuffix}`,
        reason: 'Late payment refund branch 1',
        amount: 400,
      }),
      refundService.requestRefund(orgId, propertyId, payAttempt.attempt.id, staffUserId, {
        idempotencyKey: `rfd-conc-2-${runSuffix}`,
        reason: 'Late payment refund branch 2',
        amount: 400,
      }),
    ]);

    const rfdSucceeded = [rfd1, rfd2].filter((r) => r.status === 'fulfilled');
    const rfdRejected = [rfd1, rfd2].filter((r) => r.status === 'rejected');
    expect(rfdSucceeded).toHaveLength(1);
    expect(rfdRejected).toHaveLength(1);

    // Verified partial refund webhook of 400.00 keeps attempt REFUND_REQUIRED
    gatewayAdapter.nextWebhookEvent = {
      kind: 'REFUND',
      provider: 'local_test_gw',
      providerEventId: `evt-rfd-400-${runSuffix}`,
      providerPaymentId: `pay-late-${runSuffix}`,
      refundProviderId: `rfnd-gw-${runSuffix}`,
      status: 'CONFIRMED',
      refundedAmount: '400.00',
      refundedCurrency: 'USD',
    };
    const rfdWh1 = await publicBookings.handlePaymentWebhook('local_test_gw', {}, Buffer.from('{}'));
    expect(rfdWh1.status).toBe(BookingPaymentStatus.REFUND_REQUIRED);

    // Second refund for remaining 200.00 confirmed synchronously -> attempt becomes REFUNDED
    gatewayAdapter.nextRefundOutcome = {
      outcome: 'CONFIRMED',
      refundProviderId: `rfnd-gw-2-${runSuffix}`,
      confirmedAmount: '200.00',
      confirmedCurrency: 'USD',
    };
    const finalRfd = await refundService.requestRefund(
      orgId,
      propertyId,
      payAttempt.attempt.id,
      staffUserId,
      {
        idempotencyKey: `rfd-rem-200-${runSuffix}`,
        reason: 'Final remaining refund',
        amount: 200,
      },
    );
    expect(finalRfd.refund.status).toBe(BookingPaymentRefundStatus.CONFIRMED);

    const finalAttempt = await prisma.bookingPaymentAttempt.findUniqueOrThrow({
      where: { id: payAttempt.attempt.id },
    });
    expect(finalAttempt.status).toBe(BookingPaymentStatus.REFUNDED);
    expect(finalAttempt.refundedAmount.toFixed(2)).toBe('600.00');
  });

  it('rejects partial/excess/currency-mismatched captures into REFUND_REQUIRED, deduplicates refund webhooks, and keeps refund UNCERTAIN pending until webhook', async () => {
    const cases: Array<{
      tag: string;
      checkIn: string;
      checkOut: string;
      capturedAmount: string;
      capturedCurrency: string;
    }> = [
      {
        tag: 'partial',
        checkIn: '2029-08-01',
        checkOut: '2029-08-03',
        capturedAmount: '200.00',
        capturedCurrency: 'USD',
      },
      {
        tag: 'excess',
        checkIn: '2029-08-05',
        checkOut: '2029-08-07',
        capturedAmount: '450.00',
        capturedCurrency: 'USD',
      },
      {
        tag: 'currency',
        checkIn: '2029-08-10',
        checkOut: '2029-08-12',
        capturedAmount: '300.00',
        capturedCurrency: 'EUR',
      },
    ];

    for (const c of cases) {
      const email = `mismatch-${c.tag}-${runSuffix}@it.local`;
      gatewayAdapter.nextCreateOrderOutcome = {
        outcome: 'CREATED',
        provider: 'local_test_gw',
        providerOrderId: `ord-${c.tag}-${runSuffix}`,
      };
      const created = await publicBookings.createOnlineBookingGroup({
        propertyId,
        roomTypeId,
        checkInDate: c.checkIn,
        checkOutDate: c.checkOut,
        adults: 2,
        children: 0,
        rooms: 1,
        firstName: 'Mismatch',
        lastName: c.tag,
        email,
        phone: '+15550008001',
        idempotencyKey: `mm-${c.tag}-${runSuffix}`,
      });
      const code = created.confirmationCode!;
      const pay = await publicBookings.initiatePaymentAttempt(
        created.bookingGroup.groupReference,
        {
          email,
          confirmationCode: code,
          method: PaymentMethod.CARD,
          idempotencyKey: `mm-att-${c.tag}-${runSuffix}`,
        },
      );

      gatewayAdapter.nextWebhookEvent = {
        kind: 'PAYMENT',
        provider: 'local_test_gw',
        providerEventId: `evt-mm-${c.tag}-${runSuffix}`,
        providerOrderId: pay.attempt.providerOrderId,
        providerPaymentId: `pay-mm-${c.tag}-${runSuffix}`,
        status: 'CAPTURED',
        capturedAmount: c.capturedAmount,
        capturedCurrency: c.capturedCurrency,
      };
      const whRes = await publicBookings.handlePaymentWebhook('local_test_gw', {}, Buffer.from('{}'));
      expect(whRes.status).toBe(BookingPaymentStatus.REFUND_REQUIRED);

      const childAfter = await prisma.booking.findMany({
        where: { bookingGroupId: created.bookingGroup.id },
      });
      // Mismatched capture MUST NEVER confirm bookings to RESERVED
      expect(childAfter.every((b) => b.status === BookingStatus.PENDING_PAYMENT)).toBe(true);

      const attemptRow = await prisma.bookingPaymentAttempt.findUniqueOrThrow({
        where: { id: pay.attempt.id },
      });
      expect(attemptRow.status).toBe(BookingPaymentStatus.REFUND_REQUIRED);
      expect(attemptRow.capturedAmount?.toFixed(2)).toBe(c.capturedAmount);
      expect(attemptRow.capturedCurrency).toBe(c.capturedCurrency);

      // Refund timeout (UNCERTAIN) leaves refund PENDING and attempt REFUND_REQUIRED
      gatewayAdapter.nextRefundOutcome = {
        outcome: 'UNCERTAIN',
        reason: 'Gateway socket timeout on refund',
      };
      const rfdUncertain = await refundService.requestRefund(
        orgId,
        propertyId,
        pay.attempt.id,
        staffUserId,
        {
          idempotencyKey: `mm-rfd-${c.tag}-${runSuffix}`,
          reason: `Reconcile ${c.tag} mismatch refund`,
        },
      );
      expect(rfdUncertain.refund.status).toBe(BookingPaymentRefundStatus.PENDING);

      // Simulate gateway assigning refundProviderId before webhook, or deliver webhook by refundIdempotencyKey
      gatewayAdapter.nextWebhookEvent = {
        kind: 'REFUND',
        provider: 'local_test_gw',
        providerEventId: `evt-mm-rfd-done-${c.tag}-${runSuffix}`,
        providerPaymentId: `pay-mm-${c.tag}-${runSuffix}`,
        refundProviderId: `rfnd-wh-${c.tag}-${runSuffix}`,
        refundIdempotencyKey: `mm-rfd-${c.tag}-${runSuffix}`,
        status: 'CONFIRMED',
        refundedAmount: c.capturedAmount,
        refundedCurrency: c.capturedCurrency,
      };
      const whRfd1 = await publicBookings.handlePaymentWebhook('local_test_gw', {}, Buffer.from('{}'));
      expect(whRfd1.idempotentDuplicate).toBe(false);
      expect(whRfd1.status).toBe(BookingPaymentStatus.REFUNDED);

      // Duplicate refund webhook delivery -> idempotentDuplicate: true, no double refund
      const whRfdDup = await publicBookings.handlePaymentWebhook('local_test_gw', {}, Buffer.from('{}'));
      expect(whRfdDup.idempotentDuplicate).toBe(true);
    }
  });

  it('keeps online payment ledger separate from RoomFolio, prints registration card without createdBy, and tracks NO_SHOW event', async () => {
    // Clean housekeeping status after earlier checkOut tests
    await prisma.room.updateMany({
      where: { organizationId: orgId, propertyId },
      data: { cleaningStatus: RoomCleaningStatus.CLEAN, occupancyStatus: RoomOccupancyStatus.VACANT },
    });

    const email = `reception-sep-${runSuffix}@it.local`;
    const created = await publicBookings.createOnlineBookingGroup({
      propertyId,
      roomTypeId,
      checkInDate: '2029-09-01',
      checkOutDate: '2029-09-03',
      adults: 2,
      children: 0,
      rooms: 1,
      firstName: 'Folio',
      lastName: 'Separation',
      email,
      phone: '+15550009001',
      idempotencyKey: `sep-grp-${runSuffix}`,
    });
    const code = created.confirmationCode!;
    const bkId = created.bookingGroup.bookings[0].id;

    // 1. Before confirmation: check-in is blocked while PENDING_PAYMENT
    await expect(
      bookingsService.checkIn(orgId, propertyId, bkId, staffUserId),
    ).rejects.toThrow(ConflictException);

    // 2. Confirm via gateway capture webhook
    gatewayAdapter.nextCreateOrderOutcome = {
      outcome: 'CREATED',
      provider: 'local_test_gw',
      providerOrderId: `ord-sep-${runSuffix}`,
    };
    const att = await publicBookings.initiatePaymentAttempt(
      created.bookingGroup.groupReference,
      {
        email,
        confirmationCode: code,
        method: PaymentMethod.CARD,
        idempotencyKey: `sep-att-${runSuffix}`,
      },
    );
    gatewayAdapter.nextWebhookEvent = {
      kind: 'PAYMENT',
      provider: 'local_test_gw',
      providerEventId: `evt-sep-cap-${runSuffix}`,
      providerOrderId: att.attempt.providerOrderId,
      providerPaymentId: `pay-sep-${runSuffix}`,
      status: 'CAPTURED',
      capturedAmount: '300.00',
      capturedCurrency: 'USD',
    };
    await publicBookings.handlePaymentWebhook('local_test_gw', {}, Buffer.from('{}'));

    // 3. Check in the online reservation -> RoomFolio created with Night 1 charge, 0 folio payments
    const checkedIn = await bookingsService.checkIn(orgId, propertyId, bkId, staffUserId);
    expect(checkedIn.status).toBe(BookingStatus.CHECKED_IN);
    expect(checkedIn.onlinePaymentSummary?.verifiedPaidAmount).toBe('300.00');
    expect(checkedIn.folio).toBeTruthy();

    const folioPayments = await prisma.payment.findMany({
      where: { folioId: checkedIn.folio!.id },
    });
    expect(folioPayments).toHaveLength(0);

    // 4. Registration card prints cleanly even though createdBy is null for ONLINE_WEB
    const regCard = await printingService.getRegistrationCard(orgId, propertyId, bkId);
    expect(regCard.booking.preparedBy).toBe('Online Web Reservation');

    // 5. Paid ONLINE_WEB booking marked NO_SHOW preserves BOOKING_MARKED_NO_SHOW event
    const noShowBooking = await publicBookings.createOnlineBookingGroup({
      propertyId,
      roomTypeId,
      checkInDate: '2029-09-10',
      checkOutDate: '2029-09-12',
      adults: 1,
      children: 0,
      rooms: 1,
      firstName: 'No',
      lastName: 'Show',
      email: `noshow-${runSuffix}@it.local`,
      phone: '+15550009002',
      idempotencyKey: `ns-grp-${runSuffix}`,
    });
    const nsPay = await publicBookings.initiatePaymentAttempt(
      noShowBooking.bookingGroup.groupReference,
      {
        email: `noshow-${runSuffix}@it.local`,
        confirmationCode: noShowBooking.confirmationCode!,
        method: PaymentMethod.CARD,
        idempotencyKey: `ns-att-${runSuffix}`,
      },
    );
    gatewayAdapter.nextWebhookEvent = {
      kind: 'PAYMENT',
      provider: 'local_test_gw',
      providerEventId: `evt-ns-cap-${runSuffix}`,
      providerOrderId: nsPay.attempt.providerOrderId,
      providerPaymentId: `pay-ns-${runSuffix}`,
      status: 'CAPTURED',
      capturedAmount: '300.00',
      capturedCurrency: 'USD',
    };
    await publicBookings.handlePaymentWebhook('local_test_gw', {}, Buffer.from('{}'));

    const nsRes = await bookingsService.markNoShow(
      orgId,
      propertyId,
      noShowBooking.bookingGroup.bookings[0].id,
      staffUserId,
    );
    expect(nsRes.status).toBe(BookingStatus.NO_SHOW);
    const nsEvents = await prisma.bookingPaymentEvent.findMany({
      where: {
        bookingGroupId: noShowBooking.bookingGroup.id,
        eventType: BookingPaymentEventType.BOOKING_MARKED_NO_SHOW,
      },
    });
    expect(nsEvents).toHaveLength(1);
  });
});
