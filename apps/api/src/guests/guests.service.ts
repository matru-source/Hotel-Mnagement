import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateGuestDto, UpdateGuestDto } from './dto/guest.dto';

@Injectable()
export class GuestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async listGuests(
    organizationId: string,
    params: { search?: string; page?: number; limit?: number } = {},
  ) {
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(100, Math.max(1, params.limit ?? 25));
    const skip = (page - 1) * limit;
    const search = params.search?.trim();

    const where: Prisma.GuestWhereInput = {
      organizationId,
      ...(search
        ? {
            OR: [
              { firstName: { contains: search, mode: 'insensitive' } },
              { lastName: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
              { phone: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.guest.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }, { lastName: 'asc' }],
        skip,
        take: limit,
        include: {
          _count: { select: { bookings: true } },
        },
      }),
      this.prisma.guest.count({ where }),
    ]);

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async getGuest(organizationId: string, guestId: string) {
    const guest = await this.prisma.guest.findFirst({
      where: { id: guestId, organizationId },
      include: {
        _count: { select: { bookings: true, roomFolios: true } },
      },
    });
    if (!guest) {
      throw new NotFoundException('Guest not found');
    }
    return guest;
  }

  async createGuest(organizationId: string, actorUserId: string, dto: CreateGuestDto) {
    const normalizedEmail = dto.email?.trim().toLowerCase() || null;

    if (normalizedEmail) {
      const existing = await this.prisma.guest.findFirst({
        where: {
          organizationId,
          email: { equals: normalizedEmail, mode: 'insensitive' },
        },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException('A guest profile with this email already exists');
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const guest = await tx.guest.create({
        data: {
          organizationId,
          firstName: dto.firstName.trim(),
          lastName: dto.lastName.trim(),
          email: normalizedEmail,
          phone: dto.phone?.trim() || null,
          idType: dto.idType?.trim() || null,
          idNumberLast4: dto.idNumberLast4?.trim() || null,
          nationality: dto.nationality?.trim() || null,
          address: dto.address?.trim() || null,
          notes: dto.notes?.trim() || null,
        },
      });

      // Never store sensitive guest personal information in audit log metadata
      await this.auditService.log(
        {
          organizationId,
          actorUserId,
          action: 'GUEST_CREATED',
          entityType: 'Guest',
          entityId: guest.id,
          metadata: {
            hasEmail: Boolean(guest.email),
            hasPhone: Boolean(guest.phone),
            hasIdType: Boolean(guest.idType),
          },
        },
        tx,
      );

      return guest;
    });
  }

  async updateGuest(
    organizationId: string,
    guestId: string,
    actorUserId: string,
    dto: UpdateGuestDto,
  ) {
    const existing = await this.prisma.guest.findFirst({
      where: { id: guestId, organizationId },
    });
    if (!existing) {
      throw new NotFoundException('Guest not found');
    }

    const normalizedEmail =
      dto.email === undefined ? undefined : dto.email?.trim().toLowerCase() || null;

    if (normalizedEmail && normalizedEmail !== existing.email?.toLowerCase()) {
      const conflict = await this.prisma.guest.findFirst({
        where: {
          organizationId,
          id: { not: guestId },
          email: { equals: normalizedEmail, mode: 'insensitive' },
        },
        select: { id: true },
      });
      if (conflict) {
        throw new ConflictException('A guest profile with this email already exists');
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.guest.update({
        where: { id: guestId },
        data: {
          ...(dto.firstName !== undefined ? { firstName: dto.firstName.trim() } : {}),
          ...(dto.lastName !== undefined ? { lastName: dto.lastName.trim() } : {}),
          ...(normalizedEmail !== undefined ? { email: normalizedEmail } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone?.trim() || null } : {}),
          ...(dto.idType !== undefined ? { idType: dto.idType?.trim() || null } : {}),
          ...(dto.idNumberLast4 !== undefined
            ? { idNumberLast4: dto.idNumberLast4?.trim() || null }
            : {}),
          ...(dto.nationality !== undefined
            ? { nationality: dto.nationality?.trim() || null }
            : {}),
          ...(dto.address !== undefined ? { address: dto.address?.trim() || null } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
        },
      });

      // Log only field names changed, never raw PII values
      await this.auditService.log(
        {
          organizationId,
          actorUserId,
          action: 'GUEST_UPDATED',
          entityType: 'Guest',
          entityId: guestId,
          metadata: {
            updatedFields: Object.keys(dto),
          },
        },
        tx,
      );

      return updated;
    });
  }
}
