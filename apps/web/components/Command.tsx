'use client';
import { AGENT_IDS, AGENT_PROFILES, type AgentId, type AgentVisualState } from '@nexus/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { activityOf, getState, loadMission, onEffect, refreshMissions, setReportOpen, useStore, type AgentLive } from '@/lib/store';
import { FileDrawer, FileGrid } from './files';
import type { NovaEngine } from './nova/engine';

const SC: Record<AgentVisualState, string> = { idle: '#8f8bb3', offline: '#6a6790', thinking: '#b6a4ff', working: '#29d8f2', browsing: '#3ff0a8', waiting: '#ffc046', done: '#3ff0a8', error: '#ff4d6d' };
const color = (id: string | null) => (id && (AGENT_PROFILES as any)[id]?.color) || '#ffffff';
const elapsed = (from?: string | null, to?: string | null) => { if (!from) return ''; const s = Math.max(0, Math.round(((to ? Date.parse(to) : Date.now()) - Date.parse(from)) / 1000)); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`; };
const useTick = (ms: number) => { const [, set] = useState(0); useEffect(() => { const t = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(t); }, [ms]); };

/* ---------------- 3D stage ---------------- */
function Stage() {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const tags = useRef<HTMLDivElement>(null);
  const [fallback, setFallback] = useState(false);
  useEffect(() => {
    let engine: NovaEngine | null = null;
    let alive = true;
    let timer: ReturnType<typeof setInterval> | undefined;
    let off: (() => void) | undefined;
    (async () => {
      const { NovaEngine } = await import('./nova/engine');
      if (!alive || !canvas.current || !host.current || !tags.current) return;
      try {
        const low = matchMedia('(max-width: 760px), (pointer: coarse)').matches;
        const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
        engine = new NovaEngine(canvas.current, host.current, tags.current, { low, reduce, onTag: (id) => document.querySelector(`[data-agent="${id}"]`)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' }) });
      } catch { setFallback(true); return; }
      const push = () => { const s = getState(); const now = Date.now(); engine!.update(Object.fromEntries(AGENT_IDS.map((id) => [id, { state: s.agents[id].state, label: s.agents[id].label, activity: activityOf(s.agents[id], now) }])) as any); };
      push(); timer = setInterval(push, 150);
      off = onEffect((e) => {
        if (e.type === 'comet') engine!.comet(e.from, e.to);
        else if (e.type === 'shock') engine!.shock(e.id, e.color);
        else if (e.type === 'pulse') engine!.pulse();
        else if (e.type === 'finale') engine!.finale();
      });
    })();
    return () => { alive = false; clearInterval(timer); off?.(); engine?.dispose(); };
  }, []);
  return (
    <div ref={host} style={{ position: 'absolute', inset: 0 }}>
      <canvas ref={canvas} className="gl" aria-label="Your team as light: ATLAS is the central orb; the four specialists orbit it, and particles flow to whoever is working." />
      {fallback && <div className="fallback" />}
      <div ref={tags} className="tags" />
    </div>
  );
}

/* ---------------- hero ---------------- */
const LIVE: Record<string, [string, string, boolean]> = {
  planning: ['ATLAS is planning', '#b6a4ff', true], running: ['Live', '#29d8f2', true], paused: ['Paused', '#ffc046', false],
  completed: ['Complete', '#3ff0a8', false], failed: ['Stopped', '#ff4d6d', false], cancelled: ['Cancelled', '#8f8bb3', false],
};

function Count({ to, dec = 0 }: { to: number; dec?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const from = useRef(0);
  useEffect(() => {
    const a = from.current, t0 = performance.now(); let raf = 0;
    const run = (now: number) => { const k = Math.min(1, (now - t0) / 700), e = 1 - Math.pow(1 - k, 3); if (ref.current) ref.current.textContent = (a + (to - a) * e).toFixed(dec); if (k < 1) raf = requestAnimationFrame(run); else from.current = to; };
    raf = requestAnimationFrame(run); return () => cancelAnimationFrame(raf);
  }, [to, dec]);
  return <span ref={ref}>{to.toFixed(dec)}</span>;
}

function Composer({ onDone, compact }: { onDone?: () => void; compact?: boolean }) {
  const [brief, setBrief] = useState('');
  const [budget, setBudget] = useState('5');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { const r = await api<{ id: string }>('/api/missions', { body: { brief, budgetUsd: Number(budget) } }); await refreshMissions(); await loadMission(r.id); setBrief(''); onDone?.(); }
    catch (x) { setErr((x as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <form className="composer glass" onSubmit={go}>
      <div className="field"><label htmlFor="brief">{compact ? 'New mission' : 'What should your team do?'}</label>
        <textarea id="brief" className="input" required minLength={10} value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="Build a premium website for my physiotherapy client and prepare a marketing strategy." /></div>
      <div className="row">
        <span className="budget"><label htmlFor="budget">Budget $</label><input id="budget" className="input" type="number" min="0.5" max="1000" step="0.5" value={budget} onChange={(e) => setBudget(e.target.value)} /></span>
        <button className="btn prime" type="submit" disabled={busy}>{busy ? 'Starting…' : 'Launch mission'}</button>
        {onDone && <button className="btn" type="button" onClick={onDone}>Cancel</button>}
      </div>
      {err && <div className="err-msg" role="alert">{err}</div>}
    </form>
  );
}

function Hero() {
  const mission = useStore((s) => s.mission);
  const missions = useStore((s) => s.missions);
  const files = useStore((s) => s.files);
  const spend = useStore((s) => s.spend);
  const unpriced = useStore((s) => s.unpriced);
  const setup = useStore((s) => s.setup);
  const [composing, setComposing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const notReady = setup ? setup.agents.filter((a) => !a.configured) : [];
  const banner = (notReady.length > 0 || setup?.sandbox.detail) && (
    <div className="banner glass" role="status">
      <span>{notReady.length > 0 ? <><b>{notReady.length === 5 ? 'Connect a model to start.' : `${notReady.map((a) => a.id.toUpperCase()).join(', ')} need a model.`}</b> Agents without a model stay offline.</> : <><b>Sandbox:</b> {setup?.sandbox.detail}</>}</span>
      {notReady.length > 0 && <a className="btn sm" href="#workforce">Open Workforce</a>}
    </div>
  );
  if (!mission || composing) {
    return (
      <div className="hero">
        <span className="live glass" style={{ ['--c' as any]: '#8f8bb3' }}><i /><span className="eyebrow" style={{ color: 'var(--text)' }}>{mission ? 'New mission' : 'Ready'}</span></span>
        <h1><span className="gx">Give your team</span><br />a mission</h1>
        <p>ATLAS plans the work, the specialists run it on their own isolated computers, and you watch it happen here.</p>
        <div style={{ display: 'grid', gap: 10 }}>{banner}<Composer compact={!!mission} onDone={mission ? () => setComposing(false) : undefined} /></div>
      </div>
    );
  }
  const total = mission.tasks.length;
  const done = mission.tasks.filter((t) => t.status === 'completed').length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const [label, c, on] = LIVE[mission.status] ?? ['', '#8f8bb3', false];
  const nFiles = files.filter((f) => !f.dir).length;
  const control = async (action: 'pause' | 'resume' | 'cancel') => {
    setBusy(true); setErr(null);
    try { await api(`/api/missions/${mission.id}/${action}`, { body: {} }); await loadMission(mission.id, true); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="hero">
      <div className="hero-row">
        <span className={`live glass${on ? ' on' : ''}`} style={{ ['--c' as any]: c }}><i /><span className="eyebrow" style={{ color: 'var(--text)' }}>{label}</span></span>
        {missions.length > 1 && (
          <select className="input" style={{ width: 'auto', padding: '6px 10px', borderRadius: 999, fontSize: 12 }} aria-label="Switch mission" value={mission.id} onChange={(e) => loadMission(e.target.value)}>
            {missions.map((m) => <option key={m.id} value={m.id}>{new Date(m.createdAt).toLocaleDateString()} · {m.brief.slice(0, 48)}</option>)}
          </select>
        )}
      </div>
      <h1 className={mission.brief.length > 70 ? 'long' : ''}><span className="gx">{mission.brief}</span></h1>
      {mission.error && <p className="err-msg" role="alert">{mission.error}</p>}
      <div className="stats">
        <div className="stat glass"><div className="eyebrow">Progress</div><div className="v"><Count to={pct} /><small>%</small></div><div className="prog"><i style={{ width: `${pct}%` }} /></div></div>
        <div className="stat glass"><div className="eyebrow">Tasks</div><div className="v"><Count to={done} /><small> / {total || '–'}</small></div></div>
        <div className="stat glass"><div className="eyebrow">Files</div><div className="v"><Count to={nFiles} /></div></div>
        <div className="stat glass" title={unpriced ? 'Some calls used a model without a known price; their cost is not included.' : ''}><div className="eyebrow">Spend{unpriced ? ' *' : ''}</div><div className="v"><small>$</small><Count to={Math.max(spend, mission.spentUsd)} dec={2} /><small> / {mission.budgetUsd}</small></div></div>
      </div>
      <div className="hero-row">
        {mission.status === 'running' && <button className="btn" type="button" disabled={busy} onClick={() => control('pause')}>Pause</button>}
        {mission.status === 'paused' && <button className="btn prime" type="button" disabled={busy} onClick={() => control('resume')}>Resume</button>}
        {['planning', 'running', 'paused'].includes(mission.status) && <button className="btn danger" type="button" disabled={busy} onClick={() => control('cancel')}>Cancel</button>}
        <button className="btn" type="button" onClick={() => setComposing(true)}>New mission</button>
        {err && <span className="err-msg" role="alert">{err}</span>}
      </div>
      {banner && <div style={{ marginTop: 10 }}>{banner}</div>}
    </div>
  );
}

/* ---------------- feed ---------------- */
function Feed() {
  const feed = useStore((s) => s.feed);
  const mission = useStore((s) => s.mission);
  useTick(1000);
  return (
    <aside className="feed glass" aria-label="Live activity">
      <header><span className="eyebrow">Live activity</span><span className="eyebrow" style={{ color: 'var(--text)' }}>{mission ? elapsed(mission.createdAt, ['completed', 'failed', 'cancelled'].includes(mission.status) ? mission.updatedAt : null) : ''}</span></header>
      {feed.length === 0 ? <div className="none">Events from your team stream in here as they happen.</div> : (
        <ol aria-live="polite">
          {feed.slice(0, 9).map((f) => {
            const c = f.kind === 'err' ? '#ff4d6d' : f.kind === 'warn' ? '#ffc046' : f.kind === 'you' ? '#ffffff' : color(f.agentId);
            return <li key={f.key} style={{ ['--c' as any]: c }}><i /><div><b>{f.kind === 'you' ? 'YOU' : f.agentId ? AGENT_PROFILES[f.agentId].name : 'NEXUS'}</b><span>{f.text}</span></div><time>{new Date(f.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time></li>;
          })}
        </ol>
      )}
    </aside>
  );
}

/* ---------------- approval & report ---------------- */
function Approval() {
  const mission = useStore((s) => s.mission);
  const ap = mission?.approvals.find((a) => a.status === 'pending');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!ap) return null;
  const decide = async (decision: 'approve' | 'reject') => {
    setBusy(true); setErr(null);
    try { await api(`/api/approvals/${ap.id}/decide`, { body: { decision, note: note || undefined } }); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  const details = Object.entries(ap.payload ?? {}).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n');
  return (
    <div className="ask" role="dialog" aria-labelledby="ask-t"><div>
      <div className="eyebrow">{AGENT_PROFILES[ap.agentId].name} needs your approval · {ap.action.replace('_', ' ')}</div>
      <h3 id="ask-t">{ap.summary}</h3>
      <p>Nothing leaves the company until you decide. The rest of the team keeps working.</p>
      {details && <pre>{details}</pre>}
      <div className="field" style={{ marginBottom: 12 }}><label htmlFor="ap-note">Note to {AGENT_PROFILES[ap.agentId].name} (optional)</label><input id="ap-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <div className="row"><button className="go" type="button" disabled={busy} onClick={() => decide('approve')}>Approve</button><button className="btn" type="button" disabled={busy} onClick={() => decide('reject')}>Decline</button></div>
      {err && <div className="err-msg" role="alert" style={{ marginTop: 8 }}>{err}</div>}
    </div></div>
  );
}

function Done() {
  const mission = useStore((s) => s.mission);
  const open = useStore((s) => s.reportOpen);
  if (!open || mission?.status !== 'completed') return null;
  return (
    <div className="done-card glass" role="dialog" aria-labelledby="done-t">
      <div className="eyebrow" style={{ color: 'var(--mint)' }}>Mission complete · ATLAS</div>
      <h2 id="done-t" className="gx">Ready for review</h2>
      {mission.report && <div className="report">{mission.report}</div>}
      <div className="row"><button className="btn" type="button" onClick={() => setReportOpen(false)}>Close</button><a className="btn prime" href="#library" onClick={() => setReportOpen(false)}>Open deliverables</a></div>
    </div>
  );
}

/* ---------------- team ---------------- */
function Screen({ id, a }: { id: AgentId; a: AgentLive }) {
  // An agent with a browser shows its latest real frame; others show their terminal.
  if (a.frame && a.state !== 'offline') return <div className="scr"><div className="bar"><span className="u">{a.url ?? ''}</span></div><img src={a.frame} alt={`${AGENT_PROFILES[id].name}'s browser`} /></div>;
  if (a.lines.length && a.state !== 'offline') {
    const ls = a.lines.slice(-9);
    return <div className="scr"><pre>{ls.map((l, i) => <span key={i} className={l.includes('✓') || l.includes('# pass') ? 'ok' : l.startsWith('✗') || l.includes('not ok') || l.includes('# fail 1') ? 'er' : l.startsWith('$') ? 'cm' : l.startsWith('  ') ? 'dm' : ''}>{l + '\n'}</span>)}{['thinking', 'working'].includes(a.state) && <span className="caret" style={{ color: AGENT_PROFILES[id].color }} />}</pre></div>;
  }
  if (a.frame) return <div className="scr"><div className="bar"><span className="u">{a.url ?? ''}</span></div><img src={a.frame} alt="" /></div>;
  return <div className="scr"><div className="idle" style={{ ['--c' as any]: AGENT_PROFILES[id].color }}><div><b>{AGENT_PROFILES[id].glyph}</b>{a.label}</div></div></div>;
}

function Wave({ id }: { id: AgentId }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const cv = ref.current; if (!cv || document.hidden) return;
      const x = cv.getContext('2d')!, w = cv.width, h = cv.height, t = now / 1000, a = getState().agents[id];
      const amp = activityOf(a), col = a.state === 'error' ? '#ff4d6d' : a.state === 'waiting' ? '#ffc046' : AGENT_PROFILES[id].color;
      x.clearRect(0, 0, w, h);
      for (let L = 0; L < 3; L++) {
        x.beginPath();
        for (let i = 0; i <= w; i += 4) { const k = i / w, env = Math.sin(k * Math.PI); const y = h / 2 + env * h * 0.38 * (amp * 0.9 + 0.04) * Math.sin(k * (8 + L * 3) + t * (2.2 + L * 0.9) + L) * (L === 0 ? 1 : 0.55); i ? x.lineTo(i, y) : x.moveTo(i, y); }
        x.strokeStyle = col; x.globalAlpha = L === 0 ? 0.95 : 0.35; x.lineWidth = L === 0 ? 2.4 : 1.4; x.shadowColor = col; x.shadowBlur = L === 0 ? 12 : 0; x.stroke();
      }
      x.globalAlpha = 1; x.shadowBlur = 0;
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [id]);
  return <canvas ref={ref} className="wave" width={400} height={88} aria-hidden="true" />;
}

function AgentCard({ id }: { id: AgentId }) {
  const a = useStore((s) => s.agents[id]);
  const failed = useStore((s) => s.mission?.tasks.find((t) => t.agentId === id && t.status === 'failed'));
  const ref = useRef<HTMLElement>(null);
  const [busy, setBusy] = useState(false);
  const cls = ({ thinking: 'active', working: 'active', browsing: 'active', waiting: 'waiting', error: 'error', done: 'done', idle: '', offline: 'offline' } as const)[a.state];
  const tilt = (e: React.PointerEvent) => { if (e.pointerType !== 'mouse' || !ref.current) return; const r = ref.current.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5; ref.current.style.transform = `perspective(900px) rotateY(${x * 8}deg) rotateX(${-y * 8}deg) translateY(-4px)`; };
  const retry = async () => { if (!failed) return; setBusy(true); try { await api(`/api/tasks/${failed.id}/retry`, { body: {} }); } finally { setBusy(false); } };
  return (
    <article ref={ref} data-agent={id} className={`agent ${cls}`} style={{ ['--c' as any]: AGENT_PROFILES[id].color }} onPointerMove={tilt} onPointerLeave={() => { if (ref.current) ref.current.style.transform = ''; }}>
      <div className="in">
        <div className="ah"><span className="orb" /><div><h3>{AGENT_PROFILES[id].name}</h3><p>{AGENT_PROFILES[id].role}</p></div><span className="state" style={{ ['--sc' as any]: SC[a.state] }} title={a.label}>{a.label}</span></div>
        <Wave id={id} />
        <div className="mini"><Screen id={id} a={a} /></div>
        {a.state === 'error' && a.detail && <div className="detail">{a.detail}</div>}
        {failed && <div className="act"><button className="btn sm warn" type="button" disabled={busy} onClick={retry}>Retry {failed.key}</button></div>}
        {a.state === 'offline' && <div className="act"><a className="btn sm" href="#workforce">Connect a model</a></div>}
      </div>
    </article>
  );
}

/* ---------------- flow ---------------- */
function Flow() {
  const mission = useStore((s) => s.mission);
  const summary = useStore((s) => s.planSummary);
  useTick(1000);
  const [busy, setBusy] = useState<string | null>(null);
  if (!mission) return null;
  // Specialist tasks in plan order, ATLAS's final report last.
  const tasks = [...mission.tasks].sort((x, y) => Number(x.key === 'R') - Number(y.key === 'R'));
  const retry = async (id: string) => { setBusy(id); try { await api(`/api/tasks/${id}/retry`, { body: {} }); } finally { setBusy(null); } };
  return (
    <section id="flow">
      <div className="sec-h"><div><div className="eyebrow">Mission flow</div><h2>How the work is moving</h2></div><span>{tasks.length ? `${tasks.filter((t) => t.status === 'completed').length} of ${tasks.length} tasks done` : 'ATLAS is planning the work.'}</span></div>
      <div className="flow glass">
        {summary && <p className="plan-sum">{summary}</p>}
        {tasks.length === 0 ? <div className="empty">The plan appears here as soon as ATLAS finishes it.</div> : tasks.map((t) => {
          const waiting = t.status === 'blocked' && t.deps.length ? `waits for ${t.deps.join(', ')}` : t.status === 'waiting_approval' ? 'needs you' : t.status.replace('_', ' ');
          const c = t.status === 'failed' ? '#ff4d6d' : t.status === 'waiting_approval' ? '#ffc046' : color(t.agentId);
          const sc = t.status === 'completed' ? '#3ff0a8' : t.status === 'failed' ? '#ff4d6d' : t.status === 'waiting_approval' ? '#ffc046' : t.status === 'running' ? color(t.agentId) : '';
          return (
            <div key={t.id} className={`trow ${t.status}`} style={{ ['--c' as any]: c }}>
              <div className="nm"><i /><div><b title={t.description}>{t.title}</b><small>{t.key} · {AGENT_PROFILES[t.agentId].name}</small></div></div>
              <div className="track" role="progressbar" aria-label={`${t.title}: ${t.status}`} aria-valuetext={t.status}><span className="f" /></div>
              <div className="st" style={{ ['--sc' as any]: sc }}>{t.startedAt && <span style={{ color: 'var(--faint)' }}>{elapsed(t.startedAt, t.finishedAt)}</span>}{waiting}{t.status === 'failed' && <button className="btn sm warn" type="button" disabled={busy === t.id} onClick={() => retry(t.id)}>Retry</button>}</div>
              {t.status === 'failed' && t.error && <div className="why">{t.error}</div>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ---------------- page ---------------- */
export default function Command() {
  const mission = useStore((s) => s.mission);
  const files = useStore((s) => s.files);
  const [open, setOpen] = useState<string | null>(null);
  const list = useMemo(() => files.filter((f) => !f.dir).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')), [files]);
  const hasSite = list.some((f) => f.path === 'site/index.html' || f.path === 'index.html');
  return (
    <>
      <section className="stage" id="command">
        <Stage />
        <Hero />
        <Feed />
        <Approval />
        <Done />
      </section>
      <main className="wrap gutter">
        <section id="team">
          <div className="sec-h"><div><div className="eyebrow">Your team</div><h2>Five specialists, one mission</h2></div><span>Borders light up while an agent works. Each wave is its live activity.</span></div>
          <div className="team">{AGENT_IDS.map((id) => <AgentCard key={id} id={id} />)}</div>
        </section>
        <Flow />
        {mission && (
          <section id="deliverables">
            <div className="sec-h"><div><div className="eyebrow">Library</div><h2>Deliverables</h2></div><span style={{ display: 'flex', gap: 10, alignItems: 'center' }}>{list.length ? `${list.length} files` : 'Files appear here the moment they’re written.'}{hasSite && <a className="btn sm prime" href={`/preview/${mission.projectId}/${list.some((f) => f.path === 'site/index.html') ? 'site/' : ''}`} target="_blank" rel="noreferrer">Open site preview</a>}</span></div>
            <FileGrid files={list.slice(0, 12)} onOpen={setOpen} />
          </section>
        )}
      </main>
      {open && mission && <FileDrawer projectId={mission.projectId} path={open} onClose={() => setOpen(null)} />}
    </>
  );
}
