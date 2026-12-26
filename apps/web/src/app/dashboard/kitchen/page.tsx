'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/auth-context';
import { apiFetch } from '@/lib/api-client';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';
import { useActionLock } from '@/hooks/use-action-lock';

interface FoodOrderDto {
  id: string;
  orderNumber: string;
  source: string;
  status: string;
  subtotal: string | number;
  taxAmount: string | number;
  serviceChargeAmount?: string | number;
  totalAmount: string | number;
  paymentMode: string;
  paymentStatus: string;
  guestNotes?: string | null;
  createdAt?: string;
  room?: { roomNumber: string } | null;
  table?: { tableNumber: string } | null;
  items: Array<{ id: string; itemName: string; quantity: number; totalPrice: string | number }>;
  cancellationRequests?: Array<{
    id: string;
    reason: string;
    status: string;
  }>;
}

function getElapsedMinutes(createdAt?: string): number | null {
  if (!createdAt) return null;
  const diff = Date.now() - new Date(createdAt).getTime();
  if (!Number.isFinite(diff) || diff < 0) return 0;
  return Math.floor(diff / 60000);
}

export default function KitchenDisplayAndBillingPage() {
  const { selectedPropertyId } = useAuth();
  const [orders, setOrders] = useState<FoodOrderDto[]>([]);
  const [mainTab, setMainTab] = useState<'kds' | 'billing'>('kds');
  const [ticketFilter, setTicketFilter] = useState<'ALL' | 'ROOM' | 'TABLE'>('ALL');
  const [selectedBillOrder, setSelectedBillOrder] = useState<FoodOrderDto | null>(null);
  const [selectedPaidGroupOrders, setSelectedPaidGroupOrders] = useState<FoodOrderDto[] | null>(null);
  const [selectedUnpaidTable, setSelectedUnpaidTable] = useState<string | null>(null);
  const [hidePaidBills, setHidePaidBills] = useState(false);
  const [discountType, setDiscountType] = useState<'AMOUNT' | 'PERCENT'>('PERCENT');
  const [discountValue, setDiscountValue] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [cancelTicketId, setCancelTicketId] = useState<string | null>(null);
  const [ticketCancelReason, setTicketCancelReason] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const { runLocked, isBusy } = useActionLock();

  const loadOrders = useCallback(async () => {
    if (!selectedPropertyId) return;
    try {
      const res = await apiFetch<FoodOrderDto[]>(
        `/properties/${selectedPropertyId}/restaurant/orders`,
      );
      setOrders(res);
      setSelectedBillOrder((prev) => {
        if (prev) {
          const updated = res.find((o) => o.id === prev.id);
          if (updated) return updated;
        }
        return (
          res.find(
            (o) =>
              o.source !== 'ROOM_QR' &&
              o.status !== 'PENDING_WAITER' &&
              o.status !== 'CANCELLED' &&
              o.status !== 'REJECTED' &&
              o.paymentStatus !== 'PAID',
          ) ||
          res.find(
            (o) =>
              o.source !== 'ROOM_QR' &&
              o.status !== 'PENDING_WAITER' &&
              o.status !== 'CANCELLED' &&
              o.status !== 'REJECTED',
          ) ||
          null
        );
      });
      setSelectedUnpaidTable((prevTable) => {
        const unpaidTables = res.filter(
          (o) =>
            o.source !== 'ROOM_QR' &&
            o.status !== 'PENDING_WAITER' &&
            o.status !== 'CANCELLED' &&
            o.status !== 'REJECTED' &&
            o.paymentStatus !== 'PAID',
        );
        if (
          prevTable &&
          unpaidTables.some((o) => (o.table?.tableNumber || 'Counter') === prevTable)
        ) {
          return prevTable;
        }
        return unpaidTables[0] ? unpaidTables[0].table?.tableNumber || 'Counter' : null;
      });
    } catch {
      // ignore silent background errors
    }
  }, [selectedPropertyId]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  useAutoRefresh(loadOrders, 15000, Boolean(selectedPropertyId));

  async function updateStage(
    orderId: string,
    status: 'ACCEPTED' | 'PREPARING' | 'READY' | 'DELIVERED',
  ) {
    if (!selectedPropertyId) return;
    await runLocked(`stage-${orderId}`, async () => {
      try {
        await apiFetch(
          `/properties/${selectedPropertyId}/restaurant/orders/${orderId}/kitchen-status`,
          { method: 'PATCH', body: JSON.stringify({ status }) },
        );
        setToast(`Ticket updated to ${status}`);
        loadOrders();
      } catch (e) {
        setToast(e instanceof Error ? e.message : 'Failed to update ticket status');
      }
    });
  }

  async function settleMergedOrders(
    targetOrders: FoodOrderDto[],
    paymentMode: 'CASH' | 'ONLINE' | 'CARD' | 'UPI',
  ) {
    if (!selectedPropertyId || targetOrders.length === 0) return;
    const numericDiscount = Number(discountValue || 0);
    if (numericDiscount < 0) {
      setToast('Discount cannot be negative.');
      return;
    }
    if (discountType === 'PERCENT' && numericDiscount > 100) {
      setToast('Percentage discount cannot exceed 100%.');
      return;
    }
    const totalSub = targetOrders.reduce((s, o) => s + Number(o.subtotal), 0);
    const lockKey = `bill-group-${targetOrders.map((o) => o.id).join('-')}`;

    await runLocked(lockKey, async () => {
      try {
        let remainingFlatDiscount =
          discountType === 'AMOUNT' ? Math.min(totalSub, Math.max(0, numericDiscount)) : 0;

        const updatedOrders: FoodOrderDto[] = [];
        for (let idx = 0; idx < targetOrders.length; idx++) {
          const ord = targetOrders[idx];
          const ordSub = Number(ord.subtotal);
          let discPayload: Record<string, unknown> = {};

          if (numericDiscount > 0) {
            if (discountType === 'PERCENT') {
              discPayload = {
                discountType: 'PERCENT',
                discountValue: numericDiscount,
                discountReason: discountReason.trim() || undefined,
              };
            } else {
              const isLast = idx === targetOrders.length - 1;
              const share = isLast
                ? remainingFlatDiscount
                : totalSub > 0
                  ? Number(((ordSub / totalSub) * Math.min(totalSub, numericDiscount)).toFixed(2))
                  : 0;
              const clampedShare = Math.min(ordSub, Math.max(0, share));
              remainingFlatDiscount = Math.max(0, Number((remainingFlatDiscount - clampedShare).toFixed(2)));
              if (clampedShare > 0) {
                discPayload = {
                  discountType: 'AMOUNT',
                  discountValue: clampedShare,
                  discountReason: discountReason.trim() || undefined,
                };
              }
            }
          }

          const updated = await apiFetch<FoodOrderDto>(
            `/properties/${selectedPropertyId}/restaurant/orders/${ord.id}/kitchen-bill`,
            {
              method: 'POST',
              body: JSON.stringify({
                paymentMode,
                ...discPayload,
              }),
            },
          );
          updatedOrders.push(updated);
        }

        if (updatedOrders.length > 1) {
          setSelectedPaidGroupOrders(updatedOrders);
          setSelectedBillOrder(updatedOrders[updatedOrders.length - 1]);
        } else if (updatedOrders.length === 1) {
          setSelectedPaidGroupOrders(null);
          setSelectedBillOrder(updatedOrders[0]);
        }
        setSelectedUnpaidTable(null);
        setDiscountValue('');
        setDiscountReason('');
        setToast(
          `Settled ${targetOrders.length} order(s) via ${paymentMode}. Ready for thermal print.`,
        );
        loadOrders();
      } catch (e) {
        setToast(e instanceof Error ? e.message : 'Failed to settle counter bill');
      }
    });
  }

  async function requestCancel(orderId: string, customReason?: string) {
    const reasonToUse = (customReason ?? cancelReason).trim();
    if (!selectedPropertyId || reasonToUse.length < 3) {
      setToast('Enter a cancellation reason (at least 3 characters) first.');
      return;
    }
    await runLocked(`cancel-${orderId}`, async () => {
      try {
        await apiFetch(
          `/properties/${selectedPropertyId}/restaurant/orders/${orderId}/cancel-request`,
          { method: 'POST', body: JSON.stringify({ reason: reasonToUse }) },
        );
        setCancelReason('');
        setCancelTicketId(null);
        setTicketCancelReason('');
        setToast('Cancellation request sent to Super Admin.');
        loadOrders();
      } catch (e) {
        setToast(e instanceof Error ? e.message : 'Failed to request cancellation');
      }
    });
  }

  const kitchenTickets = orders.filter((o) =>
    ['SENT_TO_KITCHEN', 'ACCEPTED', 'PREPARING', 'READY'].includes(o.status),
  );
  const roomTicketsCount = kitchenTickets.filter((o) => o.source === 'ROOM_QR').length;
  const tableTicketsCount = kitchenTickets.filter((o) => o.source !== 'ROOM_QR').length;

  const visibleTickets = kitchenTickets.filter((o) => {
    if (ticketFilter === 'ROOM') return o.source === 'ROOM_QR';
    if (ticketFilter === 'TABLE') return o.source !== 'ROOM_QR';
    return true;
  });

  const restaurantBills = [...orders]
    .filter(
      (o) =>
        o.source !== 'ROOM_QR' &&
        o.status !== 'PENDING_WAITER' &&
        o.status !== 'CANCELLED' &&
        o.status !== 'REJECTED',
    )
    .sort((a, b) => {
      if (a.paymentStatus !== b.paymentStatus) {
        return a.paymentStatus === 'PAID' ? 1 : -1;
      }
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });

  const unpaidTableBillsCount = restaurantBills.filter(
    (b) => b.paymentStatus !== 'PAID',
  ).length;

  return (
    <div className="rounded-3xl bg-dark-background text-dark-on-background p-6 space-y-6 print:bg-white print:text-black print:p-0 print:rounded-none">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-dark-outline-variant pb-4 print:hidden">
        <div>
          <h1 className="font-headline text-2xl font-semibold text-dark-on-background">
            Kitchen Operations (KDS) &amp; Counter Billing
          </h1>
          <p className="font-mono text-xs text-dark-on-surface-variant">
            OBSIDIAN KDS · AUTO-REFRESH 15S · 58/80MM THERMAL READY
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full bg-dark-surface border border-dark-outline-variant p-1">
            <button
              type="button"
              onClick={() => setMainTab('kds')}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                mainTab === 'kds'
                  ? 'bg-dark-primary text-dark-on-primary'
                  : 'text-dark-on-surface-variant hover:text-dark-on-surface'
              }`}
            >
              Kitchen Display ({kitchenTickets.length})
            </button>
            <button
              type="button"
              onClick={() => setMainTab('billing')}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                mainTab === 'billing'
                  ? 'bg-dark-secondary text-dark-on-secondary'
                  : 'text-dark-on-surface-variant hover:text-dark-on-surface'
              }`}
            >
              Restaurant Counter Billing ({unpaidTableBillsCount} Unpaid)
            </button>
          </div>

          <button
            type="button"
            onClick={loadOrders}
            className="px-4 py-2 rounded-full bg-dark-surface border border-dark-outline-variant text-xs font-semibold text-dark-primary hover:border-dark-primary"
          >
            Refresh KDS
          </button>
        </div>
      </header>

      {toast && (
        <div className="rounded-xl bg-dark-surface-container border border-dark-primary px-4 py-2.5 text-sm text-dark-primary print:hidden">
          {toast}
        </div>
      )}

      {/* TAB 1: KITCHEN DISPLAY (COOKING QUEUE) */}
      {mainTab === 'kds' && (
        <section className="space-y-4 print:hidden">
          {/* Sub-filter Pills */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setTicketFilter('ALL')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                  ticketFilter === 'ALL'
                    ? 'bg-dark-surface-container border-dark-primary text-dark-primary'
                    : 'bg-dark-surface border-dark-outline-variant text-dark-on-surface-variant'
                }`}
              >
                All Active ({kitchenTickets.length})
              </button>
              <button
                type="button"
                onClick={() => setTicketFilter('ROOM')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                  ticketFilter === 'ROOM'
                    ? 'bg-dark-primary/15 border-dark-primary text-dark-primary'
                    : 'bg-dark-surface border-dark-outline-variant text-dark-on-surface-variant'
                }`}
              >
                Room Orders ({roomTicketsCount})
              </button>
              <button
                type="button"
                onClick={() => setTicketFilter('TABLE')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                  ticketFilter === 'TABLE'
                    ? 'bg-muted-copper/20 border-muted-copper text-amber'
                    : 'bg-dark-surface border-dark-outline-variant text-dark-on-surface-variant'
                }`}
              >
                Table Orders ({tableTicketsCount})
              </button>
            </div>

            <p className="text-xs text-dark-on-surface-variant">
              Room bills settle at Reception Folios · Table bills settle in Counter Billing tab.
            </p>
          </div>

          {visibleTickets.length === 0 ? (
            <div className="rounded-2xl bg-dark-surface border border-dark-outline-variant p-10 text-center text-sm text-dark-on-surface-variant">
              No active kitchen tickets in this queue right now.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {visibleTickets.map((ticket) => {
                const isRoom = ticket.source === 'ROOM_QR';
                const elapsed = getElapsedMinutes(ticket.createdAt);
                const timerColor =
                  elapsed !== null && elapsed >= 15
                    ? 'text-error'
                    : elapsed !== null && elapsed >= 10
                      ? 'text-dark-secondary'
                      : 'text-dark-on-surface-variant';

                return (
                  <article
                    key={ticket.id}
                    className={`rounded-2xl bg-dark-surface border p-4 flex flex-col justify-between gap-3 ${
                      isRoom ? 'border-dark-primary/35' : 'border-muted-copper/45'
                    }`}
                  >
                    <div className="space-y-3">
                      {/* Card Header */}
                      <div className="flex items-start justify-between gap-2 border-b border-dark-outline-variant pb-2.5">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-2.5 py-0.5 rounded-full font-mono text-xs font-semibold ${
                                isRoom
                                  ? 'bg-dark-primary text-dark-on-primary'
                                  : 'bg-muted-copper text-white'
                              }`}
                            >
                              {ticket.room
                                ? `ROOM ${ticket.room.roomNumber}`
                                : `TABLE ${ticket.table?.tableNumber}`}
                            </span>
                            <span className="font-mono text-[11px] text-dark-on-surface-variant">
                              {ticket.orderNumber}
                            </span>
                          </div>
                          <div className="font-mono text-[10px] uppercase tracking-wider text-dark-on-surface-variant">
                            {isRoom ? 'Billed at Reception Folio' : 'Bill at Kitchen Counter'}
                          </div>
                        </div>

                        <div className="text-right">
                          <span className="block font-mono text-xs font-semibold text-dark-secondary">
                            {ticket.status}
                          </span>
                          {elapsed !== null && (
                            <span className={`font-mono text-[11px] ${timerColor}`}>
                              {elapsed}m ago
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Items */}
                      <ul className="space-y-1.5 text-sm">
                        {ticket.items.map((item) => (
                          <li key={item.id} className="flex justify-between">
                            <span className="font-medium">
                              {item.quantity}× {item.itemName}
                            </span>
                          </li>
                        ))}
                      </ul>

                      {ticket.guestNotes && (
                        <div className="rounded-lg bg-dark-surface-container-low border border-dark-outline-variant px-2.5 py-1.5 text-xs text-dark-on-surface-variant">
                          Note: {ticket.guestNotes}
                        </div>
                      )}

                      {ticket.cancellationRequests?.[0]?.status === 'PENDING' && (
                        <div className="rounded-lg bg-amber/20 border border-amber/60 px-2.5 py-2 text-xs text-amber space-y-0.5">
                          <div className="font-semibold">
                            Cancellation Requested — Waiting for Admin Approval
                          </div>
                          <div className="text-[11px] opacity-90">
                            {ticket.cancellationRequests[0].reason}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Clear 1-Step Primary Action + Cancel */}
                    <div className="space-y-2 pt-2 border-t border-dark-outline-variant">
                      {ticket.status === 'SENT_TO_KITCHEN' && (
                        <button
                          type="button"
                          disabled={isBusy(`stage-${ticket.id}`)}
                          onClick={() => updateStage(ticket.id, 'ACCEPTED')}
                          className="w-full py-2.5 rounded-xl bg-dark-surface-container border border-dark-primary/50 text-dark-primary text-xs font-semibold hover:bg-dark-primary/15 disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          {isBusy(`stage-${ticket.id}`) ? 'Updating...' : '1. Accept Order'}
                        </button>
                      )}
                      {ticket.status === 'ACCEPTED' && (
                        <button
                          type="button"
                          disabled={isBusy(`stage-${ticket.id}`)}
                          onClick={() => updateStage(ticket.id, 'PREPARING')}
                          className="w-full py-2.5 rounded-xl bg-dark-secondary text-dark-on-secondary text-xs font-semibold hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          {isBusy(`stage-${ticket.id}`) ? 'Updating...' : '2. Start Preparing'}
                        </button>
                      )}
                      {ticket.status === 'PREPARING' && (
                        <button
                          type="button"
                          disabled={isBusy(`stage-${ticket.id}`)}
                          onClick={() => updateStage(ticket.id, 'READY')}
                          className="w-full py-2.5 rounded-xl bg-dark-primary text-dark-on-primary text-xs font-semibold hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          {isBusy(`stage-${ticket.id}`) ? 'Updating...' : '3. Mark Food Ready'}
                        </button>
                      )}
                      {ticket.status === 'READY' && (
                        <button
                          type="button"
                          disabled={isBusy(`stage-${ticket.id}`)}
                          onClick={() => updateStage(ticket.id, 'DELIVERED')}
                          className="w-full py-2.5 rounded-xl border border-dark-primary text-dark-primary text-xs font-semibold hover:bg-dark-primary/10 disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          {isBusy(`stage-${ticket.id}`)
                            ? 'Updating...'
                            : '4. Mark Delivered (Clear Ticket)'}
                        </button>
                      )}

                      {ticket.status !== 'READY' &&
                        (ticket.cancellationRequests?.[0]?.status === 'PENDING' ? (
                          <button
                            type="button"
                            disabled
                            className="w-full py-1.5 rounded-lg border border-amber/50 bg-amber/10 text-amber text-[11px] font-semibold cursor-not-allowed"
                          >
                            Cancellation Pending (Admin)
                          </button>
                        ) : cancelTicketId === ticket.id ? (
                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              value={ticketCancelReason}
                              onChange={(e) => setTicketCancelReason(e.target.value)}
                              placeholder="Cancel reason..."
                              className="flex-1 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant px-2.5 py-1 text-xs text-dark-on-surface"
                            />
                            <button
                              type="button"
                              onClick={() => requestCancel(ticket.id, ticketCancelReason)}
                              className="px-2.5 py-1 rounded-lg bg-error text-white text-xs font-semibold"
                            >
                              Send
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCancelTicketId(null);
                                setTicketCancelReason('');
                              }}
                              className="px-2 py-1 rounded-lg border border-dark-outline-variant text-xs"
                            >
                              ✕
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelTicketId(ticket.id);
                              setTicketCancelReason('');
                            }}
                            className="w-full py-1.5 rounded-lg border border-error/40 text-error text-[11px] font-semibold hover:bg-error/10"
                          >
                            Request Cancel (Admin Approval)
                          </button>
                        ))}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: RESTAURANT COUNTER BILLING (58MM/80MM) */}
      {mainTab === 'billing' && (() => {
        const unpaidOrders = restaurantBills.filter((b) => b.paymentStatus !== 'PAID');
        const paidOrders = restaurantBills.filter((b) => b.paymentStatus === 'PAID');

        const unpaidGroupsMap = new Map<
          string,
          {
            tableNumber: string;
            orders: FoodOrderDto[];
            subtotal: number;
            taxAmount: number;
            serviceChargeAmount: number;
            totalAmount: number;
          }
        >();
        for (const o of unpaidOrders) {
          const tKey = o.table?.tableNumber || 'Counter';
          const existing = unpaidGroupsMap.get(tKey);
          if (existing) {
            existing.orders.push(o);
            existing.subtotal += Number(o.subtotal);
            existing.taxAmount += Number(o.taxAmount);
            existing.serviceChargeAmount += Number(o.serviceChargeAmount || 0);
            existing.totalAmount += Number(o.totalAmount);
          } else {
            unpaidGroupsMap.set(tKey, {
              tableNumber: tKey,
              orders: [o],
              subtotal: Number(o.subtotal),
              taxAmount: Number(o.taxAmount),
              serviceChargeAmount: Number(o.serviceChargeAmount || 0),
              totalAmount: Number(o.totalAmount),
            });
          }
        }
        const unpaidGroups = Array.from(unpaidGroupsMap.values());

        // Group paid orders by table + settlement minute so merged table bills stay grouped
        const paidGroupsMap = new Map<
          string,
          {
            key: string;
            tableNumber: string;
            orders: FoodOrderDto[];
            totalAmount: number;
            paymentMode: string;
            timestamp: string;
          }
        >();
        for (const o of paidOrders) {
          const tNum = o.table?.tableNumber || 'Counter';
          const rawTs = (o as any).updatedAt || o.createdAt || '';
          const minuteKey = rawTs.slice(0, 16);
          const gKey = `${tNum}__${o.paymentMode || ''}__${minuteKey}`;
          const existing = paidGroupsMap.get(gKey);
          if (existing) {
            existing.orders.push(o);
            existing.totalAmount += Number(o.totalAmount);
          } else {
            paidGroupsMap.set(gKey, {
              key: gKey,
              tableNumber: tNum,
              orders: [o],
              totalAmount: Number(o.totalAmount),
              paymentMode: o.paymentMode || 'PAID',
              timestamp: rawTs,
            });
          }
        }
        const paidGroups = Array.from(paidGroupsMap.values());

        const activeGroup = selectedUnpaidTable
          ? unpaidGroups.find((g) => g.tableNumber === selectedUnpaidTable) || null
          : null;
        const activeOrders: FoodOrderDto[] = activeGroup
          ? activeGroup.orders
          : selectedPaidGroupOrders && selectedPaidGroupOrders.length > 0
            ? selectedPaidGroupOrders
            : selectedBillOrder
              ? [selectedBillOrder]
              : [];

        const mergedItemsMap = new Map<
          string,
          { itemName: string; quantity: number; totalPrice: number }
        >();
        for (const ord of activeOrders) {
          for (const it of ord.items) {
            const prev = mergedItemsMap.get(it.itemName);
            if (prev) {
              prev.quantity += it.quantity;
              prev.totalPrice += Number(it.totalPrice);
            } else {
              mergedItemsMap.set(it.itemName, {
                itemName: it.itemName,
                quantity: it.quantity,
                totalPrice: Number(it.totalPrice),
              });
            }
          }
        }
        const mergedItems = Array.from(mergedItemsMap.values());
        const isGroupPaid =
          activeOrders.length > 0 && activeOrders.every((o) => o.paymentStatus === 'PAID');
        const activeTableLabel = activeGroup
          ? activeGroup.tableNumber
          : selectedBillOrder?.table?.tableNumber || 'Counter';
        const activeSubtotal = activeOrders.reduce((s, o) => s + Number(o.subtotal), 0);
        const activeTax = activeOrders.reduce((s, o) => s + Number(o.taxAmount), 0);
        const activeSvc = activeOrders.reduce((s, o) => s + Number(o.serviceChargeAmount || 0), 0);
        const activeTotal = activeOrders.reduce((s, o) => s + Number(o.totalAmount), 0);

        return (
        <section className="space-y-4">
          <div className="rounded-xl bg-dark-surface border border-dark-outline-variant px-4 py-3 text-xs text-dark-on-surface-variant print:hidden">
            <strong className="text-dark-secondary">Merged Table Billing:</strong> All unpaid orders
            for the same table are automatically combined into one bill. Room orders (e.g., ROOM 304)
            settle on the Reception Folio.
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start print:block">
            {/* Left 6 Cols: Unpaid Tables + Separate Paid Bills Section */}
            <div className="lg:col-span-6 space-y-5 print:hidden">
              <div className="space-y-2.5">
                <h2 className="font-headline text-base font-semibold">
                  Unpaid Tables ({unpaidGroups.length})
                </h2>

                {unpaidGroups.length === 0 ? (
                  <div className="rounded-2xl bg-dark-surface border border-dark-outline-variant p-6 text-center text-sm text-dark-on-surface-variant">
                    No unpaid table bills right now.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                    {unpaidGroups.map((grp) => {
                      const isSelected = activeGroup?.tableNumber === grp.tableNumber;
                      const itemMap = new Map<string, number>();
                      grp.orders.forEach((o) =>
                        o.items.forEach((i) =>
                          itemMap.set(i.itemName, (itemMap.get(i.itemName) || 0) + i.quantity),
                        ),
                      );
                      const summaryText = Array.from(itemMap.entries())
                        .map(([name, qty]) => `${qty}× ${name}`)
                        .join(', ');

                      return (
                        <button
                          key={`grp-${grp.tableNumber}`}
                          type="button"
                          onClick={() => {
                            setSelectedUnpaidTable(grp.tableNumber);
                            setSelectedBillOrder(grp.orders[0]);
                          }}
                          className={`w-full text-left rounded-2xl border p-4 transition-colors flex items-center justify-between gap-3 ${
                            isSelected
                              ? 'bg-dark-surface-container border-dark-primary'
                              : 'bg-dark-surface border-dark-outline-variant hover:border-dark-primary/50'
                          }`}
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="px-2.5 py-0.5 rounded-full bg-muted-copper text-white font-mono text-xs font-semibold">
                                TABLE {grp.tableNumber}
                              </span>
                              <span className="font-mono text-xs text-dark-primary font-semibold">
                                {grp.orders.length} {grp.orders.length === 1 ? 'Order' : 'Orders'} Merged
                              </span>
                              {(() => {
                                const pendingCount = grp.orders.filter(
                                  (o) => o.status !== 'DELIVERED',
                                ).length;
                                return pendingCount === 0 ? (
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-900/50 text-emerald-300 font-mono text-[10px] font-semibold">
                                    All Delivered
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-900/50 text-amber-300 font-mono text-[10px] font-semibold">
                                    {pendingCount} Pending Delivery
                                  </span>
                                );
                              })()}
                            </div>
                            <p className="text-xs text-dark-on-surface-variant">
                              {summaryText}
                              {grp.orders[0]?.createdAt && (
                                <span className="ml-2 text-[11px] opacity-80">
                                  ·{' '}
                                  {new Date(grp.orders[0].createdAt).toLocaleString('en-IN', {
                                    day: '2-digit',
                                    month: 'short',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                    hour12: true,
                                  })}
                                </span>
                              )}
                            </p>
                          </div>

                          <div className="text-right shrink-0 space-y-1">
                            <div className="font-mono text-sm font-semibold text-dark-primary">
                              ₹{grp.totalAmount.toFixed(2)}
                            </div>
                            <span className="inline-block px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold bg-dark-secondary/20 text-dark-secondary">
                              UNPAID
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Separate Paid Bills Section with Hide/Show Toggle */}
              <div className="rounded-2xl bg-dark-surface/60 border border-dark-outline-variant p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-headline text-sm font-semibold text-dark-on-surface">
                    Paid / Settled Bills ({paidOrders.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => setHidePaidBills((prev) => !prev)}
                    className="px-3 py-1 rounded-full border border-dark-outline-variant bg-dark-surface text-xs font-semibold text-dark-primary hover:border-dark-primary"
                  >
                    {hidePaidBills ? 'Show Paid Bills' : 'Hide Paid Bills'}
                  </button>
                </div>

                {!hidePaidBills && (
                  paidGroups.length === 0 ? (
                    <p className="text-xs text-dark-on-surface-variant">
                      No paid bills recorded yet.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
                      {paidGroups.map((pg) => {
                        const isSelected =
                          !activeGroup &&
                          ((selectedPaidGroupOrders &&
                            selectedPaidGroupOrders.length === pg.orders.length &&
                            selectedPaidGroupOrders[0]?.id === pg.orders[0]?.id) ||
                            (!selectedPaidGroupOrders && selectedBillOrder?.id === pg.orders[0]?.id));
                        return (
                          <button
                            key={pg.key}
                            type="button"
                            onClick={() => {
                              setSelectedUnpaidTable(null);
                              setSelectedPaidGroupOrders(pg.orders.length > 1 ? pg.orders : null);
                              setSelectedBillOrder(pg.orders[0]);
                            }}
                            className={`w-full text-left rounded-xl border p-3.5 transition-colors flex items-center justify-between gap-3 opacity-85 ${
                              isSelected
                                ? 'bg-dark-surface-container border-dark-primary opacity-100'
                                : 'bg-dark-surface border-dark-outline-variant hover:border-dark-primary/50'
                            }`}
                          >
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="px-2 py-0.5 rounded-full bg-dark-surface-container font-mono text-[11px] font-semibold">
                                  TABLE {pg.tableNumber}
                                </span>
                                {pg.orders.length > 1 && (
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-900/50 text-emerald-300 text-[10px] font-semibold">
                                    {pg.orders.length} Merged
                                  </span>
                                )}
                                <span className="font-mono text-xs text-dark-on-surface">
                                  {pg.orders.map((o) => o.orderNumber).join(' + ')}
                                </span>
                              </div>
                              <p className="text-[11px] text-dark-on-surface-variant">
                                Paid via {pg.paymentMode}
                                {pg.timestamp && (
                                  <span>
                                    {' · '}
                                    {new Date(pg.timestamp).toLocaleString('en-IN', {
                                      day: '2-digit',
                                      month: 'short',
                                      year: 'numeric',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                      hour12: true,
                                    })}
                                  </span>
                                )}
                              </p>
                            </div>
                            <div className="text-right shrink-0 space-y-1">
                              <div className="font-mono text-xs font-semibold text-dark-primary">
                                ₹{pg.totalAmount.toFixed(2)}
                              </div>
                              <span className="inline-block px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold bg-success/20 text-dark-primary">
                                PAID
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )
                )}
              </div>
            </div>

            {/* Right 6 Cols: Tiny 58mm/80mm Thermal Receipt + Payment Settlement */}
            <div className="lg:col-span-6 rounded-2xl bg-dark-surface border border-dark-outline-variant p-5 space-y-4 print:bg-white print:border-0 print:p-0">
              {activeOrders.length === 0 ? (
                <p className="text-sm text-dark-on-surface-variant text-center py-8 print:hidden">
                  Select a table on the left to view its merged 58mm/80mm receipt and settle payment.
                </p>
              ) : (
                <div className="space-y-4">
                  {/* Tiny 58mm/80mm Thermal Receipt Preview */}
                  <div className="mx-auto max-w-[260px] rounded-lg bg-white text-slate-900 p-4 font-mono text-xs space-y-2 shadow print:shadow-none print:max-w-[280px]">
                    <div className="text-center border-b border-dashed border-slate-400 pb-2">
                      <div className="font-bold text-sm">GRAND HORIZON</div>
                      <div>KITCHEN COUNTER BILL</div>
                      <div>Table {activeTableLabel}</div>
                      <div className="text-[10px] text-slate-600 break-words">
                        {activeOrders.map((o) => o.orderNumber).join(', ')}
                      </div>
                      {((activeOrders[0] as any)?.updatedAt || activeOrders[0]?.createdAt) && (
                        <div className="text-[10px] text-slate-500">
                          {new Date(
                            (activeOrders[0] as any)?.updatedAt || activeOrders[0]?.createdAt,
                          ).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                            hour12: true,
                          })}
                        </div>
                      )}
                    </div>
                    <div className="space-y-1 border-b border-dashed border-slate-400 pb-2">
                      {mergedItems.map((i) => (
                        <div key={i.itemName} className="flex justify-between">
                          <span>
                            {i.quantity}x {i.itemName}
                          </span>
                          <span>₹{i.totalPrice.toFixed(2)}</span>
                        </div>
                      ))}
                    </div>
                    {(() => {
                      const rawSubtotal = activeSubtotal;
                      const savedDiscount = activeOrders.reduce((s, o) => {
                        const m = (o as any).guestNotes?.match(/\[Discount:\s*₹([\d.]+)/i);
                        return s + (m ? Number(m[1]) : 0);
                      }, 0);
                      const savedDiscountReason =
                        activeOrders
                          .map((o) => {
                            const m = (o as any).guestNotes?.match(
                              /\[Discount:\s*₹[\d.]+\s*\(([^)]+)\)\]/i,
                            );
                            return m ? m[1].trim() : '';
                          })
                          .find(Boolean) || '';
                      const displayDiscountReason = isGroupPaid
                        ? savedDiscountReason
                        : discountReason.trim();
                      const previewVal = Number(discountValue || 0);
                      const liveDiscount =
                        !isGroupPaid && previewVal > 0
                          ? discountType === 'PERCENT'
                            ? Math.min(rawSubtotal, (rawSubtotal * Math.min(100, previewVal)) / 100)
                            : Math.min(rawSubtotal, Math.max(0, previewVal))
                          : savedDiscount;
                      const impliedGstPct = rawSubtotal > 0 ? (activeTax / rawSubtotal) * 100 : 5;
                      const discountedSub = Math.max(0, rawSubtotal - liveDiscount);
                      const liveTax =
                        !isGroupPaid && liveDiscount > 0
                          ? (discountedSub * impliedGstPct) / 100
                          : activeTax;
                      const liveTotal =
                        !isGroupPaid && liveDiscount > 0
                          ? discountedSub + liveTax + activeSvc
                          : activeTotal;

                      return (
                        <div className="space-y-0.5 text-[11px]">
                          <div className="flex justify-between">
                            <span>Subtotal</span>
                            <span>₹{rawSubtotal.toFixed(2)}</span>
                          </div>
                          {liveDiscount > 0 && (
                            <div className="flex justify-between text-emerald-700 font-semibold">
                              <span>
                                Discount
                                {displayDiscountReason ? ` (${displayDiscountReason})` : ''}
                              </span>
                              <span>-₹{liveDiscount.toFixed(2)}</span>
                            </div>
                          )}
                          <div className="flex justify-between">
                            <span>GST</span>
                            <span>₹{liveTax.toFixed(2)}</span>
                          </div>
                          {activeSvc > 0 && (
                            <div className="flex justify-between">
                              <span>Service Charge</span>
                              <span>₹{activeSvc.toFixed(2)}</span>
                            </div>
                          )}
                          <div className="flex justify-between font-bold text-xs pt-1">
                            <span>TOTAL</span>
                            <span>₹{liveTotal.toFixed(2)}</span>
                          </div>
                        </div>
                      );
                    })()}
                    <div className="text-center pt-2 border-t border-dashed border-slate-400 text-[10px]">
                      Status: {isGroupPaid ? `PAID (${activeOrders[0]?.paymentMode})` : 'UNPAID'}
                    </div>
                  </div>

                  {/* Discount Add-on (Before Settlement) */}
                  {!isGroupPaid && (
                    <div className="rounded-xl bg-dark-surface-container border border-dark-outline-variant p-3 space-y-2 print:hidden">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-dark-primary">
                          Counter Discount (Optional)
                        </span>
                        <div className="inline-flex rounded-full bg-dark-surface border border-dark-outline-variant p-0.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setDiscountType('PERCENT')}
                            className={`px-2.5 py-0.5 rounded-full font-semibold ${
                              discountType === 'PERCENT'
                                ? 'bg-dark-primary text-dark-on-primary'
                                : 'text-dark-on-surface-variant'
                            }`}
                          >
                            % Off
                          </button>
                          <button
                            type="button"
                            onClick={() => setDiscountType('AMOUNT')}
                            className={`px-2.5 py-0.5 rounded-full font-semibold ${
                              discountType === 'AMOUNT'
                                ? 'bg-dark-primary text-dark-on-primary'
                                : 'text-dark-on-surface-variant'
                            }`}
                          >
                            ₹ Flat
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="number"
                          min="0"
                          max={discountType === 'PERCENT' ? 100 : activeSubtotal}
                          step="0.01"
                          placeholder={
                            discountType === 'PERCENT'
                              ? 'Discount % (e.g. 10)'
                              : 'Discount ₹ (e.g. 50)'
                          }
                          value={discountValue}
                          onChange={(e) => setDiscountValue(e.target.value)}
                          className="rounded-lg bg-dark-surface border border-dark-outline-variant px-3 py-1.5 text-xs font-mono"
                        />
                        <input
                          type="text"
                          placeholder="Reason (e.g. VIP, Courtesy)"
                          value={discountReason}
                          onChange={(e) => setDiscountReason(e.target.value)}
                          className="rounded-lg bg-dark-surface border border-dark-outline-variant px-3 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                  )}

                  {/* Cash / UPI / Card / Online Settlement */}
                  {!isGroupPaid && (() => {
                    const undelivered = activeOrders.filter((o) => o.status !== 'DELIVERED');
                    const settlementLocked = undelivered.length > 0;
                    return (
                      <div className="space-y-2.5 print:hidden">
                        {settlementLocked && (
                          <div className="rounded-xl border border-amber-500/40 bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-200">
                            <span className="font-semibold">Settlement locked:</span>{' '}
                            {undelivered.length} order(s) not yet delivered (
                            {undelivered
                              .map((o) => `${o.orderNumber}: ${o.status.replace(/_/g, ' ')}`)
                              .join(', ')}
                            ). Mark delivered in KDS/Waiter before collecting payment.
                          </div>
                        )}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <button
                            type="button"
                            disabled={settlementLocked}
                            onClick={() => settleMergedOrders(activeOrders, 'CASH')}
                            className="py-2 rounded-xl bg-dark-surface-container border border-dark-outline-variant text-xs font-semibold hover:border-dark-primary disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            Enter Cash
                          </button>
                          <button
                            type="button"
                            disabled={settlementLocked}
                            onClick={() => settleMergedOrders(activeOrders, 'UPI')}
                            className="py-2 rounded-xl bg-dark-surface-container border border-dark-outline-variant text-xs font-semibold hover:border-dark-primary disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            UPI / QR
                          </button>
                          <button
                            type="button"
                            disabled={settlementLocked}
                            onClick={() => settleMergedOrders(activeOrders, 'CARD')}
                            className="py-2 rounded-xl bg-dark-surface-container border border-dark-outline-variant text-xs font-semibold hover:border-dark-primary disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            Card
                          </button>
                          <button
                            type="button"
                            disabled={settlementLocked}
                            onClick={() => settleMergedOrders(activeOrders, 'ONLINE')}
                            className="py-2 rounded-xl bg-dark-surface-container border border-dark-outline-variant text-xs font-semibold hover:border-dark-primary disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            Confirm Online
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="w-full py-3 rounded-full bg-dark-primary text-dark-on-primary text-sm font-semibold print:hidden"
                  >
                    Generate &amp; Print Tiny Thermal Bill (58mm/80mm)
                  </button>

                  {selectedBillOrder &&
                    selectedBillOrder.status !== 'READY' &&
                    selectedBillOrder.status !== 'DELIVERED' &&
                    (selectedBillOrder.cancellationRequests?.[0]?.status === 'PENDING' ? (
                      <div className="rounded-xl bg-amber/20 border border-amber/60 px-3 py-2 text-xs text-amber print:hidden">
                        <div className="font-semibold">
                          Cancellation Requested — Waiting for Admin Approval
                        </div>
                        <div className="text-[11px] opacity-90">
                          {selectedBillOrder.cancellationRequests[0].reason}
                        </div>
                      </div>
                    ) : (
                      <div className="pt-2 border-t border-dark-outline-variant flex gap-2 print:hidden">
                        <input
                          type="text"
                          value={cancelReason}
                          onChange={(e) => setCancelReason(e.target.value)}
                          placeholder="Reason to cancel order…"
                          className="flex-1 rounded-full bg-dark-surface-container-low border border-dark-outline-variant px-3 py-1.5 text-xs text-dark-on-surface"
                        />
                        <button
                          type="button"
                          onClick={() => requestCancel(selectedBillOrder.id)}
                          className="px-3 py-1.5 rounded-full border border-error text-error text-xs font-semibold"
                        >
                          Request Cancel
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        </section>
        );
      })()}
    </div>
  );
}
