import { Database } from 'bun:sqlite';
// Database initialization — single SQLite file + sqlite-vec extension.
//
// Opens `data/crystalith.db`, enables WAL mode + foreign keys, loads the
// sqlite-vec native extension, applies Drizzle migrations, and ensures the
// `vec_chunks` virtual table exists. The exported `orm` is the typed Drizzle
// instance used across the server.
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { drizzle, type BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';
import * as sqliteVec from 'sqlite-vec';

import { getDataRoot, getEffectiveEmbeddingDims } from '../shared/config.ts';
import { describeUnknownError } from '../shared/errors.ts';
import { createDbClient, type DbClient } from './client.ts';
import { ensureFtsIndex } from './fts';
import * as schema from './schema';
import { initVecChunks } from './vectors';

// ~keep — CWD/数据根部署假设，仅存于此注释
// DB file lives under the data root directory.
// Default (<data_root>/crystalith.db) assumes CWD = repo root (the root
// bun scripts ensure this).  Override via CL_DB_PATH env for tests / custom deployments,
// or set storage.data_root / CL_DATA_ROOT for a project-wide data root.
function getDbPath(): string {
  return process.env.CL_DB_PATH ?? join(getDataRoot(), 'crystalith.db');
}

// Migrations folder resolution order:
//   1. source tree, relative to this file (dev / tests — CWD-independent)
//   2. beside the executable (release archive layout: crystalith-server + web/dist + drizzle/)
//   3. CWD (manual deploys)
// In a compiled binary `import.meta.url` points into Bun's virtual FS, so the
// source-relative candidate misses and the release layout wins. Each candidate
// must contain `meta/_journal.json` to count.
/** 三级候选：源码树 → 二进制旁 → CWD（顺序即优先级）。 */
export function migrationsCandidates(): Array<string | null> {
  return [
    import.meta.dirname ? join(import.meta.dirname, '..', '..', 'drizzle') : null,
    join(dirname(process.execPath), 'drizzle'),
    join(process.cwd(), 'drizzle'),
  ];
}

/** 返回首个含 `meta/_journal.json` 的候选目录，无则 null。 */
export function pickExistingMigrationsFolder(candidates: Array<string | null>): string | null {
  for (const candidate of candidates) {
    if (candidate && existsSync(join(candidate, 'meta', '_journal.json'))) return candidate;
  }
  return null;
}

export function resolveMigrationsFolder(): string | null {
  return pickExistingMigrationsFolder(migrationsCandidates());
}

const MIGRATIONS_FOLDER = resolveMigrationsFolder();

/** sqlite-vec platform entry file name for the host platform. */
function sqliteVecEntryName(): string {
  if (process.platform === 'win32') return 'vec0.dll';
  if (process.platform === 'darwin') return 'vec0.dylib';
  return 'vec0.so';
}

/**
 * Locate the sqlite-vec native extension for compiled-binary fallback:
 * `CL_SQLITE_VEC_PATH` first, then `native/` beside the executable (release
 * archive layout). Returns null when neither exists.
 */
export function resolveSqliteVecNativePath(): string | null {
  const candidates = [
    process.env.CL_SQLITE_VEC_PATH,
    join(dirname(process.execPath), 'native', sqliteVecEntryName()),
  ];
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

// ---------------------------------------------------------------------------
// macOS: bun:sqlite links Apple's system SQLite (/usr/lib/libsqlite3.dylib),
// built with SQLITE_OMIT_LOAD_EXTENSION, so db.loadExtension() always fails
// there with "This build of sqlite3 does not support dynamic extension
// loading" (oven-sh/bun#5756) and sqlite-vec can never load. Linux/Windows
// statically link Bun's own SQLite, where extension loading works and
// Database.setCustomSQLite() is a documented no-op, so the swap below is
// darwin-only. setCustomSQLite is rejected once SQLite is loaded into the
// process, so it MUST run before the first `new Database()`: createDb is the
// only such site in src/ (no module opens a Database at import time), which
// is why the call lives here and not in a module-top-level helper.
// ---------------------------------------------------------------------------

/** Outcome of the one-shot custom-SQLite selection, kept for error guidance. */
let customSqlite: { path: string | null; note: string } = { path: null, note: 'not attempted' };
let customSqliteDone = false;

/** Homebrew `--prefix sqlite` joined with lib/libsqlite3.dylib; null if absent. */
function brewSqliteLibPath(): string | null {
  try {
    const brew = Bun.which('brew');
    if (!brew) return null;
    const proc = Bun.spawnSync([brew, '--prefix', 'sqlite'], { stdout: 'pipe', stderr: 'ignore' });
    if (proc.exitCode !== 0) return null;
    const prefix = proc.stdout.toString().trim();
    return prefix ? join(prefix, 'lib', 'libsqlite3.dylib') : null;
  } catch {
    return null;
  }
}

/**
 * Candidate libsqlite3.dylib paths, first existing wins: CL_SQLITE_LIB_PATH
 * (explicit override, no fallback) → the standard Homebrew prefixes →
 * `brew --prefix sqlite` for non-default prefixes. The static prefixes come
 * first so the common case skips the subprocess entirely.
 */
function customSqliteCandidates(): string[] {
  const override = process.env.CL_SQLITE_LIB_PATH;
  if (override) return [override];
  // Homebrew `opt` keg links: Apple Silicon prefix, then Intel prefix.
  const candidates = [
    '/opt/homebrew/opt/sqlite/lib/libsqlite3.dylib',
    '/usr/local/opt/sqlite/lib/libsqlite3.dylib',
  ];
  const brewPath = brewSqliteLibPath();
  if (brewPath) candidates.push(brewPath);
  return candidates;
}

/**
 * Point bun:sqlite at a SQLite that supports extension loading before the
 * first Database opens. Idempotent and never throws: a failure here only
 * weakens the guidance in the sqlite-vec error below — it must not mask the
 * real load failure.
 */
function ensureCustomSqlite(): void {
  if (customSqliteDone) return;
  customSqliteDone = true;
  if (process.platform !== 'darwin') {
    customSqlite = { path: null, note: 'skipped (Bun statically links SQLite here)' };
    return;
  }
  const candidates = customSqliteCandidates();
  const path = candidates.find((candidate) => existsSync(candidate));
  if (!path) {
    customSqlite = { path: null, note: `no file among: ${candidates.join(', ') || 'none'}` };
    return;
  }
  try {
    Database.setCustomSQLite(path);
    customSqlite = { path, note: '' };
  } catch (error) {
    // Something opened a Database before us, so SQLite is already loaded.
    customSqlite = {
      path: null,
      note: `setCustomSQLite(${path}) rejected: ${describeUnknownError(error)}`,
    };
  }
}

/** Actionable guidance appended whenever sqlite-vec cannot be loaded. */
function sqliteVecLoadHint(): string {
  if (process.platform !== 'darwin') {
    return ' — point CL_SQLITE_VEC_PATH at a working vec0 entry for this platform';
  }
  return (
    ` | custom SQLite: ${customSqlite.path ?? `not applied (${customSqlite.note})`}. ` +
    "macOS: Bun links Apple's system SQLite, which cannot load extensions " +
    '(oven-sh/bun#5756). Run `brew install sqlite`, or point CL_SQLITE_LIB_PATH at a ' +
    'libsqlite3.dylib that supports extension loading.'
  );
}

/** Typed Drizzle ORM instance bound to the full schema map. */
export type Orm = BunSQLiteDatabase<typeof schema>;

let _orm: Orm | null = null;

/**
 * bun test guard: a path-less createDb resolves to the REAL dev database.
 * Tests must use a temp DB (setupIntegrationEnv / explicit path); fail fast
 * instead of silently reading/writing the user's data.
 */
function assertExplicitPathInTest(path: string | undefined): void {
  if (path === undefined && process.env.BUN_TEST) {
    throw new Error(
      '[db] createDb() without an explicit path under bun test would open the ' +
        'default (real) database — use setupIntegrationEnv or pass a temp path',
    );
  }
}

/** Open the SQLite database + apply migrations + load extensions. */
export function createDb(path?: string): Orm {
  assertExplicitPathInTest(path);
  const dbPath = path ?? getDbPath();
  const dir = dirname(dbPath);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });

  // Must precede the first `new Database()` in the process (block above).
  ensureCustomSqlite();

  const db = new Database(dbPath, { create: true });
  db.run('PRAGMA journal_mode = WAL;');
  db.run('PRAGMA foreign_keys = ON;');
  db.run('PRAGMA synchronous = NORMAL;');

  // sqlite-vec: load native extension into the bun:sqlite connection.
  // `sqliteVec.load` resolves the platform package via import.meta.resolve,
  // which cannot see node_modules inside a compiled single binary — on failure
  // fall back to `native/<vec0 ext>` beside the executable (release archive
  // layout; see scripts/build-release.ts) or CL_SQLITE_VEC_PATH.
  try {
    sqliteVec.load(db);
  } catch (error) {
    const nativePath = resolveSqliteVecNativePath();
    if (!nativePath) {
      // Surface the real reason (e.g. macOS system SQLite built without
      // extension loading) instead of the misleading "not found".
      throw new Error(
        `[db] sqlite-vec native extension could not be loaded: ${describeUnknownError(error)}` +
          sqliteVecLoadHint(),
        { cause: error },
      );
    }
    try {
      db.loadExtension(nativePath);
    } catch (loadError) {
      // Readable failure for the usual culprits (macOS quarantine on the
      // downloaded dylib, ABI mismatch) instead of a raw dlopen error.
      throw new Error(
        `[db] sqlite-vec native extension failed to load from ${nativePath}: ` +
          `${describeUnknownError(loadError)}${sqliteVecLoadHint()}`,
        { cause: loadError },
      );
    }
  }

  const orm = drizzle({ client: db, schema });

  // Apply pending Drizzle migrations (idempotent).
  if (MIGRATIONS_FOLDER === null) {
    console.warn('[db] migrations folder not found; migration skipped');
  } else {
    try {
      migrate(orm, { migrationsFolder: MIGRATIONS_FOLDER });
    } catch (error) {
      // Migrations may not exist yet on a fresh checkout before `drizzle-kit
      // generate`; the schema is still usable for in-memory tests. Surface the
      // warning but keep the ORM alive so dev servers can boot.
      console.warn('[db] migration skipped:', describeUnknownError(error));
    }
  }

  // Provision the sqlite-vec virtual table (not managed by Drizzle).
  // 生效维度（c133 r494）：截断开启时 = truncation_dims，否则 = 默认模型声明
  // 维度；fallback DEFAULT_EMBEDDING_DIM (1024)（undeclared / 无模型配置，
  // undefined → 默认参数生效）。与引擎断言共用 getEffectiveEmbeddingDims 口径。
  initVecChunks(orm, getEffectiveEmbeddingDims());

  // c132 r487: keyword index over chunks.text_tokens — legacy-shape migrate +
  // token backfill + FTS rebuild (idempotent; see db/fts.ts).
  ensureFtsIndex(orm);

  return orm;
}

/** Process-wide singleton (the desktop app talks to one DB file). */
export function db(): Orm {
  _orm ??= createDb();
  return _orm;
}

/** Reset the singleton — tests use a fresh temp DB per run. */
export function resetDb(orm: Orm | null = null): void {
  _orm = orm;
}

/**
 * Port view over the process-wide `db()` singleton. Created fresh per call so
 * it always tracks `resetDb()` swaps in tests (wrapping is allocation-cheap).
 * Lives here (not in client.ts) to keep client.ts type-only on this module —
 * vectors.ts imports createDbClient as a value, so a client.ts→index.ts value
 * import would close a dependency cycle (oxlint import/no-cycle).
 */
export function client(): DbClient {
  return createDbClient(db());
}

// Re-export schema + SQL helper for convenience.
export * from './schema';
export type { DbClient };
