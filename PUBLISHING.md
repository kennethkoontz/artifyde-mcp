# Publishing `artifyde-mcp` + marketplace listings

The npm package is the distribution artifact; the **Official MCP Registry** is the
upstream that several directories (PulseMCP, Glama) sync from. Publish npm first,
then the registry, then the directories that need a separate push.

Version numbers must match across four places: `package.json` `version`,
`manifest.json` `version`, `server.json` `version`, and `server.json`
`packages[].version`. Bump all together. The MCP server's advertised version is
inlined from `package.json` at build time, so it can't drift.

Don't check that by eye — `bun run release:check` verifies all four agree and
that `package.json`'s `mcpName` matches `server.json`'s `name`. It also runs
from `prepack`, so a mismatched `bun publish` aborts before it uploads. This
matters because npm versions are **immutable**: publish a bad one and the only
remedy is burning the next version number.

## Release checklist

Every step below is load-bearing — skipping any one of them ships a partial
release, where some users get the new build and some silently keep the old one.

- [ ] Change merged to `main` (never publish a version that isn't on `main`).
- [ ] Version bumped in all four sites — `bun run release:check` to confirm.
- [ ] `bun test` and `bun run typecheck` green.
- [ ] **npm** published (§1) — the artifact people actually install.
- [ ] **Registry** published (§2) — must come *after* npm; it validates the package exists.
- [ ] **`.mcpb` bundle** built and attached to a GitHub release (§4) — this is
      what Claude Desktop installs. Forget it and Desktop users keep getting the
      previous build, even though npm is current.

## 1. npm

```bash
bun run release:check                          # four versions agree + mcpName matches
bun publish --dry-run                          # verify the tarball (dist + README only)
npm login                                      # once per machine; signs in through the browser
bun publish --access public --auth-type=web    # prepack runs release:check + build
```

The npm account approves sign-in in the browser; there is no 6-digit
authenticator code. If npm does ask for one, add `--otp=` with it.

**A successful publish is not live yet.** npm runs an automated review on every
new version: the package's Versions tab shows it as **Validating**, and
`npm view` keeps returning the previous version until the review finishes
(minutes or longer). Don't publish again while it validates — the same version
is refused with `409 Cannot publish over previously staged version`. It goes
live on its own; confirm with:

```bash
npm view artifyde-mcp version     # the only real confirmation
```

The registry step (§2) validates against npm, so run it only once this shows
the new version.

The registry rejects the record unless the published npm version carries
`"mcpName": "com.artifyde/artifyde-mcp"` matching `server.json`'s `name` — both
live in this repo, keep them identical.

## 2. Official MCP Registry

Domain-verified namespace `com.artifyde` — the proof is a DNS TXT record on
`artifyde.com` (`v=MCPv1; k=ed25519; p=…`). The matching Ed25519 private key is
the publishing credential; it is **not** in this repo — keep it in your secret
store.

> **The key must actually be stored somewhere durable.** It was lost once (before
> `0.1.2`), which cost a full key rotation mid-release. If you rotate, put the new
> private key in the password manager *immediately* — it is the only copy, and
> nothing else in the repo or on the registry can reproduce it.

**If the key is lost, you are not locked out.** The DNS record is the root of
trust, not the key — you control the domain, so rotate:

1. Generate a fresh Ed25519 keypair.
2. Replace the `p=` value in the `artifyde.com` TXT record with the new public
   key. Leave exactly **one** MCPv1 record; two would be ambiguous.
3. `mcp-publisher login dns` with the new private key (below).
4. Store the private key, then delete any temp file holding it.

Rotation revokes the old key and affects nothing already published.

```bash
brew install mcp-publisher

# Read the key from the password manager — passing it literally writes the
# publishing credential into ~/.zsh_history in the clear.
mcp-publisher login dns --domain artifyde.com \
  --private-key "$(op read 'op://<vault>/artifyde-mcp/private-key')"

mcp-publisher validate
mcp-publisher publish     # reads ./server.json
# Verify:
curl "https://registry.modelcontextprotocol.io/v0/servers?search=artifyde"
```

Login writes a token to `~/.config/mcp-publisher/token.json` (not the repo), so
it survives a fresh clone and only the *first* publish on a machine needs the key.

The registry is **append-only**: `publish` adds a new version record and moves
the `isLatest` flag; it never edits an existing one. So there is no way to fix a
listing — even a typo in the description — without a version bump and a
republish.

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
