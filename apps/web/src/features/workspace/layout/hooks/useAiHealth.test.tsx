import type { AiHealthResponse } from '@crystalith/shared';
// covers: /health/ai/<target> 分级探测——basic 按目标取数驱动状态灯（mount/聚焦/60s 可见时轮询），full 按目标独立触发且结果即时同步状态灯。
import { beforeEach, expect, test } from '@rstest/core';
import { act, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { SWRConfig } from 'swr';

import { server } from '../../../../test-utils/msw/server';
import { renderHook } from '../../../../test-utils/renderHook';
import { deriveAiHealthDotState, summarizeAiHealth, useAiHealth } from './useAiHealth';

function wrapSWR({ children }: { children: ReactNode }) {
  return (
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, revalidateOnFocus: false }}>
      {children}
    </SWRConfig>
  );
}

const requested: string[] = [];

function registerHandlers() {
  server.use(
    http.get('*/health/ai/embedding', ({ request }) => {
      const level = new URL(request.url).searchParams.get('level') === 'full' ? 'full' : 'basic';
      requested.push(`embedding:${level}`);
      const t = target(
        level === 'full'
          ? { inferenceChecked: true }
          : { status: 'degraded', healthy: false, errorCode: 'ai_unreachable' },
      );
      return HttpResponse.json({
        status: 'ok',
        level,
        generatedAt: '2026-01-01T00:00:00Z',
        targets: [t],
      } satisfies AiHealthResponse);
    }),
    http.get('*/health/ai/chat', ({ request }) => {
      const level = new URL(request.url).searchParams.get('level') === 'full' ? 'full' : 'basic';
      requested.push(`chat:${level}`);
      const t = target({ target: 'chat', service: '聊天模型', model: 'chat-1' });
      return HttpResponse.json({
        status: 'ok',
        level,
        generatedAt: '2026-01-01T00:00:00Z',
        targets: [t],
      } satisfies AiHealthResponse);
    }),
  );
}

function target(
  overrides: Partial<AiHealthResponse['targets'][number]> = {},
): AiHealthResponse['targets'][number] {
  return {
    target: 'embedding',
    service: 'Embedding 模型',
    configured: true,
    provider: 'openai-compatible',
    model: 'embed-1',
    endpoint: 'http://localhost:1234/v1',
    status: 'healthy',
    healthy: true,
    ...overrides,
  } as AiHealthResponse['targets'][number];
}

function payload(
  targets: AiHealthResponse['targets'],
  level: 'basic' | 'full' = 'basic',
): AiHealthResponse {
  return { status: 'ok', level, generatedAt: '2026-01-01T00:00:00Z', targets } as AiHealthResponse;
}

beforeEach(() => {
  server.resetHandlers();
  requested.length = 0;
});

test('deriveAiHealthDotState: embedding unknown counts as degraded', () => {
  expect(deriveAiHealthDotState(null)).toBe('unknown');
  expect(deriveAiHealthDotState(payload([target()]))).toBe('healthy');
  // embedding target with unprobeable status -> degraded (QA prerequisite)
  expect(deriveAiHealthDotState(payload([target({ status: 'unknown', healthy: null })]))).toBe(
    'degraded',
  );
  // chat-only unknown stays unknown
  expect(
    deriveAiHealthDotState(
      payload([
        target(),
        target({ target: 'chat', service: '聊天模型', status: 'unknown', healthy: null }),
      ]),
    ),
  ).toBe('unknown');
  expect(deriveAiHealthDotState(payload([target({ status: 'degraded', healthy: false })]))).toBe(
    'degraded',
  );
  expect(
    deriveAiHealthDotState(
      payload([target({ configured: false, status: 'disabled', healthy: null })]),
    ),
  ).toBe('degraded');
  expect(summarizeAiHealth(payload([target()]))).toBe('AI 模型健康');
  expect(summarizeAiHealth(payload([target({ status: 'degraded', healthy: false })]))).toContain(
    '不可用',
  );
});

test('useAiHealth fetches basic per target; runFullCheck only touches its target', async () => {
  registerHandlers();

  const { result } = renderHook(() => useAiHealth({ enabled: true }), { wrapper: wrapSWR });

  await waitFor(() => {
    expect(result.current.basicData?.targets).toHaveLength(2);
  });
  expect(deriveAiHealthDotState(result.current.basicData)).toBe('degraded');
  expect(requested.sort()).toEqual(['chat:basic', 'embedding:basic']);

  await act(async () => {
    result.current.runFullCheck('embedding');
  });

  await waitFor(() => {
    expect(result.current.data?.targets[0]?.inferenceChecked).toBe(true);
  });
  // chat full was never requested; the finished full result syncs into the
  // basic cache immediately, so the header dot follows without a refresh cycle
  expect(requested).not.toContain('chat:full');
  await waitFor(() => {
    expect(result.current.basicData?.targets[0]?.inferenceChecked).toBe(true);
  });
  expect(deriveAiHealthDotState(result.current.basicData)).toBe('healthy');
});
