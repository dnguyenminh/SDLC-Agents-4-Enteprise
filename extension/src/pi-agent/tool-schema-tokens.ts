/**
 * Tool schema token counting — SA4E-355 OI-4 (TDD §3.5) + SA4E-422 Wave 7B.
 *
 * Counts the prompt-token cost of a tool definition (name + description +
 * serialized JSON schema) using the real local subword tokenizer
 * (`countWithTiktoken`) when available, falling back to `estimateTokenCount`
 * (`chars/4`) only when no local tokenizer is ready or serialization throws.
 */
import { estimateTokenCount } from './prompt-compressor';
import { countWithTiktoken, isTiktokenAvailable } from './tiktoken-counter';

/**
 * A loadout tool entry as exposed by the extension runtime / MCP bridge.
 * `schemaTokens` wins over counting when present (exact test fixtures and
 * precomputed pools).
 */
export interface LoadoutTool {
  /** Tool name — the allowlist identity. */
  name: string;
  /** Human-readable description sent to the model. */
  description?: string;
  /** JSON schema of the tool parameters (pi `parameters` / MCP `inputSchema`). */
  schema?: unknown;
  /** Precomputed schema tokens (OI-4) — respected verbatim when valid. */
  schemaTokens?: number;
}

/** Serializes a tool definition roughly as it reaches the prompt (OI-4). */
function serializeTool(tool: LoadoutTool): string {
  return `${tool.name}\n${tool.description ?? ''}\n${JSON.stringify(tool.schema ?? {})}`;
}

function countSerialized(text: string): number {
  if (isTiktokenAvailable()) {
    try {
      return countWithTiktoken(text);
    } catch {
      /* fall through to heuristic */
    }
  }
  return estimateTokenCount(text);
}

/**
 * Prompt tokens contributed by one tool schema: precomputed `schemaTokens` if
 * provided, otherwise real local tokenizer (`countWithTiktoken`) on serialized
 * name + description + schema, with safe fallback to name-only on circular JSON.
 */
export function estimateToolSchemaTokens(tool: LoadoutTool): number {
  const precomputed = tool.schemaTokens;
  if (typeof precomputed === 'number' && Number.isFinite(precomputed) && precomputed >= 0) {
    return Math.ceil(precomputed);
  }
  try {
    return countSerialized(serializeTool(tool));
  } catch {
    return countSerialized(String(tool?.name ?? ''));
  }
}
