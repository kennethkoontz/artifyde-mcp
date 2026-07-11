/**
 * Preflight for a release: catch the manifest mistakes that otherwise surface
 * only *after* npm has gone out.
 *
 * Two invariants, both learned the hard way:
 *
 *   - The version lives in four places (package.json, manifest.json, and both
 *     server.json entries) and they drift independently.
 *   - The MCP registry rejects the record unless the published npm package
 *     carries an `mcpName` matching server.json's `name` — and it only tells
 *     you at publish time, which is after the npm version is already public
 *     and immutable.
 *
 * Run via `bun run release:check`; `prepack` runs it too, so a mismatched
 * `bun publish` fails before it uploads.
 */

export interface ReleaseManifests {
  pkg: { version: string; mcpName?: string };
  manifest: { version: string };
  server: { name: string; version: string; packages: Array<{ version: string }> };
}

/** Returns a list of problems. Empty means the release is safe to publish. */
export function checkRelease({ pkg, manifest, server }: ReleaseManifests): string[] {
  const problems: string[] = [];

  // package.json is the source of truth; everything else must agree with it.
  const expected = pkg.version;
  const sites: Array<[string, string]> = [
    ['manifest.json', manifest.version],
    ['server.json version', server.version],
    ...server.packages.map(
      (p, i) => [`server.json packages[${i}].version`, p.version] as [string, string],
    ),
  ];

  for (const [site, found] of sites) {
    if (found !== expected) {
      problems.push(`version mismatch: package.json is ${expected}, but ${site} is ${found}`);
    }
  }

  if (pkg.mcpName !== server.name) {
    problems.push(
      `mcpName mismatch: package.json mcpName is ${pkg.mcpName ?? '(missing)'}, ` +
        `but server.json name is ${server.name} — the registry will reject the record`,
    );
  }

  return problems;
}
