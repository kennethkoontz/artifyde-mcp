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

/**
 * Run a tool body, turning any thrown error into an `isError` result rather than
 * crashing the transport. Artifyde API errors (which already carry the server's
 * status + machine code) are surfaced verbatim; anything else falls back to its
 * message. Keeps every tool handler free of try/catch boilerplate.
 */
export async function runTool(
  fn: () => Promise<CallToolResult>,
): Promise<CallToolResult> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ArtifydeApiError) {
      return errorResult(`Artifyde API error ${err.status}: ${err.code}`);
    }
    return errorResult(err instanceof Error ? err.message : String(err));
  }
}
