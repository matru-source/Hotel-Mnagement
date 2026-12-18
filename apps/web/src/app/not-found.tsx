import Link from 'next/link';
import { HotelLoader } from '@/components/hotel-loader';

export default function NotFoundPage() {
  return (
    <div className="min-h-screen bg-light-background text-light-on-background flex items-center justify-center px-6 py-12">
      <div className="max-w-lg w-full rounded-3xl bg-light-surface border border-light-outline-variant p-8 text-center shadow-lg space-y-5">
        <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-amber/20 border border-amber/40 font-mono text-xs font-semibold text-amber-900">
          ROOM 404 · DO NOT DISTURB
        </div>

        <HotelLoader label="" />

        <div className="space-y-2">
          <h1 className="font-headline text-3xl font-semibold text-light-on-surface">
            This Room Checked Out of Reality
          </h1>
          <p className="text-sm text-light-on-surface-variant leading-relaxed">
            Our Room Supervisor checked under the bed, Reception checked the ledger, and the
            Chef even checked the soup pot—no luck. Either you typed a secret VIP floor that
            doesn&apos;t exist, or this page ran away without paying its folio.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            href="/"
            className="px-6 py-2.5 rounded-full bg-light-primary text-light-on-primary text-sm font-semibold hover:opacity-95"
          >
            Back to Hotel Lobby
          </Link>
          <Link
            href="/dashboard"
            className="px-6 py-2.5 rounded-full border border-light-outline-variant bg-light-surface-container-low text-sm font-semibold text-light-on-surface hover:border-light-primary"
          >
            Staff Command Center
          </Link>
        </div>
      </div>
    </div>
  );
}
