"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Search, UserPlus, X } from "lucide-react";
import { ApiClientError, apiRequest } from "@/frontend/lib/api-client/client";

interface UserRow {
  id: string; name: string; username: string | null; email: string | null; phone: string | null;
  role: { id: string; name: string }; assignedStores: Array<{ id: string; name: string; isPrimary: boolean }>;
  status: "active" | "inactive"; lastLoginAt: string | null; version: number;
}
interface RoleOption { id: string; name: string }
interface StoreOption { id: string; name: string; status?: string }

export default function UsersPage() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [stores, setStores] = useState<StoreOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [opening, setOpening] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadUsers(searchTerm = search) {
    setLoading(true); setError("");
    try {
      const query = new URLSearchParams({ page: "1", perPage: "100", sort: "name", direction: "asc" });
      if (searchTerm.trim()) query.set("search", searchTerm.trim());
      const { data } = await apiRequest<UserRow[]>(`/api/v1/admin/users?${query.toString()}`, { cache: "no-store" });
      setUsers(data);
    } catch (cause) { setError(messageFor(cause, "Users could not be loaded.")); }
    finally { setLoading(false); }
  }

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ page: "1", perPage: "100", sort: "name", direction: "asc" });
    apiRequest<UserRow[]>(`/api/v1/admin/users?${query}`, { cache: "no-store" })
      .then(({ data }) => { if (active) setUsers(data); })
      .catch((cause: unknown) => { if (active) setError(messageFor(cause, "Users could not be loaded.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function openCreate() {
    setOpening(true); setError(""); setNotice("");
    try {
      const [roleResult, storeResult] = await Promise.all([
        apiRequest<RoleOption[]>("/api/v1/admin/roles?perPage=100", { cache: "no-store" }),
        apiRequest<StoreOption[]>("/api/v1/stores", { cache: "no-store" }),
      ]);
      setRoles(roleResult.data);
      setStores(storeResult.data.filter((store) => store.status === undefined || store.status === "active"));
    } catch (cause) { setError(messageFor(cause, "User setup options could not be loaded.")); setOpening(false); }
  }

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const assignedStoreIds = form.getAll("assignedStoreIds").map(String);
    const primaryStoreId = String(form.get("primaryStoreId") ?? "");
    if (!assignedStoreIds.includes(primaryStoreId)) { setError("Choose a primary store from the assigned store list."); return; }
    setSaving(true); setError("");
    try {
      await apiRequest<{ user: UserRow }>("/api/v1/admin/users", {
        method: "POST", idempotencyKey: newIdempotencyKey(),
        body: {
          name: String(form.get("name") ?? "").trim(), emailOrUsername: String(form.get("emailOrUsername") ?? "").trim(),
          phone: String(form.get("phone") ?? "").trim() || undefined,
          roleId: String(form.get("roleId") ?? ""), assignedStoreIds,
          primaryStoreId: String(form.get("primaryStoreId") ?? ""),
          status: String(form.get("status") ?? "active"), temporaryPassword: String(form.get("temporaryPassword") ?? ""),
        },
      });
      setOpening(false); setNotice("User created. Share the temporary password through a secure channel."); await loadUsers("");
    } catch (cause) { setError(messageFor(cause, "The user could not be created.")); }
    finally { setSaving(false); }
  }

  return <div className="mx-auto max-w-6xl">
    <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[.18em] text-emerald-800">Administration</p><h1 className="mt-2 text-3xl font-semibold tracking-tight text-stone-900">Users</h1><p className="mt-2 text-sm text-stone-600">Manage team access, roles and store assignments.</p></div><button onClick={() => void openCreate()} className={primaryButton}><UserPlus size={16} />Add user</button></div>
    {error && <div role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}{notice && <div role="status" className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}
    <form onSubmit={(event) => { event.preventDefault(); void loadUsers(search); }} className="mt-6 flex max-w-lg gap-2"><label className="relative flex-1"><span className="sr-only">Search users</span><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, email or username" className={inputClass + " pl-9"} /></label><button className={secondaryButton}>Search</button></form>
    <section className="mt-5 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm"><div className="flex items-center justify-between border-b border-stone-100 px-5 py-4"><div><h2 className="font-semibold text-stone-900">Team accounts</h2><p className="mt-0.5 text-xs text-stone-500">{users.length} {users.length === 1 ? "user" : "users"} shown</p></div></div>
      {loading ? <div className="p-8 text-sm text-stone-500">Loading users…</div> : users.length === 0 ? <div className="p-10 text-center"><UserPlus className="mx-auto text-stone-300" size={28} /><h3 className="mt-3 font-semibold text-stone-800">No matching users</h3><p className="mt-1 text-sm text-stone-500">Try another search or add a team account.</p></div> : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-stone-50 text-xs uppercase tracking-wide text-stone-500"><tr><th className="px-5 py-3 font-medium">User</th><th className="px-5 py-3 font-medium">Role</th><th className="px-5 py-3 font-medium">Stores</th><th className="px-5 py-3 font-medium">Last activity</th><th className="px-5 py-3 font-medium">Status</th><th className="px-5 py-3 text-right font-medium">Account</th></tr></thead><tbody className="divide-y divide-stone-100">{users.map((user) => <tr key={user.id} className="hover:bg-stone-50/70"><td className="px-5 py-4"><Link href={`/admin/users/${user.id}`} className="font-medium text-stone-900 hover:text-emerald-800">{user.name}</Link><p className="mt-0.5 text-xs text-stone-500">{user.email ?? user.username ?? user.phone ?? "No contact"}</p></td><td className="px-5 py-4 text-stone-600">{user.role.name}</td><td className="max-w-[230px] px-5 py-4"><p className="truncate text-stone-600">{user.assignedStores.map((store) => store.name).join(", ") || "—"}</p></td><td className="px-5 py-4 text-xs text-stone-500">{user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString("en-BD", { timeZone: "Asia/Dhaka" }) : "Never"}</td><td className="px-5 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${user.status === "active" ? "bg-emerald-50 text-emerald-800" : "bg-stone-100 text-stone-600"}`}>{user.status}</span></td><td className="px-5 py-4 text-right"><Link href={`/admin/users/${user.id}`} className="rounded-md border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-white">Manage</Link></td></tr>)}</tbody></table></div>}
    </section>
    {opening && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 p-0 sm:items-center sm:p-5" onClick={() => setOpening(false)}><section role="dialog" aria-modal="true" aria-labelledby="new-user-title" onClick={(event) => event.stopPropagation()} className="max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl sm:p-7"><div className="flex justify-between"><div><p className="text-xs font-semibold uppercase tracking-[.15em] text-emerald-800">Team access</p><h2 id="new-user-title" className="mt-1 text-xl font-semibold">Add user</h2></div><button type="button" aria-label="Close" onClick={() => setOpening(false)} className="rounded-md p-2 hover:bg-stone-100"><X size={18} /></button></div>
      {roles.length === 0 || stores.length === 0 ? <p className="mt-5 rounded-lg bg-amber-50 p-4 text-sm text-amber-900">Create at least one role and one active store before adding a user.</p> : <form onSubmit={createUser} className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field label="Name" name="name" required /><Field label="Email or username" name="emailOrUsername" required />
        <Field label="Phone" name="phone" /><label className="block text-sm font-medium text-stone-700">Role<select name="roleId" required className={inputClass + " mt-2"}><option value="">Choose a role</option>{roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</select></label>
        <label className="block text-sm font-medium text-stone-700 sm:col-span-2">Assigned stores<select name="assignedStoreIds" multiple required defaultValue={stores.slice(0, 1).map((store) => store.id)} className={inputClass + " mt-2 min-h-24"}>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select><span className="mt-1 block text-xs font-normal text-stone-500">Use Ctrl or Command to select more than one location.</span></label>
        <label className="block text-sm font-medium text-stone-700">Primary store<select name="primaryStoreId" required className={inputClass + " mt-2"}><option value="">Choose a primary store</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
        <label className="block text-sm font-medium text-stone-700">Status<select name="status" className={inputClass + " mt-2"}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
        <label className="block text-sm font-medium text-stone-700 sm:col-span-2">Temporary password<input name="temporaryPassword" type="password" minLength={12} maxLength={1024} required autoComplete="new-password" className={inputClass + " mt-2"} /><span className="mt-1 block text-xs font-normal text-stone-500">At least 12 characters. The user must change it at first sign-in.</span></label>
        <div className="flex justify-end gap-2 border-t border-stone-100 pt-4 sm:col-span-2"><button type="button" onClick={() => setOpening(false)} className={secondaryButton}>Cancel</button><button disabled={saving} className={primaryButton}><Plus size={15} />{saving ? "Creating…" : "Create user"}</button></div>
      </form>}
    </section></div>}
  </div>;
}

function Field({ label, name, required }: { label: string; name: string; required?: boolean }) { return <label className="block text-sm font-medium text-stone-700">{label}{required && <span className="ml-1 text-red-600">*</span>}<input name={name} required={required} maxLength={name === "name" ? 160 : 190} className={inputClass + " mt-2"} /></label>; }
const inputClass = "w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-normal text-stone-800 outline-none focus:border-emerald-800 focus:ring-2 focus:ring-emerald-800/10";
const primaryButton = "inline-flex items-center justify-center gap-2 rounded-lg bg-[#214b3c] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#173a2e] disabled:opacity-55";
const secondaryButton = "inline-flex items-center justify-center rounded-lg border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50";
function newIdempotencyKey(): string { return globalThis.crypto.randomUUID(); }
function messageFor(cause: unknown, fallback: string): string { return cause instanceof ApiClientError ? cause.message : fallback; }
