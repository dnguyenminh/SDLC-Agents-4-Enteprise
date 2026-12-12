/**
 * SA4E-445 fix #6 — the LANGUAGE POLICY (internal = English, presentation =
 * the user's language).
 *
 * The policy is appended to EVERY role prompt by `getSystemPromptForRole` —
 * the single choke point both `selectPrompt` and the session host read from.
 * A missing policy would silently re-open the hole the protocol closes: the
 * detectors would parse multilingual prose again.
 */
import { describe, it, expect } from 'vitest';
import { getSystemPromptForRole, resolveAgentRole } from '../agent-configurator';
import { LANGUAGE_POLICY, withLanguagePolicy } from '../language-policy';

const ROLES = ['SM', 'BA', 'SA', 'DEV', 'QA', 'DevOps', 'UI', 'Security'] as const;

describe('SA4E-445 fix #6 — the language policy reaches every role prompt', () => {
  it('is present in every role prompt', () => {
    for (const role of ROLES) {
      expect(getSystemPromptForRole(role)).toContain('## Language policy');
    }
  });

  it('states the two layers', () => {
    const policy = LANGUAGE_POLICY;
    expect(policy).toContain('INTERNAL layer = ENGLISH');
    expect(policy).toContain("the language of the user's request");
  });

  it('keeps the machine tokens verbatim in every language', () => {
    for (const token of ['file:line', '[CONFIRMED]', '[REFUTED]', '[CORRECTED]']) {
      expect(LANGUAGE_POLICY).toContain(token);
    }
  });

  it('states the sub-agent report protocol (the sentinel is the worker contract)', () => {
    expect(LANGUAGE_POLICY).toContain('FINDINGS: <n>');
    expect(LANGUAGE_POLICY).toContain('you are a sub-agent');
  });

  it('is idempotent (a prompt is never doubled)', () => {
    const once = withLanguagePolicy('base');
    expect(withLanguagePolicy(once)).toBe(once);
    expect(once.match(/## Language policy/g)).toHaveLength(1);
  });

  it('leaves an empty prompt untouched', () => {
    expect(withLanguagePolicy('')).toBe('');
  });
});

describe('SA4E-445 fix #6 — the role resolution still works with the policy', () => {
  it('resolves the canonical roles', () => {
    expect(resolveAgentRole('sm-agent')).toBe('SM');
    expect(resolveAgentRole('dev-agent')).toBe('DEV');
    expect(resolveAgentRole('qa-agent')).toBe('QA');
  });
});
