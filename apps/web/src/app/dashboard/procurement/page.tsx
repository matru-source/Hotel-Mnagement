'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/auth-context';
import { apiFetch } from '@/lib/api-client';
import { useAutoRefresh } from '@/hooks/use-auto-refresh';
import { useActionLock } from '@/hooks/use-action-lock';

interface InventoryDto {
  id: string;
  name: string;
  sku: string;
  category: 'KITCHEN' | 'ROOMS';
  unit: string;
  currentStock: string | number;
  minStockThreshold: string | number;
  unitCost: string | number;
  isLowStock: boolean;
}

interface SupplierDto {
  id: string;
  name: string;
}

interface PoDto {
  id: string;
  poNumber: string;
  category: string;
  status: string;
  totalAmount: string | number;
  createdAt?: string;
  approvedAt?: string | null;
  receivedAt?: string | null;
  updatedAt?: string;
  supplier?: { name: string };
  items?: Array<{
    id: string;
    quantityOrdered: string | number;
    unitCost: string | number;
    inventoryItem?: { name: string; sku?: string; unit: string } | null;
  }>;
}

export default function ProcurementPage() {
  const { selectedPropertyId, hasPermission } = useAuth();
  const { isBusy, runLocked } = useActionLock();
  const canManageProcurement =
    hasPermission('PROCUREMENT_PO_MANAGE') || hasPermission('PROCUREMENT_OVERSIGHT');
  const isKitchenOnly = !canManageProcurement && hasPermission('KITCHEN_ORDER_PREPARE');
  const isRoomsOnly =
    !canManageProcurement &&
    (hasPermission('ROOM_CLEANING_MANAGE') || hasPermission('ROOM_SUPERVISOR_VERIFY'));
  const [activeTab, setActiveTab] = useState<'procurement' | 'stock' | 'usage' | 'sop'>(
    canManageProcurement ? 'procurement' : 'stock',
  );
  const [usageLogs, setUsageLogs] = useState<any[]>([]);
  const [sopMenuItems, setSopMenuItems] = useState<any[]>([]);
  const [sopMap, setSopMap] = useState<
    Record<string, Array<{ inventoryItemId: string; quantityPerUnit: number }>>
  >({});
  const [sopSearch, setSopSearch] = useState('');
  const [sopDraftIng, setSopDraftIng] = useState<Record<string, { itemId: string; qty: string }>>(
    {},
  );
  const [stockSearch, setStockSearch] = useState('');
  const [stockStatusFilter, setStockStatusFilter] = useState<'ALL' | 'LOW' | 'IN_STOCK'>('ALL');
  const [stockPage, setStockPage] = useState(1);
  const [poSearch, setPoSearch] = useState('');
  const [poCategoryFilter, setPoCategoryFilter] = useState<'ALL' | 'KITCHEN' | 'ROOMS'>('ALL');
  const [poStatusFilter, setPoStatusFilter] = useState('ALL');
  const [poPage, setPoPage] = useState(1);
  const [usageModalItem, setUsageModalItem] = useState<InventoryDto | null>(null);
  const [usageQty, setUsageQty] = useState('1');
  const [usageReason, setUsageReason] = useState('');
  const [verifyModalItem, setVerifyModalItem] = useState<InventoryDto | null>(null);
  const [verifiedQty, setVerifiedQty] = useState('');
  const [verifyReason, setVerifyReason] = useState('Physical Stock Audit');
  const [category, setCategory] = useState<'ALL' | 'KITCHEN' | 'ROOMS'>('ALL');
  const [inventory, setInventory] = useState<InventoryDto[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierDto[]>([]);
  const [pos, setPos] = useState<PoDto[]>([]);
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [poNotes, setPoNotes] = useState('');
  const [poRows, setPoRows] = useState<
    Array<{ rowId: string; inventoryItemId: string; unitCost: string; quantityOrdered: string }>
  >([]);
  const [newSupplierName, setNewSupplierName] = useState('');
  const [newSupplierPhone, setNewSupplierPhone] = useState('');
  const [newItem, setNewItem] = useState({
    name: '',
    sku: '',
    category: 'KITCHEN' as 'KITCHEN' | 'ROOMS',
    unit: 'kg',
    minStockThreshold: '10',
    unitCost: '100',
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const loadData = useCallback(async (silent = false) => {
    if (!selectedPropertyId) return;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const [invRes, supRes, poRes, usageRes, sopRes] = await Promise.all([
        apiFetch<InventoryDto[]>(
          `/properties/${selectedPropertyId}/procurement/inventory?category=${category}`,
        ),
        apiFetch<SupplierDto[]>(`/properties/${selectedPropertyId}/procurement/suppliers`),
        apiFetch<PoDto[]>(
          `/properties/${selectedPropertyId}/procurement/purchase-orders?category=${category}`,
        ),
        apiFetch<any[]>(`/properties/${selectedPropertyId}/procurement/usage-logs`).catch(() => []),
        apiFetch<{ menuItems: any[]; sops: Record<string, Array<{ inventoryItemId: string; quantityPerUnit: number }>> }>(
          `/properties/${selectedPropertyId}/procurement/sops`,
        ).catch(() => ({ menuItems: [], sops: {} })),
      ]);
      setInventory(invRes);
      setSuppliers(supRes);
      setPos(poRes);
      setUsageLogs(usageRes);
      setSopMenuItems(sopRes.menuItems || []);
      setSopMap(sopRes.sops || {});
      if (supRes.length) {
        setSelectedSupplierId((prev) => prev || supRes[0].id);
      }
      if (invRes.length) {
        setPoRows((prev) => {
          const validPrev = prev.filter((r) => invRes.some((i) => i.id === r.inventoryItemId));
          return validPrev.length > 0
            ? validPrev
            : [
                {
                  rowId: `row-${Date.now()}`,
                  inventoryItemId: invRes[0].id,
                  unitCost: String(Number(invRes[0].unitCost)),
                  quantityOrdered: '10',
                },
              ];
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load procurement data');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [selectedPropertyId, category]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useAutoRefresh(() => loadData(true), 15000, Boolean(selectedPropertyId));

  async function createPo(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPropertyId || !selectedSupplierId) return;
    const validItems = poRows
      .filter((r) => r.inventoryItemId && Number(r.quantityOrdered) > 0)
      .map((r) => ({
        inventoryItemId: r.inventoryItemId,
        quantityOrdered: Number(r.quantityOrdered),
        unitCost: Math.max(0, Number(r.unitCost || 0)),
      }));
    if (validItems.length === 0) {
      setError('Add at least one product with quantity > 0.');
      return;
    }
    const firstInv = inventory.find((i) => i.id === validItems[0].inventoryItemId);
    const poCategory = firstInv?.category || 'KITCHEN';
    setError(null);
    await runLocked('create-po', async () => {
      try {
        await apiFetch(`/properties/${selectedPropertyId}/procurement/purchase-orders`, {
          method: 'POST',
          body: JSON.stringify({
            supplierId: selectedSupplierId,
            category: poCategory,
            notes: poNotes.trim() || undefined,
            items: validItems,
          }),
        });
        setToast(
          `Purchase Order (${validItems.length} item${validItems.length > 1 ? 's' : ''}) raised and sent for Admin approval!`,
        );
        setPoNotes('');
        if (inventory.length > 0) {
          setPoRows([
            {
              rowId: `row-${Date.now()}`,
              inventoryItemId: inventory[0].id,
              unitCost: String(Number(inventory[0].unitCost)),
              quantityOrdered: '10',
            },
          ]);
        } else {
          setPoRows([]);
        }
        await loadData(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to create purchase order');
      }
    });
  }

  async function receiveGoods(poId: string) {
    if (!selectedPropertyId) return;
    await runLocked(`receive-${poId}`, async () => {
      try {
        await apiFetch(
          `/properties/${selectedPropertyId}/procurement/purchase-orders/${poId}/receive`,
          { method: 'POST' },
        );
        setToast('Goods received & stock levels updated!');
        await loadData(true);
      } catch (e) {
        setToast(e instanceof Error ? e.message : 'Unable to receive goods');
      }
    });
  }

  async function addSupplier(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPropertyId || !newSupplierName.trim()) return;
    setError(null);
    await runLocked('add-supplier', async () => {
      try {
        await apiFetch(`/properties/${selectedPropertyId}/procurement/suppliers`, {
          method: 'POST',
          body: JSON.stringify({
            name: newSupplierName.trim(),
            phone: newSupplierPhone.trim() || undefined,
          }),
        });
        setNewSupplierName('');
        setNewSupplierPhone('');
        setToast('Supplier added!');
        await loadData(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to add supplier');
      }
    });
  }

  async function addInventoryItem(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPropertyId || !newItem.name.trim() || !newItem.sku.trim()) return;
    setError(null);
    await runLocked('add-item', async () => {
      try {
        await apiFetch(`/properties/${selectedPropertyId}/procurement/inventory`, {
          method: 'POST',
          body: JSON.stringify({
            name: newItem.name.trim(),
            sku: newItem.sku.trim(),
            category: newItem.category,
            unit: newItem.unit.trim() || 'unit',
            currentStock: 0,
            minStockThreshold: Number(newItem.minStockThreshold) || 5,
            unitCost: Number(newItem.unitCost) || 0,
          }),
        });
        setNewItem({
          name: '',
          sku: '',
          category: 'KITCHEN',
          unit: 'kg',
          minStockThreshold: '10',
          unitCost: '100',
        });
        setToast('Inventory item added!');
        await loadData(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to add inventory item');
      }
    });
  }

  const lowStockItems = inventory.filter((i) => i.isLowStock);

  return (
    <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-headline text-2xl font-semibold">
              Procurement &amp; Inventory (Kitchen + Rooms)
            </h1>
            <p className="text-sm text-light-on-surface-variant">
              Manage Kitchen &amp; Room supplies, low-stock highlights, and POs (Super Admin
              approval required).
            </p>
          </div>
          <div className="flex gap-2">
            {(['ALL', 'KITCHEN', 'ROOMS'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-4 py-1.5 rounded-full text-xs font-semibold ${
                  category === cat
                    ? 'bg-light-primary text-light-on-primary'
                    : 'bg-light-surface border border-light-outline-variant'
                }`}
              >
                {cat === 'ALL'
                  ? 'All Items'
                  : cat === 'KITCHEN'
                    ? 'Kitchen & Restaurant'
                    : 'Hotel Rooms'}
              </button>
            ))}
          </div>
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

        {/* Tab Switcher */}
        <div className="flex flex-wrap gap-2 border-b border-light-outline-variant pb-3">
          {canManageProcurement && (
            <button
              type="button"
              onClick={() => setActiveTab('procurement')}
              className={`px-4 py-2 rounded-full text-xs font-semibold transition-colors ${
                activeTab === 'procurement'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface border border-light-outline-variant hover:border-light-primary'
              }`}
            >
              Procurement &amp; POs
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setActiveTab('stock');
              setStockPage(1);
            }}
            className={`px-4 py-2 rounded-full text-xs font-semibold transition-colors ${
              activeTab === 'stock'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface border border-light-outline-variant hover:border-light-primary'
            }`}
          >
            All Inventory &amp; Stock ({inventory.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('usage')}
            className={`px-4 py-2 rounded-full text-xs font-semibold transition-colors ${
              activeTab === 'usage'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface border border-light-outline-variant hover:border-light-primary'
            }`}
          >
            Usage &amp; Verification Log ({usageLogs.length})
          </button>
          {canManageProcurement && (
            <button
              type="button"
              onClick={() => setActiveTab('sop')}
              className={`px-4 py-2 rounded-full text-xs font-semibold transition-colors ${
                activeTab === 'sop'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface border border-light-outline-variant hover:border-light-primary'
              }`}
            >
              Product Master &amp; SOP ({sopMenuItems.length})
            </button>
          )}
        </div>

        {loading && inventory.length === 0 && (
          <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-6 text-sm text-light-on-surface-variant">
            Loading inventory and purchase orders…
          </div>
        )}

        {activeTab === 'procurement' && canManageProcurement && (
          <>
            {/* Low Stock Highlights */}
        {lowStockItems.length > 0 && (
          <section className="rounded-2xl bg-amber/15 border border-amber p-4 space-y-3">
            <h2 className="font-headline text-base font-semibold text-dark-on-secondary">
              Low-Stock Highlights ({lowStockItems.length} items below threshold)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {lowStockItems.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl bg-light-surface border border-light-outline-variant p-3 flex justify-between items-center"
                >
                  <div>
                    <div className="font-semibold text-sm">{item.name}</div>
                    <div className="text-xs font-mono text-error">
                      {Number(item.currentStock)} / min {Number(item.minStockThreshold)}{' '}
                      {item.unit}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-error/10 text-error text-xs font-semibold">
                    LOW STOCK
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Multi-Item PO Builder */}
        {(() => {
          const validRows = poRows.filter((r) => r.inventoryItemId && Number(r.quantityOrdered) > 0);
          const grandTotal = validRows.reduce(
            (sum, r) => sum + Math.max(0, Number(r.unitCost || 0)) * Number(r.quantityOrdered),
            0,
          );
          return (
            <form
              onSubmit={createPo}
              className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-light-outline-variant pb-3">
                <div>
                  <h2 className="font-headline text-lg font-semibold">
                    Raise Multi-Item Purchase Order
                  </h2>
                  <p className="text-xs text-light-on-surface-variant">
                    Add multiple grocery or room products into a single PO with editable market rates.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {lowStockItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPoRows(
                          lowStockItems.map((item, idx) => ({
                            rowId: `low-${item.id}-${Date.now()}-${idx}`,
                            inventoryItemId: item.id,
                            unitCost: String(Number(item.unitCost)),
                            quantityOrdered: String(
                              Math.max(
                                1,
                                Math.ceil(
                                  Number(item.minStockThreshold) - Number(item.currentStock),
                                ),
                              ),
                            ),
                          })),
                        );
                        setToast(`Loaded ${lowStockItems.length} low-stock item(s) into PO.`);
                      }}
                      className="px-3.5 py-1.5 rounded-full border border-amber bg-amber/15 text-xs font-semibold hover:bg-amber/25"
                    >
                      + Load All Low-Stock ({lowStockItems.length})
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={inventory.length === 0}
                    onClick={() => {
                      const nextInv =
                        inventory.find((i) => !poRows.some((r) => r.inventoryItemId === i.id)) ||
                        inventory[0];
                      if (!nextInv) return;
                      setPoRows((prev) => [
                        ...prev,
                        {
                          rowId: `row-${Date.now()}-${prev.length}`,
                          inventoryItemId: nextInv.id,
                          unitCost: String(Number(nextInv.unitCost)),
                          quantityOrdered: '10',
                        },
                      ]);
                    }}
                    className="px-3.5 py-1.5 rounded-full border border-light-outline-variant bg-light-surface-container-low text-xs font-semibold hover:border-light-primary disabled:opacity-40"
                  >
                    + Add Product Row
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-xs font-semibold">
                  Supplier *
                  <select
                    value={selectedSupplierId}
                    onChange={(e) => setSelectedSupplierId(e.target.value)}
                    className="rounded-xl border border-light-outline-variant bg-light-surface px-3 py-2 text-sm"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold">
                  PO Reference / Notes (optional)
                  <input
                    type="text"
                    placeholder="e.g. Daily Morning Grocery Order"
                    value={poNotes}
                    onChange={(e) => setPoNotes(e.target.value)}
                    className="rounded-xl border border-light-outline-variant px-3 py-2 text-sm"
                  />
                </label>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-light-outline-variant uppercase text-light-tertiary">
                    <tr>
                      <th className="py-2 pr-3">Product (Stock)</th>
                      <th className="py-2 pr-3">Master Price</th>
                      <th className="py-2 pr-3">Changed Price (₹)</th>
                      <th className="py-2 pr-3">Order Qty</th>
                      <th className="py-2 pr-3">Line Value</th>
                      <th className="py-2 text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-outline-variant">
                    {poRows.map((row) => {
                      const inv = inventory.find((i) => i.id === row.inventoryItemId);
                      const masterPrice = inv ? Number(inv.unitCost) : 0;
                      const changedPrice = Math.max(0, Number(row.unitCost || 0));
                      const qtyNum = Math.max(0, Number(row.quantityOrdered || 0));
                      const lineTotal = changedPrice * qtyNum;
                      return (
                        <tr key={row.rowId}>
                          <td className="py-2 pr-3 min-w-[220px]">
                            <select
                              value={row.inventoryItemId}
                              onChange={(e) => {
                                const nextId = e.target.value;
                                const nextInv = inventory.find((i) => i.id === nextId);
                                setPoRows((prev) =>
                                  prev.map((r) =>
                                    r.rowId === row.rowId
                                      ? {
                                          ...r,
                                          inventoryItemId: nextId,
                                          unitCost: nextInv ? String(Number(nextInv.unitCost)) : r.unitCost,
                                        }
                                      : r,
                                  ),
                                );
                              }}
                              className="w-full rounded-xl border border-light-outline-variant bg-light-surface px-2.5 py-1.5 text-xs"
                            >
                              {inventory.map((i) => (
                                <option key={i.id} value={i.id}>
                                  [{i.category}] {i.name} ({i.currentStock} {i.unit})
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2 pr-3 font-mono text-light-tertiary whitespace-nowrap">
                            ₹{masterPrice.toFixed(2)}/{inv?.unit || 'unit'}
                          </td>
                          <td className="py-2 pr-3 w-32">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={row.unitCost}
                              onChange={(e) =>
                                setPoRows((prev) =>
                                  prev.map((r) =>
                                    r.rowId === row.rowId ? { ...r, unitCost: e.target.value } : r,
                                  ),
                                )
                              }
                              className="w-full rounded-xl border border-light-outline-variant px-2.5 py-1.5 text-xs font-mono"
                            />
                          </td>
                          <td className="py-2 pr-3 w-28">
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                value={row.quantityOrdered}
                                onChange={(e) =>
                                  setPoRows((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId
                                        ? { ...r, quantityOrdered: e.target.value }
                                        : r,
                                    ),
                                  )
                                }
                                className="w-full rounded-xl border border-light-outline-variant px-2.5 py-1.5 text-xs font-mono"
                              />
                              <span className="text-[11px] font-mono text-light-tertiary">
                                {inv?.unit || ''}
                              </span>
                            </div>
                          </td>
                          <td className="py-2 pr-3 font-mono font-semibold text-light-primary whitespace-nowrap">
                            ₹{lineTotal.toFixed(2)}
                          </td>
                          <td className="py-2 text-right">
                            <button
                              type="button"
                              disabled={poRows.length <= 1}
                              onClick={() =>
                                setPoRows((prev) => prev.filter((r) => r.rowId !== row.rowId))
                              }
                              className="text-xs font-semibold text-red-600 hover:underline disabled:opacity-30"
                            >
                              Remove
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-light-outline-variant">
                <div className="text-sm font-mono">
                  <span className="text-light-on-surface-variant">
                    {validRows.length} {validRows.length === 1 ? 'Product' : 'Products'} ·{' '}
                  </span>
                  <strong className="text-light-primary">
                    PO Total: ₹{grandTotal.toFixed(2)}
                  </strong>
                </div>
                <button
                  type="submit"
                  disabled={!selectedSupplierId || validRows.length === 0 || isBusy('create-po')}
                  className="py-2.5 px-6 rounded-full bg-light-primary text-light-on-primary text-sm font-semibold transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isBusy('create-po')
                    ? 'Raising PO...'
                    : `Raise Single PO (${validRows.length} ${validRows.length === 1 ? 'Item' : 'Items'})`}
                </button>
              </div>
            </form>
          );
        })()}

        {/* Purchase Orders Table */}
        {(() => {
          const PO_PAGE_SIZE = 10;
          const q = poSearch.trim().toLowerCase();
          const filteredPos = pos.filter((po) => {
            const matchesCategory = poCategoryFilter === 'ALL' || po.category === poCategoryFilter;
            const matchesStatus = poStatusFilter === 'ALL' || po.status === poStatusFilter;
            const matchesSearch =
              !q ||
              po.poNumber.toLowerCase().includes(q) ||
              (po.supplier?.name || '').toLowerCase().includes(q) ||
              (po.items || []).some(
                (it) =>
                  (it.inventoryItem?.name || '').toLowerCase().includes(q) ||
                  (it.inventoryItem?.sku || '').toLowerCase().includes(q),
              );
            return matchesCategory && matchesStatus && matchesSearch;
          });
          const poTotalPages = Math.max(1, Math.ceil(filteredPos.length / PO_PAGE_SIZE));
          const safePoPage = Math.min(poPage, poTotalPages);
          const paginatedPos = filteredPos.slice(
            (safePoPage - 1) * PO_PAGE_SIZE,
            safePoPage * PO_PAGE_SIZE,
          );

          return (
            <section className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-headline text-lg font-semibold">
                  Purchase Orders ({filteredPos.length})
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    placeholder="Search PO #, item, SKU, supplier..."
                    value={poSearch}
                    onChange={(e) => {
                      setPoSearch(e.target.value);
                      setPoPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-4 py-1.5 text-xs w-60"
                  />
                  <select
                    value={poCategoryFilter}
                    onChange={(e) => {
                      setPoCategoryFilter(e.target.value as 'ALL' | 'KITCHEN' | 'ROOMS');
                      setPoPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="ALL">All Categories</option>
                    <option value="KITCHEN">Kitchen</option>
                    <option value="ROOMS">Rooms</option>
                  </select>
                  <select
                    value={poStatusFilter}
                    onChange={(e) => {
                      setPoStatusFilter(e.target.value);
                      setPoPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="PENDING_ADMIN_APPROVAL">Pending Approval</option>
                    <option value="APPROVED">Approved</option>
                    <option value="RECEIVED">Received</option>
                    <option value="REJECTED">Rejected</option>
                  </select>
                </div>
              </div>

              {paginatedPos.length === 0 ? (
                <p className="text-sm text-light-tertiary">No matching purchase orders found.</p>
              ) : (
                <div className="divide-y divide-light-outline-variant">
                  {paginatedPos.map((po) => {
                    const decisionAt =
                      po.status === 'APPROVED' || po.status === 'RECEIVED'
                        ? po.approvedAt
                        : po.status === 'REJECTED'
                          ? po.approvedAt || po.updatedAt
                          : null;
                    return (
                      <div
                        key={po.id}
                        className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
                      >
                        <div>
                          <div>
                            <span className="font-mono font-semibold mr-2">{po.poNumber}</span>
                            <span className="px-2 py-0.5 rounded-full bg-light-surface-container text-xs mr-2">
                              {po.category}
                            </span>
                            <span>{po.supplier?.name}</span> ·{' '}
                            <span className="font-mono font-semibold">
                              ₹{Number(po.totalAmount).toFixed(2)}
                            </span>
                          </div>
                          {po.items && po.items.length > 0 && (
                            <div className="mt-1 text-xs text-light-on-surface-variant">
                              {po.items
                                .map(
                                  (item) =>
                                    `${item.inventoryItem?.name || 'Item'}${item.inventoryItem?.sku ? ` (${item.inventoryItem.sku})` : ''} × ${Number(item.quantityOrdered)} ${item.inventoryItem?.unit || ''}`,
                                )
                                .join(', ')}
                            </div>
                          )}
                          <div className="mt-1 flex flex-wrap gap-3 text-[11px] font-mono text-light-tertiary">
                            {po.createdAt && (
                              <span>Raised: {new Date(po.createdAt).toLocaleString()}</span>
                            )}
                            {decisionAt && (
                              <span>
                                {po.status === 'REJECTED' ? 'Rejected' : 'Approved'}:{' '}
                                {new Date(decisionAt).toLocaleString()}
                              </span>
                            )}
                            {po.receivedAt && (
                              <span>Received: {new Date(po.receivedAt).toLocaleString()}</span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                              po.status === 'APPROVED' || po.status === 'RECEIVED'
                                ? 'bg-success text-white'
                                : po.status === 'REJECTED'
                                  ? 'bg-red-100 text-red-700 border border-red-200'
                                  : 'bg-amber text-dark-on-secondary'
                            }`}
                          >
                            {po.status}
                          </span>
                          {po.status === 'APPROVED' && (
                            <button
                              type="button"
                              disabled={isBusy(`receive-${po.id}`)}
                              onClick={() => receiveGoods(po.id)}
                              className="px-3 py-1 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold disabled:opacity-50"
                            >
                              {isBusy(`receive-${po.id}`) ? 'Receiving...' : 'Record Goods Received'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {poTotalPages > 1 && (
                <div className="flex items-center justify-between pt-2 border-t border-light-outline-variant text-xs">
                  <span className="text-light-tertiary">
                    Page {safePoPage} of {poTotalPages}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safePoPage <= 1}
                      onClick={() => setPoPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 rounded-full border border-light-outline-variant disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={safePoPage >= poTotalPages}
                      onClick={() => setPoPage((p) => Math.min(poTotalPages, p + 1))}
                      className="px-3 py-1 rounded-full border border-light-outline-variant disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </section>
          );
        })()}

        {/* Add Supplier & Add Inventory Item */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={addSupplier}
            className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-3"
          >
            <h2 className="font-headline text-lg font-semibold">Add Supplier</h2>
            <input
              type="text"
              placeholder="Supplier name"
              value={newSupplierName}
              onChange={(e) => setNewSupplierName(e.target.value)}
              className="w-full rounded-xl border border-light-outline-variant px-3 py-2 text-sm"
              required
            />
            <input
              type="text"
              placeholder="Phone (optional)"
              value={newSupplierPhone}
              onChange={(e) => setNewSupplierPhone(e.target.value)}
              className="w-full rounded-xl border border-light-outline-variant px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={!newSupplierName.trim()}
              className="w-full py-2.5 rounded-full bg-light-primary text-light-on-primary text-sm font-semibold transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
            >
              + Add Supplier
            </button>
          </form>

          <form
            onSubmit={addInventoryItem}
            className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-3"
          >
            <h2 className="font-headline text-lg font-semibold">
              Add Inventory Item (Kitchen or Rooms)
            </h2>
            {(() => {
              const prefix = newItem.category === 'KITCHEN' ? 'KIT' : 'RM';
              const slug = (newItem.name.trim().replace(/[^a-zA-Z0-9]+/g, '').toUpperCase().slice(0, 6) || 'ITEM');
              let num = 1;
              let suggestedSku = `${prefix}-${slug}-0${num}`;
              while (inventory.some((i) => i.sku.toLowerCase() === suggestedSku.toLowerCase())) {
                num += 1;
                suggestedSku = `${prefix}-${slug}-${num < 10 ? `0${num}` : num}`;
              }
              const isDuplicateSku =
                newItem.sku.trim().length > 0 &&
                inventory.some(
                  (i) => i.sku.trim().toLowerCase() === newItem.sku.trim().toLowerCase(),
                );
              return (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-light-on-surface-variant mb-1">
                        Item Name *
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Harpic, Basmati Rice"
                        value={newItem.name}
                        onChange={(e) => setNewItem({ ...newItem, name: e.target.value })}
                        className="w-full rounded-xl border border-light-outline-variant px-3 py-2 text-sm"
                        required
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-semibold text-light-on-surface-variant">
                          SKU Code *
                        </label>
                        <button
                          type="button"
                          onClick={() => setNewItem({ ...newItem, sku: suggestedSku })}
                          className="text-[11px] font-mono font-semibold text-light-primary hover:underline"
                        >
                          Use: {suggestedSku}
                        </button>
                      </div>
                      <input
                        type="text"
                        placeholder={`e.g. ${suggestedSku}`}
                        value={newItem.sku}
                        onChange={(e) => setNewItem({ ...newItem, sku: e.target.value.toUpperCase() })}
                        className={`w-full rounded-xl border px-3 py-2 text-sm font-mono ${
                          isDuplicateSku
                            ? 'border-red-500 bg-red-50/40 focus:outline-none'
                            : 'border-light-outline-variant'
                        }`}
                        required
                      />
                      {isDuplicateSku && (
                        <p className="mt-1 text-xs font-medium text-red-600">
                          SKU {newItem.sku.trim()} already exists.
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-light-on-surface-variant mb-1">
                        Category
                      </label>
                      <select
                        value={newItem.category}
                        onChange={(e) =>
                          setNewItem({ ...newItem, category: e.target.value as 'KITCHEN' | 'ROOMS' })
                        }
                        className="w-full rounded-xl border border-light-outline-variant bg-light-surface px-3 py-2 text-sm"
                      >
                        <option value="KITCHEN">Kitchen &amp; Restaurant</option>
                        <option value="ROOMS">Hotel Rooms</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-light-on-surface-variant mb-1">
                        Unit (Measurement)
                      </label>
                      <select
                        value={newItem.unit}
                        onChange={(e) => setNewItem({ ...newItem, unit: e.target.value })}
                        className="w-full rounded-xl border border-light-outline-variant bg-light-surface px-3 py-2 text-sm"
                      >
                        <option value="pcs">Pieces (pcs)</option>
                        <option value="pkt">Packet (pkt)</option>
                        <option value="kg">Kilogram (kg)</option>
                        <option value="L">Litre (L)</option>
                        <option value="kits">Kits (kits)</option>
                        <option value="box">Box (box)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-light-on-surface-variant mb-1">
                        Min Stock Alert (Threshold)
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="e.g. 10"
                        value={newItem.minStockThreshold}
                        onChange={(e) => setNewItem({ ...newItem, minStockThreshold: e.target.value })}
                        className="w-full rounded-xl border border-light-outline-variant px-3 py-2 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-light-on-surface-variant mb-1">
                        Unit Cost (₹ per {newItem.unit})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="e.g. 100"
                        value={newItem.unitCost}
                        onChange={(e) => setNewItem({ ...newItem, unitCost: e.target.value })}
                        className="w-full rounded-xl border border-light-outline-variant px-3 py-2 text-sm font-mono"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={!newItem.name.trim() || !newItem.sku.trim() || isDuplicateSku}
                    className="w-full py-2.5 rounded-full bg-light-primary text-light-on-primary text-sm font-semibold transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    + Add Inventory Item
                  </button>
                </>
              );
            })()}
          </form>
        </section>
          </>
        )}

        {activeTab === 'stock' && (() => {
          const PAGE_SIZE = 10;
          const q = stockSearch.trim().toLowerCase();
          const filtered = inventory.filter((item) => {
            if (isKitchenOnly && item.category !== 'KITCHEN') return false;
            if (isRoomsOnly && item.category !== 'ROOMS') return false;
            const matchesSearch =
              !q ||
              item.name.toLowerCase().includes(q) ||
              item.sku.toLowerCase().includes(q);
            const matchesStatus =
              stockStatusFilter === 'ALL' ||
              (stockStatusFilter === 'LOW' && item.isLowStock) ||
              (stockStatusFilter === 'IN_STOCK' && !item.isLowStock);
            return matchesSearch && matchesStatus;
          });
          const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
          const safePage = Math.min(stockPage, totalPages);
          const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

          return (
            <section className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-headline text-lg font-semibold">
                  All Inventory Items &amp; Current Stock ({filtered.length})
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    placeholder="Search item name or SKU..."
                    value={stockSearch}
                    onChange={(e) => {
                      setStockSearch(e.target.value);
                      setStockPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-4 py-1.5 text-xs w-56"
                  />
                  <select
                    value={stockStatusFilter}
                    onChange={(e) => {
                      setStockStatusFilter(e.target.value as 'ALL' | 'LOW' | 'IN_STOCK');
                      setStockPage(1);
                    }}
                    className="rounded-full border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="LOW">Low Stock Only</option>
                    <option value="IN_STOCK">In Stock Only</option>
                  </select>
                </div>
              </div>

              {paginated.length === 0 ? (
                <p className="text-sm text-light-tertiary py-4">
                  No inventory items match your search or filter.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-light-outline-variant text-xs uppercase text-light-tertiary">
                      <tr>
                        <th className="py-2 pr-4">Item &amp; SKU</th>
                        <th className="py-2 pr-4">Category</th>
                        <th className="py-2 pr-4">Current Stock</th>
                        <th className="py-2 pr-4">Min Threshold</th>
                        <th className="py-2 pr-4">Unit Cost</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-outline-variant">
                      {paginated.map((item) => (
                        <tr key={item.id}>
                          <td className="py-2.5 pr-4">
                            <div className="font-semibold">{item.name}</div>
                            <div className="text-xs font-mono text-light-tertiary">{item.sku}</div>
                          </td>
                          <td className="py-2.5 pr-4">
                            <span className="px-2 py-0.5 rounded-full bg-light-surface-container text-xs">
                              {item.category}
                            </span>
                          </td>
                          <td className="py-2.5 pr-4 font-mono font-semibold">
                            {item.currentStock} {item.unit}
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-light-tertiary">
                            {item.minStockThreshold} {item.unit}
                          </td>
                          <td className="py-2.5 pr-4 font-mono">
                            ₹{Number(item.unitCost).toFixed(2)}
                          </td>
                          <td className="py-2.5 pr-4">
                            <span
                              className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                                item.isLowStock
                                  ? 'bg-red-50 text-red-700 border border-red-200'
                                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              }`}
                            >
                              {item.isLowStock ? 'LOW STOCK' : 'IN STOCK'}
                            </span>
                          </td>
                          <td className="py-2.5 text-right">
                            {canManageProcurement ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setVerifyModalItem(item);
                                  setVerifiedQty(String(item.currentStock));
                                  setVerifyReason('Physical Stock Audit');
                                  setError(null);
                                }}
                                className="px-3 py-1 rounded-full border border-light-primary bg-light-primary/5 text-light-primary text-xs font-semibold hover:bg-light-primary hover:text-light-on-primary transition-colors"
                              >
                                Record Verification
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setUsageModalItem(item);
                                  setUsageQty('1');
                                  setUsageReason(
                                    item.category === 'KITCHEN' ? 'Kitchen Prep' : 'Room Cleaning',
                                  );
                                  setError(null);
                                }}
                                className="px-3 py-1 rounded-full border border-light-outline-variant bg-light-surface text-xs font-semibold hover:border-light-primary"
                              >
                                - Record Usage
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-2 border-t border-light-outline-variant text-xs">
                  <span className="text-light-tertiary">
                    Page {safePage} of {totalPages}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setStockPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 rounded-full border border-light-outline-variant disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setStockPage((p) => Math.min(totalPages, p + 1))}
                      className="px-3 py-1 rounded-full border border-light-outline-variant disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </section>
          );
        })()}

        {activeTab === 'usage' && (
          <section className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-4">
            <h2 className="font-headline text-lg font-semibold">
              Usage &amp; Stock Verification Log ({usageLogs.length})
            </h2>
            {usageLogs.length === 0 ? (
              <p className="text-sm text-light-tertiary py-4">No usage or verifications recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-light-outline-variant text-xs uppercase text-light-tertiary">
                    <tr>
                      <th className="py-2 pr-4">Date &amp; Time</th>
                      <th className="py-2 pr-4">Item &amp; SKU</th>
                      <th className="py-2 pr-4">Type &amp; Wastage / Used</th>
                      <th className="py-2 pr-4">Stock Change</th>
                      <th className="py-2 pr-4">Reason</th>
                      <th className="py-2">Recorded By</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-outline-variant text-xs">
                    {usageLogs.map((log: any) => {
                      const m = log.metadata || {};
                      const isVerify = log.action === 'INVENTORY_VERIFICATION_RECORDED';
                      const wastageVal = Number(m.wastage ?? m.quantity ?? 0);
                      return (
                        <tr key={log.id}>
                          <td className="py-2.5 pr-4 font-mono text-light-tertiary">
                            {new Date(log.createdAt).toLocaleString()}
                          </td>
                          <td className="py-2.5 pr-4">
                            <div className="font-semibold">{m.itemName || 'Item'}</div>
                            <div className="font-mono text-light-tertiary">{m.sku || ''}</div>
                          </td>
                          <td className="py-2.5 pr-4 font-mono font-semibold">
                            {isVerify ? (
                              wastageVal > 0 ? (
                                <span className="text-red-700">
                                  Wastage: -{wastageVal} {m.unit}
                                </span>
                              ) : wastageVal < 0 ? (
                                <span className="text-emerald-700">
                                  Surplus: +{Math.abs(wastageVal)} {m.unit}
                                </span>
                              ) : (
                                <span className="text-slate-600">Verified (0 diff)</span>
                              )
                            ) : (
                              <span className="text-red-700">
                                Used: -{m.quantity} {m.unit}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-light-tertiary">
                            {m.previousStock} → {m.newStock} {m.unit}
                          </td>
                          <td className="py-2.5 pr-4">{m.reason || '—'}</td>
                          <td className="py-2.5">
                            {log.actor
                              ? `${log.actor.firstName} ${log.actor.lastName}`
                              : 'Staff'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {activeTab === 'sop' && canManageProcurement && (() => {
          const sq = sopSearch.trim().toLowerCase();
          const filteredDishes = sopMenuItems.filter(
            (m) =>
              !sq ||
              m.name.toLowerCase().includes(sq) ||
              (m.category?.name || '').toLowerCase().includes(sq),
          );

          async function persistSop(
            menuItemId: string,
            dishName: string,
            ingredients: Array<{ inventoryItemId: string; quantityPerUnit: number }>,
          ) {
            if (!selectedPropertyId) return;
            await runLocked(`sop-${menuItemId}`, async () => {
              setError(null);
              try {
                await apiFetch(
                  `/properties/${selectedPropertyId}/procurement/sops/${menuItemId}`,
                  {
                    method: 'POST',
                    body: JSON.stringify({ ingredients }),
                  },
                );
                setSopMap((prev) => ({ ...prev, [menuItemId]: ingredients }));
                setToast(`Saved SOP recipe for ${dishName}. Auto-deducts on billing!`);
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Failed to save SOP');
              }
            });
          }

          return (
            <section className="rounded-2xl bg-light-surface border border-light-outline-variant p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-headline text-lg font-semibold">
                    Product Master &amp; Item-Wise SOP ({filteredDishes.length})
                  </h2>
                  <p className="text-xs text-light-on-surface-variant">
                    Map raw inventory ingredients per 1 dish. When an order is billed, stock
                    deducts automatically and logs to Usage History.
                  </p>
                </div>
                <input
                  type="search"
                  placeholder="Search dish or category..."
                  value={sopSearch}
                  onChange={(e) => setSopSearch(e.target.value)}
                  className="rounded-full border border-light-outline-variant bg-light-surface px-4 py-1.5 text-xs w-56"
                />
              </div>

              {filteredDishes.length === 0 ? (
                <p className="text-sm text-light-tertiary py-4">No menu dishes found.</p>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {filteredDishes.map((dish) => {
                    const currentSop = sopMap[dish.id] || [];
                    const draft = sopDraftIng[dish.id] || {
                      itemId: inventory[0]?.id || '',
                      qty: '0.1',
                    };
                    return (
                      <div
                        key={dish.id}
                        className="rounded-2xl bg-light-surface-container-low border border-light-outline-variant p-4 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-headline text-base font-semibold">
                              {dish.name}
                            </div>
                            <div className="text-xs text-light-tertiary">
                              {dish.category?.name || 'Menu'} · ₹{Number(dish.price).toFixed(0)}
                            </div>
                          </div>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                              currentSop.length > 0
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border border-amber-200'
                            }`}
                          >
                            {currentSop.length > 0
                              ? `SOP Ready (${currentSop.length})`
                              : 'No SOP Set'}
                          </span>
                        </div>

                        {currentSop.length > 0 && (
                          <div className="space-y-1.5">
                            {currentSop.map((ing) => {
                              const invObj = inventory.find((i) => i.id === ing.inventoryItemId);
                              return (
                                <div
                                  key={ing.inventoryItemId}
                                  className="flex items-center justify-between rounded-xl bg-light-surface border border-light-outline-variant px-3 py-1.5 text-xs"
                                >
                                  <span>
                                    <strong className="font-mono">
                                      {ing.quantityPerUnit} {invObj?.unit || ''}
                                    </strong>{' '}
                                    × {invObj?.name || 'Inventory Item'}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={isBusy(`sop-${dish.id}`)}
                                    onClick={() => {
                                      const next = currentSop.filter(
                                        (x) => x.inventoryItemId !== ing.inventoryItemId,
                                      );
                                      void persistSop(dish.id, dish.name, next);
                                    }}
                                    className="text-red-600 font-semibold hover:underline"
                                  >
                                    Remove
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <select
                            value={draft.itemId}
                            onChange={(e) =>
                              setSopDraftIng((prev) => ({
                                ...prev,
                                [dish.id]: { ...draft, itemId: e.target.value },
                              }))
                            }
                            className="flex-1 min-w-[140px] rounded-xl border border-light-outline-variant bg-light-surface px-2.5 py-1.5 text-xs"
                          >
                            {inventory.map((inv) => (
                              <option key={inv.id} value={inv.id}>
                                {inv.name} ({inv.unit})
                              </option>
                            ))}
                          </select>
                          <input
                            type="number"
                            min="0.001"
                            step="0.001"
                            placeholder="Qty"
                            value={draft.qty}
                            onChange={(e) =>
                              setSopDraftIng((prev) => ({
                                ...prev,
                                [dish.id]: { ...draft, qty: e.target.value },
                              }))
                            }
                            className="w-20 rounded-xl border border-light-outline-variant bg-light-surface px-2.5 py-1.5 text-xs font-mono"
                          />
                          <button
                            type="button"
                            disabled={
                              !draft.itemId ||
                              Number(draft.qty) <= 0 ||
                              isBusy(`sop-${dish.id}`)
                            }
                            onClick={() => {
                              const qtyNum = Number(draft.qty);
                              if (!draft.itemId || qtyNum <= 0) return;
                              const existingIdx = currentSop.findIndex(
                                (x) => x.inventoryItemId === draft.itemId,
                              );
                              const next = [...currentSop];
                              if (existingIdx >= 0) {
                                next[existingIdx] = {
                                  inventoryItemId: draft.itemId,
                                  quantityPerUnit: qtyNum,
                                };
                              } else {
                                next.push({
                                  inventoryItemId: draft.itemId,
                                  quantityPerUnit: qtyNum,
                                });
                              }
                              void persistSop(dish.id, dish.name, next);
                            }}
                            className="px-3.5 py-1.5 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold disabled:opacity-40"
                          >
                            {isBusy(`sop-${dish.id}`) ? 'Saving...' : '+ Add / Save SOP'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })()}
        {usageModalItem && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!selectedPropertyId) return;
                const qty = Number(usageQty);
                if (!Number.isFinite(qty) || qty <= 0) {
                  setError('Please enter a valid positive quantity.');
                  return;
                }
                if (qty > Number(usageModalItem.currentStock)) {
                  setError(
                    `Cannot deduct ${qty} ${usageModalItem.unit}; only ${usageModalItem.currentStock} ${usageModalItem.unit} available.`,
                  );
                  return;
                }
                if (usageReason.trim().length < 2) {
                  setError('Please enter a usage reason (at least 2 characters).');
                  return;
                }
                await runLocked('record-usage', async () => {
                  setError(null);
                  try {
                    await apiFetch(
                      `/properties/${selectedPropertyId}/procurement/inventory/${usageModalItem.id}/usage`,
                      {
                        method: 'POST',
                        body: JSON.stringify({
                          quantity: qty,
                          reason: usageReason.trim(),
                        }),
                      },
                    );
                    setToast(
                      `Deducted ${qty} ${usageModalItem.unit} of ${usageModalItem.name}.`,
                    );
                    setUsageModalItem(null);
                    await loadData(true);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Failed to record usage');
                  }
                });
              }}
              className="w-full max-w-md rounded-2xl bg-light-surface border border-light-outline-variant p-6 shadow-xl space-y-4"
            >
              <div className="flex items-start justify-between gap-2 border-b border-light-outline-variant pb-3">
                <div>
                  <h3 className="font-headline text-lg font-semibold">
                    Record Stock Usage
                  </h3>
                  <p className="text-xs text-light-on-surface-variant">
                    {usageModalItem.name} ({usageModalItem.sku}) · Available:{' '}
                    <span className="font-mono font-semibold text-light-primary">
                      {usageModalItem.currentStock} {usageModalItem.unit}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setUsageModalItem(null)}
                  className="text-xs text-light-tertiary hover:text-light-on-surface"
                >
                  ✕
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-light-on-surface-variant mb-1">
                  Quantity Used ({usageModalItem.unit}) *
                </label>
                <input
                  type="number"
                  min="0.01"
                  max={Number(usageModalItem.currentStock)}
                  step="0.01"
                  required
                  value={usageQty}
                  onChange={(e) => setUsageQty(e.target.value)}
                  className="w-full rounded-xl border border-light-outline-variant px-3 py-2 text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-light-on-surface-variant mb-1">
                  Reason *
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {(usageModalItem.category === 'KITCHEN'
                    ? ['Kitchen Prep', 'Staff Meal', 'Wastage / Spoilage']
                    : ['Room Cleaning', 'Guest Amenity Refill', 'Damaged / Replacement']
                  ).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setUsageReason(preset)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                        usageReason === preset
                          ? 'bg-light-primary text-light-on-primary border-light-primary'
                          : 'bg-light-surface-container-low border-light-outline-variant'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  required
                  minLength={2}
                  placeholder="Enter reason..."
                  value={usageReason}
                  onChange={(e) => setUsageReason(e.target.value)}
                  className="w-full rounded-xl border border-light-outline-variant px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUsageModalItem(null)}
                  className="px-4 py-2 rounded-full border border-light-outline-variant text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isBusy('record-usage') || Number(usageQty) <= 0 || usageReason.trim().length < 2}
                  className="px-5 py-2 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isBusy('record-usage') ? 'Saving...' : 'Deduct Stock'}
                </button>
              </div>
            </form>
          </div>
        )}
        {verifyModalItem && (() => {
          const sysStock = Number(verifyModalItem.currentStock);
          const physQty = Number(verifiedQty === '' ? sysStock : verifiedQty);
          const wastage = Number.isFinite(physQty) ? Number((sysStock - physQty).toFixed(2)) : 0;
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!selectedPropertyId) return;
                  if (!Number.isFinite(physQty) || physQty < 0) {
                    setError('Please enter a valid physical count (0 or more).');
                    return;
                  }
                  await runLocked('verify-stock', async () => {
                    setError(null);
                    try {
                      await apiFetch(
                        `/properties/${selectedPropertyId}/procurement/inventory/${verifyModalItem.id}/verify`,
                        {
                          method: 'POST',
                          body: JSON.stringify({
                            verifiedQty: physQty,
                            reason: verifyReason.trim() || undefined,
                          }),
                        },
                      );
                      setToast(
                        wastage > 0
                          ? `Verified ${verifyModalItem.name}: ${physQty} ${verifyModalItem.unit} (${wastage} ${verifyModalItem.unit} wastage deducted).`
                          : `Verified ${verifyModalItem.name}: ${physQty} ${verifyModalItem.unit}.`,
                      );
                      setVerifyModalItem(null);
                      await loadData(true);
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Failed to record verification');
                    }
                  });
                }}
                className="w-full max-w-md rounded-2xl bg-light-surface border border-light-outline-variant p-6 shadow-xl space-y-4"
              >
                <div className="flex items-start justify-between gap-2 border-b border-light-outline-variant pb-3">
                  <div>
                    <h3 className="font-headline text-lg font-semibold">
                      Record Stock Verification
                    </h3>
                    <p className="text-xs text-light-on-surface-variant">
                      {verifyModalItem.name} ({verifyModalItem.sku})
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setVerifyModalItem(null)}
                    className="text-xs text-light-tertiary hover:text-light-on-surface"
                  >
                    ✕
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant p-3 text-xs">
                  <div>
                    <span className="text-light-on-surface-variant block">Current System Stock</span>
                    <span className="font-mono text-base font-bold text-light-primary">
                      {sysStock} {verifyModalItem.unit}
                    </span>
                  </div>
                  <div>
                    <span className="text-light-on-surface-variant block">
                      {wastage > 0 ? 'Wastage (Deducted)' : wastage < 0 ? 'Surplus (Added)' : 'Wastage / Diff'}
                    </span>
                    <span
                      className={`font-mono text-base font-bold ${
                        wastage > 0
                          ? 'text-red-600'
                          : wastage < 0
                            ? 'text-emerald-700'
                            : 'text-slate-600'
                      }`}
                    >
                      {wastage > 0
                        ? `-${wastage} ${verifyModalItem.unit}`
                        : wastage < 0
                          ? `+${Math.abs(wastage)} ${verifyModalItem.unit}`
                          : `0 ${verifyModalItem.unit}`}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-light-on-surface-variant mb-1">
                    Validated / Physical Count Qty ({verifyModalItem.unit}) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={verifiedQty}
                    onChange={(e) => setVerifiedQty(e.target.value)}
                    className="w-full rounded-xl border border-light-outline-variant px-3 py-2 text-sm font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-light-on-surface-variant mb-1">
                    Verification / Wastage Reason
                  </label>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {['Physical Stock Audit', 'Spoilage / Wastage', 'Breakage / Damage'].map(
                      (preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setVerifyReason(preset)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                            verifyReason === preset
                              ? 'bg-light-primary text-light-on-primary border-light-primary'
                              : 'bg-light-surface-container-low border-light-outline-variant'
                          }`}
                        >
                          {preset}
                        </button>
                      ),
                    )}
                  </div>
                  <input
                    type="text"
                    placeholder="Reason..."
                    value={verifyReason}
                    onChange={(e) => setVerifyReason(e.target.value)}
                    className="w-full rounded-xl border border-light-outline-variant px-3 py-2 text-sm"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setVerifyModalItem(null)}
                    className="px-4 py-2 rounded-full border border-light-outline-variant text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isBusy('verify-stock') || verifiedQty === '' || physQty < 0}
                    className="px-5 py-2 rounded-full bg-light-primary text-light-on-primary text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {isBusy('verify-stock') ? 'Saving...' : 'Save Verification'}
                  </button>
                </div>
              </form>
            </div>
          );
        })()}
      </div>
  );
}
