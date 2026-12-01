'use client';
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import type { FileRow } from '@/lib/store';
import { FileDrawer, FileGrid } from './files';

interface Project { id: string; name: string; description: string; created_at: string; missions: number; last_status: string | null; files: number }

export default function Library() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [files, setFiles] = useState<FileRow[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => { api<Project[]>('/api/projects').then((p) => { setProjects(p); setSel((s) => s ?? p[0]?.id ?? null); }).catch(() => {}); }, []);
  useEffect(() => { if (sel) api<FileRow[]>(`/api/projects/${sel}/files`).then(setFiles).catch(() => setFiles([])); }, [sel]);
  const list = useMemo(() => files.filter((f) => !f.dir && f.path.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.path.localeCompare(b.path)), [files, q]);
  const p = projects.find((x) => x.id === sel);
  const site = files.some((f) => f.path === 'site/index.html') ? 'site/' : files.some((f) => f.path === 'index.html') ? '' : null;
  return (
    <>
      <div className="page-bg" />
      <main className="page gutter">
        <div><div className="eyebrow">Library</div><h1 className="gx">Projects and deliverables</h1></div>
        {projects.length === 0 ? <div className="empty">No projects yet. Each mission creates one.</div> : (
          <div className="grid2" style={{ gridTemplateColumns: 'minmax(0,280px) minmax(0,1fr)' }}>
            <div className="panel glass" style={{ gap: 8 }}>
              <h2>Projects</h2>
              {projects.map((x) => (
                <button key={x.id} type="button" className="cred" style={{ textAlign: 'left', cursor: 'pointer', borderColor: x.id === sel ? 'var(--line-hi)' : undefined, background: x.id === sel ? 'rgba(139,107,255,.12)' : undefined }} onClick={() => setSel(x.id)}>
                  <div><b>{x.name}</b><small>{x.files} files · {x.missions} mission{x.missions === 1 ? '' : 's'}{x.last_status ? ` · ${x.last_status}` : ''}</small></div>
                </button>
              ))}
            </div>
            <div className="panel glass">
              <div className="sec-h" style={{ margin: 0 }}><div><h2>{p?.name}</h2></div>
                <span style={{ display: 'flex', gap: 8 }}><input className="input" style={{ width: 200, padding: '7px 12px' }} placeholder="Filter files" aria-label="Filter files" value={q} onChange={(e) => setQ(e.target.value)} />{site !== null && sel && <a className="btn prime sm" href={`/preview/${sel}/${site}`} target="_blank" rel="noreferrer">Open site preview</a>}</span></div>
              <FileGrid files={list} onOpen={setOpen} />
            </div>
          </div>
        )}
      </main>
      {open && sel && <FileDrawer projectId={sel} path={open} onClose={() => setOpen(null)} />}
    </>
  );
}
