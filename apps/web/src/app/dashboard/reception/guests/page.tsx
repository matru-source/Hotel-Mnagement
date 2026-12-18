'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PERMISSION_CODES } from '@hrms/shared';
import { Pencil, Plus, Search } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { ApiError, apiFetch } from '@/lib/api-client';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';
import { HotelLoader } from '@/components/hotel-loader';

interface GuestItem {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  idType: string | null;
  idNumberLast4: string | null;
  nationality: string | null;
  address: string | null;
  notes: string | null;
  _count?: { bookings: number };
}

interface GuestListResponse {
  items: GuestItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export default function GuestsDirectoryPage() {
  const { hasPermission } = useAuth();
  const canManageGuests = hasPermission(PERMISSION_CODES.GUEST_MANAGE);

  const [data, setData] = useState<GuestListResponse | null>(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingGuestId, setEditingGuestId] = useState<string | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [idType, setIdType] = useState('');
  const [idNumberLast4, setIdNumberLast4] = useState('');
  const [nationality, setNationality] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadGuests = useCallback(async (silent = false) => {
    if (!canManageGuests) {
      if (!silent) setLoading(false);
      return;
    }
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const qs = new URLSearchParams({ page: String(page), limit: '20' });
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiFetch<GuestListResponse>(`/guests?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load guests');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [canManageGuests, page, search]);

  useEffect(() => {
    void loadGuests();
  }, [loadGuests]);

  useAutoRefresh(() => loadGuests(true), 15000, Boolean(canManageGuests));

  if (!canManageGuests) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        You do not hold `GUEST_MANAGE` permission to access guest profiles.
      </div>
    );
  }

  const resetForm = () => {
    setEditingGuestId(null);
    setFirstName('');
    setLastName('');
    setEmail('');
    setPhone('');
    setIdType('');
    setIdNumberLast4('');
    setNationality('');
    setNotes('');
  };

  const openCreateForm = () => {
    resetForm();
    setShowForm(true);
  };

  const openEditForm = (guest: GuestItem) => {
    setEditingGuestId(guest.id);
    setFirstName(guest.firstName);
    setLastName(guest.lastName);
    setEmail(guest.email ?? '');
    setPhone(guest.phone ?? '');
    setIdType(guest.idType ?? '');
    setIdNumberLast4(guest.idNumberLast4 ?? '');
    setNationality(guest.nationality ?? '');
    setNotes(guest.notes ?? '');
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        firstName,
        lastName,
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        idType: idType.trim() || undefined,
        idNumberLast4: idNumberLast4.trim() || undefined,
        nationality: nationality.trim() || undefined,
        notes: notes.trim() || undefined,
      };

      if (editingGuestId) {
        await apiFetch(`/guests/${editingGuestId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            ...payload,
            email: email.trim() || null,
            phone: phone.trim() || null,
            idType: idType.trim() || null,
            idNumberLast4: idNumberLast4.trim() || null,
            nationality: nationality.trim() || null,
            notes: notes.trim() || null,
          }),
        });
      } else {
        await apiFetch('/guests', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }

      setShowForm(false);
      resetForm();
      await loadGuests();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save guest profile');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Guest Directory</h1>
          <p className="mt-1 text-sm text-slate-600">
            Create, search, and maintain guest profiles for hotel stays.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex items-center gap-2 rounded-md bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800"
        >
          <Plus className="h-4 w-4" />
          New Guest
        </button>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm"
        >
          <h2 className="text-sm font-bold text-slate-900">
            {editingGuestId ? 'Update Guest Profile' : 'Create Guest Profile'}
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700">First Name</label>
              <input
                type="text"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Last Name</label>
              <input
                type="text"
                required
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Phone</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">ID Type</label>
              <input
                type="text"
                placeholder="PASSPORT / NATIONAL_ID"
                value={idType}
                onChange={(e) => setIdType(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                ID Last 4 Digits Only
              </label>
              <input
                type="text"
                maxLength={8}
                placeholder="1234"
                value={idNumberLast4}
                onChange={(e) => setIdNumberLast4(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Nationality</label>
              <input
                type="text"
                value={nationality}
                onChange={(e) => setNationality(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800"
            >
              {submitting ? 'Saving...' : editingGuestId ? 'Save Changes' : 'Create Guest'}
            </button>
          </div>
        </form>
      )}

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
        <input
          type="text"
          placeholder="Search guest by name, phone, or email..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-brand-600 focus:outline-none"
        />
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">Guest Name</th>
              <th className="px-4 py-3">Contact</th>
              <th className="px-4 py-3">ID Verification</th>
              <th className="px-4 py-3">Stays</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                  <HotelLoader label="Loading guests..." />
                </td>
              </tr>
            ) : !data || data.items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                  No guest profiles found.
                </td>
              </tr>
            ) : (
              data.items.map((guest) => (
                <tr key={guest.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">
                      {guest.firstName} {guest.lastName}
                    </div>
                    {guest.nationality && (
                      <div className="text-xs text-slate-500">{guest.nationality}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <div>{guest.email || '—'}</div>
                    <div>{guest.phone || '—'}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {guest.idType
                      ? `${guest.idType}${guest.idNumberLast4 ? ` · ****${guest.idNumberLast4}` : ''}`
                      : '—'}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    {guest._count?.bookings ?? 0}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => openEditForm(guest)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </button>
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
