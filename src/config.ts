import { ArtifydeClient } from './core/index.js';

/** The canonical hosted Artifyde instance; overridable via ARTIFYDE_URL. */
export const DEFAULT_URL = 'https://artifyde.com';

/** Resolved connection settings for the MCP server's Artifyde client. */
export interface ResolvedConfig {
  baseUrl: string;
  /** Per-user CLI login token (`vk_…`), sent as `Authorization: Bearer`. */
  token?: string;
  /** Admin shared-owner key, sent as `X-Api-Key` (bearer token wins if both). */
  apiKey?: string;
}

/** A trimmed env value, or undefined when unset/blank. */
function clean(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Resolve connection settings from the environment. Mirrors the CLI's model:
 * `ARTIFYDE_URL` picks the server (default: the hosted instance), `ARTIFYDE_TOKEN`
 * is the per-user login token, and `ARTIFYDE_API_KEY` is the admin shared-owner
 * key. Blank values are treated as unset. The env is passed in (not read from
 * `process.env` directly) so the resolution is unit-testable.
 */
export function resolveConfig(
  env: Record<string, string | undefined> = process.env,
): ResolvedConfig {
  const baseUrl = (clean(env.ARTIFYDE_URL) ?? DEFAULT_URL).replace(/\/+$/, '');
  const token = clean(env.ARTIFYDE_TOKEN);
  const apiKey = clean(env.ARTIFYDE_API_KEY);
  return {
    baseUrl,
    ...(token ? { token } : {}),
    ...(apiKey ? { apiKey } : {}),
  };
}

/** Build the Artifyde client the tools call. */
export function createClient(config: ResolvedConfig): ArtifydeClient {
  return new ArtifydeClient(config);
}
