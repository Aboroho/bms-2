import { describe, expect, it } from 'vitest';
import { calculateRefundLimit } from './refunds';

describe('refund limits', () => {
  it('uses paid amount for in-store orders', () => {
    expect(calculateRefundLimit({ channel: 'IN_STORE', amountPaid: '500.00', courierCollectedAmount: '900.00', customerCollectableAmount: '700.00' }, ['125.00'])).toEqual({ limit: '500.00', totalRefunded: '125.00', remaining: '375.00', overLimit: false });
  });
  it('prefers known courier collection for online orders', () => {
    expect(calculateRefundLimit({ channel: 'FACEBOOK', amountPaid: null, courierCollectedAmount: '600.00', customerCollectableAmount: '800.00' }, ['100.00', '250.00'])).toEqual({ limit: '600.00', totalRefunded: '350.00', remaining: '250.00', overLimit: false });
  });
  it('falls back to collectable and clamps remaining at zero', () => {
    expect(calculateRefundLimit({ channel: 'WEBSITE', amountPaid: null, courierCollectedAmount: null, customerCollectableAmount: '200.00' }, ['210.00'])).toEqual({ limit: '200.00', totalRefunded: '210.00', remaining: '0.00', overLimit: true });
  });
});
