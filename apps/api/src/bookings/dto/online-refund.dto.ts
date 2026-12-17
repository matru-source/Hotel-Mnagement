import { IsNumber, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

export class RequestOnlinePaymentRefundDto {
  @IsString()
  @MinLength(8)
  @MaxLength(100)
  idempotencyKey!: string;

  @IsString()
  @MinLength(5)
  @MaxLength(255)
  reason!: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount?: number;
}
