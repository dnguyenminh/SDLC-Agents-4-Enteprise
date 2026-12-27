/**
 * SA4E-454 dot 8.7.21 — compact the MCP tool DESCRIPTIONS for SMALL windows.
 *
 * A small model (≤16K) pays for every tool schema on EVERY turn. The full MCP
 * set (dot 8.7.19) is only given to workers on a non-compact window; on a small
 * window the descriptions + nested schema prose are COMPACTED so the static
 * context stays small while the tools stay CALLABLE (name/type/required/enum kept).
 */
import type { AgentTool } from '@earendil-works/pi-agent-core';

/** The description cap (chars) of a compacted tool. */
export const MAX_COMPACT_DESC_CHARS = 140;

/** Truncate a description at a word boundary (never mid-word). */
function truncateDesc(desc: string): string {
  if (desc.length <= MAX_COMPACT_DESC_CHARS) return desc;
  const cut = desc.slice(0, MAX_COMPACT_DESC_CHARS);
  const sp = cut.lastIndexOf(' ');
  return (sp > 40 ? cut.slice(0, sp) : cut) + '…';
}

/**
 * Recursively drop nested `description` prose (the token sink) while KEEPING the
 * call surface: `type`, `required`, `enum`, `properties`, `items`, `default`.
 */
function slimSchema(node: unknown, depth = 0): unknown {
  if (depth > 6 || node === null || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map((n) => slimSchema(n, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (k === 'description') continue;
    out[k] = slimSchema(v, depth + 1);
  }
  return out;
}

/**
 * Compact the tool descriptions + nested schema prose when `smallWindow`.
 * A non-small window returns the tools UNCHANGED (full descriptions).
 */
export function compactMcpToolDescriptions(tools: AgentTool[], smallWindow: boolean): AgentTool[] {
  if (!smallWindow) return tools;
  return tools.map((t) => ({
    ...t,
    description: truncateDesc(t.description ?? ''),
    parameters: slimSchema(t.parameters) as AgentTool['parameters'],
  }));
}