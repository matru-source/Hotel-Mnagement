import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { JwtUserPayload, PERMISSION_CODES } from '@hrms/shared';
import { BookingStatus } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { RequirePropertyAccess } from '../common/decorators/property-access.decorator';
import { BookingsService } from './bookings.service';
import { RequestOnlinePaymentRefundDto } from './dto/online-refund.dto';
import { OnlinePaymentRefundService } from './online-payment-refund.service';
import {
  CancelBookingDto,
  CheckAvailabilityDto,
  CheckOutBookingDto,
  CreateBookingDto,
  PostRoomNightChargeDto,
  UpdateBookingDto,
} from './dto/booking.dto';

@Controller('properties/:propertyId')
@RequirePropertyAccess('propertyId')
export class BookingsController {
  constructor(
    private readonly bookingsService: BookingsService,
    private readonly onlineRefundService: OnlinePaymentRefundService,
  ) {}

  @Get('rooms/availability')
  @RequirePermissions(PERMISSION_CODES.ROOM_BOOKING_MANAGE)
  async checkAvailability(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Query() query: CheckAvailabilityDto,
  ) {
    return this.bookingsService.checkAvailability(user.organizationId, propertyId, query);
  }

  @Get('bookings')
  @RequirePermissions(PERMISSION_CODES.ROOM_BOOKING_MANAGE)
  async listBookings(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Query('status') status?: BookingStatus,
    @Query('search') search?: string,
  ) {
    return this.bookingsService.listBookings(user.organizationId, propertyId, {
      status,
      search,
    });
  }

  @Post('bookings')
  @RequirePermissions(PERMISSION_CODES.ROOM_BOOKING_MANAGE)
  async createBooking(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Body() dto: CreateBookingDto,
  ) {
    return this.bookingsService.createBooking(user.organizationId, propertyId, user.sub, dto);
  }

  @Get('bookings/:id')
  @RequirePermissions(PERMISSION_CODES.ROOM_BOOKING_MANAGE)
  async getBooking(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.bookingsService.getBooking(user.organizationId, propertyId, id);
  }

  @Patch('bookings/:id')
  @RequirePermissions(PERMISSION_CODES.ROOM_BOOKING_MANAGE)
  async updateBooking(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBookingDto,
  ) {
    return this.bookingsService.updateBooking(
      user.organizationId,
      propertyId,
      id,
      user.sub,
      dto,
    );
  }

  @Get('bookings/:id/id-scan')
  @RequirePermissions(PERMISSION_CODES.ROOM_BOOKING_MANAGE)
  async getIdScan(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.bookingsService.getIdScan(user.organizationId, propertyId, id);
  }

  @Post('bookings/:id/id-scan')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSION_CODES.ROOM_BOOKING_MANAGE)
  async saveIdScan(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body()
    body: {
      idType: 'AADHAAR' | 'PAN';
      idNumber?: string;
      nameMatchStatus: 'MATCHED' | 'MISMATCH' | 'MANUAL_OVERRIDE';
      manualApproved?: boolean;
      ocrText?: string;
      imageDataUrl: string;
    },
  ) {
    return this.bookingsService.saveIdScan(
      user.organizationId,
      propertyId,
      id,
      user.sub,
      body,
    );
  }

  @Post('bookings/:id/check-in')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSION_CODES.ROOM_BOOKING_MANAGE)
  async checkIn(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body()
    body?: {
      idType?: string;
      idNumber?: string;
      nameMatchStatus?: string;
      manualApproved?: boolean;
    },
  ) {
    return this.bookingsService.checkIn(user.organizationId, propertyId, id, user.sub, body);
  }

  @Post('bookings/:id/post-night-charge')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSION_CODES.ROOM_BOOKING_MANAGE, PERMISSION_CODES.FOLIO_MANAGE)
  async postNightCharge(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PostRoomNightChargeDto,
  ) {
    return this.bookingsService.postRoomNightCharge(
      user.organizationId,
      propertyId,
      id,
      user.sub,
      dto,
    );
  }

  @Post('bookings/:id/check-out')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSION_CODES.ROOM_BOOKING_MANAGE)
  async checkOut(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CheckOutBookingDto,
  ) {
    return this.bookingsService.checkOut(user.organizationId, propertyId, id, user, dto);
  }

  @Post('bookings/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSION_CODES.ROOM_BOOKING_MANAGE)
  async cancelBooking(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelBookingDto,
  ) {
    return this.bookingsService.cancelBooking(
      user.organizationId,
      propertyId,
      id,
      user.sub,
      dto,
    );
  }

  @Post('bookings/:id/no-show')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSION_CODES.ROOM_BOOKING_MANAGE)
  async markNoShow(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.bookingsService.markNoShow(user.organizationId, propertyId, id, user.sub);
  }

  @Get('online-payments')
  @RequirePermissions(PERMISSION_CODES.PAYMENT_MANAGE)
  async listOnlinePayments(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    return this.onlineRefundService.listPropertyOnlinePayments(user.organizationId, propertyId);
  }

  @Post('online-payments/:attemptId/refund')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSION_CODES.PAYMENT_MANAGE)
  async refundOnlinePayment(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Body() dto: RequestOnlinePaymentRefundDto,
  ) {
    return this.onlineRefundService.requestRefund(
      user.organizationId,
      propertyId,
      attemptId,
      user.sub,
      dto,
    );
  }
}
