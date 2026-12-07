/**
 * SA4E-445 vá 4 (mục 2 + 5d) — REPLAY of the SCOPE LABEL defects.
 *
 * THE MEASURED DEFECTS:
 *   1. the task text rendered the raw scope string and appended a `/`:
 *      `Review ONLY "backend/src/modules/pega/expression#files=…/ExprOperators.ts,…/"`
 *      — the raw `#files=` list plus a trailing `/` after `.ts`;
 *   2. a single-file scope became `Review ONLY "…/analyzer-declare.ts/"` (a path
 *      that does not exist) and the `grep` default + the OUT_OF_SCOPE lock were
 *      DISABLED (the scope dir did not resolve) ⇒ the worker searched the whole
 *      repository.
 */
import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { buildDelegationPlan } from '../peer/delegation-scopes.js';
import { resolveAssignedScopeDir, createToolFeedbackExtension } from '../session-host/tool-feedback-extension.js';

const REPO = path.resolve(__dirname, '../../../..');
const FILE_SCOPE = 'backend/src/modules/pega/semantic/analyzer-declare.ts';
const BATCH_SCOPE =
  'backend/src/modules/pega/expression#files='
  + 'backend/src/modules/pega/expression/ExprOperators.ts,'
  + 'backend/src/modules/pega/expression/ExprNodeEvaluator.ts';

/** The task text of the plan of ONE scope. */
function taskOf(scope: string): string {
  const plan = buildDelegationPlan(['qa-agent'], [scope], 'review the module');
  return plan[0]?.task ?? '';
}

describe('SA4E-445 vá 4 (mục 2) — the task text of a scope is CLEAN', () => {
  it('a BATCH scope lists its files in the base folder (no raw #files= list)', () => {
    const task = taskOf(BATCH_SCOPE);
    expect(task).toContain('Review ONLY these 2 file(s) in "backend/src/modules/pega/expression"');
    expect(task).toContain('ExprOperators.ts, ExprNodeEvaluator.ts');
    expect(task).not.toContain('#files=');
    expect(task).not.toContain('.ts/');
  });

  it('a single FILE scope keeps its exact path (no trailing slash)', () => {
    const task = taskOf(FILE_SCOPE);
    expect(task).toContain(`Review ONLY "${FILE_SCOPE}"`);
    expect(task).not.toContain('analyzer-declare.ts/');
  });

  it('a FOLDER scope keeps the trailing slash (it means "inside")', () => {
    const task = taskOf('backend/src/modules/pega/expression');
    expect(task).toContain('Review ONLY "backend/src/modules/pega/expression/"');
  });
});

describe('SA4E-445 vá 4 (mục 5d) — a single-file scope keeps the scope guard', () => {
  it('the scope dir of a FILE scope is its directory (the guard stays ON)', () => {
    expect(resolveAssignedScopeDir(REPO, FILE_SCOPE)).toBe('backend/src/modules/pega/semantic');
  });

  it('the grep default of a FILE scope is its directory', () => {
    const h: Record<string, (e: any) => any> = {};
    const ext = createToolFeedbackExtension({ workspaceRoot: REPO, assignedScope: FILE_SCOPE });
    ext.factory({ on: (ev: string, fn: (e: any) => any) => { h[ev] = fn; return () => {}; } } as never);
    h.agent_start({});
    const input: Record<string, unknown> = { pattern: 'await' };
    h.tool_call({ toolName: 'grep', toolCallId: 'c-grep', input });
    expect(input.path).toBe('backend/src/modules/pega/semantic');
  });
});
