import { IsBoolean, IsNumber, IsObject, IsOptional, IsString, Max, Min } from 'class-validator';

export class UpdatePropertySettingsDto {
  @IsOptional()
  @IsString()
  brandName?: string;

  @IsOptional()
  @IsString()
  brandTagline?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  roomGstPercent?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  foodGstPercent?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  serviceChargePercent?: number;

  @IsOptional()
  @IsString()
  checkoutTime?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  gracePeriodMinutes?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  lateCheckoutCharge?: number;

  @IsOptional()
  @IsBoolean()
  lateCheckoutUseRoomRate?: boolean;
}

export class ReviewApprovalDto {
  @IsBoolean()
  approve!: boolean;

  @IsOptional()
  @IsString()
  reviewNote?: string;
}

export class ReasonDto {
  @IsString()
  reason!: string;
}

export class SupervisorVerifyRoomDto {
  @IsObject()
  checklist!: Record<string, boolean>;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class ExtendStayDto {
  @IsNumber()
  @Min(1)
  @Max(30)
  extraNights!: number;
}
