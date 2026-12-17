import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtUserPayload } from '@hrms/shared';
import { REQUIRED_PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import { REQUIRED_ROLES_KEY } from '../decorators/roles.decorator';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredPermissions =
      this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) || [];

    const requiredRoles =
      this.reflector.getAllAndOverride<string[]>(REQUIRED_ROLES_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) || [];

    if (requiredPermissions.length === 0 && requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user as JwtUserPayload | undefined;

    if (!user) {
      throw new ForbiddenException('Missing authenticated security context');
    }

    if (requiredRoles.length > 0) {
      const hasRole = requiredRoles.some((role) => user.roles.includes(role));
      if (!hasRole) {
        throw new ForbiddenException(
          `Insufficient role privileges. Required one of: ${requiredRoles.join(', ')}`,
        );
      }
    }

    if (requiredPermissions.length > 0) {
      const missingPermissions = requiredPermissions.filter(
        (permission) => !user.permissions.includes(permission),
      );
      if (missingPermissions.length > 0) {
        throw new ForbiddenException(
          `Insufficient permissions. Missing: ${missingPermissions.join(', ')}`,
        );
      }
    }

    return true;
  }
}
