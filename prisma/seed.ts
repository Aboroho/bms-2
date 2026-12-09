import bcrypt from "bcryptjs";
import { db } from "../src/backend/infrastructure-database";

async function main() {
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!password || password.length < 12) throw new Error("Set BOOTSTRAP_ADMIN_PASSWORD to a unique value of at least 12 characters before running the secure bootstrap seed.");
  const username = process.env.BOOTSTRAP_ADMIN_USERNAME?.trim() || "admin";
  const storeName = process.env.BOOTSTRAP_STORE_NAME?.trim() || "Main Store";
  const storeCode = process.env.BOOTSTRAP_STORE_CODE?.trim() || "MAIN";
  await db.businessSetting.upsert({ where: { id: 1 }, create: { id: 1, businessName: process.env.BUSINESS_NAME?.trim() || "Shoes & Bags" }, update: {} });
  const store = await db.store.upsert({ where: { code: storeCode }, create: { name: storeName, code: storeCode }, update: {} });
  const role = await db.role.upsert({ where: { name: "Administrator" }, create: { name: "Administrator", permissions: ["*"] }, update: { permissions: ["*"] } });
  const existing = await db.user.findUnique({ where: { username } });
  if (!existing) {
    const passwordHash = await bcrypt.hash(password, 12);
    await db.user.create({ data: { username, name: process.env.BOOTSTRAP_ADMIN_NAME?.trim() || "Administrator", email: process.env.BOOTSTRAP_ADMIN_EMAIL?.trim() || null, passwordHash, roleId: role.id, primaryStoreId: store.id, stores: { create: { storeId: store.id, isPrimary: true } } } });
  }
  console.info(`Bootstrap complete for ${username} and store ${store.code}. No customer, product, stock, or transaction fixtures were created.`);
}
main().catch((error) => { console.error("Bootstrap failed:", error); process.exitCode = 1; }).finally(async () => db.$disconnect());
