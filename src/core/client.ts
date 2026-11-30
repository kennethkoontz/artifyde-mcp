import type {
  ApiError,
  ArchiveResponse,
  CliAuthPollResponse,
  CliAuthStartResponse,
  CommentAnchor,
  CommentDTO,
  CreateVersionResponse,
  DeleteShelfResponse,
  DocDTO,
  DocOp,
  DocMentionClaim,
  DocMentionsResponse,
  MentionDocsResponse,
  DocOpsResponse,
  DocRevisionsResponse,
  ListPagesResponse,
  ListShelvesResponse,
  PageDTO,
  RenameResponse,
  ShareState,
  ShelfMembership,
  ShelfSummary,
  WhoamiResponse,
} from './types.js';

export interface ArtifydeClientOptions {
  /** Base URL of the Artifyde server, e.g. `https://artifyde.example.com`. */
  baseUrl: string;
  /** Shared API key, sent as the `X-Api-Key` header (owner/agent auth). */
  apiKey?: string;
  /** Per-user CLI token, sent as `Authorization: Bearer` (preferred if set). */
  token?: string;
  /** Override fetch (tests / non-global-fetch runtimes). Defaults to global. */
  fetch?: typeof fetch;
}

/** Thrown when the Artifyde API returns a non-2xx response. */
export class ArtifydeApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    /**
     * The parsed JSON error body, when there was one. Some refusals carry detail
     * beyond the code — e.g. a doc `guard_mismatch` includes the block as it now
     * stands.
     */
    readonly body?: Record<string, unknown>,
  ) {
    super(`Artifyde API error ${status}: ${code}`);
    this.name = 'ArtifydeApiError';
  }
}

/**
 * Minimal typed client for the Artifyde HTTP API. Zero dependencies — built on
 * the platform `fetch`, so it runs unchanged on Bun, Node 18+, and the edge.
 */
export class ArtifydeClient {
  private readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly token?: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: ArtifydeClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.apiKey = opts.apiKey;
    this.token = opts.token;
    this.fetchImpl = opts.fetch ?? globalThis.fetch;
  }

  /** Auth headers: a CLI bearer token takes precedence over the shared key. */
  private authHeaders(): Record<string, string> {
    if (this.token) return { Authorization: `Bearer ${this.token}` };
    if (this.apiKey) return { 'X-Api-Key': this.apiKey };
    return {};
  }

  /** Throw an ArtifydeApiError carrying the server's `error` code (or statusText). */
  private async fail(res: Response): Promise<never> {
    // A JSON body yields its `error` code (even when absent); only an
    // unparseable body falls back to the HTTP status text.
    const parsed = await res
      .clone()
      .json()
      .then((b) => ({ json: b as unknown }))
      .catch(() => null);
    if (!parsed) throw new ArtifydeApiError(res.status, res.statusText);
    const body =
      parsed.json && typeof parsed.json === 'object'
        ? (parsed.json as Record<string, unknown>)
        : undefined;
    throw new ArtifydeApiError(res.status, (parsed.json as ApiError).error, body);
  }

  /**
   * Issue a request and decode a JSON response, throwing a {@link ArtifydeApiError}
   * on any non-2xx status — the fetch → check → parse trio every JSON endpoint
   * shares. Auth headers are NOT added here: callers pass the headers they want
   * (most spread {@link authHeaders}; the pre-auth CLI endpoints send none).
   */
  private async request<T>(url: string | URL, init?: RequestInit): Promise<T> {
    const res = await this.fetchImpl(url, init);
    if (!res.ok) await this.fail(res);
    return (await res.json()) as T;
  }

  /**
   * Build a `/v1/pages/:id[/segment…]` URL, encoding every dynamic segment.
   * Centralizes the per-page path so the encoding can't drift between methods.
   */
  private pagePath(pageId: string, ...segments: string[]): string {
    const tail = segments.map(encodeURIComponent).join('/');
    return `${this.baseUrl}/v1/pages/${encodeURIComponent(pageId)}${
      tail ? `/${tail}` : ''
    }`;
  }

  /**
   * Build the `/v1/shelves[/:id]` URL, encoding the shelf id when present.
   * The collection endpoint (create/list) omits the id.
   */
  private shelfPath(shelfId?: string): string {
    return shelfId
      ? `${this.baseUrl}/v1/shelves/${encodeURIComponent(shelfId)}`
      : `${this.baseUrl}/v1/shelves`;
  }

  /**
   * Create a new page (or, with `pageId`, append a version to an existing one)
   * by uploading raw HTML. Returns the version's ids and URLs, plus `created`:
   * `true` when a new version was stored (HTTP 201), `false` when identical
   * bytes were already on the page and the content-addressed dedupe returned the
   * existing version unchanged (HTTP 200). Callers use this to avoid claiming a
   * version was created when the push was a no-op.
   *
   * `visibility` sets the initial scope of a NEW page — `'public'` makes the
   * returned link viewable by anyone. It is ignored when appending to an
   * existing page (whose visibility is changed via the share endpoints).
   */
  async createPage(
    html: string | Uint8Array,
    opts: { pageId?: string; visibility?: 'private' | 'public' } = {},
  ): Promise<CreateVersionResponse & { created: boolean }> {
    const url = new URL(`${this.baseUrl}/v1/pages`);
    if (opts.pageId) url.searchParams.set('page_id', opts.pageId);
    if (opts.visibility) url.searchParams.set('visibility', opts.visibility);

    const res = await this.fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        ...this.authHeaders(),
      },
      body: html,
    });

    if (!res.ok) await this.fail(res);
    const body = (await res.json()) as CreateVersionResponse;
    return { ...body, created: res.status === 201 };
  }

  /**
   * Fetch the byte-exact artifact for a version (`GET /raw/:versionId`). Returns
   * the raw bytes and content type, preserving the uploaded bytes so the result
   * can be hashed, diffed, or re-pushed unchanged. Requires read access to the
   * page (the server 404s otherwise, so a private page isn't leaked).
   */
  async fetchRaw(
    versionId: string,
  ): Promise<{ bytes: Uint8Array; contentType: string }> {
    const res = await this.fetchImpl(
      `${this.baseUrl}/raw/${encodeURIComponent(versionId)}`,
      { headers: this.authHeaders() },
    );
    if (!res.ok) await this.fail(res);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const contentType =
      res.headers.get('Content-Type') ?? 'text/html; charset=utf-8';
    return { bytes, contentType };
  }

  /** Fetch a page's metadata and ordered versions. No auth required. */
  async getPage(pageId: string): Promise<PageDTO> {
    return this.request<PageDTO>(this.pagePath(pageId), {
      headers: this.authHeaders(),
    });
  }

  /**
   * List pages (owner/admin only) with version + comment counts. By default
   * only live pages are returned; pass `archived: true` for archived-only, or
   * `all: true` for both. `query` narrows the listing to pages whose title or
   * description contains the term (case-insensitive), or whose id matches it
   * exactly.
   */
  async listPages(
    opts: { archived?: boolean; all?: boolean; query?: string } = {},
  ): Promise<ListPagesResponse> {
    const url = new URL(`${this.baseUrl}/v1/pages`);
    if (opts.archived) url.searchParams.set('status', 'archived');
    else if (opts.all) url.searchParams.set('include', 'archived');
    if (opts.query) url.searchParams.set('q', opts.query);

    return this.request<ListPagesResponse>(url, { headers: this.authHeaders() });
  }

  /**
   * Archive a page (owner/admin only): hide it from the gallery and make it
   * read-only. Reversible via {@link unarchivePage}. Idempotent.
   */
  async archivePage(pageId: string): Promise<ArchiveResponse> {
    return this.setArchived(pageId, true);
  }

  /** Unarchive a page (owner/admin only): restore it to live. Idempotent. */
  async unarchivePage(pageId: string): Promise<ArchiveResponse> {
    return this.setArchived(pageId, false);
  }

  private async setArchived(
    pageId: string,
    archived: boolean,
  ): Promise<ArchiveResponse> {
    const action = archived ? 'archive' : 'unarchive';
    return this.request<ArchiveResponse>(this.pagePath(pageId, action), {
      method: 'POST',
      headers: this.authHeaders(),
    });
  }

  /**
   * Rename a page (owner/admin only): override the title derived from the
   * artifact at publish time with a human-chosen one. The server trims,
   * collapses whitespace, and caps the title at 200 chars; an empty result is
   * rejected. Returns the stored title.
   */
  async renamePage(pageId: string, title: string): Promise<RenameResponse> {
    return this.request<RenameResponse>(this.pagePath(pageId, 'title'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...this.authHeaders() },
      body: JSON.stringify({ title }),
    });
  }

  /**
   * Read a page's sharing state — its visibility and invited-email list
   * (owner/admin only). Used by `artifyde share <page-id>` and the viewer's Share
   * panel to show who currently has access.
   */
  async getShare(pageId: string): Promise<ShareState> {
    return this.request<ShareState>(this.pagePath(pageId, 'share'), {
      headers: this.authHeaders(),
    });
  }

  /**
   * Set a page's visibility — `'public'` (anyone with the link) or `'private'`
   * (owner + invited emails only). Owner/admin only. Returns the updated state.
   */
  async setVisibility(
    pageId: string,
    visibility: 'private' | 'public',
  ): Promise<ShareState> {
    return this.request<ShareState>(this.pagePath(pageId, 'visibility'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...this.authHeaders() },
      body: JSON.stringify({ visibility }),
    });
  }

  /**
   * Invite an email to a private page (owner/admin only). Idempotent — re-adding
   * an existing email is a no-op. Returns the updated state.
   */
  async addGrant(pageId: string, email: string): Promise<ShareState> {
    return this.request<ShareState>(this.pagePath(pageId, 'grants'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...this.authHeaders() },
      body: JSON.stringify({ email }),
    });
  }

  /**
   * Revoke an invited email from a page (owner/admin only). Idempotent —
   * removing an email that isn't invited is a no-op. Returns the updated state.
   */
  async removeGrant(pageId: string, email: string): Promise<ShareState> {
    return this.request<ShareState>(this.pagePath(pageId, 'grants', email), {
      method: 'DELETE',
      headers: this.authHeaders(),
    });
  }

  /**
   * List your shelves (owner only), newest first, each with a count of your live
   * (non-archived) pages on it. Shelves are private organization, so this
   * requires a login.
   */
  async listShelves(): Promise<ListShelvesResponse> {
    return this.request<ListShelvesResponse>(this.shelfPath(), {
      headers: this.authHeaders(),
    });
  }

  /**
   * Create a shelf (owner only). The server trims, collapses whitespace, and
   * caps the name at 60 chars; an empty result is rejected (`invalid_name`), and
   * a name you already have is a 409 (`shelf_exists`), not a duplicate. Returns
   * the new shelf's id + stored name.
   */
  async createShelf(name: string): Promise<ShelfSummary> {
    return this.request<ShelfSummary>(this.shelfPath(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...this.authHeaders() },
      body: JSON.stringify({ name }),
    });
  }

  /**
   * Rename a shelf (owner only). Same normalize + 409-on-collision rules as
   * {@link createShelf}. Returns the shelf's id + stored name.
   */
  async renameShelf(shelfId: string, name: string): Promise<ShelfSummary> {
    return this.request<ShelfSummary>(this.shelfPath(shelfId), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...this.authHeaders() },
      body: JSON.stringify({ name }),
    });
  }

  /**
   * Delete a shelf (owner only). Drops its memberships; the pages themselves are
   * untouched. Returns the deleted shelf's id.
   */
  async deleteShelf(shelfId: string): Promise<DeleteShelfResponse> {
    return this.request<DeleteShelfResponse>(this.shelfPath(shelfId), {
      method: 'DELETE',
      headers: this.authHeaders(),
    });
  }

  /**
   * Put a page on a shelf — you must own both. Idempotent: re-adding a page
   * already on the shelf is a no-op. Returns the (page, shelf) pair.
   */
  async addPageToShelf(
    pageId: string,
    shelfId: string,
  ): Promise<ShelfMembership> {
    return this.request<ShelfMembership>(this.pagePath(pageId, 'shelves'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...this.authHeaders() },
      body: JSON.stringify({ shelf_id: shelfId }),
    });
  }

  /**
   * Take a page off a shelf — you must own both. Idempotent: removing a page
   * that isn't on the shelf still succeeds. Returns the (page, shelf) pair.
   */
  async removePageFromShelf(
    pageId: string,
    shelfId: string,
  ): Promise<ShelfMembership> {
    return this.request<ShelfMembership>(
      this.pagePath(pageId, 'shelves', shelfId),
      {
        method: 'DELETE',
        headers: this.authHeaders(),
      },
    );
  }

  /**
   * Create a comment on a page version. Pass an `anchor` to mark up a specific
   * passage of the document (anchored/Tier-2), or omit it for a page-level note.
   * A `parentId` threads the comment as a reply.
   */
  async createComment(
    pageId: string,
    opts: {
      versionId: string;
      body: string;
      anchor?: CommentAnchor;
      parentId?: string;
    },
  ): Promise<CommentDTO> {
    return this.request<CommentDTO>(this.pagePath(pageId, 'comments'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...this.authHeaders() },
      body: JSON.stringify({
        version_id: opts.versionId,
        body: opts.body,
        anchor: opts.anchor,
        parent_id: opts.parentId,
      }),
    });
  }

  /**
   * List a page's comment threads (`GET /v1/pages/:id/comments`). Returns the
   * threaded `CommentDTO[]` — each top-level comment carries its `replies`.
   * Pass `versionId` to scope to a single version. No login required for public
   * pages; a stored token is sent when present so private pages you can read
   * resolve too (the server 404s when you lack access, not leaking existence).
   */
  async listComments(
    pageId: string,
    opts: { versionId?: string } = {},
  ): Promise<CommentDTO[]> {
    const url = new URL(this.pagePath(pageId, 'comments'));
    if (opts.versionId) url.searchParams.set('version_id', opts.versionId);
    return this.request<CommentDTO[]>(url, { headers: this.authHeaders() });
  }

  /** Resolve a comment thread (`POST /v1/comments/:id/resolve`). */
  async resolveComment(commentId: string): Promise<CommentDTO> {
    return this.request<CommentDTO>(
      `${this.baseUrl}/v1/comments/${encodeURIComponent(commentId)}/resolve`,
      { method: 'POST', headers: this.authHeaders() },
    );
  }

  /**
   * Open a page's live change stream (`GET /v1/pages/:id/comments/stream`,
   * server-sent events). One `comment` event arrives per comment or doc change;
   * it says only THAT something changed — re-read to find out what. Returns the
   * raw response so the caller owns the body and its lifetime; abort `signal`
   * to hang up.
   */
  async openCommentStream(pageId: string, signal?: AbortSignal): Promise<Response> {
    const res = await this.fetchImpl(this.pagePath(pageId, 'comments', 'stream'), {
      headers: { Accept: 'text/event-stream', ...this.authHeaders() },
      signal,
    });
    if (!res.ok) await this.fail(res);
    return res;
  }

  /**
   * The "@agent" calls waiting on a doc (`GET /v1/docs/:id/mentions`), oldest
   * first — each with its thread and the block it is about, hash included, so
   * it can be acted on without another read. Owner only.
   */
  async listDocMentions(docId: string): Promise<DocMentionsResponse> {
    return this.request<DocMentionsResponse>(this.docPath(docId, 'mentions'), {
      headers: this.authHeaders(),
    });
  }

  /**
   * Take a mention (`POST /v1/docs/:id/mentions/:comment/claim`): it reads
   * "working" on the doc and no other agent is handed it. Throws
   * `mention_taken` (409) when another agent has it or it is already answered.
   * A claim that is not followed by a reply lapses after a few minutes.
   */
  async claimDocMention(docId: string, mentionId: string): Promise<DocMentionClaim> {
    return this.request<DocMentionClaim>(this.docPath(docId, 'mentions', mentionId, 'claim'), {
      method: 'POST',
      headers: this.authHeaders(),
    });
  }

  /**
   * Every doc of yours with "@agent" calls waiting (`GET /v1/mentions`),
   * longest-waiting first. Read a doc's own calls with {@link listDocMentions}.
   */
  async listMentionDocs(): Promise<MentionDocsResponse> {
    return this.request<MentionDocsResponse>(`${this.baseUrl}/v1/mentions`, {
      headers: this.authHeaders(),
    });
  }

  /**
   * Open the account-wide stream (`GET /v1/mentions/stream`, server-sent
   * events): one `mention` event, `{ doc_id }`, per comment written on a doc
   * you own. Returns the raw response; abort `signal` to hang up.
   */
  async openMentionStream(signal?: AbortSignal): Promise<Response> {
    const res = await this.fetchImpl(`${this.baseUrl}/v1/mentions/stream`, {
      headers: { Accept: 'text/event-stream', ...this.authHeaders() },
      signal,
    });
    if (!res.ok) await this.fail(res);
    return res;
  }

  /** Build a `/v1/docs[/:id[/segment]]` URL, encoding every dynamic segment. */
  private docPath(docId?: string, ...segments: string[]): string {
    const parts = [docId, ...segments].filter((p): p is string => Boolean(p));
    return [`${this.baseUrl}/v1/docs`, ...parts.map(encodeURIComponent)].join('/');
  }

  /**
   * Create a doc from Markdown (`POST /v1/docs`). The Markdown is split into
   * top-level blocks, each given a stable id. The title defaults to the first
   * `# heading`. A line `<?pending some intent?>` becomes a placeholder block to
   * fill in later with {@link applyDocOps}.
   */
  async createDoc(
    markdown: string,
    opts: { title?: string; visibility?: 'private' | 'public' } = {},
  ): Promise<DocDTO> {
    return this.request<DocDTO>(this.docPath(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...this.authHeaders() },
      body: JSON.stringify({ markdown, title: opts.title, visibility: opts.visibility }),
    });
  }

  /**
   * Read a doc (`GET /v1/docs/:id`). `sinceRev` returns only the blocks written
   * after that revision (plus the full `order`) — the cheap way to catch up on
   * what a person changed between your turns. `atRev` reads the doc as it stood
   * at an earlier revision.
   */
  async getDoc(
    docId: string,
    opts: { sinceRev?: number; atRev?: number } = {},
  ): Promise<DocDTO> {
    const url = new URL(this.docPath(docId));
    if (opts.sinceRev !== undefined) url.searchParams.set('since_rev', String(opts.sinceRev));
    if (opts.atRev !== undefined) url.searchParams.set('at_rev', String(opts.atRev));
    return this.request<DocDTO>(url, { headers: this.authHeaders() });
  }

  /** The whole doc as Markdown (`GET /v1/docs/:id/markdown`). */
  async getDocMarkdown(docId: string): Promise<string> {
    const res = await this.fetchImpl(this.docPath(docId, 'markdown'), {
      headers: this.authHeaders(),
    });
    if (!res.ok) await this.fail(res);
    return res.text();
  }

  /**
   * Apply a batch of block edits atomically (`POST /v1/docs/:id/ops`). All ops
   * land or none do. A guarded op whose block changed since it was read throws
   * {@link ArtifydeApiError} 409 `guard_mismatch`, with `body.block` holding the
   * block as it now stands; `ifRev` guards the whole doc the same way.
   */
  async applyDocOps(
    docId: string,
    ops: DocOp[],
    opts: { ifRev?: number } = {},
  ): Promise<DocOpsResponse> {
    return this.request<DocOpsResponse>(this.docPath(docId, 'ops'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...this.authHeaders() },
      body: JSON.stringify({ ops, if_rev: opts.ifRev }),
    });
  }

  /** A doc's revision history, newest first (`GET /v1/docs/:id/revisions`). */
  async listDocRevisions(docId: string): Promise<DocRevisionsResponse> {
    return this.request<DocRevisionsResponse>(this.docPath(docId, 'revisions'), {
      headers: this.authHeaders(),
    });
  }

  /** Begin a CLI device-authorization flow. No auth required. */
  async startCliAuth(): Promise<CliAuthStartResponse> {
    return this.request<CliAuthStartResponse>(
      `${this.baseUrl}/v1/cli/auth/start`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      },
    );
  }

  /** Poll a pending device-authorization request for approval. */
  async pollCliAuth(deviceCode: string): Promise<CliAuthPollResponse> {
    return this.request<CliAuthPollResponse>(
      `${this.baseUrl}/v1/cli/auth/poll`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ device_code: deviceCode }),
      },
    );
  }

  /** Identity behind the current bearer token. */
  async whoami(): Promise<WhoamiResponse> {
    return this.request<WhoamiResponse>(`${this.baseUrl}/v1/cli/whoami`, {
      headers: this.authHeaders(),
    });
  }

  /** Revoke the current bearer token server-side. */
  async logout(): Promise<void> {
    const res = await this.fetchImpl(`${this.baseUrl}/v1/cli/auth/logout`, {
      method: 'POST',
      headers: this.authHeaders(),
    });
    if (!res.ok) await this.fail(res);
  }
}
