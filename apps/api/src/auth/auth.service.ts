import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  AuthenticatedUserProfile,
  AuthTokensDto,
  JwtUserPayload,
} from '@hrms/shared';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto } from './dto/login.dto';

export interface RequestMetadata {
  ipAddress?: string | null;
  userAgent?: string | null;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
  ) {}

  async login(
    dto: LoginDto,
    meta: RequestMetadata = {},
  ): Promise<{ tokens: AuthTokensDto; user: AuthenticatedUserProfile }> {
    const normalizedIdentifier = dto.identifier.trim().toLowerCase();

    const matchingUsers = await this.prisma.user.findMany({
      where: {
        OR: [{ email: normalizedIdentifier }, { username: normalizedIdentifier }],
        ...(dto.organizationSlug
          ? { organization: { slug: dto.organizationSlug.trim().toLowerCase() } }
          : {}),
      },
      include: {
        organization: true,
        userPropertyRoles: {
          include: {
            property: true,
            role: {
              include: {
                rolePermissions: {
                  include: { permission: true },
                },
              },
            },
          },
        },
      },
    });

    if (matchingUsers.length === 0) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (matchingUsers.length > 1) {
      throw new UnauthorizedException(
        'Multiple organizations match this identifier; please specify organizationSlug',
      );
    }

    const user = matchingUsers[0];
    if (!user.isActive || !user.organization.isActive) {
      throw new UnauthorizedException('User or organization account is inactive');
    }

    const passwordValid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!passwordValid) {
      await this.auditService.log({
        organizationId: user.organizationId,
        actorUserId: user.id,
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'User',
        entityId: user.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException('Invalid credentials');
    }

    const profile = this.toAuthenticatedProfile(user);
    const payload = this.buildJwtPayload(profile);
    const accessToken = await this.signAccessToken(payload);

    const rawRefreshToken = this.generateRawRefreshToken();
    const tokenHash = this.hashToken(rawRefreshToken);
    const familyId = randomUUID();
    const expiresAt = this.computeRefreshExpiry();

    await this.prisma.$transaction(async (tx) => {
      await tx.refreshToken.create({
        data: {
          userId: user.id,
          familyId,
          tokenHash,
          expiresAt,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      await tx.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      });

      await this.auditService.log(
        {
          organizationId: user.organizationId,
          actorUserId: user.id,
          action: 'AUTH_LOGIN_SUCCESS',
          entityType: 'User',
          entityId: user.id,
          metadata: { familyId },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
    });

    return {
      tokens: {
        accessToken,
        refreshToken: rawRefreshToken,
        expiresIn: this.configService.get<string>('jwt.accessExpiresIn') || '15m',
      },
      user: {
        ...profile,
        lastLoginAt: new Date().toISOString(),
      },
    };
  }

  async refresh(
    rawRefreshToken: string,
    meta: RequestMetadata = {},
  ): Promise<{ tokens: AuthTokensDto; user: AuthenticatedUserProfile }> {
    const tokenHash = this.hashToken(rawRefreshToken);

    const existingToken = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            organization: true,
            userPropertyRoles: {
              include: {
                property: true,
                role: {
                  include: {
                    rolePermissions: {
                      include: { permission: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!existingToken) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    if (existingToken.revokedAt) {
      await this.prisma.$transaction(async (tx) => {
        await tx.refreshToken.updateMany({
          where: {
            familyId: existingToken.familyId,
            revokedAt: null,
          },
          data: { revokedAt: new Date() },
        });

        await this.auditService.log(
          {
            organizationId: existingToken.user.organizationId,
            actorUserId: existingToken.userId,
            action: 'AUTH_REFRESH_REUSE_DETECTED',
            entityType: 'RefreshToken',
            entityId: existingToken.id,
            metadata: { familyId: existingToken.familyId },
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          },
          tx,
        );
      });

      throw new UnauthorizedException('Refresh token reuse detected; session revoked');
    }

    if (existingToken.expiresAt <= new Date()) {
      await this.prisma.refreshToken.update({
        where: { id: existingToken.id },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Refresh token expired');
    }

    if (!existingToken.user.isActive || !existingToken.user.organization.isActive) {
      await this.prisma.refreshToken.updateMany({
        where: {
          familyId: existingToken.familyId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('User or organization account is inactive');
    }

    const profile = this.toAuthenticatedProfile(existingToken.user);
    const payload = this.buildJwtPayload(profile);
    const accessToken = await this.signAccessToken(payload);

    const nextRawToken = this.generateRawRefreshToken();
    const nextTokenHash = this.hashToken(nextRawToken);
    const nextExpiresAt = this.computeRefreshExpiry();

    await this.prisma.$transaction(async (tx) => {
      const nextToken = await tx.refreshToken.create({
        data: {
          userId: existingToken.userId,
          familyId: existingToken.familyId,
          tokenHash: nextTokenHash,
          expiresAt: nextExpiresAt,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      const updated = await tx.refreshToken.updateMany({
        where: { id: existingToken.id, revokedAt: null },
        data: {
          revokedAt: new Date(),
          replacedByTokenId: nextToken.id,
        },
      });
      if (updated.count !== 1) {
        throw new UnauthorizedException('Refresh token already rotated or revoked');
      }
    });

    return {
      tokens: {
        accessToken,
        refreshToken: nextRawToken,
        expiresIn: this.configService.get<string>('jwt.accessExpiresIn') || '15m',
      },
      user: profile,
    };
  }

  async logout(
    userId: string,
    rawRefreshToken: string,
    meta: RequestMetadata = {},
  ): Promise<void> {
    const tokenHash = this.hashToken(rawRefreshToken);
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: { select: { organizationId: true } } },
    });

    if (!existing) {
      return;
    }

    if (existing.userId !== userId) {
      throw new ForbiddenException('Refresh token does not belong to the authenticated user');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.refreshToken.updateMany({
        where: {
          familyId: existing.familyId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });

      await this.auditService.log(
        {
          organizationId: existing.user.organizationId,
          actorUserId: existing.userId,
          action: 'AUTH_LOGOUT',
          entityType: 'RefreshToken',
          entityId: existing.id,
          metadata: { familyId: existing.familyId },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
    });
  }

  async logoutAll(userId: string, organizationId: string, meta: RequestMetadata = {}): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const result = await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      await this.auditService.log(
        {
          organizationId,
          actorUserId: userId,
          action: 'AUTH_LOGOUT_ALL',
          entityType: 'User',
          entityId: userId,
          metadata: { revokedCount: result.count },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
    });
  }

  async getProfile(userId: string): Promise<AuthenticatedUserProfile> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        organization: true,
        userPropertyRoles: {
          include: {
            property: true,
            role: {
              include: {
                rolePermissions: {
                  include: { permission: true },
                },
              },
            },
          },
        },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('User not found or inactive');
    }

    return this.toAuthenticatedProfile(user);
  }

  private toAuthenticatedProfile(user: {
    id: string;
    organizationId: string;
    email: string;
    username: string;
    firstName: string;
    lastName: string;
    phone: string | null;
    isActive: boolean;
    lastLoginAt: Date | null;
    organization: { id: string; name: string; slug: string };
    userPropertyRoles: Array<{
      id: string;
      propertyId: string | null;
      property: { name: string; code: string } | null;
      roleId: string;
      role: {
        code: string;
        name: string;
        rolePermissions: Array<{ permission: { code: string } }>;
      };
    }>;
  }): AuthenticatedUserProfile {
    const roles = Array.from(new Set(user.userPropertyRoles.map((upr) => upr.role.code)));
    const permissions = Array.from(
      new Set(
        user.userPropertyRoles.flatMap((upr) =>
          upr.role.rolePermissions.map((rp) => rp.permission.code),
        ),
      ),
    );

    return {
      id: user.id,
      organizationId: user.organizationId,
      email: user.email,
      username: user.username,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
      isActive: user.isActive,
      lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
      organization: {
        id: user.organization.id,
        name: user.organization.name,
        slug: user.organization.slug,
      },
      propertyAssignments: user.userPropertyRoles.map((upr) => ({
        id: upr.id,
        propertyId: upr.propertyId,
        propertyName: upr.property?.name ?? null,
        propertyCode: upr.property?.code ?? null,
        roleId: upr.roleId,
        roleCode: upr.role.code,
        roleName: upr.role.name,
      })),
      roles,
      permissions,
    };
  }

  private buildJwtPayload(profile: AuthenticatedUserProfile): JwtUserPayload {
    const propertyIds = Array.from(
      new Set(
        profile.propertyAssignments
          .map((a) => a.propertyId)
          .filter((id): id is string => Boolean(id)),
      ),
    );

    const hasOrgWideAccess = profile.propertyAssignments.some((a) => a.propertyId === null);

    return {
      sub: profile.id,
      organizationId: profile.organizationId,
      email: profile.email,
      username: profile.username,
      roles: profile.roles,
      permissions: profile.permissions,
      propertyIds,
      hasOrgWideAccess,
    };
  }

  private async signAccessToken(payload: JwtUserPayload): Promise<string> {
    const expiresIn = this.configService.get<string>('jwt.accessExpiresIn') || '15m';
    return this.jwtService.signAsync(payload, {
      secret: this.configService.get<string>('jwt.accessSecret'),
      expiresIn: expiresIn as never,
    });
  }

  private generateRawRefreshToken(): string {
    return randomBytes(48).toString('hex');
  }

  private hashToken(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex');
  }

  private computeRefreshExpiry(): Date {
    const days = this.configService.get<number>('jwt.refreshExpiresInDays') || 7;
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + days);
    return expiresAt;
  }
}
