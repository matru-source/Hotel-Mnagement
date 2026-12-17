import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { SYSTEM_ROLE_CODES } from '@hrms/shared';
import {
  BookingPaymentEventType,
  BookingPaymentStatus,
  BookingSource,
  BookingStatus,
  FolioStatus,
  Prisma,
  PropertyType,
  RoomCleaningStatus,
  RoomOccupancyStatus,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { BookingsService } from './bookings.service';

describe('BookingsService', () => {
  let service: BookingsService;
  let prismaMock: any;
  let auditMock: any;
  let realtimeMock: any;

  const orgId = 'org-1';
  const propId = 'prop-1';
  const actorId = 'user-1';

  beforeEach(() => {
    prismaMock = {
      property: { findFirst: jest.fn(), findUniqueOrThrow: jest.fn() },
      guest: { findFirst: jest.fn() },
      roomType: { findFirst: jest.fn() },
      room: { findMany: jest.fn(), findUniqueOrThrow: jest.fn(), update: jest.fn() },
      roomCleaningLog: { create: jest.fn() },
      booking: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUniqueOrThrow: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      bookingGroup: { findFirst: jest.fn() },
      bookingPaymentAttempt: { update: jest.fn() },
      bookingPaymentEvent: { create: jest.fn() },
      roomFolio: { create: jest.fn(), update: jest.fn() },
      folioLineItem: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn() },
      payment: { findMany: jest.fn() },
      $queryRaw: jest.fn(),
      $transaction: jest.fn(async (cb) => cb(prismaMock)),
    };
    auditMock = { log: jest.fn().mockResolvedValue(undefined) };
    realtimeMock = { emitToProperty: jest.fn() };

    service = new BookingsService(
      prismaMock as unknown as PrismaService,
      auditMock as unknown as AuditService,
      realtimeMock as unknown as RealtimeGateway,
    );
  });

  it('rejects overlapping booking inside locked transaction', async () => {
    prismaMock.property.findFirst.mockResolvedValue({
      id: propId,
      type: PropertyType.HOTEL_AND_RESTAURANT,
      isActive: true,
    });
    prismaMock.guest.findFirst.mockResolvedValue({ id: 'guest-1' });
    prismaMock.$queryRaw.mockResolvedValue([
      {
        id: 'room-1',
        room_type_id: 'rt-1',
        room_number: '101',
        occupancy_status: RoomOccupancyStatus.VACANT,
        cleaning_status: RoomCleaningStatus.CLEAN,
        is_active: true,
      },
    ]);
    prismaMock.roomType.findFirst.mockResolvedValue({
      id: 'rt-1',
      baseRate: new Prisma.Decimal('150.00'),
      maxOccupancy: 2,
      isActive: true,
    });
    prismaMock.booking.findFirst.mockResolvedValue({ id: 'existing-bk', bookingNumber: 'BK-1' });

    await expect(
      service.createBooking(orgId, propId, actorId, {
        guestId: 'guest-1',
        roomId: 'room-1',
        checkInDate: '2026-12-10',
        checkOutDate: '2026-12-12',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('blocks check-in when room is DIRTY', async () => {
    prismaMock.booking.findFirst.mockResolvedValueOnce({
      id: 'bk-1',
      roomId: 'room-1',
    });
    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 'room-1',
          room_type_id: 'rt-1',
          room_number: '101',
          occupancy_status: RoomOccupancyStatus.VACANT,
          cleaning_status: RoomCleaningStatus.DIRTY,
          is_active: true,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'bk-1',
          status: BookingStatus.RESERVED,
          room_id: 'room-1',
          guest_id: 'guest-1',
          booking_number: 'BK-1',
          check_in_date: new Date('2026-12-10T00:00:00.000Z'),
          check_out_date: new Date('2026-12-12T00:00:00.000Z'),
          nightly_rate: new Prisma.Decimal('150.00'),
        },
      ]);

    await expect(service.checkIn(orgId, propId, 'bk-1', actorId)).rejects.toThrow(
      ConflictException,
    );
  });

  it('rejects duplicate Night 1 posting for same stayDate', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 'bk-1',
          status: BookingStatus.CHECKED_IN,
          room_id: 'room-1',
          guest_id: 'guest-1',
          booking_number: 'BK-1',
          check_in_date: new Date('2026-12-10T00:00:00.000Z'),
          check_out_date: new Date('2026-12-12T00:00:00.000Z'),
          nightly_rate: new Prisma.Decimal('150.00'),
        },
      ])
      .mockResolvedValueOnce([{ id: 'folio-1', status: FolioStatus.OPEN }]);
    prismaMock.folioLineItem.findFirst.mockResolvedValue({ id: 'existing-night1' });

    await expect(
      service.postRoomNightCharge(orgId, propId, 'bk-1', actorId, { stayDate: '2026-12-10' }),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects Reception checkout on unpaid balance and blocks Reception override', async () => {
    const setupCheckoutMocks = () => {
      prismaMock.booking.findFirst.mockResolvedValueOnce({
        id: 'bk-1',
        roomId: 'room-1',
      });
      prismaMock.$queryRaw
        .mockResolvedValueOnce([
          {
            id: 'room-1',
            room_type_id: 'rt-1',
            room_number: '101',
            occupancy_status: RoomOccupancyStatus.OCCUPIED,
            cleaning_status: RoomCleaningStatus.CLEAN,
            is_active: true,
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 'bk-1',
            status: BookingStatus.CHECKED_IN,
            room_id: 'room-1',
            guest_id: 'guest-1',
            booking_number: 'BK-1',
            check_in_date: new Date('2026-12-10T00:00:00.000Z'),
            check_out_date: new Date('2026-12-12T00:00:00.000Z'),
            nightly_rate: new Prisma.Decimal('150.00'),
          },
        ])
        .mockResolvedValueOnce([{ id: 'folio-1', status: FolioStatus.OPEN }]);

      prismaMock.folioLineItem.findMany.mockResolvedValue([
        { totalAmount: new Prisma.Decimal('150.00'), isVoided: false },
      ]);
      prismaMock.payment.findMany.mockResolvedValue([]);
    };

    const receptionUser: any = {
      sub: 'rec-1',
      roles: [SYSTEM_ROLE_CODES.RECEPTION],
    };

    setupCheckoutMocks();
    await expect(
      service.checkOut(orgId, propId, 'bk-1', receptionUser, {}),
    ).rejects.toThrow(ConflictException);

    setupCheckoutMocks();
    await expect(
      service.checkOut(orgId, propId, 'bk-1', receptionUser, {
        overrideUnpaidBalance: true,
        overrideReason: 'Corporate billing',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('requires mandatory overrideReason for MASTER_MANAGER unpaid balance checkout', async () => {
    prismaMock.booking.findFirst.mockResolvedValueOnce({
      id: 'bk-1',
      roomId: 'room-1',
    });
    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 'room-1',
          room_type_id: 'rt-1',
          room_number: '101',
          occupancy_status: RoomOccupancyStatus.OCCUPIED,
          cleaning_status: RoomCleaningStatus.CLEAN,
          is_active: true,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'bk-1',
          status: BookingStatus.CHECKED_IN,
          room_id: 'room-1',
          guest_id: 'guest-1',
          booking_number: 'BK-1',
          check_in_date: new Date('2026-12-10T00:00:00.000Z'),
          check_out_date: new Date('2026-12-12T00:00:00.000Z'),
          nightly_rate: new Prisma.Decimal('150.00'),
        },
      ])
      .mockResolvedValueOnce([{ id: 'folio-1', status: FolioStatus.OPEN }]);

    prismaMock.folioLineItem.findMany.mockResolvedValue([
      { totalAmount: new Prisma.Decimal('150.00'), isVoided: false },
    ]);
    prismaMock.payment.findMany.mockResolvedValue([]);

    const masterUser: any = {
      sub: 'mm-1',
      roles: [SYSTEM_ROLE_CODES.MASTER_MANAGER],
    };

    await expect(
      service.checkOut(orgId, propId, 'bk-1', masterUser, {
        overrideUnpaidBalance: true,
        overrideReason: 'abc',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('retries stale room_id during check-in lock and throws ConflictException after 3 attempts', async () => {
    // 3 consecutive stale pre-read mismatches
    for (let i = 0; i < 3; i++) {
      prismaMock.booking.findFirst.mockResolvedValueOnce({ id: 'bk-1', roomId: 'room-old' });
      prismaMock.$queryRaw
        .mockResolvedValueOnce([
          {
            id: 'room-old',
            room_type_id: 'rt-1',
            room_number: '101',
            occupancy_status: RoomOccupancyStatus.VACANT,
            cleaning_status: RoomCleaningStatus.CLEAN,
            is_active: true,
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 'bk-1',
            status: BookingStatus.RESERVED,
            room_id: 'room-new',
            guest_id: 'guest-1',
            booking_number: 'BK-1',
            check_in_date: new Date('2026-12-10T00:00:00.000Z'),
            check_out_date: new Date('2026-12-12T00:00:00.000Z'),
            nightly_rate: new Prisma.Decimal('150.00'),
          },
        ]);
    }

    await expect(service.checkIn(orgId, propId, 'bk-1', actorId)).rejects.toThrow(
      ConflictException,
    );
    expect(prismaMock.booking.findFirst).toHaveBeenCalledTimes(3);
    expect(prismaMock.booking.update).not.toHaveBeenCalled();
  });

  it('rejects single-room cancellation of a paid multi-room ONLINE_WEB booking and flags single-room as REFUND_REQUIRED', async () => {
    // Multi-room rejection
    prismaMock.booking.findFirst.mockResolvedValueOnce({
      id: 'bk-1',
      roomId: 'room-1',
      bookingSource: BookingSource.ONLINE_WEB,
      bookingGroupId: 'grp-1',
    });
    prismaMock.booking.findMany.mockResolvedValueOnce([{ roomId: 'room-1' }, { roomId: 'room-2' }]);
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: 'room-1' }])
      .mockResolvedValueOnce([{ id: 'room-2' }])
      .mockResolvedValueOnce([{ id: 'grp-1', room_count: 2, group_reference: 'GRP-MULTI' }])
      .mockResolvedValueOnce([
        {
          id: 'bk-1',
          status: BookingStatus.RESERVED,
          room_id: 'room-1',
          guest_id: 'guest-1',
          booking_number: 'BK-1',
          booking_source: BookingSource.ONLINE_WEB,
          booking_group_id: 'grp-1',
          check_in_date: new Date('2026-12-10T00:00:00.000Z'),
          check_out_date: new Date('2026-12-12T00:00:00.000Z'),
          nightly_rate: new Prisma.Decimal('150.00'),
        },
        {
          id: 'bk-2',
          status: BookingStatus.RESERVED,
          room_id: 'room-2',
          guest_id: 'guest-1',
          booking_number: 'BK-2',
          booking_source: BookingSource.ONLINE_WEB,
          booking_group_id: 'grp-1',
          check_in_date: new Date('2026-12-10T00:00:00.000Z'),
          check_out_date: new Date('2026-12-12T00:00:00.000Z'),
          nightly_rate: new Prisma.Decimal('150.00'),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'att-1',
          status: BookingPaymentStatus.VERIFIED,
          provider: 'test_gw',
          amount: new Prisma.Decimal('600.00'),
          currency: 'USD',
          captured_amount: new Prisma.Decimal('600.00'),
          captured_currency: 'USD',
        },
      ]);

    await expect(
      service.cancelBooking(orgId, propId, 'bk-1', actorId, { reason: 'Guest request' }),
    ).rejects.toThrow(ConflictException);

    // Single-room paid online booking cancellation transitions payment attempt to REFUND_REQUIRED
    prismaMock.booking.findFirst
      .mockResolvedValueOnce({
        id: 'bk-single',
        roomId: 'room-1',
        bookingSource: BookingSource.ONLINE_WEB,
        bookingGroupId: 'grp-single',
      })
      .mockResolvedValueOnce({
        id: 'bk-single',
        bookingNumber: 'BK-SINGLE',
        status: BookingStatus.CANCELLED,
        bookingSource: BookingSource.ONLINE_WEB,
        bookingGroupId: 'grp-single',
        checkInDate: new Date('2026-12-10T00:00:00.000Z'),
        checkOutDate: new Date('2026-12-12T00:00:00.000Z'),
        nights: 2,
        adults: 2,
        children: 0,
        nightlyRate: new Prisma.Decimal('150.00'),
        specialRequests: null,
        checkedInAt: null,
        checkedOutAt: null,
        cancellationReason: 'Guest changed plans',
        createdAt: new Date(),
        updatedAt: new Date(),
        room: { id: 'room-1', roomNumber: '101', floor: '1', occupancyStatus: RoomOccupancyStatus.VACANT, cleaningStatus: RoomCleaningStatus.CLEAN },
        roomType: { id: 'rt-1', code: 'STD', name: 'Standard' },
        guest: { id: 'guest-1', firstName: 'Ada', lastName: 'Lovelace', email: null, phone: null },
        folio: null,
        bookingGroup: null,
      });
    prismaMock.booking.findMany.mockResolvedValueOnce([{ roomId: 'room-1' }]);
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: 'room-1' }])
      .mockResolvedValueOnce([{ id: 'grp-single', room_count: 1, group_reference: 'GRP-SINGLE' }])
      .mockResolvedValueOnce([
        {
          id: 'bk-single',
          status: BookingStatus.RESERVED,
          room_id: 'room-1',
          guest_id: 'guest-1',
          booking_number: 'BK-SINGLE',
          booking_source: BookingSource.ONLINE_WEB,
          booking_group_id: 'grp-single',
          check_in_date: new Date('2026-12-10T00:00:00.000Z'),
          check_out_date: new Date('2026-12-12T00:00:00.000Z'),
          nightly_rate: new Prisma.Decimal('150.00'),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'att-single',
          status: BookingPaymentStatus.VERIFIED,
          provider: 'test_gw',
          amount: new Prisma.Decimal('300.00'),
          currency: 'USD',
          captured_amount: new Prisma.Decimal('300.00'),
          captured_currency: 'USD',
        },
      ]);

    await service.cancelBooking(orgId, propId, 'bk-single', actorId, {
      reason: 'Guest changed plans',
    });

    expect(prismaMock.bookingPaymentAttempt.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'att-single' },
        data: expect.objectContaining({ status: BookingPaymentStatus.REFUND_REQUIRED }),
      }),
    );
    expect(prismaMock.bookingPaymentEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: BookingPaymentEventType.CANCELLATION_REFUND_REQUIRED,
        }),
      }),
    );
  });

  it('records BOOKING_MARKED_NO_SHOW when paid online booking is marked NO_SHOW', async () => {
    prismaMock.booking.findFirst
      .mockResolvedValueOnce({
        id: 'bk-ns',
        roomId: 'room-1',
        bookingSource: BookingSource.ONLINE_WEB,
        bookingGroupId: 'grp-1',
      })
      .mockResolvedValueOnce({
        id: 'bk-ns',
        bookingNumber: 'BK-NS',
        status: BookingStatus.NO_SHOW,
        bookingSource: BookingSource.ONLINE_WEB,
        bookingGroupId: 'grp-1',
        checkInDate: new Date('2026-12-10T00:00:00.000Z'),
        checkOutDate: new Date('2026-12-12T00:00:00.000Z'),
        nights: 2,
        adults: 2,
        children: 0,
        nightlyRate: new Prisma.Decimal('150.00'),
        specialRequests: null,
        checkedInAt: null,
        checkedOutAt: null,
        cancellationReason: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        room: { id: 'room-1', roomNumber: '101', floor: '1', occupancyStatus: RoomOccupancyStatus.VACANT, cleaningStatus: RoomCleaningStatus.CLEAN },
        roomType: { id: 'rt-1', code: 'STD', name: 'Standard' },
        guest: { id: 'guest-1', firstName: 'Ada', lastName: 'Lovelace', email: null, phone: null },
        folio: null,
        bookingGroup: null,
      });
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: 'room-1' }])
      .mockResolvedValueOnce([{ id: 'grp-1', room_count: 1, group_reference: 'GRP-1' }])
      .mockResolvedValueOnce([
        {
          id: 'bk-ns',
          status: BookingStatus.RESERVED,
          room_id: 'room-1',
          guest_id: 'guest-1',
          booking_number: 'BK-NS',
          booking_source: BookingSource.ONLINE_WEB,
          booking_group_id: 'grp-1',
          check_in_date: new Date('2026-12-10T00:00:00.000Z'),
          check_out_date: new Date('2026-12-12T00:00:00.000Z'),
          nightly_rate: new Prisma.Decimal('150.00'),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'att-1',
          status: BookingPaymentStatus.VERIFIED,
          provider: 'test_gw',
          amount: new Prisma.Decimal('300.00'),
          currency: 'USD',
          captured_amount: new Prisma.Decimal('300.00'),
          captured_currency: 'USD',
        },
      ]);

    await service.markNoShow(orgId, propId, 'bk-ns', actorId);

    expect(prismaMock.bookingPaymentEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: BookingPaymentEventType.BOOKING_MARKED_NO_SHOW,
        }),
      }),
    );
  });
});
