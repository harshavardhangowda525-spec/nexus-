'use client';
import { AGENT_IDS, AGENT_PROFILES } from '@nexus/shared';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

interface Data {
  days: number;
  tasks: { agent_id: string; status: string; secs: number | null }[];
  usage: { agent_id: string; model: string; input_tokens: number; output_tokens: number; cost: number; priced: boolean; calls: number }[];
  missions: { status: string; n: number }[];
  errors: { agent_id: string; message: string; created_at: string }[];
  busy: { agent_id: string; secs: number }[];
}
const dur = (s: number) => (s < 60 ? `${Math.round(s)}s` : s < 3600 ? `${Math.floor(s / 60)}m ${Math.round(s % 60)}s` : `${(s / 3600).toFixed(1)}h`);

export default function Insights() {
  const [d, setD] = useState<Data | null>(null);
  const [days, setDays] = useState(30);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api<Data>(`/api/insights?days=${days}`).then(setD).catch((e) => setErr(e.message)); }, [days]);
  const done = d?.tasks.filter((t) => t.status === 'completed') ?? [];
  const failed = d?.tasks.filter((t) => t.status === 'failed').length ?? 0;
  const finished = done.length + failed;
  const secs = done.map((t) => t.secs ?? 0).sort((a, b) => a - b);
  const median = secs.length ? secs[Math.floor(secs.length / 2)] : 0;
  const tokens = d?.usage.reduce((s, u) => s + u.input_tokens + u.output_tokens, 0) ?? 0;
  const cost = d?.usage.reduce((s, u) => s + u.cost, 0) ?? 0;
  const unpriced = d?.usage.filter((u) => !u.priced).reduce((s, u) => s + u.calls, 0) ?? 0;
  const busyMax = Math.max(1, ...(d?.busy.map((b) => b.secs) ?? [1]));
  return (
    <>
      <div className="page-bg" />
      <main className="page gutter">
        <div className="sec-h" style={{ margin: 0 }}><div><div className="eyebrow">Insights</div><h1 className="gx">How your team is performing</h1></div>
          <select className="input" style={{ width: 'auto' }} aria-label="Time window" value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select></div>
        {err && <div className="err-msg">{err}</div>}
        {d && (
          <>
            <div className="tiles">
              <div className="tile glass"><div className="eyebrow">Tasks completed</div><div className="v">{done.length}</div><div className="s">{finished ? `${Math.round((done.length / finished) * 100)}% succeeded` : 'No finished tasks yet'}</div></div>
              <div className="tile glass"><div className="eyebrow">Median task time</div><div className="v">{secs.length ? dur(median) : '–'}</div><div className="s">{secs.length ? `slowest ${dur(secs[secs.length - 1])}` : ''}</div></div>
              <div className="tile glass"><div className="eyebrow">Tokens</div><div className="v">{tokens >= 1e6 ? `${(tokens / 1e6).toFixed(2)}M` : tokens.toLocaleString()}</div><div className="s">{d.usage.reduce((s, u) => s + u.calls, 0)} model calls</div></div>
              <div className="tile glass"><div className="eyebrow">Estimated cost</div><div className="v">${cost.toFixed(2)}</div><div className="s">{unpriced ? `${unpriced} calls on unpriced models not included` : 'Based on list prices'}</div></div>
              <div className="tile glass"><div className="eyebrow">Missions</div><div className="v">{d.missions.reduce((s, m) => s + m.n, 0)}</div><div className="s">{d.missions.map((m) => `${m.n} ${m.status}`).join(' · ') || 'None yet'}</div></div>
            </div>
            <div className="grid2">
              <div className="panel glass"><h2>Time spent working, by agent</h2>
                <div className="bars">{AGENT_IDS.map((id) => { const b = d.busy.find((x) => x.agent_id === id)?.secs ?? 0; const u = d.usage.filter((x) => x.agent_id === id); const tk = u.reduce((s, x) => s + x.input_tokens + x.output_tokens, 0);
                  return <div key={id} className="bar-row" style={{ ['--c' as any]: AGENT_PROFILES[id].color }}><span style={{ fontWeight: 600 }}>{AGENT_PROFILES[id].name}</span><span className="tr"><i style={{ width: `${(b / busyMax) * 100}%` }} /></span><span className="n">{dur(b)} · {tk.toLocaleString()} tok</span></div>; })}</div>
              </div>
              <div className="panel glass"><h2>Recent errors</h2>
                {d.errors.length === 0 ? <div className="empty">No errors.</div> : <div className="errlist">{d.errors.map((e, i) => <div key={i}><b style={{ color: (AGENT_PROFILES as any)[e.agent_id]?.color }}>{e.agent_id?.toUpperCase()}</b> · {e.message}<div style={{ color: 'var(--faint)', fontSize: 11, marginTop: 4 }}>{new Date(e.created_at).toLocaleString()}</div></div>)}</div>}
              </div>
            </div>
          </>
        )}
      </main>
    </>
  );
}
