'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/auth-context';
import { apiFetch } from '@/lib/api-client';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';
import { useActionLock } from '@/hooks/use-action-lock';

interface TableDto {
  id: string;
  tableNumber: string;
  capacity: number;
}

interface MenuItemDto {
  id: string;
  name: string;
  price: string | number;
  isVeg: boolean;
}

interface FoodOrderDto {
  id: string;
  orderNumber: string;
  source: string;
  status: string;
  table?: { id: string; tableNumber: string } | null;
  items: Array<{
    id: string;
    menuItemId: string;
    itemName: string;
    quantity: number;
  }>;
  createdAt: string;
}

export default function WaiterPage() {
  const { selectedPropertyId } = useAuth();
  const [tab, setTab] = useState<'qr' | 'direct' | 'ready'>('qr');
  const [sortBy, setSortBy] = useState<'oldest' | 'newest' | 'table'>('oldest');
  const [orders, setOrders] = useState<FoodOrderDto[]>([]);
  const [tables, setTables] = useState<TableDto[]>([]);
  const [menu, setMenu] = useState<MenuItemDto[]>([]);
  const [selectedTableId, setSelectedTableId] = useState<string>('');
  const [directQty, setDirectQty] = useState<Record<string, number>>({});
  const [toast, setToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const { runLocked, isBusy } = useActionLock();

  const loadData = useCallback(async () => {
    if (!selectedPropertyId) return;
    try {
      const [ordRes, tblRes, menuRes] = await Promise.all([
        apiFetch<FoodOrderDto[]>(`/properties/${selectedPropertyId}/restaurant/orders`),
        apiFetch<TableDto[]>(`/properties/${selectedPropertyId}/restaurant/tables`),
        apiFetch<{ items: MenuItemDto[] }>(`/properties/${selectedPropertyId}/restaurant/menu`),
      ]);
      setOrders(ordRes);
      setTables(tblRes);
      if (tblRes.length > 0 && !selectedTableId) {
        setSelectedTableId(tblRes[0].id);
      }
      setMenu(menuRes.items || []);
    } catch {
      // ignore
    }
  }, [selectedPropertyId, selectedTableId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useAutoRefresh(loadData, 15000, Boolean(selectedPropertyId));

  async function confirmTableQr(orderId: string, tableNumber?: string, approve = true) {
    if (!selectedPropertyId) return;
    await runLocked(`confirm-${orderId}`, async () => {
      setErrorMsg(null);
      setToast(null);
      try {
        await apiFetch(
          `/properties/${selectedPropertyId}/restaurant/orders/${orderId}/waiter-confirm`,
          { method: 'POST', body: JSON.stringify({ approve }) },
        );
        // Immediately remove from local queue so the card vanishes without waiting for refetch
        setOrders((prev) =>
          prev.map((o) =>
            o.id === orderId ? { ...o, status: approve ? 'SENT_TO_KITCHEN' : 'REJECTED' } : o,
          ),
        );
        setToast(
          approve
            ? `Table ${tableNumber || ''} order confirmed & sent to Kitchen!`
            : `Table ${tableNumber || ''} order declined.`,
        );
        loadData();
      } catch (e) {
        setErrorMsg(e instanceof Error ? e.message : 'Failed to update table order');
      }
    });
  }

  async function sendDirectOrder() {
    if (!selectedPropertyId || !selectedTableId) return;
    const items = Object.entries(directQty)
      .filter(([, q]) => q > 0)
      .map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
    if (items.length === 0) {
      setErrorMsg('Tap at least one dish first.');
      return;
    }
    await runLocked('direct-order', async () => {
      setErrorMsg(null);
      setToast(null);
      try {
        await apiFetch(`/properties/${selectedPropertyId}/restaurant/orders/waiter-direct`, {
          method: 'POST',
          body: JSON.stringify({ tableId: selectedTableId, items }),
        });
        setDirectQty({});
        setToast('Direct order sent straight to Kitchen!');
        loadData();
      } catch (e) {
        setErrorMsg(e instanceof Error ? e.message : 'Failed to send direct order');
      }
    });
  }

  async function markDelivered(orderId: string) {
    if (!selectedPropertyId) return;
    await runLocked(`serve-${orderId}`, async () => {
      setErrorMsg(null);
      setToast(null);
      try {
        await apiFetch(
          `/properties/${selectedPropertyId}/restaurant/orders/${orderId}/mark-served`,
          { method: 'POST' },
        );
        setOrders((prev) =>
          prev.map((o) => (o.id === orderId ? { ...o, status: 'DELIVERED' } : o)),
        );
        setToast('Order marked Served / Delivered.');
        loadData();
      } catch (e) {
        setErrorMsg(e instanceof Error ? e.message : 'Failed to mark order delivered');
      }
    });
  }

  const sortOrders = (list: FoodOrderDto[]) =>
    [...list].sort((a, b) => {
      if (sortBy === 'newest') {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      if (sortBy === 'table') {
        return (a.table?.tableNumber || '').localeCompare(b.table?.tableNumber || '', undefined, {
          numeric: true,
        });
      }
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });

  const pendingWaiter = sortOrders(orders.filter((o) => o.status === 'PENDING_WAITER'));
  const readyOrders = sortOrders(orders.filter((o) => o.status === 'READY'));

  return (
    <div className="max-w-7xl mx-auto space-y-5">
        <header className="flex flex-col gap-3 border-b border-light-outline-variant pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-headline text-2xl font-semibold">Waiter Service</h1>
              <p className="font-mono text-xs text-light-on-surface-variant">
                THE CEDAR DINING ROOM · BILLING AT KITCHEN COUNTER
              </p>
            </div>
            <div className="flex items-center gap-2">
              {tab !== 'direct' && (
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'oldest' | 'newest' | 'table')}
                  aria-label="Order by"
                  className="rounded-full bg-light-surface border border-light-outline-variant px-3 py-1.5 text-xs font-semibold text-light-on-surface focus:outline-none focus:border-light-primary"
                >
                  <option value="oldest">Order by: Oldest First</option>
                  <option value="newest">Order by: Newest First</option>
                  <option value="table">Order by: Table Number</option>
                </select>
              )}
              <button
                type="button"
                onClick={loadData}
                className="px-3.5 py-1.5 rounded-full bg-light-surface border border-light-outline-variant text-xs font-semibold hover:border-light-primary"
              >
                Refresh
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setTab('qr')}
              className={`py-2 px-3 rounded-xl text-xs font-semibold ${
                tab === 'qr'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface border border-light-outline-variant'
              }`}
            >
              Table QR Confirmations ({pendingWaiter.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('direct')}
              className={`py-2 px-3 rounded-xl text-xs font-semibold ${
                tab === 'direct'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface border border-light-outline-variant'
              }`}
            >
              New Direct Order
            </button>
            <button
              type="button"
              onClick={() => setTab('ready')}
              className={`py-2 px-3 rounded-xl text-xs font-semibold ${
                tab === 'ready'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface border border-light-outline-variant'
              }`}
            >
              Ready to Serve ({readyOrders.length})
            </button>
          </div>
        </header>

        {errorMsg && (
          <div className="rounded-xl bg-error/10 border border-error text-error px-4 py-2.5 text-sm font-medium">
            {errorMsg}
          </div>
        )}

        {toast && (
          <div className="rounded-xl bg-success text-white px-4 py-2.5 text-sm">{toast}</div>
        )}

        {tab === 'qr' && (
          <div>
            {pendingWaiter.length === 0 ? (
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-8 text-center text-sm text-light-on-surface-variant">
                No Table QR orders waiting for confirmation.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {pendingWaiter.map((order) => (
                <article
                  key={order.id}
                  className="rounded-2xl bg-light-surface border-2 border-light-primary p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-light-outline-variant pb-2">
                      <span className="px-2.5 py-1 rounded-full bg-amber text-dark-on-secondary font-mono text-xs font-semibold">
                        Table {order.table?.tableNumber}
                      </span>
                      <div className="text-right">
                        <span className="block font-mono text-[11px] text-light-on-surface-variant">
                          {order.orderNumber}
                        </span>
                        <span className="font-mono text-[10px] text-light-on-surface-variant/80">
                          {new Date(order.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    </div>
                    <p className="text-[11px] text-light-on-surface-variant bg-light-surface-container-low rounded-lg px-2.5 py-1.5 border border-light-outline-variant">
                      Confirm items with guest before sending to Kitchen.
                    </p>
                    <ul className="divide-y divide-light-outline-variant text-sm">
                      {order.items.map((item) => (
                        <li key={item.id} className="py-1.5 flex justify-between gap-2">
                          <span className="font-medium">{item.itemName}</span>
                          <span className="font-mono">×{item.quantity}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="flex gap-2 pt-2 border-t border-light-outline-variant/60">
                    <button
                      type="button"
                      disabled={isBusy(`confirm-${order.id}`)}
                      onClick={() => confirmTableQr(order.id, order.table?.tableNumber, false)}
                      className="px-3.5 py-2.5 rounded-full border border-error/40 text-error text-xs font-semibold hover:bg-error/5 disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      disabled={isBusy(`confirm-${order.id}`)}
                      onClick={() => confirmTableQr(order.id, order.table?.tableNumber, true)}
                      className="flex-1 py-2.5 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold hover:bg-deep-forest/90 disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {isBusy(`confirm-${order.id}`)
                        ? 'Processing...'
                        : 'Confirm & Send'}
                    </button>
                  </div>
                </article>
              ))}
              </div>
            )}
          </div>
        )}

        {tab === 'direct' && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4 space-y-2.5">
              <span className="text-xs font-semibold uppercase text-light-on-surface-variant">
                Select Table
              </span>
              <div className="grid grid-cols-4 gap-2">
                {tables.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTableId(t.id)}
                    className={`py-2 rounded-lg font-mono text-xs font-semibold ${
                      selectedTableId === t.id
                        ? 'bg-light-primary text-light-on-primary'
                        : 'bg-light-surface-container-low border border-light-outline-variant'
                    }`}
                  >
                    {t.tableNumber}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {menu.map((item) => {
                const count = directQty[item.id] || 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      setDirectQty((prev) => ({ ...prev, [item.id]: (prev[item.id] || 0) + 1 }))
                    }
                    className="rounded-xl bg-light-surface border border-light-outline-variant p-3 text-left flex flex-col justify-between gap-2 hover:border-light-primary"
                  >
                    <span className="font-headline text-sm font-semibold">{item.name}</span>
                    <div className="flex items-center justify-between w-full">
                      <span className="font-mono text-xs text-light-primary">
                        ₹{Number(item.price).toFixed(0)}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-light-surface-container font-mono text-xs">
                        {count}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={Object.values(directQty).every((q) => q === 0)}
              onClick={sendDirectOrder}
              className="w-full py-3.5 rounded-full bg-light-primary text-light-on-primary text-sm font-semibold transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Send Directly to Kitchen
            </button>
          </div>
        )}

        {tab === 'ready' && (
          <div className="space-y-3">
            {readyOrders.length === 0 ? (
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-8 text-center text-sm text-light-on-surface-variant">
                No orders currently waiting for pickup.
              </div>
            ) : (
              readyOrders.map((order) => (
                <div
                  key={order.id}
                  className="rounded-xl bg-light-surface border border-light-outline-variant p-4 flex items-center justify-between"
                >
                  <div>
                    <span className="font-headline font-semibold">
                      Table {order.table?.tableNumber || 'Room'} · {order.orderNumber}
                    </span>
                    <p className="text-xs text-light-on-surface-variant">
                      {order.items.map((i) => `${i.quantity}× ${i.itemName}`).join(', ')}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isBusy(`serve-${order.id}`)}
                    onClick={() => markDelivered(order.id)}
                    className="px-4 py-2 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {isBusy(`serve-${order.id}`) ? 'Updating...' : 'Mark Served'}
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        <footer className="rounded-xl bg-light-surface-container-low border border-light-outline-variant py-2.5 text-center">
          <span className="font-mono text-xs text-light-on-surface-variant">
            BILLING HANDLED AT KITCHEN COUNTER
          </span>
        </footer>
      </div>
  );
}
