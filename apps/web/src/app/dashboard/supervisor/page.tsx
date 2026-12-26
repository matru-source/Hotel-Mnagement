'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/auth-context';
import { apiFetch } from '@/lib/api-client';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';
import { useActionLock } from '@/hooks/use-action-lock';

interface RoomDto {
  id: string;
  roomNumber: string;
  floor?: string | null;
  occupancyStatus: string;
  cleaningStatus: string;
  roomType?: { name: string };
}

export default function RoomSupervisorPage() {
  const { selectedPropertyId } = useAuth();
  const [rooms, setRooms] = useState<RoomDto[]>([]);
  const [tab, setTab] = useState<'pending' | 'verified'>('pending');
  const [checklist, setChecklist] = useState<Record<string, Record<string, boolean>>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [roomSearch, setRoomSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'DIRTY' | 'CLEAN'>('ALL');
  const [toast, setToast] = useState<string | null>(null);
  const { runLocked, isBusy } = useActionLock();

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadRooms = useCallback(async () => {
    if (!selectedPropertyId) return;
    try {
      setErrorMsg(null);
      const res = await apiFetch<RoomDto[]>(`/properties/${selectedPropertyId}/rooms`);
      setRooms(res);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to load rooms');
    }
  }, [selectedPropertyId]);

  useEffect(() => {
    loadRooms();
  }, [loadRooms]);

  useAutoRefresh(loadRooms, 15000, Boolean(selectedPropertyId));

  function getRoomChecks(roomId: string) {
    return (
      checklist[roomId] || {
        bedAndLinens: true,
        bathroomAndToiletries: true,
        minibarAndQrCard: true,
        acAndLights: true,
      }
    );
  }

  function toggleCheck(roomId: string, key: string) {
    const current = getRoomChecks(roomId);
    setChecklist((prev) => ({
      ...prev,
      [roomId]: { ...current, [key]: !current[key] },
    }));
  }

  async function markVerified(roomId: string, roomNumber: string) {
    if (!selectedPropertyId) return;
    await runLocked(`verify-${roomId}`, async () => {
      try {
        await apiFetch(`/properties/${selectedPropertyId}/supervisor/rooms/${roomId}/verify`, {
          method: 'POST',
          body: JSON.stringify({
            checklist: getRoomChecks(roomId),
            notes: notes[roomId] || undefined,
          }),
        });
        setErrorMsg(null);
        setToast(`Room ${roomNumber} verified and unlocked for Reception.`);
        loadRooms();
      } catch (e) {
        setToast(null);
        setErrorMsg(e instanceof Error ? e.message : `Failed to verify Room ${roomNumber}`);
      }
    });
  }

  const pendingRooms = rooms.filter((r) => r.cleaningStatus !== 'INSPECTED');
  const verifiedRooms = rooms.filter((r) => r.cleaningStatus === 'INSPECTED');
  const rq = roomSearch.trim().toLowerCase();
  const filteredPendingRooms = pendingRooms.filter((r) => {
    const mStatus = statusFilter === 'ALL' || r.cleaningStatus === statusFilter;
    const mSearch =
      !rq ||
      r.roomNumber.toLowerCase().includes(rq) ||
      (r.roomType?.name || '').toLowerCase().includes(rq);
    return mStatus && mSearch;
  });
  const filteredVerifiedRooms = verifiedRooms.filter(
    (r) =>
      !rq ||
      r.roomNumber.toLowerCase().includes(rq) ||
      (r.roomType?.name || '').toLowerCase().includes(rq),
  );

  return (
    <div className="max-w-7xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-light-outline-variant pb-4">
          <div>
            <h1 className="font-headline text-2xl font-semibold">
              Room Supervisor • Inspection Queue
            </h1>
            <p className="text-xs font-mono text-light-on-surface-variant">
              HOUSEKEEPING QA · VERIFY CLEANED ROOMS BEFORE CHECK-IN
            </p>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setTab('pending')}
              className={`flex-1 sm:flex-initial min-h-[42px] px-4 py-1.5 rounded-full text-xs font-semibold ${
                tab === 'pending'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface border border-light-outline-variant'
              }`}
            >
              Pending Check ({pendingRooms.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('verified')}
              className={`flex-1 sm:flex-initial min-h-[42px] px-4 py-1.5 rounded-full text-xs font-semibold ${
                tab === 'verified'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface border border-light-outline-variant'
              }`}
            >
              Verified Ready ({verifiedRooms.length})
            </button>
          </div>
        </header>

        {/* Mobile-Friendly Search & Filter Bar */}
        {errorMsg && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
            {errorMsg}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            placeholder="Search room # (e.g. 103)..."
            value={roomSearch}
            onChange={(e) => setRoomSearch(e.target.value)}
            className="flex-1 min-w-[180px] min-h-[44px] rounded-full border border-light-outline-variant bg-light-surface px-4 py-2 text-sm focus:outline-none focus:border-light-primary"
          />
          {tab === 'pending' && (
            <div className="flex gap-1.5">
              {(['ALL', 'DIRTY', 'CLEAN'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`min-h-[42px] px-3.5 rounded-full text-xs font-semibold border ${
                    statusFilter === st
                      ? 'bg-light-primary text-light-on-primary border-light-primary'
                      : 'bg-light-surface border-light-outline-variant'
                  }`}
                >
                  {st === 'ALL' ? 'All' : st}
                </button>
              ))}
            </div>
          )}
        </div>

        {toast && (
          <div className="rounded-xl bg-success text-white px-4 py-3 text-sm flex items-center gap-2">
            <span className="material-symbols-outlined text-base">verified</span>
            <span>{toast}</span>
          </div>
        )}

        {tab === 'pending' ? (
          filteredPendingRooms.length === 0 ? (
            <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-8 text-center text-sm text-light-on-surface-variant">
              {pendingRooms.length === 0
                ? 'All rooms are verified and ready!'
                : 'No rooms match your filter.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredPendingRooms.map((room) => {
                const checks = getRoomChecks(room.id);
                return (
                  <article
                    key={room.id}
                    className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 shadow-sm flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-start justify-between gap-2 border-b border-light-outline-variant pb-3">
                      <div>
                        <h2 className="font-headline text-lg font-semibold">
                          Room {room.roomNumber} · {room.roomType?.name || 'Suite'}
                        </h2>
                        <span className="font-mono text-xs text-light-on-surface-variant">
                          Status: {room.cleaningStatus}
                        </span>
                      </div>
                      <span className="shrink-0 px-2.5 py-1 rounded-full bg-light-secondary/35 text-light-on-secondary text-[11px] font-semibold">
                        Needs Inspection
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-2">
                      {[
                        ['bedAndLinens', 'Bed & Linens'],
                        ['bathroomAndToiletries', 'Bathroom & Toiletries'],
                        ['minibarAndQrCard', 'Mini-bar & QR Code Card'],
                        ['acAndLights', 'AC & Lights Checked'],
                      ].map(([key, label]) => (
                        <label
                          key={key}
                          className={`flex items-center gap-3 rounded-xl border px-3.5 py-3 min-h-[48px] cursor-pointer text-sm transition-colors ${
                            checks[key]
                              ? 'bg-light-primary/5 border-light-primary/40'
                              : 'bg-light-surface-container-low border-light-outline-variant'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(checks[key])}
                            onChange={() => toggleCheck(room.id, key)}
                            className="h-5 w-5 rounded text-light-primary focus:ring-light-primary"
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>

                    <textarea
                      rows={2}
                      value={notes[room.id] || ''}
                      onChange={(e) =>
                        setNotes((prev) => ({ ...prev, [room.id]: e.target.value }))
                      }
                      placeholder="Note any damages, missing items, or maintenance issues..."
                      className="w-full rounded-xl border border-light-outline-variant px-3 py-2 text-xs"
                    />

                    <button
                      type="button"
                      disabled={isBusy(`verify-${room.id}`)}
                      onClick={() => markVerified(room.id, room.roomNumber)}
                      className="w-full min-h-[48px] py-3 rounded-full bg-light-primary text-light-on-primary text-sm font-semibold hover:bg-deep-forest/90 disabled:opacity-45 active:scale-95"
                    >
                      {isBusy(`verify-${room.id}`) ? 'Verifying...' : 'Mark Room Verified & Ready'}
                    </button>
                  </article>
                );
              })}
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredVerifiedRooms.map((room) => (
              <div
                key={room.id}
                className="rounded-xl bg-light-surface border border-light-outline-variant p-4 flex items-center justify-between"
              >
                <div>
                  <span className="font-headline font-semibold">
                    Room {room.roomNumber} · {room.roomType?.name}
                  </span>
                  <span className="block font-mono text-xs text-light-on-surface-variant">
                    Occupancy: {room.occupancyStatus}
                  </span>
                </div>
                <span className="px-3 py-1 rounded-full bg-success text-white text-xs font-semibold">
                  Verified Ready
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
  );
}
