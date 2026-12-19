import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BookingStatus,
  FolioChargeSource,
  FolioStatus,
  PaymentStatus,
  PaymentTransactionType,
  Prisma,
} from '@prisma/client';
import { randomBytes } from 'crypto';
import { AuditService } from '../audit/audit.service';
import {
  calculateFolioLedger,
  reconcileFolioBalance,
} from '../common/utils/folio-ledger.util';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import {
  CreateRefundDto,
  PostFolioChargeDto,
  RecordPaymentDto,
  VoidReasonDto,
} from './dto/billing.dto';

interface LockedFolioRow {
  id: string;
  status: FolioStatus;
  currency: string;
  booking_id: string;
  folio_number: string;
}

interface LockedPaymentRow {
  id: string;
  folio_id: string;
  transaction_type: PaymentTransactionType;
  parent_payment_id: string | null;
  amount: Prisma.Decimal;
  currency: string;
  method: string;
  status: PaymentStatus;
  receipt_number: string;
}

function generateReceiptNumber(prefix: 'RCP' | 'RFD'): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${datePart}-${suffix}`;
}

@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly realtimeGateway: RealtimeGateway,
  ) {}

  async listFolios(
    organizationId: string,
    propertyId: string,
    filters: { status?: FolioStatus; search?: string } = {},
  ) {
    const search = filters.search?.trim();
    const folios = await this.prisma.roomFolio.findMany({
      where: {
        organizationId,
        propertyId,
        ...(filters.status ? { status: filters.status } : {}),
        ...(search
          ? {
              OR: [
                { folioNumber: { contains: search, mode: 'insensitive' } },
                { booking: { bookingNumber: { contains: search, mode: 'insensitive' } } },
                { booking: { room: { roomNumber: { contains: search, mode: 'insensitive' } } } },
                { guest: { firstName: { contains: search, mode: 'insensitive' } } },
                { guest: { lastName: { contains: search, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      orderBy: [{ openedAt: 'desc' }],
      include: {
        booking: {
          select: {
            id: true,
            bookingNumber: true,
            status: true,
            room: { select: { id: true, roomNumber: true } },
          },
        },
        guest: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
    });

    return folios.map((f) => ({
      ...f,
      balanceSnapshot: f.balanceSnapshot.toFixed(2),
    }));
  }

  async getFolioDetail(organizationId: string, propertyId: string, folioId: string) {
    const folio = await this.prisma.roomFolio.findFirst({
      where: { id: folioId, organizationId, propertyId },
      include: {
        booking: {
          select: {
            id: true,
            bookingNumber: true,
            status: true,
            checkInDate: true,
            checkOutDate: true,
            nightlyRate: true,
            room: { select: { id: true, roomNumber: true, floor: true } },
            roomType: { select: { id: true, code: true, name: true } },
          },
        },
        guest: {
          select: { id: true, firstName: true, lastName: true, phone: true, email: true },
        },
        checkoutOverrideBy: {
          select: { id: true, username: true, firstName: true, lastName: true },
        },
        lineItems: {
          orderBy: { postedAt: 'asc' },
          include: {
            postedBy: { select: { id: true, username: true, firstName: true, lastName: true } },
            voidedBy: { select: { id: true, username: true, firstName: true, lastName: true } },
          },
        },
        payments: {
          orderBy: { paidAt: 'asc' },
          include: {
            receivedBy: { select: { id: true, username: true, firstName: true, lastName: true } },
            voidedBy: { select: { id: true, username: true, firstName: true, lastName: true } },
          },
        },
      },
    });

    if (!folio) {
      throw new NotFoundException('Room folio not found');
    }

    const ledger = calculateFolioLedger(folio.lineItems, folio.payments);
    const reconciliation = reconcileFolioBalance(
      folio.balanceSnapshot,
      folio.lineItems,
      folio.payments,
    );

    const completedRefundsByParent = new Map<string, Prisma.Decimal>();
    for (const p of folio.payments) {
      if (
        p.transactionType === PaymentTransactionType.REFUND &&
        p.status === PaymentStatus.COMPLETED &&
        p.parentPaymentId
      ) {
        const current = completedRefundsByParent.get(p.parentPaymentId) ?? new Prisma.Decimal(0);
        completedRefundsByParent.set(p.parentPaymentId, current.plus(p.amount));
      }
    }

    return {
      ...folio,
      balanceSnapshot: folio.balanceSnapshot.toFixed(2),
      booking: {
        ...folio.booking,
        checkInDate: folio.booking.checkInDate.toISOString().slice(0, 10),
        checkOutDate: folio.booking.checkOutDate.toISOString().slice(0, 10),
        nightlyRate: folio.booking.nightlyRate.toFixed(2),
      },
      lineItems: folio.lineItems.map((item) => ({
        ...item,
        serviceDate: item.serviceDate ? item.serviceDate.toISOString().slice(0, 10) : null,
        unitAmount: item.unitAmount.toFixed(2),
        totalAmount: item.totalAmount.toFixed(2),
      })),
      payments: folio.payments.map((p) => {
        const refunded = completedRefundsByParent.get(p.id) ?? new Prisma.Decimal(0);
        const remainingRefundable =
          p.transactionType === PaymentTransactionType.PAYMENT &&
          p.status === PaymentStatus.COMPLETED
            ? p.amount.minus(refunded).toDecimalPlaces(2)
            : new Prisma.Decimal(0);

        return {
          ...p,
          amount: p.amount.toFixed(2),
          refundedAmount: refunded.toDecimalPlaces(2).toFixed(2),
          remainingRefundableAmount: remainingRefundable.toFixed(2),
        };
      }),
      ledger: {
        totalCharges: ledger.totalCharges.toFixed(2),
        totalPayments: ledger.totalPayments.toFixed(2),
        totalRefunds: ledger.totalRefunds.toFixed(2),
        netPayments: ledger.netPayments.toFixed(2),
        balanceDue: ledger.balanceDue.toFixed(2),
      },
      reconciliation: {
        isReconciled: reconciliation.isReconciled,
        snapshot: reconciliation.snapshot.toFixed(2),
        ledgerBalance: reconciliation.ledgerBalance.toFixed(2),
        discrepancy: reconciliation.discrepancy.toFixed(2),
      },
    };
  }

  async postCharge(
    organizationId: string,
    propertyId: string,
    folioId: string,
    actorUserId: string,
    dto: PostFolioChargeDto,
  ) {
    const unitAmount = new Prisma.Decimal(String(dto.unitAmount)).toDecimalPlaces(2);
    const quantity =
      dto.chargeType === FolioChargeSource.ADJUSTMENT ? 1 : (dto.quantity ?? 1);

    if (dto.chargeType === FolioChargeSource.MANUAL_CHARGE && unitAmount.lessThanOrEqualTo(0)) {
      throw new BadRequestException('MANUAL_CHARGE unitAmount must be greater than 0');
    }

    if (dto.chargeType === FolioChargeSource.ADJUSTMENT) {
      if (unitAmount.equals(0)) {
        throw new BadRequestException('ADJUSTMENT unitAmount cannot be zero');
      }
      if (!dto.reason || dto.reason.trim().length < 5) {
        throw new BadRequestException(
          'A mandatory reason (minimum 5 characters) is required for financial adjustments',
        );
      }
    }

    const totalAmount = unitAmount.mul(quantity).toDecimalPlaces(2);

    await this.prisma.$transaction(async (tx) => {
      const folio = await this.lockFolioRow(tx, organizationId, propertyId, folioId);
      if (folio.status !== FolioStatus.OPEN) {
        throw new ConflictException(
          `Cannot post charges or adjustments to folio in status ${folio.status}`,
        );
      }

      const item = await tx.folioLineItem.create({
        data: {
          organizationId,
          propertyId,
          folioId,
          sourceType: dto.chargeType,
          description: dto.description.trim(),
          quantity,
          unitAmount,
          totalAmount,
          postedByUserId: actorUserId,
        },
      });

      const balanceDue = await this.recomputeAndPersistBalance(tx, folioId);

      await this.auditService.log(
        {
          organizationId,
          propertyId,
          actorUserId,
          action:
            dto.chargeType === FolioChargeSource.ADJUSTMENT
              ? 'FOLIO_ADJUSTMENT_POSTED'
              : 'FOLIO_CHARGE_POSTED',
          entityType: 'FolioLineItem',
          entityId: item.id,
          metadata: {
            folioId,
            folioNumber: folio.folio_number,
            sourceType: dto.chargeType,
            quantity,
            unitAmount: unitAmount.toFixed(2),
            totalAmount: totalAmount.toFixed(2),
            balanceSnapshot: balanceDue.toFixed(2),
            ...(dto.reason ? { reason: dto.reason.trim() } : {}),
          },
        },
        tx,
      );
    });

    this.realtimeGateway.emitToProperty(propertyId, 'folio:updated', { folioId });
    return this.getFolioDetail(organizationId, propertyId, folioId);
  }

  async voidChargeItem(
    organizationId: string,
    propertyId: string,
    folioId: string,
    itemId: string,
    actorUserId: string,
    dto: VoidReasonDto,
  ) {
    const now = new Date();
    const reason = dto.reason.trim();

    await this.prisma.$transaction(async (tx) => {
      const folio = await this.lockFolioRow(tx, organizationId, propertyId, folioId);
      if (folio.status !== FolioStatus.OPEN) {
        throw new ConflictException(`Cannot void charges on folio in status ${folio.status}`);
      }

      const item = await tx.folioLineItem.findFirst({
        where: { id: itemId, folioId, organizationId, propertyId },
      });
      if (!item) {
        throw new NotFoundException('Folio line item not found');
      }
      if (item.isVoided) {
        throw new ConflictException('Folio line item is already voided');
      }

      await tx.folioLineItem.update({
        where: { id: itemId },
        data: {
          isVoided: true,
          voidedByUserId: actorUserId,
          voidedAt: now,
          voidReason: reason,
        },
      });

      const balanceDue = await this.recomputeAndPersistBalance(tx, folioId);

      await this.auditService.log(
        {
          organizationId,
          propertyId,
          actorUserId,
          action: 'FOLIO_ITEM_VOIDED',
          entityType: 'FolioLineItem',
          entityId: itemId,
          metadata: {
            folioId,
            folioNumber: folio.folio_number,
            sourceType: item.sourceType,
            originalTotalAmount: item.totalAmount.toFixed(2),
            voidReason: reason,
            balanceSnapshot: balanceDue.toFixed(2),
          },
        },
        tx,
      );
    });

    this.realtimeGateway.emitToProperty(propertyId, 'folio:updated', { folioId });
    return this.getFolioDetail(organizationId, propertyId, folioId);
  }

  async recordPayment(
    organizationId: string,
    propertyId: string,
    folioId: string,
    actorUserId: string,
    dto: RecordPaymentDto,
  ) {
    const amount = new Prisma.Decimal(String(dto.amount)).toDecimalPlaces(2);
    if (amount.lessThanOrEqualTo(0)) {
      throw new BadRequestException('Payment amount must be greater than 0');
    }

    const idempotencyKey = dto.idempotencyKey.trim();
    let recordedPaymentId = '';
    let idempotentReplay = false;

    await this.prisma.$transaction(async (tx) => {
      const folio = await this.lockFolioRow(tx, organizationId, propertyId, folioId);

      const existingByKey = await tx.payment.findUnique({
        where: {
          propertyId_idempotencyKey: {
            propertyId,
            idempotencyKey,
          },
        },
      });

      if (existingByKey) {
        const matchesRequest =
          existingByKey.folioId === folioId &&
          existingByKey.transactionType === PaymentTransactionType.PAYMENT &&
          existingByKey.method === dto.method &&
          existingByKey.amount.equals(amount);

        if (!matchesRequest) {
          throw new ConflictException(
            'Idempotency key has already been used with different payment details',
          );
        }

        recordedPaymentId = existingByKey.id;
        idempotentReplay = true;
        return;
      }

      if (
        folio.status !== FolioStatus.OPEN &&
        folio.status !== FolioStatus.CLOSED_WITH_BALANCE
      ) {
        throw new ConflictException(`Cannot record payment on folio in status ${folio.status}`);
      }

      const currentBalance = await this.computeLedgerBalance(tx, folioId);
      if (
        folio.status === FolioStatus.CLOSED_WITH_BALANCE &&
        amount.greaterThan(currentBalance)
      ) {
        throw new BadRequestException(
          `Payment amount (${amount.toFixed(2)}) exceeds outstanding closed folio balance (${currentBalance.toFixed(2)})`,
        );
      }

      const receiptNumber = generateReceiptNumber('RCP');
      const payment = await tx.payment.create({
        data: {
          organizationId,
          propertyId,
          folioId,
          receiptNumber,
          idempotencyKey,
          transactionType: PaymentTransactionType.PAYMENT,
          parentPaymentId: null,
          amount,
          currency: folio.currency,
          method: dto.method,
          status: PaymentStatus.COMPLETED,
          referenceNumber: dto.referenceNumber?.trim() || null,
          notes: dto.notes?.trim() || null,
          receivedByUserId: actorUserId,
        },
      });
      recordedPaymentId = payment.id;

      const nextBalance = await this.recomputeAndPersistBalance(tx, folioId);
      if (
        (folio.status === FolioStatus.OPEN || folio.status === FolioStatus.CLOSED_WITH_BALANCE) &&
        nextBalance.lessThanOrEqualTo(0)
      ) {
        await tx.roomFolio.update({
          where: { id: folioId },
          data: { status: FolioStatus.SETTLED },
        });
      }

      await this.auditService.log(
        {
          organizationId,
          propertyId,
          actorUserId,
          action: 'FOLIO_PAYMENT_RECORDED',
          entityType: 'Payment',
          entityId: payment.id,
          metadata: {
            folioId,
            folioNumber: folio.folio_number,
            receiptNumber,
            amount: amount.toFixed(2),
            method: dto.method,
            balanceSnapshot: nextBalance.toFixed(2),
          },
        },
        tx,
      );
    });

    if (!idempotentReplay) {
      this.realtimeGateway.emitToProperty(propertyId, 'folio:updated', { folioId });
    }

    const detail = await this.getFolioDetail(organizationId, propertyId, folioId);
    return {
      idempotentReplay,
      paymentId: recordedPaymentId,
      folio: detail,
    };
  }

  async voidPayment(
    organizationId: string,
    propertyId: string,
    paymentId: string,
    actorUserId: string,
    dto: VoidReasonDto,
  ) {
    const now = new Date();
    const reason = dto.reason.trim();
    let targetFolioId = '';

    await this.prisma.$transaction(async (tx) => {
      const paymentLookup = await tx.payment.findFirst({
        where: { id: paymentId, organizationId, propertyId },
        select: { id: true, folioId: true },
      });
      if (!paymentLookup) {
        throw new NotFoundException('Payment not found');
      }
      targetFolioId = paymentLookup.folioId;

      const folio = await this.lockFolioRow(tx, organizationId, propertyId, targetFolioId);
      const payment = await this.lockPaymentRow(tx, organizationId, propertyId, paymentId);

      if (payment.transaction_type !== PaymentTransactionType.PAYMENT) {
        throw new BadRequestException('Only original PAYMENT records can be voided');
      }
      if (payment.status === PaymentStatus.VOIDED) {
        throw new ConflictException('Payment is already voided');
      }

      const linkedRefundCount = await tx.payment.count({
        where: {
          parentPaymentId: paymentId,
          transactionType: PaymentTransactionType.REFUND,
          status: PaymentStatus.COMPLETED,
        },
      });
      if (linkedRefundCount > 0) {
        throw new ConflictException(
          'Cannot void a payment that already has linked refunds; issue remaining refund instead',
        );
      }

      await tx.payment.update({
        where: { id: paymentId },
        data: {
          status: PaymentStatus.VOIDED,
          voidedByUserId: actorUserId,
          voidedAt: now,
          voidReason: reason,
        },
      });

      const nextBalance = await this.recomputeAndPersistBalance(tx, targetFolioId);
      await this.syncPostCheckoutFolioStatus(tx, folio, nextBalance);

      await this.auditService.log(
        {
          organizationId,
          propertyId,
          actorUserId,
          action: 'FOLIO_PAYMENT_VOIDED',
          entityType: 'Payment',
          entityId: paymentId,
          metadata: {
            folioId: targetFolioId,
            folioNumber: folio.folio_number,
            receiptNumber: payment.receipt_number,
            originalAmount: new Prisma.Decimal(payment.amount).toFixed(2),
            voidReason: reason,
            balanceSnapshot: nextBalance.toFixed(2),
          },
        },
        tx,
      );
    });

    this.realtimeGateway.emitToProperty(propertyId, 'folio:updated', { folioId: targetFolioId });
    return this.getFolioDetail(organizationId, propertyId, targetFolioId);
  }

  async refundPayment(
    organizationId: string,
    propertyId: string,
    paymentId: string,
    actorUserId: string,
    dto: CreateRefundDto,
  ) {
    const refundAmount = new Prisma.Decimal(String(dto.amount)).toDecimalPlaces(2);
    if (refundAmount.lessThanOrEqualTo(0)) {
      throw new BadRequestException('Refund amount must be greater than 0');
    }

    const idempotencyKey = dto.idempotencyKey.trim();
    const reason = dto.reason.trim();
    let targetFolioId = '';
    let refundPaymentId = '';
    let idempotentReplay = false;

    await this.prisma.$transaction(async (tx) => {
      const paymentLookup = await tx.payment.findFirst({
        where: { id: paymentId, organizationId, propertyId },
        select: { id: true, folioId: true },
      });
      if (!paymentLookup) {
        throw new NotFoundException('Parent payment not found');
      }
      targetFolioId = paymentLookup.folioId;

      const folio = await this.lockFolioRow(tx, organizationId, propertyId, targetFolioId);
      const parentPayment = await this.lockPaymentRow(tx, organizationId, propertyId, paymentId);

      const existingByKey = await tx.payment.findUnique({
        where: {
          propertyId_idempotencyKey: {
            propertyId,
            idempotencyKey,
          },
        },
      });
      if (existingByKey) {
        const matchesRequest =
          existingByKey.folioId === targetFolioId &&
          existingByKey.parentPaymentId === paymentId &&
          existingByKey.transactionType === PaymentTransactionType.REFUND &&
          existingByKey.method === dto.method &&
          existingByKey.amount.equals(refundAmount);

        if (!matchesRequest) {
          throw new ConflictException(
            'Idempotency key has already been used with different refund details',
          );
        }

        refundPaymentId = existingByKey.id;
        idempotentReplay = true;
        return;
      }

      if (parentPayment.transaction_type !== PaymentTransactionType.PAYMENT) {
        throw new BadRequestException('Refunds must reference an original PAYMENT transaction');
      }
      if (parentPayment.status !== PaymentStatus.COMPLETED) {
        throw new ConflictException('Cannot refund a voided payment');
      }

      const existingRefunds = await tx.payment.findMany({
        where: {
          parentPaymentId: paymentId,
          transactionType: PaymentTransactionType.REFUND,
          status: PaymentStatus.COMPLETED,
        },
        select: { amount: true },
      });

      let refundedSum = new Prisma.Decimal(0);
      for (const r of existingRefunds) {
        refundedSum = refundedSum.plus(r.amount);
      }

      const parentAmount = new Prisma.Decimal(parentPayment.amount).toDecimalPlaces(2);
      const remainingRefundable = parentAmount.minus(refundedSum).toDecimalPlaces(2);

      if (refundAmount.greaterThan(remainingRefundable)) {
        throw new ConflictException(
          `Refund amount (${refundAmount.toFixed(2)}) exceeds remaining refundable amount (${remainingRefundable.toFixed(2)})`,
        );
      }

      const receiptNumber = generateReceiptNumber('RFD');
      const refund = await tx.payment.create({
        data: {
          organizationId,
          propertyId,
          folioId: targetFolioId,
          receiptNumber,
          idempotencyKey,
          transactionType: PaymentTransactionType.REFUND,
          parentPaymentId: paymentId,
          amount: refundAmount,
          currency: parentPayment.currency,
          method: dto.method,
          status: PaymentStatus.COMPLETED,
          referenceNumber: dto.referenceNumber?.trim() || null,
          notes: reason,
          receivedByUserId: actorUserId,
        },
      });
      refundPaymentId = refund.id;

      const nextBalance = await this.recomputeAndPersistBalance(tx, targetFolioId);
      await this.syncPostCheckoutFolioStatus(tx, folio, nextBalance);

      await this.auditService.log(
        {
          organizationId,
          propertyId,
          actorUserId,
          action: 'FOLIO_PAYMENT_REFUNDED',
          entityType: 'Payment',
          entityId: refund.id,
          metadata: {
            folioId: targetFolioId,
            folioNumber: folio.folio_number,
            parentPaymentId: paymentId,
            receiptNumber,
            refundAmount: refundAmount.toFixed(2),
            remainingRefundableAfter: remainingRefundable.minus(refundAmount).toFixed(2),
            reason,
            balanceSnapshot: nextBalance.toFixed(2),
          },
        },
        tx,
      );
    });

    if (!idempotentReplay) {
      this.realtimeGateway.emitToProperty(propertyId, 'folio:updated', { folioId: targetFolioId });
    }

    const detail = await this.getFolioDetail(organizationId, propertyId, targetFolioId);
    return {
      idempotentReplay,
      refundPaymentId,
      folio: detail,
    };
  }

  private async lockFolioRow(
    tx: Prisma.TransactionClient,
    organizationId: string,
    propertyId: string,
    folioId: string,
  ): Promise<LockedFolioRow> {
    const rows = await tx.$queryRaw<LockedFolioRow[]>`
      SELECT id, status, currency, booking_id, folio_number
      FROM room_folios
      WHERE id = ${folioId}::uuid
        AND organization_id = ${organizationId}::uuid
        AND property_id = ${propertyId}::uuid
      FOR UPDATE
    `;
    if (rows.length === 0) {
      throw new NotFoundException('Room folio not found in this property');
    }
    return rows[0];
  }

  private async lockPaymentRow(
    tx: Prisma.TransactionClient,
    organizationId: string,
    propertyId: string,
    paymentId: string,
  ): Promise<LockedPaymentRow> {
    const rows = await tx.$queryRaw<LockedPaymentRow[]>`
      SELECT id, folio_id, transaction_type, parent_payment_id, amount, currency, method, status, receipt_number
      FROM payments
      WHERE id = ${paymentId}::uuid
        AND organization_id = ${organizationId}::uuid
        AND property_id = ${propertyId}::uuid
      FOR UPDATE
    `;
    if (rows.length === 0) {
      throw new NotFoundException('Payment not found in this property');
    }
    return rows[0];
  }

  private async computeLedgerBalance(
    tx: Prisma.TransactionClient,
    folioId: string,
  ): Promise<Prisma.Decimal> {
    const [lineItems, payments] = await Promise.all([
      tx.folioLineItem.findMany({
        where: { folioId },
        select: { totalAmount: true, isVoided: true },
      }),
      tx.payment.findMany({
        where: { folioId },
        select: { amount: true, transactionType: true, status: true },
      }),
    ]);
    return calculateFolioLedger(lineItems, payments).balanceDue;
  }

  private async recomputeAndPersistBalance(
    tx: Prisma.TransactionClient,
    folioId: string,
  ): Promise<Prisma.Decimal> {
    const balanceDue = await this.computeLedgerBalance(tx, folioId);
    await tx.roomFolio.update({
      where: { id: folioId },
      data: { balanceSnapshot: balanceDue },
    });
    return balanceDue;
  }

  private async syncPostCheckoutFolioStatus(
    tx: Prisma.TransactionClient,
    folio: LockedFolioRow,
    balanceDue: Prisma.Decimal,
  ): Promise<void> {
    if (folio.status === FolioStatus.OPEN) {
      return;
    }

    const booking = await tx.booking.findUnique({
      where: { id: folio.booking_id },
      select: { status: true },
    });

    if (booking?.status !== BookingStatus.CHECKED_OUT) {
      return;
    }

    const targetStatus = balanceDue.equals(0)
      ? FolioStatus.SETTLED
      : FolioStatus.CLOSED_WITH_BALANCE;

    if (folio.status !== targetStatus) {
      await tx.roomFolio.update({
        where: { id: folio.id },
        data: { status: targetStatus },
      });
    }
  }
}
