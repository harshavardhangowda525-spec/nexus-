// End-to-end: real Postgres, Redis, BullMQ worker, Docker sandboxes, Playwright browser
// and egress gateway. Only the model is replaced, by scripts/mock-llm.mjs (scripted,
// OpenAI-compatible). Requires Docker and the two sandbox images (npm run sandbox:setup).
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { buildServer } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { docker } from '../../src/sandbox/docker.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '../../../..');
const DB = process.env.TEST_DATABASE_URL || 'postgres://nexus:nexus@127.0.0.1:5432/nexus_test';
const MOCK_PORT = 4011;

let app: FastifyInstance;
let base = '';
let cookie = '';
let mock: ChildProcess;
let dataDir = '';
const wsEvents: any[] = [];
let ws: WebSocket;

async function api(method: string, url: string, body?: unknown) {
  const res = await fetch(base + url, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const text = await res.text();
  let data: any = text;
  try { data = JSON.parse(text); } catch { /* not json */ }
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status}: ${text}`);
  return data;
}

async function waitFor<T>(fn: () => Promise<T | undefined | false>, ms: number, what: string): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

beforeAll(async () => {
  const c = new pg.Client({ connectionString: DB });
  await c.connect();
  await c.query('drop schema public cascade; create schema public;');
  await c.end();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-e2e-'));
  mock = spawn(process.execPath, [path.join(ROOT, 'scripts/mock-llm.mjs')], { env: { ...process.env, MOCK_LLM_PORT: String(MOCK_PORT), MOCK_LLM_DELAY_MS: '40' }, stdio: 'ignore' });
  const cfg = loadConfig({
    ...process.env,
    DATABASE_URL: DB,
    NEXUS_DATA_DIR: dataDir,
    NEXUS_MASTER_KEY: crypto.randomBytes(32).toString('base64'),
    NEXUS_QUEUE_PREFIX: `nexus-test-${Date.now()}`,
    EGRESS_PORT: '0',
    SANDBOX_BROWSER_WORKER_DIR: path.join(ROOT, 'sandbox/browser-worker'),
  });
  const built = await buildServer(cfg, { logger: false, withWorker: true });
  app = built.app;
  expect(built.rt.sandbox.docker, built.rt.sandbox.detail ?? '').toBe(true);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address() as { port: number };
  base = `http://127.0.0.1:${addr.port}`;
}, 180_000);

afterAll(async () => {
  ws?.close();
  await app?.close();
  mock?.kill();
});

describe('NEXUS mission, end to end', () => {
  it('refuses missions until a model is configured (setup state, no pretending)', async () => {
    const state = await api('GET', '/api/auth/state');
    expect(state.needsBootstrap).toBe(true);
    await api('POST', '/api/auth/bootstrap', { email: 'ceo@example.com', name: 'CEO', password: 'correct horse battery', workspaceName: 'Studio' });
    const setup = await api('GET', '/api/setup');
    expect(setup.agents.every((a: any) => a.configured === false)).toBe(true);
    await expect(api('POST', '/api/missions', { brief: 'Build a website for a clinic please.' })).rejects.toThrow(/409/);
  });

  it('runs the physiotherapy mission with real sandboxes, browser, messages and an approval gate', async () => {
    const cred = await api('POST', '/api/credentials', { provider: 'openai', label: 'Mock model (dev only)', baseUrl: `http://127.0.0.1:${MOCK_PORT}/v1`, apiKey: 'mock-key-not-secret' });
    expect(cred.hasSecret).toBe(true);
    expect(JSON.stringify(cred)).not.toContain('mock-key-not-secret');
    const test = await api('POST', `/api/credentials/${cred.id}/test`, { model: 'nexus-mock' });
    expect(test.ok).toBe(true);
    for (const id of ['atlas', 'forge', 'scout', 'pulse', 'ledger']) await api('PATCH', `/api/agents/${id}`, { credentialId: cred.id, model: 'nexus-mock' });
    expect((await api('GET', '/api/setup')).agents.every((a: any) => a.configured)).toBe(true);

    ws = new WebSocket(base.replace('http', 'ws') + '/api/ws', { headers: { cookie } });
    ws.on('message', (m) => { try { wsEvents.push(JSON.parse(String(m))); } catch { /* ignore */ } });
    await new Promise((r) => ws.once('open', r));

    const { id: missionId, projectId } = await api('POST', '/api/missions', { brief: 'Build a premium website for my physiotherapy client and prepare a marketing strategy.', budgetUsd: 5 });

    // LEDGER parks on the approval; decide it.
    const approval = await waitFor(async () => (await api('GET', '/api/approvals?status=pending'))[0], 120_000, 'approval request');
    expect(approval.agentId).toBe('ledger');
    expect(approval.action).toBe('send_email');
    await api('POST', `/api/approvals/${approval.id}/decide`, { decision: 'approve' });

    const mission = await waitFor(async () => {
      const m = await api('GET', `/api/missions/${missionId}`);
      if (m.status === 'failed') throw new Error(`mission failed: ${m.error}`);
      return m.status === 'completed' ? m : undefined;
    }, 240_000, 'mission completion');

    expect(mission.tasks).toHaveLength(5);
    expect(mission.tasks.every((t: any) => t.status === 'completed')).toBe(true);
    expect(mission.report).toContain('Mission report');

    // Deliverables on disk, written through the agents' tools.
    const files = await api('GET', `/api/projects/${projectId}/files`);
    const paths = files.map((f: any) => f.path);
    for (const p of ['site/index.html', 'site/booking.js', 'site/booking.test.js', 'research/findings.md', 'research/shots/physical-therapy.png', 'marketing/strategy.md', 'ops/milestones.md', 'ops/kickoff-log.md', 'report.md']) expect(paths).toContain(p);
    const png = fs.readFileSync(path.join(dataDir, 'projects', projectId, 'files', 'research/shots/physical-therapy.png'));
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    const fixed = await (await fetch(`${base}/api/projects/${projectId}/file?path=site/booking.js`, { headers: { cookie } })).text();
    expect(fixed).toContain('\\+?');
    const history = await api('GET', `/api/projects/${projectId}/history?path=site/booking.js`);
    expect(history.map((h: any) => h.version).sort()).toEqual([1, 2]);

    // The real event stream.
    const events = await api('GET', `/api/missions/${missionId}/events`);
    const out = events.filter((e: any) => e.type === 'exec.output' && e.agentId === 'forge').map((e: any) => e.payload.text).join('');
    expect(out).toMatch(/# fail 1/);
    expect(out).toMatch(/# pass 4/);
    expect(out).toMatch(/v22\./);
    expect(events.some((e: any) => e.type === 'browser.navigated' && String(e.payload.url).includes('wikipedia.org'))).toBe(true);
    expect(events.some((e: any) => e.type === 'message.sent' && e.payload.from === 'scout' && e.payload.to === 'forge')).toBe(true);
    expect(events.some((e: any) => e.type === 'mission.planned')).toBe(true);
    expect(events.some((e: any) => e.type === 'agent.state' && e.agentId === 'ledger' && e.payload.state === 'waiting')).toBe(true);
    expect(events.filter((e: any) => e.type === 'usage').length).toBeGreaterThan(10);

    // Live channel delivered both persisted and ephemeral events.
    expect(wsEvents.some((e) => e.type === 'browser.frame' && typeof e.payload?.data === 'string' && e.payload.data.length > 1000)).toBe(true);
    expect(wsEvents.some((e) => e.type === 'mission.status' && e.payload.status === 'completed')).toBe(true);

    // Approval executed honestly through the outbox (no transport configured).
    const outbox = await api('GET', '/api/outbox');
    expect(outbox[0]).toMatchObject({ channel: 'email', status: 'undeliverable' });

    // Egress was audited; the sandbox computers were removed afterwards.
    const audit = await api('GET', '/api/audit');
    expect(audit.some((a: any) => a.action === 'egress.allow' && String(a.target).startsWith('en.wikipedia.org'))).toBe(true);
    const left = await docker(['ps', '-aq', '--filter', `label=nexus.mission=${missionId}`]);
    expect(left.stdout.trim()).toBe('');

    const insights = await api('GET', '/api/insights');
    expect(insights.usage.length).toBeGreaterThan(0);
  }, 400_000);

  it('isolates the agent computer: no network, read-only system, limited to /workspace and /tmp', async () => {
    const { ExecSandboxes } = await import('../../src/sandbox/docker.js');
    const cfg = loadConfig();
    const ex = new ExecSandboxes({ image: cfg.sandbox.execImage, memory: '256m', cpus: '0.5', pids: 64, uid: '1000:1000', maxOutputBytes: 8000 });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-iso-'));
    fs.chmodSync(dir, 0o777);
    const mid = `isolation-${Date.now()}`;
    const name = await ex.ensure(mid, 'forge', dir);
    try {
      const net = await ex.exec(name, `node -e "fetch('https://example.com').then(()=>console.log('NET-OK')).catch(e=>console.log('NET-BLOCKED'))"`, 30_000);
      expect(net.output).toContain('NET-BLOCKED');
      const ro = await ex.exec(name, 'touch /etc/x 2>&1 || echo RO-BLOCKED; touch /workspace/ok && echo WS-OK; id -u', 10_000);
      expect(ro.output).toContain('RO-BLOCKED');
      expect(ro.output).toContain('WS-OK');
      expect(ro.output.trim().split('\n').pop()).toBe('1000');
      const to = await ex.exec(name, 'sleep 30', 2_000);
      expect(to.timedOut).toBe(true);
    } finally {
      await ex.destroyMission(mid);
    }
  }, 120_000);
});
