#!/usr/bin/env bun
// Reads the real manifests and runs the release preflight. Exits non-zero on any
// problem so `prepack` aborts the publish before anything reaches npm.
import { checkRelease, type ReleaseManifests } from '../src/release-check.js';

const read = async (f: string) => JSON.parse(await Bun.file(new URL(f, import.meta.url)).text());

const manifests: ReleaseManifests = {
  pkg: await read('../package.json'),
  manifest: await read('../manifest.json'),
  server: await read('../server.json'),
};

const problems = checkRelease(manifests);

if (problems.length > 0) {
  console.error('\n✗ Release preflight failed:\n');
  for (const p of problems) console.error('  - ' + p);
  console.error('\nFix these before publishing. See PUBLISHING.md.\n');
  process.exit(1);
}

console.log(`✓ Release preflight passed — ${manifests.pkg.version} is consistent across all four sites.`);
