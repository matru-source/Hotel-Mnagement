import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { JwtUserPayload, PERMISSION_CODES } from '@hrms/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { Public } from '../common/decorators/public.decorator';
import { RestaurantService } from './restaurant.service';

@Controller()
export class RestaurantController {
  constructor(private readonly restaurantService: RestaurantService) {}

  // ---------------- PUBLIC QR & MENU ENDPOINTS ----------------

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
    @Body()
    body: {
      uniqueStayId: string;
      items: Array<{ menuItemId: string; quantity: number; notes?: string }>;
      guestNotes?: string;
      paymentMode?: 'ROOM_FOLIO' | 'ONLINE';
      propertyId?: string;
    },
  ) {
    return this.restaurantService.createRoomQrOrder(roomNumber, body);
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
    @Body()
    body: {
      items: Array<{ menuItemId: string; quantity: number; notes?: string }>;
      guestNotes?: string;
      propertyId?: string;
    },
  ) {
    return this.restaurantService.createTableQrOrder(tableNumber, body);
  }

  // ---------------- STAFF RESTAURANT & KITCHEN ENDPOINTS ----------------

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
    return this.restaurantService.getPublicMenuAndMeals(propertyId);
  }

  @Post('properties/:propertyId/restaurant/orders/:orderId/reception-confirm')
  @RequirePermissions(PERMISSION_CODES.ROOM_QR_ORDER_APPROVE)
  receptionConfirm(
    @Param('propertyId') propertyId: string,
    @Param('orderId') orderId: string,
    @Body() body: { approve: boolean },
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.restaurantService.receptionConfirmOrder(propertyId, orderId, body.approve, user);
  }

  @Post('properties/:propertyId/restaurant/orders/:orderId/waiter-confirm')
  @RequirePermissions(PERMISSION_CODES.TABLE_QR_ORDER_CONFIRM)
  waiterConfirm(
    @Param('propertyId') propertyId: string,
    @Param('orderId') orderId: string,
    @Body() body: { items?: Array<{ menuItemId: string; quantity: number }> },
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.restaurantService.waiterConfirmOrder(propertyId, orderId, user, body?.items);
  }

  @Post('properties/:propertyId/restaurant/orders/waiter-direct')
  @RequirePermissions(PERMISSION_CODES.WAITER_ORDER_CREATE)
  waiterDirectOrder(
    @Param('propertyId') propertyId: string,
    @Body()
    body: {
      tableId: string;
      items: Array<{ menuItemId: string; quantity: number; notes?: string }>;
      guestNotes?: string;
    },
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.restaurantService.createWaiterDirectOrder(propertyId, body, user);
  }

  @Patch('properties/:propertyId/restaurant/orders/:orderId/kitchen-status')
  @RequirePermissions(PERMISSION_CODES.KITCHEN_ORDER_PREPARE)
  updateKitchenStatus(
    @Param('propertyId') propertyId: string,
    @Param('orderId') orderId: string,
    @Body() body: { status: 'ACCEPTED' | 'PREPARING' | 'READY' | 'DELIVERED' },
  ) {
    return this.restaurantService.updateKitchenStatus(propertyId, orderId, body.status);
  }

  @Post('properties/:propertyId/restaurant/orders/:orderId/kitchen-bill')
  @RequirePermissions(PERMISSION_CODES.KITCHEN_BILLING_MANAGE)
  recordKitchenPayment(
    @Param('propertyId') propertyId: string,
    @Param('orderId') orderId: string,
    @Body() body: { paymentMode: 'CASH' | 'ONLINE' | 'CARD' | 'UPI'; paymentReference?: string },
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.restaurantService.recordKitchenCounterPayment(propertyId, orderId, body, user);
  }

  @Post('properties/:propertyId/restaurant/orders/:orderId/cancel-request')
  @RequirePermissions(PERMISSION_CODES.FOOD_ORDER_CANCEL_REQUEST)
  requestCancellation(
    @Param('propertyId') propertyId: string,
    @Param('orderId') orderId: string,
    @Body() body: { reason: string },
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.restaurantService.requestFoodCancellation(propertyId, orderId, body.reason, user);
  }

  @Post('properties/:propertyId/restaurant/menu/items')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_MANAGE)
  upsertMenuItem(
    @Param('propertyId') propertyId: string,
    @Body()
    body: {
      id?: string;
      categoryId: string;
      name: string;
      description?: string;
      price: number;
      isVeg?: boolean;
      isAvailable?: boolean;
    },
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.restaurantService.upsertMenuItem(propertyId, user, body);
  }

  @Patch('properties/:propertyId/restaurant/meals/:mealId')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_MANAGE)
  updateMealPackage(
    @Param('propertyId') propertyId: string,
    @Param('mealId') mealId: string,
    @Body() body: { pricePerPersonDay?: number; isActive?: boolean; servingWindow?: string },
  ) {
    return this.restaurantService.updateMealPackage(propertyId, mealId, body);
  }
}
