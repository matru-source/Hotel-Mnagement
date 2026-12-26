'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { PERMISSION_CODES, SYSTEM_ROLE_CODES } from '@hrms/shared';
import {
  AlertTriangle,
  CalendarSearch,
  Camera,
  CheckCircle2,
  Loader2,
  LogIn,
  LogOut,
  Plus,
  Printer,
  Receipt,
  ShieldCheck,
  Smartphone,
  Upload,
  XCircle,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useAuth } from '@/contexts/auth-context';
import { ApiError, apiFetch } from '@/lib/api-client';
import { compressImageToDataUrl, runIdOcrAndMatch } from '@/lib/id-ocr';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';
import { HotelLoader } from '@/components/hotel-loader';

type BookingStatus =
  | 'RESERVED'
  | 'CHECKED_IN'
  | 'CHECKED_OUT'
  | 'CANCELLED'
  | 'NO_SHOW'
  | 'PENDING_PAYMENT';

interface AvailableRoomItem {
  id: string;
  roomNumber: string;
  floor: string | null;
  cleaningStatus: string;
  roomType: {
    id: string;
    code: string;
    name: string;
    baseRate: string;
    maxOccupancy: number;
  };
}

interface AvailabilityResponse {
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  currency: string;
  availableRooms: AvailableRoomItem[];
}

interface GuestOption {
  id: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
}

interface BookingItem {
  id: string;
  bookingNumber: string;
  specialRequests?: string | null;
  checkedInAt?: string | null;
  checkedOutAt?: string | null;
  bookingSource?: 'STAFF' | 'ONLINE_WEB';
  status: BookingStatus;
  paymentExpiresAt?: string | null;
  onlinePaymentSummary?: {
    groupReference: string;
    roomCount: number;
    groupTotalAmount: string;
    currency: string;
    latestStatus: string | null;
    verifiedPaidAmount: string;
    refundedAmount: string;
  } | null;
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  nightDates: string[];
  nightlyRate: string;
  adults: number;
  children: number;
  guest: {
    id: string;
    firstName: string;
    lastName: string;
  };
  room: {
    id: string;
    roomNumber: string;
    cleaningStatus: string;
  };
  roomType: {
    code: string;
    name: string;
  };
  folio: {
    id: string;
    folioNumber: string;
    status: string;
    currency: string;
    balanceSnapshot: string;
  } | null;
  folioLedger?: {
    totalCharges: string;
    totalPayments: string;
    totalRefunds: string;
    netPayments: string;
    balanceDue: string;
  } | null;
}

interface OnlinePaymentListItem {
  id: string;
  provider: string;
  method: string;
  amount: string;
  currency: string;
  capturedAmount: string | null;
  capturedCurrency: string | null;
  refundedAmount: string;
  remainingRefundableAmount: string;
  status: string;
  createdAt: string;
  bookingGroup: {
    id: string;
    groupReference: string;
    roomCount: number;
    totalAmount: string;
    currency: string;
    guest: {
      id: string;
      firstName: string;
      lastName: string;
      email: string | null;
    };
  };
  refunds: Array<{
    id: string;
    amount: string;
    currency: string;
    status: string;
    reason: string;
  }>;
}

function receptionStatusBadge(status: BookingStatus): string {
  switch (status) {
    case 'RESERVED':
      return 'bg-emerald-100 text-emerald-900';
    case 'PENDING_PAYMENT':
      return 'bg-amber-100 text-amber-900';
    case 'CHECKED_IN':
      return 'bg-blue-100 text-blue-900';
    case 'CHECKED_OUT':
      return 'bg-slate-200 text-slate-800';
    case 'CANCELLED':
    case 'NO_SHOW':
      return 'bg-red-100 text-red-800';
    default:
      return 'bg-slate-100 text-slate-800';
  }
}

function onlinePaymentSummaryStyle(status: string | null): string {
  switch (status) {
    case 'VERIFIED':
      return 'border-emerald-200 bg-emerald-50 text-emerald-900';
    case 'REFUND_REQUIRED':
      return 'border-red-200 bg-red-50 text-red-900';
    case 'REFUNDED':
      return 'border-slate-200 bg-slate-100 text-slate-800';
    case 'FAILED':
    case 'EXPIRED':
      return 'border-rose-200 bg-rose-50 text-rose-800';
    default:
      return 'border-amber-200 bg-amber-50 text-amber-900';
  }
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export default function BookingsPage() {
  const { user, selectedPropertyId, hasPermission } = useAuth();
  const canManageBookings = hasPermission(PERMISSION_CODES.ROOM_BOOKING_MANAGE);
  const canManageFolios = hasPermission(PERMISSION_CODES.FOLIO_MANAGE);
  const canManagePayments = hasPermission(PERMISSION_CODES.PAYMENT_MANAGE);
  const isMasterManager = Boolean(user?.roles.includes(SYSTEM_ROLE_CODES.MASTER_MANAGER));

  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [onlinePayments, setOnlinePayments] = useState<OnlinePaymentListItem[]>([]);
  const [showOnlinePayments, setShowOnlinePayments] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Availability & New Reservation state
  const [showCreate, setShowCreate] = useState(false);
  const [checkInDate, setCheckInDate] = useState(todayIso());
  const [checkOutDate, setCheckOutDate] = useState(addDaysIso(todayIso(), 2));
  const [availability, setAvailability] = useState<AvailabilityResponse | null>(null);
  const [guests, setGuests] = useState<GuestOption[]>([]);
  const [selectedGuestId, setSelectedGuestId] = useState('');
  const [selectedRoomId, setSelectedRoomId] = useState('');
  const [adults, setAdults] = useState('1');
  const [children, setChildren] = useState('0');
  const [specialRequests, setSpecialRequests] = useState('');
  const [guestMode, setGuestMode] = useState<'existing' | 'new'>('existing');
  const [newGuestFirstName, setNewGuestFirstName] = useState('');
  const [newGuestLastName, setNewGuestLastName] = useState('');
  const [newGuestEmail, setNewGuestEmail] = useState('');
  const [newGuestPhone, setNewGuestPhone] = useState('');
  const [walkInPaymentMethod, setWalkInPaymentMethod] = useState<'PAY_AT_CHECKOUT' | 'CASH' | 'UPI' | 'CARD'>('PAY_AT_CHECKOUT');
  const [mealOptions, setMealOptions] = useState<
    Array<{ id: string; period: string; name: string; pricePerPersonDay: string | number; servingWindow?: string | null; isActive: boolean }>
  >([]);
  const [selectedMeals, setSelectedMeals] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Check-Out Modal state
  const [checkoutTarget, setCheckoutTarget] = useState<BookingItem | null>(null);
  const [overrideBalance, setOverrideBalance] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');

  // Check-In ID Verification Modal state
  const [checkInTarget, setCheckInTarget] = useState<BookingItem | null>(null);
  const [checkInIdType, setCheckInIdType] = useState<'AADHAAR' | 'PAN'>('AADHAAR');
  const [checkInIdNumber, setCheckInIdNumber] = useState('');
  const [checkInImageDataUrl, setCheckInImageDataUrl] = useState<string | null>(null);
  const [checkInOcrLoading, setCheckInOcrLoading] = useState(false);
  const [checkInOcrText, setCheckInOcrText] = useState('');
  const [checkInNameMatched, setCheckInNameMatched] = useState<boolean | null>(null);
  const [checkInManualApproved, setCheckInManualApproved] = useState(false);
  const [checkInQrDataUrl, setCheckInQrDataUrl] = useState<string>('');
  const [checkInMobileSynced, setCheckInMobileSynced] = useState(false);
  const localDesktopUploadRef = useRef(false);
  const lastSyncedScanAtRef = useRef<string | null>(null);

  // Post-Night Charge Modal state
  const [postNightTarget, setPostNightTarget] = useState<BookingItem | null>(null);
  const [selectedStayDate, setSelectedStayDate] = useState('');

  const loadBookings = useCallback(async (silent = false) => {
    if (!selectedPropertyId || !canManageBookings) {
      if (!silent) setLoading(false);
      return;
    }
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const qs = new URLSearchParams();
      if (statusFilter) qs.set('status', statusFilter);
      if (search.trim()) qs.set('search', search.trim());
      const query = qs.toString() ? `?${qs.toString()}` : '';
      const list = await apiFetch<BookingItem[]>(
        `/properties/${selectedPropertyId}/bookings${query}`,
      );
      setBookings(list);
      if (canManagePayments) {
        const payments = await apiFetch<OnlinePaymentListItem[]>(
          `/properties/${selectedPropertyId}/online-payments`,
        ).catch(() => []);
        setOnlinePayments(payments);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load bookings');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [selectedPropertyId, canManageBookings, canManagePayments, statusFilter, search]);

  useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  useAutoRefresh(() => loadBookings(true), 15000, Boolean(selectedPropertyId && canManageBookings));

  const handleSearchAvailability = async () => {
    if (!selectedPropertyId) return;
    setError(null);
    try {
      const qs = new URLSearchParams({ checkInDate, checkOutDate });
      const [avail, guestList, menuRes] = await Promise.all([
        apiFetch<AvailabilityResponse>(
          `/properties/${selectedPropertyId}/rooms/availability?${qs.toString()}`,
        ),
        hasPermission(PERMISSION_CODES.GUEST_MANAGE)
          ? apiFetch<{ items: GuestOption[] }>('/guests?limit=100')
          : Promise.resolve({ items: [] }),
        apiFetch<{
          meals?: Array<{
            id: string;
            period: string;
            name: string;
            pricePerPersonDay: string | number;
            servingWindow?: string | null;
            isActive: boolean;
          }>;
        }>(`/properties/${selectedPropertyId}/restaurant/menu`).catch(() => ({ meals: [] })),
      ]);
      const MEAL_ORDER: Record<string, number> = {
        BREAKFAST: 1,
        BRUNCH: 2,
        LUNCH: 3,
        SNACKS: 4,
        DINNER: 5,
      };
      setMealOptions(
        [...(menuRes.meals || [])]
          .filter((m) => m.isActive !== false)
          .sort((a, b) => (MEAL_ORDER[a.period] ?? 99) - (MEAL_ORDER[b.period] ?? 99)),
      );
      setAvailability(avail);
      setGuests(guestList.items);
      if (avail.availableRooms.length > 0) {
        setSelectedRoomId(avail.availableRooms[0].id);
      } else {
        setSelectedRoomId('');
      }
      if (guestList.items.length > 0 && !selectedGuestId) {
        setSelectedGuestId(guestList.items[0].id);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to check room availability');
    }
  };

  const handleCreateBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPropertyId) return;
    setSubmitting(true);
    setError(null);
    try {
      let guestIdToUse = selectedGuestId;
      if (guestMode === 'new') {
        const fn = newGuestFirstName.trim();
        const ln = newGuestLastName.trim();
        const em = newGuestEmail.trim();
        const ph = newGuestPhone.replace(/\D/g, '');
        if (fn.length < 2) {
          throw new Error('Please enter a valid first name (at least 2 characters).');
        }
        if (!ln) {
          throw new Error('Please enter a valid last name.');
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) {
          throw new Error('Please enter a valid email address (e.g. name@example.com).');
        }
        if (!/^[0-9]{10}$/.test(ph)) {
          throw new Error('Please enter a valid 10-digit phone number (numbers only).');
        }
        const createdGuest = await apiFetch<{ id: string }>('/guests', {
          method: 'POST',
          body: JSON.stringify({
            firstName: fn,
            lastName: ln,
            email: em,
            phone: ph,
          }),
        });
        guestIdToUse = createdGuest.id;
      }

      const nightsCount = availability?.nights || 1;
      const totalGuestsCount = Math.max(1, Number(adults) + Number(children));
      const pickedMeals = mealOptions.filter((m) => selectedMeals.includes(m.period));
      const mealSubtotal =
        pickedMeals.reduce((sum, m) => sum + Number(m.pricePerPersonDay), 0) *
        totalGuestsCount *
        nightsCount;
      const mealNote =
        pickedMeals.length > 0
          ? `Advance Meals: ${pickedMeals.map((m) => m.name).join(', ')} (${totalGuestsCount} guests × ${nightsCount} nights = ${mealSubtotal.toFixed(2)})`
          : '';
      const walkInTag =
        guestMode === 'new'
          ? walkInPaymentMethod === 'PAY_AT_CHECKOUT'
            ? '[Walk-In]'
            : `[Walk-In · Payment: ${walkInPaymentMethod}]`
          : '';
      const combinedRequests = [walkInTag, specialRequests.trim(), mealNote].filter(Boolean).join(' | ');

      await apiFetch(`/properties/${selectedPropertyId}/bookings`, {
        method: 'POST',
        body: JSON.stringify({
          guestId: guestIdToUse,
          roomId: selectedRoomId,
          checkInDate,
          checkOutDate,
          adults: Number(adults),
          children: Number(children),
          specialRequests: combinedRequests || undefined,
        }),
      });
      setShowCreate(false);
      setAvailability(null);
      setSpecialRequests('');
      setSelectedMeals([]);
      setNewGuestFirstName('');
      setNewGuestLastName('');
      setNewGuestEmail('');
      setNewGuestPhone('');
      await loadBookings();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Failed to create reservation',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const openCheckInModal = async (booking: BookingItem) => {
    setError(null);
    setCheckInTarget(booking);
    setCheckInIdType('AADHAAR');
    setCheckInIdNumber('');
    setCheckInImageDataUrl(null);
    setCheckInOcrText('');
    setCheckInNameMatched(null);
    setCheckInManualApproved(false);
    setCheckInMobileSynced(false);
    localDesktopUploadRef.current = false;
    lastSyncedScanAtRef.current = null;

    if (typeof window !== 'undefined') {
      const scanUrl = `${window.location.origin}/dashboard/reception/scan-id?bookingId=${booking.id}`;
      try {
        const qr = await QRCode.toDataURL(scanUrl, { width: 180, margin: 1 });
        setCheckInQrDataUrl(qr);
      } catch {
        setCheckInQrDataUrl('');
      }
    }

    if (selectedPropertyId) {
      try {
        const existing = await apiFetch<{
          scan: {
            idType?: 'AADHAAR' | 'PAN';
            idNumber?: string | null;
            nameMatchStatus?: 'MATCHED' | 'MISMATCH' | 'MANUAL_OVERRIDE';
            manualApproved?: boolean;
            ocrText?: string | null;
            imageDataUrl?: string;
            scannedAt?: string;
          } | null;
        }>(`/properties/${selectedPropertyId}/bookings/${booking.id}/id-scan`);
        if (existing?.scan?.imageDataUrl) {
          lastSyncedScanAtRef.current = existing.scan.scannedAt ?? existing.scan.imageDataUrl;
          setCheckInIdType(existing.scan.idType === 'PAN' ? 'PAN' : 'AADHAAR');
          setCheckInIdNumber(existing.scan.idNumber ?? '');
          setCheckInImageDataUrl(existing.scan.imageDataUrl);
          setCheckInOcrText(existing.scan.ocrText ?? '');
          setCheckInNameMatched(existing.scan.nameMatchStatus === 'MATCHED');
          setCheckInManualApproved(Boolean(existing.scan.manualApproved));
          setCheckInMobileSynced(true);
        }
      } catch {
        // Ignore if no prior scan exists
      }
    }
  };

  useEffect(() => {
    if (!checkInTarget || !selectedPropertyId) return;
    const interval = setInterval(async () => {
      if (localDesktopUploadRef.current) return;
      try {
        const res = await apiFetch<{
          scan: {
            idType?: 'AADHAAR' | 'PAN';
            idNumber?: string | null;
            nameMatchStatus?: 'MATCHED' | 'MISMATCH' | 'MANUAL_OVERRIDE';
            manualApproved?: boolean;
            ocrText?: string | null;
            imageDataUrl?: string;
            scannedAt?: string;
          } | null;
        }>(`/properties/${selectedPropertyId}/bookings/${checkInTarget.id}/id-scan`);
        const scanKey = res?.scan?.scannedAt ?? res?.scan?.imageDataUrl ?? null;
        if (res?.scan?.imageDataUrl && scanKey && scanKey !== lastSyncedScanAtRef.current) {
          lastSyncedScanAtRef.current = scanKey;
          setCheckInIdType(res.scan.idType === 'PAN' ? 'PAN' : 'AADHAAR');
          setCheckInIdNumber(res.scan.idNumber ?? '');
          setCheckInImageDataUrl(res.scan.imageDataUrl);
          setCheckInOcrText(res.scan.ocrText ?? '');
          setCheckInNameMatched(res.scan.nameMatchStatus === 'MATCHED');
          setCheckInManualApproved(Boolean(res.scan.manualApproved));
          setCheckInMobileSynced(true);
        }
      } catch {
        // Silent background poll
      }
    }, 3000);
    return () => clearInterval(interval);
  }, [checkInTarget, selectedPropertyId]);

  const handleCheckInFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !checkInTarget) return;
    setError(null);
    localDesktopUploadRef.current = true;
    setCheckInMobileSynced(false);
    setCheckInManualApproved(false);
    setCheckInNameMatched(null);
    setCheckInOcrLoading(true);
    try {
      const guestFullName = `${checkInTarget.guest.firstName} ${checkInTarget.guest.lastName}`.trim();
      const compressed = await compressImageToDataUrl(file);
      setCheckInImageDataUrl(compressed);
      const res = await runIdOcrAndMatch(compressed, guestFullName, checkInIdType);
      setCheckInOcrText(res.ocrText);
      setCheckInNameMatched(res.matched);
      if (res.detectedIdNumber) {
        setCheckInIdNumber(res.detectedIdNumber);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to scan ID document');
    } finally {
      setCheckInOcrLoading(false);
      e.target.value = '';
    }
  };

  const handleConfirmCheckInWithId = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPropertyId || !checkInTarget || !checkInImageDataUrl) return;
    if (!checkInNameMatched && !checkInManualApproved) return;
    setSubmitting(true);
    setError(null);
    try {
      const nameMatchStatus = checkInNameMatched ? 'MATCHED' : 'MANUAL_OVERRIDE';
      await apiFetch(`/properties/${selectedPropertyId}/bookings/${checkInTarget.id}/id-scan`, {
        method: 'POST',
        body: JSON.stringify({
          idType: checkInIdType,
          idNumber: checkInIdNumber.trim() || undefined,
          nameMatchStatus,
          manualApproved: !checkInNameMatched ? checkInManualApproved : false,
          ocrText: checkInOcrText,
          imageDataUrl: checkInImageDataUrl,
        }),
      });
      await apiFetch(`/properties/${selectedPropertyId}/bookings/${checkInTarget.id}/check-in`, {
        method: 'POST',
        body: JSON.stringify({
          idType: checkInIdType,
          idNumber: checkInIdNumber.trim() || undefined,
          nameMatchStatus,
          manualApproved: !checkInNameMatched ? checkInManualApproved : false,
        }),
      });
      setCheckInTarget(null);
      await loadBookings();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Check-in failed');
    } finally {
      setSubmitting(false);
    }
  };

  const openCheckoutModal = async (bookingId: string) => {
    if (!selectedPropertyId) return;
    setError(null);
    setOverrideBalance(false);
    setOverrideReason('');
    try {
      const detail = await apiFetch<BookingItem>(
        `/properties/${selectedPropertyId}/bookings/${bookingId}`,
      );
      setCheckoutTarget(detail);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load booking folio details');
    }
  };

  const handleConfirmCheckOut = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPropertyId || !checkoutTarget) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch(`/properties/${selectedPropertyId}/bookings/${checkoutTarget.id}/check-out`, {
        method: 'POST',
        body: JSON.stringify({
          ...(overrideBalance
            ? { overrideUnpaidBalance: true, overrideReason }
            : {}),
        }),
      });
      setCheckoutTarget(null);
      await loadBookings();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Check-out failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePostNightCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPropertyId || !postNightTarget || !selectedStayDate) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch(
        `/properties/${selectedPropertyId}/bookings/${postNightTarget.id}/post-night-charge`,
        {
          method: 'POST',
          body: JSON.stringify({ stayDate: selectedStayDate }),
        },
      );
      setPostNightTarget(null);
      await loadBookings();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to post room night charge');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelBooking = async (bookingId: string) => {
    if (!selectedPropertyId) return;
    const reason = window.prompt('Enter reservation cancellation reason:');
    if (!reason || reason.trim().length < 3) return;
    setError(null);
    try {
      await apiFetch(`/properties/${selectedPropertyId}/bookings/${bookingId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      await loadBookings();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to cancel booking');
    }
  };

  const reservedGuestOptions = React.useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        firstName: string;
        lastName: string;
        phone: string | null;
        roomTypeCode: string;
        roomTypeName: string;
      }
    >();
    for (const b of bookings) {
      if (b.status === 'RESERVED' && !map.has(b.guest.id)) {
        const guestDetails = guests.find((x) => x.id === b.guest.id);
        map.set(b.guest.id, {
          id: b.guest.id,
          firstName: b.guest.firstName,
          lastName: b.guest.lastName,
          phone: guestDetails?.phone ?? null,
          roomTypeCode: b.roomType.code,
          roomTypeName: b.roomType.name,
        });
      }
    }
    return Array.from(map.values());
  }, [bookings, guests]);

  const selectedReservedGuest =
    guestMode === 'existing'
      ? reservedGuestOptions.find((g) => g.id === selectedGuestId) ?? reservedGuestOptions[0] ?? null
      : null;

  const displayedAvailableRooms = React.useMemo(() => {
    if (!availability) return [];
    if (guestMode === 'existing' && selectedReservedGuest) {
      return availability.availableRooms.filter(
        (r) => r.roomType.code === selectedReservedGuest.roomTypeCode,
      );
    }
    return availability.availableRooms;
  }, [availability, guestMode, selectedReservedGuest]);

  useEffect(() => {
    if (guestMode === 'existing' && reservedGuestOptions.length > 0) {
      if (!reservedGuestOptions.some((g) => g.id === selectedGuestId)) {
        setSelectedGuestId(reservedGuestOptions[0].id);
      }
    }
  }, [guestMode, reservedGuestOptions, selectedGuestId]);

  useEffect(() => {
    if (displayedAvailableRooms.length > 0) {
      if (!displayedAvailableRooms.some((r) => r.id === selectedRoomId)) {
        setSelectedRoomId(displayedAvailableRooms[0].id);
      }
    } else if (selectedRoomId) {
      setSelectedRoomId('');
    }
  }, [displayedAvailableRooms, selectedRoomId]);

  useEffect(() => {
    if (showCreate && selectedPropertyId && checkInDate && checkOutDate && checkOutDate > checkInDate) {
      void handleSearchAvailability();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCreate, checkInDate, checkOutDate]);

  if (!canManageBookings) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        You do not hold `ROOM_BOOKING_MANAGE` permission to manage reservations and stays.
      </div>
    );
  }

  if (!selectedPropertyId) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-600">
        Select an active property in the header to manage bookings and stays.
      </div>
    );
  }

  const balanceDueNum = checkoutTarget?.folioLedger
    ? Number(checkoutTarget.folioLedger.balanceDue)
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Bookings &amp; Stays</h1>
          <p className="mt-1 text-sm text-slate-600">
            Room availability, reservations, concurrent-safe check-in (Night 1 folio auto-post),
            and check-out.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canManagePayments && (
            <button
              type="button"
              onClick={() => setShowOnlinePayments((prev) => !prev)}
              className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Receipt className="h-4 w-4 text-brand-700" />
              {showOnlinePayments
                ? 'Hide Online Payments'
                : `Online Payments (${onlinePayments.length})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setShowCreate((prev) => !prev);
              if (!showCreate) void handleSearchAvailability();
            }}
            className="inline-flex items-center gap-2 rounded-md bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800"
          >
            <Plus className="h-4 w-4" />
            New Reservation
          </button>
        </div>
      </div>

      {showOnlinePayments && canManagePayments && (
        <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Online Booking Payments &amp; Refunds (Separate from Room Folios)
              </h2>
              <p className="text-xs text-slate-500">
                Verified online gateway payments are recorded on BookingGroups separately from
                Reception folio payments until Stage 7 reconciliation.
              </p>
            </div>
          </div>

          {onlinePayments.length === 0 ? (
            <p className="text-xs text-slate-500">No online gateway payment attempts recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Group Ref</th>
                    <th className="px-3 py-2">Guest</th>
                    <th className="px-3 py-2">Provider / Method</th>
                    <th className="px-3 py-2">Captured / Refundable</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Refund Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {onlinePayments.map((op) => (
                    <tr key={op.id}>
                      <td className="px-3 py-2 font-mono font-semibold">
                        {op.bookingGroup.groupReference}
                      </td>
                      <td className="px-3 py-2">
                        {op.bookingGroup.guest.firstName} {op.bookingGroup.guest.lastName}
                      </td>
                      <td className="px-3 py-2">
                        {op.provider} · {op.method}
                      </td>
                      <td className="px-3 py-2 font-mono">
                        {op.capturedAmount ? `${op.capturedAmount} ${op.capturedCurrency || op.currency}` : `0.00 ${op.currency}`}
                        {' / Rem: '}
                        {op.remainingRefundableAmount}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`inline-flex rounded border px-2 py-0.5 font-semibold ${onlinePaymentSummaryStyle(op.status)}`}
                        >
                          {op.status}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {op.status === 'REFUND_REQUIRED' ? (
                          <button
                            type="button"
                            onClick={async () => {
                              const reason = window.prompt('Enter refund reason (min 5 chars):');
                              if (!reason || reason.trim().length < 5) return;
                              setError(null);
                              try {
                                const idem = `ui-rfd-${Date.now()}`;
                                await apiFetch(
                                  `/properties/${selectedPropertyId}/online-payments/${op.id}/refund`,
                                  {
                                    method: 'POST',
                                    body: JSON.stringify({
                                      idempotencyKey: idem,
                                      reason: reason.trim(),
                                    }),
                                  },
                                );
                                await loadBookings();
                              } catch (err) {
                                setError(
                                  err instanceof ApiError
                                    ? err.message
                                    : 'Refund request failed',
                                );
                              }
                            }}
                            className="rounded bg-red-600 px-2.5 py-1 text-white font-semibold hover:bg-red-700"
                          >
                            Initiate Refund
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {showCreate && (
        <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-slate-900">
            Check Availability &amp; Create Reservation
          </h2>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Check-In Date</label>
              <input
                type="date"
                value={checkInDate}
                onChange={(e) => setCheckInDate(e.target.value)}
                className="mt-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Check-Out Date</label>
              <input
                type="date"
                value={checkOutDate}
                onChange={(e) => setCheckOutDate(e.target.value)}
                className="mt-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={handleSearchAvailability}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              <CalendarSearch className="h-4 w-4" />
              Check Availability
            </button>
          </div>

          {!availability ? (
            <div className="border-t border-slate-100 pt-4">
              <HotelLoader label="Checking room availability..." />
            </div>
          ) : (
            <form onSubmit={handleCreateBooking} className="space-y-4 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-slate-600">
                  Stay duration: <span className="font-semibold">{availability.nights} night(s)</span>{' '}
                  · {availability.availableRooms.length} room(s) available
                </div>
                <div className="inline-flex rounded-full bg-slate-100 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setGuestMode('existing')}
                    className={`rounded-full px-3 py-1 font-semibold transition-colors ${
                      guestMode === 'existing'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Existing Guest
                  </button>
                  <button
                    type="button"
                    onClick={() => setGuestMode('new')}
                    className={`rounded-full px-3 py-1 font-semibold transition-colors ${
                      guestMode === 'new'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    + New Walk-In Guest
                  </button>
                </div>
              </div>

              {guestMode === 'new' && (
                <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      First Name *
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      placeholder="First name"
                      value={newGuestFirstName}
                      onChange={(e) => setNewGuestFirstName(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Last Name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Last name"
                      value={newGuestLastName}
                      onChange={(e) => setNewGuestLastName(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Email Address *
                    </label>
                    <input
                      type="email"
                      required
                      placeholder="name@example.com"
                      value={newGuestEmail}
                      onChange={(e) => setNewGuestEmail(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Phone Number * (10 digits)
                    </label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      required
                      minLength={10}
                      maxLength={10}
                      pattern="[0-9]{10}"
                      placeholder="9876543210"
                      value={newGuestPhone}
                      onChange={(e) =>
                        setNewGuestPhone(e.target.value.replace(/\D/g, '').slice(0, 10))
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-mono"
                    />
                  </div>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {guestMode === 'existing' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Reserved Guest (Not Checked In)
                    </label>
                    <select
                      required
                      value={selectedGuestId}
                      onChange={(e) => setSelectedGuestId(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      {reservedGuestOptions.length === 0 ? (
                        <option value="">No pending reserved guests</option>
                      ) : (
                        reservedGuestOptions.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.firstName} {g.lastName} {g.phone ? `(${g.phone})` : ''} · {g.roomTypeName}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                )}
                <div className={guestMode === 'new' ? 'sm:col-span-2' : ''}>
                  <label className="block text-xs font-semibold text-slate-700">
                    Room {selectedReservedGuest ? `(${selectedReservedGuest.roomTypeName} Only)` : ''}
                  </label>
                  <select
                    required
                    value={selectedRoomId}
                    onChange={(e) => setSelectedRoomId(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {displayedAvailableRooms.length === 0 ? (
                      <option value="">No available rooms</option>
                    ) : (
                      displayedAvailableRooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          Room {r.roomNumber} · {r.roomType.name} (₹{r.roomType.baseRate}/night) — {r.cleaningStatus}
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Adults</label>
                  <input
                    type="number"
                    min="1"
                    max="20"
                    value={adults}
                    onChange={(e) => setAdults(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Children</label>
                  <input
                    type="number"
                    min="0"
                    max="20"
                    value={children}
                    onChange={(e) => setChildren(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                {guestMode === 'new' && (
                  <div className="sm:col-span-2 lg:col-span-4">
                    <label className="block text-xs font-semibold text-slate-700">
                      Walk-In Payment Option
                    </label>
                    <select
                      value={walkInPaymentMethod}
                      onChange={(e) =>
                        setWalkInPaymentMethod(
                          e.target.value as 'PAY_AT_CHECKOUT' | 'CASH' | 'UPI' | 'CARD',
                        )
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="PAY_AT_CHECKOUT">Pay at Checkout (Room Folio)</option>
                      <option value="CASH">Cash (Collect at Desk / Folio)</option>
                      <option value="UPI">UPI (Collect at Desk / Folio)</option>
                      <option value="CARD">Card (Collect at Desk / Folio)</option>
                    </select>
                  </div>
                )}
                <div className="sm:col-span-2 lg:col-span-4">
                  <label className="block text-xs font-semibold text-slate-700">
                    Special Requests
                  </label>
                  <input
                    type="text"
                    value={specialRequests}
                    onChange={(e) => setSpecialRequests(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Advance Meal Add-ons */}
              {mealOptions.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800">
                      Advance Meal Add-ons (Per Guest / Day)
                    </span>
                    <span className="font-mono text-xs font-semibold text-emerald-800">
                      {selectedMeals.length > 0
                        ? `Meals Total: ₹${(
                            mealOptions
                              .filter((m) => selectedMeals.includes(m.period))
                              .reduce((s, m) => s + Number(m.pricePerPersonDay), 0) *
                            Math.max(1, Number(adults) + Number(children)) *
                            (availability.nights || 1)
                          ).toFixed(2)}`
                        : 'Optional — auto-posted to folio on Check-In'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                    {mealOptions.map((meal) => {
                      const active = selectedMeals.includes(meal.period);
                      return (
                        <button
                          key={meal.id}
                          type="button"
                          onClick={() =>
                            setSelectedMeals((prev) =>
                              prev.includes(meal.period)
                                ? prev.filter((p) => p !== meal.period)
                                : [...prev, meal.period],
                            )
                          }
                          className={`rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                            active
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 bg-white text-slate-800 hover:border-slate-400'
                          }`}
                        >
                          <div className="font-semibold">{meal.name}</div>
                          <div className="font-mono text-[11px] opacity-80">
                            +₹{Number(meal.pricePerPersonDay).toFixed(0)}/day
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {(() => {
                const chosenRoom = displayedAvailableRooms.find((r) => r.id === selectedRoomId);
                const nightsCount = Math.max(1, availability.nights || 1);
                const roomRate = Number(chosenRoom?.roomType.baseRate || 0);
                const roomTotal = roomRate * nightsCount;
                const totalGuestsCount = Math.max(1, Number(adults || 1) + Number(children || 0));
                const mealsTotal = mealOptions
                  .filter((m) => selectedMeals.includes(m.period))
                  .reduce(
                    (s, m) => s + Number(m.pricePerPersonDay) * totalGuestsCount * nightsCount,
                    0,
                  );
                return (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2">
                    <div className="text-slate-700">
                      <span className="font-semibold">Reservation Summary:</span>{' '}
                      {nightsCount} night(s) ({checkInDate} → {checkOutDate}) ·{' '}
                      {adults} Adult(s){Number(children) > 0 ? `, ${children} Child(ren)` : ''}
                      {chosenRoom ? ` · Room ${chosenRoom.roomNumber}` : ''}
                    </div>
                    <div className="font-mono font-bold text-slate-900">
                      Room ₹{roomTotal.toFixed(2)}
                      {mealsTotal > 0 ? ` + Meals ₹${mealsTotal.toFixed(2)}` : ''} = Total ₹
                      {(roomTotal + mealsTotal).toFixed(2)}
                    </div>
                  </div>
                );
              })()}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    submitting ||
                    !selectedRoomId ||
                    (guestMode === 'existing' && !selectedGuestId)
                  }
                  className="rounded-md bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  {submitting ? 'Booking...' : 'Confirm Reservation'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Booking Statuses</option>
          <option value="PENDING_PAYMENT">Pending Payment</option>
          <option value="RESERVED">Reserved</option>
          <option value="CHECKED_IN">Checked In</option>
          <option value="CHECKED_OUT">Checked Out</option>
          <option value="CANCELLED">Cancelled</option>
          <option value="NO_SHOW">No Show</option>
        </select>
        <input
          type="text"
          placeholder="Search booking #, room #, or guest..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-w-[220px] rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
        />
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">Booking</th>
              <th className="px-4 py-3">Guest</th>
              <th className="px-4 py-3">Room</th>
              <th className="px-4 py-3">Dates &amp; Nights</th>
              <th className="px-4 py-3">Status &amp; Folio</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                  <HotelLoader label="Loading bookings..." />
                </td>
              </tr>
            ) : bookings.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                  No bookings found.
                </td>
              </tr>
            ) : (
              bookings.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-mono text-xs font-semibold text-slate-900">
                      {b.bookingNumber}
                    </div>
                    <div className="text-xs text-slate-500">{b.nightlyRate} / night</div>
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-900">
                    {b.guest.firstName} {b.guest.lastName}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    <div className="font-semibold">Room {b.room.roomNumber}</div>
                    <div className="text-slate-500">
                      {b.roomType.code} · {b.room.cleaningStatus}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    <div>
                      {b.checkInDate} &rarr; {b.checkOutDate}
                    </div>
                    <div className="text-slate-500">{b.nights} night(s)</div>
                    {b.checkedInAt && (
                      <div className="mt-1 text-[11px] font-medium text-emerald-700">
                        In: {new Date(b.checkedInAt).toLocaleString()}
                      </div>
                    )}
                    {b.checkedOutAt && (
                      <div className="text-[11px] font-medium text-slate-600">
                        Out: {new Date(b.checkedOutAt).toLocaleString()}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 font-semibold ${receptionStatusBadge(b.status)}`}
                      >
                        {b.status}
                      </span>
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          b.bookingSource === 'ONLINE_WEB'
                            ? 'bg-blue-50 text-blue-700 border border-blue-200'
                            : b.specialRequests?.includes('[Walk-In]')
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-slate-100 text-slate-700 border border-slate-200'
                        }`}
                      >
                        {b.bookingSource === 'ONLINE_WEB'
                          ? 'Online Booking'
                          : b.specialRequests?.includes('[Walk-In]')
                            ? 'Walk-In Guest'
                            : 'Reception Reservation'}
                      </span>
                    </div>
                    {b.status === 'PENDING_PAYMENT' && b.paymentExpiresAt && (
                      <div className="mt-1 text-[11px] font-medium text-amber-800">
                        Hold until {new Date(b.paymentExpiresAt).toLocaleTimeString()}
                      </div>
                    )}
                    {b.bookingSource === 'ONLINE_WEB' && b.onlinePaymentSummary && (
                      <div
                        className={`mt-1.5 rounded border px-2 py-1 text-[11px] ${onlinePaymentSummaryStyle(b.onlinePaymentSummary.latestStatus)}`}
                      >
                        <div>
                          Online ({b.onlinePaymentSummary.groupReference}):{' '}
                          <strong>{b.onlinePaymentSummary.latestStatus || 'UNPAID'}</strong> ·
                          Verified Paid: {b.onlinePaymentSummary.verifiedPaidAmount}{' '}
                          {b.onlinePaymentSummary.currency}
                          {Number(b.onlinePaymentSummary.refundedAmount) > 0
                            ? ` · Refunded: ${b.onlinePaymentSummary.refundedAmount}`
                            : ''}
                        </div>
                        <div className="text-[10px] opacity-80">
                          Online ledger — separate from Room Folio
                        </div>
                      </div>
                    )}
                    {b.folio && (
                      <div className="mt-1 text-slate-600">
                        {canManageFolios ? (
                          <Link
                            href={`/dashboard/reception/folios/${b.folio.id}`}
                            className="font-semibold text-brand-700 hover:underline"
                          >
                            {b.folio.folioNumber}
                          </Link>
                        ) : (
                          <span>{b.folio.folioNumber}</span>
                        )}{' '}
                        · Bal: {b.folio.balanceSnapshot} {b.folio.currency}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right space-x-1.5">
                    <Link
                      href={`/print/registration/${b.id}?propertyId=${selectedPropertyId}`}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Reg Card
                    </Link>
                    {b.status === 'RESERVED' && (
                      <>
                        <button
                          type="button"
                          onClick={() => openCheckInModal(b)}
                          className="inline-flex items-center gap-1 rounded bg-brand-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-brand-800"
                        >
                          <LogIn className="h-3.5 w-3.5" />
                          Check In
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCancelBooking(b.id)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <XCircle className="h-3.5 w-3.5 text-red-600" />
                          Cancel
                        </button>
                      </>
                    )}
                    {b.status === 'CHECKED_IN' && (
                      <button
                        type="button"
                        onClick={() => openCheckoutModal(b.id)}
                        className="inline-flex items-center gap-1 rounded bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Check Out
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {checkInTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto">
          <form
            onSubmit={handleConfirmCheckInWithId}
            className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-4 my-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Guest ID Verification & Check-In — Room {checkInTarget.room.roomNumber}
                </h2>
                <p className="text-xs text-slate-500">
                  Booking {checkInTarget.bookingNumber} · Guest:{' '}
                  <strong className="text-slate-800">
                    {checkInTarget.guest.firstName} {checkInTarget.guest.lastName}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCheckInTarget(null)}
                className="rounded px-2 py-1 text-xs text-slate-500 hover:bg-slate-100"
              >
                Close
              </button>
            </div>

            <div className="grid gap-4 md:grid-cols-[1fr_185px]">
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    ID Document Type
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['AADHAAR', 'PAN'] as const).map((type) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => setCheckInIdType(type)}
                        className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                          checkInIdType === type
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {type === 'AADHAAR' ? 'Aadhaar Card' : 'PAN Card'}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Capture / Upload {checkInIdType === 'AADHAAR' ? 'Aadhaar' : 'PAN'}
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800">
                      <Camera className="h-3.5 w-3.5" />
                      <span>Camera</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={handleCheckInFileSelect}
                        className="hidden"
                      />
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                      <Upload className="h-3.5 w-3.5" />
                      <span>Upload Image</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleCheckInFileSelect}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    {checkInIdType} Number (Optional)
                  </label>
                  <input
                    type="text"
                    value={checkInIdNumber}
                    onChange={(e) => setCheckInIdNumber(e.target.value)}
                    placeholder={checkInIdType === 'AADHAAR' ? '1234 5678 9012' : 'ABCDE1234F'}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
                  />
                </div>
              </div>

              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-center">
                <div className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-slate-700">
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>Scan on Mobile</span>
                </div>
                {checkInQrDataUrl ? (
                  <img
                    src={checkInQrDataUrl}
                    alt="Mobile ID Scan QR"
                    className="h-28 w-28 rounded border border-slate-200 bg-white p-1"
                  />
                ) : (
                  <div className="flex h-28 w-28 items-center justify-center text-xs text-slate-400">
                    QR Ready
                  </div>
                )}
                <Link
                  href={`/dashboard/reception/scan-id?bookingId=${checkInTarget.id}`}
                  target="_blank"
                  className="mt-1.5 text-[11px] font-medium text-brand-700 underline"
                >
                  Open Mobile Scanner
                </Link>
                <p className="mt-0.5 text-[10px] text-slate-500">
                  Auto-syncs every 3s
                </p>
              </div>
            </div>

            {checkInImageDataUrl && (
              <div className="space-y-2.5 border-t border-slate-200 pt-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">Scanned Document Preview</span>
                  {checkInMobileSynced && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                      <CheckCircle2 className="h-3 w-3" /> Synced from Mobile
                    </span>
                  )}
                </div>
                <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                  <img
                    src={checkInImageDataUrl}
                    alt="Guest ID Preview"
                    className="max-h-44 w-full object-contain"
                  />
                </div>

                {checkInOcrLoading ? (
                  <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>
                      Running OCR & checking name against{' '}
                      <strong>
                        {checkInTarget.guest.firstName} {checkInTarget.guest.lastName}
                      </strong>
                      ...
                    </span>
                  </div>
                ) : checkInNameMatched === true ? (
                  <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <div>
                      <p className="font-semibold">Name Matched on Document</p>
                      <p className="text-[11px]">
                        Guest name verified on the {checkInIdType} scan. Ready for Check-In.
                      </p>
                    </div>
                  </div>
                ) : checkInNameMatched === false ? (
                  <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <div>
                        <p className="font-semibold">Name Mismatch / Unclear OCR Warning</p>
                        <p className="text-[11px]">
                          Document text did not clearly match{' '}
                          <strong>
                            {checkInTarget.guest.firstName} {checkInTarget.guest.lastName}
                          </strong>
                          . Please check the physical ID card before proceeding.
                        </p>
                      </div>
                    </div>
                    <label className="flex cursor-pointer items-start gap-2 rounded border border-amber-300 bg-white p-2 font-medium text-slate-900">
                      <input
                        type="checkbox"
                        checked={checkInManualApproved}
                        onChange={(e) => setCheckInManualApproved(e.target.checked)}
                        className="mt-0.5 h-4 w-4"
                      />
                      <span>
                        I have manually verified the physical {checkInIdType} card and give
                        permission to Check In this guest.
                      </span>
                    </label>
                  </div>
                ) : null}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCheckInTarget(null)}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  submitting ||
                  checkInOcrLoading ||
                  !checkInImageDataUrl ||
                  (!checkInNameMatched && !checkInManualApproved)
                }
                className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {submitting ? 'Checking In...' : 'Complete Check-In'}
              </button>
            </div>
          </form>
        </div>
      )}

      {checkoutTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleConfirmCheckOut}
            className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900">
              Check Out — {checkoutTarget.bookingNumber} (Room {checkoutTarget.room.roomNumber})
            </h3>
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span>Total Charges:</span>
                <span className="font-mono font-semibold">
                  {checkoutTarget.folioLedger?.totalCharges ?? '0.00'}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Net Payments:</span>
                <span className="font-mono font-semibold">
                  {checkoutTarget.folioLedger?.netPayments ?? '0.00'}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1 text-sm font-bold">
                <span>Balance Due:</span>
                <span className="font-mono">
                  {checkoutTarget.folioLedger?.balanceDue ?? '0.00'}{' '}
                  {checkoutTarget.folio?.currency}
                </span>
              </div>
            </div>

            {checkoutTarget.onlinePaymentSummary && (
              <div className="rounded border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">
                <strong>Online Payment Note ({checkoutTarget.onlinePaymentSummary.groupReference}):</strong>{' '}
                Status {checkoutTarget.onlinePaymentSummary.latestStatus || 'UNPAID'} · Verified
                online payment {checkoutTarget.onlinePaymentSummary.verifiedPaidAmount}{' '}
                {checkoutTarget.onlinePaymentSummary.currency} (recorded on online booking group —
                separate from Room Folio balance until Stage 7).
              </div>
            )}

            {balanceDueNum !== 0 && !isMasterManager && (
              <div className="rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                Reception requires a zero folio balance before checkout. Only an authorized
                MASTER_MANAGER can override an unpaid balance.
              </div>
            )}

            {balanceDueNum !== 0 && isMasterManager && (
              <div className="space-y-2 rounded border border-amber-200 bg-amber-50 p-3">
                <label className="flex items-center gap-2 text-xs font-semibold text-amber-900">
                  <input
                    type="checkbox"
                    checked={overrideBalance}
                    onChange={(e) => setOverrideBalance(e.target.checked)}
                  />
                  Master Manager Override (Close folio with outstanding balance)
                </label>
                {overrideBalance && (
                  <input
                    type="text"
                    required
                    minLength={5}
                    placeholder="Mandatory override reason (min 5 chars)..."
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    className="w-full rounded border border-amber-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                )}
              </div>
            )}

            {checkoutTarget.room.cleaningStatus !== 'INSPECTED' && (
              <div className="rounded-md border border-red-300 bg-red-50 p-3 text-xs text-red-800">
                <strong>Room Staff Verification Required:</strong> Room{' '}
                {checkoutTarget.room.roomNumber} is currently{' '}
                <span className="font-mono font-semibold">{checkoutTarget.room.cleaningStatus}</span>.
                Please ask Room Staff / Supervisor to mark it <strong>Verified &amp; Ready</strong>{' '}
                in Room Supervisor QA before completing Check Out.
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCheckoutTarget(null)}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  submitting ||
                  checkoutTarget.room.cleaningStatus !== 'INSPECTED' ||
                  (balanceDueNum !== 0 && (!isMasterManager || !overrideBalance))
                }
                className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {submitting ? 'Processing...' : 'Confirm Check Out'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
