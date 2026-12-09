import "dotenv/config";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "../src/generated/prisma/client";
import { hashPassword } from "../src/backend/modules/access-control/domain/password";
import { PERMISSION_CATALOG } from "../src/backend/modules/access-control/domain/permission-catalog";
import { createPublicId } from "../src/backend/shared/domain/public-id";

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required for initial setup.");

  const businessName = process.env.BUSINESS_NAME?.trim();
  const bootstrapUsername = process.env.BOOTSTRAP_ADMIN_USERNAME?.trim();
  const bootstrapName = process.env.BOOTSTRAP_ADMIN_NAME?.trim();
  const bootstrapEmail = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase() || undefined;
  const bootstrapPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const adapter = new PrismaMariaDb(databaseUrl);
  const prisma = new PrismaClient({ adapter });

  try {
    const existingAdministrator = await prisma.user.findFirst({ where: { role: { code: "administrator" } } });
    const passwordHash = existingAdministrator ? undefined : await requireBootstrapPassword(bootstrapPassword);

    await prisma.$transaction(async (transaction) => {
      const refundOptions = [
        ["refund_methods", "cash", "Cash"], ["refund_methods", "bkash", "bKash"], ["refund_methods", "nagad", "Nagad"], ["refund_methods", "bank_transfer", "Bank transfer"], ["refund_methods", "other", "Other"],
        ["refund_reasons", "returned_item", "Returned item"], ["refund_reasons", "cancelled_order", "Cancelled order"], ["refund_reasons", "goodwill", "Goodwill"], ["refund_reasons", "other", "Other"],
        ["adjustment_reasons", "count_correction", "Stock count correction"], ["adjustment_reasons", "opening_balance", "Opening balance"], ["adjustment_reasons", "write_off_damaged", "Write off damaged stock"], ["adjustment_reasons", "other", "Other"],
      ] as const;
      await transaction.settingOption.createMany({ data: refundOptions.map(([settingGroup, code, label], sortOrder) => ({ settingGroup, code, label, sortOrder, isActive: true })), skipDuplicates: true });

      const settings = await transaction.businessSettings.findUnique({ where: { id: 1 } });
      if (!settings) {
        if (!businessName) throw new Error("BUSINESS_NAME is required to create initial business settings.");
        await transaction.businessSettings.create({ data: { id: 1, businessName } });
      }

      const administratorRole = await transaction.role.upsert({
        where: { code: "administrator" },
        update: { name: "Administrator", isSystem: true, description: "Fixed system administrator role." },
        create: {
          publicId: createPublicId(),
          code: "administrator",
          name: "Administrator",
          isSystem: true,
          description: "Fixed system administrator role.",
        },
      });

      const permissionIdByCode = new Map<string, bigint>();
      for (const permission of PERMISSION_CATALOG) {
        const storedPermission = await transaction.permission.upsert({
          where: { code: permission.code },
          update: { module: permission.module, description: permission.description },
          create: permission,
          select: { id: true, code: true },
        });
        permissionIdByCode.set(storedPermission.code, storedPermission.id);
      }

      await transaction.rolePermission.createMany({
        data: PERMISSION_CATALOG.map(({ code }) => ({
          roleId: administratorRole.id,
          permissionId: permissionIdByCode.get(code)!,
        })),
        skipDuplicates: true,
      });

      if (!existingAdministrator) {
        if (!bootstrapUsername || !bootstrapName || !passwordHash) {
          throw new Error("Set BOOTSTRAP_ADMIN_USERNAME, BOOTSTRAP_ADMIN_NAME, and BOOTSTRAP_ADMIN_PASSWORD for first setup.");
        }
        const conflict = await transaction.user.findFirst({
          where: { OR: [
            { username: bootstrapUsername },
            ...(bootstrapEmail ? [{ email: bootstrapEmail }] : []),
          ] },
          select: { id: true },
        });
        if (conflict) throw new Error("The bootstrap username or email is already assigned to another account.");

        await transaction.user.create({
          data: {
            publicId: createPublicId(),
            name: bootstrapName,
            username: bootstrapUsername,
            email: bootstrapEmail,
            passwordHash,
            roleId: administratorRole.id,
            status: "active",
          },
        });
      }
    }, { maxWait: 10_000, timeout: 60_000 });

    console.info("Initial business settings, permissions, and Administrator role are ready.");
    if (!existingAdministrator) console.info("The bootstrap Administrator account was created.");
  } finally {
    await prisma.$disconnect();
  }
}

async function requireBootstrapPassword(password: string | undefined): Promise<string> {
  if (!password || password.length < 12 || password.length > 1024) {
    throw new Error("BOOTSTRAP_ADMIN_PASSWORD must be between 12 and 1024 characters for first setup.");
  }
  return hashPassword(password);
}

main().catch((error: unknown) => {
  // Driver errors can contain connection details. Never print their message or URL.
  console.error("Initial setup failed.", error instanceof Error ? error.name : "UnknownError");
  process.exitCode = 1;
});
