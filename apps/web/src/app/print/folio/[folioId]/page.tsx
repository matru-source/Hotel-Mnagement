'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { PrintToolbar } from '@/components/print-toolbar';
import { HotelLoader } from '@/components/hotel-loader';
import { useAuth } from '@/contexts/auth-context';
import { ApiError, apiFetch } from '@/lib/api-client';

interface FolioStatementPayload {
  documentType: 'FOLIO_STATEMENT';
  generatedAt: string;
  property: {
    name: string;
    code: string;
    address: string | null;
    phone: string | null;
    email: string | null;
    currency: string;
  };
  folio: {
    folioNumber: string;
    status: string;
    currency: string;
    openedAt: string;
    closedAt: string | null;
    openingBalance: string;
    closingBalance: string;
    outstandingBalance: string;
    checkoutOverrideReason: string | null;
    checkoutOverrideBy: string | null;
  };
  booking: {
    bookingNumber: string;
    checkInDate: string;
    checkOutDate: string;
    roomNumber: string;
    roomTypeName: string;
  };
  guest: {
    fullName: string;
    phone: string | null;
    email: string | null;
  };
  lineItems: Array<{
    id: string;
    postedAt: string;
    sourceType: string;
    description: string;
    quantity: number;
    unitAmount: string;
    totalAmount: string;
    isVoided: boolean;
    voidReason: string | null;
  }>;
  payments: Array<{
    id: string;
    receiptNumber: string;
    transactionType: 'PAYMENT' | 'REFUND';
    method: string;
    amount: string;
    currency: string;
    status: 'COMPLETED' | 'VOIDED';
    notes: string | null;
    paidAt: string;
    voidReason: string | null;
  }>;
  summary: {
    openingBalance: string;
    totalCharges: string;
    totalPayments: string;
    totalRefunds: string;
    netPayments: string;
    outstandingBalance: string;
    isReconciled: boolean;
  };
}

function PrintFolioStatementContent() {
  const params = useParams<{ folioId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, loading, selectedPropertyId } = useAuth();

  const propertyId = searchParams.get('propertyId') || selectedPropertyId;
  const [data, setData] = useState<FolioStatementPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (!user || !propertyId || !params.folioId) return;
    apiFetch<FolioStatementPayload>(
      `/properties/${propertyId}/print/folio/${params.folioId}`,
    )
      .then(setData)
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : 'Failed to load folio statement'),
      );
  }, [user, propertyId, params.folioId]);

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-light-background p-8">
        <HotelLoader label="Loading session..." />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 pb-12 print:bg-white print:pb-0">
      <PrintToolbar title="Guest Room Folio Statement" />

      <div className="print-sheet mx-auto mt-6 max-w-4xl rounded-lg border border-slate-200 bg-white p-8 shadow-sm">
        {error ? (
          <div className="rounded border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error}
          </div>
        ) : !data ? (
          <div className="py-8 flex justify-center">
            <HotelLoader label="Loading folio statement..." />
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
                <div className="text-base font-bold uppercase text-brand-800">Folio Statement</div>
                <div className="mt-1 font-mono font-semibold">{data.folio.folioNumber}</div>
                <div className="text-slate-600">Status: {data.folio.status}</div>
              </div>
            </header>

            <section className="grid grid-cols-2 gap-4 rounded border border-slate-200 p-3">
              <div className="space-y-1">
                <div>
                  <span className="text-slate-500">Guest: </span>
                  <span className="font-semibold">{data.guest.fullName}</span>
                </div>
                <div>
                  <span className="text-slate-500">Contact: </span>
                  <span>{[data.guest.phone, data.guest.email].filter(Boolean).join(' · ') || '—'}</span>
                </div>
              </div>
              <div className="space-y-1 text-right">
                <div>
                  <span className="text-slate-500">Booking: </span>
                  <span className="font-mono font-semibold">{data.booking.bookingNumber}</span>
                </div>
                <div>
                  <span className="text-slate-500">Room: </span>
                  <span className="font-semibold">
                    {data.booking.roomNumber} ({data.booking.roomTypeName})
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Stay: </span>
                  <span>
                    {data.booking.checkInDate} &rarr; {data.booking.checkOutDate}
                  </span>
                </div>
              </div>
            </section>

            <section className="space-y-2">
              <h2 className="font-bold uppercase tracking-wider text-slate-700">
                Itemized Charges &amp; Adjustments
              </h2>
              <table className="w-full border-collapse border border-slate-300">
                <thead>
                  <tr className="bg-slate-100 text-left">
                    <th className="border border-slate-300 px-2.5 py-1.5">Date</th>
                    <th className="border border-slate-300 px-2.5 py-1.5">Type</th>
                    <th className="border border-slate-300 px-2.5 py-1.5">Description</th>
                    <th className="border border-slate-300 px-2.5 py-1.5 text-right">Qty</th>
                    <th className="border border-slate-300 px-2.5 py-1.5 text-right">Unit</th>
                    <th className="border border-slate-300 px-2.5 py-1.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {data.lineItems.map((item) => (
                    <tr
                      key={item.id}
                      className={item.isVoided ? 'bg-slate-50 text-slate-400' : ''}
                    >
                      <td className="border border-slate-300 px-2.5 py-1.5">
                        {new Date(item.postedAt).toLocaleDateString()}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-1.5 font-mono">
                        {item.sourceType}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-1.5">
                        <span className={item.isVoided ? 'line-through' : ''}>
                          {item.description}
                        </span>
                        {item.isVoided && (
                          <span className="ml-1 font-semibold text-rose-600">
                            [VOIDED{item.voidReason ? `: ${item.voidReason}` : ''}]
                          </span>
                        )}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                        {item.quantity}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                        {item.unitAmount}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono font-semibold">
                        {item.totalAmount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section className="space-y-2">
              <h2 className="font-bold uppercase tracking-wider text-slate-700">
                Payments &amp; Refunds
              </h2>
              <table className="w-full border-collapse border border-slate-300">
                <thead>
                  <tr className="bg-slate-100 text-left">
                    <th className="border border-slate-300 px-2.5 py-1.5">Date</th>
                    <th className="border border-slate-300 px-2.5 py-1.5">Receipt #</th>
                    <th className="border border-slate-300 px-2.5 py-1.5">Type</th>
                    <th className="border border-slate-300 px-2.5 py-1.5">Method</th>
                    <th className="border border-slate-300 px-2.5 py-1.5">Status</th>
                    <th className="border border-slate-300 px-2.5 py-1.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {data.payments.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="border border-slate-300 px-2.5 py-3 text-center text-slate-500">
                        No payments recorded.
                      </td>
                    </tr>
                  ) : (
                    data.payments.map((pmt) => (
                      <tr
                        key={pmt.id}
                        className={pmt.status === 'VOIDED' ? 'bg-slate-50 text-slate-400' : ''}
                      >
                        <td className="border border-slate-300 px-2.5 py-1.5">
                          {new Date(pmt.paidAt).toLocaleString()}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 font-mono">
                          {pmt.receiptNumber}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 font-mono">
                          {pmt.transactionType}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5">{pmt.method}</td>
                        <td className="border border-slate-300 px-2.5 py-1.5">
                          {pmt.status}
                          {pmt.voidReason ? ` (${pmt.voidReason})` : ''}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono font-semibold">
                          {pmt.transactionType === 'REFUND' ? `-${pmt.amount}` : pmt.amount}{' '}
                          {pmt.currency}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </section>

            <section className="print-avoid-break ml-auto max-w-xs space-y-1.5 rounded border border-slate-300 bg-slate-50 p-3">
              <div className="flex justify-between">
                <span>Opening Balance:</span>
                <span className="font-mono">{data.summary.openingBalance} {data.folio.currency}</span>
              </div>
              <div className="flex justify-between">
                <span>Total Active Charges:</span>
                <span className="font-mono font-semibold">
                  {data.summary.totalCharges} {data.folio.currency}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Completed Payments:</span>
                <span className="font-mono">
                  {data.summary.totalPayments} {data.folio.currency}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Completed Refunds:</span>
                <span className="font-mono">
                  -{data.summary.totalRefunds} {data.folio.currency}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-300 pt-1.5 text-sm font-bold">
                <span>Outstanding Balance:</span>
                <span className="font-mono">
                  {data.summary.outstandingBalance} {data.folio.currency}
                </span>
              </div>
            </section>

            {data.folio.checkoutOverrideReason && (
              <div className="rounded border border-amber-200 bg-amber-50 p-2.5 text-amber-900">
                Checkout Override ({data.folio.checkoutOverrideBy}):{' '}
                {data.folio.checkoutOverrideReason}
              </div>
            )}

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

export default function PrintFolioStatementPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-light-background p-8"><HotelLoader label="Loading folio statement..." /></div>}>
      <PrintFolioStatementContent />
    </Suspense>
  );
}
