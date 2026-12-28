import { DEFAULT_SERVER_PORT } from '@crystalith/shared';

/** Resolve API base URL from import.meta.env (SSR / non-browser paths). */
export function resolveApiBaseUrl(fallback = `http://localhost:${DEFAULT_SERVER_PORT}`): string {
  return import.meta.env.VITE_API_BASE_URL ?? fallback;
}
