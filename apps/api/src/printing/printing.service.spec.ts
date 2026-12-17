import { NotFoundException } from '@nestjs/common';
import { BookingStatus, FolioStatus, PaymentMethod, PaymentStatus, PaymentTransactionType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PrintingService } from './printing.service';

describe('PrintingService', () => {
  let service: PrintingService;
  let prismaMock: any;

  const orgId = 'org-1';
  const propId = 'prop-1';

  beforeEach(() => {
    prismaMock = {
      booking: { findFirst: jest.fn() },
      roomFolio: { findFirst: jest.fn() },
      payment: { findFirst: jest.fn() },
    };
    service = new PrintingService(prismaMock as unknown as PrismaService);
  });

  it('generates server-verified registration card without exposing raw IDs', async () => {
    prismaMock.booking.findFirst.mockResolvedValue({
      id: 'bk-1',
      bookingNumber: 'BK-20261210-AA11BB',
      status: BookingStatus.CHECKED_IN,
      checkInDate: new Date('2026-12-10T00:00:00.000Z'),
      checkOutDate: new Date('2026-12-12T00:00:00.000Z'),
      adults: 2,
      children: 0,
      nightlyRate: new Prisma.Decimal('125.00'),
      specialRequests: 'Late checkout',
      checkedInAt: new Date('2026-12-10T14:00:00.000Z'),
      checkedOutAt: null,
      property: {
        id: propId,
        name: 'Grand Horizon Hotel',
        code: 'GHH-01',
        address: '100 Ocean Blvd',
        phone: '+15550001111',
        email: 'desk@hotel.test',
        currency: 'USD',
        timezone: 'UTC',
      },
      room: { roomNumber: '204', floor: '2' },
      roomType: { code: 'DLX', name: 'Deluxe King' },
      guest: {
        id: 'guest-1',
        firstName: 'Ada',
        lastName: 'Lovelace',
        nationality: 'UK',
        idType: 'PASSPORT',
        idNumberLast4: '9876',
        phone: '+15551112222',
        email: 'ada@example.com',
      },
      createdBy: { firstName: 'Sam', lastName: 'Desk' },
      checkedInBy: { firstName: 'Sam', lastName: 'Desk' },
    });

    const card = await service.getRegistrationCard(orgId, propId, 'bk-1');
    expect(card.documentType).toBe('GUEST_REGISTRATION_CARD');
    expect(card.booking.nights).toBe(2);
    expect(card.booking.estimatedRoomTotal).toBe('250.00');
    expect(card.guest.maskedIdNumber).toBe('****9876');
  });

  it('renders Online Web Reservation when createdBy is null', async () => {
    prismaMock.booking.findFirst.mockResolvedValue({
      id: 'bk-web',
      bookingNumber: 'BK-20261210-WEB1',
      status: BookingStatus.RESERVED,
      checkInDate: new Date('2026-12-10T00:00:00.000Z'),
      checkOutDate: new Date('2026-12-12T00:00:00.000Z'),
      adults: 2,
      children: 0,
      nightlyRate: new Prisma.Decimal('125.00'),
      specialRequests: null,
      checkedInAt: null,
      checkedOutAt: null,
      property: {
        id: propId,
        name: 'Grand Horizon Hotel',
        code: 'GHH-01',
        address: '100 Ocean Blvd',
        phone: '+15550001111',
        email: 'desk@hotel.test',
        currency: 'USD',
        timezone: 'UTC',
      },
      room: { roomNumber: '204', floor: '2' },
      roomType: { code: 'DLX', name: 'Deluxe King' },
      guest: {
        id: 'guest-1',
        firstName: 'Ada',
        lastName: 'Lovelace',
        nationality: null,
        idType: null,
        idNumberLast4: null,
        phone: '+15551112222',
        email: 'ada@example.com',
      },
      createdBy: null,
      checkedInBy: null,
    });

    const card = await service.getRegistrationCard(orgId, propId, 'bk-web');
    expect(card.booking.preparedBy).toBe('Online Web Reservation');
  });

  it('throws NotFoundException when booking/folio/payment is missing in property scope', async () => {
    prismaMock.booking.findFirst.mockResolvedValue(null);
    prismaMock.roomFolio.findFirst.mockResolvedValue(null);
    prismaMock.payment.findFirst.mockResolvedValue(null);

    await expect(service.getRegistrationCard(orgId, propId, 'missing')).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.getFolioStatement(orgId, propId, 'missing')).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.getPaymentReceipt(orgId, propId, 'missing')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('computes server-verified folio statement including voids and linked refunds', async () => {
    prismaMock.roomFolio.findFirst.mockResolvedValue({
      id: 'folio-1',
      folioNumber: 'FOL-20261210-112233',
      status: FolioStatus.OPEN,
      currency: 'USD',
      balanceSnapshot: new Prisma.Decimal('100.00'),
      openedAt: new Date('2026-12-10T14:00:00.000Z'),
      closedAt: null,
      checkoutOverrideReason: null,
      checkoutOverrideBy: null,
      property: {
        id: propId,
        name: 'Grand Horizon Hotel',
        code: 'GHH-01',
        address: null,
        phone: null,
        email: null,
        currency: 'USD',
        timezone: 'UTC',
      },
      booking: {
        id: 'bk-1',
        bookingNumber: 'BK-1',
        status: BookingStatus.CHECKED_IN,
        checkInDate: new Date('2026-12-10T00:00:00.000Z'),
        checkOutDate: new Date('2026-12-12T00:00:00.000Z'),
        room: { roomNumber: '204', floor: '2' },
        roomType: { code: 'DLX', name: 'Deluxe King' },
      },
      guest: {
        id: 'guest-1',
        firstName: 'Ada',
        lastName: 'Lovelace',
        phone: null,
        email: null,
      },
      lineItems: [
        {
          id: 'li-1',
          postedAt: new Date('2026-12-10T14:00:00.000Z'),
          serviceDate: new Date('2026-12-10T00:00:00.000Z'),
          sourceType: 'ROOM_NIGHT',
          description: 'Room 204 Night 1',
          quantity: 1,
          unitAmount: new Prisma.Decimal('150.00'),
          totalAmount: new Prisma.Decimal('150.00'),
          postedBy: { firstName: 'Sam', lastName: 'Desk' },
          isVoided: false,
          voidReason: null,
          voidedAt: null,
          voidedBy: null,
        },
        {
          id: 'li-2',
          postedAt: new Date('2026-12-10T15:00:00.000Z'),
          serviceDate: null,
          sourceType: 'MANUAL_CHARGE',
          description: 'Erroneous charge',
          quantity: 1,
          unitAmount: new Prisma.Decimal('25.00'),
          totalAmount: new Prisma.Decimal('25.00'),
          postedBy: { firstName: 'Sam', lastName: 'Desk' },
          isVoided: true,
          voidReason: 'Wrong room',
          voidedAt: new Date('2026-12-10T15:05:00.000Z'),
          voidedBy: { firstName: 'Sam', lastName: 'Desk' },
        },
      ],
      payments: [
        {
          id: 'p-1',
          receiptNumber: 'RCP-1',
          transactionType: PaymentTransactionType.PAYMENT,
          parentPaymentId: null,
          method: PaymentMethod.CARD,
          amount: new Prisma.Decimal('100.00'),
          currency: 'USD',
          status: PaymentStatus.COMPLETED,
          referenceNumber: 'AUTH-1',
          notes: null,
          paidAt: new Date('2026-12-10T16:00:00.000Z'),
          receivedBy: { firstName: 'Sam', lastName: 'Desk' },
          voidReason: null,
          voidedAt: null,
          voidedBy: null,
        },
        {
          id: 'p-2',
          receiptNumber: 'RFD-1',
          transactionType: PaymentTransactionType.REFUND,
          parentPaymentId: 'p-1',
          method: PaymentMethod.CARD,
          amount: new Prisma.Decimal('50.00'),
          currency: 'USD',
          status: PaymentStatus.COMPLETED,
          referenceNumber: null,
          notes: 'Partial refund',
          paidAt: new Date('2026-12-10T17:00:00.000Z'),
          receivedBy: { firstName: 'Sam', lastName: 'Desk' },
          voidReason: null,
          voidedAt: null,
          voidedBy: null,
        },
      ],
    });

    const stmt = await service.getFolioStatement(orgId, propId, 'folio-1');
    expect(stmt.summary.totalCharges).toBe('150.00');
    expect(stmt.summary.totalPayments).toBe('100.00');
    expect(stmt.summary.totalRefunds).toBe('50.00');
    expect(stmt.summary.netPayments).toBe('50.00');
    expect(stmt.summary.outstandingBalance).toBe('100.00');
    expect(stmt.summary.isReconciled).toBe(true);
    expect(stmt.lineItems).toHaveLength(2);
    expect(stmt.payments).toHaveLength(2);
  });
});
