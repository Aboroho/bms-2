"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, LockKeyhole, UserRound } from "lucide-react";
import { ApiClientError, apiRequest } from "@/frontend/lib/api-client/client";

interface LoginResult {
  user: { mustChangePassword: boolean };
}

export default function LoginPage() {
  const router = useRouter();
  const [usernameOrEmail, setUsernameOrEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setPending(true);
    try {
      const { data } = await apiRequest<LoginResult>("/api/v1/auth/login", {
        method: "POST",
        body: { usernameOrEmail: usernameOrEmail.trim(), password },
      });
      if (data.user.mustChangePassword) {
        router.replace("/change-password");
      } else {
        const requested = new URLSearchParams(window.location.search).get("next") ?? "/";
        router.replace(requested.startsWith("/") && !requested.startsWith("//") && !requested.includes("\\") ? requested : "/");
      }
      router.refresh();
    } catch (cause) {
      setError(cause instanceof ApiClientError ? cause.message : "We could not sign you in. Try again.");
      setPending(false);
    }
  }

  return (
    <main className="grid min-h-screen bg-[#f7f8f6] lg:grid-cols-[1.05fr_.95fr]">
      <section className="relative hidden overflow-hidden bg-[#214b3c] px-12 py-10 text-white lg:flex lg:flex-col lg:justify-between xl:px-20">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full border border-white/10" /><div className="absolute -right-8 -top-8 h-64 w-64 rounded-full border border-white/10" />
        <Link href="/login" className="relative flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-white text-sm font-bold text-[#214b3c]">SB</span><span><span className="block text-sm font-bold tracking-wide">SHOES &amp; BAGS</span><span className="mt-0.5 block text-[10px] uppercase tracking-[.2em] text-white/60">Business system</span></span></Link>
        <div className="relative max-w-xl pb-12"><p className="text-xs font-semibold uppercase tracking-[.2em] text-emerald-100/70">Internal operations</p><h1 className="mt-5 text-5xl font-semibold leading-[1.08] tracking-tight xl:text-6xl">A clearer view of your business.</h1><p className="mt-6 max-w-lg text-base leading-7 text-white/70">Manage stores, stock, orders and the people who keep them moving—all in one secure workspace.</p></div>
        <p className="relative text-xs text-white/50">BDT · Asia/Dhaka</p>
      </section>
      <section className="flex items-center justify-center px-5 py-12 sm:px-10">
        <div className="w-full max-w-md">
          <div className="mb-10 flex items-center gap-3 lg:hidden"><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#214b3c] text-sm font-bold text-white">SB</span><span className="text-sm font-bold tracking-wide">SHOES &amp; BAGS</span></div>
          <p className="text-xs font-semibold uppercase tracking-[.18em] text-emerald-800">Welcome back</p><h2 className="mt-2 text-3xl font-semibold tracking-tight text-stone-900">Sign in to your workspace</h2><p className="mt-2 text-sm text-stone-600">Use the account credentials provided by your administrator.</p>
          <form onSubmit={submit} className="mt-8 space-y-5">
            {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}
            <div><label htmlFor="usernameOrEmail" className="mb-2 block text-sm font-medium text-stone-700">Email or username</label><div className="relative"><UserRound size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" /><input id="usernameOrEmail" name="usernameOrEmail" autoComplete="username" required maxLength={190} value={usernameOrEmail} onChange={(event) => setUsernameOrEmail(event.target.value)} className="w-full rounded-lg border border-stone-300 bg-white py-3 pl-10 pr-3 text-sm outline-none transition placeholder:text-stone-400 focus:border-emerald-800 focus:ring-2 focus:ring-emerald-800/10" placeholder="you@business.com" /></div></div>
            <div><label htmlFor="password" className="mb-2 block text-sm font-medium text-stone-700">Password</label><div className="relative"><LockKeyhole size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" /><input id="password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required maxLength={1024} value={password} onChange={(event) => setPassword(event.target.value)} className="w-full rounded-lg border border-stone-300 bg-white py-3 pl-10 pr-12 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-800/10" placeholder="Enter your password" /><button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "Hide password" : "Show password"} className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-stone-400 hover:text-stone-700">{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></div>
            <button type="submit" disabled={pending || !usernameOrEmail.trim() || !password} className="flex w-full items-center justify-center rounded-lg bg-[#214b3c] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#173a2e] disabled:cursor-not-allowed disabled:opacity-55">{pending ? "Signing in…" : "Sign in"}</button>
            <p className="text-center text-xs leading-5 text-stone-500">Need access or a password reset? Contact your system administrator.</p>
          </form>
          <p className="mt-10 text-center text-xs text-stone-400">Secure business workspace · BDT · Asia/Dhaka</p>
        </div>
      </section>
    </main>
  );
}
