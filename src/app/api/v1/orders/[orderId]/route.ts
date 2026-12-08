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
    const order = await db.order.findUnique({ where: { publicId: orderId }, include: { store: true, customer: { select: { publicId: true } }, originalOrder: { select: { publicId: true, number: true } }, lines: { include: { variant: { include: { product: true } } }, orderBy: { id: 'asc' } }, statusHistory: { include: { actor: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 100 } } });
    if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
    if (!user.isAdministrator && !user.assignedStores.some((store) => store.id === order.store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot view this order.');
    const canSeeCosts = user.permissions.includes('costs.view');
    return success({
      id: order.publicId, orderNumber: order.number, channel: order.channel.toLowerCase(), internalStatus: order.status.toLowerCase(), courierStatus: order.courierStatus, settlementStatus: order.settlementStatus.toLowerCase(), inventoryState: order.inventoryState.toLowerCase(), version: order.version, orderDate: order.orderDate.toISOString(), store: { id: order.store.publicId, name: order.store.name },
      customer: { id: order.customer?.publicId ?? null, name: order.customerNameSnapshot, primaryPhone: order.customerPhoneSnapshot, alternativePhone: order.customerAlternativePhoneSnapshot, address: order.addressSnapshot, district: order.districtSnapshot },
      totals: { grossProductAmount: order.grossProductAmount.toFixed(2), lineDiscountTotal: order.lineDiscountTotal.toFixed(2), orderDiscountType: order.orderDiscountType?.toLowerCase() ?? null, orderDiscountValue: order.orderDiscountValue?.toFixed(2) ?? null, orderDiscountTotal: order.orderDiscountTotal.toFixed(2), netProductAmount: order.netProductAmount.toFixed(2), deliveryCharge: order.deliveryCharge.toFixed(2), customerCollectableAmount: order.customerCollectableAmount.toFixed(2), amountPaid: order.amountPaid?.toFixed(2) ?? null, courierCollectedAmount: canSeeCosts ? order.courierCollectedAmount?.toFixed(2) ?? null : undefined },
      internalNote: order.internalNote, courierNote: order.courierNote, originalOrder: order.originalOrder ? { id: order.originalOrder.publicId, number: order.originalOrder.number } : null,
      lines: order.lines.map((line) => ({ id: line.publicId, variantId: line.variant.publicId, productTitle: line.productTitleSnapshot, productSku: line.productSkuSnapshot, variantSku: line.variantSkuSnapshot, variantLabel: line.variantLabelSnapshot, quantity: line.quantity, lineStatus: line.lineStatus?.toLowerCase() ?? null, listUnitPrice: line.listUnitPrice.toFixed(2), unitPrice: line.unitPrice.toFixed(2), lineDiscountType: line.lineDiscountType?.toLowerCase() ?? null, lineDiscountValue: line.lineDiscountValue?.toFixed(2) ?? null, lineDiscountTotal: line.lineDiscountTotal.toFixed(2), netLineAmount: line.netLineAmount.toFixed(2), costSnapshot: canSeeCosts ? line.costSnapshot?.toFixed(2) ?? null : undefined, costSnapshotQuantity: canSeeCosts ? line.costSnapshotQuantity : undefined, deliveredAt: line.deliveredAt?.toISOString() ?? null })),
      history: order.statusHistory.map((history) => ({ fromStatus: history.fromStatus?.toLowerCase() ?? null, toStatus: history.toStatus.toLowerCase(), source: history.changeSource.toLowerCase(), reason: history.reason, actor: history.actor?.name ?? 'System', createdAt: history.createdAt.toISOString() })),
    }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
