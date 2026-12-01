'use client';
import { AGENT_PROFILES } from '@nexus/shared';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { FileRow } from '@/lib/store';

const CODE = '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13 6l-2 12"/>';
const ICON: Record<string, string> = {
  md: '<path d="M5 3h9l5 5v13H5z"/><path d="M14 3v5h5M8 13h8M8 17h6"/>', txt: '<path d="M5 3h9l5 5v13H5z"/><path d="M14 3v5h5M8 13h8M8 17h6"/>',
  html: CODE, css: CODE, js: CODE, ts: CODE, mjs: CODE, json: CODE,
  png: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/>',
  jpg: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/>',
  csv: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M4 15h16M10 4v16"/>',
};
const isImage = (p: string) => /\.(png|jpe?g|gif|webp)$/i.test(p);
const ago = (iso: string | null) => { if (!iso) return ''; const s = (Date.now() - Date.parse(iso)) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : new Date(iso).toLocaleDateString(); };

export function FileGrid({ files, onOpen }: { files: FileRow[]; onOpen: (path: string) => void }) {
  if (!files.length) return <div className="empty">Nothing written yet.</div>;
  return (
    <div className="files">
      {files.map((f) => {
        const ext = f.path.split('.').pop()!.toLowerCase();
        const c = (f.agentId && (AGENT_PROFILES as any)[f.agentId]?.color) || '#a29fc4';
        return (
          <button key={f.path} type="button" className="file glass" style={{ ['--c' as any]: c }} onClick={() => onOpen(f.path)}>
            <span className="ic"><svg viewBox="0 0 24 24" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: ICON[ext] ?? ICON.md }} /></span>
            <div><b title={f.path}>{f.path}</b><small>{f.agentId ? AGENT_PROFILES[f.agentId as keyof typeof AGENT_PROFILES]?.name : 'Sandbox'}{f.version ? ` · v${f.version}` : ''} · {ago(f.updatedAt)}</small></div>
          </button>
        );
      })}
    </div>
  );
}

export function FileDrawer({ projectId, path, onClose }: { projectId: string; path: string; onClose: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [versions, setVersions] = useState<{ version: number; agent_id: string; created_at: string }[]>([]);
  const [version, setVersion] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const src = `/api/projects/${projectId}/file?path=${encodeURIComponent(path)}${version ? `&version=${version}` : ''}`;
  useEffect(() => { api(`/api/projects/${projectId}/history?path=${encodeURIComponent(path)}`).then(setVersions).catch(() => setVersions([])); }, [projectId, path]);
  useEffect(() => {
    if (isImage(path)) return;
    setText(null); setErr(null);
    fetch(src, { credentials: 'same-origin' }).then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Could not open (${r.status})`); setText(await r.text()); }).catch((e) => setErr(e.message));
  }, [src, path]);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer glass" role="dialog" aria-label={path}>
        <header><h3>{path}</h3><button className="btn sm" type="button" onClick={onClose}>Close</button></header>
        {versions.length > 1 && <div className="versions">{versions.map((v) => <button key={v.version} type="button" className="btn sm" aria-pressed={(version ?? versions[0].version) === v.version} style={(version ?? versions[0].version) === v.version ? { background: 'rgba(139,107,255,.3)' } : undefined} onClick={() => setVersion(v.version === versions[0].version ? null : v.version)}>v{v.version} · {v.agent_id?.toUpperCase()}</button>)}</div>}
        {err && <div className="err-msg">{err}</div>}
        {isImage(path) ? <img src={src} alt={path} /> : <pre>{text ?? 'Loading…'}</pre>}
      </aside>
    </>
  );
}
