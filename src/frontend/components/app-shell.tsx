'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Activity, BarChart3, Bell, ClipboardList, LayoutDashboard, LogOut, Menu, Package, ShoppingBag, Truck, UserRound, Users, Warehouse, X, Settings2 } from 'lucide-react';
import { apiFetch } from '@/frontend/lib/api-client';

type User = { name: string; role: { name: string }; permissions: string[]; mustChangePassword?: boolean; assignedStores: { id: string; name: string; isPrimary: boolean }[] };
const links = [
  { label: 'Overview', href: '/overview', icon: LayoutDashboard },
  { section: 'Operations' },
  { label: 'Products', href: '/products', icon: Package, permission: 'products.view' },
  { label: 'Inventory', href: '/inventory', icon: Warehouse, permission: 'inventory.view' },
  { label: 'Transfers', href: '/transfers', icon: Truck, permission: 'transfers.view' },
  { label: 'Purchases', href: '/purchases', icon: ClipboardList, permission: 'purchases.view' },
  { label: 'Suppliers', href: '/suppliers', icon: Users, permission: 'suppliers.view' },
  { label: 'Customers', href: '/customers', icon: UserRound, permission: 'customers.view' },
  { label: 'Orders', href: '/orders', icon: ShoppingBag, permission: 'orders.view' },
  { label: 'Reports', href: '/reports', icon: BarChart3, permission: 'reports.view' },
  { label: 'Notifications', href: '/notifications', icon: Bell },
  { section: 'System' },
  { label: 'Catalog Settings', href: '/settings/catalog', icon: Settings2, permission: 'catalog_settings.manage' },
  { label: 'Business Settings', href: '/settings/business', icon: Settings2, permission: 'settings.manage' },
  { label: 'Orders & Finance', href: '/settings/orders-finance', icon: Settings2, permission: 'settings.manage' },
  { label: 'Users, Roles & Stores', href: '/admin/users', icon: Settings2, permissions: ['users.manage', 'roles.manage', 'settings.manage'] },
  { label: 'Activity', href: '/activity', icon: Activity, permission: 'activity.view' },
] as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeStoreId, setActiveStoreId] = useState('');
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    let active = true;
    apiFetch<User>('auth/me').then((response) => { if (active) { setUser(response); const preferred = sessionStorage.getItem('bms_active_store'); setActiveStoreId(response.assignedStores.some((store) => store.id === preferred) ? preferred! : response.assignedStores.find((store) => store.isPrimary)?.id ?? response.assignedStores[0]?.id ?? ''); if (response.mustChangePassword && pathname !== '/change-password') router.replace('/change-password'); } }).catch((error: { status?: number }) => {
      if (active && error.status === 401) router.replace('/signin');
    }).finally(() => { if (active) setAuthChecked(true); });
    return () => { active = false; };
  }, [pathname, router]);

  async function signOut() {
    try { await apiFetch('auth/logout', { method: 'POST', body: '{}' }); } finally { router.replace('/signin'); }
  }

  const activeStore = user?.assignedStores.find((store) => store.id === activeStoreId);
  if (!authChecked || !user || (user.mustChangePassword && pathname !== '/change-password')) return <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: '#758482' }}>Loading your workspace…</div>;

  return <div className="app-shell">
    <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
      <div className="brand"><div className="brand-mark"><ShoppingBag size={19} /></div><span className="brand-name">Sole &amp; Carry</span>{mobileOpen && <button className="mobile-menu" onClick={() => setMobileOpen(false)} aria-label="Close navigation"><X size={19} /></button>}</div>
      <nav aria-label="Main navigation">
        {links.map((item) => 'section' in item ? <div className="nav-label" key={item.section}>{item.section}</div> : ((!('permission' in item) || user.permissions.includes(item.permission)) && (!('permissions' in item) || item.permissions.some((permission) => user.permissions.includes(permission)))) && <Link key={item.href} href={item.href} className={`nav-link ${pathname === item.href || pathname.startsWith(`${item.href}/`) ? 'active' : ''}`} onClick={() => setMobileOpen(false)}><item.icon size={17} strokeWidth={1.8} /><span>{item.label}</span></Link>)}
      </nav>
      <div className="sidebar-foot">Business workspace · Dhaka, Bangladesh</div>
    </aside>
    <div className="main-wrap">
      <header className="topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><button className="mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Open navigation"><Menu size={21} /></button><div className="crumb">Workspace <span style={{ color: '#c2ceca', margin: '0 7px' }}>/</span> {pathname.split('/').filter(Boolean).at(-1)?.replaceAll('-', ' ') || 'Overview'}</div></div>
        <div className="top-actions">
          {activeStore && <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Warehouse size={13} color="#657873" /><select aria-label="Active store" className="store-pill" value={activeStoreId} onChange={(event) => { setActiveStoreId(event.target.value); sessionStorage.setItem('bms_active_store', event.target.value); }}>{user.assignedStores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>}
          <div style={{ position: 'relative' }}>
            <button onClick={() => setMenuOpen(!menuOpen)} aria-label="User menu" style={{ display: 'flex', alignItems: 'center', gap: 9, border: 0, background: 'transparent', padding: 0 }}><div className="user-dot">{user.name.slice(0, 1).toUpperCase()}</div><span style={{ fontSize: 12, color: '#536662' }}>{user.name}</span></button>
            {menuOpen && <div style={{ position: 'absolute', right: 0, top: 44, width: 185, background: 'white', border: '1px solid var(--line)', boxShadow: '0 8px 25px #10242118', borderRadius: 9, padding: 7 }}><div style={{ fontSize: 11, color: 'var(--muted)', padding: '7px 9px 10px' }}>{user.role.name}</div><button onClick={signOut} className="nav-link" style={{ color: '#a3413a', width: '100%', background: 'transparent', border: 0 }}><LogOut size={15} /><span>Sign out</span></button></div>}
          </div>
        </div>
      </header>
      <main className="content">{children}</main>
    </div>
  </div>;
}
