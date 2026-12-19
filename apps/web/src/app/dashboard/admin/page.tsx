'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/auth-context';
import { apiFetch } from '@/lib/api-client';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';
import { useActionLock } from '@/hooks/use-action-lock';

interface ApprovalsResponse {
  foodCancellations: Array<{
    id: string;
    reason: string;
    status: string;
    createdAt: string;
    foodOrder: {
      id: string;
      orderNumber: string;
      status: string;
      readyAt?: string | null;
      room?: { roomNumber: string } | null;
      table?: { tableNumber: string } | null;
      items: Array<{ itemName: string; quantity: number }>;
    };
    requestedBy?: { firstName: string; lastName: string };
  }>;
  roomCancellations: Array<{
    id: string;
    reason: string;
    status: string;
    booking: {
      bookingNumber: string;
      room?: { roomNumber: string };
      guest?: { firstName: string; lastName: string };
    };
  }>;
  purchaseOrders: Array<{
    id: string;
    poNumber: string;
    category: string;
    totalAmount: string | number;
    supplier?: { name: string };
  }>;
}

interface SettingsDto {
  brandName: string;
  roomGstPercent: string | number;
  foodGstPercent: string | number;
  serviceChargePercent: string | number;
  checkoutTime: string;
  gracePeriodMinutes: number;
  lateCheckoutCharge: string | number;
  lateCheckoutUseRoomRate: boolean;
}

interface MenuCategoryDto {
  id: string;
  name: string;
}

interface MenuItemDto {
  id: string;
  categoryId: string;
  name: string;
  description?: string | null;
  price: string | number;
  isVeg: boolean;
  isAvailable: boolean;
}

interface MealPackageDto {
  id: string;
  period: string;
  name: string;
  pricePerPersonDay: string | number;
  servingWindow?: string | null;
  isActive: boolean;
}

export default function SuperAdminDashboardPage() {
  const { selectedPropertyId } = useAuth();
  const [approvals, setApprovals] = useState<ApprovalsResponse | null>(null);
  const [settings, setSettings] = useState<SettingsDto | null>(null);
  const [initialSettings, setInitialSettings] = useState<SettingsDto | null>(null);
  const [categories, setCategories] = useState<MenuCategoryDto[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItemDto[]>([]);
  const [meals, setMeals] = useState<MealPackageDto[]>([]);
  const [newDish, setNewDish] = useState({
    categoryId: '',
    name: '',
    description: '',
    price: '',
    isVeg: true,
  });
  const [editingDish, setEditingDish] = useState<{
    id: string;
    categoryId: string;
    name: string;
    price: string;
    origName: string;
    origPrice: string;
    isVeg: boolean;
    isAvailable: boolean;
  } | null>(null);
  const [mealEdits, setMealEdits] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<'food' | 'room' | 'po'>('food');
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSavedMsg, setSettingsSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const { runLocked } = useActionLock();

  const loadAll = useCallback(async () => {
    if (!selectedPropertyId) return;
    setLoading(true);
    setError(null);
    try {
      const [appRes, setRes, menuRes] = await Promise.all([
        apiFetch<ApprovalsResponse>(`/properties/${selectedPropertyId}/admin/approvals`),
        apiFetch<SettingsDto>(`/properties/${selectedPropertyId}/settings`),
        apiFetch<{
          categories: MenuCategoryDto[];
          items: MenuItemDto[];
          meals: MealPackageDto[];
        }>(`/properties/${selectedPropertyId}/restaurant/menu`),
      ]);
      setApprovals(appRes);
      setSettings(setRes);
      setInitialSettings(setRes);
      setCategories(menuRes.categories || []);
      setMenuItems(menuRes.items || []);
      const MEAL_ORDER: Record<string, number> = {
        BREAKFAST: 1,
        BRUNCH: 2,
        LUNCH: 3,
        SNACKS: 4,
        DINNER: 5,
      };
      const sortedMeals = [...(menuRes.meals || [])].sort(
        (a, b) => (MEAL_ORDER[a.period] ?? 99) - (MEAL_ORDER[b.period] ?? 99),
      );
      setMeals(sortedMeals);
      const initialEdits: Record<string, string> = {};
      sortedMeals.forEach((m) => {
        initialEdits[m.id] = String(Number(m.pricePerPersonDay));
      });
      setMealEdits(initialEdits);
      if (menuRes.categories?.length) {
        setNewDish((prev) =>
          prev.categoryId ? prev : { ...prev, categoryId: menuRes.categories[0].id },
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load admin data');
    } finally {
      setLoading(false);
    }
  }, [selectedPropertyId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const refreshApprovalsSilently = useCallback(async () => {
    if (!selectedPropertyId) return;
    try {
      const appRes = await apiFetch<ApprovalsResponse>(
        `/properties/${selectedPropertyId}/admin/approvals`,
      );
      setApprovals(appRes);
    } catch {
      // ignore silent background refresh errors
    }
  }, [selectedPropertyId]);

  useAutoRefresh(refreshApprovalsSilently, 15000, Boolean(selectedPropertyId));

  async function reviewFoodCancel(id: string, approve: boolean) {
    if (!selectedPropertyId) return;
    await runLocked(`food-cancel-${id}`, async () => {
      setError(null);
      try {
        await apiFetch(
          `/properties/${selectedPropertyId}/admin/approvals/food-cancellation/${id}`,
          { method: 'POST', body: JSON.stringify({ approve }) },
        );
        setToast(approve ? 'Food cancellation approved (₹0 charge).' : 'Food cancellation rejected.');
        loadAll();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Action blocked');
      }
    });
  }

  async function reviewRoomCancel(id: string, approve: boolean) {
    if (!selectedPropertyId) return;
    await runLocked(`room-cancel-${id}`, async () => {
      setError(null);
      try {
        await apiFetch(
          `/properties/${selectedPropertyId}/admin/approvals/room-cancellation/${id}`,
          { method: 'POST', body: JSON.stringify({ approve }) },
        );
        setToast(approve ? 'Room cancellation approved.' : 'Room cancellation rejected.');
        loadAll();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to review room cancellation');
      }
    });
  }

  async function reviewPo(poId: string, approve: boolean) {
    if (!selectedPropertyId) return;
    await runLocked(`po-${poId}`, async () => {
      setError(null);
      try {
        await apiFetch(
          `/properties/${selectedPropertyId}/procurement/purchase-orders/${poId}/approve`,
          { method: 'POST', body: JSON.stringify({ approve }) },
        );
        setToast(approve ? 'Purchase Order approved for receiving.' : 'Purchase Order rejected.');
        loadAll();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to review purchase order');
      }
    });
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPropertyId || !settings) return;
    setError(null);
    setSettingsSavedMsg(null);
    setSavingSettings(true);
    try {
      await apiFetch(`/properties/${selectedPropertyId}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({
          brandName: settings.brandName,
          roomGstPercent: Number(settings.roomGstPercent),
          foodGstPercent: Number(settings.foodGstPercent),
          serviceChargePercent: Number(settings.serviceChargePercent),
          checkoutTime: settings.checkoutTime,
          gracePeriodMinutes: Number(settings.gracePeriodMinutes),
          lateCheckoutCharge: Number(settings.lateCheckoutCharge),
          lateCheckoutUseRoomRate: settings.lateCheckoutUseRoomRate,
        }),
      });
      setInitialSettings({ ...settings });
      setSettingsSavedMsg('Saved!');
      setToast('Dynamic GST, checkout & brand settings saved!');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save settings');
    } finally {
      setSavingSettings(false);
    }
  }

  async function addMenuItem(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPropertyId || !newDish.categoryId || !newDish.name || !newDish.price) return;
    setError(null);
    try {
      await apiFetch(`/properties/${selectedPropertyId}/restaurant/menu/items`, {
        method: 'POST',
        body: JSON.stringify({
          categoryId: newDish.categoryId,
          name: newDish.name.trim(),
          description: newDish.description.trim() || undefined,
          price: Number(newDish.price),
          isVeg: newDish.isVeg,
          isAvailable: true,
        }),
      });
      setNewDish((prev) => ({ ...prev, name: '', description: '', price: '' }));
      setToast('Menu item added!');
      loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to add menu item');
    }
  }

  async function toggleMenuAvailability(item: MenuItemDto) {
    if (!selectedPropertyId) return;
    setError(null);
    try {
      await apiFetch(`/properties/${selectedPropertyId}/restaurant/menu/items`, {
        method: 'POST',
        body: JSON.stringify({
          id: item.id,
          categoryId: item.categoryId,
          name: item.name,
          description: item.description || undefined,
          price: Number(item.price),
          isVeg: item.isVeg,
          isAvailable: !item.isAvailable,
        }),
      });
      setToast(`${item.name} marked ${!item.isAvailable ? 'Available' : 'Unavailable'}.`);
      loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to update menu item');
    }
  }

  async function saveDishEdit() {
    if (!selectedPropertyId || !editingDish) return;
    setError(null);
    try {
      await apiFetch(`/properties/${selectedPropertyId}/restaurant/menu/items`, {
        method: 'POST',
        body: JSON.stringify({
          id: editingDish.id,
          categoryId: editingDish.categoryId,
          name: editingDish.name.trim(),
          price: Number(editingDish.price),
          isVeg: editingDish.isVeg,
          isAvailable: editingDish.isAvailable,
        }),
      });
      setToast(`Updated ${editingDish.name}.`);
      setEditingDish(null);
      loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to update menu item');
    }
  }

  async function deleteDish(item: { id: string; name: string }) {
    if (!selectedPropertyId) return;
    if (!window.confirm(`Delete "${item.name}" from the restaurant menu?`)) return;
    setError(null);
    try {
      await apiFetch(`/properties/${selectedPropertyId}/restaurant/menu/items/${item.id}`, {
        method: 'DELETE',
      });
      setToast(`Deleted ${item.name} from menu.`);
      setEditingDish(null);
      loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to delete menu item');
    }
  }

  async function updateMealPrice(meal: MealPackageDto, newPrice: number, isActive?: boolean) {
    if (!selectedPropertyId) return;
    setError(null);
    try {
      await apiFetch(`/properties/${selectedPropertyId}/restaurant/meals/${meal.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          pricePerPersonDay: newPrice,
          ...(isActive !== undefined ? { isActive } : {}),
        }),
      });
      setToast(`Updated ${meal.name} package.`);
      loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to update meal package');
    }
  }

  const isSettingsDirty = Boolean(
    settings &&
      initialSettings &&
      (settings.brandName !== initialSettings.brandName ||
        String(settings.roomGstPercent) !== String(initialSettings.roomGstPercent) ||
        String(settings.foodGstPercent) !== String(initialSettings.foodGstPercent) ||
        String(settings.serviceChargePercent) !== String(initialSettings.serviceChargePercent) ||
        settings.checkoutTime !== initialSettings.checkoutTime ||
        Number(settings.gracePeriodMinutes) !== Number(initialSettings.gracePeriodMinutes) ||
        String(settings.lateCheckoutCharge) !== String(initialSettings.lateCheckoutCharge) ||
        settings.lateCheckoutUseRoomRate !== initialSettings.lateCheckoutUseRoomRate),
  );

  const canAddDish = Boolean(
    newDish.categoryId && newDish.name.trim().length > 0 && Number(newDish.price) > 0,
  );

  return (
    <div className="space-y-6">
        <header>
          <h1 className="font-headline text-2xl font-semibold">
            Super Admin — Approvals &amp; Dynamic Settings
          </h1>
          <p className="text-sm text-light-on-surface-variant">
            Single Master Control for food/room cancellations, procurement PO approvals, GST, and
            10:15 AM checkout rules.
          </p>
        </header>

        {error && (
          <div className="rounded-xl bg-error/10 border border-error px-4 py-3 text-sm text-error">
            {error}
          </div>
        )}

        {toast && (
          <div className="rounded-xl bg-light-secondary/35 border border-light-secondary px-4 py-3 text-sm text-light-on-secondary">
            {toast}
          </div>
        )}

        {loading && !settings && (
          <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-6 text-sm text-light-on-surface-variant">
            Loading Super Admin console…
          </div>
        )}

        {/* 3-Tab Approval Center */}
        <section className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-light-outline-variant pb-3">
            <h2 className="font-headline text-lg font-semibold">Approval Center</h2>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setTab('food')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold ${
                  tab === 'food'
                    ? 'bg-light-primary text-light-on-primary'
                    : 'bg-light-surface-container-low border border-light-outline-variant'
                }`}
              >
                Food Cancellations ({approvals?.foodCancellations.filter((f) => f.status === 'PENDING').length ?? 0})
              </button>
              <button
                type="button"
                onClick={() => setTab('room')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold ${
                  tab === 'room'
                    ? 'bg-light-primary text-light-on-primary'
                    : 'bg-light-surface-container-low border border-light-outline-variant'
                }`}
              >
                Room Cancellations ({approvals?.roomCancellations.filter((r) => r.status === 'PENDING').length ?? 0})
              </button>
              <button
                type="button"
                onClick={() => setTab('po')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold ${
                  tab === 'po'
                    ? 'bg-light-primary text-light-on-primary'
                    : 'bg-light-surface-container-low border border-light-outline-variant'
                }`}
              >
                Procurement POs ({approvals?.purchaseOrders.length ?? 0})
              </button>
            </div>
          </div>

          {tab === 'food' && (
            <div className="space-y-3">
              {approvals?.foodCancellations.length === 0 ? (
                <p className="text-sm text-light-on-surface-variant">No food cancellation requests.</p>
              ) : (
                approvals?.foodCancellations.map((req) => {
                  const isPrepared =
                    req.foodOrder.status === 'READY' ||
                    req.foodOrder.status === 'DELIVERED' ||
                    Boolean(req.foodOrder.readyAt);
                  const isSettingsDirty = Boolean(
    settings &&
      initialSettings &&
      (settings.brandName !== initialSettings.brandName ||
        String(settings.roomGstPercent) !== String(initialSettings.roomGstPercent) ||
        String(settings.foodGstPercent) !== String(initialSettings.foodGstPercent) ||
        String(settings.serviceChargePercent) !== String(initialSettings.serviceChargePercent) ||
        settings.checkoutTime !== initialSettings.checkoutTime ||
        Number(settings.gracePeriodMinutes) !== Number(initialSettings.gracePeriodMinutes) ||
        String(settings.lateCheckoutCharge) !== String(initialSettings.lateCheckoutCharge) ||
        settings.lateCheckoutUseRoomRate !== initialSettings.lateCheckoutUseRoomRate),
  );

  const canAddDish = Boolean(
    newDish.categoryId && newDish.name.trim().length > 0 && Number(newDish.price) > 0,
  );

  return (
                    <div
                      key={req.id}
                      className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-4 flex flex-wrap items-center justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-light-primary">
                            {req.foodOrder.orderNumber}
                          </span>
                          <span className="text-sm font-semibold">
                            {req.foodOrder.room
                              ? `Room ${req.foodOrder.room.roomNumber}`
                              : `Table ${req.foodOrder.table?.tableNumber}`}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-light-surface border border-light-outline-variant text-xs">
                            Kitchen: {req.foodOrder.status}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-light-surface-container text-xs font-semibold">
                            {req.status}
                          </span>
                        </div>
                        <p className="text-xs text-light-on-surface-variant">
                          Reason: <strong>{req.reason}</strong>
                        </p>
                      </div>

                      {req.status === 'PENDING' && (
                        <div className="flex items-center gap-2">
                          {isPrepared ? (
                            <span className="px-3 py-1.5 rounded-full bg-error/10 border border-error text-error text-xs font-semibold">
                              Cannot Approve — Food Already Prepared
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => reviewFoodCancel(req.id, true)}
                              className="px-4 py-1.5 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold"
                            >
                              Approve Cancellation (₹0 Charge)
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => reviewFoodCancel(req.id, false)}
                            className="px-4 py-1.5 rounded-full border border-light-outline-variant text-xs font-semibold"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {tab === 'room' && (
            <div className="space-y-3">
              {approvals?.roomCancellations.length === 0 ? (
                <p className="text-sm text-light-on-surface-variant">No room cancellation requests.</p>
              ) : (
                approvals?.roomCancellations.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-4 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div>
                      <span className="font-semibold text-sm">
                        Booking {req.booking.bookingNumber} · Room {req.booking.room?.roomNumber} (
                        {req.booking.guest?.firstName} {req.booking.guest?.lastName})
                      </span>
                      <p className="text-xs text-light-on-surface-variant">Reason: {req.reason}</p>
                    </div>
                    {req.status === 'PENDING' ? (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => reviewRoomCancel(req.id, true)}
                          className="px-4 py-1.5 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold"
                        >
                          Approve Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => reviewRoomCancel(req.id, false)}
                          className="px-4 py-1.5 rounded-full border border-light-outline-variant text-xs font-semibold"
                        >
                          Reject
                        </button>
                      </div>
                    ) : (
                      <span className="px-2.5 py-1 rounded-full bg-light-surface-container text-xs font-semibold">
                        {req.status}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'po' && (
            <div className="space-y-3">
              {approvals?.purchaseOrders.length === 0 ? (
                <p className="text-sm text-light-on-surface-variant">
                  No purchase orders awaiting Admin approval.
                </p>
              ) : (
                approvals?.purchaseOrders.map((po) => (
                  <div
                    key={po.id}
                    className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-4 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div>
                      <span className="font-mono text-sm font-semibold">{po.poNumber}</span> ·{' '}
                      <span className="text-xs px-2 py-0.5 rounded-full bg-light-surface border">
                        {po.category}
                      </span>{' '}
                      · Supplier: <strong>{po.supplier?.name}</strong> ·{' '}
                      <span className="font-mono">₹{Number(po.totalAmount).toFixed(2)}</span>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => reviewPo(po.id, true)}
                        className="px-4 py-1.5 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold"
                      >
                        Approve PO
                      </button>
                      <button
                        type="button"
                        onClick={() => reviewPo(po.id, false)}
                        className="px-4 py-1.5 rounded-full border border-error text-error text-xs font-semibold"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </section>

        {/* Dynamic GST, Service Charge & 10:15 AM Checkout Settings */}
        {settings && (
          <form
            onSubmit={saveSettings}
            className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-4"
          >
            <h2 className="font-headline text-lg font-semibold">
              Dynamic GST, Service Charge &amp; 10:00 AM Checkout Settings
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <label className="flex flex-col gap-1 text-xs font-semibold">
                Brand Name
                <input
                  type="text"
                  value={settings.brandName}
                  onChange={(e) => setSettings({ ...settings, brandName: e.target.value })}
                  className="rounded-xl border border-light-outline-variant px-3 py-2 text-sm"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold">
                Room GST (%)
                <input
                  type="number"
                  step="0.5"
                  value={settings.roomGstPercent}
                  onChange={(e) => setSettings({ ...settings, roomGstPercent: e.target.value })}
                  className="rounded-xl border border-light-outline-variant px-3 py-2 text-sm font-mono"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold">
                Food GST (%)
                <input
                  type="number"
                  step="0.5"
                  value={settings.foodGstPercent}
                  onChange={(e) => setSettings({ ...settings, foodGstPercent: e.target.value })}
                  className="rounded-xl border border-light-outline-variant px-3 py-2 text-sm font-mono"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold">
                Service Charge (%)
                <input
                  type="number"
                  step="0.5"
                  value={settings.serviceChargePercent}
                  onChange={(e) =>
                    setSettings({ ...settings, serviceChargePercent: e.target.value })
                  }
                  className="rounded-xl border border-light-outline-variant px-3 py-2 text-sm font-mono"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold">
                Checkout Time (24h)
                <input
                  type="text"
                  value={settings.checkoutTime}
                  onChange={(e) => setSettings({ ...settings, checkoutTime: e.target.value })}
                  className="rounded-xl border border-light-outline-variant px-3 py-2 text-sm font-mono"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold">
                Grace Period (Minutes)
                <input
                  type="number"
                  value={settings.gracePeriodMinutes}
                  onChange={(e) =>
                    setSettings({ ...settings, gracePeriodMinutes: Number(e.target.value) })
                  }
                  className="rounded-xl border border-light-outline-variant px-3 py-2 text-sm font-mono"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={settings.lateCheckoutUseRoomRate}
                  onChange={(e) =>
                    setSettings({ ...settings, lateCheckoutUseRoomRate: e.target.checked })
                  }
                />
                Use Room&apos;s Nightly Rate for Day-2 Late Checkout Charge
              </label>

              {!settings.lateCheckoutUseRoomRate && (
                <label className="flex items-center gap-2 text-xs font-semibold">
                  Fixed Day-2 Charge (₹):
                  <input
                    type="number"
                    value={settings.lateCheckoutCharge}
                    onChange={(e) =>
                      setSettings({ ...settings, lateCheckoutCharge: e.target.value })
                    }
                    className="rounded-xl border border-light-outline-variant px-3 py-1.5 text-sm font-mono w-32"
                  />
                </label>
              )}
            </div>

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={!isSettingsDirty || savingSettings}
                className="px-6 py-2.5 rounded-full bg-light-primary text-light-on-primary text-sm font-semibold transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {savingSettings ? 'Saving…' : 'Save Settings'}
              </button>
              {settingsSavedMsg && (
                <span className="text-xs font-semibold text-success">{settingsSavedMsg}</span>
              )}
            </div>
          </form>
        )}

        {/* Restaurant Menu & Advance Meal Packages Master */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Add Menu Item */}
          <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-4">
            <h2 className="font-headline text-lg font-semibold">
              Restaurant Menu ({menuItems.length} Items)
            </h2>
            <form onSubmit={addMenuItem} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={newDish.categoryId}
                onChange={(e) => setNewDish({ ...newDish, categoryId: e.target.value })}
                className="rounded-xl border border-light-outline-variant px-3 py-2 text-sm"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Dish name"
                value={newDish.name}
                onChange={(e) => setNewDish({ ...newDish, name: e.target.value })}
                className="rounded-xl border border-light-outline-variant px-3 py-2 text-sm"
                required
              />
              <input
                type="number"
                placeholder="Price (₹)"
                value={newDish.price}
                onChange={(e) => setNewDish({ ...newDish, price: e.target.value })}
                className="rounded-xl border border-light-outline-variant px-3 py-2 text-sm font-mono"
                required
              />
              <label className="flex items-center gap-2 text-sm px-2">
                <input
                  type="checkbox"
                  checked={newDish.isVeg}
                  onChange={(e) => setNewDish({ ...newDish, isVeg: e.target.checked })}
                />
                Vegetarian Dish
              </label>
              <input
                type="text"
                placeholder="Short description (optional)"
                value={newDish.description}
                onChange={(e) => setNewDish({ ...newDish, description: e.target.value })}
                className="sm:col-span-2 rounded-xl border border-light-outline-variant px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={!canAddDish}
                className="sm:col-span-2 py-2.5 rounded-full bg-light-primary text-light-on-primary text-sm font-semibold transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
              >
                + Add Menu Item
              </button>
            </form>

            <div className="max-h-64 overflow-y-auto divide-y divide-light-outline-variant text-sm">
              {menuItems.map((m) =>
                editingDish?.id === m.id ? (
                  <div key={m.id} className="py-2.5 flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={editingDish.name}
                      onChange={(e) =>
                        setEditingDish({ ...editingDish, name: e.target.value })
                      }
                      className="flex-1 min-w-[120px] rounded-lg border border-light-outline-variant px-2 py-1 text-xs"
                    />
                    <input
                      type="number"
                      value={editingDish.price}
                      onChange={(e) =>
                        setEditingDish({ ...editingDish, price: e.target.value })
                      }
                      className="w-20 rounded-lg border border-light-outline-variant px-2 py-1 text-xs font-mono"
                    />
                    <button
                      type="button"
                      disabled={
                        !editingDish.name.trim() ||
                        (editingDish.name.trim() === editingDish.origName &&
                          String(editingDish.price) === editingDish.origPrice)
                      }
                      onClick={saveDishEdit}
                      className="px-2.5 py-1 rounded-full bg-light-primary text-light-on-primary text-[11px] font-semibold transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteDish({ id: editingDish.id, name: editingDish.origName })}
                      className="px-2.5 py-1 rounded-full border border-error/40 text-error hover:bg-error/10 text-[11px] font-semibold"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingDish(null)}
                      className="px-2.5 py-1 rounded-full border border-light-outline-variant text-[11px] font-semibold"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div key={m.id} className="py-2 flex items-center justify-between gap-2">
                    <span>
                      {m.name} {m.isVeg ? '🟢' : '🔺'}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono">₹{Number(m.price).toFixed(2)}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setEditingDish({
                            id: m.id,
                            categoryId: m.categoryId,
                            name: m.name,
                            price: String(Number(m.price)),
                            origName: m.name,
                            origPrice: String(Number(m.price)),
                            isVeg: m.isVeg,
                            isAvailable: m.isAvailable,
                          })
                        }
                        className="px-2 py-0.5 rounded-full border border-light-outline-variant text-[11px] font-semibold hover:border-light-primary"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleMenuAvailability(m)}
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          m.isAvailable
                            ? 'bg-success/15 text-success'
                            : 'bg-light-surface-container text-light-on-surface-variant'
                        }`}
                      >
                        {m.isAvailable ? 'Available' : 'Hidden'}
                      </button>
                    </div>
                  </div>
                ),
              )}
            </div>
          </div>

          {/* Advance Meal Packages */}
          <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-4">
            <h2 className="font-headline text-lg font-semibold">
              Advance Meal Packages (Per Guest / Day)
            </h2>
            <div className="space-y-2.5">
              {meals.map((meal) => (
                <div
                  key={meal.id}
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="font-semibold text-sm">{meal.name}</div>
                    <div className="font-mono text-xs text-light-on-surface-variant">
                      {meal.servingWindow}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      value={mealEdits[meal.id] ?? String(Number(meal.pricePerPersonDay))}
                      onChange={(e) =>
                        setMealEdits((prev) => ({ ...prev, [meal.id]: e.target.value }))
                      }
                      className="w-20 rounded-xl border border-light-outline-variant px-2.5 py-1 text-sm font-mono"
                    />
                    <span className="text-xs text-light-on-surface-variant">₹/day</span>
                    <button
                      type="button"
                      disabled={
                        Number(mealEdits[meal.id] ?? meal.pricePerPersonDay) ===
                          Number(meal.pricePerPersonDay) ||
                        Number(mealEdits[meal.id]) <= 0
                      }
                      onClick={() =>
                        updateMealPrice(
                          meal,
                          Number(mealEdits[meal.id] ?? meal.pricePerPersonDay),
                        )
                      }
                      className="px-3 py-1 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateMealPrice(
                          meal,
                          Number(mealEdits[meal.id] ?? meal.pricePerPersonDay),
                          !meal.isActive,
                        )
                      }
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                        meal.isActive
                          ? 'bg-success/15 text-success'
                          : 'bg-light-surface-container text-light-on-surface-variant'
                      }`}
                    >
                      {meal.isActive ? 'Active' : 'Hidden'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
  );
}
