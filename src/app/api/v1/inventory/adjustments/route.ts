import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/backend/infrastructure-database";
import { requireUser } from "@/backend/modules/auth/application/session";
import { api, bodyOf } from "@/backend/shared/http";
import { AppError, forbidden, notFound, validationError } from "@/backend/shared/errors";
const schema = z.object({ storeId: z.string().min(1), variantId: z.string().min(1), quantity: z.number().int().min(-100000).max(100000).refine((v) => v !== 0), bucket: z.enum(["ON_HAND", "DAMAGED"]).default("ON_HAND"), reason: z.string().trim().min(5).max(500), override: z.boolean().default(false) });
export async function POST(request: NextRequest) {
 return api(request, async () => {
  const user = await requireUser("inventory.adjust");
  const input = await bodyOf(request, schema);
  if (!user.permissions.includes("*") && !user.assignedStores.some((s) => s.id === input.storeId)) throw forbidden();
  if (input.bucket === "DAMAGED" && input.quantity >= 0) throw validationError("Damaged stock may only be reduced by a write-off.");
  if (input.override && !user.permissions.includes("*") && !user.permissions.includes("inventory.override")) throw forbidden();
  return db.$transaction(async (tx) => {
   const variant = await tx.productVariant.findUnique({ where: { id: input.variantId }, include: { product: true } });
   if (!variant) throw notFound();
   await tx.inventoryBalance.upsert({ where: { variantId_storeId: { variantId: input.variantId, storeId: input.storeId } }, create: { variantId: input.variantId, storeId: input.storeId }, update: {} });
   const sequenceName = "adjustments";
   await tx.documentSequence.upsert({ where: { name: sequenceName }, create: { name: sequenceName, value: 1n }, update: { value: { increment: 1n } } });
   const count = (await tx.documentSequence.findUniqueOrThrow({ where: { name: sequenceName } })).value;
   const adjustmentNumber = `ADJ-${String(count).padStart(6, "0")}`;
   const adjustment = await tx.inventoryAdjustment.create({ data: { adjustmentNumber, storeId: input.storeId, reason: input.reason, actorId: user.id, lines: { create: { variantId: input.variantId, quantity: input.quantity, bucket: input.bucket } } } });
   let affected: number;
   if (input.bucket === "DAMAGED") {
     affected = await tx.$executeRaw`UPDATE inventory_balances SET damaged = damaged + ${input.quantity}, version = version + 1 WHERE variant_id = ${input.variantId} AND store_id = ${input.storeId} AND damaged >= ${-input.quantity}`;
   } else if (input.quantity < 0 && !input.override) {
     affected = await tx.$executeRaw`UPDATE inventory_balances SET on_hand = on_hand + ${input.quantity}, version = version + 1 WHERE variant_id = ${input.variantId} AND store_id = ${input.storeId} AND on_hand + ${input.quantity} - reserved >= 0`;
   } else {
     affected = await tx.$executeRaw`UPDATE inventory_balances SET on_hand = on_hand + ${input.quantity}, version = version + 1 WHERE variant_id = ${input.variantId} AND store_id = ${input.storeId}`;
   }
   if (affected !== 1) throw new AppError(409, "INSUFFICIENT_AVAILABLE_STOCK", "The adjustment would result in an invalid stock balance.", { overrideRequired: input.bucket === "ON_HAND" });
   const type = input.bucket === "DAMAGED" ? "DAMAGED_WRITE_OFF" : "ADJUSTMENT";
   await tx.inventoryMovement.create({ data: { variantId: input.variantId, storeId: input.storeId, bucket: input.bucket, quantity: input.quantity, type, referenceType: "adjustment", referenceId: adjustment.id, reason: input.reason, actorId: user.id } });
   await tx.activityLog.create({ data: { actorId: user.id, action: "inventory.adjusted", module: "inventory", resourceId: adjustment.id, reason: input.reason, after: { adjustmentNumber, variantId: input.variantId, quantity: input.quantity, bucket: input.bucket, override: input.override } } });
   return { ...adjustment, variant: { id: variant.id, sku: variant.sku, productName: variant.product.name } };
  });
 });
}
