'use client';

import React from 'react';
import Link from 'next/link';
import { Building2, Clock, Mail, MapPin, Phone } from 'lucide-react';
import { PublicOrganization, PublicProperty } from '@/lib/public-api';

interface PublicFooterProps {
  organization?: PublicOrganization | null;
  property?: PublicProperty | null;
}

export function PublicFooter({ organization, property }: PublicFooterProps) {
  const brandName = property?.name || organization?.name || 'Hotel & Restaurant';

  return (
    <footer className="border-t border-slate-800 bg-slate-950 text-slate-300">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-2 lg:grid-cols-4 lg:px-8">
        <div className="space-y-4">
          <div className="flex items-center gap-2.5 text-white">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-brand-800 text-amber-300">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <p className="font-serif text-base font-semibold">{brandName}</p>
              {property?.code && (
                <p className="text-[11px] uppercase tracking-wider text-slate-400">
                  Property {property.code}
                </p>
              )}
            </div>
          </div>
          <p className="text-sm leading-relaxed text-slate-400">
            Integrated hospitality &amp; culinary experience powered by our unified Hotel &amp;
            Restaurant Management platform.
          </p>
        </div>

        <div className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
            Explore
          </h3>
          <ul className="space-y-2 text-sm">
            <li>
              <Link href="/" className="hover:text-white">
                Home
              </Link>
            </li>
            <li>
              <Link href="/rooms" className="hover:text-white">
                Rooms &amp; Suites
              </Link>
            </li>
            <li>
              <Link href="/#restaurant" className="hover:text-white">
                Restaurant &amp; Dining
              </Link>
            </li>
            <li>
              <Link href="/#facilities" className="hover:text-white">
                Facilities
              </Link>
            </li>
            <li>
              <Link href="/login" className="hover:text-white">
                Staff &amp; Guest Portal
              </Link>
            </li>
          </ul>
        </div>

        <div className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
            Location &amp; Contact
          </h3>
          <ul className="space-y-2.5 text-sm text-slate-400">
            <li className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span>{property?.address || 'Address pending property configuration'}</span>
            </li>
            <li className="flex items-center gap-2">
              <Phone className="h-4 w-4 shrink-0 text-amber-400" />
              <span>{property?.phone || 'Phone pending property configuration'}</span>
            </li>
            <li className="flex items-center gap-2">
              <Mail className="h-4 w-4 shrink-0 text-amber-400" />
              <span>{property?.email || 'Email pending property configuration'}</span>
            </li>
            {property?.timezone && (
              <li className="flex items-center gap-2">
                <Clock className="h-4 w-4 shrink-0 text-amber-400" />
                <span>Property Timezone: {property.timezone}</span>
              </li>
            )}
          </ul>
        </div>

        <div className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
            Hotel Policies
          </h3>
          <ul className="space-y-2 text-xs leading-relaxed text-slate-400">
            <li>
              <strong className="text-slate-200">Check-In &amp; Registration:</strong> Valid photo
              identification is verified at reception upon arrival.
            </li>
            <li>
              <strong className="text-slate-200">Cancellation &amp; Refunds:</strong> Confirmed
              room and food order cancellations follow authorized property approval and folio
              ledger audit rules.
            </li>
            <li>
              <strong className="text-slate-200">Billing &amp; Payments:</strong> Room charges and
              verified room-service orders reconcile directly to the guest folio.
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-slate-800/80 py-5 text-center text-xs text-slate-500">
        © {new Date().getFullYear()} {organization?.name || brandName}. All rights reserved.
      </div>
    </footer>
  );
}
