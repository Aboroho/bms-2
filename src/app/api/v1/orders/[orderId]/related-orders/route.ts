import { randomUUID } from 'node:crypto';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ orderId: string }> };
export async function GET(_request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    const user = await requireUser('orders.view');
    const { orderId } = await params;
    const order = await db.order.findUnique({ where: { publicId: orderId }, include: { store: { select: { publicId: true } } } });
    if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
    if (!user.isAdministrator && !user.assignedStores.some((store) => store.id === order.store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot view this order.');
    const links = await db.exchangeOrderLink.findMany({
      where: { OR: [{ originalOrderId: order.id }, { exchangeOrderId: order.id }] },
      include: {
        originalOrder: { include: { store: { select: { publicId: true } } } },
        exchangeOrder: { include: { store: { select: { publicId: true } } } },
        originalOrderLine: { select: { publicId: true, productTitleSnapshot: true, variantSkuSnapshot: true } },
        goodsReceipts: { select: { publicId: true, quantityReceived: true, status: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    const related = links.flatMap((link) => {
      const isOriginal = link.originalOrderId === order.id;
      const other = isOriginal ? link.exchangeOrder : link.originalOrder;
      if (!user.isAdministrator && !user.assignedStores.some((store) => store.id === other.store.publicId)) return [];
      return [{ direction: isOriginal ? 'exchange_order' : 'original_order', orderId: other.publicId, orderNumber: other.number, internalStatus: other.status.toLowerCase(), orderDate: other.orderDate.toISOString(), line: { id: link.originalOrderLine.publicId, productTitle: link.originalOrderLine.productTitleSnapshot, variantSku: link.originalOrderLine.variantSkuSnapshot, quantity: link.quantity }, goodsReceived: link.goodsReceipts.filter((receipt) => receipt.status !== 'REVERSED').reduce((sum, receipt) => sum + receipt.quantityReceived, 0), goodsReceipts: link.goodsReceipts.map((receipt) => ({ id: receipt.publicId, quantity: receipt.quantityReceived, status: receipt.status.toLowerCase() })), exchangeStatus: link.status.toLowerCase(), createdAt: link.createdAt.toISOString(), completedAt: link.completedAt?.toISOString() ?? null, revertedAt: link.revertedAt?.toISOString() ?? null, revertReason: link.revertReason }];
    });
    return success({ orderId: order.publicId, related }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
