import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { defineConfig, devices } from '@playwright/test';

import {
  DEFAULT_SERVER_PORT,
  DEFAULT_WEB_PORT,
  E2E_PORT_OFFSET,
} from '../packages/shared/src/ports.ts';

/**
 * Critical browser gate for Crystalith.
 *
 * - Isolated ports (dev defaults + E2E_PORT_OFFSET) so e2e can run beside dev.
 * - Fresh SQLite via CL_DB_PATH under e2e/.tmp/
 * - Live chat/embedding gateways → local mock OpenAI gateway (c100 L1=B)
 *   plus CL_RESEARCH_E2E_STUB=1 deterministic research kernel (c100 L1=A).
 * - Prefer data-testid (apps/web/src/shared/testids.ts) over visible text.
 * - Failure artifacts: screenshot + trace + video + attached run JSON (c100 L6).
 */

const ROOT = resolve(import.meta.dirname, '..');
const TMP = resolve(import.meta.dirname, '.tmp');
const DB = resolve(TMP, 'crystalith.e2e.db');

mkdirSync(TMP, { recursive: true });

const SERVER_PORT = process.env.CL_E2E_SERVER_PORT ?? String(DEFAULT_SERVER_PORT + E2E_PORT_OFFSET);
const WEB_PORT = process.env.CL_E2E_WEB_PORT ?? String(DEFAULT_WEB_PORT + E2E_PORT_OFFSET);
const MOCK_GATEWAY_PORT =
  process.env.CL_E2E_MOCK_GATEWAY_PORT ?? String(DEFAULT_SERVER_PORT + E2E_PORT_OFFSET + 7);
const SERVER_URL = `http://127.0.0.1:${SERVER_PORT}`;
const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;
const MOCK_GATEWAY_URL = `http://127.0.0.1:${MOCK_GATEWAY_PORT}/v1`;

const reuse = !process.env.CI && process.env.CL_E2E_REUSE === '1';

/**
 * Strip live model/gateway vars inherited from the parent shell, then pin
 * mock gateway + research stub + isolated DB/ports.
 */
function e2eServerEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };

  const liveKeys = [
    'CL_CHAT_API_BASE',
    'CL_CHAT_API_KEY',
    'CL_CHAT_MODEL',
    'CL_CHAT_LIGHT_MODEL',
    'CL_EMBEDDING_API_BASE',
    'CL_EMBEDDING_API_KEY',
    'CL_EMBEDDING_MODEL',
    'CL_DEFAULT_CHAT_MODEL',
    'CL_DEFAULT_EMBEDDING_MODEL',
    'OPENAI_API_KEY',
    'ANTHROPIC_API_KEY',
    'GOOGLE_GENERATIVE_AI_API_KEY',
  ] as const;

  for (const key of liveKeys) {
    delete env[key];
  }

  return {
    ...env,
    CL_DB_PATH: DB,
    CL_SERVER_HOST: '127.0.0.1',
    CL_SERVER_PORT: SERVER_PORT,
    CL_CHAT_API_BASE: MOCK_GATEWAY_URL,
    CL_EMBEDDING_API_BASE: MOCK_GATEWAY_URL,
    CL_CHAT_API_KEY: 'e2e-mock',
    CL_EMBEDDING_API_KEY: 'e2e-mock',
    // Server startup preflight rejects the app.yaml 'NOT-SET' placeholder —
    // pin the mock model name explicitly instead of inheriting nothing.
    CL_CHAT_MODEL: 'e2e-mock',
    CL_EMBEDDING_MODEL: 'e2e-embed',
    // Hermetic embedding (c132): without this the default falls through to
    // app.yaml's eg2 gateway (a REAL external service) — cold starts stretched
    // the suite to 11m+ and made search/upload flows nondeterministic.
    // gateway-embedding consumes CL_EMBEDDING_API_BASE/MODEL above and its
    // declared 1024 dims match the mock gateway's embeddings.
    CL_DEFAULT_EMBEDDING_MODEL: 'gateway-embedding',
    CL_RESEARCH_E2E_STUB: '1',
  };
}

export default defineConfig({
  globalSetup: './global-setup.ts',
  testDir: './tests',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  outputDir: 'test-results',
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    locale: 'zh-CN',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // Playwright 1.64 forwards `screen` from device descriptors; keep
        // window.screen aligned with the old CSS-pixel viewport for this suite.
        screen: undefined,
        ...(process.env.CL_E2E_USE_SYSTEM_CHROME === '0' ? {} : { channel: 'chrome' as const }),
      },
    },
  ],
  webServer: [
    {
      command: `bun ${resolve(import.meta.dirname, 'mock-openai-gateway.ts')}`,
      url: `http://127.0.0.1:${MOCK_GATEWAY_PORT}/health`,
      reuseExistingServer: reuse,
      timeout: 60_000,
      cwd: import.meta.dirname,
      env: {
        ...process.env,
        CL_E2E_MOCK_GATEWAY_PORT: MOCK_GATEWAY_PORT,
      },
    },
    {
      command: `bun ${resolve(ROOT, 'apps/server/src/server.ts')}`,
      url: `${SERVER_URL}/v2/health`,
      reuseExistingServer: reuse,
      timeout: 120_000,
      cwd: ROOT,
      env: e2eServerEnv(),
    },
    {
      command: `bunx rsbuild dev --host 127.0.0.1 --port ${WEB_PORT}`,
      url: WEB_URL,
      reuseExistingServer: reuse,
      timeout: 120_000,
      cwd: resolve(ROOT, 'apps/web'),
      env: {
        ...process.env,
        CL_WEB_PORT: WEB_PORT,
        VITE_API_PROXY_TARGET: SERVER_URL,
      },
    },
  ],
});
