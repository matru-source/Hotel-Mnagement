'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { PERMISSION_CODES } from '@hrms/shared';
import {
  BedDouble,
  Building2,
  CalendarCheck,
  ChefHat,
  ClipboardCheck,
  FileSearch,
  LayoutDashboard,
  LogOut,
  Package,
  QrCode,
  ReceiptText,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { apiFetch } from '@/lib/api-client';

interface PropertySummary {
  id: string;
  name: string;
  code: string;
  type: string;
  isActive: boolean;
}

interface HealthResponse {
  status: string;
  services: {
    database: string;
    redis: string;
  };
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, logout, hasPermission, selectedPropertyId, setSelectedPropertyId } =
    useAuth();
  const [properties, setProperties] = useState<PropertySummary[]>([]);
  const [health, setHealth] = useState<HealthResponse | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (!user) return;
    if (hasPermission(PERMISSION_CODES.PROPERTY_VIEW)) {
      apiFetch<PropertySummary[]>('/properties')
        .then((list) => {
          setProperties(list);
          if (!selectedPropertyId && list.length > 0) {
            setSelectedPropertyId(list[0].id);
          }
        })
        .catch(() => undefined);
    }
    apiFetch<HealthResponse>('/health', { skipAuth: true })
      .then(setHealth)
      .catch(() => undefined);
  }, [user, hasPermission, selectedPropertyId, setSelectedPropertyId]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="rounded-lg border border-slate-200 bg-white px-6 py-4 text-sm text-slate-600 shadow-sm">
          Loading workspace session...
        </div>
      </div>
    );
  }

  const navItems = [
    {
      href: '/dashboard',
      label: 'System Overview',
      icon: LayoutDashboard,
      visible: true,
    },
    {
      href: '/dashboard/users',
      label: 'Staff & Users',
      icon: Users,
      visible: hasPermission(PERMISSION_CODES.USER_VIEW),
    },
    {
      href: '/dashboard/roles',
      label: 'Roles & Permissions',
      icon: ShieldCheck,
      visible: hasPermission(PERMISSION_CODES.ROLE_VIEW),
    },
    {
      href: '/dashboard/properties',
      label: 'Organization & Properties',
      icon: Building2,
      visible: hasPermission(PERMISSION_CODES.PROPERTY_VIEW),
    },
    {
      href: '/dashboard/rooms/manage',
      label: 'Room Types & Inventory',
      icon: BedDouble,
      visible: hasPermission(PERMISSION_CODES.PROPERTY_MANAGE),
    },
    {
      href: '/dashboard/audit-logs',
      label: 'Audit Logs',
      icon: FileSearch,
      visible: hasPermission(PERMISSION_CODES.AUDIT_VIEW),
    },
  ].filter((item) => item.visible);

  const receptionNavItems = [
    {
      href: '/dashboard/reception/bookings',
      label: 'Bookings & Stays',
      icon: CalendarCheck,
      visible: hasPermission(PERMISSION_CODES.ROOM_BOOKING_MANAGE),
    },
    {
      href: '/dashboard/reception/rooms',
      label: '18-Room Grid & Cleaning',
      icon: Sparkles,
      visible:
        hasPermission(PERMISSION_CODES.PROPERTY_VIEW) &&
        (hasPermission(PERMISSION_CODES.ROOM_CLEANING_MANAGE) ||
          hasPermission(PERMISSION_CODES.ROOM_BOOKING_MANAGE) ||
          hasPermission(PERMISSION_CODES.PROPERTY_MANAGE)),
    },
    {
      href: '/dashboard/reception/qr-orders',
      label: 'Room QR Orders',
      icon: QrCode,
      visible: hasPermission(PERMISSION_CODES.ROOM_QR_ORDER_APPROVE),
    },
    {
      href: '/dashboard/reception/guests',
      label: 'Guest Directory',
      icon: UserCheck,
      visible: hasPermission(PERMISSION_CODES.GUEST_MANAGE),
    },
    {
      href: '/dashboard/reception/folios',
      label: 'Folios & A4 Billing',
      icon: ReceiptText,
      visible: hasPermission(PERMISSION_CODES.FOLIO_MANAGE),
    },
    {
      href: '/dashboard/supervisor',
      label: 'Room Supervisor QA',
      icon: ClipboardCheck,
      visible:
        hasPermission(PERMISSION_CODES.ROOM_SUPERVISOR_VERIFY) ||
        hasPermission(PERMISSION_CODES.PROPERTY_MANAGE),
    },
  ].filter((item) => item.visible);

  const operationsNavItems = [
    {
      href: '/dashboard/waiter',
      label: 'Waiter Service',
      icon: QrCode,
      visible:
        hasPermission(PERMISSION_CODES.WAITER_ORDER_CREATE) ||
        hasPermission(PERMISSION_CODES.TABLE_QR_ORDER_CONFIRM),
    },
    {
      href: '/dashboard/kitchen',
      label: 'Kitchen KDS & Billing',
      icon: ChefHat,
      visible:
        hasPermission(PERMISSION_CODES.KITCHEN_ORDER_VIEW) ||
        hasPermission(PERMISSION_CODES.KITCHEN_BILLING_MANAGE),
    },
    {
      href: '/dashboard/procurement',
      label: 'Procurement & Stock',
      icon: Package,
      visible:
        hasPermission(PERMISSION_CODES.PROCUREMENT_PO_MANAGE) ||
        hasPermission(PERMISSION_CODES.PROCUREMENT_OVERSIGHT),
    },
    {
      href: '/dashboard/admin',
      label: 'Approvals & Settings',
      icon: ShieldCheck,
      visible:
        hasPermission(PERMISSION_CODES.SETTINGS_MANAGE) ||
        hasPermission(PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE),
    },
    {
      href: '/dashboard/reports',
      label: 'Admin Reports (3)',
      icon: FileSearch,
      visible: hasPermission(PERMISSION_CODES.REPORTS_VIEW),
    },
  ].filter((item) => item.visible);

  const handleLogout = async () => {
    await logout();
    router.replace('/login');
  };

  return (
    <div className="flex min-h-screen bg-light-background text-light-on-background">
      <aside className="flex w-68 shrink-0 flex-col border-r border-light-outline-variant bg-deep-forest text-light-on-primary">
        <div className="border-b border-light-surface/15 px-5 py-4">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-soft-sage">
            Hospitality Operations
          </div>
          <div className="mt-1 font-headline text-base font-bold text-light-on-primary">
            {user.organization.name}
          </div>
          <div className="mt-0.5 text-xs text-soft-sage">
            Forest &amp; Ivory HRMS
          </div>
        </div>

        <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
          <div>
            <div className="px-2 text-[11px] font-semibold uppercase tracking-wider text-soft-sage/80">
              Foundation &amp; Master Management
            </div>
            <ul className="mt-2 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition ${
                        active
                          ? 'bg-light-surface/15 border border-light-surface/20 text-light-on-primary'
                          : 'text-soft-sage hover:bg-light-surface/10 hover:text-light-on-primary'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>

          {receptionNavItems.length > 0 && (
            <div>
              <div className="px-2 text-[11px] font-semibold uppercase tracking-wider text-soft-sage/80">
                Reception Operations
              </div>
              <ul className="mt-2 space-y-1">
                {receptionNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition ${
                          active
                            ? 'bg-light-surface/15 border border-light-surface/20 text-light-on-primary'
                            : 'text-soft-sage hover:bg-light-surface/10 hover:text-light-on-primary'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span>{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {operationsNavItems.length > 0 && (
            <div>
              <div className="px-2 text-[11px] font-semibold uppercase tracking-wider text-soft-sage/80">
                Restaurant, Procurement &amp; Admin
              </div>
              <ul className="mt-2 space-y-1">
                {operationsNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition ${
                          active
                            ? 'bg-light-surface/15 border border-light-surface/20 text-light-on-primary'
                            : 'text-soft-sage hover:bg-light-surface/10 hover:text-light-on-primary'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span>{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </nav>

        <div className="border-t border-light-surface/15 p-4 text-xs text-soft-sage">
          <div className="flex items-center justify-between">
            <span>API / DB</span>
            <span
              className={`inline-flex items-center gap-1 font-medium ${
                health?.services.database === 'ok' ? 'text-neon-sage' : 'text-amber'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  health?.services.database === 'ok' ? 'bg-neon-sage' : 'bg-amber'
                }`}
              />
              {health?.services.database === 'ok' ? 'Connected' : 'Checking'}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span>Redis Cache</span>
            <span className="font-mono text-light-on-primary">
              {health?.services.redis || 'unknown'}
            </span>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-light-outline-variant bg-light-background/90 backdrop-blur-md px-6 py-3">
          <div className="flex items-center gap-3">
            {properties.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-light-on-surface-variant">Active Property:</span>
                <select
                  value={selectedPropertyId ?? ''}
                  onChange={(e) => setSelectedPropertyId(e.target.value || null)}
                  className="rounded-xl border border-light-outline-variant bg-light-surface px-3 py-1.5 text-sm text-light-on-surface focus:border-light-primary focus:outline-none"
                >
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.code})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right">
              <div className="font-headline text-sm font-semibold text-light-on-surface">
                {user.firstName} {user.lastName}
              </div>
              <div className="flex flex-wrap justify-end gap-1">
                {user.roles.map((role) => (
                  <span
                    key={role}
                    className="rounded-full bg-light-secondary/35 px-2 py-0.5 font-mono text-[10px] font-semibold text-light-on-secondary"
                  >
                    {role}
                  </span>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant bg-light-surface px-3.5 py-1.5 text-xs font-semibold text-light-on-surface hover:border-light-primary"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </header>

        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
