'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound } from 'lucide-react';
import { apiFetch } from '@/frontend/lib/api-client';

export default function ChangePasswordPage() {
  const router = useRouter(); const [currentPassword, setCurrent] = useState(''); const [newPassword, setNew] = useState(''); const [confirm, setConfirm] = useState(''); const [error, setError] = useState(''); const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); setError('');
    if (newPassword !== confirm) { setError('The new password and confirmation do not match.'); return; }
    if (newPassword.length < 12) { setError('Use at least 12 characters for your new password.'); return; }
    setSaving(true);
    try { await apiFetch('auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) }); router.replace('/overview'); router.refresh(); }
    catch (issue) { setError(issue instanceof Error ? issue.message : 'Unable to change password.'); }
    finally { setSaving(false); }
  }
  return <div style={{ maxWidth: 560, margin: '40px auto' }}><section className="panel"><div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><KeyRound size={22} /><div><p className="eyebrow">Account security</p><h1 className="panel-title">Change your password</h1></div></div><p className="secondary-text" style={{ marginTop: 12 }}>Set a new password before continuing. Use at least 12 characters and do not reuse your current password.</p>{error && <div className="alert alert-error" role="alert" style={{ marginTop: 12 }}>{error}</div>}<form onSubmit={submit} style={{ display: 'grid', gap: 12, marginTop: 16 }}><label>Current password<input className="input" type="password" required autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrent(event.target.value)} /></label><label>New password<input className="input" type="password" required minLength={12} maxLength={256} autoComplete="new-password" value={newPassword} onChange={(event) => setNew(event.target.value)} /></label><label>Confirm new password<input className="input" type="password" required minLength={12} maxLength={256} autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} /></label><button className="button" disabled={saving}>{saving ? 'Saving…' : 'Change password'}</button></form></section></div>;
}
