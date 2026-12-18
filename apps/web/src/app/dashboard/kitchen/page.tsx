'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/auth-context';
import { apiFetch } from '@/lib/api-client';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';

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
  room?: { roomNumber: string } | null;
  table?: { tableNumber: string } | null;
  items: Array<{ id: string; itemName: string; quantity: number; totalPrice: string | number }>;
}

export default function KitchenDisplayAndBillingPage() {
  const { selectedPropertyId } = useAuth();
  const [orders, setOrders] = useState<FoodOrderDto[]>([]);
  const [selectedBillOrder, setSelectedBillOrder] = useState<FoodOrderDto | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelTicketId, setCancelTicketId] = useState<string | null>(null);
  const [ticketCancelReason, setTicketCancelReason] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    if (!selectedPropertyId) return;
    try {
      const res = await apiFetch<FoodOrderDto[]>(
        `/properties/${selectedPropertyId}/restaurant/orders`,
      );
      setOrders(res);
      if (!selectedBillOrder) {
        const firstRest = res.find((o) => o.source !== 'ROOM_QR' && o.status !== 'CANCELLED');
        if (firstRest) setSelectedBillOrder(firstRest);
      }
    } catch {
      // ignore
    }
  }, [selectedPropertyId, selectedBillOrder]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  useAutoRefresh(loadOrders, 15000, Boolean(selectedPropertyId));

  async function updateStage(
    orderId: string,
    status: 'ACCEPTED' | 'PREPARING' | 'READY' | 'DELIVERED',
  ) {
    if (!selectedPropertyId) return;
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
  }

  async function settleCounterBill(orderId: string, paymentMode: 'CASH' | 'ONLINE' | 'CARD' | 'UPI') {
    if (!selectedPropertyId) return;
    try {
      const updated = await apiFetch<FoodOrderDto>(
        `/properties/${selectedPropertyId}/restaurant/orders/${orderId}/kitchen-bill`,
        { method: 'POST', body: JSON.stringify({ paymentMode }) },
      );
      setSelectedBillOrder(updated);
      setToast(`Bill settled via ${paymentMode}. Ready for thermal print.`);
      loadOrders();
    } catch (e) {
      setToast(e instanceof Error ? e.message : 'Failed to settle counter bill');
    }
  }

  async function requestCancel(orderId: string, customReason?: string) {
    const reasonToUse = (customReason ?? cancelReason).trim();
    if (!selectedPropertyId || reasonToUse.length < 3) {
      setToast('Enter a cancellation reason (at least 3 characters) first.');
      return;
    }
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
  }

  const kitchenTickets = orders.filter((o) =>
    ['SENT_TO_KITCHEN', 'ACCEPTED', 'PREPARING', 'READY'].includes(o.status),
  );
  const restaurantBills = orders.filter(
    (o) => o.source !== 'ROOM_QR' && o.status !== 'PENDING_WAITER' && o.status !== 'CANCELLED',
  );

  return (
    <div className="rounded-3xl bg-dark-background text-dark-on-background p-6 space-y-6 print:bg-white print:text-black print:p-0 print:rounded-none">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-dark-outline-variant pb-4 print:hidden">
          <div>
            <h1 className="font-headline text-2xl font-semibold text-dark-on-background">
              Kitchen Operations (KDS) &amp; Counter Billing
            </h1>
            <p className="font-mono text-xs text-dark-on-surface-variant">
              OBSIDIAN KDS · {kitchenTickets.length} ACTIVE TICKETS · 58/80MM THERMAL READY
            </p>
          </div>
          <button
            type="button"
            onClick={loadOrders}
            className="px-4 py-2 rounded-full bg-dark-surface border border-dark-outline-variant text-xs font-semibold text-dark-primary"
          >
            Refresh KDS
          </button>
        </header>

        {toast && (
          <div className="rounded-xl bg-dark-surface-container border border-dark-primary px-4 py-2.5 text-sm text-dark-primary print:hidden">
            {toast}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start print:block">
          {/* Left 7 Cols: Live KDS Tickets */}
          <section className="lg:col-span-7 space-y-4 print:hidden">
            <h2 className="font-headline text-lg font-semibold">Live Kitchen Orders</h2>
            {kitchenTickets.length === 0 ? (
              <div className="rounded-2xl bg-dark-surface border border-dark-outline-variant p-8 text-center text-sm text-dark-on-surface-variant">
                No active kitchen tickets right now.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {kitchenTickets.map((ticket) => (
                  <article
                    key={ticket.id}
                    className="rounded-2xl bg-dark-surface border border-dark-outline-variant p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between border-b border-dark-outline-variant pb-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-full font-mono text-xs font-semibold ${
                            ticket.source === 'ROOM_QR'
                              ? 'bg-dark-primary text-dark-on-primary'
                              : 'bg-muted-copper text-white'
                          }`}
                        >
                          {ticket.room
                            ? `ROOM ${ticket.room.roomNumber}`
                            : `TABLE ${ticket.table?.tableNumber}`}
                        </span>
                        <span className="font-mono text-xs text-dark-secondary">
                          {ticket.status}
                        </span>
                      </div>

                      <ul className="space-y-1 text-sm">
                        {ticket.items.map((item) => (
                          <li key={item.id} className="flex justify-between">
                            <span>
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
                    </div>

                    <div className="space-y-2 pt-2 border-t border-dark-outline-variant">
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() => updateStage(ticket.id, 'ACCEPTED')}
                          className="py-1.5 rounded-lg bg-dark-surface-container text-xs font-semibold"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => updateStage(ticket.id, 'PREPARING')}
                          className="py-1.5 rounded-lg bg-dark-secondary text-dark-on-secondary text-xs font-semibold"
                        >
                          Preparing
                        </button>
                        <button
                          type="button"
                          onClick={() => updateStage(ticket.id, 'READY')}
                          className="py-1.5 rounded-lg bg-dark-primary text-dark-on-primary text-xs font-semibold"
                        >
                          Ready
                        </button>
                      </div>

                      {ticket.status === 'READY' ? (
                        <button
                          type="button"
                          onClick={() => updateStage(ticket.id, 'DELIVERED')}
                          className="w-full py-1.5 rounded-lg border border-dark-primary/50 text-dark-primary text-xs font-semibold hover:bg-dark-primary/10"
                        >
                          Mark Delivered (Clear Ticket)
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
                          className="w-full py-1 rounded-lg border border-error/40 text-error text-[11px] font-semibold hover:bg-error/10"
                        >
                          Request Cancel (Admin Approval)
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          {/* Right 5 Cols: Kitchen Counter Billing & Tiny Thermal Receipt */}
          <section className="lg:col-span-5 rounded-2xl bg-dark-surface border border-dark-outline-variant p-5 space-y-4 print:bg-white print:border-0 print:p-0">
            <h2 className="font-headline text-lg font-semibold print:hidden">
              Kitchen Counter Billing (Restaurant)
            </h2>

            <select
              value={selectedBillOrder?.id || ''}
              onChange={(e) => {
                const found = restaurantBills.find((b) => b.id === e.target.value) || null;
                setSelectedBillOrder(found);
              }}
              className="w-full rounded-xl bg-dark-surface-container-low border border-dark-outline-variant px-3 py-2 text-sm text-dark-on-surface print:hidden"
            >
              <option value="">Select Table Order to Bill…</option>
              {restaurantBills.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.orderNumber} · Table {b.table?.tableNumber} · ₹{Number(b.totalAmount).toFixed(2)}{' '}
                  ({b.paymentStatus})
                </option>
              ))}
            </select>

            {restaurantBills.length === 0 && (
              <p className="rounded-xl bg-dark-surface-container-low border border-dark-outline-variant px-3 py-2.5 text-xs text-dark-on-surface-variant print:hidden">
                No restaurant table orders to bill yet. Room orders (such as ROOM 304) are billed at Reception Folios.
              </p>
            )}

            {selectedBillOrder && (
              <div className="space-y-4">
                {/* Tiny 58mm/80mm Thermal Receipt Preview */}
                <div className="mx-auto max-w-[260px] rounded-lg bg-white text-slate-900 p-4 font-mono text-xs space-y-2 shadow print:shadow-none print:max-w-[280px]">
                  <div className="text-center border-b border-dashed border-slate-400 pb-2">
                    <div className="font-bold text-sm">SYLVANA HOUSE</div>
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
                  <div className="space-y-0.5 text-[11px]">
                    <div className="flex justify-between">
                      <span>Subtotal</span>
                      <span>₹{Number(selectedBillOrder.subtotal).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>GST</span>
                      <span>₹{Number(selectedBillOrder.taxAmount).toFixed(2)}</span>
                    </div>
                    {Number(selectedBillOrder.serviceChargeAmount || 0) > 0 && (
                      <div className="flex justify-between">
                        <span>Service Charge</span>
                        <span>₹{Number(selectedBillOrder.serviceChargeAmount).toFixed(2)}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-xs pt-1">
                      <span>TOTAL</span>
                      <span>₹{Number(selectedBillOrder.totalAmount).toFixed(2)}</span>
                    </div>
                  </div>
                  <div className="text-center pt-2 border-t border-dashed border-slate-400 text-[10px]">
                    Status: {selectedBillOrder.paymentStatus} ({selectedBillOrder.paymentMode})
                  </div>
                </div>

                {/* Cash / Online Settlement */}
                <div className="grid grid-cols-3 gap-2 print:hidden">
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

                {/* Cancellation Request */}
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
              </div>
            )}
          </section>
        </div>
      </div>
  );
}
