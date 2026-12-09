'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Plus, Search, PackageOpen, ChevronLeft, ChevronRight } from 'lucide-react';
import { apiFetch, apiFetchPage } from '@/frontend/lib/api-client';

type Product = { id: string; sku: string; title: string; category: { name: string } | null; brand: { name: string } | null; sellingPrice: string; discountPrice: string | null; status: string; variants: { id: string; sku: string; title: string; stock: number; reserved: number }[] };
type Listing = { data: Product[]; meta: { page: number; perPage: number; totalItems: number; totalPages: number } };
type Options = { categories: { id: string; name: string; parent: { id: string; name: string } | null }[]; brands: { id: string; name: string }[] };
const money = (value: string) => { const [whole, fraction = '00'] = value.split('.'); return `৳${BigInt(whole).toLocaleString('en-BD')}.${fraction.padEnd(2, '0').slice(0, 2)}`; };

export default function ProductsPage() {
  const [result, setResult] = useState<Listing | null>(null);
  const [query, setQuery] = useState(''); const [search, setSearch] = useState(''); const [status, setStatus] = useState<'ACTIVE' | 'INACTIVE' | 'ARCHIVED' | 'ALL'>('ACTIVE'); const [page, setPage] = useState(1); const [options, setOptions] = useState<Options>({ categories: [], brands: [] }); const [categoryId, setCategoryId] = useState(''); const [brandId, setBrandId] = useState(''); const [minPrice, setMinPrice] = useState(''); const [maxPrice, setMaxPrice] = useState(''); const [hasDiscountPrice, setHasDiscountPrice] = useState('');
  const [error, setError] = useState(''); const [loading, setLoading] = useState(true); const [reload, setReload] = useState(0);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    let active = true;
    const filters = new URLSearchParams({ page: String(page), perPage: '25', status }); if (search) filters.set('search', search); if (categoryId) filters.set('categoryId', categoryId); if (brandId) filters.set('brandId', brandId); if (minPrice) filters.set('minPrice', minPrice); if (maxPrice) filters.set('maxPrice', maxPrice); if (hasDiscountPrice) filters.set('hasDiscountPrice', hasDiscountPrice);
    apiFetchPage<Product>(`products?${filters}`).then((response) => { if (active) setResult(response); }).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : 'Unable to load products.'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, search, status, reload, categoryId, brandId, minPrice, maxPrice, hasDiscountPrice]);
  useEffect(() => { let active = true; apiFetch<Options>('products/options').then((payload) => { if (active) setOptions(payload); }).catch(() => {}); return () => { active = false; }; }, []);
  const handleSearch = (value: string) => {
    setQuery(value); setLoading(true); setError('');
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => { setSearch(value); setPage(1); }, 300);
  };
  const products = result?.data ?? [];
  return <>
    <div className="page-head"><div><p className="eyebrow">Catalog</p><h1 className="page-title">Products</h1><p className="page-subtitle">Manage styles, variants and pricing in one place.</p></div><Link href="/products/new" className="button"><Plus size={16} /> Add product</Link></div>
    <div className="cards" style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr))' }}><SmallStat label="Products" value={result ? result.meta.totalItems.toLocaleString() : '—'} /><SmallStat label="Variants on this page" value={products.reduce((sum, product) => sum + product.variants.length, 0).toLocaleString()} /><SmallStat label="Search results" value={result ? result.meta.totalItems.toLocaleString() : '—'} /></div>
    {error && <div className="alert" role="alert">{error} <button onClick={() => { setLoading(true); setReload((n) => n + 1); }} style={{ border: 0, background: 'none', color: 'inherit', textDecoration: 'underline' }}>Retry</button></div>}
    <section className="panel"><div className="toolbar" style={{ marginTop: 0 }}><label className="search"><Search size={16} /><input value={query} onChange={(event) => handleSearch(event.target.value)} placeholder="Search title, SKU or variant…" aria-label="Search products" /></label><div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>{(['ALL', 'ACTIVE', 'INACTIVE', 'ARCHIVED'] as const).map((value) => <button key={value} className={`button ${status === value ? '' : 'secondary'}`} onClick={() => { setStatus(value); setPage(1); setLoading(true); }}>{value === 'ALL' ? 'All' : value.charAt(0) + value.slice(1).toLowerCase()}</button>)}</div></div>
      <div className="toolbar" style={{ marginTop: 8, flexWrap: 'wrap' }}><select aria-label="Category filter" className="store-pill" value={categoryId} onChange={(event) => { setCategoryId(event.target.value); setPage(1); setLoading(true); }}><option value="">All categories</option>{options.categories.map((item) => <option key={item.id} value={item.id}>{item.parent ? `${item.parent.name} › ` : ''}{item.name}</option>)}</select><select aria-label="Brand filter" className="store-pill" value={brandId} onChange={(event) => { setBrandId(event.target.value); setPage(1); setLoading(true); }}><option value="">All brands</option>{options.brands.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><input aria-label="Minimum selling price" className="store-pill" type="number" min="0" step="0.01" placeholder="Min price" value={minPrice} onChange={(event) => { setMinPrice(event.target.value); setPage(1); setLoading(true); }} style={{ maxWidth: 135 }} /><input aria-label="Maximum selling price" className="store-pill" type="number" min="0" step="0.01" placeholder="Max price" value={maxPrice} onChange={(event) => { setMaxPrice(event.target.value); setPage(1); setLoading(true); }} style={{ maxWidth: 135 }} /><select aria-label="Discount filter" className="store-pill" value={hasDiscountPrice} onChange={(event) => { setHasDiscountPrice(event.target.value); setPage(1); setLoading(true); }}><option value="">Any discount</option><option value="true">Has discount</option><option value="false">No discount</option></select></div>
      <div className="table-wrap"><table><thead><tr><th>Product</th><th>Category / brand</th><th>Variants</th><th>Available units</th><th>Price</th><th>Status</th></tr></thead><tbody>
        {loading ? Array.from({ length: 5 }, (_, i) => <tr key={i}><td colSpan={6}><div className="skeleton" /></td></tr>) : products.map((product) => <tr key={product.id}><td><Link className="primary-text" href={`/products/${product.id}`}>{product.title}</Link><div className="secondary-text">{product.sku}</div>{search && product.variants.some((variant) => variant.sku.toLowerCase().includes(search.toLowerCase())) && <div className="secondary-text" style={{ color: '#9a671e' }}>Matched variant: {product.variants.find((variant) => variant.sku.toLowerCase().includes(search.toLowerCase()))?.sku}</div>}</td><td>{product.category?.name ?? '—'}<div className="secondary-text">{product.brand?.name ?? 'No brand'}</div></td><td>{product.variants.length}</td><td>{product.variants.reduce((sum, item) => sum + item.stock - item.reserved, 0)}</td><td>{money(product.discountPrice ?? product.sellingPrice)}</td><td><span className={`badge ${product.status === 'active' ? 'green' : ''}`}>{product.status}</span></td></tr>)}
      </tbody></table></div>
      {!loading && products.length === 0 && <div className="empty"><div className="empty-icon"><PackageOpen size={20} /></div><div className="primary-text">{search ? 'No products match your search' : 'Your catalog is ready for its first product'}</div><div className="secondary-text">{search ? 'Try a different title or SKU.' : 'Add a product to start organizing your catalog.'}</div>{!search && <Link href="/products/new" className="button" style={{ marginTop: 14 }}>Add product</Link>}</div>}
      {result && result.meta.totalItems > 0 && <div className="pagination"><span>Showing {Math.min((page - 1) * 25 + 1, result.meta.totalItems)}–{Math.min(page * 25, result.meta.totalItems)} of {result.meta.totalItems}</span><div style={{ display: 'flex', gap: 8 }}><button className="button secondary" onClick={() => { setLoading(true); setPage((current) => Math.max(1, current - 1)); }} disabled={page <= 1}><ChevronLeft size={15} /> Previous</button><button className="button secondary" onClick={() => { setLoading(true); setPage((current) => Math.min(result.meta.totalPages, current + 1)); }} disabled={page >= result.meta.totalPages}>Next <ChevronRight size={15} /></button></div></div>}
    </section>
  </>;
}
function SmallStat({ label, value }: { label: string; value: string }) { return <div className="stat-card"><div className="stat-top">{label}</div><div className="stat-value">{value}</div></div>; }
