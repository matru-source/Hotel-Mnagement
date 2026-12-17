import {
  MealPeriod,
  ProcurementCategory,
  Prisma,
  PrismaClient,
  RoomCleaningStatus,
  RoomOccupancyStatus,
} from '@prisma/client';

type TxClient = Omit<
  PrismaClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'
>;

export async function seedHrmsDemoData(
  tx: TxClient,
  organizationId: string,
  propertyId: string,
) {
  // 1. Property Settings (Dynamic GST, 10:00 AM checkout + 15m grace + Day-2 rate)
  await tx.propertySettings.upsert({
    where: { propertyId },
    update: {},
    create: {
      organizationId,
      propertyId,
      brandName: 'Sylvana House',
      brandTagline: '18-Room Forest Sanctuary',
      roomGstPercent: new Prisma.Decimal('18.00'),
      foodGstPercent: new Prisma.Decimal('5.00'),
      serviceChargePercent: new Prisma.Decimal('0.00'),
      checkoutTime: '10:00',
      gracePeriodMinutes: 15,
      lateCheckoutCharge: new Prisma.Decimal('0.00'),
      lateCheckoutUseRoomRate: true,
    },
  });

  // 2. 18 Rooms across 3 categories (Standard 101-106, Deluxe 201-208, Suite 301-304)
  const roomSpecs = [
    {
      code: 'STD',
      name: 'Standard',
      description: '360 sq ft · Courtyard cedar view · Rain shower',
      baseRate: '260.00',
      maxOccupancy: 2,
      numbers: ['101', '102', '103', '104', '105', '106'],
      floor: '1',
    },
    {
      code: 'DLX',
      name: 'Deluxe',
      description: '480 sq ft · Private forest balcony · Soaking tub',
      baseRate: '380.00',
      maxOccupancy: 3,
      numbers: ['201', '202', '203', '204', '205', '206', '207', '208'],
      floor: '2',
    },
    {
      code: 'STE',
      name: 'Suite',
      description: '820 sq ft · Sunken lounge · Stone fireplace',
      baseRate: '620.00',
      maxOccupancy: 4,
      numbers: ['301', '302', '303', '304'],
      floor: '3',
    },
  ];

  for (const spec of roomSpecs) {
    const rt = await tx.roomType.upsert({
      where: { propertyId_code: { propertyId, code: spec.code } },
      update: {
        name: spec.name,
        description: spec.description,
        baseRate: new Prisma.Decimal(spec.baseRate),
        maxOccupancy: spec.maxOccupancy,
        isActive: true,
      },
      create: {
        organizationId,
        propertyId,
        code: spec.code,
        name: spec.name,
        description: spec.description,
        baseRate: new Prisma.Decimal(spec.baseRate),
        maxOccupancy: spec.maxOccupancy,
        isActive: true,
      },
    });

    for (const roomNumber of spec.numbers) {
      await tx.room.upsert({
        where: { propertyId_roomNumber: { propertyId, roomNumber } },
        update: {},
        create: {
          organizationId,
          propertyId,
          roomTypeId: rt.id,
          roomNumber,
          floor: spec.floor,
          occupancyStatus: RoomOccupancyStatus.VACANT,
          cleaningStatus: RoomCleaningStatus.INSPECTED,
          isActive: true,
        },
      });
    }
  }

  // 3. 12 Restaurant Tables (T-01 to T-12)
  for (let i = 1; i <= 12; i++) {
    const tableNumber = `T-${String(i).padStart(2, '0')}`;
    await tx.restaurantTable.upsert({
      where: { propertyId_tableNumber: { propertyId, tableNumber } },
      update: {},
      create: {
        organizationId,
        propertyId,
        tableNumber,
        capacity: i <= 6 ? 2 : i <= 10 ? 4 : 6,
        qrCodeToken: `qr-${tableNumber.toLowerCase()}`,
        isOccupied: false,
        isActive: true,
      },
    });
  }

  // 4. Advance Meal Packages (5 periods)
  const meals = [
    {
      period: MealPeriod.BREAKFAST,
      name: 'Breakfast',
      description: 'Sourdough tartine, orchard eggs, and single-origin pour-over.',
      pricePerPersonDay: '38.00',
      servingWindow: '07:00 – 10:30',
    },
    {
      period: MealPeriod.BRUNCH,
      name: 'Brunch',
      description: 'Smoked trout brioche, citrus tart, and botanical spritz.',
      pricePerPersonDay: '52.00',
      servingWindow: '10:30 – 13:30',
    },
    {
      period: MealPeriod.LUNCH,
      name: 'Lunch',
      description: 'Foraged mushroom risotto, herb oil, and estate greens.',
      pricePerPersonDay: '64.00',
      servingWindow: '12:30 – 15:00',
    },
    {
      period: MealPeriod.SNACKS,
      name: 'Snacks',
      description: 'Alpine cheese board, spiced nuts, and copper-pot tea service.',
      pricePerPersonDay: '28.00',
      servingWindow: '15:30 – 17:30',
    },
    {
      period: MealPeriod.DINNER,
      name: 'Dinner',
      description: 'Five-course seasonal tasting menu with sommelier pairing.',
      pricePerPersonDay: '95.00',
      servingWindow: '18:30 – 22:00',
    },
  ];

  for (const meal of meals) {
    await tx.mealPackage.upsert({
      where: { propertyId_period: { propertyId, period: meal.period } },
      update: {},
      create: {
        organizationId,
        propertyId,
        period: meal.period,
        name: meal.name,
        description: meal.description,
        pricePerPersonDay: new Prisma.Decimal(meal.pricePerPersonDay),
        servingWindow: meal.servingWindow,
        isActive: true,
      },
    });
  }

  // 5. Menu Categories & Items
  const catMains = await tx.menuCategory.upsert({
    where: { propertyId_name: { propertyId, name: 'Mains' } },
    update: {},
    create: { organizationId, propertyId, name: 'Mains', sortOrder: 1 },
  });
  const catStarters = await tx.menuCategory.upsert({
    where: { propertyId_name: { propertyId, name: 'Starters & Grazing' } },
    update: {},
    create: { organizationId, propertyId, name: 'Starters & Grazing', sortOrder: 2 },
  });

  const existingItems = await tx.menuItem.count({ where: { propertyId } });
  if (existingItems === 0) {
    await tx.menuItem.createMany({
      data: [
        {
          organizationId,
          propertyId,
          categoryId: catMains.id,
          name: 'Forest Risotto',
          description: 'Foraged chanterelles, aged parmesan, herb oil.',
          price: new Prisma.Decimal('34.00'),
          isVeg: true,
          prepTimeMinutes: 18,
        },
        {
          organizationId,
          propertyId,
          categoryId: catMains.id,
          name: 'Venison & Jus',
          description: 'Roasted root purée, juniper reduction, thyme.',
          price: new Prisma.Decimal('48.00'),
          isVeg: false,
          prepTimeMinutes: 22,
        },
        {
          organizationId,
          propertyId,
          categoryId: catStarters.id,
          name: 'Orchard Tartine',
          description: 'Wood-fired sourdough, whipped ricotta, figs.',
          price: new Prisma.Decimal('22.00'),
          isVeg: true,
          prepTimeMinutes: 12,
        },
        {
          organizationId,
          propertyId,
          categoryId: catStarters.id,
          name: 'Smoked Trout',
          description: 'Toasted brioche, pickled fennel, citrus glaze.',
          price: new Prisma.Decimal('32.00'),
          isVeg: false,
          prepTimeMinutes: 14,
        },
        {
          organizationId,
          propertyId,
          categoryId: catStarters.id,
          name: 'Alpine Grazing',
          description: 'Aged Gruyère, wildflower honey, copper-pot tea.',
          price: new Prisma.Decimal('28.00'),
          isVeg: true,
          prepTimeMinutes: 10,
        },
      ],
    });
  }

  // 6. Demo Supplier & Inventory Items (Kitchen + Rooms)
  const supplierCount = await tx.supplier.count({ where: { propertyId } });
  if (supplierCount === 0) {
    await tx.supplier.create({
      data: {
        organizationId,
        propertyId,
        name: 'Cedar Valley Provisions',
        contactName: 'Arjun Nair',
        phone: '+91 98765 43210',
        email: 'supply@cedarvalley.example',
      },
    });
  }

  const inventoryItems = [
    {
      sku: 'KIT-RICE-01',
      name: 'Carnaroli Risotto Rice',
      category: ProcurementCategory.KITCHEN,
      unit: 'kg',
      currentStock: '4.00',
      minStockThreshold: '10.00',
      unitCost: '450.00',
    },
    {
      sku: 'KIT-OIL-01',
      name: 'Cold-Pressed Olive Oil',
      category: ProcurementCategory.KITCHEN,
      unit: 'L',
      currentStock: '3.00',
      minStockThreshold: '8.00',
      unitCost: '920.00',
    },
    {
      sku: 'RM-TOWEL-01',
      name: 'Egyptian Cotton Bath Towels',
      category: ProcurementCategory.ROOMS,
      unit: 'pcs',
      currentStock: '12.00',
      minStockThreshold: '20.00',
      unitCost: '650.00',
    },
    {
      sku: 'RM-AMEN-01',
      name: 'Botanical Bath Amenity Kit',
      category: ProcurementCategory.ROOMS,
      unit: 'kits',
      currentStock: '45.00',
      minStockThreshold: '25.00',
      unitCost: '180.00',
    },
  ];

  for (const item of inventoryItems) {
    await tx.inventoryItem.upsert({
      where: { propertyId_sku: { propertyId, sku: item.sku } },
      update: {},
      create: {
        organizationId,
        propertyId,
        sku: item.sku,
        name: item.name,
        category: item.category,
        unit: item.unit,
        currentStock: new Prisma.Decimal(item.currentStock),
        minStockThreshold: new Prisma.Decimal(item.minStockThreshold),
        unitCost: new Prisma.Decimal(item.unitCost),
      },
    });
  }
}
