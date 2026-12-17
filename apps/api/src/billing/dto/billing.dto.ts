import { FolioChargeSource, PaymentMethod } from '@prisma/client';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class PostFolioChargeDto {
  @IsIn([FolioChargeSource.MANUAL_CHARGE, FolioChargeSource.ADJUSTMENT], {
    message: 'chargeType must be MANUAL_CHARGE or ADJUSTMENT',
  })
  chargeType!: 'MANUAL_CHARGE' | 'ADJUSTMENT';

  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(255)
  description!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  quantity?: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  unitAmount!: number;

  @IsOptional()
  @IsString()
  @MinLength(5)
  @MaxLength(255)
  reason?: string;
}

export class VoidReasonDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(5)
  @MaxLength(255)
  reason!: string;
}

export class RecordPaymentDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount!: number;

  @IsEnum(PaymentMethod)
  method!: PaymentMethod;

  @IsString()
  @IsNotEmpty()
  @MinLength(8)
  @MaxLength(100)
  idempotencyKey!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  referenceNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  notes?: string;
}

export class CreateRefundDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount!: number;

  @IsEnum(PaymentMethod)
  method!: PaymentMethod;

  @IsString()
  @IsNotEmpty()
  @MinLength(8)
  @MaxLength(100)
  idempotencyKey!: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(5)
  @MaxLength(255)
  reason!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  referenceNumber?: string;
}
