import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { JwtUserPayload, PERMISSION_CODES } from '@hrms/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { AdminSuiteService } from './admin-suite.service';
import {
  ExtendStayDto,
  ReasonDto,
  ReviewApprovalDto,
  SupervisorVerifyRoomDto,
  UpdatePropertySettingsDto,
} from './dto/admin-suite.dto';

@Controller('properties/:propertyId')
export class AdminSuiteController {
  constructor(private readonly adminSuite: AdminSuiteService) {}

  @Get('settings')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_VIEW)
  getSettings(@Param('propertyId') propertyId: string, @CurrentUser() user: JwtUserPayload) {
    return this.adminSuite.getSettings(propertyId, user.organizationId);
  }

  @Patch('settings')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_MANAGE)
  updateSettings(
    @Param('propertyId') propertyId: string,
    @Body() body: UpdatePropertySettingsDto,
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.adminSuite.updateSettings(propertyId, user, body);
  }

  @Get('admin/approvals')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_VIEW)
  getApprovals(@Param('propertyId') propertyId: string) {
    return this.adminSuite.getApprovalsQueue(propertyId);
  }

  @Post('admin/approvals/food-cancellation/:requestId')
  @RequirePermissions(PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE)
  reviewFoodCancellation(
    @Param('propertyId') propertyId: string,
    @Param('requestId') requestId: string,
    @Body() body: ReviewApprovalDto,
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.adminSuite.reviewFoodCancellation(
      propertyId,
      requestId,
      body.approve,
      body.reviewNote,
      user,
    );
  }

  @Post('bookings/:bookingId/cancel-request')
  @RequirePermissions(PERMISSION_CODES.ROOM_BOOKING_CANCEL_REQUEST)
  requestRoomCancellation(
    @Param('propertyId') propertyId: string,
    @Param('bookingId') bookingId: string,
    @Body() body: ReasonDto,
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.adminSuite.requestRoomCancellation(propertyId, bookingId, body.reason, user);
  }

  @Post('admin/approvals/room-cancellation/:requestId')
  @RequirePermissions(PERMISSION_CODES.ROOM_BOOKING_CANCEL_APPROVE)
  reviewRoomCancellation(
    @Param('propertyId') propertyId: string,
    @Param('requestId') requestId: string,
    @Body() body: ReviewApprovalDto,
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.adminSuite.reviewRoomCancellation(
      propertyId,
      requestId,
      body.approve,
      body.reviewNote,
      user,
    );
  }

  @Post('supervisor/rooms/:roomId/verify')
  @RequirePermissions(PERMISSION_CODES.ROOM_SUPERVISOR_VERIFY)
  verifyRoom(
    @Param('propertyId') propertyId: string,
    @Param('roomId') roomId: string,
    @Body() body: SupervisorVerifyRoomDto,
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.adminSuite.supervisorVerifyRoom(propertyId, roomId, body, user);
  }

  @Post('bookings/:bookingId/extend')
  @RequirePermissions(PERMISSION_CODES.ROOM_BOOKING_MANAGE)
  extendStay(
    @Param('propertyId') propertyId: string,
    @Param('bookingId') bookingId: string,
    @Body() body: ExtendStayDto,
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.adminSuite.extendStay(propertyId, bookingId, body.extraNights, user);
  }

  @Post('bookings/:bookingId/apply-late-checkout')
  @RequirePermissions(PERMISSION_CODES.ROOM_BOOKING_MANAGE)
  applyLateCheckout(
    @Param('propertyId') propertyId: string,
    @Param('bookingId') bookingId: string,
    @CurrentUser() user: JwtUserPayload,
  ) {
    return this.adminSuite.applyLateCheckoutCharge(propertyId, bookingId, user);
  }

  @Get('admin/reports/revenue')
  @RequirePermissions(PERMISSION_CODES.REPORTS_VIEW)
  getRevenueReport(@Param('propertyId') propertyId: string) {
    return this.adminSuite.getRevenueReport(propertyId);
  }

  @Get('admin/reports/occupancy')
  @RequirePermissions(PERMISSION_CODES.REPORTS_VIEW)
  getOccupancyReport(@Param('propertyId') propertyId: string) {
    return this.adminSuite.getOccupancyReport(propertyId);
  }

  @Get('admin/reports/kitchen-procurement')
  @RequirePermissions(PERMISSION_CODES.REPORTS_VIEW)
  getKitchenProcurementReport(@Param('propertyId') propertyId: string) {
    return this.adminSuite.getKitchenProcurementReport(propertyId);
  }
}
