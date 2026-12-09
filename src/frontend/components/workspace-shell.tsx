"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Activity, BarChart3, Boxes, BriefcaseBusiness, Building2, ChevronDown, Contact, Image as ImageIcon, LogOut, ShoppingBag, Menu, Shield, SlidersHorizontal, Users, X } from "lucide-react";
import { apiRequest } from "@/frontend/lib/api-client/client";

interface SessionUser {
  id: string;
  name: string;
  role: { id: string; name: string };
  permissions: string[];
  mustChangePassword: boolean;
  assignedStores: Array<{ id: string; name: string; isPrimary: boolean }>;
}

const navigation = [
  { href: "/", label: "Overview", icon: Boxes },
  { href: "/customers", label: "Customers", icon: Contact, permission: "customers.view" },
  { href: "/orders", label: "Orders", icon: ShoppingBag, permission: "orders.view" },
  { href: "/purchases", label: "Purchases", icon: ShoppingBag, permission: "purchases.view" },
  { href: "/catalog", label: "Catalog", icon: ImageIcon, permission: "products.view" },
  { href: "/settings/general", label: "General settings", icon: Building2, permission: "settings.manage" },
  { href: "/settings/operations", label: "Operational settings", icon: SlidersHorizontal, permission: "settings.manage" },
  { href: "/activity", label: "Activity history", icon: Activity, permission: "activity.view" },
  { href: "/reports", label: "Reports", icon: BarChart3, permission: "reports.view" },
  { href: "/admin/users", label: "Users", icon: Users, permission: "users.manage" },
  { href: "/admin/employees", label: "Employees", icon: BriefcaseBusiness, permission: "employees.manage" },
  { href: "/admin/roles", label: "Roles & access", icon: Shield, permission: "roles.manage" },
];

export function WorkspaceShell({ children }: Readonly<{ children: React.ReactNode }>) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest<{ user: SessionUser }>("/api/v1/auth/me", { cache: "no-store" })
      .then(({ data }) => {
        if (!active) return;
        if (data.user.mustChangePassword) {
          router.replace("/change-password");
          return;
        }
        setUser(data.user);
        setLoading(false);
      })
      .catch(() => {
        if (active) router.replace(`/login?next=${encodeURIComponent(pathname || "/")}`);
      });
    return () => { active = false; };
  }, [pathname, router]);

  async function signOut() {
    setSigningOut(true);
    try {
      await apiRequest("/api/v1/auth/logout", { method: "POST" });
    } catch {
      // Clear the local navigation regardless; an expired server session will be rejected on next request.
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }

  if (loading || !user) {
    return <main className="grid min-h-screen place-items-center bg-[#f7f8f6] px-6"><div className="flex items-center gap-3 text-sm text-stone-600"><span className="h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-700" />Loading your secure workspace…</div></main>;
  }

  const visibleNavigation = navigation.filter((item) => !item.permission || user.permissions.includes(item.permission));
  return (
    <div className="min-h-screen bg-[#f7f8f6] text-[#17211e]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-stone-200 bg-white lg:flex">
        <Link href="/" className="flex h-[76px] items-center gap-3 border-b border-stone-100 px-6">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#214b3c] text-sm font-bold text-white">SB</span>
          <span><span className="block text-sm font-bold tracking-wide">SHOES &amp; BAGS</span><span className="mt-0.5 block text-[10px] uppercase tracking-[.18em] text-stone-500">Business system</span></span>
        </Link>
        <nav className="flex-1 space-y-1 px-3 py-5" aria-label="Main navigation">
          {visibleNavigation.map(({ href, label, icon: Icon }) => {
            const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
            return <Link key={href} href={href} className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${active ? "bg-[#e9f0eb] text-[#214b3c]" : "text-stone-600 hover:bg-stone-50 hover:text-stone-900"}`}>
              <Icon size={18} strokeWidth={1.8} />{label}
            </Link>;
          })}
        </nav>
        <div className="border-t border-stone-100 p-4">
          <div className="flex items-center gap-3 rounded-xl bg-stone-50 p-3">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-[#dce8df] text-sm font-semibold text-[#214b3c]">{initials(user.name)}</span>
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{user.name}</p><p className="truncate text-xs text-stone-500">{user.role.name}</p></div>
            <button type="button" onClick={signOut} disabled={signingOut} aria-label="Sign out" className="rounded-md p-2 text-stone-500 hover:bg-white hover:text-stone-900 disabled:opacity-50"><LogOut size={16} /></button>
          </div>
        </div>
      </aside>
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-[68px] items-center justify-between border-b border-stone-200 bg-white/95 px-4 backdrop-blur sm:px-8">
          <button type="button" onClick={() => setMenuOpen((open) => !open)} className="rounded-md p-2 text-stone-600 hover:bg-stone-100 lg:hidden" aria-label={menuOpen ? "Close menu" : "Open menu"}>{menuOpen ? <X size={20} /> : <Menu size={20} />}</button>
          <div className="hidden text-sm text-stone-500 lg:block">Business operations <span className="mx-2 text-stone-300">/</span><span className="font-medium text-stone-800">{pageTitle(pathname)}</span></div>
          <div className="ml-auto flex items-center gap-4">
            <span className="hidden text-xs text-stone-500 sm:inline">BDT <span className="mx-1 text-stone-300">·</span> Asia/Dhaka</span>
            <div className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-full bg-[#dce8df] text-xs font-semibold text-[#214b3c]">{initials(user.name)}</span><span className="hidden text-sm font-medium sm:inline">{user.name}</span><ChevronDown size={15} className="hidden text-stone-400 sm:block" /></div>
          </div>
        </header>
        {menuOpen && <div className="fixed inset-0 z-40 bg-black/30 lg:hidden" onClick={() => setMenuOpen(false)}>
          <div className="h-full w-[min(20rem,85vw)] bg-white p-4 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <div className="mb-5 flex items-center justify-between"><span className="font-semibold">Navigation</span><button type="button" aria-label="Close menu" onClick={() => setMenuOpen(false)} className="rounded p-2 hover:bg-stone-100"><X size={18} /></button></div>
            <nav className="space-y-1">{visibleNavigation.map(({ href, label, icon: Icon }) => <Link key={href} href={href} onClick={() => setMenuOpen(false)} className="flex items-center gap-3 rounded-lg px-3 py-3 text-sm text-stone-700 hover:bg-stone-50"><Icon size={18} />{label}</Link>)}</nav>
            <button type="button" onClick={signOut} className="mt-6 flex w-full items-center gap-3 rounded-lg border-t border-stone-100 px-3 py-4 text-sm text-stone-600"><LogOut size={18} />Sign out</button>
          </div>
        </div>}
        <main className="mx-auto min-h-[calc(100vh-68px)] max-w-[1440px] px-4 py-6 sm:px-8 sm:py-9">{children}</main>
      </div>
    </div>
  );
}

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "U";
}

function pageTitle(pathname: string): string {
  if (pathname.startsWith("/customers")) return "Customers";
  if (pathname.startsWith("/orders")) return "Orders";
  if (pathname.startsWith("/purchases")) return "Purchases";
  if (pathname.startsWith("/catalog")) return "Catalog";
  if (pathname.startsWith("/settings")) return "General settings";
  if (pathname.startsWith("/activity")) return "Activity history";
  if (pathname.startsWith("/reports")) return "Reports";
  if (pathname.startsWith("/admin/employees")) return "Employees";
  if (pathname.startsWith("/admin/users")) return "Users";
  if (pathname.startsWith("/admin/roles")) return "Roles & access";
  return "Overview";
}
