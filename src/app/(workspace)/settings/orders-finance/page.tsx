'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { RefreshCw, Save } from 'lucide-react';
import { apiFetch } from '@/frontend/lib/api-client';

type Option = { code: string; label: string };
type Lists = { refundMethods: Option[]; refundReasons: Option[]; returnReasons: Option[] };
const text = (items: Option[]) => items.map((item) => `${item.code} | ${item.label}`).join('\n');
function parse(value: string): Option[] {
  return value.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => { const separator = line.indexOf('|'); return separator < 0 ? { code: '', label: line } : { code: line.slice(0, separator).trim().toLowerCase(), label: line.slice(separator + 1).trim() }; });
}
export default function OrdersFinanceSettingsPage() {
  const [draft, setDraft] = useState({ refundMethods: '', refundReasons: '', returnReasons: '' }); const [loading, setLoading] = useState(true); const [saving, setSaving] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const load = useCallback(async () => { setLoading(true); setError(''); try { const lists = await apiFetch<Lists>('settings/orders-finance'); setDraft({ refundMethods: text(lists.refundMethods), refundReasons: text(lists.refundReasons), returnReasons: text(lists.returnReasons) }); } catch (issue) { setError(issue instanceof Error ? issue.message : 'Unable to load order and finance settings.'); } finally { setLoading(false); } }, []);
  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, [load]);
  async function save(event: FormEvent) { event.preventDefault(); setSaving(true); setError(''); setNotice(''); try { const payload = { refundMethods: parse(draft.refundMethods), refundReasons: parse(draft.refundReasons), returnReasons: parse(draft.returnReasons) }; if (Object.values(payload).some((items) => !items.length || items.some((item) => !item.code || !item.label))) throw new Error('Every line must use code | label, and each list must keep at least one option.'); await apiFetch('settings/orders-finance', { method: 'PATCH', body: JSON.stringify(payload) }); setNotice('Order and finance options saved. Existing records keep their original codes.'); await load(); } catch (issue) { setError(issue instanceof Error ? issue.message : 'Unable to save settings.'); } finally { setSaving(false); } }
  const textarea: React.CSSProperties = { width: '100%', minHeight: 150, padding: 10, border: '1px solid var(--line)', borderRadius: 8, fontFamily: 'monospace', fontSize: 13 };
  return <div><div className="page-head"><div><p className="eyebrow">Workspace · Settings</p><h1 className="page-title">Orders &amp; finance</h1><p className="page-subtitle">Configure the selectable methods and reasons used by refunds and returns.</p></div><button className="button secondary" onClick={() => void load()} disabled={loading}><RefreshCw size={15} /> Refresh</button></div>
    {error && <div className="alert alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</div>}{notice && <div className="alert alert-success" role="status" style={{ marginBottom: 12 }}>{notice}</div>}
    {loading ? <section className="panel">Loading options…</section> : <form className="panel" onSubmit={(event) => void save(event)} style={{ display: 'grid', gap: 18, maxWidth: 900 }}><p className="secondary-text">Enter one option per line as <code>stable_code | Display label</code>. Removing an option deactivates it for new transactions; historical records retain their stored values.</p><label>Refund methods<textarea style={textarea} required value={draft.refundMethods} onChange={(event) => setDraft({ ...draft, refundMethods: event.target.value })} placeholder={'cash | Cash\nbank_transfer | Bank transfer'} /></label><label>Refund reasons<textarea style={textarea} required value={draft.refundReasons} onChange={(event) => setDraft({ ...draft, refundReasons: event.target.value })} placeholder={'returned_item | Returned item\nprice_adjustment | Price adjustment'} /></label><label>Return reasons<textarea style={textarea} required value={draft.returnReasons} onChange={(event) => setDraft({ ...draft, returnReasons: event.target.value })} placeholder={'wrong_size | Wrong size\nquality_issue | Product quality issue'} /></label><div><button className="button" disabled={saving}><Save size={15} />{saving ? 'Saving…' : 'Save options'}</button></div></form>}
  </div>;
}
