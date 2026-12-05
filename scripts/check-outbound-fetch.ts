#!/usr/bin/env bun
/**
 * 非 LLM 出站 HTTP 走 outboundFetch 的门禁 —— apps/server/src 下 MUST NOT 裸 fetch。
 *
 * 背景：apps/server/AGENTS.md 要求搜索 / URL 抓取 / 网页抽取经 shared/net/outbound-fetch.ts，
 * 以便全局 proxy_settings 生效。此前只有文字约束，新增裸 fetch 不会被发现。
 *
 * 豁免（显式，带理由）：
 * - shared/net/outbound-fetch.ts —— 包装器本体，必然调用全局 fetch。
 * - shared/slides-availability.ts —— 本机 sidecar 探测，不走外部网络代理。
 *
 * Usage: bun scripts/check-outbound-fetch.ts [--src <dir>]（just qa 内置）
 * --src 仅供自测指向临时副本；默认扫描 apps/server/src 并打印实际目录。
 *
 * 实现：token 级扫描（非正则拼接）。词法器跳过注释/字符串/正则字面量；
 * 正则判定按「前一个 token 是否允许表达式起始」与条件括号栈（`if/while/for/with/switch` 后的 `)`），
 * 并识别 `=>`/`??` 后的正则、`++`/`--` 后的除法。
 * 调用判定覆盖：`fetch(`、`fetch?.(`、`fetch<T>(`、`fetch?.<T>(`（任意嵌套）、`fetch!(u)`、
 * `(fetch)(`、`(0, fetch)(`、`(fetch as T)(`、`(fetch satisfies T)(`、`(fetch)?.()`、
 * `fetch.call/apply(`、`globalThis[?]["fetch"](`、`globalThis.fetch[?].call(`、
 * `(globalThis.fetch)(`、`(globalThis.fetch)?.()`、`(globalThis as T).fetch(`、
 * `(foo, globalThis).fetch(`、`globalThis?.["fetch"](`、三元与 `case fetch(x):` 里的调用。
 * 语句边界分组：`if (ok) (globalThis).fetch(`、`{} / for(;;) {}` 之后的 `(globalThis).fetch(`、
 * `export default (globalThis).fetch(` 均计数；`foo(globalThis).fetch(` 这类调用实参不计数。
 * 不计数：字符串、注释、正则字面量、属性/私有/this 调用、接口/类/对象/函数定义（含形参含括号）。
 *
 * 已知漏报（文本级门禁不追）：别名绑定 `const f = fetch`、`eval('fetch(...)')`、
 * 单层模板插值 `${fetch(...)}`（嵌套模板会被命中，行为不对称）、运行期动态构造、
 * `fetch.bind(null)(u)` / `globalThis.fetch.bind(null)(u)`、`Reflect.apply(fetch, …)`、
 * 把 fetch 当回调传递（如 `xs.map(globalThis.fetch)`）、多层分组 `((globalThis)).fetch(u)` /
 * `((globalThis as any)).fetch(u)` / `((globalThis.fetch))(u)`、`(0, (globalThis)).fetch(u)`、
 * 括号化比较与取反 `a > (globalThis).fetch(u)`、`!(globalThis).fetch(u)`、
 * 非空断言包装 `(fetch)!(u)`、`(globalThis.fetch)!.call(…)`、`(globalThis.fetch as any)!.call(…)`。
 *
 * 已知误报（刻意括号化成员访问，接受）：`(window.location).fetch(u)`、`(globalThis.foo()).fetch(u)`。
 */
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

const ROOT = import.meta.dir + '/..';
const ALLOWLIST = new Set(['shared/net/outbound-fetch.ts', 'shared/slides-availability.ts']);
const GLOBALS = new Set(['globalThis', 'window', 'self', 'global']);
const EXPR_KEYWORDS = new Set([
  'return',
  'case',
  'typeof',
  'in',
  'of',
  'instanceof',
  'new',
  'delete',
  'void',
  'throw',
  'yield',
  'await',
  'else',
  'do',
  'if',
  'while',
  'for',
  'with',
  'switch',
]);
const CONDITION_KEYWORDS = new Set(['if', 'while', 'for', 'with', 'switch']);
/** 这些关键字之后出现的 `(` 是分组表达式，不是调用实参。 */
const NON_CALLER_KEYWORDS = new Set([
  ...EXPR_KEYWORDS,
  'default',
  'export',
  'const',
  'let',
  'var',
  'as',
  'satisfies',
  'extends',
  'implements',
]);

type Token = {
  type: 'ident' | 'punct' | 'number' | 'string' | 'regex';
  value: string;
  line: number;
  closedCondition?: boolean;
};

function parseSrcArg(argv: string[]): string | null {
  const idx = argv.indexOf('--src');
  if (idx === -1) return null;
  const value = argv[idx + 1];
  if (!value) {
    console.error('[check-outbound-fetch] --src 需要目录参数');
    process.exit(2);
  }
  return value;
}

const SRC_DIR = parseSrcArg(process.argv.slice(2)) ?? join(ROOT, 'apps/server/src');

/** 等长重写但保留换行位置，避免多行 `["fetch"]` 造成行号漂移。 */
function rewriteKeepingLines(matched: string, head: string): string {
  const parts = matched.split('\n');
  const last = parts.length - 1;
  return parts
    .map((segment, index) => {
      if (index !== last) return ' '.repeat(segment.length);
      return head + ' '.repeat(Math.max(0, segment.length - head.length));
    })
    .join('\n');
}

function tokenize(source: string): Token[] {
  // `globalThis["fetch"]` / `globalThis?.["fetch"]` 归一成点访问；保留换行以维持行号。
  const src = source
    .replaceAll(/\?\.\s*\[\s*['"`]fetch['"`]\s*\]/gu, (m) => rewriteKeepingLines(m, '?.fetch'))
    .replaceAll(/\[\s*['"`]fetch['"`]\s*\]/gu, (m) => rewriteKeepingLines(m, '.fetch'));
  const tokens: Token[] = [];
  const parens: Array<{ condition: boolean }> = [];
  let i = 0;
  let line = 1;
  const n = src.length;
  const prev = () => tokens.at(-1);

  const regexAllowed = (): boolean => {
    const p = prev();
    if (!p) return true;
    if (p.type === 'ident') return EXPR_KEYWORDS.has(p.value);
    if (p.type === 'punct') {
      if (p.value === ')') return p.closedCondition === true;
      if (p.value === '++' || p.value === '--') return false;
      if (p.value === '=>' || p.value === '??') return true;
      // 后缀 `!`（非空断言）后是除法，不是正则。
      if (p.value === '!') {
        const beforeBang = tokens.at(-2);
        if (
          beforeBang?.type === 'ident' ||
          beforeBang?.type === 'number' ||
          beforeBang?.value === ')' ||
          beforeBang?.value === ']' ||
          beforeBang?.value === '>'
        )
          return false;
      }
      return '(,=:[!&|?{};+-*%<>~^'.includes(p.value);
    }
    return false;
  };

  while (i < n) {
    const c = src[i];
    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (/\s/u.test(c)) {
      i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') line++;
        i++;
      }
      i += 2;
      continue;
    }
    if (c === '/' && regexAllowed()) {
      const startLine = line;
      i++;
      let inClass = false;
      while (i < n) {
        const ch = src[i];
        if (ch === '\\') {
          i += 2;
          continue;
        }
        if (ch === '\n') break;
        if (ch === '[') inClass = true;
        else if (ch === ']') inClass = false;
        else if (ch === '/' && !inClass) {
          i++;
          break;
        }
        i++;
      }
      while (i < n && /[a-z]/iu.test(src[i])) i++;
      tokens.push({ type: 'regex', value: '/…/', line: startLine });
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const quote = c;
      const startLine = line;
      i++;
      while (i < n) {
        if (src[i] === '\\') {
          i += 2;
          continue;
        }
        if (src[i] === '\n') line++;
        if (src[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      tokens.push({ type: 'string', value: '""', line: startLine });
      continue;
    }
    if (/[A-Za-z_$]/u.test(c)) {
      const start = i;
      while (i < n && /[\w$]/u.test(src[i])) i++;
      tokens.push({ type: 'ident', value: src.slice(start, i), line });
      continue;
    }
    if (/\d/u.test(c)) {
      const start = i;
      while (i < n && /[\w.]/u.test(src[i])) i++;
      tokens.push({ type: 'number', value: src.slice(start, i), line });
      continue;
    }
    const two = src.slice(i, i + 2);
    if (
      two === '++' ||
      two === '--' ||
      two === '?.' ||
      two === '=>' ||
      two === '??' ||
      two === '**'
    ) {
      tokens.push({ type: 'punct', value: two, line });
      i += 2;
      continue;
    }
    let closedCondition: boolean | undefined;
    if (c === '(') parens.push({ condition: CONDITION_KEYWORDS.has(prev()?.value ?? '') });
    else if (c === ')') closedCondition = parens.pop()?.condition === true;
    tokens.push({ type: 'punct', value: c, line, closedCondition });
    i++;
  }
  return tokens;
}

function matchClose(tokens: Token[], openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < tokens.length; i++) {
    const v = tokens[i].value;
    if (v === '(') depth++;
    else if (v === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function matchOpen(tokens: Token[], closeIdx: number): number {
  let depth = 0;
  for (let i = closeIdx; i >= 0; i--) {
    const v = tokens[i].value;
    if (v === ')') depth++;
    else if (v === '(') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function skipAngle(tokens: Token[], from: number): number {
  let depth = 0;
  for (let i = from; i < tokens.length; i++) {
    const v = tokens[i].value;
    if (v === '<') depth++;
    else if (v === '>') {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return from;
}

/** 跳过一次类型断言（`as T` / `satisfies T`）到所在括号的 `)`。 */
function skipCast(tokens: Token[], from: number): number {
  let depth = 0;
  for (let i = from; i < tokens.length; i++) {
    const v = tokens[i].value;
    if (v === '(') depth++;
    else if (v === ')') {
      if (depth === 0) return i;
      depth--;
    }
  }
  return from;
}

function isGlobalReceiver(tokens: Token[], fetchIdx: number): boolean {
  let j = fetchIdx - 2;
  if (j < 0) return false;
  if (tokens[j].value === ')') {
    const open = matchOpen(tokens, j);
    if (open < 0) return false;
    // 区分「调用实参括号」与「语句边界后的分组表达式」：
    // `foo(globalThis).fetch(` / `foo<T>(globalThis).fetch(` / `foo?.(globalThis).fetch(` 是实参；
    // `if (ok) (globalThis).fetch(` / `{} (globalThis).fetch(` 是分组。
    const opener = tokens[open - 1];
    if (opener) {
      if (opener.type === 'ident') {
        if (!EXPR_KEYWORDS.has(opener.value) && !NON_CALLER_KEYWORDS.has(opener.value))
          return false;
      } else if (opener.value === ')') {
        if (opener.closedCondition !== true) return false;
      } else if (
        opener.value === ']' ||
        opener.value === '>' ||
        opener.value === '?.' ||
        opener.value === '!' ||
        opener.type === 'string'
      ) {
        return false;
      }
    }
    // 逗号表达式取最后一个操作数：`(foo, globalThis as T).fetch(` 视为全局接收者，
    // `(globalThis, foo).fetch(` 则不是。
    const segments: Token[][] = [[]];
    let depth = 0;
    for (let i = open + 1; i < j; i++) {
      const value = tokens[i].value;
      if (value === '(' || value === '[' || value === '{') depth++;
      else if (value === ')' || value === ']' || value === '}') depth--;
      if (value === ',' && depth === 0) {
        segments.push([]);
        continue;
      }
      segments.at(-1)?.push(tokens[i]);
    }
    const head = segments.at(-1)?.[0];
    if (head?.type === 'ident' && GLOBALS.has(head.value)) return true;
    if (open <= 0) return false;
    j = open - 1;
  }
  const tok = tokens[j];
  if (tok.type !== 'ident' || !GLOBALS.has(tok.value)) return false;
  const before = tokens[j - 1];
  return before?.value !== '.' && before?.value !== '?.';
}

/** 返回调用实参左括号索引；非调用返回 -1。 */
function callParen(tokens: Token[], fetchIdx: number): number {
  let j = fetchIdx + 1;
  if (tokens[j]?.value === '<') j = skipAngle(tokens, j);
  while (tokens[j]?.value === '!') j++;
  if (tokens[j]?.value === 'as' || tokens[j]?.value === 'satisfies') j = skipCast(tokens, j + 1);
  if (tokens[j]?.value === ')') j++;
  if (tokens[j]?.value === '?.') {
    let k = j + 1;
    if (tokens[k]?.value === '<') k = skipAngle(tokens, k);
    if (tokens[k]?.value === '(') return k;
    if (tokens[k]?.type === 'ident' && ['call', 'apply'].includes(tokens[k].value)) {
      return tokens[k + 1]?.value === '(' ? k + 1 : -1;
    }
    return -1;
  }
  if (tokens[j]?.value === '.') {
    if (tokens[j + 1]?.type === 'ident' && ['call', 'apply'].includes(tokens[j + 1].value)) {
      return tokens[j + 2]?.value === '(' ? j + 2 : -1;
    }
    return -1;
  }
  return tokens[j]?.value === '(' ? j : -1;
}

function isDefinition(tokens: Token[], fetchIdx: number, openIdx: number): boolean {
  const before = tokens[fetchIdx - 1];
  if (before?.value === 'function') return true;
  // 属性调用（`cond ? globalThis.fetch(u) : x`、`case globalThis.fetch(u):`）不是定义。
  if (before?.value === '.' || before?.value === '?.' || before?.value === '#') return false;
  if (before?.value === '?' || before?.value === ':') return false;
  if (before?.value === 'case') return false;
  const close = matchClose(tokens, openIdx);
  if (close === -1) return false;
  const after = tokens[close + 1]?.value;
  return after === ':' || after === '{';
}

async function listTs(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await listTs(p)));
    else if (e.name.endsWith('.ts')) out.push(p);
  }
  return out;
}

let files: string[];
try {
  files = await listTs(SRC_DIR);
} catch {
  console.error(`[check-outbound-fetch] 无法读取目录：${SRC_DIR}`);
  process.exit(2);
}

const violations: Array<{ file: string; line: number; text: string }> = [];
for (const file of files) {
  const rel = relative(SRC_DIR, file).replaceAll('\\', '/');
  if (ALLOWLIST.has(rel)) continue;
  const source = await readFile(file, 'utf8');
  const original = source.split('\n');
  const tokens = tokenize(source);
  for (let idx = 0; idx < tokens.length; idx++) {
    const tok = tokens[idx];
    if (tok.type !== 'ident' || tok.value !== 'fetch') continue;
    const prevTok = tokens[idx - 1];
    const isProperty = prevTok?.value === '.' || prevTok?.value === '?.' || prevTok?.value === '#';
    if (isProperty && !isGlobalReceiver(tokens, idx)) continue;
    const open = callParen(tokens, idx);
    if (open === -1) continue;
    if (isDefinition(tokens, idx, open)) continue;
    violations.push({
      file: relative(ROOT, file),
      line: tok.line,
      text: (original[tok.line - 1] ?? '').trim(),
    });
  }
}

violations.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);

if (violations.length > 0) {
  console.error(
    `[check-outbound-fetch] FAIL — ${relative(ROOT, SRC_DIR) || SRC_DIR} 出现 ${violations.length} 处裸 fetch（守则：非 LLM 出站走 outboundFetch，豁免见脚本头）:`,
  );
  for (const v of violations) console.error(`  - ${v.file}:${v.line}  ${v.text}`);
  process.exit(1);
}

console.log(`[check-outbound-fetch] OK — ${relative(ROOT, SRC_DIR) || SRC_DIR} 无非豁免裸 fetch`);
