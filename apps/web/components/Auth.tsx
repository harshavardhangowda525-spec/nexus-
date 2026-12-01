'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useStore } from '@/lib/store';

export default function Auth() {
  const needsBootstrap = useStore((s) => s.needsBootstrap);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setErr(null);
    try {
      if (needsBootstrap) await api('/api/auth/bootstrap', { body: { name: f.get('name'), email: f.get('email'), password: f.get('password'), workspaceName: f.get('workspace') } });
      else await api('/api/auth/login', { body: { email: f.get('email'), password: f.get('password') } });
      location.reload();
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  };
  return (
    <div className="auth gutter">
      <div className="page-bg" />
      <form className="auth-card glass" onSubmit={submit}>
        <div className="brand"><span className="mk" />NEXUS</div>
        <h1 className="gx">{needsBootstrap ? 'Set up your company' : 'Welcome back'}</h1>
        <p>{needsBootstrap ? 'Create the owner account. You’ll connect AI models for your five agents next.' : 'Sign in to direct your AI team.'}</p>
        {needsBootstrap && <>
          <div className="field"><label htmlFor="name">Your name</label><input className="input" id="name" name="name" required autoComplete="name" /></div>
          <div className="field"><label htmlFor="workspace">Company</label><input className="input" id="workspace" name="workspace" required defaultValue="My studio" /></div>
        </>}
        <div className="field"><label htmlFor="email">Email</label><input className="input" id="email" name="email" type="email" required autoComplete="email" /></div>
        <div className="field"><label htmlFor="password">Password</label><input className="input" id="password" name="password" type="password" required minLength={needsBootstrap ? 10 : 1} autoComplete={needsBootstrap ? 'new-password' : 'current-password'} /></div>
        {err && <div className="err-msg" role="alert">{err}</div>}
        <button className="btn prime" type="submit" disabled={busy}>{busy ? 'One moment…' : needsBootstrap ? 'Create company' : 'Sign in'}</button>
      </form>
    </div>
  );
}
