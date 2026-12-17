import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  PropertyType,
  RoomCleaningStatus,
  RoomOccupancyStatus,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { CreateRoomTypeDto, UpdateRoomTypeDto } from './dto/room-type.dto';
import { CreateRoomDto, UpdateRoomCleaningDto, UpdateRoomDto } from './dto/room.dto';

@Injectable()
export class RoomsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly realtimeGateway: RealtimeGateway,
  ) {}

  async listRoomTypes(organizationId: string, propertyId: string, includeInactive = false) {
    return this.prisma.roomType.findMany({
      where: {
        organizationId,
        propertyId,
        ...(includeInactive ? {} : { isActive: true }),
      },
      orderBy: [{ isActive: 'desc' }, { code: 'asc' }],
      include: {
        _count: { select: { rooms: true } },
      },
    });
  }

  async createRoomType(
    organizationId: string,
    propertyId: string,
    actorUserId: string,
    dto: CreateRoomTypeDto,
  ) {
    await this.assertHotelCapableProperty(organizationId, propertyId);

    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.roomType.findUnique({
      where: { propertyId_code: { propertyId, code } },
    });
    if (existing) {
      throw new ConflictException(`Room type code "${code}" already exists for this property`);
    }

    return this.prisma.$transaction(async (tx) => {
      const roomType = await tx.roomType.create({
        data: {
          organizationId,
          propertyId,
          code,
          name: dto.name.trim(),
          description: dto.description?.trim() ?? null,
          baseRate: new Prisma.Decimal(dto.baseRate).toDecimalPlaces(2),
          maxOccupancy: dto.maxOccupancy ?? 2,
        },
      });

      await this.auditService.log(
        {
          organizationId,
          propertyId,
          actorUserId,
          action: 'ROOM_TYPE_CREATED',
          entityType: 'RoomType',
          entityId: roomType.id,
          metadata: {
            code: roomType.code,
            baseRate: roomType.baseRate.toFixed(2),
            maxOccupancy: roomType.maxOccupancy,
          },
        },
        tx,
      );

      return roomType;
    });
  }

  async updateRoomType(
    organizationId: string,
    propertyId: string,
    roomTypeId: string,
    actorUserId: string,
    dto: UpdateRoomTypeDto,
  ) {
    const existing = await this.prisma.roomType.findFirst({
      where: { id: roomTypeId, organizationId, propertyId },
    });
    if (!existing) {
      throw new NotFoundException('Room type not found');
    }

    if (dto.isActive === false) {
      const occupiedCount = await this.prisma.room.count({
        where: {
          organizationId,
          propertyId,
          roomTypeId,
          occupancyStatus: RoomOccupancyStatus.OCCUPIED,
        },
      });
      if (occupiedCount > 0) {
        throw new ConflictException('Cannot deactivate room type while assigned rooms are occupied');
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.roomType.update({
        where: { id: roomTypeId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
          ...(dto.baseRate !== undefined
            ? { baseRate: new Prisma.Decimal(dto.baseRate).toDecimalPlaces(2) }
            : {}),
          ...(dto.maxOccupancy !== undefined ? { maxOccupancy: dto.maxOccupancy } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      await this.auditService.log(
        {
          organizationId,
          propertyId,
          actorUserId,
          action: 'ROOM_TYPE_UPDATED',
          entityType: 'RoomType',
          entityId: updated.id,
          metadata: {
            code: updated.code,
            updatedFields: Object.keys(dto),
          },
        },
        tx,
      );

      return updated;
    });
  }

  async listRooms(
    organizationId: string,
    propertyId: string,
    filters: {
      occupancyStatus?: RoomOccupancyStatus;
      cleaningStatus?: RoomCleaningStatus;
      roomTypeId?: string;
      floor?: string;
      includeInactive?: boolean;
    } = {},
  ) {
    return this.prisma.room.findMany({
      where: {
        organizationId,
        propertyId,
        ...(filters.includeInactive ? {} : { isActive: true }),
        ...(filters.occupancyStatus ? { occupancyStatus: filters.occupancyStatus } : {}),
        ...(filters.cleaningStatus ? { cleaningStatus: filters.cleaningStatus } : {}),
        ...(filters.roomTypeId ? { roomTypeId: filters.roomTypeId } : {}),
        ...(filters.floor ? { floor: filters.floor.trim() } : {}),
      },
      orderBy: [{ floor: 'asc' }, { roomNumber: 'asc' }],
      include: {
        roomType: {
          select: {
            id: true,
            code: true,
            name: true,
            baseRate: true,
            maxOccupancy: true,
            isActive: true,
          },
        },
      },
    });
  }

  async createRoom(
    organizationId: string,
    propertyId: string,
    actorUserId: string,
    dto: CreateRoomDto,
  ) {
    await this.assertHotelCapableProperty(organizationId, propertyId);

    const roomType = await this.prisma.roomType.findFirst({
      where: { id: dto.roomTypeId, organizationId, propertyId },
    });
    if (!roomType || !roomType.isActive) {
      throw new BadRequestException('Selected room type is inactive or does not belong to this property');
    }

    const roomNumber = dto.roomNumber.trim();
    const existing = await this.prisma.room.findUnique({
      where: { propertyId_roomNumber: { propertyId, roomNumber } },
    });
    if (existing) {
      throw new ConflictException(`Room "${roomNumber}" already exists in this property`);
    }

    const room = await this.prisma.$transaction(async (tx) => {
      const created = await tx.room.create({
        data: {
          organizationId,
          propertyId,
          roomTypeId: dto.roomTypeId,
          roomNumber,
          floor: dto.floor?.trim() ?? null,
          cleaningStatus: dto.cleaningStatus ?? RoomCleaningStatus.CLEAN,
          notes: dto.notes?.trim() ?? null,
        },
        include: {
          roomType: {
            select: {
              id: true,
              code: true,
              name: true,
              baseRate: true,
              maxOccupancy: true,
              isActive: true,
            },
          },
        },
      });

      await this.auditService.log(
        {
          organizationId,
          propertyId,
          actorUserId,
          action: 'ROOM_CREATED',
          entityType: 'Room',
          entityId: created.id,
          metadata: { roomNumber: created.roomNumber, roomTypeId: created.roomTypeId },
        },
        tx,
      );

      return created;
    });

    this.realtimeGateway.emitToProperty(propertyId, 'room:status_updated', {
      roomId: room.id,
      roomNumber: room.roomNumber,
      occupancyStatus: room.occupancyStatus,
      cleaningStatus: room.cleaningStatus,
    });

    return room;
  }

  async updateRoom(
    organizationId: string,
    propertyId: string,
    roomId: string,
    actorUserId: string,
    dto: UpdateRoomDto,
  ) {
    const existing = await this.prisma.room.findFirst({
      where: { id: roomId, organizationId, propertyId },
    });
    if (!existing) {
      throw new NotFoundException('Room not found');
    }

    if (
      existing.occupancyStatus === RoomOccupancyStatus.OCCUPIED &&
      (dto.isActive === false || dto.occupancyStatus === RoomOccupancyStatus.OUT_OF_SERVICE || dto.occupancyStatus === RoomOccupancyStatus.VACANT)
    ) {
      throw new ConflictException('Cannot modify active status or occupancy of a currently occupied room');
    }

    if (dto.roomTypeId && dto.roomTypeId !== existing.roomTypeId) {
      const roomType = await this.prisma.roomType.findFirst({
        where: { id: dto.roomTypeId, organizationId, propertyId, isActive: true },
      });
      if (!roomType) {
        throw new BadRequestException('Target room type is inactive or does not belong to this property');
      }
    }

    if (dto.roomNumber && dto.roomNumber.trim() !== existing.roomNumber) {
      const conflict = await this.prisma.room.findUnique({
        where: { propertyId_roomNumber: { propertyId, roomNumber: dto.roomNumber.trim() } },
      });
      if (conflict) {
        throw new ConflictException(`Room "${dto.roomNumber.trim()}" already exists in this property`);
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const room = await tx.room.update({
        where: { id: roomId },
        data: {
          ...(dto.roomTypeId !== undefined ? { roomTypeId: dto.roomTypeId } : {}),
          ...(dto.roomNumber !== undefined ? { roomNumber: dto.roomNumber.trim() } : {}),
          ...(dto.floor !== undefined ? { floor: dto.floor?.trim() || null } : {}),
          ...(dto.occupancyStatus !== undefined ? { occupancyStatus: dto.occupancyStatus } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
        },
        include: {
          roomType: {
            select: {
              id: true,
              code: true,
              name: true,
              baseRate: true,
              maxOccupancy: true,
              isActive: true,
            },
          },
        },
      });

      await this.auditService.log(
        {
          organizationId,
          propertyId,
          actorUserId,
          action: 'ROOM_UPDATED',
          entityType: 'Room',
          entityId: room.id,
          metadata: {
            roomNumber: room.roomNumber,
            updatedFields: Object.keys(dto),
          },
        },
        tx,
      );

      return room;
    });

    this.realtimeGateway.emitToProperty(propertyId, 'room:status_updated', {
      roomId: updated.id,
      roomNumber: updated.roomNumber,
      occupancyStatus: updated.occupancyStatus,
      cleaningStatus: updated.cleaningStatus,
    });

    return updated;
  }

  async updateCleaningStatus(
    organizationId: string,
    propertyId: string,
    roomId: string,
    actorUserId: string,
    dto: UpdateRoomCleaningDto,
  ) {
    const existing = await this.prisma.room.findFirst({
      where: { id: roomId, organizationId, propertyId },
    });
    if (!existing) {
      throw new NotFoundException('Room not found');
    }

    if (!existing.isActive) {
      throw new ConflictException('Cannot update cleaning status on an inactive room');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.room.update({
        where: { id: roomId },
        data: { cleaningStatus: dto.cleaningStatus },
        include: {
          roomType: {
            select: {
              id: true,
              code: true,
              name: true,
              baseRate: true,
              maxOccupancy: true,
              isActive: true,
            },
          },
        },
      });

      const logEntry = await tx.roomCleaningLog.create({
        data: {
          organizationId,
          propertyId,
          roomId,
          previousStatus: existing.cleaningStatus,
          newStatus: dto.cleaningStatus,
          updatedByUserId: actorUserId,
          notes: dto.notes?.trim() ?? null,
        },
      });

      await this.auditService.log(
        {
          organizationId,
          propertyId,
          actorUserId,
          action: 'ROOM_CLEANING_UPDATED',
          entityType: 'Room',
          entityId: roomId,
          metadata: {
            roomNumber: existing.roomNumber,
            previousStatus: existing.cleaningStatus,
            newStatus: dto.cleaningStatus,
            cleaningLogId: logEntry.id,
          },
        },
        tx,
      );

      return updated;
    });

    this.realtimeGateway.emitToProperty(propertyId, 'room:cleaning_updated', {
      roomId: result.id,
      roomNumber: result.roomNumber,
      cleaningStatus: result.cleaningStatus,
    });

    return result;
  }

  async listCleaningLogs(organizationId: string, propertyId: string, roomId: string) {
    const room = await this.prisma.room.findFirst({
      where: { id: roomId, organizationId, propertyId },
      select: { id: true },
    });
    if (!room) {
      throw new NotFoundException('Room not found');
    }

    return this.prisma.roomCleaningLog.findMany({
      where: { organizationId, propertyId, roomId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        updatedBy: {
          select: {
            id: true,
            username: true,
            firstName: true,
            lastName: true,
          },
        },
      },
    });
  }

  private async assertHotelCapableProperty(organizationId: string, propertyId: string) {
    const property = await this.prisma.property.findFirst({
      where: { id: propertyId, organizationId },
      select: { id: true, type: true, isActive: true },
    });
    if (!property) {
      throw new NotFoundException('Property not found');
    }
    if (!property.isActive) {
      throw new ConflictException('Property is inactive');
    }
    if (property.type === PropertyType.RESTAURANT) {
      throw new BadRequestException('Rooms cannot be configured on a RESTAURANT-only property');
    }
  }
}
