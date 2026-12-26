import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export class CheckAvailabilityDto {
  @Matches(DATE_ONLY_REGEX, { message: 'checkInDate must be YYYY-MM-DD' })
  checkInDate!: string;

  @Matches(DATE_ONLY_REGEX, { message: 'checkOutDate must be YYYY-MM-DD' })
  checkOutDate!: string;

  @IsOptional()
  @IsUUID()
  roomTypeId?: string;

  @IsOptional()
  @IsUUID()
  excludeBookingId?: string;
}

export class CreateBookingDto {
  @IsUUID()
  guestId!: string;

  @IsUUID()
  roomId!: string;

  @Matches(DATE_ONLY_REGEX, { message: 'checkInDate must be YYYY-MM-DD' })
  checkInDate!: string;

  @Matches(DATE_ONLY_REGEX, { message: 'checkOutDate must be YYYY-MM-DD' })
  checkOutDate!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  adults?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(20)
  children?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  nightlyRate?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  specialRequests?: string;
}

export class UpdateBookingDto {
  @IsOptional()
  @IsUUID()
  roomId?: string;

  @IsOptional()
  @Matches(DATE_ONLY_REGEX, { message: 'checkInDate must be YYYY-MM-DD' })
  checkInDate?: string;

  @IsOptional()
  @Matches(DATE_ONLY_REGEX, { message: 'checkOutDate must be YYYY-MM-DD' })
  checkOutDate?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  adults?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(20)
  children?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  nightlyRate?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  specialRequests?: string | null;
}

export class CancelBookingDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(255)
  reason!: string;
}

export class PostRoomNightChargeDto {
  @Matches(DATE_ONLY_REGEX, { message: 'stayDate must be YYYY-MM-DD' })
  stayDate!: string;
}

export class CheckOutBookingDto {
  @IsOptional()
  @IsBoolean()
  overrideUnpaidBalance?: boolean;

  @IsOptional()
  @IsString()
  @MinLength(5)
  @MaxLength(255)
  overrideReason?: string;
}

export class SaveIdScanDto {
  @IsIn(['AADHAAR', 'PAN'])
  idType!: 'AADHAAR' | 'PAN';

  @IsOptional()
  @IsString()
  @MaxLength(64)
  idNumber?: string;

  @IsIn(['MATCHED', 'MISMATCH', 'MANUAL_OVERRIDE'])
  nameMatchStatus!: 'MATCHED' | 'MISMATCH' | 'MANUAL_OVERRIDE';

  @IsOptional()
  @IsBoolean()
  manualApproved?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  ocrText?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(3_000_000)
  imageDataUrl!: string;
}

export class CheckInBookingDto {
  @IsOptional()
  @IsIn(['AADHAAR', 'PAN'])
  idType?: 'AADHAAR' | 'PAN';

  @IsOptional()
  @IsString()
  @MaxLength(64)
  idNumber?: string;

  @IsOptional()
  @IsIn(['MATCHED', 'MISMATCH', 'MANUAL_OVERRIDE'])
  nameMatchStatus?: 'MATCHED' | 'MISMATCH' | 'MANUAL_OVERRIDE';

  @IsOptional()
  @IsBoolean()
  manualApproved?: boolean;
}
