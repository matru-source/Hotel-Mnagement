'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PERMISSION_CODES } from '@hrms/shared';
import { ShieldCheck } from 'lucide-react';
import { ApiError, apiFetch } from '@/lib/api-client';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';
import { HotelLoader } from '@/components/hotel-loader';

interface PermissionItem {
  id: string;
  code: string;
  module: string;
  description: string;
}

interface RoleItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  assignedUsersCount: number;
  permissions: PermissionItem[];
}

export default function RolesPage() {
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRoles = useCallback((silent = false) => {
    apiFetch<RoleItem[]>('/roles')
      .then(setRoles)
      .catch((err) => {
        if (!silent) setError(err instanceof ApiError ? err.message : 'Failed to load roles');
      })
      .finally(() => {
        if (!silent) setLoading(false);
      });
  }, []);

  useEffect(() => {
    loadRoles();
  }, [loadRoles]);

  useAutoRefresh(() => loadRoles(true), 15000);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Roles &amp; Permissions</h1>
        <p className="mt-1 text-sm text-slate-600">
          Backend-enforced RBAC definitions aligned with the client&apos;s architecture.
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-lg border border-slate-200 bg-white p-6 flex justify-center">
          <HotelLoader label="Loading roles..." />
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {roles.map((role) => {
            const canApproveCancel = role.permissions.some(
              (p) => p.code === PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE,
            );
            return (
              <div
                key={role.id}
                className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-brand-700" />
                      <h2 className="text-base font-bold text-slate-900">{role.name}</h2>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                        {role.code}
                      </span>
                    </div>
                    {role.description && (
                      <p className="mt-1 text-xs text-slate-600">{role.description}</p>
                    )}
                  </div>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                    {role.assignedUsersCount} assignments
                  </span>
                </div>

                {canApproveCancel && (
                  <div className="mt-3 rounded border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
                    Authorized Food Order Cancellation Approver
                  </div>
                )}

                <div className="mt-4 flex flex-wrap gap-1.5">
                  {role.permissions.map((perm) => (
                    <span
                      key={perm.id}
                      title={perm.description}
                      className={`rounded border px-2 py-0.5 font-mono text-[11px] ${
                        perm.code === PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE
                          ? 'border-emerald-300 bg-emerald-50 font-semibold text-emerald-800'
                          : 'border-slate-200 bg-slate-50 text-slate-700'
                      }`}
                    >
                      {perm.code}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
