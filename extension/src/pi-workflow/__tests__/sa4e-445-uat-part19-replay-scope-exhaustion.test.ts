/**
 * SA4E-445 PHẦN 19 — REPLAY of the single-file scope exhaustion (session `6b8fcb54`).
 *
 * THE MEASURED DEFECT:
 *   `computeRealFilesInScope()` asked `listScopeFiles()` for the files of the
 *   scope — but that helper walks a DIRECTORY. A scope that is ONE FILE
 *   (`backend/src/modules/pega/expression/ExprOperators.ts`) or a line-range
 *   of it (`…#L1-500`) made `readdirSync(<file>)` throw ⇒ the map held `[]`
 *   ⇒ `scopeExhausted` was ALWAYS false ⇒ Round 1 answered `FINDINGS: 0`
 *   after reading the file 100 % and still produced a NEUTRAL RETRY ⇒ Round 2
 *   re-read the WHOLE file (5 files ⇒ ~15 minutes burnt for nothing).
 *
 * The fixture is hermetic (a temp folder of the OS) — the assertions NEVER
 * depend on the real files of the repository (it changes over time).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { nextSpecFor } from '../peer/delegation-next-spec.js';
import { computeRealFilesInScope } from '../peer/delegation-budgeted-rounds.js';
import { getAgentRuns, resetAgentRuns } from '../peer/agent-runs.js';
import type { DelegateContext } from '../peer/delegation-context.js';
import type { WorkerSpec } from '../peer/delegation-types.js';
import type { ParallelWorkerResult } from '../peer/types.js';

const REL = 'backend/src/modules/pega/expression/ExprOperators.ts';
const SCOPE = REL;

/** The replayed worker result — the worker STOPPED normally (`stopReason: 'stop'`). */
interface ReplayResult extends ParallelWorkerResult {
  stopReason?: string;
}

let ws = '';

/** Write a file under the temp workspace (the parent folders are created). */
function write(rel: string, content = 'export const v = 1;\n'): void {
  const abs = path.join(ws, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

/** The worker spec of the replayed scope. */
function specOf(scope: string): WorkerSpec {
  return { role: 'sa-agent', title: `sa-agent → ${scope}`, task: 'review the scope', scope, attempt: 1 };
}

/** The clean report of the replayed worker (FINDINGS: 0 — a normal stop). */
function resultOf(scope: string): ReplayResult {
  return {
    workerId: 'child-1', role: 'sa-agent', title: `sa-agent → ${scope}`, status: 'fulfilled',
    output: 'FINDINGS: 0', evidenceIds: [], scope, attempt: 1, stopReason: 'stop',
  };
}

/** The delegate context of the replay (only the workspace root is used). */
function ctxOf(): DelegateContext {
  return { workspaceRoot: ws } as unknown as DelegateContext;
}

/** Register the files the worker really read under its scope. */
function recordRead(scope: string, files: string[]): void {
  const registry = getAgentRuns();
  registry.open({
    runId: 'replay-run-1', tabId: 'child-1', parentTabId: 'parent-1', role: 'sa-agent',
    scope, title: `sa-agent → ${scope}`, round: 1, attempt: 1, state: 'finished',
    startedAt: new Date().toISOString(), filesCovered: files,
  });
}

describe('SA4E-445 MỤC 2b — a ONE-FILE scope is exhausted when the file was read', () => {
  beforeEach(() => {
    ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-scope-'));
    resetAgentRuns();
  });
  afterEach(() => {
    fs.rmSync(ws, { recursive: true, force: true });
    resetAgentRuns();
  });

  it('MỤC 2b-1: an exhausted ONE-FILE scope is NOT retried (round 1)', () => {
    write(REL);
    recordRead(SCOPE, [REL]);
    const realFiles = new Map([[SCOPE, [REL]]]);
    const next = nextSpecFor(specOf(SCOPE), resultOf(SCOPE), 1, { realFilesInScope: realFiles });
    expect(next).toBeUndefined();
  });

  it('MỤC 2b-2: an exhausted ONE-FILE scope is NOT retried (round 2 either)', () => {
    write(REL);
    recordRead(SCOPE, [REL]);
    const realFiles = new Map([[SCOPE, [REL]]]);
    const next = nextSpecFor(specOf(SCOPE), resultOf(SCOPE), 2, { realFilesInScope: realFiles });
    expect(next).toBeUndefined();
  });

  it('MỤC 2b-3: a ONE-FILE scope that was NOT read is STILL retried', () => {
    write(REL);
    const realFiles = new Map([[SCOPE, [REL]]]);
    const next = nextSpecFor(specOf(SCOPE), resultOf(SCOPE), 1, { realFilesInScope: realFiles });
    expect(next).toBeDefined();
    expect(next!.scope).toBe(SCOPE);
  });

  it('MỤC 2b-4: computeRealFilesInScope maps a ONE-FILE scope to its relative POSIX path', () => {
    write(REL);
    const map = computeRealFilesInScope(ctxOf(), [specOf(SCOPE)]);
    expect(map.get(SCOPE)).toEqual([REL]);
    const file = map.get(SCOPE)![0]!;
    expect(file).not.toContain('\\');
    expect(file.startsWith('./')).toBe(false);
    expect(path.isAbsolute(file)).toBe(false);
  });

  it('MỤC 2b-5: a LINE-RANGE scope resolves to the FILE (the `#L..` suffix is dropped)', () => {
    write(REL);
    const map = computeRealFilesInScope(ctxOf(), [specOf(`${REL}#L1-500`)]);
    expect(map.get(`${REL}#L1-500`)).toEqual([REL]);
  });

  it('MỤC 2b-6: a scope that is a MISSING file stays fail-open ([] — no penalty)', () => {
    const map = computeRealFilesInScope(ctxOf(), [specOf('missing/none.ts')]);
    expect(map.get('missing/none.ts')).toEqual([]);
  });
});

describe('SA4E-445 MỤC 2b — a DIRECTORY scope keeps the OLD behaviour', () => {
  beforeEach(() => {
    ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-scope-'));
    resetAgentRuns();
  });
  afterEach(() => {
    fs.rmSync(ws, { recursive: true, force: true });
    resetAgentRuns();
  });

  it('MỤC 2b-7: a DIRECTORY scope with unread files left ⇒ neutral retry at round 1', () => {
    write('src/a.ts');
    write('src/b.ts');
    recordRead('src', ['src/a.ts']);
    const realFiles = new Map([['src', ['src/a.ts', 'src/b.ts']]]);
    const next = nextSpecFor(specOf('src'), resultOf('src'), 1, { realFilesInScope: realFiles });
    expect(next).toBeDefined();
    expect(next!.task).toContain('PREVIOUSLY READ');
    expect(next!.task).not.toContain('PREVIOUS ATTEMPT FAILED');
  });
});
