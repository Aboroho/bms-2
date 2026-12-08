"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Save } from "lucide-react";
import { ApiClientError, apiRequest } from "@/frontend/lib/api-client/client";

interface RoleDetail { id: string; name: string; description: string | null; isSystem: boolean; userCount: number; permissionCodes: string[]; version: number }
interface Permission { code: string; module: string; description: string }

export default function RoleDetailPage() {
  const { roleId } = useParams<{ roleId: string }>();
  const [role, setRole] = useState<RoleDetail | null>(null);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest<{ role: RoleDetail }>(`/api/v1/admin/roles/${roleId}`, { cache: "no-store" }),
      apiRequest<Permission[]>("/api/v1/admin/permissions", { cache: "no-store" }),
    ]).then(([roleResult, permissionResult]) => {
      if (!active) return;
      setRole(roleResult.data.role); setPermissions(permissionResult.data); setSelected(roleResult.data.role.permissionCodes);
      setName(roleResult.data.role.name); setDescription(roleResult.data.role.description ?? "");
    }).catch((cause: unknown) => { if (active) setError(messageFor(cause, "Role details could not be loaded.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [roleId]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!role) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const { data } = await apiRequest<{ role: RoleDetail }>(`/api/v1/admin/roles/${role.id}`, {
        method: "PATCH", idempotencyKey: newIdempotencyKey(),
        body: { version: role.version, name: name.trim(), description: description.trim(), permissionCodes: selected },
      });
      setRole(data.role); setSelected(data.role.permissionCodes); setNotice("Role permissions saved.");
    } catch (cause) { setError(messageFor(cause, "Role could not be saved.")); }
    finally { setSaving(false); }
  }

  const grouped = permissions.reduce<Record<string, Permission[]>>((groups, item) => { (groups[item.module] ??= []).push(item); return groups; }, {});
  const fixed = role?.isSystem ?? false;
  return <div className="mx-auto max-w-6xl">
    <Link href="/admin/roles" className="inline-flex items-center gap-2 text-sm font-medium text-stone-600 hover:text-stone-900"><ArrowLeft size={16} />Back to roles</Link>
    {error && <div role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}{notice && <div role="status" className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}
    {loading ? <div className="mt-6 rounded-xl border border-stone-200 bg-white p-8 text-sm text-stone-500">Loading role…</div> : role && <>
      <div className="mt-5 flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[.18em] text-emerald-800">{fixed ? "System role" : "Custom role"}</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">{role.name}</h1><p className="mt-1 text-sm text-stone-500">Assigned to {role.userCount} {role.userCount === 1 ? "user" : "users"} · Version {role.version}</p></div>{fixed && <span className="rounded-full bg-violet-50 px-3 py-1.5 text-xs font-medium text-violet-800">Fixed Administrator role</span>}</div>
      {fixed && <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">The system Administrator role and its permissions are fixed and cannot be changed.</div>}
      <form onSubmit={save} className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-8"><div className="grid gap-5 md:grid-cols-2"><label className="block text-sm font-medium text-stone-700">Role name<input value={name} onChange={(event) => setName(event.target.value)} disabled={fixed} required maxLength={100} className={inputClass + " mt-2"} /></label><label className="block text-sm font-medium text-stone-700">Description<input value={description} onChange={(event) => setDescription(event.target.value)} disabled={fixed} maxLength={255} className={inputClass + " mt-2"} /></label></div>
        <div className="mt-7"><div className="flex items-end justify-between gap-3"><div><h2 className="font-semibold">Permission matrix</h2><p className="mt-1 text-xs text-stone-500">Changes are applied when users make their next request.</p></div><button type="button" disabled={fixed} onClick={() => setSelected(selected.length === permissions.length ? [] : permissions.map(({ code }) => code))} className="text-xs font-medium text-emerald-800 hover:underline disabled:opacity-40">{selected.length === permissions.length ? "Clear all" : "Select all"}</button></div>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">{Object.entries(grouped).map(([module, entries]) => <fieldset key={module} className="rounded-xl border border-stone-200 p-4"><legend className="px-1 text-sm font-semibold text-stone-800">{module}</legend><div className="mt-1 space-y-2">{entries.map((permission) => <label key={permission.code} className="flex items-start gap-2.5 rounded-md py-1 text-sm text-stone-700"><input type="checkbox" disabled={fixed} checked={selected.includes(permission.code)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, permission.code] : current.filter((code) => code !== permission.code))} className="mt-0.5 accent-[#214b3c]" /><span className="min-w-0"><span className="block text-xs font-medium">{permission.code}</span><span className="mt-0.5 block text-xs text-stone-500">{permission.description}</span></span></label>)}</div></fieldset>)}</div>
        </div>
        {!fixed && <div className="mt-7 flex justify-end border-t border-stone-100 pt-5"><button disabled={saving} className={primaryButton}><Save size={16} />{saving ? "Saving…" : "Save role"}</button></div>}
      </form>
    </>}
  </div>;
}
const inputClass = "w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-normal text-stone-800 outline-none focus:border-emerald-800 focus:ring-2 focus:ring-emerald-800/10 disabled:bg-stone-50 disabled:text-stone-500";
const primaryButton = "inline-flex items-center justify-center gap-2 rounded-lg bg-[#214b3c] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#173a2e] disabled:opacity-55";
function newIdempotencyKey(): string { return globalThis.crypto.randomUUID(); }
function messageFor(cause: unknown, fallback: string): string { return cause instanceof ApiClientError ? cause.message : fallback; }
