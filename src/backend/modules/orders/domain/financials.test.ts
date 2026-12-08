import { describe, expect, it } from 'vitest';
import { calculateOrderTotals } from './financials';

describe('order financials', () => {
  it('calculates line and order discounts using exact decimal arithmetic', () => {
    const result = calculateOrderTotals([
      { quantity: 2, unitPrice: '10.00', lineDiscount: { type: 'FIXED', value: '1.00' } },
      { quantity: 1, unitPrice: '5.00' },
    ], { type: 'PERCENTAGE', value: '10' }, '2.50');
    expect(result.grossProductAmount).toBe('25.00');
    expect(result.lineDiscountTotal).toBe('1.00');
    expect(result.orderDiscountTotal).toBe('2.40');
    expect(result.netProductAmount).toBe('21.60');
    expect(result.customerCollectableAmount).toBe('24.10');
    expect(result.lines.reduce((sum, line) => sum + Number(line.netLineAmount), 0)).toBeCloseTo(21.6);
  });

  it('allocates rounding remainder deterministically and preserves total cents', () => {
    const result = calculateOrderTotals([{ quantity: 1, unitPrice: '0.01' }, { quantity: 1, unitPrice: '0.01' }, { quantity: 1, unitPrice: '0.01' }], { type: 'FIXED', value: '0.01' });
    expect(result.lines.map((line) => line.netLineAmount)).toEqual(['0.00', '0.01', '0.01']);
    expect(result.netProductAmount).toBe('0.02');
  });

  it('rejects invalid quantities, negative money and excessive discounts', () => {
    expect(() => calculateOrderTotals([{ quantity: 0, unitPrice: '1' }], null)).toThrow();
    expect(() => calculateOrderTotals([{ quantity: 1, unitPrice: '-1' }], null)).toThrow();
    expect(() => calculateOrderTotals([{ quantity: 1, unitPrice: '2.00' }], { type: 'FIXED', value: '3.00' })).toThrow();
    expect(() => calculateOrderTotals([{ quantity: 1, unitPrice: '2.00' }], { type: 'PERCENTAGE', value: '101' })).toThrow();
  });
});
