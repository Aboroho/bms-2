'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, LockKeyhole, ShoppingBag } from 'lucide-react';
import { apiFetch } from '@/frontend/lib/api-client';

export default function SignInPage() {
  const router = useRouter();
  const [usernameOrEmail, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPending(true); setError('');
    try { await apiFetch('auth/login', { method: 'POST', body: JSON.stringify({ usernameOrEmail, password }) }); router.replace('/overview'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Sign in failed. Try again.'); }
    finally { setPending(false); }
  }
  return <div className="login-screen">
    <section className="login-art"><div className="brand" style={{ padding: 0 }}><div className="brand-mark"><ShoppingBag size={19} /></div><span>Sole &amp; Carry</span></div><div className="login-copy"><div className="eyebrow" style={{ color: '#7ed2b8' }}>Business management, made clear</div><h1>Everything in its place.</h1><p>One calm workspace for your catalog, stores, stock and day-to-day operations.</p></div><div style={{ color: '#9ab9ae', fontSize: 11, position: 'relative', zIndex: 1 }}>Sole &amp; Carry · Internal workspace</div></section>
    <section className="login-side"><form className="login-card" onSubmit={submit}><p className="eyebrow">Welcome back</p><h2>Sign in to your workspace</h2><p style={{ color: 'var(--muted)', margin: '6px 0 24px', fontSize: 13 }}>Use your staff account to continue.</p>
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="field"><label htmlFor="username">Username or email <span>*</span></label><input id="username" value={usernameOrEmail} onChange={(event) => setUsername(event.target.value)} autoComplete="username" required /></div>
      <div className="field"><label htmlFor="password">Password <span>*</span></label><input id="password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required /></div>
      <button className="button" type="submit" disabled={pending}>{pending ? 'Signing in…' : <>Continue <ArrowRight size={16} /></>}</button><div style={{ display: 'flex', gap: 7, alignItems: 'center', color: '#82928e', fontSize: 11, marginTop: 20 }}><LockKeyhole size={13} /> Your session is protected with a secure, HttpOnly cookie.</div>
    </form></section>
  </div>;
}
