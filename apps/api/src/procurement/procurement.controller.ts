import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { JwtUserPayload, PERMISSION_CODES } from '@hrms/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { ProcurementService } from './procurement.service';

@Controller('properties/:propertyId/procurement')
export class ProcurementController {
  constructor(private readonly procurementService: ProcurementService) {}

  @Get('inventory')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_VIEW)
  listInventory(@Param('propertyId') propertyId: string, @Query('category') category?: string) {
    return this.procurementService.listInventory(propertyId, category);
  }

  @Post('inventory')
  @RequirePermissions(PERMISSION_CODES.PROCUREMENT_PO_MANAGE)
  createInventoryItem(
    @Param('propertyId') propertyId: string,
    @Body()
    body: {
      name: string;
      sku: string;
      category: 'KITCHEN' | 'ROOMS';
      unit: string;
      currentStock?: number;
      minStockThreshold?: number;
      unitCost?: number;
    },
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.procurementService.createInventoryItem(propertyId, body, user);
  }

  @Get('suppliers')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_VIEW)
  listSuppliers(@Param('propertyId') propertyId: string) {
    return this.procurementService.listSuppliers(propertyId);
  }

  @Post('suppliers')
  @RequirePermissions(PERMISSION_CODES.PROCUREMENT_PO_MANAGE)
  createSupplier(
    @Param('propertyId') propertyId: string,
    @Body()
    body: { name: string; contactName?: string; phone?: string; email?: string; address?: string },
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.procurementService.createSupplier(propertyId, body, user);
  }

  @Get('purchase-orders')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_VIEW)
  listPurchaseOrders(@Param('propertyId') propertyId: string, @Query('category') category?: string) {
    return this.procurementService.listPurchaseOrders(propertyId, category);
  }

  @Post('purchase-orders')
  @RequirePermissions(PERMISSION_CODES.PROCUREMENT_PO_MANAGE)
  createPurchaseOrder(
    @Param('propertyId') propertyId: string,
    @Body()
    body: {
      supplierId: string;
      category: 'KITCHEN' | 'ROOMS';
      notes?: string;
      items: Array<{ inventoryItemId: string; quantityOrdered: number; unitCost: number }>;
    },
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.procurementService.createPurchaseOrder(propertyId, body, user);
  }

  @Post('purchase-orders/:poId/approve')
  @RequirePermissions(PERMISSION_CODES.PROCUREMENT_PO_APPROVE)
  approvePurchaseOrder(
    @Param('propertyId') propertyId: string,
    @Param('poId') poId: string,
    @Body() body: { approve: boolean; rejectedReason?: string },
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.procurementService.approvePurchaseOrder(
      propertyId,
      poId,
      body.approve,
      body.rejectedReason,
      user,
    );
  }

  @Post('purchase-orders/:poId/receive')
  @RequirePermissions(PERMISSION_CODES.PROCUREMENT_GOODS_RECEIVE)
  receiveGoods(
    @Param('propertyId') propertyId: string,
    @Param('poId') poId: string,
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.procurementService.receiveGoods(propertyId, poId, user);
  }
}
