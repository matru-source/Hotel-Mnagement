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
  uniqueStayIdUsed?: string | null;
  totalAmount: string | number;
  paymentMode: string;
  paymentStatus: string;
  guestNotes?: string | null;
  createdAt: string;
  room?: { id: string; roomNumber: string } | null;
  items: Array<{ id: string; itemName: string; quantity: number; totalPrice: string | number }>;
  cancellationRequests?: Array<{
    id: string;
    status: string;
    reason: string;
    createdAt: string;
  }>;
}

interface BookingDto {
  id: string;
  bookingNumber: string;
  status: string;
  uniqueStayId?: string | null;
  checkOutDate: string;
  lateCheckoutApplied?: boolean;
  extendedNights?: number;
  room?: { roomNumber: string };
  guest?: { firstName: string; lastName: string };
}

export default function ReceptionQrOrdersPage() {
  const { selectedPropertyId } = useAuth();
  const [orders, setOrders] = useState<FoodOrderDto[]>([]);
  const [bookings, setBookings] = useState<BookingDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const { runLocked, isBusy } = useActionLock();
  const [cancelReason, setCancelReason] = useState<Record<string, string>>({});

  const loadData = useCallback(async (silent = false) => {
    if (!selectedPropertyId) return;
    if (!silent) setLoading(true);
    try {
      const [ordRes, bkgRes] = await Promise.all([
        apiFetch<FoodOrderDto[]>(
          `/properties/${selectedPropertyId}/restaurant/orders?source=ROOM_QR`,
        ),
        apiFetch<{ data?: BookingDto[] } | BookingDto[]>(
          `/properties/${selectedPropertyId}/bookings?status=CHECKED_IN`,
        ),
      ]);
      setOrders(ordRes);
      setBookings(Array.isArray(bkgRes) ? bkgRes : bkgRes.data || []);
    } catch {
      // handled silently
    } finally {
      if (!silent) setLoading(false);
    }
  }, [selectedPropertyId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useAutoRefresh(() => loadData(true), 15000, Boolean(selectedPropertyId));

  async function confirmRoomQr(orderId: string) {
    if (!selectedPropertyId) return;
    await runLocked(`qr-${orderId}`, async () => {
      try {
        await apiFetch(
          `/properties/${selectedPropertyId}/restaurant/orders/${orderId}/reception-confirm`,
          {
            method: 'POST',
            body: JSON.stringify({ approve: true }),
          },
        );
        setToast('Order confirmed & sent to Kitchen!');
        await loadData(true);
      } catch (e) {
        setToast(e instanceof Error ? e.message : 'Failed to update Room QR order');
      }
    });
  }

  async function requestRoomQrCancel(orderId: string) {
    if (!selectedPropertyId) return;
    const reason = window.prompt('Enter cancellation reason for Admin approval (min 3 chars):');
    if (!reason || reason.trim().length < 3) {
      if (reason !== null) {
        setToast('Cancellation reason must be at least 3 characters.');
      }
      return;
    }
    await runLocked(`qr-cancel-${orderId}`, async () => {
      try {
        await apiFetch(
          `/properties/${selectedPropertyId}/restaurant/orders/${orderId}/cancel-request`,
          {
            method: 'POST',
            body: JSON.stringify({ reason: reason.trim() }),
          },
        );
        setToast('Cancellation request sent to Super Admin.');
        await loadData(true);
      } catch (e) {
        setToast(e instanceof Error ? e.message : 'Failed to request cancellation');
      }
    });
  }

  async function extendStay(bookingId: string) {
    if (!selectedPropertyId) return;
    await runLocked(`ext-${bookingId}`, async () => {
      try {
        await apiFetch(`/properties/${selectedPropertyId}/bookings/${bookingId}/extend`, {
          method: 'POST',
          body: JSON.stringify({ extraNights: 1 }),
        });
        setToast('Stay extended by +1 night.');
        loadData(true);
      } catch (e) {
        setToast(e instanceof Error ? e.message : 'Unable to extend stay');
      }
    });
  }

  async function applyLateCheckout(bookingId: string) {
    if (!selectedPropertyId) return;
    await runLocked(`late-${bookingId}`, async () => {
      try {
        await apiFetch(
          `/properties/${selectedPropertyId}/bookings/${bookingId}/apply-late-checkout`,
          { method: 'POST' },
        );
        setToast('Day-2 Late Checkout charge (past 10:15 AM) added to folio.');
        loadData(true);
      } catch (e) {
        setToast(e instanceof Error ? e.message : 'Could not apply late checkout charge');
      }
    });
  }

  async function requestRoomCancel(bookingId: string) {
    if (!selectedPropertyId) return;
    const reason = cancelReason[bookingId]?.trim();
    if (!reason) {
      setToast('Please enter a reason before requesting room cancellation.');
      return;
    }
    await runLocked(`rcancel-${bookingId}`, async () => {
      try {
        await apiFetch(`/properties/${selectedPropertyId}/bookings/${bookingId}/cancel-request`, {
          method: 'POST',
          body: JSON.stringify({ reason }),
        });
        setToast('Room cancellation request sent to Super Admin.');
        setCancelReason((prev) => ({ ...prev, [bookingId]: '' }));
      } catch (e) {
        setToast(e instanceof Error ? e.message : 'Failed to request room cancellation');
      }
    });
  }

  const pendingOrders = orders.filter((o) => o.status === 'PENDING_RECEPTION');
  const historyOrders = orders.filter((o) => o.status !== 'PENDING_RECEPTION');

  return (
    <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-headline text-2xl font-semibold text-light-on-background">
              Reception — Room QR Queue &amp; Active Stays
            </h1>
            <p className="text-sm text-light-on-surface-variant">
              Confirm Room QR orders before Kitchen prepares, manage 10:15 AM late-checkout
              charges, and extend stays.
            </p>
          </div>
          <button
            type="button"
            onClick={() => loadData()}
            className="px-4 py-2 rounded-full bg-light-surface border border-light-outline-variant text-xs font-semibold hover:border-light-primary"
          >
            Refresh
          </button>
        </div>

        {toast && (
          <div className="rounded-xl bg-light-secondary/35 border border-light-secondary px-4 py-3 text-sm text-light-on-secondary">
            {toast}
          </div>
        )}

        {/* Pending Room QR Queue */}
        <section className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-lg font-semibold">
              Pending Room QR Approvals ({pendingOrders.length})
            </h2>
            <span className="font-mono text-xs text-light-on-surface-variant">
              RECEPTION VERIFICATION REQUIRED
            </span>
          </div>

          {loading ? (
            <p className="text-sm text-light-on-surface-variant">Loading Room QR queue…</p>
          ) : pendingOrders.length === 0 ? (
            <p className="text-sm text-light-on-surface-variant">
              No Room QR orders waiting for approval.
            </p>
          ) : (
            <div className="space-y-3">
              {pendingOrders.map((order) => (
                <div
                  key={order.id}
                  className="rounded-xl bg-light-surface-container-low border border-light-primary p-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-amber text-dark-on-secondary text-xs font-semibold">
                        Incoming QR
                      </span>
                      <span className="font-headline text-base font-semibold">
                        Room {order.room?.roomNumber} • Stay #{order.uniqueStayIdUsed}
                      </span>
                    </div>
                    <p className="text-sm text-light-on-surface-variant">
                      {order.items.map((i) => `${i.quantity}× ${i.itemName}`).join(', ')} ·{' '}
                      <span className="font-mono font-semibold text-light-on-surface">
                        ₹{Number(order.totalAmount).toFixed(2)}
                      </span>{' '}
                      ({order.paymentMode === 'ONLINE' ? 'Paid Online' : 'Add to Room Bill'})
                    </p>
                    {order.guestNotes && (
                      <p className="text-xs text-light-tertiary">Note: {order.guestNotes}</p>
                    )}
                    {order.cancellationRequests?.[0]?.status === 'PENDING' && (
                      <p className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-1">
                        Cancellation Requested — Waiting for Admin Approval ({order.cancellationRequests[0].reason})
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => confirmRoomQr(order.id)}
                      className="px-4 py-2 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold hover:bg-deep-forest/90"
                    >
                      Confirm &amp; Send to Kitchen
                    </button>
                    {order.cancellationRequests?.[0]?.status === 'PENDING' ? (
                      <button
                        type="button"
                        disabled
                        className="px-4 py-2 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold cursor-not-allowed"
                      >
                        Cancellation Pending (Admin)
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => requestRoomQrCancel(order.id)}
                        className="px-4 py-2 rounded-full bg-light-surface border border-error text-error text-xs font-semibold hover:bg-error/10"
                      >
                        Request Cancel (Admin)
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Active Checked-in Stays: 10:15 AM Late Checkout, Stay Extension & Room Cancellation */}
        <section className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-4">
          <h2 className="font-headline text-lg font-semibold">
            Active Stays — 10:15 AM Checkout Rule &amp; Stay Extensions
          </h2>
          {bookings.length === 0 ? (
            <p className="text-sm text-light-on-surface-variant">No checked-in stays currently.</p>
          ) : (
            <div className="space-y-3">
              {bookings.map((b) => (
                <div
                  key={b.id}
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-light-primary">
                        Room {b.room?.roomNumber}
                      </span>
                      <span className="font-semibold text-sm">
                        {b.guest?.firstName} {b.guest?.lastName}
                      </span>
                      {b.uniqueStayId && (
                        <span className="px-2 py-0.5 rounded-full bg-success text-white font-mono text-xs">
                          #{b.uniqueStayId}
                        </span>
                      )}
                      {b.lateCheckoutApplied && (
                        <span className="px-2 py-0.5 rounded-full bg-amber text-dark-on-secondary text-xs font-semibold">
                          +Day 2 Applied
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-light-on-surface-variant font-mono mt-1">
                      Booking {b.bookingNumber} · Checkout: {b.checkOutDate?.slice(0, 10)} 10:00 AM
                      {b.extendedNights ? ` · Extended +${b.extendedNights}n` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => extendStay(b.id)}
                      className="px-3 py-1.5 rounded-full bg-light-surface border border-light-outline-variant text-xs font-semibold hover:border-light-primary"
                    >
                      +1 Night Extension
                    </button>
                    {!b.lateCheckoutApplied && (
                      <button
                        type="button"
                        onClick={() => applyLateCheckout(b.id)}
                        className="px-3 py-1.5 rounded-full bg-amber text-dark-on-secondary text-xs font-semibold"
                      >
                        Apply 10:15 AM Day-2 Charge
                      </button>
                    )}
                    <input
                      type="text"
                      placeholder="Cancel reason…"
                      value={cancelReason[b.id] || ''}
                      onChange={(e) =>
                        setCancelReason((prev) => ({ ...prev, [b.id]: e.target.value }))
                      }
                      className="rounded-full border border-light-outline-variant px-3 py-1 text-xs w-36"
                    />
                    <button
                      type="button"
                      onClick={() => requestRoomCancel(b.id)}
                      className="px-3 py-1.5 rounded-full border border-error text-error text-xs font-semibold hover:bg-error/10"
                    >
                      Request Cancel
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Room-Wise Order History */}
        <section className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-3">
          <h2 className="font-headline text-lg font-semibold">Room-Wise Order History</h2>
          {historyOrders.length === 0 ? (
            <p className="text-sm text-light-on-surface-variant">No processed Room QR orders yet.</p>
          ) : (
            <div className="divide-y divide-light-outline-variant">
              {historyOrders.map((o) => (
                <div key={o.id} className="py-2.5 flex items-center justify-between text-sm">
                  <div>
                    <span className="font-mono font-semibold text-light-primary mr-2">
                      RM-{o.room?.roomNumber}
                    </span>
                    <span>{o.items.map((i) => `${i.quantity}× ${i.itemName}`).join(', ')}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="px-2.5 py-0.5 rounded-full bg-light-surface-container text-xs font-semibold">
                      {o.status}
                    </span>
                    <span className="font-mono">₹{Number(o.totalAmount).toFixed(2)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
  );
}
