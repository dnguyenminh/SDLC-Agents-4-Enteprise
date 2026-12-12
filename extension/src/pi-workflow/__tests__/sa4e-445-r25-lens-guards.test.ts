/**
 * SA4E-445 — the ROLE LENS stays a ROLE RULE (no benchmark answers).
 *
 * HISTORY: the r25 (F3/F4) wording added clauses that were a 1-1 recipe for
 * ONE benchmark defect each:
 *   - qa: "an await that can hang BEFORE the timeout/deadline check — a
 *     deadline checked AFTER it is too late" (the `interactions` bug);
 *   - dev: "an error CODE that contradicts the condition/message it reports"
 *     (the `expression` bug) and "a data/property list built from raw key
 *     prefixes that also swallows the object OWN metadata keys" (the
 *     `semantic` bug).
 * That is benchmark-overfitting: it leaks the expected answer into the
 * prompt instead of describing the ROLE ⇒ REVERTED on 2026-12-12 (user
 * decision), together with the `CHECKS:` ledger idea (F8) and the
 * worker-wide "thinking off" policy.
 *
 * WHAT STAYS (the general rules a reviewer owns):
 *   - GUARD paths + the exclusion (an await with NO timeout/deadline of its
 *     own is NOT a defect by itself — the r24 false positive);
 *   - the null-guard bar (the DECLARED TYPE must admit null/undefined);
 *   - the Screenplay semantics (Task = ACTION, Question = ASSERTION);
 *   - the dev lens: the plain bug classes + the reproducibility bar.
 *
 * Every proof below is REVERT-PROOF in both directions: undoing a general
 * rule fails the test, and RE-ADDING an overfitted clause fails it too.
 */
import { describe, expect, it } from 'vitest';
import { buildRoleGuidanceBlock } from '../peer/role-guidance.js';
import { ROLE_GUIDANCE } from '../peer/role-guidance-data.js';
import { buildInitialSpecs } from '../peer/delegation-specs.js';
import { generateSubagentBrief } from '../peer/subagent-prompt.js';
import { buildLeafWorkerSystemPrompt, LEAF_WORKER_PREAMBLE } from '../peer/leaf-worker-prompt.js';

/** The 16K leaf loadout budget (`systemPrompt + tools + user#1`). */
const LEAF_BUDGET_CHARS = 8400;
/** The measured static context of a 16K leaf worker (real transcript). */
const PROJECT_CONTEXT_CHARS = 266;
const CWD_CHARS = 54;
const TOOL_SCHEMA_CHARS = 4350;

describe('SA4E-445 — the qa lens keeps the GENERAL rules', () => {
  const lens = buildRoleGuidanceBlock('qa-agent', { toolPolicyFollows: true });

  it('keeps the GUARD-path vocabulary', () => {
    expect(lens).toContain('GUARD paths');
    expect(lens).toContain('timeout/deadline');
  });

  it('states the exclusion: an await with NO timeout/deadline is NOT a defect', () => {
    expect(lens).toContain('an await with NO timeout/deadline of its own is NOT a defect by itself');
  });

  it('names the guard defect in general terms (no 1-1 recipe)', () => {
    expect(lens).toContain('an await that can block past its deadline');
  });

  it('no longer contains the OLD broad wording that produced the false positive', () => {
    expect(lens).not.toContain('an await with no timeout/deadline —');
  });

  it('keeps the OTHER pinned qa clauses (the fix is not a regression)', () => {
    expect(lens).toContain('the exact trigger');
    expect(lens).toContain('the observable wrong behaviour');
    expect(lens).toContain('report FINDINGS: 0');
    expect(lens).toContain('A null-guard defect needs the declared TYPE that admits null/undefined');
  });
});

describe('SA4E-445 — the lens carries NO benchmark recipe', () => {
  const qa = buildRoleGuidanceBlock('qa-agent', { toolPolicyFollows: true });
  const dev = buildRoleGuidanceBlock('dev-agent', { toolPolicyFollows: true });

  it('the qa lens does NOT encode the await-ordering recipe', () => {
    expect(qa).not.toContain('an await that can hang BEFORE the timeout/deadline check');
    expect(qa).not.toContain('a deadline checked AFTER it is too late');
  });

  it('the dev lens does NOT encode the two bug-class recipes', () => {
    expect(dev).not.toContain('an error CODE that contradicts the condition/message it reports');
    expect(dev).not.toContain('a data/property list built from raw key prefixes');
  });

  it('the dev lens keeps the plain bug classes and the reproducibility bar', () => {
    expect(dev).toContain('concrete bugs: logic errors');
    expect(dev).toContain('code-standard breaks');
    expect(dev).toContain('a reproducible symptom');
  });

  it('names NO concrete file path or line of the golden bugs (role rule, not answer)', () => {
    for (const leak of ['ExprOperators.ts', 'analyzer-declare.ts', 'DIVISION_BY_ZERO', 'pyExpression']) {
      expect(qa).not.toContain(leak);
      expect(dev).not.toContain(leak);
    }
  });
});

describe('SA4E-445 — the lens budget stays GREEN', () => {
  it('the 16K leaf loadout stays inside the PINNED 8.400-char budget', async () => {
    const spec = buildInitialSpecs('Review the auth module.', ['qa-agent'], ['e2e/src'])[0]!;
    const brief = await generateSubagentBrief(undefined, { role: 'qa-agent', task: spec.task });
    const sections = LEAF_WORKER_PREAMBLE.length
      + buildLeafWorkerSystemPrompt('/ws', 'qa-agent').length
      + PROJECT_CONTEXT_CHARS + CWD_CHARS;
    expect(sections + TOOL_SCHEMA_CHARS + brief.length).toBeLessThanOrEqual(LEAF_BUDGET_CHARS);
  });

  it('every role lens block stays inside ONE prompt chunk (≤ 950 chars)', () => {
    for (const role of Object.keys(ROLE_GUIDANCE)) {
      expect(buildRoleGuidanceBlock(role).length).toBeLessThanOrEqual(950);
    }
  });

  it('the qa runtime-check rule still reaches the qa-agent ONLY', () => {
    const qa = buildInitialSpecs('task', ['qa-agent'])[0]!.task;
    const dev = buildInitialSpecs('task', ['dev-agent'])[0]!.task;
    expect(qa).toMatch(/GUARD paths/);
    expect(qa).toMatch(/timeout\/deadline/);
    expect(dev).not.toMatch(/GUARD paths/);
    expect(dev).not.toMatch(/report FINDINGS: 0/);
  });
});
