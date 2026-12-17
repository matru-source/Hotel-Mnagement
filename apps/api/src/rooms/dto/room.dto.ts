import { RoomCleaningStatus, RoomOccupancyStatus } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class CreateRoomDto {
  @IsUUID()
  roomTypeId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  roomNumber!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  floor?: string;

  @IsOptional()
  @IsEnum(RoomCleaningStatus)
  cleaningStatus?: RoomCleaningStatus;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  notes?: string;
}

export class UpdateRoomDto {
  @IsOptional()
  @IsUUID()
  roomTypeId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  roomNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  floor?: string | null;

  @IsOptional()
  @IsIn([RoomOccupancyStatus.VACANT, RoomOccupancyStatus.OUT_OF_SERVICE], {
    message: 'Manual occupancy updates may only toggle between VACANT and OUT_OF_SERVICE',
  })
  occupancyStatus?: RoomOccupancyStatus;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  notes?: string | null;
}

export class UpdateRoomCleaningDto {
  @IsEnum(RoomCleaningStatus)
  cleaningStatus!: RoomCleaningStatus;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  notes?: string;
}
