import { BadRequestException, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SYSTEM_ROLE_CODES } from '@hrms/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { PropertyAccessGuard } from './property-access.guard';

describe('PropertyAccessGuard', () => {
  let guard: PropertyAccessGuard;
  let reflector: Reflector;
  let prismaMock: any;

  const propA = '11111111-1111-4111-8111-111111111111';
  const propB = '22222222-2222-4222-8222-222222222222';
  const org1 = '33333333-3333-4333-8333-333333333333';
  const org2 = '44444444-4444-4444-8444-444444444444';

  beforeEach(() => {
    reflector = new Reflector();
    prismaMock = {
      property: {
        findUnique: jest.fn(),
      },
    };
    guard = new PropertyAccessGuard(reflector, prismaMock as unknown as PrismaService);
  });

  const createCtx = (user: any, params: Record<string, any> = {}): ExecutionContext =>
    ({
      getHandler: () => jest.fn(),
      getClass: () => jest.fn(),
      switchToHttp: () => ({
        getRequest: () => ({ user, params, body: {}, query: {} }),
      }),
    }) as unknown as ExecutionContext;

  it('allows routes without @RequirePropertyAccess metadata', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(undefined);
    await expect(guard.canActivate(createCtx({}))).resolves.toBe(true);
  });

  it('allows org-wide SUPER_ADMIN and MASTER_MANAGER to access any property in their organization', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue('propertyId');
    prismaMock.property.findUnique.mockResolvedValue({
      id: propB,
      organizationId: org1,
      isActive: true,
    });

    await expect(
      guard.canActivate(
        createCtx(
          {
            organizationId: org1,
            roles: [SYSTEM_ROLE_CODES.SUPER_ADMIN],
            propertyIds: [],
            hasOrgWideAccess: true,
          },
          { propertyId: propB },
        ),
      ),
    ).resolves.toBe(true);
  });

  it('blocks property-scoped RECEPTION from accessing another property in the same organization', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue('propertyId');
    prismaMock.property.findUnique.mockResolvedValue({
      id: propB,
      organizationId: org1,
      isActive: true,
    });

    await expect(
      guard.canActivate(
        createCtx(
          {
            organizationId: org1,
            roles: [SYSTEM_ROLE_CODES.RECEPTION],
            propertyIds: [propA],
            hasOrgWideAccess: false,
          },
          { propertyId: propB },
        ),
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('blocks access to properties belonging to a different organization', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue('propertyId');
    prismaMock.property.findUnique.mockResolvedValue({
      id: propB,
      organizationId: org2,
      isActive: true,
    });

    await expect(
      guard.canActivate(
        createCtx(
          {
            organizationId: org1,
            roles: [SYSTEM_ROLE_CODES.MASTER_MANAGER],
            propertyIds: [propB],
            hasOrgWideAccess: true,
          },
          { propertyId: propB },
        ),
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects invalid property UUIDs with BadRequestException', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue('propertyId');

    await expect(
      guard.canActivate(
        createCtx(
          {
            organizationId: org1,
            roles: [SYSTEM_ROLE_CODES.MASTER_MANAGER],
            propertyIds: [],
            hasOrgWideAccess: true,
          },
          { propertyId: 'not-a-uuid' },
        ),
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
