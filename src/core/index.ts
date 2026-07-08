/**
 * Vendored copy of `@artifyde/core` (the zero-dependency Artifyde API client
 * and its wire types) from the private Artifyde monorepo, so this repo builds
 * standalone. Keep in sync when the upstream client changes — the API surface
 * is stable and versioned by the server's `/v1` contract.
 */
export * from './types.js';
export * from './client.js';
