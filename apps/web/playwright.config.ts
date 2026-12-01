import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

// Starts the scripted mock model, the API + worker (real Postgres, Redis, Docker) and the
// web app, then drives the product in Chromium. Requires the services from the README.
const ROOT = path.resolve(__dirname, '../..');
const DB = process.env.TEST_DATABASE_URL || 'postgres://nexus:nexus@127.0.0.1:5432/nexus_test';
const apiEnv = {
  ...process.env,
  DATABASE_URL: DB,
  PORT: '4100',
  WEB_ORIGIN: 'http://localhost:3100,http://127.0.0.1:3100',
  NEXUS_DATA_DIR: path.join(os.tmpdir(), `nexus-ui-e2e-${Date.now()}`),
  NEXUS_MASTER_KEY: crypto.randomBytes(32).toString('base64'),
  NEXUS_QUEUE_PREFIX: `nexus-ui-${Date.now()}`,
  EGRESS_PORT: '0',
} as Record<string, string>;

export default defineConfig({
  testDir: './e2e',
  timeout: 420_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:3100',
    viewport: { width: 1440, height: 900 },
    launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  webServer: [
    { command: `node ${ROOT}/scripts/mock-llm.mjs`, env: { MOCK_LLM_PORT: '4012', MOCK_LLM_DELAY_MS: '250' }, port: 4012, reuseExistingServer: false },
    { command: `node ${ROOT}/scripts/reset-db.mjs && npx tsx src/index.ts`, cwd: path.join(ROOT, 'apps/server'), env: apiEnv, url: 'http://127.0.0.1:4100/api/health', timeout: 120_000, reuseExistingServer: false },
    { command: 'npx next build && npx next start -p 3100', cwd: __dirname, env: { ...process.env, NEXUS_API_ORIGIN: 'http://127.0.0.1:4100', NEXT_PUBLIC_API_PORT: '4100' } as Record<string, string>, url: 'http://localhost:3100', timeout: 300_000, reuseExistingServer: false },
  ],
});
