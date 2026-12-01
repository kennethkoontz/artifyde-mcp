import { describe, expect, test } from 'bun:test';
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
