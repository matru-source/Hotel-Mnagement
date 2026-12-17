import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PropertyType } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePropertyDto } from './dto/create-property.dto';
import { UpdateOrganizationDto } from './dto/update-organization.dto';
import { UpdatePropertyDto } from './dto/update-property.dto';

@Injectable()
export class OrganizationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async getOrganization(organizationId: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      include: {
        _count: {
          select: {
            properties: true,
            users: true,
            roles: true,
          },
        },
      },
    });
    if (!org) {
      throw new NotFoundException('Organization not found');
    }
    return org;
  }

  async updateOrganization(
    organizationId: string,
    actorUserId: string,
    dto: UpdateOrganizationDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.organization.update({
        where: { id: organizationId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      await this.auditService.log(
        {
          organizationId,
          actorUserId,
          action: 'ORGANIZATION_UPDATED',
          entityType: 'Organization',
          entityId: organizationId,
          metadata: { ...dto },
        },
        tx,
      );

      return updated;
    });
  }

  async listProperties(organizationId: string, assignedPropertyIds?: string[]) {
    return this.prisma.property.findMany({
      where: {
        organizationId,
        ...(assignedPropertyIds && assignedPropertyIds.length > 0
          ? { id: { in: assignedPropertyIds } }
          : {}),
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async createProperty(
    organizationId: string,
    actorUserId: string,
    dto: CreatePropertyDto,
  ) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.property.findUnique({
      where: {
        organizationId_code: { organizationId, code },
      },
    });
    if (existing) {
      throw new ConflictException(`Property with code "${code}" already exists`);
    }

    return this.prisma.$transaction(async (tx) => {
      const property = await tx.property.create({
        data: {
          organizationId,
          name: dto.name.trim(),
          code,
          type: dto.type ?? PropertyType.HOTEL_AND_RESTAURANT,
          timezone: dto.timezone?.trim() || 'UTC',
          currency: dto.currency?.trim().toUpperCase() || 'USD',
          address: dto.address?.trim() ?? null,
          phone: dto.phone?.trim() ?? null,
          email: dto.email?.trim().toLowerCase() ?? null,
        },
      });

      await this.auditService.log(
        {
          organizationId,
          propertyId: property.id,
          actorUserId,
          action: 'PROPERTY_CREATED',
          entityType: 'Property',
          entityId: property.id,
          metadata: { code: property.code, name: property.name, type: property.type },
        },
        tx,
      );

      return property;
    });
  }

  async updateProperty(
    organizationId: string,
    propertyId: string,
    actorUserId: string,
    dto: UpdatePropertyDto,
  ) {
    const existing = await this.prisma.property.findFirst({
      where: { id: propertyId, organizationId },
    });
    if (!existing) {
      throw new NotFoundException('Property not found');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.property.update({
        where: { id: propertyId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.type !== undefined ? { type: dto.type } : {}),
          ...(dto.timezone !== undefined ? { timezone: dto.timezone.trim() } : {}),
          ...(dto.currency !== undefined ? { currency: dto.currency.trim().toUpperCase() } : {}),
          ...(dto.address !== undefined ? { address: dto.address.trim() || null } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone.trim() || null } : {}),
          ...(dto.email !== undefined ? { email: dto.email.trim().toLowerCase() || null } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      await this.auditService.log(
        {
          organizationId,
          propertyId: updated.id,
          actorUserId,
          action: 'PROPERTY_UPDATED',
          entityType: 'Property',
          entityId: updated.id,
          metadata: { ...dto },
        },
        tx,
      );

      return updated;
    });
  }
}
