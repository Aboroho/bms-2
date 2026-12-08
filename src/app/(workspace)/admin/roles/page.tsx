"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { Copy, Plus, Shield, Trash2, X } from "lucide-react";
import { ApiClientError, apiRequest } from "@/frontend/lib/api-client/client";

interface RoleRow { id: string; name: string; description: string | null; isSystem: boolean; userCount: number; version: number }
interface Permission { code: string; module: string; description: string }

export default function RolesPage() {
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<"create" | "duplicate" | null>(null);
  const [duplicateSource, setDuplicateSource] = useState<RoleRow | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadRoles() {
    setLoading(true); setError("");
    try {
      const query = new URLSearchParams({ page: "1", perPage: "100", sort: "name", direction: "asc" });
      const [rolesResult, permissionResult] = await Promise.all([
        apiRequest<RoleRow[]>(`/api/v1/admin/roles?${query}`, { cache: "no-store" }),
        apiRequest<Permission[]>("/api/v1/admin/permissions", { cache: "no-store" }),
      ]);
      setRoles(rolesResult.data); setPermissions(permissionResult.data);
    } catch (cause) { setError(messageFor(cause, "Roles could not be loaded.")); }
    finally { setLoading(false); }
  }
  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ page: "1", perPage: "100", sort: "name", direction: "asc" });
    Promise.all([
      apiRequest<RoleRow[]>(`/api/v1/admin/roles?${query}`, { cache: "no-store" }),
      apiRequest<Permission[]>("/api/v1/admin/permissions", { cache: "no-store" }),
    ]).then(([rolesResult, permissionResult]) => {
      if (!active) return;
      setRoles(rolesResult.data); setPermissions(permissionResult.data);
    }).catch((cause: unknown) => { if (active) setError(messageFor(cause, "Roles could not be loaded.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  function openCreate() { setName(""); setDescription(""); setSelectedPermissions([]); setDuplicateSource(null); setModal("create"); setError(""); }
  function openDuplicate(role: RoleRow) { setName(`${role.name} copy`); setDuplicateSource(role); setModal("duplicate"); setError(""); }

  async function saveRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    try {
      if (modal === "duplicate" && duplicateSource) {
        await apiRequest<{ role: RoleRow }>(`/api/v1/admin/roles/${duplicateSource.id}/duplicate`, {
          method: "POST", idempotencyKey: newIdempotencyKey(), body: { name: name.trim() },
        });
        setNotice("Role duplicated with its permissions.");
      } else {
        await apiRequest<{ role: RoleRow }>("/api/v1/admin/roles", {
          method: "POST", idempotencyKey: newIdempotencyKey(),
          body: { name: name.trim(), description: description.trim() || undefined, permissionCodes: selectedPermissions },
        });
        setNotice("Role created.");
      }
      setModal(null); await loadRoles();
    } catch (cause) { setError(messageFor(cause, "Role could not be saved.")); }
    finally { setSaving(false); }
  }

  async function deleteRole(role: RoleRow) {
    if (role.isSystem || !window.confirm(`Delete ${role.name}? Roles with assigned users cannot be deleted.`)) return;
    setSaving(true); setError(""); setNotice("");
    try {
      await apiRequest(`/api/v1/admin/roles/${role.id}`, { method: "DELETE", idempotencyKey: newIdempotencyKey() });
      setNotice(`${role.name} deleted.`); await loadRoles();
    } catch (cause) { setError(messageFor(cause, "Role could not be deleted.")); }
    finally { setSaving(false); }
  }

  const grouped = permissions.reduce<Record<string, Permission[]>>((groups, item) => { (groups[item.module] ??= []).push(item); return groups; }, {});
  return <div className="mx-auto max-w-6xl">
    <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[.18em] text-emerald-800">Administration</p><h1 className="mt-2 text-3xl font-semibold tracking-tight text-stone-900">Roles &amp; access</h1><p className="mt-2 text-sm text-stone-600">Control which parts of the workspace each team role can use.</p></div><button onClick={openCreate} className={primaryButton}><Plus size={16} />Add role</button></div>
    {error && <div role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}{notice && <div role="status" className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}
    <section className="mt-6 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm"><div className="border-b border-stone-100 px-5 py-4"><h2 className="font-semibold">Available roles</h2><p className="mt-0.5 text-xs text-stone-500">Permission updates apply on the user&apos;s next request.</p></div>{loading ? <div className="p-8 text-sm text-stone-500">Loading roles…</div> : roles.length === 0 ? <div className="p-10 text-center"><Shield className="mx-auto text-stone-300" size={28} /><h3 className="mt-3 font-semibold">No roles found</h3><p className="mt-1 text-sm text-stone-500">Create a custom role to define team access.</p></div> : <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm"><thead className="bg-stone-50 text-xs uppercase tracking-wide text-stone-500"><tr><th className="px-5 py-3 font-medium">Role</th><th className="px-5 py-3 font-medium">Type</th><th className="px-5 py-3 font-medium">Users</th><th className="px-5 py-3 font-medium">Description</th><th className="px-5 py-3 text-right font-medium">Actions</th></tr></thead><tbody className="divide-y divide-stone-100">{roles.map((role) => <tr key={role.id} className="hover:bg-stone-50/70"><td className="px-5 py-4"><Link href={`/admin/roles/${role.id}`} className="font-medium text-stone-900 hover:text-emerald-800">{role.name}</Link></td><td className="px-5 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${role.isSystem ? "bg-violet-50 text-violet-800" : "bg-stone-100 text-stone-700"}`}>{role.isSystem ? "System" : "Custom"}</span></td><td className="px-5 py-4 text-stone-600">{role.userCount}</td><td className="max-w-[280px] truncate px-5 py-4 text-stone-500">{role.description || "—"}</td><td className="px-5 py-4"><div className="flex justify-end gap-2"><Link href={`/admin/roles/${role.id}`} className="rounded-md border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-white">Edit</Link><button disabled={saving} onClick={() => openDuplicate(role)} className="inline-flex items-center gap-1 rounded-md border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-white"><Copy size={13} />Duplicate</button><button disabled={saving || role.isSystem} onClick={() => void deleteRole(role)} aria-label={`Delete ${role.name}`} className="rounded-md border border-stone-200 p-1.5 text-stone-500 hover:border-red-200 hover:text-red-700 disabled:opacity-35"><Trash2 size={14} /></button></div></td></tr>)}</tbody></table></div>}</section>
    {modal && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 p-0 sm:items-center sm:p-5" onClick={() => setModal(null)}><section role="dialog" aria-modal="true" aria-labelledby="role-modal-title" onClick={(event) => event.stopPropagation()} className="max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl sm:p-7"><div className="flex items-start justify-between"><div><p className="text-xs font-semibold uppercase tracking-[.16em] text-emerald-800">Access control</p><h2 id="role-modal-title" className="mt-1 text-xl font-semibold">{modal === "duplicate" ? `Duplicate ${duplicateSource?.name}` : "Create a role"}</h2></div><button aria-label="Close" onClick={() => setModal(null)} className="rounded-md p-2 hover:bg-stone-100"><X size={18} /></button></div>
      <form onSubmit={saveRole} className="mt-5 space-y-4"><label className="block text-sm font-medium text-stone-700">Role name<input required minLength={1} maxLength={100} value={name} onChange={(event) => setName(event.target.value)} className={inputClass + " mt-2"} /></label>{modal === "create" && <><label className="block text-sm font-medium text-stone-700">Description<input maxLength={255} value={description} onChange={(event) => setDescription(event.target.value)} className={inputClass + " mt-2"} /></label><div><p className="text-sm font-medium text-stone-700">Permissions</p><div className="mt-2 max-h-72 space-y-4 overflow-y-auto rounded-lg border border-stone-200 p-4">{Object.entries(grouped).map(([module, entries]) => <fieldset key={module}><legend className="text-xs font-semibold uppercase tracking-wide text-stone-500">{module}</legend><div className="mt-2 grid gap-2 sm:grid-cols-2">{entries.map((permission) => <label key={permission.code} className="flex items-start gap-2 text-xs text-stone-700"><input type="checkbox" checked={selectedPermissions.includes(permission.code)} onChange={(event) => setSelectedPermissions((current) => event.target.checked ? [...current, permission.code] : current.filter((code) => code !== permission.code))} className="mt-0.5 accent-[#214b3c]" /><span>{permission.code}</span></label>)}</div></fieldset>)}</div></div></>}
        <div className="flex justify-end gap-2 border-t border-stone-100 pt-4"><button type="button" onClick={() => setModal(null)} className={secondaryButton}>Cancel</button><button disabled={saving || !name.trim()} className={primaryButton}>{saving ? "Saving…" : modal === "duplicate" ? "Duplicate role" : "Create role"}</button></div>
      </form>
    </section></div>}
  </div>;
}
const inputClass = "w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-normal text-stone-800 outline-none focus:border-emerald-800 focus:ring-2 focus:ring-emerald-800/10";
const primaryButton = "inline-flex items-center justify-center gap-2 rounded-lg bg-[#214b3c] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#173a2e] disabled:opacity-55";
const secondaryButton = "inline-flex items-center justify-center rounded-lg border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50";
function newIdempotencyKey(): string { return globalThis.crypto.randomUUID(); }
function messageFor(cause: unknown, fallback: string): string { return cause instanceof ApiClientError ? cause.message : fallback; }
