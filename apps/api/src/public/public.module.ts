import { Module } from '@nestjs/common';
import { BookingsModule } from '../bookings/bookings.module';
import { PublicRateLimitGuard } from '../common/guards/public-rate-limit.guard';
import { PublicBookingsController } from './public-bookings.controller';
import { PublicBookingsService } from './public-bookings.service';
import { PublicController } from './public.controller';
import { PublicService } from './public.service';

@Module({
  imports: [BookingsModule],
  controllers: [PublicController, PublicBookingsController],
  providers: [PublicService, PublicBookingsService, PublicRateLimitGuard],
})
export class PublicModule {}
