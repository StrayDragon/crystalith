// covers: r213/r214/r215/r216/r217/r218/r219/r220/r221/r223（quality-and-regression）+ r20/r21（bdd-test-harness）——BDD 为可选回归入口（qa 不依赖 test:bdd、script 独立可用）与集成测试经 bun run test 计入门禁。
import { describe, expect, it } from 'bun:test';
// Gate composition lock — 结构性事实：bun run qa 门禁组成与 bun run test 范围。
// 入口 SSOT 为根 package.json scripts（链以 && 串接，失败即停）；工具链契约以
// spec quality-and-regression r214/r215 为准，本测试只锁组成关系不复读工具细节。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const REPO_ROOT = join(import.meta.dirname, '..', '..', '..', '..');

interface PkgJson {
  scripts: Record<string, string>;
}

const rootPkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as PkgJson;
const webPkg = JSON.parse(
  readFileSync(join(REPO_ROOT, 'apps/web/package.json'), 'utf8'),
) as PkgJson;

/** Root bun script body; fails the test if the entrypoint is missing. */
function script(name: string): string {
  const body = rootPkg.scripts[name];
  expect(body, `root script "${name}" must exist`).toBeTruthy();
  return body;
}

/** Split a `bun run a && bun run b` chain script into its steps. */
function chain(name: string): string[] {
  return script(name)
    .split('&&')
    .map((step) => step.trim());
}

describe('r213+r216+r218 qa composition', () => {
  it('qa = check:static + audit:fallow + test + test:web + e2e; check:static aggregates static gates', () => {
    expect(chain('qa')).toEqual([
      'bun run check:static',
      'bun run audit:fallow',
      'bun run test',
      'bun run test:web',
      // r217: e2e is part of the primary gate
      'bun run e2e',
    ]);
    // 静态聚合：qa 与 CI 共用的单一静态入口（新增静态门禁只改 check:static）
    const cs = chain('check:static');
    expect(cs).toContain('bun run check');
    expect(cs).toContain('bun run check:env-examples');
    expect(cs).toContain('bun run check:app-schema');
    expect(cs).toContain('bun run check:i18n-keys');
    expect(cs).toContain('bun run check:spec-test-paths');
    expect(cs).toContain('bun run check:spec-covers');
    expect(cs).toContain('bun run check:outbound-fetch');
    expect(cs).toContain('bun run check:provider-deps');
    expect(cs).toContain('bun run check:uncomment');
    expect(cs).toContain('bun run audit:fallow-arch');
    const check = chain('check');
    expect(check).toContain('bun typecheck');
    expect(check).toContain('bun lint');
    expect(check).toContain('bun format:check');
    expect(script('check:env-examples')).toContain('--check');
    expect(script('check:app-schema')).toContain('--check');
  });
});

describe('r214+r215 lint and format entrypoints', () => {
  it('root lint script is oxlint and format uses oxfmt', () => {
    expect(rootPkg.scripts.lint).toBe('oxlint --quiet');
    expect(rootPkg.scripts['format:check']).toBe('oxfmt --check');
    expect(rootPkg.scripts['format:write']).toBe('oxfmt --write');
  });
});

describe('r220+r221 frontend test gates', () => {
  it('test:web delegates to test:ci, which runs MSW strict mode and the mock-reason check', () => {
    expect(script('test:web')).toContain('test:ci');
    const testCi = webPkg.scripts['test:ci'];
    expect(testCi).toBeTruthy();
    expect(testCi).toContain('RSTEST_MSW_ON_UNHANDLED=error');
    expect(testCi).toContain('test-mock-report-check');
    expect(webPkg.scripts['test-mock-report-check']).toContain('--check-mock-reasons');
  });
});

describe('r219 test scope is server+shared only', () => {
  it('bun run test covers server tests and shared tests, not web Rstest or e2e', () => {
    const test = script('test');
    expect(test).toContain('bun test');
    expect(test).toContain('apps/server/tests/');
    expect(test).toContain('packages/shared/test/');
    expect(test).not.toMatch(/apps\/web/u);
    expect(test).not.toContain('e2e');
    expect(chain('test')).not.toContain('bun run test:web');
    expect(chain('test')).not.toContain('bun run e2e');
    // r219 细则：BDD 子集经 --path-ignore-patterns 排除在 bun run test 外（独立走 test:bdd）。
    expect(test).toContain('--path-ignore-patterns');
    expect(test).toContain('apps/server/tests/bdd');
  });
});

describe('r223 BDD and type-aware lint stay out of the primary gate', () => {
  it('qa does not depend on test:bdd/lint:type-aware; both remain separate entrypoints', () => {
    const qa = chain('qa');
    expect(qa).not.toContain('bun run test:bdd');
    expect(qa).not.toContain('bun run lint:type-aware');
    expect(script('test:bdd')).toContain('bun test');
    expect(script('lint:type-aware')).toContain('oxlint');
  });
});
