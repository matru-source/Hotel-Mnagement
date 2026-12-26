import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ApprovalRequestStatus,
  BookingStatus,
  FolioChargeSource,
  FoodOrderStatus,
  Prisma,
  PurchaseOrderStatus,
  RoomCleaningStatus,
} from '@prisma/client';
import { JwtUserPayload } from '@hrms/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class AdminSuiteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getSettings(propertyId: string, organizationId: string) {
    return this.prisma.propertySettings.upsert({
      where: { propertyId },
      update: {},
      create: {
        organizationId,
        propertyId,
      },
    });
  }

  async updateSettings(
    propertyId: string,
    user: JwtUserPayload,
    dto: {
      brandName?: string;
      brandTagline?: string;
      roomGstPercent?: number;
      foodGstPercent?: number;
      serviceChargePercent?: number;
      checkoutTime?: string;
      gracePeriodMinutes?: number;
      lateCheckoutCharge?: number;
      lateCheckoutUseRoomRate?: boolean;
    },
  ) {
    const updated = await this.prisma.propertySettings.upsert({
      where: { propertyId },
      update: {
        ...(dto.brandName !== undefined ? { brandName: dto.brandName } : {}),
        ...(dto.brandTagline !== undefined ? { brandTagline: dto.brandTagline } : {}),
        ...(dto.roomGstPercent !== undefined
          ? { roomGstPercent: new Prisma.Decimal(dto.roomGstPercent) }
          : {}),
        ...(dto.foodGstPercent !== undefined
          ? { foodGstPercent: new Prisma.Decimal(dto.foodGstPercent) }
          : {}),
        ...(dto.serviceChargePercent !== undefined
          ? { serviceChargePercent: new Prisma.Decimal(dto.serviceChargePercent) }
          : {}),
        ...(dto.checkoutTime !== undefined ? { checkoutTime: dto.checkoutTime } : {}),
        ...(dto.gracePeriodMinutes !== undefined
          ? { gracePeriodMinutes: dto.gracePeriodMinutes }
          : {}),
        ...(dto.lateCheckoutCharge !== undefined
          ? { lateCheckoutCharge: new Prisma.Decimal(dto.lateCheckoutCharge) }
          : {}),
        ...(dto.lateCheckoutUseRoomRate !== undefined
          ? { lateCheckoutUseRoomRate: dto.lateCheckoutUseRoomRate }
          : {}),
      },
      create: {
        organizationId: user.organizationId,
        propertyId,
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId,
      actorUserId: user.sub,
      action: 'PROPERTY_SETTINGS_UPDATED',
      entityType: 'PropertySettings',
      entityId: updated.id,
    });

    return updated;
  }

  async getApprovalsQueue(propertyId: string) {
    const [foodCancellations, roomCancellations, purchaseOrders] = await Promise.all([
      this.prisma.foodCancellationRequest.findMany({
        where: { propertyId },
        include: {
          foodOrder: {
            include: {
              room: { select: { roomNumber: true } },
              table: { select: { tableNumber: true } },
              items: true,
            },
          },
          requestedBy: { select: { firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.roomCancellationRequest.findMany({
        where: { propertyId },
        include: {
          booking: {
            include: {
              room: { select: { roomNumber: true } },
              guest: { select: { firstName: true, lastName: true } },
            },
          },
          requestedBy: { select: { firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.purchaseOrder.findMany({
        where: { propertyId, status: PurchaseOrderStatus.PENDING_ADMIN_APPROVAL },
        include: {
          supplier: { select: { name: true } },
          items: { include: { inventoryItem: { select: { name: true, unit: true } } } },
          createdBy: { select: { firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return { foodCancellations, roomCancellations, purchaseOrders };
  }

  async reviewFoodCancellation(
    propertyId: string,
    requestId: string,
    approve: boolean,
    reviewNote: string | undefined,
    user: JwtUserPayload,
  ) {
    const req = await this.prisma.foodCancellationRequest.findFirst({
      where: { id: requestId, propertyId },
      include: { foodOrder: true },
    });
    if (!req) throw new NotFoundException('Cancellation request not found');
    if (req.status !== ApprovalRequestStatus.PENDING) {
      throw new ConflictException('Request has already been reviewed');
    }

    // Client rule: Once food is prepared/ready/delivered, Super Admin MUST NOT approve cancellation
    const isPrepared =
      req.foodOrder.status === FoodOrderStatus.READY ||
      req.foodOrder.status === FoodOrderStatus.DELIVERED ||
      req.foodOrder.readyAt !== null;

    if (approve && isPrepared) {
      throw new BadRequestException(
        'Cannot approve cancellation: food has already been prepared.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const updatedReq = await tx.foodCancellationRequest.update({
        where: { id: req.id },
        data: {
          status: approve ? ApprovalRequestStatus.APPROVED : ApprovalRequestStatus.REJECTED,
          reviewedByUserId: user.sub,
          reviewNote: reviewNote || (approve ? 'Approved (₹0 charge)' : 'Rejected by Super Admin'),
          reviewedAt: new Date(),
        },
      });

      if (approve) {
        await tx.foodOrder.update({
          where: { id: req.foodOrderId },
          data: {
            status: FoodOrderStatus.CANCELLED,
            cancelledAt: new Date(),
          },
        });

        // Restore any inventory stock that was auto-deducted via SOP when this order was confirmed
        const sopLog = await tx.auditLog.findFirst({
          where: {
            propertyId,
            action: 'INVENTORY_AUTO_SOP_DEDUCTED',
            entityId: req.foodOrderId,
          },
          select: { metadata: true },
        });
        const deductedItems =
          ((sopLog?.metadata as any)?.deductedItems as Array<{
            itemId: string;
            itemName: string;
            deducted: number;
          }>) || [];

        if (deductedItems.length > 0) {
          for (const d of deductedItems) {
            if (!d.itemId || Number(d.deducted) <= 0) continue;
            const inv = await tx.inventoryItem.findFirst({
              where: { id: d.itemId, propertyId },
            });
            if (!inv) continue;
            const nextStock = Number((Number(inv.currentStock) + Number(d.deducted)).toFixed(2));
            await tx.inventoryItem.update({
              where: { id: inv.id },
              data: { currentStock: nextStock },
            });
            await tx.stockMovement.create({
              data: {
                organizationId: inv.organizationId,
                propertyId,
                inventoryItemId: inv.id,
                quantityDelta: Number(d.deducted),
                reason: `Auto SOP Restored (Cancelled Order ${req.foodOrderId})`.slice(0, 255),
                createdByUserId: user.sub,
              },
            });
          }
          await this.audit.log(
            {
              organizationId: user.organizationId,
              propertyId,
              actorUserId: user.sub,
              action: 'INVENTORY_AUTO_SOP_RESTORED',
              entityType: 'FoodOrder',
              entityId: req.foodOrderId,
              metadata: { restoredItems: deductedItems },
            },
            tx,
          );
        }
      }

      return updatedReq;
    });
  }

  async requestRoomCancellation(
    propertyId: string,
    bookingId: string,
    reason: string,
    user: JwtUserPayload,
  ) {
    if (!reason || reason.trim().length < 3) {
      throw new BadRequestException('A cancellation reason is required');
    }
    const booking = await this.prisma.booking.findFirst({ where: { id: bookingId, propertyId } });
    if (!booking) throw new NotFoundException('Booking not found');

    return this.prisma.roomCancellationRequest.create({
      data: {
        organizationId: user.organizationId,
        propertyId,
        bookingId: booking.id,
        reason: reason.trim(),
        requestedByUserId: user.sub,
      },
    });
  }

  async reviewRoomCancellation(
    propertyId: string,
    requestId: string,
    approve: boolean,
    reviewNote: string | undefined,
    user: JwtUserPayload,
  ) {
    const req = await this.prisma.roomCancellationRequest.findFirst({
      where: { id: requestId, propertyId },
      include: { booking: true },
    });
    if (!req) throw new NotFoundException('Room cancellation request not found');
    if (req.status !== ApprovalRequestStatus.PENDING) {
      throw new ConflictException('Request has already been reviewed');
    }

    return this.prisma.$transaction(async (tx) => {
      const updatedReq = await tx.roomCancellationRequest.update({
        where: { id: req.id },
        data: {
          status: approve ? ApprovalRequestStatus.APPROVED : ApprovalRequestStatus.REJECTED,
          reviewedByUserId: user.sub,
          reviewNote,
          reviewedAt: new Date(),
        },
      });

      if (approve) {
        await tx.booking.update({
          where: { id: req.bookingId },
          data: {
            status: BookingStatus.CANCELLED,
            cancelledByUserId: user.sub,
            cancellationReason: req.reason,
          },
        });
      }

      return updatedReq;
    });
  }

  async supervisorVerifyRoom(
    propertyId: string,
    roomId: string,
    dto: { checklist: Record<string, boolean>; notes?: string },
    user: JwtUserPayload,
  ) {
    const room = await this.prisma.room.findFirst({ where: { id: roomId, propertyId } });
    if (!room) throw new NotFoundException('Room not found');

    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      await tx.roomCleaningLog.create({
        data: {
          organizationId: user.organizationId,
          propertyId,
          roomId: room.id,
          previousStatus: room.cleaningStatus,
          newStatus: RoomCleaningStatus.INSPECTED,
          updatedByUserId: user.sub,
          checklistJson: dto.checklist,
          notes: dto.notes,
        },
      });

      return tx.room.update({
        where: { id: room.id },
        data: {
          cleaningStatus: RoomCleaningStatus.INSPECTED,
          supervisorVerifiedAt: now,
          supervisorVerifiedByUserId: user.sub,
        },
      });
    });
  }

  async extendStay(
    propertyId: string,
    bookingId: string,
    extraNights: number,
    user: JwtUserPayload,
  ) {
    if (extraNights < 1 || extraNights > 30) {
      throw new BadRequestException('Extra nights must be between 1 and 30');
    }
    const booking = await this.prisma.booking.findFirst({
      where: { id: bookingId, propertyId, status: BookingStatus.CHECKED_IN },
    });
    if (!booking) throw new NotFoundException('Active checked-in booking not found');

    const newCheckOut = new Date(booking.checkOutDate);
    newCheckOut.setUTCDate(newCheckOut.getUTCDate() + extraNights);

    const overlap = await this.prisma.booking.findFirst({
      where: {
        propertyId,
        roomId: booking.roomId,
        id: { not: booking.id },
        status: { in: [BookingStatus.RESERVED, BookingStatus.CHECKED_IN] },
        checkInDate: { lt: newCheckOut },
        checkOutDate: { gt: booking.checkOutDate },
      },
    });
    if (overlap) {
      throw new ConflictException(
        `Room is already reserved (${overlap.bookingNumber}) for the requested extension dates.`,
      );
    }

    return this.prisma.booking.update({
      where: { id: booking.id },
      data: {
        checkOutDate: newCheckOut,
        extendedNights: { increment: extraNights },
      },
    });
  }

  async applyLateCheckoutCharge(propertyId: string, bookingId: string, user: JwtUserPayload) {
    const booking = await this.prisma.booking.findFirst({
      where: { id: bookingId, propertyId, status: BookingStatus.CHECKED_IN },
      include: { folio: true },
    });
    if (!booking || !booking.folio) {
      throw new NotFoundException('Checked-in booking with folio not found');
    }
    if (booking.lateCheckoutApplied) {
      throw new ConflictException('Day-2 late checkout charge already applied');
    }

    const settings = await this.getSettings(propertyId, user.organizationId);
    const chargeAmount = settings.lateCheckoutUseRoomRate
      ? booking.nightlyRate
      : settings.lateCheckoutCharge;

    return this.prisma.$transaction(async (tx) => {
      await tx.folioLineItem.create({
        data: {
          organizationId: user.organizationId,
          propertyId,
          folioId: booking.folio!.id,
          sourceType: FolioChargeSource.LATE_CHECKOUT_DAY2,
          sourceReferenceId: `LATE-${booking.bookingNumber}`,
          description: `Late Checkout Day-2 Charge (past ${settings.checkoutTime} + ${settings.gracePeriodMinutes}m grace)`,
          quantity: 1,
          unitAmount: chargeAmount,
          totalAmount: chargeAmount,
          postedByUserId: user.sub,
        },
      });

      await tx.roomFolio.update({
        where: { id: booking.folio!.id },
        data: { balanceSnapshot: { increment: chargeAmount } },
      });

      return tx.booking.update({
        where: { id: booking.id },
        data: { lateCheckoutApplied: true },
      });
    });
  }

  // ---------------- 3 ADMIN REPORTS ----------------

  async getRevenueReport(propertyId: string) {
    const [settings, payments, foodOrders, folioItems] = await Promise.all([
      this.prisma.propertySettings.findUnique({ where: { propertyId } }),
      this.prisma.payment.findMany({
        where: { propertyId, status: 'COMPLETED', transactionType: 'PAYMENT' },
        include: { folio: { select: { folioNumber: true } } },
        orderBy: { paidAt: 'desc' },
      }),
      this.prisma.foodOrder.findMany({
        where: { propertyId, status: { notIn: [FoodOrderStatus.CANCELLED, FoodOrderStatus.REJECTED] } },
        include: {
          room: { select: { roomNumber: true } },
          table: { select: { tableNumber: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.folioLineItem.findMany({
        where: { propertyId, isVoided: false },
      }),
    ]);

    const roomRevenue = folioItems
      .filter((i) => i.sourceType === FolioChargeSource.ROOM_NIGHT || i.sourceType === FolioChargeSource.LATE_CHECKOUT_DAY2)
      .reduce((acc, i) => acc + Number(i.totalAmount), 0);

    const lateCheckoutRevenue = folioItems
      .filter((i) => i.sourceType === FolioChargeSource.LATE_CHECKOUT_DAY2)
      .reduce((acc, i) => acc + Number(i.totalAmount), 0);

    const restaurantRevenue = foodOrders.reduce((acc, o) => acc + Number(o.totalAmount), 0);
    const foodGstCollected = foodOrders.reduce((acc, o) => acc + Number(o.taxAmount), 0);
    const roomGstPct = Number(settings?.roomGstPercent ?? 0);
    const estimatedRoomGst = Number(((roomRevenue * roomGstPct) / 100).toFixed(2));

    const paymentBreakdown = {
      ONLINE: foodOrders.filter((o) => o.paymentMode === 'ONLINE').reduce((a, b) => a + Number(b.totalAmount), 0),
      CASH:
        payments.filter((p) => p.method === 'CASH').reduce((a, b) => a + Number(b.amount), 0) +
        foodOrders.filter((o) => o.paymentMode === 'CASH' && o.paymentStatus === 'PAID').reduce((a, b) => a + Number(b.totalAmount), 0),
      CARD_UPI:
        payments.filter((p) => p.method === 'CARD' || p.method === 'MOBILE_WALLET').reduce((a, b) => a + Number(b.amount), 0) +
        foodOrders.filter((o) => (o.paymentMode === 'CARD' || o.paymentMode === 'UPI') && o.paymentStatus === 'PAID').reduce((a, b) => a + Number(b.totalAmount), 0),
    };

    return {
      summary: {
        totalRevenue: Number((roomRevenue + restaurantRevenue).toFixed(2)),
        roomRevenue: Number(roomRevenue.toFixed(2)),
        lateCheckoutRevenue: Number(lateCheckoutRevenue.toFixed(2)),
        restaurantRevenue: Number(restaurantRevenue.toFixed(2)),
        totalGstCollected: Number((foodGstCollected + estimatedRoomGst).toFixed(2)),
      },
      paymentBreakdown,
      roomFolioItems: folioItems.filter(
        (i) =>
          i.sourceType === FolioChargeSource.ROOM_NIGHT ||
          i.sourceType === FolioChargeSource.LATE_CHECKOUT_DAY2,
      ),
      recentPayments: payments,
      recentFoodBills: foodOrders,
    };
  }

  async getOccupancyReport(propertyId: string) {
    const [rooms, bookings, roomCancellations] = await Promise.all([
      this.prisma.room.findMany({
        where: { propertyId, isActive: true },
        include: { roomType: true },
        orderBy: { roomNumber: 'asc' },
      }),
      this.prisma.booking.findMany({
        where: { propertyId },
        include: {
          room: { select: { roomNumber: true } },
          guest: { select: { firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.roomCancellationRequest.count({
        where: { propertyId, status: ApprovalRequestStatus.APPROVED },
      }),
    ]);

    const occupiedCount = rooms.filter((r) => r.occupancyStatus === 'OCCUPIED').length;
    const lateCheckoutsCount = bookings.filter((b) => b.lateCheckoutApplied).length;
    const extendedStaysCount = bookings.filter((b) => b.extendedNights > 0).length;

    return {
      summary: {
        totalRooms: rooms.length,
        occupiedRooms: occupiedCount,
        occupancyPercent: rooms.length ? Number(((occupiedCount / rooms.length) * 100).toFixed(1)) : 0,
        lateCheckoutsCount,
        extendedStaysCount,
        approvedRoomCancellations: roomCancellations,
      },
      rooms,
      bookings,
    };
  }

  async getKitchenProcurementReport(propertyId: string) {
    const [foodOrders, cancellations, purchaseOrders, inventory] = await Promise.all([
      this.prisma.foodOrder.findMany({
        where: { propertyId },
        include: {
          items: true,
          room: { select: { roomNumber: true } },
          table: { select: { tableNumber: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.foodCancellationRequest.findMany({
        where: { propertyId },
        include: {
          foodOrder: { select: { orderNumber: true, source: true, totalAmount: true } },
          requestedBy: { select: { firstName: true, lastName: true } },
          reviewedBy: { select: { firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.purchaseOrder.findMany({
        where: { propertyId },
        include: { supplier: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.inventoryItem.findMany({ where: { propertyId, isActive: true } }),
    ]);

    const sourceBreakdown = {
      ROOM_QR: foodOrders.filter((o) => o.source === 'ROOM_QR').length,
      TABLE_QR: foodOrders.filter((o) => o.source === 'TABLE_QR').length,
      WAITER_DIRECT: foodOrders.filter((o) => o.source === 'WAITER_DIRECT').length,
    };

    const procurementSpend = purchaseOrders
      .filter((p) => p.status === 'APPROVED' || p.status === 'RECEIVED')
      .reduce((acc, p) => acc + Number(p.totalAmount), 0);

    const lowStockCount = inventory.filter(
      (i) => Number(i.currentStock) <= Number(i.minStockThreshold),
    ).length;

    return {
      summary: {
        totalFoodOrders: foodOrders.length,
        sourceBreakdown,
        approvedCancellations: cancellations.filter((c) => c.status === 'APPROVED').length,
        procurementSpend: Number(procurementSpend.toFixed(2)),
        lowStockCount,
      },
      cancellations,
      purchaseOrders,
    };
  }
}
