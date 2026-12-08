import Decimal from 'decimal.js';
import { DomainError } from '@/backend/shared/domain/errors';

export function availableStock(onHand: number, reserved: number) {
  return onHand - reserved;
}

export function assertAdjustment(input: { bucket: 'ON_HAND' | 'DAMAGED'; delta: number; onHand: number; reserved: number; damaged: number; override: boolean }) {
  if (!Number.isSafeInteger(input.delta) || input.delta === 0) throw new DomainError('INVALID_QUANTITY', 'Quantity must be a non-zero whole number.');
  if (input.bucket === 'DAMAGED' && input.delta > 0) throw new DomainError('INVALID_BUCKET', 'Damaged stock may only be reduced by a write-off.');
  if (input.bucket === 'DAMAGED' && input.damaged + input.delta < 0) throw new DomainError('INSUFFICIENT_DAMAGED_STOCK', 'Damaged stock cannot become negative.');
  if (input.bucket === 'ON_HAND' && input.delta < 0 && input.onHand + input.delta < input.reserved && !input.override) {
    throw new DomainError('INSUFFICIENT_AVAILABLE_STOCK', 'This adjustment would reduce available stock below zero.', { available: availableStock(input.onHand, input.reserved), requestedDecrease: Math.abs(input.delta) });
  }
  if (input.bucket === 'ON_HAND' && input.onHand + input.delta < 0 && !input.override) throw new DomainError('NEGATIVE_STOCK_OVERRIDE_REQUIRED', 'An administrator override is required for negative stock.');
}

export function weightedAverageCost(existingQty: number, currentCost: string, receivedQty: number, actualCost: string) {
  if (receivedQty <= 0 || !Number.isSafeInteger(receivedQty)) throw new DomainError('INVALID_QUANTITY', 'Received quantity must be a positive whole number.');
  const quantity = Math.max(0, existingQty) + receivedQty;
  return new Decimal(Math.max(0, existingQty)).mul(currentCost).plus(new Decimal(receivedQty).mul(actualCost)).div(quantity).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}
