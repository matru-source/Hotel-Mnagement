'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, ExternalLink, Printer, QrCode, Search } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { apiFetch } from '@/lib/api-client';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';
import { HotelLoader } from '@/components/hotel-loader';

interface TableDto {
  id: string;
  tableNumber: string;
  capacity: number;
}

interface RoomDto {
  id: string;
  roomNumber: string;
  floor: string | null;
  roomType: {
    id: string;
    code: string;
    name: string;
  };
}

interface QrCardItem {
  id: string;
  kind: 'tables' | 'rooms';
  title: string;
  subtitle: string;
  helperText: string;
  url: string;
  fileName: string;
}

export default function QrCodesPage() {
  const { selectedPropertyId } = useAuth();
  const [propertyName, setPropertyName] = useState('Grand Horizon Hotel & Bistro');
  const [activeTab, setActiveTab] = useState<'tables' | 'rooms'>('tables');
  const [tables, setTables] = useState<TableDto[]>([]);
  const [rooms, setRooms] = useState<RoomDto[]>([]);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [origin, setOrigin] = useState('https://nex-hrms-five.vercel.app');

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      setOrigin(window.location.origin);
    }
  }, []);

  const loadData = useCallback(async (silent = false) => {
    if (!selectedPropertyId) return;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const [tablesData, roomsData, propsData] = await Promise.all([
        apiFetch<TableDto[]>(`/properties/${selectedPropertyId}/restaurant/tables`),
        apiFetch<RoomDto[]>(`/properties/${selectedPropertyId}/rooms`),
        apiFetch<Array<{ id: string; name: string }>>('/properties').catch(() => []),
      ]);
      setTables(tablesData);
      setRooms(roomsData);
      const matched = propsData.find((p) => p.id === selectedPropertyId);
      if (matched?.name) {
        setPropertyName(matched.name);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load tables and rooms');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [selectedPropertyId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useAutoRefresh(() => loadData(true), 15000, Boolean(selectedPropertyId));

  const cards = useMemo<QrCardItem[]>(() => {
    if (activeTab === 'tables') {
      return [...tables]
        .sort((a, b) => a.tableNumber.localeCompare(b.tableNumber, undefined, { numeric: true }))
        .map((t) => ({
          id: `table-${t.id}`,
          kind: 'tables',
          title: `Table ${t.tableNumber}`,
          subtitle: `${t.capacity} Seats`,
          helperText: 'Scan to browse menu & order (Waiter confirms)',
          url: `${origin}/qr/table/${encodeURIComponent(t.tableNumber)}`,
          fileName: `table-${t.tableNumber}-qr.png`,
        }));
    }
    return [...rooms]
      .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }))
      .map((r) => ({
        id: `room-${r.id}`,
        kind: 'rooms',
        title: `Room ${r.roomNumber}`,
        subtitle: r.roomType?.name || 'Room',
        helperText: 'Scan & enter your Stay ID (STY-XXXX) to order',
        url: `${origin}/qr/room/${encodeURIComponent(r.roomNumber)}`,
        fileName: `room-${r.roomNumber}-qr.png`,
      }));
  }, [activeTab, tables, rooms, origin]);

  const filteredCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return cards;
    return cards.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q) ||
        c.url.toLowerCase().includes(q),
    );
  }, [cards, search]);

  useEffect(() => {
    let cancelled = false;
    async function generateAll() {
      const next: Record<string, string> = {};
      for (const item of cards) {
        try {
          const dataUrl = await QRCode.toDataURL(item.url, {
            width: 512,
            margin: 2,
            errorCorrectionLevel: 'H',
            color: {
              dark: '#243A32',
              light: '#FFFFFF',
            },
          });
          next[item.id] = dataUrl;
        } catch {
          // ignore individual failure
        }
      }
      if (!cancelled) {
        setQrMap((prev) => ({ ...prev, ...next }));
      }
    }
    if (cards.length > 0) {
      generateAll();
    }
    return () => {
      cancelled = true;
    };
  }, [cards]);

  async function handleCopy(item: QrCardItem) {
    try {
      await navigator.clipboard.writeText(item.url);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((curr) => (curr === item.id ? null : curr)), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleDownloadSticker(item: QrCardItem) {
    const qrDataUrl =
      qrMap[item.id] ||
      (await QRCode.toDataURL(item.url, {
        width: 512,
        margin: 2,
        errorCorrectionLevel: 'H',
        color: { dark: '#243A32', light: '#FFFFFF' },
      }));

    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 820;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Background
    ctx.fillStyle = '#FAF8F3';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Outer border
    ctx.strokeStyle = '#D5CFC3';
    ctx.lineWidth = 4;
    ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

    // Header band
    ctx.fillStyle = '#243A32';
    ctx.fillRect(20, 20, canvas.width - 40, 128);

    ctx.fillStyle = '#A6B49A';
    ctx.font = '600 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(propertyName.toUpperCase(), canvas.width / 2, 66);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 34px sans-serif';
    ctx.fillText(`${item.title} · ${item.subtitle}`, canvas.width / 2, 114);

    // White QR container
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(100, 180, 440, 440);
    ctx.strokeStyle = '#D5CFC3';
    ctx.lineWidth = 2;
    ctx.strokeRect(100, 180, 440, 440);

    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 120, 200, 400, 400);

      ctx.fillStyle = '#343638';
      ctx.font = '600 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(item.helperText, canvas.width / 2, 672);

      ctx.fillStyle = '#5F6662';
      ctx.font = '15px monospace';
      ctx.fillText(item.url, canvas.width / 2, 720, 560);

      const link = document.createElement('a');
      link.download = item.fileName;
      link.href = canvas.toDataURL('image/png');
      link.click();
    };
    img.src = qrDataUrl;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 print:hidden">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-light-on-surface-variant">
            <QrCode className="w-4 h-4 text-light-primary" />
            <span>Static Printable QR Stickers</span>
          </div>
          <h1 className="font-headline text-2xl font-semibold text-light-on-background mt-1">
            QR Codes &amp; Stickers
          </h1>
          <p className="text-sm text-light-on-surface-variant mt-0.5">
            Download or print scannable QR stickers for restaurant tables and hotel rooms.
            Room QRs automatically ask guests for their active Stay ID (<span className="font-mono">STY-XXXX</span>).
          </p>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          disabled={filteredCards.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-light-primary text-light-on-primary text-sm font-semibold transition-opacity hover:opacity-95 disabled:opacity-40"
        >
          <Printer className="w-4 h-4" />
          Print All ({activeTab === 'tables' ? 'Tables' : 'Rooms'})
        </button>
      </div>

      {/* Sub-tabs & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="inline-flex rounded-full bg-light-surface border border-light-outline-variant p-1">
          <button
            type="button"
            onClick={() => {
              setActiveTab('tables');
              setSearch('');
            }}
            className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-colors ${
              activeTab === 'tables'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface-variant hover:text-light-on-surface'
            }`}
          >
            Tables ({tables.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('rooms');
              setSearch('');
            }}
            className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-colors ${
              activeTab === 'rooms'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface-variant hover:text-light-on-surface'
            }`}
          >
            Rooms ({rooms.length})
          </button>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-light-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${activeTab === 'tables' ? 'table' : 'room'}...`}
            className="w-full rounded-full bg-light-surface border border-light-outline-variant pl-9 pr-4 py-2 text-sm focus:outline-none focus:border-light-primary"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-error/40 bg-error/10 px-4 py-3 text-sm text-error print:hidden">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-8 flex justify-center">
          <HotelLoader label={`Loading ${activeTab}...`} />
        </div>
      ) : filteredCards.length === 0 ? (
        <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-8 text-center text-sm text-light-on-surface-variant">
          No {activeTab} found.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 print:grid-cols-3 print:gap-4">
          {filteredCards.map((item) => {
            const qrSrc = qrMap[item.id];
            const isCopied = copiedId === item.id;
            return (
              <article
                key={item.id}
                className="rounded-2xl bg-light-surface border border-light-outline-variant p-4 flex flex-col items-center text-center gap-3 break-inside-avoid print:border-black/20"
              >
                <div className="w-full flex items-center justify-between gap-2">
                  <h2 className="font-headline text-base font-semibold text-light-on-surface">
                    {item.title}
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full bg-light-surface-container-low border border-light-outline-variant font-mono text-[11px] text-light-on-surface-variant">
                    {item.subtitle}
                  </span>
                </div>

                {/* Scannable QR Image */}
                <div className="w-48 h-48 rounded-xl bg-white border border-light-outline-variant p-2 flex items-center justify-center">
                  {qrSrc ? (
                    <img
                      src={qrSrc}
                      alt={`${item.title} QR code`}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-light-on-surface-variant">Generating QR...</span>
                  )}
                </div>

                <p className="text-xs text-light-on-surface-variant">{item.helperText}</p>

                {/* Link directly under QR */}
                <div className="w-full rounded-lg bg-light-surface-container-low border border-light-outline-variant px-2.5 py-1.5 font-mono text-[11px] text-light-on-surface break-all select-all">
                  {item.url}
                </div>

                {/* Actions */}
                <div className="w-full grid grid-cols-3 gap-1.5 pt-1 print:hidden">
                  <button
                    type="button"
                    onClick={() => handleCopy(item)}
                    className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-full border border-light-outline-variant text-xs font-semibold hover:border-light-primary"
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-success" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-full border border-light-outline-variant text-xs font-semibold hover:border-light-primary"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => handleDownloadSticker(item)}
                    className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold hover:opacity-95"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>PNG</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
