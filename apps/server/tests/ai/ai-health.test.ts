/**
 * probeAiHealth tiers: basic = config + models-list reachability (host-deduped),
 * full = real embedding inference + chat model presence. Never throws.
 */
import { describe, expect, it } from 'bun:test';

import type { ModelConfig } from '@crystalith/shared';

import { probeAiHealth, probeAiHealthTarget } from '../../src/shared/ai-health.ts';

function model(overrides: Partial<ModelConfig>): ModelConfig {
  return {
    id: 'm1',
    provider: 'openai-compatible',
    model: 'embed-model',
    displayName: 'M1',
    description: '',
    roles: ['embed'],
    capabilities: [],
    providerConfig: { baseUrl: 'http://localhost:1234/v1/', apiKey: null },
    ...overrides,
  };
}

function okListFetch(ids: string[], calls: string[]): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return new Response(JSON.stringify({ data: ids.map((id) => ({ id })) }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
}

const embedModel = model({ id: 'embed-1', model: 'embed-model', roles: ['embed'] });
const chatModel = model({ id: 'chat-1', model: 'chat-model', roles: ['chat'] });

describe('probeAiHealth basic', () => {
  it('reports disabled targets when no default models are configured', async () => {
    const res = await probeAiHealth('basic', { embeddingModel: null, chatModel: null });
    expect(res.level).toBe('basic');
    expect(res.status).toBe('disabled');
    expect(res.targets.map((t) => t.errorCode)).toEqual([
      'embedding_not_configured',
      'chat_not_configured',
    ]);
    expect(res.targets.every((t) => t.healthy === null && !t.configured)).toBe(true);
  });

  it('marks reachable hosts healthy and dedupes probes per host', async () => {
    const calls: string[] = [];
    const res = await probeAiHealth('basic', {
      embeddingModel: embedModel,
      chatModel,
      fetchFn: okListFetch(['embed-model', 'chat-model'], calls),
    });
    expect(res.status).toBe('ok');
    expect(res.targets.every((t) => t.status === 'healthy' && t.healthy === true)).toBe(true);
    expect(res.targets[0]?.endpoint).toBe('http://localhost:1234/v1');
    expect(calls).toEqual(['http://localhost:1234/v1/models']);
  });

  it('degrades unreachable hosts without throwing', async () => {
    const failing = (async () => {
      throw new Error('connect ECONNREFUSED');
    }) as typeof fetch;
    const res = await probeAiHealth('basic', {
      embeddingModel: embedModel,
      chatModel: null,
      fetchFn: failing,
    });
    const embedding = res.targets[0];
    expect(embedding?.status).toBe('degraded');
    expect(embedding?.errorCode).toBe('ai_unreachable');
    expect(res.status).toBe('degraded');
  });

  it('reports http errors from the models endpoint', async () => {
    const http500 = (async () => new Response('boom', { status: 503 })) as typeof fetch;
    const res = await probeAiHealth('basic', {
      embeddingModel: embedModel,
      chatModel: null,
      fetchFn: http500,
    });
    expect(res.targets[0]?.errorCode).toBe('ai_http_error');
    expect(res.targets[0]?.error).toContain('503');
  });

  it('treats the NOT-SET config-template sentinel as an unconfigured endpoint', async () => {
    const calls: string[] = [];
    const res = await probeAiHealth('basic', {
      embeddingModel: model({ providerConfig: { baseUrl: 'NOT-SET' } }),
      chatModel: null,
      fetchFn: okListFetch([], calls),
    });
    expect(res.targets[0]?.status).toBe('degraded');
    expect(res.targets[0]?.healthy).toBe(false);
    expect(res.targets[0]?.errorCode).toBe('ai_endpoint_unknown');
    expect(res.targets[0]?.endpoint).toBeNull();
    expect(calls).toEqual([]);
  });

  it('does not probe unknown providers', async () => {
    const calls: string[] = [];
    const res = await probeAiHealth('basic', {
      embeddingModel: model({ provider: 'nope', providerConfig: { baseUrl: 'http://x/v1' } }),
      chatModel: null,
      fetchFn: okListFetch([], calls),
    });
    expect(res.targets[0]?.status).toBe('unknown');
    expect(res.targets[0]?.errorCode).toBe('ai_provider_unknown');
    expect(calls).toEqual([]);
  });
});

describe('probeAiHealth full', () => {
  it('runs a real embedding inference and flags inferenceChecked', async () => {
    const calls: string[] = [];
    const res = await probeAiHealth('full', {
      embeddingModel: embedModel,
      chatModel,
      fetchFn: okListFetch(['embed-model', 'chat-model'], calls),
      embedFn: async () => new Float32Array([0.1, 0.2, 0.3]),
    });
    const embedding = res.targets[0];
    expect(embedding?.status).toBe('healthy');
    expect(embedding?.inferenceChecked).toBe(true);
    expect(res.targets[1]?.status).toBe('healthy');
  });

  it('degrades when the embedding inference fails', async () => {
    const calls: string[] = [];
    const res = await probeAiHealth('full', {
      embeddingModel: embedModel,
      chatModel: null,
      fetchFn: okListFetch(['embed-model'], calls),
      embedFn: async () => {
        throw new Error('server down');
      },
    });
    expect(res.targets[0]?.status).toBe('degraded');
    expect(res.targets[0]?.errorCode).toBe('ai_inference_failed');
    expect(res.targets[0]?.inferenceChecked).toBe(true);
  });

  it('probes a single target without touching the other target', async () => {
    const calls: string[] = [];
    let embedCalls = 0;
    const res = await probeAiHealthTarget('chat', 'full', {
      embeddingModel: embedModel,
      chatModel,
      fetchFn: okListFetch(['chat-model'], calls),
      embedFn: async () => {
        embedCalls += 1;
        return new Float32Array([0.1]);
      },
    });
    expect(res.targets).toHaveLength(1);
    expect(res.targets[0]?.target).toBe('chat');
    expect(res.targets[0]?.status).toBe('healthy');
    expect(embedCalls).toBe(0);
    expect(calls).toEqual(['http://localhost:1234/v1/models']);
  });

  it('degrades chat when the configured model is absent from the host list', async () => {
    const calls: string[] = [];
    const res = await probeAiHealth('full', {
      embeddingModel: embedModel,
      chatModel,
      fetchFn: okListFetch(['embed-model'], calls),
      embedFn: async () => new Float32Array([0.1]),
    });
    const chat = res.targets[1];
    expect(chat?.status).toBe('degraded');
    expect(chat?.errorCode).toBe('ai_model_not_available');
    expect(chat?.inferenceChecked).toBe(false);
  });
});
