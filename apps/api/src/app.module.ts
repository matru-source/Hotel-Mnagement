import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { BillingModule } from './billing/billing.module';
import { BookingsModule } from './bookings/bookings.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { PropertyAccessGuard } from './common/guards/property-access.guard';
import configuration from './config/configuration';
import { envValidationSchema } from './config/env.validation';
import { GuestsModule } from './guests/guests.module';
import { HealthModule } from './health/health.module';
import { OrganizationModule } from './organization/organization.module';
import { PaymentGatewayModule } from './payment-gateway/payment-gateway.module';
import { PrintingModule } from './printing/printing.module';
import { PrismaModule } from './prisma/prisma.module';
import { PublicModule } from './public/public.module';
import { RealtimeModule } from './realtime/realtime.module';
import { RedisModule } from './redis/redis.module';
import { RoomsModule } from './rooms/rooms.module';
import { UsersModule } from './users/users.module';
import { RestaurantModule } from './restaurant/restaurant.module';
import { ProcurementModule } from './procurement/procurement.module';
import { AdminSuiteModule } from './admin-suite/admin-suite.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validationSchema: envValidationSchema,
      envFilePath: ['../../.env', '.env'],
    }),
    PrismaModule,
    RedisModule,
    PaymentGatewayModule,
    AuditModule,
    RealtimeModule,
    HealthModule,
    AuthModule,
    OrganizationModule,
    UsersModule,
    RoomsModule,
    GuestsModule,
    BookingsModule,
    BillingModule,
    PrintingModule,
    PublicModule,
    RestaurantModule,
    ProcurementModule,
    AdminSuiteModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PermissionsGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PropertyAccessGuard,
    },
  ],
})
export class AppModule {}
