'use client';

import React, { useState } from 'react';

export interface GuestOrderDto {
  id: string;
  orderNumber: string;
  status: string;
  paymentMode: string;
  paymentStatus: string;
  totalAmount: string | number;
  createdAt: string;
  items: Array<{
    id: string;
    itemName: string;
    quantity: number;
    totalPrice: string | number;
  }>;
  cancellationRequests?: Array<{
    id: string;
    reason: string;
    status: 'PENDING' | 'APPROVED' | 'REJECTED' | string;
    reviewNote?: string | null;
  }>;
}

const STATUS_META: Record<string, { label: string; tone: string; hint: string }> = {
  PENDING_RECEPTION: {
    label: 'Pending Reception',
    tone: 'bg-amber/15 text-amber-800 border-amber/40',
    hint: 'Waiting for Reception to confirm your order.',
  },
  PENDING_WAITER: {
    label: 'Pending Waiter',
    tone: 'bg-amber/15 text-amber-800 border-amber/40',
    hint: 'Your Waiter will verify & send this to the Kitchen.',
  },
  SENT_TO_KITCHEN: {
    label: 'Sent to Kitchen',
    tone: 'bg-sky-500/15 text-sky-800 border-sky-500/30',
    hint: 'Order has arrived at the Kitchen counter.',
  },
  ACCEPTED: {
    label: 'Accepted by Kitchen',
    tone: 'bg-sky-500/15 text-sky-800 border-sky-500/30',
    hint: 'Kitchen has accepted your order.',
  },
  PREPARING: {
    label: 'Preparing',
    tone: 'bg-muted-copper/15 text-light-on-tertiary border-muted-copper/40',
    hint: 'Your food is being freshly prepared.',
  },
  READY: {
    label: 'Ready',
    tone: 'bg-success/15 text-success border-success/40',
    hint: 'Your food is ready and will be served shortly!',
  },
  DELIVERED: {
    label: 'Delivered',
    tone: 'bg-success/15 text-success border-success/40',
    hint: 'Order delivered. Enjoy your meal!',
  },
  CANCELLED: {
    label: 'Cancelled',
    tone: 'bg-error/10 text-error border-error/30',
    hint: 'Order cancelled (approved by Admin).',
  },
  REJECTED: {
    label: 'Declined',
    tone: 'bg-error/10 text-error border-error/30',
    hint: 'Order could not be confirmed.',
  },
};

const CANCELLABLE_STATUSES = new Set([
  'PENDING_RECEPTION',
  'PENDING_WAITER',
  'SENT_TO_KITCHEN',
  'ACCEPTED',
  'PREPARING',
]);

interface GuestOrderStatusListProps {
  orders: GuestOrderDto[];
  contactPhone: string | null;
  contactLabel: 'Reception' | 'Restaurant';
  onRequestCancel: (orderId: string, reason: string) => Promise<void>;
  onBackToMenu: () => void;
}

export function GuestOrderStatusList({
  orders,
  contactPhone,
  contactLabel,
  onRequestCancel,
  onBackToMenu,
}: GuestOrderStatusListProps) {
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [reasonInput, setReasonInput] = useState('');
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  async function handleSubmitCancel(orderId: string) {
    if (reasonInput.trim().length < 3) {
      setLocalError('Please enter a short reason (at least 3 characters).');
      return;
    }
    setSubmittingId(orderId);
    setLocalError(null);
    try {
      await onRequestCancel(orderId, reasonInput.trim());
      setCancellingId(null);
      setReasonInput('');
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : 'Unable to submit cancellation request');
    } finally {
      setSubmittingId(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Contact Banner */}
      <div className="rounded-xl bg-light-surface border border-light-outline-variant p-3.5 flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-light-on-surface">
            Need help with your order?
          </p>
          <p className="text-[11px] text-light-on-surface-variant">
            Updates automatically every 15 seconds.
          </p>
        </div>
        {contactPhone ? (
          <a
            href={`tel:${contactPhone}`}
            className="shrink-0 px-3.5 py-1.5 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold"
          >
            Call {contactLabel}
          </a>
        ) : (
          <span className="shrink-0 px-3 py-1 rounded-full bg-light-surface-container-low border border-light-outline-variant text-[11px] font-semibold text-light-on-surface-variant">
            Contact {contactLabel} Desk
          </span>
        )}
      </div>

      {localError && (
        <div className="rounded-lg bg-error/10 border border-error/30 px-3 py-2 text-xs text-error">
          {localError}
        </div>
      )}

      {orders.length === 0 ? (
        <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-light-on-surface">No orders placed yet</p>
          <p className="text-xs text-light-on-surface-variant">
            Browse the menu to place your first order.
          </p>
          <button
            type="button"
            onClick={onBackToMenu}
            className="px-4 py-2 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold"
          >
            Back to Menu
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => {
            const meta = STATUS_META[order.status] || {
              label: order.status,
              tone: 'bg-light-surface-container-low text-light-on-surface border-light-outline-variant',
              hint: '',
            };
            const latestCancel = order.cancellationRequests?.[0];
            const canRequestCancel =
              CANCELLABLE_STATUSES.has(order.status) && latestCancel?.status !== 'PENDING';
            const isPreparedOrClosed =
              order.status === 'READY' || order.status === 'DELIVERED';

            return (
              <article
                key={order.id}
                className="rounded-xl bg-light-surface border border-light-outline-variant p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-light-on-surface">
                        {order.orderNumber}
                      </span>
                      <span className="text-[11px] font-mono text-light-on-surface-variant">
                        {new Date(order.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-xs text-light-on-surface-variant mt-0.5">{meta.hint}</p>
                  </div>
                  <span
                    className={`shrink-0 px-2.5 py-1 rounded-full border text-[11px] font-semibold ${meta.tone}`}
                  >
                    {meta.label}
                  </span>
                </div>

                {/* Items */}
                <ul className="divide-y divide-light-outline-variant/60 text-xs border-y border-light-outline-variant/60 py-1">
                  {order.items.map((item) => (
                    <li key={item.id} className="py-1.5 flex items-center justify-between gap-2">
                      <span className="text-light-on-surface">
                        {item.quantity} × {item.itemName}
                      </span>
                      <span className="font-mono text-light-on-surface-variant">
                        ₹{Number(item.totalPrice).toFixed(2)}
                      </span>
                    </li>
                  ))}
                </ul>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-light-on-surface-variant">
                    {order.paymentMode === 'ROOM_FOLIO'
                      ? 'Added to Room Bill'
                      : order.paymentMode === 'ONLINE'
                        ? 'Paid Online'
                        : 'Pay at Counter'}{' '}
                    · {order.paymentStatus}
                  </span>
                  <span className="font-mono text-sm font-semibold text-light-primary">
                    Total ₹{Number(order.totalAmount).toFixed(2)}
                  </span>
                </div>

                {/* Cancellation Status / Request UI */}
                {latestCancel?.status === 'PENDING' && (
                  <div className="rounded-lg bg-amber/15 border border-amber/40 px-3 py-2 text-xs text-amber-900">
                    Cancellation Requested — Waiting for Kitchen &amp; Admin approval.
                  </div>
                )}

                {latestCancel?.status === 'REJECTED' && (
                  <div className="rounded-lg bg-error/10 border border-error/30 px-3 py-2 text-xs text-error">
                    Cancellation request was declined
                    {latestCancel.reviewNote ? `: ${latestCancel.reviewNote}` : '.'}
                  </div>
                )}

                {isPreparedOrClosed && order.status !== 'CANCELLED' && (
                  <p className="text-[11px] text-light-on-surface-variant">
                    Food is already prepared — cancellation is no longer available.
                  </p>
                )}

                {canRequestCancel && (
                  <div className="pt-1">
                    {cancellingId === order.id ? (
                      <div className="space-y-2 rounded-lg bg-light-surface-container-low border border-light-outline-variant p-2.5">
                        <input
                          type="text"
                          value={reasonInput}
                          onChange={(e) => setReasonInput(e.target.value)}
                          placeholder="Reason for cancellation..."
                          className="w-full rounded-md border border-light-outline-variant bg-light-surface px-2.5 py-1.5 text-xs focus:outline-none focus:border-light-primary"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setCancellingId(null);
                              setReasonInput('');
                              setLocalError(null);
                            }}
                            className="px-3 py-1 rounded-full border border-light-outline-variant text-[11px] font-semibold"
                          >
                            Keep Order
                          </button>
                          <button
                            type="button"
                            disabled={submittingId === order.id}
                            onClick={() => void handleSubmitCancel(order.id)}
                            className="px-3 py-1 rounded-full bg-error text-white text-[11px] font-semibold disabled:opacity-50"
                          >
                            {submittingId === order.id ? 'Sending...' : 'Submit Cancel Request'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setCancellingId(order.id);
                          setReasonInput('');
                          setLocalError(null);
                        }}
                        className="w-full py-2 rounded-full border border-error/40 text-error text-xs font-semibold hover:bg-error/5"
                      >
                        Request Cancellation (Admin Approval)
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
