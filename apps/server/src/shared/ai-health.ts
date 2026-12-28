// ~keep — tiered 设计与失败降级语义，仅存于此注释
// AI model health probing — business logic for GET /health/ai.
//
// Tiered by design (independent of /health/dependencies):
//   basic — config presence + provider hosts' model-list reachability
//           (cheap GET {baseUrl}/models, dashboard polling uses this)
//   full  — basic plus a real embedding inference for the embedding target
//           (manual, on-demand from the diagnostics dialog)
// Never throws — degradation is data, mirroring probeHealthDependencies.

import type {
  AiHealthLevel,
  AiHealthResponse,
  AiHealthTarget,
  ModelConfig,
} from '@crystalith/shared';

import { isKnownProvider } from '../ai/providers.ts';
import { embedSingle } from '../rag/embedder.ts';
import { getDefaultChatModel, getDefaultEmbeddingModel } from './config.ts';

const BASIC_TIMEOUT_MS = 2_000;
const FULL_EMBED_TIMEOUT_MS = 10_000;
const BASIC_CACHE_TTL_MS = 30_000;

/** SDK-default bases for known providers when the model carries no baseUrl. */
const DEFAULT_BASE_URLS: Record<string, string> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  google: 'https://generativelanguage.googleapis.com/v1beta',
  deepseek: 'https://api.deepseek.com/v1',
  groq: 'https://api.groq.com/openai/v1',
  together: 'https://api.together.xyz/v1',
};

const TARGET_META = {
  embedding: {
    service: 'Embedding 模型',
    notConfiguredHint:
      '在系统配置中设置默认 Embedding 模型（models.defaults.embedding），或在 config/app.yaml 的 models.available 中添加 roles 包含 embed 的模型。',
  },
  chat: {
    service: '聊天模型',
    notConfiguredHint:
      '在系统配置中设置默认聊天模型（models.defaults.chat），或在 config/app.yaml 的 models.available 中添加 roles 包含 chat 的模型。',
  },
} as const;

type AiTargetKind = keyof typeof TARGET_META;

interface AiHealthDeps {
  /** Explicit model overrides for tests; undefined resolves the config default. */
  embeddingModel?: ModelConfig | null;
  chatModel?: ModelConfig | null;
  fetchFn?: typeof fetch;
  embedFn?: (text: string) => Promise<Float32Array>;
}

type ModelsProbeResult =
  | { ok: true; latencyMs: number; modelIds: string[] | null }
  | { ok: false; latencyMs: number; errorCode: string; error: string };

function resolveBaseUrl(model: ModelConfig): string | null {
  const configured = model.providerConfig?.baseUrl?.trim().replace(/\/+$/u, '');
  const raw = configured && configured.length > 0 ? configured : DEFAULT_BASE_URLS[model.provider];
  if (!raw) return null;
  // ~keep — NOT-SET 字面量语义（app.yaml 模板），仅存于此注释
  // Config templates render unset env vars as the literal 'NOT-SET'
  // (config/app.yaml) — that is "not configured", not a reachable host.
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  } catch {
    return null;
  }
  return raw;
}

function resolveApiKey(model: ModelConfig): string | undefined {
  const key = model.providerConfig?.apiKey;
  return key ? key : undefined;
}

function isKnown(model: ModelConfig): boolean {
  return isKnownProvider(model.provider) || Boolean(model.sdk);
}

function modelsUrl(provider: string, baseUrl: string): string {
  void provider;
  return `${baseUrl}/models`;
}

function modelsHeaders(model: ModelConfig): HeadersInit | undefined {
  const apiKey = resolveApiKey(model);
  if (!apiKey) return undefined;
  if (model.provider === 'anthropic') {
    return { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' };
  }
  if (model.provider === 'google') {
    return { 'x-goog-api-key': apiKey };
  }
  return { Authorization: `Bearer ${apiKey}` };
}

function parseModelIds(payload: unknown): string[] | null {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;
  const ids: string[] = [];
  const collect = (list: unknown, key: string) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (item && typeof item === 'object') {
        const id = (item as Record<string, unknown>)[key];
        if (typeof id === 'string') ids.push(id);
      }
    }
  };
  collect(record.data, 'id');
  collect(record.models, 'name');
  collect(record.models, 'id');
  return ids.length > 0 ? ids : null;
}

function modelIdListed(modelIds: string[], modelId: string): boolean {
  return modelIds.some((id) => id === modelId || id.endsWith(`/${modelId}`));
}

async function probeModelsHost(
  model: ModelConfig,
  baseUrl: string,
  fetchFn: typeof fetch,
): Promise<ModelsProbeResult> {
  const started = Date.now();
  try {
    const res = await fetchFn(modelsUrl(model.provider, baseUrl), {
      method: 'GET',
      headers: modelsHeaders(model),
      signal: AbortSignal.timeout(BASIC_TIMEOUT_MS),
    });
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      return {
        ok: false,
        latencyMs,
        errorCode: 'ai_http_error',
        error: `模型宿主列表接口返回 HTTP ${res.status}`,
      };
    }
    let modelIds: string[] | null = null;
    try {
      modelIds = parseModelIds(await res.json());
    } catch {
      // ~keep — basic tier 误降级守卫理由，仅存于此注释
      // Reachability alone is enough for the basic tier; an unparsable body
      // must not false-degrade a healthy host.
      modelIds = null;
    }
    return { ok: true, latencyMs, modelIds };
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      errorCode: 'ai_unreachable',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function withTimeout<T>(run: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label}超时（>${ms}ms）`)), ms);
  });
  try {
    return await Promise.race([run, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

const UNREACHABLE_HINT =
  '确认模型服务可达（地址见 endpoint）；若本地推理服务正在维护，此状态为预期，核心功能仍可用。';

interface ProbeTargetArgs {
  target: AiTargetKind;
  model: ModelConfig | null;
  level: AiHealthLevel;
  fetchFn: typeof fetch;
  embedFn: (text: string) => Promise<Float32Array>;
  hostProbeFor: (model: ModelConfig) => Promise<ModelsProbeResult>;
}

type TargetBase = Pick<
  AiHealthTarget,
  'target' | 'service' | 'configured' | 'provider' | 'model' | 'endpoint'
>;

function targetBase(target: AiTargetKind, model: ModelConfig | null): TargetBase {
  return {
    target,
    service: TARGET_META[target].service,
    configured: model !== null,
    provider: model?.provider ?? null,
    model: model?.model ?? null,
    endpoint: model ? resolveBaseUrl(model) : null,
  };
}

function probeFullChat(
  base: TargetBase,
  model: ModelConfig,
  host: Extract<ModelsProbeResult, { ok: true }>,
): AiHealthTarget {
  if (host.modelIds && !modelIdListed(host.modelIds, model.model)) {
    return {
      ...base,
      status: 'degraded',
      healthy: false,
      latencyMs: host.latencyMs,
      inferenceChecked: false,
      errorCode: 'ai_model_not_available',
      error: `宿主模型列表中未找到模型 ${model.model}`,
      recoveryHint: '确认该模型已在推理服务中下载/加载，或在系统配置中更换默认聊天模型。',
    };
  }
  return {
    ...base,
    status: 'healthy',
    healthy: true,
    latencyMs: host.latencyMs,
    inferenceChecked: false,
  };
}

async function probeFullEmbedding(
  base: TargetBase,
  embedFn: ProbeTargetArgs['embedFn'],
): Promise<AiHealthTarget> {
  const started = Date.now();
  try {
    const vector = await withTimeout(embedFn('health'), FULL_EMBED_TIMEOUT_MS, 'Embedding 推理');
    if (vector.length === 0) throw new Error('Embedding 返回空向量');
    return {
      ...base,
      status: 'healthy',
      healthy: true,
      latencyMs: Date.now() - started,
      inferenceChecked: true,
    };
  } catch (error) {
    return {
      ...base,
      status: 'degraded',
      healthy: false,
      latencyMs: Date.now() - started,
      inferenceChecked: true,
      errorCode: 'ai_inference_failed',
      error: error instanceof Error ? error.message : String(error),
      recoveryHint: '向量化调用失败：检查默认 Embedding 模型配置与本地推理服务状态。',
    };
  }
}

async function probeTarget(args: ProbeTargetArgs): Promise<AiHealthTarget> {
  const { target, model, level } = args;
  const meta = TARGET_META[target];
  const base = targetBase(target, model);

  if (!model) {
    return {
      ...base,
      status: 'disabled',
      healthy: null,
      errorCode: `${target}_not_configured`,
      recoveryHint: meta.notConfiguredHint,
    };
  }
  if (!isKnown(model)) {
    return {
      ...base,
      status: 'unknown',
      healthy: null,
      errorCode: 'ai_provider_unknown',
      error: `Unknown provider '${model.provider}'`,
      recoveryHint: '检查模型配置中的 provider 是否为已知提供商，或在系统配置中更换默认模型。',
    };
  }
  if (!base.endpoint) {
    return {
      ...base,
      status: 'degraded',
      healthy: false,
      errorCode: 'ai_endpoint_unknown',
      error: '模型未配置 baseUrl，且该 provider 无默认服务地址',
      recoveryHint: '为该模型配置 providerConfig.baseUrl（本地推理服务地址），再重新检查。',
    };
  }

  const host = await args.hostProbeFor(model);
  if (!host.ok) {
    return {
      ...base,
      status: 'degraded',
      healthy: false,
      latencyMs: host.latencyMs,
      errorCode: host.errorCode,
      error: host.error,
      recoveryHint: UNREACHABLE_HINT,
    };
  }

  if (level === 'full' && target === 'chat') return probeFullChat(base, model, host);
  if (level === 'full' && target === 'embedding') {
    return probeFullEmbedding(base, args.embedFn);
  }
  return {
    ...base,
    status: 'healthy',
    healthy: true,
    latencyMs: host.latencyMs,
    inferenceChecked: false,
  };
}

function degradedFallback(target: AiTargetKind, error: unknown): AiHealthTarget {
  return {
    target,
    service: TARGET_META[target].service,
    configured: false,
    provider: null,
    model: null,
    endpoint: null,
    status: 'degraded',
    healthy: false,
    errorCode: 'ai_probe_failed',
    error: error instanceof Error ? error.message : String(error),
  };
}

interface ResolvedModels {
  embeddingModel: ModelConfig | null;
  chatModel: ModelConfig | null;
}

function resolveTargetModels(deps: AiHealthDeps): ResolvedModels {
  return {
    embeddingModel:
      deps.embeddingModel !== undefined
        ? deps.embeddingModel
        : (getDefaultEmbeddingModel() ?? null),
    chatModel: deps.chatModel !== undefined ? deps.chatModel : (getDefaultChatModel() ?? null),
  };
}

async function probeTargets(
  level: AiHealthLevel,
  deps: AiHealthDeps,
  kinds: AiTargetKind[],
  models: ResolvedModels,
): Promise<AiHealthTarget[]> {
  const fetchFn = deps.fetchFn ?? fetch;
  const embedFn = deps.embedFn ?? embedSingle;
  const hostProbes = new Map<string, Promise<ModelsProbeResult>>();
  const hostProbeFor = (model: ModelConfig): Promise<ModelsProbeResult> => {
    const baseUrl = resolveBaseUrl(model) ?? '';
    const key = `${model.provider}|${baseUrl}|${resolveApiKey(model) ?? ''}`;
    let pending = hostProbes.get(key);
    if (!pending) {
      pending = probeModelsHost(model, baseUrl, fetchFn);
      hostProbes.set(key, pending);
    }
    return pending;
  };

  return Promise.all(
    kinds.map((kind) =>
      probeTarget({
        target: kind,
        model: kind === 'embedding' ? models.embeddingModel : models.chatModel,
        level,
        fetchFn,
        embedFn,
        hostProbeFor,
      }).catch((error: unknown) => degradedFallback(kind, error)),
    ),
  );
}

async function probeAiHealthUncached(
  level: AiHealthLevel,
  deps: AiHealthDeps,
): Promise<AiHealthResponse> {
  const generatedAt = new Date().toISOString();
  let models: ResolvedModels;
  try {
    models = resolveTargetModels(deps);
  } catch (error) {
    return {
      status: 'degraded',
      level,
      generatedAt,
      targets: [degradedFallback('embedding', error), degradedFallback('chat', error)],
    };
  }
  const targets = await probeTargets(level, deps, ['embedding', 'chat'], models);
  return { status: targetsStatus(targets), level, generatedAt, targets };
}

function hasInjectedDeps(deps: AiHealthDeps): boolean {
  return (
    deps.embeddingModel !== undefined ||
    deps.chatModel !== undefined ||
    deps.fetchFn !== undefined ||
    deps.embedFn !== undefined
  );
}

/**
 * Probe a single target (GET /health/ai/<kind>). Basic tier reuses the
 * aggregate cache so per-target dashboard fetches never re-probe the host;
 * the full tier always runs fresh and only touches the requested target.
 */
export async function probeAiHealthTarget(
  kind: AiTargetKind,
  level: AiHealthLevel = 'basic',
  deps: AiHealthDeps = {},
  opts?: { force?: boolean },
): Promise<AiHealthResponse> {
  if (level === 'basic' && !hasInjectedDeps(deps)) {
    const aggregate = await probeAiHealth('basic', {}, opts);
    const targets = aggregate.targets.filter((t) => t.target === kind);
    return {
      status: targetsStatus(targets),
      level: 'basic',
      generatedAt: aggregate.generatedAt,
      targets,
    };
  }
  const generatedAt = new Date().toISOString();
  let targets: AiHealthTarget[];
  try {
    targets = await probeTargets(level, deps, [kind], resolveTargetModels(deps));
  } catch (error) {
    targets = [degradedFallback(kind, error)];
  }
  return { status: targetsStatus(targets), level, generatedAt, targets };
}

function targetsStatus(targets: AiHealthTarget[]): string {
  if (targets.some((t) => t.status === 'degraded')) return 'degraded';
  if (targets.some((t) => t.status === 'unknown')) return 'unknown';
  if (targets.every((t) => t.status === 'disabled')) return 'disabled';
  return 'ok';
}

interface BasicCacheEntry {
  expiresAt: number;
  promise: Promise<AiHealthResponse>;
}

let basicCache: BasicCacheEntry | null = null;

/**
 * Probe AI model health. Basic results are cached 30s (single-flight) so dashboard fetches and
 * dialog refreshes share one host probe; `force`
 * and the full tier always run fresh. Injected deps (tests) bypass the cache.
 */
export async function probeAiHealth(
  level: AiHealthLevel = 'basic',
  deps: AiHealthDeps = {},
  opts?: { force?: boolean },
): Promise<AiHealthResponse> {
  if (level !== 'basic' || hasInjectedDeps(deps)) {
    return probeAiHealthUncached(level, deps);
  }
  const now = Date.now();
  if (!opts?.force && basicCache && now < basicCache.expiresAt) {
    return basicCache.promise;
  }
  const promise = probeAiHealthUncached(level, deps);
  basicCache = { expiresAt: now + BASIC_CACHE_TTL_MS, promise };
  promise.catch(() => {
    if (basicCache?.promise === promise) basicCache = null;
  });
  return promise;
}
