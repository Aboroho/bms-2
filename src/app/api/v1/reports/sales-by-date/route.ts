import { randomUUID } from 'node:crypto';
import Decimal from 'decimal.js';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => { const time = Date.parse(`${value}T00:00:00Z`); return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value; });
function localDate(value: Date) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(value); }
function fromLocalDate(value: string) { return new Date(`${value}T00:00:00+06:00`); }
type Day = { date: string; orderIds: Set<number>; units: number; gross: Decimal; discounts: Decimal; netSales: Decimal; deliveryCharge: Decimal; customerCollectable: Decimal; collected: Decimal; settled: Decimal };

export async function GET(request: Request) {
  const requestId = randomUUID();
  try {
    const user = await requireUser('reports.view'); const search = new URL(request.url).searchParams;
    const from = dateSchema.safeParse(search.get('from')); const to = dateSchema.safeParse(search.get('to'));
    if (!from.success || !to.success) throw new AppError(422, 'INVALID_DATE_RANGE', 'Provide from and to dates in YYYY-MM-DD format.');
    const start = fromLocalDate(from.data); const endExclusive = new Date(fromLocalDate(to.data).getTime() + 86_400_000);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(endExclusive.getTime()) || from.data > to.data || endExclusive.getTime() - start.getTime() > 366 * 86_400_000) throw new AppError(422, 'INVALID_DATE_RANGE', 'Date range must be chronological and no longer than 366 days.');
    const storeParam = search.get('storeId');
    if (storeParam && !user.isAdministrator && !user.assignedStores.some((store) => store.id === storeParam)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot report on this store.');
    const assignedStoreIds = user.isAdministrator ? undefined : user.assignedStores.map((store) => store.id);
    const selectedStores = await db.store.findMany({ where: { status: 'ACTIVE', ...(storeParam ? { publicId: storeParam } : assignedStoreIds ? { publicId: { in: assignedStoreIds } } : {}) }, orderBy: { name: 'asc' }, select: { id: true, publicId: true, name: true } });
    if (storeParam && !selectedStores.length) throw new AppError(404, 'STORE_NOT_FOUND', 'Store not found or inactive.');
    const storeIds = selectedStores.map((store) => store.id);
    if (!storeIds.length) return success({ rows: [], stores: selectedStores, totals: { orders: 0, units: 0, gross: '0.00', discounts: '0.00', netSales: '0.00', deliveryCharge: '0.00', customerCollectable: '0.00', collected: '0.00', settled: '0.00' }, meta: { dateBasis: 'line delivery / realisation date', timezone: 'Asia/Dhaka', from: from.data, to: to.data } }, requestId);
    const channelParam = search.get('channel'); const channel = channelParam ? channelParam.toUpperCase() : undefined;
    if (channel && !['IN_STORE', 'FACEBOOK', 'INSTAGRAM', 'WEBSITE', 'PHONE', 'MARKETPLACE', 'OTHER'].includes(channel)) throw new AppError(422, 'INVALID_CHANNEL', 'Choose a supported order channel.');
    const orders = await db.order.findMany({
      where: { storeId: { in: storeIds }, ...(channel ? { channel: channel as 'IN_STORE' | 'FACEBOOK' | 'INSTAGRAM' | 'WEBSITE' | 'PHONE' | 'MARKETPLACE' | 'OTHER' } : {}), lines: { some: { deliveredAt: { gte: start, lt: endExclusive } } } },
      include: { lines: { where: { deliveredAt: { gte: start, lt: endExclusive } }, select: { id: true, quantity: true, listUnitPrice: true, netLineAmount: true, deliveredAt: true } } },
    });
    const days = new Map<string, Day>();
    const ensureDay = (date: string) => {
      let day = days.get(date);
      if (!day) { day = { date, orderIds: new Set(), units: 0, gross: new Decimal(0), discounts: new Decimal(0), netSales: new Decimal(0), deliveryCharge: new Decimal(0), customerCollectable: new Decimal(0), collected: new Decimal(0), settled: new Decimal(0) }; days.set(date, day); }
      return day;
    };
    for (let time = start.getTime(); time < endExclusive.getTime(); time += 86_400_000) ensureDay(localDate(new Date(time)));
    for (const order of orders) {
      const realizedLines = order.lines.filter((line) => line.deliveredAt);
      if (!realizedLines.length) continue;
      const firstDate = realizedLines.map((line) => localDate(line.deliveredAt!)).sort()[0]!;
      const firstDay = ensureDay(firstDate); firstDay.deliveryCharge = firstDay.deliveryCharge.plus(order.deliveryCharge); firstDay.customerCollectable = firstDay.customerCollectable.plus(order.customerCollectableAmount);
      const collected = order.amountPaid ?? order.courierCollectedAmount;
      if (collected) firstDay.collected = firstDay.collected.plus(collected);
      if (order.settlementStatus === 'SETTLED' && order.courierCollectedAmount) firstDay.settled = firstDay.settled.plus(order.courierCollectedAmount);
      for (const line of realizedLines) {
        const day = ensureDay(localDate(line.deliveredAt!)); day.orderIds.add(order.id); day.units += line.quantity;
        const gross = new Decimal(line.listUnitPrice.toFixed(2)).mul(line.quantity); const net = new Decimal(line.netLineAmount.toFixed(2));
        day.gross = day.gross.plus(gross); day.netSales = day.netSales.plus(net); day.discounts = day.discounts.plus(gross.minus(net));
      }
    }
    const rows = [...days.values()].sort((a, b) => a.date.localeCompare(b.date)).map((day) => ({ date: day.date, orders: day.orderIds.size, units: day.units, gross: day.gross.toFixed(2), discounts: day.discounts.toFixed(2), netSales: day.netSales.toFixed(2), deliveryCharge: day.deliveryCharge.toFixed(2), customerCollectable: day.customerCollectable.toFixed(2), collected: day.collected.toFixed(2), settled: day.settled.toFixed(2) }));
    const totals = rows.reduce((acc, row) => ({ orders: acc.orders + row.orders, units: acc.units + row.units, gross: new Decimal(acc.gross).plus(row.gross).toFixed(2), discounts: new Decimal(acc.discounts).plus(row.discounts).toFixed(2), netSales: new Decimal(acc.netSales).plus(row.netSales).toFixed(2), deliveryCharge: new Decimal(acc.deliveryCharge).plus(row.deliveryCharge).toFixed(2), customerCollectable: new Decimal(acc.customerCollectable).plus(row.customerCollectable).toFixed(2), collected: new Decimal(acc.collected).plus(row.collected).toFixed(2), settled: new Decimal(acc.settled).plus(row.settled).toFixed(2) }), { orders: 0, units: 0, gross: '0.00', discounts: '0.00', netSales: '0.00', deliveryCharge: '0.00', customerCollectable: '0.00', collected: '0.00', settled: '0.00' });
    return success({ rows, stores: selectedStores, totals, meta: { dateBasis: 'line delivery / realisation date', timezone: 'Asia/Dhaka', from: from.data, to: to.data, channel: channel?.toLowerCase() ?? null, storeIds: storeParam ? [storeParam] : selectedStores.map((store) => store.publicId) } }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
