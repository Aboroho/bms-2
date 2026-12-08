'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ClipboardList, Plus, Search } from 'lucide-react';
import { apiFetchPage } from '@/frontend/lib/api-client';
type Purchase = { id: string; number: string; supplier: { id: string; name: string }; store: { id: string; name: string }; status: string; purchaseDate: string; supplierInvoiceNumber: string | null; lineCount: number; receiptCount: number; orderedTotal?: string; version: number };
type Page = { data: Purchase[]; meta: { totalItems: number; page: number; perPage: number; totalPages: number } };
const statusLabels: Record<string, string> = { pending: 'Pending', partially_received: 'Partially received', received: 'Received', cancelled: 'Cancelled' };

export default function PurchasesPage() {
  const [result, setResult] = useState<Page | null>(null); const [search, setSearch] = useState(''); const [status, setStatus] = useState(''); const [error, setError] = useState(''); const [loading, setLoading] = useState(true);
  useEffect(() => { let active = true; const params = new URLSearchParams({ page: '1', perPage: '100' }); if (search) params.set('search', search); if (status) params.set('status', status.toUpperCase()); apiFetchPage<Purchase>(`purchases?${params}`).then((page) => { if (active) setResult(page); }).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : 'Unable to load purchases.'); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, [search, status]);
  const rows = result?.data ?? [];
  return <>
    <div className="page-head"><div><p className="eyebrow">Purchasing</p><h1 className="page-title">Purchases</h1><p className="page-subtitle">Track supplier commitments, receipts and actual costs.</p></div><Link href="/purchases/new" className="button"><Plus size={15} /> Add purchase</Link></div>
    <div className="cards" style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr))' }}><Mini label="Purchases shown" value={String(rows.length)} /><Mini label="Awaiting stock" value={String(rows.filter((item) => ['pending', 'partially_received'].includes(item.status)).length)} /><Mini label="Received" value={String(rows.filter((item) => item.status === 'received').length)} /></div>
    {error && <div className="alert" role="alert">{error} <button onClick={() => location.reload()} style={{ border: 0, background: 'none', textDecoration: 'underline', color: 'inherit' }}>Retry</button></div>}
    <section className="panel"><div className="toolbar" style={{ marginTop: 0 }}><label className="search"><Search size={16} /><input value={search} onChange={(event) => { setLoading(true); setSearch(event.target.value); }} placeholder="Search purchase number, supplier or invoice…" /></label><select className="store-pill" value={status} onChange={(event) => { setLoading(true); setStatus(event.target.value); }}><option value="">All statuses</option><option value="pending">Pending</option><option value="partially_received">Partially received</option><option value="received">Received</option><option value="cancelled">Cancelled</option></select></div>
      <div className="table-wrap"><table><thead><tr><th>Purchase</th><th>Supplier</th><th>Receiving store</th><th>Date</th><th>Lines / receipts</th><th>Status</th><th>Total</th></tr></thead><tbody>{loading ? Array.from({ length: 5 }, (_, i) => <tr key={i}><td colSpan={7}><div className="skeleton" /></td></tr>) : rows.map((purchase) => <tr key={purchase.id}><td><Link href={`/purchases/${purchase.id}`} className="primary-text">{purchase.number}</Link><div className="secondary-text">{purchase.supplierInvoiceNumber ?? 'No invoice reference'}</div></td><td>{purchase.supplier.name}</td><td>{purchase.store.name}</td><td>{purchase.purchaseDate}</td><td>{purchase.lineCount} / {purchase.receiptCount}</td><td><span className={`badge ${purchase.status === 'received' ? 'green' : purchase.status === 'cancelled' ? 'red' : 'amber'}`}>{statusLabels[purchase.status] ?? purchase.status}</span></td><td>{purchase.orderedTotal ? `৳${purchase.orderedTotal}` : '—'}</td></tr>)}</tbody></table></div>
      {!loading && rows.length === 0 && <div className="empty"><div className="empty-icon"><ClipboardList size={18} /></div><div className="primary-text">No purchases found</div><div className="secondary-text">Create a purchase to track orders and incoming stock.</div><Link className="button" href="/purchases/new" style={{ marginTop: 12 }}>Add purchase</Link></div>}
      <div className="pagination"><span>{result?.meta.totalItems ?? 0} purchases</span><span>Stock only changes when a receipt is recorded.</span></div>
    </section>
  </>;
}
function Mini({ label, value }: { label: string; value: string }) { return <div className="stat-card"><div className="stat-top">{label}</div><div className="stat-value">{value}</div></div>; }
