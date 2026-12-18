'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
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
}

interface TableQrResponse {
  table?: { id: string; tableNumber: string; capacity: number };
  items?: MenuItemDto[];
}

export default function TableQrOrderingPage() {
  const params = useParams<{ tableNumber: string }>();
  const tableNumber = params?.tableNumber || 'T-08';

  const [data, setData] = useState<TableQrResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [guestNotes, setGuestNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedOrder, setSubmittedOrder] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'menu' | 'orders'>('menu');
  const [orders, setOrders] = useState<GuestOrderDto[]>([]);
  const [contactPhone, setContactPhone] = useState<string | null>(null);

  const loadTableOrders = useCallback(
    async (explicitIds?: string[]) => {
      if (typeof window === 'undefined') return;
      const storageKey = `hrms_table_orders_${tableNumber}`;
      let ids = explicitIds;
      if (!ids) {
        try {
          ids = JSON.parse(window.sessionStorage.getItem(storageKey) || '[]') as string[];
        } catch {
          ids = [];
        }
      }
      if (!ids || ids.length === 0) return;
      try {
        const res = await fetch(
          `${API_BASE}/public/qr/table/${encodeURIComponent(tableNumber)}/orders?orderIds=${encodeURIComponent(ids.join(','))}`,
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          contactPhone?: string | null;
          orders?: GuestOrderDto[];
        };
        setOrders(json.orders || []);
        setContactPhone(json.contactPhone || null);
      } catch {
        // ignore silent background errors
      }
    },
    [tableNumber],
  );

  const loadTableMenu = useCallback(
    async (silent = false) => {
      try {
        const res = await fetch(`${API_BASE}/public/qr/table/${encodeURIComponent(tableNumber)}`);
        if (!res.ok) throw new Error('Table not found');
        const json = (await res.json()) as TableQrResponse;
        setData(json);
      } catch (e) {
        if (!silent) {
          setErrorMsg(e instanceof Error ? e.message : 'Unable to load table menu');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [tableNumber],
  );

  useEffect(() => {
    void loadTableMenu();
    void loadTableOrders();
  }, [loadTableMenu, loadTableOrders]);

  useAutoRefresh(() => {
    void loadTableMenu(true);
    void loadTableOrders();
  }, 15000);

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
    if (totalCount === 0) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const orderItems = Object.entries(qty)
        .filter(([, count]) => count > 0)
        .map(([menuItemId, quantity]) => ({ menuItemId, quantity }));

      const res = await fetch(
        `${API_BASE}/public/qr/table/${encodeURIComponent(tableNumber)}/orders`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: orderItems,
            guestNotes: guestNotes.trim() || undefined,
          }),
        },
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || 'Could not submit table order');
      }
      const created = await res.json();
      setSubmittedOrder(created.orderNumber);
      setQty({});
      setGuestNotes('');
      if (typeof window !== 'undefined' && created.id) {
        const storageKey = `hrms_table_orders_${tableNumber}`;
        let prevIds: string[] = [];
        try {
          prevIds = JSON.parse(window.sessionStorage.getItem(storageKey) || '[]') as string[];
        } catch {
          prevIds = [];
        }
        const nextIds = [created.id, ...prevIds.filter((id) => id !== created.id)];
        window.sessionStorage.setItem(storageKey, JSON.stringify(nextIds));
        void loadTableOrders(nextIds);
      }
      setActiveTab('orders');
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
          Loading Table {tableNumber} menu…
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-light-background text-light-on-background flex flex-col justify-between max-w-md mx-auto border-x border-light-outline-variant">
      <header className="sticky top-0 z-30 bg-light-background/90 backdrop-blur-md border-b border-light-outline-variant px-4 py-4 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-light-primary text-light-on-primary">
              <span className="material-symbols-outlined text-base">eco</span>
            </span>
            <div className="flex flex-col">
              <h1 className="font-headline text-lg font-semibold">
                Table {data?.table?.tableNumber || tableNumber} • Restaurant
              </h1>
              <span className="font-mono text-xs text-light-on-surface-variant">
                THE CEDAR DINING ROOM
              </span>
            </div>
          </div>
        </div>

        <div className="inline-flex items-center gap-2 px-3 py-2 rounded-full bg-light-secondary/35 border border-light-secondary text-light-on-secondary">
          <span className="material-symbols-outlined text-base shrink-0">room_service</span>
          <span className="text-xs">
            Your Waiter will verify &amp; confirm this order with you.
          </span>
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

      <main className="flex-1 px-4 py-5 flex flex-col gap-4">
        {submittedOrder && (
          <div className="rounded-xl bg-success text-white px-4 py-3 text-sm flex items-center gap-2">
            <span className="material-symbols-outlined text-base">check_circle</span>
            <span>
              Order <strong className="font-mono">{submittedOrder}</strong> queued for Table{' '}
              {tableNumber}. Your waiter is on the way to confirm!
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
            contactLabel="Restaurant"
            onBackToMenu={() => setActiveTab('menu')}
            onRequestCancel={async (orderId, reason) => {
              const res = await fetch(
                `${API_BASE}/public/qr/table/${encodeURIComponent(tableNumber)}/orders/${orderId}/cancel-request`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ reason }),
                },
              );
              if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.message || 'Unable to request cancellation');
              }
              await loadTableOrders();
            }}
          />
        ) : (
          <>
            <div className="flex items-baseline justify-between">
              <h2 className="font-headline text-xl font-semibold">Evening Tasting Menu</h2>
              <span className="font-mono text-xs text-light-on-surface-variant">DINNER SERVICE</span>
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
          <span className="text-xs font-semibold">Table Notes (optional)</span>
          <textarea
            rows={2}
            value={guestNotes}
            onChange={(e) => setGuestNotes(e.target.value)}
            placeholder="Allergies or preparation notes..."
            className="w-full rounded-xl bg-light-surface border border-light-outline-variant px-3 py-2 text-xs focus:border-light-primary focus:outline-none"
          />
        </label>
          </>
        )}
      </main>

      {activeTab === 'menu' && (
      <footer className="sticky bottom-0 z-30 bg-light-surface/95 backdrop-blur-md border-t border-light-outline-variant px-4 py-3 shadow-lg">
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col">
            <span className="text-xs text-light-on-surface-variant">
              {totalCount} items · {tableNumber}
            </span>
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
            {submitting ? 'Sending…' : 'Send to Waiter for Confirmation'}
          </button>
        </div>
      </footer>
      )}
    </div>
  );
}
