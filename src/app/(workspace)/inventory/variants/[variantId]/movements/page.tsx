'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { useParams } from 'next/navigation';
import { apiFetch } from '@/frontend/lib/api-client';

type Movement = { id: string; storeId: string; storeName: string; bucket: string; movementType: string; quantityChange: number; balanceAfter: number; reference: { type: string; id: string; number?: string } | null; reason: string | null; actor: { id: string | null; name: string }; createdAt: string };
type ResponseData = { variant: { id: string; sku: string; title: string; product: { id: string; title: string }; purchaseCost?: string; averageCost?: string }; balances: { storeId: string; storeName: string; onHand: number; reserved: number; available: number; pendingInspection: number; damaged: number }[]; inTransit: number; items: Movement[]; meta: { page: number; perPage: number; totalItems: number; totalPages: number } };
type Store = { id: string; name: string };
const types = ['purchase_receipt', 'order_dispatch', 'in_store_sale', 'return_receipt', 'exchange_receipt', 'inspection_restock', 'inspection_damaged', 'adjustment', 'damaged_write_off', 'transfer_out', 'transfer_in', 'reservation', 'reservation_release', 'override_reversal'];

export default function VariantMovementsPage() {
  const { variantId } = useParams<{ variantId: string }>();
  const [data, setData] = useState<ResponseData | null>(null); const [stores, setStores] = useState<Store[]>([]); const [page, setPage] = useState(1); const [error, setError] = useState(''); const [loading, setLoading] = useState(true);
  const [storeId, setStoreId] = useState(''); const [bucket, setBucket] = useState(''); const [type, setType] = useState(''); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [includeReservations, setIncludeReservations] = useState(false); const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    let active = true; const query = new URLSearchParams({ page: String(page), perPage: '25' });
    if (storeId) query.set('storeId', storeId); if (bucket) query.set('bucket', bucket); if (type) query.set('type', type);
    if (from) query.set('from', new Date(`${from}T00:00:00.000Z`).toISOString()); if (to) query.set('to', new Date(`${to}T23:59:59.999Z`).toISOString()); if (includeReservations) query.set('includeReservationEvents', 'true');
    apiFetch<ResponseData>(`inventory/variants/${variantId}/movements?${query}`).then((response) => { if (active) { setData(response); setStores((current) => current.length ? current : response.balances.map((balance) => ({ id: balance.storeId, name: balance.storeName }))); } }).catch((issue) => { if (active) setError(issue instanceof Error ? issue.message : 'Unable to load movement history.'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [variantId, page, storeId, bucket, type, from, to, includeReservations, refreshKey]);
  const field: React.CSSProperties = { padding: '8px 10px', border: '1px solid var(--line)', borderRadius: 8, background: 'white', color: 'var(--ink)' };
  function pretty(value: string) { return value.split('_').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' '); }
  function date(value: string) { return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' }).format(new Date(value)); }
  return <div className="page-wrap">
    <div className="page-heading"><div><Link href="/inventory" style={{ color: 'var(--muted)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 5, marginBottom: 9 }}><ArrowLeft size={15} /> Inventory</Link><div className="eyebrow">STOCK HISTORY</div><h1>{data?.variant.product.title ?? 'Variant'} · {data?.variant.sku ?? ''}</h1><p>{data?.variant.title ?? 'Movement history'}{data?.variant.purchaseCost !== undefined ? ` · Purchase cost ${data.variant.purchaseCost}` : ''}{data?.variant.averageCost !== undefined ? ` · Average cost ${data.variant.averageCost}` : ''}</p></div><button className="button button-secondary" onClick={() => { setLoading(true); setRefreshKey((value) => value + 1); }}><RefreshCw size={15} /> Refresh</button></div>
    {error && <div role="alert" className="alert alert-error" style={{ marginBottom: 14 }}>{error}</div>}
    {data && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(135px,1fr))', gap: 10, marginBottom: 16 }}>{[
      ['On-hand', data.balances.reduce((sum, balance) => sum + balance.onHand, 0)], ['Reserved', data.balances.reduce((sum, balance) => sum + balance.reserved, 0)], ['Available', data.balances.reduce((sum, balance) => sum + balance.available, 0)], ['Pending inspection', data.balances.reduce((sum, balance) => sum + balance.pendingInspection, 0)], ['Damaged', data.balances.reduce((sum, balance) => sum + balance.damaged, 0)], ['In transit', data.inTransit],
    ].map(([label, amount]) => <div key={label} className="card" style={{ padding: 14 }}><div style={{ color: 'var(--muted)', fontSize: 12 }}>{label}</div><strong style={{ fontSize: 22 }}>{amount}</strong></div>)}</div>}
    <section className="card" style={{ padding: 16, marginBottom: 14 }}><div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: 10 }}>
      <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>Store<select style={field} value={storeId} onChange={(e) => { setStoreId(e.target.value); setPage(1); }}><option value="">All stores</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
      <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>Bucket<select style={field} value={bucket} onChange={(e) => { setBucket(e.target.value); setPage(1); }}><option value="">All buckets</option>{['on_hand', 'reserved', 'pending_inspection', 'damaged', 'in_transit'].map((item) => <option key={item} value={item}>{pretty(item)}</option>)}</select></label>
      <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>Movement type<select style={field} value={type} onChange={(e) => { setType(e.target.value); setPage(1); }}><option value="">All types</option>{types.map((item) => <option key={item} value={item}>{pretty(item)}</option>)}</select></label>
      <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>From<input type="date" style={field} value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} /></label><label style={{ display: 'grid', gap: 5, fontSize: 12 }}>To<input type="date" style={field} value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} /></label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 7, minHeight: 38, fontSize: 12 }}><input type="checkbox" checked={includeReservations} onChange={(e) => { setIncludeReservations(e.target.checked); setPage(1); }} /> Show reservation events</label>
    </div></section>
    <section className="card" style={{ overflow: 'hidden' }}><div style={{ overflowX: 'auto' }}><table className="data-table"><thead><tr><th>Date &amp; time (Dhaka)</th><th>Store</th><th>Type</th><th>Bucket</th><th>Quantity</th><th>Balance after</th><th>Reference</th><th>User</th><th>Reason / note</th></tr></thead><tbody>{loading ? <tr><td colSpan={9}>Loading movements…</td></tr> : data?.items.length ? data.items.map((item) => <tr key={item.id}><td style={{ whiteSpace: 'nowrap' }}>{date(item.createdAt)}</td><td>{item.bucket === 'in_transit' ? 'In transit · ' : ''}{item.storeName}</td><td>{pretty(item.movementType)}</td><td>{pretty(item.bucket)}</td><td style={{ color: item.quantityChange > 0 ? '#24865c' : '#bd5148', fontWeight: 600 }}>{item.quantityChange > 0 ? '+' : ''}{item.quantityChange}</td><td>{item.balanceAfter}</td><td>{item.reference?.number ?? item.reference?.id ?? '—'}</td><td>{item.actor.name}</td><td>{item.reason ?? '—'}</td></tr>) : <tr><td colSpan={9}>No inventory movements match these filters.</td></tr>}</tbody></table></div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 14, borderTop: '1px solid var(--line)' }}><span style={{ color: 'var(--muted)', fontSize: 12 }}>{data?.meta.totalItems ?? 0} movements</span><div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><button className="button button-secondary" disabled={page <= 1 || loading} onClick={() => { setLoading(true); setPage((value) => value - 1); }}><ChevronLeft size={15} /> Previous</button><span style={{ fontSize: 12 }}>Page {page} of {Math.max(1, data?.meta.totalPages ?? 1)}</span><button className="button button-secondary" disabled={loading || page >= (data?.meta.totalPages ?? 1)} onClick={() => { setLoading(true); setPage((value) => value + 1); }}>Next <ChevronRight size={15} /></button></div></div>
    </section>
  </div>;
}
