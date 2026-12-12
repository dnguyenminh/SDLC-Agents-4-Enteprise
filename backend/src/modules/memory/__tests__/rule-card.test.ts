/**
 * SA4E-445 v2.11 — rule-card validation tests.
 */
import { describe, it, expect } from 'vitest';
import { validateRuleCard, CARD_TYPE_PREFIX } from '../rule-card.js';

describe('rule-card validation (SA4E-445 v2.11)', () => {
  it('returns null (no warning) when a DECISION card has module + severity', () => {
    expect(validateRuleCard('DECISION', 'module:backend/src/admin, severity:high, card:adr')).toBeNull();
  });

  it('warns when a DECISION card is missing module', () => {
    const msg = validateRuleCard('DECISION', 'severity:high');
    expect(msg).toContain('module:<path>');
    expect(msg).not.toContain('severity:<level>');
  });

  it('warns when a DECISION card is missing severity', () => {
    const msg = validateRuleCard('DECISION', 'module:backend/src/admin');
    expect(msg).toContain('severity:<level>');
    expect(msg).not.toContain('module:<path>');
  });

  it('warns for both missing when a card:* tag is present without metadata', () => {
    const msg = validateRuleCard('CONTEXT', 'card:gotcha');
    expect(msg).toContain('module:<path>');
    expect(msg).toContain('severity:<level>');
  });

  it('does NOT require metadata for plain CONTEXT/PROCEDURE without card:*', () => {
    expect(validateRuleCard('CONTEXT', 'pega,rule')).toBeNull();
    expect(validateRuleCard('PROCEDURE', 'workflow')).toBeNull();
  });

  it('exposes the card:* prefix constant for callers', () => {
    expect(CARD_TYPE_PREFIX).toBe('card:');
  });

  it('handles empty tags string safely', () => {
    expect(validateRuleCard('DECISION', '')).toContain('module:<path>');
  });
});
