'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { PERMISSION_CODES } from '@hrms/shared';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  FileCheck2,
  Loader2,
  LogIn,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { ApiError, apiFetch } from '@/lib/api-client';
import { compressImageToDataUrl, runIdOcrAndMatch } from '@/lib/id-ocr';
import { HotelLoader } from '@/components/hotel-loader';

interface ReservedBooking {
  id: string;
  bookingNumber: string;
  status: string;
  checkInDate: string;
  checkOutDate: string;
  guest: {
    id: string;
    firstName: string;
    lastName: string;
  };
  room: {
    roomNumber: string;
    cleaningStatus: string;
  };
  roomType: {
    code: string;
    name: string;
  };
}

function ScanIdContent() {
  const searchParams = useSearchParams();
  const initialBookingId = searchParams.get('bookingId') ?? '';
  const { selectedPropertyId, hasPermission } = useAuth();
  const canManageBookings = hasPermission(PERMISSION_CODES.ROOM_BOOKING_MANAGE);

  const [bookings, setBookings] = useState<ReservedBooking[]>([]);
  const [selectedBookingId, setSelectedBookingId] = useState<string>(() => {
    if (initialBookingId) return initialBookingId;
    if (typeof window !== 'undefined') {
      return sessionStorage.getItem('scanId_bookingId') ?? '';
    }
    return '';
  });
  const [loadingBookings, setLoadingBookings] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [idType, setIdType] = useState<'AADHAAR' | 'PAN'>(() => {
    if (typeof window !== 'undefined') {
      const saved = sessionStorage.getItem('scanId_idType');
      if (saved === 'PAN' || saved === 'AADHAAR') return saved;
    }
    return 'AADHAAR';
  });
  const [idNumber, setIdNumber] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrText, setOcrText] = useState('');
  const [nameMatched, setNameMatched] = useState<boolean | null>(null);
  const [manualApproved, setManualApproved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);

  const loadReservedBookings = useCallback(async () => {
    if (!selectedPropertyId || !canManageBookings) {
      setLoadingBookings(false);
      return;
    }
    setLoadingBookings(true);
    try {
      const data = await apiFetch<ReservedBooking[]>(
        `/properties/${selectedPropertyId}/bookings?status=RESERVED`,
      );
      setBookings(data);
      if (initialBookingId && data.some((b) => b.id === initialBookingId)) {
        setSelectedBookingId(initialBookingId);
      } else if (!selectedBookingId && data.length > 0) {
        setSelectedBookingId(data[0].id);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load reserved bookings');
    } finally {
      setLoadingBookings(false);
    }
  }, [selectedPropertyId, initialBookingId, selectedBookingId]);

  useEffect(() => {
    if (typeof window !== 'undefined' && selectedBookingId) {
      sessionStorage.setItem('scanId_bookingId', selectedBookingId);
    }
  }, [selectedBookingId]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('scanId_idType', idType);
    }
  }, [idType]);

  useEffect(() => {
    void loadReservedBookings();
  }, [loadReservedBookings]);

  const activeBooking = bookings.find((b) => b.id === selectedBookingId) ?? null;
  const guestFullName = activeBooking
    ? `${activeBooking.guest.firstName} ${activeBooking.guest.lastName}`.trim()
    : '';

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !activeBooking) return;
    setError(null);
    setSuccessMsg(null);
    setManualApproved(false);
    setNameMatched(null);
    setOcrLoading(true);
    try {
      const compressed = await compressImageToDataUrl(file);
      setImageDataUrl(compressed);
      const res = await runIdOcrAndMatch(compressed, guestFullName, idType);
      setOcrText(res.ocrText);
      setNameMatched(res.matched);
      if (res.detectedIdNumber) {
        setIdNumber(res.detectedIdNumber);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process ID image');
    } finally {
      setOcrLoading(false);
      e.target.value = '';
    }
  }

  async function handleSaveScan(andCheckIn = false) {
    if (!selectedPropertyId || !activeBooking || !imageDataUrl) return;
    if (!nameMatched && !manualApproved) {
      setError('Please tick the manual verification checkbox when name does not match.');
      return;
    }
    setError(null);
    setSuccessMsg(null);
    if (andCheckIn) setCheckingIn(true);
    else setSaving(true);

    try {
      const status = nameMatched ? 'MATCHED' : 'MANUAL_OVERRIDE';
      await apiFetch(`/properties/${selectedPropertyId}/bookings/${activeBooking.id}/id-scan`, {
        method: 'POST',
        body: JSON.stringify({
          idType,
          idNumber: idNumber.trim() || undefined,
          nameMatchStatus: status,
          manualApproved: !nameMatched ? manualApproved : false,
          ocrText,
          imageDataUrl,
        }),
      });

      if (andCheckIn) {
        await apiFetch(
          `/properties/${selectedPropertyId}/bookings/${activeBooking.id}/check-in`,
          {
            method: 'POST',
            body: JSON.stringify({
              idType,
              idNumber: idNumber.trim() || undefined,
              nameMatchStatus: status,
              manualApproved: !nameMatched ? manualApproved : false,
            }),
          },
        );
        setSuccessMsg(
          `Guest ${guestFullName} checked into Room ${activeBooking.room.roomNumber} with ${idType} verified!`,
        );
        setImageDataUrl(null);
        setIdNumber('');
        setNameMatched(null);
        setManualApproved(false);
        await loadReservedBookings();
      } else {
        setSuccessMsg(
          `${idType} scan uploaded and synced to Reception Desktop for ${activeBooking.bookingNumber}!`,
        );
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save ID verification');
    } finally {
      setSaving(false);
      setCheckingIn(false);
    }
  }

  const canSubmit = Boolean(imageDataUrl) && !ocrLoading && (nameMatched === true || manualApproved);

  if (loadingBookings) {
    return <HotelLoader label="Loading reserved bookings..." />;
  }

  if (!canManageBookings) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        You do not have permission to scan guest IDs or manage check-ins.
      </div>
    );
  }

  if (!selectedPropertyId) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-[#e3decb] bg-white p-6 text-sm text-[#5c6b5e]">
        Select a property from the header to scan guest IDs.
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-4 pb-10">
      <div className="flex items-center justify-between gap-3">
        <div>
          <Link
            href="/dashboard/reception/bookings"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5c6b5e] hover:text-[#18291d]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Bookings
          </Link>
          <h1 className="mt-1 text-xl font-bold text-[#18291d]">Mobile Guest ID Scanner</h1>
          <p className="text-xs text-[#5c6b5e]">
            Scan Aadhaar or PAN card on mobile — syncs automatically to Reception Check-In.
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}

      {bookings.length === 0 ? (
        <div className="rounded-2xl border border-[#e3decb] bg-white p-6 text-center text-sm text-[#5c6b5e]">
          No pending RESERVED bookings ready for check-in right now.
        </div>
      ) : (
        <div className="space-y-4 rounded-2xl border border-[#e3decb] bg-white p-4 shadow-sm">
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5c6b5e]">
              1. Select Reserved Guest
            </label>
            <select
              value={selectedBookingId}
              onChange={(e) => {
                setSelectedBookingId(e.target.value);
                setImageDataUrl(null);
                setNameMatched(null);
                setManualApproved(false);
                setIdNumber('');
                setSuccessMsg(null);
              }}
              className="w-full rounded-xl border border-[#d6d0bc] bg-[#faf8f2] px-3 py-2.5 text-sm font-medium text-[#18291d] focus:border-[#18291d] focus:outline-none"
            >
              {bookings.map((b) => (
                <option key={b.id} value={b.id}>
                  Room {b.room.roomNumber} · {b.guest.firstName} {b.guest.lastName} ({b.bookingNumber})
                </option>
              ))}
            </select>
          </div>

          {activeBooking && (
            <div className="rounded-xl border border-[#e8e3d3] bg-[#faf8f2] p-3 text-xs text-[#3b4a3e]">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#18291d]">{guestFullName}</span>
                <span className="rounded-full bg-[#18291d]/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#18291d]">
                  Room {activeBooking.room.roomNumber} ({activeBooking.roomType.code})
                </span>
              </div>
              <p className="mt-1 text-[#5c6b5e]">
                Stay: {activeBooking.checkInDate.slice(0, 10)} → {activeBooking.checkOutDate.slice(0, 10)}
              </p>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5c6b5e]">
              2. Document Type
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['AADHAAR', 'PAN'] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setIdType(type)}
                  className={`rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${
                    idType === type
                      ? 'border-[#18291d] bg-[#18291d] text-white'
                      : 'border-[#d6d0bc] bg-white text-[#18291d] hover:bg-[#faf8f2]'
                  }`}
                >
                  {type === 'AADHAAR' ? 'Aadhaar Card' : 'PAN Card'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5c6b5e]">
              3. Capture or Upload {idType === 'AADHAAR' ? 'Aadhaar' : 'PAN'} Photo
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#18291d] px-3 py-3 text-sm font-semibold text-white shadow-sm active:scale-[0.99]">
                <Camera className="h-4 w-4" />
                <span>Take Photo</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleFileSelect}
                  className="hidden"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#18291d] bg-white px-3 py-3 text-sm font-semibold text-[#18291d] active:scale-[0.99]">
                <Upload className="h-4 w-4" />
                <span>Gallery</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFileSelect}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {imageDataUrl && (
            <div className="space-y-3">
              <div className="overflow-hidden rounded-xl border border-[#e3decb] bg-black/5">
                <img
                  src={imageDataUrl}
                  alt="Scanned Guest ID"
                  className="max-h-56 w-full object-contain"
                />
              </div>

              {ocrLoading ? (
                <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-800">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Running OCR & matching guest name ({guestFullName})...</span>
                </div>
              ) : nameMatched === true ? (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-800">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <div>
                    <p className="font-semibold">Name Matched on Document</p>
                    <p className="text-[11px] opacity-90">
                      Document matches booking guest <strong>{guestFullName}</strong>.
                    </p>
                  </div>
                </div>
              ) : nameMatched === false ? (
                <div className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div>
                      <p className="font-semibold">Name Mismatch / Unclear OCR Warning</p>
                      <p className="mt-0.5 text-[11px]">
                        Could not confirm <strong>{guestFullName}</strong> on the scanned image.
                        Please inspect the physical ID card.
                      </p>
                    </div>
                  </div>
                  <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-amber-300 bg-white p-2.5 font-medium text-[#18291d]">
                    <input
                      type="checkbox"
                      checked={manualApproved}
                      onChange={(e) => setManualApproved(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-[#18291d] accent-[#18291d]"
                    />
                    <span>
                      I have manually verified the physical {idType} card and approve Check-In for{' '}
                      <strong>{guestFullName}</strong>.
                    </span>
                  </label>
                </div>
              ) : null}

              <div>
                <label className="mb-1 block text-xs font-medium text-[#5c6b5e]">
                  {idType} Number (Optional / Auto-detected)
                </label>
                <input
                  type="text"
                  value={idNumber}
                  onChange={(e) => setIdNumber(e.target.value)}
                  placeholder={idType === 'AADHAAR' ? 'e.g. 1234 5678 9012' : 'e.g. ABCDE1234F'}
                  className="w-full rounded-xl border border-[#d6d0bc] px-3 py-2 text-sm text-[#18291d] focus:border-[#18291d] focus:outline-none"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
            <button
              type="button"
              disabled={!canSubmit || saving || checkingIn}
              onClick={() => handleSaveScan(false)}
              className="flex items-center justify-center gap-2 rounded-xl border border-[#18291d] bg-white px-4 py-3 text-sm font-semibold text-[#18291d] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileCheck2 className="h-4 w-4" />}
              <span>Sync to Desktop</span>
            </button>
            <button
              type="button"
              disabled={!canSubmit || saving || checkingIn}
              onClick={() => handleSaveScan(true)}
              className="flex items-center justify-center gap-2 rounded-xl bg-[#18291d] px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              {checkingIn ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
              <span>Complete Check-In</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ScanIdPage() {
  return (
    <Suspense fallback={<HotelLoader label="Loading ID Scanner..." />}>
      <ScanIdContent />
    </Suspense>
  );
}
