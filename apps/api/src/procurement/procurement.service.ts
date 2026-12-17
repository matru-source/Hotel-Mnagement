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
        items: { include: { inventoryItem: { select: { id: true, name: true, unit: true } } } },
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

    const po = await this.prisma.purchaseOrder.create({
      data: {
        organizationId: user.organizationId,
        propertyId,
        poNumber: `PO-${Date.now().toString().slice(-6)}`,
        supplierId: dto.supplierId,
        category: dto.category as ProcurementCategory,
        status: PurchaseOrderStatus.PENDING_ADMIN_APPROVAL,
        totalAmount,
        notes: dto.notes,
        createdByUserId: user.sub,
        items: { create: poItems },
      },
      include: { supplier: true, items: true },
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
}
