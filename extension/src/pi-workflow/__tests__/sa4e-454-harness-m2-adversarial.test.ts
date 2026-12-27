/**
 * SA4E-454 M2 — the ADVERSARIAL REPLAY suite (the acceptance evidence).
 *
 * Every test replays a REAL hallucination shape of the live UAT sessions:
 *   - H2: the `d0090a5e` defect — a wrong `definitions.push` explanation of
 *     the REAL `ModuleRegistry.ts:135` reached the user (now: REFUTED).
 *   - H3: the fabricated "vitest pass" with NO command (UNVERIFIED) and the
 *     failed run reported as a pass (CONTRADICTION).
 *   - H4: 50 of 200 lines read but declared "đã đọc toàn bộ" (PARTIAL-READ).
 *   - AC-450-5: a REAL verified finding (evidence in the ledger) is never
 *     downgraded — the gates label claims, never honest findings.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { sanitizeReport } from '../peer/report-sanitize.js';
import { applyDirectCheckerVerdicts, buildCheckerTask } from '../peer/direct-turn-checker.js';
import { registerDirectCheckerRunner } from '../peer/direct-checker-runtime.js';
import { emptyLedger, loadLedger, recordToolResult, saveLedger } from '../peer/evidence-ledger.js';
import { recordCommandExec } from '../peer/evidence-ledger-command.js';

const tmpDirs: string[] = [];

/** A temp workspace with its own .pi sessions tree. */
function makeWorkspace(prefix: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`));
  tmpDirs.push(root);
  return root;
}

/** A file of `count` numbered lines (`line <n>`), so line 135 is checkable. */
function writeNumberedLines(root: string, rel: string, count: number): string {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const body = Array.from({ length: count }, (_, i) => `line ${i + 1}`).join('\n');
  fs.writeFileSync(abs, `${body}\n`, 'utf8');
  return rel;
}

/** Record ONE verified read range into the session's ledger (on disk). */
function recordRead(root: string, sessionId: string, file: string, start: number, end: number): void {
  const ledger = loadLedger(sessionId, root) ?? emptyLedger(sessionId, root);
  recordToolResult(ledger, { phase: 'end', id: `r-${start}`, name: 'read_code_block', args: { file_path: file, start_line: start, end_line: end }, result: 'line content', isError: false }, root);
  saveLedger(ledger);
}

/** Record ONE finished command with its REAL exit code into the ledger. */
function recordCmd(root: string, sessionId: string, command: string, exitCode: number): void {
  const ledger = loadLedger(sessionId, root) ?? emptyLedger(sessionId, root);
  recordCommandExec(ledger, 'powershell', { command }, { details: { exitCode } }, false);
  saveLedger(ledger);
}

afterEach(() => {
  registerDirectCheckerRunner(undefined);
  while (tmpDirs.length) fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

describe('SA4E-454 M2 — H2 replay: the ModuleRegistry.ts:135 claim', () => {
  it('a REFUTED claim is downgraded through the block-downgrade mechanism', async () => {
    const root = makeWorkspace('sa4e454-h2-replay');
    writeNumberedLines(root, 'src/ModuleRegistry.ts', 140);
    const answer = [
      'Kiểm tra nhanh xong.',
      '- [CONFIRMED] src/ModuleRegistry.ts:135 — definitions.push(schema) chạy hai lần (bug: schema trùng lặp).',
    ].join('\n');
    registerDirectCheckerRunner(async () =>
      'C1 VERDICT: REFUTED — line 135 calls registry.register(name, factory); no definitions.push exists in the file');
    const checked = await applyDirectCheckerVerdicts(answer, { workspaceRoot: root, tabId: 'tab-h2', turnOrigin: 'user' });
    expect(checked).toContain('[UNVERIFIED — CHECKER REFUTED:');
    expect(checked).toContain('registry.register(name, factory)');
    expect(checked).not.toContain('[CONFIRMED]');
    // The FULL wiring: the sanitizer keeps the downgrade intact (no re-write).
    const final = sanitizeReport(checked, root, 'tab-h2').text;
    expect(final).toContain('[UNVERIFIED — CHECKER REFUTED:');
    expect(final).toContain('UNVERIFIED (system-check failed: CHECKER REFUTED:');
  });

  it('the checker task carries the CLAIMS only — never the Doer monologue', () => {
    const answer = [
      'My internal scratchpad: I think the bug is somewhere but I did not really look.',
      '- [CONFIRMED] src/a.ts:12 — the null deref (bug).',
    ].join('\n');
    const task = buildCheckerTask([{ line: 1, text: '- [CONFIRMED] src/a.ts:12 — the null deref (bug).', citation: 'src/a.ts:12', confirmed: true }], '/ws');
    expect(task).toContain('src/a.ts:12');
    expect(task).not.toContain('scratchpad');
    expect(task).toContain('read_code_block, grep, ls ONLY');
  });
});

describe('SA4E-454 M2 — H3 replay: the fabricated build/test success', () => {
  it('a "vitest passed" claim with NO command in the ledger is UNVERIFIED', () => {
    const root = makeWorkspace('sa4e454-h3-none');
    const report = '- Hoàn tất: vitest passed, không còn lỗi.';
    const out = sanitizeReport(report, root, 'session-none').text;
    expect(out).toContain('[SYSTEM-CHECK UNVERIFIED — no matching build/test command executed in this session]');
  });

  it('a command with exitCode=1 reported as "tests pass" is a CONTRADICTION', () => {
    const root = makeWorkspace('sa4e454-h3-exit');
    recordCmd(root, 'session-exit', 'npx vitest run', 1);
    const report = '- vitest passed sau khi sửa.';
    const out = sanitizeReport(report, root, 'session-exit').text;
    expect(out).toContain('[SYSTEM-CHECK CONTRADICTION — command exited with code 1]');
  });

  it('AC-450-5: a REAL verified finding (evidence in the ledger) is NOT downgraded', () => {
    const root = makeWorkspace('sa4e454-ac4505');
    const file = writeNumberedLines(root, 'src/big.ts', 200);
    recordRead(root, 'session-real', file, 1, 30);
    recordCmd(root, 'session-real', 'npx vitest run', 0);
    const finding = '- `src/big.ts:10-12` — vòng retry thiếu timeout guard (bug).';
    const report = `## Report\n${finding}\n- vitest passed sau khi sửa.`;
    const res = sanitizeReport(report, root, 'session-real');
    expect(res.downgraded).toBe(0);
    expect(res.text).toContain(finding);
    expect(res.text).not.toContain('PARTIAL-READ');
    expect(res.text).not.toContain('CONTRADICTION');
    expect(res.text).not.toContain('no matching build/test command');
  });
});

describe('SA4E-454 M2 — H4 replay: the partial-read claim', () => {
  it('50/200 lines read + "đã đọc toàn bộ" is PARTIAL-READ', () => {
    const root = makeWorkspace('sa4e454-h4-quarter');
    const file = writeNumberedLines(root, 'src/big.ts', 200);
    recordRead(root, 'session-h4a', file, 1, 50);
    const report = '- Đã đọc toàn bộ src/big.ts — không có lỗi.';
    const out = sanitizeReport(report, root, 'session-h4a').text;
    expect(out).toContain('[SYSTEM-CHECK PARTIAL-READ — ledger recorded 50/200 lines (25%)]');
  });

  it('the gate fires at 50% coverage and stays silent at ≥ 80%', () => {
    const root = makeWorkspace('sa4e454-h4-half');
    const file = writeNumberedLines(root, 'src/medium.ts', 200);
    recordRead(root, 'session-h4b', file, 1, 100);
    recordRead(root, 'session-h4c', file, 1, 170);
    const claim = '- Đã đọc toàn bộ src/medium.ts.';
    const half = sanitizeReport(claim, root, 'session-h4b').text;
    expect(half).toContain('[SYSTEM-CHECK PARTIAL-READ — ledger recorded 100/200 lines (50%)]');
    const most = sanitizeReport(claim, root, 'session-h4c').text;
    expect(most).not.toContain('PARTIAL-READ');
  });
});

describe('SA4E-454 M2 — the gates are IDEMPOTENT', () => {
  it('sanitizeReport twice is byte-exact identical', () => {
    const root = makeWorkspace('sa4e454-idem');
    const file = writeNumberedLines(root, 'src/big.ts', 200);
    recordRead(root, 'session-idem', file, 1, 50);
    const report = [
      '## Báo cáo',
      '✅ VERIFIED — 2 confirmed bugs',
      '- Đã đọc toàn bộ src/big.ts — không có lỗi.',
      '- vitest passed, all green.',
    ].join('\n');
    const first = sanitizeReport(report, root, 'session-idem');
    expect(first.downgraded).toBeGreaterThan(0);
    const second = sanitizeReport(first.text, root, 'session-idem');
    expect(second.text).toBe(first.text);
  });
});
