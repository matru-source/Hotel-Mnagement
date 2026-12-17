import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  NON_CANCELLATION_APPROVER_SYSTEM_ROLES,
  PERMISSION_CODES,
  SYSTEM_ROLE_CODES,
} from '@hrms/shared';
import * as bcrypt from 'bcryptjs';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateRoleDto, UpdateRolePermissionsDto } from './dto/role.dto';
import { CreateUserDto, UserRoleAssignmentDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async listUsers(organizationId: string, params: { search?: string; roleCode?: string }) {
    const search = params.search?.trim();

    const users = await this.prisma.user.findMany({
      where: {
        organizationId,
        ...(search
          ? {
              OR: [
                { email: { contains: search, mode: 'insensitive' } },
                { username: { contains: search, mode: 'insensitive' } },
                { firstName: { contains: search, mode: 'insensitive' } },
                { lastName: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
        ...(params.roleCode
          ? {
              userPropertyRoles: {
                some: { role: { code: params.roleCode } },
              },
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        organizationId: true,
        email: true,
        username: true,
        firstName: true,
        lastName: true,
        phone: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
        userPropertyRoles: {
          include: {
            property: { select: { id: true, name: true, code: true } },
            role: { select: { id: true, code: true, name: true } },
          },
        },
      },
    });

    return users.map((u) => this.serializeUser(u));
  }

  async getUser(organizationId: string, userId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, organizationId },
      select: {
        id: true,
        organizationId: true,
        email: true,
        username: true,
        firstName: true,
        lastName: true,
        phone: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
        userPropertyRoles: {
          include: {
            property: { select: { id: true, name: true, code: true } },
            role: { select: { id: true, code: true, name: true } },
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return this.serializeUser(user);
  }

  async createUser(organizationId: string, actorUserId: string, dto: CreateUserDto) {
    const email = dto.email.trim().toLowerCase();
    const username = dto.username.trim().toLowerCase();

    const existing = await this.prisma.user.findFirst({
      where: {
        organizationId,
        OR: [{ email }, { username }],
      },
    });
    if (existing) {
      throw new ConflictException('A user with this email or username already exists');
    }

    const validatedAssignments = await this.validateAssignments(organizationId, dto.assignments);
    const passwordHash = await bcrypt.hash(dto.password, 12);

    const createdId = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          organizationId,
          email,
          username,
          passwordHash,
          firstName: dto.firstName.trim(),
          lastName: dto.lastName.trim(),
          phone: dto.phone?.trim() ?? null,
          isActive: true,
        },
      });

      await tx.userPropertyRole.createMany({
        data: validatedAssignments.map((a) => ({
          userId: user.id,
          roleId: a.roleId,
          propertyId: a.propertyId ?? null,
        })),
      });

      await this.auditService.log(
        {
          organizationId,
          actorUserId,
          action: 'USER_CREATED',
          entityType: 'User',
          entityId: user.id,
          metadata: {
            email,
            username,
            assignments: validatedAssignments,
          },
        },
        tx,
      );

      return user.id;
    });

    return this.getUser(organizationId, createdId);
  }

  async updateUser(
    organizationId: string,
    userId: string,
    actorUserId: string,
    dto: UpdateUserDto,
  ) {
    const existing = await this.prisma.user.findFirst({
      where: { id: userId, organizationId },
    });
    if (!existing) {
      throw new NotFoundException('User not found');
    }

    if (userId === actorUserId && dto.isActive === false) {
      throw new BadRequestException('You cannot deactivate your own active account');
    }

    const validatedAssignments = dto.assignments
      ? await this.validateAssignments(organizationId, dto.assignments)
      : null;

    const nextPasswordHash = dto.password ? await bcrypt.hash(dto.password, 12) : undefined;

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          ...(dto.firstName !== undefined ? { firstName: dto.firstName.trim() } : {}),
          ...(dto.lastName !== undefined ? { lastName: dto.lastName.trim() } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone?.trim() || null } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(nextPasswordHash ? { passwordHash: nextPasswordHash } : {}),
        },
      });

      if (validatedAssignments) {
        await tx.userPropertyRole.deleteMany({ where: { userId } });
        await tx.userPropertyRole.createMany({
          data: validatedAssignments.map((a) => ({
            userId,
            roleId: a.roleId,
            propertyId: a.propertyId ?? null,
          })),
        });
      }

      if (dto.isActive === false) {
        await tx.refreshToken.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await this.auditService.log(
        {
          organizationId,
          actorUserId,
          action: 'USER_UPDATED',
          entityType: 'User',
          entityId: userId,
          metadata: {
            updatedFields: Object.keys(dto).filter((k) => k !== 'password'),
            passwordReset: Boolean(dto.password),
          },
        },
        tx,
      );
    });

    return this.getUser(organizationId, userId);
  }

  async deactivateUser(organizationId: string, userId: string, actorUserId: string) {
    return this.updateUser(organizationId, userId, actorUserId, { isActive: false });
  }

  async listRoles(organizationId: string) {
    const roles = await this.prisma.role.findMany({
      where: { organizationId },
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
      include: {
        rolePermissions: {
          include: { permission: true },
        },
        _count: {
          select: { userPropertyRoles: true },
        },
      },
    });

    return roles.map((role) => ({
      id: role.id,
      code: role.code,
      name: role.name,
      description: role.description,
      isSystem: role.isSystem,
      assignedUsersCount: role._count.userPropertyRoles,
      permissions: role.rolePermissions.map((rp) => ({
        id: rp.permission.id,
        code: rp.permission.code,
        module: rp.permission.module,
        description: rp.permission.description,
      })),
    }));
  }

  async listPermissions() {
    return this.prisma.permission.findMany({
      orderBy: [{ module: 'asc' }, { code: 'asc' }],
    });
  }

  async createRole(organizationId: string, actorUserId: string, dto: CreateRoleDto) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.role.findUnique({
      where: { organizationId_code: { organizationId, code } },
    });
    if (existing) {
      throw new ConflictException(`Role with code "${code}" already exists`);
    }

    this.assertCancellationApprovalPolicy(code, dto.permissionCodes);
    const permissions = await this.resolvePermissionsOrThrow(dto.permissionCodes);

    const createdId = await this.prisma.$transaction(async (tx) => {
      const role = await tx.role.create({
        data: {
          organizationId,
          code,
          name: dto.name.trim(),
          description: dto.description?.trim() ?? null,
          isSystem: false,
        },
      });

      if (permissions.length > 0) {
        await tx.rolePermission.createMany({
          data: permissions.map((p) => ({
            roleId: role.id,
            permissionId: p.id,
          })),
        });
      }

      await this.auditService.log(
        {
          organizationId,
          actorUserId,
          action: 'ROLE_CREATED',
          entityType: 'Role',
          entityId: role.id,
          metadata: { code, permissionCodes: dto.permissionCodes },
        },
        tx,
      );

      return role.id;
    });

    const roles = await this.listRoles(organizationId);
    return roles.find((r) => r.id === createdId);
  }

  async updateRolePermissions(
    organizationId: string,
    roleId: string,
    actorUserId: string,
    dto: UpdateRolePermissionsDto,
  ) {
    const role = await this.prisma.role.findFirst({
      where: { id: roleId, organizationId },
    });
    if (!role) {
      throw new NotFoundException('Role not found');
    }

    this.assertCancellationApprovalPolicy(role.code, dto.permissionCodes);
    const permissions = await this.resolvePermissionsOrThrow(dto.permissionCodes);

    await this.prisma.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({ where: { roleId } });
      if (permissions.length > 0) {
        await tx.rolePermission.createMany({
          data: permissions.map((p) => ({
            roleId,
            permissionId: p.id,
          })),
        });
      }

      await this.auditService.log(
        {
          organizationId,
          actorUserId,
          action: 'ROLE_PERMISSIONS_UPDATED',
          entityType: 'Role',
          entityId: roleId,
          metadata: { roleCode: role.code, permissionCodes: dto.permissionCodes },
        },
        tx,
      );
    });

    const roles = await this.listRoles(organizationId);
    return roles.find((r) => r.id === roleId);
  }

  private assertCancellationApprovalPolicy(roleCode: string, permissionCodes: string[]): void {
    if (!permissionCodes.includes(PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE)) {
      return;
    }

    if (
      NON_CANCELLATION_APPROVER_SYSTEM_ROLES.includes(
        roleCode as (typeof NON_CANCELLATION_APPROVER_SYSTEM_ROLES)[number],
      ) ||
      roleCode !== SYSTEM_ROLE_CODES.MASTER_MANAGER
    ) {
      throw new ForbiddenException(
        'Security policy violation: FOOD_ORDER_CANCEL_APPROVE can only be held by the authorized MASTER_MANAGER role.',
      );
    }
  }

  private async resolvePermissionsOrThrow(permissionCodes: string[]) {
    if (permissionCodes.length === 0) {
      return [];
    }
    const permissions = await this.prisma.permission.findMany({
      where: { code: { in: permissionCodes } },
    });
    if (permissions.length !== permissionCodes.length) {
      const found = new Set(permissions.map((p) => p.code));
      const missing = permissionCodes.filter((c) => !found.has(c));
      throw new BadRequestException(`Unknown permission codes: ${missing.join(', ')}`);
    }
    return permissions;
  }

  private async validateAssignments(
    organizationId: string,
    assignments: UserRoleAssignmentDto[],
  ): Promise<Array<{ roleId: string; propertyId: string | null }>> {
    const deduplicated = new Map<string, { roleId: string; propertyId: string | null }>();
    for (const item of assignments) {
      const propertyId = item.propertyId ?? null;
      const key = `${item.roleId}:${propertyId ?? 'ORG'}`;
      deduplicated.set(key, { roleId: item.roleId, propertyId });
    }

    const uniqueAssignments = Array.from(deduplicated.values());
    const roleIds = Array.from(new Set(uniqueAssignments.map((a) => a.roleId)));
    const propertyIds = Array.from(
      new Set(uniqueAssignments.map((a) => a.propertyId).filter((id): id is string => Boolean(id))),
    );

    const roles = await this.prisma.role.findMany({
      where: { id: { in: roleIds }, organizationId },
    });
    if (roles.length !== roleIds.length) {
      throw new BadRequestException('One or more assigned roles do not belong to this organization');
    }

    if (propertyIds.length > 0) {
      const properties = await this.prisma.property.findMany({
        where: { id: { in: propertyIds }, organizationId },
      });
      if (properties.length !== propertyIds.length) {
        throw new BadRequestException(
          'One or more assigned properties do not belong to this organization',
        );
      }
    }

    return uniqueAssignments;
  }

  private serializeUser(user: {
    id: string;
    organizationId: string;
    email: string;
    username: string;
    firstName: string;
    lastName: string;
    phone: string | null;
    isActive: boolean;
    lastLoginAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    userPropertyRoles: Array<{
      id: string;
      propertyId: string | null;
      property: { id: string; name: string; code: string } | null;
      roleId: string;
      role: { id: string; code: string; name: string };
    }>;
  }) {
    return {
      id: user.id,
      organizationId: user.organizationId,
      email: user.email,
      username: user.username,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
      isActive: user.isActive,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      assignments: user.userPropertyRoles.map((upr) => ({
        id: upr.id,
        propertyId: upr.propertyId,
        propertyName: upr.property?.name ?? null,
        propertyCode: upr.property?.code ?? null,
        roleId: upr.roleId,
        roleCode: upr.role.code,
        roleName: upr.role.name,
      })),
    };
  }
}
