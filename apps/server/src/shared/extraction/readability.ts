// Readability extractor — local content extraction via @mozilla/readability + cheerio.
// Replaces v1's trafilatura (C/Python, no JS equivalent). Used as the first
// fallback extractor because it requires zero API keys.
//
// Extracts: title, content (markdown-like cleaned text), and optional meta
// tags for author, date, language.
import { Readability } from '@mozilla/readability';
// ~keep — bun audit 上游 CVE 钉版与恢复条件，仅存于此注释
// Known issue (bun audit): cheerio@1.2.0 pins css-what@^6 / domutils@^3 /
// parse5@^7 (GHSA-4x64-245j-54h4, GHSA-42h4-gpjh-8xhf, GHSA-wp8c-jm64-5g84).
// Recovery: upgrade cheerio once it allows css-what ^8 / domutils ^4.1, re-run audit.
import * as cheerio from 'cheerio';
// ~keep — @types/jsdom 上游滞后与恢复条件，仅存于此注释
// Known issue: jsdom runtime is 31.x but @types/jsdom's latest on npm is still
// 30.0.0 (DT has not published 31 types); typecheck runs against the previous
// major's definitions (current JSDOM usage is compatible).
// Recovery: upgrade @types/jsdom to 31 in server+web once published, re-run typecheck.
import { JSDOM } from 'jsdom';

import { getSecurityPolicy } from '../config.ts';
import { fetchWithRedirectGuard } from '../net/fetch-with-redirect-guard.ts';
import type { ExtractedContent, Extractor } from './types.ts';

export const readabilityExtractor: Extractor = {
  name: 'readability',

  isAvailable(): boolean {
    // always available — local, no API key needed
    return true;
  },

  async extract(url: string, _config: unknown): Promise<ExtractedContent> {
    // P0-3: fetch directly on this process, so walk redirects with SSRF guard
    // (validates the initial URL and every redirect hop). Jina/Firecrawl fetch
    // on their own infra and do not need this.
    const res = await fetchWithRedirectGuard(url, getSecurityPolicy());
    if (!res.ok) {
      throw new Error(`Fetch failed: ${res.status} ${res.statusText}`);
    }
    const html = await res.text();

    // ~keep — cheerio 首载双重用途（fallback 源），仅存于此注释
    // Extract meta tags with cheerio (loaded first: also the fallback text
    // source when JSDOM/Readability is unavailable — see guard below).
    const $ = cheerio.load(html);

    // ~keep — Bun undici 上游缺口与恢复条件，仅存于此注释
    // Known env gap (same as features/sources/parsers/html.ts): jsdom 31's
    // constructor unconditionally calls undici's `interceptors.decompress`,
    // which Bun's built-in undici lacks (observed on Bun 1.4.5), so
    // `new JSDOM` can throw before parsing. Readability is best-effort:
    // on failure the cheerio body text below is used instead of failing
    // the whole extraction (the chain treats empty content as failure).
    // Recovery: drop this guard once Bun's built-in undici ships `decompress`.
    let article: ReturnType<InstanceType<typeof Readability>['parse']> = null;
    let jsdomFailed = false;
    try {
      const dom = new JSDOM(html, { url });
      article = new Readability(dom.window.document).parse();
    } catch {
      // ~keep — env-gap 失败与空 article 语义区分，仅存于此注释
      // Env-gap failure only (above). A null article from a working
      // Readability parse is NOT a failure here: content stays '' so the
      // extractor chain fails over to jina/firecrawl, as before.
      jsdomFailed = true;
      article = null;
    }
    const author =
      $('meta[name="author"]').attr('content') ??
      $('meta[property="article:author"]').attr('content');
    const publishedDate =
      $('meta[name="date"]').attr('content') ??
      $('meta[property="article:published_time"]').attr('content');
    const description =
      $('meta[name="description"]').attr('content') ??
      $('meta[property="og:description"]').attr('content');
    const language = $('html').attr('lang') ?? $('meta[name="language"]').attr('content');

    return {
      title: article?.title ?? url,
      // ~keep — fallback 仅限 env-gap 失败的语义守卫，仅存于此注释
      // Cheerio body-text fallback only when JSDOM itself failed (guard
      // above); a working parse with no article keeps '' → chain failover.
      content: article?.textContent ?? (jsdomFailed ? $('body').text().trim() : ''),
      author: author ?? undefined,
      publishedDate: publishedDate ?? undefined,
      description: description ?? undefined,
      language: language ?? undefined,
      extractorUsed: 'readability',
    };
  },
};
