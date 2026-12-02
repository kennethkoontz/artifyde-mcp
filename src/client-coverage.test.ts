import { describe, expect, test } from 'bun:test';
import { ArtifydeClient } from './core/index.js';
import { tools } from './tools.js';

const INTERNAL = ['authHeaders', 'fail', 'request', 'pagePath', 'shelfPath', 'docPath', 'setArchived'];

/** Client methods deliberately left without a tool, each with the reason. */
const NOT_EXPOSED: Record<string, string> = {
  startCliAuth: 'the host configures the credential; the server never logs in',
  pollCliAuth: 'the host configures the credential; the server never logs in',
  logout: 'would revoke the token the host configured',
  openCommentStream: 'a held-open event stream, not a request a tool call can return',
  openMentionStream: 'a held-open event stream, not a request a tool call can return',
  listDocMentions: '@agent mentions: undecided how claiming works for an MCP host',
  claimDocMention: '@agent mentions: undecided how claiming works for an MCP host',
  listMentionDocs: '@agent mentions: undecided how claiming works for an MCP host',
  renameShelf: 'not built yet',
  deleteShelf: 'not built yet',
  resolveComment: 'not built yet',
};

async function clientMethodsReachedByTools(): Promise<Set<string>> {
  const reached = new Set<string>();
  const spy = new Proxy(
    {},
    {
      get: (_target, method) => {
        reached.add(String(method));
        return async () => ({});
      },
    },
  ) as ArtifydeClient;
  for (const tool of tools) await tool.handler(spy, {});
  return reached;
}

describe('client coverage', () => {
  test('every client method has a tool or a stated reason not to', async () => {
    const reached = await clientMethodsReachedByTools();
    const unaccounted = Object.getOwnPropertyNames(ArtifydeClient.prototype).filter(
      (method) =>
        method !== 'constructor' &&
        !INTERNAL.includes(method) &&
        !reached.has(method) &&
        !(method in NOT_EXPOSED),
    );
    expect(
      unaccounted,
      'add a tool in tools.ts, or an entry with the reason in NOT_EXPOSED',
    ).toEqual([]);
  });

  test('nothing listed as not exposed has since gained a tool', async () => {
    const reached = await clientMethodsReachedByTools();
    expect(Object.keys(NOT_EXPOSED).filter((method) => reached.has(method))).toEqual([]);
  });
});
