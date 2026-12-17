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
  const [mobileOpen, setMobileOpen] = useState(false);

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

  const renderNavGroup = (
    title: string,
    items: Array<{ href: string; label: string; icon: React.ComponentType<{ className?: string }> }>,
  ) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-1.5">
        <div className="px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-soft-sage/70">
          {title}
        </div>
        <ul className="space-y-0.5">
          {items.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={`group relative flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition-all duration-150 ${
                    active
                      ? 'bg-white/12 text-white shadow-sm ring-1 ring-white/15'
                      : 'text-soft-sage/90 hover:bg-white/6 hover:text-white'
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full bg-muted-copper"
                    />
                  )}
                  <Icon
                    className={`h-4 w-4 shrink-0 transition-colors ${
                      active ? 'text-muted-copper' : 'text-soft-sage/80 group-hover:text-white'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    );
  };

  const sidebarContent = (
    <>
      {/* Brand Header */}
      <div className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/20 text-white">
          <Sparkles className="h-4 w-4 text-muted-copper" />
        </span>
        <div className="min-w-0">
          <div className="truncate font-headline text-sm font-semibold text-white">
            {user.organization.name}
          </div>
          <div className="font-mono text-[10px] uppercase tracking-wider text-soft-sage/80">
            HRMS Command Center
          </div>
        </div>
      </div>

      {/* Scrollable Nav */}
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {renderNavGroup('Master & System', navItems)}
        {renderNavGroup('Reception & Rooms', receptionNavItems)}
        {renderNavGroup('Restaurant & Admin', operationsNavItems)}
      </nav>

      {/* Pinned Health Footer */}
      <div className="border-t border-white/10 bg-black/15 px-4 py-3 text-[11px] text-soft-sage">
        <div className="flex items-center justify-between">
          <span>API / Database</span>
          <span
            className={`inline-flex items-center gap-1.5 font-mono font-medium ${
              health?.services.database === 'ok' ? 'text-neon-sage' : 'text-amber'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                health?.services.database === 'ok' ? 'bg-neon-sage' : 'bg-amber'
              }`}
            />
            {health?.services.database === 'ok' ? 'Connected' : 'Checking'}
          </span>
        </div>
        <div className="mt-1 flex items-center justify-between">
          <span>Redis Cache</span>
          <span className="font-mono text-white/80">{health?.services.redis || 'disabled'}</span>
        </div>
      </div>
    </>
  );

  return (
    <div className="flex min-h-screen bg-light-background text-light-on-background">
      {/* Mobile Drawer Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-xs lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Mobile Slide-Over Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-deep-forest text-light-on-primary transition-transform duration-200 lg:hidden ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {sidebarContent}
      </aside>

      {/* Desktop Sticky Full-Height Sidebar */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col bg-deep-forest text-light-on-primary border-r border-light-outline-variant">
        {sidebarContent}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-4 border-b border-light-outline-variant bg-light-background/90 backdrop-blur-md px-6 py-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="inline-flex items-center justify-center rounded-lg border border-light-outline-variant bg-light-surface p-2 text-light-on-surface lg:hidden"
              aria-label="Open navigation"
            >
              <LayoutDashboard className="h-4 w-4" />
            </button>
            {properties.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-light-on-surface-variant">
                  Property:
                </span>
                <select
                  value={selectedPropertyId ?? ''}
                  onChange={(e) => setSelectedPropertyId(e.target.value || null)}
                  className="rounded-xl border border-light-outline-variant bg-light-surface px-3 py-1.5 text-sm font-medium text-light-on-surface focus:border-light-primary focus:outline-none"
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

          <div className="flex items-center gap-3">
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
