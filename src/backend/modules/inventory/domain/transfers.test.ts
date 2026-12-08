import { describe, expect, it } from 'vitest';
import { assertTransferStoresAreDifferent, transferShortages } from './transfers';

describe('store transfers', () => {
  it('rejects identical source and destination stores', () => {
    expect(() => assertTransferStoresAreDifferent('store-a', 'store-a')).toThrow('Source and destination must be different.');
    expect(() => assertTransferStoresAreDifferent('store-a', 'store-b')).not.toThrow();
  });
  it('reports every shortage against available, not on-hand, stock', () => {
    const shortages = transferShortages([
      { variantId: 'v1', sku: 'SKU-1', quantity: 4 },
      { variantId: 'v2', sku: 'SKU-2', quantity: 2 },
    ], new Map([['v1', { onHand: 7, reserved: 5 }], ['v2', { onHand: 0, reserved: 0 }]]));
    expect(shortages).toEqual([
      { variantId: 'v1', sku: 'SKU-1', required: 4, available: 2, shortBy: 2 },
      { variantId: 'v2', sku: 'SKU-2', required: 2, available: 0, shortBy: 2 },
    ]);
  });
});
