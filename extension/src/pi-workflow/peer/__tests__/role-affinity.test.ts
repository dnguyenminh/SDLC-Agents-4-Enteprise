/** B2 — role <-> scope pairing. */
import { describe, expect, it } from 'vitest';
import { assignRolesToScopes, scoreRoleForScope } from '../role-affinity';
import { buildDelegationPlan } from '../delegation-scopes';
import { buildInitialSpecs } from '../delegation-rounds';

describe('scoreRoleForScope', () => {
  it('rewards hints, penalizes design roles on test folders', () => {
    expect(scoreRoleForScope('qa-agent', 'e2e/src')).toBe(1);
    expect(scoreRoleForScope('sa-agent', 'e2e/src')).toBe(-2);
    expect(scoreRoleForScope('security-agent', 'backend/src/auth')).toBe(1);
    expect(scoreRoleForScope('devops-agent', '.github/workflows')).toBe(1);
    expect(scoreRoleForScope('unknown-agent', 'x')).toBe(0);
  });
});

describe('assignRolesToScopes', () => {
  const roles = ['security-agent', 'sa-agent', 'dev-agent', 'qa-agent'];
  const scopes = ['backend/src', 'e2e/src', 'extension/src', 'backend/src/auth'];
  const out = assignRolesToScopes(roles, scopes);

  it('returns one assignment per SCOPE, in order', () => {
    expect(out.map((a) => a.scope)).toEqual(scopes);
  });

  it('puts qa on e2e, security on auth, never sa on e2e', () => {
    expect(out.find((a) => a.scope === 'e2e/src')!.role).toBe('qa-agent');
    expect(out.find((a) => a.scope === 'backend/src/auth')!.role).toBe('security-agent');
    expect(out.some((a) => a.role === 'sa-agent' && a.scope === 'e2e/src')).toBe(false);
  });

  it('zero-score scopes keep the decider positional role', () => {
    expect(out.find((a) => a.scope === 'extension/src')!.role).toBe('dev-agent');
  });

  it('more scopes than roles: every scope covered, load spread among tied roles', () => {
    const r = assignRolesToScopes(['dev-agent', 'qa-agent'], ['a', 'b', 'c', 'd', 'e']);
    expect(r).toHaveLength(5);
    expect(r.filter((x) => x.role === 'dev-agent').length).toBeGreaterThan(0);
    expect(r.filter((x) => x.role === 'qa-agent').length).toBeGreaterThan(0);
  });

  it('unknown roles and empty roles are handled', () => {
    expect(assignRolesToScopes(['mystery-agent'], ['x/src'])).toEqual([{ role: 'mystery-agent', scope: 'x/src' }]);
    expect(assignRolesToScopes([], ['x/src'])).toEqual([{ role: 'dev-agent', scope: 'x/src' }]);
  });
});

describe('plan, specs and assignments agree', () => {
  it('plan lists every scope even when scopes > roles; specs match the plan', () => {
    const roles = ['dev-agent', 'qa-agent'];
    const scopes = ['a/src', 'b/src', 'e2e/src'];
    const plan = buildDelegationPlan(roles, scopes, 't');
    const specs = buildInitialSpecs('t', roles, scopes);
    expect(plan.map((p) => `${p.role}|${p.scope}`)).toEqual(specs.map((s) => s.title.replace(' → ', '|')));
    expect(plan).toHaveLength(3);
  });

  it('no scopes: one whole-task item per role', () => {
    expect(buildDelegationPlan(['dev-agent', 'qa-agent'], [], 'task').map((p) => p.scope)).toEqual(['(whole task)', '(whole task)']);
  });
});
