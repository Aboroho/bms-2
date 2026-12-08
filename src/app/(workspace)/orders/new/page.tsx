'use client';

import { FormEvent, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Plus, Search, Trash2 } from 'lucide-react';
import { apiFetch } from '@/frontend/lib/api-client';

type Store = { id: string; name: string };
type Variant = { id: string; sku: string; label: string; productTitle: string; productSku: string; listUnitPrice: string; defaultUnitPrice: string; available: number };
type Options = { stores: Store[]; variants: Variant[] };
type Match = { id: string; name: string; primaryPhone: string | null; alternativePhone: string | null; addressCount: number; defaultAddress: { id: string; address: string; district: string } | null; orderCount: number; lastOrderAt: string | null };
type User = { permissions: string[]; assignedStores: Store[]; isAdministrator: boolean };
type Line = { variantId: string; quantity: string; unitPrice: string; discountType: '' | 'fixed' | 'percentage'; discountValue: string };

function NewOrderForm() {
  const router = useRouter(); const searchParams = useSearchParams();
  const originalOrderId = searchParams.get('originalOrderId'); const exchangeSelectionId = searchParams.get('selectionId');
  const isExchangeOrder = Boolean(originalOrderId && exchangeSelectionId);
  const [user, setUser] = useState<User | null>(null); const [stores, setStores] = useState<Store[]>([]); const [storeId, setStoreId] = useState(''); const [variants, setVariants] = useState<Variant[]>([]); const [search, setSearch] = useState(''); const [channel, setChannel] = useState('facebook'); const [lines, setLines] = useState<Line[]>([]); const [delivery, setDelivery] = useState('0.00'); const [orderDiscountType, setOrderDiscountType] = useState<'' | 'fixed' | 'percentage'>(''); const [orderDiscountValue, setOrderDiscountValue] = useState(''); const [note, setNote] = useState(''); const [courierNote, setCourierNote] = useState(''); const [loading, setLoading] = useState(true); const [saving, setSaving] = useState(false); const [error, setError] = useState('');
  const [customerName, setCustomerName] = useState(''); const [phone, setPhone] = useState(''); const [alternativePhone, setAlternativePhone] = useState(''); const [address, setAddress] = useState(''); const [district, setDistrict] = useState(''); const [extraAddress, setExtraAddress] = useState(''); const [matches, setMatches] = useState<Match[]>([]); const [selectedMatch, setSelectedMatch] = useState<Match | null>(null); const [skipCustomer, setSkipCustomer] = useState(false);
  const inStore = channel === 'in_store';
  const canEditPrice = user?.permissions.includes('orders.edit_price') ?? false;
  const loadOptions = useCallback((id: string, searchText: string) => {
    if (!id) { setVariants([]); return; }
    const query = new URLSearchParams({ storeId: id }); if (searchText.trim()) query.set('search', searchText.trim());
    apiFetch<Options>(`orders/options?${query}`).then((value) => setVariants(value.variants)).catch((reason) => setError(reason instanceof Error ? reason.message : 'Unable to load order products.'));
  }, []);
  useEffect(() => {
    let active = true;
    Promise.all([apiFetch<User>('auth/me'), apiFetch<Options>('orders/options')]).then(([currentUser, options]) => {
      if (!active) return;
      const preferred = sessionStorage.getItem('bms_active_store');
      const selected = options.stores.find((store) => store.id === preferred) ?? options.stores[0];
      setUser(currentUser); setStores(options.stores); setStoreId(selected?.id ?? '');
      if (selected) loadOptions(selected.id, '');
    }).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : 'Unable to load order form.'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadOptions]);
  useEffect(() => { if (!storeId) return; const timer = setTimeout(() => loadOptions(storeId, search), 250); return () => clearTimeout(timer); }, [storeId, search, loadOptions]);
  const selectedVariants = useMemo(() => new Map(variants.map((variant) => [variant.id, variant])), [variants]);
  function addVariant(variant: Variant) {
    setLines((current) => { const existing = current.find((line) => line.variantId === variant.id); return existing ? current.map((line) => line.variantId === variant.id ? { ...line, quantity: String(Number(line.quantity) + 1) } : line) : [...current, { variantId: variant.id, quantity: '1', unitPrice: variant.defaultUnitPrice, discountType: '', discountValue: '' }]; });
  }
  function updateLine(id: string, patch: Partial<Line>) { setLines((current) => current.map((line) => line.variantId === id ? { ...line, ...patch } : line)); }
  async function checkPhone() {
    if (phone.trim().length < 7) return;
    try { const result = await apiFetch<{ matches: Match[] }>('customers/match-phone', { method: 'POST', body: JSON.stringify({ phone }) }); setMatches(result.matches); }
    catch { setMatches([]); }
  }
  function chooseMatch(match: Match) { setSelectedMatch(match); setCustomerName(match.name); setPhone(match.primaryPhone ?? phone); setAlternativePhone(match.alternativePhone ?? ''); if (match.defaultAddress) { setAddress(match.defaultAddress.address); setDistrict(match.defaultAddress.district); } }
  function clearMatch() { setSelectedMatch(null); setCustomerName(''); setAddress(''); setDistrict(''); setExtraAddress(''); }
  async function submit(event: FormEvent) {
    event.preventDefault(); setSaving(true); setError('');
    try {
      if (inStore && !window.confirm(`This order will be marked Delivered and stock will be deducted from ${stores.find((store) => store.id === storeId)?.name ?? 'the selected store'} immediately.`)) { setSaving(false); return; }
      const hasAnyWalkInContact = Boolean(customerName || phone || address || district);
      const hasCompleteContact = Boolean(customerName.trim() && phone.trim() && address.trim() && district.trim());
      if (inStore && !skipCustomer && hasAnyWalkInContact && !selectedMatch && !hasCompleteContact) throw new Error('Enter a complete customer contact and delivery address, or choose Walk-in sale without a customer.');
      const customer = skipCustomer && inStore ? undefined : selectedMatch ? { mode: 'existing', customerId: selectedMatch.id, addressId: selectedMatch.defaultAddress?.id } : (!inStore || hasCompleteContact) ? { mode: 'new', name: customerName, primaryPhone: phone, alternativePhone: alternativePhone || null, address: { address, district, additionalInformation: extraAddress || null } } : undefined;
      if (selectedMatch && !selectedMatch.defaultAddress) throw new Error('This customer has no saved address. Add an address before creating an online order.');
      const payload = { channel, orderDate: new Date().toISOString(), storeId, internalNote: note || null, courierNote: courierNote || null, ...(customer ? { customer } : {}), lines: lines.map((line) => ({ variantId: line.variantId, quantity: Number(line.quantity), unitPrice: line.unitPrice, lineDiscount: line.discountType ? { type: line.discountType, value: line.discountValue || '0.00' } : null })), orderDiscount: orderDiscountType ? { type: orderDiscountType, value: orderDiscountValue || '0.00' } : null, deliveryCharge: inStore ? '0.00' : delivery, ...(isExchangeOrder ? { exchange: { originalOrderId: originalOrderId!, selectionId: exchangeSelectionId! } } : {}) };
      const created = await apiFetch<{ id: string }>('orders', { method: 'POST', body: JSON.stringify(payload) });
      router.push(`/orders/${created.id}`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to create order.'); }
    finally { setSaving(false); }
  }
  if (loading) return <div className="skeleton" />;
  const matchesToShow = variants.filter((variant) => !lines.some((line) => line.variantId === variant.id)).slice(0, 20);
  return <>
    <div className="page-head"><div><Link href="/orders" style={{ color: 'var(--muted)', fontSize: 12, display: 'inline-flex', gap: 6, alignItems: 'center', marginBottom: 10 }}><ArrowLeft size={14} /> Orders</Link><p className="eyebrow">Sales · New order</p><h1 className="page-title">{isExchangeOrder ? 'Create exchange order' : 'Create order'}</h1><p className="page-subtitle">{isExchangeOrder ? 'Create the replacement as a normal order. The original item value is not credited against this order.' : 'Prices, stock availability and final order state are recalculated by the server.'}</p></div></div>
    {error && <div className="alert" role="alert">{error}</div>}
    <form onSubmit={submit}>
      <section className="panel" style={{ marginBottom: 16 }}><h2 className="panel-title">Order information</h2><p className="panel-description">Select channel and source store. In-store orders are paid and deducted immediately.</p><div className="form-grid"><div className="field"><label>Channel <span>*</span></label><select value={channel} onChange={(e) => setChannel(e.target.value)}><option value="facebook">Facebook</option><option value="instagram">Instagram</option><option value="website">Website</option><option value="phone">Phone</option><option value="marketplace">Marketplace</option><option value="other">Other</option><option value="in_store">In-store</option></select></div><div className="field"><label>Stock source store <span>*</span></label><select value={storeId} onChange={(e) => { setStoreId(e.target.value); sessionStorage.setItem('bms_active_store', e.target.value); }} required><option value="">Select store</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></div>{inStore && <div className="field full"><label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={skipCustomer} onChange={(e) => { setSkipCustomer(e.target.checked); if (e.target.checked) clearMatch(); }} style={{ width: 15 }} /> Walk-in sale (no customer record)</label></div>}</div></section>
      {!skipCustomer && <section className="panel" style={{ marginBottom: 16 }}><h2 className="panel-title">Customer and delivery</h2><p className="panel-description">Phone matches are suggestions only; duplicate numbers remain allowed for different people.</p>{selectedMatch && <div className="alert" style={{ background: '#eaf5ef', color: 'var(--green)' }}>Using saved customer <strong>{selectedMatch.name}</strong>. <button type="button" onClick={clearMatch} style={{ background: 'none', border: 0, color: 'inherit', textDecoration: 'underline' }}>Enter new customer</button></div>}<div className="form-grid"><div className="field"><label>Phone <span>{inStore ? '' : '*'}</span></label><input value={phone} onChange={(e) => { setPhone(e.target.value); if (selectedMatch) setSelectedMatch(null); }} onBlur={checkPhone} maxLength={30} required={!inStore} /></div><div className="field"><label>Name <span>{inStore ? '' : '*'}</span></label><input value={customerName} onChange={(e) => setCustomerName(e.target.value)} maxLength={160} required={!inStore} /></div>{!selectedMatch && <><div className="field"><label>Alternative phone</label><input value={alternativePhone} onChange={(e) => setAlternativePhone(e.target.value)} maxLength={30} /></div><div className="field"><label>District <span>{inStore ? '' : '*'}</span></label><input value={district} onChange={(e) => setDistrict(e.target.value)} maxLength={100} required={!inStore} /></div><div className="field full"><label>Delivery address <span>{inStore ? '' : '*'}</span></label><textarea value={address} onChange={(e) => setAddress(e.target.value)} rows={2} required={!inStore} /></div><div className="field full"><label>Additional address information</label><textarea value={extraAddress} onChange={(e) => setExtraAddress(e.target.value)} rows={2} /></div></>}</div>{matches.length > 0 && !selectedMatch && <div className="panel" style={{ marginTop: 14, background: '#f8fbf9' }}><strong>{matches.length} matching customer{matches.length === 1 ? '' : 's'}</strong><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>{matches.map((match) => <button type="button" key={match.id} className="button secondary" onClick={() => chooseMatch(match)}>{match.name} · {match.primaryPhone} · {match.addressCount} addresses</button>)}</div><p className="secondary-text">Or continue with new customer details; a new record is created only when you save.</p></div>}</section>}
      <section className="panel" style={{ marginBottom: 16 }}><h2 className="panel-title">Products and quantities</h2><div className="toolbar"><label className="search"><Search size={16} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search product or SKU…" /></label></div><div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginBottom: 16 }}>{matchesToShow.map((variant) => <button key={variant.id} type="button" className="button secondary" onClick={() => addVariant(variant)}><Plus size={13} />{variant.sku} · available {variant.available}</button>)}</div>{lines.length ? <div className="table-wrap"><table><thead><tr><th>Product</th><th>Available</th><th>Quantity</th><th>Unit price</th><th>Line discount</th><th></th></tr></thead><tbody>{lines.map((line) => { const variant = selectedVariants.get(line.variantId); return <tr key={line.variantId}><td><span className="primary-text">{variant?.productTitle}</span><div className="secondary-text">{variant?.sku} · {variant?.label}</div></td><td>{variant?.available ?? '—'}</td><td><input aria-label="Quantity" type="number" min="1" step="1" value={line.quantity} onChange={(e) => updateLine(line.variantId, { quantity: e.target.value })} style={{ width: 80 }} /></td><td><input aria-label="Unit price" type="number" min="0" step="0.01" value={line.unitPrice} readOnly={!canEditPrice} onChange={(e) => updateLine(line.variantId, { unitPrice: e.target.value })} style={{ width: 110 }} /><div className="secondary-text">List ৳{variant?.listUnitPrice}</div></td><td><div style={{ display: 'flex', gap: 5 }}><select aria-label="Discount type" value={line.discountType} onChange={(e) => updateLine(line.variantId, { discountType: e.target.value as Line['discountType'] })}><option value="">None</option><option value="fixed">Fixed</option><option value="percentage">%</option></select>{line.discountType && <input aria-label="Discount value" type="number" min="0" step="0.01" value={line.discountValue} onChange={(e) => updateLine(line.variantId, { discountValue: e.target.value })} style={{ width: 85 }} />}</div></td><td><button type="button" className="button secondary" aria-label="Remove line" onClick={() => setLines((current) => current.filter((item) => item.variantId !== line.variantId))}><Trash2 size={14} /></button></td></tr>; })}</tbody></table></div> : <div className="empty">Select a variant above to begin the order.</div>}</section>
      <section className="panel" style={{ marginBottom: 16 }}><h2 className="panel-title">Discounts, charges and notes</h2><div className="form-grid"><div className="field"><label>Order discount</label><div style={{ display: 'flex', gap: 8 }}><select value={orderDiscountType} onChange={(e) => setOrderDiscountType(e.target.value as typeof orderDiscountType)}><option value="">None</option><option value="fixed">Fixed amount</option><option value="percentage">Percentage</option></select>{orderDiscountType && <input type="number" min="0" step="0.01" value={orderDiscountValue} onChange={(e) => setOrderDiscountValue(e.target.value)} />}</div></div>{!inStore && <div className="field"><label>Delivery charge</label><input type="number" min="0" step="0.01" value={delivery} onChange={(e) => setDelivery(e.target.value)} /></div>}<div className="field"><label>Internal note</label><textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={5000} /></div>{!inStore && <div className="field"><label>Courier note</label><textarea rows={2} value={courierNote} onChange={(e) => setCourierNote(e.target.value)} maxLength={5000} /></div>}</div></section>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 9 }}><Link href="/orders" className="button secondary">Cancel</Link><button className="button" disabled={saving || !storeId || lines.length === 0 || (!inStore && (!phone || !customerName || !address || !district))}>{saving ? 'Saving…' : isExchangeOrder ? 'Create exchange order' : 'Create order'}</button></div>
    </form>
  </>;
}

export default function NewOrderPage() {
  return <Suspense fallback={<div className="skeleton" />}><NewOrderForm /></Suspense>;
}
