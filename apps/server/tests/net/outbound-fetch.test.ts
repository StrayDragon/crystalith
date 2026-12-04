// covers: r7/r420/r421（architecture-core）
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

import { getProxySettings } from '../../src/shared/config-settings.ts';
import type { ProxySettings } from '../../src/shared/config.ts';
import { resetConfig } from '../../src/shared/config.ts';
import {
  hostMatchesNoProxy,
  outboundFetch,
  resolveOutboundProxy,
} from '../../src/shared/net/outbound-fetch.ts';

function settings(partial: Partial<ProxySettings>): ProxySettings {
  return {
    enabled: false,
    http_url: '',
    https_url: '',
    socks5_url: '',
    no_proxy: ['localhost', '127.0.0.1'],
    ...partial,
  };
}

// CL_PROXY_* env overrides yaml `proxy_settings` (config-settings overlayProxyEnv).
// Bun loads .env into process.env, so tests MUST clear these keys to stay deterministic.
const PROXY_ENV_KEYS = ['CL_PROXY_ENABLED', 'CL_PROXY_HTTP_URL', 'CL_PROXY_HTTPS_URL'] as const;
const savedProxyEnv = new Map(PROXY_ENV_KEYS.map((key) => [key, process.env[key]]));

beforeEach(() => {
  for (const key of PROXY_ENV_KEYS) delete process.env[key];
});

afterEach(() => {
  for (const key of PROXY_ENV_KEYS) {
    const value = savedProxyEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe('resolveOutboundProxy', () => {
  it('returns undefined when disabled', () => {
    expect(
      resolveOutboundProxy(
        'https://api.firecrawl.dev/v2/scrape',
        settings({
          enabled: false,
          https_url: 'http://proxy.example:8080',
        }),
      ),
    ).toBeUndefined();
  });

  it('skips hosts in no_proxy', () => {
    expect(
      resolveOutboundProxy(
        'http://127.0.0.1:8080/search',
        settings({
          enabled: true,
          http_url: 'http://proxy.example:8080',
          no_proxy: ['localhost', '127.0.0.1'],
        }),
      ),
    ).toBeUndefined();
  });

  it('uses https_url for https targets', () => {
    expect(
      resolveOutboundProxy(
        'https://api.firecrawl.dev/v2/scrape',
        settings({
          enabled: true,
          http_url: 'http://http-proxy:1',
          https_url: 'http://https-proxy:2',
        }),
      ),
    ).toBe('http://https-proxy:2');
  });

  it('falls back to http_url when https_url empty', () => {
    expect(
      resolveOutboundProxy(
        'https://r.jina.ai/https://example.com',
        settings({
          enabled: true,
          http_url: 'http://http-proxy:1',
          https_url: '',
        }),
      ),
    ).toBe('http://http-proxy:1');
  });

  it('uses http_url for http targets', () => {
    expect(
      resolveOutboundProxy(
        'http://searx.example/search',
        settings({
          enabled: true,
          http_url: 'http://http-proxy:1',
          https_url: 'http://https-proxy:2',
        }),
      ),
    ).toBe('http://http-proxy:1');
  });

  it('ignores socks5_url (c109)', () => {
    expect(
      resolveOutboundProxy(
        'https://example.com',
        settings({
          enabled: true,
          socks5_url: 'socks5://sock:1080',
          http_url: '',
          https_url: '',
        }),
      ),
    ).toBeUndefined();
  });
});

describe('hostMatchesNoProxy', () => {
  it('matches exact and suffix forms', () => {
    expect(hostMatchesNoProxy('localhost', 'localhost')).toBe(true);
    expect(hostMatchesNoProxy('api.internal.example', '.example')).toBe(true);
    expect(hostMatchesNoProxy('api.internal.example', 'example')).toBe(true);
    expect(hostMatchesNoProxy('evil.com', 'example')).toBe(false);
  });
});

describe('r7 proxy_settings wiring', () => {
  it('reads proxy_settings from config and injects proxy for non-no_proxy targets', () => {
    resetConfig({
      models: { defaults: { chat: 'x', embedding: 'y' }, available: [] },
      raw: {
        proxy_settings: {
          enabled: true,
          http_url: 'http://http-proxy:1',
          https_url: 'http://https-proxy:2',
          socks5_url: '',
          no_proxy: ['localhost'],
        },
      },
    });
    try {
      const proxy = getProxySettings();
      expect(proxy.enabled).toBe(true);
      expect(resolveOutboundProxy('https://api.firecrawl.dev/v2/scrape', proxy)).toBe(
        'http://https-proxy:2',
      );
      expect(resolveOutboundProxy('http://localhost:8080/x', proxy)).toBeUndefined();
    } finally {
      resetConfig();
    }
  });
});

describe('r7 outboundFetch injects proxy into global fetch', () => {
  it('passes proxy for non-no_proxy targets', async () => {
    resetConfig({
      models: { defaults: { chat: 'x', embedding: 'y' }, available: [] },
      raw: {
        proxy_settings: {
          enabled: true,
          http_url: 'http://http-proxy:1',
          https_url: 'http://https-proxy:2',
          socks5_url: '',
          no_proxy: ['localhost'],
        },
      },
    });
    const original = globalThis.fetch;
    const seen: Array<{ proxy?: string }> = [];
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      seen.push(init as unknown as { proxy?: string });
      return new Response('ok');
    }) as typeof fetch;
    try {
      await outboundFetch('https://api.example.com/v1/search');
      expect(seen[0]?.proxy).toBe('http://https-proxy:2');
    } finally {
      globalThis.fetch = original;
      resetConfig();
    }
  });
});
