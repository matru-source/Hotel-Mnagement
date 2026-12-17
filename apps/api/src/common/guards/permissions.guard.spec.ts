import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PERMISSION_CODES, SYSTEM_ROLE_CODES } from '@hrms/shared';
import { PermissionsGuard } from './permissions.guard';

describe('PermissionsGuard', () => {
  let guard: PermissionsGuard;
  let reflector: Reflector;

  beforeEach(() => {
    reflector = new Reflector();
    guard = new PermissionsGuard(reflector);
  });

  const createContext = (user: any): ExecutionContext =>
    ({
      getHandler: () => jest.fn(),
      getClass: () => jest.fn(),
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    }) as unknown as ExecutionContext;

  it('allows request when user holds required permission', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce([PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE])
      .mockReturnValueOnce([]);

    const ctx = createContext({
      sub: 'user-1',
      roles: [SYSTEM_ROLE_CODES.MASTER_MANAGER],
      permissions: [PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE],
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('blocks Reception/Waiter/Kitchen from endpoints requiring FOOD_ORDER_CANCEL_APPROVE', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce([PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE])
      .mockReturnValueOnce([]);

    const ctx = createContext({
      sub: 'user-rec',
      roles: [SYSTEM_ROLE_CODES.RECEPTION],
      permissions: [PERMISSION_CODES.ROOM_BOOKING_MANAGE, PERMISSION_CODES.ROOM_QR_ORDER_APPROVE],
    });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });
});
