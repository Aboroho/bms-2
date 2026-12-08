import { DomainError } from '@/backend/shared/domain/errors';

export function assertTransferStoresAreDifferent(sourceStoreId: string, destinationStoreId: string) {
  if (sourceStoreId === destinationStoreId) throw new DomainError('INVALID_TRANSFER_STORES', 'Source and destination must be different.');
}

export function transferShortages(lines: Array<{ variantId: string; sku: string; quantity: number }>, balances: Map<string, { onHand: number; reserved: number }>) {
  return lines.flatMap((line) => {
    const balance = balances.get(line.variantId) ?? { onHand: 0, reserved: 0 };
    const available = balance.onHand - balance.reserved;
    return available < line.quantity ? [{ variantId: line.variantId, sku: line.sku, required: line.quantity, available, shortBy: line.quantity - available }] : [];
  });
}

export function assertDraftTransferCanCancel(status: string) {
  if (status !== 'DRAFT') throw new DomainError('TRANSFER_NOT_CANCELLABLE', 'Only a Draft transfer can be cancelled. In Transit stock must be received or corrected through an audited workflow.');
}
