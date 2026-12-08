import Link from "next/link";
import { ArrowRight, Building2, LockKeyhole, PackageSearch } from "lucide-react";

const setupSteps = [
  { number: "01", title: "Business profile", detail: "Set the business name, contact details and logo.", href: "/settings/general", icon: Building2, action: "Open general settings" },
  { number: "02", title: "Access control", detail: "Team accounts and permissions are managed in the administration area.", href: "/settings/general", icon: LockKeyhole, action: "Continue setup" },
  { number: "03", title: "Operations", detail: "Product, inventory and order workflows are being brought online in sequence.", href: "/settings/general", icon: PackageSearch, action: "Review setup" },
];

export default function OverviewPage() {
  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-xs font-semibold uppercase tracking-[.18em] text-emerald-800">Workspace</p><h1 className="mt-2 text-3xl font-semibold tracking-tight text-stone-900 sm:text-4xl">Good to have you here.</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-stone-600">Your operations workspace is being configured. Complete the essentials below to prepare it for day-to-day use.</p></div>
        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800">Setup in progress</span>
      </div>
      <section className="mt-9 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-5"><div><h2 className="text-lg font-semibold text-stone-900">Getting started</h2><p className="mt-1 text-sm text-stone-500">A short checklist for your first session.</p></div><span className="text-xs text-stone-500">No sample business figures are shown.</span></div>
        <div className="mt-2 divide-y divide-stone-100">
          {setupSteps.map(({ number, title, detail, href, icon: Icon, action }) => <article key={number} className="flex flex-col gap-4 py-5 sm:flex-row sm:items-center">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#edf3ee] text-[#214b3c]"><Icon size={20} strokeWidth={1.8} /></span>
            <div className="min-w-0 flex-1"><p className="text-[11px] font-semibold tracking-[.14em] text-stone-400">{number}</p><h3 className="mt-0.5 font-semibold text-stone-900">{title}</h3><p className="mt-1 text-sm text-stone-600">{detail}</p></div>
            <Link href={href} className="inline-flex shrink-0 items-center gap-2 self-start rounded-lg border border-stone-200 px-3.5 py-2.5 text-sm font-medium text-stone-700 hover:border-stone-300 hover:bg-stone-50 sm:self-center">{action}<ArrowRight size={15} /></Link>
          </article>)}
        </div>
      </section>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200/80 bg-white/70 px-5 py-4 text-xs text-stone-500"><span>All financial amounts use Bangladeshi Taka (BDT).</span><span>Business timezone · Asia/Dhaka</span></div>
    </div>
  );
}
