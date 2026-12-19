import { PaymentMethod } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class PublicAvailabilityQueryDto {
  @IsOptional()
  @IsUUID()
  propertyId?: string;

  @IsOptional()
  @IsUUID()
  roomTypeId?: string;

  @IsDateString()
  checkInDate!: string;

  @IsDateString()
  checkOutDate!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(24)
  adults = 2;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(12)
  children = 0;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  rooms = 1;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  meals?: string;
}

export class CreatePublicBookingDto {
  @IsOptional()
  @IsUUID()
  propertyId?: string;

  @IsUUID()
  roomTypeId!: string;

  @IsDateString()
  checkInDate!: string;

  @IsDateString()
  checkOutDate!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(24)
  adults = 1;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(12)
  children = 0;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  rooms = 1;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  firstName!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  lastName!: string;

  @IsEmail()
  @MaxLength(150)
  email!: string;

  @IsString()
  @Matches(/^[0-9]{10}$/, {
    message: 'Phone number must be exactly 10 digits (numbers only)',
  })
  phone!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  meals?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  specialRequests?: string;

  @IsString()
  @MinLength(8)
  @MaxLength(100)
  idempotencyKey!: string;
}

export class InitiateBookingPaymentDto {
  @IsEmail()
  @MaxLength(150)
  email!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  confirmationCode!: string;

  @IsEnum(PaymentMethod)
  method!: PaymentMethod;

  @IsString()
  @MinLength(8)
  @MaxLength(100)
  idempotencyKey!: string;
}

export class PublicBookingLookupDto {
  @IsString()
  @MinLength(4)
  @MaxLength(40)
  bookingReference!: string;

  @IsEmail()
  @MaxLength(150)
  email!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  confirmationCode!: string;
}

export class CancelPublicBookingDto {
  @IsEmail()
  @MaxLength(150)
  email!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  confirmationCode!: string;

  @IsString()
  @MinLength(5)
  @MaxLength(255)
  reason!: string;
}
