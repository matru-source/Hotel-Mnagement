'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { PrintToolbar } from '@/components/print-toolbar';
import { HotelLoader } from '@/components/hotel-loader';
import { useAuth } from '@/contexts/auth-context';
import { ApiError, apiFetch } from '@/lib/api-client';

interface RegistrationCardPayload {
  documentType: 'GUEST_REGISTRATION_CARD';
  generatedAt: string;
  property: {
    name: string;
    code: string;
    address: string | null;
    phone: string | null;
    email: string | null;
    currency: string;
    timezone: string;
  };
  booking: {
    bookingNumber: string;
    status: string;
    checkInDate: string;
    checkOutDate: string;
    nights: number;
    adults: number;
    children: number;
    nightlyRate: string;
    estimatedRoomTotal: string;
    specialRequests: string | null;
    checkedInAt: string | null;
    preparedBy: string;
    checkedInBy: string | null;
  };
  room: {
    roomNumber: string;
    floor: string | null;
    roomTypeCode: string;
    roomTypeName: string;
  };
  guest: {
    fullName: string;
    nationality: string | null;
    idType: string | null;
    maskedIdNumber: string | null;
    phone: string | null;
    email: string | null;
  };
}

function PrintRegistrationCardContent() {
  const params = useParams<{ bookingId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, loading, selectedPropertyId } = useAuth();

  const propertyId = searchParams.get('propertyId') || selectedPropertyId;
  const [data, setData] = useState<RegistrationCardPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (!user || !propertyId || !params.bookingId) return;
    apiFetch<RegistrationCardPayload>(
      `/properties/${propertyId}/print/registration/${params.bookingId}`,
    )
      .then(setData)
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : 'Failed to load registration card'),
      );
  }, [user, propertyId, params.bookingId]);

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-light-background p-8">
        <HotelLoader label="Loading session..." />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 pb-12 print:bg-white print:pb-0">
      <PrintToolbar title="Guest Registration Card" />

      <div className="print-sheet mx-auto mt-6 max-w-3xl rounded-lg border border-slate-200 bg-white p-8 shadow-sm">
        {error ? (
          <div className="rounded border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error}
          </div>
        ) : !data ? (
          <div className="py-8 flex justify-center">
            <HotelLoader label="Loading registration card..." />
          </div>
        ) : (
          <div className="space-y-6 text-sm text-slate-900">
            <header className="flex items-start justify-between border-b border-slate-300 pb-4">
              <div>
                <h1 className="text-xl font-bold uppercase tracking-wide">
                  {data.property.name}
                </h1>
                <div className="mt-1 text-xs text-slate-600">
                  {data.property.address && <div>{data.property.address}</div>}
                  <div>
                    {[data.property.phone, data.property.email].filter(Boolean).join(' · ')}
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-base font-bold uppercase text-brand-800">
                  Guest Registration Card
                </div>
                <div className="mt-1 font-mono text-xs text-slate-600">
                  Booking #{data.booking.bookingNumber}
                </div>
                <div className="text-xs text-slate-500">Status: {data.booking.status}</div>
              </div>
            </header>

            <section className="print-avoid-break grid grid-cols-2 gap-6 rounded border border-slate-200 p-4">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Guest Details
                </h2>
                <dl className="mt-2 space-y-1 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Full Name:</dt>
                    <dd className="font-semibold">{data.guest.fullName}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Nationality:</dt>
                    <dd>{data.guest.nationality || '—'}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Phone:</dt>
                    <dd>{data.guest.phone || '—'}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Email:</dt>
                    <dd>{data.guest.email || '—'}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">ID Verification:</dt>
                    <dd>
                      {data.guest.idType
                        ? `${data.guest.idType} (${data.guest.maskedIdNumber || 'verified'})`
                        : '—'}
                    </dd>
                  </div>
                </dl>
              </div>

              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Stay &amp; Room Assignment
                </h2>
                <dl className="mt-2 space-y-1 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Room:</dt>
                    <dd className="font-semibold">
                      {data.room.roomNumber} ({data.room.roomTypeName})
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Check-In Date:</dt>
                    <dd className="font-semibold">{data.booking.checkInDate}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Check-Out Date:</dt>
                    <dd className="font-semibold">{data.booking.checkOutDate}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Nights / Guests:</dt>
                    <dd>
                      {data.booking.nights} night(s) · {data.booking.adults} adult(s),{' '}
                      {data.booking.children} child(ren)
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Nightly Rate:</dt>
                    <dd className="font-mono font-semibold">
                      {data.booking.nightlyRate} {data.property.currency}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Estimated Room Total:</dt>
                    <dd className="font-mono font-bold">
                      {data.booking.estimatedRoomTotal} {data.property.currency}
                    </dd>
                  </div>
                </dl>
              </div>
            </section>

            {data.booking.specialRequests && (
              <section className="rounded border border-slate-200 p-3 text-xs">
                <span className="font-semibold text-slate-600">Special Requests: </span>
                <span>{data.booking.specialRequests}</span>
              </section>
            )}

            <section className="print-avoid-break pt-6">
              <div className="grid grid-cols-2 gap-10 text-xs">
                <div>
                  <div className="h-12 border-b border-slate-400" />
                  <div className="mt-1 font-semibold">Guest Signature</div>
                  <div className="text-slate-500">Date: {data.booking.checkInDate}</div>
                </div>
                <div>
                  <div className="h-12 border-b border-slate-400" />
                  <div className="mt-1 font-semibold">Reception Representative</div>
                  <div className="text-slate-500">
                    Prepared by: {data.booking.checkedInBy || data.booking.preparedBy}
                  </div>
                </div>
              </div>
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

export default function PrintRegistrationCardPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-light-background p-8"><HotelLoader label="Loading registration card..." /></div>}>
      <PrintRegistrationCardContent />
    </Suspense>
  );
}
