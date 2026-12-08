"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiClientError, apiRequest } from "@/frontend/lib/api-client/client";

export default function ChangePasswordPage() {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (newPassword !== confirmPassword) {
      setError("The new passwords do not match.");
      return;
    }
    setPending(true);
    try {
      await apiRequest("/api/v1/auth/change-password", {
        method: "POST",
        body: { currentPassword, newPassword },
      });
      router.replace("/");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof ApiClientError ? cause.message : "The password could not be changed. Try again.");
      setPending(false);
    }
  }

  return <main className="grid min-h-screen place-items-center bg-[#f7f8f6] px-5 py-10">
    <section className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-7 shadow-sm sm:p-9">
      <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#e9f0eb] text-lg font-bold text-[#214b3c]">SB</span>
      <p className="mt-7 text-xs font-semibold uppercase tracking-[.18em] text-emerald-800">Account security</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900">Choose a new password</h1>
      <p className="mt-2 text-sm leading-6 text-stone-600">For your security, temporary passwords must be changed before you can use the workspace.</p>
      <form onSubmit={submit} className="mt-7 space-y-4">
        {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}
        <label className="block text-sm font-medium text-stone-700">Temporary or current password<input required type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} className="mt-2 w-full rounded-lg border border-stone-300 px-3.5 py-3 text-sm outline-none focus:border-emerald-800 focus:ring-2 focus:ring-emerald-800/10" /></label>
        <label className="block text-sm font-medium text-stone-700">New password<input required type="password" autoComplete="new-password" minLength={12} maxLength={1024} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className="mt-2 w-full rounded-lg border border-stone-300 px-3.5 py-3 text-sm outline-none focus:border-emerald-800 focus:ring-2 focus:ring-emerald-800/10" /><span className="mt-1.5 block text-xs font-normal text-stone-500">Use at least 12 characters.</span></label>
        <label className="block text-sm font-medium text-stone-700">Confirm new password<input required type="password" autoComplete="new-password" minLength={12} maxLength={1024} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="mt-2 w-full rounded-lg border border-stone-300 px-3.5 py-3 text-sm outline-none focus:border-emerald-800 focus:ring-2 focus:ring-emerald-800/10" /></label>
        <button disabled={pending || !currentPassword || newPassword.length < 12 || !confirmPassword} className="mt-2 w-full rounded-lg bg-[#214b3c] px-4 py-3 text-sm font-semibold text-white hover:bg-[#173a2e] disabled:cursor-not-allowed disabled:opacity-55">{pending ? "Updating…" : "Update password"}</button>
      </form>
    </section>
  </main>;
}
