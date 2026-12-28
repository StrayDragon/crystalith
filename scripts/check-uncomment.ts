#!/usr/bin/env bun
/**
 * 注释卫生门禁：只对相对 base 的变更行跑 uncomment --check --changed-lines。
 * 存量注释不回溯（全量扫描现有 3000+ 条 removable，上游同理推荐 changed-lines 采纳）；
 * 新增行里的普通注释必须删除、转类型/测试/定理，或以 ~keep 给出外部理由。
 * 保留名单与 llman-sdd 托管资产排除见根 .uncomment.toml（不在此处复读）。
 *
 * base 解析：UNCOMMENT_BASE > origin/main > main，最终以
 * git merge-base HEAD <base> 为准（PR diff 语义，主干侧变更不计入）；
 * CI 的 PR job 经 env 注入 origin/<base_ref>（见 .github/workflows/ci.yml）。
 * 无可用 base ref、或二进制缺失时 exit 2 并提示恢复方式，broken gate 不冒充通过。
 * 二进制只认 node_modules/.bin/uncomment（devDep 固定版），不走 PATH 兜底。
 *
 * Usage: bun scripts/check-uncomment.ts（bun run qa 内置，经 check:static）
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dir, '..');
const PATHS = ['apps/server/src', 'apps/web/src', 'packages/shared/src'];

function refExists(ref: string): boolean {
  const r = spawnSync('git', ['-C', ROOT, 'rev-parse', '--verify', '--quiet', ref], {
    encoding: 'utf8',
  });
  return !r.error && r.status === 0;
}

/** Fail-closed: 无可用 base ref 返回 null，不回退 HEAD 窄化审计范围。 */
function resolveBase(): string | null {
  const envBase = process.env.UNCOMMENT_BASE?.trim();
  let ref = envBase || '';
  if (!ref) {
    for (const candidate of ['origin/main', 'main']) {
      if (refExists(candidate)) {
        ref = candidate;
        break;
      }
    }
  }
  if (!ref) return null;
  if (ref === 'HEAD') return ref;
  const mb = spawnSync('git', ['-C', ROOT, 'merge-base', 'HEAD', ref], { encoding: 'utf8' });
  const sha = !mb.error && mb.status === 0 ? mb.stdout.trim() : '';
  return sha || ref;
}

function resolveBin(): string | null {
  const localBin = join(ROOT, 'node_modules', '.bin', 'uncomment');
  return existsSync(localBin) ? localBin : null;
}

const bin = resolveBin();
if (!bin) {
  console.error(
    'check:uncomment: uncomment binary not found (node_modules/.bin/uncomment); run `bun install` and retry',
  );
  process.exit(2);
}

const base = resolveBase();
if (!base) {
  console.error(
    'check:uncomment: no base ref found (looked for UNCOMMENT_BASE, origin/main, main); set UNCOMMENT_BASE or fetch branches and retry',
  );
  process.exit(2);
}
const result = spawnSync(bin, ['--check', '--changed-lines', '--base', base, ...PATHS], {
  cwd: ROOT,
  stdio: 'inherit',
});
if (result.error) {
  console.error(
    `check:uncomment: failed to run ${bin} against base ${base}: ${result.error.message}`,
  );
  process.exit(2);
}
process.exit(result.status ?? 2);
