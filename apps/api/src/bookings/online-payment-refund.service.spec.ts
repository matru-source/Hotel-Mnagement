import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import {
  BookingPaymentEventType,
  BookingPaymentRefundStatus,
  BookingPaymentStatus,
  Prisma,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PaymentGatewayService } from '../payment-gateway/payment-gateway.service';
import { PrismaService } from '../prisma/prisma.service';
import { OnlinePaymentRefundService } from './online-payment-refund.service';

describe('OnlinePaymentRefundService', () => {
  let service: OnlinePaymentRefundService;
  let prismaMock: any;
  let auditMock: any;
  let paymentGatewayMock: any;

  const orgId = 'org-1';
  const propId = 'prop-1';
  const attemptId = 'att-1';
  const groupId = 'grp-1';
  const actorId = 'user-1';

  beforeEach(() => {
    prismaMock = {
      bookingPaymentAttempt: { findFirst: jest.fn(), update: jest.fn() },
      booking: { findMany: jest.fn() },
      bookingPaymentRefund: {
        findUnique: jest.fn(),
        findUniqueOrThrow: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      bookingPaymentEvent: { create: jest.fn() },
      $queryRaw: jest.fn(),
      $transaction: jest.fn(async (cb) => cb(prismaMock)),
    };
    auditMock = { log: jest.fn().mockResolvedValue(undefined) };
    paymentGatewayMock = {
      isConfigured: jest.fn(() => true),
      refundPayment: jest.fn(),
    };

    service = new OnlinePaymentRefundService(
      prismaMock as unknown as PrismaService,
      auditMock as unknown as AuditService,
      paymentGatewayMock as unknown as PaymentGatewayService,
    );
  });

  it('rejects refund requests with 503 when payment gateway is unconfigured', async () => {
    paymentGatewayMock.isConfigured.mockReturnValue(false);
    paymentGatewayMock.refundPayment.mockRejectedValue(
      new ServiceUnavailableException('Online payment gateway is not configured'),
    );

    await expect(
      service.requestRefund(orgId, propId, attemptId, actorId, {
        idempotencyKey: 'rfd-1',
        reason: 'Late payment refund',
      }),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('prevents over-refunding beyond capturedAmount - (confirmed + pending)', async () => {
    prismaMock.bookingPaymentAttempt.findFirst.mockResolvedValue({ bookingGroupId: groupId });
    prismaMock.booking.findMany.mockResolvedValue([{ roomId: 'room-1' }]);
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: 'room-1' }])
      .mockResolvedValueOnce([{ id: groupId, group_reference: 'GRP-1' }])
      .mockResolvedValueOnce([{ id: 'bk-1', room_id: 'room-1' }])
      .mockResolvedValueOnce([
        {
          id: attemptId,
          booking_group_id: groupId,
          provider: 'mock_gw',
          provider_payment_id: 'pay-1',
          captured_amount: new Prisma.Decimal('300.00'),
          captured_currency: 'USD',
          status: BookingPaymentStatus.REFUND_REQUIRED,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'rfd-existing',
          amount: new Prisma.Decimal('200.00'),
          status: BookingPaymentRefundStatus.PENDING,
        },
      ]);
    prismaMock.bookingPaymentRefund.findUnique.mockResolvedValue(null);

    await expect(
      service.requestRefund(orgId, propId, attemptId, actorId, {
        idempotencyKey: 'rfd-over',
        reason: 'Over-refund attempt',
        amount: 150,
      }),
    ).rejects.toThrow(ConflictException);
    expect(paymentGatewayMock.refundPayment).not.toHaveBeenCalled();
  });

  it('keeps refund PENDING and attempt REFUND_REQUIRED when gateway call outcome is UNCERTAIN (timeout)', async () => {
    prismaMock.bookingPaymentAttempt.findFirst.mockResolvedValue({ bookingGroupId: groupId });
    prismaMock.booking.findMany.mockResolvedValue([{ roomId: 'room-1' }]);

    const setupTxLocks = (existingRefunds: any[]) => {
      prismaMock.$queryRaw
        .mockResolvedValueOnce([{ id: 'room-1' }])
        .mockResolvedValueOnce([{ id: groupId, group_reference: 'GRP-1' }])
        .mockResolvedValueOnce([{ id: 'bk-1', room_id: 'room-1' }])
        .mockResolvedValueOnce([
          {
            id: attemptId,
            booking_group_id: groupId,
            provider: 'mock_gw',
            provider_payment_id: 'pay-1',
            captured_amount: new Prisma.Decimal('300.00'),
            captured_currency: 'USD',
            status: BookingPaymentStatus.REFUND_REQUIRED,
          },
        ])
        .mockResolvedValueOnce(existingRefunds);
    };

    // Tx #1: reserve PENDING refund
    setupTxLocks([]);
    prismaMock.bookingPaymentRefund.findUnique.mockResolvedValue(null);
    prismaMock.bookingPaymentRefund.create.mockResolvedValue({
      id: 'rfd-1',
      bookingGroupId: groupId,
      attemptId,
      idempotencyKey: 'rfd-timeout-1',
      provider: 'mock_gw',
      amount: new Prisma.Decimal('300.00'),
      currency: 'USD',
      status: BookingPaymentRefundStatus.PENDING,
    });

    paymentGatewayMock.refundPayment.mockResolvedValue({
      outcome: 'UNCERTAIN',
      reason: 'Gateway timeout during refund',
    });

    // Tx #2: finalize UNCERTAIN without transitioning to REFUNDED
    setupTxLocks([
      {
        id: 'rfd-1',
        amount: new Prisma.Decimal('300.00'),
        status: BookingPaymentRefundStatus.PENDING,
      },
    ]);
    prismaMock.bookingPaymentRefund.findUniqueOrThrow.mockResolvedValue({
      id: 'rfd-1',
      bookingGroupId: groupId,
      attemptId,
      idempotencyKey: 'rfd-timeout-1',
      provider: 'mock_gw',
      amount: new Prisma.Decimal('300.00'),
      currency: 'USD',
      status: BookingPaymentRefundStatus.PENDING,
    });

    const res = await service.requestRefund(orgId, propId, attemptId, actorId, {
      idempotencyKey: 'rfd-timeout-1',
      reason: 'Late payment refund',
    });

    expect(res.refund.status).toBe(BookingPaymentRefundStatus.PENDING);
    expect(prismaMock.bookingPaymentAttempt.update).not.toHaveBeenCalled();
    expect(prismaMock.bookingPaymentEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: BookingPaymentEventType.REFUND_UNCERTAIN,
        }),
      }),
    );
  });
});
