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
  const [tab, setTab] = useState<'direct' | 'ready'>('direct');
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

  const readyOrders = sortOrders(orders.filter((o) => o.status === 'READY'));

  return (
    <div className="max-w-7xl mx-auto space-y-5">
        <header className="flex flex-col gap-3 border-b border-light-outline-variant pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-headline text-2xl font-semibold">Waiter Service</h1>
              <p className="font-mono text-xs text-light-on-surface-variant">
                THE CEDAR DINING ROOM Â· BILLING AT KITCHEN COUNTER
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

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setTab('direct')}
              className={`py-2 px-3 rounded-xl text-xs font-semibold ${
                tab === 'direct'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface border border-light-outline-variant'
              }`}
            >
              New Table Order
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
                        â‚¹{Number(item.price).toFixed(0)}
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
                      Table {order.table?.tableNumber || 'Room'} Â· {order.orderNumber}
                    </span>
                    <p className="text-xs text-light-on-surface-variant">
                      {order.items.map((i) => `${i.quantity}Ã— ${i.itemName}`).join(', ')}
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
