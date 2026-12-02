import { describe, expect, test } from 'bun:test';
import { z } from 'zod';
import { ArtifydeApiError, type ArtifydeClient } from './core/index.js';
import { registerTools, tools, type ToolSpec } from './tools.js';

/** Find a tool by name (fails loudly if the surface changed). */
function tool(name: string): ToolSpec {
  const spec = tools.find((t) => t.name === name);
  if (!spec) throw new Error(`no such tool: ${name}`);
  return spec;
}

/** A partial ArtifydeClient stub — only the methods a test exercises. */
function fakeClient(overrides: Partial<ArtifydeClient>): ArtifydeClient {
  return overrides as ArtifydeClient;
}

describe('tool surface', () => {
  test('every tool has a unique name, a title, and a description', () => {
    const names = tools.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const t of tools) {
      expect(t.title.length).toBeGreaterThan(0);
      expect(t.description.length).toBeGreaterThan(0);
    }
  });

  test('every tool declares readOnlyHint or destructiveHint (directory requirement)', () => {
    // The Claude connectors directory requires each tool to carry a title and
    // the applicable readOnlyHint or destructiveHint.
    for (const t of tools) {
      const a = t.annotations;
      expect(a, `${t.name} has no annotations`).toBeDefined();
      const hinted =
        typeof a?.readOnlyHint === 'boolean' || typeof a?.destructiveHint === 'boolean';
      expect(hinted, `${t.name} lacks readOnlyHint/destructiveHint`).toBe(true);
    }
  });

  test('exposes the core publishing + review surface', () => {
    const names = new Set(tools.map((t) => t.name));
    for (const expected of [
      'push_artifact',
      'pull_artifact',
      'get_page',
      'list_pages',
      'create_comment',
      'set_visibility',
      'whoami',
    ]) {
      expect(names.has(expected)).toBe(true);
    }
  });
});

describe('create_comment', () => {
  test('tells the agent which Markdown a comment renders', () => {
    const tool = tools.find((t) => t.name === 'create_comment')!;
    expect(tool.description).toContain('bold, italic, `code`, code blocks, links and lists');
    expect(tool.description).toContain('unsupported_markdown');
  });
});

describe('push_artifact', () => {
  test('creates a page and returns the API response as JSON', async () => {
    const calls: unknown[] = [];
    const client = fakeClient({
      createPage: async (html, opts) => {
        calls.push({ html, opts });
        return {
          id: 'ver_1',
          version_number: 1,
          view_url: '/p/pg_1',
          raw_url: '/raw/ver_1',
          created: true,
        };
      },
    });

    const res = await tool('push_artifact').handler(client, {
      html: '<h1>hi</h1>',
      visibility: 'public',
    });

    expect(calls).toEqual([
      { html: '<h1>hi</h1>', opts: { pageId: undefined, visibility: 'public' } },
    ]);
    expect(res.isError).toBeUndefined();
    expect(JSON.parse((res.content[0] as { text: string }).text)).toMatchObject({
      id: 'ver_1',
      created: true,
    });
  });

  test('omitted visibility reaches createPage as undefined, so the server decides', async () => {
    const calls: unknown[] = [];
    const client = fakeClient({
      createPage: async (html, opts) => {
        calls.push({ html, opts });
        return {
          id: 'ver_1',
          version_number: 1,
          view_url: '/p/pg_1',
          raw_url: '/raw/ver_1',
          created: true,
        };
      },
    });

    await tool('push_artifact').handler(client, { html: '<h1>hi</h1>' });

    // The client only sends ?visibility when this is set, so `undefined` is what
    // lets the account default apply. Defaulting it here would gate free plans.
    expect(calls).toEqual([
      { html: '<h1>hi</h1>', opts: { pageId: undefined, visibility: undefined } },
    ]);
  });
});

describe('pull_artifact', () => {
  test('decodes the raw bytes to text', async () => {
    const client = fakeClient({
      fetchRaw: async () => ({
        bytes: new TextEncoder().encode('<p>doc</p>'),
        contentType: 'text/html',
      }),
    });
    const res = await tool('pull_artifact').handler(client, { version_id: 'ver_1' });
    expect(res.content[0]).toEqual({ type: 'text', text: '<p>doc</p>' });
  });
});

const DOC = {
  id: 'pg_d1',
  kind: 'doc' as const,
  title: 'Plan',
  rev: 1,
  visibility: 'private' as const,
  archived_at: null,
  created_at: '2026-12-01T00:00:00.000Z',
  view_url: 'https://artifyde.com/d/pg_d1',
  version_id: 'ver_d1',
  order: ['blk_1'],
  blocks: [{ id: 'blk_1', kind: 'markdown' as const, markdown: '# Plan', h: 'aaaaaaaa', rev: 1 }],
};

function resultJson(res: { content: unknown[] }): unknown {
  return JSON.parse((res.content[0] as { text: string }).text);
}

describe('doc tools', () => {
  test('the doc surface is exposed', () => {
    const names = new Set(tools.map((t) => t.name));
    for (const expected of [
      'create_doc',
      'get_doc',
      'get_doc_markdown',
      'edit_doc',
      'list_doc_revisions',
    ]) {
      expect(names.has(expected), expected).toBe(true);
    }
  });

  test('create_doc sends the Markdown and returns the doc with its view URL', async () => {
    const calls: unknown[] = [];
    const client = fakeClient({
      createDoc: async (markdown, opts) => {
        calls.push({ markdown, opts });
        return DOC;
      },
    });

    const res = await tool('create_doc').handler(client, { markdown: '# Plan', title: 'Plan' });

    expect(calls).toEqual([
      { markdown: '# Plan', opts: { title: 'Plan', visibility: undefined } },
    ]);
    expect(resultJson(res)).toMatchObject({ id: 'pg_d1', view_url: 'https://artifyde.com/d/pg_d1' });
  });

  test('get_doc passes since_rev and at_rev through', async () => {
    const calls: unknown[] = [];
    const client = fakeClient({
      getDoc: async (docId, opts) => {
        calls.push({ docId, opts });
        return DOC;
      },
    });

    await tool('get_doc').handler(client, { doc_id: 'pg_d1', since_rev: 3 });

    expect(calls).toEqual([{ docId: 'pg_d1', opts: { sinceRev: 3, atRev: undefined } }]);
  });

  test('get_doc_markdown returns the Markdown as plain text', async () => {
    const client = fakeClient({ getDocMarkdown: async () => '# Plan\n' });
    const res = await tool('get_doc_markdown').handler(client, { doc_id: 'pg_d1' });
    expect(res.content[0]).toEqual({ type: 'text', text: '# Plan\n' });
  });

  test('edit_doc applies the ops as one guarded batch', async () => {
    const calls: unknown[] = [];
    const client = fakeClient({
      applyDocOps: async (docId, ops, opts) => {
        calls.push({ docId, ops, opts });
        return { id: 'pg_d1', rev: 2, changed: true, order: ['blk_1'], blocks: [], created: [] };
      },
    });
    const ops = [
      { op: 'replace', block: 'blk_1', markdown: '# Plan B', if_hash: 'aaaaaaaa' },
      { op: 'insert', markdown: 'New paragraph.', after: 'blk_1' },
    ];

    const res = await tool('edit_doc').handler(client, { doc_id: 'pg_d1', ops, if_rev: 1 });

    expect(calls).toEqual([{ docId: 'pg_d1', ops, opts: { ifRev: 1 } }]);
    expect(resultJson(res)).toMatchObject({ rev: 2, changed: true });
  });

  test('edit_doc accepts every op the API has and refuses an unknown one', () => {
    const ops = z.object(tool('edit_doc').inputSchema).shape.ops!;
    for (const op of [
      { op: 'replace', block: 'blk_1', markdown: 'x', if_hash: 'aaaaaaaa' },
      { op: 'insert', markdown: 'x', at: 'start' },
      { op: 'delete', block: 'blk_1' },
      { op: 'move', block: 'blk_1', before: 'blk_2' },
      { op: 'check', block: 'blk_1', index: 0, checked: true },
    ]) {
      expect(ops.safeParse([op]).success, op.op).toBe(true);
    }
    expect(ops.safeParse([{ op: 'rewrite', block: 'blk_1' }]).success).toBe(false);
    expect(ops.safeParse([]).success).toBe(false);
  });

  test('edit_doc is marked destructive: a replace or delete loses the block it overwrites', () => {
    expect(tool('edit_doc').annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
    });
  });

  test('a refused guarded edit hands back the block as it now stands', async () => {
    const current = { id: 'blk_1', kind: 'markdown', markdown: '# Plan C', h: 'bbbbbbbb', rev: 4 };
    const client = fakeClient({
      applyDocOps: async () => {
        throw new ArtifydeApiError(409, 'guard_mismatch', { error: 'guard_mismatch', block: current });
      },
    });

    const res = await tool('edit_doc').handler(client, {
      doc_id: 'pg_d1',
      ops: [{ op: 'replace', block: 'blk_1', markdown: 'x', if_hash: 'aaaaaaaa' }],
    });

    expect(res.isError).toBe(true);
    const text = (res.content[0] as { text: string }).text;
    expect(text).toContain('409: guard_mismatch');
    expect(text).toContain('"h":"bbbbbbbb"');
    expect(text).toContain('# Plan C');
  });

  test('a refusal for a feature the account lacks names the feature', async () => {
    const client = fakeClient({
      createDoc: async () => {
        throw new ArtifydeApiError(403, 'feature_disabled', { error: 'feature_disabled', feature: 'docs' });
      },
    });
    const res = await tool('create_doc').handler(client, { markdown: '# Plan' });
    expect((res.content[0] as { text: string }).text).toBe(
      'Artifyde API error 403: feature_disabled (docs)',
    );
  });

  test('list_doc_revisions returns the history', async () => {
    const client = fakeClient({
      listDocRevisions: async () => ({ id: 'pg_d1', rev: 1, revisions: [] }),
    });
    const res = await tool('list_doc_revisions').handler(client, { doc_id: 'pg_d1' });
    expect(resultJson(res)).toEqual({ id: 'pg_d1', rev: 1, revisions: [] });
  });
});

describe('share_page', () => {
  const shareState = { visibility: 'private' as const, grants: [], require_email_to_comment: false };

  test('passes a role through to the invite', async () => {
    const calls: unknown[][] = [];
    const client = fakeClient({
      addGrant: async (...args) => {
        calls.push(args);
        return shareState;
      },
    });
    await tool('share_page').handler(client, { page_id: 'pg_1', email: 'a@b.co', role: 'editor' });
    expect(calls).toEqual([['pg_1', 'a@b.co', 'editor']]);
  });

  test('an invite with no role names none, so the server keeps an existing one', async () => {
    const calls: unknown[][] = [];
    const client = fakeClient({
      addGrant: async (...args) => {
        calls.push(args);
        return shareState;
      },
    });
    await tool('share_page').handler(client, { page_id: 'pg_1', email: 'a@b.co' });
    expect(calls).toEqual([['pg_1', 'a@b.co', undefined]]);
  });

  test('role is optional and takes only the three roles', () => {
    const schema = z.object(tool('share_page').inputSchema);
    const base = { page_id: 'pg_1', email: 'a@b.co' };
    expect(schema.safeParse(base).success).toBe(true);
    for (const role of ['viewer', 'commenter', 'editor']) {
      expect(schema.safeParse({ ...base, role }).success).toBe(true);
    }
    expect(schema.safeParse({ ...base, role: 'owner' }).success).toBe(false);
  });

  test('says roles are for docs and names the refusal an artifact gets', () => {
    const { description } = tool('share_page');
    expect(description).toContain('docs only');
    expect(description).toContain('roles_docs_only');
  });
});

describe('error handling', () => {
  test('an API error becomes an isError result, not a throw', async () => {
    const client = fakeClient({
      getPage: async () => {
        throw new ArtifydeApiError(404, 'not_found');
      },
    });
    const res = await tool('get_page').handler(client, { page_id: 'pg_missing' });
    expect(res.isError).toBe(true);
    expect((res.content[0] as { text: string }).text).toBe(
      'Artifyde API error 404: not_found',
    );
  });
});

describe('registerTools', () => {
  test('registers one MCP tool per spec with its schema + annotations', () => {
    const registered: Array<{ name: string; config: Record<string, unknown> }> = [];
    const fakeServer = {
      registerTool(name: string, config: Record<string, unknown>) {
        registered.push({ name, config });
      },
    };

    registerTools(fakeServer as never, fakeClient({}));

    expect(registered.length).toBe(tools.length);
    const push = registered.find((r) => r.name === 'push_artifact');
    expect(push?.config.description).toContain('Publish');
    expect(push?.config.inputSchema).toBeDefined();

    const pull = registered.find((r) => r.name === 'pull_artifact');
    expect(pull?.config.annotations).toEqual({ readOnlyHint: true });
  });
});
