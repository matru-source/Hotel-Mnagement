'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PERMISSION_CODES, PropertyType } from '@hrms/shared';
import { Building2, Plus } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { ApiError, apiFetch } from '@/lib/api-client';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';
import { HotelLoader } from '@/components/hotel-loader';

interface PropertyItem {
  id: string;
  name: string;
  code: string;
  type: PropertyType;
  timezone: string;
  currency: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  isActive: boolean;
}

export default function PropertiesPage() {
  const { hasPermission } = useAuth();
  const [properties, setProperties] = useState<PropertyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [type, setType] = useState<PropertyType>(PropertyType.HOTEL_AND_RESTAURANT);
  const [currency, setCurrency] = useState('USD');
  const [timezone, setTimezone] = useState('UTC');
  const [submitting, setSubmitting] = useState(false);

  const canManage = hasPermission(PERMISSION_CODES.PROPERTY_MANAGE);

  const loadProperties = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const list = await apiFetch<PropertyItem[]>('/properties');
      setProperties(list);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load properties');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProperties();
  }, [loadProperties]);

  useAutoRefresh(() => loadProperties(true), 15000);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch('/properties', {
        method: 'POST',
        body: JSON.stringify({ name, code, type, currency, timezone }),
      });
      setShowCreate(false);
      setName('');
      setCode('');
      await loadProperties();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create property');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Organization &amp; Properties</h1>
          <p className="mt-1 text-sm text-slate-600">
            Hotel, restaurant, and combined properties registered under your organization.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => setShowCreate((prev) => !prev)}
            className="inline-flex items-center gap-2 rounded-md bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800"
          >
            <Plus className="h-4 w-4" />
            Add Property
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {showCreate && canManage && (
        <form
          onSubmit={handleCreate}
          className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm"
        >
          <h2 className="text-sm font-bold text-slate-900">Register New Property</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Property Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Property Code</label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="GHHB-02"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Property Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as PropertyType)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value={PropertyType.HOTEL_AND_RESTAURANT}>Hotel &amp; Restaurant</option>
                <option value={PropertyType.HOTEL}>Hotel Only</option>
                <option value={PropertyType.RESTAURANT}>Restaurant Only</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Currency</label>
              <input
                type="text"
                required
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Timezone</label>
              <input
                type="text"
                required
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
            >
              {submitting ? 'Saving...' : 'Create Property'}
            </button>
          </div>
        </form>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {loading ? (
          <div className="md:col-span-2 rounded-lg border border-slate-200 bg-white p-6 flex justify-center">
            <HotelLoader label="Loading properties..." />
          </div>
        ) : (
          properties.map((prop) => (
            <div
              key={prop.id}
              className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2.5">
                  <Building2 className="h-5 w-5 text-brand-700" />
                  <div>
                    <h2 className="text-base font-bold text-slate-900">{prop.name}</h2>
                    <div className="font-mono text-xs text-slate-500">{prop.code}</div>
                  </div>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                    prop.isActive
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {prop.isActive ? 'Active' : 'Inactive'}
                </span>
              </div>
              <dl className="mt-4 grid grid-cols-3 gap-2 text-xs">
                <div>
                  <dt className="text-slate-400">Type</dt>
                  <dd className="font-semibold text-slate-700">{prop.type}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">Currency</dt>
                  <dd className="font-semibold text-slate-700">{prop.currency}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">Timezone</dt>
                  <dd className="font-semibold text-slate-700">{prop.timezone}</dd>
                </div>
              </dl>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
