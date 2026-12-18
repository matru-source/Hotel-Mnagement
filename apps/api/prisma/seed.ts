import { PrismaClient, PropertyType } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PERMISSION_CATALOG, SYSTEM_ROLE_DEFINITIONS } from './seed-catalog';
import { seedHrmsDemoData } from './seed-hrms-demo';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding permission catalog...');

  for (const perm of PERMISSION_CATALOG) {
    await prisma.permission.upsert({
      where: { code: perm.code },
      update: {
        module: perm.module,
        description: perm.description,
      },
      create: perm,
    });
  }

  const orgName = process.env.SEED_ORG_NAME?.trim() || 'Grand Horizon Hospitality';
  const orgSlug = process.env.SEED_ORG_SLUG?.trim() || 'grand-horizon';
  const propertyName = process.env.SEED_PROPERTY_NAME?.trim() || 'Grand Horizon Hotel & Bistro';
  const propertyCode = process.env.SEED_PROPERTY_CODE?.trim() || 'GHHB-01';
  const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim();
  const adminUsername = process.env.SEED_ADMIN_USERNAME?.trim();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;

  if (!adminEmail || !adminPassword) {
    console.log(
      'Permissions seeded. Skipping initial organization/admin user creation because SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are not set.',
    );
    return;
  }

  const resolvedUsername = adminUsername || adminEmail.split('@')[0];
  const passwordHash = await bcrypt.hash(adminPassword, 12);

  await prisma.$transaction(async (tx) => {
    const organization = await tx.organization.upsert({
      where: { slug: orgSlug },
      update: { name: orgName },
      create: {
        name: orgName,
        slug: orgSlug,
      },
    });

    const property = await tx.property.upsert({
      where: {
        organizationId_code: {
          organizationId: organization.id,
          code: propertyCode,
        },
      },
      update: { name: propertyName },
      create: {
        organizationId: organization.id,
        name: propertyName,
        code: propertyCode,
        type: PropertyType.HOTEL_AND_RESTAURANT,
        timezone: 'Asia/Kolkata',
        currency: 'INR',
      },
    });

    const allPermissions = await tx.permission.findMany();
    const permByCode = new Map(allPermissions.map((p) => [p.code, p.id]));

    const rolesByCode = new Map<string, string>();
    for (const roleDef of SYSTEM_ROLE_DEFINITIONS) {
      const role = await tx.role.upsert({
        where: {
          organizationId_code: {
            organizationId: organization.id,
            code: roleDef.code,
          },
        },
        update: {
          name: roleDef.name,
          description: roleDef.description,
          isSystem: roleDef.isSystem,
        },
        create: {
          organizationId: organization.id,
          code: roleDef.code,
          name: roleDef.name,
          description: roleDef.description,
          isSystem: roleDef.isSystem,
        },
      });
      rolesByCode.set(roleDef.code, role.id);

      await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
      const permissionIds = roleDef.permissions
        .map((code) => permByCode.get(code))
        .filter((id): id is string => Boolean(id));

      if (permissionIds.length > 0) {
        await tx.rolePermission.createMany({
          data: permissionIds.map((permissionId) => ({
            roleId: role.id,
            permissionId,
          })),
          skipDuplicates: true,
        });
      }
    }

    const adminUser = await tx.user.upsert({
      where: {
        organizationId_email: {
          organizationId: organization.id,
          email: adminEmail.toLowerCase(),
        },
      },
      update: {
        username: resolvedUsername.toLowerCase(),
        passwordHash,
        isActive: true,
      },
      create: {
        organizationId: organization.id,
        email: adminEmail.toLowerCase(),
        username: resolvedUsername.toLowerCase(),
        passwordHash,
        firstName: 'Master',
        lastName: 'Manager',
        isActive: true,
      },
    });

    const masterManagerRoleId = rolesByCode.get('MASTER_MANAGER');
    const superAdminRoleId = rolesByCode.get('SUPER_ADMIN');

    for (const roleId of [masterManagerRoleId, superAdminRoleId]) {
      if (!roleId) continue;
      const existing = await tx.userPropertyRole.findFirst({
        where: {
          userId: adminUser.id,
          propertyId: null,
          roleId,
        },
      });
      if (!existing) {
        await tx.userPropertyRole.create({
          data: {
            userId: adminUser.id,
            propertyId: null,
            roleId,
          },
        });
      }
    }

    await tx.auditLog.create({
      data: {
        organizationId: organization.id,
        propertyId: property.id,
        actorUserId: adminUser.id,
        action: 'SYSTEM_SEED_BOOTSTRAP',
        entityType: 'Organization',
        entityId: organization.id,
        metadata: {
          propertyCode: property.code,
          adminEmail: adminUser.email,
        },
      },
    });

    await seedHrmsDemoData(tx, organization.id, property.id);

    console.log(
      `Seeded organization "${organization.name}", property "${property.name}", system roles, 18-room demo data, and initial admin user "${adminUser.email}".`,
    );
  }, { timeout: 60000 });
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
