'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { PERMISSION_CODES } from '@hrms/shared';
import { ArrowLeft, Ban, CreditCard, PlusCircle, Printer, RotateCcw } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { ApiError, apiFetch } from '@/lib/api-client';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';
import { HotelLoader } from '@/components/hotel-loader';

interface LineItem {
  id: string;
  sourceType: string;
  description: string;
  quantity: number;
  unitAmount: string;
  totalAmount: string;
  isVoided: boolean;
  voidReason: string | null;
  postedAt: string;
  postedBy: { firstName: string; lastName: string };
}

interface PaymentItem {
  id: string;
  receiptNumber: string;
  transactionType: 'PAYMENT' | 'REFUND';
  parentPaymentId: string | null;
  amount: string;
  currency: string;
  method: string;
  status: 'COMPLETED' | 'VOIDED';
  referenceNumber: string | null;
  notes: string | null;
  voidReason: string | null;
  refundedAmount: string;
  remainingRefundableAmount: string;
  paidAt: string;
  receivedBy: { firstName: string; lastName: string };
}

interface FolioDetail {
  id: string;
  folioNumber: string;
  status: 'OPEN' | 'SETTLED' | 'CLOSED_WITH_BALANCE';
  currency: string;
  balanceSnapshot: string;
  checkoutOverrideReason: string | null;
  booking: {
    bookingNumber: string;
    status: string;
    checkInDate: string;
    checkOutDate: string;
    room: { roomNumber: string };
    roomType: { name: string };
  };
  guest: { firstName: string; lastName: string };
  lineItems: LineItem[];
  payments: PaymentItem[];
  ledger: {
    totalCharges: string;
    totalPayments: string;
    totalRefunds: string;
    netPayments: string;
    balanceDue: string;
  };
  reconciliation: {
    isReconciled: boolean;
    snapshot: string;
    ledgerBalance: string;
    discrepancy: string;
  };
}

function generateIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function FolioLedgerDetailPage() {
  const params = useParams<{ id: string }>();
  const folioId = params.id;
  const { selectedPropertyId, hasPermission } = useAuth();
  const canManageFolios = hasPermission(PERMISSION_CODES.FOLIO_MANAGE);
  const canManagePayments = hasPermission(PERMISSION_CODES.PAYMENT_MANAGE);

  const [folio, setFolio] = useState<FolioDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Charge / Adjustment modal
  const [showChargeModal, setShowChargeModal] = useState(false);
  const [chargeType, setChargeType] = useState<'MANUAL_CHARGE' | 'ADJUSTMENT'>('MANUAL_CHARGE');
  const [chargeDescription, setChargeDescription] = useState('');
  const [chargeQty, setChargeQty] = useState('1');
  const [chargeUnitAmount, setChargeUnitAmount] = useState('');
  const [chargeReason, setChargeReason] = useState('');

  // Payment modal
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [paymentRef, setPaymentRef] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [paymentIdempotencyKey, setPaymentIdempotencyKey] = useState('');

  // Void modal (charge or payment)
  const [voidTarget, setVoidTarget] = useState<{
    kind: 'CHARGE' | 'PAYMENT';
    id: string;
    label: string;
  } | null>(null);
  const [voidReason, setVoidReason] = useState('');

  // Refund modal
  const [refundTarget, setRefundTarget] = useState<PaymentItem | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundMethod, setRefundMethod] = useState('CASH');
  const [refundReason, setRefundReason] = useState('');
  const [refundIdempotencyKey, setRefundIdempotencyKey] = useState('');

  const loadFolio = useCallback(async (silent = false) => {
    if (!selectedPropertyId || !folioId || !canManageFolios) {
      if (!silent) setLoading(false);
      return;
    }
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const detail = await apiFetch<FolioDetail>(
        `/properties/${selectedPropertyId}/folios/${folioId}`,
      );
      setFolio(detail);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load folio ledger');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [selectedPropertyId, folioId, canManageFolios]);

  useEffect(() => {
    void loadFolio();
  }, [loadFolio]);

  useAutoRefresh(() => loadFolio(true), 15000, Boolean(selectedPropertyId && folioId && canManageFolios));

  const handlePostCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPropertyId || !folioId) return;
    setSubmitting(true);
    setError(null);
    try {
      const updated = await apiFetch<FolioDetail>(
        `/properties/${selectedPropertyId}/folios/${folioId}/charges`,
        {
          method: 'POST',
          body: JSON.stringify({
            chargeType,
            description: chargeDescription,
            quantity: chargeType === 'ADJUSTMENT' ? 1 : Number(chargeQty),
            unitAmount: Number(chargeUnitAmount),
            ...(chargeReason.trim() ? { reason: chargeReason.trim() } : {}),
          }),
        },
      );
      setFolio(updated);
      setShowChargeModal(false);
      setChargeDescription('');
      setChargeUnitAmount('');
      setChargeReason('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to post charge');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPropertyId || !folioId) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<{ folio: FolioDetail }>(
        `/properties/${selectedPropertyId}/folios/${folioId}/payments`,
        {
          method: 'POST',
          body: JSON.stringify({
            amount: Number(paymentAmount),
            method: paymentMethod,
            idempotencyKey: paymentIdempotencyKey,
            referenceNumber: paymentRef.trim() || undefined,
            notes: paymentNotes.trim() || undefined,
          }),
        },
      );
      setFolio(res.folio);
      setShowPaymentModal(false);
      setPaymentAmount('');
      setPaymentRef('');
      setPaymentNotes('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to record payment');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPropertyId || !folioId || !voidTarget) return;
    setSubmitting(true);
    setError(null);
    try {
      const endpoint =
        voidTarget.kind === 'CHARGE'
          ? `/properties/${selectedPropertyId}/folios/${folioId}/charges/${voidTarget.id}/void`
          : `/properties/${selectedPropertyId}/payments/${voidTarget.id}/void`;
      const updated = await apiFetch<FolioDetail>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ reason: voidReason }),
      });
      setFolio(updated);
      setVoidTarget(null);
      setVoidReason('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Void operation failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPropertyId || !refundTarget) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<{ folio: FolioDetail }>(
        `/properties/${selectedPropertyId}/payments/${refundTarget.id}/refund`,
        {
          method: 'POST',
          body: JSON.stringify({
            amount: Number(refundAmount),
            method: refundMethod,
            idempotencyKey: refundIdempotencyKey,
            reason: refundReason,
          }),
        },
      );
      setFolio(res.folio);
      setRefundTarget(null);
      setRefundReason('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Refund failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (!canManageFolios) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        You do not hold `FOLIO_MANAGE` permission to view this folio.
      </div>
    );
  }

  if (loading || !folio) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-600 flex justify-center">
        {error ? error : <HotelLoader label="Loading folio ledger..." />}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            href="/dashboard/reception/folios"
            className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Folios
          </Link>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">
            Folio {folio.folioNumber} — {folio.guest.firstName} {folio.guest.lastName}
          </h1>
          <p className="text-xs text-slate-600">
            Booking {folio.booking.bookingNumber} · Room {folio.booking.room.roomNumber} (
            {folio.booking.roomType.name}) · {folio.booking.checkInDate} &rarr;{' '}
            {folio.booking.checkOutDate} · Status:{' '}
            <span className="font-semibold">{folio.status}</span>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href={`/print/folio/${folio.id}?propertyId=${selectedPropertyId}`}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-4 w-4" />
            Print Statement
          </Link>
          {folio.status === 'OPEN' && (
            <button
              type="button"
              onClick={() => setShowChargeModal(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <PlusCircle className="h-4 w-4" />
              Post Charge / Adjustment
            </button>
          )}
          {canManagePayments &&
            (folio.status === 'OPEN' || folio.status === 'CLOSED_WITH_BALANCE') && (
              <button
                type="button"
                onClick={() => {
                  setPaymentAmount(
                    Number(folio.ledger.balanceDue) > 0 ? folio.ledger.balanceDue : '',
                  );
                  setPaymentIdempotencyKey(generateIdempotencyKey('pmt'));
                  setShowPaymentModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-brand-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-800"
              >
                <CreditCard className="h-4 w-4" />
                Record Payment
              </button>
            )}
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-5">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Total Charges</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900">
            {folio.ledger.totalCharges} {folio.currency}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Payments</div>
          <div className="mt-1 font-mono text-lg font-bold text-emerald-700">
            {folio.ledger.totalPayments} {folio.currency}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Refunds</div>
          <div className="mt-1 font-mono text-lg font-bold text-amber-700">
            {folio.ledger.totalRefunds} {folio.currency}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Balance Due</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900">
            {folio.ledger.balanceDue} {folio.currency}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Ledger Reconciliation</div>
          <div
            className={`mt-1 text-sm font-bold ${
              folio.reconciliation.isReconciled ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {folio.reconciliation.isReconciled ? 'Reconciled' : 'Discrepancy'}
          </div>
        </div>
      </div>

      {folio.checkoutOverrideReason && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          Master Manager Checkout Override Reason: {folio.checkoutOverrideReason}
        </div>
      )}

      <section className="space-y-3">
        <h2 className="text-base font-bold text-slate-900">Charges &amp; Adjustments Ledger</h2>
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3">Qty &times; Unit</th>
                <th className="px-4 py-3">Total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {folio.lineItems.map((item) => (
                <tr key={item.id} className={item.isVoided ? 'bg-slate-50 text-slate-400' : ''}>
                  <td className="px-4 py-3 text-xs">
                    {new Date(item.postedAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{item.sourceType}</td>
                  <td className="px-4 py-3">
                    <div className={item.isVoided ? 'line-through' : 'font-medium text-slate-900'}>
                      {item.description}
                    </div>
                    {item.voidReason && (
                      <div className="text-xs text-rose-600">Void reason: {item.voidReason}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">
                    {item.quantity} &times; {item.unitAmount}
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold">{item.totalAmount}</td>
                  <td className="px-4 py-3 text-xs">
                    {item.isVoided ? 'VOIDED' : 'POSTED'}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {folio.status === 'OPEN' && !item.isVoided && (
                      <button
                        type="button"
                        onClick={() => {
                          setVoidTarget({
                            kind: 'CHARGE',
                            id: item.id,
                            label: `${item.description} (${item.totalAmount})`,
                          });
                          setVoidReason('');
                        }}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <Ban className="h-3.5 w-3.5 text-rose-600" />
                        Void
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-bold text-slate-900">Payments &amp; Refunds History</h2>
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Receipt #</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Notes</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {folio.payments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                    No payments recorded yet.
                  </td>
                </tr>
              ) : (
                folio.payments.map((pmt) => (
                  <tr key={pmt.id} className={pmt.status === 'VOIDED' ? 'bg-slate-50 text-slate-400' : ''}>
                    <td className="px-4 py-3 font-mono text-xs font-semibold">
                      {pmt.receiptNumber}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{pmt.transactionType}</td>
                    <td className="px-4 py-3 text-xs">{pmt.method}</td>
                    <td className="px-4 py-3 font-mono font-semibold">
                      {pmt.transactionType === 'REFUND' ? `-${pmt.amount}` : pmt.amount}{' '}
                      {pmt.currency}
                    </td>
                    <td className="px-4 py-3 text-xs">{pmt.status}</td>
                    <td className="px-4 py-3 text-xs">
                      {pmt.voidReason ? `Void: ${pmt.voidReason}` : pmt.notes || '—'}
                    </td>
                    <td className="px-4 py-3 text-right space-x-1.5">
                      {canManagePayments && (
                        <Link
                          href={`/print/receipt/${pmt.id}?propertyId=${selectedPropertyId}`}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          Receipt
                        </Link>
                      )}
                      {canManagePayments &&
                        pmt.transactionType === 'PAYMENT' &&
                        pmt.status === 'COMPLETED' && (
                          <>
                            {Number(pmt.refundedAmount) === 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setVoidTarget({
                                    kind: 'PAYMENT',
                                    id: pmt.id,
                                    label: `${pmt.receiptNumber} (${pmt.amount})`,
                                  });
                                  setVoidReason('');
                                }}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100"
                              >
                                <Ban className="h-3.5 w-3.5 text-rose-600" />
                                Void
                              </button>
                            )}
                            {Number(pmt.remainingRefundableAmount) > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRefundTarget(pmt);
                                  setRefundAmount(pmt.remainingRefundableAmount);
                                  setRefundMethod(pmt.method);
                                  setRefundIdempotencyKey(generateIdempotencyKey('rfd'));
                                  setRefundReason('');
                                }}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100"
                              >
                                <RotateCcw className="h-3.5 w-3.5 text-amber-600" />
                                Refund
                              </button>
                            )}
                          </>
                        )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {showChargeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handlePostCharge}
            className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900">
              Post Manual Charge or Adjustment
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Type</label>
                <select
                  value={chargeType}
                  onChange={(e) =>
                    setChargeType(e.target.value as 'MANUAL_CHARGE' | 'ADJUSTMENT')
                  }
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="MANUAL_CHARGE">Manual Charge</option>
                  <option value="ADJUSTMENT">Financial Adjustment (Credit/Fee)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Description</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={chargeDescription}
                  onChange={(e) => setChargeDescription(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                {chargeType === 'MANUAL_CHARGE' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Quantity</label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={chargeQty}
                      onChange={(e) => setChargeQty(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                )}
                <div className={chargeType === 'ADJUSTMENT' ? 'col-span-2' : ''}>
                  <label className="block text-xs font-semibold text-slate-700">
                    {chargeType === 'ADJUSTMENT'
                      ? 'Amount (negative for credit/discount)'
                      : 'Unit Amount'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={chargeUnitAmount}
                    onChange={(e) => setChargeUnitAmount(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              {chargeType === 'ADJUSTMENT' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Mandatory Adjustment Reason
                  </label>
                  <input
                    type="text"
                    required
                    minLength={5}
                    value={chargeReason}
                    onChange={(e) => setChargeReason(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowChargeModal(false)}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-md bg-brand-700 px-4 py-2 text-sm font-semibold text-white"
              >
                Post to Ledger
              </button>
            </div>
          </form>
        </div>
      )}

      {showPaymentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleRecordPayment}
            className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900">Record Folio Payment</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Amount</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Method</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="CASH">Cash</option>
                  <option value="CARD">Card</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="MOBILE_WALLET">Mobile Wallet</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Reference Number (optional)
                </label>
                <input
                  type="text"
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Notes</label>
                <input
                  type="text"
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-md bg-brand-700 px-4 py-2 text-sm font-semibold text-white"
              >
                {submitting ? 'Recording...' : 'Record Payment'}
              </button>
            </div>
          </form>
        </div>
      )}

      {voidTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleConfirmVoid}
            className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900">
              Void {voidTarget.kind === 'CHARGE' ? 'Charge' : 'Payment'}
            </h3>
            <p className="text-xs text-slate-600">{voidTarget.label}</p>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Mandatory Void Reason (min 5 chars)
              </label>
              <input
                type="text"
                required
                minLength={5}
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoidTarget(null)}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-md bg-rose-700 px-4 py-2 text-sm font-semibold text-white"
              >
                Confirm Void
              </button>
            </div>
          </form>
        </div>
      )}

      {refundTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleConfirmRefund}
            className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900">
              Issue Refund — {refundTarget.receiptNumber}
            </h3>
            <p className="text-xs text-slate-600">
              Remaining refundable: {refundTarget.remainingRefundableAmount} {refundTarget.currency}
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Refund Amount</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={refundTarget.remainingRefundableAmount}
                  required
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Method</label>
                <select
                  value={refundMethod}
                  onChange={(e) => setRefundMethod(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="CASH">Cash</option>
                  <option value="CARD">Card</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="MOBILE_WALLET">Mobile Wallet</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Mandatory Refund Reason
                </label>
                <input
                  type="text"
                  required
                  minLength={5}
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-md bg-amber-700 px-4 py-2 text-sm font-semibold text-white"
              >
                {submitting ? 'Refunding...' : 'Issue Refund'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
