import { calculateFolioLedger, reconcileFolioBalance } from './folio-ledger.util';

describe('folio-ledger.util', () => {
  it('excludes voided line items and voided payments while accounting for linked refunds', () => {
    const summary = calculateFolioLedger(
      [
        { totalAmount: '150.00', isVoided: false },
        { totalAmount: '150.00', isVoided: false },
        { totalAmount: '45.00', isVoided: true }, // voided charge ignored
        { totalAmount: '-20.00', isVoided: false }, // adjustment credit
      ],
      [
        { amount: '200.00', transactionType: 'PAYMENT', status: 'COMPLETED' },
        { amount: '80.00', transactionType: 'PAYMENT', status: 'VOIDED' }, // voided payment ignored
        { amount: '50.00', transactionType: 'REFUND', status: 'COMPLETED' }, // linked refund
      ],
    );

    // Charges: 150 + 150 - 20 = 280.00
    // Net payments: 200 - 50 = 150.00
    // Balance due: 280.00 - 150.00 = 130.00
    expect(summary.totalCharges.toFixed(2)).toBe('280.00');
    expect(summary.totalPayments.toFixed(2)).toBe('200.00');
    expect(summary.totalRefunds.toFixed(2)).toBe('50.00');
    expect(summary.netPayments.toFixed(2)).toBe('150.00');
    expect(summary.balanceDue.toFixed(2)).toBe('130.00');
  });

  it('reconciles balanceSnapshot against the ledger and flags discrepancies', () => {
    const items = [{ totalAmount: '300.00', isVoided: false }];
    const payments = [{ amount: '300.00', transactionType: 'PAYMENT' as const, status: 'COMPLETED' as const }];

    const ok = reconcileFolioBalance('0.00', items, payments);
    expect(ok.isReconciled).toBe(true);
    expect(ok.discrepancy.toFixed(2)).toBe('0.00');

    const mismatch = reconcileFolioBalance('10.00', items, payments);
    expect(mismatch.isReconciled).toBe(false);
    expect(mismatch.discrepancy.toFixed(2)).toBe('10.00');
  });
});
