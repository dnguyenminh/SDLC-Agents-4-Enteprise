/**
 * SA4E-411 (12-Factor P1-1) — tool OUTPUT schema registry.
 * A malformed envelope must become an explicit SCHEMA_INVALID error instead of
 * silently-broken JSON reaching the model.
 */
import { describe, it, expect } from 'vitest';
import {
  ModuleContextResultSchema, validateToolOutput, validateOutputString, schemaErrorEnvelope,
} from '../tool-output-schemas.js';

const VALID = {
  module: 'backend/src/admin',
  intent: 'explain',
  located: [{ name: 'UserService', kind: 'class', file: 'backend/src/admin/user.service.ts', line: 9 }],
  graph: [{ node: 'list', edge: 'calls', direction: 'out' }],
  cards: [{ id: 1, summary: 's', type: 'DECISION', severity: 'high' }],
  budgetExhausted: false,
  tokensUsed: 42,
};

describe('tool-output-schemas (P1-1)', () => {
  it('accepts a valid get_module_context envelope', () => {
    expect(ModuleContextResultSchema.safeParse(VALID).success).toBe(true);
    expect(validateToolOutput('get_module_context', VALID)).toEqual({ ok: true });
  });

  it('rejects a wrong-shaped envelope with a readable path', () => {
    const broken = { ...VALID, located: [{ name: 123 }] };
    const out = validateToolOutput('get_module_context', broken);
    expect(out.ok).toBe(false);
    expect(out.error).toContain('located.0.name');
  });

  it('rejects an invalid graph direction enum', () => {
    const out = validateToolOutput('get_module_context', { ...VALID, graph: [{ node: 'n', edge: 'e', direction: 'sideways' }] });
    expect(out.ok).toBe(false);
    expect(out.error).toContain('graph.0.direction');
  });

  it('passes through tools with no registered schema (opt-in per tool)', () => {
    expect(validateToolOutput('some_unregistered_tool', { anything: true })).toEqual({ ok: true });
  });

  it('validateOutputString passes valid JSON through byte-identical', () => {
    const raw = JSON.stringify(VALID);
    expect(validateOutputString('get_module_context', raw)).toBe(raw);
  });

  it('validateOutputString turns malformed JSON into a SCHEMA_INVALID envelope', () => {
    const out = validateOutputString('get_module_context', '{not json');
    expect(JSON.parse(out)).toEqual({ error: { code: 'SCHEMA_INVALID', message: 'output is not valid JSON' } });
  });

  it('validateOutputString turns a schema violation into a SCHEMA_INVALID envelope', () => {
    const raw = JSON.stringify({ ...VALID, tokensUsed: 'not-a-number' });
    const out = JSON.parse(validateOutputString('get_module_context', raw));
    expect(out.error.code).toBe('SCHEMA_INVALID');
    expect(out.error.message).toContain('tokensUsed');
  });

  it('passes an existing { error } envelope through untouched (never double-wrap)', () => {
    const err = JSON.stringify({ error: { code: 'X', message: 'm' } });
    expect(validateOutputString('get_module_context', err)).toBe(err);
  });

  it('schemaErrorEnvelope has the documented shape', () => {
    expect(JSON.parse(schemaErrorEnvelope('boom'))).toEqual({ error: { code: 'SCHEMA_INVALID', message: 'boom' } });
  });
});
