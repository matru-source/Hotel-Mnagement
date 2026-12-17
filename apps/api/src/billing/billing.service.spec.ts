import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  FolioChargeSource,
  FolioStatus,
  PaymentMethod,
  PaymentStatus,
  PaymentTransactionType,
  Prisma,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { BillingService } from './billing.service';

describe('BillingService', () => {
  let service: BillingService;
  let prismaMock: any;
  let auditMock: any;
  let realtimeMock: any;

  const orgId = 'org-1';
  const propId = 'prop-1';
  const folioId = 'folio-1';
  const actorId = 'user-1';

  beforeEach(() => {
    prismaMock = {
      roomFolio: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      folioLineItem: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      payment: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      booking: { findUnique: jest.fn() },
      $queryRaw: jest.fn(),
      $transaction: jest.fn(async (cb) => cb(prismaMock)),
    };
    auditMock = { log: jest.fn().mockResolvedValue(undefined) };
    realtimeMock = { emitToProperty: jest.fn() };

    service = new BillingService(
      prismaMock as unknown as PrismaService,
      auditMock as unknown as AuditService,
      realtimeMock as unknown as RealtimeGateway,
    );
  });

  it('requires mandatory reason for ADJUSTMENT and rejects zero amount', async () => {
    await expect(
      service.postCharge(orgId, propId, folioId, actorId, {
        chargeType: FolioChargeSource.ADJUSTMENT,
        description: 'Discount',
        unitAmount: 0,
        reason: 'Valid reason text',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.postCharge(orgId, propId, folioId, actorId, {
        chargeType: FolioChargeSource.ADJUSTMENT,
        description: 'Discount',
        unitAmount: -10,
        reason: 'abc',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects charging a non-OPEN folio', async () => {
    prismaMock.$queryRaw.mockResolvedValue([
      {
        id: folioId,
        status: FolioStatus.SETTLED,
        currency: 'USD',
        booking_id: 'bk-1',
        folio_number: 'FOL-1',
      },
    ]);

    await expect(
      service.postCharge(orgId, propId, folioId, actorId, {
        chargeType: FolioChargeSource.MANUAL_CHARGE,
        description: 'Minibar',
        quantity: 1,
        unitAmount: 15,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects duplicate idempotencyKey with mismatched payment details', async () => {
    prismaMock.$queryRaw.mockResolvedValue([
      {
        id: folioId,
        status: FolioStatus.OPEN,
        currency: 'USD',
        booking_id: 'bk-1',
        folio_number: 'FOL-1',
      },
    ]);
    prismaMock.payment.findUnique.mockResolvedValue({
      id: 'pmt-1',
      folioId,
      transactionType: PaymentTransactionType.PAYMENT,
      method: PaymentMethod.CASH,
      amount: new Prisma.Decimal('100.00'),
    });

    await expect(
      service.recordPayment(orgId, propId, folioId, actorId, {
        amount: 150,
        method: PaymentMethod.CASH,
        idempotencyKey: 'idem-same-key-1',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('prevents voiding a payment that already has linked completed refunds', async () => {
    prismaMock.payment.findFirst.mockResolvedValue({ id: 'pmt-1', folioId });
    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: folioId,
          status: FolioStatus.OPEN,
          currency: 'USD',
          booking_id: 'bk-1',
          folio_number: 'FOL-1',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'pmt-1',
          folio_id: folioId,
          transaction_type: PaymentTransactionType.PAYMENT,
          parent_payment_id: null,
          amount: new Prisma.Decimal('100.00'),
          currency: 'USD',
          method: PaymentMethod.CARD,
          status: PaymentStatus.COMPLETED,
          receipt_number: 'RCP-1',
        },
      ]);
    prismaMock.payment.count.mockResolvedValue(1);

    await expect(
      service.voidPayment(orgId, propId, 'pmt-1', actorId, { reason: 'Duplicate entry' }),
    ).rejects.toThrow(ConflictException);
  });

  it('blocks refund exceeding remaining refundable payment amount', async () => {
    prismaMock.payment.findFirst.mockResolvedValue({ id: 'pmt-1', folioId });
    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: folioId,
          status: FolioStatus.OPEN,
          currency: 'USD',
          booking_id: 'bk-1',
          folio_number: 'FOL-1',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'pmt-1',
          folio_id: folioId,
          transaction_type: PaymentTransactionType.PAYMENT,
          parent_payment_id: null,
          amount: new Prisma.Decimal('100.00'),
          currency: 'USD',
          method: PaymentMethod.CARD,
          status: PaymentStatus.COMPLETED,
          receipt_number: 'RCP-1',
        },
      ]);
    prismaMock.payment.findUnique.mockResolvedValue(null);
    prismaMock.payment.findMany.mockResolvedValue([{ amount: new Prisma.Decimal('60.00') }]);

    await expect(
      service.refundPayment(orgId, propId, 'pmt-1', actorId, {
        amount: 50,
        method: PaymentMethod.CARD,
        idempotencyKey: 'idem-over-refund',
        reason: 'Partial refund',
      }),
    ).rejects.toThrow(ConflictException);
  });
});
