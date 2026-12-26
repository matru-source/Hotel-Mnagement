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
  const [dishSearch, setDishSearch] = useState('');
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
    <div className={`max-w-7xl mx-auto space-y-5 ${tab === 'direct' ? 'pb-24 sm:pb-8' : ''}`}>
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

        {tab === 'direct' && (() => {
          const dq = dishSearch.trim().toLowerCase();
          const filteredMenu = menu.filter((m) => !dq || m.name.toLowerCase().includes(dq));
          const selectedEntries = Object.entries(directQty).filter(([, q]) => q > 0);
          const totalItems = selectedEntries.reduce((s, [, q]) => s + q, 0);
          const totalPrice = selectedEntries.reduce((s, [id, q]) => {
            const dish = menu.find((m) => m.id === id);
            return s + (dish ? Number(dish.price) * q : 0);
          }, 0);
          const activeTableObj = tables.find((t) => t.id === selectedTableId);

          return (
          <div className="space-y-4 pb-24 md:pb-0">
            <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase text-light-on-surface-variant">
                  Select Table
                </span>
                {activeTableObj && (
                  <span className="text-xs font-mono font-semibold text-light-primary">
                    Table {activeTableObj.tableNumber}
                  </span>
                )}
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-6 sm:overflow-visible">
                {tables.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTableId(t.id)}
                    className={`shrink-0 min-w-[64px] min-h-[44px] px-3 py-2 rounded-xl font-mono text-xs font-semibold transition-colors ${
                      selectedTableId === t.id
                        ? 'bg-light-primary text-light-on-primary shadow-sm'
                        : 'bg-light-surface-container-low border border-light-outline-variant'
                    }`}
                  >
                    {t.tableNumber}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="search"
                placeholder="Search dish name..."
                value={dishSearch}
                onChange={(e) => setDishSearch(e.target.value)}
                className="w-full min-h-[44px] rounded-full border border-light-outline-variant bg-light-surface px-4 py-2 text-sm focus:outline-none focus:border-light-primary"
              />
              {totalItems > 0 && (
                <button
                  type="button"
                  onClick={() => setDirectQty({})}
                  className="shrink-0 min-h-[44px] px-4 rounded-full border border-red-200 bg-red-50 text-red-700 text-xs font-semibold"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredMenu.map((item) => {
                const count = directQty[item.id] || 0;
                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl bg-light-surface border p-3.5 flex items-center justify-between gap-3 transition-colors ${
                      count > 0
                        ? 'border-light-primary bg-light-primary/5'
                        : 'border-light-outline-variant'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-headline text-sm font-semibold truncate">
                        {item.name}
                      </div>
                      <div className="font-mono text-xs font-semibold text-light-primary mt-0.5">
                        ₹{Number(item.price).toFixed(0)}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {count > 0 ? (
                        <>
                          <button
                            type="button"
                            aria-label={`Remove ${item.name}`}
                            onClick={() =>
                              setDirectQty((prev) => ({
                                ...prev,
                                [item.id]: Math.max(0, (prev[item.id] || 0) - 1),
                              }))
                            }
                            className="w-10 h-10 rounded-full border border-light-outline-variant bg-light-surface text-base font-bold flex items-center justify-center active:scale-95"
                          >
                            −
                          </button>
                          <span className="w-7 text-center font-mono text-sm font-bold">
                            {count}
                          </span>
                          <button
                            type="button"
                            aria-label={`Add ${item.name}`}
                            onClick={() =>
                              setDirectQty((prev) => ({
                                ...prev,
                                [item.id]: (prev[item.id] || 0) + 1,
                              }))
                            }
                            className="w-10 h-10 rounded-full bg-light-primary text-light-on-primary text-base font-bold flex items-center justify-center active:scale-95"
                          >
                            +
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setDirectQty((prev) => ({
                              ...prev,
                              [item.id]: 1,
                            }))
                          }
                          className="min-h-[42px] px-4 rounded-full border border-light-outline-variant bg-light-surface-container-low text-xs font-semibold hover:border-light-primary active:scale-95"
                        >
                          + Add
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Sticky Mobile Bottom Cart Bar */}
            <div className="fixed bottom-0 inset-x-0 z-30 border-t border-light-outline-variant bg-light-surface/95 backdrop-blur-md p-3 shadow-lg md:static md:rounded-2xl md:border md:p-4 md:shadow-none">
              <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
                <div className="text-xs">
                  <div className="font-semibold text-light-on-surface">
                    Table {activeTableObj?.tableNumber || '—'} · {totalItems}{' '}
                    {totalItems === 1 ? 'item' : 'items'}
                  </div>
                  <div className="font-mono text-sm font-bold text-light-primary">
                    ₹{totalPrice.toFixed(2)}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={totalItems === 0 || isBusy('direct-order')}
                  onClick={sendDirectOrder}
                  className="min-h-[46px] px-6 rounded-full bg-light-primary text-light-on-primary text-sm font-semibold transition-opacity disabled:opacity-40 disabled:cursor-not-allowed active:scale-95"
                >
                  {isBusy('direct-order') ? 'Sending...' : 'Send to Kitchen'}
                </button>
              </div>
            </div>
          </div>
          );
        })()}

        {tab === 'ready' && (
          <div className="space-y-3">
            {readyOrders.length === 0 ? (
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-8 text-center text-sm text-light-on-surface-variant">
                No orders currently waiting for pickup.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {readyOrders.map((order) => (
                  <div
                    key={order.id}
                    className="rounded-2xl bg-light-surface border border-light-outline-variant p-4 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-headline text-base font-semibold">
                          Table {order.table?.tableNumber || 'Room'}
                        </span>
                        <span className="font-mono text-xs text-light-on-surface-variant">
                          {order.orderNumber}
                        </span>
                      </div>
                      <p className="text-xs text-light-on-surface-variant mt-1">
                        {order.items.map((i) => `${i.quantity}× ${i.itemName}`).join(', ')}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isBusy(`serve-${order.id}`)}
                      onClick={() => markDelivered(order.id)}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold disabled:opacity-45 disabled:cursor-not-allowed active:scale-95"
                    >
                      {isBusy(`serve-${order.id}`) ? 'Updating...' : 'Mark Served'}
                    </button>
                  </div>
                ))}
              </div>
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
