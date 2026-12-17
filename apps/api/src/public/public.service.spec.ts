import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma, RoomOccupancyStatus } from '@prisma/client';
import { PublicService } from './public.service';

describe('PublicService', () => {
  let service: PublicService;
  let prismaMock: any;

  const sampleProperty = {
    id: '44444444-4444-4444-8444-444444444444',
    name: 'Grand Horizon Hotel & Bistro',
    code: 'GHHB-01',
    type: 'HOTEL_AND_RESTAURANT',
    currency: 'USD',
    timezone: 'UTC',
    address: null,
    phone: null,
    email: null,
    organization: {
      name: 'Grand Horizon Hospitality',
      slug: 'grand-horizon',
    },
  };

  beforeEach(() => {
    prismaMock = {
      property: {
        findMany: jest.fn(),
      },
      roomType: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
      },
    };
    service = new PublicService(prismaMock);
  });

  it('returns public hotel overview and formatted room types', async () => {
    prismaMock.property.findMany.mockResolvedValue([sampleProperty]);
    prismaMock.roomType.findMany.mockResolvedValue([
      {
        id: 'rt-1',
        code: 'DLX',
        name: 'Deluxe King',
        description: 'Spacious king suite',
        baseRate: new Prisma.Decimal('199.50'),
        maxOccupancy: 2,
        rooms: [
          { occupancyStatus: RoomOccupancyStatus.VACANT },
          { occupancyStatus: RoomOccupancyStatus.OCCUPIED },
        ],
      },
    ]);

    const result = await service.getHotelOverview();

    expect(result.organization.name).toBe('Grand Horizon Hospitality');
    expect(result.property.code).toBe('GHHB-01');
    expect(result.roomTypes).toEqual([
      {
        id: 'rt-1',
        code: 'DLX',
        name: 'Deluxe King',
        description: 'Spacious king suite',
        baseRate: '199.50',
        maxOccupancy: 2,
        activeRoomCount: 2,
        vacantRoomCount: 1,
      },
    ]);
  });

  it('throws NotFoundException when requested propertyId does not match', async () => {
    prismaMock.property.findMany.mockResolvedValue([sampleProperty]);

    await expect(
      service.getHotelOverview('99999999-9999-4999-8999-999999999999'),
    ).rejects.toThrow(NotFoundException);
  });

  it('validates guest capacity parameter on listPublicRooms', async () => {
    prismaMock.property.findMany.mockResolvedValue([sampleProperty]);

    await expect(
      service.listPublicRooms({ guests: 0 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('throws NotFoundException when roomType detail is missing or inactive', async () => {
    prismaMock.roomType.findFirst.mockResolvedValue(null);

    await expect(
      service.getPublicRoomDetail('77777777-7777-4777-8777-777777777777'),
    ).rejects.toThrow(NotFoundException);
  });
});
