import { describe, expect, test } from 'bun:test';
import { checkRelease } from './release-check.js';

/** A release manifest set that should pass every check. */
const ok = () => ({
  pkg: { version: '1.2.3', mcpName: 'com.artifyde/artifyde-mcp' },
  manifest: { version: '1.2.3' },
  server: {
    name: 'com.artifyde/artifyde-mcp',
    version: '1.2.3',
    packages: [{ version: '1.2.3' }],
  },
});

describe('checkRelease', () => {
  test('a consistent set of manifests reports no problems', () => {
    expect(checkRelease(ok())).toEqual([]);
  });

  // The four version sites drift independently — this is the mistake the
  // checklist in PUBLISHING.md exists to prevent, so make it an error instead.
  test.each([
    ['manifest.json', (m: ReturnType<typeof ok>) => (m.manifest.version = '1.2.4')],
    ['server.json', (m: ReturnType<typeof ok>) => (m.server.version = '1.2.4')],
    ['server.json packages[0]', (m: ReturnType<typeof ok>) => (m.server.packages[0]!.version = '1.2.4')],
  ])('a version that disagrees in %s is reported', (site, drift) => {
    const manifests = ok();
    drift(manifests);
    const problems = checkRelease(manifests);
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.join('\n')).toContain('1.2.4');
  });

  // The MCP registry rejects the record outright when these disagree, and it
  // does so only at publish time — after npm has already gone out.
  test('an mcpName that does not match server.json name is reported', () => {
    const manifests = ok();
    manifests.pkg.mcpName = 'com.artifyde/wrong';
    const problems = checkRelease(manifests);
    expect(problems.join('\n')).toContain('mcpName');
  });

  test('a missing mcpName is reported — the registry requires it', () => {
    const manifests = ok();
    delete (manifests.pkg as { mcpName?: string }).mcpName;
    expect(checkRelease(manifests).join('\n')).toContain('mcpName');
  });

  test('every problem is reported at once, not just the first', () => {
    const manifests = ok();
    manifests.manifest.version = '9.9.9';
    manifests.pkg.mcpName = 'com.artifyde/wrong';
    expect(checkRelease(manifests).length).toBe(2);
  });
});
