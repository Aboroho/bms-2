'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Boxes, CircleAlert, ClipboardList, Package, Plus, ShoppingBag, Warehouse } from 'lucide-react';
import { apiFetch } from '@/frontend/lib/api-client';

type Overview = { summary: { productCount: number; variantCount: number; onHandUnits: number; availableUnits: number; pendingInspection: number; activeOrders: number; pendingPurchases: number; lowStockCount: number }; lowStock: { id: string; sku: string; title: string; available: number }[]; stores: { id: string; name: string }[] };
const number = new Intl.NumberFormat('en-US');

export default function OverviewPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { apiFetch<Overview>('overview').then(setData).catch((reason) => setError(reason instanceof Error ? reason.message : 'Unable to load the overview.')); }, []);
  return <>
    <div className="page-head"><div><p className="eyebrow">Business overview</p><h1 className="page-title">Good day. Here’s your overview.</h1><p className="page-subtitle">A clear snapshot of your catalog and current operations.</p></div><Link href="/products/new" className="button"><Plus size={16} /> Add product</Link></div>
    {error && <div className="alert" role="alert">{error}</div>}
    <div className="cards">
      <Stat icon={<Package size={17} />} label="Active products" value={data ? number.format(data.summary.productCount) : '—'} note={data ? `${number.format(data.summary.variantCount)} product variants` : 'Loading from your database'} />
      <Stat icon={<Warehouse size={17} />} label="Available units" value={data ? number.format(data.summary.availableUnits) : '—'} note={data ? `${number.format(data.summary.onHandUnits)} on hand across stores` : 'Loading from your database'} />
      <Stat icon={<ShoppingBag size={17} />} label="Active orders" value={data ? number.format(data.summary.activeOrders) : '—'} note="Pending through dispatched" />
      <Stat icon={<ClipboardList size={17} />} label="Purchases to receive" value={data ? number.format(data.summary.pendingPurchases) : '—'} note="Pending or partially received" />
    </div>
    <div className="grid-two">
      <section className="panel"><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}><div><h2 className="panel-title">Stock needing attention</h2><p className="panel-description">Variants at or below their low-stock threshold.</p></div><div className="stat-icon" style={{ background: '#fff3df', color: '#b57421' }}><CircleAlert size={17} /></div></div>
        {!data ? <div className="skeleton" /> : data.lowStock.length === 0 ? <div className="empty"><div className="empty-icon"><Boxes size={20} /></div><div className="primary-text">Stock looks healthy</div><div className="secondary-text">No low-stock variants were found.</div></div> : <div className="table-wrap"><table><thead><tr><th>Variant</th><th>SKU</th><th>Available</th><th></th></tr></thead><tbody>{data.lowStock.map((item) => <tr key={item.id}><td className="primary-text">{item.title}</td><td>{item.sku}</td><td><span className={`badge ${item.available <= 0 ? 'red' : 'amber'}`}>{item.available} units</span></td><td><Link href="/inventory" aria-label="View inventory"><ArrowUpRight size={15} color="#72837f" /></Link></td></tr>)}</tbody></table></div>}
      </section>
      <section className="panel"><h2 className="panel-title">Quick actions</h2><p className="panel-description">Common starting points for today.</p><div style={{ display: 'grid', gap: 9 }}><Action href="/products/new" icon={<Package size={16} />} title="Add a product" detail="Build a product and its variants" /><Action href="/inventory" icon={<Warehouse size={16} />} title="Review inventory" detail="Check store stock and availability" /><Action href="/products" icon={<Boxes size={16} />} title="Browse your catalog" detail="Search and manage active products" /></div><div style={{ marginTop: 20, padding: 13, borderRadius: 9, background: '#f6f9f7', color: '#70817d', fontSize: 11, lineHeight: 1.6 }}>{data?.summary.pendingInspection ? `${data.summary.pendingInspection} units are awaiting inspection and are not available for sale.` : 'Returned units awaiting inspection will appear here when returns workflows are enabled.'}</div></section>
    </div>
    {data && <p style={{ color: 'var(--muted)', fontSize: 11, marginTop: 17 }}>Live data · {data.stores.length} active {data.stores.length === 1 ? 'store' : 'stores'} · BDT · Asia/Dhaka</p>}
  </>;
}

function Stat({ icon, label, value, note }: { icon: React.ReactNode; label: string; value: string; note: string }) { return <div className="stat-card"><div className="stat-top"><span>{label}</span><span className="stat-icon">{icon}</span></div><div className="stat-value">{value}</div><div className="stat-note">{note}</div></div>; }
function Action({ href, icon, title, detail }: { href: string; icon: React.ReactNode; title: string; detail: string }) { return <Link href={href} style={{ padding: '12px 11px', border: '1px solid var(--line)', borderRadius: 9, display: 'flex', alignItems: 'center', gap: 12 }}><span className="stat-icon">{icon}</span><span style={{ flex: 1 }}><span className="primary-text" style={{ display: 'block' }}>{title}</span><span className="secondary-text">{detail}</span></span><ArrowUpRight size={15} color="#82928e" /></Link>; }
