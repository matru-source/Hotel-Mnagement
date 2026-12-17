import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { Public } from '../common/decorators/public.decorator';
import {
  PublicRateLimit,
  PublicRateLimitGuard,
} from '../common/guards/public-rate-limit.guard';
import {
  CancelPublicBookingDto,
  CreatePublicBookingDto,
  InitiateBookingPaymentDto,
  PublicAvailabilityQueryDto,
  PublicBookingLookupDto,
} from './dto/public-booking.dto';
import { PublicBookingsService } from './public-bookings.service';

@Public()
@Controller('public')
export class PublicBookingsController {
  constructor(private readonly publicBookingsService: PublicBookingsService) {}

  @Get('payment-gateway/status')
  getPaymentGatewayStatus() {
    return this.publicBookingsService.getPaymentGatewayStatus();
  }

  @Get('availability')
  @UseGuards(PublicRateLimitGuard)
  @PublicRateLimit(60, 60_000)
  checkAvailability(@Query() query: PublicAvailabilityQueryDto) {
    return this.publicBookingsService.checkAvailability(query);
  }

  @Post('bookings')
  @UseGuards(PublicRateLimitGuard)
  @PublicRateLimit(15, 60_000)
  createBooking(@Body() dto: CreatePublicBookingDto, @Req() req: Request) {
    return this.publicBookingsService.createOnlineBookingGroup(dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Post('bookings/lookup')
  @HttpCode(HttpStatus.OK)
  @UseGuards(PublicRateLimitGuard)
  @PublicRateLimit(20, 60_000)
  lookupBooking(@Body() dto: PublicBookingLookupDto) {
    return this.publicBookingsService.lookupBookingGroup(dto);
  }

  @Post('bookings/:groupReference/payment-attempts')
  @UseGuards(PublicRateLimitGuard)
  @PublicRateLimit(15, 60_000)
  initiatePayment(
    @Param('groupReference') groupReference: string,
    @Body() dto: InitiateBookingPaymentDto,
  ) {
    return this.publicBookingsService.initiatePaymentAttempt(groupReference, dto);
  }

  @Post('bookings/:groupReference/mock-confirm')
  @HttpCode(HttpStatus.OK)
  mockConfirmBooking(
    @Param('groupReference') groupReference: string,
    @Body() dto: PublicBookingLookupDto,
  ) {
    return this.publicBookingsService.mockConfirmBooking(groupReference, dto);
  }

  @Post('bookings/:groupReference/cancel')
  @HttpCode(HttpStatus.OK)
  @UseGuards(PublicRateLimitGuard)
  @PublicRateLimit(10, 60_000)
  cancelBooking(
    @Param('groupReference') groupReference: string,
    @Body() dto: CancelPublicBookingDto,
  ) {
    return this.publicBookingsService.cancelBookingGroup(groupReference, dto);
  }

  @Post('payment-webhooks/:provider')
  @HttpCode(HttpStatus.OK)
  handleWebhook(
    @Param('provider') provider: string,
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Req() req: Request & { rawBody?: Buffer },
  ) {
    return this.publicBookingsService.handlePaymentWebhook(provider, headers, req.rawBody);
  }
}
