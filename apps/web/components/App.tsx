'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { boot, resetForLogout, useStore } from '@/lib/store';
import Auth from './Auth';
import Command from './Command';
import Insights from './Insights';
import Library from './Library';
import Workforce from './Workforce';

const VIEWS = ['command', 'workforce', 'library', 'insights'] as const;
type View = (typeof VIEWS)[number];
const LABEL: Record<View, string> = { command: 'Command', workforce: 'Workforce', library: 'Library', insights: 'Insights' };

function useView(): View {
  const read = () => { const h = typeof location !== 'undefined' ? location.hash.slice(1) : ''; return (VIEWS as readonly string[]).includes(h) ? (h as View) : 'command'; };
  const [v, setV] = useState<View>('command');
  useEffect(() => { setV(read()); const on = () => { setV(read()); scrollTo({ top: 0 }); }; addEventListener('hashchange', on); return () => removeEventListener('hashchange', on); }, []);
  return v;
}

export function TopBar({ view }: { view: View }) {
  const user = useStore((s) => s.user);
  const connected = useStore((s) => s.connected);
  const logout = async () => { await api('/api/auth/logout', { method: 'POST', body: {} }).catch(() => {}); resetForLogout(); location.hash = ''; location.reload(); };
  return (
    <header className="top gutter">
      <div className="brand"><span className="mk" aria-hidden="true" />NEXUS</div>
      <nav className="nav glass" aria-label="Sections">
        {VIEWS.map((v) => <a key={v} href={`#${v}`} aria-current={view === v ? 'page' : undefined}>{LABEL[v]}</a>)}
      </nav>
      <div className="tools">
        <span className="conn glass" style={{ ['--c' as any]: connected ? 'var(--mint)' : 'var(--amber)' }} title={connected ? 'Receiving live events' : 'Reconnecting to live events'}><i />{connected ? 'Live' : 'Reconnecting'}</span>
        <button className="btn sm" type="button" onClick={logout}>Sign out</button>
        <div className="avatar" title={user ? `${user.name} · ${user.role}` : ''}>{(user?.name ?? 'CEO').slice(0, 3).toUpperCase()}</div>
      </div>
    </header>
  );
}

export default function App() {
  const ready = useStore((s) => s.ready);
  const user = useStore((s) => s.user);
  const [err, setErr] = useState<string | null>(null);
  const view = useView();
  useEffect(() => { boot().catch((e) => setErr(e.message)); }, []);

  if (err) return <div className="auth gutter"><div className="auth-card glass"><div className="eyebrow">NEXUS</div><h1>Can’t reach the server</h1><p>{err}. Check that the NEXUS API is running, then reload.</p></div></div>;
  if (!ready) return <div className="auth gutter"><div className="page-bg" /><div className="brand"><span className="mk" />NEXUS</div></div>;
  if (!user) return <Auth />;
  return (
    <>
      <TopBar view={view} />
      {view === 'command' && <Command />}
      {view === 'workforce' && <Workforce />}
      {view === 'library' && <Library />}
      {view === 'insights' && <Insights />}
    </>
  );
}
