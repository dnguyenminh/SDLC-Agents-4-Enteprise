/**
 * SA4E-445 — workload balancing tests (P3.5).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { resolveWorkloadBalance } from '../delegation-balance.js';

describe('resolveWorkloadBalance', () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-balance-'));
    fs.mkdirSync(path.join(root, 'backend', 'src'), { recursive: true });
    fs.mkdirSync(path.join(root, 'extension', 'src'), { recursive: true });
    fs.mkdirSync(path.join(root, 'shared'), { recursive: true });
    for (let i = 0; i < 3; i++) fs.writeFileSync(path.join(root, 'shared', `f${i}.ts`), 'x'.repeat(1000));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('parent takes one scope, workers take the rest (parallel split)', () => {
    const balance = resolveWorkloadBalance(root, ['backend/src', 'extension/src', 'shared'], 4000);
    expect(balance.parentScope).toBeDefined();
    expect(balance.workerScopes.length).toBe(2);
    expect(balance.workerScopes).not.toContain(balance.parentScope);
  });

  it('single scope → parent does it, no workers', () => {
    const balance = resolveWorkloadBalance(root, ['backend/src'], 4000);
    expect(balance.parentScope).toBe('backend/src');
    expect(balance.workerScopes).toEqual([]);
  });

  it('empty scopes → nothing to do', () => {
    const balance = resolveWorkloadBalance(root, [], 4000);
    expect(balance.parentScope).toBeUndefined();
    expect(balance.workerScopes).toEqual([]);
  });
});