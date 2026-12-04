// covers: r501 + r502（workspace-api-contract）——generation template CRUD 契约（创建/获取/更新/列表/删除/内置保护）与 POST /v2/notebooks?templateId= 套用模板。
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';

import { templates } from '../../src/db/schema.ts';
import { createApp } from '../../src/server.ts';
import { getOrm, setupIntegrationEnv, teardownIntegrationEnv } from '../helpers/integration.ts';

const BASE = 'http://test.local';
let app: InstanceType<typeof createApp>;

beforeAll(() => {
  setupIntegrationEnv();
  app = createApp();
});

afterAll(teardownIntegrationEnv);

async function request(path: string, init?: RequestInit) {
  const res = await app.handle(new Request(`${BASE}${path}`, init));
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

describe('r501 generation template CRUD contract', () => {
  it('create/get/update/list/delete round-trips with stable shape', async () => {
    const created = await request('/v2/templates', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'crud-template', configJson: { sessionTitles: ['A'] } }),
    });
    expect(created.status).toBe(201);
    const tpl = created.body as {
      id: number;
      name: string;
      configJson: unknown;
      isBuiltin: boolean;
      createdAt: string;
    };
    expect(tpl.id).toBeGreaterThan(0);
    expect(tpl.name).toBe('crud-template');
    expect(tpl.configJson).toEqual({ sessionTitles: ['A'] });
    expect(tpl.isBuiltin).toBe(false);
    expect(typeof tpl.createdAt).toBe('string');

    const got = await request(`/v2/templates/${tpl.id}`);
    expect(got.status).toBe(200);
    expect((got.body as { name: string }).name).toBe('crud-template');

    const patched = await request(`/v2/templates/${tpl.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'crud-template-renamed' }),
    });
    expect(patched.status).toBe(200);
    expect((patched.body as { name: string }).name).toBe('crud-template-renamed');

    const listed = await request('/v2/templates');
    expect(listed.status).toBe(200);
    expect((listed.body as Array<{ id: number }>).some((t) => t.id === tpl.id)).toBe(true);

    const removed = await request(`/v2/templates/${tpl.id}`, { method: 'DELETE' });
    expect(removed.status).toBe(204);

    const gone = await request(`/v2/templates/${tpl.id}`);
    expect(gone.status).toBe(404);
    expect((gone.body as { errorCode?: string }).errorCode).toBe('NOT_FOUND');

    const patchMissing = await request('/v2/templates/99999', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'nope' }),
    });
    expect(patchMissing.status).toBe(404);
    expect((patchMissing.body as { errorCode?: string }).errorCode).toBe('NOT_FOUND');

    const deleteMissing = await request('/v2/templates/99999', { method: 'DELETE' });
    expect(deleteMissing.status).toBe(404);
    expect((deleteMissing.body as { errorCode?: string }).errorCode).toBe('NOT_FOUND');
  });

  it('rejects mutating a built-in template with CONFLICT', async () => {
    const builtinId = getOrm()
      .insert(templates)
      .values({ name: 'builtin-template', configJson: {}, isBuiltin: true })
      .returning()
      .get().id;

    const patched = await request(`/v2/templates/${builtinId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'nope' }),
    });
    expect(patched.status).toBe(409);
    expect((patched.body as { errorCode?: string }).errorCode).toBe('CONFLICT');

    const removed = await request(`/v2/templates/${builtinId}`, { method: 'DELETE' });
    expect(removed.status).toBe(409);
    expect((removed.body as { errorCode?: string }).errorCode).toBe('CONFLICT');
  });
});

describe('r502 notebook creation applies a template', () => {
  it('creates template sessions and source tags on notebook create', async () => {
    const created = await request('/v2/templates', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'apply-template',
        configJson: { sessionTitles: ['Intro', 'Deep Dive'], sourceTags: ['from-template'] },
      }),
    });
    expect(created.status).toBe(201);
    const templateId = (created.body as { id: number }).id;

    const notebook = await request(`/v2/notebooks?templateId=${templateId}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'templated-notebook' }),
    });
    expect(notebook.status).toBe(201);
    const nid = (notebook.body as { id: number }).id;

    const sessions = await request(`/v2/notebooks/${nid}/sessions`);
    expect(sessions.status).toBe(200);
    const sessionTitles = (sessions.body as { items: Array<{ title: string }> }).items.map(
      (s) => s.title,
    );
    expect(sessionTitles.toSorted()).toEqual(['Deep Dive', 'Intro']);

    const tags = await request(`/v2/notebooks/${nid}/sources/tags`);
    expect(tags.status).toBe(200);
    expect((tags.body as Array<{ name: string }>).map((t) => t.name)).toContain('from-template');
  });

  it('returns NOT_FOUND for an unknown templateId', async () => {
    const res = await request('/v2/notebooks?templateId=99999', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'no-template-notebook' }),
    });
    expect(res.status).toBe(404);
    expect((res.body as { errorCode?: string }).errorCode).toBe('NOT_FOUND');

    const notebooks = await request('/v2/notebooks');
    expect(notebooks.status).toBe(200);
    expect(
      (notebooks.body as Array<{ name: string }>).some((n) => n.name === 'no-template-notebook'),
    ).toBe(false);
  });

  it('rejects malformed templateId with 422', async () => {
    for (const query of ['templateId=abc', 'templateId=0']) {
      const res = await request(`/v2/notebooks?${query}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'malformed-template-notebook' }),
      });
      expect(res.status).toBe(422);
      expect((res.body as { errorCode?: string }).errorCode).toBe('SCHEMA_VALIDATION_FAILED');
    }
  });
});
