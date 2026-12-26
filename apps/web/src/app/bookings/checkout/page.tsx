'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, ArrowLeft, CheckCircle2, Lock, ShieldCheck } from 'lucide-react';
import { PublicFooter } from '@/components/public-footer';
import { PublicNavbar } from '@/components/public-navbar';
import { HotelLoader } from '@/components/hotel-loader';
import {
  createOnlineBookingGroup,
  fetchPublicAvailability,
  fetchPublicGatewayStatus,
  formatMoney,
  PublicApiError,
  PublicAvailabilityResponse,
  PublicPaymentGatewayStatus,
} from '@/lib/public-api';

function generateClientIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `web-${crypto.randomUUID()}`;
  }
  return `web-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function CheckoutContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const roomTypeId = searchParams.get('roomTypeId') || '';
  const propertyId = searchParams.get('propertyId') || undefined;
  const checkIn = searchParams.get('checkIn') || '';
  const checkOut = searchParams.get('checkOut') || '';
  const adults = Math.max(1, Number(searchParams.get('adults') || '2') || 2);
  const children = Math.max(0, Number(searchParams.get('children') || '0') || 0);
  const rooms = Math.max(1, Number(searchParams.get('rooms') || '1') || 1);
  const meals = searchParams.get('meals') || '';

  const [idempotencyKey, setIdempotencyKey] = useState(() => generateClientIdempotencyKey());

  useEffect(() => {
    setIdempotencyKey(generateClientIdempotencyKey());
  }, [roomTypeId, propertyId, checkIn, checkOut, adults, children, rooms, meals]);

  const [availability, setAvailability] = useState<PublicAvailabilityResponse | null>(null);
  const [gatewayStatus, setGatewayStatus] = useState<PublicPaymentGatewayStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [specialRequests, setSpecialRequests] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!roomTypeId || !checkIn || !checkOut) {
      setLoadError('Missing room category or stay dates. Please select a room first.');
      setLoading(false);
      return;
    }

    Promise.all([
      fetchPublicAvailability({
        propertyId,
        roomTypeId,
        checkInDate: checkIn,
        checkOutDate: checkOut,
        adults,
        children,
        rooms,
        meals: meals || undefined,
      }),
      fetchPublicGatewayStatus(),
    ])
      .then(([avail, gw]) => {
        setAvailability(avail);
        setGatewayStatus(gw);
        setLoadError(null);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Unable to prepare booking summary');
      })
      .finally(() => setLoading(false));
  }, [roomTypeId, propertyId, checkIn, checkOut, adults, children, rooms, meals]);

  const selectedRoom = availability?.roomTypes[0] ?? null;
  const currency = availability?.property.currency || 'INR';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoom || !selectedRoom.isAvailable) return;

    const trimmedFirst = firstName.trim();
    const trimmedLast = lastName.trim();
    const trimmedEmail = email.trim();
    const trimmedPhone = phone.replace(/\D/g, '');
    if (trimmedFirst.length < 2) {
      setSubmitError('Please enter a valid first name (minimum 2 characters).');
      return;
    }
    if (!trimmedLast) {
      setSubmitError('Please enter your last name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedEmail)) {
      setSubmitError('Please enter a valid email address (e.g. name@example.com).');
      return;
    }
    if (!/^[0-9]{10}$/.test(trimmedPhone)) {
      setSubmitError('Please enter a valid 10-digit phone number (numbers only).');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const created = await createOnlineBookingGroup({
        propertyId: availability?.property.id,
        roomTypeId: selectedRoom.id,
        checkInDate: checkIn,
        checkOutDate: checkOut,
        adults,
        children,
        rooms,
        firstName: trimmedFirst,
        lastName: trimmedLast,
        email: trimmedEmail,
        phone: trimmedPhone,
        ...(meals ? { meals } : {}),
        ...(specialRequests.trim() ? { specialRequests: specialRequests.trim() } : {}),
        idempotencyKey,
      });

      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(
          'hrms_last_booking_confirmation',
          JSON.stringify({
            email: trimmedEmail.toLowerCase(),
            confirmationCode: created.confirmationCode,
            bookingGroup: created.bookingGroup,
          }),
        );
      }

      router.push(
        `/bookings/confirmation?ref=${encodeURIComponent(created.bookingGroup.groupReference)}`,
      );
    } catch (err) {
      if (err instanceof PublicApiError && (err.status === 400 || err.status === 409)) {
        setIdempotencyKey(generateClientIdempotencyKey());
      }
      if (err instanceof PublicApiError && err.status === 503) {
        setSubmitError(
          'Online bookings and payments are unavailable right now because the payment gateway is not configured (HTTP 503).',
        );
      } else {
        setSubmitError(err instanceof Error ? err.message : 'Unable to submit booking');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const backHref = roomTypeId
    ? `/rooms/${roomTypeId}?checkIn=${encodeURIComponent(checkIn)}&checkOut=${encodeURIComponent(checkOut)}&adults=${adults}&children=${children}&rooms=${rooms}${propertyId ? `&propertyId=${encodeURIComponent(propertyId)}` : ''}${meals ? `&meals=${encodeURIComponent(meals)}` : ''}`
    : '/rooms';

  return (
    <div className="min-h-screen bg-[#faf8f5] text-slate-900">
      <PublicNavbar hotelName={availability?.property.name} />

      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-800 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Room Details
        </Link>

        <h1 className="mt-4 font-serif text-3xl font-bold text-slate-900">
          Guest Details &amp; Booking Review
        </h1>

        {loading ? (
          <div className="mt-6 h-80 animate-pulse rounded-xl border border-stone-200 bg-white" />
        ) : loadError || !availability || !selectedRoom ? (
          <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
            {loadError || 'Requested room category is unavailable.'}
          </div>
        ) : (
          <div className="mt-6 grid gap-8 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              {gatewayStatus && !gatewayStatus.configured && (
                <div
                  className={`rounded-xl border p-4 text-xs leading-relaxed ${
                    gatewayStatus.onlineHoldBookingsAllowed
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-red-300 bg-red-50 text-red-900'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      {gatewayStatus.onlineHoldBookingsAllowed ? (
                        <>
                          <strong>Local Development Mode — Gateway Not Configured:</strong> No live
                          payment gateway credentials are configured, so payment initiation will
                          return <code>HTTP 503</code>. You can still submit a{' '}
                          <strong>PENDING_PAYMENT</strong> reservation hold here to test
                          multi-room booking, confirmation codes, My Bookings, and expiry without
                          simulating fake payment success.
                        </>
                      ) : (
                        <>
                          <strong>Online Payment Unavailable (HTTP 503):</strong> Payment gateway is
                          not configured in this environment. Online booking holds and payments are
                          disabled.
                        </>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <form
                onSubmit={handleSubmit}
                className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8"
              >
                <h2 className="font-serif text-xl font-bold text-slate-900">
                  Primary Guest Information
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Your booking reference and confirmation access code will be linked to this
                  email address.
                </p>

                {submitError && (
                  <div className="mt-4 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                    {submitError}
                  </div>
                )}

                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="guest-first" className="block text-xs font-semibold text-slate-700">
                      First Name *
                    </label>
                    <input
                      id="guest-first"
                      type="text"
                      required
                      minLength={2}
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="guest-last" className="block text-xs font-semibold text-slate-700">
                      Last Name *
                    </label>
                    <input
                      id="guest-last"
                      type="text"
                      required
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="guest-email" className="block text-xs font-semibold text-slate-700">
                      Email Address *
                    </label>
                    <input
                      id="guest-email"
                      type="email"
                      required
                      placeholder="name@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="guest-phone" className="block text-xs font-semibold text-slate-700">
                      Phone Number * (10 digits)
                    </label>
                    <input
                      id="guest-phone"
                      type="tel"
                      inputMode="numeric"
                      required
                      minLength={10}
                      maxLength={10}
                      pattern="[0-9]{10}"
                      placeholder="9876543210"
                      value={phone}
                      onChange={(e) =>
                        setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:border-brand-700 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="mt-4">
                  <label htmlFor="guest-requests" className="block text-xs font-semibold text-slate-700">
                    Special Requests <span className="font-normal text-slate-400">(optional)</span>
                  </label>
                  <textarea
                    id="guest-requests"
                    rows={3}
                    maxLength={500}
                    value={specialRequests}
                    onChange={(e) => setSpecialRequests(e.target.value)}
                    placeholder="Late arrival time, floor preference, accessibility notes..."
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-700 focus:outline-none"
                  />
                </div>

                <div className="mt-6 flex items-center justify-between border-t border-stone-100 pt-5">
                  <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                    <Lock className="h-3.5 w-3.5 text-brand-700" />
                    Server-verified pricing &amp; atomic room hold
                  </span>

                  <button
                    type="submit"
                    disabled={
                      submitting ||
                      !selectedRoom.isAvailable ||
                      (gatewayStatus ? !gatewayStatus.onlineHoldBookingsAllowed : false)
                    }
                    className="inline-flex items-center gap-2 rounded-md bg-brand-800 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-900 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {submitting
                      ? 'Creating Reservation...'
                      : gatewayStatus?.configured
                        ? 'Create Hold & Continue to Payment'
                        : 'Create Reservation Hold'}
                  </button>
                </div>
              </form>
            </div>

            <aside>
              <div className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
                <p className="text-xs font-semibold uppercase tracking-widest text-brand-700">
                  Booking Summary
                </p>
                <h3 className="mt-2 font-serif text-xl font-bold text-slate-900">
                  {selectedRoom.name}
                </h3>
                <p className="text-xs text-slate-500">
                  {availability.property.name} ({availability.property.code})
                </p>

                <dl className="mt-5 space-y-2.5 border-t border-stone-100 pt-4 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Check-In</dt>
                    <dd className="font-semibold text-slate-900">{availability.search.checkInDate}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Check-Out</dt>
                    <dd className="font-semibold text-slate-900">{availability.search.checkOutDate}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Duration</dt>
                    <dd className="font-semibold text-slate-900">{availability.search.nights} night(s)</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Rooms</dt>
                    <dd className="font-semibold text-slate-900">{rooms}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Guests</dt>
                    <dd className="font-semibold text-slate-900">
                      {adults} Adult(s), {children} Child(ren)
                    </dd>
                  </div>
                </dl>

                <div className="mt-5 space-y-2 border-t border-stone-100 pt-4 text-sm">
                  <div className="flex justify-between text-slate-600">
                    <span>
                      {formatMoney(selectedRoom.nightlyRate, currency)} × {availability.search.nights}{' '}
                      × {rooms}
                    </span>
                    <span className="font-semibold">
                      {formatMoney(selectedRoom.estimatedSubtotal, currency)}
                    </span>
                  </div>
                  {selectedRoom.selectedMeals && selectedRoom.selectedMeals.length > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span className="pr-2">
                        Meals ({selectedRoom.selectedMeals.map((m) => m.name).join(', ')}) ·{' '}
                        {adults + children} guest(s) × {availability.search.nights} nt
                      </span>
                      <span className="font-semibold shrink-0">
                        {formatMoney(selectedRoom.estimatedMealSubtotal || '0.00', currency)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-xs text-slate-500">
                    <span>
                      Dynamic GST ({Number(selectedRoom.roomGstRate || 18)}% Room
                      {selectedRoom.selectedMeals && selectedRoom.selectedMeals.length > 0
                        ? ` + ${Number(selectedRoom.foodGstRate || 5)}% Dining`
                        : ''}
                      )
                    </span>
                    <span>{formatMoney(selectedRoom.estimatedTaxes, currency)}</span>
                  </div>
                  <div className="flex justify-between border-t border-stone-100 pt-2 font-bold text-slate-900">
                    <span>Total Amount</span>
                    <span>{formatMoney(selectedRoom.estimatedTotal, currency)}</span>
                  </div>
                </div>

                <div className="mt-5 flex items-start gap-2 rounded-lg bg-[#faf8f5] p-3 text-xs text-slate-600">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />
                  <span>
                    Reservations are held in <code>PENDING_PAYMENT</code> for 15 minutes until
                    gateway verification completes. We never store card numbers or CVV.
                  </span>
                </div>
              </div>
            </aside>
          </div>
        )}
      </main>

      <PublicFooter />
    </div>
  );
}

export default function BookingCheckoutPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-light-background"><HotelLoader label="Loading checkout..." /></div>}>
      <CheckoutContent />
    </Suspense>
  );
}
