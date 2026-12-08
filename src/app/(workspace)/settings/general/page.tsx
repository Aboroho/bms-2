"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Building2, Check, CircleAlert, Globe2, LoaderCircle, MapPin, Pencil, Plus, Save, Store as StoreIcon, X } from "lucide-react";
import { ApiClientError, apiRequest } from "@/frontend/lib/api-client/client";

type SettingsTab = "business" | "stores" | "localisation";
interface BusinessSettings {
  businessName: string;
  legalName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  logoMediaId: string | null;
  currencyCode: string;
  timezone: string;
  dateFormat: string;
  version: number;
}
interface StoreRecord {
  id: string;
  name: string;
  code: string;
  type: "store" | "warehouse";
  address: string | null;
  phone: string | null;
  status: "active" | "inactive";
  version: number;
}
interface LocalisationSettings {
  dateFormat: string;
  numberFormat: string;
  currencyCode: string;
  timezone: string;
  version: number;
  availableDateFormats: string[];
  availableNumberFormats: string[];
}

const tabs: Array<{ id: SettingsTab; label: string; icon: typeof Building2 }> = [
  { id: "business", label: "Business", icon: Building2 },
  { id: "stores", label: "Stores", icon: StoreIcon },
  { id: "localisation", label: "Localisation", icon: Globe2 },
];

export default function GeneralSettingsPage() {
  const [tab, setTab] = useState<SettingsTab>("business");
  const [business, setBusiness] = useState<BusinessSettings | null>(null);
  const [localisation, setLocalisation] = useState<LocalisationSettings | null>(null);
  const [stores, setStores] = useState<StoreRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showStoreForm, setShowStoreForm] = useState(false);
  const [editingStore, setEditingStore] = useState<StoreRecord | null>(null);

  const loadSettings = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      const [businessResult, localisationResult, storeResult] = await Promise.all([
        apiRequest<{ business: BusinessSettings }>("/api/v1/settings/business", { cache: "no-store" }),
        apiRequest<{ localisation: LocalisationSettings }>("/api/v1/settings/localisation", { cache: "no-store" }),
        apiRequest<StoreRecord[]>("/api/v1/stores", { cache: "no-store" }),
      ]);
      setBusiness(businessResult.data.business);
      setLocalisation(localisationResult.data.localisation);
      setStores(storeResult.data);
    } catch (cause) {
      setError(messageFor(cause, "Settings could not be loaded. Try again."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest<{ business: BusinessSettings }>("/api/v1/settings/business", { cache: "no-store" }),
      apiRequest<{ localisation: LocalisationSettings }>("/api/v1/settings/localisation", { cache: "no-store" }),
      apiRequest<StoreRecord[]>("/api/v1/stores", { cache: "no-store" }),
    ]).then(([businessResult, localisationResult, storeResult]) => {
      if (!active) return;
      setBusiness(businessResult.data.business);
      setLocalisation(localisationResult.data.localisation);
      setStores(storeResult.data);
    }).catch((cause: unknown) => {
      if (active) setError(messageFor(cause, "Settings could not be loaded. Try again."));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  async function saveBusiness(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!business) return;
    const form = new FormData(event.currentTarget);
    setSaving(true); setError(""); setNotice("");
    try {
      const { data } = await apiRequest<{ business: BusinessSettings }>("/api/v1/settings/business", {
        method: "PATCH", idempotencyKey: newIdempotencyKey(),
        body: {
          version: business.version,
          businessName: String(form.get("businessName") ?? "").trim(),
          legalName: nullableValue(form.get("legalName")),
          phone: nullableValue(form.get("phone")),
          email: nullableValue(form.get("email")),
          address: nullableValue(form.get("address")),
          logoMediaId: business.logoMediaId,
        },
      });
      setBusiness(data.business); setNotice("Business details saved.");
    } catch (cause) { setError(messageFor(cause, "Business details could not be saved.")); }
    finally { setSaving(false); }
  }

  async function saveLocalisation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!localisation) return;
    const form = new FormData(event.currentTarget);
    setSaving(true); setError(""); setNotice("");
    try {
      const { data } = await apiRequest<{ localisation: LocalisationSettings }>("/api/v1/settings/localisation", {
        method: "PATCH", idempotencyKey: newIdempotencyKey(),
        body: {
          version: localisation.version,
          dateFormat: String(form.get("dateFormat")),
          numberFormat: String(form.get("numberFormat")),
        },
      });
      setLocalisation({ ...localisation, ...data.localisation }); setNotice("Localisation preferences saved.");
    } catch (cause) { setError(messageFor(cause, "Localisation preferences could not be saved.")); }
    finally { setSaving(false); }
  }

  async function createStore(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true); setError(""); setNotice("");
    try {
      await apiRequest<{ store: StoreRecord }>("/api/v1/stores", {
        method: "POST", idempotencyKey: newIdempotencyKey(),
        body: {
          name: String(form.get("name") ?? "").trim(), code: String(form.get("code") ?? "").trim(),
          type: String(form.get("type")), address: nullableValue(form.get("address")),
          phone: nullableValue(form.get("phone")), status: "active",
        },
      });
      setShowStoreForm(false); setNotice("Store added."); await loadSettings();
    } catch (cause) { setError(messageFor(cause, "The store could not be created.")); }
    finally { setSaving(false); }
  }

  async function saveStore(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingStore) return;
    const form = new FormData(event.currentTarget);
    setSaving(true); setError(""); setNotice("");
    try {
      const { data } = await apiRequest<{ store: StoreRecord }>(`/api/v1/stores/${editingStore.id}`, {
        method: "PATCH", idempotencyKey: newIdempotencyKey(),
        body: {
          version: editingStore.version,
          name: String(form.get("name") ?? "").trim(), code: String(form.get("code") ?? "").trim(),
          type: String(form.get("type")), address: nullableValue(form.get("address")),
          phone: nullableValue(form.get("phone")), status: editingStore.status,
        },
      });
      setStores((current) => current.map((item) => item.id === data.store.id ? data.store : item));
      setEditingStore(null); setNotice("Store details updated.");
    } catch (cause) { setError(messageFor(cause, "Store details could not be saved.")); }
    finally { setSaving(false); }
  }

  async function toggleStoreStatus(store: StoreRecord) {
    const activate = store.status === "inactive";
    if (!activate && !window.confirm(`Deactivate ${store.name}? Staff will no longer see it in their active store list.`)) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const { data } = await apiRequest<{ store: StoreRecord }>(`/api/v1/stores/${store.id}/${activate ? "activate" : "deactivate"}`, {
        method: "POST", idempotencyKey: newIdempotencyKey(), body: { version: store.version },
      });
      setStores((current) => current.map((item) => item.id === store.id ? data.store : item));
      setNotice(activate ? "Store activated." : "Store deactivated.");
    } catch (cause) { setError(messageFor(cause, "The store status could not be changed.")); }
    finally { setSaving(false); }
  }

  return <div className="mx-auto max-w-6xl">
    <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[.18em] text-emerald-800">Administration</p><h1 className="mt-2 text-3xl font-semibold tracking-tight text-stone-900">General settings</h1><p className="mt-2 text-sm text-stone-600">Manage business identity, locations, and regional display preferences.</p></div><span className="rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs text-stone-500">BDT · Asia/Dhaka</span></div>
    <div className="mt-7 border-b border-stone-200"><nav className="-mb-px flex gap-5 overflow-x-auto" aria-label="Settings sections">{tabs.map(({ id, label, icon: Icon }) => <button key={id} onClick={() => { setTab(id); setError(""); setNotice(""); }} className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-1 pb-3 text-sm font-medium ${tab === id ? "border-[#214b3c] text-[#214b3c]" : "border-transparent text-stone-500 hover:text-stone-800"}`}><Icon size={16} />{label}</button>)}</nav></div>
    {error && <div role="alert" className="mt-5 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"><CircleAlert size={17} className="mt-0.5 shrink-0" />{error}</div>}
    {notice && <div role="status" className="mt-5 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"><Check size={17} />{notice}</div>}
    {loading ? <div className="mt-6 flex items-center gap-2 rounded-xl border border-stone-200 bg-white p-8 text-sm text-stone-500"><LoaderCircle size={17} className="animate-spin" />Loading settings…</div> : <>
      {tab === "business" && business && <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-8"><div className="mb-6 border-b border-stone-100 pb-5"><h2 className="text-lg font-semibold text-stone-900">Business identity</h2><p className="mt-1 text-sm text-stone-500">These details may appear on internal documents and receipts.</p></div><form onSubmit={saveBusiness} className="grid gap-x-6 gap-y-5 md:grid-cols-2">
        <Field label="Business name" name="businessName" required defaultValue={business.businessName} />
        <Field label="Legal name" name="legalName" defaultValue={business.legalName ?? ""} />
        <Field label="Contact phone" name="phone" defaultValue={business.phone ?? ""} />
        <Field label="Contact email" name="email" type="email" defaultValue={business.email ?? ""} />
        <label className="block text-sm font-medium text-stone-700 md:col-span-2">Business address<textarea name="address" rows={3} defaultValue={business.address ?? ""} className={inputClass + " mt-2 resize-y"} /></label>
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-stone-100 pt-5 md:col-span-2"><p className="text-xs text-stone-500">Currency and timezone are fixed by business policy.</p><button disabled={saving} className={primaryButton}><Save size={16} />{saving ? "Saving…" : "Save business details"}</button></div>
      </form></section>}
      {tab === "localisation" && localisation && <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-8"><div className="mb-6 border-b border-stone-100 pb-5"><h2 className="text-lg font-semibold text-stone-900">Regional preferences</h2><p className="mt-1 text-sm text-stone-500">Choose how dates and numbers appear across the workspace.</p></div><form onSubmit={saveLocalisation} className="grid gap-6 md:grid-cols-2">
        <label className="block text-sm font-medium text-stone-700">Date and time format<select name="dateFormat" defaultValue={localisation.dateFormat} className={inputClass + " mt-2"}>{localisation.availableDateFormats.map((format) => <option key={format} value={format}>{format}</option>)}</select><span className="mt-1.5 block text-xs font-normal text-stone-500">Bangladesh business timezone: Asia/Dhaka.</span></label>
        <label className="block text-sm font-medium text-stone-700">Number grouping<select name="numberFormat" defaultValue={localisation.numberFormat} className={inputClass + " mt-2"}><option value="en-BD">Bangladesh · 1,23,456.78</option><option value="en-IN">South Asia · 1,23,456.78</option><option value="de-DE">European · 123.456,78</option></select><span className="mt-1.5 block text-xs font-normal text-stone-500">Monetary values remain in BDT.</span></label>
        <div className="flex items-center justify-between border-t border-stone-100 pt-5 md:col-span-2"><p className="text-xs text-stone-500">Currency <strong className="font-semibold text-stone-700">{localisation.currencyCode}</strong><span className="mx-2">·</span>Timezone <strong className="font-semibold text-stone-700">{localisation.timezone}</strong></p><button disabled={saving} className={primaryButton}><Save size={16} />{saving ? "Saving…" : "Save preferences"}</button></div>
      </form></section>}
      {tab === "stores" && <section className="mt-6 rounded-2xl border border-stone-200 bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 p-5 sm:px-7"><div><h2 className="text-lg font-semibold text-stone-900">Stores and warehouses</h2><p className="mt-1 text-sm text-stone-500">At least one location must remain active.</p></div><button onClick={() => setShowStoreForm(true)} className={primaryButton}><Plus size={16} />Add location</button></div>
        {stores.length === 0 ? <div className="p-10 text-center"><MapPin className="mx-auto text-stone-300" size={28} /><h3 className="mt-3 font-semibold text-stone-800">No stores yet</h3><p className="mt-1 text-sm text-stone-500">Add your first store or warehouse to set up operations.</p></div> : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-stone-50 text-xs uppercase tracking-wide text-stone-500"><tr><th className="px-6 py-3 font-medium">Location</th><th className="px-6 py-3 font-medium">Code</th><th className="px-6 py-3 font-medium">Type</th><th className="px-6 py-3 font-medium">Status</th><th className="px-6 py-3 text-right font-medium">Actions</th></tr></thead><tbody className="divide-y divide-stone-100">{stores.map((store) => <tr key={store.id} className="hover:bg-stone-50/70"><td className="px-6 py-4"><p className="font-medium text-stone-900">{store.name}</p><p className="mt-0.5 max-w-[260px] truncate text-xs text-stone-500">{store.address || "No address"}</p></td><td className="px-6 py-4 font-mono text-xs text-stone-600">{store.code}</td><td className="px-6 py-4 capitalize text-stone-600">{store.type}</td><td className="px-6 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${store.status === "active" ? "bg-emerald-50 text-emerald-800" : "bg-stone-100 text-stone-600"}`}>{store.status}</span></td><td className="px-6 py-4"><div className="flex justify-end gap-2"><button onClick={() => setEditingStore(store)} className="inline-flex items-center gap-1.5 rounded-md border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-white"><Pencil size={13} />Edit</button><button disabled={saving} onClick={() => void toggleStoreStatus(store)} className="rounded-md border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-white disabled:opacity-50">{store.status === "active" ? "Deactivate" : "Activate"}</button></div></td></tr>)}</tbody></table></div>}
      </section>}
    </>}
    {(showStoreForm || editingStore) && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 p-0 sm:items-center sm:p-5" role="presentation" onClick={() => { setShowStoreForm(false); setEditingStore(null); }}><section role="dialog" aria-modal="true" aria-labelledby="store-dialog-title" className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl sm:p-7" onClick={(event) => event.stopPropagation()}><div className="flex items-start justify-between"><div><p className="text-xs font-semibold uppercase tracking-[.16em] text-emerald-800">Locations</p><h2 id="store-dialog-title" className="mt-1 text-xl font-semibold">{editingStore ? "Edit location" : "Add a location"}</h2></div><button type="button" onClick={() => { setShowStoreForm(false); setEditingStore(null); }} aria-label="Close" className="rounded-md p-2 text-stone-500 hover:bg-stone-100"><X size={18} /></button></div><form onSubmit={editingStore ? saveStore : createStore} className="mt-6 grid gap-4 sm:grid-cols-2">
      <Field label="Name" name="name" required defaultValue={editingStore?.name ?? ""} />
      <Field label="Code" name="code" required maxLength={30} defaultValue={editingStore?.code ?? ""} />
      <label className="block text-sm font-medium text-stone-700 sm:col-span-2">Location type<select name="type" defaultValue={editingStore?.type ?? "store"} className={inputClass + " mt-2"}><option value="store">Store</option><option value="warehouse">Warehouse</option></select></label>
      <label className="block text-sm font-medium text-stone-700 sm:col-span-2">Address<textarea name="address" rows={2} defaultValue={editingStore?.address ?? ""} className={inputClass + " mt-2"} /></label>
      <Field label="Phone" name="phone" maxLength={30} defaultValue={editingStore?.phone ?? ""} />
      <div className="flex justify-end gap-2 border-t border-stone-100 pt-4 sm:col-span-2"><button type="button" onClick={() => { setShowStoreForm(false); setEditingStore(null); }} className={secondaryButton}>Cancel</button><button disabled={saving} className={primaryButton}><Save size={15} />{saving ? "Saving…" : editingStore ? "Save changes" : "Add location"}</button></div>
    </form></section></div>}
  </div>;
}

function Field({ label, name, required, type = "text", maxLength, defaultValue = "" }: { label: string; name: string; required?: boolean; type?: string; maxLength?: number; defaultValue?: string }) {
  return <label className="block text-sm font-medium text-stone-700">{label}{required && <span className="ml-1 text-red-600">*</span>}<input name={name} type={type} required={required} maxLength={maxLength} defaultValue={defaultValue} className={inputClass + " mt-2"} /></label>;
}

const inputClass = "w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-normal text-stone-800 outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-800/10";
const primaryButton = "inline-flex items-center justify-center gap-2 rounded-lg bg-[#214b3c] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#173a2e] disabled:cursor-not-allowed disabled:opacity-55";
const secondaryButton = "inline-flex items-center justify-center gap-2 rounded-lg border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50";
function nullableValue(value: FormDataEntryValue | null): string | null { const normalized = String(value ?? "").trim(); return normalized || null; }
function newIdempotencyKey(): string { return globalThis.crypto.randomUUID(); }
function messageFor(cause: unknown, fallback: string): string { return cause instanceof ApiClientError ? cause.message : fallback; }
