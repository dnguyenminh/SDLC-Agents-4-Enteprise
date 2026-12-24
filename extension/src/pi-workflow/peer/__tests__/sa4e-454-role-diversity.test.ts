/**
 * SA4E-454 role diversity — a review must SPAWN several specialists, never
 * collapse to `dev-agent` + `qa-agent`. Root causes fixed (live evidence):
 *   1. `dev-agent.scopeHints` carried the architecture tokens (`modules`,
 *      `services`, `engine`) + the generic +1, so it won `backend/src/modules`
 *      (2 pts) over `sa-agent` (1) and ate every generic production tree;
 *   2. `describeWorkspaceShape` only listed bare `backend/src, e2e/src,
 *      extension/src`, so the decider never saw the UI / API / specialist dirs.
 * These tests pin the new assignment (domain owner wins, generic production
 * trees are shared among the eligible specialists, qa/ba/sm never take
 * production code) + the enriched workspace shape.
 */
import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { assignRolesToScopes } from '../role-affinity';
import { describeWorkspaceShape } from '../../pi-workflow-adapter/adapter-workspace-shape';

const REPO = path.resolve(__dirname, '../../../../..');
/** The role assigned to a scope (the `#files=` batch suffix is irrelevant). */
const roleOf = (out: { role: string; scope: string }[], scope: string): string =>
  out.find((a) => a.scope.replace(/#files=.*$/, '') === scope)?.role ?? '';

describe('assignRolesToScopes — specialists are no longer starved by dev-agent', () => {
  it('backend/src/modules* → sa-agent; all 4 roles appear; qa only on e2e/*', () => {
    const out = assignRolesToScopes(
      ['security-agent', 'sa-agent', 'dev-agent', 'qa-agent'],
      ['backend/src#files=a.ts', 'e2e/src/cast.ts', 'extension/src#files=b.ts', 'backend/src/modules#files=c.ts', 'backend/src/modules/pega#files=d.ts', 'e2e/src/screenplay/interactions'],
    );
    expect(roleOf(out, 'backend/src/modules')).toBe('sa-agent'); // NOT dev-agent
    expect(roleOf(out, 'backend/src/modules/pega')).toBe('sa-agent');
    const roles = new Set(out.map((a) => a.role));
    for (const r of ['security-agent', 'sa-agent', 'dev-agent', 'qa-agent']) expect(roles.has(r)).toBe(true);
    for (const a of out) {
      if (a.role === 'qa-agent') expect(a.scope).toMatch(/^e2e\//); // qa NEVER takes prod code
      if (/^backend\//.test(a.scope) || /^extension\//.test(a.scope)) expect(a.role).not.toBe('qa-agent');
    }
  });

  it('modules→sa, routes→ta, chat-panel & webview-assets→ui, e2e→qa', () => {
    const out = assignRolesToScopes(
      ['sa-agent', 'ta-agent', 'ui-agent', 'qa-agent'],
      ['backend/src/modules', 'backend/src/routes', 'extension/src/chat-panel', 'extension/webview-assets', 'e2e/src/cast.ts'],
    );
    expect(roleOf(out, 'backend/src/modules')).toBe('sa-agent');
    expect(roleOf(out, 'backend/src/routes')).toBe('ta-agent');
    expect(roleOf(out, 'extension/src/chat-panel')).toBe('ui-agent');
    expect(roleOf(out, 'extension/webview-assets')).toBe('ui-agent');
    expect(roleOf(out, 'e2e/src/cast.ts')).toBe('qa-agent');
  });

  it('ui-agent never takes backend/*; the 4 roles split 4 generic scopes evenly', () => {
    const out = assignRolesToScopes(
      ['ta-agent', 'sa-agent', 'ui-agent', 'dev-agent'],
      ['backend/src#files=1', 'backend/src#files=2', 'extension/src#files=3', 'extension/src#files=4'],
    );
    for (const a of out) {
      if (/^backend\//.test(a.scope)) expect(a.role).not.toBe('ui-agent'); // avoidScopeHints: backend
    }
    const counts = new Map<string, number>();
    for (const a of out) counts.set(a.role, (counts.get(a.role) ?? 0) + 1);
    for (const r of ['ta-agent', 'sa-agent', 'ui-agent', 'dev-agent']) expect(counts.get(r)).toBe(1);
  });
});

describe('describeWorkspaceShape — the decider sees the UI / API / specialist dirs', () => {
  it('≤360 chars, the code roots + extension/webview-assets + specialist hints', () => {
    const shape = describeWorkspaceShape(REPO);
    expect(shape.length).toBeLessThanOrEqual(360);
    for (const root of ['backend/src', 'extension/src', 'e2e/src']) expect(shape).toContain(root);
    expect(shape).toContain('extension/webview-assets');
    // The API hint is `server`: c8a64403 (SA4E-462) deleted the unmounted
    // `backend/src/routes` stub; the HTTP routes live in `backend/src/server`.
    for (const hint of ['modules', 'server', 'chat-panel', 'auth', 'mcp']) expect(shape).toContain(hint);
  });
});
