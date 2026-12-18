'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PERMISSION_CODES } from '@hrms/shared';
import { History, Sparkles } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { ApiError, apiFetch } from '@/lib/api-client';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';
import { HotelLoader } from '@/components/hotel-loader';

type OccupancyStatus = 'VACANT' | 'OCCUPIED' | 'OUT_OF_SERVICE';
type CleaningStatus = 'CLEAN' | 'DIRTY' | 'IN_PROGRESS' | 'INSPECTED';

interface RoomItem {
  id: string;
  roomNumber: string;
  floor: string | null;
  occupancyStatus: OccupancyStatus;
  cleaningStatus: CleaningStatus;
  notes: string | null;
  roomType: {
    id: string;
    code: string;
    name: string;
    baseRate: string;
    maxOccupancy: number;
  };
}

interface CleaningLogEntry {
  id: string;
  previousStatus: CleaningStatus;
  newStatus: CleaningStatus;
  notes: string | null;
  createdAt: string;
  updatedBy: {
    username: string;
    firstName: string;
    lastName: string;
  };
}

const CLEANING_BADGE_MAP: Record<CleaningStatus, string> = {
  CLEAN: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  INSPECTED: 'bg-sky-50 text-sky-700 border-sky-200',
  IN_PROGRESS: 'bg-amber-50 text-amber-700 border-amber-200',
  DIRTY: 'bg-rose-50 text-rose-700 border-rose-200',
};

export default function ReceptionRoomsPage() {
  const { selectedPropertyId, hasPermission } = useAuth();
  const canManageCleaning = hasPermission(PERMISSION_CODES.ROOM_CLEANING_MANAGE);

  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [occupancyFilter, setOccupancyFilter] = useState('');
  const [cleaningFilter, setCleaningFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedRoomForLog, setSelectedRoomForLog] = useState<RoomItem | null>(null);
  const [logs, setLogs] = useState<CleaningLogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const loadRooms = useCallback(async (silent = false) => {
    if (!selectedPropertyId) {
      if (!silent) setLoading(false);
      return;
    }
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const qs = new URLSearchParams();
      if (occupancyFilter) qs.set('occupancyStatus', occupancyFilter);
      if (cleaningFilter) qs.set('cleaningStatus', cleaningFilter);
      const query = qs.toString() ? `?${qs.toString()}` : '';
      const data = await apiFetch<RoomItem[]>(
        `/properties/${selectedPropertyId}/rooms${query}`,
      );
      setRooms(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load rooms');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [selectedPropertyId, occupancyFilter, cleaningFilter]);

  useEffect(() => {
    void loadRooms();
  }, [loadRooms]);

  useAutoRefresh(() => loadRooms(true), 15000, Boolean(selectedPropertyId));

  const handleUpdateCleaning = async (room: RoomItem, nextStatus: CleaningStatus) => {
    if (!selectedPropertyId) return;
    setError(null);
    try {
      await apiFetch(`/properties/${selectedPropertyId}/rooms/${room.id}/cleaning`, {
        method: 'PATCH',
        body: JSON.stringify({ cleaningStatus: nextStatus }),
      });
      await loadRooms();
      if (selectedRoomForLog?.id === room.id) {
        void handleViewLogs(room);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update cleaning status');
    }
  };

  const handleViewLogs = async (room: RoomItem) => {
    if (!selectedPropertyId || !canManageCleaning) return;
    setSelectedRoomForLog(room);
    setLoadingLogs(true);
    try {
      const list = await apiFetch<CleaningLogEntry[]>(
        `/properties/${selectedPropertyId}/rooms/${room.id}/cleaning-logs`,
      );
      setLogs(list);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load cleaning logs');
    } finally {
      setLoadingLogs(false);
    }
  };

  if (!selectedPropertyId) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-600">
        Select an active property in the header to view rooms and cleaning statuses.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Rooms &amp; Cleaning Management</h1>
        <p className="mt-1 text-sm text-slate-600">
          Live room occupancy overview, housekeeping status updates, and cleaning history.
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <select
          value={occupancyFilter}
          onChange={(e) => setOccupancyFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Occupancy States</option>
          <option value="VACANT">Vacant</option>
          <option value="OCCUPIED">Occupied</option>
          <option value="OUT_OF_SERVICE">Out of Service</option>
        </select>
        <select
          value={cleaningFilter}
          onChange={(e) => setCleaningFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Cleaning States</option>
          <option value="CLEAN">Clean</option>
          <option value="INSPECTED">Inspected</option>
          <option value="IN_PROGRESS">In Progress</option>
          <option value="DIRTY">Dirty</option>
        </select>
      </div>

      {loading ? (
        <div className="rounded-lg border border-slate-200 bg-white p-6 flex justify-center">
          <HotelLoader label="Loading rooms..." />
        </div>
      ) : rooms.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-500">
          No rooms match the current filter.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rooms.map((room) => (
            <div
              key={room.id}
              className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div>
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-lg font-bold text-slate-900">Room {room.roomNumber}</div>
                    <div className="text-xs text-slate-500">
                      {room.roomType.name} ({room.roomType.code})
                      {room.floor ? ` · Floor ${room.floor}` : ''}
                    </div>
                  </div>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                      CLEANING_BADGE_MAP[room.cleaningStatus]
                    }`}
                  >
                    {room.cleaningStatus}
                  </span>
                </div>

                <div className="mt-3 flex items-center justify-between text-xs text-slate-600">
                  <span>
                    Occupancy:{' '}
                    <span className="font-semibold text-slate-800">{room.occupancyStatus}</span>
                  </span>
                  <span className="font-mono">{room.roomType.baseRate} / night</span>
                </div>
              </div>

              {canManageCleaning && (
                <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-3.5 w-3.5 text-brand-700" />
                    <select
                      aria-label={`Cleaning status for room ${room.roomNumber}`}
                      value={room.cleaningStatus}
                      onChange={(e) =>
                        handleUpdateCleaning(room, e.target.value as CleaningStatus)
                      }
                      className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                    >
                      <option value="CLEAN">Clean</option>
                      <option value="INSPECTED">Inspected</option>
                      <option value="IN_PROGRESS">In Progress</option>
                      <option value="DIRTY">Dirty</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => handleViewLogs(room)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <History className="h-3.5 w-3.5" />
                      History
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {selectedRoomForLog && (
        <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Cleaning History — Room {selectedRoomForLog.roomNumber}
            </h2>
            <button
              type="button"
              onClick={() => setSelectedRoomForLog(null)}
              className="text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              Close
            </button>
          </div>
          {loadingLogs ? (
            <div className="py-4 flex justify-center">
              <HotelLoader label="Loading history..." />
            </div>
          ) : logs.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">No cleaning updates recorded yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100 text-xs">
              {logs.map((entry) => (
                <li key={entry.id} className="flex items-center justify-between py-2">
                  <span>
                    <span className="font-mono font-semibold">{entry.previousStatus}</span> &rarr;{' '}
                    <span className="font-mono font-semibold text-brand-700">
                      {entry.newStatus}
                    </span>{' '}
                    by {entry.updatedBy.firstName} {entry.updatedBy.lastName}
                  </span>
                  <span className="text-slate-400">
                    {new Date(entry.createdAt).toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
