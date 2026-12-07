/**
 * SA4E-445 fix #9 (e) — the FINDING budget condenses the report with ONE turn.
 *
 * (Split out of `worker-budget-enforcement.test.ts` — the file grew past the
 * 200-line repo standard. The concern is the finding budget, the time/file
 * budgets stay in the original file.)
 *
 * FAIL-SAFE: a valid finding is never dropped, truncated or downgraded — a
 * condensation that would lose a finding or a verdict is rejected and the
 * ORIGINAL report is kept.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { runWorkerWorkLoop } from '../worker-work-loop.js';
import { resetPeerStopped } from '../peer-stop.js';
import { hostOf, tool, WS } from './helpers/sa4e-445-worker-budget-fixtures.js';

const CONDENSE_MARK = 'ADDITIONAL VERIFIED FINDINGS:';

/** A report with N table rows (the shape the finding decomposer understands). */
const reportOf = (rows: string[]): string => [
  '# Security Report',
  '| # | Finding | File:Line |',
  ...rows.map((r, i) => `| ${i + 1} | ${r} |`),
].join('\n');

describe('fix #9 (e) — the finding budget condenses the report with ONE turn', () => {
  const rows = [
    '[CONFIRMED] JWT not verified | backend/src/a.ts:10',
    '[REFUTED] Missing CSRF | backend/src/b.ts:5',
    '[CORRECTED] SQL injection | backend/src/c.ts:7',
    '[CONFIRMED] Path traversal | backend/src/d.ts:9',
    '[REFUTED] Open redirect | backend/src/e.ts:11',
  ];
  const condensed = [
    '# Security Report',
    '| 1 | [CONFIRMED] JWT not verified | backend/src/a.ts:10 |',
    '| 2 | [REFUTED] Missing CSRF | backend/src/b.ts:5 |',
    '| 3 | [CORRECTED] SQL injection | backend/src/c.ts:7 |',
    `${CONDENSE_MARK} [CONFIRMED] Path traversal — backend/src/d.ts:9; [REFUTED] Open redirect — backend/src/e.ts:11`,
  ].join('\n');

  beforeEach(() => { resetPeerStopped(); });
  afterEach(() => { resetPeerStopped(); });

  it('runs exactly ONE condensation turn and keeps EVERY finding and verdict', async () => {
    process.env.SDLC_WORKER_MAX_FINDINGS = '3';
    const promptTurn = vi.fn(async () => ({ text: condensed, toolCalls: [] }));
    const first = { text: reportOf(rows), toolCalls: [tool('backend/src/a.ts'), tool('backend/src/b.ts'), tool('backend/src/c.ts')] };

    const result = await runWorkerWorkLoop(
      hostOf(promptTurn), first, { turnOrigin: 'peer' }, undefined, undefined,
      { sessionId: 'w-findings', workspaceRoot: WS },
    );

    expect(promptTurn).toHaveBeenCalledTimes(1);
    expect(promptTurn.mock.calls[0]![0] as string).toContain(CONDENSE_MARK);
    expect(result.text).toContain('WORKER BUDGET: reported 5 findings (cap 3); 2 additional findings kept under ADDITIONAL VERIFIED FINDINGS.');
    // FAIL-SAFE: no finding and no verdict may be lost.
    for (const file of ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts']) {
      expect(result.text).toContain(`backend/src/${file}`);
    }
    expect(result.text.match(/\[CONFIRMED\]/g)).toHaveLength(2);
    expect(result.text.match(/\[REFUTED\]/g)).toHaveLength(2);
    expect(result.text.match(/\[CORRECTED\]/g)).toHaveLength(1);
  });

  it('does NOT condense a report that is within the budget (no extra model call)', async () => {
    const promptTurn = vi.fn(async () => ({ text: 'unused', toolCalls: [] }));
    const first = {
      text: reportOf(rows.slice(0, 3)),
      toolCalls: [tool('backend/src/a.ts'), tool('backend/src/b.ts'), tool('backend/src/c.ts')],
    };

    const result = await runWorkerWorkLoop(
      hostOf(promptTurn), first, { turnOrigin: 'peer' }, undefined, undefined,
      { sessionId: 'w-findings-ok', workspaceRoot: WS },
    );

    expect(promptTurn).not.toHaveBeenCalled();
    expect(result.text).not.toContain('WORKER BUDGET');
    expect(result.text).toContain('backend/src/a.ts');
  });

  it('keeps the ORIGINAL report when the condensation would drop a finding', async () => {
    process.env.SDLC_WORKER_MAX_FINDINGS = '3';
    const promptTurn = vi.fn(async () => ({
      text: '# Security Report\n| 1 | [CONFIRMED] JWT not verified | backend/src/a.ts:10 |',
      toolCalls: [],
    }));
    const first = { text: reportOf(rows), toolCalls: [tool('backend/src/a.ts'), tool('backend/src/b.ts'), tool('backend/src/c.ts')] };

    const result = await runWorkerWorkLoop(
      hostOf(promptTurn), first, { turnOrigin: 'peer' }, undefined, undefined,
      { sessionId: 'w-findings-fail', workspaceRoot: WS },
    );

    expect(promptTurn).toHaveBeenCalledTimes(1);
    expect(result.text).toContain('report kept intact');
    // Every original finding survives.
    for (const file of ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts']) {
      expect(result.text).toContain(`backend/src/${file}`);
    }
    expect(result.text.match(/\[REFUTED\]/g)).toHaveLength(2);
  });

  it('keeps the ORIGINAL report when the condensation would drop the findings sentinel', async () => {
    process.env.SDLC_WORKER_MAX_FINDINGS = '3';
    const promptTurn = vi.fn(async () => ({ text: condensed, toolCalls: [] }));
    const withSentinel = `${reportOf(rows)}\n\nFINDINGS: 5`;
    const first = { text: withSentinel, toolCalls: [tool('backend/src/a.ts'), tool('backend/src/b.ts'), tool('backend/src/c.ts')] };

    const result = await runWorkerWorkLoop(
      hostOf(promptTurn), first, { turnOrigin: 'peer' }, undefined, undefined,
      { sessionId: 'w-findings-sentinel', workspaceRoot: WS },
    );

    expect(promptTurn).toHaveBeenCalledTimes(1);
    expect(result.text).toContain('report kept intact');
    expect(result.text).toContain('FINDINGS: 5');
  });
});
