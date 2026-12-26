import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  ProcurementCategory,
  PurchaseOrderStatus,
} from '@prisma/client';
import { JwtUserPayload } from '@hrms/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class ProcurementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listInventory(propertyId: string, category?: string) {
    const items = await this.prisma.inventoryItem.findMany({
      where: {
        propertyId,
        isActive: true,
        ...(category && category !== 'ALL'
          ? { category: category as ProcurementCategory }
          : {}),
      },
      orderBy: { name: 'asc' },
    });
    return items.map((item) => ({
      ...item,
      isLowStock: Number(item.currentStock) <= Number(item.minStockThreshold),
    }));
  }

  async createInventoryItem(
    propertyId: string,
    dto: {
      name: string;
      sku: string;
      category: 'KITCHEN' | 'ROOMS';
      unit: string;
      currentStock?: number;
      minStockThreshold?: number;
      unitCost?: number;
    },
    user: JwtUserPayload,
  ) {
    return this.prisma.inventoryItem.create({
      data: {
        organizationId: user.organizationId,
        propertyId,
        name: dto.name,
        sku: dto.sku,
        category: dto.category as ProcurementCategory,
        unit: dto.unit || 'unit',
        currentStock: new Prisma.Decimal(dto.currentStock ?? 0),
        minStockThreshold: new Prisma.Decimal(dto.minStockThreshold ?? 5),
        unitCost: new Prisma.Decimal(dto.unitCost ?? 0),
      },
    });
  }

  async listSuppliers(propertyId: string) {
    return this.prisma.supplier.findMany({
      where: { propertyId, isActive: true },
      orderBy: { name: 'asc' },
    });
  }

  async createSupplier(
    propertyId: string,
    dto: { name: string; contactName?: string; phone?: string; email?: string; address?: string },
    user: JwtUserPayload,
  ) {
    return this.prisma.supplier.create({
      data: {
        organizationId: user.organizationId,
        propertyId,
        ...dto,
      },
    });
  }

  async listPurchaseOrders(propertyId: string, category?: string) {
    return this.prisma.purchaseOrder.findMany({
      where: {
        propertyId,
        ...(category && category !== 'ALL'
          ? { category: category as ProcurementCategory }
          : {}),
      },
      include: {
        supplier: { select: { id: true, name: true } },
        items: { include: { inventoryItem: { select: { id: true, name: true, sku: true, unit: true } } } },
        createdBy: { select: { firstName: true, lastName: true } },
        approvedBy: { select: { firstName: true, lastName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createPurchaseOrder(
    propertyId: string,
    dto: {
      supplierId: string;
      category: 'KITCHEN' | 'ROOMS';
      notes?: string;
      items: Array<{ inventoryItemId: string; quantityOrdered: number; unitCost: number }>;
    },
    user: JwtUserPayload,
  ) {
    if (!dto.items?.length) {
      throw new BadRequestException('Purchase Order must include at least one item');
    }

    let totalAmount = new Prisma.Decimal(0);
    const poItems = dto.items.map((item) => {
      const qty = new Prisma.Decimal(Math.max(0.01, item.quantityOrdered));
      const cost = new Prisma.Decimal(Math.max(0, item.unitCost));
      const total = qty.mul(cost).toDecimalPlaces(2);
      totalAmount = totalAmount.add(total);
      return {
        organizationId: user.organizationId,
        propertyId,
        inventoryItemId: item.inventoryItemId,
        quantityOrdered: qty,
        unitCost: cost,
        totalCost: total,
      };
    });

    const po = await this.prisma.$transaction(async (tx) => {
      const created = await tx.purchaseOrder.create({
        data: {
          organizationId: user.organizationId,
          propertyId,
          poNumber: `PO-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`,
          supplierId: dto.supplierId,
          category: dto.category as ProcurementCategory,
          status: PurchaseOrderStatus.PENDING_ADMIN_APPROVAL,
          totalAmount,
          notes: dto.notes,
          createdByUserId: user.sub,
        },
      });

      await tx.purchaseOrderItem.createMany({
        data: poItems.map((item) => ({
          ...item,
          purchaseOrderId: created.id,
        })),
      });

      return tx.purchaseOrder.findUniqueOrThrow({
        where: { id: created.id },
        include: { supplier: true, items: true },
      });
    });

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId,
      actorUserId: user.sub,
      action: 'PURCHASE_ORDER_CREATED',
      entityType: 'PurchaseOrder',
      entityId: po.id,
      metadata: { poNumber: po.poNumber, category: po.category },
    });

    return po;
  }

  async approvePurchaseOrder(
    propertyId: string,
    poId: string,
    approve: boolean,
    rejectedReason: string | undefined,
    user: JwtUserPayload,
  ) {
    const po = await this.prisma.purchaseOrder.findFirst({ where: { id: poId, propertyId } });
    if (!po) throw new NotFoundException('Purchase Order not found');
    if (po.status !== PurchaseOrderStatus.PENDING_ADMIN_APPROVAL) {
      throw new ConflictException('Purchase Order is not pending Super Admin approval');
    }

    const updated = await this.prisma.purchaseOrder.update({
      where: { id: po.id },
      data: {
        status: approve ? PurchaseOrderStatus.APPROVED : PurchaseOrderStatus.REJECTED,
        approvedByUserId: user.sub,
        approvedAt: new Date(),
        ...(approve ? {} : { rejectedReason: rejectedReason || 'Rejected by Super Admin' }),
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId,
      actorUserId: user.sub,
      action: approve ? 'PURCHASE_ORDER_APPROVED' : 'PURCHASE_ORDER_REJECTED',
      entityType: 'PurchaseOrder',
      entityId: po.id,
    });

    return updated;
  }

  async receiveGoods(propertyId: string, poId: string, user: JwtUserPayload) {
    const po = await this.prisma.purchaseOrder.findFirst({
      where: { id: poId, propertyId },
      include: { items: true },
    });
    if (!po) throw new NotFoundException('Purchase Order not found');
    if (po.status !== PurchaseOrderStatus.APPROVED) {
      throw new ConflictException(
        'Purchase Order must be approved by Super Admin before receiving goods',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      for (const item of po.items) {
        await tx.purchaseOrderItem.update({
          where: { id: item.id },
          data: { quantityReceived: item.quantityOrdered },
        });
        await tx.inventoryItem.update({
          where: { id: item.inventoryItemId },
          data: { currentStock: { increment: item.quantityOrdered } },
        });
        await tx.stockMovement.create({
          data: {
            organizationId: user.organizationId,
            propertyId,
            inventoryItemId: item.inventoryItemId,
            purchaseOrderId: po.id,
            quantityDelta: item.quantityOrdered,
            reason: `Goods received for ${po.poNumber}`,
            createdByUserId: user.sub,
          },
        });
      }

      return tx.purchaseOrder.update({
        where: { id: po.id },
        data: {
          status: PurchaseOrderStatus.RECEIVED,
          receivedAt: new Date(),
        },
        include: { items: true, supplier: true },
      });
    });
  }

  async recordInventoryUsage(
    propertyId: string,
    itemId: string,
    quantity: number,
    reason: string,
    user: JwtUserPayload,
  ) {
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new BadRequestException('Usage quantity must be greater than 0');
    }
    const cleanReason = (reason || '').trim();
    if (cleanReason.length < 2) {
      throw new BadRequestException('Please enter a usage reason (at least 2 characters)');
    }

    const item = await this.prisma.inventoryItem.findFirst({
      where: { id: itemId, propertyId },
    });
    if (!item) {
      throw new NotFoundException('Inventory item not found');
    }

    const perms = new Set(user.permissions || []);
    const isAdminOrProcurement =
      perms.has('PROCUREMENT_PO_MANAGE') ||
      perms.has('PROCUREMENT_OVERSIGHT') ||
      user.roles?.includes('SUPER_ADMIN') ||
      user.roles?.includes('MASTER_MANAGER');
    const canKitchen = perms.has('KITCHEN_ORDER_PREPARE') && item.category === 'KITCHEN';
    const canRooms =
      (perms.has('ROOM_CLEANING_MANAGE') || perms.has('ROOM_SUPERVISOR_VERIFY')) &&
      item.category === 'ROOMS';

    if (!isAdminOrProcurement && !canKitchen && !canRooms) {
      throw new BadRequestException(
        `You do not have permission to record usage for ${item.category} items.`,
      );
    }

    const current = Number(item.currentStock);
    if (qty > current) {
      throw new BadRequestException(
        `Cannot deduct ${qty} ${item.unit}; only ${current} ${item.unit} in stock.`,
      );
    }

    const newStock = Number((current - qty).toFixed(2));
    const updated = await this.prisma.inventoryItem.update({
      where: { id: item.id },
      data: {
        currentStock: newStock,
      },
    });

    await this.audit.log({
      organizationId: item.organizationId,
      propertyId,
      actorUserId: user.sub,
      action: 'INVENTORY_USAGE_RECORDED',
      entityType: 'InventoryItem',
      entityId: item.id,
      metadata: {
        itemName: item.name,
        sku: item.sku,
        category: item.category,
        quantity: qty,
        unit: item.unit,
        reason: cleanReason,
        previousStock: current,
        newStock,
      },
    });

    return updated;
  }

  async verifyInventoryStock(
    propertyId: string,
    itemId: string,
    verifiedQty: number,
    reason: string | undefined,
    user: JwtUserPayload,
  ) {
    const qty = Number(verifiedQty);
    if (!Number.isFinite(qty) || qty < 0) {
      throw new BadRequestException('Verified quantity must be 0 or greater');
    }

    const perms = new Set(user.permissions || []);
    const isAdminOrProcurement =
      perms.has('PROCUREMENT_PO_MANAGE') ||
      perms.has('PROCUREMENT_OVERSIGHT') ||
      user.roles?.includes('SUPER_ADMIN') ||
      user.roles?.includes('MASTER_MANAGER');
    if (!isAdminOrProcurement) {
      throw new BadRequestException('Only Procurement or Admin can record stock verification.');
    }

    const newStock = Number(qty.toFixed(2));

    const { updated, previousStock, wastage, cleanReason } = await this.prisma.$transaction(
      async (tx) => {
        const item = await tx.inventoryItem.findFirst({
          where: { id: itemId, propertyId },
        });
        if (!item) {
          throw new NotFoundException('Inventory item not found');
        }
        const prev = Number(item.currentStock);
        const diff = Number((prev - newStock).toFixed(2));
        const reasonText =
          (reason || '').trim() ||
          (diff > 0 ? 'Physical Stock Audit (Wastage)' : 'Physical Stock Audit');

        const upd = await tx.inventoryItem.update({
          where: { id: item.id },
          data: { currentStock: newStock },
        });

        if (diff !== 0) {
          await tx.stockMovement.create({
            data: {
              organizationId: item.organizationId,
              propertyId,
              inventoryItemId: item.id,
              quantityDelta: -diff,
              reason: `${diff > 0 ? 'Verification Wastage' : 'Verification Surplus'}: ${reasonText}`.slice(0, 255),
              createdByUserId: user.sub,
            },
          });
        }

        return { updated: upd, previousStock: prev, wastage: diff, cleanReason: reasonText };
      },
    );

    await this.audit.log({
      organizationId: updated.organizationId,
      propertyId,
      actorUserId: user.sub,
      action: 'INVENTORY_VERIFICATION_RECORDED',
      entityType: 'InventoryItem',
      entityId: updated.id,
      metadata: {
        itemName: updated.name,
        sku: updated.sku,
        category: updated.category,
        quantity: Math.abs(wastage),
        wastage,
        verifiedQty: newStock,
        unit: updated.unit,
        reason: cleanReason,
        previousStock,
        newStock,
      },
    });

    return updated;
  }

  async listUsageLogs(propertyId: string) {
    const logs = await this.prisma.auditLog.findMany({
      where: {
        propertyId,
        action: {
          in: ['INVENTORY_USAGE_RECORDED', 'INVENTORY_VERIFICATION_RECORDED'],
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        actor: {
          select: { id: true, firstName: true, lastName: true, username: true },
        },
      },
    });
    return logs;
  }

  async listMenuSops(propertyId: string) {
    const [menuItems, sopLogs] = await Promise.all([
      this.prisma.menuItem.findMany({
        where: { propertyId },
        include: { category: { select: { name: true } } },
        orderBy: [{ category: { sortOrder: 'asc' } }, { name: 'asc' }],
      }),
      this.prisma.auditLog.findMany({
        where: { propertyId, action: 'MENU_SOP_UPDATED' },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const sopMap: Record<
      string,
      Array<{ inventoryItemId: string; quantityPerUnit: number }>
    > = {};
    for (const log of sopLogs) {
      if (log.entityId && !sopMap[log.entityId]) {
        const meta = (log.metadata || {}) as {
          ingredients?: Array<{ inventoryItemId: string; quantityPerUnit: number }>;
        };
        sopMap[log.entityId] = Array.isArray(meta.ingredients) ? meta.ingredients : [];
      }
    }

    return { menuItems, sops: sopMap };
  }

  async saveMenuSop(
    propertyId: string,
    menuItemId: string,
    ingredients: Array<{ inventoryItemId: string; quantityPerUnit: number }>,
    user: JwtUserPayload,
  ) {
    const perms = new Set(user.permissions || []);
    const isAdminOrProcurement =
      perms.has('PROCUREMENT_PO_MANAGE') ||
      perms.has('PROCUREMENT_OVERSIGHT') ||
      user.roles?.includes('SUPER_ADMIN') ||
      user.roles?.includes('MASTER_MANAGER');
    if (!isAdminOrProcurement) {
      throw new BadRequestException('Only Procurement or Admin can configure item SOPs.');
    }

    const menuItem = await this.prisma.menuItem.findFirst({
      where: { id: menuItemId, propertyId },
    });
    if (!menuItem) throw new NotFoundException('Menu item not found');

    const cleaned = (ingredients || [])
      .map((i) => ({
        inventoryItemId: i.inventoryItemId,
        quantityPerUnit: Number(Number(i.quantityPerUnit).toFixed(3)),
      }))
      .filter((i) => i.inventoryItemId && Number.isFinite(i.quantityPerUnit) && i.quantityPerUnit > 0);

    await this.audit.log({
      organizationId: menuItem.organizationId,
      propertyId,
      actorUserId: user.sub,
      action: 'MENU_SOP_UPDATED',
      entityType: 'MenuItem',
      entityId: menuItem.id,
      metadata: {
        menuItemName: menuItem.name,
        ingredients: cleaned,
      },
    });

    return { menuItemId: menuItem.id, ingredients: cleaned };
  }

  async applyAutoSopDeductionForOrder(
    propertyId: string,
    orderId: string,
    actorUserId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const alreadyDeducted = await tx.auditLog.findFirst({
        where: {
          propertyId,
          action: 'INVENTORY_AUTO_SOP_DEDUCTED',
          entityId: orderId,
        },
        select: { id: true },
      });
      if (alreadyDeducted) return { deducted: false, reason: 'already_deducted' };

      const order = await tx.foodOrder.findFirst({
        where: { id: orderId, propertyId },
        include: { items: true },
      });
      if (!order || !order.items.length) return { deducted: false, reason: 'no_items' };

      const { sops } = await this.listMenuSops(propertyId);
      const totalDeductions = new Map<string, { qty: number; dishes: string[] }>();

      for (const item of order.items) {
        const recipe = sops[item.menuItemId];
        if (!recipe || recipe.length === 0) continue;
        for (const ing of recipe) {
          const deductQty = Number((ing.quantityPerUnit * item.quantity).toFixed(3));
          if (deductQty <= 0) continue;
          const prev = totalDeductions.get(ing.inventoryItemId);
          const dishLabel = `${item.quantity}x ${item.itemName}`;
          if (prev) {
            prev.qty = Number((prev.qty + deductQty).toFixed(3));
            if (!prev.dishes.includes(dishLabel)) prev.dishes.push(dishLabel);
          } else {
            totalDeductions.set(ing.inventoryItemId, { qty: deductQty, dishes: [dishLabel] });
          }
        }
      }

      if (totalDeductions.size === 0) return { deducted: false, reason: 'no_sop_mapped' };

      const deductedItems: Array<{ itemId: string; itemName: string; deducted: number }> = [];
      for (const [inventoryItemId, info] of totalDeductions.entries()) {
        const inv = await tx.inventoryItem.findFirst({
          where: { id: inventoryItemId, propertyId },
        });
        if (!inv) continue;

        const previousStock = Number(inv.currentStock);
        const actualDeducted = Math.min(previousStock, info.qty);
        const newStock = Math.max(0, Number((previousStock - info.qty).toFixed(2)));

        await tx.inventoryItem.update({
          where: { id: inv.id },
          data: { currentStock: newStock },
        });

        if (actualDeducted > 0 && (actorUserId || order.createdByUserId)) {
          await tx.stockMovement.create({
            data: {
              organizationId: inv.organizationId,
              propertyId,
              inventoryItemId: inv.id,
              quantityDelta: -Number(actualDeducted.toFixed(2)),
              reason: `Auto SOP: ${order.orderNumber} (${info.dishes.join(', ')})`.slice(0, 255),
              createdByUserId: (actorUserId || order.createdByUserId)!,
            },
          });
        }

        await this.audit.log(
          {
            organizationId: inv.organizationId,
            propertyId,
            actorUserId: actorUserId || null,
            action: 'INVENTORY_USAGE_RECORDED',
            entityType: 'InventoryItem',
            entityId: inv.id,
            metadata: {
              itemName: inv.name,
              sku: inv.sku,
              category: inv.category,
              quantity: Number(actualDeducted.toFixed(2)),
              unit: inv.unit,
              reason: `Auto SOP: ${order.orderNumber} (${info.dishes.join(', ')})`,
              previousStock,
              newStock,
            },
          },
          tx,
        );

        deductedItems.push({
          itemId: inv.id,
          itemName: inv.name,
          deducted: Number(actualDeducted.toFixed(2)),
        });
      }

      await this.audit.log(
        {
          organizationId: order.organizationId,
          propertyId,
          actorUserId: actorUserId || null,
          action: 'INVENTORY_AUTO_SOP_DEDUCTED',
          entityType: 'FoodOrder',
          entityId: order.id,
          metadata: {
            orderNumber: order.orderNumber,
            deductedItems,
          },
        },
        tx,
      );

      return { deducted: true, deductedItems };
    });
  }
}
