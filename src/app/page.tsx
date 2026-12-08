import { ArrowUpRight, Boxes, ShieldCheck } from "lucide-react";

const foundationAreas = [
  { title: "Clear boundaries", detail: "UI, API, application, domain and infrastructure have defined responsibilities.", icon: Boxes },
  { title: "Business rules first", detail: "Inventory and financial workflows will be implemented against the approved specifications.", icon: ShieldCheck },
];

export default function HomePage() {
  return (
    <main className="min-h-screen px-6 py-10 sm:px-10 sm:py-16">
      <div className="mx-auto flex min-h-[calc(100vh-5rem)] max-w-6xl flex-col">
        <header className="flex items-center gap-3 text-sm font-semibold tracking-wide text-forest">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-forest text-sand" aria-hidden="true">SB</span>
          SHOES &amp; BAGS
          <span className="ml-1 font-normal text-stone-500">BUSINESS SYSTEM</span>
        </header>

        <section className="grid flex-1 items-center gap-12 py-16 lg:grid-cols-[1.2fr_0.8fr]">
          <div>
            <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-forest/15 bg-white/60 px-3 py-1.5 text-xs font-medium uppercase tracking-[0.16em] text-forest">
              <span className="h-2 w-2 rounded-full bg-emerald-600" /> Foundation workspace
            </p>
            <h1 className="max-w-3xl text-5xl font-semibold leading-[1.08] tracking-tight text-ink sm:text-6xl">
              One reliable place to run your business.
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-stone-600">
              A purpose-built operations system for stores, stock, orders and the people who keep them moving. The core is being assembled around your business rules—not placeholder records.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-2 rounded-lg bg-forest px-5 py-3 text-sm font-medium text-white">
                Project foundation in progress <ArrowUpRight size={16} aria-hidden="true" />
              </span>
              <span className="text-sm text-stone-500">No sample business data is shown.</span>
            </div>
          </div>

          <aside className="rounded-2xl border border-stone-200 bg-white/80 p-7 shadow-sm sm:p-9">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-stone-500">Build principles</p>
            <div className="mt-7 space-y-7">
              {foundationAreas.map(({ title, detail, icon: Icon }) => (
                <div className="flex gap-4" key={title}>
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-sand text-forest"><Icon size={20} aria-hidden="true" /></span>
                  <div>
                    <h2 className="font-semibold text-ink">{title}</h2>
                    <p className="mt-1 text-sm leading-6 text-stone-600">{detail}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-8 border-t border-stone-200 pt-5 text-sm text-stone-500">
              Next: confirm database and hosting constraints before persistence work.
            </div>
          </aside>
        </section>

        <footer className="flex flex-wrap justify-between gap-2 border-t border-stone-300/70 py-5 text-xs text-stone-500">
          <span>Internal operations workspace</span>
          <span>BDT · Asia/Dhaka</span>
        </footer>
      </div>
    </main>
  );
}
