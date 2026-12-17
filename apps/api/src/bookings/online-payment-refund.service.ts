import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  BookingPaymentEventType,
  BookingPaymentRefundStatus,
  BookingPaymentStatus,
  Prisma,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import {
  isUniqueConstraintViolation,
  lockAttemptsForGroupAsc,
  lockBookingGroupRow,
  lockBookingsForGroupAsc,
  lockRoomsAsc,
  runWithLockRetry,
  StaleBookingRoomLockError,
} from '../common/utils/booking-locks.util';
import { PaymentGatewayService } from '../payment-gateway/payment-gateway.service';
import { PrismaService } from '../prisma/prisma.service';
import { RequestOnlinePaymentRefundDto } from './dto/online-refund.dto';

@Injectable()
export class OnlinePaymentRefundService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly paymentGateway: PaymentGatewayService,
  ) {}

  async listPropertyOnlinePayments(organizationId: string, propertyId: string) {
    const attempts = await this.prisma.bookingPaymentAttempt.findMany({
      where: { organizationId, propertyId },
      orderBy: [{ createdAt: 'desc' }],
      take: 100,
      include: {
        bookingGroup: {
          select: {
            id: true,
            groupReference: true,
            roomCount: true,
            totalAmount: true,
            currency: true,
            guest: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
              },
            },
          },
        },
        refunds: {
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    return attempts.map((a) => ({
      ...a,
      amount: a.amount.toFixed(2),
      capturedAmount: a.capturedAmount ? a.capturedAmount.toFixed(2) : null,
      refundedAmount: a.refundedAmount.toFixed(2),
      remainingRefundableAmount: a.capturedAmount
        ? a.capturedAmount.minus(a.refundedAmount).toDecimalPlaces(2).toFixed(2)
        : '0.00',
      bookingGroup: {
        ...a.bookingGroup,
        totalAmount: a.bookingGroup.totalAmount.toFixed(2),
      },
      refunds: a.refunds.map((r) => ({
        ...r,
        amount: r.amount.toFixed(2),
      })),
    }));
  }

  /**
   * Staff-initiated gateway refund for an online BookingPaymentAttempt in REFUND_REQUIRED status.
   * Never marks CONFIRMED or REFUNDED unless the configured gateway confirms the refund;
   * API timeouts leave the refund record PENDING (and attempt REFUND_REQUIRED) with its
   * preserved idempotencyKey for safe reconciliation.
   */
  async requestRefund(
    organizationId: string,
    propertyId: string,
    attemptId: string,
    actorUserId: string,
    dto: RequestOnlinePaymentRefundDto,
  ) {
    // Must fail fast with 503 if no real gateway is configured
    if (!this.paymentGateway.isConfigured()) {
      await this.paymentGateway.refundPayment({
        refundId: attemptId,
        providerPaymentId: '',
        amount: '0.00',
        currency: 'USD',
        reason: dto.reason,
        idempotencyKey: dto.idempotencyKey,
      });
      throw new ServiceUnavailableException('Online payment gateway is not configured');
    }

    const idempotencyKey = dto.idempotencyKey.trim();
    const reason = dto.reason.trim();

    // Short DB transaction #1: validate, check idempotency & refundable bounds, reserve PENDING refund row
    const reservation = await runWithLockRetry(async () => {
      const preAttempt = await this.prisma.bookingPaymentAttempt.findFirst({
        where: { id: attemptId, organizationId, propertyId },
        select: { id: true, bookingGroupId: true },
      });
      if (!preAttempt) {
        throw new NotFoundException('Online payment attempt not found in this property');
      }

      const preChildren = await this.prisma.booking.findMany({
        where: { bookingGroupId: preAttempt.bookingGroupId, organizationId, propertyId },
        select: { roomId: true },
      });
      const preRoomIds = Array.from(new Set(preChildren.map((c) => c.roomId))).sort();

      return this.prisma.$transaction(async (tx) => {
        await lockRoomsAsc(tx, organizationId, propertyId, preRoomIds);
        const group = await lockBookingGroupRow(
          tx,
          organizationId,
          propertyId,
          preAttempt.bookingGroupId,
        );
        if (!group) {
          throw new NotFoundException('Booking group not found');
        }

        const lockedBookings = await lockBookingsForGroupAsc(
          tx,
          organizationId,
          propertyId,
          group.id,
        );
        const lockedRoomIds = Array.from(new Set(lockedBookings.map((b) => b.room_id))).sort();
        if (
          lockedRoomIds.length !== preRoomIds.length ||
          lockedRoomIds.some((id, idx) => id !== preRoomIds[idx])
        ) {
          throw new StaleBookingRoomLockError();
        }

        const lockedAttempts = await lockAttemptsForGroupAsc(
          tx,
          organizationId,
          propertyId,
          group.id,
        );
        const attempt = lockedAttempts.find((a) => a.id === attemptId);
        if (!attempt) {
          throw new NotFoundException('Payment attempt not found');
        }

        // Idempotent replay check on (propertyId, idempotencyKey)
        const existingRefundByKey = await tx.bookingPaymentRefund.findUnique({
          where: {
            propertyId_idempotencyKey: {
              propertyId,
              idempotencyKey,
            },
          },
        });
        if (existingRefundByKey) {
          if (existingRefundByKey.attemptId !== attemptId) {
            throw new ConflictException(
              'Refund idempotency key already used for a different payment attempt',
            );
          }
          return {
            replay: true as const,
            refundRecord: existingRefundByKey,
            providerPaymentId: attempt.provider_payment_id ?? '',
          };
        }

        if (attempt.status !== BookingPaymentStatus.REFUND_REQUIRED) {
          throw new ConflictException(
            `Only REFUND_REQUIRED payment attempts can be refunded (current status: ${attempt.status})`,
          );
        }

        if (!attempt.provider_payment_id || !attempt.captured_amount || !attempt.captured_currency) {
          throw new ConflictException(
            'Payment attempt lacks verified captured payment evidence required for refund',
          );
        }

        // Lock existing refund rows for this attempt to compute remaining refundable safely
        const existingRefunds = await tx.$queryRaw<
          Array<{ id: string; amount: Prisma.Decimal; status: BookingPaymentRefundStatus }>
        >`
          SELECT id, amount, status
          FROM booking_payment_refunds
          WHERE attempt_id = ${attemptId}::uuid
            AND organization_id = ${organizationId}::uuid
            AND property_id = ${propertyId}::uuid
          ORDER BY id ASC
          FOR UPDATE
        `;

        const capturedCap = new Prisma.Decimal(attempt.captured_amount).toDecimalPlaces(2);
        let confirmedSum = new Prisma.Decimal(0);
        let pendingSum = new Prisma.Decimal(0);
        for (const r of existingRefunds) {
          if (r.status === BookingPaymentRefundStatus.CONFIRMED) {
            confirmedSum = confirmedSum.plus(r.amount);
          } else if (r.status === BookingPaymentRefundStatus.PENDING) {
            pendingSum = pendingSum.plus(r.amount);
          }
        }

        const remainingAvailable = capturedCap
          .minus(confirmedSum)
          .minus(pendingSum)
          .toDecimalPlaces(2);

        if (remainingAvailable.lessThanOrEqualTo(0)) {
          throw new ConflictException(
            'No remaining refundable balance is available (refund already pending or completed)',
          );
        }

        const requestedAmount =
          dto.amount !== undefined
            ? new Prisma.Decimal(dto.amount).toDecimalPlaces(2)
            : remainingAvailable;

        if (requestedAmount.lessThanOrEqualTo(0)) {
          throw new BadRequestException('Refund amount must be greater than 0');
        }
        if (requestedAmount.greaterThan(remainingAvailable)) {
          throw new ConflictException(
            `Requested refund (${requestedAmount.toFixed(2)}) exceeds remaining refundable balance (${remainingAvailable.toFixed(2)})`,
          );
        }

        const refundRecord = await tx.bookingPaymentRefund.create({
          data: {
            organizationId,
            propertyId,
            bookingGroupId: group.id,
            attemptId,
            idempotencyKey,
            provider: attempt.provider,
            amount: requestedAmount,
            currency: attempt.captured_currency,
            status: BookingPaymentRefundStatus.PENDING,
            reason,
            requestedByUserId: actorUserId,
          },
        });

        await tx.bookingPaymentEvent.create({
          data: {
            organizationId,
            propertyId,
            bookingGroupId: group.id,
            attemptId,
            eventType: BookingPaymentEventType.REFUND_INITIATED,
            provider: attempt.provider,
            amount: requestedAmount,
            currency: attempt.captured_currency,
            actorUserId,
            payloadSummary: {
              refundRecordId: refundRecord.id,
              reason,
              remainingBeforeRequest: remainingAvailable.toFixed(2),
            },
          },
        });

        await this.auditService.log(
          {
            organizationId,
            propertyId,
            actorUserId,
            action: 'ONLINE_PAYMENT_REFUND_INITIATED',
            entityType: 'BookingPaymentRefund',
            entityId: refundRecord.id,
            metadata: {
              attemptId,
              amount: requestedAmount.toFixed(2),
              currency: attempt.captured_currency,
            },
          },
          tx,
        );

        return {
          replay: false as const,
          refundRecord,
          providerPaymentId: attempt.provider_payment_id,
        };
      });
    });

    if (reservation.replay) {
      return {
        idempotentReplay: true,
        refund: {
          ...reservation.refundRecord,
          amount: reservation.refundRecord.amount.toFixed(2),
        },
      };
    }

    // External gateway refund call executed outside DB row locks
    const gatewayResult = await this.paymentGateway.refundPayment({
      refundId: reservation.refundRecord.id,
      providerPaymentId: reservation.providerPaymentId,
      amount: reservation.refundRecord.amount.toFixed(2),
      currency: reservation.refundRecord.currency,
      reason,
      idempotencyKey: reservation.refundRecord.idempotencyKey,
    });

    // Short DB transaction #2: persist gateway result strictly following refund invariants
    const finalized = await runWithLockRetry(async () => {
      const preChildren = await this.prisma.booking.findMany({
        where: {
          bookingGroupId: reservation.refundRecord.bookingGroupId,
          organizationId,
          propertyId,
        },
        select: { roomId: true },
      });
      const preRoomIds = Array.from(new Set(preChildren.map((c) => c.roomId))).sort();

      return this.prisma.$transaction(async (tx) => {
        await lockRoomsAsc(tx, organizationId, propertyId, preRoomIds);
        const group = await lockBookingGroupRow(
          tx,
          organizationId,
          propertyId,
          reservation.refundRecord.bookingGroupId,
        );
        if (!group) {
          throw new NotFoundException('Booking group not found');
        }
        await lockBookingsForGroupAsc(tx, organizationId, propertyId, group.id);
        const lockedAttempts = await lockAttemptsForGroupAsc(
          tx,
          organizationId,
          propertyId,
          group.id,
        );
        const attempt = lockedAttempts.find((a) => a.id === attemptId);
        if (!attempt) {
          throw new NotFoundException('Payment attempt not found');
        }

        const lockedRefunds = await tx.$queryRaw<
          Array<{
            id: string;
            amount: Prisma.Decimal;
            currency: string;
            status: BookingPaymentRefundStatus;
            refund_provider_id: string | null;
          }>
        >`
          SELECT id, amount, currency, status, refund_provider_id
          FROM booking_payment_refunds
          WHERE attempt_id = ${attemptId}::uuid
            AND organization_id = ${organizationId}::uuid
            AND property_id = ${propertyId}::uuid
          ORDER BY id ASC
          FOR UPDATE
        `;

        const targetRefund = lockedRefunds.find((r) => r.id === reservation.refundRecord.id);
        if (!targetRefund) {
          throw new NotFoundException('Refund record not found');
        }

        if (targetRefund.status === BookingPaymentRefundStatus.CONFIRMED) {
          return tx.bookingPaymentRefund.findUniqueOrThrow({ where: { id: targetRefund.id } });
        }

        const now = new Date();

        if (gatewayResult.outcome === 'CONFIRMED') {
          const confirmedAmt = new Prisma.Decimal(gatewayResult.confirmedAmount).toDecimalPlaces(2);
          if (
            !confirmedAmt.equals(targetRefund.amount) ||
            gatewayResult.confirmedCurrency.toUpperCase() !== targetRefund.currency.toUpperCase()
          ) {
            await tx.bookingPaymentEvent.create({
              data: {
                organizationId,
                propertyId,
                bookingGroupId: group.id,
                attemptId,
                eventType: BookingPaymentEventType.REFUND_AMOUNT_MISMATCH,
                provider: attempt.provider,
                amount: confirmedAmt,
                currency: gatewayResult.confirmedCurrency,
                actorUserId,
                payloadSummary: {
                  refundRecordId: targetRefund.id,
                  expectedAmount: targetRefund.amount.toFixed(2),
                  expectedCurrency: targetRefund.currency,
                },
              },
            });
            throw new ConflictException(
              'Gateway refund amount or currency mismatched; refund kept pending reconciliation',
            );
          }

          await tx.bookingPaymentRefund.update({
            where: { id: targetRefund.id },
            data: {
              status: BookingPaymentRefundStatus.CONFIRMED,
              refundProviderId: gatewayResult.refundProviderId,
              confirmedAt: now,
            },
          });

          const totalConfirmed = lockedRefunds
            .filter((r) => r.status === BookingPaymentRefundStatus.CONFIRMED || r.id === targetRefund.id)
            .reduce((sum, r) => sum.plus(r.amount), new Prisma.Decimal(0))
            .toDecimalPlaces(2);

          const capturedCap = new Prisma.Decimal(
            attempt.captured_amount ?? attempt.amount,
          ).toDecimalPlaces(2);

          if (totalConfirmed.greaterThan(capturedCap)) {
            throw new ConflictException('Confirmed refunds would exceed captured amount');
          }

          const isFullyRefunded = totalConfirmed.equals(capturedCap);
          await tx.bookingPaymentAttempt.update({
            where: { id: attemptId },
            data: {
              refundedAmount: totalConfirmed,
              ...(isFullyRefunded
                ? {
                    status: BookingPaymentStatus.REFUNDED,
                    refundedAt: now,
                  }
                : {}),
            },
          });

          await tx.bookingPaymentEvent.create({
            data: {
              organizationId,
              propertyId,
              bookingGroupId: group.id,
              attemptId,
              eventType: BookingPaymentEventType.REFUND_CONFIRMED,
              provider: attempt.provider,
              amount: confirmedAmt,
              currency: targetRefund.currency,
              actorUserId,
              payloadSummary: {
                refundRecordId: targetRefund.id,
                refundProviderId: gatewayResult.refundProviderId,
                totalRefunded: totalConfirmed.toFixed(2),
                fullyRefunded: isFullyRefunded,
              },
            },
          });

          await this.auditService.log(
            {
              organizationId,
              propertyId,
              actorUserId,
              action: 'ONLINE_PAYMENT_REFUND_CONFIRMED',
              entityType: 'BookingPaymentRefund',
              entityId: targetRefund.id,
              metadata: {
                attemptId,
                refundProviderId: gatewayResult.refundProviderId,
                amount: confirmedAmt.toFixed(2),
                fullyRefunded: isFullyRefunded,
              },
            },
            tx,
          );
        } else if (gatewayResult.outcome === 'PENDING_WEBHOOK') {
          try {
            await tx.bookingPaymentRefund.update({
              where: { id: targetRefund.id },
              data: {
                refundProviderId: gatewayResult.refundProviderId,
              },
            });
          } catch (err) {
            if (!isUniqueConstraintViolation(err, 'refund_provider_id')) {
              throw err;
            }
          }
          // Status remains PENDING and attempt remains REFUND_REQUIRED until verified webhook arrives
        } else if (gatewayResult.outcome === 'FAILED') {
          await tx.bookingPaymentRefund.update({
            where: { id: targetRefund.id },
            data: {
              status: BookingPaymentRefundStatus.FAILED,
              failureReason: gatewayResult.reason.slice(0, 255),
            },
          });

          await tx.bookingPaymentEvent.create({
            data: {
              organizationId,
              propertyId,
              bookingGroupId: group.id,
              attemptId,
              eventType: BookingPaymentEventType.REFUND_FAILED,
              provider: attempt.provider,
              amount: targetRefund.amount,
              currency: targetRefund.currency,
              actorUserId,
              payloadSummary: {
                refundRecordId: targetRefund.id,
                reason: gatewayResult.reason.slice(0, 255),
              },
            },
          });
        } else {
          // UNCERTAIN (timeout / 5xx): keep BookingPaymentRefund PENDING and attempt REFUND_REQUIRED
          await tx.bookingPaymentEvent.create({
            data: {
              organizationId,
              propertyId,
              bookingGroupId: group.id,
              attemptId,
              eventType: BookingPaymentEventType.REFUND_UNCERTAIN,
              provider: attempt.provider,
              amount: targetRefund.amount,
              currency: targetRefund.currency,
              actorUserId,
              payloadSummary: {
                refundRecordId: targetRefund.id,
                reason: gatewayResult.reason.slice(0, 255),
              },
            },
          });
        }

        return tx.bookingPaymentRefund.findUniqueOrThrow({ where: { id: targetRefund.id } });
      });
    });

    return {
      idempotentReplay: false,
      gatewayOutcome: gatewayResult.outcome,
      refund: {
        ...finalized,
        amount: finalized.amount.toFixed(2),
      },
    };
  }
}
