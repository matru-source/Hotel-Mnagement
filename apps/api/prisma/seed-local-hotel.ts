import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';
import { Prisma, PrismaClient, RoomCleaningStatus, RoomOccupancyStatus } from '@prisma/client';

/**
 * Local-only Stage 2 realistic test hotel catalog seeder.
 * Enforces that DATABASE_URL & DIRECT_URL resolve exclusively to localhost:5433/hrms_local_db.
 */
function loadAndVerifyLocalEnv() {
  const envLocalPath = path.resolve(__dirname, '../../../.env.local');
  if (!fs.existsSync(envLocalPath)) {
    throw new Error(`.env.local not found at ${envLocalPath}`);
  }
  const parsed = dotenv.parse(fs.readFileSync(envLocalPath, 'utf8'));

  for (const key of ['DATABASE_URL', 'DIRECT_URL'] as const) {
    const raw = parsed[key];
    if (!raw) {
      throw new Error(`${key} is missing in .env.local`);
    }
    const url = new URL(raw);
    const db = url.pathname.replace(/^\//, '');
    if (
      (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') ||
      url.port !== '5433' ||
      db !== 'hrms_local_db'
    ) {
      throw new Error(`ABORT: ${key} must target localhost:5433/hrms_local_db`);
    }
    process.env[key] = raw;
    console.log(`${key} verified -> ${url.hostname}:${url.port}/${db}`);
  }
}

async function main() {
  loadAndVerifyLocalEnv();
  const prisma = new PrismaClient();

  try {
    const property = await prisma.property.findFirst({
      where: { code: 'GHHB-01', organization: { slug: 'grand-horizon' } },
      select: { id: true, organizationId: true, name: true, code: true },
    });

    if (!property) {
      throw new Error('Seeded Grand Horizon property GHHB-01 not found in hrms_local_db');
    }

    const roomTypesSpec = [
      {
        code: 'SUP-TW',
        name: 'Superior Twin Room',
        description:
          'Refined dual-bed accommodation overlooking the courtyard with dedicated work desk and marble bath.',
        baseRate: '145.00',
        maxOccupancy: 2,
        rooms: [
          { roomNumber: '105', floor: '1', occupancyStatus: RoomOccupancyStatus.VACANT, cleaningStatus: RoomCleaningStatus.CLEAN, isActive: true },
          { roomNumber: '106', floor: '1', occupancyStatus: RoomOccupancyStatus.VACANT, cleaningStatus: RoomCleaningStatus.CLEAN, isActive: true },
        ],
      },
      {
        code: 'DLX-KG',
        name: 'Deluxe King Room',
        description:
          'Spacious king sanctuary with artisan linens, rainfall shower, and curated hospitality amenities.',
        baseRate: '165.00',
        maxOccupancy: 2,
        rooms: [
          { roomNumber: '101', floor: '1', occupancyStatus: RoomOccupancyStatus.VACANT, cleaningStatus: RoomCleaningStatus.CLEAN, isActive: true },
          { roomNumber: '102', floor: '1', occupancyStatus: RoomOccupancyStatus.VACANT, cleaningStatus: RoomCleaningStatus.CLEAN, isActive: true },
          { roomNumber: '103', floor: '1', occupancyStatus: RoomOccupancyStatus.VACANT, cleaningStatus: RoomCleaningStatus.CLEAN, isActive: true },
          { roomNumber: '104', floor: '1', occupancyStatus: RoomOccupancyStatus.OUT_OF_SERVICE, cleaningStatus: RoomCleaningStatus.DIRTY, isActive: false },
        ],
      },
      {
        code: 'EXEC-ST',
        name: 'Executive Garden Suite',
        description:
          'Separate living salon and private balcony overlooking landscaped gardens with executive lounge privileges.',
        baseRate: '245.00',
        maxOccupancy: 3,
        rooms: [
          { roomNumber: '201', floor: '2', occupancyStatus: RoomOccupancyStatus.VACANT, cleaningStatus: RoomCleaningStatus.CLEAN, isActive: true },
          { roomNumber: '202', floor: '2', occupancyStatus: RoomOccupancyStatus.VACANT, cleaningStatus: RoomCleaningStatus.CLEAN, isActive: true },
          { roomNumber: '203', floor: '2', occupancyStatus: RoomOccupancyStatus.VACANT, cleaningStatus: RoomCleaningStatus.CLEAN, isActive: true },
        ],
      },
      {
        code: 'FAM-2B',
        name: 'Family Two-Bedroom Suite',
        description:
          'Expansive corner suite with interconnecting bedrooms and generous lounge seating for family stays.',
        baseRate: '320.00',
        maxOccupancy: 4,
        rooms: [
          { roomNumber: '301', floor: '3', occupancyStatus: RoomOccupancyStatus.VACANT, cleaningStatus: RoomCleaningStatus.CLEAN, isActive: true },
          { roomNumber: '302', floor: '3', occupancyStatus: RoomOccupancyStatus.VACANT, cleaningStatus: RoomCleaningStatus.CLEAN, isActive: true },
          { roomNumber: '303', floor: '3', occupancyStatus: RoomOccupancyStatus.OUT_OF_SERVICE, cleaningStatus: RoomCleaningStatus.DIRTY, isActive: true },
        ],
      },
    ];

    const summary: Array<{ code: string; name: string; activeBookableUnits: number; totalUnits: number }> = [];

    for (const rt of roomTypesSpec) {
      const roomType = await prisma.roomType.upsert({
        where: {
          propertyId_code: {
            propertyId: property.id,
            code: rt.code,
          },
        },
        update: {
          name: rt.name,
          description: rt.description,
          baseRate: new Prisma.Decimal(rt.baseRate),
          maxOccupancy: rt.maxOccupancy,
          isActive: true,
        },
        create: {
          organizationId: property.organizationId,
          propertyId: property.id,
          code: rt.code,
          name: rt.name,
          description: rt.description,
          baseRate: new Prisma.Decimal(rt.baseRate),
          maxOccupancy: rt.maxOccupancy,
          isActive: true,
        },
      });

      let activeBookable = 0;
      for (const r of rt.rooms) {
        await prisma.room.upsert({
          where: {
            propertyId_roomNumber: {
              propertyId: property.id,
              roomNumber: r.roomNumber,
            },
          },
          update: {
            roomTypeId: roomType.id,
            floor: r.floor,
            occupancyStatus: r.occupancyStatus,
            cleaningStatus: r.cleaningStatus,
            isActive: r.isActive,
          },
          create: {
            organizationId: property.organizationId,
            propertyId: property.id,
            roomTypeId: roomType.id,
            roomNumber: r.roomNumber,
            floor: r.floor,
            occupancyStatus: r.occupancyStatus,
            cleaningStatus: r.cleaningStatus,
            isActive: r.isActive,
          },
        });
        if (r.isActive && r.occupancyStatus !== RoomOccupancyStatus.OUT_OF_SERVICE) {
          activeBookable += 1;
        }
      }

      summary.push({
        code: rt.code,
        name: rt.name,
        activeBookableUnits: activeBookable,
        totalUnits: rt.rooms.length,
      });
    }

    console.log(JSON.stringify({ property: property.code, roomTypes: summary }, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
