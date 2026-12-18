'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';
import { GuestOrderDto, GuestOrderStatusList } from '@/components/guest-order-status-list';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

interface MenuItemDto {
  id: string;
  name: string;
  description?: string | null;
  price: string | number;
  isVeg: boolean;
  imageUrl?: string | null;
  category?: { name: string };
}

interface RoomQrResponse {
  expired: boolean;
  reason?: string;
  message?: string;
  roomNumber?: string;
  room?: { id: string; roomNumber: string; category: string };
  booking?: { id: string; uniqueStayId: string; guestName: string };
  items?: MenuItemDto[];
  settings?: { brandName?: string; foodGstPercent?: string | number };
}

export default function RoomQrOrderingPage() {
  const params = useParams<{ roomNumber: string }>();
  const searchParams = useSearchParams();
  const roomNumber = params?.roomNumber || '204';
  const stayIdFromUrl = searchParams.get('stayId') || '';

  const [stayIdInput, setStayIdInput] = useState(stayIdFromUrl);
  const [needsStayIdPrompt, setNeedsStayIdPrompt] = useState(false);
  const [data, setData] = useState<RoomQrResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [guestNotes, setGuestNotes] = useState('');
  const [paymentMode, setPaymentMode] = useState<'ROOM_FOLIO' | 'ONLINE'>('ROOM_FOLIO');
  const [submitting, setSubmitting] = useState(false);
  const [submittedOrder, setSubmittedOrder] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'menu' | 'orders'>('menu');
  const [orders, setOrders] = useState<GuestOrderDto[]>([]);
  const [contactPhone, setContactPhone] = useState<string | null>(null);

  const loadRoomOrders = useCallback(
    async (stayCode: string) => {
      const normalized = stayCode.trim().toUpperCase();
      if (!normalized) return;
      try {
        const res = await fetch(
          `${API_BASE}/public/qr/room/${encodeURIComponent(roomNumber)}/orders?stayId=${encodeURIComponent(normalized)}`,
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          expired?: boolean;
          contactPhone?: string | null;
          orders?: GuestOrderDto[];
        };
        if (json.expired) {
          setData((prev) => (prev ? { ...prev, expired: true } : prev));
          return;
        }
        setOrders(json.orders || []);
        setContactPhone(json.contactPhone || null);
      } catch {
        // ignore silent background errors
      }
    },
    [roomNumber],
  );

  const verifyStay = useCallback(
    async (codeToVerify: string, silent = false) => {
      const normalized = codeToVerify.trim().toUpperCase();
      if (!normalized) return;
      if (!silent) {
        setLoading(true);
        setNeedsStayIdPrompt(false);
      }
      try {
        const res = await fetch(
          `${API_BASE}/public/qr/room/${encodeURIComponent(roomNumber)}?stayId=${encodeURIComponent(normalized)}`,
        );
        const json = (await res.json()) as RoomQrResponse;
        setData(json);
        if (!json.expired && typeof window !== 'undefined') {
          window.sessionStorage.setItem(`hrms_room_stay_${roomNumber}`, normalized);
          void loadRoomOrders(normalized);
        }
      } catch {
        if (!silent) {
          setData({
            expired: true,
            reason: 'ID Expired',
            message: 'Unable to verify active stay. Please contact Reception.',
            roomNumber,
          });
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [roomNumber],
  );

  useEffect(() => {
    const saved =
      typeof window !== 'undefined'
        ? window.sessionStorage.getItem(`hrms_room_stay_${roomNumber}`) || ''
        : '';
    const initialCode = stayIdFromUrl || saved;

    if (initialCode) {
      setStayIdInput(initialCode);
      void verifyStay(initialCode);
    } else {
      setNeedsStayIdPrompt(true);
      setLoading(false);
    }
  }, [roomNumber, stayIdFromUrl, verifyStay]);

  useAutoRefresh(
    () => {
      void verifyStay(stayIdInput, true);
      void loadRoomOrders(stayIdInput);
    },
    15000,
    Boolean(!needsStayIdPrompt && stayIdInput.trim() && !data?.expired),
  );

  const items = data?.items ?? [];
  const totalCount = Object.values(qty).reduce((a, b) => a + b, 0);
  const subtotal = items.reduce((sum, item) => sum + Number(item.price) * (qty[item.id] || 0), 0);

  function adjustQty(id: string, delta: number) {
    setQty((prev) => ({
      ...prev,
      [id]: Math.max(0, (prev[id] || 0) + delta),
    }));
  }

  async function submitOrder() {
    if (totalCount === 0 || !data?.booking?.uniqueStayId) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const orderItems = Object.entries(qty)
        .filter(([, count]) => count > 0)
        .map(([menuItemId, quantity]) => ({ menuItemId, quantity }));

      const res = await fetch(
        `${API_BASE}/public/qr/room/${encodeURIComponent(roomNumber)}/orders`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            uniqueStayId: data.booking.uniqueStayId,
            items: orderItems,
            guestNotes: guestNotes.trim() || undefined,
            paymentMode,
          }),
        },
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || 'Could not submit order');
      }
      const created = await res.json();
      setSubmittedOrder(created.orderNumber);
      setQty({});
      setGuestNotes('');
      setActiveTab('orders');
      void loadRoomOrders(data.booking.uniqueStayId);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Order failed');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-light-background flex items-center justify-center p-6">
        <p className="font-mono text-sm text-light-on-surface-variant">
          Verifying Room {roomNumber} stay session…
        </p>
      </div>
    );
  }

  // Printed Room QR Prompt: Ask guest for their Unique Stay ID from Reception
  if (needsStayIdPrompt) {
    return (
      <div className="min-h-screen bg-light-background text-light-on-background flex flex-col justify-between max-w-md mx-auto border-x border-light-outline-variant">
        <header className="px-4 py-4 border-b border-light-outline-variant bg-light-background/90 backdrop-blur-md flex items-center gap-2.5">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-light-primary text-light-on-primary">
            <span className="material-symbols-outlined text-base">eco</span>
          </span>
          <div className="flex flex-col">
            <span className="font-headline text-lg font-semibold">Room {roomNumber}</span>
            <span className="font-mono text-xs text-light-on-surface-variant">
              IN-ROOM DINING PORTAL
            </span>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-4 py-8">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void verifyStay(stayIdInput);
            }}
            className="w-full rounded-2xl bg-light-surface border border-light-outline-variant p-6 shadow-lg flex flex-col gap-4"
          >
            <div className="w-12 h-12 rounded-full bg-light-primary/10 text-light-primary flex items-center justify-center">
              <span className="material-symbols-outlined text-2xl">key</span>
            </div>
            <div>
              <h1 className="font-headline text-xl font-semibold text-light-on-surface">
                Enter Your Unique Stay ID
              </h1>
              <p className="mt-1 text-xs text-light-on-surface-variant">
                Please enter the Stay ID provided by Reception at check-in (e.g.{' '}
                <span className="font-mono font-semibold">STY-4821</span>) to unlock Room{' '}
                {roomNumber} dining.
              </p>
            </div>

            <input
              type="text"
              required
              placeholder="STY-XXXX"
              value={stayIdInput}
              onChange={(e) => setStayIdInput(e.target.value.toUpperCase())}
              className="w-full rounded-xl border border-light-outline-variant bg-light-surface-container-low px-4 py-3 font-mono text-base uppercase tracking-wider focus:border-light-primary focus:outline-none"
            />

            <button
              type="submit"
              disabled={!stayIdInput.trim()}
              className="w-full py-3 px-6 rounded-full bg-light-primary text-light-on-primary text-sm font-semibold disabled:opacity-40"
            >
              Unlock Room {roomNumber} Menu
            </button>
          </form>
        </main>

        <footer className="px-4 py-4 text-center">
          <span className="font-mono text-xs text-light-on-surface-variant">
            CONFIRMED BY RECEPTION BEFORE KITCHEN PREPARES
          </span>
        </footer>
      </div>
    );
  }

  // Expired State (Checked-out or invalid Unique Stay ID)
  if (data?.expired || !data?.booking) {
    return (
      <div className="min-h-screen bg-light-background text-light-on-background flex flex-col justify-between max-w-md mx-auto border-x border-light-outline-variant">
        <header className="px-4 py-4 border-b border-light-outline-variant bg-light-background/90 backdrop-blur-md flex items-center gap-2.5">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-light-primary text-light-on-primary">
            <span className="material-symbols-outlined text-base">eco</span>
          </span>
          <div className="flex flex-col">
            <span className="font-headline text-lg font-semibold">Sylvana House</span>
            <span className="font-mono text-xs text-light-on-surface-variant">
              Room {roomNumber} {stayIdInput ? `• ${stayIdInput}` : ''}
            </span>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-4 py-8">
          <article className="w-full rounded-2xl bg-light-surface/90 backdrop-blur-md border border-light-outline-variant p-6 shadow-lg flex flex-col items-center text-center gap-4">
            <div className="w-14 h-14 rounded-full bg-light-surface-container-low border border-light-outline-variant flex items-center justify-center text-light-tertiary">
              <span className="material-symbols-outlined text-2xl">lock</span>
            </div>
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-error/10 border border-error text-error font-label text-xs font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-error" />
              ID Expired
            </span>
            <div className="flex flex-col gap-2">
              <h1 className="font-headline text-2xl font-semibold text-light-on-surface">
                Stay Session Closed
              </h1>
              <p className="text-sm text-light-on-surface-variant">
                {data?.message ||
                  'Your stay has ended and your Unique Stay ID is no longer active. Please contact Reception for assistance.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined') {
                  window.sessionStorage.removeItem(`hrms_room_stay_${roomNumber}`);
                }
                setStayIdInput('');
                setData(null);
                setNeedsStayIdPrompt(true);
              }}
              className="w-full py-2.5 px-6 rounded-full border border-light-outline-variant text-xs font-semibold hover:border-light-primary"
            >
              Try Another Stay ID
            </button>
          </article>
        </main>

        <footer className="px-4 py-4 text-center">
          <span className="font-mono text-xs text-light-on-surface-variant">
            SYLVANA HOUSE · GUEST PORTAL
          </span>
        </footer>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-light-background text-light-on-background flex flex-col justify-between max-w-md mx-auto border-x border-light-outline-variant">
      {/* Sticky Room Header */}
      <header className="sticky top-0 z-30 bg-light-background/90 backdrop-blur-md border-b border-light-outline-variant px-4 py-4 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-light-primary text-light-on-primary">
              <span className="material-symbols-outlined text-base">eco</span>
            </span>
            <div className="flex flex-col">
              <h1 className="font-headline text-lg font-semibold">Room {data.room?.roomNumber}</h1>
              <span className="font-mono text-xs text-light-on-surface-variant">
                Stay ID: #{data.booking.uniqueStayId}
              </span>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-success text-light-on-primary text-xs font-semibold">
            <span className="w-1.5 h-1.5 rounded-full bg-light-on-primary" />
            Active Stay
          </span>
        </div>

        <div className="flex items-center gap-2 rounded-xl bg-light-surface-container-low border border-light-outline-variant px-3 py-2">
          <span className="material-symbols-outlined text-base text-light-primary">verified_user</span>
          <p className="text-xs text-light-on-surface-variant">
            Confirmed by Reception before Kitchen prepares.
          </p>
        </div>

        {/* Menu / My Orders Tabs */}
        <div className="grid grid-cols-2 gap-1.5 rounded-full bg-light-surface border border-light-outline-variant p-1">
          <button
            type="button"
            onClick={() => setActiveTab('menu')}
            className={`py-1.5 rounded-full text-xs font-semibold transition-colors ${
              activeTab === 'menu'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface-variant'
            }`}
          >
            Menu
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`py-1.5 rounded-full text-xs font-semibold transition-colors ${
              activeTab === 'orders'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface-variant'
            }`}
          >
            My Orders ({orders.length})
          </button>
        </div>
      </header>

      {/* Menu or Live Order Status */}
      <main className="flex-1 px-4 py-5 flex flex-col gap-4">
        {submittedOrder && (
          <div className="rounded-xl bg-success text-white px-4 py-3 text-sm flex items-center gap-2">
            <span className="material-symbols-outlined text-base">check_circle</span>
            <span>
              Order <strong className="font-mono">{submittedOrder}</strong> sent to Reception for
              confirmation!
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl bg-error/10 border border-error text-error px-4 py-3 text-sm">
            {errorMsg}
          </div>
        )}

        {activeTab === 'orders' ? (
          <GuestOrderStatusList
            orders={orders}
            contactPhone={contactPhone}
            contactLabel="Reception"
            onBackToMenu={() => setActiveTab('menu')}
            onRequestCancel={async (orderId, reason) => {
              const res = await fetch(
                `${API_BASE}/public/qr/room/${encodeURIComponent(roomNumber)}/orders/${orderId}/cancel-request`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    stayId: data.booking?.uniqueStayId || stayIdInput,
                    reason,
                  }),
                },
              );
              if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.message || 'Unable to request cancellation');
              }
              await loadRoomOrders(data.booking?.uniqueStayId || stayIdInput);
            }}
          />
        ) : (
          <>
            <div className="flex items-baseline justify-between">
              <h2 className="font-headline text-xl font-semibold">In-Room Dining</h2>
              <span className="font-mono text-xs text-light-on-surface-variant">25–35 MIN</span>
            </div>

        <div className="flex flex-col gap-3">
          {items.map((item) => {
            const count = qty[item.id] || 0;
            return (
              <article
                key={item.id}
                className="rounded-2xl bg-light-surface border border-light-outline-variant p-3 flex items-center gap-3"
              >
                <div className="w-20 h-20 rounded-xl bg-light-surface-container flex items-center justify-center shrink-0 overflow-hidden">
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="material-symbols-outlined text-2xl text-light-primary">
                      restaurant
                    </span>
                  )}
                </div>
                <div className="flex-1 min-w-0 flex flex-col gap-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`inline-block w-3 h-3 rounded-sm border ${
                        item.isVeg ? 'border-success bg-success/20' : 'border-error bg-error/20'
                      }`}
                    />
                    <h3 className="font-headline text-base font-semibold truncate">{item.name}</h3>
                  </div>
                  {item.description && (
                    <p className="text-xs text-light-on-surface-variant line-clamp-2">
                      {item.description}
                    </p>
                  )}
                  <div className="flex items-center justify-between pt-1">
                    <span className="font-mono text-sm font-medium text-light-primary">
                      ₹{Number(item.price).toFixed(2)}
                    </span>
                    {count === 0 ? (
                      <button
                        type="button"
                        onClick={() => adjustQty(item.id, 1)}
                        className="px-3 py-1 rounded-full bg-light-surface-container-low border border-light-outline-variant text-xs font-semibold hover:border-light-primary"
                      >
                        + Add
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => adjustQty(item.id, -1)}
                          className="w-7 h-7 rounded-full bg-light-surface-container-low border border-light-outline-variant flex items-center justify-center text-sm"
                        >
                          −
                        </button>
                        <span className="font-mono text-xs w-4 text-center">{count}</span>
                        <button
                          type="button"
                          onClick={() => adjustQty(item.id, 1)}
                          className="w-7 h-7 rounded-full bg-light-primary text-light-on-primary flex items-center justify-center text-sm"
                        >
                          +
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold">Special Instructions</span>
          <textarea
            rows={2}
            value={guestNotes}
            onChange={(e) => setGuestNotes(e.target.value)}
            placeholder="Allergies, spice preference, or preferred delivery time..."
            className="w-full rounded-xl bg-light-surface border border-light-outline-variant px-3 py-2 text-xs focus:border-light-primary focus:outline-none"
          />
        </label>
          </>
        )}
      </main>

      {/* Sticky Bottom Checkout Dock (only on Menu tab) */}
      {activeTab === 'menu' && (
      <footer className="sticky bottom-0 z-30 bg-light-surface/95 backdrop-blur-md border-t border-light-outline-variant px-4 py-3 flex flex-col gap-2.5 shadow-lg">
        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-light-surface-container-low border border-light-outline-variant">
          <button
            type="button"
            onClick={() => setPaymentMode('ROOM_FOLIO')}
            className={`rounded-lg px-2 py-2 text-xs font-semibold text-center transition-colors ${
              paymentMode === 'ROOM_FOLIO'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface'
            }`}
          >
            Add to Room Bill
            <span className="block font-normal opacity-80">(Pay at Checkout)</span>
          </button>
          <button
            type="button"
            onClick={() => setPaymentMode('ONLINE')}
            className={`rounded-lg px-2 py-2 text-xs font-semibold text-center transition-colors ${
              paymentMode === 'ONLINE'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface'
            }`}
          >
            Pay Instantly Online
            <span className="block font-normal opacity-80">UPI / Card</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col">
            <span className="text-xs text-light-on-surface-variant">{totalCount} items</span>
            <span className="font-mono text-lg font-semibold text-light-primary">
              ₹{subtotal.toFixed(2)}
            </span>
          </div>
          <button
            type="button"
            disabled={totalCount === 0 || submitting}
            onClick={submitOrder}
            className="flex-1 py-3 px-4 rounded-full bg-light-primary text-light-on-primary text-sm font-semibold disabled:opacity-50"
          >
            {submitting ? 'Sending…' : 'Send Order to Reception'}
          </button>
        </div>
      </footer>
      )}
    </div>
  );
}
