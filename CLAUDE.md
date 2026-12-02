# CLAUDE.md

`artifyde-mcp` is the MCP server for Artifyde: it maps the `ArtifydeClient` in `src/core/` onto MCP tools (`src/tools.ts`). It is a public repo, separate from the private Artifyde monorepo, because MCP directories review a public repository.

## Commands

```bash
bun install
bun test             # gate
bun run typecheck    # gate
bun run build        # dist/index.js, the file hosts actually run
```

Both gates must be green before a change is done. Write the failing test first.

## The client is vendored

`src/core/` is a copy of the monorepo's `packages/core/src`. Never edit it here: change it in the monorepo and copy it across.

A sync that brings in a new client method must decide what MCP does with it. `src/client-coverage.test.ts` fails until the method has a tool in `tools.ts` or an entry, with the reason, in that file's `NOT_EXPOSED`. Do not add to `NOT_EXPOSED` to get the test green without a real reason: a feature with no tool is invisible to every agent on MCP.

## Check a tool against a live server before opening the PR

Unit tests stub the client, so they cannot show that a tool's schema reaches a host intact or that the server accepts what it sends. For a new or changed tool, also run it for real:

1. Bring up a local Artifyde (the monorepo's `dev-env` skill) with any flag the feature needs, e.g. `FLAG_DOCS=on`, on its own `PORT` and database.
2. `bun run build`, then drive `dist/index.js` over stdio with the SDK's `Client` + `StdioClientTransport`, with `ARTIFYDE_URL=http://localhost:<port>` and `ARTIFYDE_API_KEY=dev-api-key` in its env. The script must sit inside this repo to resolve the SDK; delete it afterwards.
3. Call `listTools` and the tool itself, including one refusal the tool is meant to explain (a stale `if_hash`, a disabled feature).
4. Stop the server and drop the database.

Say in the PR what was run this way.

## Pull requests and releases

Open the PR once the gates are green and the live check is done; squash-merge, and only when asked.

A change to the tool surface bumps the version in the same PR, in all four sites; `bun run release:check` confirms they agree. Publishing is a separate step someone asks for, done from `main` by following `PUBLISHING.md` in order: npm, then the registry, then the `.mcpb` bundle.
