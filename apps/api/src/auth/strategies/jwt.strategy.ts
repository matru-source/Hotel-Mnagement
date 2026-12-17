import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { JwtUserPayload } from '@hrms/shared';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    const secret = configService.get<string>('jwt.accessSecret');
    if (!secret) {
      throw new Error('JWT_ACCESS_SECRET is not configured');
    }
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: secret,
    });
  }

  async validate(payload: JwtUserPayload): Promise<JwtUserPayload> {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        organizationId: true,
        email: true,
        username: true,
        isActive: true,
        organization: { select: { isActive: true } },
        userPropertyRoles: {
          select: {
            propertyId: true,
            role: {
              select: {
                code: true,
                rolePermissions: {
                  select: {
                    permission: { select: { code: true } },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!user || !user.isActive || !user.organization.isActive) {
      throw new UnauthorizedException('Account is inactive or unavailable');
    }

    const roles = Array.from(new Set(user.userPropertyRoles.map((upr) => upr.role.code)));
    const permissions = Array.from(
      new Set(
        user.userPropertyRoles.flatMap((upr) =>
          upr.role.rolePermissions.map((rp) => rp.permission.code),
        ),
      ),
    );
    const propertyIds = Array.from(
      new Set(
        user.userPropertyRoles
          .map((upr) => upr.propertyId)
          .filter((id): id is string => Boolean(id)),
      ),
    );

    const hasOrgWideAccess = user.userPropertyRoles.some((upr) => upr.propertyId === null);

    return {
      sub: user.id,
      organizationId: user.organizationId,
      email: user.email,
      username: user.username,
      roles,
      permissions,
      propertyIds,
      hasOrgWideAccess,
    };
  }
}
