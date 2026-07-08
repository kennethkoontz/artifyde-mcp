# Publishing `artifyde-mcp` + marketplace listings

The npm package is the distribution artifact; the **Official MCP Registry** is the
upstream that several directories (PulseMCP, Glama) sync from. Publish npm first,
then the registry, then the directories that need a separate push.

Version numbers must match across three places: `package.json` `version`,
`server.json` `version`, and `server.json` `packages[].version`
(`manifest.json` `version` should track them too). Bump all together. The MCP
server's advertised version is inlined from `package.json` at build time, so it
can't drift.

## 1. npm

```bash
bun publish --dry-run     # verify the tarball (dist + README only)
npm login                 # once per machine
bun run release           # = bun publish --access public (prepack builds dist)
```

The registry rejects the record unless the published npm version carries
`"mcpName": "com.artifyde/artifyde-mcp"` matching `server.json`'s `name` — both
live in this repo, keep them identical.

## 2. Official MCP Registry

Domain-verified namespace `com.artifyde` — the proof is a DNS TXT record on
`artifyde.com` (`v=MCPv1; k=ed25519; p=…`), already in place. The matching
Ed25519 private key is the publishing credential; it is **not** in this repo —
keep it in your secret store.

```bash
brew install mcp-publisher
mcp-publisher login dns --domain artifyde.com --private-key <hex of the Ed25519 private key>
mcp-publisher validate
mcp-publisher publish     # reads ./server.json
# Verify:
curl "https://registry.modelcontextprotocol.io/v0/servers?search=artifyde"
```

## 3. Directories that sync automatically

- **PulseMCP** — syncs the Official Registry daily.
- **Glama** — auto-crawls GitHub + the registry; claim the listing at glama.ai
  to control the copy.

## 4. The `.mcpb` desktop bundle

```bash
bun run bundle            # -> artifyde-mcp-<version>.mcpb
```

Self-contained (single bundled `server/index.js`, no `node_modules`), with a
`user_config` token prompt and the privacy policy declared in `manifest.json`.
Attach it to the GitHub release for the version:

```bash
gh release create v<version> artifyde-mcp.mcpb --title "v<version>" --notes "..."
```

## 5. Directories that need a separate submission

- **Claude Desktop directory** — submit at
  <https://clau.de/desktop-extention-submission> (requires this public GitHub
  repo link, the privacy policy, and per-tool `readOnlyHint`/`destructiveHint`
  annotations — all in place). Test the bundle on macOS and Windows first.
- **Smithery** (smithery.ai) — `smithery auth login`, then publish/upload; for
  a stdio server use the `.mcpb`, or a remote URL once one is hosted.
- **Cline Marketplace** — GitHub-issue submission at
  `github.com/cline/mcp-marketplace` with the 400×400 logo
  (`assets/logo-400.png` raw URL) and this repo's link.

## Later: a hosted remote endpoint (unlocks claude.ai connectors)

The claude.ai (web) connectors directory lists **remote** servers only: a
Streamable-HTTP endpoint (e.g. `https://artifyde.com/mcp`) with OAuth 2.1 +
PKCE. When that ships, add a `remotes` entry to `server.json` and submit via
the remote-connector flow. The `artifyde.com` DNS proof already covers it.
