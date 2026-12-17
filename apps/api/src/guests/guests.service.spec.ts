import { ConflictException, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { GuestsService } from './guests.service';

describe('GuestsService', () => {
  let service: GuestsService;
  let prismaMock: any;
  let auditMock: any;

  const orgId = 'org-1';
  const actorId = 'user-1';

  beforeEach(() => {
    prismaMock = {
      guest: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      $transaction: jest.fn(async (cb) => cb(prismaMock)),
    };
    auditMock = { log: jest.fn().mockResolvedValue(undefined) };

    service = new GuestsService(
      prismaMock as unknown as PrismaService,
      auditMock as unknown as AuditService,
    );
  });

  it('creates guest and records PII-free audit log metadata', async () => {
    prismaMock.guest.findFirst.mockResolvedValue(null);
    prismaMock.guest.create.mockResolvedValue({
      id: 'guest-1',
      organizationId: orgId,
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@example.com',
      phone: '+15551234567',
      idType: 'PASSPORT',
      idNumberLast4: '9876',
    });

    const created = await service.createGuest(orgId, actorId, {
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ADA@EXAMPLE.COM',
      phone: '+15551234567',
      idType: 'PASSPORT',
      idNumberLast4: '9876',
    });

    expect(created.id).toBe('guest-1');
    const auditCall = auditMock.log.mock.calls[0][0];
    expect(auditCall.action).toBe('GUEST_CREATED');
    const serializedMeta = JSON.stringify(auditCall.metadata);
    expect(serializedMeta).not.toContain('ada@example.com');
    expect(serializedMeta).not.toContain('+15551234567');
    expect(serializedMeta).not.toContain('9876');
    expect(serializedMeta).not.toContain('Ada');
    expect(serializedMeta).not.toContain('Lovelace');
  });

  it('rejects duplicate guest email within the same organization', async () => {
    prismaMock.guest.findFirst.mockResolvedValue({ id: 'existing-guest' });

    await expect(
      service.createGuest(orgId, actorId, {
        firstName: 'Ada',
        lastName: 'Lovelace',
        email: 'ada@example.com',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('throws NotFoundException when getting a guest outside organization', async () => {
    prismaMock.guest.findFirst.mockResolvedValue(null);

    await expect(service.getGuest(orgId, 'guest-other-org')).rejects.toThrow(NotFoundException);
  });
});
