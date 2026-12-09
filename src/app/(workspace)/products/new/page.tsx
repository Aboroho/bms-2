'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Save } from 'lucide-react';
import { apiFetch } from '@/frontend/lib/api-client';

type ProductResult = { id: string; sku: string; title: string; variantCount: number };
type Options = { categories: { id: string; name: string; parent: { id: string; name: string } | null }[]; brands: { id: string; name: string }[] };

export default function NewProductPage() {
  const router = useRouter();
  const [title, setTitle] = useState(''); const [sku, setSku] = useState(''); const [price, setPrice] = useState(''); const [description, setDescription] = useState(''); const [categoryId, setCategoryId] = useState(''); const [brandId, setBrandId] = useState('');
  const [options, setOptions] = useState<Options>({ categories: [], brands: [] }); const [error, setError] = useState(''); const [pending, setPending] = useState(false);
  useEffect(() => { let active = true; apiFetch<Options>('products/options').then((result) => { if (active) setOptions(result); }).catch((issue) => { if (active) setError(issue instanceof Error ? issue.message : 'Unable to load product categories.'); }); return () => { active = false; }; }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPending(true); setError('');
    try {
      const product = await apiFetch<ProductResult>('products', { method: 'POST', body: JSON.stringify({ sku, title, description: description || undefined, categoryId, ...(brandId ? { brandId } : {}), sellingPrice: price, variants: [{ sku, title: 'Standard' }] }) });
      if ((event.nativeEvent as SubmitEvent).submitter && ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement).value === 'another') {
        setTitle(''); setSku(''); setPrice(''); setDescription(''); setCategoryId(''); setBrandId('');
        setError('');
      } else router.push('/products');
      void product;
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to save this product. Your entries are still here.'); }
    finally { setPending(false); }
  }
  return <>
    <div className="page-head"><div><Link href="/products" style={{ color: 'var(--muted)', fontSize: 12, display: 'inline-flex', gap: 6, alignItems: 'center', marginBottom: 12 }}><ArrowLeft size={14} /> Back to products</Link><p className="eyebrow">Catalog · New record</p><h1 className="page-title">Add a product</h1><p className="page-subtitle">Start with a style and create its first variant.</p></div></div>
    <form onSubmit={submit}>
      {error && <div className="alert" role="alert">{error}</div>}
      <section className="panel" style={{ marginBottom: 16 }}><h2 className="panel-title">Product information</h2><p className="panel-description">A product is the parent style; sellable stock is tracked at variant level.</p>
        <div className="form-grid"><div className="field"><label htmlFor="title">Product title <span>*</span></label><input id="title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={180} required placeholder="e.g. Everyday Leather Tote" /></div><div className="field"><label htmlFor="sku">Base SKU <span>*</span></label><input id="sku" value={sku} onChange={(e) => setSku(e.target.value.toUpperCase())} maxLength={80} required placeholder="e.g. TOTE-014" /><span className="field-hint">Must be unique across your product catalog.</span></div><div className="field"><label htmlFor="category">Category <span>*</span></label><select id="category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required><option value="">Choose an active category</option>{options.categories.map((item) => <option key={item.id} value={item.id}>{item.parent ? `${item.parent.name} › ` : ''}{item.name}</option>)}</select>{options.categories.length === 0 && <span className="field-hint">No active categories available. Ask an administrator to configure Catalog Settings.</span>}</div><div className="field"><label htmlFor="brand">Brand</label><select id="brand" value={brandId} onChange={(e) => setBrandId(e.target.value)}><option value="">No brand</option>{options.brands.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div><div className="field"><label htmlFor="price">Selling price (BDT) <span>*</span></label><input id="price" inputMode="decimal" type="number" min="0" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} required placeholder="0.00" /></div><div className="field"><label>Initial variant</label><input value={sku ? `${sku} · Standard` : 'Standard'} readOnly /><span className="field-hint">You can add and configure variants from the product editor.</span></div><div className="field full"><label htmlFor="description">Description</label><textarea id="description" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={10000} placeholder="Product details for your team…" /></div></div>
      </section>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 9 }}><Link href="/products" className="button secondary">Cancel</Link><button type="submit" value="another" formNoValidate={false} className="button secondary" disabled={pending} onClick={(event) => { event.currentTarget.form?.setAttribute('data-save-another', 'true'); }}>Save &amp; create another</button><button type="submit" value="save" className="button" disabled={pending}><Save size={15} />{pending ? 'Saving…' : 'Save product'}</button></div>
    </form>
  </>;
}
