import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtUserPayload, SYSTEM_ROLE_CODES } from '@hrms/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { PROPERTY_ACCESS_FIELD_KEY } from '../decorators/property-access.decorator';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function hasPropertyScopeAccess(user: JwtUserPayload, propertyId: string): boolean {
  const isOrgWideAdmin =
    Boolean(user.hasOrgWideAccess) &&
    (user.roles.includes(SYSTEM_ROLE_CODES.SUPER_ADMIN) ||
      user.roles.includes(SYSTEM_ROLE_CODES.MASTER_MANAGER));

  return isOrgWideAdmin || user.propertyIds.includes(propertyId);
}

@Injectable()
export class PropertyAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const fieldName = this.reflector.getAllAndOverride<string>(PROPERTY_ACCESS_FIELD_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!fieldName) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user as JwtUserPayload | undefined;
    if (!user) {
      throw new ForbiddenException('Missing authenticated security context');
    }

    const propertyId =
      request.params?.[fieldName] ||
      request.body?.[fieldName] ||
      request.query?.[fieldName];

    if (typeof propertyId !== 'string' || !UUID_REGEX.test(propertyId)) {
      throw new BadRequestException(`Valid "${fieldName}" UUID is required`);
    }

    const property = await this.prisma.property.findUnique({
      where: { id: propertyId },
      select: { id: true, organizationId: true, isActive: true },
    });

    if (!property || property.organizationId !== user.organizationId) {
      throw new ForbiddenException('Property access denied');
    }

    if (!hasPropertyScopeAccess(user, propertyId)) {
      throw new ForbiddenException('User is not authorized for this property');
    }

    return true;
  }
}
