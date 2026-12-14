// covers: r332/r468/r469/r334/r337/r512（web-extractor-plugins）——提取器选择裸规则（c117）：
// - r332: single-fetch preference + controlled, observable fallback order
// - r468: preferredExtractor=X is attempted first when X is available
// - r469: no available extractor in the configured chain → stable failure, no
//   fabricated success (orchestration level)
// - r334: global policy (config) + per-notebook policy (DB, inherit_global|custom).
//   `enabled` tracks plugin load only; the config per-extractor switch is exposed
//   as availability (available), so inherit_global follows plugin_enabled.
// - r512: decision-table rows covered = inherit_global（跟随 plugin_enabled）、denylist 禁用、
//   custom 白名单（列出的 enabled、未列出的禁用；空列表回退全局）、custom 下 denylist 不可加入。
// - r337: urlPatterns are metadata-only UI hints and never alter fall-through
// - Web parity (c146): ExtractorPolicyDialog mirrors ext.enabled for a custom
//   policy with an empty allowlist, matching the server's global fallback.
//
// Fake extractor plugins are registered into the real plugin registry so the
// orchestration (extractUrl) and the HTTP from-url surface are both exercised
// without any outbound network call.
import { afterAll, beforeAll, describe, expect, it, mock } from 'bun:test';

mock.module('ai', () => ({
  Output: { object: <T>(spec: T) => spec },
  generateObject: async () => ({ object: {} }),
  generateText: async () => ({ text: 'mocked' }),
  streamText: () => ({
    stream: (async function* () {})(),
    fullStream: (async function* () {})(),
    textStream: (async function* () {})(),
  }),
  tool: (def: unknown) => def,
  ToolLoopAgent: class {
    async generate() {
      return { text: 'mocked' };
    }
  },
  isStepCount: () => ({ stopWhen: 'stepCount' }),
}));

import { z } from 'zod';

import { notebooks } from '../../src/db/schema.ts';
import { pluginRegistry } from '../../src/plugins/registry.ts';
import type { CrystalithPlugin } from '../../src/plugins/types.ts';
import { createApp } from '../../src/server.ts';
import { resetConfig } from '../../src/shared/config.ts';
import {
  ExtractionError,
  extractUrl,
  listExtractorMetadata,
} from '../../src/shared/extraction/factory.ts';
import type { ExtractedContent } from '../../src/shared/extraction/types.ts';
import {
  getOrm,
  seedChatModel,
  setupIntegrationEnv,
  stubEmbedding,
  teardownIntegrationEnv,
} from '../helpers/integration.ts';

const attempts: string[] = [];

function fakeExtractorPlugin(opts: {
  id: string;
  urlPatterns?: string[];
  available?: boolean;
  fail?: boolean;
  hint?: string;
}): CrystalithPlugin {
  return {
    id: opts.id,
    kind: 'extractor',
    displayName: opts.id,
    description: `fake extractor ${opts.id}`,
    recoveryHint: opts.hint,
    configSchema: z.object({}),
    capabilities: [],
    urlPatterns: opts.urlPatterns,
    factory: async () => ({
      name: opts.id,
      isAvailable: () => opts.available ?? true,
      extract: async (url: string): Promise<ExtractedContent> => {
        const wire = opts.id.replace(/^extractor-/, '');
        attempts.push(wire);
        if (opts.fail) throw new Error(`${wire} boom`);
        return {
          title: `${wire} title`,
          content: `content extracted by ${wire} from ${url}`,
          extractorUsed: wire,
        };
      },
    }),
  };
}

const BASE = 'http://test.local';
let app: InstanceType<typeof createApp>;
let notebookId: number;

beforeAll(async () => {
  setupIntegrationEnv();
  await stubEmbedding();
  // Config-defined fallback order puts the fake extractors ahead of the real
  // built-ins (r332: fallback order is configuration-defined).
  resetConfig({
    models: { defaults: { chat: 'test-chat' }, available: [] },
    raw: { plugins: { load_order: ['extractor-alpha', 'extractor-beta', 'extractor-patterned'] } },
  });
  seedChatModel();
  pluginRegistry.reset();
  pluginRegistry.register({
    plugin: fakeExtractorPlugin({ id: 'extractor-alpha' }),
    source: 'builtin',
  });
  pluginRegistry.register({
    plugin: fakeExtractorPlugin({ id: 'extractor-beta' }),
    source: 'builtin',
  });
  pluginRegistry.register({
    plugin: fakeExtractorPlugin({ id: 'extractor-gamma', fail: true }),
    source: 'builtin',
  });
  pluginRegistry.register({
    plugin: fakeExtractorPlugin({ id: 'extractor-delta', available: false, hint: 'enable delta' }),
    source: 'builtin',
  });
  pluginRegistry.register({
    plugin: fakeExtractorPlugin({
      id: 'extractor-patterned',
      urlPatterns: ['^https://hinted\\.example\\.com/'],
    }),
    source: 'builtin',
  });
  await pluginRegistry.ensureLoaded();
  app = createApp();
  notebookId = getOrm()
    .insert(notebooks)
    .values({ name: 'c117-extractor-nb' })
    .returning()
    .get().id;
});

afterAll(() => {
  pluginRegistry.reset();
  resetConfig(null);
  teardownIntegrationEnv();
});

const URL_HINTED = 'https://hinted.example.com/article';
// IP-literal URL skips DNS in validateUrlForFetch — required for hermetic from-url tests.
const URL_FETCHABLE = 'https://93.184.216.34/article';

async function postFromUrl(extractor?: string): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  const res = await app.handle(
    new Request(`${BASE}/v2/notebooks/${notebookId}/sources/from-url`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: URL_FETCHABLE,
        mode: 'fetch',
        ...(extractor ? { extractor } : {}),
      }),
    }),
  );
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    body = { raw: text };
  }
  return { status: res.status, body };
}

describe('r468: preferred extractor attempted first', () => {
  it('orchestration tries the preferred extractor before any default-chain entry', async () => {
    attempts.length = 0;
    // Default chain starts with alpha, but the preference pins beta first.
    const result = await extractUrl(URL_HINTED, {}, ['beta']);
    expect(result.extractorUsed).toBe('beta');
    expect(attempts).toEqual(['beta']);
  });

  it('from-url honors the single-fetch extractor preference at the HTTP surface', async () => {
    attempts.length = 0;
    const { status, body } = await postFromUrl('beta');
    expect(status).toBe(200);
    expect(body.extractedBy).toBe('beta');
    expect(attempts).toEqual(['beta']);
  });
});

describe('r332: preference and controlled, observable fallback', () => {
  it('uses the config-defined fallback order when no preference is given', async () => {
    attempts.length = 0;
    const result = await extractUrl(URL_HINTED, {}, undefined);
    expect(result.extractorUsed).toBe('alpha'); // load_order puts alpha first
    expect(attempts).toEqual(['alpha']);
  });

  it('does not silently fall through to other extractors when the preferred one fails', async () => {
    attempts.length = 0;
    // gamma fails; alpha/beta are available but the explicit order pins gamma.
    await expect(extractUrl(URL_HINTED, {}, ['gamma'])).rejects.toThrow('All extractors failed');
    expect(attempts).toEqual(['gamma']); // no alpha/beta attempt
  });

  it('from-url does not silently fall through when the preferred extractor fails', async () => {
    attempts.length = 0;
    // gamma fails; the policy order pins only the preference, so alpha/beta
    // must never be attempted on this path (r332 no silent fall-through).
    // A fresh URL avoids the dedup 409 from the earlier from-url test; the
    // raw-fetch fallback is stubbed so the test never touches the network.
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response('<html><body>fallback</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      })) as typeof fetch;
    try {
      await app.handle(
        new Request(`${BASE}/v2/notebooks/${notebookId}/sources/from-url`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: 'https://93.184.216.34/gamma-article',
            mode: 'fetch',
            extractor: 'gamma',
          }),
        }),
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
    expect(attempts).toEqual(['gamma']);
  });

  it('records every failed attempt observably in the extraction error', async () => {
    attempts.length = 0;
    // Chain gamma (throws) → delta (unavailable) → nothing succeeds.
    let message = '';
    try {
      await extractUrl(URL_HINTED, {}, ['gamma', 'delta']);
    } catch (error) {
      message = String(error);
    }
    expect(message).toContain('gamma: Error: gamma boom');
    // Unavailable extractors are skipped by availability (never attempted), and
    // the chain never fabricates a success.
    expect(attempts).toEqual(['gamma']); // delta skipped (unavailable), no silent success
  });
});

describe('r337: urlPatterns are hints, not fall-through logic', () => {
  it('does not prefer a urlPatterns-matching extractor in the execution chain', async () => {
    attempts.length = 0;
    // The hinted URL matches extractor-patterned's urlPatterns, but the chain
    // still follows config order — alpha (no urlPatterns) executes first.
    const result = await extractUrl(URL_HINTED, {}, undefined);
    expect(result.extractorUsed).toBe('alpha');
    expect(attempts).toEqual(['alpha']);
  });

  it('exposes urlPatterns transparently in the extractors metadata', () => {
    const meta = listExtractorMetadata({});
    const patterned = meta.find((m) => m.name === 'patterned');
    const alpha = meta.find((m) => m.name === 'alpha');
    expect(patterned?.urlPatterns).toEqual(['^https://hinted\\.example\\.com/']);
    expect(alpha?.urlPatterns).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// r334 — global policy (config) + per-notebook policy (DB)
// ---------------------------------------------------------------------------

interface ExtractorWire {
  type: string;
  enabled: boolean;
  available: boolean;
}

interface ExtractorsListWire {
  notebookId: number;
  policy: { mode: string; enabledExtractors: string[] | null };
  extractors: ExtractorWire[];
  defaultExtractor: string;
  fallbackEnabled: boolean;
}

async function getExtractors(nid: number): Promise<{ status: number; body: ExtractorsListWire }> {
  const res = await app.handle(new Request(`${BASE}/v2/notebooks/${nid}/extractors`));
  return { status: res.status, body: (await res.json()) as ExtractorsListWire };
}

async function patchExtractors(
  nid: number,
  payload: Record<string, unknown>,
): Promise<{ status: number; body: ExtractorsListWire & { errorCode?: string } }> {
  const res = await app.handle(
    new Request(`${BASE}/v2/notebooks/${nid}/extractors`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  );
  const text = await res.text();
  return {
    status: res.status,
    body: JSON.parse(text) as ExtractorsListWire & { errorCode?: string },
  };
}

function registerFakeSlice(): void {
  pluginRegistry.register({
    plugin: fakeExtractorPlugin({ id: 'extractor-alpha' }),
    source: 'builtin',
  });
  pluginRegistry.register({
    plugin: fakeExtractorPlugin({ id: 'extractor-beta' }),
    source: 'builtin',
  });
  pluginRegistry.register({
    plugin: fakeExtractorPlugin({ id: 'extractor-patterned' }),
    source: 'builtin',
  });
}

describe('r334: global policy and per-notebook policy', () => {
  it('GET defaults to inherit_global with fallbackEnabled and global enabled flags', async () => {
    const { status, body } = await getExtractors(notebookId);
    expect(status).toBe(200);
    expect(body.policy.mode).toBe('inherit_global');
    expect(body.policy.enabledExtractors).toBeNull();
    expect(body.fallbackEnabled).toBe(true);
    // inherit_global edge: enabled mirrors the loaded-plugin set; the config
    // per-extractor switch only affects availability (see config wiring test).
    const alpha = body.extractors.find((e) => e.type === 'alpha');
    expect(alpha?.enabled).toBe(true);
  });

  it('PATCH persists a custom notebook policy and flips fallbackEnabled off', async () => {
    const patch = await patchExtractors(notebookId, {
      mode: 'custom',
      enabledExtractors: ['alpha'],
    });
    expect(patch.status).toBe(200);
    expect(patch.body.policy).toEqual({ mode: 'custom', enabledExtractors: ['alpha'] });
    expect(patch.body.fallbackEnabled).toBe(false);

    // Persisted: a fresh GET reads the same notebook policy back.
    const fresh = await getExtractors(notebookId);
    expect(fresh.body.policy).toEqual({ mode: 'custom', enabledExtractors: ['alpha'] });
    expect(fresh.body.fallbackEnabled).toBe(false);

    // The explicit allowlist stays exactly what was configured (no rewriting);
    // unlisted extractors are disabled under custom mode.
    expect(fresh.body.extractors.find((e) => e.type === 'beta')).toBeDefined();

    // r512 custom rows: the notebook allowlist is the effective set — listed
    // alpha stays enabled, unlisted beta/patterned are disabled.
    expect(fresh.body.extractors.find((e) => e.type === 'alpha')?.enabled).toBe(true);
    expect(fresh.body.extractors.find((e) => e.type === 'beta')?.enabled).toBe(false);
    expect(fresh.body.extractors.find((e) => e.type === 'patterned')?.enabled).toBe(false);
  });

  it('PATCH rejects unknown extractor names and keeps the stored policy', async () => {
    const patch = await patchExtractors(notebookId, {
      mode: 'custom',
      enabledExtractors: ['alpha', 'not-a-real-extractor'],
    });
    expect(patch.status).toBe(400);
    expect(patch.body.errorCode).toBe('INVALID_REQUEST');

    const fresh = await getExtractors(notebookId);
    expect(fresh.body.policy).toEqual({ mode: 'custom', enabledExtractors: ['alpha'] });
  });

  it('global denylist (config) drives which extractors the list exposes', async () => {
    // Restore inherit_global for this notebook first so only the global edge varies.
    await patchExtractors(notebookId, { mode: 'inherit_global' });

    resetConfig({
      models: { defaults: { chat: 'test-chat' }, available: [] },
      raw: {
        plugins: {
          load_order: ['extractor-alpha', 'extractor-beta', 'extractor-patterned'],
          disabled: ['extractor-beta'],
        },
      },
    });
    pluginRegistry.reset();
    registerFakeSlice();
    await pluginRegistry.ensureLoaded();
    try {
      const { status, body } = await getExtractors(notebookId);
      expect(status).toBe(200);
      // Denylisted beta is not loaded → never exposed as usable; alpha stays.
      expect(body.extractors.find((e) => e.type === 'beta')).toBeUndefined();
      const alpha = body.extractors.find((e) => e.type === 'alpha');
      expect(alpha?.enabled).toBe(true);
    } finally {
      // Restore the suite slice for any later test / file-level cleanup.
      resetConfig({
        models: { defaults: { chat: 'test-chat' }, available: [] },
        raw: {
          plugins: { load_order: ['extractor-alpha', 'extractor-beta', 'extractor-patterned'] },
        },
      });
      pluginRegistry.reset();
      registerFakeSlice();
      await pluginRegistry.ensureLoaded();
    }
  });

  it('custom policy cannot enable a denylisted extractor (plugin_enabled factor)', async () => {
    resetConfig({
      models: { defaults: { chat: 'test-chat' }, available: [] },
      raw: {
        plugins: {
          load_order: ['extractor-alpha', 'extractor-beta', 'extractor-patterned'],
          disabled: ['extractor-beta'],
        },
      },
    });
    pluginRegistry.reset();
    registerFakeSlice();
    await pluginRegistry.ensureLoaded();
    try {
      // beta is denylisted (plugin_enabled=false), so it is not a valid custom entry.
      const patch = await patchExtractors(notebookId, {
        mode: 'custom',
        enabledExtractors: ['beta'],
      });
      expect(patch.status).toBe(400);
      expect(patch.body.errorCode).toBe('INVALID_REQUEST');
    } finally {
      resetConfig({
        models: { defaults: { chat: 'test-chat' }, available: [] },
        raw: {
          plugins: { load_order: ['extractor-alpha', 'extractor-beta', 'extractor-patterned'] },
        },
      });
      pluginRegistry.reset();
      registerFakeSlice();
      await pluginRegistry.ensureLoaded();
      await patchExtractors(notebookId, { mode: 'inherit_global' });
    }
  });

  it('custom with an empty allowlist falls back to the global default', async () => {
    const patch = await patchExtractors(notebookId, { mode: 'custom', enabledExtractors: [] });
    expect(patch.status).toBe(200);
    expect(patch.body.policy).toEqual({ mode: 'custom', enabledExtractors: [] });
    // An empty allowlist inherits the global set, so fallback stays enabled.
    expect(patch.body.fallbackEnabled).toBe(true);

    const fresh = await getExtractors(notebookId);
    expect(fresh.body.extractors.find((e) => e.type === 'alpha')?.enabled).toBe(true);
    expect(fresh.body.extractors.find((e) => e.type === 'beta')?.enabled).toBe(true);

    await patchExtractors(notebookId, { mode: 'inherit_global' });
  });

  it('from-url rejects a preferred extractor disabled by the notebook policy', async () => {
    attempts.length = 0;
    await patchExtractors(notebookId, { mode: 'custom', enabledExtractors: ['alpha'] });
    try {
      const { status, body } = await postFromUrl('beta');
      expect(status).toBe(400);
      expect(body.errorCode).toBe('INVALID_REQUEST');
      expect(attempts).toEqual([]);
    } finally {
      await patchExtractors(notebookId, { mode: 'inherit_global' });
    }
  });

  it('global allowlist (config) restricts which extractors the list exposes', async () => {
    resetConfig({
      models: { defaults: { chat: 'test-chat' }, available: [] },
      raw: {
        plugins: {
          load_order: ['extractor-alpha', 'extractor-beta', 'extractor-patterned'],
          enabled: ['extractor-alpha'],
        },
      },
    });
    pluginRegistry.reset();
    registerFakeSlice();
    await pluginRegistry.ensureLoaded();
    try {
      const { status, body } = await getExtractors(notebookId);
      expect(status).toBe(200);
      // Only the allowlisted plugin is loaded → beta is not exposed.
      expect(body.extractors.find((e) => e.type === 'beta')).toBeUndefined();
      expect(body.extractors.find((e) => e.type === 'alpha')?.enabled).toBe(true);

      // r512 allowlist-miss row: custom cannot add an extractor the plugin
      // allowlist excluded (plugin_enabled=false dominates the notebook mode).
      const patch = await patchExtractors(notebookId, {
        mode: 'custom',
        enabledExtractors: ['beta'],
      });
      expect(patch.status).toBe(400);
      expect(patch.body.errorCode).toBe('INVALID_REQUEST');
    } finally {
      resetConfig({
        models: { defaults: { chat: 'test-chat' }, available: [] },
        raw: {
          plugins: { load_order: ['extractor-alpha', 'extractor-beta', 'extractor-patterned'] },
        },
      });
      pluginRegistry.reset();
      registerFakeSlice();
      await pluginRegistry.ensureLoaded();
    }
  });
});

describe('r469: no available extractor yields a stable failure', () => {
  it('configured chain without any available extractor fails stably, fabricating nothing', async () => {
    attempts.length = 0;
    // The configured chain holds only an unavailable extractor — no attempt
    // can succeed, and the orchestration must fail stably instead of
    // fabricating a success or pulling in extractors outside the chain.
    let message = '';
    let failed: string[] = [];
    try {
      await extractUrl(URL_HINTED, {}, ['delta']);
    } catch (error) {
      if (error instanceof ExtractionError) {
        message = error.message;
        failed = error.failedExtractors;
      } else {
        throw error;
      }
    }
    expect(message).toContain('All extractors failed');
    expect(failed).toEqual(['delta']);
    expect(attempts).toEqual([]); // nothing attempted, nothing fabricated
  });
});
