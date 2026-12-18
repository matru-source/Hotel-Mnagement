'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { PERMISSION_CODES } from '@hrms/shared';
import { Building2, ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { apiFetch } from '@/lib/api-client';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';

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

  const loadOverview = useCallback(() => {
    apiFetch<OrganizationOverview>('/organization')
      .then(setOrg)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load organization'));
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useAutoRefresh(loadOverview, 15000);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-headline text-2xl font-semibold text-light-on-background">
          System Foundation Overview
        </h1>
        <p className="mt-1 text-sm text-light-on-surface-variant">
          Operational command center for {user?.organization.name}. Core authentication,
          RBAC, 18-room operations, QR dining, procurement, and audit logging are active.
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-light-outline-variant bg-light-surface p-5 shadow-sm">
          <div className="flex items-center justify-between text-light-on-surface-variant">
            <span className="text-xs font-semibold uppercase tracking-wide">Properties</span>
            <Building2 className="h-4 w-4 text-light-primary" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-light-on-surface">
            {org?._count.properties ?? '—'}
          </div>
          {hasPermission(PERMISSION_CODES.PROPERTY_VIEW) && (
            <Link
              href="/dashboard/properties"
              className="mt-3 inline-block text-xs font-semibold text-light-primary hover:underline"
            >
              Manage properties &rarr;
            </Link>
          )}
        </div>

        <div className="rounded-2xl border border-light-outline-variant bg-light-surface p-5 shadow-sm">
          <div className="flex items-center justify-between text-light-on-surface-variant">
            <span className="text-xs font-semibold uppercase tracking-wide">Authorized Staff</span>
            <Users className="h-4 w-4 text-light-primary" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-light-on-surface">
            {org?._count.users ?? '—'}
          </div>
          {hasPermission(PERMISSION_CODES.USER_VIEW) && (
            <Link
              href="/dashboard/users"
              className="mt-3 inline-block text-xs font-semibold text-light-primary hover:underline"
            >
              Manage users &rarr;
            </Link>
          )}
        </div>

        <div className="rounded-2xl border border-light-outline-variant bg-light-surface p-5 shadow-sm">
          <div className="flex items-center justify-between text-light-on-surface-variant">
            <span className="text-xs font-semibold uppercase tracking-wide">RBAC Roles</span>
            <ShieldCheck className="h-4 w-4 text-light-primary" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-light-on-surface">
            {org?._count.roles ?? '—'}
          </div>
          {hasPermission(PERMISSION_CODES.ROLE_VIEW) && (
            <Link
              href="/dashboard/roles"
              className="mt-3 inline-block text-xs font-semibold text-light-primary hover:underline"
            >
              Inspect permission matrix &rarr;
            </Link>
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-light-tertiary/40 bg-light-surface p-5">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-light-tertiary" />
          <div>
            <h2 className="font-headline text-sm font-semibold text-light-on-surface">
              Enforced Security Invariant: Food Order Cancellation Control
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-light-on-surface-variant">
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
