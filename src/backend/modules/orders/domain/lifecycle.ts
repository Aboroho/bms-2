export type OrderLineState = { status: string | null; inspectionStatus?: string | null };
const EXCHANGE_STATES = ['EXCHANGE_PROCESSING', 'EXCHANGED'];
const RETURN_STATES = ['RETURN_PROCESSING', 'RETURNED'];

export function deriveOrderStatus(lines: OrderLineState[]) {
  if (!lines.length) return 'PENDING' as const;
  const statuses = lines.map((line) => line.status?.toUpperCase() ?? 'PENDING');
  if (statuses.some((status) => EXCHANGE_STATES.includes(status))) {
    if (statuses.every((status) => status === 'EXCHANGED')) return 'EXCHANGED' as const;
    if (statuses.some((status) => status === 'EXCHANGED')) return 'PARTIALLY_EXCHANGED' as const;
    return 'EXCHANGE_PROCESSING' as const;
  }
  if (statuses.every((status) => status === 'RETURNED')) return lines.every((line) => line.inspectionStatus?.toUpperCase() === 'DAMAGED') ? 'DAMAGED' as const : 'RETURNED' as const;
  if (statuses.some((status) => RETURN_STATES.includes(status))) return statuses.every((status) => RETURN_STATES.includes(status)) ? 'RETURN_PROCESSING' as const : 'PARTIALLY_DELIVERED' as const;
  if (statuses.every((status) => status === 'DELIVERED')) return 'DELIVERED' as const;
  if (statuses.every((status) => status === 'DISPATCHED')) return 'DISPATCHED' as const;
  if (statuses.some((status) => ['DELIVERED', 'DISPATCHED'].includes(status))) return 'PARTIALLY_DELIVERED' as const;
  return 'PENDING' as const;
}
