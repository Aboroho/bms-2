import Decimal from 'decimal.js';
import { DomainError } from '@/backend/shared/domain/errors';

type FinancialLine = { quantity: number; listUnitPrice: string; unitPrice: string; lineDiscountType: 'FIXED' | 'PERCENTAGE' | null; lineDiscountValue: string | null; lineDiscountTotal: string; netLineAmount: string; costSnapshot: string | null; costSnapshotQuantity: number };
function splitAmount(total: string, splitQuantity: number, quantity: number) {
  const whole = new Decimal(total).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const split = whole.mul(splitQuantity).div(quantity).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  return { split: split.toFixed(2), retained: whole.minus(split).toFixed(2) };
}

export function splitFinancialLine<T extends FinancialLine>(line: T, splitQuantity: number) {
  if (!Number.isSafeInteger(splitQuantity) || splitQuantity <= 0 || splitQuantity >= line.quantity) throw new DomainError('INVALID_SPLIT_QUANTITY', 'A partial split quantity must be positive and less than the source line quantity.');
  const returnedDiscount = splitAmount(line.lineDiscountTotal, splitQuantity, line.quantity);
  const returnedNet = splitAmount(line.netLineAmount, splitQuantity, line.quantity);
  const value = line.lineDiscountType === 'FIXED' && line.lineDiscountValue ? splitAmount(line.lineDiscountValue, splitQuantity, line.quantity) : null;
  const make = (quantity: number, discountTotal: string, netLineAmount: string, discountValue: string | null): T => ({
    ...line,
    quantity,
    lineDiscountTotal: discountTotal,
    netLineAmount,
    ...(line.lineDiscountType === 'FIXED' ? { lineDiscountValue: discountValue } : {}),
    costSnapshotQuantity: line.costSnapshot ? quantity : 0,
  });
  return {
    split: make(splitQuantity, returnedDiscount.split, returnedNet.split, value?.split ?? null),
    retained: make(line.quantity - splitQuantity, returnedDiscount.retained, returnedNet.retained, value?.retained ?? null),
  };
}
