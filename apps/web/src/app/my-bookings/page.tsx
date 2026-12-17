'use client';

import React, { useState } from 'react';
import { AlertTriangle, CreditCard, KeyRound, Printer, Search, XCircle } from 'lucide-react';
import { PublicFooter } from '@/components/public-footer';
import { PublicNavbar } from '@/components/public-navbar';
import {
  cancelOnlineBooking,
  formatMoney,
  initiateOnlineBookingPayment,
  lookupOnlineBooking,
  LookupOnlineBookingResponse,
  PublicApiError,
} from '@/lib/public-api';

function bookingStatusBadgeClass(status: string): string {
  switch (status) {
    case 'RESERVED':
      return 'bg-emerald-100 text-emerald-800';
    case 'PENDING_PAYMENT':
      return 'bg-amber-100 text-amber-900';
    case 'CHECKED_IN':
      return 'bg-blue-100 text-blue-800';
    case 'CHECKED_OUT':
      return 'bg-slate-200 text-slate-800';
    case 'CANCELLED':
    case 'NO_SHOW':
      return 'bg-red-100 text-red-800';
    default:
      return 'bg-slate-100 text-slate-800';
  }
}

export default function MyBookingsPage() {
  const [bookingReference, setBookingReference] = useState('');
  const [email, setEmail] = useState('');
  const [confirmationCode, setConfirmationCode] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LookupOnlineBookingResponse | null>(null);

  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [retryingPayment, setRetryingPayment] = useState(false);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setActionError(null);
    setActionMessage(null);

    try {
      const data = await lookupOnlineBooking({
        bookingReference: bookingReference.trim(),
        email: email.trim(),
        confirmationCode: confirmationCode.trim(),
      });
      setResult(data);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : 'Unable to find booking');
    } finally {
      setLoading(false);
    }
  };

  const handleRetryPayment = async () => {
    if (!result) return;
    setRetryingPayment(true);
    setActionError(null);
    setActionMessage(null);

    try {
      const idemKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `retry-${crypto.randomUUID()}`
          : `retry-${Date.now()}`;

      const res = await initiateOnlineBookingPayment(result.bookingGroup.groupReference, {
        email: email.trim(),
        confirmationCode: confirmationCode.trim(),
        method: 'CARD',
        idempotencyKey: idemKey,
      });

      setActionMessage(
        `Payment order ready (${res.attempt.providerOrderId || res.attempt.id}).`,
      );
    } catch (err) {
      if (err instanceof PublicApiError && err.status === 503) {
        setActionError(
          'Online payment is unavailable because no payment gateway is configured (HTTP 503).',
        );
      } else {
        setActionError(err instanceof Error ? err.message : 'Payment retry failed');
      }
    } finally {
      setRetryingPayment(false);
    }
  };

  const handleCancelBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!result) return;

    setCancelling(true);
    setActionError(null);
    setActionMessage(null);
    try {
      const updated = await cancelOnlineBooking(result.bookingGroup.groupReference, {
        email: email.trim(),
        confirmationCode: confirmationCode.trim(),
        reason: cancelReason.trim(),
      });
      setResult(updated);
      setCancelReason('');
      setActionMessage('Your reservation has been cancelled.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to cancel reservation');
    } finally {
      setCancelling(false);
    }
  };

  const group = result?.bookingGroup ?? null;
  const canCancel =
    group !== null &&
    group.bookings.length > 0 &&
    group.bookings.every((b) => b.status === 'PENDING_PAYMENT' || b.status === 'RESERVED');

  return (
    <div className="min-h-screen bg-[#faf8f5] text-slate-900 print:bg-white">
      <PublicNavbar hotelName={result?.property.name} />

      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8 print:py-2">
        <div className="no-print">
          <h1 className="font-serif text-3xl font-bold text-slate-900">
            My Bookings &amp; Reservation Lookup
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Verify your reservation using your booking reference, guest email, and private
            confirmation code.
          </p>

          <form
            onSubmit={handleLookup}
            className="mt-6 rounded-xl border border-stone-200 bg-white p-6 shadow-sm"
          >
            {error && (
              <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                {error}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="lookup-ref" className="block text-xs font-semibold text-slate-700">
                  Booking / Group Reference *
                </label>
                <input
                  id="lookup-ref"
                  type="text"
                  required
                  value={bookingReference}
                  onChange={(e) => setBookingReference(e.target.value)}
                  placeholder="GRP-20261215-..."
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="lookup-email" className="block text-xs font-semibold text-slate-700">
                  Guest Email *
                </label>
                <input
                  id="lookup-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="guest@example.com"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="lookup-code" className="block text-xs font-semibold text-slate-700">
                  Confirmation Code *
                </label>
                <div className="relative mt-1">
                  <KeyRound className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    id="lookup-code"
                    type="password"
                    required
                    value={confirmationCode}
                    onChange={(e) => setConfirmationCode(e.target.value)}
                    placeholder="Private confirmation code"
                    className="w-full rounded-md border border-slate-300 py-2 pl-8 pr-3 text-sm"
                  />
                </div>
              </div>
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-md bg-brand-800 px-5 py-2 text-sm font-semibold text-white hover:bg-brand-900 disabled:opacity-50"
              >
                <Search className="h-4 w-4" />
                {loading ? 'Verifying...' : 'Find Booking'}
              </button>
            </div>
          </form>
        </div>

        {group && (
          <div className="print-sheet mt-8 space-y-6 rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-5">
              <div>
                <h2 className="font-serif text-2xl font-bold text-slate-900">
                  {group.propertyName}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Group Reference:{' '}
                  <strong className="font-mono text-slate-900">{group.groupReference}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="no-print inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-4 w-4" />
                Print Confirmation
              </button>
            </div>

            {actionError && (
              <div className="no-print flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{actionError}</span>
              </div>
            )}

            {actionMessage && (
              <div className="no-print rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
                {actionMessage}
              </div>
            )}

            <div className="grid gap-4 rounded-lg bg-[#faf8f5] p-4 text-sm sm:grid-cols-4">
              <div>
                <span className="text-xs text-slate-500">Check-In</span>
                <p className="font-semibold">{group.checkInDate}</p>
              </div>
              <div>
                <span className="text-xs text-slate-500">Check-Out</span>
                <p className="font-semibold">{group.checkOutDate}</p>
              </div>
              <div>
                <span className="text-xs text-slate-500">Rooms &amp; Nights</span>
                <p className="font-semibold">
                  {group.roomCount} room(s) · {group.nights} night(s)
                </p>
              </div>
              <div>
                <span className="text-xs text-slate-500">Total Amount</span>
                <p className="font-bold text-brand-900">
                  {formatMoney(group.totalAmount, group.currency)}
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Reservations
              </h3>
              {group.bookings.map((b) => (
                <div
                  key={b.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 p-4 text-sm"
                >
                  <div>
                    <p className="font-mono text-xs font-semibold">{b.bookingNumber}</p>
                    <p className="font-medium text-slate-900">
                      {b.roomTypeName} ({b.roomTypeCode})
                    </p>
                    {b.cancellationReason && (
                      <p className="mt-1 text-xs text-red-700">
                        Reason: {b.cancellationReason}
                      </p>
                    )}
                  </div>
                  <div className="text-right">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${bookingStatusBadgeClass(b.status)}`}
                    >
                      {b.status}
                    </span>
                    <p className="mt-1 text-xs text-slate-500">
                      {formatMoney(b.nightlyRate, group.currency)} / night
                    </p>
                    {b.status === 'PENDING_PAYMENT' && b.paymentExpiresAt && (
                      <p className="mt-0.5 text-[11px] font-medium text-amber-800">
                        Hold until {new Date(b.paymentExpiresAt).toLocaleString()}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-2 border-t border-stone-100 pt-4 text-xs text-slate-600">
              <h3 className="font-bold uppercase tracking-wider text-slate-700">
                Payment Status &amp; Policy
              </h3>
              {group.paymentAttempts.length === 0 ? (
                <p>No gateway payment recorded yet (awaiting payment verification).</p>
              ) : (
                group.paymentAttempts.map((a) => (
                  <div key={a.id} className="space-y-1.5 rounded bg-stone-50 px-3 py-2">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span>
                        {a.provider} ({a.method}) · Status: <strong>{a.status}</strong>
                      </span>
                      <span>
                        Captured:{' '}
                        {a.capturedAmount
                          ? formatMoney(a.capturedAmount, a.capturedCurrency || a.currency)
                          : '—'}{' '}
                        · Refunded: {formatMoney(a.refundedAmount, a.capturedCurrency || a.currency)}
                      </span>
                    </div>
                    {a.refunds && a.refunds.length > 0 && (
                      <div className="space-y-1 border-t border-stone-200 pt-1.5 text-[11px] text-slate-600">
                        {a.refunds.map((rf) => (
                          <div key={rf.id} className="flex flex-wrap justify-between gap-2">
                            <span>
                              Refund ({rf.status}): {rf.reason}
                            </span>
                            <span className="font-mono font-semibold">
                              {formatMoney(rf.amount, rf.currency)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
              <p className="text-slate-500">
                <strong>Cancellation Policy:</strong> Unchecked-in reservations may be cancelled
                online. Verified paid online cancellations enter <code>REFUND_REQUIRED</code> for
                gateway-confirmed refund processing.
              </p>
            </div>

            {group.bookings.some((b) => b.status === 'PENDING_PAYMENT') && (
              <div className="no-print flex flex-wrap items-center gap-3">
                {group.bookings.every(
                  (b) => !b.paymentExpiresAt || new Date(b.paymentExpiresAt).getTime() > Date.now(),
                ) ? (
                  <button
                    type="button"
                    disabled={retryingPayment}
                    onClick={handleRetryPayment}
                    className="inline-flex items-center gap-2 rounded-md bg-brand-800 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-900 disabled:opacity-50"
                  >
                    <CreditCard className="h-4 w-4" />
                    {retryingPayment ? 'Contacting Gateway...' : 'Complete / Retry Payment'}
                  </button>
                ) : (
                  <span className="rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900">
                    Reservation hold expired — search again to book.
                  </span>
                )}
              </div>
            )}

            {canCancel && (
              <form
                onSubmit={handleCancelBooking}
                className="no-print space-y-3 border-t border-stone-200 pt-5"
              >
                <h3 className="text-xs font-bold uppercase tracking-wider text-red-700">
                  Request Online Cancellation
                </h3>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    required
                    minLength={5}
                    maxLength={255}
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder="Reason for cancellation (minimum 5 characters)..."
                    className="flex-1 min-w-[220px] rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={cancelling}
                    className="inline-flex items-center gap-1.5 rounded-md bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    <XCircle className="h-4 w-4" />
                    {cancelling ? 'Cancelling...' : 'Cancel Reservation'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </main>

      <PublicFooter property={result?.property ?? null} />
    </div>
  );
}
