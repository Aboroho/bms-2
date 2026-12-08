import Decimal from 'decimal.js';
import { DomainError } from '@/backend/shared/domain/errors';

export function remainingQuantity(ordered: number, received: number) {
  return Math.max(ordered - received, 0);
}

export function splitReceiptQuantity(requested: number, remaining: number, overReceivingAllowed: boolean) {
  if (!Number.isSafeInteger(requested) || requested <= 0) throw new DomainError('INVALID_QUANTITY', 'Received quantity must be a positive whole number.');
  const overReceived = Math.max(requested - Math.max(remaining, 0), 0);
  if (overReceived > 0 && !overReceivingAllowed) throw new DomainError('OVER_RECEIVING_NOT_AUTHORISED', 'Receiving exceeds the remaining ordered quantity.');
  return { received: requested, overReceived, remainingAfter: Math.max(remaining - requested, 0) };
}

export function purchaseStatus(lines: Array<{ ordered: number; received: number }>) {
  if (lines.length > 0 && lines.every((line) => line.received >= line.ordered)) return 'RECEIVED' as const;
  if (lines.some((line) => line.received > 0)) return 'PARTIALLY_RECEIVED' as const;
  return 'PENDING' as const;
}

export function plannedLineTotal(quantity: number, unitCost: string) {
  if (!Number.isSafeInteger(quantity) || quantity <= 0) throw new DomainError('INVALID_QUANTITY', 'Ordered quantity must be a positive whole number.');
  if (!new Decimal(unitCost).isFinite() || new Decimal(unitCost).isNegative()) throw new DomainError('INVALID_UNIT_COST', 'Unit cost must be a non-negative amount.');
  return new Decimal(unitCost).mul(quantity).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}
