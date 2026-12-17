import { Module } from '@nestjs/common';
import { BookingExpiryService } from '../public/booking-expiry.service';
import { BookingsController } from './bookings.controller';
import { BookingsService } from './bookings.service';
import { OnlinePaymentRefundService } from './online-payment-refund.service';

@Module({
  controllers: [BookingsController],
  providers: [BookingsService, BookingExpiryService, OnlinePaymentRefundService],
  exports: [BookingsService, BookingExpiryService, OnlinePaymentRefundService],
})
export class BookingsModule {}
