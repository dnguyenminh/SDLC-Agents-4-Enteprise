/**
 * SA4E-445 vá 4 (P0, mục 3) — the ROLE replay of the live session `979fa5f4`
 * (the production code was handed to `qa-agent`).
 *
 * The golden scopes are the REAL folders of this repository, split exactly the
 * way the planner splits them (`splitScopesBalanced` → batch scopes).
 */
import { describe, expect, it } from 'vitest';
import * as path from 'node:path';
import { assignRolesToScopes } from '../peer/role-affinity.js';
import { splitScopesBalanced } from '../peer/delegation-scopes-split.js';
import { ROLE_GUIDANCE } from '../peer/role-guidance-data.js';

/** The repo root — the golden scopes are the REAL folders. */
const REPO = path.resolve(__dirname, '../../../../');

const GOLDEN = [
  'backend/src/modules/pega/expression',
  'backend/src/modules/pega/semantic',
  'e2e/src/screenplay/interactions',
  'e2e/src/screenplay/tasks',
];

/** The folder of a scope (the batch file list is dropped). */
function baseOf(scope: string): string {
  return scope.split('#files=')[0]!;
}

describe('bug 3 — the production code goes to dev-agent, the test code to qa-agent', () => {
  it('every batch of the production folders is dev-agent, every e2e folder is qa-agent', () => {
    const scopes = splitScopesBalanced(REPO, GOLDEN, 8, 16384);
    const out = assignRolesToScopes(['qa-agent', 'dev-agent'], scopes);
    expect(out).toHaveLength(scopes.length);
    for (const a of out) {
      const base = baseOf(a.scope);
      if (base.startsWith('backend/src/modules/pega/')) expect(a.role).toBe('dev-agent');
      else expect(a.role).toBe('qa-agent');
    }
  });

  it('the production folders really produced batch scopes (the replay is not vacuous)', () => {
    const scopes = splitScopesBalanced(REPO, GOLDEN, 8, 16384);
    expect(scopes.filter((s) => s.includes('#files=')).length).toBeGreaterThan(0);
    expect(scopes.filter((s) => s.startsWith('e2e/')).length).toBe(2);
  });
});

describe('bug 3c — the qa lens demands the machine-readable finding', () => {
  it('requires FINDING: <file>:<line> and keeps FINDINGS: 0 for the rest', () => {
    const rule = ROLE_GUIDANCE['qa-agent']!.validFinding;
    expect(rule).toContain('FINDING: <file>:<line>');
    expect(rule).toContain('FINDINGS: 0');
    expect(rule).toContain('Task is the ACTION');
    expect(rule).toContain('Question is the ASSERTION');
  });
});
