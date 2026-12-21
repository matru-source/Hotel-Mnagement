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
  const [toast, setToast] = useState<string | null>(null);
  const { runLocked } = useActionLock();

  const loadRooms = useCallback(async () => {
    if (!selectedPropertyId) return;
    try {
      const res = await apiFetch<RoomDto[]>(`/properties/${selectedPropertyId}/rooms`);
      setRooms(res);
    } catch {
      // ignore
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
        setToast(`Room ${roomNumber} verified and unlocked for Reception.`);
        loadRooms();
      } catch (e) {
        setToast(e instanceof Error ? e.message : `Failed to verify Room ${roomNumber}`);
      }
    });
  }

  const pendingRooms = rooms.filter((r) => r.cleaningStatus !== 'INSPECTED');
  const verifiedRooms = rooms.filter((r) => r.cleaningStatus === 'INSPECTED');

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
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('pending')}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold ${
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
              className={`px-4 py-1.5 rounded-full text-xs font-semibold ${
                tab === 'verified'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface border border-light-outline-variant'
              }`}
            >
              Verified Ready ({verifiedRooms.length})
            </button>
          </div>
        </header>

        {toast && (
          <div className="rounded-xl bg-success text-white px-4 py-3 text-sm flex items-center gap-2">
            <span className="material-symbols-outlined text-base">verified</span>
            <span>{toast}</span>
          </div>
        )}

        {tab === 'pending' ? (
          pendingRooms.length === 0 ? (
            <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-8 text-center text-sm text-light-on-surface-variant">
              All 18 rooms are verified and ready!
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {pendingRooms.map((room) => {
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
                          className="flex items-center gap-2.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant px-3 py-2.5 cursor-pointer text-sm"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(checks[key])}
                            onChange={() => toggleCheck(room.id, key)}
                            className="rounded text-light-primary focus:ring-light-primary"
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
                      onClick={() => markVerified(room.id, room.roomNumber)}
                      className="w-full py-3 rounded-full bg-light-primary text-light-on-primary text-sm font-semibold hover:bg-deep-forest/90"
                    >
                      Mark Room Verified &amp; Ready
                    </button>
                  </article>
                );
              })}
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {verifiedRooms.map((room) => (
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
