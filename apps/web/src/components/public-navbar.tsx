'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Building2, Menu, X } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';

interface PublicNavbarProps {
  hotelName?: string;
  organizationName?: string;
}

const NAV_LINKS = [
  { label: 'Home', href: '/' },
  { label: 'Rooms', href: '/rooms' },
  { label: 'Restaurant', href: '/#restaurant' },
  { label: 'Dining', href: '/#dining' },
  { label: 'Facilities', href: '/#facilities' },
  { label: 'Gallery', href: '/#gallery' },
  { label: 'About Us', href: '/#about' },
  { label: 'Contact Us', href: '/#contact' },
];

export function PublicNavbar({ hotelName, organizationName }: PublicNavbarProps) {
  const { user } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const displayBrand = hotelName || organizationName || 'Hotel & Restaurant';

  return (
    <header className="sticky top-0 z-40 border-b border-stone-200/80 bg-white/95 backdrop-blur-md no-print">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-3 group">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-900 text-amber-300 shadow-sm transition group-hover:bg-brand-800">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <span className="block font-serif text-base font-bold tracking-tight text-slate-900 sm:text-lg">
              {displayBrand}
            </span>
            {organizationName && hotelName && organizationName !== hotelName && (
              <span className="block text-[11px] uppercase tracking-widest text-slate-500">
                {organizationName}
              </span>
            )}
          </div>
        </Link>

        <nav className="hidden items-center gap-5 xl:flex">
          {NAV_LINKS.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              className="text-sm font-medium text-slate-700 transition hover:text-brand-800"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-2.5 xl:flex">
          <Link
            href="/my-bookings"
            className="rounded-md border border-stone-300 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-stone-50"
          >
            My Bookings
          </Link>
          <Link
            href={user ? '/dashboard' : '/login'}
            className="rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-slate-400 hover:bg-slate-50"
          >
            {user ? 'Portal Dashboard' : 'Staff Login'}
          </Link>
          <Link
            href="/rooms"
            className="rounded-md bg-brand-800 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-white shadow-sm transition hover:bg-brand-900"
          >
            Book Now
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label="Toggle navigation menu"
          className="inline-flex items-center justify-center rounded-md border border-slate-200 p-2 text-slate-700 xl:hidden"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-4 xl:hidden">
          <nav className="grid gap-2">
            {NAV_LINKS.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="rounded-md px-3 py-2 text-sm font-medium text-slate-700 hover:bg-stone-100"
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="mt-4 flex flex-col gap-2 border-t border-slate-200 pt-4">
            <Link
              href="/my-bookings"
              onClick={() => setMobileOpen(false)}
              className="w-full rounded-md border border-stone-300 px-4 py-2 text-center text-sm font-semibold text-slate-700"
            >
              My Bookings
            </Link>
            <Link
              href={user ? '/dashboard' : '/login'}
              onClick={() => setMobileOpen(false)}
              className="w-full rounded-md border border-slate-300 px-4 py-2 text-center text-sm font-semibold text-slate-700"
            >
              {user ? 'Portal Dashboard' : 'Staff Login'}
            </Link>
            <Link
              href="/rooms"
              onClick={() => setMobileOpen(false)}
              className="w-full rounded-md bg-brand-800 px-4 py-2 text-center text-sm font-semibold text-white"
            >
              Book Now
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
