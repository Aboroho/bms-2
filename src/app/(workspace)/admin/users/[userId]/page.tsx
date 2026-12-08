"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, KeyRound, LogOut, Save, ShieldCheck } from "lucide-react";
import { ApiClientError, apiRequest } from "@/frontend/lib/api-client/client";

interface UserDetail {
  id: string; name: string; username: string | null; email: string | null; phone: string | null;
  role: { id: string; name: string }; assignedStores: Array<{ id: string; name: string; isPrimary: boolean }>;
  primaryStoreId: string | null; employeeId: string | null; status: "active" | "inactive";
  mustChangePassword: boolean; lastLoginAt: string | null; version: number;
}
interface Option { id: string; name: string; status?: string }

export default function UserDetailPage() {
  const params = useParams<{ userId: string }>();
  const userId = params.userId;
  const [user, setUser] = useState<UserDetail | null>(null);
  const [roles, setRoles] = useState<Option[]>([]);
  const [stores, setStores] = useState<Option[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [resetOpen, setResetOpen] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest<{ user: UserDetail }>(`/api/v1/admin/users/${userId}`, { cache: "no-store" }),
      apiRequest<Option[]>("/api/v1/admin/roles?perPage=100", { cache: "no-store" }),
      apiRequest<Option[]>("/api/v1/stores", { cache: "no-store" }),
    ]).then(([userResult, roleResult, storeResult]) => {
      if (!active) return;
      setUser(userResult.data.user); setRoles(roleResult.data); setStores(storeResult.data);
    }).catch((cause: unknown) => { if (active) setError(messageFor(cause, "User details could not be loaded.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!user) return;
    const form = new FormData(event.currentTarget);
    const assignedStoreIds = form.getAll("assignedStoreIds").map(String);
    const primaryStoreId = String(form.get("primaryStoreId") ?? "");
    if (!assignedStoreIds.includes(primaryStoreId)) { setError("Choose a primary store from the assigned store list."); return; }
    const identifier = String(form.get("emailOrUsername") ?? "").trim();
    setSaving(true); setError(""); setNotice("");
    try {
      const { data } = await apiRequest<{ user: UserDetail }>(`/api/v1/admin/users/${user.id}`, {
        method: "PATCH", idempotencyKey: newIdempotencyKey(),
        body: {
          version: user.version, name: String(form.get("name") ?? "").trim(), emailOrUsername: identifier,
          phone: String(form.get("phone") ?? "").trim() || undefined,
          roleId: String(form.get("roleId") ?? ""), assignedStoreIds, primaryStoreId,
          status: String(form.get("status")),
        },
      });
      setUser({ ...user, ...data.user }); setNotice("User account updated.");
    } catch (cause) { setError(messageFor(cause, "User changes could not be saved.")); }
    finally { setSaving(false); }
  }

  async function signOutEverywhere() {
    if (!user || !window.confirm(`Sign out ${user.name} from every device?`)) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const { data } = await apiRequest<{ userId: string; revokedSessions: number }>(`/api/v1/admin/users/${user.id}/sign-out-everywhere`, { method: "POST", idempotencyKey: newIdempotencyKey() });
      setNotice(`Signed out from ${data.revokedSessions} active session${data.revokedSessions === 1 ? "" : "s"}.`);
    } catch (cause) { setError(messageFor(cause, "Sessions could not be revoked.")); }
    finally { setSaving(false); }
  }

  async function resetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!user) return;
    const form = new FormData(event.currentTarget);
    const temporaryPassword = String(form.get("temporaryPassword") ?? "");
    setSaving(true); setError(""); setNotice("");
    try {
      const { data } = await apiRequest<{ user: { mustChangePassword: boolean; version: number } }>(`/api/v1/admin/users/${user.id}/reset-password`, {
        method: "POST", idempotencyKey: newIdempotencyKey(), body: { version: user.version, temporaryPassword },
      });
      setUser({ ...user, ...data.user }); setResetOpen(false); setNotice("Password reset. Share the temporary password through a secure channel.");
    } catch (cause) { setError(messageFor(cause, "Password reset failed.")); }
    finally { setSaving(false); }
  }

  return <div className="mx-auto max-w-5xl">
    <Link href="/admin/users" className="inline-flex items-center gap-2 text-sm font-medium text-stone-600 hover:text-stone-900"><ArrowLeft size={16} />Back to users</Link>
    {error && <div role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}{notice && <div role="status" className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}
    {loading ? <div className="mt-6 rounded-xl border border-stone-200 bg-white p-8 text-sm text-stone-500">Loading account…</div> : user && <>
      <div className="mt-5 flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[.18em] text-emerald-800">User account</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">{user.name}</h1><p className="mt-1 text-sm text-stone-500">{user.email ?? user.username ?? "No email or username"} · {user.role.name}</p></div><div className="flex gap-2"><button disabled={saving} onClick={() => setResetOpen(true)} className={secondaryButton}><KeyRound size={15} />Reset password</button><button disabled={saving} onClick={() => void signOutEverywhere()} className={secondaryButton}><LogOut size={15} />Sign out everywhere</button></div></div>
      {user.mustChangePassword && <div className="mt-5 flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><ShieldCheck size={17} className="shrink-0" />This account must change its temporary password at next sign-in.</div>}
      <form onSubmit={save} className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-8"><div className="mb-6 border-b border-stone-100 pb-5"><h2 className="font-semibold">Profile and access</h2><p className="mt-1 text-sm text-stone-500">Changes take effect on the user&apos;s next request. Version {user.version}.</p></div><div className="grid gap-5 md:grid-cols-2">
        <Field label="Name" name="name" required defaultValue={user.name} /><Field label="Email or username" name="emailOrUsername" required defaultValue={user.email ?? user.username ?? ""} /><Field label="Phone" name="phone" defaultValue={user.phone ?? ""} />
        <label className="block text-sm font-medium text-stone-700">Role<select name="roleId" defaultValue={user.role.id} className={inputClass + " mt-2"}>{roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</select></label>
        <label className="block text-sm font-medium text-stone-700 md:col-span-2">Assigned stores<select name="assignedStoreIds" multiple required defaultValue={user.assignedStores.map((store) => store.id)} className={inputClass + " mt-2 min-h-28"}>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}{store.status === "inactive" ? " · inactive" : ""}</option>)}</select><span className="mt-1 block text-xs font-normal text-stone-500">Use Ctrl or Command to select multiple stores.</span></label>
        <label className="block text-sm font-medium text-stone-700">Primary store<select name="primaryStoreId" defaultValue={user.primaryStoreId ?? ""} className={inputClass + " mt-2"}><option value="">Choose primary store</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
        <label className="block text-sm font-medium text-stone-700">Status<select name="status" defaultValue={user.status} className={inputClass + " mt-2"}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-5 md:col-span-2"><span className="text-xs text-stone-500">Last sign-in: {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString("en-BD", { timeZone: "Asia/Dhaka" }) : "Never"}</span><button disabled={saving} className={primaryButton}><Save size={16} />{saving ? "Saving…" : "Save changes"}</button></div>
      </div></form>
    </>}
    {resetOpen && user && <div className="fixed inset-0 z-50 grid place-items-center bg-black/35 p-5"><section role="dialog" aria-modal="true" aria-labelledby="reset-title" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"><h2 id="reset-title" className="text-lg font-semibold">Reset password for {user.name}</h2><p className="mt-2 text-sm text-stone-600">Set a temporary password. Existing sessions will be revoked.</p><form onSubmit={resetPassword} className="mt-5 space-y-4"><label className="block text-sm font-medium text-stone-700">Temporary password<input name="temporaryPassword" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required className={inputClass + " mt-2"} /><span className="mt-1 block text-xs font-normal text-stone-500">At least 12 characters. It will not be shown again after saving.</span></label><div className="flex justify-end gap-2"><button type="button" onClick={() => setResetOpen(false)} className={secondaryButton}>Cancel</button><button disabled={saving} className={primaryButton}>{saving ? "Resetting…" : "Reset password"}</button></div></form></section></div>}
  </div>;
}

function Field({ label, name, required, defaultValue = "" }: { label: string; name: string; required?: boolean; defaultValue?: string }) { return <label className="block text-sm font-medium text-stone-700">{label}{required && <span className="ml-1 text-red-600">*</span>}<input name={name} required={required} defaultValue={defaultValue} className={inputClass + " mt-2"} /></label>; }
const inputClass = "w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-normal text-stone-800 outline-none focus:border-emerald-800 focus:ring-2 focus:ring-emerald-800/10";
const primaryButton = "inline-flex items-center justify-center gap-2 rounded-lg bg-[#214b3c] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#173a2e] disabled:opacity-55";
const secondaryButton = "inline-flex items-center justify-center gap-2 rounded-lg border border-stone-300 px-3.5 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-55";
function newIdempotencyKey(): string { return globalThis.crypto.randomUUID(); }
function messageFor(cause: unknown, fallback: string): string { return cause instanceof ApiClientError ? cause.message : fallback; }
