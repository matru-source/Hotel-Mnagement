import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { JwtUserPayload, PERMISSION_CODES } from '@hrms/shared';
import { RoomCleaningStatus, RoomOccupancyStatus } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { RequirePropertyAccess } from '../common/decorators/property-access.decorator';
import { CreateRoomTypeDto, UpdateRoomTypeDto } from './dto/room-type.dto';
import { CreateRoomDto, UpdateRoomCleaningDto, UpdateRoomDto } from './dto/room.dto';
import { RoomsService } from './rooms.service';

@Controller('properties/:propertyId')
@RequirePropertyAccess('propertyId')
export class RoomsController {
  constructor(private readonly roomsService: RoomsService) {}

  @Get('room-types')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_VIEW)
  async listRoomTypes(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.roomsService.listRoomTypes(
      user.organizationId,
      propertyId,
      includeInactive === 'true',
    );
  }

  @Post('room-types')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_MANAGE)
  async createRoomType(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Body() dto: CreateRoomTypeDto,
  ) {
    return this.roomsService.createRoomType(user.organizationId, propertyId, user.sub, dto);
  }

  @Patch('room-types/:id')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_MANAGE)
  async updateRoomType(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoomTypeDto,
  ) {
    return this.roomsService.updateRoomType(user.organizationId, propertyId, id, user.sub, dto);
  }

  @Get('rooms')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_VIEW)
  async listRooms(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Query('occupancyStatus') occupancyStatus?: RoomOccupancyStatus,
    @Query('cleaningStatus') cleaningStatus?: RoomCleaningStatus,
    @Query('roomTypeId') roomTypeId?: string,
    @Query('floor') floor?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.roomsService.listRooms(user.organizationId, propertyId, {
      occupancyStatus,
      cleaningStatus,
      roomTypeId,
      floor,
      includeInactive: includeInactive === 'true',
    });
  }

  @Post('rooms')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_MANAGE)
  async createRoom(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Body() dto: CreateRoomDto,
  ) {
    return this.roomsService.createRoom(user.organizationId, propertyId, user.sub, dto);
  }

  @Patch('rooms/:id')
  @RequirePermissions(PERMISSION_CODES.PROPERTY_MANAGE)
  async updateRoom(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoomDto,
  ) {
    return this.roomsService.updateRoom(user.organizationId, propertyId, id, user.sub, dto);
  }

  @Patch('rooms/:id/cleaning')
  @RequirePermissions(PERMISSION_CODES.ROOM_CLEANING_MANAGE)
  async updateCleaningStatus(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoomCleaningDto,
  ) {
    return this.roomsService.updateCleaningStatus(
      user.organizationId,
      propertyId,
      id,
      user.sub,
      dto,
    );
  }

  @Get('rooms/:id/cleaning-logs')
  @RequirePermissions(PERMISSION_CODES.ROOM_CLEANING_MANAGE)
  async listCleaningLogs(
    @CurrentUser() user: JwtUserPayload,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.roomsService.listCleaningLogs(user.organizationId, propertyId, id);
  }
}
