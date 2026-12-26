'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  addDaysToIsoDate,
  fetchPublicAvailability,
  fetchPublicHotel,
  getLocalDateOffsetIso,
  PublicAvailabilityResponse,
  PublicHotelResponse,
} from '@/lib/public-api';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

interface MealPackageDto {
  id: string;
  period: string;
  name: string;
  description?: string | null;
  pricePerPersonDay: string | number;
  servingWindow?: string | null;
}

const DEMO_ROOMS = [
  {
    code: 'STD',
    name: 'Standard',
    badge: '6 Rooms · RM-101–106',
    rate: 260,
    gstRate: 0.12,
    image: '/images/hotel-facilities.jpg',
    desc: '360 sq ft · Courtyard cedar view · Rain shower',
  },
  {
    code: 'DLX',
    name: 'Deluxe',
    badge: '8 Rooms · RM-201–208',
    rate: 380,
    gstRate: 0.18,
    image: '/images/room-suite.jpg',
    desc: '480 sq ft · Private forest balcony · Soaking tub',
  },
  {
    code: 'STE',
    name: 'Suite',
    badge: '4 Rooms · RM-301–304',
    rate: 620,
    gstRate: 0.18,
    image: '/images/hero-hotel.jpg',
    desc: '820 sq ft · Sunken lounge · Stone fireplace',
  },
];

const DEMO_MEALS: MealPackageDto[] = [
  {
    id: 'breakfast',
    period: 'BREAKFAST',
    name: 'Breakfast',
    pricePerPersonDay: 38,
    servingWindow: '07:00 – 10:30',
    description: 'Sourdough tartine, orchard eggs, and single-origin pour-over.',
  },
  {
    id: 'brunch',
    period: 'BRUNCH',
    name: 'Brunch',
    pricePerPersonDay: 52,
    servingWindow: '10:30 – 13:30',
    description: 'Smoked trout brioche, citrus tart, and botanical spritz.',
  },
  {
    id: 'lunch',
    period: 'LUNCH',
    name: 'Lunch',
    pricePerPersonDay: 64,
    servingWindow: '12:30 – 15:00',
    description: 'Foraged mushroom risotto, herb oil, and estate greens.',
  },
  {
    id: 'snacks',
    period: 'SNACKS',
    name: 'Snacks',
    pricePerPersonDay: 28,
    servingWindow: '15:30 – 17:30',
    description: 'Alpine cheese board, spiced nuts, and copper-pot tea service.',
  },
  {
    id: 'dinner',
    period: 'DINNER',
    name: 'Dinner',
    pricePerPersonDay: 95,
    servingWindow: '18:30 – 22:00',
    description: 'Five-course seasonal tasting menu with sommelier pairing.',
  },
];

export default function HotelHomePage() {
  const router = useRouter();
  const [hotelData, setHotelData] = useState<PublicHotelResponse | null>(null);
  const [availability, setAvailability] = useState<PublicAvailabilityResponse | null>(null);
  const [meals, setMeals] = useState<MealPackageDto[]>(DEMO_MEALS);
  const [roomGstPct, setRoomGstPct] = useState(18);
  const [foodGstPct, setFoodGstPct] = useState(5);

  const [checkIn, setCheckIn] = useState(() => getLocalDateOffsetIso(1));
  const [checkOut, setCheckOut] = useState(() => getLocalDateOffsetIso(4));
  const [guests, setGuests] = useState(2);
  const [selectedRoomCode, setSelectedRoomCode] = useState('DLX');
  const [selectedMeals, setSelectedMeals] = useState<string[]>(['BREAKFAST', 'DINNER']);
  const [proceeding, setProceeding] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const qIn = sp.get('checkIn');
    const qOut = sp.get('checkOut');
    const qGuests = sp.get('guests') || sp.get('adults');
    const qRoom = sp.get('room');
    if (qIn) setCheckIn(qIn);
    if (qOut) setCheckOut(qOut);
    if (qGuests && Number(qGuests) >= 1) setGuests(Number(qGuests));
    if (qRoom) setSelectedRoomCode(qRoom);
  }, []);

  useEffect(() => {
    fetchPublicHotel()
      .then((d) => setHotelData(d))
      .catch(() => {});

    fetch(`${API_BASE}/public/meals`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json?.meals?.length) setMeals(json.meals);
        if (json?.settings?.roomGstPercent) setRoomGstPct(Number(json.settings.roomGstPercent));
        if (json?.settings?.foodGstPercent) setFoodGstPct(Number(json.settings.foodGstPercent));
      })
      .catch(() => {});
  }, []);

  const refreshAvailability = useCallback(async () => {
    if (!hotelData?.property?.id || !checkIn || !checkOut || checkOut <= checkIn) return;
    try {
      const avail = await fetchPublicAvailability({
        propertyId: hotelData.property.id,
        checkInDate: checkIn,
        checkOutDate: checkOut,
        adults: guests,
        children: 0,
        rooms: 1,
      });
      setAvailability(avail);
    } catch {
      // keep previous availability snapshot on transient errors
    }
  }, [hotelData?.property?.id, checkIn, checkOut, guests]);

  useEffect(() => {
    void refreshAvailability();
  }, [refreshAvailability]);

  useAutoRefresh(refreshAvailability, 15000, Boolean(hotelData?.property?.id));

  const property = hotelData?.property;
  const brandName = property?.name || 'Sylvana House';

  const availByRoomId = new Map(
    (availability?.roomTypes ?? []).map((rt) => [rt.id, rt]),
  );

  const totalRoomsCount =
    hotelData?.roomTypes?.reduce((sum, rt) => sum + (rt.activeRoomCount || 0), 0) || 18;
  const totalOpenForDates = availability
    ? availability.roomTypes.reduce((sum, rt) => sum + (rt.availableRoomsCount || 0), 0)
    : null;

  const roomsList =
    hotelData?.roomTypes?.length
      ? hotelData.roomTypes.map((rt, idx) => {
          const live = availByRoomId.get(rt.id);
          const availableCount = live ? live.availableRoomsCount : rt.vacantRoomCount;
          const meetsCapacity = live ? live.meetsCapacity : rt.maxOccupancy >= guests;
          const isAvailable = live ? live.isAvailable : availableCount > 0 && meetsCapacity;
          const badge = !live
            ? `${availableCount} Open · Max ${rt.maxOccupancy}`
            : availableCount === 0
              ? 'Sold Out'
              : !meetsCapacity
                ? `Max ${rt.maxOccupancy} Guests`
                : `${availableCount} Available · Max ${rt.maxOccupancy}`;
          return {
            id: rt.id,
            code: rt.code,
            name: rt.name,
            badge,
            availableCount,
            meetsCapacity,
            isAvailable,
            rate: Number(rt.baseRate),
            gstRate: roomGstPct / 100,
            image:
              rt.description?.match(/\[img:([^\]]+)\]/i)?.[1]?.trim() ||
              DEMO_ROOMS[idx % DEMO_ROOMS.length].image,
            desc:
              rt.description?.replace(/\[img:[^\]]+\]/gi, '').trim() ||
              DEMO_ROOMS[idx % DEMO_ROOMS.length].desc,
          };
        })
      : DEMO_ROOMS.map((r) => ({
          ...r,
          id: '',
          availableCount: 4,
          meetsCapacity: true,
          isAvailable: true,
        }));

  const activeRoom =
    roomsList.find((r) => r.code === selectedRoomCode) ||
    roomsList.find((r) => r.isAvailable) ||
    roomsList[0];

  useEffect(() => {
    const current = roomsList.find((r) => r.code === selectedRoomCode);
    if (current && !current.isAvailable) {
      const nextAvail = roomsList.find((r) => r.isAvailable);
      if (nextAvail && nextAvail.code !== selectedRoomCode) {
        setSelectedRoomCode(nextAvail.code);
      }
    }
  }, [availability, guests]); // eslint-disable-line react-hooks/exhaustive-deps

  const nights = Math.max(
    1,
    Math.round((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / (1000 * 60 * 60 * 24)) || 1,
  );

  const roomSubtotal = activeRoom.rate * nights;
  const mealPerDay = meals
    .filter((m) => selectedMeals.includes(m.period))
    .reduce((acc, m) => acc + Number(m.pricePerPersonDay), 0);
  const mealSubtotal = mealPerDay * guests * nights;
  const totalGst = (roomSubtotal * roomGstPct) / 100 + (mealSubtotal * foodGstPct) / 100;
  const grandTotal = roomSubtotal + mealSubtotal + totalGst;

  const minCheckIn = getLocalDateOffsetIso(0);
  const minCheckOut = addDaysToIsoDate(checkIn, 1);

  function handleCheckInChange(val: string) {
    if (!val) return;
    const safeCheckIn = val < minCheckIn ? minCheckIn : val;
    setCheckIn(safeCheckIn);
    if (checkOut <= safeCheckIn) {
      setCheckOut(addDaysToIsoDate(safeCheckIn, 1));
    }
  }

  function handleCheckOutChange(val: string) {
    if (!val) return;
    const nextMin = addDaysToIsoDate(checkIn, 1);
    setCheckOut(val < nextMin ? nextMin : val);
  }

  function toggleMeal(period: string) {
    setSelectedMeals((prev) =>
      prev.includes(period) ? prev.filter((p) => p !== period) : [...prev, period],
    );
  }

  function handleCheckAvailability(e: React.FormEvent) {
    e.preventDefault();
    const params = new URLSearchParams({
      checkIn,
      checkOut,
      adults: String(guests),
      children: '0',
      rooms: '1',
      meals: selectedMeals.join(','),
    });
    if (property?.id) params.set('propertyId', property.id);
    router.push(`/rooms?${params.toString()}`);
  }

  function handleProceedToBook() {
    setProceeding(true);
    const params = new URLSearchParams({
      checkIn,
      checkOut,
      adults: String(guests),
      children: '0',
      rooms: '1',
      meals: selectedMeals.join(','),
    });
    if (property?.id) params.set('propertyId', property.id);
    if (activeRoom.id) {
      params.set('roomTypeId', activeRoom.id);
      router.push(`/bookings/checkout?${params.toString()}`);
    } else {
      router.push(`/rooms?${params.toString()}`);
    }
  }

  return (
    <div id="top" className="min-h-screen bg-light-background text-light-on-background">
      {/* Top Navigation */}
      <header className="sticky top-0 z-40 bg-light-background/85 backdrop-blur-md border-b border-light-outline-variant">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
          <Link href="#top" className="flex items-center gap-3">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-light-primary text-light-on-primary">
              <span className="material-symbols-outlined text-lg">eco</span>
            </span>
            <div className="flex flex-col">
              <span className="font-headline text-lg font-semibold tracking-tight">{brandName}</span>
              <span className="font-mono text-xs text-light-on-surface-variant">
                18-ROOM FOREST SANCTUARY
              </span>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-8 text-sm font-semibold">
            <a href="#rooms" className="hover:text-light-primary">Residences</a>
            <a href="#meals" className="hover:text-light-primary">Dining Add-ons</a>
            <Link href="/my-bookings" className="hover:text-light-primary">My Bookings</Link>
            <Link
              href="/login"
              className="px-4 py-2 rounded-full bg-light-surface border border-light-outline-variant hover:border-light-primary text-xs"
            >
              Staff Login
            </Link>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/login"
              className="md:hidden inline-flex items-center px-3 py-1.5 rounded-full bg-light-primary text-light-on-primary font-semibold text-xs shadow-sm"
            >
              Staff Login
            </Link>
            <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-light-surface border border-light-outline-variant font-mono text-[11px] sm:text-xs">
              <span
                className={`w-2 h-2 rounded-full ${
                  totalOpenForDates === 0 ? 'bg-error' : 'bg-success'
                }`}
              />
              {totalOpenForDates !== null
                ? `${totalOpenForDates} / ${totalRoomsCount} Rooms Open`
                : `${totalRoomsCount} Rooms · Online Direct`}
            </span>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative w-full bg-deep-forest text-light-on-primary border-b border-light-outline-variant">
        <div className="max-w-7xl mx-auto px-6 py-16 flex flex-col gap-8">
          <div className="max-w-2xl flex flex-col gap-4">
            <div className="inline-flex items-center gap-2 self-start px-3.5 py-1 rounded-full bg-light-surface/15 backdrop-blur-md border border-light-surface/25 text-xs font-semibold uppercase tracking-wider">
              <span className="material-symbols-outlined text-sm">forest</span>
              Direct Estate Booking · 10:00 AM Checkout Policy
            </div>
            <h1 className="font-headline text-4xl md:text-5xl font-semibold tracking-tight">
              Sanctuary in the Pines
            </h1>
            <p className="text-base text-light-surface/85 max-w-xl">
              Eighteen timber-and-stone residences overlooking old-growth cedar groves, paired with
              advance seasonal dining from our estate kitchen.
            </p>
          </div>

          {/* Floating Frosted-Glass Booking Bar */}
          <form
            onSubmit={handleCheckAvailability}
            className="w-full rounded-2xl bg-light-surface/95 backdrop-blur-md border border-light-outline-variant p-4 shadow-xl grid grid-cols-1 md:grid-cols-12 gap-4 items-end text-light-on-surface"
          >
            <label className="md:col-span-3 flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase text-light-on-surface-variant">
                Check-in
              </span>
              <input
                type="date"
                min={minCheckIn}
                value={checkIn}
                onChange={(e) => handleCheckInChange(e.target.value)}
                className="w-full rounded-xl bg-light-surface border border-light-outline-variant px-3 py-2.5 font-mono text-xs"
              />
            </label>

            <label className="md:col-span-3 flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase text-light-on-surface-variant">
                Check-out
              </span>
              <input
                type="date"
                min={minCheckOut}
                value={checkOut}
                onChange={(e) => handleCheckOutChange(e.target.value)}
                className="w-full rounded-xl bg-light-surface border border-light-outline-variant px-3 py-2.5 font-mono text-xs"
              />
            </label>

            <div className="md:col-span-3 flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase text-light-on-surface-variant">
                Guests
              </span>
              <div className="flex items-center justify-between rounded-xl bg-light-surface border border-light-outline-variant px-3 py-2">
                <span className="font-mono text-xs">{guests} Guests</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setGuests((g) => Math.max(1, g - 1))}
                    className="w-7 h-7 rounded-full bg-light-surface-container-low border border-light-outline-variant text-xs"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    onClick={() => setGuests((g) => Math.min(6, g + 1))}
                    className="w-7 h-7 rounded-full bg-light-surface-container-low border border-light-outline-variant text-xs"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            <div className="md:col-span-3">
              <button
                type="submit"
                className="w-full py-3 px-6 rounded-full bg-light-primary text-light-on-primary text-sm font-semibold hover:bg-deep-forest/90"
              >
                Check Availability
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* Main 12-Column Workspace */}
      <main className="max-w-7xl mx-auto px-6 py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-8 flex flex-col gap-12">
          {/* 18-Room Showcase */}
          <section id="rooms" className="flex flex-col gap-5">
            <div className="flex items-end justify-between border-b border-light-outline-variant pb-3">
              <div>
                <h2 className="font-headline text-3xl font-semibold">18-Room Showcase</h2>
                <p className="text-sm text-light-on-surface-variant">
                  Three architectural categories spanning 18 private forest residences.
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-light-surface border border-light-outline-variant font-mono text-xs">
                18 Total Rooms
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {roomsList.map((room) => {
                const isSelected = room.code === activeRoom.code;
                return (
                  <article
                    key={room.code}
                    className={`rounded-2xl bg-light-surface overflow-hidden flex flex-col justify-between transition-colors ${
                      isSelected
                        ? 'border-2 border-light-primary'
                        : 'border border-light-outline-variant'
                    }`}
                  >
                    <div>
                      <div className="relative h-44 bg-light-surface-container overflow-hidden">
                        <img
                          src={room.image}
                          alt={room.name}
                          className="h-full w-full object-cover"
                        />
                        <span
                          className={`absolute top-3 left-3 px-2.5 py-1 rounded-full backdrop-blur-sm border font-mono text-xs font-semibold ${
                            !room.isAvailable
                              ? 'bg-error text-white border-error'
                              : 'bg-light-surface/90 border-light-outline-variant text-light-on-surface'
                          }`}
                        >
                          {room.badge}
                        </span>
                      </div>
                      <div className="p-4 flex flex-col gap-1.5">
                        <div className="flex items-baseline justify-between">
                          <h3 className="font-headline text-lg font-semibold">{room.name}</h3>
                          <span className="font-mono text-sm font-medium text-light-primary">
                            ₹{room.rate}/nt
                          </span>
                        </div>
                        <p className="text-xs text-light-on-surface-variant">{room.desc}</p>
                      </div>
                    </div>
                    <div className="px-4 pb-4">
                      <button
                        type="button"
                        disabled={!room.isAvailable}
                        onClick={() => setSelectedRoomCode(room.code)}
                        className={`w-full py-2.5 rounded-full text-xs font-semibold disabled:opacity-45 disabled:cursor-not-allowed ${
                          !room.isAvailable
                            ? 'bg-light-surface-container border border-light-outline-variant text-error'
                            : isSelected
                              ? 'bg-light-primary text-light-on-primary'
                              : 'bg-light-surface-container-low border border-light-outline-variant hover:border-light-primary'
                        }`}
                      >
                        {!room.isAvailable
                          ? room.availableCount === 0
                            ? 'Sold Out'
                            : 'Exceeds Capacity'
                          : isSelected
                            ? 'Selected Room'
                            : 'Select Room'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Advance Meal Add-ons */}
          <section id="meals" className="flex flex-col gap-5">
            <div className="flex items-end justify-between border-b border-light-outline-variant pb-3">
              <div>
                <h2 className="font-headline text-3xl font-semibold">Advance Meal Add-ons</h2>
                <p className="text-sm text-light-on-surface-variant">
                  Reserve estate dining courses per guest, per day ahead of check-in.
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-light-secondary/35 border border-light-secondary font-mono text-xs">
                {selectedMeals.length} Selected
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {meals.map((meal) => {
                const isAdded = selectedMeals.includes(meal.period);
                return (
                  <button
                    key={meal.id}
                    type="button"
                    onClick={() => toggleMeal(meal.period)}
                    className={`text-left rounded-2xl bg-light-surface p-4 flex flex-col justify-between gap-2 transition-colors ${
                      isAdded
                        ? 'border-2 border-light-primary'
                        : 'border border-light-outline-variant hover:border-light-primary'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <h3 className="font-headline text-base font-semibold">{meal.name}</h3>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          isAdded
                            ? 'bg-light-primary text-light-on-primary'
                            : 'bg-light-surface-container-low border border-light-outline-variant'
                        }`}
                      >
                        {isAdded ? 'Added' : 'Add'}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between w-full">
                      <span className="font-mono text-xs text-light-on-surface-variant">
                        {meal.servingWindow}
                      </span>
                      <span className="font-mono text-xs font-semibold text-light-tertiary">
                        +₹{Number(meal.pricePerPersonDay)}/day
                      </span>
                    </div>
                    {meal.description && (
                      <p className="text-xs text-light-on-surface-variant">{meal.description}</p>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* Sticky Booking Summary */}
        <aside className="lg:col-span-4 lg:sticky lg:top-24">
          <article className="rounded-2xl bg-light-surface/95 backdrop-blur-md border border-light-outline-variant p-6 shadow-lg flex flex-col gap-4">
            <header className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <div>
                <h2 className="font-headline text-xl font-semibold">Booking Summary</h2>
                <span className="font-mono text-xs text-light-on-surface-variant">
                  DYNAMIC GST &amp; MEALS
                </span>
              </div>
              <span className="px-3 py-1 rounded-full bg-light-surface-container-low border border-light-outline-variant font-mono text-xs">
                {nights} {nights === 1 ? 'Night' : 'Nights'}
              </span>
            </header>

            <div className="grid grid-cols-2 gap-2 rounded-xl bg-light-surface-container-low border border-light-outline-variant p-3 text-xs">
              <label className="flex flex-col gap-1">
                <span className="font-mono uppercase text-[10px] text-light-on-surface-variant">
                  Check-In
                </span>
                <input
                  type="date"
                  min={getLocalDateOffsetIso(0)}
                  value={checkIn}
                  onChange={(e) => {
                    const nextIn = e.target.value;
                    setCheckIn(nextIn);
                    if (nextIn && checkOut <= nextIn) {
                      setCheckOut(addDaysToIsoDate(nextIn, 1));
                    }
                  }}
                  className="rounded-lg border border-light-outline-variant bg-light-surface px-2 py-1 text-xs"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-mono uppercase text-[10px] text-light-on-surface-variant">
                  Check-Out
                </span>
                <input
                  type="date"
                  min={addDaysToIsoDate(checkIn, 1)}
                  value={checkOut}
                  onChange={(e) => setCheckOut(e.target.value)}
                  className="rounded-lg border border-light-outline-variant bg-light-surface px-2 py-1 text-xs"
                />
              </label>
              <label className="col-span-2 flex items-center justify-between gap-2 pt-1">
                <span className="font-mono uppercase text-[10px] text-light-on-surface-variant">
                  Guests (Adults)
                </span>
                <select
                  value={guests}
                  onChange={(e) => setGuests(Number(e.target.value))}
                  className="rounded-lg border border-light-outline-variant bg-light-surface px-2.5 py-1 text-xs font-semibold"
                >
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>
                      {n} {n === 1 ? 'Guest' : 'Guests'}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-col gap-2.5 text-sm border-b border-light-outline-variant pb-4">
              <div className="flex justify-between">
                <span>
                  {activeRoom.name} · {nights} × ₹{activeRoom.rate}
                </span>
                <span className="font-mono">₹{roomSubtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>
                  Meals ({selectedMeals.length} selected · {guests} guests)
                </span>
                <span className="font-mono">₹{mealSubtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-xs text-light-on-surface-variant">
                <span>
                  Dynamic GST ({roomGstPct}% Room + {foodGstPct}% Dining)
                </span>
                <span className="font-mono">₹{totalGst.toFixed(2)}</span>
              </div>
            </div>

            <div className="flex items-baseline justify-between">
              <span className="font-headline text-lg font-semibold">Total Payable</span>
              <span className="font-mono text-xl font-semibold text-light-primary">
                ₹{grandTotal.toFixed(2)}
              </span>
            </div>

            <button
              type="button"
              disabled={proceeding || !activeRoom.isAvailable}
              onClick={handleProceedToBook}
              className="w-full py-3.5 px-6 rounded-full bg-light-primary text-light-on-primary text-sm font-semibold hover:bg-deep-forest/90 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {!activeRoom.isAvailable
                ? 'Sold Out for Selected Dates'
                : proceeding
                  ? 'Opening Checkout…'
                  : 'Proceed to Book Room'}
            </button>
          </article>
        </aside>
      </main>
    </div>
  );
}
