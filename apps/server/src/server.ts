import {
  AiHealthQuerySchema,
  AiHealthResponseSchema,
  ApiRootSchema,
  DEFAULT_SERVER_PORT,
  HealthDependenciesSchema,
  HealthResponseSchema,
  type AiHealthResponse,
  type HealthDependencies,
} from '@crystalith/shared';
import { openapi } from '@elysiajs/openapi';
import { Elysia, NotFoundError } from 'elysia';

import { generateAsyncApiDocument } from './asyncapi.ts';
// Feature routers — each exports an Elysia instance + registers OpenAPI docs
// 15 routers total (removed: citations, eval, refine, tasks, strategies HTTP)
import { commandsRouter } from './features/commands/router.ts';
import { generationTypesRouter } from './features/generation-types/router.ts';
import { messagesRouter } from './features/messages/router.ts';
import { modelsRouter } from './features/models/router.ts';
import { notebooksRouter } from './features/notebooks/router.ts';
import { outputsRouter } from './features/outputs/router.ts';
import { promptPresetsRouter } from './features/prompt-presets/router.ts';
import { qaRouter } from './features/qa/router.ts';
import { researchRouter } from './features/research/router.ts';
import { searchRouter } from './features/search/router.ts';
import { sessionsRouter } from './features/sessions/router.ts';
import { sourceConnectorsRouter } from './features/source-connectors/router.ts';
import { sourcesRouter } from './features/sources/router.ts';
import { searchIndexRouter } from './features/sources/search-index.router.ts';
import { sourceExtrasRouter } from './features/sources/source-extras.router.ts';
import { studioRouter } from './features/studio/router.ts';
import { templatesRouter } from './features/templates/router.ts';
import { workspaceRouter } from './features/workspace/router.ts';
import { generateOpenApiDocument, registerApiDoc } from './openapi.ts';
import { pluginRegistry } from './plugins/registry.ts';
import { recoverInterruptedJobs } from './rag/index-rebuild.ts';
import { probeAiHealth, probeAiHealthTarget } from './shared/ai-health.ts';
import { getDefaultChatModel } from './shared/config.ts';
import { ErrorCode, sendError, AppHttpError, describeUnknownError } from './shared/errors.ts';
import { probeHealthDependencies } from './shared/health.ts';
import { logger, requestContext } from './shared/logger.ts';
import { SERVER_VERSION } from './shared/version.ts';
import { resolveWebDistRoot, webStaticRoutes } from './shared/web-static.ts';

// ---------------------------------------------------------------------------
// Scaffold OpenAPI docs
// ---------------------------------------------------------------------------

registerApiDoc([
  {
    path: '/v2/health',
    method: 'get',
    summary: '服务健康检查',
    tags: ['system'],
    responses: { 200: { description: '健康状态' } },
  },
  {
    path: '/health',
    method: 'get',
    summary: '进程存活探针（反向代理 /health 路由上游）',
    tags: ['system'],
    responses: { 200: { description: '健康状态' } },
  },
  {
    path: '/health/dependencies',
    method: 'get',
    summary: '核心与可选依赖健康探测（SearXNG 等，含端点与降级原因）',
    tags: ['system'],
    responses: { 200: { description: '依赖健康明细' } },
  },
  {
    path: '/health/ai',
    method: 'get',
    summary: 'AI 模型健康探测（basic = 配置 + 宿主模型列表探活；full 追加 Embedding 向量化实测）',
    tags: ['system'],
    responses: { 200: { description: 'AI 模型健康明细（全部目标）' } },
  },
  {
    path: '/health/ai/embedding',
    method: 'get',
    summary: 'Embedding 模型健康探测（分级同 /health/ai，仅 Embedding 目标）',
    tags: ['system'],
    responses: { 200: { description: 'Embedding 健康明细' } },
  },
  {
    path: '/health/ai/chat',
    method: 'get',
    summary: '聊天模型健康探测（分级同 /health/ai，仅聊天目标）',
    tags: ['system'],
    responses: { 200: { description: '聊天模型健康明细' } },
  },
]);

// ---------------------------------------------------------------------------
// App — 15 feature routers
//
// `createApp()` builds the Elysia instance without listening; the production
// entry calls `.listen()` below, while tests import `createApp` to run
// requests in-process via `app.handle()` without binding a port.
// ---------------------------------------------------------------------------

export function createApp() {
  // Per-request start times for the access log (Request objects are unique).
  const requestStart = new WeakMap<object, number>();
  // Probes & generated docs are polled constantly — never access-log them.
  const SKIP_ACCESS_LOG = new Set([
    '/health',
    '/health/ai',
    '/health/ai/chat',
    '/health/ai/embedding',
    '/health/dependencies',
    '/v2',
    '/v2/health',
    '/openapi.json',
    '/asyncapi.json',
  ]);

  return (
    new Elysia()
      .onRequest(({ request, set }) => {
        // Correlation id: honor upstream (reverse proxy) or mint one.
        const requestId = request.headers.get('x-request-id') ?? crypto.randomUUID();
        set.headers['x-request-id'] = requestId;
        requestStart.set(request, performance.now());
        // Propagate to every async continuation (handlers, services, SSE ticks)
        // so service-layer logger calls carry the same requestId.
        requestContext.enterWith({ requestId });
      })
      .onAfterResponse(({ request, set }) => {
        const path = new URL(request.url).pathname;
        if (SKIP_ACCESS_LOG.has(path)) return;
        const t0 = requestStart.get(request);
        const durationMs = t0 === undefined ? null : Math.round(performance.now() - t0);
        const status = typeof set.status === 'number' ? set.status : 200;
        const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
        logger[level]('http', {
          requestId: set.headers['x-request-id'],
          method: request.method,
          path,
          status,
          durationMs,
        });
      })
      .onError(({ error, set, code, request }) => {
        if (error instanceof AppHttpError) {
          return sendError(set, error.code, error.message, error.details, error.retryAfter);
        }
        // Normalize Elysia NotFoundError / NOT_FOUND into ErrorEnvelope (c65).
        if (code === 'NOT_FOUND' || error instanceof NotFoundError) {
          const message =
            error instanceof Error && error.message ? error.message : 'Resource not found';
          return sendError(set, ErrorCode.NOT_FOUND, message);
        }
        // Validation failures → structured envelope instead of plain text.
        if (code === 'VALIDATION') {
          const message =
            error instanceof Error && error.message ? error.message : 'Request validation failed';
          return sendError(set, ErrorCode.SCHEMA_VALIDATION_FAILED, message);
        }
        // Malformed request body (invalid JSON / wrong encoding) is a client
        // error — 400 with the envelope, not the 500 fallthrough.
        if (code === 'PARSE') {
          const message =
            error instanceof Error && error.message
              ? error.message
              : 'Request body could not be parsed';
          return sendError(set, ErrorCode.INVALID_REQUEST, message);
        }
        // Fallthrough: unexpected errors still get the ErrorEnvelope shape
        // (previously plain-text "Internal Server Error" 500s).
        logger.error('unhandled-error', {
          requestId: set.headers['x-request-id'],
          method: request.method,
          path: new URL(request.url).pathname,
          errCode: code,
          message: describeUnknownError(error),
          stack: error instanceof Error ? error.stack : undefined,
        });
        const message =
          error instanceof Error && error.message ? error.message : 'Internal server error';
        return sendError(set, ErrorCode.INTERNAL_ERROR, message);
      })
      .use(
        openapi({
          provider: 'scalar',
          path: '/openapi',
          specPath: '/openapi.json',
          scalar: {
            showSidebar: true,
            hideModels: true,
            // Use path as endpoint heading (summary is now the path via registerApiDoc)
            defaultOpenAllTags: false,
            customCss: `:root { --scalar-radius: 6px; }`,
          },
          documentation: {
            info: {
              title: 'Crystalith v2 API',
              version: SERVER_VERSION,
              description: 'RAG-powered knowledge notebook — v2 API',
            },
          },
        }),
      )
      .get('/health', () => ({ status: 'ok', version: SERVER_VERSION }), {
        response: HealthResponseSchema,
      })
      .get(
        '/health/dependencies',
        async (): Promise<HealthDependencies> => probeHealthDependencies(),
        { response: HealthDependenciesSchema },
      )
      .get(
        '/health/ai',
        async ({ query }): Promise<AiHealthResponse> =>
          probeAiHealth(query.level, {}, { force: query.force === '1' }),
        { query: AiHealthQuerySchema, response: AiHealthResponseSchema },
      )
      .get(
        '/health/ai/embedding',
        async ({ query }): Promise<AiHealthResponse> =>
          probeAiHealthTarget('embedding', query.level, {}, { force: query.force === '1' }),
        { query: AiHealthQuerySchema, response: AiHealthResponseSchema },
      )
      .get(
        '/health/ai/chat',
        async ({ query }): Promise<AiHealthResponse> =>
          probeAiHealthTarget('chat', query.level, {}, { force: query.force === '1' }),
        { query: AiHealthQuerySchema, response: AiHealthResponseSchema },
      )
      .get('/openapi.json', () => generateOpenApiDocument())
      .get('/asyncapi.json', () => generateAsyncApiDocument())

      .group('/v2', (app) =>
        app
          .get('/', () => ({ message: 'Crystalith v2 API' }), { response: ApiRootSchema })
          .get('/health', () => ({ status: 'ok' }), { response: HealthResponseSchema }),
      )

      .use(notebooksRouter)
      .use(sessionsRouter)
      .use(messagesRouter)
      .use(sourcesRouter)
      .use(sourceExtrasRouter)
      .use(searchIndexRouter)
      .use(searchRouter)
      .use(qaRouter)
      .use(generationTypesRouter)
      .use(researchRouter)
      .use(outputsRouter)
      .use(modelsRouter)
      .use(studioRouter)
      .use(templatesRouter)
      .use(promptPresetsRouter)
      .use(sourceConnectorsRouter)
      .use(commandsRouter)
      .use(workspaceRouter)
      // Static SPA hosting (single-binary web mode). Registered last so every
      // API route wins over the `/*` catch-all; null root → API-only headless.
      .use(webStaticRoutes(resolveWebDistRoot()))
  );
}

// app.yaml renders gateway-chat-primary's model to the literal 'NOT-SET'
// placeholder when CL_CHAT_MODEL is unset; catch it here with an actionable
// message instead of a cryptic gateway error on the first chat call.
function preflightDefaultChatModel(): void {
  const model = getDefaultChatModel();
  const name = model?.model.trim();
  if (name && name !== 'NOT-SET') return;
  console.error(
    [
      '❌ 启动 preflight 失败：默认聊天模型未配置。',
      `   models.defaults.chat '${model?.id ?? '(无可用 chat 模型)'}' 的 model 字段为${name ? `占位符 '${name}'` : '空'}。`,
      '   请设置 CL_CHAT_MODEL（及 CL_CHAT_API_BASE / CL_CHAT_API_KEY）后重启；参见 .env.example 与 config/app.yaml 的 models 段。',
    ].join('\n'),
  );
  process.exit(1);
}

// Only listen when run as the entry point (not when imported by tests).
if (import.meta.main) {
  preflightDefaultChatModel();
  // Load plugins (built-ins + @crystalith-plugin/* externals) before serving.
  await pluginRegistry.ensureLoaded();
  // c131 r480: jobs left `running` by a previous process are crashes/stale —
  // mark them interrupted so the status surface stays honest.
  await recoverInterruptedJobs();
  // Bind loopback by default (parity with v1 `_DEFAULT_LISTEN_HOST = "127.0.0.1"`).
  // v2 has no auth yet (c13 scope), so loopback binding is the primary network
  // exposure guard. Override with CL_SERVER_HOST=0.0.0.0 for docker/LAN once
  // auth is in place.
  const app = createApp().listen({
    hostname: process.env.CL_SERVER_HOST ?? '127.0.0.1',
    port: process.env.CL_SERVER_PORT ? parseInt(process.env.CL_SERVER_PORT) : DEFAULT_SERVER_PORT,
    // Bun default idleTimeout is 10s and closes quiet in-flight responses
    // (incl. SSE waiting on LLM TTFB). Cap at Bun's max; SSE routes also call
    // server.timeout(req, 0) for indefinite streams.
    idleTimeout: 255,
  });
  console.log(
    `🦊 Crystalith v2 server running at http://${app.server?.hostname}:${app.server?.port}`,
  );
}

export type App = ReturnType<typeof createApp>;
