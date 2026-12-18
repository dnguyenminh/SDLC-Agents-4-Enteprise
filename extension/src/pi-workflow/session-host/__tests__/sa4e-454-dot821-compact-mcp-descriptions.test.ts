/**
 * SA4E-454 dot 8.7.21 — MCP tool descriptions are COMPACTED on small windows so
 * a ≤16K model does not pay for verbose schema prose on every turn, while the
 * tools stay CALLABLE (name/type/required/enum kept).
 */
import { describe, it, expect } from 'vitest';
import { compactMcpToolDescriptions, MAX_COMPACT_DESC_CHARS } from '../loadout-compact.js';
import type { AgentTool } from '@earendil-works/pi-agent-core';

const LONG = 'Search the knowledge base for a concept using BM25 and vector fusion. '
  + 'This tool returns ranked entries with scores and provenance from the local index. '.repeat(3);

const tool = (): AgentTool => ({
  name: 'mem_search',
  description: LONG,
  parameters: {
    type: 'object',
    description: 'the search parameters object',
    required: ['query'],
    properties: {
      query: { type: 'string', description: 'the search query text', minLength: 1 },
      limit: { type: 'number', description: 'max results', enum: [1, 5, 10] },
    },
  },
} as unknown as AgentTool);

describe('dot 8.7.21 — compact MCP tool descriptions for small windows', () => {
  it('small window: description truncated, nested schema prose dropped, call surface kept', () => {
    const [t] = compactMcpToolDescriptions([tool()], true);
    expect(t!.description.length).toBeLessThanOrEqual(MAX_COMPACT_DESC_CHARS + 1);
    expect(t!.description.endsWith('…')).toBe(true);
    const p = t!.parameters as Record<string, unknown>;
    expect(p.type).toBe('object');
    expect(p.required).toEqual(['query']);
    const props = p.properties as Record<string, Record<string, unknown>>;
    expect(props.query!.type).toBe('string');
    expect(props.query!.minLength).toBe(1);
    expect(props.limit!.enum).toEqual([1, 5, 10]);
    expect(props.query!.description).toBeUndefined(); // nested prose dropped
    expect(p.description).toBeUndefined(); // schema-level prose dropped
  });

  it('non-small window: tools returned UNCHANGED (full descriptions)', () => {
    const src = [tool()];
    const out = compactMcpToolDescriptions(src, false);
    expect(out[0]).toBe(src[0]);
    expect(out[0]!.description).toBe(LONG);
  });

  it('a short description is left untouched', () => {
    const [t] = compactMcpToolDescriptions([{ name: 'x', description: 'short', parameters: {} } as unknown as AgentTool], true);
    expect(t!.description).toBe('short');
  });
});