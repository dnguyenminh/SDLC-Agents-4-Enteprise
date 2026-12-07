/**
 * SA4E-445 PHẦN 11 (EE5..EE6) — the conclusion contract + the digest.
 *
 * The review that triggered this phase found 8 P1 groups on top of the 5 P0
 * groups (EE1..EE4, see `sa4e-445-uat-ee1-ee4.test.ts`). This file covers
 * the two groups that decide whether the compaction keeps the worker's OWN
 * grounded conclusions:
 *
 *   EE5 the conclusion directive and the parser disagreed (the worker's own
 *       conclusions could never be parsed) and the directive never reached
 *       the exploration prompt;
 *   EE6 the digest had no reasoning headroom and the citation scoring used a
 *       stateful `/g` regex.
 */
import { describe, it, expect } from 'vitest';
import {
  parseConclusions, parseConclusionLine, WORKER_CONCLUSION_DIRECTIVE,
} from '../peer/models/worker-conclusion.js';
import { buildInitialSpecs } from '../peer/delegation-specs.js';
import { sectionsOf } from '../peer/worker-compaction-block-sections.js';
import { summarizeWithLlm, MAX_DIGEST_OUTPUT_TOKENS } from '../peer/worker-compaction-llm.js';
import { heuristicSummary } from '../peer/worker-compaction-heuristic.js';
import { makeFixture, FIXTURE_FILE } from './helpers/sa4e-445-cc-fixtures.js';

// ── EE5 — the conclusion contract ───────────────────────────────────────────

describe('SA4E-445 EE5 — the conclusion directive and the parser agree', () => {
  it('parses the example lines of the directive itself', () => {
    const examples = WORKER_CONCLUSION_DIRECTIVE
      .split('\n')
      .filter((l) => l.startsWith('FINDING:') || l.startsWith('DECISION:'));
    expect(examples.length).toBeGreaterThanOrEqual(2);
    for (const line of examples) {
      const parsed = parseConclusionLine(line.replace('<file>:<line>', 'src/a.ts:12'));
      expect(parsed?.file_path).toBe('src/a.ts');
      expect(parsed?.line).toBe(12);
    }
  });

  it('tolerates the decorations a model adds (bullet, quotes, bold)', () => {
    // SA4E-445 PHẦN 12 (FF1): the path is asserted too — the old test only
    // checked the line number, so the broken `** src/a.ts` path passed.
    expect(parseConclusionLine('- FINDING: src/a.ts:3 — the value is hard-coded')?.file_path).toBe('src/a.ts');
    expect(parseConclusionLine('"FINDING: src/a.ts:3 — the value is hard-coded"')?.file_path).toBe('src/a.ts');
    expect(parseConclusionLine('**FINDING:** src/a.ts:3 — the value is hard-coded')?.file_path).toBe('src/a.ts');
    expect(parseConclusionLine('- FINDING: src/a.ts:3 — the value is hard-coded')?.line).toBe(3);
    expect(parseConclusionLine('"FINDING: src/a.ts:3 — the value is hard-coded"')?.line).toBe(3);
    expect(parseConclusionLine('**FINDING:** src/a.ts:3 — the value is hard-coded')?.line).toBe(3);
  });

  it('the worker TASK carries the conclusion note (the exploration reaches it)', () => {
    const spec = buildInitialSpecs('Review the auth module.', ['qa-agent'], ['e2e/src'])[0]!;
    expect(spec.task).toContain('FINDING: <file>:<line>');
  });
});

// ── EE5 — the trip-time block reads the THINKING ────────────────────────────

describe('SA4E-445 EE5 — the trip-time block finds the conclusions of the thinking', () => {
  it('uses the thinking when the result text is empty (the brake fired on a tool call)', () => {
    const fixture = makeFixture({ start: 1, end: 3 });
    try {
      const sections = sectionsOf({
        task: 'review the module', role: 'qa-agent',
        sessionId: fixture.sessionId, workspaceRoot: fixture.root,
        resultText: '', toolCalls: 3,
        thinking: `FINDING: ${FIXTURE_FILE}:2 — the return value is hard-coded`,
      });
      const decisions = sections.find((s) => s.title === 'Decisions');
      expect(decisions?.lines.join('\n')).toContain(FIXTURE_FILE);
      expect(decisions?.lines.join('\n')).not.toBe('(none yet)');
    } finally {
      fixture.cleanup();
    }
  });

  it('still parses the conclusions of the result text', () => {
    const fixture = makeFixture({ start: 1, end: 3 });
    try {
      const sections = sectionsOf({
        task: 'review the module', role: 'qa-agent',
        sessionId: fixture.sessionId, workspaceRoot: fixture.root,
        resultText: `FINDING: ${FIXTURE_FILE}:2 — the return value is hard-coded`,
        toolCalls: 3,
      });
      const decisions = sections.find((s) => s.title === 'Decisions');
      expect(decisions?.lines.join('\n')).toContain(FIXTURE_FILE);
    } finally {
      fixture.cleanup();
    }
  });
});

// ── the parser still rejects an uncited conclusion ─────────────────────────

describe('SA4E-445 EE5 — an uncited conclusion never enters the block', () => {
  it('drops a conclusion without a file:line citation', () => {
    expect(parseConclusionLine('FINDING: the code looks wrong somewhere')).toBeUndefined();
    expect(parseConclusions('FINDING: the code looks wrong somewhere')).toHaveLength(0);
  });
});

// ── EE6 — the digest ────────────────────────────────────────────────────────

describe('SA4E-445 EE6 — the digest has a reasoning headroom + the real files', () => {
  it('asks the LLM for MORE than the visible budget (the reasoning is extra)', async () => {
    const seen: number[] = [];
    const llm = {
      chat: async (_m: unknown, options?: { maxTokens?: number }) => {
        seen.push(options?.maxTokens ?? 0);
        return 'DECISIONS:\n- the value is hard-coded\nIMPORTANT CONTEXT:\n- src/thing.ts:2';
      },
    };
    await summarizeWithLlm(llm, { thinking: 'the value is hard-coded', task: 'review' });
    expect(seen[0]).toBeGreaterThan(MAX_DIGEST_OUTPUT_TOKENS);
  });

  it('scores EVERY sentence with a citation (the regex is not stateful)', () => {
    // The second citation sits EARLIER in its sentence than the first one —
    // with a global `/g` regex the `lastIndex` of the first match made the
    // second sentence score "no citation" and the sentence was dropped.
    const thinking = 'The value returned by src/a.ts:12 never leaves the session boundary. '
      + 'The promise created at src/b.ts:44 is never awaited by the caller.';
    const summary = heuristicSummary(thinking);
    expect(summary.decisions).toHaveLength(2);
  });
});
