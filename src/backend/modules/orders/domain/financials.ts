import Decimal from 'decimal.js';
import { DomainError } from '@/backend/shared/domain/errors';

type Discount = { type: 'FIXED' | 'PERCENTAGE'; value: string } | null;
type OrderLineInput = { quantity: number; unitPrice: string; lineDiscount?: Discount };
const asMoney = (value: string, field: string) => {
  const amount = new Decimal(value);
  if (!amount.isFinite() || amount.isNegative() || amount.decimalPlaces() > 2) throw new DomainError('INVALID_MONEY', `${field} must be a non-negative amount with no more than two decimals.`);
  return amount;
};
const money = (value: Decimal) => value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);

export function calculateDiscount(amount: Decimal, discount: Discount, field = 'Discount') {
  if (!discount) return new Decimal(0);
  const value = asMoney(discount.value, field);
  if (discount.type === 'PERCENTAGE') {
    if (value.greaterThan(100)) throw new DomainError('INVALID_DISCOUNT', `${field} percentage cannot exceed 100.`);
    return amount.mul(value).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  }
  if (value.greaterThan(amount)) throw new DomainError('DISCOUNT_EXCEEDS_AMOUNT', `${field} cannot exceed the product amount.`);
  return value;
}

function allocateDiscount(lines: Decimal[], totalDiscount: Decimal) {
  const totalCents = totalDiscount.mul(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  const lineCents = lines.map((line) => line.mul(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber());
  const totalNetCents = lineCents.reduce((sum, cents) => sum + cents, 0);
  if (totalCents === 0 || totalNetCents === 0) return lines.map(() => new Decimal(0));
  const parts = lineCents.map((cents, index) => {
    const exact = new Decimal(totalCents).mul(cents).div(totalNetCents);
    const floor = exact.toDecimalPlaces(0, Decimal.ROUND_FLOOR).toNumber();
    return { index, cents: floor, remainder: exact.minus(floor) };
  });
  let remainder = totalCents - parts.reduce((sum, part) => sum + part.cents, 0);
  parts.sort((a, b) => b.remainder.comparedTo(a.remainder) || a.index - b.index);
  for (let i = 0; remainder > 0; i++, remainder--) parts[i % parts.length]!.cents++;
  return parts.sort((a, b) => a.index - b.index).map((part) => new Decimal(part.cents).div(100));
}

export function calculateOrderTotals(lines: OrderLineInput[], orderDiscount: Discount, deliveryCharge = '0.00') {
  if (!lines.length) throw new DomainError('EMPTY_ORDER', 'An order must contain at least one line.');
  const calculated = lines.map((line) => {
    if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0) throw new DomainError('INVALID_QUANTITY', 'Order quantities must be positive whole numbers.');
    const unitPrice = asMoney(line.unitPrice, 'Unit price');
    const gross = unitPrice.mul(line.quantity).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const lineDiscount = calculateDiscount(gross, line.lineDiscount ?? null, 'Line discount');
    return { gross, lineDiscount, netBeforeOrderDiscount: gross.minus(lineDiscount) };
  });
  const grossProductAmount = calculated.reduce((sum, line) => sum.plus(line.gross), new Decimal(0));
  const lineDiscountTotal = calculated.reduce((sum, line) => sum.plus(line.lineDiscount), new Decimal(0));
  const netBeforeOrderDiscount = calculated.reduce((sum, line) => sum.plus(line.netBeforeOrderDiscount), new Decimal(0));
  const orderDiscountTotal = calculateDiscount(netBeforeOrderDiscount, orderDiscount, 'Order discount');
  const allocations = allocateDiscount(calculated.map((line) => line.netBeforeOrderDiscount), orderDiscountTotal);
  const netProductAmount = netBeforeOrderDiscount.minus(orderDiscountTotal);
  const delivery = asMoney(deliveryCharge, 'Delivery charge');
  const customerCollectableAmount = netProductAmount.plus(delivery);
  return {
    lines: calculated.map((line, index) => ({ gross: money(line.gross), lineDiscountTotal: money(line.lineDiscount), orderDiscountAllocation: money(allocations[index]!), netLineAmount: money(line.netBeforeOrderDiscount.minus(allocations[index]!)) })),
    grossProductAmount: money(grossProductAmount),
    lineDiscountTotal: money(lineDiscountTotal),
    orderDiscountTotal: money(orderDiscountTotal),
    netProductAmount: money(netProductAmount),
    deliveryCharge: money(delivery),
    customerCollectableAmount: money(customerCollectableAmount),
  };
}
