import { describe, expect, test } from 'bun:test';
import { ArtifydeApiError } from './core/index.js';
import { errorResult, jsonResult, runTool, textResult } from './format.js';

describe('result formatters', () => {
  test('textResult wraps a string as a single text block', () => {
    expect(textResult('hi')).toEqual({ content: [{ type: 'text', text: 'hi' }] });
  });

  test('jsonResult pretty-prints the value', () => {
    const r = jsonResult({ a: 1 });
    expect(r.content[0]).toEqual({ type: 'text', text: '{\n  "a": 1\n}' });
    expect(r.isError).toBeUndefined();
  });

  test('errorResult flags isError', () => {
    expect(errorResult('boom')).toEqual({
      content: [{ type: 'text', text: 'boom' }],
      isError: true,
    });
  });
});

describe('runTool', () => {
  test('passes a successful result through unchanged', async () => {
    const r = await runTool(async () => textResult('ok'));
    expect(r).toEqual({ content: [{ type: 'text', text: 'ok' }] });
  });

  test('maps an ArtifydeApiError to a clean isError result', async () => {
    const r = await runTool(async () => {
      throw new ArtifydeApiError(404, 'not_found');
    });
    expect(r.isError).toBe(true);
    expect(r.content[0]).toEqual({
      type: 'text',
      text: 'Artifyde API error 404: not_found',
    });
  });

  test('adds the server’s explanation when the refusal carries one', async () => {
    const r = await runTool(async () => {
      throw new ArtifydeApiError(400, 'unsupported_markdown', {
        error: 'unsupported_markdown',
        unsupported: ['heading', 'table'],
        message: 'Comments render **bold**, *italic*, `code`, code blocks, links and lists.',
      });
    });
    expect(r.isError).toBe(true);
    expect((r.content[0] as { text: string }).text).toBe(
      'Artifyde API error 400: unsupported_markdown (heading, table). ' +
        'Comments render **bold**, *italic*, `code`, code blocks, links and lists.',
    );
  });

  test('maps an unexpected error to its message', async () => {
    const r = await runTool(async () => {
      throw new Error('network down');
    });
    expect(r.isError).toBe(true);
    expect((r.content[0] as { text: string }).text).toBe('network down');
  });
});
