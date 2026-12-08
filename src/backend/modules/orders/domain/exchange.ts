import { DomainError } from '@/backend/shared/domain/errors';

export type ExchangeLineState = { lineId: string; quantity: number; status: string | null };

export function validateExchangeSelection(lines: ExchangeLineState[], selections: Array<{ orderLineId: string; quantity: number }>) {
  if (!selections.length) throw new DomainError('EMPTY_EXCHANGE_SELECTION', 'Select at least one delivered line for exchange.');
  if (new Set(selections.map((line) => line.orderLineId)).size !== selections.length) throw new DomainError('DUPLICATE_EXCHANGE_LINE', 'Each original line may be selected only once.');
  const byId = new Map(lines.map((line) => [line.lineId, line]));
  return selections.map((selection) => {
    const line = byId.get(selection.orderLineId);
    if (!line) throw new DomainError('INVALID_EXCHANGE_LINE', 'One or more selected lines do not belong to this order.');
    if (line.status?.toUpperCase() !== 'DELIVERED') throw new DomainError('EXCHANGE_LINE_NOT_ELIGIBLE', 'Only Delivered quantities can be selected for exchange.');
    if (!Number.isSafeInteger(selection.quantity) || selection.quantity < 1 || selection.quantity > line.quantity) throw new DomainError('INVALID_EXCHANGE_QUANTITY', 'Exchange quantity must be a positive whole number no greater than the eligible quantity.');
    return { line, quantity: selection.quantity };
  });
}
