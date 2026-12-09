'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, CircleAlert, RefreshCw } from 'lucide-react';
import { apiFetch } from '@/frontend/lib/api-client';

type Notification = { id: string; severity: 'critical' | 'warning' | 'info'; code: string; message: string; createdAt: string; createdBy: string; order: { id: string; number: string | null; status: string | null; store: string | null } | null };
type Data = { notifications: Notification[]; openCount: number; truncated?: boolean };
export default function NotificationsPage() {
  const [data, setData] = useState<Data | null>(null); const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const load = useCallback(async () => { setLoading(true); setError(''); try { setData(await apiFetch<Data>('notifications')); } catch (issue) { setError(issue instanceof Error ? issue.message : 'Unable to load alerts.'); } finally { setLoading(false); } }, []);
  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, [load]);
  return <div><div className="page-head"><div><p className="eyebrow">Operations · Alerts</p><h1 className="page-title">Notifications</h1><p className="page-subtitle">Persistent operational warnings for orders in your assigned stores.</p></div><button className="button secondary" onClick={() => void load()} disabled={loading}><RefreshCw size={15} /> Refresh</button></div>
    {error && <div className="alert alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</div>}
    <section className="panel"><div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}><Bell size={18} /><h2 className="panel-title">Open alerts</h2><span className="badge">{data?.openCount ?? 0}</span></div>{loading ? <p className="secondary-text">Loading alerts…</p> : !data?.notifications.length ? <div className="empty"><div className="empty-icon"><CircleAlert size={19} /></div><div className="primary-text">No open alerts</div><div className="secondary-text">Operational warnings will appear here when records need attention.</div></div> : <div style={{ display: 'grid', gap: 10 }}>{data.notifications.map((item) => <article key={item.id} style={{ border: '1px solid var(--line)', borderLeft: `4px solid ${item.severity === 'critical' ? '#bf4545' : item.severity === 'warning' ? '#d09a34' : '#52947e'}`, borderRadius: 8, padding: 13 }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}><div><strong style={{ textTransform: 'capitalize' }}>{item.severity}</strong><span className="secondary-text"> · {item.code.replaceAll('_', ' ')}</span></div><time className="secondary-text">{new Date(item.createdAt).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })}</time></div><p style={{ margin: '8px 0' }}>{item.message}</p><div className="secondary-text">Raised by {item.createdBy}{item.order?.store ? ` · ${item.order.store}` : ''}{item.order?.status ? ` · ${item.order.status.replaceAll('_', ' ')}` : ''}</div>{item.order && <Link className="primary-text" href={`/orders/${item.order.id}`}>Open {item.order.number ?? 'order'}</Link>}</article>)}</div>}{data?.truncated && <p className="secondary-text" style={{ marginTop: 12 }}>Showing the 200 most recent open alerts. Refine alerts through the linked record workflows.</p>}</section>
  </div>;
}
