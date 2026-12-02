import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { ArtifydeApiError } from './core/index.js';

/** A tool result carrying a single plain-text block. */
export function textResult(text: string): CallToolResult {
  return { content: [{ type: 'text', text }] };
}

/** A tool result carrying a value as pretty-printed JSON text. */
export function jsonResult(value: unknown): CallToolResult {
  return textResult(JSON.stringify(value, null, 2));
}

/** A tool result flagged as an error (surfaced to the model as a failed call). */
export function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

function apiErrorText(err: ArtifydeApiError): string {
  let text = `Artifyde API error ${err.status}: ${err.code}`;
  const unsupported = err.body?.unsupported;
  if (Array.isArray(unsupported) && unsupported.length > 0) text += ` (${unsupported.join(', ')})`;
  const feature = err.body?.feature;
  if (typeof feature === 'string' && feature) text += ` (${feature})`;
  const message = err.body?.message;
  if (typeof message === 'string' && message) text += `. ${message}`;
  const block = err.body?.block;
  if (block && typeof block === 'object') text += `. The block as it now stands: ${JSON.stringify(block)}`;
  return text;
}

/**
 * Run a tool body, turning any thrown error into an `isError` result rather than
 * crashing the transport. Artifyde API errors surface the server's status and
 * machine code, plus its explanation when it sent one; anything else falls back
 * to its message. Keeps every tool handler free of try/catch boilerplate.
 */
export async function runTool(
  fn: () => Promise<CallToolResult>,
): Promise<CallToolResult> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ArtifydeApiError) {
      return errorResult(apiErrorText(err));
    }
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}
