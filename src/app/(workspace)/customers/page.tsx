'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Search, UserPlus, Users } from 'lucide-react';
import { apiFetch, apiFetchPage, type ApiPage } from '@/frontend/lib/api-client';

type Customer = { id: string; name: string; primaryPhone: string | null; alternativePhones: string[]; sharedPhoneCustomerCount: number; addressCount: number; orderCount: number; totalPurchaseValue: string; lastOrderAt: string | null; status: string };
type Match = { id: string; name: string; primaryPhone: string | null; alternativePhone: string | null; addressCount: number; defaultAddress: { address: string; district: string } | null; orderCount: number; lastOrderAt: string | null };
type CustomerPage = ApiPage<Customer[]>;

export default function CustomersPage() {
  const [page, setPage] = useState<CustomerPage | null>(null);
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setLoading(true); setError('');
    const query = new URLSearchParams({ page: '1', perPage: '50' }); if (search.trim()) query.set('search', search.trim());
    apiFetchPage<Customer>(`customers?${query}`).then(setPage).catch((reason) => setError(reason instanceof Error ? reason.message : 'Unable to load customers.')).finally(() => setLoading(false));
  }, [search]);
  useEffect(() => { const timer = setTimeout(load, 200); return () => clearTimeout(timer); }, [load]);
  async function archive(customer: Customer) {
    if (!window.confirm(`Archive ${customer.name}? They will no longer appear in customer matching.`)) return;
    try { await apiFetch(`customers/${customer.id}/archive`, { method: 'POST', body: JSON.stringify({}) }); load(); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to archive customer.'); }
  }
  async function remove(customer: Customer) {
    if (customer.orderCount > 0) return;
    if (!window.confirm(`Permanently delete ${customer.name}? This cannot be undone.`)) return;
    try { await apiFetch(`customers/${customer.id}`, { method: 'DELETE' }); load(); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to delete customer.'); }
  }
  return <>
    <div className="page-head"><div><p className="eyebrow">Relationships · Customer directory</p><h1 className="page-title">Customers</h1><p className="page-subtitle">Contact details and order history stay linked without changing past order snapshots.</p></div><button className="button" onClick={() => setShowCreate(true)}><UserPlus size={15} /> Add customer</button></div>
    {error && <div className="alert" role="alert">{error}</div>}
    <section className="panel"><div className="toolbar" style={{ marginTop: 0 }}><label className="search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or phone…" /></label><span className="secondary-text">{page?.meta.totalItems ?? 0} customers</span></div>
      <div className="table-wrap"><table><thead><tr><th>Customer</th><th>Primary phone</th><th>Alternative</th><th>Orders</th><th>Purchase value</th><th>Last order</th><th>Actions</th></tr></thead><tbody>{loading ? Array.from({ length: 4 }, (_, i) => <tr key={i}><td colSpan={7}><div className="skeleton" /></td></tr>) : page?.data.map((customer) => <tr key={customer.id}><td><Link className="primary-text" href={`/customers/${customer.id}`} style={{ color: 'inherit' }}>{customer.name}</Link>{customer.sharedPhoneCustomerCount > 0 && <div className="secondary-text">Shares phone with {customer.sharedPhoneCustomerCount} others</div>}</td><td>{customer.primaryPhone ?? '—'}</td><td>{customer.alternativePhones.join(', ') || '—'}</td><td>{customer.orderCount}</td><td>৳{customer.totalPurchaseValue}</td><td>{customer.lastOrderAt ? new Date(customer.lastOrderAt).toLocaleDateString('en-GB') : '—'}</td><td><div style={{ display: 'flex', gap: 6 }}><Link className="button secondary" href={`/customers/${customer.id}`}>View</Link>{customer.orderCount ? <button className="button secondary" onClick={() => archive(customer)}>Archive</button> : <button className="button secondary" onClick={() => remove(customer)}>Delete</button>}</div></td></tr>)}</tbody></table></div>
      {!loading && !page?.data.length && <div className="empty"><div className="empty-icon"><Users size={20} /></div><div className="primary-text">No customers found</div><div className="secondary-text">Create a customer record or try another search.</div></div>}
      <div className="pagination"><span>Customers who share a phone number are kept separate.</span><span>Showing {page?.data.length ?? 0} of {page?.meta.totalItems ?? 0}</span></div>
    </section>
    {showCreate && <CreateCustomer onClose={() => setShowCreate(false)} onCreated={() => { setShowCreate(false); load(); }} />}
  </>;
}

function CreateCustomer({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState(''); const [phone, setPhone] = useState(''); const [alternative, setAlternative] = useState(''); const [address, setAddress] = useState(''); const [district, setDistrict] = useState(''); const [note, setNote] = useState(''); const [matches, setMatches] = useState<Match[]>([]); const [checkedPhone, setCheckedPhone] = useState(''); const [error, setError] = useState(''); const [saving, setSaving] = useState(false);
  async function checkPhone() {
    const value = phone.trim(); if (value.length < 7 || value === checkedPhone) return;
    try { const result = await apiFetch<{ matches: Match[] }>('customers/match-phone', { method: 'POST', body: JSON.stringify({ phone: value }) }); setMatches(result.matches); setCheckedPhone(value); } catch { /* Search is advisory; saving still validates the phone. */ }
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); setSaving(true); setError('');
    try { await apiFetch('customers', { method: 'POST', body: JSON.stringify({ name, primaryPhone: phone, alternativePhone: alternative || null, notes: note || null, addresses: [{ address, district, isDefault: true }] }) }); onCreated(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to create customer.'); }
    finally { setSaving(false); }
  }
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><form className="panel" onSubmit={submit} style={{ width: 'min(680px, 100%)', maxHeight: '90vh', overflow: 'auto' }}><h2 className="panel-title">Add customer</h2><p className="panel-description">Shared phone numbers are allowed. Choose whether to use a match or create a separate person.</p>{error && <div className="alert" role="alert">{error}</div>}<div className="form-grid"><div className="field"><label>Name <span>*</span></label><input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={160} /></div><div className="field"><label>Primary phone <span>*</span></label><input value={phone} onChange={(e) => setPhone(e.target.value)} onBlur={checkPhone} required maxLength={30} /></div><div className="field"><label>Alternative phone</label><input value={alternative} onChange={(e) => setAlternative(e.target.value)} maxLength={30} /></div><div className="field"><label>District <span>*</span></label><input value={district} onChange={(e) => setDistrict(e.target.value)} required maxLength={100} /></div><div className="field full"><label>Address <span>*</span></label><textarea value={address} onChange={(e) => setAddress(e.target.value)} required minLength={3} maxLength={5000} rows={2} /></div><div className="field full"><label>Customer notes</label><textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} rows={2} /></div></div>{matches.length > 0 && <div className="alert" style={{ marginTop: 14 }}><strong>{matches.length} customer{matches.length === 1 ? '' : 's'} found with this phone:</strong>{matches.map((match) => <div key={match.id} className="secondary-text" style={{ marginTop: 6 }}>{match.name} · {match.primaryPhone} · {match.addressCount} addresses · {match.orderCount} orders</div>)}<p className="secondary-text" style={{ marginBottom: 0 }}>Choose a match in the order form if this is the same person. This manual form will create a separate customer.</p></div>}<div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button" disabled={saving}>{saving ? 'Saving…' : 'Save customer'}</button></div></form></div>;
}
