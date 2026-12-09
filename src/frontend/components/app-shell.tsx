"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Activity, ArrowLeftRight, BarChart3, Bell, Boxes, ChevronDown, CircleDollarSign, LayoutDashboard, LogOut, Menu, Package, Plus, ShoppingBag, ShoppingCart, Users, Warehouse, X } from "lucide-react";
import { get, post } from "@/frontend/lib/api-client";
import { ActiveStoreContext, type StoreOption } from "@/frontend/lib/store-context";
type User = { id: string; name: string; role: { name: string }; permissions: string[]; assignedStores: StoreOption[] };
const navigation = [
 { group:"WORKSPACE", links:[{ label:"Overview", href:"/overview", icon:LayoutDashboard,permission:"" }] },
 { group:"ORDERS", links:[{label:"Create order",href:"/orders/new",icon:Plus,permission:"orders.create"},{label:"Order list",href:"/orders",icon:ShoppingCart,permission:"orders.view"}] },
 { group:"CATALOG", links:[{label:"Products",href:"/products",icon:Package,permission:"products.view"},{label:"Inventory",href:"/inventory",icon:Boxes,permission:"inventory.view"},{label:"Transfers",href:"/transfers",icon:ArrowLeftRight,permission:"transfers.view"}] },
 { group:"PURCHASING", links:[{label:"Purchases",href:"/purchases",icon:ShoppingBag,permission:"purchases.view"},{label:"Suppliers",href:"/suppliers",icon:Users,permission:"suppliers.view"}] },
 { group:"PEOPLE", links:[{label:"Customers",href:"/customers",icon:Users,permission:"customers.view"}] },
 { group:"INSIGHTS", links:[{label:"Reports",href:"/reports",icon:BarChart3,permission:"reports.view"},{label:"Payments",href:"/payments",icon:CircleDollarSign,permission:"payments.view"}] },
 { group:"ADMINISTRATION", links:[{label:"Activity history",href:"/activity",icon:Activity,permission:"activity.view"},{label:"Settings",href:"/settings",icon:Warehouse,permission:"settings.manage"}] },
];
export function AppShell({ children }: { children: React.ReactNode }) {
 const [user,setUser]=useState<User|null>(null); const [loading,setLoading]=useState(true); const [drawer,setDrawer]=useState(false); const [storeOpen,setStoreOpen]=useState(false); const [activeStoreId,setActiveStoreIdState]=useState(""); const path=usePathname(); const router=useRouter();
 const setActiveStoreId=(id:string)=>{setActiveStoreIdState(id);if(user)try{localStorage.setItem(`bms-active-store-${user.id}`,id)}catch{}};
 useEffect(()=>{if(user){let saved="";try{saved=localStorage.getItem(`bms-active-store-${user.id}`)??""}catch{};setActiveStoreIdState(user.assignedStores.some(s=>s.id===saved)?saved:user.assignedStores.find(s=>s.isPrimary)?.id??user.assignedStores[0]?.id??"")}},[user]);
 useEffect(()=>{get<User>("/api/v1/auth/me").then(setUser).catch(()=>{}).finally(()=>setLoading(false));},[]);
 useEffect(()=>{if(!loading&&!user)router.replace("/login")},[loading,user,router]);
 if(loading||!user) return <div className="boot-screen"><div className="brand-mark">m</div><span>Preparing your workspace…</span></div>;
 const sections=navigation.map((section)=>({...section,links:section.links.filter((item)=>!item.permission||user.permissions.includes("*")||user.permissions.includes(item.permission))})).filter((s)=>s.links.length);
 const signOut=async()=>{await post("/api/v1/auth/logout").catch(()=>{});router.replace("/login");};
 const menu=<>
  <div className="sidebar-brand"><div className="brand-mark">m</div><div><strong>marché</strong><small>BUSINESS MANAGER</small></div><button className="icon-button mobile-close" onClick={()=>setDrawer(false)} aria-label="Close menu"><X size={18}/></button></div>
  <div className="store-switch-wrap"><button className="store-switch" onClick={()=>setStoreOpen(v=>!v)} aria-expanded={storeOpen}><span className="store-dot"/><span><small>ACTIVE STORE</small><b>{user.assignedStores.find(s=>s.id===activeStoreId)?.name??"Choose store"}</b></span><ChevronDown size={15}/></button>{storeOpen&&<div className="store-menu">{user.assignedStores.map(store=><button key={store.id} className={store.id===activeStoreId?"selected":""} onClick={()=>{setActiveStoreId(store.id);setStoreOpen(false)}}><span>{store.name}</span>{store.id===activeStoreId&&<span>✓</span>}</button>)}</div>}</div>
  <nav>{sections.map(section=><div className="nav-group" key={section.group}><span className="nav-label">{section.group}</span>{section.links.map(({label,href,icon:Icon})=><Link onClick={()=>setDrawer(false)} className={`nav-link ${path===href||path.startsWith(`${href}/`)?"active":""}`} key={href} href={href}><Icon size={18} strokeWidth={1.8}/><span>{label}</span>{href==="/orders"&&<span className="nav-count">•</span>}</Link>)}</div>)}</nav>
  <div className="sidebar-bottom"><div className="help-card"><span className="help-icon">✦</span><b>Need a hand?</b><small>Explore the help center for quick answers.</small><button onClick={()=>alert("Help center is not configured yet.")}>Visit help center <span>↗</span></button></div><button className="profile-row" onClick={signOut}><div className="avatar">{user.name.split(" ").map(s=>s[0]).slice(0,2).join("").toUpperCase()}</div><span className="profile-copy"><b>{user.name}</b><small>{user.role.name}</small></span><LogOut size={16}/></button></div>
 </>;
 return <div className="app-shell"><aside className="sidebar">{menu}</aside>{drawer&&<div className="drawer-backdrop" onClick={()=>setDrawer(false)}><aside className="sidebar drawer" onClick={e=>e.stopPropagation()}>{menu}</aside></div>}<main className="main-area"><header className="topbar"><button className="icon-button hamburger" onClick={()=>setDrawer(true)} aria-label="Open navigation"><Menu size={20}/></button><div className="breadcrumbs"><span>Workspace</span><b>/</b><strong>{path.split("/").filter(Boolean).at(-1)?.replaceAll("-"," ")||"Overview"}</strong></div><div className="topbar-actions"><button className="icon-button notification" aria-label="Notifications"><Bell size={19}/><i/></button><div className="top-avatar">{user.name.split(" ").map(s=>s[0]).slice(0,2).join("").toUpperCase()}</div></div></header><ActiveStoreContext.Provider value={{stores:user.assignedStores,activeStoreId,setActiveStoreId}}><div className="page-content">{children}</div></ActiveStoreContext.Provider><footer className="app-footer"><span>© {new Date().getFullYear()} Marché Business</span><span>Made for your business <b>·</b> BDT · Asia/Dhaka</span></footer></main></div>;
}
