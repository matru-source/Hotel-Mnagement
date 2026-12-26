'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { ArrowLeft, BedDouble, CalendarDays, ShieldCheck, Users } from 'lucide-react';
import { PublicFooter } from '@/components/public-footer';
import { PublicNavbar } from '@/components/public-navbar';
import { HotelLoader } from '@/components/hotel-loader';
import {
  addDaysToIsoDate,
  calculateNightsBetween,
  fetchPublicAvailability,
  fetchPublicRoomDetail,
  formatMoney,
  getLocalDateOffsetIso,
  PublicAvailabilityRoomType,
  PublicRoomDetailResponse,
} from '@/lib/public-api';

function RoomDetailContent() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();

  const [checkIn, setCheckIn] = useState(searchParams.get('checkIn') || getLocalDateOffsetIso(1));
  const [checkOut, setCheckOut] = useState(searchParams.get('checkOut') || getLocalDateOffsetIso(3));
  const [adults, setAdults] = useState(Math.max(1, Number(searchParams.get('adults') || '2') || 2));
  const [children, setChildren] = useState(
    Math.max(0, Number(searchParams.get('children') || '0') || 0),
  );
  const [rooms, setRooms] = useState(Math.max(1, Number(searchParams.get('rooms') || '1') || 1));
  const meals = searchParams.get('meals') || '';

  const [data, setData] = useState<PublicRoomDetailResponse | null>(null);
  const [availRoom, setAvailRoom] = useState<PublicAvailabilityRoomType | null>(null);
  const [loading, setLoading] = useState(true);
  const [checkingAvail, setCheckingAvail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [availError, setAvailError] = useState<string | null>(null);

  useEffect(() => {
    if (!params.id) return;
    fetchPublicRoomDetail(params.id)
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load room details');
      })
      .finally(() => setLoading(false));
  }, [params.id]);

  const checkLiveAvailability = async (propertyId?: string) => {
    if (!params.id || !checkIn || !checkOut) return;
    setCheckingAvail(true);
    setAvailError(null);
    try {
      const avail = await fetchPublicAvailability({
        propertyId,
        roomTypeId: params.id,
        checkInDate: checkIn,
        checkOutDate: checkOut,
        adults,
        children,
        rooms,
        ...(meals ? { meals } : {}),
      });
      setAvailRoom(avail.roomTypes[0] ?? null);
    } catch (err) {
      setAvailError(err instanceof Error ? err.message : 'Unable to check availability');
      setAvailRoom(null);
    } finally {
      setCheckingAvail(false);
    }
  };

  useEffect(() => {
    if (data?.property.id) {
      void checkLiveAvailability(data.property.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.property.id, checkIn, checkOut, adults, children, rooms]);

  const property = data?.property ?? null;
  const organization = data?.organization ?? null;
  const roomType = data?.roomType ?? null;

  const nights = calculateNightsBetween(checkIn, checkOut);
  const nightlyRate = roomType ? Number(roomType.baseRate) : 0;
  const fallbackSubtotal = nights > 0 ? nights * nightlyRate * rooms : 0;

  const checkoutQuery = new URLSearchParams({
    roomTypeId: params.id,
    checkIn,
    checkOut,
    adults: String(adults),
    children: String(children),
    rooms: String(rooms),
  });
  if (property?.id) checkoutQuery.set('propertyId', property.id);
  if (meals) checkoutQuery.set('meals', meals);

  return (
    <div className="min-h-screen bg-[#faf8f5] text-slate-900">
      <PublicNavbar hotelName={property?.name} organizationName={organization?.name} />

      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <Link
          href={`/rooms?checkIn=${encodeURIComponent(checkIn)}&checkOut=${encodeURIComponent(checkOut)}&adults=${adults}&children=${children}&rooms=${rooms}${property?.id ? `&propertyId=${encodeURIComponent(property.id)}` : ''}${meals ? `&meals=${encodeURIComponent(meals)}` : ''}`}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-800 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Rooms &amp; Suites
        </Link>

        {loading ? (
          <div className="mt-6 h-96 animate-pulse rounded-xl border border-stone-200 bg-white" />
        ) : error || !roomType ? (
          <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-8 text-center">
            <h1 className="font-serif text-2xl font-bold text-red-900">
              {error || 'Room Category Not Found'}
            </h1>
            <Link
              href="/rooms"
              className="mt-5 inline-block rounded-md bg-brand-800 px-5 py-2.5 text-sm font-semibold text-white"
            >
              View All Rooms
            </Link>
          </div>
        ) : (
          <div className="mt-6 grid gap-8 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              <div className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm">
                <img
                  src="/images/room-suite.jpg"
                  alt={roomType.name}
                  className="h-80 w-full object-cover sm:h-96"
                />
                <div className="p-6 sm:p-8">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="rounded bg-stone-100 px-2.5 py-1 text-xs font-semibold uppercase tracking-wider text-slate-700">
                      Category {roomType.code}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800">
                      <ShieldCheck className="h-4 w-4" />
                      {availRoom
                        ? `${availRoom.availableRoomsCount} room(s) free for selected dates`
                        : `${roomType.activeRoomCount} active room(s)`}
                    </span>
                  </div>

                  <h1 className="mt-3 font-serif text-3xl font-bold text-slate-900">
                    {roomType.name}
                  </h1>
                  <p className="mt-3 text-sm leading-relaxed text-slate-600">
                    {roomType.description ||
                      'Well-appointed guest accommodation managed directly through our reception and housekeeping team.'}
                  </p>

                  <div className="mt-6 grid gap-4 border-t border-stone-100 pt-6 sm:grid-cols-3">
                    <div className="rounded-lg bg-[#faf8f5] p-3.5">
                      <Users className="h-4 w-4 text-brand-700" />
                      <p className="mt-1.5 text-xs text-slate-500">Maximum Occupancy</p>
                      <p className="text-sm font-bold text-slate-900">
                        {roomType.maxOccupancy} per room
                      </p>
                    </div>
                    <div className="rounded-lg bg-[#faf8f5] p-3.5">
                      <BedDouble className="h-4 w-4 text-brand-700" />
                      <p className="mt-1.5 text-xs text-slate-500">Total Inventory</p>
                      <p className="text-sm font-bold text-slate-900">
                        {roomType.activeRoomCount} {roomType.activeRoomCount === 1 ? 'Room' : 'Rooms'}
                      </p>
                    </div>
                    <div className="rounded-lg bg-[#faf8f5] p-3.5">
                      <CalendarDays className="h-4 w-4 text-brand-700" />
                      <p className="mt-1.5 text-xs text-slate-500">Nightly Base Rate</p>
                      <p className="text-sm font-bold text-slate-900">
                        {formatMoney(roomType.baseRate, property?.currency || 'USD')}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <aside className="space-y-5">
              <div className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
                <p className="text-xs font-semibold uppercase tracking-widest text-brand-700">
                  Stay Summary &amp; Availability
                </p>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <span className="text-2xl font-bold text-slate-900">
                    {formatMoney(roomType.baseRate, property?.currency || 'USD')}
                  </span>
                  <span className="text-xs text-slate-500">/ room / night</span>
                </div>

                <div className="mt-5 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="detail-checkin" className="block text-xs font-semibold text-slate-700">
                        Check-In
                      </label>
                      <input
                        id="detail-checkin"
                        type="date"
                        value={checkIn}
                        min={getLocalDateOffsetIso(0)}
                        onChange={(e) => {
                          const nextIn = e.target.value;
                          setCheckIn(nextIn);
                          if (nextIn && (!checkOut || checkOut <= nextIn)) {
                            setCheckOut(addDaysToIsoDate(nextIn, 1));
                          }
                        }}
                        className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs focus:border-brand-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="detail-checkout" className="block text-xs font-semibold text-slate-700">
                        Check-Out
                      </label>
                      <input
                        id="detail-checkout"
                        type="date"
                        value={checkOut}
                        min={addDaysToIsoDate(checkIn, 1)}
                        onChange={(e) => setCheckOut(e.target.value)}
                        className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs focus:border-brand-700 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label htmlFor="detail-adults" className="block text-xs font-semibold text-slate-700">
                        Adults
                      </label>
                      <input
                        id="detail-adults"
                        type="number"
                        min={1}
                        max={24}
                        value={adults}
                        onChange={(e) => setAdults(Math.max(1, Number(e.target.value) || 1))}
                        className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="detail-children" className="block text-xs font-semibold text-slate-700">
                        Children
                      </label>
                      <input
                        id="detail-children"
                        type="number"
                        min={0}
                        max={12}
                        value={children}
                        onChange={(e) => setChildren(Math.max(0, Number(e.target.value) || 0))}
                        className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="detail-rooms" className="block text-xs font-semibold text-slate-700">
                        Rooms
                      </label>
                      <input
                        id="detail-rooms"
                        type="number"
                        min={1}
                        max={10}
                        value={rooms}
                        onChange={(e) => setRooms(Math.max(1, Number(e.target.value) || 1))}
                        className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                      />
                    </div>
                  </div>
                </div>

                {availError && (
                  <div className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                    {availError}
                  </div>
                )}

                <div className="mt-5 space-y-2 border-t border-stone-100 pt-4 text-sm">
                  <div className="flex justify-between text-slate-600">
                    <span>
                      {nights > 0
                        ? `${rooms} room(s) × ${nights} night(s)`
                        : 'Select valid stay dates'}
                    </span>
                    <span className="font-semibold text-slate-900">
                      {nights > 0
                        ? formatMoney(
                            availRoom ? availRoom.estimatedSubtotal : fallbackSubtotal,
                            property?.currency || 'USD',
                          )
                        : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs text-slate-500">
                    <span>Taxes (flat rate policy)</span>
                    <span>{formatMoney('0.00', property?.currency || 'USD')}</span>
                  </div>
                  <div className="flex justify-between border-t border-stone-100 pt-2 font-bold text-slate-900">
                    <span>Total Booking Amount</span>
                    <span>
                      {nights > 0
                        ? formatMoney(
                            availRoom ? availRoom.estimatedTotal : fallbackSubtotal,
                            property?.currency || 'USD',
                          )
                        : '—'}
                    </span>
                  </div>
                </div>

                <div className="mt-5 space-y-2">
                  {checkingAvail ? (
                    <div className="rounded-md bg-stone-100 py-2.5 text-center text-xs font-medium text-slate-600">
                      Checking live availability...
                    </div>
                  ) : availRoom?.isAvailable && nights > 0 ? (
                    <Link
                      href={`/bookings/checkout?${checkoutQuery.toString()}`}
                      className="block w-full rounded-md bg-brand-800 px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-brand-900"
                    >
                      Continue to Guest Details
                    </Link>
                  ) : (
                    <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      {!availRoom?.meetsCapacity
                        ? `Total guests (${adults + children}) exceed max capacity (${roomType.maxOccupancy * rooms}) for ${rooms} room(s). Increase room count or adjust guests.`
                        : 'Selected room count is not available for these dates.'}
                    </div>
                  )}
                </div>
              </div>
            </aside>
          </div>
        )}
      </main>

      <PublicFooter organization={organization} property={property} />
    </div>
  );
}

export default function RoomDetailPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-light-background p-8"><HotelLoader label="Loading room details..." /></div>}>
      <RoomDetailContent />
    </Suspense>
  );
}
