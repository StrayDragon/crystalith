import { SourceFromUrlRequestSchema, type SourceDedupHitDetails } from '@crystalith/shared';
// URL ingestion service — POST /sources/from-url (c39/c44/c62).
//
// Extracted from router.ts to keep the HTTP layer thin. The handler maps the
// returned outcome union to HTTP status codes; all business rules live here:
// SSRF pre-check, config-gated dedup (prompt/reuse/create_new), link mode,
// extractor order with raw-fetch SSRF-guarded fallback.
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import { insertChunk } from '../../db/chunks.ts';
import { client, db } from '../../db/index.ts';
import { notebookExtractorPolicies, sources } from '../../db/schema.ts';
import { pluginRegistry } from '../../plugins/registry.ts';
import { bumpSourcesEpoch } from '../../rag/cache.ts';
import { config, getDedupEnabled, getSecurityPolicy } from '../../shared/config.ts';
import { AppHttpError, ErrorCode } from '../../shared/errors.ts';
import {
  effectiveExtractorNames,
  ExtractionError,
  extractUrl,
  extractorNames,
  type ExtractorPolicy,
} from '../../shared/extraction/factory.ts';
import type { ExtractedContent } from '../../shared/extraction/types.ts';
import { fetchWithRedirectGuard } from '../../shared/net/fetch-with-redirect-guard.ts';
import { validateUrlForFetch, SsrfBlockedError } from '../../shared/net/url-safety.ts';
import { urlDedupKey } from './dedup.ts';
import { ingestSource, type IngestResult } from './pipeline.ts';

type SourceFromUrlBody = z.infer<typeof SourceFromUrlRequestSchema>;

const DedupActionSchema = z.enum(['prompt', 'reuse', 'create_new']);

/** Terminal outcomes for URL ingestion; router maps each to a status code. */
export type IngestFromUrlOutcome =
  // Dedup reuse — router re-reads the source detail for the wire shape.
  | { kind: 'reused'; sourceId: number }
  /** Link mode created a lightweight source. */
  | {
      kind: 'created-link';
      payload: { sourceId: number; filename: string; mode: 'link' };
    }
  /** Extractor pipeline succeeded (extractor metadata attached). */
  | { kind: 'extracted'; payload: IngestResult & { extractedBy: string; title: string | null } }
  /** Raw-fetch fallback succeeded. */
  | { kind: 'ingested'; payload: IngestResult };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Persisted notebook extractor policy mapped to the factory policy shape. */
async function getNotebookExtractorPolicy(nid: number): Promise<ExtractorPolicy | null> {
  const row = await client().get(
    db()
      .select()
      .from(notebookExtractorPolicies)
      .where(eq(notebookExtractorPolicies.notebookId, nid)),
  );
  if (!row) return null;
  return {
    mode: row.mode === 'custom' ? 'custom' : 'inherit_global',
    enabledExtractors: row.enabledExtractors ?? null,
  };
}

/**
 * Extraction order for a notebook (r334/r468): the policy allowlist, or only
 * the preferred extractor (r332: no silent fall-through when it fails).
 * Returns null when the policy disables every extractor (raw-fetch fallback).
 */
async function resolveExtractionOrder(
  nid: number,
  extractor: string | null | undefined,
): Promise<string[] | null> {
  await pluginRegistry.ensureLoaded();
  const policy = await getNotebookExtractorPolicy(nid);
  const enabledNames = effectiveExtractorNames(config().raw, policy);
  if (enabledNames.length === 0) return null;
  return extractor ? [extractor] : enabledNames;
}

/**
 * Validate a request-level extractor preference against the plugin set and the
 * notebook policy: unknown and policy-disabled extractors are explicit 400s
 * (r332: no silent fall-back to another extractor).
 */
async function assertExtractorAllowed(nid: number, extractor: string): Promise<void> {
  await pluginRegistry.ensureLoaded();
  if (!extractorNames().includes(extractor)) {
    throw new AppHttpError(ErrorCode.INVALID_REQUEST, `Unknown extractor: ${extractor}`);
  }
  const enabledNames = effectiveExtractorNames(config().raw, await getNotebookExtractorPolicy(nid));
  if (!enabledNames.includes(extractor)) {
    throw new AppHttpError(
      ErrorCode.INVALID_REQUEST,
      `Extractor '${extractor}' is disabled for this notebook`,
    );
  }
}

export async function ingestFromUrl(
  nid: number,
  body: SourceFromUrlBody,
  query: unknown,
): Promise<IngestFromUrlOutcome> {
  const { url, mode, title, extractor, snippet } = body;
  const dedupParsed = DedupActionSchema.safeParse(
    isRecord(query) ? (query.dedupAction ?? 'prompt') : 'prompt',
  );
  const dedupAction = dedupParsed.success ? dedupParsed.data : 'prompt';

  if (extractor) await assertExtractorAllowed(nid, extractor);

  // SSRF guard: validate URL before fetch.
  try {
    await validateUrlForFetch(url, getSecurityPolicy());
  } catch (error) {
    throw new AppHttpError(ErrorCode.SCHEMA_VALIDATION_FAILED, 'SSRF blocked', {
      reason: errorMessage(error),
    });
  }

  // c44: Dedup check — gated by config (v1 source_ingestion.dedup.enabled)
  const dedupKey = getDedupEnabled() ? urlDedupKey(url) : undefined;
  if (dedupKey && dedupAction !== 'create_new') {
    const hit = await client().get(
      db()
        .select({ id: sources.id, filename: sources.filename })
        .from(sources)
        .where(and(eq(sources.notebookId, nid), eq(sources.dedupKey, dedupKey))),
    );
    if (hit) {
      if (dedupAction === 'prompt') {
        const details: SourceDedupHitDetails = {
          // URL hits are content-keyed (same URL → same dedup key).
          kind: 'content',
          existingSourceId: hit.id,
          existingFilename: hit.filename,
        };
        throw new AppHttpError(ErrorCode.CONFLICT, 'Source dedup hit', details);
      }
      if (dedupAction === 'reuse') {
        return { kind: 'reused', sourceId: hit.id };
      }
    }
  }

  // Link mode: create a lightweight source, then embed so it is searchable (v1 still embeds)
  if (mode === 'link') {
    return createLinkSource(nid, url, title, snippet, dedupKey);
  }

  return fetchAndIngest(nid, url, title, extractor, dedupKey);
}

/** Link mode: store title+snippet as a single chunk; embed best-effort (c62). */
async function createLinkSource(
  nid: number,
  url: string,
  title: string | null | undefined,
  snippet: string | null | undefined,
  dedupKey: string | undefined,
): Promise<IngestFromUrlOutcome> {
  const linkTitle = title ?? url;
  // c62: use snippet from body if provided (v1 api_ingest.py:381-390)
  const content = snippet
    ? `# ${linkTitle}\n\n${snippet}\n\n来源: ${url}`
    : `# ${linkTitle}\n\n${url}\n\n来源链接（未抓取正文）`;
  const sourceRow = (await client().get(
    db()
      .insert(sources)
      .values({
        notebookId: nid,
        filename: linkTitle,
        mimeType: 'text/plain',
        parserType: 'link',
        status: 'processing',
        dedupKey,
        metadata: { url, mode: 'link' },
      })
      .returning(),
  ))!;
  await insertChunk({
    sourceId: sourceRow.id,
    chunkIndex: 0,
    text: content,
    metadata: { url, type: 'link' },
  });

  try {
    const { EmbedStrategy } = await import('../../rag/embed-strategy.ts');
    const strategy = new EmbedStrategy();
    await strategy.indexSource(sourceRow.id, nid);
    await client().run(
      db().update(sources).set({ status: 'ready' }).where(eq(sources.id, sourceRow.id)),
    );
    const { scheduleSourceSummary } = await import('./source-summary.ts');
    void scheduleSourceSummary(sourceRow.id);
  } catch (error) {
    await client().run(
      db()
        .update(sources)
        .set({
          status: 'failed',
          errorMessage: error instanceof Error ? error.message : String(error),
        })
        .where(eq(sources.id, sourceRow.id)),
    );
  }
  bumpSourcesEpoch(nid);
  return {
    kind: 'created-link',
    payload: { sourceId: sourceRow.id, filename: linkTitle, mode: 'link' },
  };
}

/** Default mode: extractor pipeline first, then SSRF-guarded raw fetch fallback (P0-3). */
async function fetchAndIngest(
  nid: number,
  url: string,
  title: string | null | undefined,
  extractor: string | null | undefined,
  dedupKey: string | undefined,
): Promise<IngestFromUrlOutcome> {
  try {
    const order = await resolveExtractionOrder(nid, extractor);
    if (order === null) {
      throw new ExtractionError('No extractor is enabled for this notebook', []);
    }
    return await ingestExtracted(
      nid,
      url,
      await extractUrl(url, config().raw, order),
      title,
      dedupKey,
    );
  } catch {
    return await fetchRawFallback(nid, url, title, dedupKey);
  }
}

async function ingestExtracted(
  nid: number,
  url: string,
  extracted: ExtractedContent,
  title: string | null | undefined,
  dedupKey: string | undefined,
): Promise<IngestFromUrlOutcome> {
  const buffer = new TextEncoder().encode(extracted.content);
  const result = await ingestSource({
    buffer,
    // intentionally || — filename fallback chain
    // oxlint-disable-next-line typescript/prefer-nullish-coalescing
    filename: extracted.title || title || url.split('/').pop() || 'webpage.html',
    notebookId: nid,
    mimeType: 'text/html',
    dedupKey,
  });
  return {
    kind: 'extracted',
    payload: { ...result, extractedBy: extracted.extractorUsed, title: extracted.title },
  };
}

/** Raw-fetch fallback (P0-3): SSRF-guarded fetch + ingest, no extractor chain. */
async function fetchRawFallback(
  nid: number,
  url: string,
  title: string | null | undefined,
  dedupKey: string | undefined,
): Promise<IngestFromUrlOutcome> {
  let response: Response;
  try {
    response = await fetchWithRedirectGuard(url, getSecurityPolicy());
  } catch (error) {
    throw new AppHttpError(
      ErrorCode.SCHEMA_VALIDATION_FAILED,
      error instanceof SsrfBlockedError ? 'SSRF blocked on fallback' : 'fetch failed on fallback',
      { reason: errorMessage(error) },
    );
  }
  const html = await response.text();
  const buffer = new TextEncoder().encode(html);
  const result = await ingestSource({
    buffer,
    // intentionally || — filename fallback chain
    // oxlint-disable-next-line typescript/prefer-nullish-coalescing
    filename: title || url.split('/').pop() || 'webpage.html',
    notebookId: nid,
    mimeType: 'text/html',
    dedupKey,
  });
  return { kind: 'ingested', payload: result };
}
