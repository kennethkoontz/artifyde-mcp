#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createClient, resolveConfig } from './config.js';
import { createServer } from './server.js';

async function main(): Promise<void> {
  const config = resolveConfig();
  // stdout is the MCP protocol channel — all diagnostics go to stderr only.
  if (!config.token && !config.apiKey) {
    process.stderr.write(
      'artifyde-mcp: no credential set — set ARTIFYDE_TOKEN (or ARTIFYDE_API_KEY) to ' +
        'publish or access private pages. Public reads still work.\n',
    );
  }

  const server = createServer(createClient(config));
  await server.connect(new StdioServerTransport());
  process.stderr.write(`artifyde-mcp: connected (server ${config.baseUrl})\n`);
}

main().catch((err) => {
  process.stderr.write(`artifyde-mcp: fatal: ${err instanceof Error ? err.stack ?? err.message : String(err)}\n`);
  process.exit(1);
});
