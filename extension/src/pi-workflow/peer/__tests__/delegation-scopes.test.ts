/**
 * SA4E-445 — task decomposition tests.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { decomposeScopes, buildDelegationPlan } from '../delegation-scopes.js';

describe('decomposeScopes', () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-scopes-'));
    fs.mkdirSync(path.join(root, 'backend', 'src'), { recursive: true });
    fs.mkdirSync(path.join(root, 'extension', 'src'), { recursive: true });
    fs.mkdirSync(path.join(root, 'shared'), { recursive: true });
    for (let i = 0; i < 3; i++) fs.writeFileSync(path.join(root, 'shared', `f${i}.ts`), 'x');
    fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true }); // non-code
    fs.mkdirSync(path.join(root, 'documents'), { recursive: true }); // non-code
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('splits into narrow code scopes (src/ preferred, non-code excluded)', () => {
    const scopes = decomposeScopes(root, 3);
    expect(scopes).toContain('backend/src');
    expect(scopes).toContain('extension/src');
    expect(scopes).toContain('shared');
    expect(scopes).not.toContain('node_modules');
    expect(scopes).not.toContain('documents');
  });

  it('returns empty for a missing / empty workspace (fail-open)', () => {
    expect(decomposeScopes('/nonexistent-xyz', 3)).toEqual([]);
    expect(decomposeScopes('', 3)).toEqual([]);
    // numWorkers is a hint — scope count is driven by code roots found.
    expect(decomposeScopes(root, 0).length).toBeGreaterThan(0);
  });

  it('returns one scope per code root (workers cycle roles, no scope duplication)', () => {
    const scopes = decomposeScopes(root, 5);
    expect(scopes).toContain('backend/src');
    expect(scopes).toContain('extension/src');
    expect(scopes).toContain('shared');
    // More workers than roots does NOT duplicate scopes — the caller cycles roles.
    expect(scopes.length).toBeLessThanOrEqual(5);
  });

  it('buildDelegationPlan pairs each role with a narrow scope + focused task', () => {
    const plan = buildDelegationPlan(['dev-agent', 'qa-agent'], ['backend/src', 'extension/src'], 'review project');
    expect(plan).toHaveLength(2);
    expect(plan[0]!.role).toBe('dev-agent');
    expect(plan[0]!.scope).toBe('backend/src');
    expect(plan[0]!.task).toContain('backend/src');
    expect(plan[1]!.scope).toBe('extension/src');
  });

  it('buildDelegationPlan falls back to the whole task when no scope', () => {
    const plan = buildDelegationPlan(['dev-agent'], [], 'review project');
    expect(plan[0]!.scope).toBe('(whole task)');
    expect(plan[0]!.task).toBe('review project');
  });
});