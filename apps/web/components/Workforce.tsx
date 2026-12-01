'use client';
import { AGENT_PROFILES, PROVIDER_LABELS, type AgentConfigView, type CredentialView, type ProviderKind } from '@nexus/shared';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { refreshSetup, useStore } from '@/lib/store';

const PROVIDERS = Object.keys(PROVIDER_LABELS) as ProviderKind[];
const SUGGEST: Record<ProviderKind, string[]> = {
  anthropic: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  openai: [], gemini: ['gemini-2.5-pro', 'gemini-2.5-flash'], ollama: ['llama3.1', 'qwen2.5-coder'],
};

function AgentRow({ a, creds }: { a: AgentConfigView; creds: CredentialView[] }) {
  const [credentialId, setCred] = useState(a.credentialId ?? '');
  const [model, setModel] = useState(a.model ?? '');
  const [effort, setEffort] = useState(a.effort ?? '');
  const [maxSteps, setSteps] = useState(a.maxSteps);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const provider = creds.find((c) => c.id === credentialId)?.provider;
  // Ask the provider which models it has (Ollama's installed models, Groq/OpenAI-compatible catalogs).
  const [found, setFound] = useState<string[]>([]);
  useEffect(() => {
    setFound([]);
    if (!credentialId) return;
    let live = true;
    api<{ models: string[] }>(`/api/credentials/${credentialId}/models`).then((r) => { if (live) setFound(r.models ?? []); }).catch(() => {});
    return () => { live = false; };
  }, [credentialId]);
  const suggestions = Array.from(new Set([...found, ...(provider ? SUGGEST[provider] : [])]));
  const save = async () => {
    setMsg(null);
    try {
      await api(`/api/agents/${a.id}`, { method: 'PATCH', body: { credentialId: credentialId || null, model: model || null, effort: provider === 'anthropic' && effort ? effort : null, maxSteps } });
      await refreshSetup(); setMsg({ ok: true, text: 'Saved' });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  };
  return (
    <div className="cfg" style={{ ['--c' as any]: AGENT_PROFILES[a.id].color }}>
      <span className="orb" style={{ width: 38, height: 38 }} />
      <div><h3>{a.name}</h3><p>{a.role} · <span className={a.configured ? 'chip-ok' : 'chip-warn'}>{a.configured ? 'Ready' : 'Setup needed'}</span></p></div>
      <div className="fields" style={{ gridColumn: '1/-1' }}>
        <div className="field"><label htmlFor={`c-${a.id}`}>Connection</label>
          <select id={`c-${a.id}`} className="input" value={credentialId} onChange={(e) => setCred(e.target.value)}>
            <option value="">None</option>
            {creds.map((c) => <option key={c.id} value={c.id}>{c.label} ({PROVIDER_LABELS[c.provider]})</option>)}
          </select></div>
        <div className="field"><label htmlFor={`m-${a.id}`}>Model</label>
          <input id={`m-${a.id}`} className="input" list={`ml-${a.id}`} value={model} onChange={(e) => setModel(e.target.value)} placeholder={provider ? (suggestions[0] ?? 'model id') : 'choose a connection'} />
          <datalist id={`ml-${a.id}`}>{suggestions.map((m) => <option key={m} value={m} />)}</datalist></div>
        <div className="field"><label htmlFor={`e-${a.id}`}>Effort</label>
          <select id={`e-${a.id}`} className="input" value={effort} onChange={(e) => setEffort(e.target.value)} disabled={provider !== 'anthropic'} title={provider !== 'anthropic' ? 'Effort applies to Anthropic models' : ''}>
            <option value="">Default</option>{['low', 'medium', 'high', 'xhigh', 'max'].map((x) => <option key={x}>{x}</option>)}
          </select></div>
        <div className="field"><label htmlFor={`s-${a.id}`}>Max steps</label><input id={`s-${a.id}`} className="input" type="number" min={3} max={200} value={maxSteps} onChange={(e) => setSteps(Number(e.target.value))} /></div>
      </div>
      <div className="meta">
        <span>{a.stats.completed} done · {a.stats.failed} failed · {a.stats.active} active</span>
        <span>{a.stats.tokens.toLocaleString()} tokens · ${a.stats.costUsd.toFixed(2)}</span>
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>{msg && <span className={msg.ok ? 'ok-msg' : 'err-msg'}>{msg.text}</span>}<button className="btn sm prime" type="button" onClick={save}>Save</button></span>
      </div>
    </div>
  );
}

function Credentials({ creds, reload }: { creds: CredentialView[]; reload: () => void }) {
  const [provider, setProvider] = useState<ProviderKind>('anthropic');
  const [err, setErr] = useState<string | null>(null);
  const [tests, setTests] = useState<Record<string, string>>({});
  const add = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(null);
    const f = new FormData(e.currentTarget);
    try {
      await api('/api/credentials', { body: { provider, label: f.get('label'), baseUrl: (f.get('baseUrl') as string) || null, apiKey: (f.get('apiKey') as string) || null } });
      (e.target as HTMLFormElement).reset(); reload();
    } catch (x) { setErr((x as Error).message); }
  };
  const test = async (c: CredentialView) => {
    const model = (document.getElementById(`tm-${c.id}`) as HTMLInputElement | null)?.value.trim();
    if (!model) { setTests((t) => ({ ...t, [c.id]: 'Enter a model id to test' })); return; }
    setTests((t) => ({ ...t, [c.id]: 'Testing…' }));
    type T = { ok: boolean; reply?: string; error?: string };
    const r = await api<T>(`/api/credentials/${c.id}/test`, { body: { model } }).catch((e): T => ({ ok: false, error: e.message }));
    setTests((t) => ({ ...t, [c.id]: r.ok ? `Connected · replied “${r.reply}”` : `Failed: ${r.error}` }));
  };
  const remove = async (c: CredentialView) => { await api(`/api/credentials/${c.id}`, { method: 'DELETE' }).catch((e) => setErr(e.message)); reload(); };
  return (
    <div className="panel glass">
      <h2>Model connections</h2>
      <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>Keys are encrypted on the server and never sent back to the browser.</p>
      <div className="creds">
        {creds.length === 0 && <div className="empty">No connections yet. Add one below.</div>}
        {creds.map((c) => (
          <div className="cred" key={c.id}>
            <div><b>{c.label}</b><small>{PROVIDER_LABELS[c.provider]}{c.baseUrl ? ` · ${c.baseUrl}` : ''}{c.secretHint ? ` · key ${c.secretHint}` : ''}</small>{tests[c.id] && <div className={tests[c.id].startsWith('Connected') ? 'ok-msg' : 'err-msg'} style={{ fontSize: 12, marginTop: 4 }}>{tests[c.id]}</div>}</div>
            <div className="row"><input id={`tm-${c.id}`} className="input" style={{ width: 150, padding: '6px 10px' }} placeholder="model to test" aria-label="Model to test" defaultValue={SUGGEST[c.provider][0] ?? ''} /><button className="btn sm" type="button" onClick={() => test(c)}>Test</button><button className="btn sm danger" type="button" onClick={() => remove(c)}>Remove</button></div>
          </div>
        ))}
      </div>
      <form onSubmit={add} style={{ display: 'grid', gap: 10 }}>
        <div className="form-grid">
          <div className="field"><label htmlFor="np">Provider</label><select id="np" className="input" value={provider} onChange={(e) => setProvider(e.target.value as ProviderKind)}>{PROVIDERS.map((p) => <option key={p} value={p}>{PROVIDER_LABELS[p]}</option>)}</select></div>
          <div className="field"><label htmlFor="nl">Name</label><input id="nl" name="label" className="input" required placeholder={`${PROVIDER_LABELS[provider]} key`} /></div>
          <div className="field"><label htmlFor="nk">API key{provider === 'ollama' ? ' (optional)' : ''}</label><input id="nk" name="apiKey" className="input" type="password" autoComplete="off" required={provider !== 'ollama'} /></div>
          <div className="field"><label htmlFor="nb">Base URL (optional)</label><input id="nb" name="baseUrl" className="input" type="url" placeholder={provider === 'ollama' ? 'http://127.0.0.1:11434/v1' : provider === 'openai' ? 'https://api.openai.com/v1' : 'default'} /></div>
        </div>
        {err && <div className="err-msg">{err}</div>}
        <div><button className="btn prime" type="submit">Add connection</button></div>
      </form>
    </div>
  );
}

export default function Workforce() {
  const agents = useStore((s) => s.agentsCfg);
  const setup = useStore((s) => s.setup);
  const [creds, setCreds] = useState<CredentialView[]>([]);
  const reload = () => { api<CredentialView[]>('/api/credentials').then(setCreds).catch(() => {}); void refreshSetup(); };
  useEffect(reload, []);
  return (
    <>
      <div className="page-bg" />
      <main className="page gutter">
        <div><div className="eyebrow">Workforce</div><h1 className="gx">Your agents and their models</h1></div>
        {setup && (
          <div className="sandbox" aria-label="Sandbox health">
            <span className={setup.sandbox.docker ? 'chip-ok' : 'chip-warn'}>Docker {setup.sandbox.docker ? 'ready' : 'unavailable'}</span>
            <span className={setup.sandbox.execImage ? 'chip-ok' : 'chip-warn'}>Agent computers {setup.sandbox.execImage ? 'ready' : 'missing image'}</span>
            <span className={setup.sandbox.browserImage ? 'chip-ok' : 'chip-warn'}>Browser {setup.sandbox.browserImage ? 'ready' : 'missing image'}</span>
            <span className={setup.sandbox.egress ? 'chip-ok' : 'chip-warn'}>Web gateway {setup.sandbox.egress ? 'ready' : 'off'}</span>
            {setup.sandbox.detail && <span className="chip-warn">{setup.sandbox.detail}</span>}
          </div>
        )}
        <div className="grid2">
          <div className="panel glass">
            <h2>Agents</h2>
            {agents.map((a) => <AgentRow key={`${a.id}-${a.credentialId}-${a.model}`} a={a} creds={creds} />)}
          </div>
          <Credentials creds={creds} reload={reload} />
        </div>
      </main>
    </>
  );
}
