import { describe, expect, it } from 'vitest';
import { splitFinancialLine } from './line-split';

describe('order line financial splits', () => {
  it('allocates rounded amounts to returned units and gives remainder to retained units', () => {
    const { split, retained } = splitFinancialLine({ quantity: 3, listUnitPrice: '10.00', unitPrice: '9.00', lineDiscountType: 'FIXED', lineDiscountValue: '1.00', lineDiscountTotal: '1.00', netLineAmount: '26.00', costSnapshot: '4.00', costSnapshotQuantity: 3 }, 1);
    expect(split.lineDiscountTotal).toBe('0.33');
    expect(retained.lineDiscountTotal).toBe('0.67');
    expect(split.netLineAmount).toBe('8.67');
    expect(retained.netLineAmount).toBe('17.33');
    expect(split.costSnapshotQuantity + retained.costSnapshotQuantity).toBe(3);
  });

  it('rejects a full or invalid quantity partial split', () => {
    const line = { quantity: 2, listUnitPrice: '1.00', unitPrice: '1.00', lineDiscountType: null, lineDiscountValue: null, lineDiscountTotal: '0.00', netLineAmount: '2.00', costSnapshot: null, costSnapshotQuantity: 0 };
    expect(() => splitFinancialLine(line, 2)).toThrow();
    expect(() => splitFinancialLine(line, 0)).toThrow();
  });
});
