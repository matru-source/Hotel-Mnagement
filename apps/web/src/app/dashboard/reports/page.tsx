'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/auth-context';
import { apiFetch } from '@/lib/api-client';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';

function toCsv(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const escape = (val: unknown) => {
    const s = String(val ?? '');
    return `"${s.replace(/"/g, '""')}"`;
  };
  return [
    headers.map(escape).join(','),
    ...rows.map((r) => headers.map((h) => escape(r[h])).join(',')),
  ].join('\n');
}

function getLocalIsoDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getWeekStartIso(): string {
  const d = new Date();
  const day = d.getDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMon);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function AdminReportsPage() {
  const { selectedPropertyId } = useAuth();
  const [tab, setTab] = useState<'revenue' | 'occupancy' | 'kitchen' | 'procurement'>('revenue');
  const [billsPage, setBillsPage] = useState(1);
  const [staysPage, setStaysPage] = useState(1);
  const [cancelPage, setCancelPage] = useState(1);
  const [poPage, setPoPage] = useState(1);
  const [invPage, setInvPage] = useState(1);
  const [lowPage, setLowPage] = useState(1);
  const [lowSearch, setLowSearch] = useState('');
  const [lowCat, setLowCat] = useState<'ALL' | 'KITCHEN' | 'ROOMS'>('ALL');
  const [invSearch, setInvSearch] = useState('');
  const [invCat, setInvCat] = useState<'ALL' | 'KITCHEN' | 'ROOMS'>('ALL');
  const [invStatus, setInvStatus] = useState<'ALL' | 'LOW' | 'IN_STOCK'>('ALL');
  const [poRepSearch, setPoRepSearch] = useState('');
  const [poRepCat, setPoRepCat] = useState<'ALL' | 'KITCHEN' | 'ROOMS'>('ALL');
  const [poRepStatus, setPoRepStatus] = useState('ALL');
  const [roomRevPage, setRoomRevPage] = useState(1);
  const [roomRevSearch, setRoomRevSearch] = useState('');
  const [roomRevStatus, setRoomRevStatus] = useState('ALL');
  const [billsSearch, setBillsSearch] = useState('');
  const [billsSource, setBillsSource] = useState('ALL');
  const [billsPayStatus, setBillsPayStatus] = useState('ALL');
  const [staysSearch, setStaysSearch] = useState('');
  const [staysStatus, setStaysStatus] = useState('ALL');
  const [staysLate, setStaysLate] = useState<'ALL' | 'YES' | 'NO'>('ALL');
  const [cancelSearch, setCancelSearch] = useState('');
  const [cancelStatus, setCancelStatus] = useState('ALL');
  const [cancelReqBy, setCancelReqBy] = useState<'ALL' | 'GUEST' | 'STAFF'>('ALL');
  const [selectedMonths, setSelectedMonths] = useState<string[]>([]);
  const [quickPreset, setQuickPreset] = useState<'today' | 'yesterday' | 'week' | 'month' | 'all' | 'custom'>('today');
  const [fromDate, setFromDate] = useState(() => getLocalIsoDate(0));
  const [toDate, setToDate] = useState(() => getLocalIsoDate(0));
  const PAGE_SIZE = 10;
  const [rev, setRev] = useState<any>(null);
  const [occ, setOcc] = useState<any>(null);
  const [kit, setKit] = useState<any>(null);
  const [invItems, setInvItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReports = useCallback(async (silent = false) => {
    if (!selectedPropertyId) return;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const [r1, r2, r3, r4] = await Promise.all([
        apiFetch(`/properties/${selectedPropertyId}/admin/reports/revenue`),
        apiFetch(`/properties/${selectedPropertyId}/admin/reports/occupancy`),
        apiFetch(`/properties/${selectedPropertyId}/admin/reports/kitchen-procurement`),
        apiFetch<any[]>(`/properties/${selectedPropertyId}/procurement/inventory`).catch(() => []),
      ]);
      setRev(r1);
      setOcc(r2);
      setKit(r3);
      setInvItems(Array.isArray(r4) ? r4 : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load reports');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [selectedPropertyId]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  useAutoRefresh(() => loadReports(true), 15000, Boolean(selectedPropertyId));

  const availableMonths = React.useMemo(() => {
    const monthSet = new Set<string>();
    const addDate = (val?: string | null) => {
      if (!val) return;
      const d = new Date(val);
      if (!Number.isNaN(d.getTime())) {
        monthSet.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
      }
    };
    (rev?.recentFoodBills || []).forEach((b: any) => addDate(b.createdAt));
    (occ?.bookings || []).forEach((b: any) => addDate(b.checkInDate || b.createdAt));
    (kit?.cancellations || []).forEach((c: any) => addDate(c.createdAt));
    (kit?.purchaseOrders || []).forEach((p: any) => addDate(p.createdAt));
    if (monthSet.size === 0) {
      const now = new Date();
      monthSet.add(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
    }
    return Array.from(monthSet).sort().reverse();
  }, [rev, occ, kit]);

  const hasDateFilter = selectedMonths.length > 0 || Boolean(fromDate) || Boolean(toDate);

  const matchesDateFilter = useCallback(
    (val?: string | null) => {
      if (!hasDateFilter) return true;
      if (!val) return false;
      let ym: string;
      let ymd: string;
      if (/^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/.test(val)) {
        ymd = val.slice(0, 10);
        ym = ymd.slice(0, 7);
      } else {
        const d = new Date(val);
        if (Number.isNaN(d.getTime())) return false;
        ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        ymd = `${ym}-${String(d.getDate()).padStart(2, '0')}`;
      }
      if (selectedMonths.length > 0 && !selectedMonths.includes(ym)) return false;
      if (fromDate && ymd < fromDate) return false;
      if (toDate && ymd > toDate) return false;
      return true;
    },
    [hasDateFilter, selectedMonths, fromDate, toDate],
  );

  const bookingOverlapsDateFilter = useCallback(
    (b: any) => {
      if (!hasDateFilter) return true;
      const inYmd = b?.checkInDate ? String(b.checkInDate).slice(0, 10) : '';
      const outYmd = b?.checkOutDate ? String(b.checkOutDate).slice(0, 10) : inYmd;
      if (!inYmd) return matchesDateFilter(b?.createdAt);
      if (selectedMonths.length > 0) {
        const inYm = inYmd.slice(0, 7);
        const outYm = outYmd.slice(0, 7);
        if (!selectedMonths.includes(inYm) && !selectedMonths.includes(outYm)) return false;
      }
      if (fromDate && outYmd < fromDate) return false;
      if (toDate && inYmd > toDate) return false;
      return true;
    },
    [hasDateFilter, selectedMonths, fromDate, toDate, matchesDateFilter],
  );

  function downloadCsvFile(filename: string, rows: Array<Record<string, unknown>>) {
    const csvText = rows.length ? toCsv(rows) : 'No rows available';
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportCsv() {
    let rows: Array<Record<string, unknown>> = [];
    if (tab === 'revenue' && rev) {
      rows = (rev.recentFoodBills || [])
        .filter((b: any) => matchesDateFilter(b.createdAt))
        .map((b: any) => ({
          OrderNumber: b.orderNumber,
          Source: b.source,
          Subtotal: b.subtotal,
          Tax: b.taxAmount,
          Total: b.totalAmount,
          PaymentMode: b.paymentMode,
          PaymentStatus: b.paymentStatus,
        }));
    } else if (tab === 'occupancy' && occ) {
      rows = (occ.bookings || [])
        .filter((b: any) => bookingOverlapsDateFilter(b))
        .map((b: any) => ({
          BookingNumber: b.bookingNumber,
          Room: b.room?.roomNumber,
          Guest: `${b.guest?.firstName || ''} ${b.guest?.lastName || ''}`.trim(),
          Status: b.status,
          LateCheckoutApplied: b.lateCheckoutApplied,
          ExtendedNights: b.extendedNights,
        }));
    } else if (tab === 'kitchen' && kit) {
      rows = (kit.cancellations || [])
        .filter((c: any) => matchesDateFilter(c.createdAt))
        .map((c: any) => ({
          OrderNumber: c.foodOrder?.orderNumber,
          Reason: c.reason,
          Status: c.status,
          ReviewedBy: c.reviewedBy
            ? `${c.reviewedBy.firstName} ${c.reviewedBy.lastName}`
            : 'Pending',
        }));
    } else if (tab === 'procurement' && kit) {
      rows = invItems.map((i: any) => ({
        ItemName: i.name,
        SKU: i.sku,
        Category: i.category,
        AvailableStock: `${i.currentStock} ${i.unit}`,
        MinThreshold: `${i.minStockThreshold} ${i.unit}`,
        UnitPriceINR: Number(i.unitCost).toFixed(2),
        StockValueINR: (Number(i.currentStock) * Number(i.unitCost)).toFixed(2),
        Status: i.isLowStock ? 'LOW STOCK' : 'IN STOCK',
      }));
    }

    const csvText = rows.length ? toCsv(rows) : 'No rows available';
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hrms-${tab}-report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-light-outline-variant pb-4">
          <div>
            <h1 className="font-headline text-2xl font-semibold">Super Admin Reports</h1>
            <p className="text-sm text-light-on-surface-variant">
              Revenue &amp; GST, {occ?.summary?.totalRooms ? `${occ.summary.totalRooms}-Room` : 'Room'} Occupancy &amp; Late Checkouts, and Kitchen &amp;
              Procurement Analytics.
            </p>
          </div>
          <div className="flex gap-2 no-print">
            <button
              type="button"
              onClick={() => loadReports()}
              className="px-4 py-2 rounded-full bg-light-surface border border-light-outline-variant text-xs font-semibold hover:border-light-primary"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 rounded-full bg-light-surface border border-light-outline-variant text-xs font-semibold hover:border-light-primary"
            >
              Export PDF
            </button>
            <button
              type="button"
              onClick={exportCsv}
              className="px-4 py-2 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold"
            >
              Export CSV
            </button>
          </div>
        </header>

        {error && (
          <div className="rounded-xl bg-error/10 border border-error px-4 py-3 text-sm text-error">
            {error}
          </div>
        )}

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
            2. {occ?.summary?.totalRooms ? `${occ.summary.totalRooms}-Room` : 'Room'} Occupancy &amp; Housekeeping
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
            3. Kitchen &amp; Cancellations
          </button>
          <button
            type="button"
            onClick={() => setTab('procurement')}
            className={`px-4 py-2 rounded-full text-xs font-semibold ${
              tab === 'procurement'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface border border-light-outline-variant'
            }`}
          >
            4. Procurement &amp; Stock
          </button>
        </div>

        {/* Global Date & Multi-Month Filter Bar (Applies to All 4 Report Tabs) */}
        <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4 space-y-3 no-print">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-light-on-surface-variant">
              Quick Period:
            </span>
            {(
              [
                ['today', 'Today'],
                ['yesterday', 'Yesterday'],
                ['week', 'This Week'],
                ['all', 'All Time'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setQuickPreset(key);
                  setSelectedMonths([]);
                  if (key === 'today') {
                    const t = getLocalIsoDate(0);
                    setFromDate(t);
                    setToDate(t);
                  } else if (key === 'yesterday') {
                    const y = getLocalIsoDate(-1);
                    setFromDate(y);
                    setToDate(y);
                  } else if (key === 'week') {
                    setFromDate(getWeekStartIso());
                    setToDate(getLocalIsoDate(0));
                  } else {
                    setFromDate('');
                    setToDate('');
                  }
                  setBillsPage(1);
                  setRoomRevPage(1);
                  setStaysPage(1);
                  setCancelPage(1);
                  setPoPage(1);
                }}
                className={`px-3.5 py-1 rounded-full text-xs font-semibold border transition-colors ${
                  quickPreset === key
                    ? 'bg-light-primary text-light-on-primary border-light-primary'
                    : 'bg-light-surface-container-low border-light-outline-variant hover:border-light-primary'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-light-on-surface-variant">
                Months (Multi-Select):
              </span>
              {availableMonths.map((ym) => {
                const [yr, mo] = ym.split('-');
                const label = new Date(Number(yr), Number(mo) - 1, 1).toLocaleString('en-US', {
                  month: 'short',
                  year: 'numeric',
                });
                const active = selectedMonths.includes(ym);
                return (
                  <button
                    key={ym}
                    type="button"
                    onClick={() => {
                      setFromDate('');
                      setToDate('');
                      setSelectedMonths((prev) => {
                        const next = prev.includes(ym)
                          ? prev.filter((m) => m !== ym)
                          : [...prev, ym];
                        setQuickPreset(next.length > 0 ? 'month' : 'all');
                        return next;
                      });
                      setBillsPage(1);
                      setRoomRevPage(1);
                      setStaysPage(1);
                      setCancelPage(1);
                      setPoPage(1);
                    }}
                    className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-light-primary text-light-on-primary border-light-primary'
                        : 'bg-light-surface-container-low border-light-outline-variant hover:border-light-primary'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="flex items-center gap-1.5 font-semibold text-light-on-surface-variant">
                From:
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => {
                    setQuickPreset('custom');
                    setSelectedMonths([]);
                    setFromDate(e.target.value);
                    setBillsPage(1);
                    setRoomRevPage(1);
                    setStaysPage(1);
                    setCancelPage(1);
                    setPoPage(1);
                  }}
                  className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1 text-xs"
                />
              </label>
              <label className="flex items-center gap-1.5 font-semibold text-light-on-surface-variant">
                To:
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => {
                    setQuickPreset('custom');
                    setSelectedMonths([]);
                    setToDate(e.target.value);
                    setBillsPage(1);
                    setRoomRevPage(1);
                    setStaysPage(1);
                    setCancelPage(1);
                    setPoPage(1);
                  }}
                  className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1 text-xs"
                />
              </label>
              {hasDateFilter && quickPreset !== 'all' && (
                <button
                  type="button"
                  onClick={() => {
                    setQuickPreset('all');
                    setSelectedMonths([]);
                    setFromDate('');
                    setToDate('');
                    setBillsPage(1);
                    setRoomRevPage(1);
                    setStaysPage(1);
                    setCancelPage(1);
                    setPoPage(1);
                  }}
                  className="px-3 py-1 rounded-full border border-red-200 bg-red-50 text-red-700 font-semibold hover:bg-red-100"
                >
                  Show All Time
                </button>
              )}
            </div>
          </div>
        </div>

        {loading && !rev && (
          <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-6 text-sm text-light-on-surface-variant">
            Loading reports…
          </div>
        )}

        {/* REPORT 1: REVENUE & GST */}
        {tab === 'revenue' && rev && (() => {
          const fBills = (rev.recentFoodBills || []).filter((b: any) =>
            matchesDateFilter(b.createdAt),
          );
          const fRoomFolioItems = (rev.roomFolioItems || []).filter((i: any) =>
            matchesDateFilter(i.serviceDate || i.postedAt || i.createdAt),
          );
          const fBookings = (occ?.bookings || []).filter((b: any) =>
            matchesDateFilter(b.checkInDate || b.createdAt),
          );
          const fPayments = (rev.recentPayments || []).filter((p: any) =>
            matchesDateFilter(p.paidAt || p.createdAt),
          );
          const getBookingNights = (b: any) => {
            if (b.checkInDate && b.checkOutDate) {
              const diff = Math.round(
                (new Date(b.checkOutDate).getTime() - new Date(b.checkInDate).getTime()) /
                  86400000,
              );
              return Math.max(1, diff) + Number(b.extendedNights || 0);
            }
            return Math.max(1, Number(b.nights || 1));
          };
          const allFoodGst = (rev.recentFoodBills || []).reduce(
            (s: number, b: any) => s + Number(b.taxAmount || 0),
            0,
          );
          const impliedRoomGstRate =
            rev.summary.roomRevenue > 0
              ? Math.max(0, rev.summary.totalGstCollected - allFoodGst) / rev.summary.roomRevenue
              : 0;

          const displayKitchenTableRev = fBills
            .filter((b: any) => b.source !== 'ROOM_QR')
            .reduce((s: number, b: any) => s + Number(b.totalAmount || 0), 0);
          const displayRoomFoodRev = fBills
            .filter((b: any) => b.source === 'ROOM_QR')
            .reduce((s: number, b: any) => s + Number(b.totalAmount || 0), 0);
          const displayRestaurantRev = hasDateFilter
            ? displayKitchenTableRev + displayRoomFoodRev
            : Number(rev.summary.restaurantRevenue || 0);
          const displayRoomRev = hasDateFilter
            ? rev.roomFolioItems
              ? fRoomFolioItems.reduce((s: number, i: any) => s + Number(i.totalAmount || 0), 0)
              : fBookings
                  .filter((b: any) => b.status !== 'CANCELLED')
                  .reduce(
                    (s: number, b: any) =>
                      s + Number(b.nightlyRate || 0) * getBookingNights(b),
                    0,
                  )
            : Number(rev.summary.roomRevenue || 0);
          const displayTotalRev = hasDateFilter
            ? displayRoomRev + displayRestaurantRev
            : Number(rev.summary.totalRevenue || 0);
          const fFoodGst = fBills.reduce((s: number, b: any) => s + Number(b.taxAmount || 0), 0);
          const displayGst = hasDateFilter
            ? fFoodGst + displayRoomRev * impliedRoomGstRate
            : Number(rev.summary.totalGstCollected || 0);

          const displayOnline = hasDateFilter
            ? fBills
                .filter((o: any) => o.paymentMode === 'ONLINE')
                .reduce((a: number, b: any) => a + Number(b.totalAmount || 0), 0)
            : Number(rev.paymentBreakdown.ONLINE || 0);
          const displayCash = hasDateFilter
            ? fPayments
                .filter((p: any) => p.method === 'CASH')
                .reduce((a: number, b: any) => a + Number(b.amount || 0), 0) +
              fBills
                .filter((o: any) => o.paymentMode === 'CASH' && o.paymentStatus === 'PAID')
                .reduce((a: number, b: any) => a + Number(b.totalAmount || 0), 0)
            : Number(rev.paymentBreakdown.CASH || 0);
          const displayCardUpi = hasDateFilter
            ? fPayments
                .filter((p: any) => p.method === 'CARD' || p.method === 'MOBILE_WALLET')
                .reduce((a: number, b: any) => a + Number(b.amount || 0), 0) +
              fBills
                .filter(
                  (o: any) =>
                    (o.paymentMode === 'CARD' || o.paymentMode === 'UPI') &&
                    o.paymentStatus === 'PAID',
                )
                .reduce((a: number, b: any) => a + Number(b.totalAmount || 0), 0)
            : Number(rev.paymentBreakdown.CARD_UPI || 0);

          return (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Total Revenue
                </div>
                <div className="font-mono text-2xl font-semibold text-light-primary mt-1">
                  ₹{displayTotalRev.toFixed(2)}
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Room + Day-2 Late Revenue
                </div>
                <div className="font-mono text-2xl font-semibold mt-1">
                  ₹{displayRoomRev.toFixed(2)}
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Kitchen / Table Billing
                </div>
                <div className="font-mono text-2xl font-semibold mt-1">
                  ₹{displayKitchenTableRev.toFixed(2)}
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Room Food Orders
                </div>
                <div className="font-mono text-2xl font-semibold mt-1">
                  ₹{displayRoomFoodRev.toFixed(2)}
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Total GST Collected
                </div>
                <div className="font-mono text-2xl font-semibold text-light-tertiary mt-1">
                  ₹{displayGst.toFixed(2)}
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-5">
              <h2 className="font-headline text-lg font-semibold mb-3">Payment Method Breakdown</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 font-mono text-sm">
                <div className="p-3 rounded-xl bg-light-surface-container-low">
                  Online: ₹{displayOnline.toFixed(2)}
                </div>
                <div className="p-3 rounded-xl bg-light-surface-container-low">
                  Cash: ₹{displayCash.toFixed(2)}
                </div>
                <div className="p-3 rounded-xl bg-light-surface-container-low">
                  Card / UPI: ₹{displayCardUpi.toFixed(2)}
                </div>
              </div>
            </div>

            {(() => {
              const rBookings = (occ?.bookings || []).filter((b: any) => {
                if (!matchesDateFilter(b.checkInDate || b.createdAt)) return false;
                const q = roomRevSearch.trim().toLowerCase();
                const mStatus = roomRevStatus === 'ALL' || b.status === roomRevStatus;
                const guestName = `${b.guest?.firstName || ''} ${b.guest?.lastName || ''}`.toLowerCase();
                const mSearch =
                  !q ||
                  (b.bookingNumber || '').toLowerCase().includes(q) ||
                  (b.room?.roomNumber || '').toLowerCase().includes(q) ||
                  guestName.includes(q);
                return mStatus && mSearch;
              });
              const roomRevTotalPages = Math.max(1, Math.ceil(rBookings.length / PAGE_SIZE));
              const safeRoomRevPage = Math.min(roomRevPage, roomRevTotalPages);
              const pagedRoomRev = rBookings.slice(
                (safeRoomRevPage - 1) * PAGE_SIZE,
                safeRoomRevPage * PAGE_SIZE,
              );
              const getRoomRevAmount = (b: any) => {
                const rate = Number(b.nightlyRate || 0);
                return rate * getBookingNights(b);
              };
              return (
                <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-headline text-lg font-semibold">
                      Room Bookings Revenue Ledger ({rBookings.length})
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 no-print">
                      <input
                        type="text"
                        placeholder="Search booking #, room, guest..."
                        value={roomRevSearch}
                        onChange={(e) => {
                          setRoomRevSearch(e.target.value);
                          setRoomRevPage(1);
                        }}
                        className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs w-48"
                      />
                      <select
                        value={roomRevStatus}
                        onChange={(e) => {
                          setRoomRevStatus(e.target.value);
                          setRoomRevPage(1);
                        }}
                        className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs font-semibold"
                      >
                        <option value="ALL">All Statuses</option>
                        <option value="CHECKED_IN">Checked In</option>
                        <option value="CHECKED_OUT">Checked Out</option>
                        <option value="RESERVED">Reserved</option>
                        <option value="CANCELLED">Cancelled</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          downloadCsvFile(
                            'room-bookings-revenue-report.csv',
                            rBookings.map((b: any) => ({
                              BookingNumber: b.bookingNumber,
                              Room: b.room?.roomNumber || '',
                              Guest: `${b.guest?.firstName || ''} ${b.guest?.lastName || ''}`.trim(),
                              Nights: b.nights || 1,
                              NightlyRateINR: Number(b.nightlyRate || 0).toFixed(2),
                              RoomTotalINR: getRoomRevAmount(b).toFixed(2),
                              Status: b.status,
                              Day2Late: b.lateCheckoutApplied ? 'Yes' : 'No',
                            })),
                          )
                        }
                        className="px-3 py-1.5 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold"
                      >
                        Export CSV
                      </button>
                    </div>
                  </div>
                  {pagedRoomRev.length === 0 ? (
                    <p className="text-sm text-light-on-surface-variant">
                      No room bookings match your filter.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-light-outline-variant text-xs uppercase text-light-on-surface-variant">
                          <tr>
                            <th className="py-2 pr-4">Booking #</th>
                            <th className="py-2 pr-4">Room</th>
                            <th className="py-2 pr-4">Guest</th>
                            <th className="py-2 pr-4">Nights × Rate</th>
                            <th className="py-2 pr-4">Room Revenue</th>
                            <th className="py-2">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-light-outline-variant text-xs">
                          {pagedRoomRev.map((b: any) => (
                            <tr key={b.id}>
                              <td className="py-2 pr-4 font-mono font-semibold">
                                {b.bookingNumber}
                              </td>
                              <td className="py-2 pr-4 font-mono">
                                Room {b.room?.roomNumber || '—'}
                              </td>
                              <td className="py-2 pr-4">
                                {b.guest?.firstName} {b.guest?.lastName}
                              </td>
                              <td className="py-2 pr-4 font-mono">
                                {b.nights || 1} × ₹{Number(b.nightlyRate || 0).toFixed(2)}
                              </td>
                              <td className="py-2 pr-4 font-mono font-semibold">
                                ₹{getRoomRevAmount(b).toFixed(2)}
                              </td>
                              <td className="py-2">
                                <span
                                  className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                    b.status === 'CHECKED_IN'
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : b.status === 'RESERVED'
                                        ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                        : b.status === 'CANCELLED'
                                          ? 'bg-red-50 text-red-700 border border-red-200'
                                          : 'bg-slate-100 text-slate-700 border border-slate-200'
                                  }`}
                                >
                                  {b.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {roomRevTotalPages > 1 && (
                    <div className="flex items-center justify-between pt-2 border-t border-light-outline-variant text-xs">
                      <span className="text-light-on-surface-variant">
                        Page {safeRoomRevPage} of {roomRevTotalPages}
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={safeRoomRevPage <= 1}
                          onClick={() => setRoomRevPage((p) => Math.max(1, p - 1))}
                          className="px-3 py-1 rounded-full border border-light-outline-variant disabled:opacity-40"
                        >
                          Previous
                        </button>
                        <button
                          type="button"
                          disabled={safeRoomRevPage >= roomRevTotalPages}
                          onClick={() =>
                            setRoomRevPage((p) => Math.min(roomRevTotalPages, p + 1))
                          }
                          className="px-3 py-1 rounded-full border border-light-outline-variant disabled:opacity-40"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {(() => {
              const bq = billsSearch.trim().toLowerCase();
              const filteredBills = (rev.recentFoodBills || []).filter((b: any) => {
                if (!matchesDateFilter(b.createdAt)) return false;
                const mSource = billsSource === 'ALL' || b.source === billsSource;
                const mPay = billsPayStatus === 'ALL' || b.paymentStatus === billsPayStatus;
                const mSearch = !bq || (b.orderNumber || '').toLowerCase().includes(bq);
                return mSource && mPay && mSearch;
              });
              const billsTotalPages = Math.max(1, Math.ceil(filteredBills.length / PAGE_SIZE));
              const safeBillsPage = Math.min(billsPage, billsTotalPages);
              const pagedBills = filteredBills.slice(
                (safeBillsPage - 1) * PAGE_SIZE,
                safeBillsPage * PAGE_SIZE,
              );
              return (
            <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-headline text-lg font-semibold">
                  Recent Food Bills Ledger ({filteredBills.length})
                </h2>
                <div className="flex flex-wrap items-center gap-2 no-print">
                  <input
                    type="text"
                    placeholder="Search Order #..."
                    value={billsSearch}
                    onChange={(e) => {
                      setBillsSearch(e.target.value);
                      setBillsPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs w-40"
                  />
                  <select
                    value={billsSource}
                    onChange={(e) => {
                      setBillsSource(e.target.value);
                      setBillsPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="ALL">All Sources</option>
                    <option value="ROOM_QR">Room QR</option>
                    <option value="WAITER_DIRECT">Waiter Direct</option>
                  </select>
                  <select
                    value={billsPayStatus}
                    onChange={(e) => {
                      setBillsPayStatus(e.target.value);
                      setBillsPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="ALL">All Payment Statuses</option>
                    <option value="PAID">Paid</option>
                    <option value="ADDED_TO_FOLIO">Added to Folio</option>
                    <option value="UNPAID">Unpaid</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      downloadCsvFile(
                        'food-bills-ledger.csv',
                        filteredBills.map((b: any) => ({
                          OrderNumber: b.orderNumber,
                          Source: b.source,
                          SubtotalINR: Number(b.subtotal).toFixed(2),
                          GstINR: Number(b.taxAmount).toFixed(2),
                          TotalINR: Number(b.totalAmount).toFixed(2),
                          PaymentMode: b.paymentMode,
                          PaymentStatus: b.paymentStatus,
                        })),
                      )
                    }
                    className="px-3 py-1.5 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold"
                  >
                    Export CSV
                  </button>
                </div>
              </div>
              {pagedBills.length === 0 ? (
                <p className="text-sm text-light-on-surface-variant">No food bills match your filter.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-light-outline-variant text-xs uppercase text-light-on-surface-variant">
                      <tr>
                        <th className="py-2 pr-4">Order #</th>
                        <th className="py-2 pr-4">Source</th>
                        <th className="py-2 pr-4">Subtotal</th>
                        <th className="py-2 pr-4">GST</th>
                        <th className="py-2 pr-4">Total</th>
                        <th className="py-2">Payment</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-outline-variant font-mono text-xs">
                      {pagedBills.map((b: any) => (
                        <tr key={b.id}>
                          <td className="py-2 pr-4 font-semibold">{b.orderNumber}</td>
                          <td className="py-2 pr-4">{b.source}</td>
                          <td className="py-2 pr-4">₹{Number(b.subtotal).toFixed(2)}</td>
                          <td className="py-2 pr-4">₹{Number(b.taxAmount).toFixed(2)}</td>
                          <td className="py-2 pr-4 font-semibold">₹{Number(b.totalAmount).toFixed(2)}</td>
                          <td className="py-2">{b.paymentMode} ({b.paymentStatus})</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {billsTotalPages > 1 && (
                <div className="flex items-center justify-between pt-2 border-t border-light-outline-variant text-xs">
                  <span className="text-light-on-surface-variant">
                    Page {safeBillsPage} of {billsTotalPages}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={safeBillsPage <= 1}
                      onClick={() => setBillsPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 rounded-full border border-light-outline-variant disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={safeBillsPage >= billsTotalPages}
                      onClick={() => setBillsPage((p) => Math.min(billsTotalPages, p + 1))}
                      className="px-3 py-1 rounded-full border border-light-outline-variant disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
              );
            })()}
          </div>
          );
        })()}

        {/* REPORT 2: OCCUPANCY & HOUSEKEEPING */}
        {tab === 'occupancy' && occ && (() => {
          const fOccBookings = (occ.bookings || []).filter((b: any) =>
            bookingOverlapsDateFilter(b),
          );
          const occLateCount = hasDateFilter
            ? fOccBookings.filter((b: any) => b.lateCheckoutApplied).length
            : occ.summary.lateCheckoutsCount;
          const occExtCount = hasDateFilter
            ? fOccBookings.filter((b: any) => b.extendedNights > 0).length
            : occ.summary.extendedStaysCount;
          const occCancelCount = hasDateFilter
            ? fOccBookings.filter((b: any) => b.status === 'CANCELLED').length
            : occ.summary.approvedRoomCancellations;
          const occRoomsCount = hasDateFilter
            ? fOccBookings.filter((b: any) => b.status === 'CHECKED_IN').length
            : occ.summary.occupiedRooms;
          const occPct = occ.summary.totalRooms
            ? Number(((occRoomsCount / occ.summary.totalRooms) * 100).toFixed(1))
            : 0;

          return (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Occupancy ({occ.summary.totalRooms} Rooms)
                </div>
                <div className="font-mono text-2xl font-semibold text-light-primary mt-1">
                  {occPct}% ({occRoomsCount}/{occ.summary.totalRooms})
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Late Checkouts (&gt;10:15 AM)
                </div>
                <div className="font-mono text-2xl font-semibold mt-1">
                  {occLateCount}
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Stay Extensions
                </div>
                <div className="font-mono text-2xl font-semibold mt-1">
                  {occExtCount}
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Room Cancellations
                </div>
                <div className="font-mono text-2xl font-semibold mt-1">
                  {occCancelCount}
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-5">
              <h2 className="font-headline text-lg font-semibold mb-3">
                {occ.summary.totalRooms}-Room Live Status
              </h2>
              <div className="grid grid-cols-3 md:grid-cols-6 gap-2.5">
                {occ.rooms.map((r: any) => (
                  <div
                    key={r.id}
                    className="rounded-xl border border-light-outline-variant p-2.5 text-xs"
                  >
                    <div className="font-mono font-semibold">{r.roomNumber}</div>
                    <div
                      className={`text-[11px] font-semibold ${
                        r.occupancyStatus === 'OCCUPIED' ? 'text-blue-700' : 'text-slate-600'
                      }`}
                    >
                      {r.occupancyStatus}
                    </div>
                    <div
                      className={`text-[11px] font-semibold ${
                        r.cleaningStatus === 'DIRTY'
                          ? 'text-red-600'
                          : r.cleaningStatus === 'CLEAN'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      {r.cleaningStatus}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {(() => {
              const sq = staysSearch.trim().toLowerCase();
              const filteredStays = (occ.bookings || []).filter((b: any) => {
                if (!matchesDateFilter(b.checkInDate || b.createdAt)) return false;
                const mStatus = staysStatus === 'ALL' || b.status === staysStatus;
                const mLate =
                  staysLate === 'ALL' ||
                  (staysLate === 'YES' && b.lateCheckoutApplied) ||
                  (staysLate === 'NO' && !b.lateCheckoutApplied);
                const gName = `${b.guest?.firstName || ''} ${b.guest?.lastName || ''}`.toLowerCase();
                const mSearch =
                  !sq ||
                  (b.bookingNumber || '').toLowerCase().includes(sq) ||
                  (b.room?.roomNumber || '').toLowerCase().includes(sq) ||
                  gName.includes(sq);
                return mStatus && mLate && mSearch;
              });
              const staysTotalPages = Math.max(1, Math.ceil(filteredStays.length / PAGE_SIZE));
              const safeStaysPage = Math.min(staysPage, staysTotalPages);
              const pagedStays = filteredStays.slice(
                (safeStaysPage - 1) * PAGE_SIZE,
                safeStaysPage * PAGE_SIZE,
              );
              return (
            <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-headline text-lg font-semibold">
                  Recent Stays &amp; Late Checkouts ({filteredStays.length})
                </h2>
                <div className="flex flex-wrap items-center gap-2 no-print">
                  <input
                    type="text"
                    placeholder="Search booking #, room, guest..."
                    value={staysSearch}
                    onChange={(e) => {
                      setStaysSearch(e.target.value);
                      setStaysPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs w-48"
                  />
                  <select
                    value={staysStatus}
                    onChange={(e) => {
                      setStaysStatus(e.target.value);
                      setStaysPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="CHECKED_IN">Checked In</option>
                    <option value="RESERVED">Reserved</option>
                    <option value="CHECKED_OUT">Checked Out</option>
                    <option value="CANCELLED">Cancelled</option>
                  </select>
                  <select
                    value={staysLate}
                    onChange={(e) => {
                      setStaysLate(e.target.value as 'ALL' | 'YES' | 'NO');
                      setStaysPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="ALL">All Late Status</option>
                    <option value="YES">Day-2 Late Only</option>
                    <option value="NO">On Time Only</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      downloadCsvFile(
                        'stays-late-checkouts-report.csv',
                        filteredStays.map((b: any) => ({
                          BookingNumber: b.bookingNumber,
                          Room: b.room?.roomNumber || '',
                          Guest: `${b.guest?.firstName || ''} ${b.guest?.lastName || ''}`.trim(),
                          Status: b.status,
                          Day2Late: b.lateCheckoutApplied ? 'Yes' : 'No',
                        })),
                      )
                    }
                    className="px-3 py-1.5 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold"
                  >
                    Export CSV
                  </button>
                </div>
              </div>
              {pagedStays.length === 0 ? (
                <p className="text-sm text-light-on-surface-variant">No bookings match your filter.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-light-outline-variant text-xs uppercase text-light-on-surface-variant">
                      <tr>
                        <th className="py-2 pr-4">Booking #</th>
                        <th className="py-2 pr-4">Room</th>
                        <th className="py-2 pr-4">Guest</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2">Day-2 Late</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-outline-variant text-xs">
                      {pagedStays.map((b: any) => (
                        <tr key={b.id}>
                          <td className="py-2 pr-4 font-mono font-semibold">{b.bookingNumber}</td>
                          <td className="py-2 pr-4 font-mono">{b.room?.roomNumber}</td>
                          <td className="py-2 pr-4">
                            {b.guest?.firstName} {b.guest?.lastName}
                          </td>
                          <td className="py-2 pr-4">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                b.status === 'CHECKED_IN'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : b.status === 'RESERVED'
                                    ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                    : b.status === 'CANCELLED'
                                      ? 'bg-red-50 text-red-700 border border-red-200'
                                      : 'bg-slate-100 text-slate-700 border border-slate-200'
                              }`}
                            >
                              {b.status}
                            </span>
                          </td>
                          <td className="py-2">{b.lateCheckoutApplied ? 'Yes (+Day 2)' : 'No'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {staysTotalPages > 1 && (
                <div className="flex items-center justify-between pt-2 border-t border-light-outline-variant text-xs">
                  <span className="text-light-on-surface-variant">
                    Page {safeStaysPage} of {staysTotalPages}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={safeStaysPage <= 1}
                      onClick={() => setStaysPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 rounded-full border border-light-outline-variant disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={safeStaysPage >= staysTotalPages}
                      onClick={() => setStaysPage((p) => Math.min(staysTotalPages, p + 1))}
                      className="px-3 py-1 rounded-full border border-light-outline-variant disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
              );
            })()}
          </div>
          );
        })()}

        {/* REPORT 3: KITCHEN & CANCELLATIONS */}
        {tab === 'kitchen' && kit && (() => {
          const fKitOrders = (rev?.recentFoodBills || []).filter((o: any) =>
            matchesDateFilter(o.createdAt),
          );
          const fKitCancels = (kit.cancellations || []).filter((c: any) =>
            matchesDateFilter(c.createdAt),
          );
          const kpiTotalOrders = hasDateFilter ? fKitOrders.length : kit.summary.totalFoodOrders;
          const kpiApprovedCancels = hasDateFilter
            ? fKitCancels.filter((c: any) => c.status === 'APPROVED').length
            : kit.summary.approvedCancellations;
          const kpiRoomQr = hasDateFilter
            ? fKitOrders.filter((o: any) => o.source === 'ROOM_QR').length
            : kit.summary.sourceBreakdown.ROOM_QR;
          const kpiTableQr = hasDateFilter
            ? fKitOrders.filter((o: any) => o.source === 'TABLE_QR').length
            : kit.summary.sourceBreakdown.TABLE_QR;
          const kpiWaiter = hasDateFilter
            ? fKitOrders.filter((o: any) => o.source === 'WAITER_DIRECT').length
            : kit.summary.sourceBreakdown.WAITER_DIRECT;

          return (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Total Food Orders
                </div>
                <div className="font-mono text-2xl font-semibold text-light-primary mt-1">
                  {kpiTotalOrders}
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Food Cancellations
                </div>
                <div className="font-mono text-2xl font-semibold mt-1">
                  {kpiApprovedCancels}
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-5">
              <h2 className="font-headline text-lg font-semibold mb-3">
                Orders by Source (Room QR vs Waiter Direct Table Orders)
              </h2>
              <div className={`grid grid-cols-1 ${kpiTableQr > 0 ? 'md:grid-cols-3' : 'md:grid-cols-2'} gap-4 font-mono text-sm`}>
                <div className="p-3 rounded-xl bg-light-surface-container-low">
                  Room QR: {kpiRoomQr}
                </div>
                <div className="p-3 rounded-xl bg-light-surface-container-low">
                  Waiter Direct (Tables): {kpiWaiter}
                </div>
                {kpiTableQr > 0 && (
                  <div className="p-3 rounded-xl bg-light-surface-container-low">
                    Table QR (Legacy): {kpiTableQr}
                  </div>
                )}
              </div>
            </div>

            {(() => {
              const cq = cancelSearch.trim().toLowerCase();
              const filteredCancels = (kit.cancellations || []).filter((c: any) => {
                if (!matchesDateFilter(c.createdAt)) return false;
                const isGuestReq = Boolean(c.reason?.startsWith('[Guest Request]'));
                const mStatus = cancelStatus === 'ALL' || c.status === cancelStatus;
                const mReq =
                  cancelReqBy === 'ALL' ||
                  (cancelReqBy === 'GUEST' && isGuestReq) ||
                  (cancelReqBy === 'STAFF' && !isGuestReq);
                const mSearch =
                  !cq ||
                  (c.foodOrder?.orderNumber || '').toLowerCase().includes(cq) ||
                  (c.reason || '').toLowerCase().includes(cq);
                return mStatus && mReq && mSearch;
              });
              const cancelTotalPages = Math.max(1, Math.ceil(filteredCancels.length / PAGE_SIZE));
              const safeCancelPage = Math.min(cancelPage, cancelTotalPages);
              const pagedCancels = filteredCancels.slice(
                (safeCancelPage - 1) * PAGE_SIZE,
                safeCancelPage * PAGE_SIZE,
              );
              return (
            <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-headline text-lg font-semibold">
                  Food Cancellation Audit Log ({filteredCancels.length})
                </h2>
                <div className="flex flex-wrap items-center gap-2 no-print">
                  <input
                    type="text"
                    placeholder="Search Order # or reason..."
                    value={cancelSearch}
                    onChange={(e) => {
                      setCancelSearch(e.target.value);
                      setCancelPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs w-44"
                  />
                  <select
                    value={cancelReqBy}
                    onChange={(e) => {
                      setCancelReqBy(e.target.value as 'ALL' | 'GUEST' | 'STAFF');
                      setCancelPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="ALL">All Requesters</option>
                    <option value="GUEST">Guest (Mobile QR)</option>
                    <option value="STAFF">Kitchen / Staff</option>
                  </select>
                  <select
                    value={cancelStatus}
                    onChange={(e) => {
                      setCancelStatus(e.target.value);
                      setCancelPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="APPROVED">Approved</option>
                    <option value="REJECTED">Rejected</option>
                    <option value="PENDING">Pending</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      downloadCsvFile(
                        'food-cancellations-audit.csv',
                        filteredCancels.map((c: any) => ({
                          OrderNumber: c.foodOrder?.orderNumber || '',
                          RequestedBy: c.reason?.startsWith('[Guest Request]')
                            ? 'Guest (Mobile QR)'
                            : c.requestedBy
                              ? `${c.requestedBy.firstName} ${c.requestedBy.lastName}`
                              : 'Kitchen / Staff',
                          Reason: c.reason,
                          Status: c.status,
                          ReviewedBy: c.reviewedBy
                            ? `${c.reviewedBy.firstName} ${c.reviewedBy.lastName}`
                            : 'Pending',
                        })),
                      )
                    }
                    className="px-3 py-1.5 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold"
                  >
                    Export CSV
                  </button>
                </div>
              </div>
              {pagedCancels.length === 0 ? (
                <p className="text-sm text-light-on-surface-variant">No cancellation requests match your filter.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-light-outline-variant text-xs uppercase text-light-on-surface-variant">
                      <tr>
                        <th className="py-2 pr-4">Order #</th>
                        <th className="py-2 pr-4">Requested By</th>
                        <th className="py-2 pr-4">Reason</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2">Reviewed By</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-outline-variant text-xs">
                      {pagedCancels.map((c: any) => (
                        <tr key={c.id}>
                          <td className="py-2 pr-4 font-mono font-semibold">
                            {c.foodOrder?.orderNumber}
                          </td>
                          <td className="py-2 pr-4">
                            {c.reason?.startsWith('[Guest Request]')
                              ? 'Guest (Mobile QR)'
                              : c.requestedBy
                                ? `${c.requestedBy.firstName} ${c.requestedBy.lastName}`
                                : 'Kitchen / Staff'}
                          </td>
                          <td className="py-2 pr-4">{c.reason}</td>
                          <td className="py-2 pr-4">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                c.status === 'APPROVED'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : c.status === 'REJECTED'
                                    ? 'bg-red-50 text-red-700 border border-red-200'
                                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                              }`}
                            >
                              {c.status}
                            </span>
                          </td>
                          <td className="py-2">
                            {c.reviewedBy
                              ? `${c.reviewedBy.firstName} ${c.reviewedBy.lastName}`
                              : 'Pending'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {cancelTotalPages > 1 && (
                <div className="flex items-center justify-between pt-2 border-t border-light-outline-variant text-xs">
                  <span className="text-light-on-surface-variant">
                    Page {safeCancelPage} of {cancelTotalPages}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={safeCancelPage <= 1}
                      onClick={() => setCancelPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 rounded-full border border-light-outline-variant disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={safeCancelPage >= cancelTotalPages}
                      onClick={() => setCancelPage((p) => Math.min(cancelTotalPages, p + 1))}
                      className="px-3 py-1 rounded-full border border-light-outline-variant disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
              );
            })()}
          </div>
          );
        })()}

        {/* REPORT 4: PROCUREMENT & STOCK */}
        {tab === 'procurement' && kit && (() => {
          const fPosForKpi = (kit.purchaseOrders || []).filter((po: any) =>
            matchesDateFilter(po.createdAt),
          );
          const kpiPoSpend = hasDateFilter
            ? fPosForKpi
                .filter((p: any) => p.status === 'APPROVED' || p.status === 'RECEIVED')
                .reduce((s: number, p: any) => s + Number(p.totalAmount || 0), 0)
            : Number(kit.summary.procurementSpend || 0);
          const kpiPoTotal = fPosForKpi.length;
          // Live warehouse stock valuation & low-stock alerts always reflect current inventory
          const fInvItems = invItems;
          const totalStockValuation = fInvItems.reduce(
            (sum, i) => sum + Number(i.currentStock) * Number(i.unitCost),
            0,
          );
          const kitchenStockValuation = fInvItems
            .filter((i) => i.category === 'KITCHEN')
            .reduce((sum, i) => sum + Number(i.currentStock) * Number(i.unitCost), 0);
          const roomsStockValuation = fInvItems
            .filter((i) => i.category === 'ROOMS')
            .reduce((sum, i) => sum + Number(i.currentStock) * Number(i.unitCost), 0);
          const lowStockItems = fInvItems.filter((i) => i.isLowStock);
          const healthyStockCount = fInvItems.length - lowStockItems.length;

          return (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Available Stock Value
                </div>
                <div className="font-mono text-2xl font-semibold text-light-primary mt-1">
                  ₹{totalStockValuation.toFixed(2)}
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Procurement Spend (POs)
                </div>
                <div className="font-mono text-2xl font-semibold mt-1">
                  ₹{kpiPoSpend.toFixed(2)}
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Total Stock Items
                </div>
                <div className="font-mono text-2xl font-semibold mt-1">
                  {fInvItems.length}
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Low-Stock Alerts
                </div>
                <div className="font-mono text-2xl font-semibold text-error mt-1">
                  {lowStockItems.length}
                </div>
              </div>
              <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4">
                <div className="text-xs uppercase text-light-on-surface-variant font-semibold">
                  Total Purchase Orders
                </div>
                <div className="font-mono text-2xl font-semibold mt-1">
                  {kpiPoTotal}
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-5">
              <h2 className="font-headline text-lg font-semibold mb-3">
                Stock Valuation &amp; Health Breakdown
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 font-mono text-sm">
                <div className="p-3 rounded-xl bg-light-surface-container-low">
                  Kitchen Stock Value: <strong>₹{kitchenStockValuation.toFixed(2)}</strong>
                </div>
                <div className="p-3 rounded-xl bg-light-surface-container-low">
                  Rooms Stock Value: <strong>₹{roomsStockValuation.toFixed(2)}</strong>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200">
                  In-Stock Items: <strong>{healthyStockCount}</strong>
                </div>
                <div className="p-3 rounded-xl bg-red-50 text-red-800 border border-red-200">
                  Low-Stock Items: <strong>{lowStockItems.length}</strong>
                </div>
              </div>
            </div>

            {/* Low-Stock & Reorder Summary */}
            {(() => {
              const lq = lowSearch.trim().toLowerCase();
              const filteredLow = lowStockItems.filter((item: any) => {
                const mCat = lowCat === 'ALL' || item.category === lowCat;
                const mSearch =
                  !lq ||
                  item.name.toLowerCase().includes(lq) ||
                  item.sku.toLowerCase().includes(lq);
                return mCat && mSearch;
              });
              const lowTotalPages = Math.max(1, Math.ceil(filteredLow.length / PAGE_SIZE));
              const safeLowPage = Math.min(lowPage, lowTotalPages);
              const pagedLow = filteredLow.slice(
                (safeLowPage - 1) * PAGE_SIZE,
                safeLowPage * PAGE_SIZE,
              );
              return (
            <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-headline text-lg font-semibold text-error">
                  Low-Stock &amp; Reorder Summary ({filteredLow.length})
                </h2>
                <div className="flex flex-wrap items-center gap-2 no-print">
                  <input
                    type="text"
                    placeholder="Search item or SKU..."
                    value={lowSearch}
                    onChange={(e) => {
                      setLowSearch(e.target.value);
                      setLowPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs w-44"
                  />
                  <select
                    value={lowCat}
                    onChange={(e) => {
                      setLowCat(e.target.value as 'ALL' | 'KITCHEN' | 'ROOMS');
                      setLowPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="ALL">All Categories</option>
                    <option value="KITCHEN">Kitchen</option>
                    <option value="ROOMS">Rooms</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      downloadCsvFile(
                        'low-stock-reorder-report.csv',
                        filteredLow.map((item: any) => {
                          const shortage = Math.max(
                            0,
                            Number(item.minStockThreshold) - Number(item.currentStock),
                          );
                          return {
                            ItemName: item.name,
                            SKU: item.sku,
                            Category: item.category,
                            CurrentStock: `${item.currentStock} ${item.unit}`,
                            MinThreshold: `${item.minStockThreshold} ${item.unit}`,
                            Shortage: `${shortage} ${item.unit}`,
                            UnitPriceINR: Number(item.unitCost).toFixed(2),
                            EstReorderCostINR: (shortage * Number(item.unitCost)).toFixed(2),
                          };
                        }),
                      )
                    }
                    className="px-3 py-1.5 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold"
                  >
                    Export CSV
                  </button>
                </div>
              </div>
              {pagedLow.length === 0 ? (
                <p className="text-sm text-emerald-700">No low-stock items match your filter.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-light-outline-variant text-xs uppercase text-light-on-surface-variant">
                      <tr>
                        <th className="py-2 pr-4">Item &amp; SKU</th>
                        <th className="py-2 pr-4">Category</th>
                        <th className="py-2 pr-4">Current Stock</th>
                        <th className="py-2 pr-4">Min Threshold</th>
                        <th className="py-2 pr-4">Shortage</th>
                        <th className="py-2 pr-4">Unit Price</th>
                        <th className="py-2">Est. Reorder Cost</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-outline-variant text-xs">
                      {pagedLow.map((item: any) => {
                        const shortage = Math.max(
                          0,
                          Number(item.minStockThreshold) - Number(item.currentStock),
                        );
                        const reorderCost = shortage * Number(item.unitCost);
                        return (
                          <tr key={item.id}>
                            <td className="py-2 pr-4">
                              <div className="font-semibold">{item.name}</div>
                              <div className="font-mono text-light-on-surface-variant">{item.sku}</div>
                            </td>
                            <td className="py-2 pr-4">{item.category}</td>
                            <td className="py-2 pr-4 font-mono font-semibold text-red-700">
                              {item.currentStock} {item.unit}
                            </td>
                            <td className="py-2 pr-4 font-mono">
                              {item.minStockThreshold} {item.unit}
                            </td>
                            <td className="py-2 pr-4 font-mono font-semibold text-amber-800">
                              {shortage} {item.unit}
                            </td>
                            <td className="py-2 pr-4 font-mono">
                              ₹{Number(item.unitCost).toFixed(2)}
                            </td>
                            <td className="py-2 font-mono font-semibold">
                              ₹{reorderCost.toFixed(2)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {lowTotalPages > 1 && (
                <div className="flex items-center justify-between pt-2 border-t border-light-outline-variant text-xs">
                  <span className="text-light-on-surface-variant">
                    Page {safeLowPage} of {lowTotalPages}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={safeLowPage <= 1}
                      onClick={() => setLowPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 rounded-full border border-light-outline-variant disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={safeLowPage >= lowTotalPages}
                      onClick={() => setLowPage((p) => Math.min(lowTotalPages, p + 1))}
                      className="px-3 py-1 rounded-full border border-light-outline-variant disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
              );
            })()}

            {/* Available Stock & Valuation Summary */}
            {(() => {
              const iq = invSearch.trim().toLowerCase();
              const filteredInv = fInvItems.filter((item: any) => {
                const mCat = invCat === 'ALL' || item.category === invCat;
                const mStatus =
                  invStatus === 'ALL' ||
                  (invStatus === 'LOW' && item.isLowStock) ||
                  (invStatus === 'IN_STOCK' && !item.isLowStock);
                const mSearch =
                  !iq ||
                  item.name.toLowerCase().includes(iq) ||
                  item.sku.toLowerCase().includes(iq);
                return mCat && mStatus && mSearch;
              });
              const invTotalPages = Math.max(1, Math.ceil(filteredInv.length / PAGE_SIZE));
              const safeInvPage = Math.min(invPage, invTotalPages);
              const pagedInv = filteredInv.slice(
                (safeInvPage - 1) * PAGE_SIZE,
                safeInvPage * PAGE_SIZE,
              );
              return (
            <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-headline text-lg font-semibold">
                  Available Stock &amp; Price Valuation ({filteredInv.length})
                </h2>
                <div className="flex flex-wrap items-center gap-2 no-print">
                  <input
                    type="text"
                    placeholder="Search item or SKU..."
                    value={invSearch}
                    onChange={(e) => {
                      setInvSearch(e.target.value);
                      setInvPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs w-44"
                  />
                  <select
                    value={invCat}
                    onChange={(e) => {
                      setInvCat(e.target.value as 'ALL' | 'KITCHEN' | 'ROOMS');
                      setInvPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="ALL">All Categories</option>
                    <option value="KITCHEN">Kitchen</option>
                    <option value="ROOMS">Rooms</option>
                  </select>
                  <select
                    value={invStatus}
                    onChange={(e) => {
                      setInvStatus(e.target.value as 'ALL' | 'LOW' | 'IN_STOCK');
                      setInvPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="LOW">Low Stock Only</option>
                    <option value="IN_STOCK">In Stock Only</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      downloadCsvFile(
                        'available-stock-valuation-report.csv',
                        filteredInv.map((item: any) => ({
                          ItemName: item.name,
                          SKU: item.sku,
                          Category: item.category,
                          AvailableStock: `${item.currentStock} ${item.unit}`,
                          MinThreshold: `${item.minStockThreshold} ${item.unit}`,
                          UnitPriceINR: Number(item.unitCost).toFixed(2),
                          TotalValueINR: (
                            Number(item.currentStock) * Number(item.unitCost)
                          ).toFixed(2),
                          Status: item.isLowStock ? 'LOW STOCK' : 'IN STOCK',
                        })),
                      )
                    }
                    className="px-3 py-1.5 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold"
                  >
                    Export CSV
                  </button>
                </div>
              </div>
              {pagedInv.length === 0 ? (
                <p className="text-sm text-light-on-surface-variant">No inventory items match your filter.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-light-outline-variant text-xs uppercase text-light-on-surface-variant">
                      <tr>
                        <th className="py-2 pr-4">Item &amp; SKU</th>
                        <th className="py-2 pr-4">Category</th>
                        <th className="py-2 pr-4">Available Stock</th>
                        <th className="py-2 pr-4">Min Threshold</th>
                        <th className="py-2 pr-4">Unit Price</th>
                        <th className="py-2 pr-4">Total Value</th>
                        <th className="py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-outline-variant text-xs">
                      {pagedInv.map((item: any) => {
                        const stockVal = Number(item.currentStock) * Number(item.unitCost);
                        return (
                          <tr key={item.id}>
                            <td className="py-2 pr-4">
                              <div className="font-semibold">{item.name}</div>
                              <div className="font-mono text-light-on-surface-variant">{item.sku}</div>
                            </td>
                            <td className="py-2 pr-4">{item.category}</td>
                            <td className="py-2 pr-4 font-mono font-semibold">
                              {item.currentStock} {item.unit}
                            </td>
                            <td className="py-2 pr-4 font-mono text-light-on-surface-variant">
                              {item.minStockThreshold} {item.unit}
                            </td>
                            <td className="py-2 pr-4 font-mono">
                              ₹{Number(item.unitCost).toFixed(2)}
                            </td>
                            <td className="py-2 pr-4 font-mono font-semibold">
                              ₹{stockVal.toFixed(2)}
                            </td>
                            <td className="py-2">
                              <span
                                className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  item.isLowStock
                                    ? 'bg-red-50 text-red-700 border border-red-200'
                                    : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                }`}
                              >
                                {item.isLowStock ? 'LOW STOCK' : 'IN STOCK'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {invTotalPages > 1 && (
                <div className="flex items-center justify-between pt-2 border-t border-light-outline-variant text-xs">
                  <span className="text-light-on-surface-variant">
                    Page {safeInvPage} of {invTotalPages}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={safeInvPage <= 1}
                      onClick={() => setInvPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 rounded-full border border-light-outline-variant disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={safeInvPage >= invTotalPages}
                      onClick={() => setInvPage((p) => Math.min(invTotalPages, p + 1))}
                      className="px-3 py-1 rounded-full border border-light-outline-variant disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
              );
            })()}

            {(() => {
              const pq = poRepSearch.trim().toLowerCase();
              const filteredPos = (kit.purchaseOrders || []).filter((po: any) => {
                if (!matchesDateFilter(po.createdAt)) return false;
                const mCat = poRepCat === 'ALL' || po.category === poRepCat;
                const mStatus = poRepStatus === 'ALL' || po.status === poRepStatus;
                const mSearch =
                  !pq ||
                  po.poNumber.toLowerCase().includes(pq) ||
                  (po.supplier?.name || '').toLowerCase().includes(pq);
                return mCat && mStatus && mSearch;
              });
              const poTotalPages = Math.max(1, Math.ceil(filteredPos.length / PAGE_SIZE));
              const safePoPage = Math.min(poPage, poTotalPages);
              const pagedPos = filteredPos.slice(
                (safePoPage - 1) * PAGE_SIZE,
                safePoPage * PAGE_SIZE,
              );
              return (
            <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-headline text-lg font-semibold">
                  Purchase Orders Report ({filteredPos.length})
                </h2>
                <div className="flex flex-wrap items-center gap-2 no-print">
                  <input
                    type="text"
                    placeholder="Search PO # or supplier..."
                    value={poRepSearch}
                    onChange={(e) => {
                      setPoRepSearch(e.target.value);
                      setPoPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs w-44"
                  />
                  <select
                    value={poRepCat}
                    onChange={(e) => {
                      setPoRepCat(e.target.value as 'ALL' | 'KITCHEN' | 'ROOMS');
                      setPoPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="ALL">All Categories</option>
                    <option value="KITCHEN">Kitchen</option>
                    <option value="ROOMS">Rooms</option>
                  </select>
                  <select
                    value={poRepStatus}
                    onChange={(e) => {
                      setPoRepStatus(e.target.value);
                      setPoPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="PENDING_ADMIN_APPROVAL">Pending Approval</option>
                    <option value="APPROVED">Approved</option>
                    <option value="RECEIVED">Received</option>
                    <option value="REJECTED">Rejected</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      downloadCsvFile(
                        'purchase-orders-report.csv',
                        filteredPos.map((po: any) => ({
                          PONumber: po.poNumber,
                          Category: po.category,
                          Supplier: po.supplier?.name || '',
                          AmountINR: Number(po.totalAmount).toFixed(2),
                          Status: po.status,
                          CreatedAt: po.createdAt ? new Date(po.createdAt).toLocaleString() : '',
                        })),
                      )
                    }
                    className="px-3 py-1.5 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold"
                  >
                    Export CSV
                  </button>
                </div>
              </div>
              {pagedPos.length === 0 ? (
                <p className="text-sm text-light-on-surface-variant">No purchase orders match your filter.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-light-outline-variant text-xs uppercase text-light-on-surface-variant">
                      <tr>
                        <th className="py-2 pr-4">PO #</th>
                        <th className="py-2 pr-4">Category</th>
                        <th className="py-2 pr-4">Supplier</th>
                        <th className="py-2 pr-4">Amount</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2">Created</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-outline-variant text-xs">
                      {pagedPos.map((po: any) => (
                        <tr key={po.id}>
                          <td className="py-2 pr-4 font-mono font-semibold">{po.poNumber}</td>
                          <td className="py-2 pr-4">{po.category}</td>
                          <td className="py-2 pr-4">{po.supplier?.name || '—'}</td>
                          <td className="py-2 pr-4 font-mono font-semibold">
                            ₹{Number(po.totalAmount).toFixed(2)}
                          </td>
                          <td className="py-2 pr-4">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                po.status === 'APPROVED' || po.status === 'RECEIVED'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : po.status === 'REJECTED'
                                    ? 'bg-red-50 text-red-700 border border-red-200'
                                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                              }`}
                            >
                              {po.status}
                            </span>
                          </td>
                          <td className="py-2 font-mono text-light-on-surface-variant">
                            {po.createdAt ? new Date(po.createdAt).toLocaleString() : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {poTotalPages > 1 && (
                <div className="flex items-center justify-between pt-2 border-t border-light-outline-variant text-xs">
                  <span className="text-light-on-surface-variant">
                    Page {safePoPage} of {poTotalPages}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={safePoPage <= 1}
                      onClick={() => setPoPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 rounded-full border border-light-outline-variant disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={safePoPage >= poTotalPages}
                      onClick={() => setPoPage((p) => Math.min(poTotalPages, p + 1))}
                      className="px-3 py-1 rounded-full border border-light-outline-variant disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
              );
            })()}
          </div>
          );
        })()}
      </div>
  );
}
