import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PERMISSION_CODES, SYSTEM_ROLE_CODES } from '@hrms/shared';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisService } from '../src/redis/redis.service';

describe('HRMS Foundation API (e2e)', () => {
  let app: INestApplication;
  let prismaMock: any;
  let masterToken: string;
  let receptionToken: string;

  const masterUserId = '11111111-1111-4111-8111-111111111111';
  const receptionUserId = '22222222-2222-4222-8222-222222222222';
  const orgId = '33333333-3333-4333-8333-333333333333';
  const propId = '44444444-4444-4444-8444-444444444444';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.SKIP_DB_CONNECT = 'true';
    process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
    process.env.REDIS_ENABLED = 'false';
    process.env.JWT_ACCESS_SECRET = 'e2e-test-access-secret-value-123456';
    process.env.JWT_REFRESH_SECRET = 'e2e-test-refresh-secret-value-123456';

    const passwordHash = await bcrypt.hash('TestSecret123!', 4);

    const masterUserRecord = {
      id: masterUserId,
      organizationId: orgId,
      email: 'master@hotel.test',
      username: 'master',
      passwordHash,
      firstName: 'Master',
      lastName: 'Manager',
      phone: null,
      isActive: true,
      lastLoginAt: null,
      organization: { id: orgId, name: 'Grand Horizon', slug: 'grand-horizon', isActive: true },
      userPropertyRoles: [
        {
          id: 'upr-mm',
          propertyId: null,
          property: null,
          roleId: 'role-mm',
          role: {
            code: SYSTEM_ROLE_CODES.MASTER_MANAGER,
            name: 'Master Manager',
            rolePermissions: [
              { permission: { code: PERMISSION_CODES.PROPERTY_VIEW } },
              { permission: { code: PERMISSION_CODES.PROPERTY_MANAGE } },
              { permission: { code: PERMISSION_CODES.USER_VIEW } },
              { permission: { code: PERMISSION_CODES.USER_MANAGE } },
              { permission: { code: PERMISSION_CODES.ROLE_VIEW } },
              { permission: { code: PERMISSION_CODES.ROLE_MANAGE } },
              { permission: { code: PERMISSION_CODES.ROOM_CLEANING_MANAGE } },
              { permission: { code: PERMISSION_CODES.GUEST_MANAGE } },
              { permission: { code: PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE } },
            ],
          },
        },
      ],
    };

    const receptionUserRecord = {
      id: receptionUserId,
      organizationId: orgId,
      email: 'reception@hotel.test',
      username: 'reception',
      passwordHash,
      firstName: 'Front',
      lastName: 'Desk',
      phone: null,
      isActive: true,
      lastLoginAt: null,
      organization: { id: orgId, name: 'Grand Horizon', slug: 'grand-horizon', isActive: true },
      userPropertyRoles: [
        {
          id: 'upr-rec',
          propertyId: propId,
          property: { name: 'Main Hotel', code: 'MAIN' },
          roleId: 'role-rec',
          role: {
            code: SYSTEM_ROLE_CODES.RECEPTION,
            name: 'Reception',
            rolePermissions: [
              { permission: { code: PERMISSION_CODES.PROPERTY_VIEW } },
              { permission: { code: PERMISSION_CODES.ROOM_BOOKING_MANAGE } },
              { permission: { code: PERMISSION_CODES.ROOM_CLEANING_MANAGE } },
              { permission: { code: PERMISSION_CODES.GUEST_MANAGE } },
              { permission: { code: PERMISSION_CODES.FOLIO_MANAGE } },
            ],
          },
        },
      ],
    };

    prismaMock = {
      ping: jest.fn().mockResolvedValue(true),
      $connect: jest.fn(),
      $disconnect: jest.fn(),
      $transaction: jest.fn(async (arg: any) =>
        Array.isArray(arg) ? Promise.all(arg) : arg(prismaMock),
      ),
      user: {
        findMany: jest.fn(async ({ where }: any) => {
          const id = where?.OR?.[0]?.email;
          if (id === 'master@hotel.test') return [masterUserRecord];
          if (id === 'reception@hotel.test') return [receptionUserRecord];
          if (where?.organizationId === orgId) {
            return [masterUserRecord, receptionUserRecord];
          }
          return [];
        }),
        findUnique: jest.fn(async ({ where }: any) => {
          if (where.id === masterUserId) return masterUserRecord;
          if (where.id === receptionUserId) return receptionUserRecord;
          return null;
        }),
        update: jest.fn(async () => masterUserRecord),
      },
      organization: {
        findUnique: jest.fn(async () => ({
          id: orgId,
          name: 'Grand Horizon',
          slug: 'grand-horizon',
          _count: { properties: 1, users: 2, roles: 6 },
        })),
      },
      role: {
        findFirst: jest.fn(async ({ where }: any) => {
          if (where.id === 'role-rec') {
            return {
              id: 'role-rec',
              organizationId: orgId,
              code: SYSTEM_ROLE_CODES.RECEPTION,
            };
          }
          return null;
        }),
      },
      refreshToken: {
        create: jest.fn(async () => ({ id: 'rt-e2e' })),
        findUnique: jest.fn(async ({ where }: any) => ({
          id: 'rt-other',
          userId: receptionUserId,
          familyId: 'fam-other',
          tokenHash: where.tokenHash,
          user: { organizationId: orgId },
        })),
      },
      auditLog: {
        create: jest.fn(async () => ({ id: 'audit-e2e' })),
      },
      property: {
        findFirst: jest.fn(async () => ({
          id: propId,
          organizationId: orgId,
          name: 'Grand Horizon Hotel & Bistro',
          code: 'GHHB-01',
          type: 'HOTEL_AND_RESTAURANT',
          currency: 'USD',
          timezone: 'UTC',
          address: null,
          phone: null,
          email: null,
          isActive: true,
        })),
        findMany: jest.fn(async () => [
          {
            id: propId,
            name: 'Grand Horizon Hotel & Bistro',
            code: 'GHHB-01',
            type: 'HOTEL_AND_RESTAURANT',
            currency: 'USD',
            timezone: 'UTC',
            address: null,
            phone: null,
            email: null,
            organization: {
              name: 'Grand Horizon',
              slug: 'grand-horizon',
            },
          },
        ]),
        findUnique: jest.fn(async ({ where }: any) => {
          if (where.id === propId) {
            return { id: propId, organizationId: orgId, isActive: true };
          }
          if (where.id === '55555555-5555-4555-8555-555555555555') {
            return {
              id: '55555555-5555-4555-8555-555555555555',
              organizationId: orgId,
              isActive: true,
            };
          }
          return null;
        }),
      },
      room: {
        findMany: jest.fn(async () => []),
      },
      roomType: {
        findMany: jest.fn(async () => [
          {
            id: '77777777-7777-4777-8777-777777777777',
            code: 'DLX',
            name: 'Deluxe King',
            description: 'King bedroom',
            baseRate: new Prisma.Decimal('199.00'),
            maxOccupancy: 2,
            rooms: [],
          },
        ]),
        findFirst: jest.fn(async ({ where }: any) => {
          if (where.id === '77777777-7777-4777-8777-777777777777') {
            return {
              id: '77777777-7777-4777-8777-777777777777',
              code: 'DLX',
              name: 'Deluxe King',
              description: 'King bedroom',
              baseRate: new Prisma.Decimal('199.00'),
              maxOccupancy: 2,
              property: {
                id: propId,
                name: 'Grand Horizon Hotel & Bistro',
                code: 'GHHB-01',
                type: 'HOTEL_AND_RESTAURANT',
                currency: 'USD',
                timezone: 'UTC',
                address: null,
                phone: null,
                email: null,
                organization: {
                  name: 'Grand Horizon',
                  slug: 'grand-horizon',
                },
              },
              rooms: [],
            };
          }
          return null;
        }),
      },
      guest: {
        findMany: jest.fn(async () => []),
        count: jest.fn(async () => 0),
      },
      booking: {
        findMany: jest.fn(async () => []),
        findFirst: jest.fn(async () => null),
      },
      roomFolio: {
        findMany: jest.fn(async () => []),
        findFirst: jest.fn(async () => null),
      },
      payment: {
        findFirst: jest.fn(async () => null),
      },
      bookingGroup: {
        findFirst: jest.fn(async () => null),
        findUnique: jest.fn(async () => null),
      },
      bookingPaymentAttempt: {
        findMany: jest.fn(async () => []),
      },
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .overrideProvider(RedisService)
      .useValue({ ping: jest.fn().mockResolvedValue('disabled') })
      .compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    const masterLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'master@hotel.test', password: 'TestSecret123!' })
      .expect(200);
    masterToken = masterLogin.body.tokens.accessToken;

    const receptionLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'reception@hotel.test', password: 'TestSecret123!' })
      .expect(200);
    receptionToken = receptionLogin.body.tokens.accessToken;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('GET /api/v1/health is public and reports service status', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.services.database).toBe('ok');
  });

  it('GET /api/v1/organization rejects unauthenticated callers with 401', async () => {
    await request(app.getHttpServer()).get('/api/v1/organization').expect(401);
  });

  it('GET /api/v1/auth/me returns authenticated user profile', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${masterToken}`)
      .expect(200);
    expect(res.body.email).toBe('master@hotel.test');
    expect(res.body.permissions).toContain(PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE);
  });

  it('enforces RBAC: Reception receives 403 on /api/v1/users, Master Manager receives 200', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${receptionToken}`)
      .expect(403);

    const res = await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${masterToken}`)
      .expect(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBe(2);
  });

  it('enforces cancellation security policy: forbids assigning FOOD_ORDER_CANCEL_APPROVE to RECEPTION', async () => {
    await request(app.getHttpServer())
      .patch('/api/v1/roles/role-rec/permissions')
      .set('Authorization', `Bearer ${masterToken}`)
      .send({ permissionCodes: [PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE] })
      .expect(403);
  });

  it('requires authentication on POST /api/v1/auth/logout and blocks revoking another user token', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .send({ refreshToken: 'any-token' })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${masterToken}`)
      .send({ refreshToken: 'reception-owned-token' })
      .expect(403);
  });

  it('enforces Milestone 2.2 RBAC and property isolation on Rooms & Guests endpoints', async () => {
    const otherPropId = '55555555-5555-4555-8555-555555555555';

    // Reception cannot create room types (PROPERTY_MANAGE required)
    await request(app.getHttpServer())
      .post(`/api/v1/properties/${propId}/room-types`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({ code: 'DLX', name: 'Deluxe', baseRate: 120 })
      .expect(403);

    // Reception assigned only to propId cannot view rooms on otherPropId (PropertyAccessGuard)
    await request(app.getHttpServer())
      .get(`/api/v1/properties/${otherPropId}/rooms`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .expect(403);

    // Reception CAN view rooms on assigned propId (PROPERTY_VIEW)
    await request(app.getHttpServer())
      .get(`/api/v1/properties/${propId}/rooms`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .expect(200);

    // Org-wide Master Manager CAN view rooms on otherPropId
    await request(app.getHttpServer())
      .get(`/api/v1/properties/${otherPropId}/rooms`)
      .set('Authorization', `Bearer ${masterToken}`)
      .expect(200);

    // Reception CAN list guests (GUEST_MANAGE)
    await request(app.getHttpServer())
      .get('/api/v1/guests')
      .set('Authorization', `Bearer ${receptionToken}`)
      .expect(200);
  });

  it('enforces Milestone 2.3 RBAC and property isolation on Bookings endpoints', async () => {
    const otherPropId = '55555555-5555-4555-8555-555555555555';

    // Reception CAN list bookings on assigned property
    await request(app.getHttpServer())
      .get(`/api/v1/properties/${propId}/bookings`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .expect(200);

    // Reception assigned only to propId receives 403 on otherPropId bookings
    await request(app.getHttpServer())
      .get(`/api/v1/properties/${otherPropId}/bookings`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .expect(403);

    // Validation rejects invalid date strings on availability
    await request(app.getHttpServer())
      .get(`/api/v1/properties/${propId}/rooms/availability?checkInDate=invalid&checkOutDate=2026-12-12`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .expect(400);
  });

  it('enforces Milestone 2.4 RBAC and property isolation on Billing endpoints', async () => {
    const otherPropId = '55555555-5555-4555-8555-555555555555';
    const fakeFolioId = '66666666-6666-4666-8666-666666666666';

    // Reception CAN list folios on assigned property (FOLIO_MANAGE)
    await request(app.getHttpServer())
      .get(`/api/v1/properties/${propId}/folios`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .expect(200);

    // Reception CANNOT access folios on unassigned property
    await request(app.getHttpServer())
      .get(`/api/v1/properties/${otherPropId}/folios`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .expect(403);

    // Reception fixture lacks PAYMENT_MANAGE -> 403 on payment recording
    await request(app.getHttpServer())
      .post(`/api/v1/properties/${propId}/folios/${fakeFolioId}/payments`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({ amount: 50, method: 'CASH', idempotencyKey: 'idem-key-test-1' })
      .expect(403);
  });

  it('enforces Milestone 2.5 RBAC, property isolation, and 404 handling on Printing endpoints', async () => {
    const otherPropId = '55555555-5555-4555-8555-555555555555';
    const fakeId = '66666666-6666-4666-8666-666666666666';

    // Cross-property denial (403)
    await request(app.getHttpServer())
      .get(`/api/v1/properties/${otherPropId}/print/registration/${fakeId}`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/properties/${otherPropId}/print/folio/${fakeId}`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .expect(403);

    // Reception fixture lacks PAYMENT_MANAGE -> 403 on receipt print
    await request(app.getHttpServer())
      .get(`/api/v1/properties/${propId}/print/receipt/${fakeId}`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .expect(403);

    // Non-existent booking/folio on authorized property returns 404
    await request(app.getHttpServer())
      .get(`/api/v1/properties/${propId}/print/registration/${fakeId}`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .get(`/api/v1/properties/${propId}/print/folio/${fakeId}`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .expect(404);
  });

  it('serves Stage 1 public storefront hotel, rooms, and room detail endpoints without authentication', async () => {
    const hotelRes = await request(app.getHttpServer())
      .get('/api/v1/public/hotel')
      .expect(200);
    expect(hotelRes.body.property.code).toBe('GHHB-01');
    expect(hotelRes.body.roomTypes).toHaveLength(1);
    expect(hotelRes.body.roomTypes[0].baseRate).toBe('199.00');

    const roomsRes = await request(app.getHttpServer())
      .get('/api/v1/public/rooms?guests=2')
      .expect(200);
    expect(roomsRes.body.roomTypes[0].code).toBe('DLX');

    const detailRes = await request(app.getHttpServer())
      .get('/api/v1/public/rooms/77777777-7777-4777-8777-777777777777')
      .expect(200);
    expect(detailRes.body.roomType.name).toBe('Deluxe King');

    await request(app.getHttpServer())
      .get('/api/v1/public/rooms/not-a-uuid')
      .expect(400);
  });

  it('serves Stage 2 public gateway status, availability, and blocks unconfigured payments/webhooks with 503', async () => {
    const gwStatus = await request(app.getHttpServer())
      .get('/api/v1/public/payment-gateway/status')
      .expect(200);
    expect(gwStatus.body.configured).toBe(false);

    const avail = await request(app.getHttpServer())
      .get('/api/v1/public/availability?checkInDate=2028-12-10&checkOutDate=2028-12-12&adults=2&children=0&rooms=1')
      .expect(200);
    expect(avail.body.search.nights).toBe(2);
    expect(Array.isArray(avail.body.roomTypes)).toBe(true);

    // Unconfigured payment gateway -> 503 on online booking create (when allowUnpaidHolds is false in test env)
    await request(app.getHttpServer())
      .post('/api/v1/public/bookings')
      .send({
        roomTypeId: '77777777-7777-4777-8777-777777777777',
        checkInDate: '2028-12-10',
        checkOutDate: '2028-12-12',
        adults: 2,
        children: 0,
        rooms: 1,
        firstName: 'Ada',
        lastName: 'Lovelace',
        email: 'ada@example.com',
        phone: '+15551112222',
        idempotencyKey: 'e2e-idem-1',
      })
      .expect(503);

    // Missing lookup reservation -> 401 generic failure (no enumeration)
    await request(app.getHttpServer())
      .post('/api/v1/public/bookings/lookup')
      .send({
        bookingReference: 'GRP-20281210-NONEXIST',
        email: 'ada@example.com',
        confirmationCode: 'INVALID-CODE-1234',
      })
      .expect(401);

    // Unconfigured payment webhook -> 503
    await request(app.getHttpServer())
      .post('/api/v1/public/payment-webhooks/unconfigured')
      .send({ event: 'payment.captured' })
      .expect(503);

    // Reception lacks PAYMENT_MANAGE -> 403 on online-payments & refund
    await request(app.getHttpServer())
      .get(`/api/v1/properties/${propId}/online-payments`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/properties/${propId}/online-payments/88888888-8888-4888-8888-888888888888/refund`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({ idempotencyKey: 'e2e-rfd-1', reason: 'Late payment refund' })
      .expect(403);
  });
});
