import { Prisma } from '@prisma/client';

export interface LedgerLineItemInput {
  totalAmount: Prisma.Decimal | string | number;
  isVoided: boolean;
}

export interface LedgerPaymentInput {
  amount: Prisma.Decimal | string | number;
  transactionType: 'PAYMENT' | 'REFUND';
  status: 'COMPLETED' | 'VOIDED';
}

export interface FolioLedgerSummary {
  totalCharges: Prisma.Decimal;
  totalPayments: Prisma.Decimal;
  totalRefunds: Prisma.Decimal;
  netPayments: Prisma.Decimal;
  balanceDue: Prisma.Decimal;
}

function toDecimal(val: Prisma.Decimal | string | number): Prisma.Decimal {
  return val instanceof Prisma.Decimal ? val : new Prisma.Decimal(val);
}

/**
 * Computes the authoritative folio totals from immutable ledger entries.
 * - Voided line items (`isVoided === true`) are excluded.
 * - Voided payments (`status === 'VOIDED'`) do NOT count toward the folio balance.
 * - Completed refunds (`transactionType === 'REFUND'`) reduce net payments (increasing balanceDue).
 */
export function calculateFolioLedger(
  lineItems: LedgerLineItemInput[],
  payments: LedgerPaymentInput[],
): FolioLedgerSummary {
  let totalCharges = new Prisma.Decimal(0);
  for (const item of lineItems) {
    if (!item.isVoided) {
      totalCharges = totalCharges.plus(toDecimal(item.totalAmount));
    }
  }

  let totalPayments = new Prisma.Decimal(0);
  let totalRefunds = new Prisma.Decimal(0);
  for (const payment of payments) {
    if (payment.status !== 'COMPLETED') {
      continue;
    }
    const amt = toDecimal(payment.amount);
    if (payment.transactionType === 'PAYMENT') {
      totalPayments = totalPayments.plus(amt);
    } else if (payment.transactionType === 'REFUND') {
      totalRefunds = totalRefunds.plus(amt);
    }
  }

  const netPayments = totalPayments.minus(totalRefunds);
  const balanceDue = totalCharges.minus(netPayments);

  return {
    totalCharges: totalCharges.toDecimalPlaces(2),
    totalPayments: totalPayments.toDecimalPlaces(2),
    totalRefunds: totalRefunds.toDecimalPlaces(2),
    netPayments: netPayments.toDecimalPlaces(2),
    balanceDue: balanceDue.toDecimalPlaces(2),
  };
}

/**
 * Reconciles a stored `RoomFolio.balanceSnapshot` against the authoritative ledger.
 */
export function reconcileFolioBalance(
  balanceSnapshot: Prisma.Decimal | string | number,
  lineItems: LedgerLineItemInput[],
  payments: LedgerPaymentInput[],
): {
  isReconciled: boolean;
  snapshot: Prisma.Decimal;
  ledgerBalance: Prisma.Decimal;
  discrepancy: Prisma.Decimal;
} {
  const snapshot = toDecimal(balanceSnapshot).toDecimalPlaces(2);
  const { balanceDue } = calculateFolioLedger(lineItems, payments);
  const discrepancy = snapshot.minus(balanceDue).toDecimalPlaces(2);

  return {
    isReconciled: discrepancy.equals(0),
    snapshot,
    ledgerBalance: balanceDue,
    discrepancy,
  };
}
