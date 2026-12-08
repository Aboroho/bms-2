import Decimal from 'decimal.js';

export type RefundLimitOrder = { channel: string; amountPaid: string | null; courierCollectedAmount: string | null; customerCollectableAmount: string };
export function calculateRefundLimit(order: RefundLimitOrder, activeRefundAmounts: string[]) {
  const limit = order.channel.toUpperCase() === 'IN_STORE'
    ? new Decimal(order.amountPaid ?? '0')
    : new Decimal(order.courierCollectedAmount ?? order.customerCollectableAmount);
  const refunded = activeRefundAmounts.reduce((sum, amount) => sum.plus(amount), new Decimal(0));
  const remaining = Decimal.max(0, limit.minus(refunded));
  return { limit: limit.toFixed(2), totalRefunded: refunded.toFixed(2), remaining: remaining.toFixed(2), overLimit: refunded.greaterThan(limit) };
}
