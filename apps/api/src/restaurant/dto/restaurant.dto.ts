import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export class OrderItemInputDto {
  @IsString()
  menuItemId!: string;

  @IsNumber()
  @Min(1)
  quantity!: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateRoomQrOrderDto {
  @IsString()
  uniqueStayId!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrderItemInputDto)
  items!: OrderItemInputDto[];

  @IsOptional()
  @IsString()
  guestNotes?: string;

  @IsOptional()
  @IsIn(['ROOM_FOLIO', 'ONLINE'])
  paymentMode?: 'ROOM_FOLIO' | 'ONLINE';

  @IsOptional()
  @IsString()
  propertyId?: string;
}

export class CreateTableQrOrderDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrderItemInputDto)
  items!: OrderItemInputDto[];

  @IsOptional()
  @IsString()
  guestNotes?: string;

  @IsOptional()
  @IsString()
  propertyId?: string;
}

export class ReceptionConfirmOrderDto {
  @IsBoolean()
  approve!: boolean;
}

export class WaiterConfirmOrderDto {
  @IsOptional()
  @IsBoolean()
  approve?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrderItemInputDto)
  items?: OrderItemInputDto[];
}

export class WaiterDirectOrderDto {
  @IsString()
  tableId!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrderItemInputDto)
  items!: OrderItemInputDto[];

  @IsOptional()
  @IsString()
  guestNotes?: string;
}

export class UpdateKitchenStatusDto {
  @IsIn(['ACCEPTED', 'PREPARING', 'READY', 'DELIVERED'])
  status!: 'ACCEPTED' | 'PREPARING' | 'READY' | 'DELIVERED';
}

export class KitchenCounterBillDto {
  @IsIn(['CASH', 'ONLINE', 'CARD', 'UPI'])
  paymentMode!: 'CASH' | 'ONLINE' | 'CARD' | 'UPI';

  @IsOptional()
  @IsString()
  paymentReference?: string;

  @IsOptional()
  @IsIn(['AMOUNT', 'PERCENT'])
  discountType?: 'AMOUNT' | 'PERCENT';

  @IsOptional()
  @IsNumber()
  @Min(0)
  discountValue?: number;

  @IsOptional()
  @IsString()
  discountReason?: string;
}

export class FoodCancelRequestDto {
  @IsString()
  reason!: string;
}

export class UpsertMenuItemDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  categoryId!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsNumber()
  @Min(0)
  price!: number;

  @IsOptional()
  @IsBoolean()
  isVeg?: boolean;

  @IsOptional()
  @IsBoolean()
  isAvailable?: boolean;
}

export class UpdateMealPackageDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  pricePerPersonDay?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  servingWindow?: string;
}

export class GuestCancelOrderDto {
  @IsString()
  reason!: string;

  @IsOptional()
  @IsString()
  stayId?: string;

  @IsOptional()
  @IsString()
  propertyId?: string;
}
