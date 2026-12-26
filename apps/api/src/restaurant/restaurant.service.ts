import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BookingStatus,
  FolioChargeSource,
  FoodOrderPaymentMode,
  FoodOrderPaymentStatus,
  FoodOrderSource,
  FoodOrderStatus,
  Prisma,
} from '@prisma/client';
import { JwtUserPayload } from '@hrms/shared';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { AuditService } from '../audit/audit.service';
import { ProcurementService } from '../procurement/procurement.service';

@Injectable()
export class RestaurantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly audit: AuditService,
    private readonly procurementService: ProcurementService,
  ) {}

  private async resolveDefaultProperty(propertyId?: string) {
    if (propertyId) {
      const p = await this.prisma.property.findUnique({ where: { id: propertyId } });
      if (p) return p;
    }
    const first = await this.prisma.property.findFirst({
      where: { isActive: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!first) throw new NotFoundException('No active property found');
    return first;
  }

  async getPublicMenuAndMeals(propertyId?: string, includeHidden = false) {
    const property = await this.resolveDefaultProperty(propertyId);
    const [categories, items, meals, settings] = await Promise.all([
      this.prisma.menuCategory.findMany({
        where: { propertyId: property.id, ...(includeHidden ? {} : { isActive: true }) },
        orderBy: { sortOrder: 'asc' },
      }),
      this.prisma.menuItem.findMany({
        where: { propertyId: property.id, ...(includeHidden ? {} : { isAvailable: true }) },
        include: { category: { select: { name: true } } },
        orderBy: { name: 'asc' },
      }),
      this.prisma.mealPackage.findMany({
        where: { propertyId: property.id, ...(includeHidden ? {} : { isActive: true }) },
        orderBy: { pricePerPersonDay: 'asc' },
      }),
      this.prisma.propertySettings.findUnique({
        where: { propertyId: property.id },
      }),
    ]);

    return { property, categories, items, meals, settings };
  }

  async validateRoomQr(roomNumber: string, stayId?: string, propertyId?: string) {
    const property = await this.resolveDefaultProperty(propertyId);
    const room = await this.prisma.room.findUnique({
      where: { propertyId_roomNumber: { propertyId: property.id, roomNumber } },
      include: { roomType: true },
    });
    if (!room) {
      throw new NotFoundException(`Room ${roomNumber} not found`);
    }

    const activeBooking = await this.prisma.booking.findFirst({
      where: {
        propertyId: property.id,
        roomId: room.id,
        status: BookingStatus.CHECKED_IN,
        stayIdExpiredAt: null,
      },
      include: { guest: true },
      orderBy: { checkedInAt: 'desc' },
    });

    if (!activeBooking) {
      const lastCheckedOut = await this.prisma.booking.findFirst({
        where: {
          propertyId: property.id,
          roomId: room.id,
          ...(stayId ? { uniqueStayId: stayId } : {}),
        },
        orderBy: { updatedAt: 'desc' },
      });

      return {
        expired: true,
        reason: 'ID Expired',
        message: `Your stay has ended and Unique Stay ID ${stayId || lastCheckedOut?.uniqueStayId || ''} is no longer active. Please contact Reception for assistance.`,
        roomNumber: room.roomNumber,
      };
    }

    const normalizedStayId = stayId?.trim().toUpperCase();
    if (
      normalizedStayId &&
      activeBooking.uniqueStayId &&
      activeBooking.uniqueStayId.toUpperCase() !== normalizedStayId
    ) {
      return {
        expired: true,
        reason: 'ID Expired',
        message: `Unique Stay ID ${normalizedStayId} is expired or invalid for Room ${room.roomNumber}.`,
        roomNumber: room.roomNumber,
      };
    }

    const menuData = await this.getPublicMenuAndMeals(property.id);

    return {
      expired: false,
      room: {
        id: room.id,
        roomNumber: room.roomNumber,
        category: room.roomType.name,
      },
      booking: {
        id: activeBooking.id,
        uniqueStayId: activeBooking.uniqueStayId || `STY-${activeBooking.bookingNumber.slice(-4)}`,
        guestName: `${activeBooking.guest.firstName} ${activeBooking.guest.lastName}`,
      },
      ...menuData,
    };
  }

  async createRoomQrOrder(
    roomNumber: string,
    dto: {
      uniqueStayId: string;
      items: Array<{ menuItemId: string; quantity: number; notes?: string }>;
      guestNotes?: string;
      paymentMode?: 'ROOM_FOLIO' | 'ONLINE';
      propertyId?: string;
    },
  ) {
    if (!dto.items?.length) {
      throw new BadRequestException('Order must include at least one item');
    }

    const validation = await this.validateRoomQr(roomNumber, dto.uniqueStayId, dto.propertyId);
    if (validation.expired || !('booking' in validation) || !validation.booking) {
      throw new ConflictException('ID Expired: Your stay has ended. Please contact Reception.');
    }

    const property = validation.property;
    const settings = validation.settings;
    const foodGstPct = Number(settings?.foodGstPercent ?? 5);
    const servicePct = Number(settings?.serviceChargePercent ?? 0);

    const menuItems = await this.prisma.menuItem.findMany({
      where: {
        propertyId: property.id,
        id: { in: dto.items.map((i) => i.menuItemId) },
        isAvailable: true,
      },
    });
    const menuMap = new Map(menuItems.map((m) => [m.id, m]));

    let subtotal = new Prisma.Decimal(0);
    const orderItemsData = dto.items.map((reqItem) => {
      const m = menuMap.get(reqItem.menuItemId);
      if (!m) throw new NotFoundException(`Menu item ${reqItem.menuItemId} unavailable`);
      const qty = Math.max(1, reqItem.quantity);
      const lineTotal = m.price.mul(qty);
      subtotal = subtotal.add(lineTotal);
      return {
        menuItemId: m.id,
        itemName: m.name,
        quantity: qty,
        unitPrice: m.price,
        totalPrice: lineTotal,
        notes: reqItem.notes,
      };
    });

    const taxAmount = subtotal.mul(foodGstPct).div(100).toDecimalPlaces(2);
    const serviceChargeAmount = subtotal.mul(servicePct).div(100).toDecimalPlaces(2);
    const totalAmount = subtotal.add(taxAmount).add(serviceChargeAmount).toDecimalPlaces(2);
    const paymentMode =
      dto.paymentMode === 'ONLINE' ? FoodOrderPaymentMode.ONLINE : FoodOrderPaymentMode.ROOM_FOLIO;

    const order = await this.prisma.foodOrder.create({
      data: {
        organizationId: property.organizationId,
        propertyId: property.id,
        orderNumber: `ORD-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 90)}`,
        source: FoodOrderSource.ROOM_QR,
        status: FoodOrderStatus.PENDING_RECEPTION,
        roomId: validation.room.id,
        bookingId: validation.booking.id,
        uniqueStayIdUsed: validation.booking.uniqueStayId,
        guestNotes: dto.guestNotes,
        subtotal,
        taxAmount,
        serviceChargeAmount,
        totalAmount,
        paymentMode,
        paymentStatus:
          paymentMode === FoodOrderPaymentMode.ONLINE
            ? FoodOrderPaymentStatus.PAID
            : FoodOrderPaymentStatus.UNPAID,
        items: { create: orderItemsData },
      },
      include: { items: true, room: true },
    });

    this.realtime.emitToProperty(property.id, 'food_order:room_qr_pending', {
      orderId: order.id,
      orderNumber: order.orderNumber,
      roomNumber: validation.room.roomNumber,
    });

    return order;
  }

  async validateTableQr(tableNumber: string, propertyId?: string) {
    const property = await this.resolveDefaultProperty(propertyId);
    const table = await this.prisma.restaurantTable.findUnique({
      where: { propertyId_tableNumber: { propertyId: property.id, tableNumber } },
    });
    if (!table || !table.isActive) {
      throw new NotFoundException(`Table ${tableNumber} not found`);
    }
    const menuData = await this.getPublicMenuAndMeals(property.id);
    return { table, ...menuData };
  }

  async createTableQrOrder(
    tableNumber: string,
    dto: {
      items: Array<{ menuItemId: string; quantity: number; notes?: string }>;
      guestNotes?: string;
      propertyId?: string;
    },
  ) {
    if (!dto.items?.length) {
      throw new BadRequestException('Order must include at least one item');
    }

    const { table, property, settings } = await this.validateTableQr(tableNumber, dto.propertyId);
    const foodGstPct = Number(settings?.foodGstPercent ?? 5);
    const servicePct = Number(settings?.serviceChargePercent ?? 0);

    const menuItems = await this.prisma.menuItem.findMany({
      where: {
        propertyId: property.id,
        id: { in: dto.items.map((i) => i.menuItemId) },
        isAvailable: true,
      },
    });
    const menuMap = new Map(menuItems.map((m) => [m.id, m]));

    let subtotal = new Prisma.Decimal(0);
    const orderItemsData = dto.items.map((reqItem) => {
      const m = menuMap.get(reqItem.menuItemId);
      if (!m) throw new NotFoundException(`Menu item ${reqItem.menuItemId} unavailable`);
      const qty = Math.max(1, reqItem.quantity);
      const lineTotal = m.price.mul(qty);
      subtotal = subtotal.add(lineTotal);
      return {
        menuItemId: m.id,
        itemName: m.name,
        quantity: qty,
        unitPrice: m.price,
        totalPrice: lineTotal,
        notes: reqItem.notes,
      };
    });

    const taxAmount = subtotal.mul(foodGstPct).div(100).toDecimalPlaces(2);
    const serviceChargeAmount = subtotal.mul(servicePct).div(100).toDecimalPlaces(2);
    const totalAmount = subtotal.add(taxAmount).add(serviceChargeAmount).toDecimalPlaces(2);

    const order = await this.prisma.foodOrder.create({
      data: {
        organizationId: property.organizationId,
        propertyId: property.id,
        orderNumber: `ORD-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 90)}`,
        source: FoodOrderSource.TABLE_QR,
        status: FoodOrderStatus.PENDING_WAITER,
        tableId: table.id,
        guestNotes: dto.guestNotes,
        subtotal,
        taxAmount,
        serviceChargeAmount,
        totalAmount,
        paymentMode: FoodOrderPaymentMode.CASH,
        paymentStatus: FoodOrderPaymentStatus.UNPAID,
        items: { create: orderItemsData },
      },
      include: { items: true, table: true },
    });

    this.realtime.emitToProperty(property.id, 'food_order:table_qr_pending', {
      orderId: order.id,
      orderNumber: order.orderNumber,
      tableNumber: table.tableNumber,
    });

    return order;
  }

  async getRoomQrOrders(roomNumber: string, stayId?: string, propertyId?: string) {
    const validation = await this.validateRoomQr(roomNumber, stayId, propertyId);
    if (validation.expired || !('booking' in validation) || !validation.booking) {
      return {
        expired: true,
        contactPhone: null,
        orders: [],
      };
    }

    const orders = await this.prisma.foodOrder.findMany({
      where: {
        propertyId: validation.property.id,
        bookingId: validation.booking.id,
      },
      include: {
        items: true,
        cancellationRequests: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return {
      expired: false,
      contactPhone: validation.property.phone || null,
      orders,
    };
  }

  async getTableQrOrders(
    tableNumber: string,
    orderIdsCsv?: string,
    propertyId?: string,
    orderNumber?: string,
  ) {
    const { table, property } = await this.validateTableQr(tableNumber, propertyId);
    const trimmedOrderNumber = orderNumber?.trim().toUpperCase();

    if (trimmedOrderNumber) {
      const found = await this.prisma.foodOrder.findMany({
        where: {
          propertyId: property.id,
          tableId: table.id,
          orderNumber: { equals: trimmedOrderNumber, mode: 'insensitive' },
        },
        include: {
          items: true,
          cancellationRequests: {
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      return {
        contactPhone: property.phone || null,
        orders: found,
      };
    }

    // Return all active unbilled orders for this table so scanning the Table QR
    // always shows open orders until Kitchen bills/pays (PAID) or cancels them.
    const orders = await this.prisma.foodOrder.findMany({
      where: {
        propertyId: property.id,
        tableId: table.id,
        paymentStatus: { not: FoodOrderPaymentStatus.PAID },
        status: {
          notIn: [FoodOrderStatus.CANCELLED, FoodOrderStatus.REJECTED],
        },
      },
      include: {
        items: true,
        cancellationRequests: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return {
      contactPhone: property.phone || null,
      orders,
    };
  }

  async requestRoomQrCancellation(
    roomNumber: string,
    orderId: string,
    dto: { reason: string; stayId?: string; propertyId?: string },
  ) {
    const validation = await this.validateRoomQr(roomNumber, dto.stayId, dto.propertyId);
    if (validation.expired || !('booking' in validation) || !validation.booking) {
      throw new ConflictException('ID Expired: Your stay has ended. Please contact Reception.');
    }

    const order = await this.prisma.foodOrder.findFirst({
      where: {
        id: orderId,
        propertyId: validation.property.id,
        bookingId: validation.booking.id,
      },
    });
    if (!order) {
      throw new NotFoundException('Order not found for this stay');
    }

    return this.createGuestCancellationRequest(validation.property, order, dto.reason);
  }

  async requestTableQrCancellation(
    tableNumber: string,
    orderId: string,
    dto: { reason: string; propertyId?: string },
  ) {
    const { table, property } = await this.validateTableQr(tableNumber, dto.propertyId);
    const order = await this.prisma.foodOrder.findFirst({
      where: {
        id: orderId,
        propertyId: property.id,
        tableId: table.id,
      },
    });
    if (!order) {
      throw new NotFoundException('Order not found for this table');
    }

    return this.createGuestCancellationRequest(property, order, dto.reason);
  }

  private async createGuestCancellationRequest(
    property: { id: string; organizationId: string },
    order: { id: string; status: FoodOrderStatus },
    reason: string,
  ) {
    if (!reason || reason.trim().length < 3) {
      throw new BadRequestException('Please enter a brief cancellation reason (at least 3 characters).');
    }

    if (
      order.status === FoodOrderStatus.READY ||
      order.status === FoodOrderStatus.DELIVERED ||
      order.status === FoodOrderStatus.CANCELLED ||
      order.status === FoodOrderStatus.REJECTED
    ) {
      throw new BadRequestException(
        'Food is already prepared or order is closed — cancellation is not allowed.',
      );
    }

    const existingPending = await this.prisma.foodCancellationRequest.findFirst({
      where: { foodOrderId: order.id, status: 'PENDING' },
    });
    if (existingPending) {
      throw new ConflictException('A cancellation request is already pending Kitchen/Admin approval.');
    }

    const systemActor = await this.prisma.user.findFirst({
      where: { organizationId: property.organizationId, isActive: true },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (!systemActor) {
      throw new ConflictException('Unable to submit cancellation request right now. Please contact Reception.');
    }

    const created = await this.prisma.foodCancellationRequest.create({
      data: {
        organizationId: property.organizationId,
        propertyId: property.id,
        foodOrderId: order.id,
        reason: `[Guest Request] ${reason.trim()}`,
        requestedByUserId: systemActor.id,
      },
    });

    this.realtime.emitToProperty(property.id, 'food_order:updated', {
      orderId: order.id,
    });

    return created;
  }

  async listOrders(
    propertyId: string,
    filters?: { status?: string; source?: string; roomId?: string },
  ) {
    return this.prisma.foodOrder.findMany({
      where: {
        propertyId,
        ...(filters?.status ? { status: filters.status as FoodOrderStatus } : {}),
        ...(filters?.source ? { source: filters.source as FoodOrderSource } : {}),
        ...(filters?.roomId ? { roomId: filters.roomId } : {}),
      },
      include: {
        items: true,
        room: { select: { id: true, roomNumber: true } },
        table: { select: { id: true, tableNumber: true } },
        cancellationRequests: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async receptionConfirmOrder(
    propertyId: string,
    orderId: string,
    approve: boolean,
    user: JwtUserPayload,
  ) {
    const order = await this.prisma.foodOrder.findFirst({
      where: { id: orderId, propertyId },
      include: { room: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status !== FoodOrderStatus.PENDING_RECEPTION) {
      throw new ConflictException('Order is not awaiting Reception confirmation');
    }
    if (!approve) {
      throw new BadRequestException(
        'Direct rejection is disabled. Please submit a cancellation request for Admin approval.',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const nextStatus = approve ? FoodOrderStatus.SENT_TO_KITCHEN : FoodOrderStatus.REJECTED;
      const saved = await tx.foodOrder.update({
        where: { id: order.id },
        data: {
          status: nextStatus,
          approvedByUserId: user.sub,
          ...(approve && order.paymentMode === FoodOrderPaymentMode.ROOM_FOLIO
            ? { paymentStatus: FoodOrderPaymentStatus.ADDED_TO_FOLIO }
            : {}),
        },
        include: { items: true, room: true },
      });

      if (approve && order.paymentMode === FoodOrderPaymentMode.ROOM_FOLIO && order.bookingId) {
        const folio = await tx.roomFolio.findUnique({ where: { bookingId: order.bookingId } });
        if (folio) {
          await tx.folioLineItem.create({
            data: {
              organizationId: order.organizationId,
              propertyId: order.propertyId,
              folioId: folio.id,
              sourceType: FolioChargeSource.ROOM_QR_FOOD,
              sourceReferenceId: order.orderNumber,
              description: `Room QR Order ${order.orderNumber} (Room ${order.room?.roomNumber ?? ''})`,
              quantity: 1,
              unitAmount: order.totalAmount,
              totalAmount: order.totalAmount,
              postedByUserId: user.sub,
            },
          });
          await tx.roomFolio.update({
            where: { id: folio.id },
            data: { balanceSnapshot: { increment: order.totalAmount } },
          });
        }
      }

      return saved;
    });

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId,
      actorUserId: user.sub,
      action: approve ? 'ROOM_QR_ORDER_CONFIRMED' : 'ROOM_QR_ORDER_REJECTED',
      entityType: 'FoodOrder',
      entityId: order.id,
    });

    this.realtime.emitToProperty(propertyId, 'food_order:updated', { orderId: order.id });
    if (approve) {
      await this.procurementService
        .applyAutoSopDeductionForOrder(propertyId, order.id, user.sub)
        .catch(() => undefined);
    }
    return updated;
  }

  async waiterConfirmOrder(
    propertyId: string,
    orderId: string,
    user: JwtUserPayload,
    updatedItems?: Array<{ menuItemId: string; quantity: number }>,
    approve = true,
  ) {
    const order = await this.prisma.foodOrder.findFirst({
      where: { id: orderId, propertyId },
      include: { items: true, table: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status !== FoodOrderStatus.PENDING_WAITER) {
      throw new ConflictException('Order is not awaiting Waiter confirmation');
    }

    if (approve === false) {
      throw new BadRequestException(
        'Waiters cannot reject orders directly. Please edit/confirm the order or request cancellation via Kitchen/Admin approval.',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (updatedItems && updatedItems.length > 0) {
        const settings = await tx.propertySettings.findUnique({ where: { propertyId } });
        const foodGstPct = Number(settings?.foodGstPercent ?? 5);
        const servicePct = Number(settings?.serviceChargePercent ?? 0);

        const menuItems = await tx.menuItem.findMany({
          where: { propertyId, id: { in: updatedItems.map((i) => i.menuItemId) } },
        });
        const menuMap = new Map(menuItems.map((m) => [m.id, m]));
        let subtotal = new Prisma.Decimal(0);
        const newItems = updatedItems.map((i) => {
          const m = menuMap.get(i.menuItemId);
          if (!m) throw new NotFoundException('Menu item not found');
          const qty = Math.max(1, i.quantity);
          const total = m.price.mul(qty);
          subtotal = subtotal.add(total);
          return {
            menuItemId: m.id,
            itemName: m.name,
            quantity: qty,
            unitPrice: m.price,
            totalPrice: total,
          };
        });
        const taxAmount = subtotal.mul(foodGstPct).div(100).toDecimalPlaces(2);
        const serviceChargeAmount = subtotal.mul(servicePct).div(100).toDecimalPlaces(2);
        const totalAmount = subtotal.add(taxAmount).add(serviceChargeAmount).toDecimalPlaces(2);

        await tx.foodOrderItem.deleteMany({ where: { foodOrderId: order.id } });
        return tx.foodOrder.update({
          where: { id: order.id },
          data: {
            status: FoodOrderStatus.SENT_TO_KITCHEN,
            approvedByUserId: user.sub,
            subtotal,
            taxAmount,
            serviceChargeAmount,
            totalAmount,
            items: { create: newItems },
          },
          include: { items: true, table: true },
        });
      }

      return tx.foodOrder.update({
        where: { id: order.id },
        data: {
          status: FoodOrderStatus.SENT_TO_KITCHEN,
          approvedByUserId: user.sub,
        },
        include: { items: true, table: true },
      });
    });

    this.realtime.emitToProperty(propertyId, 'food_order:updated', { orderId: order.id });
    if (approve) {
      await this.procurementService
        .applyAutoSopDeductionForOrder(propertyId, order.id, user.sub)
        .catch(() => undefined);
    }
    return updated;
  }

  async createWaiterDirectOrder(
    propertyId: string,
    dto: {
      tableId: string;
      items: Array<{ menuItemId: string; quantity: number; notes?: string }>;
      guestNotes?: string;
    },
    user: JwtUserPayload,
  ) {
    if (!dto.items?.length) throw new BadRequestException('Order items required');
    const table = await this.prisma.restaurantTable.findFirst({
      where: { id: dto.tableId, propertyId },
    });
    if (!table) throw new NotFoundException('Table not found');

    const settings = await this.prisma.propertySettings.findUnique({ where: { propertyId } });
    const foodGstPct = Number(settings?.foodGstPercent ?? 5);
    const servicePct = Number(settings?.serviceChargePercent ?? 0);

    const menuItems = await this.prisma.menuItem.findMany({
      where: { propertyId, id: { in: dto.items.map((i) => i.menuItemId) }, isAvailable: true },
    });
    const menuMap = new Map(menuItems.map((m) => [m.id, m]));

    let subtotal = new Prisma.Decimal(0);
    const orderItemsData = dto.items.map((reqItem) => {
      const m = menuMap.get(reqItem.menuItemId);
      if (!m) throw new NotFoundException(`Menu item ${reqItem.menuItemId} unavailable`);
      const qty = Math.max(1, reqItem.quantity);
      const lineTotal = m.price.mul(qty);
      subtotal = subtotal.add(lineTotal);
      return {
        menuItemId: m.id,
        itemName: m.name,
        quantity: qty,
        unitPrice: m.price,
        totalPrice: lineTotal,
        notes: reqItem.notes,
      };
    });

    const taxAmount = subtotal.mul(foodGstPct).div(100).toDecimalPlaces(2);
    const serviceChargeAmount = subtotal.mul(servicePct).div(100).toDecimalPlaces(2);
    const totalAmount = subtotal.add(taxAmount).add(serviceChargeAmount).toDecimalPlaces(2);

    const order = await this.prisma.foodOrder.create({
      data: {
        organizationId: user.organizationId,
        propertyId,
        orderNumber: `ORD-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 90)}`,
        source: FoodOrderSource.WAITER_DIRECT,
        status: FoodOrderStatus.SENT_TO_KITCHEN,
        tableId: table.id,
        guestNotes: dto.guestNotes,
        subtotal,
        taxAmount,
        serviceChargeAmount,
        totalAmount,
        paymentMode: FoodOrderPaymentMode.CASH,
        paymentStatus: FoodOrderPaymentStatus.UNPAID,
        createdByUserId: user.sub,
        approvedByUserId: user.sub,
        items: { create: orderItemsData },
      },
      include: { items: true, table: true },
    });

    this.realtime.emitToProperty(propertyId, 'food_order:updated', { orderId: order.id });
    return order;
  }

  async updateKitchenStatus(
    propertyId: string,
    orderId: string,
    nextStatus: 'ACCEPTED' | 'PREPARING' | 'READY' | 'DELIVERED',
  ) {
    const order = await this.prisma.foodOrder.findFirst({ where: { id: orderId, propertyId } });
    if (!order) throw new NotFoundException('Order not found');
    const now = new Date();
    const updated = await this.prisma.foodOrder.update({
      where: { id: order.id },
      data: {
        status: nextStatus as FoodOrderStatus,
        ...(nextStatus === 'ACCEPTED' ? { acceptedAt: now } : {}),
        ...(nextStatus === 'PREPARING' ? { preparedAt: now } : {}),
        ...(nextStatus === 'READY' ? { readyAt: now } : {}),
        ...(nextStatus === 'DELIVERED' ? { deliveredAt: now } : {}),
      },
      include: { items: true, room: true, table: true },
    });
    this.realtime.emitToProperty(propertyId, 'food_order:updated', { orderId: order.id });
    return updated;
  }

  async recordKitchenCounterPayment(
    propertyId: string,
    orderId: string,
    dto: {
      paymentMode: 'CASH' | 'ONLINE' | 'CARD' | 'UPI';
      paymentReference?: string;
      discountType?: 'AMOUNT' | 'PERCENT';
      discountValue?: number;
      discountReason?: string;
    },
    user: JwtUserPayload,
  ) {
    const order = await this.prisma.foodOrder.findFirst({
      where: { id: orderId, propertyId },
      include: { items: true, table: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.paymentStatus === FoodOrderPaymentStatus.PAID) {
      throw new ConflictException('Order is already paid');
    }
    if (order.source === FoodOrderSource.ROOM_QR) {
      throw new BadRequestException('Room QR orders are settled via Room Folio');
    }
    if (
      order.status === FoodOrderStatus.CANCELLED ||
      order.status === FoodOrderStatus.REJECTED ||
      order.status === FoodOrderStatus.PENDING_WAITER
    ) {
      throw new BadRequestException(`Cannot settle order in ${order.status} status`);
    }
    if (order.status !== FoodOrderStatus.DELIVERED) {
      throw new BadRequestException(
        `Order ${order.orderNumber} must be DELIVERED before counter settlement (current: ${order.status})`,
      );
    }

    const rawSubtotal = Number(order.subtotal);
    const rawVal = Number(dto.discountValue || 0);
    if (rawVal < 0) {
      throw new BadRequestException('Discount value cannot be negative');
    }
    if (dto.discountType === 'PERCENT' && rawVal > 100) {
      throw new BadRequestException('Percentage discount cannot exceed 100%');
    }
    let discountAmount = 0;
    if (rawVal > 0) {
      if (dto.discountType === 'PERCENT') {
        discountAmount = Number(((rawSubtotal * rawVal) / 100).toFixed(2));
      } else {
        discountAmount = Math.min(rawSubtotal, Number(rawVal.toFixed(2)));
      }
    }

    const settings = await this.prisma.propertySettings.findUnique({ where: { propertyId } });
    const foodGstPct = Number(settings?.foodGstPercent ?? 5);
    const discountedSubtotal = Math.max(0, rawSubtotal - discountAmount);
    const nextTax = Number(((discountedSubtotal * foodGstPct) / 100).toFixed(2));
    const serviceCharge = Number(order.serviceChargeAmount || 0);
    const nextTotal =
      discountAmount > 0
        ? Number((discountedSubtotal + nextTax + serviceCharge).toFixed(2))
        : Number(order.totalAmount);

    const discountNote =
      discountAmount > 0
        ? `[Discount: ₹${discountAmount.toFixed(2)}${dto.discountReason?.trim() ? ` (${dto.discountReason.trim()})` : ''}]`
        : null;
    const cleanedExistingNotes = (order.guestNotes || '').replace(/\[Discount:[^\]]+\]/gi, '').trim();
    const nextGuestNotes = [cleanedExistingNotes, discountNote].filter(Boolean).join(' | ') || null;

    const updated = await this.prisma.foodOrder.update({
      where: { id: order.id },
      data: {
        paymentMode: dto.paymentMode as FoodOrderPaymentMode,
        paymentStatus: FoodOrderPaymentStatus.PAID,
        paymentReference: dto.paymentReference,
        ...(discountAmount > 0
          ? {
              taxAmount: nextTax,
              totalAmount: nextTotal,
              guestNotes: nextGuestNotes,
            }
          : {}),
      },
      include: { items: true, table: true },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId,
      actorUserId: user.sub,
      action: 'KITCHEN_COUNTER_BILL_SETTLED',
      entityType: 'FoodOrder',
      entityId: order.id,
      metadata: {
        paymentMode: dto.paymentMode,
        amount: nextTotal.toFixed(2),
        discountAmount: discountAmount.toFixed(2),
        discountReason: dto.discountReason?.trim() || null,
      },
    });

    await this.procurementService
      .applyAutoSopDeductionForOrder(propertyId, order.id, user.sub)
      .catch(() => undefined);

    return updated;
  }

  async requestFoodCancellation(
    propertyId: string,
    orderId: string,
    reason: string,
    user: JwtUserPayload,
  ) {
    if (!reason || reason.trim().length < 3) {
      throw new BadRequestException('A cancellation reason is required');
    }
    const order = await this.prisma.foodOrder.findFirst({ where: { id: orderId, propertyId } });
    if (!order) throw new NotFoundException('Order not found');

    if (
      order.status === FoodOrderStatus.READY ||
      order.status === FoodOrderStatus.DELIVERED ||
      order.status === FoodOrderStatus.CANCELLED ||
      order.status === FoodOrderStatus.REJECTED
    ) {
      throw new BadRequestException(
        'Food is already prepared or order is closed — cancellation is not allowed.',
      );
    }

    const existingPending = await this.prisma.foodCancellationRequest.findFirst({
      where: { foodOrderId: order.id, status: 'PENDING' },
    });
    if (existingPending) {
      throw new ConflictException(
        'Cancellation is already requested for this order and is awaiting Admin approval.',
      );
    }

    const created = await this.prisma.foodCancellationRequest.create({
      data: {
        organizationId: user.organizationId,
        propertyId,
        foodOrderId: order.id,
        reason: reason.trim(),
        requestedByUserId: user.sub,
      },
    });

    this.realtime.emitToProperty(propertyId, 'food_order:updated', { orderId: order.id });
    return created;
  }

  async listTables(propertyId: string) {
    return this.prisma.restaurantTable.findMany({
      where: { propertyId, isActive: true },
      orderBy: { tableNumber: 'asc' },
    });
  }

  async upsertMenuItem(
    propertyId: string,
    user: JwtUserPayload,
    dto: {
      id?: string;
      categoryId: string;
      name: string;
      description?: string;
      price: number;
      isVeg?: boolean;
      isAvailable?: boolean;
    },
  ) {
    if (dto.id) {
      return this.prisma.menuItem.update({
        where: { id: dto.id },
        data: {
          name: dto.name,
          description: dto.description,
          price: new Prisma.Decimal(dto.price),
          isVeg: dto.isVeg ?? true,
          isAvailable: dto.isAvailable ?? true,
        },
      });
    }
    return this.prisma.menuItem.create({
      data: {
        organizationId: user.organizationId,
        propertyId,
        categoryId: dto.categoryId,
        name: dto.name,
        description: dto.description,
        price: new Prisma.Decimal(dto.price),
        isVeg: dto.isVeg ?? true,
        isAvailable: dto.isAvailable ?? true,
      },
    });
  }

  async deleteMenuItem(propertyId: string, itemId: string) {
    const existing = await this.prisma.menuItem.findFirst({
      where: { id: itemId, propertyId },
    });
    if (!existing) {
      throw new NotFoundException('Menu item not found');
    }
    const orderCount = await this.prisma.foodOrderItem.count({
      where: { menuItemId: itemId, propertyId },
    });
    if (orderCount > 0) {
      throw new ConflictException(
        'Cannot delete a menu item that has existing order history. Mark it Unavailable instead.',
      );
    }
    await this.prisma.menuItem.delete({ where: { id: itemId } });
    return { deleted: true, id: itemId };
  }

  async updateMealPackage(
    propertyId: string,
    mealId: string,
    dto: { pricePerPersonDay?: number; isActive?: boolean; servingWindow?: string },
  ) {
    return this.prisma.mealPackage.update({
      where: { id: mealId },
      data: {
        ...(dto.pricePerPersonDay !== undefined
          ? { pricePerPersonDay: new Prisma.Decimal(dto.pricePerPersonDay) }
          : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.servingWindow !== undefined ? { servingWindow: dto.servingWindow } : {}),
      },
    });
  }
}
