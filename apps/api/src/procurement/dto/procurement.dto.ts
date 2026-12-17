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

export class CreateInventoryItemDto {
  @IsString()
  name!: string;

  @IsString()
  sku!: string;

  @IsIn(['KITCHEN', 'ROOMS'])
  category!: 'KITCHEN' | 'ROOMS';

  @IsString()
  unit!: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  currentStock?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  minStockThreshold?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  unitCost?: number;
}

export class CreateSupplierDto {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  contactName?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  address?: string;
}

export class PurchaseOrderItemInputDto {
  @IsString()
  inventoryItemId!: string;

  @IsNumber()
  @Min(0.01)
  quantityOrdered!: number;

  @IsNumber()
  @Min(0)
  unitCost!: number;
}

export class CreatePurchaseOrderDto {
  @IsString()
  supplierId!: string;

  @IsIn(['KITCHEN', 'ROOMS'])
  category!: 'KITCHEN' | 'ROOMS';

  @IsOptional()
  @IsString()
  notes?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderItemInputDto)
  items!: PurchaseOrderItemInputDto[];
}

export class ApprovePurchaseOrderDto {
  @IsBoolean()
  approve!: boolean;

  @IsOptional()
  @IsString()
  rejectedReason?: string;
}
