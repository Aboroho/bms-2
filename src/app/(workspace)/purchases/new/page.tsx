'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { apiFetch, apiFetchPage } from '@/frontend/lib/api-client';

type Store = { id: string; name: string; isPrimary?: boolean };
type User = { permissions: string[]; isAdministrator: boolean; assignedStores: Store[] };
type Supplier = { id: string; name: string };
type Variant = { id: string; sku: string; title: string; purchaseCost?: string };
type Product = { id: string; title: string; sku: string; variants: Variant[] };
type Row = { variantId: string; quantity: string; cost: string };
const todayDhaka = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export default function NewPurchasePage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null); const [suppliers, setSuppliers] = useState<Supplier[]>([]); const [products, setProducts] = useState<Product[]>([]); const [stores, setStores] = useState<Store[]>([]); const [loading, setLoading] = useState(true);
  const [supplierId, setSupplierId] = useState(''); const [storeId, setStoreId] = useState(''); const [purchaseDate, setPurchaseDate] = useState(todayDhaka()); const [invoice, setInvoice] = useState(''); const [note, setNote] = useState(''); const [search, setSearch] = useState(''); const [lines, setLines] = useState<Row[]>([]); const [error, setError] = useState(''); const [saving, setSaving] = useState(false);
  useEffect(() => {
    Promise.all([apiFetch<User>('auth/me'), apiFetchPage<Supplier>('suppliers?perPage=100'), apiFetchPage<Product>('products?perPage=100')]).then(([currentUser, supplierPage, productPage]) => {
      setUser(currentUser); setSuppliers(supplierPage.data); setProducts(productPage.data);
      const availableStores = currentUser.assignedStores;
      setStores(availableStores);
      const preferred = sessionStorage.getItem('bms_active_store');
      setStoreId(availableStores.some((store) => store.id === preferred) ? preferred! : currentUser.assignedStores.find((store) => store.id === preferred)?.id ?? currentUser.assignedStores.find((store) => store.isPrimary)?.id ?? availableStores[0]?.id ?? '');
      setSupplierId(supplierPage.data[0]?.id ?? '');
    }).catch((reason) => setError(reason instanceof Error ? reason.message : 'Unable to load purchase form data.')).finally(() => setLoading(false));
  }, []);
  const canSeeCosts = user?.permissions.includes('costs.view') ?? false;
  const allVariants = useMemo(() => products.flatMap((product) => product.variants.map((variant) => ({ ...variant, productTitle: product.title, baseSku: product.sku }))), [products]);
  const matches = allVariants.filter((variant) => !search || `${variant.sku} ${variant.title} ${variant.productTitle} ${variant.baseSku}`.toLowerCase().includes(search.toLowerCase())).slice(0, 100);
  function addVariant(variant: (typeof allVariants)[number]) {
    if (lines.some((line) => line.variantId === variant.id)) return;
    setLines((current) => [...current, { variantId: variant.id, quantity: '1', cost: variant.purchaseCost ?? '' }]);
  }
  function updateLine(variantId: string, patch: Partial<Row>) { setLines((current) => current.map((line) => line.variantId === variantId ? { ...line, ...patch } : line)); }
  async function submit(event: FormEvent) {
    event.preventDefault(); setSaving(true); setError('');
    try {
      await apiFetch('purchases', { method: 'POST', body: JSON.stringify({ supplierId, receivingStoreId: storeId, purchaseDate, supplierInvoiceNumber: invoice || null, note: note || null, lines: lines.filter((line) => Number(line.quantity) > 0).map((line) => ({ variantId: line.variantId, quantityOrdered: Number(line.quantity), ...(canSeeCosts ? { plannedUnitCost: line.cost || null } : {}) })) }) });
      sessionStorage.removeItem('bms_purchase_draft'); router.push('/purchases');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to save purchase. Your entries were kept.'); }
    finally { setSaving(false); }
  }
  if (loading) return <div className="skeleton" />;
  return <>
    <div className="page-head"><div><Link href="/purchases" style={{ color: 'var(--muted)', fontSize: 12, display: 'inline-flex', gap: 6, alignItems: 'center', marginBottom: 10 }}><ArrowLeft size={14} /> Back to purchases</Link><p className="eyebrow">Purchasing · New record</p><h1 className="page-title">Create purchase</h1><p className="page-subtitle">Record an order commitment. Stock changes only when you receive it.</p></div></div>
    {error && <div className="alert" role="alert">{error}</div>}
    <form onSubmit={submit}>
      <section className="panel" style={{ marginBottom: 16 }}><h2 className="panel-title">Purchase details</h2><p className="panel-description">Choose the supplier, default receiving store and purchase date.</p><div className="form-grid"><div className="field"><label>Supplier <span>*</span></label><select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} required><option value="">Select supplier</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select>{suppliers.length === 0 && <span className="field-hint">No supplier yet. <Link href="/suppliers" style={{ color: 'var(--green)' }}>Add one first.</Link></span>}</div><div className="field"><label>Receiving store <span>*</span></label><select value={storeId} onChange={(e) => setStoreId(e.target.value)} required><option value="">Select store</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></div><div className="field"><label>Purchase date <span>*</span></label><input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} required /></div><div className="field"><label>Supplier invoice number</label><input value={invoice} onChange={(e) => setInvoice(e.target.value)} maxLength={100} /></div><div className="field full"><label>Internal note</label><textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={5000} /></div></div></section>
      <section className="panel" style={{ marginBottom: 16 }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, alignItems: 'start' }}><div><h2 className="panel-title">Products and quantities</h2><p className="panel-description">Choose product variants and enter ordered quantities.</p></div><span className="badge">{lines.length} lines</span></div><div className="toolbar"><input className="store-pill" style={{ width: '100%', maxWidth: 420 }} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a product variant by name or SKU…" /></div><div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginBottom: 16 }}>{matches.slice(0, 24).map((variant) => <button key={variant.id} type="button" className="button secondary" onClick={() => addVariant(variant)}><Plus size={13} />{variant.sku}</button>)}</div>
        {lines.length > 0 ? <div className="table-wrap"><table><thead><tr><th>Variant</th><th>Quantity ordered</th>{canSeeCosts && <th>Planned unit cost</th>}<th></th></tr></thead><tbody>{lines.map((line) => { const variant = allVariants.find((item) => item.id === line.variantId); return <tr key={line.variantId}><td><span className="primary-text">{variant?.productTitle}</span><div className="secondary-text">{variant?.sku} · {variant?.title}</div></td><td><input aria-label="Quantity ordered" type="number" min="1" step="1" value={line.quantity} onChange={(e) => updateLine(line.variantId, { quantity: e.target.value })} style={{ width: 100, border: '1px solid var(--line)', borderRadius: 7, padding: '7px 9px' }} /></td>{canSeeCosts && <td><input aria-label="Planned unit cost" type="number" min="0" step="0.01" value={line.cost} onChange={(e) => updateLine(line.variantId, { cost: e.target.value })} placeholder="Inherited cost" style={{ width: 140, border: '1px solid var(--line)', borderRadius: 7, padding: '7px 9px' }} /></td>}<td><button type="button" className="button secondary" aria-label="Remove line" onClick={() => setLines((current) => current.filter((item) => item.variantId !== line.variantId))}><Trash2 size={14} /></button></td></tr>; })}</tbody></table></div> : <div className="empty"><div className="primary-text">No variants selected</div><div className="secondary-text">Search above and select the variants you plan to purchase.</div></div>}
      </section>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 9 }}><Link href="/purchases" className="button secondary">Cancel</Link><button className="button" disabled={saving || lines.length === 0 || !supplierId || !storeId}>{saving ? 'Saving…' : 'Save purchase'}</button></div>
    </form>
  </>;
}
