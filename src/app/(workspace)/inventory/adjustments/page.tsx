'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { apiFetchPage, type ApiPage } from '@/frontend/lib/api-client';

type Adjustment = { id: string; adjustmentNumber: string; store: { id: string; name: string }; product: string; productId: string; variantId: string; sku: string; variant: string; bucket: string; type: string; quantityChange: number; reason: string | null; overrideApplied: boolean; actor: { id: string | null; name: string }; createdAt: string };
type Store = { id: string; name: string };
type Page = ApiPage<Adjustment[]> & { meta: ApiPage<Adjustment[]>['meta'] & { stores: Store[] } };

export default function InventoryAdjustmentsPage() {
  const [page, setPage] = useState<Page | null>(null); const [pageNumber, setPageNumber] = useState(1); const [storeId, setStoreId] = useState(''); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [reason, setReason] = useState(''); const [type, setType] = useState(''); const [userId, setUserId] = useState(''); const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const load = useCallback(() => {
    setLoading(true); setError(''); const query = new URLSearchParams({ page: String(pageNumber), perPage: '25' });
    if (storeId) query.set('storeId', storeId); if (from) query.set('from', new Date(`${from}T00:00:00+06:00`).toISOString()); if (to) query.set('to', new Date(`${to}T23:59:59.999+06:00`).toISOString()); if (reason.trim()) query.set('reason', reason.trim()); if (type) query.set('type', type); if (userId.trim()) query.set('userId', userId.trim());
    apiFetchPage<Adjustment, { stores: Store[] }>(`inventory/adjustments?${query}`).then(setPage).catch((issue) => setError(issue instanceof Error ? issue.message : 'Unable to load adjustments.')).finally(() => setLoading(false));
  }, [pageNumber, storeId, from, to, reason, type, userId]);
  useEffect(() => { const timer = window.setTimeout(load, 0); return () => window.clearTimeout(timer); }, [load]);
  const field: React.CSSProperties = { padding: '8px 10px', border: '1px solid var(--line)', borderRadius: 8, background: 'white', color: 'var(--ink)' };
  function resetPage(action: () => void) { setPageNumber(1); action(); }
  function date(value: string) { return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' }).format(new Date(value)); }
  return <div className="page-wrap">
    <div className="page-heading"><div><Link href="/inventory" style={{ color: 'var(--muted)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 5, marginBottom: 8 }}><ChevronLeft size={15} /> Inventory</Link><div className="eyebrow">STOCK CONTROL</div><h1>Inventory adjustments</h1><p>Read-only adjustment log. Correct errors by creating a new adjustment.</p></div><button className="button button-secondary" onClick={load}><RefreshCw size={15} /> Refresh</button></div>
    {error && <div className="alert alert-error" role="alert" style={{ marginBottom: 14 }}>{error}</div>}
    <section className="card" style={{ padding: 16, marginBottom: 14 }}><div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: 10 }}>
      <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>Store<select style={field} value={storeId} onChange={(e) => resetPage(() => setStoreId(e.target.value))}><option value="">All stores</option>{page?.meta.stores?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>From<input type="date" style={field} value={from} onChange={(e) => resetPage(() => setFrom(e.target.value))} /></label><label style={{ display: 'grid', gap: 5, fontSize: 12 }}>To<input type="date" style={field} value={to} onChange={(e) => resetPage(() => setTo(e.target.value))} /></label>
      <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>Reason contains<input style={field} value={reason} onChange={(e) => resetPage(() => setReason(e.target.value))} /></label>
      <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>Type<select style={field} value={type} onChange={(e) => resetPage(() => setType(e.target.value))}><option value="">All adjustments</option><option value="adjustment">Sellable stock</option><option value="damaged_write_off">Damaged write-off</option></select></label>
      <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>User ID<input style={field} value={userId} onChange={(e) => resetPage(() => setUserId(e.target.value))} placeholder="Filter by user ID" /></label>
    </div></section>
    <section className="card" style={{ overflow: 'hidden' }}><div style={{ overflowX: 'auto' }}><table className="data-table"><thead><tr><th>Number</th><th>Date</th><th>Store</th><th>Product / variant</th><th>Bucket</th><th>Change</th><th>Reason</th><th>Override</th><th>User</th></tr></thead><tbody>{loading ? <tr><td colSpan={9}>Loading adjustments…</td></tr> : page?.data.length ? page.data.map((item) => <tr key={item.id}><td style={{ fontWeight: 600 }}>{item.adjustmentNumber}</td><td style={{ whiteSpace: 'nowrap' }}>{date(item.createdAt)}</td><td>{item.store.name}</td><td><div>{item.product}</div><div style={{ color: 'var(--muted)', fontSize: 12 }}>{item.sku} · {item.variant}</div><Link href={`/inventory/variants/${item.variantId}/movements`} style={{ fontSize: 12 }}>Movement history</Link></td><td>{item.bucket === 'damaged' ? 'Damaged' : 'Sellable'}</td><td style={{ color: item.quantityChange > 0 ? '#24865c' : '#bd5148', fontWeight: 600 }}>{item.quantityChange > 0 ? '+' : ''}{item.quantityChange}</td><td>{item.reason ?? '—'}</td><td>{item.overrideApplied ? 'Yes' : 'No'}</td><td>{item.actor.name}</td></tr>) : <tr><td colSpan={9}>No adjustments found.</td></tr>}</tbody></table></div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 14, borderTop: '1px solid var(--line)' }}><span style={{ color: 'var(--muted)', fontSize: 12 }}>{page?.meta.totalItems ?? 0} adjustments</span><div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><button className="button button-secondary" disabled={pageNumber <= 1 || loading} onClick={() => setPageNumber((value) => value - 1)}><ChevronLeft size={15} /> Previous</button><span style={{ fontSize: 12 }}>Page {pageNumber} of {Math.max(1, page?.meta.totalPages ?? 1)}</span><button className="button button-secondary" disabled={loading || pageNumber >= (page?.meta.totalPages ?? 1)} onClick={() => setPageNumber((value) => value + 1)}>Next <ChevronRight size={15} /></button></div></div>
    </section>
  </div>;
}
