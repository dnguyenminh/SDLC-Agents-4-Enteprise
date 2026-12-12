/**
 * SA4E-445 — the Pre-UAT Gate: round 2 of the FALSE-PASS hunt (run `4aff80cd`).
 *
 * LIVE EVIDENCE (the real artifacts of the E2E run #5 `4aff80cd`, NOT a theory):
 * the worker report `findings/qa-agent-…-r1-9c73ab0c.md` STARTS with
 * `FINDINGS: 0`, lists 23 findings and ENDS with `FINDINGS: 15` — and the index
 * row still carried `[SYSTEM-CHECK NO-FINDINGS — worker reported 0 defects]`
 * while `declaredCount` was 15 ⇒ a CONTRADICTORY label (the opposite of the
 * truth) produced by the OLD rule (ANY line matching `FINDINGS: 0`).
 *
 * THE TWO CONTRACTS THIS SUITE PINS
 *   P1 — `declaresNoFindings` reads the LAST sentinel (ONE source of truth with
 *        `declaredFindingsCount`): a report that ends with `FINDINGS: 15` is
 *        NOT a no-findings report (and MUST NOT be stamped as one);
 *   AUTO-GATE — the E2E runner runs the Pre-UAT gate BY ITSELF and propagates
 *        its exit code (0 READY · 1 CODE FAIL · 2 ENV INVALID).
 *
 * MUTATION PROOF: revert each rule ⇒ the matching test FAILS.
 */
import { describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { declaresNoFindings } from '../peer/finding-verify-verdict.js';
import { verifyFinding, formatCheck } from '../peer/finding-verify-run.js';

/** The spawn calls the runner made (the scorecard + the gate). */
const calls = vi.hoisted(() => ({ list: [] as string[], gateStatus: 1 }));

vi.mock('node:child_process', () => ({
  spawn: vi.fn(),
  spawnSync: vi.fn((_cmd: string, args: string[]) => {
    const joined = (args ?? []).join(' ');
    calls.list.push(joined);
    const status = joined.includes('live-e2e-gate.mjs') ? calls.gateStatus : 0;
    return { status, stdout: '', stderr: '' };
  }),
}));

const runner = await import('../../../../scripts/uat/tier2-live-llm-e2e.mjs');

describe('SA4E-445 — round 2: the worker report sentinel (one source of truth)', () => {
  const contradictory = [
    'FINDINGS: 0',
    '',
    'FINDING: e2e/src/screenplay/interactions/WaitForText.ts — line 20 — symptom: no timeout handling.',
    'FINDING: e2e/src/screenplay/interactions/WaitForText.ts — line 23 — symptom: unhandled error.',
    'FINDINGS: 15',
  ].join('\n');

  it('does NOT call a report with a trailing "FINDINGS: 15" a no-findings report', () => {
    expect(declaresNoFindings(contradictory)).toBe(false);
  });

  it('still calls a report that ENDS with "FINDINGS: 0" a no-findings report', () => {
    expect(declaresNoFindings('Checked foo.ts.\nFINDINGS: 0')).toBe(true);
  });

  it('does NOT stamp [SYSTEM-CHECK NO-FINDINGS] on the contradictory report', () => {
    const v = verifyFinding(contradictory, fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-fp2-v-')));
    expect(v.noFindings).toBeUndefined();
    expect(formatCheck(v)).not.toContain('NO-FINDINGS');
  });
});

describe('SA4E-445 — round 2: the runner runs the gate by itself', () => {
  it('exposes the argv of the gate call', () => {
    expect(typeof runner.gateArgs).toBe('function');
    const argv = runner.gateArgs({ coordTabId: 'tab-1', mode: 'full', prev: 'p.json', tag: 't' }, 'out.json');
    expect(argv.join(' ')).toContain('live-e2e-gate.mjs');
    expect(argv).toContain('--mode');
    expect(argv).toContain('full');
    expect(argv).toContain('--prev');
    expect(argv).toContain('--out');
  });

  it('propagates the verdict of the gate (1 = CODE FAIL)', () => {
    calls.gateStatus = 1;
    expect(runFinish(1)).toBe(1);
  });

  it('propagates the verdict of the gate (2 = ENV INVALID)', () => {
    calls.gateStatus = 2;
    expect(runFinish(2)).toBe(2);
  });

  it('propagates the verdict of the gate (0 = READY)', () => {
    calls.gateStatus = 0;
    expect(runFinish(0)).toBe(0);
  });

  it('runs the gate AFTER the scorecard of the run', () => {
    calls.gateStatus = 0;
    calls.list.length = 0;
    runFinish(0);
    const scoreIdx = calls.list.findIndex((c) => c.includes('uat-scorecard.mjs'));
    const gateIdx = calls.list.findIndex((c) => c.includes('live-e2e-gate.mjs'));
    expect(scoreIdx).toBeGreaterThanOrEqual(0);
    expect(gateIdx).toBeGreaterThan(scoreIdx);
  });

  it('SA4E-445 vòng 4: the RESOLVED prev reaches the gate (the regression group must NOT be skipped)', () => {
    // `--prev` was NOT given (args.prev = null) but `defaultPrev()` resolved
    // `scorecard-best.json` ⇒ the gate MUST measure against the SAME baseline.
    // Without it the gate silently skips the whole regression group
    // (`REG … SKIPPED — not applicable` ⇒ pass) — a false-PASS.
    calls.gateStatus = 0;
    calls.list.length = 0;
    runFinishWithPrev('scorecard-best.json');
    const gateCall = calls.list.find((c) => c.includes('live-e2e-gate.mjs'));
    expect(gateCall).toBeDefined();
    expect(gateCall).toContain('--prev scorecard-best.json');
  });
});

/** Run the runner's `finishRun` against a fake run (the spawns are mocked). */
function runFinish(gateStatus: number): number {
  calls.gateStatus = gateStatus;
  return runFinishWithPrev(null, gateStatus);
}

/** The same, but with the RESOLVED `prev` of the runner (the 7th argument). */
function runFinishWithPrev(prev: string | null, gateStatus = 0): number {
  calls.gateStatus = gateStatus;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-fp2-run-'));
  const paths = {
    entryManifest: path.join(dir, 'entry.json'),
    runFile: path.join(dir, 'run.json'),
    outFile: path.join(dir, 'scorecard.json'),
  };
  fs.writeFileSync(paths.entryManifest, JSON.stringify({
    startedAt: '2026-12-05T23:00:00.000Z', finishedAt: '2026-12-05T23:10:00.000Z',
    durationSec: 600, workerCount: 4, timedOut: false,
  }), 'utf8');
  const args = { mode: 'full', tag: 't', coordTabId: 'tab-1', prev: null };
  return runner.finishRun(args, paths as never, 'tab-1', { model: 'test' } as never, 'http://mcp', prev, 0);
}
