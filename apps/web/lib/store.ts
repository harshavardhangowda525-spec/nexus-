'use client';
import { AGENT_IDS, AGENT_PROFILES, type AgentConfigView, type AgentId, type AgentVisualState, type ApprovalView, type MissionView, type NexusEvent, type SetupStatus, type TaskView } from '@nexus/shared';
import { useSyncExternalStore } from 'react';
import { api, wsUrl } from './api';

export interface AgentLive {
  state: AgentVisualState;
  label: string;
  detail: string | null;
  lines: string[];
  frame: string | null;
  url: string | null;
  beats: number[]; // timestamps (ms) of recent events, for activity
}
export interface FeedItem { key: string; agentId: AgentId | null; text: string; kind: 'info' | 'ok' | 'warn' | 'err' | 'msg' | 'you'; at: string }
export interface MissionSummary { id: string; brief: string; status: string; createdAt: string; projectId: string }
export interface FileRow { path: string; size: number; dir: boolean; version: number | null; agentId: string | null; updatedAt: string | null }

export interface State {
  ready: boolean;
  user: { email: string; name: string; role: string } | null;
  needsBootstrap: boolean;
  setup: SetupStatus | null;
  agentsCfg: AgentConfigView[];
  agents: Record<AgentId, AgentLive>;
  missions: MissionSummary[];
  mission: (MissionView & { approvals: ApprovalView[] }) | null;
  feed: FeedItem[];
  spend: number;
  tokens: number;
  unpriced: boolean;
  files: FileRow[];
  connected: boolean;
  planSummary: string | null;
  reportOpen: boolean;
}

const blankAgent = (): AgentLive => ({ state: 'idle', label: 'Standing by', detail: null, lines: [], frame: null, url: null, beats: [] });
const blankAgents = () => Object.fromEntries(AGENT_IDS.map((id) => [id, blankAgent()])) as Record<AgentId, AgentLive>;

let state: State = {
  ready: false, user: null, needsBootstrap: false, setup: null, agentsCfg: [], agents: blankAgents(), missions: [], mission: null,
  feed: [], spend: 0, tokens: 0, unpriced: false, files: [], connected: false, planSummary: null, reportOpen: false,
};
const listeners = new Set<() => void>();
function set(patch: Partial<State> | ((s: State) => Partial<State>)) {
  state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
  listeners.forEach((l) => l());
}
export const getState = () => state;
export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => sel(state), () => sel(state));
}

/* ---------- visual effects channel for the 3D stage ---------- */
export type Effect = { type: 'comet'; from: AgentId; to: AgentId } | { type: 'shock'; id: AgentId; color: string } | { type: 'pulse' } | { type: 'finale' };
const fx = new Set<(e: Effect) => void>();
export function onEffect(fn: (e: Effect) => void) { fx.add(fn); return () => { fx.delete(fn); }; }
const effect = (e: Effect) => fx.forEach((f) => f(e));

/** Activity 0..1 from real events in the last few seconds plus the agent's state. */
export function activityOf(a: AgentLive, now = Date.now()) {
  const recent = a.beats.filter((t) => now - t < 4000).length;
  const base: Record<AgentVisualState, number> = { idle: 0, offline: 0, thinking: 0.35, working: 0.6, browsing: 0.55, waiting: 0.25, done: 0.05, error: 0.35 };
  return Math.min(1, base[a.state] + recent * 0.1);
}

/* ---------- applying backend events ---------- */
const name = (id: string | null | undefined) => (id && (AGENT_PROFILES as any)[id]?.name) || 'NEXUS';
const short = (s: string, n = 90) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function feedFor(e: NexusEvent): FeedItem | null {
  const p = e.payload ?? {};
  const base = { key: `${e.id || 'x'}-${e.type}-${e.createdAt}`, agentId: e.agentId, at: e.createdAt };
  switch (e.type) {
    case 'mission.created': return { ...base, text: 'Mission started', kind: 'you' };
    case 'mission.planned': return { ...base, text: `Plan ready · ${p.tasks?.length ?? 0} tasks`, kind: 'ok' };
    case 'task.status': {
      const title = state.mission?.tasks.find((t) => t.key === p.key)?.title ?? p.key;
      if (p.status === 'running') return { ...base, text: `Started “${title}”`, kind: 'info' };
      if (p.status === 'completed') return { ...base, text: `Finished “${title}”`, kind: 'ok' };
      if (p.status === 'failed') return { ...base, text: `“${title}” failed: ${short(p.error ?? '')}`, kind: 'err' };
      return null;
    }
    case 'tool.call': {
      const i = p.input ?? {};
      if (p.tool === 'run_command') return { ...base, text: `$ ${short(String(i.command), 70)}`, kind: 'info' };
      if (p.tool === 'write_file') return { ...base, text: `Writing ${i.path}`, kind: 'info' };
      if (p.tool === 'browse') return { ...base, text: `Opening ${short(String(i.url), 60)}`, kind: 'info' };
      if (p.tool === 'search_web') return { ...base, text: `Searching “${short(String(i.query), 50)}”`, kind: 'info' };
      if (p.tool === 'screenshot') return { ...base, text: `Screenshot → ${i.path}`, kind: 'info' };
      return null;
    }
    case 'message.sent': return { ...base, text: `→ ${name(p.to)} · ${short(String(p.body), 80)}`, kind: 'msg' };
    case 'approval.requested': return { ...base, text: `Needs your approval: ${short(String(p.summary), 80)}`, kind: 'warn' };
    case 'approval.decided': return { ...base, agentId: null, text: p.decision === 'approve' ? 'You approved the request' : 'You declined the request', kind: 'you' };
    case 'error': return { ...base, text: short(String(p.message), 110), kind: 'err' };
    case 'mission.status':
      if (p.status === 'completed') return { ...base, text: 'Mission complete', kind: 'ok' };
      if (p.status === 'failed') return { ...base, text: `Mission stopped: ${short(String(p.error ?? ''), 90)}`, kind: 'err' };
      if (p.status === 'paused') return { ...base, text: 'Mission paused', kind: 'warn' };
      if (p.status === 'cancelled') return { ...base, text: 'Mission cancelled', kind: 'warn' };
      return null;
    default: return null;
  }
}

function termLines(e: NexusEvent): string[] {
  const p = e.payload ?? {};
  if (e.type === 'exec.output') return String(p.text ?? '').replace(/\n$/, '').split('\n').map((l) => (p.stream === 'cmd' ? l : p.stream === 'exit' ? `  ${l}` : l));
  if (e.type === 'tool.call') {
    if (p.tool === 'run_command') return [];
    const i = p.input ?? {};
    const arg = i.path ?? i.url ?? i.query ?? i.to ?? '';
    return [`› ${p.tool}${arg ? ' ' + arg : ''}`];
  }
  if (e.type === 'tool.result' && !p.ok) return [`✗ ${String(p.preview ?? '').split('\n')[0]}`];
  if (e.type === 'agent.say') return [`  ${short(String(p.text).split('\n')[0], 120)}`];
  return [];
}

export function apply(e: NexusEvent, replay = false) {
  const s = state;
  const mid = s.mission?.id;
  // Agent visuals are workspace-wide; everything else follows the selected mission.
  if (e.missionId && mid && e.missionId !== mid && e.type !== 'agent.state') {
    if (e.type === 'mission.created' || e.type === 'mission.status') void refreshMissions();
    return;
  }
  const agents = { ...s.agents };
  const touch = (id: AgentId, fn: (a: AgentLive) => AgentLive) => { agents[id] = fn(agents[id]); };
  const now = replay ? new Date(e.createdAt).getTime() : Date.now();
  if (e.agentId && AGENT_IDS.includes(e.agentId) && e.type !== 'agent.state' && e.type !== 'browser.frame') touch(e.agentId, (a) => ({ ...a, beats: [...a.beats.filter((t) => now - t < 6000), now] }));
  const lines = termLines(e);
  if (lines.length && e.agentId) touch(e.agentId, (a) => ({ ...a, lines: [...a.lines, ...lines].slice(-80) }));
  const patch: Partial<State> = {};
  const p = e.payload ?? {};
  switch (e.type) {
    case 'agent.state': {
      const id = e.agentId!;
      const prev = agents[id].state;
      touch(id, (a) => ({ ...a, state: p.state, label: p.label ?? a.label, detail: p.detail ?? null }));
      if (!replay && prev !== p.state) {
        if (p.state === 'done') effect({ type: 'shock', id, color: '#3ff0a8' });
        if (p.state === 'error') effect({ type: 'shock', id, color: '#ff4d6d' });
      }
      break;
    }
    case 'browser.frame': touch(e.agentId!, (a) => ({ ...a, frame: `data:image/jpeg;base64,${p.data}`, url: p.url ?? a.url })); break;
    case 'browser.navigated': touch(e.agentId!, (a) => ({ ...a, url: p.url })); break;
    case 'message.sent': if (!replay) effect({ type: 'comet', from: p.from, to: p.to }); break;
    case 'usage': patch.spend = s.spend + (p.costUsd ?? 0); patch.tokens = s.tokens + (p.inputTokens ?? 0) + (p.outputTokens ?? 0); if (p.priced === false) patch.unpriced = true; break;
    case 'mission.planned':
      if (s.mission) patch.mission = { ...s.mission, tasks: p.tasks as TaskView[] };
      patch.planSummary = p.summary ?? null;
      if (!replay) effect({ type: 'pulse' });
      break;
    case 'task.status':
      if (s.mission) patch.mission = { ...s.mission, tasks: s.mission.tasks.map((t) => (t.id === e.taskId ? { ...t, status: p.status, result: p.result ?? t.result, error: p.error ?? (p.status === 'running' ? null : t.error), startedAt: t.startedAt ?? (p.status === 'running' ? e.createdAt : null), finishedAt: ['completed', 'failed'].includes(p.status) ? e.createdAt : t.finishedAt } : t)) };
      break;
    case 'mission.status':
      if (s.mission) patch.mission = { ...s.mission, status: p.status, error: p.error ?? s.mission.error };
      if (p.status === 'completed' && !replay) { effect({ type: 'finale' }); patch.reportOpen = true; void loadMission(s.mission!.id, true); }
      break;
    case 'approval.requested':
      if (s.mission && !s.mission.approvals.some((a) => a.id === p.approvalId)) patch.mission = { ...s.mission, approvals: [...s.mission.approvals, { id: p.approvalId, missionId: e.missionId!, taskId: e.taskId!, agentId: e.agentId!, action: p.action, summary: p.summary, payload: p.details ?? {}, status: 'pending', decidedBy: null, decidedAt: null, createdAt: e.createdAt }] };
      break;
    case 'approval.decided':
      if (s.mission) patch.mission = { ...s.mission, approvals: s.mission.approvals.map((a) => (a.id === p.approvalId ? { ...a, status: p.decision === 'approve' ? 'approved' : 'rejected' } : a)) };
      break;
    case 'file.written': if (!replay) scheduleFiles(); break;
  }
  const item = feedFor(e);
  if (item) patch.feed = [item, ...(patch.feed ?? s.feed)].slice(0, 60);
  set({ ...patch, agents });
}

/* ---------- loading ---------- */
let filesTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleFiles() { if (filesTimer) return; filesTimer = setTimeout(() => { filesTimer = null; void loadFiles(); }, 400); }

export async function loadFiles() {
  const m = state.mission;
  if (!m) return set({ files: [] });
  try { set({ files: await api<FileRow[]>(`/api/projects/${m.projectId}/files`) }); } catch { /* keep previous */ }
}

export async function refreshMissions() {
  try { set({ missions: await api<MissionSummary[]>('/api/missions') }); } catch { /* ignore */ }
}

export async function refreshSetup() {
  const [setup, agentsCfg] = await Promise.all([api<SetupStatus>('/api/setup'), api<AgentConfigView[]>('/api/agents')]);
  set({ setup, agentsCfg });
  // Unconfigured agents are shown offline instead of pretending to be available.
  set((s) => ({ agents: Object.fromEntries(AGENT_IDS.map((id) => {
    const cfg = setup.agents.find((a) => a.id === id);
    const a = s.agents[id];
    return [id, !cfg?.configured && (a.state === 'idle' || a.state === 'offline') ? { ...a, state: 'offline', label: 'Setup needed' } : a.state === 'offline' && cfg?.configured ? { ...a, state: 'idle', label: 'Standing by' } : a];
  })) as Record<AgentId, AgentLive> }));
}

export async function loadMission(id: string, keepFeed = false) {
  const m = await api<MissionView & { approvals: ApprovalView[] }>(`/api/missions/${id}`);
  if (!keepFeed) set({ mission: m, feed: [], spend: 0, tokens: 0, unpriced: false, planSummary: null, reportOpen: false, agents: withStates(state.agents) });
  else set({ mission: { ...m } });
  if (!keepFeed) {
    const events = await api<NexusEvent[]>(`/api/missions/${id}/events?limit=5000`);
    for (const e of events) apply(e, true);
    // Office states (latest per agent) override the replay.
    const office = await api<{ states: Record<string, any>; frames: Record<string, any> }>('/api/office');
    set((s) => ({ agents: Object.fromEntries(AGENT_IDS.map((aid) => {
      const st = office.states[aid];
      const fr = office.frames[aid];
      const a = s.agents[aid];
      return [aid, { ...a, ...(st && st.missionId === id ? { state: st.state, label: st.label ?? a.label, detail: st.detail ?? null } : { state: 'idle', label: 'Standing by' }), ...(fr ? { frame: `data:image/jpeg;base64,${fr.data}`, url: fr.url } : {}) }];
    })) as Record<AgentId, AgentLive> }));
    await refreshSetup();
  }
  await loadFiles();
}
function withStates(a: Record<AgentId, AgentLive>) { return Object.fromEntries(AGENT_IDS.map((id) => [id, { ...blankAgent(), state: a[id].state === 'offline' ? 'offline' : 'idle', label: a[id].state === 'offline' ? 'Setup needed' : 'Standing by' }])) as Record<AgentId, AgentLive>; }

export async function boot() {
  const auth = await api<{ needsBootstrap: boolean; user: State['user'] }>('/api/auth/state');
  set({ needsBootstrap: auth.needsBootstrap, user: auth.user });
  if (!auth.user) return set({ ready: true });
  await refreshSetup();
  await refreshMissions();
  const office = await api<{ missionId: string | null }>('/api/office');
  if (office.missionId) await loadMission(office.missionId);
  set({ ready: true });
  connect();
}

/* ---------- live connection ---------- */
let sock: WebSocket | null = null;
let retry = 0;
export function connect() {
  if (sock) return;
  const ws = new WebSocket(wsUrl());
  sock = ws;
  ws.onopen = () => { retry = 0; set({ connected: true }); };
  ws.onmessage = (m) => {
    let e: any;
    try { e = JSON.parse(m.data); } catch { return; }
    if (e.type === 'hello') return;
    if (e.type === 'mission.created' && e.missionId) { void refreshMissions(); void loadMission(e.missionId); return; }
    apply(e as NexusEvent);
  };
  ws.onclose = (ev) => {
    sock = null;
    set({ connected: false });
    if (ev.code === 4401) return; // signed out
    const wait = Math.min(15000, 800 * 2 ** retry++);
    setTimeout(() => { connect(); if (state.mission) void loadMission(state.mission.id); }, wait);
  };
}

export function setReportOpen(v: boolean) { set({ reportOpen: v }); }
export function resetForLogout() { sock?.close(4401); sock = null; set({ user: null, mission: null, feed: [], missions: [] }); }
