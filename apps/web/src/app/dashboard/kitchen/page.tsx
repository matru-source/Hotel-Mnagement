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

  async function settleCounterBill(
    orderId: string,
    paymentMode: 'CASH' | 'ONLINE' | 'CARD' | 'UPI',
  ) {
    if (!selectedPropertyId) return;
    const numericDiscount = Number(discountValue || 0);
    await runLocked(`bill-${orderId}`, async () => {
      try {
        const updated = await apiFetch<FoodOrderDto>(
          `/properties/${selectedPropertyId}/restaurant/orders/${orderId}/kitchen-bill`,
          {
            method: 'POST',
            body: JSON.stringify({
              paymentMode,
              ...(numericDiscount > 0
                ? {
                    discountType,
                    discountValue: numericDiscount,
                    discountReason: discountReason.trim() || undefined,
                  }
                : {}),
            }),
          },
        );
        setSelectedBillOrder(updated);
        setDiscountValue('');
        setDiscountReason('');
        setToast(`Bill settled via ${paymentMode}. Ready for thermal print.`);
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
      {mainTab === 'billing' && (
        <section className="space-y-4">
          <div className="rounded-xl bg-dark-surface border border-dark-outline-variant px-4 py-3 text-xs text-dark-on-surface-variant print:hidden">
            <strong className="text-dark-secondary">Restaurant Tables Only:</strong> Room orders
            (such as ROOM 304) are automatically billed on the guest&apos;s Reception Folio and do
            not need Kitchen billing.
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start print:block">
            {/* Left 6 Cols: Clickable Table Bills List */}
            <div className="lg:col-span-6 space-y-2.5 print:hidden">
              <h2 className="font-headline text-base font-semibold">
                Table Orders ({restaurantBills.length})
              </h2>

              {restaurantBills.length === 0 ? (
                <div className="rounded-2xl bg-dark-surface border border-dark-outline-variant p-8 text-center text-sm text-dark-on-surface-variant">
                  No restaurant table orders to bill yet. Confirm a Table QR order or create a
                  Direct Order in Waiter Service.
                </div>
              ) : (
                <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
                  {restaurantBills.map((b) => {
                    const isSelected = selectedBillOrder?.id === b.id;
                    const isPaid = b.paymentStatus === 'PAID';
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setSelectedBillOrder(b)}
                        className={`w-full text-left rounded-2xl border p-4 transition-colors flex items-center justify-between gap-3 ${
                          isSelected
                            ? 'bg-dark-surface-container border-dark-primary'
                            : 'bg-dark-surface border-dark-outline-variant hover:border-dark-primary/50'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded-full bg-muted-copper text-white font-mono text-xs font-semibold">
                              TABLE {b.table?.tableNumber}
                            </span>
                            <span className="font-mono text-xs text-dark-on-surface">
                              {b.orderNumber}
                            </span>
                          </div>
                          <p className="text-xs text-dark-on-surface-variant">
                            {b.items.map((i) => `${i.quantity}× ${i.itemName}`).join(', ')}
                          </p>
                        </div>

                        <div className="text-right shrink-0 space-y-1">
                          <div className="font-mono text-sm font-semibold text-dark-primary">
                            ₹{Number(b.totalAmount).toFixed(2)}
                          </div>
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold ${
                              isPaid
                                ? 'bg-success/20 text-dark-primary'
                                : 'bg-dark-secondary/20 text-dark-secondary'
                            }`}
                          >
                            {b.paymentStatus}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right 6 Cols: Tiny 58mm/80mm Thermal Receipt + Payment Settlement */}
            <div className="lg:col-span-6 rounded-2xl bg-dark-surface border border-dark-outline-variant p-5 space-y-4 print:bg-white print:border-0 print:p-0">
              {!selectedBillOrder ? (
                <p className="text-sm text-dark-on-surface-variant text-center py-8 print:hidden">
                  Select a table order on the left to view its 58mm/80mm receipt and settle payment.
                </p>
              ) : (
                <div className="space-y-4">
                  {/* Tiny 58mm/80mm Thermal Receipt Preview */}
                  <div className="mx-auto max-w-[260px] rounded-lg bg-white text-slate-900 p-4 font-mono text-xs space-y-2 shadow print:shadow-none print:max-w-[280px]">
                    <div className="text-center border-b border-dashed border-slate-400 pb-2">
                      <div className="font-bold text-sm">GRAND HORIZON</div>
                      <div>KITCHEN COUNTER BILL</div>
                      <div>
                        {selectedBillOrder.orderNumber} · Table{' '}
                        {selectedBillOrder.table?.tableNumber}
                      </div>
                    </div>
                    <div className="space-y-1 border-b border-dashed border-slate-400 pb-2">
                      {selectedBillOrder.items.map((i) => (
                        <div key={i.id} className="flex justify-between">
                          <span>
                            {i.quantity}x {i.itemName}
                          </span>
                          <span>₹{Number(i.totalPrice).toFixed(2)}</span>
                        </div>
                      ))}
                    </div>
                    {(() => {
                      const rawSubtotal = Number(selectedBillOrder.subtotal);
                      const existingDiscountMatch = (selectedBillOrder as any).guestNotes?.match(
                        /\[Discount:\s*₹([\d.]+)(?:\s*\(([^)]+)\))?\]/i,
                      );
                      const savedDiscount = existingDiscountMatch
                        ? Number(existingDiscountMatch[1])
                        : 0;
                      const previewVal = Number(discountValue || 0);
                      const liveDiscount =
                        selectedBillOrder.paymentStatus !== 'PAID' && previewVal > 0
                          ? discountType === 'PERCENT'
                            ? Math.min(rawSubtotal, (rawSubtotal * Math.min(100, previewVal)) / 100)
                            : Math.min(rawSubtotal, Math.max(0, previewVal))
                          : savedDiscount;
                      const impliedGstPct =
                        rawSubtotal > 0
                          ? (Number(selectedBillOrder.taxAmount) / rawSubtotal) * 100
                          : 5;
                      const discountedSub = Math.max(0, rawSubtotal - liveDiscount);
                      const liveTax =
                        selectedBillOrder.paymentStatus !== 'PAID' && liveDiscount > 0
                          ? (discountedSub * impliedGstPct) / 100
                          : Number(selectedBillOrder.taxAmount);
                      const svc = Number(selectedBillOrder.serviceChargeAmount || 0);
                      const liveTotal =
                        selectedBillOrder.paymentStatus !== 'PAID' && liveDiscount > 0
                          ? discountedSub + liveTax + svc
                          : Number(selectedBillOrder.totalAmount);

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
                                {existingDiscountMatch?.[2]
                                  ? ` (${existingDiscountMatch[2]})`
                                  : discountReason.trim()
                                    ? ` (${discountReason.trim()})`
                                    : ''}
                              </span>
                              <span>-₹{liveDiscount.toFixed(2)}</span>
                            </div>
                          )}
                          <div className="flex justify-between">
                            <span>GST</span>
                            <span>₹{liveTax.toFixed(2)}</span>
                          </div>
                          {svc > 0 && (
                            <div className="flex justify-between">
                              <span>Service Charge</span>
                              <span>₹{svc.toFixed(2)}</span>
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
                      Status: {selectedBillOrder.paymentStatus} ({selectedBillOrder.paymentMode})
                    </div>
                  </div>

                  {/* Discount Add-on (Before Settlement) */}
                  {selectedBillOrder.paymentStatus !== 'PAID' && (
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
                          max={
                            discountType === 'PERCENT'
                              ? 100
                              : Number(selectedBillOrder.subtotal)
                          }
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
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 print:hidden">
                    <button
                      type="button"
                      onClick={() => settleCounterBill(selectedBillOrder.id, 'CASH')}
                      className="py-2 rounded-xl bg-dark-surface-container border border-dark-outline-variant text-xs font-semibold hover:border-dark-primary"
                    >
                      Enter Cash
                    </button>
                    <button
                      type="button"
                      onClick={() => settleCounterBill(selectedBillOrder.id, 'UPI')}
                      className="py-2 rounded-xl bg-dark-surface-container border border-dark-outline-variant text-xs font-semibold hover:border-dark-primary"
                    >
                      UPI / QR
                    </button>
                    <button
                      type="button"
                      onClick={() => settleCounterBill(selectedBillOrder.id, 'CARD')}
                      className="py-2 rounded-xl bg-dark-surface-container border border-dark-outline-variant text-xs font-semibold hover:border-dark-primary"
                    >
                      Card
                    </button>
                    <button
                      type="button"
                      onClick={() => settleCounterBill(selectedBillOrder.id, 'ONLINE')}
                      className="py-2 rounded-xl bg-dark-surface-container border border-dark-outline-variant text-xs font-semibold hover:border-dark-primary"
                    >
                      Confirm Online
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="w-full py-3 rounded-full bg-dark-primary text-dark-on-primary text-sm font-semibold print:hidden"
                  >
                    Generate &amp; Print Tiny Thermal Bill (58mm/80mm)
                  </button>

                  {selectedBillOrder.status !== 'READY' &&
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
      )}
    </div>
  );
}
