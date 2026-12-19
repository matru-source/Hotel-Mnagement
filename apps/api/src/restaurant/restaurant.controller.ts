import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { JwtUserPayload, PERMISSION_CODES } from '@hrms/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { Public } from '../common/decorators/public.decorator';
import { RestaurantService } from './restaurant.service';
import {
  CreateRoomQrOrderDto,
  CreateTableQrOrderDto,
  FoodCancelRequestDto,
  GuestCancelOrderDto,
  KitchenCounterBillDto,
  ReceptionConfirmOrderDto,
  UpdateKitchenStatusDto,
  UpdateMealPackageDto,
  UpsertMenuItemDto,
  WaiterConfirmOrderDto,
  WaiterDirectOrderDto,
} from './dto/restaurant.dto';

@Controller()
export class RestaurantController {
  constructor(private readonly restaurantService: RestaurantService) {}

  @Public()
  @Get('public/meals')
  getPublicMenuAndMeals(@Query('propertyId') propertyId?: string) {
    return this.restaurantService.getPublicMenuAndMeals(propertyId);
  }

  @Public()
  @Get('public/qr/room/:roomNumber')
  validateRoomQr(
    @Param('roomNumber') roomNumber: string,
    @Query('stayId') stayId?: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.restaurantService.validateRoomQr(roomNumber, stayId, propertyId);
  }

  @Public()
  @Post('public/qr/room/:roomNumber/orders')
  createRoomQrOrder(
    @Param('roomNumber') roomNumber: string,
    @Body() body: CreateRoomQrOrderDto,
  ) {
    return this.restaurantService.createRoomQrOrder(roomNumber, body);
  }

  @Public()
  @Get('public/qr/room/:roomNumber/orders')
  getRoomQrOrders(
    @Param('roomNumber') roomNumber: string,
    @Query('stayId') stayId?: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.restaurantService.getRoomQrOrders(roomNumber, stayId, propertyId);
  }

  @Public()
  @Post('public/qr/room/:roomNumber/orders/:orderId/cancel-request')
  requestRoomQrCancellation(
    @Param('roomNumber') roomNumber: string,
    @Param('orderId') orderId: string,
    @Body() body: GuestCancelOrderDto,
  ) {
    return this.restaurantService.requestRoomQrCancellation(roomNumber, orderId, body);
  }

  @Public()
  @Get('public/qr/table/:tableNumber')
  validateTableQr(
    @Param('tableNumber') tableNumber: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.restaurantService.validateTableQr(tableNumber, propertyId);
  }

  @Public()
  @Post('public/qr/table/:tableNumber/orders')
  createTableQrOrder(
    @Param('tableNumber') tableNumber: string,
    @Body() body: CreateTableQrOrderDto,
  ) {
    return this.restaurantService.createTableQrOrder(tableNumber, body);
  }

  @Public()
  @Get('public/qr/table/:tableNumber/orders')
  getTableQrOrders(
    @Param('tableNumber') tableNumber: string,
    @Query('orderIds') orderIds?: string,
    @Query('orderNumber') orderNumber?: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.restaurantService.getTableQrOrders(
      tableNumber,
      orderIds,
      propertyId,
      orderNumber,
    );
  }

  @Public()
  @Post('public/qr/table/:tableNumber/orders/:orderId/cancel-request')
  requestTableQrCancellation(
    @Param('tableNumber') tableNumber: string,
    @Param('orderId') orderId: string,
    @Body() body: GuestCancelOrderDto,
  ) {
    return this.restaurantService.requestTableQrCancellation(tableNumber, orderId, body);
  }

  @Get('properties/:propertyId/restaurant/orders')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_VIEW)
  listOrders(
    @Param('propertyId') propertyId: string,
    @Query('status') status?: string,
    @Query('source') source?: string,
    @Query('roomId') roomId?: string,
  ) {
    return this.restaurantService.listOrders(propertyId, { status, source, roomId });
  }

  @Get('properties/:propertyId/restaurant/tables')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_VIEW)
  listTables(@Param('propertyId') propertyId: string) {
    return this.restaurantService.listTables(propertyId);
  }

  @Get('properties/:propertyId/restaurant/menu')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_VIEW)
  getMenu(@Param('propertyId') propertyId: string) {
    return this.restaurantService.getPublicMenuAndMeals(propertyId, true);
  }

  @Post('properties/:propertyId/restaurant/orders/:orderId/reception-confirm')
  @RequirePermissions(PERMISSION_CODES.ROOM_QR_ORDER_APPROVE)
  receptionConfirm(
    @Param('propertyId') propertyId: string,
    @Param('orderId') orderId: string,
    @Body() body: ReceptionConfirmOrderDto,
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.restaurantService.receptionConfirmOrder(propertyId, orderId, body.approve, user);
  }

  @Post('properties/:propertyId/restaurant/orders/:orderId/waiter-confirm')
  @RequirePermissions(PERMISSION_CODES.TABLE_QR_ORDER_CONFIRM)
  waiterConfirm(
    @Param('propertyId') propertyId: string,
    @Param('orderId') orderId: string,
    @Body() body: WaiterConfirmOrderDto,
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.restaurantService.waiterConfirmOrder(
      propertyId,
      orderId,
      user,
      body?.items,
      body?.approve,
    );
  }

  @Post('properties/:propertyId/restaurant/orders/:orderId/mark-served')
  @RequirePermissions(PERMISSION_CODES.WAITER_ORDER_CREATE)
  waiterMarkServed(
    @Param('propertyId') propertyId: string,
    @Param('orderId') orderId: string,
  ) {
    return this.restaurantService.updateKitchenStatus(propertyId, orderId, 'DELIVERED');
  }

  @Post('properties/:propertyId/restaurant/orders/waiter-direct')
  @RequirePermissions(PERMISSION_CODES.WAITER_ORDER_CREATE)
  waiterDirectOrder(
    @Param('propertyId') propertyId: string,
    @Body() body: WaiterDirectOrderDto,
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.restaurantService.createWaiterDirectOrder(propertyId, body, user);
  }

  @Patch('properties/:propertyId/restaurant/orders/:orderId/kitchen-status')
  @RequirePermissions(PERMISSION_CODES.KITCHEN_ORDER_PREPARE)
  updateKitchenStatus(
    @Param('propertyId') propertyId: string,
    @Param('orderId') orderId: string,
    @Body() body: UpdateKitchenStatusDto,
  ) {
    return this.restaurantService.updateKitchenStatus(propertyId, orderId, body.status);
  }

  @Post('properties/:propertyId/restaurant/orders/:orderId/kitchen-bill')
  @RequirePermissions(PERMISSION_CODES.KITCHEN_BILLING_MANAGE)
  recordKitchenPayment(
    @Param('propertyId') propertyId: string,
    @Param('orderId') orderId: string,
    @Body() body: KitchenCounterBillDto,
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.restaurantService.recordKitchenCounterPayment(propertyId, orderId, body, user);
  }

  @Post('properties/:propertyId/restaurant/orders/:orderId/cancel-request')
  @RequirePermissions(PERMISSION_CODES.FOOD_ORDER_CANCEL_REQUEST)
  requestCancellation(
    @Param('propertyId') propertyId: string,
    @Param('orderId') orderId: string,
    @Body() body: FoodCancelRequestDto,
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.restaurantService.requestFoodCancellation(propertyId, orderId, body.reason, user);
  }

  @Post('properties/:propertyId/restaurant/menu/items')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_MANAGE)
  upsertMenuItem(
    @Param('propertyId') propertyId: string,
    @Body() body: UpsertMenuItemDto,
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.restaurantService.upsertMenuItem(propertyId, user, body);
  }

  @Delete('properties/:propertyId/restaurant/menu/items/:itemId')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_MANAGE)
  deleteMenuItem(
    @Param('propertyId') propertyId: string,
    @Param('itemId') itemId: string,
  ) {
    return this.restaurantService.deleteMenuItem(propertyId, itemId);
  }

  @Patch('properties/:propertyId/restaurant/meals/:mealId')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_MANAGE)
  updateMealPackage(
    @Param('propertyId') propertyId: string,
    @Param('mealId') mealId: string,
    @Body() body: UpdateMealPackageDto,
  ) {
    return this.restaurantService.updateMealPackage(propertyId, mealId, body);
  }
}
