/**
 * SA4E-454 M2 (bit H4) — the Line-Coverage Gate and the strict-mode spot
 * checker unit suite.
 *
 * The coverage gate merges the [lineStart, lineEnd] intervals of the session
 * + worker ledgers and labels a WHOLE-FILE claim over a file whose covered
 * ratio is under 80%. The strict spot checker gives a clean `FINDINGS: 0`
 * sensitive scope ONE independent checker (max 2 per session, strict only).
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { downgradePartialReadClaims, partialReadNote } from '../peer/report-coverage-proof-pass.js';
import { nextSpecFor } from '../peer/delegation-next-spec.js';
import { isSensitiveScope, STRICT_SPOT_CHECK_LIMIT } from '../peer/delegation-strict-spotcheck.js';
import { getAgentRuns, resetAgentRuns } from '../peer/agent-runs.js';
import { emptyLedger, loadLedger, recordToolResult, saveLedger } from '../peer/evidence-ledger.js';

const state = vi.hoisted(() => ({ mode: 'balanced' as 'fast' | 'balanced' | 'strict' }));

vi.mock('../../config/harness-settings.js', () => ({
  getVerificationMode: () => state.mode,
  getAutoDelegateMode: () => 'auto',
  getThinkingCapChars: () => 0,
  readHarnessSettings: () => ({ autoDelegate: 'auto', verificationMode: state.mode, thinkingCapChars: 0 }),
}));

const tmpDirs: string[] = [];

/** A temp workspace with its own .pi sessions tree. */
function makeWorkspace(prefix: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`));
  tmpDirs.push(root);
  return root;
}

/** A file of `count` numbered lines. */
function writeNumberedLines(root: string, rel: string, count: number): string {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const body = Array.from({ length: count }, (_, i) => `line ${i + 1}`).join('\n');
  fs.writeFileSync(abs, `${body}\n`, 'utf8');
  return rel;
}

/** Record ONE verified read range into a session's on-disk ledger. */
function recordRead(root: string, sessionId: string, file: string, start: number, end: number): void {
  const ledger = loadLedger(sessionId, root);
  recordToolResult(ledger, { phase: 'end', id: `r-${start}`, name: 'read_code_block', args: { file_path: file, start_line: start, end_line: end }, result: 'line content', isError: false }, root);
  saveLedger(ledger);
}

afterEach(() => {
  resetAgentRuns();
  state.mode = 'balanced';
  while (tmpDirs.length) fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

describe('SA4E-454 M2 H4 — the Line-Coverage Gate unit', () => {
  it('a narrow citation and a proposal are never labelled; the marker carries M/N (P%)', () => {
    const root = makeWorkspace('sa4e454-h4-unit');
    writeNumberedLines(root, 'src/big.ts', 200);
    const lines = [
      '- src/big.ts:15-25 — the bug is here (narrow read).',
      '- Nên kiểm tra toàn bộ file src/big.ts.',
      '- Đã đọc toàn bộ src/big.ts.',
    ];
    const out = [...lines];
    expect(downgradePartialReadClaims(lines, out, root, 'session-h4u')).toBe(1);
    expect(out[2]).toContain(partialReadNote(0, 200, 0));
    expect(out[0]).toBe(lines[0]);
    expect(out[1]).toBe(lines[1]);
  });

  it('a ≥ 80% covered file is never labelled; an unread one is (0/N)', () => {
    const root = makeWorkspace('sa4e454-h4-full');
    const file = writeNumberedLines(root, 'src/ok.ts', 100);
    const lines = ['- Đã đọc toàn bộ src/ok.ts.'];
    const out = [...lines];
    expect(downgradePartialReadClaims(lines, out, root, 'session-unread')).toBe(1);
    expect(out[0]).toContain(partialReadNote(0, 100, 0));
    recordRead(root, 'session-read', file, 1, 90);
    const out2 = [...lines];
    expect(downgradePartialReadClaims(lines, out2, root, 'session-read')).toBe(0);
    expect(out2[0]).toBe(lines[0]);
  });

  it('a sentence-final dot and a bare basename still resolve the coverage', () => {
    const root = makeWorkspace('sa4e454-h4-dot');
    const file = writeNumberedLines(root, 'src/deep/inner.ts', 100);
    recordRead(root, 'session-dot', file, 1, 30);
    const lines = ['- Đã đọc toàn bộ inner.ts.'];
    const out = [...lines];
    expect(downgradePartialReadClaims(lines, out, root, 'session-dot')).toBe(1);
    expect(out[0]).toContain(partialReadNote(30, 100, 30));
  });

  it('no sessionId ⇒ the gate never judges', () => {
    const lines = ['- Đã đọc toàn bộ src/ok.ts.'];
    const out = [...lines];
    expect(downgradePartialReadClaims(lines, out, os.tmpdir())).toBe(0);
    expect(out[0]).toBe(lines[0]);
  });
});

describe('SA4E-454 M2 — the strict-mode spot checker', () => {
  const SPEC = { role: 'dev-agent', title: 'dev-agent → src/auth', task: 'review auth scope', scope: 'src/auth', attempt: 1 };

  /** A clean FINDINGS: 0 worker result. */
  function cleanResult(): never {
    return { status: 'fulfilled', output: 'Scope reviewed.\nFINDINGS: 0' } as never;
  }

  /** Register ONE finished worker run whose scope covered a file. */
  function coveredScope(scope: string, file: string): void {
    getAgentRuns().open({
      runId: `run-${scope}`, tabId: `tab-${scope}`, parentTabId: 'coord', role: 'dev-agent',
      scope, title: `dev-agent → ${scope}`, round: 1, attempt: 1, state: 'finished',
      startedAt: '2026-12-12T00:00:00.000Z', filesCovered: [file],
    });
  }

  it('balanced mode keeps the behaviour byte-identical (no spot check)', () => {
    coveredScope('src/auth', 'src/auth.ts');
    expect(nextSpecFor(SPEC, cleanResult(), 2, {})).toBeUndefined();
  });

  it('a sensitive clean scope in strict mode gets ONE independent checker (no "clean" leak)', () => {
    state.mode = 'strict';
    coveredScope('src/auth', 'src/auth.ts');
    const next = nextSpecFor(SPEC, cleanResult(), 2, {});
    expect(next).toBeDefined();
    expect(next!.task).toContain('strict spot-check');
    expect(next!.task).not.toContain('FINDINGS: 0');
  });

  it('the budget is TWO scopes per session; a non-sensitive scope is never checked', () => {
    state.mode = 'strict';
    expect(isSensitiveScope('src/auth (token refresh)')).toBe(true);
    expect(isSensitiveScope('src/ui/colors')).toBe(false);
    expect(STRICT_SPOT_CHECK_LIMIT).toBe(2);
    coveredScope('src/auth', 'src/auth.ts');
    coveredScope('src/sql', 'src/sql.ts');
    coveredScope('src/ui/colors', 'src/colors.ts');
    const first = nextSpecFor(SPEC, cleanResult(), 2, { sessionId: 'coord-cap' });
    const second = nextSpecFor({ ...SPEC, scope: 'src/sql', title: 'dev → src/sql' }, cleanResult(), 2, { sessionId: 'coord-cap' });
    const third = nextSpecFor({ ...SPEC, scope: 'src/exec', title: 'dev → src/exec' }, cleanResult(), 2, { sessionId: 'coord-cap' });
    const plain = nextSpecFor({ ...SPEC, scope: 'src/ui/colors', title: 'dev → src/ui/colors' }, cleanResult(), 2, { sessionId: 'coord-cap' });
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(third).toBeUndefined();
    expect(plain).toBeUndefined();
  });
});
