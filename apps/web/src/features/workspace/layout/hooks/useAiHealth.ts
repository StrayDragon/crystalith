import type { AiHealthLevel, AiHealthResponse, AiHealthTarget } from '@crystalith/shared';
import { useEffect, useRef, useState } from 'react';
import useSWR from 'swr';

/**
 * AI model health (/health/ai/<target>, independent of /health/dependencies).
 *
 * Basic tier loads on mount, revalidates on window focus, and refreshes
 * every 60s while the tab is visible (SWR pauses the interval when hidden),
 * so the header dot stays timely. Server-side basic results are cached 30s
 * single-flight process-wide, bounding host probes regardless of tab count.
 * Full tier runs on demand per target from the diagnostics dialog, and a
 * finished full result is synced straight into the basic cache so the dot
 * updates immediately without waiting for the next basic refresh.
 */
export type AiHealthDotState = 'healthy' | 'degraded' | 'unknown';
export type AiHealthTargetKind = 'embedding' | 'chat';

/** Header-dot freshness interval for the basic tier (visible tab only). */
const BASIC_REFRESH_INTERVAL_MS = 60_000;

/**
 * A target blocks the "healthy" dot when it is degraded or unconfigured.
 * An unprobeable embedding target also counts: it is the QA prerequisite,
 * and "cannot prove healthy" must not render as green/gray-normal.
 */
function isBadTarget(t: AiHealthTarget): boolean {
  return (
    t.status === 'degraded' || !t.configured || (t.target === 'embedding' && t.status === 'unknown')
  );
}

export function deriveAiHealthDotState(
  data: AiHealthResponse | null | undefined,
): AiHealthDotState {
  if (!data || data.targets.length === 0) return 'unknown';
  if (data.targets.some(isBadTarget)) return 'degraded';
  if (data.targets.some((t) => t.status === 'unknown')) return 'unknown';
  return 'healthy';
}

export function summarizeAiHealth(data: AiHealthResponse | null | undefined): string {
  if (!data || data.targets.length === 0) return 'AI 健康状态未知';
  const bad = data.targets.filter(isBadTarget);
  if (bad.length === 0) {
    return data.targets.some((t) => t.status === 'unknown') ? 'AI 健康状态未知' : 'AI 模型健康';
  }
  return bad.map((t) => (t.configured ? `${t.service}不可用` : `${t.service}未配置`)).join('；');
}

function isAiHealthResponse(value: unknown): value is AiHealthResponse {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.status === 'string' &&
    (record.level === 'basic' || record.level === 'full') &&
    Array.isArray(record.targets)
  );
}

async function fetchAiHealth(
  kind: AiHealthTargetKind,
  level: AiHealthLevel,
  force = false,
): Promise<AiHealthResponse> {
  const query = force ? `?level=${level}&force=1` : `?level=${level}`;
  const res = await fetch(`/health/ai/${kind}${query}`, {
    method: 'GET',
    headers: { accept: 'application/json' },
    cache: force ? 'no-store' : 'default',
  });
  if (!res.ok) {
    throw new Error(`AI 健康检查失败（HTTP ${res.status}）`);
  }
  const raw: unknown = await res.json();
  if (!isAiHealthResponse(raw)) {
    throw new Error('AI 健康响应格式无效');
  }
  return raw;
}

function firstTarget(data: AiHealthResponse | null | undefined): AiHealthTarget | undefined {
  return data?.targets[0];
}

function overallStatus(targets: AiHealthTarget[]): string {
  if (targets.some((t) => t.status === 'degraded')) return 'degraded';
  if (targets.some((t) => t.status === 'unknown')) return 'unknown';
  if (targets.every((t) => t.status === 'disabled')) return 'disabled';
  return 'ok';
}

function combineResponse(
  sources: Array<AiHealthResponse | null | undefined>,
  level: AiHealthLevel,
): AiHealthResponse | null {
  const targets = sources.map(firstTarget).filter((t): t is AiHealthTarget => t !== undefined);
  if (targets.length === 0) return null;
  const generatedAt = sources.reduce(
    (latest, src) => (src && src.generatedAt > latest ? src.generatedAt : latest),
    '',
  );
  return {
    status: overallStatus(targets),
    level,
    generatedAt: generatedAt || new Date(0).toISOString(),
    targets,
  };
}

function errorText(error: unknown): string {
  if (!error) return '';
  return error instanceof Error ? error.message : String(error);
}

function useTargetHealth(kind: AiHealthTargetKind, enabled: boolean) {
  const [fullNonce, setFullNonce] = useState(0);
  const syncedFullNonceRef = useRef(0);
  const basicKey = enabled ? `workspace/health/ai/${kind}?level=basic` : null;
  const fullKey =
    enabled && fullNonce > 0 ? `workspace/health/ai/${kind}?level=full#${fullNonce}` : null;
  const basic = useSWR<AiHealthResponse>(basicKey, () => fetchAiHealth(kind, 'basic'), {
    refreshInterval: BASIC_REFRESH_INTERVAL_MS,
  });
  const full = useSWR<AiHealthResponse>(fullKey, () => fetchAiHealth(kind, 'full'), {
    // ~keep — full tier 按需真实推理约束，仅存于此注释
    // Full tier is on-demand only: never auto-revalidate (it may run real inference).
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
  });
  const fullData = full.data;
  const mutateBasic = basic.mutate;
  useEffect(() => {
    // ~keep — header dot 同步与 mutate 边界约束，仅存于此注释
    // Sync the header dot immediately: a finished full probe is fresher than basic.
    // Bound mutate (not the global cache) so custom SWR providers are respected.
    if (fullData && syncedFullNonceRef.current !== fullNonce) {
      syncedFullNonceRef.current = fullNonce;
      void mutateBasic(fullData, { populateCache: true, revalidate: false });
    }
  }, [fullData, fullNonce, mutateBasic]);
  return {
    basic,
    full,
    fullLoading: enabled && fullNonce > 0 && full.isLoading,
    runFull: () => setFullNonce((n) => n + 1),
  };
}

export function useAiHealth(options?: { enabled?: boolean }) {
  const enabled = options?.enabled ?? true;
  const emb = useTargetHealth('embedding', enabled);
  const chat = useTargetHealth('chat', enabled);

  const basicData = combineResponse([emb.basic.data, chat.basic.data], 'basic');
  const displayData = combineResponse(
    [emb.full.data ?? emb.basic.data, chat.full.data ?? chat.basic.data],
    emb.full.data && chat.full.data ? 'full' : 'basic',
  );

  return {
    /** Display data for the dialog: full-tier results override basic per target. */
    data: displayData,
    /** Basic-tier data for the header dot (full-tier results sync into it on completion). */
    basicData,
    isLoading: emb.basic.isLoading || chat.basic.isLoading,
    error: errorText(emb.basic.error) || errorText(chat.basic.error),
    refresh: async () => {
      const [embRes, chatRes] = await Promise.all([
        fetchAiHealth('embedding', 'basic', true),
        fetchAiHealth('chat', 'basic', true),
      ]);
      await Promise.all([
        emb.basic.mutate(embRes, { revalidate: false, populateCache: true }),
        chat.basic.mutate(chatRes, { revalidate: false, populateCache: true }),
      ]);
      return combineResponse([embRes, chatRes], 'basic');
    },
    fullData: combineResponse([emb.full.data, chat.full.data], 'full'),
    fullLoadingByTarget: {
      embedding: emb.fullLoading,
      chat: chat.fullLoading,
    },
    fullError: errorText(emb.full.error) || errorText(chat.full.error),
    runFullCheck: (kind: AiHealthTargetKind) =>
      kind === 'embedding' ? emb.runFull() : chat.runFull(),
  };
}
