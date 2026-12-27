/**
 * SA4E-460 B-19 — the trust tier (TDD §7.5).
 *
 * The classifier is PURE: a trusted project file inside the allowed root, an
 * unverified inline/upload source (quarantine) and a suspicious source
 * (blocked). It does NOT reinterpret the shipped sensitivity enum.
 */
import { describe, it, expect } from 'vitest';
import { TrustTierClassifier } from '../TrustTierClassifier.js';

const classifier = new TrustTierClassifier();

describe('SA4E-460 B-19 — TrustTierClassifier', () => {
  it('UT-TT-01: a project file inside the allowed root is TRUSTED and searchable', () => {
    const decision = classifier.classify({
      sourceKind: 'project_file', resolvedPath: 'C:/repo/src/a.ts', insideAllowedRoot: true,
    });
    expect(decision.tier).toBe('trusted');
    expect(decision.action).toBe('allow');
    expect(decision.searchable).toBe(true);
  });

  it('UT-TT-02: an inline source is UNVERIFIED and held (not searchable)', () => {
    const decision = classifier.classify({ sourceKind: 'inline' });
    expect(decision.tier).toBe('unverified');
    expect(decision.action).toBe('hold');
    expect(decision.searchable).toBe(false);
  });

  it('UT-TT-03: an uploaded source is UNVERIFIED and held', () => {
    const decision = classifier.classify({ sourceKind: 'upload' });
    expect(decision.tier).toBe('unverified');
    expect(decision.action).toBe('hold');
  });

  it('UT-TT-04: an ingress signal is SUSPICIOUS and blocked', () => {
    const decision = classifier.classify({ sourceKind: 'inline', signals: ['injection'] });
    expect(decision.tier).toBe('suspicious');
    expect(decision.action).toBe('block');
    expect(decision.searchable).toBe(false);
    expect(decision.reasons.join(' ')).toContain('injection');
  });

  it('UT-TT-05: a web source is REFUSED', () => {
    const decision = classifier.classify({ sourceKind: 'web' });
    expect(decision.tier).toBe('suspicious');
    expect(decision.action).toBe('block');
  });

  it('UT-TT-06: a project file OUTSIDE the allowed root is blocked', () => {
    const decision = classifier.classify({
      sourceKind: 'project_file', resolvedPath: 'C:/outside/a.ts', insideAllowedRoot: false,
    });
    expect(decision.tier).toBe('suspicious');
    expect(decision.action).toBe('block');
  });
});
