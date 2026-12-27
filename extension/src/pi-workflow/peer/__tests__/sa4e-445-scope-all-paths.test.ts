/**
 * SA4E-445 — the derived scope covers EVERY path the task names.
 *
 * Live bug: the task listed `backend/src/engine/db/migration-v6.ts` first and
 * `extension/src/...` files later; the scope became the backend path, so the
 * worker's scope guard answered OUT_OF_SCOPE for the extension files the
 * coordinator itself had assigned.
 */
import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { effectiveScope, scopeOfPaths } from '../spawn-claim.js';
import { resolveAssignedScopeDir } from '../../session-host/tool-feedback-extension.js';

const REPO = path.resolve(__dirname, '../../../../..');
const LIVE_TASK = [
  'Review the migration and its callers:',
  '- backend/src/engine/db/migration-v6.ts',
  '- extension/src/pi-workflow/peer/spawn-claim.ts',
  '- extension/src/pi-workflow/session-host/scope-decision.ts',
].join('\n');

describe('SA4E-445 scope derived from all named paths', () => {
  it('backend + extension paths → no area lock (not backend/src)', () => {
    const scope = effectiveScope(undefined, 'Review migration', LIVE_TASK, 'dev-agent');
    expect(scope).not.toMatch(/^backend/);
    expect(resolveAssignedScopeDir(REPO, scope)).toBeUndefined();
  });

  it('paths under one root → their common ancestor directory', () => {
    const text = 'extension/src/pi-workflow/peer/a.ts and extension/src/pi-workflow/session-host/b.ts';
    expect(scopeOfPaths(text)).toBe('extension/src/pi-workflow');
  });

  it('a dir and a file inside it → the dir', () => {
    expect(scopeOfPaths('extension/src/auth, extension/src/auth/login.ts')).toBe('extension/src/auth');
  });

  it('one path → that path (unchanged behaviour)', () => {
    expect(effectiveScope(undefined, 'security-agent', 'review extension/src/auth.', 'security-agent'))
      .toBe('extension/src/auth');
  });

  it('an explicit scope always wins', () => {
    expect(effectiveScope('e2e/src', 't', LIVE_TASK)).toBe('e2e/src');
  });
});
