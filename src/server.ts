import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import pkg from '../package.json' with { type: 'json' };
import type { ArtifydeClient } from './core/index.js';
import { registerTools } from './tools.js';

/**
 * The MCP server's advertised name + version. The version tracks package.json
 * (inlined by `bun build`) so it can't drift from the published release.
 */
export const SERVER_INFO = { name: 'artifyde', version: pkg.version } as const;

/** Build a fully-wired Artifyde MCP server (tools registered, not yet connected). */
export function createServer(client: ArtifydeClient): McpServer {
  const server = new McpServer(SERVER_INFO, {
    instructions:
      "Artifyde is a permanent home for your agent's HTML artifacts. Use push_artifact to " +
      'publish a self-contained HTML document and get a stable, shareable view URL; re-push ' +
      'to the same page_id to add a version. Use the read tools to fetch pages/comments and the ' +
      'share tools to control who can see a page. For a Markdown document people will read and ' +
      'revise, use create_doc (a /d/ URL), then get_doc and edit_doc to change it block by block; ' +
      'the page tools (share, comments, rename, archive) take a doc id as page_id.',
  });
  registerTools(server, client);
  return server;
}
