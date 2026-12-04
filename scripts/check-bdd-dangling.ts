#!/usr/bin/env bun
/**
 * BDD dangling-glue check: cross-references step definitions registered in
 * apps/server/tests/bdd/steps/*.ts against the step lines used by
 * apps/server/tests/bdd/features/**\/*.feature.
 *
 * Drift classes:
 *   - unused:   a registered step pattern no feature step matches (dead glue)
 *   - unbound:  a feature step no registered pattern matches (fails at run time)
 *   - stale:    an exemption whose pattern is missing or now used
 *
 * Known dead glue is grandfathered in llmanspec/bdd-dangling-exemptions.json
 * (pattern -> reason), so the gate only fails on new drift.
 *
 * Mirrors runner.ts compilePattern + matchStep semantics.
 *
 * Usage: bun scripts/check-bdd-dangling.ts [--report] [--json]
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dir, '..');
const STEPS_DIR = join(ROOT, 'apps/server/tests/bdd/steps');
const FEATURES_DIR = join(ROOT, 'apps/server/tests/bdd/features');
const EXEMPTIONS_PATH = join(ROOT, 'llmanspec/bdd-dangling-exemptions.json');

interface StepDef {
  kind: 'given' | 'when' | 'then';
  raw: string;
  regex: RegExp;
  file: string;
  line: number;
}

const REGEX_SPECIALS = new Set([
  '.',
  '*',
  '+',
  '?',
  '^',
  '$',
  '{',
  '}',
  '(',
  ')',
  '|',
  '[',
  ']',
  '\\',
]);

function escapeRegex(input: string): string {
  let out = '';
  for (const ch of input) out += REGEX_SPECIALS.has(ch) ? '\\' + ch : ch;
  return out;
}

function compilePattern(pattern: string): RegExp {
  let regexSrc = '';
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i] as string;
    if (ch === '{') {
      const end = pattern.indexOf('}', i);
      if (end === -1) {
        regexSrc += '\\{';
        i += 1;
        continue;
      }
      const inner = pattern.slice(i + 1, end);
      if (/^([\w\u4E00-\u9FFF]+):d$/u.test(inner)) regexSrc += '(\\d+)';
      else if (/^[\w\u4E00-\u9FFF]+$/u.test(inner)) regexSrc += '([^"]*)';
      else regexSrc += escapeRegex(pattern.slice(i, end + 1));
      i = end + 1;
    } else {
      regexSrc += escapeRegex(ch);
      i += 1;
    }
  }
  return new RegExp('^' + regexSrc + '$', 'u');
}

function readFirstQuoted(src: string, start: number): string | null {
  let i = start;
  while (i < src.length && src[i] !== "'" && src[i] !== '"') i += 1;
  if (i >= src.length) return null;
  const quote = src[i] as string;
  let value = '';
  let j = i + 1;
  while (j < src.length && src[j] !== quote) {
    if (src[j] === '\\') {
      value += src[j + 1] ?? '';
      j += 2;
      continue;
    }
    value += src[j];
    j += 1;
  }
  return value;
}

function lineAt(src: string, index: number): number {
  return src.slice(0, index).split('\n').length;
}

function collectStepDefs(): StepDef[] {
  const defs: StepDef[] = [];
  for (const entry of readdirSync(STEPS_DIR)) {
    if (!entry.endsWith('.ts')) continue;
    const file = join(STEPS_DIR, entry);
    const src = readFileSync(file, 'utf8');
    const re = /bdd\.(given|when|thenStep)\(/gu;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
      const kind = m[1] === 'thenStep' ? 'then' : (m[1] as 'given' | 'when');
      const quoted = readFirstQuoted(src, m.index + m[0].length);
      if (quoted === null) continue;
      defs.push({
        kind,
        raw: quoted,
        regex: compilePattern(quoted),
        file: relative(ROOT, file),
        line: lineAt(src, m.index),
      });
    }
  }
  return defs;
}

function collectFeatureFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...collectFeatureFiles(full));
    else if (entry.endsWith('.feature')) out.push(full);
  }
  return out.toSorted();
}

const STEP_KW = /^(假如|当|那么|而且|并且|但是|Given|When|Then|And|But|\*)\s+/u;

function keywordKind(kw: string): 'given' | 'when' | 'then' | null {
  if (/^(假如|Given)/u.test(kw)) return 'given';
  if (/^(当|When)/u.test(kw)) return 'when';
  if (/^(那么|Then)/u.test(kw)) return 'then';
  return null;
}

function loadExemptions(): Map<string, string> {
  const map = new Map<string, string>();
  if (!existsSync(EXEMPTIONS_PATH)) return map;
  const raw = JSON.parse(readFileSync(EXEMPTIONS_PATH, 'utf8')) as Record<
    string,
    { reason?: unknown }
  >;
  for (const [pattern, entry] of Object.entries(raw)) {
    if (typeof entry.reason !== 'string' || entry.reason.trim() === '') {
      throw new Error('exemption ' + pattern + ' must carry a non-empty reason');
    }
    map.set(pattern, entry.reason);
  }
  return map;
}

function main(): number {
  const argv = new Set(process.argv.slice(2));
  const json = argv.has('--json');
  const report = argv.has('--report');
  const defs = collectStepDefs();
  const used = new Set<StepDef>();
  const unbound: { file: string; line: number; text: string }[] = [];

  for (const feature of collectFeatureFiles(FEATURES_DIR)) {
    const lines = readFileSync(feature, 'utf8').split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const trimmed = (lines[i] as string).trim();
      const kw = STEP_KW.exec(trimmed);
      if (!kw) continue;
      const text = trimmed.slice(kw[0].length).trim();
      const kind = keywordKind(kw[1] as string);
      let hit = kind === null ? undefined : defs.find((d) => d.kind === kind && d.regex.test(text));
      hit ??= defs.find((d) => d.regex.test(text));
      if (hit) used.add(hit);
      else unbound.push({ file: relative(ROOT, feature), line: i + 1, text });
    }
  }

  const exemptions = loadExemptions();
  const unused = defs.filter((d) => !used.has(d));
  const usedPatterns = new Set([...used].map((d) => d.raw));
  const defPatterns = new Set(defs.map((d) => d.raw));
  const drift = unused.filter((d) => !exemptions.has(d.raw));
  const exempted = unused.filter((d) => exemptions.has(d.raw));

  const stale: string[] = [];
  for (const key of exemptions.keys()) {
    if (!defPatterns.has(key)) stale.push(key + ' (no such definition)');
    else if (usedPatterns.has(key)) stale.push(key + ' (definition is now used)');
  }

  const payload = {
    stepDefs: defs.length,
    unused: unused.length,
    exempted: exempted.length,
    drift: drift.length,
    unbound: unbound.length,
    stale: stale.length,
    driftList: drift.map((d) => ({ file: d.file, line: d.line, kind: d.kind, pattern: d.raw })),
    unboundList: unbound,
    staleList: stale,
  };

  if (json) {
    process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
  } else {
    for (const d of drift)
      process.stdout.write(
        'unused step definition ' + d.file + ':' + d.line + ' [' + d.kind + '] ' + d.raw + '\n',
      );
    for (const u of unbound)
      process.stdout.write('unbound feature step ' + u.file + ':' + u.line + ' ' + u.text + '\n');
    for (const s of stale) process.stdout.write('stale exemption ' + s + '\n');
    process.stdout.write(
      'summary: ' +
        defs.length +
        ' definitions, ' +
        drift.length +
        ' drift, ' +
        exempted.length +
        ' exempted, ' +
        unbound.length +
        ' unbound, ' +
        stale.length +
        ' stale\n',
    );
  }

  const failing = drift.length + unbound.length + stale.length;
  return report || failing === 0 ? 0 : 1;
}

process.exit(main());
