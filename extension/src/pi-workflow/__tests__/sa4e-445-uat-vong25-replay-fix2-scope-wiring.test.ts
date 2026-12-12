/**
 * SA4E-445 vá 4 (P1) — REPLAY of the DEAD-WIRED scope label.
 *
 * THE MEASURED DEFECT: `scopeTaskText` cleaned the scope of the PLAN, but the
 * prompt that reaches the worker is built by `buildWorkerTask` /
 * `buildRetryTask` — they rendered the RAW scope string:
 *
 *   YOUR NARROW SCOPE: "backend/src/modules/pega/expression#files=backend/src/
 *   modules/pega/expression/ExprOperators.ts,backend/src/modules/pega/
 *   expression/ExprNodeEvaluator.ts" — review ONLY this area.
 *
 * The worker therefore still saw the technical batch syntax (`#files=…`).
 *
 * THE FIX: `formatScopeLabel` renders the BASE DIR + the BASENAMES; the
 * `spec.scope` itself keeps the raw string (the ownership / registry key must
 * not change).
 */
import { describe, it, expect } from 'vitest';
import { buildInitialSpecs, buildRetrySpec } from '../peer/delegation-specs.js';

/** The batch scope of the replay (the real files of this repository). */
const BATCH_SCOPE =
  'backend/src/modules/pega/expression#files='
  + 'backend/src/modules/pega/expression/ExprOperators.ts,'
  + 'backend/src/modules/pega/expression/ExprNodeEvaluator.ts';

/** The line of a task that carries the scope. */
function scopeLine(task: string, prefix: string): string {
  return task.split('\n').find((l) => l.startsWith(prefix)) ?? '';
}

describe('SA4E-445 vá 4 (P1) — the clean scope label reaches the worker prompt', () => {
  it('the initial task shows the base dir + the basenames (no #files=)', () => {
    const spec = buildInitialSpecs('review', ['dev-agent'], [BATCH_SCOPE])[0]!;
    expect(spec.scope).toBe(BATCH_SCOPE);
    const line = scopeLine(spec.task, 'YOUR NARROW SCOPE:');
    expect(line).toContain('backend/src/modules/pega/expression');
    expect(line).toContain('ExprOperators.ts');
    expect(line).toContain('ExprNodeEvaluator.ts');
    expect(line).not.toContain('#files=');
    expect(line).not.toContain('.ts/');
  });

  it('the retry task shows the clean scope too (the raw scope stays the key)', () => {
    const spec = buildInitialSpecs('review', ['dev-agent'], [BATCH_SCOPE])[0]!;
    const retry = buildRetrySpec(spec, 'the worker hit the context ceiling', {});
    expect(retry.scope).toBe(BATCH_SCOPE);
    const line = scopeLine(retry.task, 'NARROWED SCOPE:');
    expect(line).toContain('backend/src/modules/pega/expression');
    expect(line).toContain('ExprOperators.ts');
    expect(line).not.toContain('#files=');
  });
});
