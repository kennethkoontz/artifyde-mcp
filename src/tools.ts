import { z, type ZodRawShape } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { ArtifydeClient } from './core/index.js';
import { jsonResult, runTool, textResult } from './format.js';

/** Arguments a handler receives, inferred from its zod raw shape. */
type InferShape<S extends ZodRawShape> = { [K in keyof S]: z.infer<S[K]> };

/**
 * A tool as stored in the {@link tools} array — the handler's arg type is erased
 * so specs with different input shapes share one element type. Per-tool argument
 * typing is enforced at the {@link defineTool} call site instead.
 */
export interface ToolSpec {
  name: string;
  title: string;
  description: string;
  inputSchema: ZodRawShape;
  annotations?: ToolAnnotations;
  handler: (
    client: ArtifydeClient,
    args: Record<string, unknown>,
  ) => Promise<CallToolResult>;
}

/** A tool definition whose handler is type-checked against its own input shape. */
interface TypedTool<S extends ZodRawShape> {
  name: string;
  title: string;
  description: string;
  inputSchema: S;
  annotations?: ToolAnnotations;
  handler: (client: ArtifydeClient, args: InferShape<S>) => Promise<CallToolResult>;
}

/**
 * Type-check a tool's handler against its input shape, then erase the arg type
 * so it can live in the heterogeneous {@link tools} array.
 */
function defineTool<S extends ZodRawShape>(spec: TypedTool<S>): ToolSpec {
  return spec as unknown as ToolSpec;
}

/**
 * Annotation presets. Every tool carries an explicit readOnlyHint or
 * destructiveHint (a Claude connectors-directory review requirement); the
 * mutating presets distinguish additive writes, reversible/idempotent toggles,
 * and overwrites that lose the previous value.
 */
const READ_ONLY: ToolAnnotations = { readOnlyHint: true };
const ADDITIVE: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
};
const REVERSIBLE: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
};
const OVERWRITES: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
};

const pageId = z.string().describe('The page id (e.g. the id in a /p/<id> view URL).');
const versionId = z
  .string()
  .describe('A version id (the id in a /raw/<id> URL; a page can have many).');
const email = z.string().describe('An email address.');
const shelfId = z.string().describe('A shelf id.');
const docId = z.string().describe('The doc id (the id in a /d/<id> URL).');
const blockId = z.string().describe('A block id (blk_…), from get_doc.');
const ifHash = z
  .string()
  .optional()
  .describe("The block's hash (h) as you last read it; the edit is refused if the block changed since.");
const placement = {
  after: z.string().optional().describe('Place it after this block id.'),
  before: z.string().optional().describe('Place it before this block id.'),
  at: z.enum(['start', 'end']).optional().describe('Place it at the start or end of the doc.'),
};
const blockMarkdown = z
  .string()
  .describe('Markdown for the block. Several top-level elements become several blocks.');

const docOp = z.discriminatedUnion('op', [
  z.object({ op: z.literal('replace'), block: blockId, markdown: blockMarkdown, if_hash: ifHash }),
  z.object({ op: z.literal('insert'), markdown: blockMarkdown, ...placement }),
  z.object({ op: z.literal('delete'), block: blockId, if_hash: ifHash }),
  z.object({ op: z.literal('move'), block: blockId, ...placement }),
  z.object({
    op: z.literal('check'),
    block: blockId,
    index: z.number().int().min(0).describe('Which task-list item in the block, from 0.'),
    checked: z.boolean(),
    if_hash: ifHash,
  }),
]);

/**
 * The full tool surface, mapping each `ArtifydeClient` method to an MCP tool.
 * Kept as data so registration and testing iterate the same source of truth.
 */
export const tools: readonly ToolSpec[] = [
  defineTool({
    name: 'push_artifact',
    title: 'Publish an artifact',
    annotations: ADDITIVE,
    description:
      'Publish self-contained HTML to Artifyde and get a stable, shareable view URL. ' +
      'Omit page_id to create a new page; pass an existing page_id to add a new version ' +
      '(re-pushing identical bytes is a no-op that returns the existing version). ' +
      'visibility applies only when creating a new page.',
    inputSchema: {
      html: z.string().describe('The full HTML document to publish.'),
      page_id: pageId.optional().describe('Add a version to this existing page instead of creating one.'),
      visibility: z
        .enum(['public', 'private'])
        .optional()
        .describe(
          "Initial visibility for a NEW page — 'public' (anyone with the link) or " +
            "'private' (owner + invited emails only). Omit to accept the account's " +
            'default; set this only if the user asked for a specific scope. An ' +
            "explicit 'private' may be rejected depending on the account's plan.",
        ),
    },
    handler: (client, { html, page_id, visibility }) =>
      runTool(async () =>
        jsonResult(await client.createPage(html, { pageId: page_id, visibility })),
      ),
  }),
  defineTool({
    name: 'pull_artifact',
    title: 'Download an artifact',
    description:
      "Fetch the byte-exact HTML of a version. Returns the raw document text so it can be " +
      'inspected, diffed, or re-published.',
    annotations: READ_ONLY,
    inputSchema: { version_id: versionId },
    handler: (client, { version_id }) =>
      runTool(async () => {
        const { bytes } = await client.fetchRaw(version_id);
        return textResult(new TextDecoder().decode(bytes));
      }),
  }),
  defineTool({
    name: 'get_page',
    title: 'Get page metadata',
    description:
      "Get a page's metadata and its ordered version history (title, visibility, " +
      'current version, and each version id + URLs).',
    annotations: READ_ONLY,
    inputSchema: { page_id: pageId },
    handler: (client, { page_id }) =>
      runTool(async () => jsonResult(await client.getPage(page_id))),
  }),
  defineTool({
    name: 'list_pages',
    title: 'List your pages',
    description:
      'List the pages owned by the authenticated identity, with version and comment counts. ' +
      'Live pages only by default; use archived or all, and query to filter by title/description/id.',
    annotations: READ_ONLY,
    inputSchema: {
      archived: z.boolean().optional().describe('Only archived pages.'),
      all: z.boolean().optional().describe('Include archived pages as well as live ones.'),
      query: z.string().optional().describe('Filter by title/description substring or exact id.'),
    },
    handler: (client, { archived, all, query }) =>
      runTool(async () => jsonResult(await client.listPages({ archived, all, query }))),
  }),
  defineTool({
    name: 'rename_page',
    title: 'Rename a page',
    annotations: OVERWRITES,
    description: "Set a page's display title (trimmed and capped at 200 chars).",
    inputSchema: { page_id: pageId, title: z.string().describe('The new display title.') },
    handler: (client, { page_id, title }) =>
      runTool(async () => jsonResult(await client.renamePage(page_id, title))),
  }),
  defineTool({
    name: 'archive_page',
    title: 'Archive a page',
    annotations: REVERSIBLE,
    description: 'Archive a page: make it read-only and hide it from the gallery. Reversible.',
    inputSchema: { page_id: pageId },
    handler: (client, { page_id }) =>
      runTool(async () => jsonResult(await client.archivePage(page_id))),
  }),
  defineTool({
    name: 'unarchive_page',
    title: 'Unarchive a page',
    annotations: REVERSIBLE,
    description: 'Restore an archived page to live.',
    inputSchema: { page_id: pageId },
    handler: (client, { page_id }) =>
      runTool(async () => jsonResult(await client.unarchivePage(page_id))),
  }),
  defineTool({
    name: 'get_share',
    title: 'Get sharing state',
    description: "Read a page's visibility and its invited-email list.",
    annotations: READ_ONLY,
    inputSchema: { page_id: pageId },
    handler: (client, { page_id }) =>
      runTool(async () => jsonResult(await client.getShare(page_id))),
  }),
  defineTool({
    name: 'set_visibility',
    title: 'Set page visibility',
    annotations: REVERSIBLE,
    description:
      "Set a page's visibility: 'public' (anyone with the link) or 'private' (owner + invited emails).",
    inputSchema: {
      page_id: pageId,
      visibility: z.enum(['public', 'private']).describe('The new visibility.'),
    },
    handler: (client, { page_id, visibility }) =>
      runTool(async () => jsonResult(await client.setVisibility(page_id, visibility))),
  }),
  defineTool({
    name: 'share_page',
    title: 'Invite an email',
    annotations: REVERSIBLE,
    description:
      'Invite an email to a private page. Idempotent. Returns the updated sharing state. ' +
      'On a doc the invite can carry a role (docs only: an artifact refuses viewer or editor ' +
      'with roles_docs_only); inviting an already-invited email with a role changes their role.',
    inputSchema: {
      page_id: pageId,
      email,
      role: z
        .enum(['viewer', 'commenter', 'editor'])
        .optional()
        .describe(
          "Docs only. What the person may do on the doc: 'viewer' reads, 'commenter' also " +
            "comments, 'editor' also edits. Omit for a commenter on a new invite, or to leave " +
            'an existing invite as it is.',
        ),
    },
    handler: (client, { page_id, email, role }) =>
      runTool(async () => jsonResult(await client.addGrant(page_id, email, role))),
  }),
  defineTool({
    name: 'unshare_page',
    title: 'Revoke an email',
    annotations: REVERSIBLE,
    description: 'Revoke an invited email from a page. Idempotent. Returns the updated sharing state.',
    inputSchema: { page_id: pageId, email },
    handler: (client, { page_id, email }) =>
      runTool(async () => jsonResult(await client.removeGrant(page_id, email))),
  }),
  defineTool({
    name: 'list_comments',
    title: 'Read comments',
    description:
      "Read a page's comment threads (each top-level comment carries its replies). " +
      'Optionally scope to a single version.',
    annotations: READ_ONLY,
    inputSchema: {
      page_id: pageId,
      version_id: versionId.optional().describe('Only comments on this version.'),
    },
    handler: (client, { page_id, version_id }) =>
      runTool(async () => jsonResult(await client.listComments(page_id, { versionId: version_id }))),
  }),
  defineTool({
    name: 'create_comment',
    title: 'Post a comment',
    annotations: ADDITIVE,
    description:
      'Post a page-level comment on a version. Pass parent_id to reply to an existing comment. ' +
      'Comments render a slim Markdown subset: bold, italic, `code`, code blocks, links and lists. ' +
      'On a doc, a comment with headings, tables, quotes, rules, images or HTML is refused ' +
      '(unsupported_markdown) — rewrite it without them. Keep comments short.',
    inputSchema: {
      page_id: pageId,
      version_id: versionId,
      body: z.string().describe('The comment text (bold, italic, `code`, code blocks, links and lists render).'),
      parent_id: z.string().optional().describe('Reply to this comment id.'),
    },
    handler: (client, { page_id, version_id, body, parent_id }) =>
      runTool(async () =>
        jsonResult(
          await client.createComment(page_id, {
            versionId: version_id,
            body,
            parentId: parent_id,
          }),
        ),
      ),
  }),
  defineTool({
    name: 'create_doc',
    title: 'Create a doc',
    annotations: ADDITIVE,
    description:
      'Create a doc: a living Markdown document at a /d/<id> URL that you and its owner both ' +
      'edit in place, block by block. Use it for writing people will read and revise — a PRD, ' +
      'a proposal, notes; use push_artifact for rendered HTML. The Markdown is split into ' +
      'top-level blocks, each with a stable id. The title defaults to the first # heading. ' +
      'A line `<?pending what goes here?>` is a placeholder block to fill in later with edit_doc. ' +
      'No raw HTML or images. Docs are in early access: an account without them gets ' +
      'feature_disabled.',
    inputSchema: {
      markdown: z.string().describe('The doc as Markdown.'),
      title: z.string().optional().describe('The title, when it should differ from the first # heading.'),
      visibility: z
        .enum(['public', 'private'])
        .optional()
        .describe(
          "'public' (anyone with the link) or 'private' (owner + invited emails only). " +
            "Omit to accept the account's default; set this only if the user asked for a specific scope.",
        ),
    },
    handler: (client, { markdown, title, visibility }) =>
      runTool(async () => jsonResult(await client.createDoc(markdown, { title, visibility }))),
  }),
  defineTool({
    name: 'get_doc',
    title: 'Read a doc',
    description:
      "Read a doc as blocks: each block's id, Markdown, and hash (h), plus the doc's revision " +
      '(rev) and block order. Read this before edit_doc — its ops address blocks by id and guard ' +
      'on h. since_rev returns only the blocks written after that revision, the cheap way to see ' +
      'what a person changed between your turns.',
    annotations: READ_ONLY,
    inputSchema: {
      doc_id: docId,
      since_rev: z.number().int().optional().describe('Only blocks written after this revision.'),
      at_rev: z.number().int().optional().describe('The doc as it stood at this earlier revision.'),
    },
    handler: (client, { doc_id, since_rev, at_rev }) =>
      runTool(async () =>
        jsonResult(await client.getDoc(doc_id, { sinceRev: since_rev, atRev: at_rev })),
      ),
  }),
  defineTool({
    name: 'get_doc_markdown',
    title: 'Read a doc as Markdown',
    description:
      'Fetch a whole doc as one Markdown document, for reading or quoting. It carries no block ' +
      'ids or hashes — use get_doc before editing.',
    annotations: READ_ONLY,
    inputSchema: { doc_id: docId },
    handler: (client, { doc_id }) =>
      runTool(async () => textResult(await client.getDocMarkdown(doc_id))),
  }),
  defineTool({
    name: 'edit_doc',
    title: 'Edit a doc',
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    description:
      'Edit a doc in place with a batch of block ops: replace, insert, delete, move, or check ' +
      '(tick a task-list item). The batch is atomic — every op lands or none do. A person may be ' +
      "editing the same doc, so guard each replace/delete/check with if_hash (the block's h from " +
      'get_doc): if the block changed since you read it the batch is refused with guard_mismatch ' +
      'and the block as it now stands, so you can redo the edit on the current text. Change only ' +
      'the blocks you mean to; never rewrite the whole doc to change part of it.',
    inputSchema: {
      doc_id: docId,
      ops: z.array(docOp).min(1).describe('The edits, applied in order.'),
      if_rev: z
        .number()
        .int()
        .optional()
        .describe('Refuse the batch unless the doc is still at this revision.'),
    },
    handler: (client, { doc_id, ops, if_rev }) =>
      runTool(async () => jsonResult(await client.applyDocOps(doc_id, ops, { ifRev: if_rev }))),
  }),
  defineTool({
    name: 'list_doc_revisions',
    title: 'List doc revisions',
    description:
      "A doc's revision history, newest first: who wrote each revision and when. Read an " +
      'earlier one with get_doc at_rev.',
    annotations: READ_ONLY,
    inputSchema: { doc_id: docId },
    handler: (client, { doc_id }) =>
      runTool(async () => jsonResult(await client.listDocRevisions(doc_id))),
  }),
  defineTool({
    name: 'list_shelves',
    title: 'List shelves',
    description: 'List your shelves (private gallery groupings), each with its live-page count.',
    annotations: READ_ONLY,
    inputSchema: {},
    handler: (client) => runTool(async () => jsonResult(await client.listShelves())),
  }),
  defineTool({
    name: 'create_shelf',
    title: 'Create a shelf',
    annotations: ADDITIVE,
    description: 'Create a shelf (name trimmed, capped at 60 chars; a duplicate name is rejected).',
    inputSchema: { name: z.string().describe('The shelf name.') },
    handler: (client, { name }) =>
      runTool(async () => jsonResult(await client.createShelf(name))),
  }),
  defineTool({
    name: 'add_page_to_shelf',
    title: 'Add a page to a shelf',
    annotations: REVERSIBLE,
    description: 'Put a page on a shelf (you must own both). Idempotent.',
    inputSchema: { page_id: pageId, shelf_id: shelfId },
    handler: (client, { page_id, shelf_id }) =>
      runTool(async () => jsonResult(await client.addPageToShelf(page_id, shelf_id))),
  }),
  defineTool({
    name: 'remove_page_from_shelf',
    title: 'Remove a page from a shelf',
    annotations: REVERSIBLE,
    description: 'Take a page off a shelf (you must own both). Idempotent.',
    inputSchema: { page_id: pageId, shelf_id: shelfId },
    handler: (client, { page_id, shelf_id }) =>
      runTool(async () => jsonResult(await client.removePageFromShelf(page_id, shelf_id))),
  }),
  defineTool({
    name: 'whoami',
    title: 'Show identity',
    description: 'Show the Artifyde identity the server is authenticated as.',
    annotations: READ_ONLY,
    inputSchema: {},
    handler: (client) => runTool(async () => jsonResult(await client.whoami())),
  }),
];

/** Register every tool on the MCP server, wiring each handler to the client. */
export function registerTools(
  server: McpServer,
  client: ArtifydeClient,
  specs: readonly ToolSpec[] = tools,
): void {
  for (const spec of specs) {
    server.registerTool(
      spec.name,
      {
        title: spec.title,
        description: spec.description,
        inputSchema: spec.inputSchema,
        ...(spec.annotations ? { annotations: spec.annotations } : {}),
      },
      (args: Record<string, unknown>) => spec.handler(client, args),
    );
  }
}
