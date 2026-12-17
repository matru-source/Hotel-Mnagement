import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PERMISSION_CODES, SYSTEM_ROLE_CODES } from '@hrms/shared';
import * as bcrypt from 'bcryptjs';
import request from 'supertest';
import { PERMISSION_CATALOG, SYSTEM_ROLE_DEFINITIONS } from '../prisma/seed-catalog';
import { PrismaService } from '../src/prisma/prisma.service';

describe('HRMS Real PostgreSQL Integration Suite', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const testDbUrl = process.env.TEST_DATABASE_URL;
  const origDatabaseUrl = process.env.DATABASE_URL;
  const origDirectUrl = process.env.DIRECT_URL;
  const orgSlug = `it-org-${Date.now()}`;
  const masterEmail = `master.${Date.now()}@test.local`;
  const masterPassword = 'MasterTestPassword!123';
  const receptionEmail = `reception.${Date.now()}@test.local`;
  const receptionPassword = 'ReceptionTestPassword!123';

  let organizationId: string;
  let secondaryOrganizationId: string | undefined;
  let propertyId: string;
  let masterUserId: string;
  let receptionRoleId: string;
  let masterAccessToken: string;
  let masterRefreshToken: string;
  let m24FolioId: string;

  beforeAll(async () => {
    if (!testDbUrl || testDbUrl.includes('CHANGE_ME')) {
      throw new Error(
        'TEST_DATABASE_URL must be set to a valid dedicated test database URL to run real PostgreSQL integration tests.',
      );
    }

    const parsedTest = new URL(testDbUrl);
    const normalizeDbTarget = (raw?: string) => {
      if (!raw) return null;
      const u = new URL(raw);
      return `${u.hostname.toLowerCase()}:${u.port || '5432'}${u.pathname}`;
    };
    const testTarget = normalizeDbTarget(testDbUrl);
    if (
      testTarget === normalizeDbTarget(origDatabaseUrl) ||
      testTarget === normalizeDbTarget(origDirectUrl)
    ) {
      throw new Error(
        'Safety abort: TEST_DATABASE_URL points to the same database as DATABASE_URL or DIRECT_URL. Refusing to run integration tests against primary/production database.',
      );
    }
    if (!parsedTest.hostname) {
      throw new Error('TEST_DATABASE_URL is missing a valid database hostname.');
    }

    process.env.NODE_ENV = 'test';
    process.env.SKIP_DB_CONNECT = 'false';
    process.env.DATABASE_URL = testDbUrl;
    process.env.DIRECT_URL = testDbUrl;
    process.env.REDIS_ENABLED = 'false';
    process.env.JWT_ACCESS_SECRET =
      process.env.JWT_ACCESS_SECRET || 'integration-test-access-secret-32chars';
    process.env.JWT_REFRESH_SECRET =
      process.env.JWT_REFRESH_SECRET || 'integration-test-refresh-secret-32chars';

    const { AppModule } = await import('../src/app.module');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    prisma = app.get(PrismaService);

    // Seed permissions, isolated test organization, property, roles, and Master Manager
    await prisma.$transaction(async (tx) => {
      for (const perm of PERMISSION_CATALOG) {
        await tx.permission.upsert({
          where: { code: perm.code },
          update: { module: perm.module, description: perm.description },
          create: perm,
        });
      }

      const org = await tx.organization.create({
        data: { name: 'Integration Test Hospitality', slug: orgSlug },
      });
      organizationId = org.id;

      const prop = await tx.property.create({
        data: {
          organizationId,
          name: 'Integration Hotel & Bistro',
          code: 'IT-01',
        },
      });
      propertyId = prop.id;

      const allPerms = await tx.permission.findMany();
      const permMap = new Map(allPerms.map((p) => [p.code, p.id]));
      const roleMap = new Map<string, string>();

      for (const roleDef of SYSTEM_ROLE_DEFINITIONS) {
        const role = await tx.role.create({
          data: {
            organizationId,
            code: roleDef.code,
            name: roleDef.name,
            description: roleDef.description,
            isSystem: roleDef.isSystem,
          },
        });
        roleMap.set(roleDef.code, role.id);

        const permIds = roleDef.permissions
          .map((c) => permMap.get(c))
          .filter((id): id is string => Boolean(id));

        if (permIds.length > 0) {
          await tx.rolePermission.createMany({
            data: permIds.map((permissionId) => ({ roleId: role.id, permissionId })),
          });
        }
      }

      receptionRoleId = roleMap.get(SYSTEM_ROLE_CODES.RECEPTION)!;
      const masterRoleId = roleMap.get(SYSTEM_ROLE_CODES.MASTER_MANAGER)!;

      const passwordHash = await bcrypt.hash(masterPassword, 10);
      const masterUser = await tx.user.create({
        data: {
          organizationId,
          email: masterEmail,
          username: `master_${Date.now()}`,
          passwordHash,
          firstName: 'Master',
          lastName: 'Manager',
          isActive: true,
        },
      });
      masterUserId = masterUser.id;

      await tx.userPropertyRole.create({
        data: {
          userId: masterUser.id,
          propertyId: null,
          roleId: masterRoleId,
        },
      });
    });
  });

  afterAll(async () => {
    if (prisma) {
      const orgIds = [organizationId, secondaryOrganizationId].filter(
        (id): id is string => Boolean(id),
      );
      if (orgIds.length > 0) {
        await prisma.$transaction(async (tx) => {
          await tx.payment.deleteMany({ where: { organizationId: { in: orgIds } } });
          await tx.folioLineItem.deleteMany({ where: { organizationId: { in: orgIds } } });
          await tx.roomFolio.deleteMany({ where: { organizationId: { in: orgIds } } });
          await tx.booking.deleteMany({ where: { organizationId: { in: orgIds } } });
          await tx.roomCleaningLog.deleteMany({ where: { organizationId: { in: orgIds } } });
          await tx.room.deleteMany({ where: { organizationId: { in: orgIds } } });
          await tx.roomType.deleteMany({ where: { organizationId: { in: orgIds } } });
          await tx.guest.deleteMany({ where: { organizationId: { in: orgIds } } });
          await tx.organization.deleteMany({ where: { id: { in: orgIds } } });
        }).catch(() => undefined);
      }
    }
    if (app) {
      await app.close();
    }
  });

  it('logs in seeded Master Manager and retrieves profile, organization, and properties', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: masterEmail, password: masterPassword, organizationSlug: orgSlug })
      .expect(200);

    masterAccessToken = loginRes.body.tokens.accessToken;
    masterRefreshToken = loginRes.body.tokens.refreshToken;
    expect(masterAccessToken).toBeTruthy();
    expect(loginRes.body.user.permissions).toContain(PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE);

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${masterAccessToken}`)
      .expect(200);
    expect(meRes.body.email).toBe(masterEmail);

    const orgRes = await request(app.getHttpServer())
      .get('/api/v1/organization')
      .set('Authorization', `Bearer ${masterAccessToken}`)
      .expect(200);
    expect(orgRes.body.id).toBe(organizationId);

    const propRes = await request(app.getHttpServer())
      .get('/api/v1/properties')
      .set('Authorization', `Bearer ${masterAccessToken}`)
      .expect(200);
    expect(propRes.body.some((p: { id: string }) => p.id === propertyId)).toBe(true);
  });

  it('creates a Reception user, enforces 403 on admin routes, and blocks cancellation approval grant', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${masterAccessToken}`)
      .send({
        email: receptionEmail,
        username: `reception_${Date.now()}`,
        password: receptionPassword,
        firstName: 'Front',
        lastName: 'Desk',
        assignments: [{ roleId: receptionRoleId, propertyId }],
      })
      .expect(201);

    const createdUserId = createRes.body.id;

    const getRes = await request(app.getHttpServer())
      .get(`/api/v1/users/${createdUserId}`)
      .set('Authorization', `Bearer ${masterAccessToken}`)
      .expect(200);
    expect(getRes.body.assignments[0].roleCode).toBe(SYSTEM_ROLE_CODES.RECEPTION);

    const recLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: receptionEmail, password: receptionPassword, organizationSlug: orgSlug })
      .expect(200);

    const recToken = recLogin.body.tokens.accessToken;
    expect(recLogin.body.user.permissions).not.toContain(
      PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE,
    );

    await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${recToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/roles/${receptionRoleId}/permissions`)
      .set('Authorization', `Bearer ${masterAccessToken}`)
      .send({ permissionCodes: [PERMISSION_CODES.FOOD_ORDER_CANCEL_APPROVE] })
      .expect(403);

    // Cross-user logout attempt must return 403
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${recToken}`)
      .send({ refreshToken: masterRefreshToken })
      .expect(403);
  });

  it('rotates refresh token, detects reuse, revokes token family, and persists audit logs', async () => {
    const rotated = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: masterRefreshToken })
      .expect(200);

    const secondRefreshToken = rotated.body.tokens.refreshToken;
    expect(secondRefreshToken).toBeTruthy();
    expect(secondRefreshToken).not.toBe(masterRefreshToken);

    // Reuse the already-rotated first refresh token -> must trigger reuse detection & revoke family
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: masterRefreshToken })
      .expect(401);

    // The second token in the same family must now also be revoked
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: secondRefreshToken })
      .expect(401);

    const auditRes = await request(app.getHttpServer())
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${masterAccessToken}`)
      .expect(200);

    const actions = auditRes.body.items.map((item: { action: string }) => item.action);
    expect(actions).toContain('AUTH_LOGIN_SUCCESS');
    expect(actions).toContain('USER_CREATED');
    expect(actions).toContain('AUTH_REFRESH_REUSE_DETECTED');
  });

  it('enforces Phase 2 composite FKs, partial unique indexes, and financial check constraints in PostgreSQL', async () => {
    const { calculateFolioLedger, reconcileFolioBalance } = await import(
      '../src/common/utils/folio-ledger.util'
    );

    const propB = await prisma.property.create({
      data: {
        organizationId,
        name: 'Secondary Property',
        code: 'IT-02',
      },
    });

    const org2 = await prisma.organization.create({
      data: { name: 'Other Org', slug: `it-org-2-${Date.now()}` },
    });
    secondaryOrganizationId = org2.id;

    const roomTypeA = await prisma.roomType.create({
      data: {
        organizationId,
        propertyId,
        code: 'DLX',
        name: 'Deluxe',
        baseRate: '150.00',
      },
    });

    const roomA = await prisma.room.create({
      data: {
        organizationId,
        propertyId,
        roomTypeId: roomTypeA.id,
        roomNumber: '101',
      },
    });

    // 1. Composite FK must reject Room in Property B referencing RoomType from Property A
    await expect(
      prisma.$executeRaw`
        INSERT INTO rooms (id, organization_id, property_id, room_type_id, room_number, created_at, updated_at)
        VALUES (gen_random_uuid(), ${organizationId}::uuid, ${propB.id}::uuid, ${roomTypeA.id}::uuid, '201', NOW(), NOW())
      `,
    ).rejects.toThrow();

    const guestOrg1 = await prisma.guest.create({
      data: {
        organizationId,
        firstName: 'Ada',
        lastName: 'Lovelace',
        email: 'Ada@Example.com',
      },
    });

    const guestOrg2 = await prisma.guest.create({
      data: {
        organizationId: org2.id,
        firstName: 'Grace',
        lastName: 'Hopper',
        email: null,
      },
    });

    // 2. Partial unique index guests_org_email_unique_idx must reject case-insensitive duplicate email in same org
    await expect(
      prisma.guest.create({
        data: {
          organizationId,
          firstName: 'Ada2',
          lastName: 'Duplicate',
          email: 'ada@example.com',
        },
      }),
    ).rejects.toThrow();

    // Multiple guests without email are allowed
    const walkInGuest = await prisma.guest.create({
      data: {
        organizationId,
        firstName: 'Walk',
        lastName: 'In',
        email: null,
      },
    });
    expect(walkInGuest.id).toBeTruthy();

    // 3. Composite FK must reject Booking in Org 1 referencing Guest from Org 2
    await expect(
      prisma.$executeRaw`
        INSERT INTO bookings (id, organization_id, property_id, booking_number, guest_id, room_id, room_type_id, check_in_date, check_out_date, nightly_rate, created_by_user_id, created_at, updated_at)
        VALUES (gen_random_uuid(), ${organizationId}::uuid, ${propertyId}::uuid, 'BK-CROSS-ORG', ${guestOrg2.id}::uuid, ${roomA.id}::uuid, ${roomTypeA.id}::uuid, '2026-12-10', '2026-12-12', 150.00, ${masterUserId}::uuid, NOW(), NOW())
      `,
    ).rejects.toThrow();

    // 4. CHECK constraint bookings_dates_valid must reject check_out_date <= check_in_date
    await expect(
      prisma.booking.create({
        data: {
          organizationId,
          propertyId,
          bookingNumber: 'BK-BAD-DATE',
          guestId: guestOrg1.id,
          roomId: roomA.id,
          roomTypeId: roomTypeA.id,
          checkInDate: new Date('2026-12-12'),
          checkOutDate: new Date('2026-12-12'),
          nightlyRate: '150.00',
          createdByUserId: masterUserId,
        },
      }),
    ).rejects.toThrow();

    const booking = await prisma.booking.create({
      data: {
        organizationId,
        propertyId,
        bookingNumber: 'BK-0001',
        guestId: guestOrg1.id,
        roomId: roomA.id,
        roomTypeId: roomTypeA.id,
        status: 'CHECKED_IN',
        checkInDate: new Date('2026-12-10'),
        checkOutDate: new Date('2026-12-12'),
        nightlyRate: '150.00',
        createdByUserId: masterUserId,
      },
    });

    const folio = await prisma.roomFolio.create({
      data: {
        organizationId,
        propertyId,
        bookingId: booking.id,
        guestId: guestOrg1.id,
        folioNumber: 'FOL-0001',
        currency: 'USD',
        balanceSnapshot: '150.00',
      },
    });

    // 5. Partial unique index folio_line_items_dedup_idx prevents duplicate active ROOM_NIGHT charge
    const night1Ref = `${booking.id}:2026-12-10`;
    const firstItem = await prisma.folioLineItem.create({
      data: {
        organizationId,
        propertyId,
        folioId: folio.id,
        sourceType: 'ROOM_NIGHT',
        sourceReferenceId: night1Ref,
        serviceDate: new Date('2026-12-10'),
        description: 'Room 101 Night 2026-12-10',
        quantity: 1,
        unitAmount: '150.00',
        totalAmount: '150.00',
        postedByUserId: masterUserId,
      },
    });

    await expect(
      prisma.folioLineItem.create({
        data: {
          organizationId,
          propertyId,
          folioId: folio.id,
          sourceType: 'ROOM_NIGHT',
          sourceReferenceId: night1Ref,
          serviceDate: new Date('2026-12-10'),
          description: 'Duplicate Night 2026-12-10',
          quantity: 1,
          unitAmount: '150.00',
          totalAmount: '150.00',
          postedByUserId: masterUserId,
        },
      }),
    ).rejects.toThrow();

    // After voiding firstItem, re-posting with the same sourceReferenceId is permitted
    await prisma.folioLineItem.update({
      where: { id: firstItem.id },
      data: {
        isVoided: true,
        voidedByUserId: masterUserId,
        voidedAt: new Date(),
        voidReason: 'Rate correction',
      },
    });

    const replacementItem = await prisma.folioLineItem.create({
      data: {
        organizationId,
        propertyId,
        folioId: folio.id,
        sourceType: 'ROOM_NIGHT',
        sourceReferenceId: night1Ref,
        serviceDate: new Date('2026-12-10'),
        description: 'Corrected Room 101 Night 2026-12-10',
        quantity: 1,
        unitAmount: '150.00',
        totalAmount: '150.00',
        postedByUserId: masterUserId,
        reversalOfItemId: firstItem.id,
      },
    });

    // 6. Payment constraints: REFUND requires parentPaymentId, voided payment excluded from balance
    await expect(
      prisma.payment.create({
        data: {
          organizationId,
          propertyId,
          folioId: folio.id,
          receiptNumber: 'RCP-BAD-REFUND',
          idempotencyKey: 'idem-bad-refund',
          transactionType: 'REFUND',
          parentPaymentId: null,
          amount: '50.00',
          currency: 'USD',
          method: 'CASH',
          receivedByUserId: masterUserId,
        },
      }),
    ).rejects.toThrow();

    const pmt1 = await prisma.payment.create({
      data: {
        organizationId,
        propertyId,
        folioId: folio.id,
        receiptNumber: 'RCP-0001',
        idempotencyKey: 'idem-0001',
        transactionType: 'PAYMENT',
        amount: '150.00',
        currency: 'USD',
        method: 'CARD',
        receivedByUserId: masterUserId,
      },
    });

    const pmtVoided = await prisma.payment.create({
      data: {
        organizationId,
        propertyId,
        folioId: folio.id,
        receiptNumber: 'RCP-0002',
        idempotencyKey: 'idem-0002',
        transactionType: 'PAYMENT',
        amount: '25.00',
        currency: 'USD',
        method: 'CASH',
        status: 'VOIDED',
        voidedByUserId: masterUserId,
        voidedAt: new Date(),
        voidReason: 'Entered in error',
        receivedByUserId: masterUserId,
      },
    });
    expect(pmtVoided.status).toBe('VOIDED');

    const refund1 = await prisma.payment.create({
      data: {
        organizationId,
        propertyId,
        folioId: folio.id,
        receiptNumber: 'RCP-0003',
        idempotencyKey: 'idem-0003',
        transactionType: 'REFUND',
        parentPaymentId: pmt1.id,
        amount: '30.00',
        currency: 'USD',
        method: 'CARD',
        receivedByUserId: masterUserId,
      },
    });
    expect(refund1.parentPaymentId).toBe(pmt1.id);

    const items = await prisma.folioLineItem.findMany({ where: { folioId: folio.id } });
    const payments = await prisma.payment.findMany({ where: { folioId: folio.id } });
    const summary = calculateFolioLedger(items, payments);
    expect(summary.balanceDue.toFixed(2)).toBe('30.00');

    const updatedFolio = await prisma.roomFolio.update({
      where: { id: folio.id },
      data: { balanceSnapshot: summary.balanceDue },
    });
    const reconciled = reconcileFolioBalance(updatedFolio.balanceSnapshot, items, payments);
    expect(reconciled.isReconciled).toBe(true);
    expect(replacementItem.id).toBeTruthy();
  });

  it('executes Milestone 2.2 RoomsModule and GuestsModule HTTP flows against hrms-test PostgreSQL', async () => {
    const recLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: receptionEmail, password: receptionPassword, organizationSlug: orgSlug })
      .expect(200);
    const recToken = recLogin.body.tokens.accessToken;

    const superAdminRole = await prisma.role.findFirstOrThrow({
      where: { organizationId, code: SYSTEM_ROLE_CODES.SUPER_ADMIN },
    });
    const superAdminEmail = `super.${Date.now()}@test.local`;
    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${masterAccessToken}`)
      .send({
        email: superAdminEmail,
        username: `super_${Date.now()}`,
        password: 'SuperAdminPassword!123',
        firstName: 'Super',
        lastName: 'Admin',
        assignments: [{ roleId: superAdminRole.id, propertyId: null }],
      })
      .expect(201);

    const superLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        identifier: superAdminEmail,
        password: 'SuperAdminPassword!123',
        organizationSlug: orgSlug,
      })
      .expect(200);
    const superToken = superLogin.body.tokens.accessToken;

    // 1. RECEPTION cannot create room types or rooms (403)
    await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/room-types`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({ code: 'STD', name: 'Standard', baseRate: 99.5, maxOccupancy: 2 })
      .expect(403);

    // 2. SUPER_ADMIN can create RoomType & Room (PROPERTY_MANAGE + org-wide access)
    const rtRes = await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/room-types`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ code: 'STD', name: 'Standard', baseRate: 99.5, maxOccupancy: 2 })
      .expect(201);

    const roomRes = await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/rooms`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ roomTypeId: rtRes.body.id, roomNumber: '301', floor: '3' })
      .expect(201);

    // 3. Property isolation: RECEPTION assigned only to propertyId gets 403 on another property
    const otherProp = await prisma.property.create({
      data: { organizationId, name: 'Branch Two', code: `IT-B2-${Date.now()}` },
    });
    await request(app.getHttpServer())
      .get(`/api/v1/properties/${otherProp.id}/rooms`)
      .set('Authorization', `Bearer ${recToken}`)
      .expect(403);

    // 4. RECEPTION updates cleaning status & retrieves cleaning logs; SUPER_ADMIN gets 403 on cleaning & guests
    await request(app.getHttpServer())
      .patch(`/api/v1/properties/${propertyId}/rooms/${roomRes.body.id}/cleaning`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ cleaningStatus: 'DIRTY' })
      .expect(403);

    const cleanRes = await request(app.getHttpServer())
      .patch(`/api/v1/properties/${propertyId}/rooms/${roomRes.body.id}/cleaning`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({ cleaningStatus: 'DIRTY', notes: 'Checkout refresh' })
      .expect(200);
    expect(cleanRes.body.cleaningStatus).toBe('DIRTY');

    const logsRes = await request(app.getHttpServer())
      .get(`/api/v1/properties/${propertyId}/rooms/${roomRes.body.id}/cleaning-logs`)
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    expect(logsRes.body.length).toBe(1);
    expect(logsRes.body[0].previousStatus).toBe('CLEAN');
    expect(logsRes.body[0].newStatus).toBe('DIRTY');

    // 5. GuestsModule: SUPER_ADMIN blocked (403); RECEPTION creates, searches, updates, and blocks duplicate email (409)
    await request(app.getHttpServer())
      .get('/api/v1/guests')
      .set('Authorization', `Bearer ${superToken}`)
      .expect(403);

    const guestRes = await request(app.getHttpServer())
      .post('/api/v1/guests')
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        firstName: 'Marie',
        lastName: 'Curie',
        email: 'Marie.Curie@Test.Local',
        phone: '+15559990000',
        idType: 'PASSPORT',
        idNumberLast4: '4321',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/guests')
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        firstName: 'Duplicate',
        lastName: 'Email',
        email: 'marie.curie@test.local',
      })
      .expect(409);

    const searchRes = await request(app.getHttpServer())
      .get('/api/v1/guests?search=Curie')
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    expect(searchRes.body.items.some((g: { id: string }) => g.id === guestRes.body.id)).toBe(true);

    // 6. Verify AuditLog contains NO guest PII
    const guestAudits = await prisma.auditLog.findMany({
      where: { organizationId, entityType: 'Guest', entityId: guestRes.body.id },
    });
    expect(guestAudits.length).toBe(1);
    const metaText = JSON.stringify(guestAudits[0].metadata);
    expect(metaText).not.toContain('marie.curie@test.local');
    expect(metaText).not.toContain('+15559990000');
    expect(metaText).not.toContain('4321');
    expect(metaText).not.toContain('Marie');
  });

  it('executes Milestone 2.3 BookingsModule lifecycle, concurrency lock, Night 1 auto-post, and checkout override against hrms-test', async () => {
    const recLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: receptionEmail, password: receptionPassword, organizationSlug: orgSlug })
      .expect(200);
    const recToken = recLogin.body.tokens.accessToken;

    // Ensure Room 301 created in M2.2 test exists and mark it CLEAN
    const roomsListRes = await request(app.getHttpServer())
      .get(`/api/v1/properties/${propertyId}/rooms`)
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    const room301 = roomsListRes.body.find((r: { roomNumber: string }) => r.roomNumber === '301');
    expect(room301).toBeTruthy();

    const guestsRes = await request(app.getHttpServer())
      .get('/api/v1/guests?search=Curie')
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    const guestId = guestsRes.body.items[0].id;

    // 1. Availability check for Dec 10 - Dec 12 (2 nights) includes Room 301
    const availRes = await request(app.getHttpServer())
      .get(
        `/api/v1/properties/${propertyId}/rooms/availability?checkInDate=2026-12-10&checkOutDate=2026-12-12`,
      )
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    expect(availRes.body.nights).toBe(2);
    expect(availRes.body.availableRooms.some((r: { id: string }) => r.id === room301.id)).toBe(
      true,
    );

    // 2. Concurrent booking race protection: two simultaneous POST /bookings for Room 301 on overlapping dates
    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/properties/${propertyId}/bookings`)
        .set('Authorization', `Bearer ${recToken}`)
        .send({
          guestId,
          roomId: room301.id,
          checkInDate: '2026-12-10',
          checkOutDate: '2026-12-12',
          adults: 2,
        }),
      request(app.getHttpServer())
        .post(`/api/v1/properties/${propertyId}/bookings`)
        .set('Authorization', `Bearer ${recToken}`)
        .send({
          guestId,
          roomId: room301.id,
          checkInDate: '2026-12-11',
          checkOutDate: '2026-12-13',
          adults: 1,
        }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([201, 409]);
    const createdBooking = resA.status === 201 ? resA.body : resB.body;
    expect(createdBooking.status).toBe('RESERVED');
    expect(createdBooking.nights).toBe(2);

    // Adjacent non-overlapping stay starting Dec 12 (checkout day) MUST succeed
    const adjacentRes = await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/bookings`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        guestId,
        roomId: room301.id,
        checkInDate: '2026-12-12',
        checkOutDate: '2026-12-14',
      })
      .expect(201);

    // Cancel adjacent booking to verify CANCELLED lifecycle
    const cancelRes = await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/bookings/${adjacentRes.body.id}/cancel`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({ reason: 'Guest changed travel dates' })
      .expect(200);
    expect(cancelRes.body.status).toBe('CANCELLED');

    // 3. Check-in requires CLEAN/INSPECTED room (Room 301 is currently DIRTY from M2.2 test -> 409)
    await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/bookings/${createdBooking.id}/check-in`)
      .set('Authorization', `Bearer ${recToken}`)
      .expect(409);

    await request(app.getHttpServer())
      .patch(`/api/v1/properties/${propertyId}/rooms/${room301.id}/cleaning`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({ cleaningStatus: 'CLEAN' })
      .expect(200);

    // 4. Check-in succeeds, sets OCCUPIED, opens RoomFolio, and posts Night 1 charge (99.50)
    const checkInRes = await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/bookings/${createdBooking.id}/check-in`)
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    expect(checkInRes.body.status).toBe('CHECKED_IN');
    expect(checkInRes.body.room.occupancyStatus).toBe('OCCUPIED');
    expect(checkInRes.body.folio.status).toBe('OPEN');
    expect(checkInRes.body.folioLedger.totalCharges).toBe('99.50');
    expect(checkInRes.body.folioLedger.balanceDue).toBe('99.50');

    // 5. Duplicate Night 1 posting blocked (409), Night 2 succeeds (200 -> 199.00), out-of-range blocked (400)
    await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/bookings/${createdBooking.id}/post-night-charge`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({ stayDate: '2026-12-10' })
      .expect(409);

    const night2Res = await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/bookings/${createdBooking.id}/post-night-charge`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({ stayDate: '2026-12-11' })
      .expect(200);
    expect(night2Res.body.folioLedger.totalCharges).toBe('199.00');
    expect(night2Res.body.folioLedger.balanceDue).toBe('199.00');

    await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/bookings/${createdBooking.id}/post-night-charge`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({ stayDate: '2026-12-12' })
      .expect(400);

    // 6. Reception cannot checkout with unpaid balance (409) and cannot override (403)
    await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/bookings/${createdBooking.id}/check-out`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({})
      .expect(409);

    await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/bookings/${createdBooking.id}/check-out`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({ overrideUnpaidBalance: true, overrideReason: 'Attempt by reception' })
      .expect(403);

    // 7. MASTER_MANAGER overrides unpaid balance with mandatory reason -> CLOSED_WITH_BALANCE, Room VACANT+DIRTY
    const overrideRes = await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/bookings/${createdBooking.id}/check-out`)
      .set('Authorization', `Bearer ${masterAccessToken}`)
      .send({
        overrideUnpaidBalance: true,
        overrideReason: 'Corporate account settled monthly',
      })
      .expect(200);

    expect(overrideRes.body.status).toBe('CHECKED_OUT');
    expect(overrideRes.body.room.occupancyStatus).toBe('VACANT');
    expect(overrideRes.body.room.cleaningStatus).toBe('DIRTY');
    expect(overrideRes.body.folio.status).toBe('CLOSED_WITH_BALANCE');
    expect(overrideRes.body.folio.balanceSnapshot).toBe('199.00');

    const checkoutAudits = await prisma.auditLog.findMany({
      where: {
        organizationId,
        entityType: 'Booking',
        entityId: createdBooking.id,
        action: 'BOOKING_CHECKOUT_BALANCE_OVERRIDE',
      },
    });
    expect(checkoutAudits.length).toBe(1);
    const overrideMeta = JSON.stringify(checkoutAudits[0].metadata);
    expect(overrideMeta).toContain('199.00');
    expect(overrideMeta).toContain('Corporate account settled monthly');
    expect(overrideMeta).not.toContain('Marie');
    expect(overrideMeta).not.toContain('Curie');
  });

  it('executes Milestone 2.4 BillingModule charges, voids, idempotent payments, concurrent refunds, and ledger reconciliation against hrms-test', async () => {
    const recLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: receptionEmail, password: receptionPassword, organizationSlug: orgSlug })
      .expect(200);
    const recToken = recLogin.body.tokens.accessToken;

    // 1. Settle the CLOSED_WITH_BALANCE folio (199.00) from Milestone 2.3
    const closedFoliosRes = await request(app.getHttpServer())
      .get(`/api/v1/properties/${propertyId}/folios?status=CLOSED_WITH_BALANCE`)
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    expect(closedFoliosRes.body.length).toBe(1);
    const closedFolioId = closedFoliosRes.body[0].id;

    const settleRes = await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/folios/${closedFolioId}/payments`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        amount: 199.0,
        method: 'BANK_TRANSFER',
        idempotencyKey: 'idem-settle-closed-199',
        referenceNumber: 'INV-CORP-01',
      })
      .expect(201);
    expect(settleRes.body.folio.status).toBe('SETTLED');
    expect(settleRes.body.folio.ledger.balanceDue).toBe('0.00');
    expect(settleRes.body.folio.reconciliation.isReconciled).toBe(true);

    // 2. Clean Room 301, create new reservation, check in -> OPEN folio with Night 1 (99.50)
    const roomsRes = await request(app.getHttpServer())
      .get(`/api/v1/properties/${propertyId}/rooms`)
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    const room301 = roomsRes.body.find((r: { roomNumber: string }) => r.roomNumber === '301');

    await request(app.getHttpServer())
      .patch(`/api/v1/properties/${propertyId}/rooms/${room301.id}/cleaning`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({ cleaningStatus: 'CLEAN' })
      .expect(200);

    const guestsRes = await request(app.getHttpServer())
      .get('/api/v1/guests?search=Curie')
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    const guestId = guestsRes.body.items[0].id;

    const bkRes = await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/bookings`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        guestId,
        roomId: room301.id,
        checkInDate: '2026-12-20',
        checkOutDate: '2026-12-22',
      })
      .expect(201);

    const ciRes = await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/bookings/${bkRes.body.id}/check-in`)
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    const openFolioId = ciRes.body.folio.id;
    m24FolioId = openFolioId;

    // 3. Post manual charge (2 * 25.25 = 50.50) + negative adjustment (-10.00) -> 99.50 + 50.50 - 10.00 = 140.00
    const manualRes = await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/folios/${openFolioId}/charges`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        chargeType: 'MANUAL_CHARGE',
        description: 'Airport Shuttle Service',
        quantity: 2,
        unitAmount: 25.25,
      })
      .expect(201);
    expect(manualRes.body.ledger.totalCharges).toBe('150.00');
    const shuttleItemId = manualRes.body.lineItems[manualRes.body.lineItems.length - 1].id;

    const adjRes = await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/folios/${openFolioId}/charges`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        chargeType: 'ADJUSTMENT',
        description: 'Welcome Loyalty Credit',
        unitAmount: -10.0,
        reason: 'Repeat guest courtesy credit',
      })
      .expect(201);
    expect(adjRes.body.ledger.totalCharges).toBe('140.00');
    const adjItemId = adjRes.body.lineItems[adjRes.body.lineItems.length - 1].id;

    // Void the adjustment (-10.00) -> totalCharges returns to 150.00, original item preserved as voided
    const voidItemRes = await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/folios/${openFolioId}/charges/${adjItemId}/void`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({ reason: 'Entered loyalty credit on wrong folio' })
      .expect(200);
    expect(voidItemRes.body.ledger.totalCharges).toBe('150.00');
    expect(voidItemRes.body.reconciliation.isReconciled).toBe(true);
    const voidedAdj = voidItemRes.body.lineItems.find((i: { id: string }) => i.id === adjItemId);
    expect(voidedAdj.isVoided).toBe(true);
    expect(voidedAdj.voidReason).toBe('Entered loyalty credit on wrong folio');
    expect(shuttleItemId).toBeTruthy();

    // 4. Concurrent duplicate payment submission with SAME idempotencyKey -> only 1 payment created
    const [pmtA, pmtB] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/properties/${propertyId}/folios/${openFolioId}/payments`)
        .set('Authorization', `Bearer ${recToken}`)
        .send({
          amount: 150.0,
          method: 'CARD',
          idempotencyKey: 'idem-concurrent-card-150',
          referenceNumber: 'AUTH-991',
        }),
      request(app.getHttpServer())
        .post(`/api/v1/properties/${propertyId}/folios/${openFolioId}/payments`)
        .set('Authorization', `Bearer ${recToken}`)
        .send({
          amount: 150.0,
          method: 'CARD',
          idempotencyKey: 'idem-concurrent-card-150',
          referenceNumber: 'AUTH-991',
        }),
    ]);

    expect(pmtA.status).toBe(201);
    expect(pmtB.status).toBe(201);
    expect(pmtA.body.paymentId).toBe(pmtB.body.paymentId);
    expect([pmtA.body.idempotentReplay, pmtB.body.idempotentReplay].sort()).toEqual([false, true]);
    const mainPaymentId = pmtA.body.paymentId;

    // Reusing the same idempotencyKey with a different amount must return 409
    await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/folios/${openFolioId}/payments`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        amount: 99.0,
        method: 'CARD',
        idempotencyKey: 'idem-concurrent-card-150',
      })
      .expect(409);

    // 5. Partial refund (40.00 on 150.00 -> 110.00 remaining refundable, balanceDue = 40.00)
    const rfd1 = await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/payments/${mainPaymentId}/refund`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        amount: 40.0,
        method: 'CARD',
        idempotencyKey: 'idem-refund-40-partial',
        reason: 'Partial shuttle service refund',
      })
      .expect(201);
    expect(rfd1.body.folio.ledger.totalRefunds).toBe('40.00');
    expect(rfd1.body.folio.ledger.netPayments).toBe('110.00');
    expect(rfd1.body.folio.ledger.balanceDue).toBe('40.00');
    expect(rfd1.body.folio.reconciliation.isReconciled).toBe(true);

    // 6. Concurrent refund race test: two 80.00 refunds when only 110.00 remains -> [201, 409]
    const [rfdRaceA, rfdRaceB] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/properties/${propertyId}/payments/${mainPaymentId}/refund`)
        .set('Authorization', `Bearer ${recToken}`)
        .send({
          amount: 80.0,
          method: 'CARD',
          idempotencyKey: 'idem-refund-race-A',
          reason: 'Concurrent refund test A',
        }),
      request(app.getHttpServer())
        .post(`/api/v1/properties/${propertyId}/payments/${mainPaymentId}/refund`)
        .set('Authorization', `Bearer ${recToken}`)
        .send({
          amount: 80.0,
          method: 'CARD',
          idempotencyKey: 'idem-refund-race-B',
          reason: 'Concurrent refund test B',
        }),
    ]);
    expect([rfdRaceA.status, rfdRaceB.status].sort()).toEqual([201, 409]);

    // Over-refund exceeding remaining 30.00 must return 409
    await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/payments/${mainPaymentId}/refund`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        amount: 31.0,
        method: 'CARD',
        idempotencyKey: 'idem-refund-over-31',
        reason: 'Over refund attempt',
      })
      .expect(409);

    // 7. Record second CASH payment (20.00) and void it -> preserves record, excluded from balance
    const cashPmt = await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/folios/${openFolioId}/payments`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        amount: 20.0,
        method: 'CASH',
        idempotencyKey: 'idem-cash-20-to-void',
      })
      .expect(201);
    expect(cashPmt.body.folio.ledger.balanceDue).toBe('100.00');

    const voidPmtRes = await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/payments/${cashPmt.body.paymentId}/void`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({ reason: 'Cash drawer entry typo' })
      .expect(200);
    expect(voidPmtRes.body.ledger.balanceDue).toBe('120.00');
    expect(voidPmtRes.body.reconciliation.isReconciled).toBe(true);
    const voidedPmtRow = voidPmtRes.body.payments.find(
      (p: { id: string }) => p.id === cashPmt.body.paymentId,
    );
    expect(voidedPmtRow.status).toBe('VOIDED');
    expect(voidedPmtRow.voidReason).toBe('Cash drawer entry typo');
  });

  it('executes Milestone 2.5 PrintingModule server-verified print payloads without mutating database records against hrms-test', async () => {
    const recLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: receptionEmail, password: receptionPassword, organizationSlug: orgSlug })
      .expect(200);
    const recToken = recLogin.body.tokens.accessToken;

    const folioDetailRes = await request(app.getHttpServer())
      .get(`/api/v1/properties/${propertyId}/folios/${m24FolioId}`)
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);

    const cardPayment = folioDetailRes.body.payments.find(
      (p: { transactionType: string; status: string }) =>
        p.transactionType === 'PAYMENT' && p.status === 'COMPLETED',
    );
    const refundTx = folioDetailRes.body.payments.find(
      (p: { transactionType: string }) => p.transactionType === 'REFUND',
    );
    const voidedTx = folioDetailRes.body.payments.find(
      (p: { status: string }) => p.status === 'VOIDED',
    );

    // Snapshot DB counts before print calls to prove zero DB writes occur during printing
    const beforeCounts = await Promise.all([
      prisma.booking.count({ where: { organizationId } }),
      prisma.roomFolio.count({ where: { organizationId } }),
      prisma.folioLineItem.count({ where: { organizationId } }),
      prisma.payment.count({ where: { organizationId } }),
      prisma.auditLog.count({ where: { organizationId } }),
    ]);

    // 1. Guest Registration Card
    const regRes = await request(app.getHttpServer())
      .get(`/api/v1/properties/${propertyId}/print/registration/${folioDetailRes.body.booking.id}`)
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    expect(regRes.body.documentType).toBe('GUEST_REGISTRATION_CARD');
    expect(regRes.body.booking.nights).toBe(2);
    expect(regRes.body.booking.estimatedRoomTotal).toBe('199.00');
    expect(regRes.body.guest.maskedIdNumber).toBe('****4321');
    expect(regRes.body.room.roomNumber).toBe('301');

    // 2. Folio Statement (server-verified charges, voided adjustment, payments, refunds, voided cash)
    const stmtRes = await request(app.getHttpServer())
      .get(`/api/v1/properties/${propertyId}/print/folio/${m24FolioId}`)
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    expect(stmtRes.body.documentType).toBe('FOLIO_STATEMENT');
    expect(stmtRes.body.summary.openingBalance).toBe('0.00');
    expect(stmtRes.body.summary.totalCharges).toBe('150.00');
    expect(stmtRes.body.summary.totalPayments).toBe('150.00');
    expect(stmtRes.body.summary.totalRefunds).toBe('120.00');
    expect(stmtRes.body.summary.netPayments).toBe('30.00');
    expect(stmtRes.body.summary.outstandingBalance).toBe('120.00');
    expect(stmtRes.body.summary.isReconciled).toBe(true);
    expect(stmtRes.body.lineItems.some((i: { isVoided: boolean }) => i.isVoided)).toBe(true);

    // 3. Payment Receipt (original payment with linked refunds)
    const pmtReceiptRes = await request(app.getHttpServer())
      .get(`/api/v1/properties/${propertyId}/print/receipt/${cardPayment.id}`)
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    expect(pmtReceiptRes.body.documentType).toBe('PAYMENT_RECEIPT');
    expect(pmtReceiptRes.body.payment.amount).toBe('150.00');
    expect(pmtReceiptRes.body.linkedRefunds.length).toBe(2);
    expect(pmtReceiptRes.body.refundSummary.refundedAmount).toBe('120.00');
    expect(pmtReceiptRes.body.refundSummary.remainingRefundableAmount).toBe('30.00');

    // 4. Refund Receipt (references parentPayment) & Voided Receipt (preserves VOIDED status + reason)
    const rfdReceiptRes = await request(app.getHttpServer())
      .get(`/api/v1/properties/${propertyId}/print/receipt/${refundTx.id}`)
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    expect(rfdReceiptRes.body.payment.transactionType).toBe('REFUND');
    expect(rfdReceiptRes.body.parentPayment.receiptNumber).toBe(cardPayment.receiptNumber);

    const voidReceiptRes = await request(app.getHttpServer())
      .get(`/api/v1/properties/${propertyId}/print/receipt/${voidedTx.id}`)
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    expect(voidReceiptRes.body.payment.status).toBe('VOIDED');
    expect(voidReceiptRes.body.payment.voidReason).toBe('Cash drawer entry typo');

    // 5. Cross-property denial (403) and wrong-property entity reference (404)
    const otherProps = await prisma.property.findMany({
      where: { organizationId, id: { not: propertyId } },
    });
    const otherPropId = otherProps[0].id;
    await request(app.getHttpServer())
      .get(`/api/v1/properties/${otherPropId}/print/folio/${m24FolioId}`)
      .set('Authorization', `Bearer ${recToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/properties/${otherPropId}/print/folio/${m24FolioId}`)
      .set('Authorization', `Bearer ${masterAccessToken}`)
      .expect(404);

    // Confirm zero database writes occurred during all print calls
    const afterCounts = await Promise.all([
      prisma.booking.count({ where: { organizationId } }),
      prisma.roomFolio.count({ where: { organizationId } }),
      prisma.folioLineItem.count({ where: { organizationId } }),
      prisma.payment.count({ where: { organizationId } }),
      prisma.auditLog.count({ where: { organizationId } }),
    ]);
    expect(afterCounts).toEqual(beforeCounts);
  });
});
