import { describe, expect, it } from 'vitest';
import { availableStock, assertAdjustment, weightedAverageCost } from './stock';

describe('inventory domain rules', () => {
  it('calculates sellable stock after reservations', () => expect(availableStock(8, 3)).toBe(5));
  it('rejects adjustments that consume reserved stock without override', () => {
    expect(() => assertAdjustment({ bucket: 'ON_HAND', delta: -5, onHand: 6, reserved: 2, damaged: 0, override: false })).toThrow();
  });
  it('requires an override to create negative stock', () => {
    expect(() => assertAdjustment({ bucket: 'ON_HAND', delta: -4, onHand: 2, reserved: 0, damaged: 0, override: false })).toThrow();
    expect(() => assertAdjustment({ bucket: 'ON_HAND', delta: -4, onHand: 2, reserved: 0, damaged: 0, override: true })).not.toThrow();
  });
  it('uses weighted cost with decimal precision and floors existing quantity', () => {
    expect(weightedAverageCost(-5, '100.00', 3, '150.00')).toBe('150.00');
    expect(weightedAverageCost(2, '100.00', 1, '101.00')).toBe('100.33');
  });
});
