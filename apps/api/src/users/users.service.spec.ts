import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { PERMISSION_CODES, SYSTEM_ROLE_CODES } from '@hrms/shared';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from './users.service';

describe('UsersService', () => {
  let usersService: UsersService;
  let prismaMock: any;
  let auditServiceMock: any;

  beforeEach(() => {
    prismaMock = {
      user: {
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      role: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
      },
      property: {
        findMany: jest.fn(),
      },
      permission: {
        findMany: jest.fn(),
      },
      rolePermission: {
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
      userPropertyRole: {
        createMany: jest.fn(),
        deleteMany: jest.fn(),
      },
      refreshToken: {
        updateMany: jest.fn(),
      },
      $transaction: jest.fn(async (cb) => cb(prismaMock)),
    };

    auditServiceMock = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    usersService = new UsersService(
      prismaMock as unknown as PrismaService,
      auditServiceMock as unknown as AuditService,
    );
  });

  it('prevents granting FOOD_ORDER_CANCEL_APPROVE to Reception, Waiter, Kitchen, or Procurement', async () => {
    for (const restrictedCode of [
      SYSTEM_ROLE_CODES.RECEPTION,
      SYSTEM_ROLE_CODES.KITCHEN,
      SYSTEM_ROLE_CODES.WAITER,
      SYSTEM_ROLE_CODES.PROCUREMENT,
    ]) {
      prismaMock.role.findFirst.mockResolvedValue({
        id: 'role-1',
        organizationId: 'org-1',
        code: restrictedCode,
      });

      await expect(
        usersService.updateRolePermissions('org-1', 'role-1', 'actor-1', {
          permissionCodes: [PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE],
        }),
      ).rejects.toThrow(ForbiddenException);
    }
  });

  it('allows granting FOOD_ORDER_CANCEL_APPROVE to MASTER_MANAGER', async () => {
    prismaMock.role.findFirst.mockResolvedValue({
      id: 'role-mm',
      organizationId: 'org-1',
      code: SYSTEM_ROLE_CODES.MASTER_MANAGER,
    });
    prismaMock.permission.findMany.mockResolvedValue([
      { id: 'perm-1', code: PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE },
    ]);
    prismaMock.role.findMany.mockResolvedValue([
      {
        id: 'role-mm',
        code: SYSTEM_ROLE_CODES.MASTER_MANAGER,
        name: 'Master Manager',
        description: null,
        isSystem: true,
        _count: { userPropertyRoles: 1 },
        rolePermissions: [
          {
            permission: {
              id: 'perm-1',
              code: PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE,
              module: 'CANCELLATION',
              description: 'Approve cancellations',
            },
          },
        ],
      },
    ]);

    const updated = await usersService.updateRolePermissions('org-1', 'role-mm', 'actor-1', {
      permissionCodes: [PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE],
    });

    expect(updated?.code).toBe(SYSTEM_ROLE_CODES.MASTER_MANAGER);
    expect(prismaMock.rolePermission.createMany).toHaveBeenCalledTimes(1);
    expect(auditServiceMock.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ROLE_PERMISSIONS_UPDATED' }),
      prismaMock,
    );
  });

  it('creates user with hashed password, assignments, and audit log inside a transaction', async () => {
    prismaMock.user.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'new-user',
        organizationId: 'org-1',
        email: 'reception@hotel.test',
        username: 'reception1',
        firstName: 'Sam',
        lastName: 'Lee',
        phone: null,
        isActive: true,
        lastLoginAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        userPropertyRoles: [
          {
            id: 'upr-1',
            propertyId: 'prop-1',
            property: { id: 'prop-1', name: 'Main Hotel', code: 'MAIN' },
            roleId: 'role-rec',
            role: { id: 'role-rec', code: 'RECEPTION', name: 'Reception' },
          },
        ],
      });
    prismaMock.role.findMany.mockResolvedValue([{ id: 'role-rec', organizationId: 'org-1' }]);
    prismaMock.property.findMany.mockResolvedValue([{ id: 'prop-1', organizationId: 'org-1' }]);
    prismaMock.user.create.mockResolvedValue({ id: 'new-user' });

    const created = await usersService.createUser('org-1', 'admin-1', {
      email: 'reception@hotel.test',
      username: 'reception1',
      password: 'Password123!',
      firstName: 'Sam',
      lastName: 'Lee',
      assignments: [{ roleId: 'role-rec', propertyId: 'prop-1' }],
    });

    expect(created.email).toBe('reception@hotel.test');
    const createCall = prismaMock.user.create.mock.calls[0][0];
    expect(createCall.data.passwordHash).not.toBe('Password123!');
    expect(createCall.data.passwordHash.startsWith('$2')).toBe(true);
    expect(prismaMock.userPropertyRole.createMany).toHaveBeenCalledTimes(1);
    expect(auditServiceMock.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'USER_CREATED', entityId: 'new-user' }),
      prismaMock,
    );
  });

  it('rejects duplicate user email or username', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'existing-user' });

    await expect(
      usersService.createUser('org-1', 'admin-1', {
        email: 'dup@hotel.test',
        username: 'dup',
        password: 'Password123!',
        firstName: 'Dup',
        lastName: 'User',
        assignments: [{ roleId: 'role-rec' }],
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('prevents self-deactivation and revokes refresh tokens when deactivating another user', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'user-1', organizationId: 'org-1' });

    await expect(usersService.deactivateUser('org-1', 'user-1', 'user-1')).rejects.toThrow(
      BadRequestException,
    );

    prismaMock.user.findFirst
      .mockResolvedValueOnce({ id: 'user-2', organizationId: 'org-1' })
      .mockResolvedValueOnce({
        id: 'user-2',
        organizationId: 'org-1',
        email: 'u2@hotel.test',
        username: 'u2',
        firstName: 'U',
        lastName: 'Two',
        phone: null,
        isActive: false,
        lastLoginAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        userPropertyRoles: [],
      });

    const result = await usersService.deactivateUser('org-1', 'user-2', 'user-1');
    expect(result.isActive).toBe(false);
    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-2', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });
});
