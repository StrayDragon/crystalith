// ~keep — 端口 SSOT 派生与 E2E 隔离理由，仅存于此注释
// @crystalith/shared — default listen ports SSOT.
//
// All runtime defaults derive from here; override via the CL_*_PORT env
// vars (see schemas/env.ts). The dev block avoids commonly claimed service
// ports and stays below the OS ephemeral range. E2E isolation = dev port
// plus E2E_PORT_OFFSET, so `bun run e2e` can run beside `bun run dev`.

export const DEFAULT_WEB_PORT = 28300;
export const DEFAULT_SERVER_PORT = 28332;
export const DEFAULT_SLIDEV_PORT = 28330;
export const E2E_PORT_OFFSET = 1000;
