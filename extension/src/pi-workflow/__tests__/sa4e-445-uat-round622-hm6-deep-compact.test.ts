/**
 * SA4E-445 Vòng 6.2.2 (HM6 — DEEP COMPACT CONTEXT) — the acceptance suite.
 *
 * The 15 acceptance criteria of the brief (AC-1 .. AC-15) — one `it` per AC
 * (the ids are in the test names ⇒ the mutation proof can name the target).
 *
 * THE MEASURED DEFECTS THIS SUITE PINS:
 *   - the block was squeezed by a hard-coded 1.600-chars cap (AC-1/AC-12);
 *   - the digest prompt spoke a 2-section language while the block shows 7
 *     (AC-7);
 *   - the 5 host-grounded sections could be replaced by the model (AC-9);
 *   - `Important Context` was `(none yet)` in 67 % of the real blocks — the
 *     failed tool calls of the ledger were nowhere (AC-10/AC-11).
 */
import { describe, expect, it } from 'vitest';
import { compactionSectionSkeleton } from '../../shared/compaction-sections.js';
import { buildSummarizationPromptText } from '../../chat/compact/CompactService/ops.js';
import { buildSummarizationPrompt } from '../../pi-agent/summarizer.js';
import { compactionBlockBudget, sectionBudgets } from '../peer/worker-compaction-block-budget.js';
import { parseCompactionSummary, sectionsOf as summarySectionsOf } from '../peer/models/compaction-summary.js';
import { sectionsOf } from '../peer/worker-compaction-block-sections.js';
import { buildWorkerCompactionBlock } from '../peer/worker-context-compaction-block.js';
import { buildDigestPrompt, DIGEST_TIMEOUT_MS, MAX_DIGEST_OUTPUT_TOKENS } from '../peer/worker-compaction-llm.js';
import { ledgerErrorLines } from '../peer/worker-compaction-context-errors.js';
import { buildCompactionDigest } from '../peer/worker-compaction-digest.js';
import { GOLDEN_CHAT_PROMPT, GOLDEN_HISTORY, GOLDEN_MESSAGES, GOLDEN_PI_PROMPT } from './helpers/sa4e-445-hm6-golden.js';
import {
  failedRead, makeWorkspace, okRead, richSummary, sectionOf, writeLedger,
} from './helpers/sa4e-445-hm6-fixtures.js';

const NEW_FRAME = [
  '## Objective', '- the goal', '## Requirements', '- must cite file:line',
  '## Decisions', '- chose X', '## Work State', '### Completed', '- did Y',
  '### Active', '- doing Z', '### Blocked', '- none', '## Next Move', '- next',
  '## Relevant Files', '- src/a.ts', '## Important Context', '- fact',
].join('\n');

describe('SA4E-445 HM6 — AC-1/AC-2 — the budget of the block', () => {
  it('(AC-1) the budget follows the REAL context window', () => {
    expect(compactionBlockBudget(undefined)).toBe(4000);
    expect(compactionBlockBudget(16384)).toBe(4000);
    expect(compactionBlockBudget(4096)).toBe(2150);
    expect(compactionBlockBudget(2048)).toBe(1075);
  });

  it('(AC-2) the seven sections share the budget by their weight', () => {
    const budgets = sectionBudgets(4000);
    expect(Object.keys(budgets)).toHaveLength(7);
    expect(Object.values(budgets).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(4000);
    expect(budgets['Decisions']).toBeGreaterThanOrEqual(budgets['Requirements'] ?? 0);
    expect(budgets['Decisions']).toBe(1000);
    expect(budgets['Important Context']).toBe(800);
  });
});

describe('SA4E-445 HM6 — AC-3..AC-6 — the parser of the digest', () => {
  it('(AC-3) reads the NEW 7-section frame (with the Work State buckets)', () => {
    const parsed = parseCompactionSummary(NEW_FRAME);
    expect(parsed.sections.objective).toEqual(['the goal']);
    expect(parsed.sections.completed).toEqual(['did Y']);
    expect(parsed.sections.active).toEqual(['doing Z']);
    expect(parsed.sections.blocked).toEqual(['none']);
    expect(parsed.sections.nextMove).toEqual(['next']);
  });

  it('(AC-4) does NOT depend on the order of the headers', () => {
    const parsed = parseCompactionSummary('IMPORTANT CONTEXT:\n- a fact\nDECISIONS:\n- a conclusion');
    expect(parsed.decisions).toContain('a conclusion');
    expect(parsed.context).toContain('a fact');
  });

  it('(AC-5) reads the OLD flat format (backward compatible)', () => {
    const parsed = parseCompactionSummary('DECISIONS:\n- old conclusion\nIMPORTANT CONTEXT:\n- old fact');
    expect(parsed.decisions).toEqual(['old conclusion']);
    expect(parsed.context).toEqual(['old fact']);
  });

  it('(AC-6) a plain sentence is NOT a header (the FF4 fix survives)', () => {
    const parsed = parseCompactionSummary('IMPORTANT CONTEXT:\nDecisions in src/a.ts:10 are not persisted.\nDECISIONS:\n- real');
    expect(parsed.context.join(' ')).toContain('Decisions in src/a.ts:10 are not persisted.');
    expect(parsed.decisions).toContain('real');
  });
});

describe('SA4E-445 HM6 — AC-7/AC-8 — the prompts', () => {
  it('(AC-7) the digest prompt carries the SHARED skeleton (no copy)', () => {
    const prompt = buildDigestPrompt({ thinking: 'the reasoning', task: 'qa review', toolCalls: 3 });
    for (const line of compactionSectionSkeleton()) expect(prompt).toContain(line);
    expect(prompt).toContain('FAILED TOOL CALLS:');
    expect(prompt).toContain('EVIDENCE GAPS:');
  });

  it('(AC-8) the two chat prompts are BYTE-IDENTICAL to the pre-refactor output', () => {
    expect(buildSummarizationPromptText(GOLDEN_HISTORY)).toBe(GOLDEN_CHAT_PROMPT);
    expect(buildSummarizationPrompt(GOLDEN_MESSAGES)).toBe(GOLDEN_PI_PROMPT);
  });
});

describe('SA4E-445 HM6 — AC-9 — the host lines are never replaced', () => {
  it('(AC-9) the LLM lines are APPENDED and the Next Move contract is LAST', () => {
    const ws = makeWorkspace();
    try {
      const sections = sectionsOf({
        task: 'YOUR NARROW SCOPE: src', role: 'qa-agent', sessionId: ws.sessionId,
        workspaceRoot: ws.root, resultText: '', toolCalls: 1,
        summary: richSummary(),
      });
      const objective = sections.find((s) => s.title === 'Objective');
      const nextMove = sections.find((s) => s.title === 'Next Move');
      expect(objective?.lines[0]).toContain('YOUR NARROW SCOPE');
      expect(objective?.lines.length).toBeGreaterThan(1);
      expect(nextMove?.lines[nextMove.lines.length - 1]).toContain('do NOT re-read the files above');
    } finally { ws.cleanup(); }
  });
});

describe('SA4E-445 HM6 — AC-10/AC-11 — Important Context reads the ledger', () => {
  it('(AC-10) the failed tool calls of the ledger reach the block', () => {
    const ws = makeWorkspace();
    try {
      writeLedger(ws.root, ws.sessionId, [okRead('ok', 'src/a.ts', ws.root), failedRead('bad', 'src/ghost.ts')]);
      const block = buildWorkerCompactionBlock({
        task: 'YOUR NARROW SCOPE: src', role: 'qa-agent', sessionId: ws.sessionId,
        workspaceRoot: ws.root, resultText: '', toolCalls: 2,
      });
      expect(sectionOf(block, 'Important Context')).toContain('src/ghost.ts');
      expect(sectionOf(block, 'Important Context')).not.toContain('(none yet)');
    } finally { ws.cleanup(); }
  });

  it('(AC-11) the error lines are capped (5 lines / 400 chars) and deduped', () => {
    const ws = makeWorkspace();
    try {
      const entries = Array.from({ length: 8 }, (_, i) => failedRead(`e${i}`, `src/ghost${i}.ts`));
      writeLedger(ws.root, ws.sessionId, [...entries, failedRead('dup', 'src/ghost0.ts')]);
      const lines = ledgerErrorLines(ws.sessionId, ws.root);
      expect(lines.length).toBe(5);
      expect(lines.join('\n').length).toBeLessThanOrEqual(400);
      expect(lines.filter((l) => l.includes('src/ghost0.ts')).length).toBe(1);
    } finally { ws.cleanup(); }
  });
});

describe('SA4E-445 HM6 — AC-12/AC-13 — the budget has an effect', () => {
  it('(AC-12) a rich block is LONGER than the old 1.600 cap and fits the budget', () => {
    const ws = makeWorkspace();
    try {
      writeLedger(ws.root, ws.sessionId, [okRead('ok', 'src/a.ts', ws.root)]);
      const block = buildWorkerCompactionBlock({
        task: 'YOUR NARROW SCOPE: src', role: 'qa-agent', sessionId: ws.sessionId,
        workspaceRoot: ws.root, resultText: '', toolCalls: 9, summary: richSummary(),
      });
      expect(block.length).toBeGreaterThan(1600);
      expect(block.length).toBeLessThanOrEqual(4000);
    } finally { ws.cleanup(); }
  });

  it('(AC-13) the digest budget is 2000 tokens / 60 s (dot 8.7.15: full-depth like OpenCode)', () => {
    // HM6 reverted 900 → 600 (the local 16K leaf measurement). dot 8.7.15
    // raises 600 → 2000: on a 128K window the COMPLETE sections (Work State
    // ×3 + every fact) need ~6–7K chars ≈ 2.000 tokens — what the OpenCode
    // main compaction produced live (6.9K out). The 60 s timeout still bounds.
    expect(MAX_DIGEST_OUTPUT_TOKENS).toBe(2000);
    // The timeout bills only the GENERATION (the signal is inside digestCall).
    expect(DIGEST_TIMEOUT_MS).toBe(60_000);
  });
});

describe('SA4E-445 HM6 — AC-14/AC-15 — the fail-open + the model', () => {
  it('(AC-14) a broken LLM still yields the heuristic digest', async () => {
    const llm = { chat: async () => { throw new Error('provider down'); } };
    const digest = await buildCompactionDigest(llm, {
      thinking: 'The timeout path of src/a.ts:23 has no test anywhere, which is a coverage gap.',
    });
    expect(digest.source).toBe('heuristic');
    expect(digest.decisions.length).toBeGreaterThan(0);
  });

  it('(AC-15) sectionsOf ALWAYS returns the twelve buckets', () => {
    const empty = summarySectionsOf(undefined);
    // 9 at HM6 + deadEnds / alreadyRun (fix #3) + roleBoundaries (fix #8) = 12 (emptySections()).
    expect(Object.keys(empty)).toHaveLength(12);
    expect(Object.values(empty).every((v) => Array.isArray(v))).toBe(true);
    const legacy = summarySectionsOf({ decisions: ['d'], context: ['c'], source: 'heuristic' });
    expect(legacy.decisions).toEqual(['d']);
    expect(legacy.importantContext).toEqual(['c']);
    expect(legacy.objective).toEqual([]);
  });
});
