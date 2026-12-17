import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { RoomOccupancyStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface PublicPropertySummary {
  id: string;
  name: string;
  code: string;
  type: string;
  currency: string;
  timezone: string;
  address: string | null;
  phone: string | null;
  email: string | null;
}

export interface PublicRoomTypeSummary {
  id: string;
  code: string;
  name: string;
  description: string | null;
  baseRate: string;
  maxOccupancy: number;
  activeRoomCount: number;
  vacantRoomCount: number;
}

@Injectable()
export class PublicService {
  constructor(private readonly prisma: PrismaService) {}

  async getHotelOverview(propertyId?: string, propertyCode?: string) {
    const resolved = await this.resolvePublicProperty(propertyId, propertyCode);
    const roomTypes = await this.fetchRoomTypesForProperty(resolved.selected.id);

    return {
      organization: resolved.organization,
      properties: resolved.allProperties,
      property: resolved.selected,
      roomTypes,
    };
  }

  async listPublicRooms(params: {
    propertyId?: string;
    propertyCode?: string;
    search?: string;
    guests?: number;
  }) {
    const resolved = await this.resolvePublicProperty(params.propertyId, params.propertyCode);

    if (params.guests !== undefined && (!Number.isInteger(params.guests) || params.guests < 1)) {
      throw new BadRequestException('guests must be a positive integer');
    }

    const roomTypes = await this.fetchRoomTypesForProperty(
      resolved.selected.id,
      params.search,
      params.guests,
    );

    return {
      organization: resolved.organization,
      properties: resolved.allProperties,
      property: resolved.selected,
      roomTypes,
    };
  }

  async getPublicRoomDetail(roomTypeId: string, propertyId?: string) {
    const roomType = await this.prisma.roomType.findFirst({
      where: {
        id: roomTypeId,
        isActive: true,
        ...(propertyId ? { propertyId } : {}),
        property: {
          isActive: true,
          organization: { isActive: true },
        },
      },
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        baseRate: true,
        maxOccupancy: true,
        property: {
          select: {
            id: true,
            name: true,
            code: true,
            type: true,
            currency: true,
            timezone: true,
            address: true,
            phone: true,
            email: true,
            organization: {
              select: {
                name: true,
                slug: true,
              },
            },
          },
        },
        rooms: {
          where: { isActive: true },
          select: {
            occupancyStatus: true,
          },
        },
      },
    });

    if (!roomType) {
      throw new NotFoundException('Room type not found');
    }

    const vacantRoomCount = roomType.rooms.filter(
      (r) => r.occupancyStatus === RoomOccupancyStatus.VACANT,
    ).length;

    const { organization, ...propertySummary } = roomType.property;

    return {
      organization,
      property: propertySummary,
      roomType: {
        id: roomType.id,
        code: roomType.code,
        name: roomType.name,
        description: roomType.description,
        baseRate: roomType.baseRate.toFixed(2),
        maxOccupancy: roomType.maxOccupancy,
        activeRoomCount: roomType.rooms.length,
        vacantRoomCount,
      },
    };
  }

  private async resolvePublicProperty(propertyId?: string, propertyCode?: string) {
    const properties = await this.prisma.property.findMany({
      where: {
        isActive: true,
        organization: { isActive: true },
      },
      orderBy: [{ createdAt: 'asc' }],
      select: {
        id: true,
        name: true,
        code: true,
        type: true,
        currency: true,
        timezone: true,
        address: true,
        phone: true,
        email: true,
        organization: {
          select: {
            name: true,
            slug: true,
          },
        },
      },
    });

    if (properties.length === 0) {
      throw new NotFoundException('No active hospitality property found');
    }

    let selectedRow = properties[0];
    if (propertyId) {
      const match = properties.find((p) => p.id === propertyId);
      if (!match) {
        throw new NotFoundException('Requested property not found');
      }
      selectedRow = match;
    } else if (propertyCode?.trim()) {
      const normalized = propertyCode.trim().toUpperCase();
      const match = properties.find((p) => p.code.toUpperCase() === normalized);
      if (!match) {
        throw new NotFoundException('Requested property not found');
      }
      selectedRow = match;
    }

    const allProperties: PublicPropertySummary[] = properties.map(
      ({ organization: _org, ...rest }) => rest,
    );
    const { organization, ...selected } = selectedRow;

    return {
      organization,
      allProperties,
      selected,
    };
  }

  private async fetchRoomTypesForProperty(
    propertyId: string,
    search?: string,
    guests?: number,
  ): Promise<PublicRoomTypeSummary[]> {
    const trimmedSearch = search?.trim();

    const rows = await this.prisma.roomType.findMany({
      where: {
        propertyId,
        isActive: true,
        ...(guests ? { maxOccupancy: { gte: guests } } : {}),
        ...(trimmedSearch
          ? {
              OR: [
                { name: { contains: trimmedSearch, mode: 'insensitive' } },
                { code: { contains: trimmedSearch, mode: 'insensitive' } },
                { description: { contains: trimmedSearch, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: [{ baseRate: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        baseRate: true,
        maxOccupancy: true,
        rooms: {
          where: { isActive: true },
          select: {
            occupancyStatus: true,
          },
        },
      },
    });

    return rows.map((rt) => ({
      id: rt.id,
      code: rt.code,
      name: rt.name,
      description: rt.description,
      baseRate: rt.baseRate.toFixed(2),
      maxOccupancy: rt.maxOccupancy,
      activeRoomCount: rt.rooms.length,
      vacantRoomCount: rt.rooms.filter(
        (r) => r.occupancyStatus === RoomOccupancyStatus.VACANT,
      ).length,
    }));
  }
}
