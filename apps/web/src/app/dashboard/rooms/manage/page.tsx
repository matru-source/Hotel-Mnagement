'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PERMISSION_CODES } from '@hrms/shared';
import { BedDouble, Plus } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { ApiError, apiFetch } from '@/lib/api-client';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';
import { HotelLoader } from '@/components/hotel-loader';

interface RoomTypeItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  baseRate: string;
  maxOccupancy: number;
  isActive: boolean;
  _count?: { rooms: number };
}

interface RoomItem {
  id: string;
  roomTypeId: string;
  roomNumber: string;
  floor: string | null;
  occupancyStatus: 'VACANT' | 'OCCUPIED' | 'OUT_OF_SERVICE';
  cleaningStatus: 'CLEAN' | 'DIRTY' | 'IN_PROGRESS' | 'INSPECTED';
  isActive: boolean;
  notes: string | null;
  roomType: {
    id: string;
    code: string;
    name: string;
    baseRate: string;
  };
}

export default function RoomMasterManagePage() {
  const { selectedPropertyId, hasPermission } = useAuth();
  const canManage = hasPermission(PERMISSION_CODES.PROPERTY_MANAGE);

  const [roomTypes, setRoomTypes] = useState<RoomTypeItem[]>([]);
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showCreateType, setShowCreateType] = useState(false);
  const [typeCode, setTypeCode] = useState('');
  const [typeName, setTypeName] = useState('');
  const [typeRate, setTypeRate] = useState('150.00');
  const [typeOccupancy, setTypeOccupancy] = useState('2');
  const [typeDescription, setTypeDescription] = useState('');
  const [typeImageUrl, setTypeImageUrl] = useState('');

  const [editingTypeId, setEditingTypeId] = useState<string | null>(null);
  const [editRate, setEditRate] = useState('');
  const [editName, setEditName] = useState('');

  const [showCreateRoom, setShowCreateRoom] = useState(false);
  const [roomTypeId, setRoomTypeId] = useState('');
  const [roomNumber, setRoomNumber] = useState('');
  const [floor, setFloor] = useState('');
  const [roomNotes, setRoomNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async (silent = false) => {
    if (!selectedPropertyId) {
      if (!silent) setLoading(false);
      return;
    }
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const [typesRes, roomsRes] = await Promise.all([
        apiFetch<RoomTypeItem[]>(
          `/properties/${selectedPropertyId}/room-types?includeInactive=true`,
        ),
        apiFetch<RoomItem[]>(`/properties/${selectedPropertyId}/rooms?includeInactive=true`),
      ]);
      setRoomTypes(typesRes);
      setRooms(roomsRes);
      if (typesRes.length > 0 && !roomTypeId) {
        const firstActive = typesRes.find((t) => t.isActive);
        if (firstActive) setRoomTypeId(firstActive.id);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load room master data');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [selectedPropertyId, roomTypeId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useAutoRefresh(() => loadData(true), 15000, Boolean(selectedPropertyId));

  if (!canManage) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        Only Master Manager and Super Admin roles (`PROPERTY_MANAGE`) can manage room types,
        rates, and room inventory.
      </div>
    );
  }

  if (!selectedPropertyId) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-600">
        Select an active property in the header to manage room types and inventory.
      </div>
    );
  }

  const handleCreateRoomType = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch(`/properties/${selectedPropertyId}/room-types`, {
        method: 'POST',
        body: JSON.stringify({
          code: typeCode,
          name: typeName,
          description:
            [typeDescription.trim(), typeImageUrl.trim() ? `[img:${typeImageUrl.trim()}]` : '']
              .filter(Boolean)
              .join(' ') || undefined,
          baseRate: Number(typeRate),
          maxOccupancy: Number(typeOccupancy),
        }),
      });
      setShowCreateType(false);
      setTypeCode('');
      setTypeName('');
      setTypeDescription('');
      setTypeImageUrl('');
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create room type');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveTypeEdit = async (id: string) => {
    setError(null);
    try {
      await apiFetch(`/properties/${selectedPropertyId}/room-types/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editName,
          baseRate: Number(editRate),
        }),
      });
      setEditingTypeId(null);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update room type');
    }
  };

  const handleToggleRoomType = async (item: RoomTypeItem) => {
    setError(null);
    try {
      await apiFetch(`/properties/${selectedPropertyId}/room-types/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !item.isActive }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to toggle room type status');
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch(`/properties/${selectedPropertyId}/rooms`, {
        method: 'POST',
        body: JSON.stringify({
          roomTypeId,
          roomNumber,
          floor: floor || undefined,
          notes: roomNotes || undefined,
        }),
      });
      setShowCreateRoom(false);
      setRoomNumber('');
      setFloor('');
      setRoomNotes('');
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create room');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleMaintenance = async (room: RoomItem) => {
    setError(null);
    const nextOccupancy =
      room.occupancyStatus === 'OUT_OF_SERVICE' ? 'VACANT' : 'OUT_OF_SERVICE';
    try {
      await apiFetch(`/properties/${selectedPropertyId}/rooms/${room.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ occupancyStatus: nextOccupancy }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update room status');
    }
  };

  const handleToggleRoomActive = async (room: RoomItem) => {
    setError(null);
    try {
      await apiFetch(`/properties/${selectedPropertyId}/rooms/${room.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !room.isActive }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update room active status');
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Room Types, Rates &amp; Room Inventory
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Master management for room categories, flat nightly rates, and physical room units.
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setShowCreateType((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-4 w-4" />
            New Room Type
          </button>
          <button
            type="button"
            disabled={roomTypes.filter((t) => t.isActive).length === 0}
            onClick={() => setShowCreateRoom((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-md bg-brand-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
          >
            <BedDouble className="h-4 w-4" />
            New Room
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {showCreateType && (
        <form
          onSubmit={handleCreateRoomType}
          className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm"
        >
          <h2 className="text-sm font-bold text-slate-900">Create Room Type</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Code</label>
              <input
                type="text"
                required
                placeholder="DLX"
                value={typeCode}
                onChange={(e) => setTypeCode(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Name</label>
              <input
                type="text"
                required
                placeholder="Deluxe King"
                value={typeName}
                onChange={(e) => setTypeName(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Flat Nightly Rate
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={typeRate}
                onChange={(e) => setTypeRate(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Max Occupancy</label>
              <input
                type="number"
                min="1"
                max="20"
                required
                value={typeOccupancy}
                onChange={(e) => setTypeOccupancy(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-4">
              <label className="block text-xs font-semibold text-slate-700">Description</label>
              <input
                type="text"
                value={typeDescription}
                onChange={(e) => setTypeDescription(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="mt-4">
            <label className="block text-xs font-semibold text-slate-700">
              Room Image URL (optional — shown on public website)
            </label>
            <input
              type="text"
              placeholder="https://... or /images/room-suite.jpg"
              value={typeImageUrl}
              onChange={(e) => setTypeImageUrl(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateType(false)}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800"
            >
              Save Room Type
            </button>
          </div>
        </form>
      )}

      {showCreateRoom && (
        <form
          onSubmit={handleCreateRoom}
          className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm"
        >
          <h2 className="text-sm font-bold text-slate-900">Add Room to Inventory</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Room Type</label>
              <select
                required
                value={roomTypeId}
                onChange={(e) => setRoomTypeId(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {roomTypes
                  .filter((t) => t.isActive)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.code}) - {t.baseRate}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Room Number</label>
              <input
                type="text"
                required
                placeholder="101"
                value={roomNumber}
                onChange={(e) => setRoomNumber(e.target.value)}
                className={`mt-1 w-full rounded-md border px-3 py-2 text-sm ${
                  roomNumber.trim().length > 0 &&
                  rooms.some(
                    (r) => r.roomNumber.trim().toLowerCase() === roomNumber.trim().toLowerCase(),
                  )
                    ? 'border-red-500 bg-red-50/40 focus:outline-none'
                    : 'border-slate-300'
                }`}
              />
              {roomNumber.trim().length > 0 &&
                rooms.some(
                  (r) => r.roomNumber.trim().toLowerCase() === roomNumber.trim().toLowerCase(),
                ) && (
                  <p className="mt-1 text-xs font-medium text-red-600">
                    Room number {roomNumber.trim()} already exists.
                  </p>
                )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Floor</label>
              <input
                type="text"
                placeholder="1"
                value={floor}
                onChange={(e) => setFloor(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Notes</label>
              <input
                type="text"
                value={roomNotes}
                onChange={(e) => setRoomNotes(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateRoom(false)}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                submitting ||
                (roomNumber.trim().length > 0 &&
                  rooms.some(
                    (r) => r.roomNumber.trim().toLowerCase() === roomNumber.trim().toLowerCase(),
                  ))
              }
              className="rounded-md bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Save Room
            </button>
          </div>
        </form>
      )}

      <section className="space-y-3">
        <h2 className="text-base font-bold text-slate-900">Room Types &amp; Rates</h2>
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Nightly Rate</th>
                <th className="px-4 py-3">Max Guests</th>
                <th className="px-4 py-3">Rooms</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                    <HotelLoader label="Loading room types..." />
                  </td>
                </tr>
              ) : roomTypes.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                    No room types configured for this property yet.
                  </td>
                </tr>
              ) : (
                roomTypes.map((rt) => (
                  <tr key={rt.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800">
                      {rt.code}
                    </td>
                    <td className="px-4 py-3">
                      {editingTypeId === rt.id ? (
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="rounded border border-slate-300 px-2 py-1 text-sm"
                        />
                      ) : (
                        <span className="font-medium text-slate-900">{rt.name}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {editingTypeId === rt.id ? (
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={editRate}
                          onChange={(e) => setEditRate(e.target.value)}
                          className="w-28 rounded border border-slate-300 px-2 py-1 text-sm"
                        />
                      ) : (
                        <span className="font-mono text-slate-800">{rt.baseRate}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{rt.maxOccupancy}</td>
                    <td className="px-4 py-3 text-slate-700">{rt._count?.rooms ?? 0}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          rt.isActive
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {rt.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      {editingTypeId === rt.id ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSaveTypeEdit(rt.id)}
                            className="rounded bg-brand-700 px-2.5 py-1 text-xs font-semibold text-white"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingTypeId(null)}
                            className="rounded border border-slate-300 px-2.5 py-1 text-xs text-slate-600"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTypeId(rt.id);
                              setEditName(rt.name);
                              setEditRate(rt.baseRate);
                            }}
                            className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            Edit Rate
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleRoomType(rt)}
                            className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            {rt.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-bold text-slate-900">Room Inventory ({rooms.length})</h2>
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Room</th>
                <th className="px-4 py-3">Floor</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Occupancy</th>
                <th className="px-4 py-3">Cleaning</th>
                <th className="px-4 py-3">Active</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {rooms.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                    No rooms registered yet.
                  </td>
                </tr>
              ) : (
                rooms.map((room) => (
                  <tr key={room.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-semibold text-slate-900">{room.roomNumber}</td>
                    <td className="px-4 py-3 text-slate-600">{room.floor || '—'}</td>
                    <td className="px-4 py-3 text-slate-700">
                      {room.roomType.name} ({room.roomType.code})
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{room.occupancyStatus}</td>
                    <td className="px-4 py-3 font-mono text-xs">{room.cleaningStatus}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          room.isActive
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {room.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      {room.occupancyStatus !== 'OCCUPIED' && (
                        <button
                          type="button"
                          onClick={() => handleToggleMaintenance(room)}
                          className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          {room.occupancyStatus === 'OUT_OF_SERVICE'
                            ? 'Mark Vacant'
                            : 'Out of Service'}
                        </button>
                      )}
                      {room.occupancyStatus !== 'OCCUPIED' && (
                        <button
                          type="button"
                          onClick={() => handleToggleRoomActive(room)}
                          className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          {room.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
