'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { BedDouble, CalendarDays, Search, Users } from 'lucide-react';
import { PublicFooter } from '@/components/public-footer';
import { PublicNavbar } from '@/components/public-navbar';
import { HotelLoader } from '@/components/hotel-loader';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';
import {
  addDaysToIsoDate,
  calculateNightsBetween,
  fetchPublicAvailability,
  fetchPublicHotel,
  formatMoney,
  getLocalDateOffsetIso,
  PublicAvailabilityResponse,
  PublicHotelResponse,
} from '@/lib/public-api';

const ROOM_CATEGORY_IMAGES = ['/images/room-suite.jpg', '/images/hero-hotel.jpg'];
const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

interface MealPackageOption {
  id: string;
  period: string;
  name: string;
  servingWindow?: string | null;
  pricePerPersonDay: string | number;
  isActive: boolean;
}

function RoomsCatalogContent() {
  const searchParams = useSearchParams();

  const initialPropertyId = searchParams.get('propertyId') || undefined;
  const initialMealsParam = (searchParams.get('meals') || '')
    .split(',')
    .map((m) => m.trim().toUpperCase())
    .filter(Boolean);
  const [checkIn, setCheckIn] = useState(searchParams.get('checkIn') || getLocalDateOffsetIso(1));
  const [checkOut, setCheckOut] = useState(searchParams.get('checkOut') || getLocalDateOffsetIso(3));
  const [adults, setAdults] = useState(Math.max(1, Number(searchParams.get('adults') || '2') || 2));
  const [children, setChildren] = useState(
    Math.max(0, Number(searchParams.get('children') || '0') || 0),
  );
  const [roomsRequested, setRoomsRequested] = useState(
    Math.max(1, Number(searchParams.get('rooms') || '1') || 1),
  );
  const [search, setSearch] = useState('');
  const [mealOptions, setMealOptions] = useState<MealPackageOption[]>([]);
  const [selectedMeals, setSelectedMeals] = useState<string[]>(initialMealsParam);

  const [hotelMeta, setHotelMeta] = useState<PublicHotelResponse | null>(null);
  const [availability, setAvailability] = useState<PublicAvailabilityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const runSearch = async (params: {
    checkInDate: string;
    checkOutDate: string;
    adultsCount: number;
    childrenCount: number;
    roomsCount: number;
    mealsList?: string[];
  }) => {
    setLoading(true);
    setError(null);
    const mealsCsv = (params.mealsList ?? selectedMeals).join(',');
    try {
      const [hotel, avail] = await Promise.all([
        hotelMeta ? Promise.resolve(hotelMeta) : fetchPublicHotel(initialPropertyId),
        fetchPublicAvailability({
          propertyId: initialPropertyId,
          checkInDate: params.checkInDate,
          checkOutDate: params.checkOutDate,
          adults: params.adultsCount,
          children: params.childrenCount,
          rooms: params.roomsCount,
          ...(mealsCsv ? { meals: mealsCsv } : {}),
        }),
      ]);
      setHotelMeta(hotel);
      setAvailability(avail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load available rooms');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const MEAL_ORDER: Record<string, number> = {
      BREAKFAST: 1,
      BRUNCH: 2,
      LUNCH: 3,
      SNACKS: 4,
      DINNER: 5,
    };
    fetch(`${API_BASE}/public/meals${initialPropertyId ? `?propertyId=${encodeURIComponent(initialPropertyId)}` : ''}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json?.meals?.length) {
          const sorted = [...(json.meals as MealPackageOption[])]
            .filter((m) => m.isActive !== false)
            .sort((a, b) => (MEAL_ORDER[a.period] ?? 99) - (MEAL_ORDER[b.period] ?? 99));
          setMealOptions(sorted);
        }
      })
      .catch(() => {});
  }, [initialPropertyId]);

  const toggleMeal = (period: string) => {
    const next = selectedMeals.includes(period)
      ? selectedMeals.filter((m) => m !== period)
      : [...selectedMeals, period];
    setSelectedMeals(next);
    void runSearch({
      checkInDate: checkIn,
      checkOutDate: checkOut,
      adultsCount: adults,
      childrenCount: children,
      roomsCount: roomsRequested,
      mealsList: next,
    });
  };

  useEffect(() => {
    void runSearch({
      checkInDate: checkIn,
      checkOutDate: checkOut,
      adultsCount: adults,
      childrenCount: children,
      roomsCount: roomsRequested,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPropertyId]);

  useAutoRefresh(
    () => {
      if (!checkIn || !checkOut || checkOut <= checkIn) return;
      const mealsCsv = selectedMeals.join(',');
      void fetchPublicAvailability({
        propertyId: initialPropertyId,
        checkInDate: checkIn,
        checkOutDate: checkOut,
        adults,
        children,
        rooms: roomsRequested,
        ...(mealsCsv ? { meals: mealsCsv } : {}),
      })
        .then(setAvailability)
        .catch(() => {});
    },
    15000,
    Boolean(checkIn && checkOut && checkOut > checkIn),
  );

  const handleFilterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch({
      checkInDate: checkIn,
      checkOutDate: checkOut,
      adultsCount: adults,
      childrenCount: children,
      roomsCount: roomsRequested,
    });
  };

  const property = hotelMeta?.property ?? null;
  const organization = hotelMeta?.organization ?? null;
  const currency = availability?.property.currency || property?.currency || 'INR';
  const nights = calculateNightsBetween(checkIn, checkOut);

  const normalizedSearch = search.trim().toLowerCase();
  const filteredTypes = (availability?.roomTypes ?? []).filter((rt) => {
    if (!normalizedSearch) return true;
    return (
      rt.name.toLowerCase().includes(normalizedSearch) ||
      rt.code.toLowerCase().includes(normalizedSearch) ||
      (rt.description || '').toLowerCase().includes(normalizedSearch)
    );
  });

  return (
    <div className="min-h-screen bg-[#faf8f5] text-slate-900">
      <PublicNavbar hotelName={property?.name} organizationName={organization?.name} />

      <section className="border-b border-stone-200 bg-brand-900 py-12 text-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-amber-300">
            {availability?.property.name || property?.name || 'Hotel Accommodations'}
          </p>
          <h1 className="mt-2 font-serif text-3xl font-bold sm:text-4xl">
            Available Rooms &amp; Suites
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-stone-200">
            Real-time server availability verified against active reservations and pending holds.
            {nights > 0
              ? ` Showing ${nights} ${nights === 1 ? 'night' : 'nights'} (${checkIn} to ${checkOut}) for ${adults + children} guest(s) across ${roomsRequested} room(s).`
              : ''}
          </p>
        </div>
      </section>

      <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <form
          onSubmit={handleFilterSubmit}
          className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm"
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-7">
            <div>
              <label htmlFor="filter-checkin" className="block text-xs font-semibold text-slate-700">
                Check-In
              </label>
              <input
                id="filter-checkin"
                type="date"
                required
                min={getLocalDateOffsetIso(0)}
                value={checkIn}
                onChange={(e) => {
                  const nextIn = e.target.value;
                  setCheckIn(nextIn);
                  if (nextIn && (!checkOut || checkOut <= nextIn)) {
                    setCheckOut(addDaysToIsoDate(nextIn, 1));
                  }
                }}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-700 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="filter-checkout" className="block text-xs font-semibold text-slate-700">
                Check-Out
              </label>
              <input
                id="filter-checkout"
                type="date"
                required
                min={addDaysToIsoDate(checkIn, 1)}
                value={checkOut}
                onChange={(e) => setCheckOut(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-700 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="filter-adults" className="block text-xs font-semibold text-slate-700">
                Adults
              </label>
              <input
                id="filter-adults"
                type="number"
                min={1}
                max={24}
                value={adults}
                onChange={(e) => setAdults(Math.max(1, Number(e.target.value) || 1))}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-700 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="filter-children" className="block text-xs font-semibold text-slate-700">
                Children
              </label>
              <input
                id="filter-children"
                type="number"
                min={0}
                max={12}
                value={children}
                onChange={(e) => setChildren(Math.max(0, Number(e.target.value) || 0))}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-700 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="filter-rooms" className="block text-xs font-semibold text-slate-700">
                Rooms
              </label>
              <input
                id="filter-rooms"
                type="number"
                min={1}
                max={10}
                value={roomsRequested}
                onChange={(e) => setRoomsRequested(Math.max(1, Number(e.target.value) || 1))}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-700 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="room-search" className="block text-xs font-semibold text-slate-700">
                Keyword
              </label>
              <div className="relative mt-1">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  id="room-search"
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Suite, King..."
                  className="w-full rounded-md border border-slate-300 py-2 pl-8 pr-2.5 text-sm focus:border-brand-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                className="w-full rounded-md bg-brand-800 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-900"
              >
                Check Dates
              </button>
            </div>
          </div>
        </form>

        {/* Advance Meal Add-ons */}
        {mealOptions.length > 0 && (
          <section className="mt-6 rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="font-serif text-lg font-bold text-slate-900">
                  Advance Meal Add-ons
                </h2>
                <p className="text-xs text-slate-500">
                  Add dining packages per guest, per day — totals on every room update automatically with dynamic GST.
                </p>
              </div>
              <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900 border border-emerald-200">
                {selectedMeals.length} Selected
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {mealOptions.map((meal) => {
                const isSelected = selectedMeals.includes(meal.period);
                return (
                  <button
                    key={meal.id}
                    type="button"
                    onClick={() => toggleMeal(meal.period)}
                    className={`rounded-xl border p-3 text-left transition-all ${
                      isSelected
                        ? 'border-brand-800 bg-brand-900/5 ring-1 ring-brand-800'
                        : 'border-stone-200 bg-stone-50/50 hover:border-brand-700/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-sm font-semibold text-slate-900">{meal.name}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          isSelected
                            ? 'bg-brand-800 text-white'
                            : 'bg-white border border-stone-200 text-slate-600'
                        }`}
                      >
                        {isSelected ? 'Added' : 'Add'}
                      </span>
                    </div>
                    {meal.servingWindow && (
                      <div className="mt-1 font-mono text-[11px] text-slate-500">
                        {meal.servingWindow}
                      </div>
                    )}
                    <div className="mt-1.5 font-mono text-xs font-semibold text-amber-700">
                      +₹{Number(meal.pricePerPersonDay).toFixed(0)}/guest/day
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {error && (
          <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {loading ? (
          <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-80 animate-pulse rounded-xl border border-stone-200 bg-white" />
            ))}
          </div>
        ) : filteredTypes.length === 0 ? (
          <div className="mt-8 rounded-xl border border-stone-200 bg-white p-10 text-center shadow-sm">
            <BedDouble className="mx-auto h-10 w-10 text-brand-700" />
            {(availability?.roomTypes.length ?? 0) > 0 && normalizedSearch ? (
              <>
                <h2 className="mt-3 font-serif text-2xl font-bold text-slate-900">
                  No Rooms Matched Your Filter
                </h2>
                <p className="mx-auto mt-2 max-w-lg text-sm text-slate-600">
                  No room categories matched &ldquo;{search}&rdquo; in{' '}
                  {property?.name || 'this property'}. Clear the keyword filter to view all rooms.
                </p>
                <div className="mt-6 flex justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="rounded-md bg-brand-800 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-900"
                  >
                    Clear Keyword Filter
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2 className="mt-3 font-serif text-2xl font-bold text-slate-900">
                  No Room Categories Published Yet
                </h2>
                <p className="mx-auto mt-2 max-w-lg text-sm text-slate-600">
                  No room categories are configured yet in {property?.name || 'this property'}.
                  Master Managers can create room types and units inside the HRMS portal.
                </p>
                <div className="mt-6 flex justify-center gap-3">
                  <Link
                    href="/login"
                    className="rounded-md bg-brand-800 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-900"
                  >
                    Staff Portal Login
                  </Link>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {filteredTypes.map((rt, idx) => {
              const query = new URLSearchParams({
                checkIn,
                checkOut,
                adults: String(adults),
                children: String(children),
                rooms: String(roomsRequested),
              });
              if (property?.id) query.set('propertyId', property.id);
              if (selectedMeals.length > 0) query.set('meals', selectedMeals.join(','));
              const detailHref = `/rooms/${rt.id}?${query.toString()}`;
              const checkoutHref = `/bookings/checkout?roomTypeId=${encodeURIComponent(rt.id)}&${query.toString()}`;
              const roomImg = ROOM_CATEGORY_IMAGES[idx % ROOM_CATEGORY_IMAGES.length];

              return (
                <div
                  key={rt.id}
                  className="flex flex-col overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm"
                >
                  <div className="relative h-56 bg-stone-100">
                    <img
                      src={roomImg}
                      alt={rt.name}
                      className="h-full w-full object-cover"
                    />
                    <span className="absolute left-3 top-3 rounded bg-slate-950/80 px-2.5 py-1 text-xs font-semibold text-white">
                      {rt.code}
                    </span>
                    <span
                      className={`absolute right-3 top-3 rounded px-2.5 py-1 text-xs font-semibold ${
                        rt.isAvailable
                          ? 'bg-emerald-100 text-emerald-900'
                          : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {rt.isAvailable
                        ? `${rt.availableRoomsCount} Available`
                        : !rt.meetsCapacity
                          ? 'Exceeds Guest Limit'
                          : 'Sold Out for Dates'}
                    </span>
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-5">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="font-serif text-xl font-bold text-slate-900">{rt.name}</h2>
                        <div className="text-right">
                          <span className="text-lg font-bold text-brand-900">
                            {formatMoney(rt.nightlyRate, currency)}
                          </span>
                          <span className="block text-[11px] text-slate-500">per night</span>
                        </div>
                      </div>
                      <p className="mt-2 text-sm text-slate-600">
                        {rt.description || 'Comfortable guest accommodation with full reception service.'}
                      </p>

                      <div className="mt-4 flex flex-wrap gap-4 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3.5 w-3.5 text-brand-700" />
                          Max {rt.maxOccupancy} / room
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <BedDouble className="h-3.5 w-3.5 text-brand-700" />
                          {rt.availableRoomsCount} free for dates
                        </span>
                      </div>

                      <div className="mt-3 flex items-center justify-between rounded-md bg-stone-50 px-3 py-2 text-xs">
                        <span className="inline-flex items-center gap-1 text-slate-600">
                          <CalendarDays className="h-3.5 w-3.5 text-brand-700" />
                          {availability?.search.nights || nights} night(s) × {roomsRequested}{' '}
                          room(s)
                        </span>
                        <span className="font-bold text-slate-900">
                          {formatMoney(rt.estimatedTotal, currency)}
                        </span>
                      </div>
                    </div>

                    <div className="mt-5 flex gap-2 border-t border-stone-100 pt-4">
                      <Link
                        href={detailHref}
                        className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-center text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        View Details
                      </Link>
                      {rt.isAvailable ? (
                        <Link
                          href={checkoutHref}
                          className="flex-1 rounded-md bg-brand-800 px-3 py-2 text-center text-xs font-semibold text-white hover:bg-brand-900"
                        >
                          Book Now
                        </Link>
                      ) : (
                        <span className="flex-1 cursor-not-allowed rounded-md bg-slate-200 px-3 py-2 text-center text-xs font-semibold text-slate-500">
                          Unavailable
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      <PublicFooter organization={organization} property={property} />
    </div>
  );
}

export default function RoomsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-light-background p-8"><HotelLoader label="Loading rooms..." /></div>}>
      <RoomsCatalogContent />
    </Suspense>
  );
}
