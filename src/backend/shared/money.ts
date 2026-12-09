export type Money = bigint;

/** Exact BDT arithmetic represented as integer paisa. */
export function money(value: string | number | bigint): Money {
  if (typeof value === "bigint") return value;
  const raw = String(value).trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(raw)) throw new Error("Invalid monetary amount");
  const negative = raw.startsWith("-");
  const [whole, fraction = ""] = raw.replace(/^-/, "").split(".");
  const paisa = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return negative ? -paisa : paisa;
}
export function formatMoney(amount: Money): string {
  const sign = amount < 0n ? "-" : "";
  const absolute = amount < 0n ? -amount : amount;
  return `${sign}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
}
export function multiplyMoney(unit: Money, quantity: number): Money {
  if (!Number.isSafeInteger(quantity) || quantity < 0) throw new Error("Quantity must be a non-negative whole number");
  return unit * BigInt(quantity);
}
export function percentage(amount: Money, rate: string | number): Money {
  const basisPoints = Math.round(Number(rate) * 100);
  if (!Number.isFinite(basisPoints) || basisPoints < 0 || basisPoints > 10000) throw new Error("Percentage must be between 0 and 100");
  return (amount * BigInt(basisPoints) + 5000n) / 10000n;
}
export function weightedAverage(oldQuantity: number, oldCost: string, received: number, actualCost: string): string {
  const totalQuantity = Math.max(0, oldQuantity) + received;
  if (!Number.isSafeInteger(received) || received <= 0 || totalQuantity <= 0) throw new Error("Received quantity must be positive");
  const total = BigInt(Math.max(0, oldQuantity)) * money(oldCost) + BigInt(received) * money(actualCost);
  // Round half-up to the nearest paisa.
  return formatMoney((total + BigInt(totalQuantity) / 2n) / BigInt(totalQuantity));
}
export function allocateProportionally(total: Money, weights: Money[]): Money[] {
  if (!weights.length) return [];
  if (weights.some((weight) => weight < 0n)) throw new Error("Allocation weights cannot be negative");
  const denominator = weights.reduce((sum, weight) => sum + weight, 0n);
  if (total < 0n || total > denominator) throw new Error("Allocation exceeds its base amount");
  if (denominator === 0n) return weights.map(() => 0n);
  let remaining = total;
  return weights.map((weight, index) => {
    if (index === weights.length - 1) return remaining;
    let share = (total * weight + denominator / 2n) / denominator;
    if (share > remaining) share = remaining;
    remaining -= share;
    return share;
  });
}
export function calculateOrderTotals(lines: Array<{ unitPrice: string; quantity: number; discount?: string }>, orderDiscount: string | { type: "FIXED" | "PERCENTAGE"; value: string }, delivery: string) {
  const gross = lines.reduce((sum, line) => sum + multiplyMoney(money(line.unitPrice), line.quantity), 0n);
  const lineDiscount = lines.reduce((sum, line) => sum + money(line.discount ?? "0"), 0n);
  const amountAfterLineDiscounts = gross - lineDiscount;
  if (amountAfterLineDiscounts < 0n) throw new Error("Line discounts cannot exceed the product amount");
  const discount = typeof orderDiscount === "string"
    ? money(orderDiscount)
    : orderDiscount.type === "PERCENTAGE" ? percentage(amountAfterLineDiscounts, orderDiscount.value) : money(orderDiscount.value);
  if (discount > amountAfterLineDiscounts) throw new Error("Discount cannot exceed the product amount");
  return { gross: formatMoney(gross), lineDiscount: formatMoney(lineDiscount), orderDiscount: formatMoney(discount), net: formatMoney(amountAfterLineDiscounts - discount), total: formatMoney(amountAfterLineDiscounts - discount + money(delivery)) };
}
