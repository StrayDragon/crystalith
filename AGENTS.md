# Crystalith — agent guidelines

Bun + TypeScript. Server: Elysia (`apps/server`), web: Rsbuild + React (`apps/web`), wire schemas: `packages/shared`.

## Commands

- `bun run qa` — PR gate: typecheck + lint + format + static checks + fallow changed-file audit + server/shared unit + web Rstest + e2e @p0.
- `bun run dev` — server :8032 + web :3000 + slidev (Overmind, daemonized); `bun run dev:attach` for foreground.
- `bun run test` / `bun run test:web` — server+shared unit / web Rstest.
- `bun run build:binary` — compile the single-file server binary.

## Commit Guidelines

Prefixes: `feat:`, `fix:`, `refactor:`, `doc:`, `dev:`, `misc:`; optional scope (`feat(server):`). Keep subjects short, imperative, and focused on one change.

## Judgment calls (automation cannot check)

- **Orchestration**: default to `ai@7` primitives (`generateText` / `streamText` / `ToolLoopAgent` / `Output`). Another framework needs an SDD design justification, and must not create a second process-state SSOT beside ResearchRun.
- **Module split**: split for reuse or a clear boundary; keep single-use JSX inline.
- **qa tolerance**: business code (`apps/server/src`, `apps/web/src/features`, `packages/shared/src`) must stay free of lint errors/warnings; tests and scripts may carry lint debt. Do not add global rule overrides.
- **Known-issue hygiene**: one-off debt belongs in the owning change/spec; unresolved upstream gaps belong beside the owning code (comment or test) with a verifiable recovery condition. No central ledger.
- **Doc hygiene**: path and section references must be updated when files are deleted, renamed, or moved.
- **Spec discipline**: spec MUST/SHALL must not name code paths, filenames, functions, magic numbers, or v1 internals (existing violations are cleaned up in the owning change); cross-capability rules stay canonical in one spec. Archive merge defaults to squash; set `sdd.merge_method: ff` in `llmanspec/config.yaml` to keep multiple commits.
- **Background processes**: use `setsid nohup … < /dev/null &`; bare `nohup … &` dies with the command timeout (exit 143).

## Distribution

Single binary via `apps/server/scripts/build-binary.ts`. New deps that `require` JSON/native files at module top-level break the compiled artifact — smoke-test `bun run build:binary` + `/health` + create a notebook. `@ai-sdk/*` and `@crystalith-plugin/*` must be statically imported into the compile graph. Release matrix: Linux x64/arm64 only; darwin deferred (Bun links Apple's SQLite without extension loading, so sqlite-vec is unusable). Recover darwin when a pure-TS vector fallback lands; win32 shares Linux's static SQLite and awaits Windows smoke. Keep `native/vec0.*` + `CL_SQLITE_VEC_PATH`.

## Toolchain

- TypeScript 7 (`tsgo`) has no classic JS compiler API: codegen tools must not call `ts.createProgram`.
- Package conventions live in code comments and tests; SDD workspace: `llmanspec/` via `llman-sdd`.
