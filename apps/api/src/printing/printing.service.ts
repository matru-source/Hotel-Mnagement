import { Injectable, NotFoundException } from '@nestjs/common';
import { PaymentStatus, PaymentTransactionType, Prisma } from '@prisma/client';
import {
  calculateFolioLedger,
  reconcileFolioBalance,
} from '../common/utils/folio-ledger.util';
import { calculateStayNightsFromDates } from '../common/utils/room-night.util';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PrintingService {
  constructor(private readonly prisma: PrismaService) {}

  async getRegistrationCard(organizationId: string, propertyId: string, bookingId: string) {
    const booking = await this.prisma.booking.findFirst({
      where: { id: bookingId, organizationId, propertyId },
      include: {
        property: {
          select: {
            id: true,
            name: true,
            code: true,
            address: true,
            phone: true,
            email: true,
            currency: true,
            timezone: true,
          },
        },
        room: {
          select: { roomNumber: true, floor: true },
        },
        roomType: {
          select: { code: true, name: true },
        },
        guest: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            nationality: true,
            idType: true,
            idNumberLast4: true,
            phone: true,
            email: true,
          },
        },
        createdBy: {
          select: { firstName: true, lastName: true },
        },
        checkedInBy: {
          select: { firstName: true, lastName: true },
        },
      },
    });

    if (!booking) {
      throw new NotFoundException('Booking not found in this property');
    }

    const checkInDate = booking.checkInDate.toISOString().slice(0, 10);
    const checkOutDate = booking.checkOutDate.toISOString().slice(0, 10);
    const stay = calculateStayNightsFromDates(checkInDate, checkOutDate);
    const nightlyRate = booking.nightlyRate.toDecimalPlaces(2);
    const estimatedRoomTotal = nightlyRate.mul(stay.nights).toDecimalPlaces(2);

    return {
      documentType: 'GUEST_REGISTRATION_CARD' as const,
      generatedAt: new Date().toISOString(),
      property: booking.property,
      booking: {
        id: booking.id,
        bookingNumber: booking.bookingNumber,
        status: booking.status,
        checkInDate,
        checkOutDate,
        nights: stay.nights,
        adults: booking.adults,
        children: booking.children,
        nightlyRate: nightlyRate.toFixed(2),
        estimatedRoomTotal: estimatedRoomTotal.toFixed(2),
        specialRequests: booking.specialRequests,
        checkedInAt: booking.checkedInAt ? booking.checkedInAt.toISOString() : null,
        checkedOutAt: booking.checkedOutAt ? booking.checkedOutAt.toISOString() : null,
        preparedBy: booking.createdBy
          ? `${booking.createdBy.firstName} ${booking.createdBy.lastName}`
          : 'Online Web Reservation',
        checkedInBy: booking.checkedInBy
          ? `${booking.checkedInBy.firstName} ${booking.checkedInBy.lastName}`
          : null,
      },
      room: {
        roomNumber: booking.room.roomNumber,
        floor: booking.room.floor,
        roomTypeCode: booking.roomType.code,
        roomTypeName: booking.roomType.name,
      },
      guest: {
        id: booking.guest.id,
        fullName: `${booking.guest.firstName} ${booking.guest.lastName}`,
        nationality: booking.guest.nationality,
        idType: booking.guest.idType,
        maskedIdNumber: booking.guest.idNumberLast4
          ? `****${booking.guest.idNumberLast4}`
          : null,
        phone: booking.guest.phone,
        email: booking.guest.email,
      },
    };
  }

  async getFolioStatement(organizationId: string, propertyId: string, folioId: string) {
    const folio = await this.prisma.roomFolio.findFirst({
      where: { id: folioId, organizationId, propertyId },
      include: {
        property: {
          select: {
            id: true,
            name: true,
            code: true,
            address: true,
            phone: true,
            email: true,
            currency: true,
            timezone: true,
          },
        },
        booking: {
          select: {
            id: true,
            bookingNumber: true,
            status: true,
            checkInDate: true,
            checkOutDate: true,
            room: { select: { roomNumber: true, floor: true } },
            roomType: { select: { code: true, name: true } },
          },
        },
        guest: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            phone: true,
            email: true,
          },
        },
        checkoutOverrideBy: {
          select: { firstName: true, lastName: true },
        },
        lineItems: {
          orderBy: { postedAt: 'asc' },
          include: {
            postedBy: { select: { firstName: true, lastName: true } },
            voidedBy: { select: { firstName: true, lastName: true } },
          },
        },
        payments: {
          orderBy: { paidAt: 'asc' },
          include: {
            receivedBy: { select: { firstName: true, lastName: true } },
            voidedBy: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });

    if (!folio) {
      throw new NotFoundException('Room folio not found in this property');
    }

    const ledger = calculateFolioLedger(folio.lineItems, folio.payments);
    const reconciliation = reconcileFolioBalance(
      folio.balanceSnapshot,
      folio.lineItems,
      folio.payments,
    );

    const checkInDate = folio.booking.checkInDate.toISOString().slice(0, 10);
    const checkOutDate = folio.booking.checkOutDate.toISOString().slice(0, 10);

    return {
      documentType: 'FOLIO_STATEMENT' as const,
      generatedAt: new Date().toISOString(),
      property: folio.property,
      folio: {
        id: folio.id,
        folioNumber: folio.folioNumber,
        status: folio.status,
        currency: folio.currency,
        openedAt: folio.openedAt.toISOString(),
        closedAt: folio.closedAt ? folio.closedAt.toISOString() : null,
        openingBalance: '0.00',
        closingBalance: ledger.balanceDue.toFixed(2),
        outstandingBalance: ledger.balanceDue.toFixed(2),
        checkoutOverrideReason: folio.checkoutOverrideReason,
        checkoutOverrideBy: folio.checkoutOverrideBy
          ? `${folio.checkoutOverrideBy.firstName} ${folio.checkoutOverrideBy.lastName}`
          : null,
      },
      booking: {
        id: folio.booking.id,
        bookingNumber: folio.booking.bookingNumber,
        status: folio.booking.status,
        checkInDate,
        checkOutDate,
        roomNumber: folio.booking.room.roomNumber,
        floor: folio.booking.room.floor,
        roomTypeCode: folio.booking.roomType.code,
        roomTypeName: folio.booking.roomType.name,
      },
      guest: {
        id: folio.guest.id,
        fullName: `${folio.guest.firstName} ${folio.guest.lastName}`,
        phone: folio.guest.phone,
        email: folio.guest.email,
      },
      lineItems: folio.lineItems.map((item) => ({
        id: item.id,
        postedAt: item.postedAt.toISOString(),
        serviceDate: item.serviceDate ? item.serviceDate.toISOString().slice(0, 10) : null,
        sourceType: item.sourceType,
        description: item.description,
        quantity: item.quantity,
        unitAmount: item.unitAmount.toFixed(2),
        totalAmount: item.totalAmount.toFixed(2),
        postedBy: `${item.postedBy.firstName} ${item.postedBy.lastName}`,
        isVoided: item.isVoided,
        voidReason: item.voidReason,
        voidedAt: item.voidedAt ? item.voidedAt.toISOString() : null,
        voidedBy: item.voidedBy
          ? `${item.voidedBy.firstName} ${item.voidedBy.lastName}`
          : null,
      })),
      payments: folio.payments.map((pmt) => ({
        id: pmt.id,
        receiptNumber: pmt.receiptNumber,
        transactionType: pmt.transactionType,
        parentPaymentId: pmt.parentPaymentId,
        method: pmt.method,
        amount: pmt.amount.toFixed(2),
        currency: pmt.currency,
        status: pmt.status,
        referenceNumber: pmt.referenceNumber,
        notes: pmt.notes,
        paidAt: pmt.paidAt.toISOString(),
        receivedBy: `${pmt.receivedBy.firstName} ${pmt.receivedBy.lastName}`,
        voidReason: pmt.voidReason,
        voidedAt: pmt.voidedAt ? pmt.voidedAt.toISOString() : null,
        voidedBy: pmt.voidedBy
          ? `${pmt.voidedBy.firstName} ${pmt.voidedBy.lastName}`
          : null,
      })),
      summary: {
        openingBalance: '0.00',
        totalCharges: ledger.totalCharges.toFixed(2),
        totalPayments: ledger.totalPayments.toFixed(2),
        totalRefunds: ledger.totalRefunds.toFixed(2),
        netPayments: ledger.netPayments.toFixed(2),
        outstandingBalance: ledger.balanceDue.toFixed(2),
        isReconciled: reconciliation.isReconciled,
      },
    };
  }

  async getPaymentReceipt(organizationId: string, propertyId: string, paymentId: string) {
    const payment = await this.prisma.payment.findFirst({
      where: { id: paymentId, organizationId, propertyId },
      include: {
        property: {
          select: {
            id: true,
            name: true,
            code: true,
            address: true,
            phone: true,
            email: true,
            currency: true,
            timezone: true,
          },
        },
        receivedBy: { select: { firstName: true, lastName: true } },
        voidedBy: { select: { firstName: true, lastName: true } },
        parentPayment: {
          select: {
            id: true,
            receiptNumber: true,
            amount: true,
            currency: true,
            method: true,
            status: true,
            paidAt: true,
          },
        },
        refunds: {
          orderBy: { paidAt: 'asc' },
          select: {
            id: true,
            receiptNumber: true,
            amount: true,
            currency: true,
            method: true,
            status: true,
            notes: true,
            paidAt: true,
          },
        },
        folio: {
          include: {
            booking: {
              select: {
                bookingNumber: true,
                room: { select: { roomNumber: true } },
              },
            },
            guest: {
              select: { id: true, firstName: true, lastName: true },
            },
            lineItems: {
              select: { totalAmount: true, isVoided: true },
            },
            payments: {
              select: { amount: true, transactionType: true, status: true },
            },
          },
        },
      },
    });

    if (!payment) {
      throw new NotFoundException('Payment record not found in this property');
    }

    const folioLedger = calculateFolioLedger(payment.folio.lineItems, payment.folio.payments);

    let completedRefundedSum = new Prisma.Decimal(0);
    for (const r of payment.refunds) {
      if (r.status === PaymentStatus.COMPLETED) {
        completedRefundedSum = completedRefundedSum.plus(r.amount);
      }
    }

    const remainingRefundable =
      payment.transactionType === PaymentTransactionType.PAYMENT &&
      payment.status === PaymentStatus.COMPLETED
        ? payment.amount.minus(completedRefundedSum).toDecimalPlaces(2)
        : new Prisma.Decimal(0);

    return {
      documentType: 'PAYMENT_RECEIPT' as const,
      generatedAt: new Date().toISOString(),
      property: payment.property,
      payment: {
        id: payment.id,
        receiptNumber: payment.receiptNumber,
        transactionType: payment.transactionType,
        amount: payment.amount.toFixed(2),
        currency: payment.currency,
        method: payment.method,
        status: payment.status,
        referenceNumber: payment.referenceNumber,
        notes: payment.notes,
        paidAt: payment.paidAt.toISOString(),
        receivedBy: `${payment.receivedBy.firstName} ${payment.receivedBy.lastName}`,
        voidedAt: payment.voidedAt ? payment.voidedAt.toISOString() : null,
        voidReason: payment.voidReason,
        voidedBy: payment.voidedBy
          ? `${payment.voidedBy.firstName} ${payment.voidedBy.lastName}`
          : null,
      },
      parentPayment: payment.parentPayment
        ? {
            id: payment.parentPayment.id,
            receiptNumber: payment.parentPayment.receiptNumber,
            amount: payment.parentPayment.amount.toFixed(2),
            currency: payment.parentPayment.currency,
            method: payment.parentPayment.method,
            status: payment.parentPayment.status,
            paidAt: payment.parentPayment.paidAt.toISOString(),
          }
        : null,
      linkedRefunds: payment.refunds.map((r) => ({
        id: r.id,
        receiptNumber: r.receiptNumber,
        amount: r.amount.toFixed(2),
        currency: r.currency,
        method: r.method,
        status: r.status,
        reason: r.notes,
        paidAt: r.paidAt.toISOString(),
      })),
      refundSummary: {
        refundedAmount: completedRefundedSum.toDecimalPlaces(2).toFixed(2),
        remainingRefundableAmount: remainingRefundable.toFixed(2),
      },
      folio: {
        id: payment.folio.id,
        folioNumber: payment.folio.folioNumber,
        status: payment.folio.status,
        currency: payment.folio.currency,
        bookingNumber: payment.folio.booking.bookingNumber,
        roomNumber: payment.folio.booking.room.roomNumber,
        guestName: `${payment.folio.guest.firstName} ${payment.folio.guest.lastName}`,
        outstandingBalance: folioLedger.balanceDue.toFixed(2),
      },
    };
  }
}
