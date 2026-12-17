import { BookingPaymentStatus, BookingStatus, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { BookingExpiryService } from './booking-expiry.service';

describe('BookingExpiryService', () => {
  let service: BookingExpiryService;
  let prismaMock: any;
  let auditMock: any;
  let realtimeMock: any;

  const orgId = 'org-1';
  const propId = 'prop-1';
  const groupId = 'grp-1';

  beforeEach(() => {
    prismaMock = {
      booking: {
        findMany: jest.fn(),
        updateMany: jest.fn(),
      },
      bookingPaymentAttempt: {
        updateMany: jest.fn(),
      },
      bookingPaymentEvent: {
        create: jest.fn(),
      },
      $queryRaw: jest.fn(),
      $transaction: jest.fn(async (cb) => cb(prismaMock)),
    };
    auditMock = { log: jest.fn().mockResolvedValue(undefined) };
    realtimeMock = { emitToProperty: jest.fn() };

    service = new BookingExpiryService(
      prismaMock as unknown as PrismaService,
      auditMock as unknown as AuditService,
      realtimeMock as unknown as RealtimeGateway,
    );
  });

  it('aborts and does not emit events when updated child booking count mismatches group.room_count', async () => {
    const past = new Date(Date.now() - 60_000);
    prismaMock.booking.findMany.mockResolvedValue([
      { id: 'bk-1', roomId: 'room-1' },
      { id: 'bk-2', roomId: 'room-2' },
    ]);
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: 'room-1' }])
      .mockResolvedValueOnce([{ id: 'room-2' }])
      .mockResolvedValueOnce([
        {
          id: groupId,
          organization_id: orgId,
          property_id: propId,
          group_reference: 'GRP-1',
          room_count: 2,
          total_amount: new Prisma.Decimal('400.00'),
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
        {
          id: 'bk-2',
          room_id: 'room-2',
          status: BookingStatus.PENDING_PAYMENT,
          payment_expires_at: past,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'att-1',
          status: BookingPaymentStatus.PENDING,
        },
      ]);

    // Simulate count mismatch (only 1 updated when group expects 2)
    prismaMock.booking.updateMany.mockResolvedValue({ count: 1 });

    await expect(service.expireSingleBookingGroup(orgId, propId, groupId)).rejects.toThrow(
      'Atomic group expiry aborted',
    );
    expect(prismaMock.bookingPaymentAttempt.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.bookingPaymentEvent.create).not.toHaveBeenCalled();
    expect(realtimeMock.emitToProperty).not.toHaveBeenCalled();
  });

  it('skips expiry when a verified or refund-required payment attempt exists', async () => {
    const past = new Date(Date.now() - 60_000);
    prismaMock.booking.findMany.mockResolvedValue([{ id: 'bk-1', roomId: 'room-1' }]);
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: 'room-1' }])
      .mockResolvedValueOnce([
        {
          id: groupId,
          organization_id: orgId,
          property_id: propId,
          group_reference: 'GRP-1',
          room_count: 1,
          total_amount: new Prisma.Decimal('200.00'),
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
          status: BookingPaymentStatus.VERIFIED,
        },
      ]);

    const expired = await service.expireSingleBookingGroup(orgId, propId, groupId);
    expect(expired).toBe(false);
    expect(prismaMock.booking.updateMany).not.toHaveBeenCalled();
    expect(realtimeMock.emitToProperty).not.toHaveBeenCalled();
  });

  it('atomically expires child bookings, PENDING/UNCERTAIN attempts, event log, and audit log', async () => {
    const past = new Date(Date.now() - 60_000);
    prismaMock.booking.findMany.mockResolvedValue([
      { id: 'bk-1', roomId: 'room-1' },
      { id: 'bk-2', roomId: 'room-2' },
    ]);
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: 'room-1' }])
      .mockResolvedValueOnce([{ id: 'room-2' }])
      .mockResolvedValueOnce([
        {
          id: groupId,
          organization_id: orgId,
          property_id: propId,
          group_reference: 'GRP-1',
          room_count: 2,
          total_amount: new Prisma.Decimal('400.00'),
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
        {
          id: 'bk-2',
          room_id: 'room-2',
          status: BookingStatus.PENDING_PAYMENT,
          payment_expires_at: past,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'att-uncertain',
          status: BookingPaymentStatus.ORDER_CREATION_UNCERTAIN,
        },
      ]);

    prismaMock.booking.updateMany.mockResolvedValue({ count: 2 });
    prismaMock.bookingPaymentAttempt.updateMany.mockResolvedValue({ count: 1 });

    const expired = await service.expireSingleBookingGroup(orgId, propId, groupId);
    expect(expired).toBe(true);
    expect(prismaMock.bookingPaymentAttempt.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: BookingPaymentStatus.EXPIRED },
      }),
    );
    expect(prismaMock.bookingPaymentEvent.create).toHaveBeenCalledTimes(1);
    expect(auditMock.log).toHaveBeenCalledTimes(1);
    expect(realtimeMock.emitToProperty).toHaveBeenCalledTimes(1);
  });
});
