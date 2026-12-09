'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { KeyRound, RefreshCw, Save, Shield, Store as StoreIcon, UserRoundCog } from 'lucide-react';
import { apiFetch } from '@/frontend/lib/api-client';

type Store = { id: string; name: string; code: string; type: 'STORE' | 'WAREHOUSE'; address: string | null; phone: string | null; status: 'ACTIVE' | 'INACTIVE'; userCount: number; nonzeroBalances?: number };
type Role = { id: string; name: string; description: string | null; isSystem?: boolean; userCount?: number; permissions: string[] };
type User = { id: string; name: string; username: string; email: string | null; status: 'ACTIVE' | 'INACTIVE'; roleId: string; roleName: string; stores: { id: string; name: string; isPrimary: boolean }[] };
type UserPayload = { users: User[]; roles: { publicId: string; name: string }[]; stores: { publicId: string; name: string; code: string }[] };
type RolePayload = { roles: Role[]; permissions: { key: string; label: string }[] };
type Tab = 'users' | 'roles' | 'stores';
const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 10 };

export default function AccessSettingsPage() {
  const pathname = usePathname();
  const [permissions, setPermissions] = useState<string[]>([]); const [tab, setTab] = useState<Tab>(() => pathname.endsWith('/roles') ? 'roles' : pathname.endsWith('/stores') ? 'stores' : 'users');
  const [users, setUsers] = useState<User[]>([]); const [userRoles, setUserRoles] = useState<UserPayload['roles']>([]); const [userStores, setUserStores] = useState<UserPayload['stores']>([]);
  const [roles, setRoles] = useState<Role[]>([]); const [permissionCatalog, setPermissionCatalog] = useState<RolePayload['permissions']>([]); const [stores, setStores] = useState<Store[]>([]);
  const [loading, setLoading] = useState(true); const [saving, setSaving] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [userDraft, setUserDraft] = useState({ id: '', name: '', username: '', email: '', password: '', roleId: '', storeIds: [] as string[], primaryStoreId: '', status: 'ACTIVE' as 'ACTIVE' | 'INACTIVE' });
  const [roleDraft, setRoleDraft] = useState({ id: '', name: '', description: '', permissions: [] as string[] });
  const [storeDraft, setStoreDraft] = useState({ id: '', name: '', code: '', type: 'STORE' as 'STORE' | 'WAREHOUSE', address: '', phone: '', status: 'ACTIVE' as 'ACTIVE' | 'INACTIVE' });

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const current = await apiFetch<{ permissions: string[] }>('auth/me'); setPermissions(current.permissions);
      const jobs: Promise<unknown>[] = [];
      if (current.permissions.includes('users.manage')) jobs.push(apiFetch<UserPayload>('admin/users').then((data) => { setUsers(data.users); setUserRoles(data.roles); setUserStores(data.stores); }));
      if (current.permissions.includes('roles.manage')) jobs.push(apiFetch<RolePayload>('admin/roles').then((data) => { setRoles(data.roles); setPermissionCatalog(data.permissions); }));
      if (current.permissions.includes('settings.manage')) jobs.push(apiFetch<Store[]>('stores').then(setStores));
      await Promise.all(jobs);
      setTab((currentTab) => currentTab === 'users' && !current.permissions.includes('users.manage') ? current.permissions.includes('roles.manage') ? 'roles' : 'stores' : currentTab === 'roles' && !current.permissions.includes('roles.manage') ? current.permissions.includes('users.manage') ? 'users' : 'stores' : currentTab === 'stores' && !current.permissions.includes('settings.manage') ? current.permissions.includes('users.manage') ? 'users' : 'roles' : currentTab);
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Unable to load access settings.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, [load]);

  function editUser(user: User) { setUserDraft({ id: user.id, name: user.name, username: user.username, email: user.email ?? '', password: '', roleId: user.roleId, storeIds: user.stores.map((store) => store.id), primaryStoreId: user.stores.find((store) => store.isPrimary)?.id ?? user.stores[0]?.id ?? '', status: user.status }); setTab('users'); }
  function editRole(role: Role) { setRoleDraft({ id: role.isSystem ? '' : role.id, name: role.name, description: role.description ?? '', permissions: [...role.permissions] }); setTab('roles'); }
  function editStore(store: Store) { setStoreDraft({ id: store.id, name: store.name, code: store.code, type: store.type, address: store.address ?? '', phone: store.phone ?? '', status: store.status }); setTab('stores'); }
  function resetUser() { setUserDraft({ id: '', name: '', username: '', email: '', password: '', roleId: userRoles[0]?.publicId ?? '', storeIds: userStores.length ? [userStores[0].publicId] : [], primaryStoreId: userStores[0]?.publicId ?? '', status: 'ACTIVE' }); }
  function resetRole() { setRoleDraft({ id: '', name: '', description: '', permissions: [] }); }
  function resetStore() { setStoreDraft({ id: '', name: '', code: '', type: 'STORE', address: '', phone: '', status: 'ACTIVE' }); }

  async function saveUser(event: FormEvent) {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const payload = { name: userDraft.name, username: userDraft.username, email: userDraft.email || null, password: userDraft.password || null, roleId: userDraft.roleId, storeIds: userDraft.storeIds, primaryStoreId: userDraft.primaryStoreId, status: userDraft.status };
      if (userDraft.id) await apiFetch(`admin/users/${userDraft.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      else { if (!userDraft.password) throw new Error('A temporary password of at least 12 characters is required.'); await apiFetch('admin/users', { method: 'POST', body: JSON.stringify(payload) }); }
      setNotice(userDraft.id ? 'User updated; their active sessions were revoked.' : 'User created. They will be asked to change the temporary password.'); resetUser(); await load();
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Unable to save user.'); }
    finally { setSaving(false); }
  }
  async function deactivateUser(user: User) {
    if (!window.confirm(`Deactivate ${user.name}? Their sessions will be revoked.`)) return; setSaving(true); setError('');
    try { await apiFetch(`admin/users/${user.id}`, { method: 'DELETE' }); setNotice(`${user.name} was deactivated.`); if (userDraft.id === user.id) resetUser(); await load(); }
    catch (issue) { setError(issue instanceof Error ? issue.message : 'Unable to deactivate user.'); } finally { setSaving(false); }
  }
  async function saveRole(event: FormEvent) {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const payload = { name: roleDraft.name, description: roleDraft.description || null, permissions: roleDraft.permissions };
      if (roleDraft.id) await apiFetch(`admin/roles/${roleDraft.id}`, { method: 'PATCH', body: JSON.stringify(payload) }); else await apiFetch('admin/roles', { method: 'POST', body: JSON.stringify(payload) });
      setNotice(roleDraft.id ? 'Role updated.' : 'Role created.'); resetRole(); await load();
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Unable to save role.'); } finally { setSaving(false); }
  }
  async function deleteRole(role: Role) {
    if (!window.confirm(`Delete the unused role “${role.name}”?`)) return; setSaving(true); setError('');
    try { await apiFetch(`admin/roles/${role.id}`, { method: 'DELETE' }); setNotice('Role deleted.'); if (roleDraft.id === role.id) resetRole(); await load(); }
    catch (issue) { setError(issue instanceof Error ? issue.message : 'Unable to delete role.'); } finally { setSaving(false); }
  }
  async function saveStore(event: FormEvent) {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const payload = { name: storeDraft.name, code: storeDraft.code, type: storeDraft.type, address: storeDraft.address || null, phone: storeDraft.phone || null, status: storeDraft.status };
      if (storeDraft.id) await apiFetch(`stores/${storeDraft.id}`, { method: 'PATCH', body: JSON.stringify(payload) }); else await apiFetch('stores', { method: 'POST', body: JSON.stringify(payload) });
      setNotice(storeDraft.id ? 'Store updated.' : 'Store created.'); resetStore(); await load();
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Unable to save store.'); } finally { setSaving(false); }
  }

  const availableTabs = (['users', 'roles', 'stores'] as Tab[]).filter((item) => item === 'users' ? permissions.includes('users.manage') : item === 'roles' ? permissions.includes('roles.manage') : permissions.includes('settings.manage'));
  return <div>
    <div className="page-head"><div><p className="eyebrow">Workspace · Administration</p><h1 className="page-title">Access &amp; locations</h1><p className="page-subtitle">Manage user access, permission roles, and operating stores.</p></div><button className="button secondary" onClick={() => void load()} disabled={loading}><RefreshCw size={15} /> Refresh</button></div>
    {error && <div className="alert alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</div>}{notice && <div className="alert alert-success" role="status" style={{ marginBottom: 12 }}>{notice}</div>}
    {loading ? <section className="panel">Loading access settings…</section> : availableTabs.length === 0 ? <section className="panel">You do not have permission to manage users, roles, or stores.</section> : <>
      <div role="tablist" aria-label="Administration sections" style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>{availableTabs.map((item) => <button key={item} role="tab" aria-selected={tab === item} className={tab === item ? 'button' : 'button secondary'} onClick={() => setTab(item)}>{item === 'users' ? <><UserRoundCog size={15} /> Users</> : item === 'roles' ? <><Shield size={15} /> Roles &amp; permissions</> : <><StoreIcon size={15} /> Stores</>}</button>)}</div>
      {tab === 'users' && permissions.includes('users.manage') && <div style={{ display: 'grid', gap: 16 }}>
        <section className="panel"><h2 className="panel-title">{userDraft.id ? 'Edit user' : 'Add user'}</h2><p className="secondary-text">New users receive a temporary password and must change it at first sign-in.</p>
          <form onSubmit={(event) => void saveUser(event)} style={{ display: 'grid', gap: 12, marginTop: 12 }}><div style={grid}><label>Name<input className="input" required maxLength={120} value={userDraft.name} onChange={(event) => setUserDraft({ ...userDraft, name: event.target.value })} /></label><label>Username<input className="input" required minLength={3} maxLength={80} value={userDraft.username} onChange={(event) => setUserDraft({ ...userDraft, username: event.target.value.toLowerCase() })} /></label><label>Email<input className="input" type="email" maxLength={190} value={userDraft.email} onChange={(event) => setUserDraft({ ...userDraft, email: event.target.value })} /></label><label>Role<select className="input" required value={userDraft.roleId} onChange={(event) => setUserDraft({ ...userDraft, roleId: event.target.value })}><option value="">Choose role</option>{userRoles.map((role) => <option key={role.publicId} value={role.publicId}>{role.name}</option>)}</select></label><label>{userDraft.id ? 'New password (optional)' : 'Temporary password'}<input className="input" type="password" minLength={12} maxLength={256} required={!userDraft.id} value={userDraft.password} onChange={(event) => setUserDraft({ ...userDraft, password: event.target.value })} autoComplete="new-password" /></label><label>Status<select className="input" value={userDraft.status} onChange={(event) => setUserDraft({ ...userDraft, status: event.target.value as 'ACTIVE' | 'INACTIVE' })}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></label></div>
            <fieldset style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 12 }}><legend>Assigned stores</legend><div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>{userStores.map((store) => <label key={store.publicId} style={{ display: 'flex', gap: 5, alignItems: 'center' }}><input type="checkbox" checked={userDraft.storeIds.includes(store.publicId)} onChange={(event) => { const next = event.target.checked ? [...userDraft.storeIds, store.publicId] : userDraft.storeIds.filter((id) => id !== store.publicId); setUserDraft({ ...userDraft, storeIds: next, primaryStoreId: next.includes(userDraft.primaryStoreId) ? userDraft.primaryStoreId : next[0] ?? '' }); }} />{store.name}</label>)}</div><label style={{ display: 'block', maxWidth: 280, marginTop: 10 }}>Primary store<select className="input" required value={userDraft.primaryStoreId} onChange={(event) => setUserDraft({ ...userDraft, primaryStoreId: event.target.value })}><option value="">Choose primary</option>{userStores.filter((store) => userDraft.storeIds.includes(store.publicId)).map((store) => <option key={store.publicId} value={store.publicId}>{store.name}</option>)}</select></label></fieldset>
            <div style={{ display: 'flex', gap: 8 }}><button className="button" disabled={saving}><Save size={15} /> {saving ? 'Saving…' : userDraft.id ? 'Save user' : 'Create user'}</button>{userDraft.id && <button type="button" className="button secondary" onClick={resetUser}>Cancel</button>}</div>
          </form>
        </section>
        <section className="panel"><h2 className="panel-title">Users ({users.length})</h2><div className="table-wrap" style={{ marginTop: 10 }}><table><thead><tr><th>Name</th><th>Username / email</th><th>Role</th><th>Stores</th><th>Status</th><th>Actions</th></tr></thead><tbody>{users.map((user) => <tr key={user.id}><td>{user.name}</td><td>{user.username}<div className="secondary-text">{user.email ?? 'No email'}</div></td><td>{user.roleName}</td><td>{user.stores.map((store) => `${store.name}${store.isPrimary ? ' (primary)' : ''}`).join(', ')}</td><td>{user.status}</td><td><button className="button secondary" onClick={() => editUser(user)}>Edit</button>{user.status === 'ACTIVE' && <button className="button danger" style={{ marginLeft: 5 }} disabled={saving} onClick={() => void deactivateUser(user)}>Deactivate</button>}</td></tr>)}{!users.length && <tr><td colSpan={6}>No users found.</td></tr>}</tbody></table></div></section>
      </div>}
      {tab === 'roles' && permissions.includes('roles.manage') && <div style={{ display: 'grid', gap: 16 }}>
        <section className="panel"><h2 className="panel-title">{roleDraft.id ? 'Edit role' : 'Create role'}</h2><p className="secondary-text">Assign only the permissions required for each job. The system Administrator role is protected.</p><form onSubmit={(event) => void saveRole(event)} style={{ display: 'grid', gap: 12, marginTop: 12 }}><div style={grid}><label>Role name<input className="input" required minLength={2} maxLength={80} value={roleDraft.name} onChange={(event) => setRoleDraft({ ...roleDraft, name: event.target.value })} /></label><label>Description<input className="input" maxLength={255} value={roleDraft.description} onChange={(event) => setRoleDraft({ ...roleDraft, description: event.target.value })} /></label></div><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 6 }}>{permissionCatalog.map((item) => <label key={item.key} style={{ display: 'flex', gap: 7, alignItems: 'center', fontSize: 13, padding: '5px 0' }}><input type="checkbox" checked={roleDraft.permissions.includes(item.key)} onChange={(event) => setRoleDraft({ ...roleDraft, permissions: event.target.checked ? [...roleDraft.permissions, item.key] : roleDraft.permissions.filter((key) => key !== item.key) })} />{item.label}<span className="secondary-text">{item.key}</span></label>)}</div><div style={{ display: 'flex', gap: 8 }}><button className="button" disabled={saving}><KeyRound size={15} />{roleDraft.id ? 'Save role' : 'Create role'}</button>{roleDraft.id && <button type="button" className="button secondary" onClick={resetRole}>Cancel</button>}</div></form></section>
        <section className="panel"><h2 className="panel-title">Roles ({roles.length})</h2><div className="table-wrap" style={{ marginTop: 10 }}><table><thead><tr><th>Role</th><th>Users</th><th>Permissions</th><th>Actions</th></tr></thead><tbody>{roles.map((role) => <tr key={role.id}><td>{role.name}{role.isSystem && <div className="secondary-text">System role</div>}</td><td>{role.userCount}</td><td>{role.permissions.length}</td><td><button className="button secondary" disabled={Boolean(role.isSystem)} onClick={() => editRole(role)}>Edit</button>{!role.isSystem && <button className="button danger" style={{ marginLeft: 5 }} disabled={saving || Boolean(role.userCount)} onClick={() => void deleteRole(role)}>Delete</button>}</td></tr>)}</tbody></table></div></section>
      </div>}
      {tab === 'stores' && permissions.includes('settings.manage') && <div style={{ display: 'grid', gap: 16 }}>
        <section className="panel"><h2 className="panel-title">{storeDraft.id ? 'Edit store' : 'Add store or warehouse'}</h2><form onSubmit={(event) => void saveStore(event)} style={{ display: 'grid', gap: 12, marginTop: 12 }}><div style={grid}><label>Name<input className="input" required maxLength={120} value={storeDraft.name} onChange={(event) => setStoreDraft({ ...storeDraft, name: event.target.value })} /></label><label>Code<input className="input" required maxLength={32} value={storeDraft.code} onChange={(event) => setStoreDraft({ ...storeDraft, code: event.target.value.toUpperCase() })} /></label><label>Type<select className="input" value={storeDraft.type} onChange={(event) => setStoreDraft({ ...storeDraft, type: event.target.value as 'STORE' | 'WAREHOUSE' })}><option value="STORE">Store</option><option value="WAREHOUSE">Warehouse</option></select></label><label>Phone<input className="input" maxLength={32} value={storeDraft.phone} onChange={(event) => setStoreDraft({ ...storeDraft, phone: event.target.value })} /></label><label>Address<input className="input" maxLength={2000} value={storeDraft.address} onChange={(event) => setStoreDraft({ ...storeDraft, address: event.target.value })} /></label><label>Status<select className="input" value={storeDraft.status} onChange={(event) => setStoreDraft({ ...storeDraft, status: event.target.value as 'ACTIVE' | 'INACTIVE' })}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></label></div><div style={{ display: 'flex', gap: 8 }}><button className="button" disabled={saving}><Save size={15} />{storeDraft.id ? 'Save store' : 'Create store'}</button>{storeDraft.id && <button type="button" className="button secondary" onClick={resetStore}>Cancel</button>}</div></form></section>
        <section className="panel"><h2 className="panel-title">Stores ({stores.length})</h2><div className="table-wrap" style={{ marginTop: 10 }}><table><thead><tr><th>Name</th><th>Code</th><th>Type</th><th>Assigned users</th><th>Stock balances</th><th>Status</th><th>Actions</th></tr></thead><tbody>{stores.map((store) => <tr key={store.id}><td>{store.name}</td><td>{store.code}</td><td>{store.type}</td><td>{store.userCount}</td><td>{store.nonzeroBalances ?? 0}</td><td>{store.status}</td><td><button className="button secondary" onClick={() => editStore(store)}>Edit</button></td></tr>)}</tbody></table></div></section>
      </div>}
    </>}
  </div>;
}
