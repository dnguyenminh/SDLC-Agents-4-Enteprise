import { describe, it, expect } from 'vitest';
import { estimateToolSchemaTokens } from '../tool-schema-tokens.js';
import { countWithTiktoken, isTiktokenAvailable } from '../tiktoken-counter.js';

// STC: OI-4 (TDD §3.5) + SA4E-422 Wave 7B — estimateToolSchemaTokens contract (STC-406 basis)

describe('estimateToolSchemaTokens (OI-4 — SA4E-355 Task 4 + SA4E-422 Wave 7B)', () => {
  it('respects precomputed schemaTokens (0 stays 0 for exact accounting)', () => {
    expect(estimateToolSchemaTokens({ name: 'read', schemaTokens: 0 })).toBe(0);
    expect(estimateToolSchemaTokens({ name: 'read', schemaTokens: 600 })).toBe(600);
  });

  it('counts name + description + serialized schema with real local tokenizer (or chars/4 fallback)', () => {
    const t = { name: 'jira_get_issue', description: 'Fetch a Jira issue by key', schema: { type: 'object' } };
    const serialized = `${t.name}\n${t.description}\n${JSON.stringify(t.schema)}`;
    const expected = isTiktokenAvailable() ? countWithTiktoken(serialized) : Math.ceil(serialized.length / 4);
    expect(estimateToolSchemaTokens(t)).toBe(expected);
    expect(expected).toBeGreaterThan(0);
  });

  it('never throws on malformed schemas — falls back to a name-only count', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => estimateToolSchemaTokens({ name: 'weird', schema: circular })).not.toThrow();
    expect(estimateToolSchemaTokens({ name: 'weird', schema: circular })).toBeGreaterThan(0);
  });
});
