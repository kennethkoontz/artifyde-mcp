/**
 * Wire types shared between the Artifyde server and its clients (CLI, future
 * tools). These are an intentional client-facing subset of the server's HTTP
 * contract (apps/server/src/types.ts) — they carry only the fields a consumer
 * needs, so they omit server-internal columns like blob_key/content_hash/bytes.
 */

/** Response from `POST /v1/pages` — a newly created page version. */
export interface CreateVersionResponse {
  /** Version id (used in the raw URL: `/raw/:id`). */
  id: string;
  /** Monotonic version number within the page (1-based). */
  version_number: number;
  /** Human-facing view URL: `/p/:pageId`. */
  view_url: string;
  /** Raw, sandboxed HTML URL: `/raw/:versionId`. */
  raw_url: string;
}

/** Error envelope returned by the API on a non-2xx response. */
export interface ApiError {
  error: string;
}

/** Response from `POST /v1/cli/auth/start` — opens a device-authorization flow. */
export interface CliAuthStartResponse {
  /** Secret code the CLI holds and polls with. */
  device_code: string;
  /** Human-typeable code shown in the browser (`XXXX-XXXX`). */
  user_code: string;
  /** Page the user visits to approve. */
  verification_uri: string;
  /** Same page with the code prefilled (what the CLI opens). */
  verification_uri_complete: string;
  /** Suggested seconds between polls. */
  interval: number;
  /** Seconds until the request expires. */
  expires_in: number;
}

/** Response from `POST /v1/cli/auth/poll`. */
export type CliAuthPollResponse =
  | { status: 'pending' }
  | { status: 'expired' }
  | { status: 'complete'; token: string; email: string | null };

/** Response from `GET /v1/cli/whoami`. */
export interface WhoamiResponse {
  email: string | null;
}

/**
 * A markup anchor pinning a comment to a spot in the rendered document. Two
 * shapes share this interface, distinguished by `type`:
 *  - `text-quote` — a passage of text; `exact` is required for the viewer to
 *    re-find and highlight it, the rest aid disambiguation.
 *  - `element` — a whole DOM element (image, button, region…) that has no
 *    selectable text; re-located by id, then DOM path, then a scored search.
 */
export interface CommentAnchor {
  type: string;
  /** text-quote: the selected text (what gets highlighted). */
  exact?: string;
  /** text-quote: up to ~32 chars of context before/after, to disambiguate repeats. */
  prefix?: string;
  suffix?: string;
  /** text-quote: character offsets into the document's flat text (fast-path locator). */
  start?: number;
  end?: number;
  /** element: child-index path from <body> down to the element. */
  path?: number[];
  /** element: upper-case tagName, plus identifying signals for re-anchoring. */
  tag?: string;
  id?: string;
  classes?: string[];
  attrs?: Record<string, string>;
  /** element: trimmed textContent snippet (re-anchoring + chip label). */
  text?: string;
  /** element: human-readable label shown in the composer chip. */
  label?: string;
  [key: string]: unknown;
}

/** A comment as returned by the comments API (enriched with author + replies). */
export interface CommentDTO {
  id: string;
  page_id: string | null;
  version_id: string | null;
  anchor: CommentAnchor | null;
  author_id: string | null;
  body: string;
  /** `body` rendered as a comment's Markdown subset; safe to insert as HTML. Absent from servers before it shipped. */
  body_html?: string;
  parent_id: string | null;
  resolved: boolean;
  created_at: string;
  author_email: string | null;
  /**
   * A guest commenter's typed display name. Set only when `author_id` is null;
   * an identity-backed comment carries `author_email` instead. Render with the
   * authenticated fact first — `author_email || author_name || 'Anonymous'` — so
   * a client-supplied name can never shadow a real identity.
   */
  author_name: string | null;
  /**
   * The agent that wrote this comment, when it came in on a token instead of a
   * browser session (an API token's name, else "Agent"). `author_email` still
   * names the account it acted for. Null = a person wrote it.
   */
  agent_name: string | null;
  /**
   * An "@agent" call from a doc's owner: waiting, claimed by an agent that is
   * working on it, or dealt with. Null = not one.
   */
  mention: 'pending' | 'working' | 'answered' | null;
  /** Present when the endpoint returns a threaded tree. */
  replies?: CommentDTO[];
}

/** A version row as returned inside `PageDTO.versions`. */
export interface VersionDTO {
  id: string;
  page_id: string | null;
  version_number: number;
  content_type: string | null;
  created_by: string | null;
  created_at: string;
  author_email: string | null;
  view_url: string;
  raw_url: string;
}

/** Response from `GET /v1/pages/:id` — page meta + ordered versions. */
export interface PageDTO {
  id: string;
  /** 'artifact' (HTML versions, viewed at /p/:id) or 'doc' (blocks, at /d/:id).
   * Absent from servers that predate docs — treat a missing value as 'artifact'. */
  kind?: PageKind;
  owner_id: string | null;
  /** Human title (gallery display name), derived from the artifact's <title>. */
  title: string | null;
  /** Short summary for link-preview cards, derived from the artifact's
   * <meta name="description"> (falling back to og:description); null when absent. */
  description: string | null;
  current_version_id: string | null;
  created_at: string;
  /** When the page was archived (read-only); null = live. */
  archived_at: string | null;
  /** 'private' (owner + invited emails only) or 'public' (anyone with the link). */
  visibility: 'private' | 'public';
  view_url: string;
  versions: VersionDTO[];
}

/** Response from `POST /v1/pages/:id/archive` and `/unarchive`. */
export interface ArchiveResponse {
  id: string;
  archived: boolean;
}

/** Response from `PUT /v1/pages/:id/title` — the page's new display title. */
export interface RenameResponse {
  id: string;
  /** The stored title after trimming, whitespace-collapse, and 200-char cap. */
  title: string;
}

/** What an invited person may do on a doc: view it, also comment, or also edit it. */
export type GrantRole = 'viewer' | 'commenter' | 'editor';

/** One invited person on a private page (an entry in `page_grants`). */
export interface GrantDTO {
  /** Lowercased email the page is shared with; matched against the viewer's identity. */
  email: string;
  /**
   * Always 'commenter' on an artifact: roles apply to docs. Absent from servers
   * that predate roles (= 'commenter').
   */
  role?: GrantRole;
  created_at: string;
}

/**
 * A page's full sharing state, as returned by the share endpoints
 * (`GET /v1/pages/:id/share` and every share mutation). `visibility` is the
 * public/private dial; `grants` is the invited-email list (who can see a private
 * page besides the owner). The two compose: a public page can still carry grants.
 */
export interface ShareState {
  visibility: 'private' | 'public';
  grants: GrantDTO[];
  /**
   * When true, only a signed-in identity may comment on the page. Defaults to
   * false: a reader with the link comments by typing a name. Set via
   * `PUT /v1/pages/:id/comment-policy`.
   */
  require_email_to_comment: boolean;
}

/** One page as summarized by `GET /v1/pages` (the owner/admin listing). */
export interface PageListItem {
  id: string;
  /** 'artifact' or 'doc'; absent from servers that predate docs (= 'artifact'). */
  kind?: PageKind;
  title: string | null;
  created_at: string;
  /** When the page was archived (read-only); null = live. */
  archived_at: string | null;
  version_count: number;
  latest_version: number | null;
  comment_count: number;
  view_url: string;
}

/** Response from `GET /v1/pages` — owner/admin listing of pages. */
export interface ListPagesResponse {
  pages: PageListItem[];
}

/**
 * A shelf enriched with its live-page count, as returned by `GET /v1/shelves`.
 * A shelf is a flat, owner-scoped label for arranging your gallery; a page can
 * sit on many shelves at once. Purely private organization — a shelf carries no
 * sharing or visibility of its own.
 */
export interface ShelfDTO {
  id: string;
  name: string;
  created_at: string;
  /** How many of your live (non-archived) pages sit on this shelf. */
  page_count: number;
}

/** Response from `GET /v1/shelves` — the caller's shelves, newest first. */
export interface ListShelvesResponse {
  shelves: ShelfDTO[];
}

/**
 * Response from `POST /v1/shelves` (create) and `PUT /v1/shelves/:id` (rename) —
 * the shelf's id and its stored name after trim/whitespace-collapse/60-char cap.
 */
export interface ShelfSummary {
  id: string;
  name: string;
}

/** Response from `DELETE /v1/shelves/:id`. */
export interface DeleteShelfResponse {
  deleted: boolean;
  id: string;
}

/**
 * Response from the membership routes (`POST /v1/pages/:id/shelves` and
 * `DELETE /v1/pages/:id/shelves/:shelfId`) — the (page, shelf) pair touched.
 */
export interface ShelfMembership {
  page_id: string;
  shelf_id: string;
}

/** What a page holds: an HTML artifact (immutable versions) or a doc (blocks). */
export type PageKind = 'artifact' | 'doc';

/**
 * How a doc block is interpreted. A 'pending' block is a placeholder for a
 * section that is planned but not yet written; its `markdown` is a plain-text
 * intent. In Markdown source it is spelled `<?pending the intent?>`.
 * An 'artifact' block shows an HTML artifact in the doc; its `markdown` is
 * that artifact's page id, spelled `<?artifact pg_…?>` in Markdown source.
 */
export type DocBlockKind = 'markdown' | 'pending' | 'artifact';

/** One block of a doc: a top-level Markdown element with a stable id. */
export interface DocBlockDTO {
  id: string;
  kind: DocBlockKind;
  markdown: string;
  /** 8-hex content hash. Echo it back as `if_hash` to guard a write. */
  h: string;
  /** The doc revision that last wrote this block. */
  rev: number;
}

/** A doc, as returned by `POST /v1/docs` and `GET /v1/docs/:id`. */
export interface DocDTO {
  id: string;
  kind: 'doc';
  title: string | null;
  /** Monotonic revision; bumps once per applied batch of edits. */
  rev: number;
  visibility: 'private' | 'public';
  archived_at: string | null;
  created_at: string;
  view_url: string;
  /** The doc's comment-thread scope: pass as `versionId` to the comments API. */
  version_id: string | null;
  /** Every live block id, in document order. */
  order: string[];
  /** All blocks — or, on a `sinceRev` read, only those written after it. */
  blocks: DocBlockDTO[];
}

/** Where an inserted or moved block lands. Give at most one; none = the end. */
export interface DocPlacement {
  after?: string;
  before?: string;
  at?: 'start' | 'end';
}

/**
 * One edit in a `POST /v1/docs/:id/ops` batch. `if_hash` guards a write against
 * a block that changed since it was read: a mismatch refuses the whole batch
 * (409 `guard_mismatch`, with the block as it now stands).
 */
export type DocOp =
  | { op: 'replace'; block: string; markdown: string; if_hash?: string }
  | ({ op: 'insert'; markdown: string } & DocPlacement)
  | { op: 'delete'; block: string; if_hash?: string }
  | ({ op: 'move'; block: string } & DocPlacement)
  | { op: 'check'; block: string; index: number; checked: boolean; if_hash?: string };

/** Response from `POST /v1/docs/:id/ops`. */
export interface DocOpsResponse {
  id: string;
  rev: number;
  /** False when the batch changed nothing (no revision was minted). */
  changed: boolean;
  order: string[];
  /** The blocks this batch wrote (created or rewritten). */
  blocks: DocBlockDTO[];
  /** Ids of blocks this batch created, in creation order. */
  created: string[];
}

/** One "@agent" call waiting on a doc (`GET /v1/docs/:id/mentions`). */
export interface DocMentionDTO {
  /** The comment that made the call. */
  id: string;
  /** Its thread's top comment — reply with this as `parent_id`. */
  thread_id: string;
  body: string;
  created_at: string;
  /** The first block the thread is about, as it stands now; null = whole doc, or the block is gone. */
  block: DocBlockDTO | null;
  /** Every block it is about that still exists — more than one when the owner selected across blocks. */
  blocks: DocBlockDTO[];
  /** The text the owner had selected, when the comment is about part of the block(s); else null. */
  selected: string | null;
  /** The whole thread, replies included, for context. */
  thread: CommentDTO;
}

/** Response from `GET /v1/docs/:id/mentions` — pending calls, oldest first. */
export interface DocMentionsResponse {
  doc_id: string;
  title: string | null;
  rev: number;
  /** Pass as `version_id` when replying through the comments API. */
  version_id: string | null;
  view_url: string;
  mentions: DocMentionDTO[];
}

/** Response from `POST /v1/docs/:id/mentions/:comment/claim`. */
export interface DocMentionClaim {
  id: string;
  thread_id: string;
  mention: 'working';
}

/** One doc with calls waiting (`GET /v1/mentions`). */
export interface MentionDocDTO {
  doc_id: string;
  title: string | null;
  view_url: string;
  /** How many calls are waiting on it. */
  waiting: number;
  /** When the longest-waiting one was written. */
  oldest_at: string;
}

/** Response from `GET /v1/mentions` — your docs with calls waiting, longest-waiting first. */
export interface MentionDocsResponse {
  docs: MentionDocDTO[];
}

/** Response from `GET /v1/docs/:id/revisions`. */
export interface DocRevisionsResponse {
  id: string;
  rev: number;
  revisions: Array<{ rev: number; created_at: string; author_email: string | null }>;
}
