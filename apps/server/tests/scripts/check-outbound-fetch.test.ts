// covers: r7（architecture-core）—— 非 LLM 出站走 outboundFetch 的门禁自测。
// 校验 scripts/check-outbound-fetch.ts 的命中/豁免边界，防止门禁本身退化。
import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dir, '..', '..', '..', '..');
const SCRIPT = join(ROOT, 'scripts', 'check-outbound-fetch.ts');
const dirs: string[] = [];

function fixture(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'outbound-gate-'));
  dirs.push(dir);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

function runGate(dir: string): { exitCode: number; stdout: string; stderr: string } {
  const proc = Bun.spawnSync({ cmd: [process.execPath, SCRIPT, '--src', dir], cwd: ROOT });
  return {
    exitCode: proc.exitCode ?? -1,
    stdout: proc.stdout.toString(),
    stderr: proc.stderr.toString(),
  };
}

/** 违规行形如 `  - <file>:<line>  <text>`。 */
function violationCount(stderr: string): number {
  return stderr.split('\n').filter((line) => line.startsWith('  - ')).length;
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('check-outbound-fetch gate', () => {
  it('flags every bare-fetch call shape', () => {
    const dir = fixture({
      'a.ts': 'export const a = (u: string) => fetch(u);\n',
      'b.ts': 'export const b = (u: string) => fetch?.(u);\n',
      'c.ts': 'export const c = (u: string) => fetch.call(null, u);\n',
      'd.ts': 'export const d = (u: string) => fetch<Response>(u);\n',
      'e.ts': 'export const e = (u: string) => globalThis.fetch(u);\n',
      'f.ts': 'export const f = (u: string) => globalThis["fetch"](u);\n',
      'g.ts': 'export const g = (u: string) => globalThis?.fetch(u);\n',
      'h.ts': 'export const h = (u: string) => globalThis.fetch.call(null, u);\n',
      'i.ts': 'export const i = (u: string) => globalThis?.fetch?.call(null, u);\n',
      'j.ts': 'export const j = (u: string) => (fetch)(u);\n',
      'k.ts': 'export const k = (u: string) => fetch\n  (u);\n',
      'l.ts': '/* pre */ export const l = (u: string) => /* x */ fetch(u);\n',
      'm.ts': 'export const m = (ok: boolean, u: string) => (ok ? fetch(u) : null);\n',
      'n.ts': 'export const n = (u: string) => fetch<Map<string, number>>(u);\n',
      'o.ts': 'export const o = (u: string) => fetch<ReadableStream<Uint8Array>>(u);\n',
      'p.ts': 'export const p = (u: string) => globalThis.fetch<Map<string, number>>(u);\n',
      'q.ts': 'export const q = (u: string) => (globalThis.fetch)(u);\n',
      'r.ts': 'export const r = (u: string) => (globalThis as any).fetch(u);\n',
      's.ts': 'export const s = (u: string) => (0, globalThis.fetch)(u);\n',
      't.ts': 'export const t = (u: string) => (fetch as any)(u);\n',
      'u.ts': 'export const u = (u: string) => (fetch).call(null, u);\n',
      'v.ts': 'export const v = (u: string) => globalThis.fetch?.apply(null, [u]);\n',
      'w.ts': 'export const w = (u: string) => (0, fetch)(u);\n',
      'x.ts': 'export const x = (u: string) => fetch<() => void>(u);\n',
      'y.ts': 'export const y = (u: string) => fetch<Map<string, () => number>>(u);\n',
      'z.ts': 'export const z = (u: string) => (fetch as () => void)(u);\n',
      'aa.ts':
        'type Fn = typeof fetch;\nexport const aa = (u: string) => (fetch satisfies Fn)(u);\n',
      'ab.ts':
        'export const ab = (u: string) => (globalThis as { fetch: typeof fetch }).fetch(u);\n',
      'ac.ts':
        'export function ac(x: string) {\n  switch (x) {\n    case fetch(x):\n      return 1;\n  }\n}\n',
      'ad.ts': 'export const ad = (u: string) => (fetch)?.(u);\n',
      'ae.ts': 'export const ae = (u: string) => (globalThis.fetch)?.(u);\n',
      'af.ts': 'export const af = (u: string) => fetch!(u);\n',
      'ag.ts': 'export const ag = (u: string) => globalThis?.["fetch"](u);\n',
      'ah.ts':
        'export function ah(i: number, u: string) {\n  const y = i++ / 2, z = fetch(u);\n  return y + z;\n}\n',
      'ai.ts': 'export const ai = (u: string) => fetch?.<Response>(u);\n',
      'aj.ts': 'export const aj = (u: string) => globalThis.fetch?.<Response>(u);\n',
      'ak.ts': 'export const ak = (u: string) => globalThis["fetch"]?.<Response>(u);\n',
      'al.ts': 'export const al = (foo: unknown, u: string) => (foo, globalThis).fetch(u);\n',
      'am.ts': "export const am = globalThis[\n  'fetch'\n](u);\n",
      'an.ts': 'export const an = (u: string) => globalThis[`fetch`](u);\n',
      'ao.ts': "export const ao = (u: string) => globalThis?.\n  ['fetch'](u);\n",
      'ap.ts': 'export const ap = (u: string) => (globalThis.fetch).fetch(u);\n',
      'aq.ts':
        'export const aq = (foo: unknown, u: string) => (foo, globalThis as any).fetch(u);\n',
      'ar.ts':
        'export function ar(x: string, u: string) {\n  const y = x! / 2, z = fetch(u);\n  return y + z;\n}\n',
      'as.ts':
        'export function asFn(ok: boolean, u: string) {\n  if (ok) (globalThis).fetch(u);\n}\n',
      'at.ts':
        'export function atFn(ok: boolean, u: string) {\n  while (ok) (globalThis).fetch(u);\n}\n',
      'au.ts': 'export function auFn(u: string) {\n  if (true) {}\n  (globalThis).fetch(u);\n}\n',
      'av.ts': 'export function avFn(u: string) {\n  for (;;) {}\n  (globalThis).fetch(u);\n}\n',
      'aw.ts':
        'export const aw = (cond: boolean, u: string, f: string) => (cond ? globalThis.fetch(u) : f);\n',
      'ax.ts':
        'export const ax = (cond: boolean, u: string, f: string) => (cond ? window.fetch(u) : f);\n',
      'ay.ts':
        'export const ay = (cond: boolean, u: string, f: string) => (cond ? (globalThis).fetch(u) : f);\n',
      'az.ts':
        'export function azFn(x: string, u: string) {\n  switch (x) {\n    case globalThis.fetch(u):\n      return 1;\n  }\n}\n',
      'ba.ts': 'export default (globalThis).fetch(u);\n',
      'bb.ts': 'export default (globalThis as any).fetch(u);\n',
      'bc.ts':
        'export function bcFn<T>(g: T, u: string) {\n  const y = g<T>! / 2, z = fetch(u);\n  return y + z;\n}\n',
    });
    const { exitCode, stderr } = runGate(dir);
    expect(exitCode).toBe(1);
    expect(violationCount(stderr)).toBe(55);
    expect(stderr).toContain('am.ts:3');
    expect(stderr).toContain('ao.ts:2');
  });

  it('ignores strings, comments, regex literals, declarations and method calls', () => {
    const dir = fixture({
      'a.ts': "export const a = 'call fetch(url)';\nexport const b = `use fetch(x)`;\n",
      'b.ts': 'export const c = 1; // fetch(url) in comment\n',
      'c.ts': '/**\n * Validate that a URL is safe to fetch (no SSRF).\n */\nexport const d = 1;\n',
      'd.ts': 'export const re = /fetch(u)/;\n',
      'e.ts': 'export interface I {\n  fetch(id: number): Promise<string>;\n}\n',
      'f.ts':
        'export interface J {\n  fetch(sourceId: number, cb?: (x: number) => void): Promise<Uint8Array>;\n}\n',
      'g.ts':
        'export class C {\n  async fetch(id: number): Promise<string> {\n    return String(id);\n  }\n}\n',
      'h.ts': 'export class D {\n  fetch(id: string) {\n    return id;\n  }\n}\n',
      'i.ts': 'export class E {\n  fetch(u: string, cb: () => void) {\n    return cb();\n  }\n}\n',
      'j.ts': 'export const o = {\n  fetch(u: string = String(1)) {\n    return u;\n  },\n};\n',
      'k.ts': 'export const p = { fetch(u: string) { return u; } };\n',
      'l.ts': 'export const q = { fetch(u: string): string { return u; } };\n',
      'm.ts':
        'export const r = (client: { fetch(u: string): Promise<unknown> }, u: string) => client.fetch(u);\n',
      'n.ts':
        'export const s = (client: { fetch(u: string): Promise<unknown> }, u: string) => client?.fetch(u);\n',
      'o.ts':
        'export class F {\n  fetch(u: string): Promise<unknown> { return Promise.resolve(u); }\n  run(u: string) { return this.fetch(u); }\n}\n',
      'p.ts': 'export function fetch(u: string) {\n  return u;\n}\n',
      'q.ts': 'export const t = globalThis["fetch"];\n',
      'r.ts': 'const f = fetch;\nexport const u = (x: string) => f(x);\n',
      's.ts':
        'export class A {\n  #fetch(u: string) { return u; }\n  run(u: string) { return this.#fetch(u); }\n}\n',
      't.ts':
        'export const v = (foo: { globalThis: { fetch(u: string): unknown } }, u: string) => foo.globalThis.fetch(u);\n',
      'u.ts':
        'export const w = (foo: { global: { fetch(u: string): unknown } }, u: string) => foo.global.fetch(u);\n',
      'v.ts':
        'export const x = (foo: { self: { fetch(u: string): unknown } }, u: string) => foo.self.fetch(u);\n',
      'w.ts': 'export function y() {\n  return /fetch(u)/;\n}\n',
      'x.ts':
        'export function z(x: string) {\n  switch (x) {\n    case /fetch(u)/.source:\n      return 1;\n  }\n}\n',
      'y.ts': "export function ba(ok: boolean) {\n  if (ok) /fetch(u)/.test('x');\n}\n",
      'z.ts': "export function bb(ok: boolean) {\n  while (ok) /fetch(u)/.exec('x');\n}\n",
      'aa.ts': "export function bc() {\n  do /fetch(u)/.test('x'); while (false);\n}\n",
      'ab.ts': 'export const bd = (u: string) => /fetch(u)/.test(u);\n',
      'ac.ts': 'export const be = (a: any, u: string) => a ?? /fetch(u)/.test(u);\n',
      'ad.ts': 'export const bf = (xs: string[]) => xs.map((u) => /fetch(u)/.test(u));\n',
      'ae.ts': 'export const bg = (foo: unknown, u: string) => (globalThis, foo).fetch(u);\n',
      'af.ts': 'export const bh = (u: string) => foo(1, globalThis).fetch(u);\n',
      'ag.ts': 'export const bi = (u: string) => foo(1, globalThis.fetch).fetch(u);\n',
      'ah.ts': 'export const bj = (u: string) => foo(globalThis).fetch(u);\n',
      'ai.ts': 'export const bk = (u: string) => foo(globalThis as any).fetch(u);\n',
      'aj.ts': "export const bl = eval('fetch(u)');\n",
      'ak.ts': 'export const bm = fetch.bind(null)(u);\n',
      'al.ts': 'export const bn = Reflect.apply(fetch, null, [u]);\n',
      'am.ts': 'export const bo = (xs: string[]) => xs.map(globalThis.fetch);\n',
      'an.ts': 'export const bp = (u: string) => `${fetch(u)}`;\n',
      'ba.ts': 'export const bq = (u: string) => foo<number>(globalThis).fetch(u);\n',
      'bb.ts': 'export const br = (u: string) => foo?.(globalThis).fetch(u);\n',
      'bc.ts': 'export const bs = (u: string) => foo!(globalThis).fetch(u);\n',
      'bd.ts': 'export const bt = (u: string) => `tag`(globalThis).fetch(u);\n',
      // 已知边界：刻意括号化写法，门禁不追（见脚本头清单）。
      'be.ts': 'export const bu = (u: string) => a > (globalThis).fetch(u);\n',
      'bf.ts': 'export const bv = (u: string) => !(globalThis).fetch(u);\n',
      'bg.ts': 'export const bw = (u: string) => (fetch)!(u);\n',
      'bh.ts': 'export const bx = (u: string) => (globalThis.fetch)!.call(null, u);\n',
      'bi.ts': 'export const by = (u: string) => (globalThis.fetch as any)!.call(null, u);\n',
      'bj.ts': 'export const bz = (u: string) => ((globalThis.fetch))(u);\n',
      'bk.ts': 'export const ca = (u: string) => (0, (globalThis)).fetch(u);\n',
    });
    const { exitCode } = runGate(dir);
    expect(exitCode).toBe(0);
  });
});
