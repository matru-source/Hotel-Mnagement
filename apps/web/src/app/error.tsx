'use client';

import React from 'react';
import Link from 'next/link';
import { HotelLoader } from '@/components/hotel-loader';

export default function GlobalErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-screen bg-light-background text-light-on-background flex items-center justify-center px-6 py-12">
      <div className="max-w-lg w-full rounded-3xl bg-light-surface border border-light-outline-variant p-8 text-center shadow-lg space-y-5">
        <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-error/10 border border-error/30 font-mono text-xs font-semibold text-error">
          KITCHEN ALERT · PLATE DROPPED
        </div>

        <HotelLoader label="" />

        <div className="space-y-2">
          <h1 className="font-headline text-3xl font-semibold text-light-on-surface">
            Oops! Something Spilled in the Kitchen
          </h1>
          <p className="text-sm text-light-on-surface-variant leading-relaxed">
            Don&apos;t panic—no guests were harmed and your data is safe. Our digital bellboy
            tripped over a cable. Give it another try or head back to the lobby!
          </p>
          {error?.message && (
            <p className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-3 py-2 font-mono text-xs text-error break-words">
              {error.message}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={reset}
            className="px-6 py-2.5 rounded-full bg-light-primary text-light-on-primary text-sm font-semibold hover:opacity-95"
          >
            Try Again
          </button>
          <Link
            href="/"
            className="px-6 py-2.5 rounded-full border border-light-outline-variant bg-light-surface-container-low text-sm font-semibold text-light-on-surface hover:border-light-primary"
          >
            Return to Lobby
          </Link>
        </div>
      </div>
    </div>
  );
}
