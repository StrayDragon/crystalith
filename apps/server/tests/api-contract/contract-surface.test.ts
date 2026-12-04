// covers: r374（workspace-api-contract）+ r238（slides-workflow-plugins）——path id 格式非法统一 422 SCHEMA_VALIDATION_FAILED 信封；官方 reference 插件（slides-slidev）经 tools 面暴露 rich configSchema 与 preview 契约。
// API contract B-class integration tests — surface endpoints that need no AI
// runtime: health guardrail exemption (r348), models list envelope
// (r363/r367) + provider-availability filter (r364) + role filter (r500),
// workspace tools descriptors (r360/r361/r362), global-flat process
// registries (r372), and notebook-scoped lists never dumping all notebooks
// (r381).
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';

import { messages, notebooks, sessions } from '../../src/db/schema.ts';
import { createApp } from '../../src/server.ts';
import { resetConfig } from '../../src/shared/config.ts';
import { resetSlidesProbeCache } from '../../src/shared/slides-availability.ts';
import { getOrm, setupIntegrationEnv, teardownIntegrationEnv } from '../helpers/integration.ts';

const BASE = 'http://test.local';

// One model per known provider + one deliberately unknown provider — the
// models router must filter the unknown one out (r364).
const SEED_MODELS = {
  defaults: { chat: 'chat-known', embedding: 'embed-known' },
  available: [
    {
      id: 'chat-known',
      provider: 'openai',
      model: 'gpt-4o-test',
      displayName: 'Known Chat',
      description: '',
      roles: ['chat'],
      capabilities: [],
      providerConfig: { apiKey: 'test-key' },
    },
    {
      id: 'embed-known',
      provider: 'openai',
      model: 'bge-m3-test',
      displayName: 'Known Embed',
      description: '',
      roles: ['embed'],
      capabilities: [],
      // c130 (r474): embedding capability declaration — must pass through the
      // models list ModelInfo verbatim.
      embedding: { dims: 256, mrlDims: [128, 256], prefixPreset: 'embeddinggemma2' },
      providerConfig: { apiKey: 'test-key' },
    },
    {
      id: 'ghost-model',
      provider: 'no-such-provider',
      model: 'ghost-1',
      displayName: 'Ghost',
      description: '',
      roles: ['chat'],
      capabilities: [],
      providerConfig: { apiKey: 'test-key' },
    },
    {
      id: 'multi-known',
      provider: 'openai',
      model: 'multi-test',
      displayName: 'Multi Role',
      description: '',
      roles: ['chat', 'embed'],
      capabilities: [],
      providerConfig: { apiKey: 'test-key' },
    },
  ],
};

let app: InstanceType<typeof createApp>;
let notebookA: number;

beforeAll(() => {
  setupIntegrationEnv();
  // Pin the Slidev preview probe to a refused loopback port so the tools
  // response is deterministic (SLIDES disabled, descriptors still intact).
  resetConfig({
    models: SEED_MODELS,
    raw: { slides_preview: { base_url: 'http://127.0.0.1:1', probe_timeout_ms: 500 } },
  });
  resetSlidesProbeCache();
  app = createApp();
  const orm = getOrm();
  notebookA = orm.insert(notebooks).values({ name: 'surface-a' }).returning().get().id;
  const notebookB = orm.insert(notebooks).values({ name: 'surface-b' }).returning().get().id;
  const sessionId = orm
    .insert(sessions)
    .values({ notebookId: notebookA, title: 's' })
    .returning()
    .get().id;
  orm.insert(messages).values({ sessionId, role: 'user', content: 'only in A' }).run();
  void notebookB;
});

afterAll(() => {
  teardownIntegrationEnv();
  resetConfig();
});

async function get(path: string) {
  const res = await app.handle(new Request(`${BASE}${path}`));
  const text = await res.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { status: res.status, body };
}

interface ToolShape {
  id: string;
  outputType: string;
  enabled: boolean;
  configSchema: unknown;
  frontendBundle: unknown;
}

async function getTools(): Promise<ToolShape[]> {
  const { status, body } = await get('/v2/workspace/tools');
  expect(status).toBe(200);
  return (body as { tools: ToolShape[] }).tools;
}

describe('r348 health endpoints stay reachable for ops', () => {
  it('health family answers anonymously with guardrails context present', async () => {
    // covers: r348 — /health, /health/dependencies, /v2/health stay usable
    // for ops probes; no guardrail middleware rejects them (no auth headers
    // attached, default guardrail config in effect).
    for (const path of ['/health', '/health/dependencies', '/v2/health']) {
      const { status, body } = await get(path);
      expect(status).toBe(200);
      expect((body as { status?: string }).status).toBe('ok');
    }
  });
});

describe('r363/r367 models list envelope', () => {
  it('list envelope carries a providers field', async () => {
    // covers: r363 — providers lives on the list envelope itself.
    const { status, body } = await get('/v2/models');
    expect(status).toBe(200);
    const list = body as { providers: string[] };
    expect(Array.isArray(list.providers)).toBe(true);
    expect(list.providers).toContain('openai');
  });

  it('list envelope puts defaults at the top level', async () => {
    // covers: r367 — defaults live on the envelope (not inline per-model);
    // list items MAY additionally carry the default markers.
    const { status, body } = await get('/v2/models');
    expect(status).toBe(200);
    const list = body as {
      defaults: Record<string, string | null>;
      models: Array<{ id: string; isDefaultChat: boolean; isDefaultEmbedding: boolean }>;
    };
    expect(list.defaults).toEqual({
      chat: 'chat-known',
      embedding: 'embed-known',
      edit: null,
      autocomplete: null,
    });
    const chat = list.models.find((m) => m.id === 'chat-known');
    expect(chat?.isDefaultChat).toBe(true);
    const embed = list.models.find((m) => m.id === 'embed-known');
    expect(embed?.isDefaultEmbedding).toBe(true);
  });
});

describe('r364 models filter by provider availability', () => {
  it('list excludes models whose provider is not in the registry', async () => {
    // covers: r364
    const { status, body } = await get('/v2/models');
    expect(status).toBe(200);
    const list = body as { models: Array<{ id: string }> };
    expect(list.models.some((m) => m.id === 'ghost-model')).toBe(false);
    expect(list.models.some((m) => m.id === 'chat-known')).toBe(true);
  });

  it('GET single unavailable-provider model returns 404 envelope', async () => {
    // covers: r364
    const { status, body } = await get('/v2/models/ghost-model');
    expect(status).toBe(404);
    expect((body as { errorCode?: string }).errorCode).toBe('NOT_FOUND');
  });

  it('GET single available model returns 200', async () => {
    // covers: r364
    const { status, body } = await get('/v2/models/chat-known');
    expect(status).toBe(200);
    expect((body as { id: string }).id).toBe('chat-known');
  });
});

// r500 covers the optional role query: ModelListQuerySchema validates the enum
// and the models router filters by role; multi-role models surface in both.
describe('models role query filter', () => {
  it('role=chat returns only chat-capable models', async () => {
    // covers: r500
    const { status, body } = await get('/v2/models?role=chat');
    expect(status).toBe(200);
    const list = body as { models: Array<{ id: string; roles: string[] }> };
    expect(list.models.length).toBeGreaterThan(0);
    for (const model of list.models) expect(model.roles).toContain('chat');
    expect(list.models.some((m) => m.id === 'embed-known')).toBe(false);
    expect(list.models.some((m) => m.id === 'multi-known')).toBe(true);
  });

  it('role=embed returns only embed-capable models', async () => {
    // covers: r500
    const { status, body } = await get('/v2/models?role=embed');
    expect(status).toBe(200);
    const list = body as { models: Array<{ id: string; roles: string[] }> };
    const ids = list.models.map((m) => m.id);
    expect(ids).toContain('embed-known');
    expect(ids).toContain('multi-known');
    expect(ids).not.toContain('chat-known');
    for (const model of list.models) expect(model.roles).toContain('embed');
  });

  it('rejects a role outside the enum', async () => {
    // covers: r500
    const { status, body } = await get('/v2/models?role=bogus');
    expect(status).toBe(422);
    expect((body as { errorCode?: string }).errorCode).toBe('SCHEMA_VALIDATION_FAILED');
  });
});

describe('r474 models list surfaces the embedding capability block', () => {
  it('embed entry passes its embedding declaration through in ModelInfo', async () => {
    // covers: r474 — GET /v2/models ModelInfo MUST expose the catalog's
    // optional embedding declaration block (additive passthrough; the
    // declared fields survive verbatim, catalog stays the SSOT).
    const { status, body } = await get('/v2/models');
    expect(status).toBe(200);
    const list = body as {
      models: Array<{
        id: string;
        embedding?: { dims?: number; mrlDims?: number[]; prefixPreset?: string } | null;
      }>;
    };
    const embed = list.models.find((m) => m.id === 'embed-known');
    expect(embed?.embedding).toMatchObject({
      dims: 256,
      mrlDims: [128, 256],
      prefixPreset: 'embeddinggemma2',
    });
  });

  it('entry without a declaration reports embedding as null', async () => {
    // covers: r474 — additive: a chat entry carrying no embedding block
    // reports null (defaults-envelope nullable style), never a stale block.
    const { status, body } = await get('/v2/models');
    expect(status).toBe(200);
    const list = body as { models: Array<{ id: string; embedding?: unknown }> };
    const chat = list.models.find((m) => m.id === 'chat-known');
    expect(chat?.embedding ?? null).toBeNull();
  });
});

describe('r360/r361/r362 workspace tools descriptors', () => {
  it('every tool carries a frontendBundle descriptor field', async () => {
    // covers: r360 — frontendBundle is present on tool objects; builtin
    // output types resolve to a concrete bundle descriptor.
    const tools = await getTools();
    expect(tools.length).toBeGreaterThan(0);
    for (const tool of tools) {
      expect('frontendBundle' in tool).toBe(true);
    }
    const faq = tools.find((t) => t.outputType === 'FAQ');
    expect(faq?.frontendBundle).toMatchObject({ kind: 'builtin', id: 'output-faq' });
  });

  it('SLIDES tool exposes a complete configSchema', async () => {
    // covers: r361 — configSchema covers defaults (incl. frontmatter), all
    // option families, and the active plugin's engine/preview metadata.
    const slides = (await getTools()).find((t) => t.outputType === 'SLIDES');
    const schema = slides?.configSchema as Record<string, unknown> | null;
    expect(schema).not.toBeNull();
    expect(schema?.engine).toBe('slidev');
    expect(schema?.preview).toMatchObject({ service: 'slidev' });
    const defaults = schema?.defaults as Record<string, unknown>;
    for (const key of [
      'quantity',
      'audience',
      'structure',
      'tone',
      'language',
      'density',
      'themePreset',
      'frontmatter',
    ]) {
      expect(key in defaults).toBe(true);
    }
    for (const key of [
      'quantityOptions',
      'audienceOptions',
      'structureOptions',
      'toneOptions',
      'languageOptions',
      'densityOptions',
      'themePresetOptions',
    ]) {
      expect(Array.isArray(schema?.[key])).toBe(true);
    }
  });

  it('tool config endpoint stays consistent with the tools list configSchema', async () => {
    // covers: r362 — /workspace/tools/:id/config returns the same defaults
    // the tools list advertises for SLIDES.
    const slides = (await getTools()).find((t) => t.outputType === 'SLIDES');
    const fromList = slides?.configSchema as { defaults: unknown };
    const { status, body } = await get('/v2/workspace/tools/slides/config');
    expect(status).toBe(200);
    expect((body as { defaults?: unknown }).defaults).toEqual(fromList.defaults);
  });
});

describe('r372 process registry endpoints stay global flat', () => {
  it('GET /v2/sources/parsers returns the parser registry at the flat path', async () => {
    // covers: r372, r498
    const { status, body } = await get('/v2/sources/parsers');
    expect(status).toBe(200);
    const parsers = body as Array<{
      id: string;
      name: string;
      mimeTypes: string[];
      extensions: string[];
      pluginId?: string;
    }>;
    expect(Array.isArray(parsers)).toBe(true);
    expect(parsers.length).toBeGreaterThan(0);
    for (const parser of parsers) {
      expect(typeof parser.id).toBe('string');
      expect(typeof parser.name).toBe('string');
      expect(Array.isArray(parser.mimeTypes)).toBe(true);
      expect(Array.isArray(parser.extensions)).toBe(true);
      expect(typeof parser.pluginId).toBe('string');
    }
    const byId = new Map(parsers.map((p) => [p.id, p]));
    expect(byId.get('text')?.pluginId).toBe('parser-text');
    expect(byId.get('pdf')?.pluginId).toBe('parser-pdf');
    expect(byId.get('html')?.pluginId).toBe('parser-html');
    expect(byId.get('csv')?.pluginId).toBe('parser-csv');
    expect(byId.get('docx')?.pluginId).toBe('parser-docx');
    expect(byId.get('docx')?.extensions).toContain('.docx');
  });

  it('parsers registry is not nested under /v2/notebooks/:nid', async () => {
    // covers: r372 — the nested path is NOT served by the parser registry.
    // Implementation note: the request falls into the `:sid` source route and
    // fails path-id validation (422 per r374) instead of a bare 404.
    const { status, body } = await get(`/v2/notebooks/${notebookA}/sources/parsers`);
    expect(status).toBe(422);
    expect((body as { errorCode?: string }).errorCode).toBe('SCHEMA_VALIDATION_FAILED');
    expect(Array.isArray(body)).toBe(false);
  });

  it('other process-level registries stay flat too', async () => {
    // covers: r372 — notebooks list, models, prompt-presets, templates remain
    // global flat endpoints.
    for (const path of ['/v2/notebooks', '/v2/models', '/v2/prompt-presets', '/v2/templates']) {
      const { status } = await get(path);
      expect(status).toBe(200);
    }
  });
});

describe('r381 notebook-scoped lists never dump all notebooks', () => {
  it('flat scoped list paths are rejected, not served as aggregate dumps', async () => {
    // covers: r381 — a scoped list requested without its notebook filter
    // (the flat alias path) MUST be rejected with the unified envelope and
    // MUST NOT return an aggregate of all notebooks. Note: since c90 the
    // flat aliases are removed entirely, so the rejection manifests as 404
    // rather than 400 (see report; rule text unchanged).
    for (const path of [
      '/v2/outputs',
      '/v2/sources',
      '/v2/sessions',
      '/v2/messages',
      '/v2/studio/slides',
    ]) {
      const { status, body } = await get(path);
      expect(status).toBe(404);
      expect((body as { errorCode?: string }).errorCode).toBe('NOT_FOUND');
    }
  });

  it('notebook-scoped list returns only rows of the path notebook', async () => {
    // covers: r381
    const { status, body } = await get(`/v2/notebooks/${notebookA}/sessions`);
    expect(status).toBe(200);
    const page = body as { items: Array<{ notebookId: number }> };
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.items.every((s) => s.notebookId === notebookA)).toBe(true);
  });
});
