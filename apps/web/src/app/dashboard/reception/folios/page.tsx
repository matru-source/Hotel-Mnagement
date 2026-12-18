'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { PERMISSION_CODES } from '@hrms/shared';
import { ReceiptText, Search } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { ApiError, apiFetch } from '@/lib/api-client';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';
import { HotelLoader } from '@/components/hotel-loader';

interface FolioListItem {
  id: string;
  folioNumber: string;
  status: 'OPEN' | 'SETTLED' | 'CLOSED_WITH_BALANCE';
  currency: string;
  balanceSnapshot: string;
  openedAt: string;
  closedAt: string | null;
  booking: {
    id: string;
    bookingNumber: string;
    status: string;
    room: {
      roomNumber: string;
    };
  };
  guest: {
    firstName: string;
    lastName: string;
  };
}

const STATUS_BADGE: Record<FolioListItem['status'], string> = {
  OPEN: 'bg-sky-50 text-sky-700',
  SETTLED: 'bg-emerald-50 text-emerald-700',
  CLOSED_WITH_BALANCE: 'bg-amber-50 text-amber-800',
};

export default function FoliosDirectoryPage() {
  const { selectedPropertyId, hasPermission } = useAuth();
  const canManageFolios = hasPermission(PERMISSION_CODES.FOLIO_MANAGE);

  const [folios, setFolios] = useState<FolioListItem[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadFolios = useCallback(async (silent = false) => {
    if (!selectedPropertyId || !canManageFolios) {
      if (!silent) setLoading(false);
      return;
    }
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const qs = new URLSearchParams();
      if (statusFilter) qs.set('status', statusFilter);
      if (search.trim()) qs.set('search', search.trim());
      const query = qs.toString() ? `?${qs.toString()}` : '';
      const list = await apiFetch<FolioListItem[]>(
        `/properties/${selectedPropertyId}/folios${query}`,
      );
      setFolios(list);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load room folios');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [selectedPropertyId, canManageFolios, statusFilter, search]);

  useEffect(() => {
    void loadFolios();
  }, [loadFolios]);

  useAutoRefresh(() => loadFolios(true), 15000, Boolean(selectedPropertyId && canManageFolios));

  if (!canManageFolios) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        You do not hold `FOLIO_MANAGE` permission to access guest room folios.
      </div>
    );
  }

  if (!selectedPropertyId) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-600">
        Select an active property in the header to view guest room folios.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Guest Room Folios &amp; Billing</h1>
        <p className="mt-1 text-sm text-slate-600">
          Open, settled, and outstanding balance folios with itemized ledger and payment history.
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search folio #, booking #, room #, or guest..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Folio Statuses</option>
          <option value="OPEN">Open</option>
          <option value="SETTLED">Settled</option>
          <option value="CLOSED_WITH_BALANCE">Closed With Balance</option>
        </select>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">Folio</th>
              <th className="px-4 py-3">Guest &amp; Room</th>
              <th className="px-4 py-3">Booking</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Balance Due</th>
              <th className="px-4 py-3 text-right">Ledger</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                  <HotelLoader label="Loading folios..." />
                </td>
              </tr>
            ) : folios.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                  No room folios found.
                </td>
              </tr>
            ) : (
              folios.map((folio) => (
                <tr key={folio.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                    {folio.folioNumber}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">
                      {folio.guest.firstName} {folio.guest.lastName}
                    </div>
                    <div className="text-xs text-slate-500">
                      Room {folio.booking.room.roomNumber}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-700">
                    {folio.booking.bookingNumber}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                        STATUS_BADGE[folio.status]
                      }`}
                    >
                      {folio.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-sm font-bold text-slate-900">
                    {folio.balanceSnapshot} {folio.currency}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      href={`/dashboard/reception/folios/${folio.id}`}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <ReceiptText className="h-3.5 w-3.5" />
                      Open Ledger
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
