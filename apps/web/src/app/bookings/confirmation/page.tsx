'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CreditCard,
  KeyRound,
  Printer,
  XCircle,
} from 'lucide-react';
import { PublicFooter } from '@/components/public-footer';
import { PublicNavbar } from '@/components/public-navbar';
import { HotelLoader } from '@/components/hotel-loader';
import {
  fetchPublicGatewayStatus,
  formatMoney,
  initiateOnlineBookingPayment,
  lookupOnlineBooking,
  OnlineBookingGroupSummary,
  PublicApiError,
  PublicPaymentGatewayStatus,
} from '@/lib/public-api';

interface StoredConfirmation {
  email: string;
  confirmationCode: string | null;
  bookingGroup: OnlineBookingGroupSummary;
}

function ConfirmationContent() {
  const searchParams = useSearchParams();
  const refParam = searchParams.get('ref');

  const [stored, setStored] = useState<StoredConfirmation | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [gatewayStatus, setGatewayStatus] = useState<PublicPaymentGatewayStatus | null>(null);
  const [selectedMethod, setSelectedMethod] = useState<'CARD' | 'MOBILE_WALLET' | 'BANK_TRANSFER'>('CARD');
  const [paying, setPaying] = useState(false);
  const [paymentMessage, setPaymentMessage] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  useEffect(() => {
    fetchPublicGatewayStatus()
      .then(setGatewayStatus)
      .catch(() => setGatewayStatus(null));

    if (typeof window === 'undefined') return;
    const raw = window.sessionStorage.getItem('hrms_last_booking_confirmation');
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as StoredConfirmation;
      if (!refParam || parsed.bookingGroup.groupReference === refParam) {
        setStored(parsed);
      }
    } catch {
      // ignore invalid session payload
    }
  }, [refParam]);

  const isPendingPayment = Boolean(
    stored?.bookingGroup.bookings.some((b) => b.status === 'PENDING_PAYMENT'),
  );

  const refreshConfirmationStatus = useCallback(async () => {
    const code = stored?.confirmationCode || manualCode.trim();
    if (!stored || !code || !isPendingPayment) return;
    try {
      const latest = await lookupOnlineBooking({
        bookingReference: stored.bookingGroup.groupReference,
        email: stored.email,
        confirmationCode: code,
      });
      setStored((prev) =>
        prev ? { ...prev, bookingGroup: latest.bookingGroup } : prev,
      );
    } catch {
      // ignore silent refresh errors
    }
  }, [stored, manualCode, isPendingPayment]);

  useAutoRefresh(refreshConfirmationStatus, 15000, isPendingPayment);

  const handleInitiatePayment = async () => {
    const effectiveCode = stored?.confirmationCode || manualCode.trim();
    if (!stored || !effectiveCode) {
      setPaymentError('Please enter your Confirmation Code below to initiate payment.');
      return;
    }

    setPaying(true);
    setPaymentError(null);
    setPaymentMessage(null);
    try {
      const idemKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `pay-${crypto.randomUUID()}`
          : `pay-${Date.now()}`;

      const res = await initiateOnlineBookingPayment(stored.bookingGroup.groupReference, {
        email: stored.email,
        confirmationCode: effectiveCode,
        method: selectedMethod,
        idempotencyKey: idemKey,
      });

      if (gatewayStatus?.provider === 'mock-demo-gateway') {
        const apiBase =
          process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';
        const confirmRes = await fetch(
          `${apiBase}/public/bookings/${encodeURIComponent(stored.bookingGroup.groupReference)}/mock-confirm`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              bookingReference: stored.bookingGroup.groupReference,
              email: stored.email,
              confirmationCode: effectiveCode,
            }),
          },
        );
        if (confirmRes.ok) {
          const payload = await confirmRes.json();
          const updatedGroup = payload.bookingGroup ?? payload;
          const nextStored = { ...stored, bookingGroup: updatedGroup };
          setStored(nextStored);
          if (typeof window !== 'undefined') {
            window.sessionStorage.setItem(
              'hrms_last_booking_confirmation',
              JSON.stringify(nextStored),
            );
          }
          setPaymentMessage(
            `Mock Payment Confirmed (${res.attempt.providerOrderId || res.attempt.id})! Your reservation is now RESERVED and visible in Reception.`,
          );
          return;
        }
      }

      setPaymentMessage(
        `Gateway order created (${res.attempt.providerOrderId || res.attempt.id}). Complete gateway checkout verification to confirm your reservation.`,
      );
    } catch (err) {
      if (err instanceof PublicApiError && err.status === 503) {
        setPaymentError(
          'Online payment is currently unavailable because no live payment gateway is configured (HTTP 503). Booking remains in PENDING_PAYMENT hold and will expire automatically unless paid.',
        );
      } else {
        setPaymentError(err instanceof Error ? err.message : 'Unable to initiate payment');
      }
    } finally {
      setPaying(false);
    }
  };

  const group = stored?.bookingGroup ?? null;
  const groupBookings = group?.bookings ?? [];
  const allConfirmed =
    group !== null &&
    groupBookings.length > 0 &&
    groupBookings.every((b) => b.status === 'RESERVED' || b.status === 'CHECKED_IN');
  const hasPendingHold =
    group !== null && groupBookings.some((b) => b.status === 'PENDING_PAYMENT');
  const holdDeadlineIso =
    groupBookings.find((b) => b.paymentExpiresAt)?.paymentExpiresAt ?? null;
  const allCancelled =
    group !== null &&
    groupBookings.length > 0 &&
    groupBookings.every((b) => b.status === 'CANCELLED');

  return (
    <div className="min-h-screen bg-[#faf8f5] text-slate-900 print:bg-white">
      <PublicNavbar hotelName={group?.propertyName} />

      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8 print:py-2">
        {!group ? (
          <div className="rounded-xl border border-stone-200 bg-white p-8 text-center shadow-sm">
            <h1 className="font-serif text-2xl font-bold text-slate-900">
              Look Up Your Booking Confirmation
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              For guest privacy, booking confirmations are retrieved securely using your booking
              reference, email, and confirmation access code.
            </p>
            <Link
              href="/my-bookings"
              className="mt-5 inline-block rounded-md bg-brand-800 px-5 py-2.5 text-sm font-semibold text-white"
            >
              Go to My Bookings
            </Link>
          </div>
        ) : (
          <div className="print-sheet space-y-6 rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-6">
              <div>
                <div
                  className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${
                    allConfirmed
                      ? 'bg-emerald-50 text-emerald-800'
                      : allCancelled
                        ? 'bg-red-50 text-red-800'
                        : 'bg-amber-50 text-amber-900'
                  }`}
                >
                  {allConfirmed ? (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      Confirmed Reservation
                    </>
                  ) : allCancelled ? (
                    <>
                      <XCircle className="h-4 w-4" />
                      Reservation Cancelled
                    </>
                  ) : (
                    <>
                      <Clock className="h-4 w-4" />
                      Pending Payment Hold
                    </>
                  )}
                </div>
                <h1 className="mt-3 font-serif text-3xl font-bold text-slate-900">
                  {group.propertyName}
                </h1>
                <p className="text-xs text-slate-500">
                  Group Reference:{' '}
                  <strong className="font-mono text-slate-900">{group.groupReference}</strong>
                </p>
                {hasPendingHold && holdDeadlineIso && (
                  <p className="mt-1 text-xs font-medium text-amber-800">
                    Unpaid Hold Expires: {new Date(holdDeadlineIso).toLocaleString()}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => window.print()}
                className="no-print inline-flex items-center gap-2 rounded-md border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-4 w-4" />
                Print Confirmation
              </button>
            </div>

            {stored?.confirmationCode && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
                <div className="flex items-start gap-2.5">
                  <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                  <div>
                    <p className="font-semibold">Save Your Private Confirmation Access Code</p>
                    <p className="mt-1 font-mono text-base font-bold tracking-wider">
                      {stored.confirmationCode}
                    </p>
                    <p className="mt-1 text-xs text-amber-800">
                      This code is hashed on our server and shown only once here. Keep it along
                      with <strong>{group.groupReference}</strong> and{' '}
                      <strong>{stored.email}</strong> to view or manage your reservation in My
                      Bookings.
                    </p>
                  </div>
                </div>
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
                <span className="text-xs text-slate-500">Stay &amp; Rooms</span>
                <p className="font-semibold">
                  {group.nights} night(s) · {group.roomCount} room(s)
                </p>
              </div>
              <div>
                <span className="text-xs text-slate-500">Total Amount</span>
                <p className="font-bold text-brand-900">
                  {formatMoney(group.totalAmount, group.currency)}
                </p>
              </div>
            </div>

            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-700">
                Room Reservations ({group.bookings.length})
              </h2>
              <div className="mt-3 divide-y divide-stone-200 rounded-lg border border-stone-200">
                {group.bookings.map((b) => (
                  <div key={b.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                    <div>
                      <p className="font-mono text-xs font-semibold text-slate-900">
                        {b.bookingNumber}
                      </p>
                      <p className="font-medium text-slate-800">
                        {b.roomTypeName} ({b.roomTypeCode})
                      </p>
                      <p className="text-xs text-slate-500">
                        {b.adults} Adult(s), {b.children} Child(ren)
                        {b.assignedRoomNumber ? ` · Room ${b.assignedRoomNumber}` : ''}
                      </p>
                    </div>
                    <div className="text-right">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          b.status === 'RESERVED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {b.status}
                      </span>
                      <p className="mt-1 text-xs text-slate-600">
                        {formatMoney(b.nightlyRate, group.currency)} / night
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {hasPendingHold && (
              <div className="no-print rounded-lg border border-stone-200 bg-stone-50 p-5">
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <CreditCard className="h-4 w-4 text-brand-700" />
                  Complete Gateway Payment
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Your booking stays in <code>PENDING_PAYMENT</code> until a verified payment
                  gateway confirms the full amount.
                </p>

                {gatewayStatus && !gatewayStatus.configured && (
                  <div className="mt-3 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      <strong>Gateway Not Configured:</strong> Payment gateway credentials are not
                      configured in this environment. Submitting payment will return{' '}
                      <code>HTTP 503</code> and will not simulate fake payment success.
                    </span>
                  </div>
                )}

                {paymentError && (
                  <div className="mt-3 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{paymentError}</span>
                  </div>
                )}

                {paymentMessage && (
                  <div className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-800">
                    {paymentMessage}
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-3">
                  {!stored?.confirmationCode && (
                    <input
                      type="text"
                      value={manualCode}
                      onChange={(e) => setManualCode(e.target.value)}
                      placeholder="Enter Confirmation Code"
                      className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono"
                    />
                  )}
                  <select
                    value={selectedMethod}
                    onChange={(e) =>
                      setSelectedMethod(
                        e.target.value as 'CARD' | 'MOBILE_WALLET' | 'BANK_TRANSFER',
                      )
                    }
                    className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
                  >
                    <option value="CARD">Credit / Debit Card</option>
                    <option value="MOBILE_WALLET">UPI / Mobile Wallet</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                  </select>

                  <button
                    type="button"
                    disabled={paying}
                    onClick={handleInitiatePayment}
                    className="rounded-md bg-brand-800 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-900 disabled:opacity-50"
                  >
                    {paying ? 'Contacting Gateway...' : 'Proceed to Payment'}
                  </button>

                  <Link
                    href="/my-bookings"
                    className="rounded-md border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-white"
                  >
                    Open My Bookings
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      <PublicFooter />
    </div>
  );
}

export default function BookingConfirmationPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-light-background"><HotelLoader label="Loading confirmation..." /></div>}>
      <ConfirmationContent />
    </Suspense>
  );
}
