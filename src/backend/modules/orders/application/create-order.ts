import "server-only";
import { createHash } from "node:crypto";
import { db } from "@/backend/infrastructure-database";
import { AppError, forbidden, notFound, validationError } from "@/backend/shared/errors";
import { allocateProportionally, calculateOrderTotals, formatMoney, money, multiplyMoney, percentage } from "@/backend/shared/money";
import { normalizeBangladeshiPhone } from "@/backend/shared/phone";
import type { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { orderCreateSchema } from "@/shared/contracts/orders";

type Input = z.infer<typeof orderCreateSchema>;
function sequence(prefix: string, value: bigint) { return `${prefix}-${String(value).padStart(6, "0")}`; }
async function nextNumber(tx: Prisma.TransactionClient, name: string, prefix: string) {
  await tx.documentSequence.upsert({ where: { name }, create: { name, value: 1n }, update: { value: { increment: 1n } } });
  const row = await tx.documentSequence.findUniqueOrThrow({ where: { name } });
  return sequence(prefix, row.value);
}
export async function createOrder(actor: { id: string; permissions: string[]; assignedStores: { id: string }[] }, input: Input, idempotencyKey?: string) {
  if (!actor.permissions.includes("*") && !actor.assignedStores.some((store) => store.id === input.storeId)) throw forbidden();
  if (input.channel !== "IN_STORE" && !input.customerPhone) throw validationError("A phone number is required for online orders.");
  if (input.channel !== "IN_STORE" && !input.deliveryAddress?.trim()) throw validationError("A delivery address is required for online orders.");
  if (input.channel === "IN_STORE" && money(input.deliveryCharge) !== 0n) throw validationError("In-store orders cannot have a delivery charge.");
  const customerPhone = input.customerPhone ? normalizeBangladeshiPhone(input.customerPhone) : undefined;
  const orderDate = input.orderDate ? new Date(input.orderDate) : new Date();
  if (!Number.isFinite(orderDate.getTime()) || orderDate.getTime() > Date.now()) throw validationError("Order date must be valid and cannot be in the future.");
  const normalizedLines = Array.from(new Map(input.lines.map((line) => [line.variantId, line])).values());
  if (normalizedLines.length !== input.lines.length) throw validationError("A variant may appear only once in an order.");
  const requestHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  return db.$transaction(async (tx) => {
    if (idempotencyKey) {
      const previous = await tx.idempotencyRecord.findUnique({ where: { userId_key: { userId: actor.id, key: idempotencyKey } } });
      if (previous) {
        if (previous.requestHash !== requestHash) throw new AppError(409, "IDEMPOTENCY_KEY_REUSED", "This idempotency key was already used for a different request.");
        return previous.response as object;
      }
    }
    const store = await tx.store.findFirst({ where: { id: input.storeId, active: true } });
    if (!store) throw notFound();
    const variants = await tx.productVariant.findMany({ where: { id: { in: normalizedLines.map((line) => line.variantId) }, active: true, product: { active: true } }, include: { product: true, balances: { where: { storeId: input.storeId } } } });
    if (variants.length !== normalizedLines.length) throw validationError("One or more selected variants are unavailable.");
    const priced = normalizedLines.map((line) => {
      const variant = variants.find((item) => item.id === line.variantId)!;
      const defaultUnit = variant.discountPrice ?? variant.sellingPrice ?? variant.product.discountPrice ?? variant.product.sellingPrice;
      const list = variant.sellingPrice ?? variant.product.sellingPrice;
      const unit = line.unitPrice ?? defaultUnit;
      if (!unit || money(unit.toString()) < 0n || !list) throw validationError(`A valid selling price is not configured for ${variant.sku}.`);
      if (line.unitPrice !== undefined && defaultUnit && money(line.unitPrice) !== money(defaultUnit.toString()) && !actor.permissions.includes("*") && !actor.permissions.includes("orders.edit_price")) throw forbidden();
      const lineGross = multiplyMoney(money(unit.toString()), line.quantity);
      const lineDiscount = line.lineDiscount.type === "PERCENTAGE" ? percentage(lineGross, line.lineDiscount.value) : money(line.lineDiscount.value);
      if (lineDiscount > lineGross) throw validationError(`Line discount cannot exceed the amount for ${variant.sku}.`);
      const available = (variant.balances[0]?.onHand ?? 0) - (variant.balances[0]?.reserved ?? 0);
      return { ...line, variant, unitPrice: unit.toString(), listPrice: list.toString(), lineDiscountAmount: formatMoney(lineDiscount), lineTotal: formatMoney(lineGross - lineDiscount), available };
    });
    const totals = calculateOrderTotals(priced.map((line) => ({ unitPrice: line.unitPrice, quantity: line.quantity, discount: line.lineDiscountAmount })), input.orderDiscount, input.deliveryCharge);
    const orderDiscountShares = allocateProportionally(money(totals.orderDiscount), priced.map((line) => money(line.lineTotal)));
    const shortages = priced.filter((line) => line.available < line.quantity).map((line) => ({ variantId: line.variant.id, sku: line.variant.sku, required: line.quantity, available: line.available, shortBy: line.quantity - line.available }));
    if (input.channel === "IN_STORE" && shortages.length) throw new AppError(409, "INSUFFICIENT_AVAILABLE_STOCK", "In-store sales cannot include unavailable stock.", { shortages });
    const status = input.channel === "IN_STORE" ? "DELIVERED" : shortages.length ? "PRE_ORDER" : "PENDING";
    let customerId = input.customerId;
    if (customerId) {
      const matchedCustomer = await tx.customer.findUnique({ where: { id: customerId }, select: { id: true, phone: true, alternatePhone: true, active: true } });
      if (!matchedCustomer) throw notFound();
      if (!matchedCustomer.active) throw validationError("Archived customers cannot be linked to a new order.");
      if (customerPhone && matchedCustomer.phone !== customerPhone && matchedCustomer.alternatePhone !== customerPhone) throw validationError("The selected customer does not match the entered phone number.");
    } else if (customerPhone) {
      const customer = await tx.customer.create({ data: { name: input.customerName, phone: customerPhone } });
      customerId = customer.id;
    }
    const orderNumber = await nextNumber(tx, "orders", "ORD");
    const order = await tx.order.create({ data: {
      orderNumber, storeId: input.storeId, customerId, channel: input.channel, orderDate, internalStatus: status,
      customerName: input.customerName, customerPhone: customerPhone ?? null, deliveryAddress: input.deliveryAddress || null,
      grossProductAmount: totals.gross, lineDiscount: totals.lineDiscount, orderDiscount: totals.orderDiscount,
      deliveryCharge: input.deliveryCharge, total: totals.total,
      amountPaid: input.channel === "IN_STORE" ? totals.total : "0.00", notes: input.notes,
      lines: { create: priced.map((line, index) => ({ variantId: line.variant.id, skuSnapshot: line.variant.sku, productNameSnapshot: line.variant.product.name,
        quantity: line.quantity, unitPrice: line.unitPrice, listPrice: line.listPrice, discount: line.lineDiscountAmount,
        orderDiscountAllocation: formatMoney(orderDiscountShares[index]), lineTotal: line.lineTotal, costSnapshot: input.channel === "IN_STORE" ? line.variant.averageCost : null,
        lineStatus: input.channel === "IN_STORE" ? "DELIVERED" : "PENDING", deliveredAt: input.channel === "IN_STORE" ? new Date() : null })) },
    }, include: { lines: true } });
    if (input.channel === "IN_STORE") {
      for (const line of priced) {
        await tx.inventoryBalance.upsert({ where: { variantId_storeId: { variantId: line.variant.id, storeId: input.storeId } }, create: { variantId: line.variant.id, storeId: input.storeId }, update: {} });
        const changed = await tx.$executeRaw`UPDATE inventory_balances SET on_hand = on_hand - ${line.quantity}, version = version + 1 WHERE variant_id = ${line.variant.id} AND store_id = ${input.storeId} AND on_hand - reserved >= ${line.quantity}`;
        if (changed !== 1) throw new AppError(409, "INSUFFICIENT_AVAILABLE_STOCK", `Stock changed for ${line.variant.sku}. Refresh and try again.`);
        await tx.inventoryMovement.create({ data: { variantId: line.variant.id, storeId: input.storeId, bucket: "ON_HAND", quantity: -line.quantity, type: "IN_STORE_SALE", referenceType: "order", referenceId: order.id, actorId: actor.id } });
      }
    }
    await tx.orderStatusHistory.create({ data: { orderId: order.id, fromStatus: null, toStatus: status, actorId: actor.id, source: "USER" } });
    await tx.activityLog.create({ data: { actorId: actor.id, action: "order.created", module: "orders", resourceId: order.id, after: { orderNumber, status, total: totals.total } } });
    const response = JSON.parse(JSON.stringify(order)) as Record<string, unknown>;
    if (idempotencyKey) await tx.idempotencyRecord.create({ data: { userId: actor.id, key: idempotencyKey, requestHash, response: response as Prisma.InputJsonValue } });
    return response;
  }, { maxWait: 10000, timeout: 20000 });
}
