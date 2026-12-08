'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus, Search, ShoppingBag } from 'lucide-react';
import { apiFetchPage, type ApiPage } from '@/frontend/lib/api-client';

type Order = { id: string; orderNumber: string; channel: string; internalStatus: string; courierStatus: string | null; settlementStatus: string; store: { id: string; name: string }; customer: { name: string | null; phone: string | null }; lineCount: number; customerCollectableAmount: string; orderDate: string; version: number };
type Page = ApiPage<Order[]>;
const statuses = ['pending', 'pre_order', 'on_hold', 'confirmed', 'ready_to_dispatch', 'dispatched', 'delivered', 'partially_delivered', 'return_processing', 'returned', 'damaged', 'cancelled', 'partially_exchanged', 'exchanged'];

export default function OrdersPage() {
  const [page, setPage] = useState<Page | null>(null); const [search, setSearch] = useState(''); const [status, setStatus] = useState(''); const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const load = useCallback(() => {
    setLoading(true); setError(''); const query = new URLSearchParams({ page: '1', perPage: '50' }); if (search.trim()) query.set('search', search.trim()); if (status) query.set('status', status.toUpperCase());
    apiFetchPage<Order>(`orders?${query}`).then(setPage).catch((reason) => setError(reason instanceof Error ? reason.message : 'Unable to load orders.')).finally(() => setLoading(false));
  }, [search, status]);
  useEffect(() => { const timer = setTimeout(load, 200); return () => clearTimeout(timer); }, [load]);
  return <>
    <div className="page-head"><div><p className="eyebrow">Sales · Order operations</p><h1 className="page-title">Orders</h1><p className="page-subtitle">Track order and settlement status separately. Stock changes only through workflow actions.</p></div><Link className="button" href="/orders/new"><Plus size={15} /> Create order</Link></div>
    {error && <div className="alert" role="alert">{error} <button onClick={load} style={{ border: 0, background: 'none', color: 'inherit', textDecoration: 'underline' }}>Retry</button></div>}
    <section className="panel"><div className="toolbar" style={{ marginTop: 0 }}><label className="search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search order, customer or tracking code…" /></label><select className="store-pill" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option>{statuses.map((item) => <option key={item} value={item}>{item.replaceAll('_', ' ')}</option>)}</select></div><div className="table-wrap"><table><thead><tr><th>Order</th><th>Customer</th><th>Store</th><th>Channel</th><th>Order status</th><th>Settlement</th><th>Lines</th><th>Collectable</th><th>Date</th></tr></thead><tbody>{loading ? Array.from({ length: 5 }, (_, i) => <tr key={i}><td colSpan={9}><div className="skeleton" /></td></tr>) : page?.data.map((order) => <tr key={order.id}><td><Link className="primary-text" href={`/orders/${order.id}`}>{order.orderNumber}</Link>{order.courierStatus && <div className="secondary-text">Courier: {order.courierStatus}</div>}</td><td>{order.customer.name ?? 'Walk-in'}<div className="secondary-text">{order.customer.phone ?? '—'}</div></td><td>{order.store.name}</td><td>{order.channel.replaceAll('_', ' ')}</td><td><span className={`badge ${order.internalStatus === 'cancelled' ? 'red' : order.internalStatus === 'pre_order' ? 'amber' : 'green'}`}>{order.internalStatus.replaceAll('_', ' ')}</span></td><td><span className="badge">{order.settlementStatus.replaceAll('_', ' ')}</span></td><td>{order.lineCount}</td><td>৳{order.customerCollectableAmount}</td><td>{new Date(order.orderDate).toLocaleDateString('en-GB')}</td></tr>)}</tbody></table></div>{!loading && !page?.data.length && <div className="empty"><div className="empty-icon"><ShoppingBag size={20} /></div><div className="primary-text">No orders found</div><div className="secondary-text">Create an order to get started.</div></div>}<div className="pagination"><span>Order status, courier status and settlement status remain independent.</span><span>{page?.meta.totalItems ?? 0} orders</span></div></section>
  </>;
}
