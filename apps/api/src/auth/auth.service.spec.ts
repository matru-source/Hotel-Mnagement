import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { createHash } from 'crypto';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let authService: AuthService;
  let prismaMock: any;
  let jwtServiceMock: any;
  let configServiceMock: any;
  let auditServiceMock: any;

  const sampleUser = {
    id: 'user-1',
    organizationId: 'org-1',
    email: 'manager@hotel.test',
    username: 'manager',
    passwordHash: '',
    firstName: 'Alex',
    lastName: 'Morgan',
    phone: null,
    isActive: true,
    lastLoginAt: null,
    organization: {
      id: 'org-1',
      name: 'Grand Horizon',
      slug: 'grand-horizon',
      isActive: true,
    },
    userPropertyRoles: [
      {
        id: 'upr-1',
        propertyId: 'prop-1',
        property: { name: 'Main Hotel', code: 'MAIN' },
        roleId: 'role-mm',
        role: {
          code: 'MASTER_MANAGER',
          name: 'Master Manager',
          rolePermissions: [
            { permission: { code: 'FOOD_ORDER_CANCEL_APPROVE' } },
            { permission: { code: 'USER_VIEW' } },
          ],
        },
      },
    ],
  };

  beforeAll(async () => {
    sampleUser.passwordHash = await bcrypt.hash('StrongPass123!', 4);
  });

  beforeEach(() => {
    prismaMock = {
      user: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      refreshToken: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      $transaction: jest.fn(async (cb) => cb(prismaMock)),
    };

    jwtServiceMock = {
      signAsync: jest.fn().mockResolvedValue('signed-access-jwt'),
    };

    configServiceMock = {
      get: jest.fn((key: string) => {
        const map: Record<string, unknown> = {
          'jwt.accessSecret': 'test-access-secret-123456',
          'jwt.accessExpiresIn': '15m',
          'jwt.refreshExpiresInDays': 7,
        };
        return map[key];
      }),
    };

    auditServiceMock = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    authService = new AuthService(
      prismaMock as unknown as PrismaService,
      jwtServiceMock as unknown as JwtService,
      configServiceMock as unknown as ConfigService,
      auditServiceMock as unknown as AuditService,
    );
  });

  it('logs in valid user and issues access + refresh tokens', async () => {
    prismaMock.user.findMany.mockResolvedValue([sampleUser]);
    prismaMock.refreshToken.create.mockResolvedValue({ id: 'rt-1' });
    prismaMock.user.update.mockResolvedValue(sampleUser);

    const result = await authService.login({
      identifier: 'manager@hotel.test',
      password: 'StrongPass123!',
    });

    expect(result.tokens.accessToken).toBe('signed-access-jwt');
    expect(result.tokens.refreshToken).toHaveLength(96);
    expect(result.user.roles).toEqual(['MASTER_MANAGER']);
    expect(result.user.permissions).toContain('FOOD_ORDER_CANCEL_APPROVE');
    expect(prismaMock.refreshToken.create).toHaveBeenCalledTimes(1);
    expect(auditServiceMock.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'AUTH_LOGIN_SUCCESS', actorUserId: 'user-1' }),
      prismaMock,
    );
  });

  it('rejects invalid password and records failed login audit event', async () => {
    prismaMock.user.findMany.mockResolvedValue([sampleUser]);

    await expect(
      authService.login({ identifier: 'manager', password: 'WrongPassword!' }),
    ).rejects.toThrow(UnauthorizedException);

    expect(auditServiceMock.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'AUTH_LOGIN_FAILED', actorUserId: 'user-1' }),
    );
  });

  it('rotates refresh token and revokes previous token', async () => {
    const rawToken = 'a'.repeat(96);
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');

    prismaMock.refreshToken.findUnique.mockResolvedValue({
      id: 'rt-1',
      userId: 'user-1',
      familyId: 'fam-1',
      tokenHash,
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      user: sampleUser,
    });
    prismaMock.refreshToken.create.mockResolvedValue({ id: 'rt-2' });
    prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 1 });

    const rotated = await authService.refresh(rawToken);

    expect(rotated.tokens.accessToken).toBe('signed-access-jwt');
    expect(rotated.tokens.refreshToken).not.toBe(rawToken);
    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { id: 'rt-1', revokedAt: null },
      data: expect.objectContaining({ replacedByTokenId: 'rt-2' }),
    });
  });

  it('rejects logout when refresh token belongs to another user', async () => {
    prismaMock.refreshToken.findUnique.mockResolvedValue({
      id: 'rt-other',
      userId: 'user-other',
      familyId: 'fam-other',
      user: { organizationId: 'org-1' },
    });

    await expect(authService.logout('user-1', 'some-token')).rejects.toThrow(
      ForbiddenException,
    );
    expect(prismaMock.refreshToken.updateMany).not.toHaveBeenCalled();
  });

  it('revokes token family and logs audit event on authenticated logout', async () => {
    prismaMock.refreshToken.findUnique.mockResolvedValue({
      id: 'rt-1',
      userId: 'user-1',
      familyId: 'fam-1',
      user: { organizationId: 'org-1' },
    });
    prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 1 });

    await authService.logout('user-1', 'valid-token');

    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { familyId: 'fam-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(auditServiceMock.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'AUTH_LOGOUT', actorUserId: 'user-1' }),
      prismaMock,
    );
  });

  it('detects refresh token reuse and revokes entire token family', async () => {
    prismaMock.refreshToken.findUnique.mockResolvedValue({
      id: 'rt-1',
      userId: 'user-1',
      familyId: 'fam-compromised',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: new Date(Date.now() - 10_000),
      user: sampleUser,
    });

    await expect(authService.refresh('reused-token')).rejects.toThrow(
      /reuse detected/i,
    );

    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { familyId: 'fam-compromised', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(auditServiceMock.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'AUTH_REFRESH_REUSE_DETECTED' }),
      prismaMock,
    );
  });

  it('revokes all user refresh tokens on logoutAll', async () => {
    prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 3 });

    await authService.logoutAll('user-1', 'org-1');

    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(auditServiceMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'AUTH_LOGOUT_ALL',
        metadata: { revokedCount: 3 },
      }),
      prismaMock,
    );
  });
});
