'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { PERMISSION_CODES } from '@hrms/shared';
import { Building2, ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { apiFetch } from '@/lib/api-client';

interface OrganizationOverview {
  id: string;
  name: string;
  slug: string;
  _count: {
    properties: number;
    users: number;
    roles: number;
  };
}

export default function DashboardOverviewPage() {
  const { user, hasPermission } = useAuth();
  const [org, setOrg] = useState<OrganizationOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<OrganizationOverview>('/organization')
      .then(setOrg)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load organization'));
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          System Foundation Overview
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Phase 1 operational foundation for {user?.organization.name}. Core authentication,
          RBAC, organization/property structure, and audit logging are active.
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold uppercase tracking-wide">Properties</span>
            <Building2 className="h-4 w-4 text-brand-700" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {org?._count.properties ?? '—'}
          </div>
          {hasPermission(PERMISSION_CODES.PROPERTY_VIEW) && (
            <Link
              href="/dashboard/properties"
              className="mt-3 inline-block text-xs font-semibold text-brand-700 hover:underline"
            >
              Manage properties &rarr;
            </Link>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold uppercase tracking-wide">Authorized Staff</span>
            <Users className="h-4 w-4 text-brand-700" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {org?._count.users ?? '—'}
          </div>
          {hasPermission(PERMISSION_CODES.USER_VIEW) && (
            <Link
              href="/dashboard/users"
              className="mt-3 inline-block text-xs font-semibold text-brand-700 hover:underline"
            >
              Manage users &rarr;
            </Link>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold uppercase tracking-wide">RBAC Roles</span>
            <ShieldCheck className="h-4 w-4 text-brand-700" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {org?._count.roles ?? '—'}
          </div>
          {hasPermission(PERMISSION_CODES.ROLE_VIEW) && (
            <Link
              href="/dashboard/roles"
              className="mt-3 inline-block text-xs font-semibold text-brand-700 hover:underline"
            >
              Inspect permission matrix &rarr;
            </Link>
          )}
        </div>
      </div>

      <div className="rounded-lg border border-amber-200 bg-amber-50 p-5">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <div>
            <h2 className="text-sm font-bold text-amber-900">
              Enforced Security Invariant: Food Order Cancellation Control
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-amber-800">
              Per client specification, Reception, Waiter, Kitchen, and Procurement roles are
              blocked at the API &amp; RBAC layer from holding{' '}
              <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">
                FOOD_ORDER_CANCEL_APPROVE
              </code>
              . Only an authorized{' '}
              <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">MASTER_MANAGER</code>{' '}
              may approve or reject confirmed food order cancellation requests.
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-bold text-slate-900">
          Your Active Session &amp; Granted Permissions ({user?.permissions.length ?? 0})
        </h2>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {user?.permissions.map((perm) => (
            <span
              key={perm}
              className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-700"
            >
              {perm}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
