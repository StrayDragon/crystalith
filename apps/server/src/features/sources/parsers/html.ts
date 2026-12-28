import { Readability } from '@mozilla/readability';
// ~keep — cheerio advisory 指针，仅存于此注释
// HTML parser using cheerio + @mozilla/readability.
// Extracts main content from HTML documents for clean text extraction.
// cheerio upstream advisory notes: see shared/extraction/readability.ts.
import * as cheerio from 'cheerio';
// ~keep — @types/jsdom 滞后指针，仅存于此注释
// jsdom 31 runtime / @types/jsdom 30 lag: see shared/extraction/readability.ts.
import { JSDOM } from 'jsdom';

import { logger } from '../../../shared/logger.ts';
import type { Parser, ParseResult } from '../parser-registry';

export const htmlParser: Parser = {
  id: 'html',
  name: 'HTML Parser',
  mimeTypes: ['text/html'],
  extensions: ['.html', '.htm'],
  async parse(buf: Uint8Array, _filename?: string): Promise<ParseResult> {
    const html = new TextDecoder().decode(buf);

    // ~keep — Bun undici 上游缺口与恢复条件，仅存于此注释
    // Try readability first for article extraction. A JSDOM/Readability
    // failure must not fail the whole parse: the cheerio fallback below
    // already yields body text, so readability is best-effort only.
    // Known env gap: jsdom 31's constructor unconditionally calls undici's
    // `interceptors.decompress`, which Bun's built-in `undici` lacks
    // (observed on Bun 1.4.5: interceptors are redirect/retry/dump only),
    // so `new JSDOM` throws before parsing reaches the fallback.
    // Recovery: drop this guard once Bun's built-in undici ships
    // `decompress` (or jsdom stops requiring it) — verify via the
    // parser-selection and upload-contract r292 tests.
    let text: string | undefined;
    let title: string | undefined;
    try {
      const dom = new JSDOM(html);
      const reader = new Readability(dom.window.document);
      const article = reader.parse();
      // ~keep — 标题元数据保行为（pre-guard 语义），仅存于此注释
      // Title is metadata independent of body emptiness (pre-guard behavior:
      // article?.title was taken unconditionally).
      title = article?.title ?? undefined;
      if (article?.textContent) {
        text = article.textContent;
      }
    } catch (error) {
      logger.warn('[html] readability extraction unavailable, falling back to cheerio:', error);
    }

    if (!text) {
      // Fallback to cheerio body text
      const $ = cheerio.load(html);
      text = $('body').text().replaceAll(/\s+/gu, ' ').trim();
    }

    return {
      text,
      metadata: {
        title,
      },
    };
  },
};
