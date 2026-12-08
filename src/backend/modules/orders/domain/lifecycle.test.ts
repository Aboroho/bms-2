import { describe, expect, it } from 'vitest';
import { deriveOrderStatus } from './lifecycle';

describe('post-dispatch order status derivation', () => {
  it('derives delivery and partial delivery from line states', () => {
    expect(deriveOrderStatus([{ status: 'DISPATCHED' }, { status: 'DISPATCHED' }])).toBe('DISPATCHED');
    expect(deriveOrderStatus([{ status: 'DELIVERED' }, { status: 'DELIVERED' }])).toBe('DELIVERED');
    expect(deriveOrderStatus([{ status: 'DELIVERED' }, { status: 'DISPATCHED' }])).toBe('PARTIALLY_DELIVERED');
  });
  it('derives return and damaged states separately from inspection outcomes', () => {
    expect(deriveOrderStatus([{ status: 'RETURN_PROCESSING' }, { status: 'RETURN_PROCESSING' }])).toBe('RETURN_PROCESSING');
    expect(deriveOrderStatus([{ status: 'RETURNED', inspectionStatus: 'DAMAGED' }, { status: 'RETURNED', inspectionStatus: 'DAMAGED' }])).toBe('DAMAGED');
    expect(deriveOrderStatus([{ status: 'RETURNED', inspectionStatus: 'RESTOCKED' }, { status: 'RETURNED', inspectionStatus: 'DAMAGED' }])).toBe('RETURNED');
  });
  it('derives partial exchange independently', () => {
    expect(deriveOrderStatus([{ status: 'EXCHANGED' }, { status: 'EXCHANGE_PROCESSING' }])).toBe('PARTIALLY_EXCHANGED');
    expect(deriveOrderStatus([{ status: 'EXCHANGED' }, { status: 'EXCHANGED' }])).toBe('EXCHANGED');
  });
});
