import { randomUUID } from 'node:crypto';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser } from '@/backend/modules/access/application/session';
import { remainingQuantity } from '@/backend/modules/purchasing/domain/purchase';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';
type Params = { params: Promise<{ purchaseId: string }> };

export async function GET(_request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    const user = await requireUser('purchases.view');
    const { purchaseId } = await params;
    const purchase = await db.purchase.findUnique({ where: { publicId: purchaseId }, include: { supplier: true, store: true, lines: { include: { variant: true } }, batches: { include: { store: true, lines: { include: { variant: true } } }, orderBy: { batchNumber: 'asc' } } } });
    if (!purchase) throw new AppError(404, 'PURCHASE_NOT_FOUND', 'Purchase not found.');
    if (!user.isAdministrator && !user.assignedStores.some((store) => store.id === purchase.store.publicId)) throw new AppError(404, 'PURCHASE_NOT_FOUND', 'Purchase not found.');
    const data = {
      id: purchase.publicId, number: purchase.number, status: purchase.status.toLowerCase(), version: purchase.version,
      supplier: { id: purchase.supplier.publicId, name: purchase.supplierNameSnapshot, phone: purchase.supplierPhoneSnapshot },
      receivingStore: { id: purchase.store.publicId, name: purchase.store.name }, purchaseDate: purchase.purchaseDate.toISOString().slice(0, 10), supplierInvoiceNumber: purchase.supplierInvoiceNumber, note: purchase.note,
      orderedTotal: user.permissions.includes('costs.view') ? purchase.orderedTotal.toFixed(2) : undefined,
      lines: purchase.lines.map((line) => ({ variantId: line.variant.publicId, productTitle: line.productTitleSnapshot, sku: line.variantSkuSnapshot, variantLabel: line.variantLabelSnapshot, quantityOrdered: line.orderedQuantity, quantityReceived: line.receivedQuantity, quantityOverReceived: line.overReceivedQuantity, remainingQuantity: remainingQuantity(line.orderedQuantity, line.receivedQuantity), ...(user.permissions.includes('costs.view') ? { plannedUnitCost: line.unitCost.toFixed(2), lineTotal: line.lineTotal.toFixed(2) } : {}) })),
      receipts: purchase.batches.map((batch) => ({ id: batch.publicId, batchNumber: batch.batchNumber, receivedAt: batch.receivedAt.toISOString().slice(0, 10), store: { id: batch.store.publicId, name: batch.store.name }, note: batch.note, lines: batch.lines.map((line) => ({ variantId: line.variant.publicId, quantityReceived: line.quantity, quantityOverReceived: line.quantityOverReceived, ...(user.permissions.includes('costs.view') ? { actualUnitCost: line.actualUnitCost.toFixed(2), lineCostTotal: line.lineCostTotal.toFixed(2), averageCostBefore: line.averageCostBefore.toFixed(2), averageCostAfter: line.averageCostAfter.toFixed(2) } : {}) })) })),
      createdAt: purchase.createdAt.toISOString(),
    };
    return success(data, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
