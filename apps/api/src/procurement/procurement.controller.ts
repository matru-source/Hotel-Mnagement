import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { JwtUserPayload, PERMISSION_CODES } from '@hrms/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { ProcurementService } from './procurement.service';
import {
  ApprovePurchaseOrderDto,
  CreateInventoryItemDto,
  CreatePurchaseOrderDto,
  CreateSupplierDto,
} from './dto/procurement.dto';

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
    @Body() body: CreateInventoryItemDto,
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
    @Body() body: CreateSupplierDto,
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
    @Body() body: CreatePurchaseOrderDto,
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.procurementService.createPurchaseOrder(propertyId, body, user);
  }

  @Post('purchase-orders/:poId/approve')
  @RequirePermissions(PERMISSION_CODES.PROCUREMENT_PO_APPROVE)
  approvePurchaseOrder(
    @Param('propertyId') propertyId: string,
    @Param('poId') poId: string,
    @Body() body: ApprovePurchaseOrderDto,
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

  @Post('inventory/:itemId/usage')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_VIEW)
  recordUsage(
    @Param('propertyId') propertyId: string,
    @Param('itemId') itemId: string,
    @Body() body: { quantity: number; reason: string },
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.procurementService.recordInventoryUsage(
      propertyId,
      itemId,
      body.quantity,
      body.reason,
      user,
    );
  }

  @Post('inventory/:itemId/verify')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_VIEW)
  verifyStock(
    @Param('propertyId') propertyId: string,
    @Param('itemId') itemId: string,
    @Body() body: { verifiedQty: number; reason?: string },
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.procurementService.verifyInventoryStock(
      propertyId,
      itemId,
      body.verifiedQty,
      body.reason,
      user,
    );
  }

  @Get('usage-logs')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_VIEW)
  listUsageLogs(@Param('propertyId') propertyId: string) {
    return this.procurementService.listUsageLogs(propertyId);
  }

  @Get('sops')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_VIEW)
  listMenuSops(@Param('propertyId') propertyId: string) {
    return this.procurementService.listMenuSops(propertyId);
  }

  @Post('sops/:menuItemId')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_VIEW)
  saveMenuSop(
    @Param('propertyId') propertyId: string,
    @Param('menuItemId') menuItemId: string,
    @Body()
    body: { ingredients: Array<{ inventoryItemId: string; quantityPerUnit: number }> },
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.procurementService.saveMenuSop(propertyId, menuItemId, body.ingredients, user);
  }
}
