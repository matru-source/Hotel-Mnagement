'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { DashboardShell } from '@/components/dashboard-shell';
import { useAuth } from '@/contexts/auth-context';
import { apiFetch } from '@/lib/api-client';

export default function AdminReportsPage() {
  const { selectedPropertyId } = useAuth();
  const [tab, setTab] = useState<'revenue' | 'occupancy' | 'kitchen'>('revenue');
  const [rev, setRev] = useState<any>(null);
  const [occ, setOcc] = useState<any>(null);
  const [kit, setKit] = useState<any>(null);

  const loadReports = useCallback(async () => {
    if (!selectedPropertyId) return;
    try {
      const [r1, r2, r3] = await Promise.all([
        apiFetch(`/properties/${selectedPropertyId}/admin/reports/revenue`),
        apiFetch(`/properties/${selectedPropertyId}/admin/reports/occupancy`),
        apiFetch(`/properties/${selectedPropertyId}/admin/reports/kitchen-procurement`),
      ]);
      setRev(r1);
      setOcc(r2);
      setKit(r3);
    } catch {
      // ignore
    }
  }, [selectedPropertyId]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  function exportCsv() {
    const payload = tab === 'revenue' ? rev : tab === 'occupancy' ? occ : kit;
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hrms-${tab}-report.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <DashboardShell>
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-light-outline-variant pb-4">
          <div>
            <h1 className="font-headline text-2xl font-semibold">Super Admin Reports</h1>
            <p className="text-sm text-light-on-surface-variant">
              Revenue &amp; GST, 18-Room Occupancy &amp; Late Checkouts, and Kitchen &amp;
              Procurement Analytics.
            </p>
          </div>
          <div className="flex gap-2 no-print">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 rounded-full bg-light-surface border border-light-outline-variant text-xs font-semibold"
            >
              Export PDF
            </button>
            <button
              type="button"
              onClick={exportCsv}
              className="px-4 py-2 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold"
            >
              Export Data
            </button>
          </div>
        </header>

        {/* Report Switcher */}
        <div className="flex flex-wrap gap-2 no-print">
          <button
            type="button"
            onClick={() => setTab('revenue')}
            className={`px-4 py-2 rounded-full text-xs font-semibold ${
              tab === 'revenue'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface border border-light-outline-variant'
            }`}
          >
            1. Revenue, Billing &amp; GST
          </button>
          <button
            type="button"
            onClick={() => setTab('occupancy')}
            className={`px-4 py-2 rounded-full text-xs font-semibold ${
              tab === 'occupancy'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface border border-light-outline-variant'
            }`}
          >
            2. 18-Room Occupancy &amp; Housekeeping
          </button>
          <button
            type="button"
            onClick={() => setTab('kitchen')}
            className={`px-4 py-2 rounded-full text-xs font-semibold ${
              tab === 'kitchen'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface border border-light-outline-variant'
            }`}
          >
            3. Kitchen, Cancellations &amp; Procurement
          </button>
        </div>

        {/* REPORT 1: REVENUE & GST */}
        {tab === 'revenue' && rev && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Total Revenue
                </div>
                <div className="font-mono text-2xl font-semibold text-light-primary mt-1">
                  ₹{rev.summary.totalRevenue}
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Room + Day-2 Late Revenue
                </div>
                <div className="font-mono text-2xl font-semibold mt-1">
                  ₹{rev.summary.roomRevenue}
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Restaurant &amp; Room Service
                </div>
                <div className="font-mono text-2xl font-semibold mt-1">
                  ₹{rev.summary.restaurantRevenue}
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Total GST Collected
                </div>
                <div className="font-mono text-2xl font-semibold text-light-tertiary mt-1">
                  ₹{rev.summary.totalGstCollected}
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-5">
              <h2 className="font-headline text-lg font-semibold mb-3">Payment Method Breakdown</h2>
              <div className="grid grid-cols-3 gap-4 font-mono text-sm">
                <div className="p-3 rounded-xl bg-light-surface-container-low">
                  Online: ₹{rev.paymentBreakdown.ONLINE.toFixed(2)}
                </div>
                <div className="p-3 rounded-xl bg-light-surface-container-low">
                  Cash: ₹{rev.paymentBreakdown.CASH.toFixed(2)}
                </div>
                <div className="p-3 rounded-xl bg-light-surface-container-low">
                  Card / UPI: ₹{rev.paymentBreakdown.CARD_UPI.toFixed(2)}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* REPORT 2: OCCUPANCY & HOUSEKEEPING */}
        {tab === 'occupancy' && occ && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Occupancy ({occ.summary.totalRooms} Rooms)
                </div>
                <div className="font-mono text-2xl font-semibold text-light-primary mt-1">
                  {occ.summary.occupancyPercent}% ({occ.summary.occupiedRooms}/
                  {occ.summary.totalRooms})
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Late Checkouts (&gt;10:15 AM)
                </div>
                <div className="font-mono text-2xl font-semibold mt-1">
                  {occ.summary.lateCheckoutsCount}
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Stay Extensions
                </div>
                <div className="font-mono text-2xl font-semibold mt-1">
                  {occ.summary.extendedStaysCount}
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Room Cancellations
                </div>
                <div className="font-mono text-2xl font-semibold mt-1">
                  {occ.summary.approvedRoomCancellations}
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-5">
              <h2 className="font-headline text-lg font-semibold mb-3">18-Room Live Status</h2>
              <div className="grid grid-cols-3 md:grid-cols-6 gap-2.5">
                {occ.rooms.map((r: any) => (
                  <div
                    key={r.id}
                    className="rounded-xl border border-light-outline-variant p-2.5 text-xs"
                  >
                    <div className="font-mono font-semibold">{r.roomNumber}</div>
                    <div className="text-light-on-surface-variant">{r.occupancyStatus}</div>
                    <div className="text-[11px] font-semibold text-success">{r.cleaningStatus}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* REPORT 3: KITCHEN, CANCELLATIONS & PROCUREMENT */}
        {tab === 'kitchen' && kit && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Total Food Orders
                </div>
                <div className="font-mono text-2xl font-semibold text-light-primary mt-1">
                  {kit.summary.totalFoodOrders}
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Food Cancellations
                </div>
                <div className="font-mono text-2xl font-semibold mt-1">
                  {kit.summary.approvedCancellations}
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Procurement Spend
                </div>
                <div className="font-mono text-2xl font-semibold mt-1">
                  ₹{kit.summary.procurementSpend}
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Low-Stock Alerts
                </div>
                <div className="font-mono text-2xl font-semibold text-error mt-1">
                  {kit.summary.lowStockCount}
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-5">
              <h2 className="font-headline text-lg font-semibold mb-3">
                Orders by Source (Room QR vs Table QR vs Waiter Direct)
              </h2>
              <div className="grid grid-cols-3 gap-4 font-mono text-sm">
                <div className="p-3 rounded-xl bg-light-surface-container-low">
                  Room QR: {kit.summary.sourceBreakdown.ROOM_QR}
                </div>
                <div className="p-3 rounded-xl bg-light-surface-container-low">
                  Table QR: {kit.summary.sourceBreakdown.TABLE_QR}
                </div>
                <div className="p-3 rounded-xl bg-light-surface-container-low">
                  Waiter Direct: {kit.summary.sourceBreakdown.WAITER_DIRECT}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
