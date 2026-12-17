import { BadRequestException, ConflictException } from '@nestjs/common';
import { PropertyType, RoomCleaningStatus, RoomOccupancyStatus } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RoomsService } from './rooms.service';

describe('RoomsService', () => {
  let service: RoomsService;
  let prismaMock: any;
  let auditMock: any;
  let realtimeMock: any;

  const orgId = 'org-1';
  const propId = 'prop-1';
  const actorId = 'user-1';

  beforeEach(() => {
    prismaMock = {
      property: { findFirst: jest.fn() },
      roomType: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      room: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      roomCleaningLog: {
        create: jest.fn(),
        findMany: jest.fn(),
      },
      $transaction: jest.fn(async (cb) => cb(prismaMock)),
    };
    auditMock = { log: jest.fn().mockResolvedValue(undefined) };
    realtimeMock = { emitToProperty: jest.fn() };

    service = new RoomsService(
      prismaMock as unknown as PrismaService,
      auditMock as unknown as AuditService,
      realtimeMock as unknown as RealtimeGateway,
    );
  });

  it('rejects room type creation on a RESTAURANT-only property', async () => {
    prismaMock.property.findFirst.mockResolvedValue({
      id: propId,
      type: PropertyType.RESTAURANT,
      isActive: true,
    });

    await expect(
      service.createRoomType(orgId, propId, actorId, {
        code: 'DLX',
        name: 'Deluxe',
        baseRate: 150,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects duplicate room type code in the same property', async () => {
    prismaMock.property.findFirst.mockResolvedValue({
      id: propId,
      type: PropertyType.HOTEL_AND_RESTAURANT,
      isActive: true,
    });
    prismaMock.roomType.findUnique.mockResolvedValue({ id: 'rt-existing' });

    await expect(
      service.createRoomType(orgId, propId, actorId, {
        code: 'dlx',
        name: 'Deluxe',
        baseRate: 150,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('prevents deactivating an occupied room', async () => {
    prismaMock.room.findFirst.mockResolvedValue({
      id: 'room-1',
      roomNumber: '101',
      occupancyStatus: RoomOccupancyStatus.OCCUPIED,
    });

    await expect(
      service.updateRoom(orgId, propId, 'room-1', actorId, { isActive: false }),
    ).rejects.toThrow(ConflictException);
  });

  it('updates cleaning status, writes RoomCleaningLog + AuditLog, and emits realtime event', async () => {
    prismaMock.room.findFirst.mockResolvedValue({
      id: 'room-1',
      roomNumber: '101',
      cleaningStatus: RoomCleaningStatus.DIRTY,
      isActive: true,
    });
    prismaMock.room.update.mockResolvedValue({
      id: 'room-1',
      roomNumber: '101',
      cleaningStatus: RoomCleaningStatus.CLEAN,
      roomType: { id: 'rt-1', code: 'DLX', name: 'Deluxe', baseRate: '150.00', maxOccupancy: 2, isActive: true },
    });
    prismaMock.roomCleaningLog.create.mockResolvedValue({ id: 'log-1' });

    const updated = await service.updateCleaningStatus(orgId, propId, 'room-1', actorId, {
      cleaningStatus: RoomCleaningStatus.CLEAN,
      notes: 'Sanitized',
    });

    expect(updated.cleaningStatus).toBe(RoomCleaningStatus.CLEAN);
    expect(prismaMock.roomCleaningLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        previousStatus: RoomCleaningStatus.DIRTY,
        newStatus: RoomCleaningStatus.CLEAN,
        updatedByUserId: actorId,
      }),
    });
    expect(auditMock.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ROOM_CLEANING_UPDATED', propertyId: propId }),
      prismaMock,
    );
    expect(realtimeMock.emitToProperty).toHaveBeenCalledWith(
      propId,
      'room:cleaning_updated',
      expect.objectContaining({ roomId: 'room-1', cleaningStatus: RoomCleaningStatus.CLEAN }),
    );
  });
});
