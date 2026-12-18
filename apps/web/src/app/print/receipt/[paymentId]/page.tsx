'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { PrintToolbar } from '@/components/print-toolbar';
import { HotelLoader } from '@/components/hotel-loader';
import { useAuth } from '@/contexts/auth-context';
import { ApiError, apiFetch } from '@/lib/api-client';

interface PaymentReceiptPayload {
  documentType: 'PAYMENT_RECEIPT';
  generatedAt: string;
  property: {
    name: string;
    code: string;
    address: string | null;
    phone: string | null;
    email: string | null;
  };
  payment: {
    receiptNumber: string;
    transactionType: 'PAYMENT' | 'REFUND';
    amount: string;
    currency: string;
    method: string;
    status: 'COMPLETED' | 'VOIDED';
    referenceNumber: string | null;
    notes: string | null;
    paidAt: string;
    receivedBy: string;
    voidedAt: string | null;
    voidReason: string | null;
    voidedBy: string | null;
  };
  parentPayment: {
    receiptNumber: string;
    amount: string;
    currency: string;
    method: string;
    paidAt: string;
  } | null;
  linkedRefunds: Array<{
    id: string;
    receiptNumber: string;
    amount: string;
    currency: string;
    method: string;
    status: string;
    reason: string | null;
    paidAt: string;
  }>;
  refundSummary: {
    refundedAmount: string;
    remainingRefundableAmount: string;
  };
  folio: {
    folioNumber: string;
    status: string;
    currency: string;
    bookingNumber: string;
    roomNumber: string;
    guestName: string;
    outstandingBalance: string;
  };
}

function PrintPaymentReceiptContent() {
  const params = useParams<{ paymentId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, loading, selectedPropertyId } = useAuth();

  const propertyId = searchParams.get('propertyId') || selectedPropertyId;
  const [data, setData] = useState<PaymentReceiptPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (!user || !propertyId || !params.paymentId) return;
    apiFetch<PaymentReceiptPayload>(
      `/properties/${propertyId}/print/receipt/${params.paymentId}`,
    )
      .then(setData)
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : 'Failed to load payment receipt'),
      );
  }, [user, propertyId, params.paymentId]);

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-light-background p-8">
        <HotelLoader label="Loading session..." />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 pb-12 print:bg-white print:pb-0">
      <PrintToolbar title="Payment / Refund Receipt" />

      <div className="print-sheet mx-auto mt-6 max-w-2xl rounded-lg border border-slate-200 bg-white p-8 shadow-sm">
        {error ? (
          <div className="rounded border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error}
          </div>
        ) : !data ? (
          <div className="py-8 flex justify-center">
            <HotelLoader label="Loading payment receipt..." />
          </div>
        ) : (
          <div className="space-y-6 text-xs text-slate-900">
            <header className="flex items-start justify-between border-b border-slate-300 pb-4">
              <div>
                <h1 className="text-xl font-bold uppercase tracking-wide">
                  {data.property.name}
                </h1>
                {data.property.address && (
                  <div className="mt-0.5 text-slate-600">{data.property.address}</div>
                )}
                <div className="text-slate-600">
                  {[data.property.phone, data.property.email].filter(Boolean).join(' · ')}
                </div>
              </div>
              <div className="text-right">
                <div className="text-base font-bold uppercase text-brand-800">
                  {data.payment.transactionType === 'REFUND' ? 'Refund Receipt' : 'Payment Receipt'}
                </div>
                <div className="mt-1 font-mono font-semibold">{data.payment.receiptNumber}</div>
                <div className="text-slate-600">Status: {data.payment.status}</div>
              </div>
            </header>

            {data.payment.status === 'VOIDED' && (
              <div className="rounded border border-rose-300 bg-rose-50 p-3 text-center font-bold uppercase text-rose-700">
                VOIDED RECEIPT — {data.payment.voidReason}
              </div>
            )}

            <section className="print-avoid-break rounded border border-slate-200 p-4 space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-500">Guest:</span>
                <span className="font-semibold">{data.folio.guestName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Folio / Booking / Room:</span>
                <span className="font-mono">
                  {data.folio.folioNumber} · {data.folio.bookingNumber} · Room{' '}
                  {data.folio.roomNumber}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Transaction Date:</span>
                <span>{new Date(data.payment.paidAt).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Payment Method:</span>
                <span className="font-semibold">{data.payment.method}</span>
              </div>
              {data.payment.referenceNumber && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Reference #:</span>
                  <span className="font-mono">{data.payment.referenceNumber}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">Processed By:</span>
                <span>{data.payment.receivedBy}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold">
                <span>
                  {data.payment.transactionType === 'REFUND' ? 'Refund Amount:' : 'Amount Paid:'}
                </span>
                <span className="font-mono">
                  {data.payment.amount} {data.payment.currency}
                </span>
              </div>
            </section>

            {data.parentPayment && (
              <section className="rounded border border-amber-200 bg-amber-50 p-3 space-y-1">
                <div className="font-bold text-amber-900">Linked Original Payment</div>
                <div>
                  Receipt {data.parentPayment.receiptNumber} · {data.parentPayment.amount}{' '}
                  {data.parentPayment.currency} ({data.parentPayment.method})
                </div>
                {data.payment.notes && <div>Refund Reason: {data.payment.notes}</div>}
              </section>
            )}

            {data.linkedRefunds.length > 0 && (
              <section className="space-y-2">
                <div className="font-bold uppercase tracking-wider text-slate-700">
                  Linked Refunds ({data.refundSummary.refundedAmount} {data.payment.currency} refunded)
                </div>
                <table className="w-full border-collapse border border-slate-300">
                  <thead>
                    <tr className="bg-slate-100 text-left">
                      <th className="border border-slate-300 px-2 py-1">Refund Receipt</th>
                      <th className="border border-slate-300 px-2 py-1">Date</th>
                      <th className="border border-slate-300 px-2 py-1">Reason</th>
                      <th className="border border-slate-300 px-2 py-1 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.linkedRefunds.map((r) => (
                      <tr key={r.id}>
                        <td className="border border-slate-300 px-2 py-1 font-mono">
                          {r.receiptNumber}
                        </td>
                        <td className="border border-slate-300 px-2 py-1">
                          {new Date(r.paidAt).toLocaleDateString()}
                        </td>
                        <td className="border border-slate-300 px-2 py-1">{r.reason || '—'}</td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-mono">
                          -{r.amount} {r.currency}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}

            <section className="flex justify-between rounded border border-slate-200 bg-slate-50 p-3 font-semibold">
              <span>Current Folio Outstanding Balance:</span>
              <span className="font-mono">
                {data.folio.outstandingBalance} {data.folio.currency}
              </span>
            </section>

            <footer className="border-t border-slate-200 pt-3 text-[11px] text-slate-500 flex justify-between">
              <span>Property Code: {data.property.code}</span>
              <span>Generated: {new Date(data.generatedAt).toLocaleString()}</span>
            </footer>
          </div>
        )}
      </div>
    </div>
  );
}

export default function PrintPaymentReceiptPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-light-background p-8"><HotelLoader label="Loading payment receipt..." /></div>}>
      <PrintPaymentReceiptContent />
    </Suspense>
  );
}
