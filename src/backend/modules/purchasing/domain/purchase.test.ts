import { describe, expect, it } from 'vitest';
import { plannedLineTotal, purchaseStatus, remainingQuantity, splitReceiptQuantity } from './purchase';

describe('purchase receipt rules', () => {
  it('never allows remaining quantity to go below zero', () => {
    expect(remainingQuantity(8, 5)).toBe(3);
    expect(remainingQuantity(8, 12)).toBe(0);
  });
  it('separates over-received units from fulfilled ordered quantity', () => {
    expect(splitReceiptQuantity(7, 3, true)).toEqual({ received: 7, overReceived: 4, remainingAfter: 0 });
    expect(() => splitReceiptQuantity(7, 3, false)).toThrow();
  });
  it('derives statuses from all purchase lines', () => {
    expect(purchaseStatus([{ ordered: 4, received: 0 }])).toBe('PENDING');
    expect(purchaseStatus([{ ordered: 4, received: 1 }, { ordered: 3, received: 0 }])).toBe('PARTIALLY_RECEIVED');
    expect(purchaseStatus([{ ordered: 4, received: 5 }, { ordered: 3, received: 3 }])).toBe('RECEIVED');
  });
  it('uses exact decimal arithmetic for planned line totals', () => {
    expect(plannedLineTotal(3, '0.10')).toBe('0.30');
    expect(() => plannedLineTotal(2, '-1.00')).toThrow();
  });
});
