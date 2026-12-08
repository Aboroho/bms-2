import { randomUUID } from 'node:crypto';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ orderId: string }> };
export async function GET(_request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    const user = await requireUser('orders.view');
    if (!user.permissions.includes('exchanges.manage')) throw new AppError(403, 'FORBIDDEN', 'Exchange permission is required.');
    const { orderId } = await params;
    const order = await db.order.findUnique({ where: { publicId: orderId }, include: { store: { select: { publicId: true } }, lines: { orderBy: { id: 'asc' } } } });
    if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
    if (!user.isAdministrator && !user.assignedStores.some((store) => store.id === order.store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot exchange items for this store.');
    const now = new Date();
    await db.exchangeSelection.updateMany({ where: { originalOrderId: order.id, status: 'OPEN', expiresAt: { lte: now } }, data: { status: 'EXPIRED' } });
    const active = await db.exchangeSelectionLine.findMany({ where: { selection: { originalOrderId: order.id, status: 'OPEN', expiresAt: { gt: now } } }, select: { originalOrderLineId: true, quantity: true } });
    const reserved = new Map<number, number>();
    for (const line of active) reserved.set(line.originalOrderLineId, (reserved.get(line.originalOrderLineId) ?? 0) + line.quantity);
    const lines = order.lines.filter((line) => line.lineStatus?.toUpperCase() === 'DELIVERED').map((line) => ({ id: line.publicId, productTitle: line.productTitleSnapshot, productSku: line.productSkuSnapshot, variantSku: line.variantSkuSnapshot, variantLabel: line.variantLabelSnapshot, deliveredQuantity: line.quantity, eligibleQuantity: reserved.has(line.id) ? 0 : line.quantity, unitPrice: line.unitPrice.toFixed(2), lineAmount: line.netLineAmount.toFixed(2) })).filter((line) => line.eligibleQuantity > 0);
    return success({ orderId: order.publicId, version: order.version, lines }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
