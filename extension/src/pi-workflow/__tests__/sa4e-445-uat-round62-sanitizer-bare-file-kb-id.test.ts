/**
 * SA4E-445 Vòng 6.2 (HM3) — the report sanitizer must catch:
 *   (a) a BARE file name that exists nowhere (`screenplay.expression.ts:95-240`),
 *   (b) a KB `#id` that is in NO row of the session's findings index (#655250),
 *   (c) `addSystemChecks()` must actually RUN (it was dead code: NO call site
 *       passed the `sessionId`, so the pass was a no-op in production).
 *
 * LIVE EVIDENCE: session `2a47cfaf-9fec-4d99-9f10-a9e4fd228e88` — the
 * delivered coordinator report carried all three defects and NOTHING was
 * labelled.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { sanitizeReport } from '../peer/report-sanitize.js';
import { sanitizeVisibleReport } from '../session-host/turn-report-sanitize.js';
import { appendWorkerFindingsIndex } from '../session-host/worker-findings-index.js';

const REPO = path.resolve(__dirname, '../../../..');
const LIVE_DIR = path.join(REPO, '.code-intel', 'sessions', '2a47cfaf-9fec-4d99-9f10-a9e4fd228e88');
const SESSION = 'round62-fixture-session';

/** The real files the live report cites (copied verbatim into the fixture). */
const REAL_FILES = [
  'backend/src/modules/pega/expression/ExpressionAstBuilder.ts',
  'backend/src/modules/pega/expression/ExprNodeEvaluator.ts',
  'backend/src/modules/pega/semantic/simulator-flow.ts',
  'backend/src/modules/pega/semantic/analyzer-flow.ts',
];

/** The KB ids the live session really has (`#655250` is NOT one of them). */
const REAL_KB_IDS = [655248, 655265, 655269, 655282, 655285, 655298, 655303, 655322, 655343, 655344, 655348];

/** The inline fallback (used only when the live artifact is gone). */
const FALLBACK_REPORT = [
  '**Evidence:** `ExpressionAstBuilder.ts:123-124` — [CONFIRMED] (#655250)',
  '',
  '| `e2e/src/screenplay/interactions` | ✅ CLEAN — `ExpressionInteractions` (screenplay.expression.ts:95-240) đúng |',
  '| `e2e/src/screenplay/tasks` | ✅ CLEAN — `TaskScreenplay` (screenplay.tasks.ts:99-175) đúng |',
].join('\n');

let ROOT = '';

/** The live report (read from disk) or the inline fallback. */
function liveReport(): { text: string; source: string } {
  const file = path.join(LIVE_DIR, 'delivered-report.json');
  if (fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (typeof parsed?.report === 'string' && parsed.report.length > 0) return { text: parsed.report, source: 'live' };
    } catch { /* fall through to the fallback */ }
  }
  return { text: FALLBACK_REPORT, source: 'fallback' };
}

/** The line of `lines` that carries `needle` (empty when absent). */
function lineWith(lines: readonly string[], needle: string): string {
  return lines.find((l) => l.includes(needle)) ?? '';
}

/** How many times `needle` occurs in `text`. */
function countOf(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

/** Write the evidence ledger of the fixture session (ONE verified read). */
function writeLedger(root: string, sessionId: string): void {
  const dir = path.join(root, '.code-intel', 'sessions', sessionId);
  fs.mkdirSync(dir, { recursive: true });
  const entry = {
    kind: 'file-read', tool: 'read', found: true, lineStart: 1, lineEnd: 5,
    file: 'backend/src/modules/pega/expression/ExpressionAstBuilder.ts', args: {},
  };
  const ledger = { version: 1, sessionId, workspaceRoot: root, updatedAt: new Date().toISOString(), entries: [entry], cursor: { findings: [], activeId: null } };
  fs.writeFileSync(path.join(dir, 'evidence-ledger.json'), JSON.stringify(ledger), 'utf8');
}

beforeAll(() => {
  ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-r62-'));
  for (const f of REAL_FILES) {
    const dst = path.join(ROOT, f);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(path.join(REPO, f), dst);
  }
  for (const kbId of REAL_KB_IDS) {
    appendWorkerFindingsIndex(SESSION, ROOT, { kbId, role: 'qa-agent', scope: 's', round: 1, verifier: false, chars: 10, createdAt: 'x' });
  }
});
afterAll(() => { try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch { /* cleanup */ } });

describe('SA4E-445 vòng 6.2 HM3 — the sanitizer catches the bare file + the fake KB id', () => {
  it('REPLAY: the three fabricated citations of the live report are labelled', () => {
    const { text, source } = liveReport();
    process.stdout.write(`[SA4E-445 r62] replay source = ${source}\n`);
    const out = sanitizeReport(text, ROOT, SESSION).text.split('\n');
    for (const needle of ['screenplay.expression.ts:95-240', 'screenplay.tasks.ts:99-175', '#655250']) {
      expect(lineWith(out, needle)).toContain('[SYSTEM-CHECK UNVERIFIED');
    }
  });

  it('REPLAY: the REAL citations are NOT labelled and NOT changed (0 false positive)', () => {
    const { text } = liveReport();
    const before = text.split('\n');
    const after = sanitizeReport(text, ROOT, SESSION).text.split('\n');
    for (const needle of ['ExpressionAstBuilder.ts:117-118', 'simulator-flow.ts:56-62', '#655248']) {
      expect(lineWith(after, needle)).toBe(lineWith(before, needle));
    }
  });

  it('the bare-file label NEVER deletes the line (the SCOPE CLEAN row survives)', () => {
    const { text } = liveReport();
    const out = sanitizeReport(text, ROOT, SESSION).text.split('\n');
    const row = lineWith(out, 'screenplay.expression.ts:95-240');
    expect(row).toContain('✅ CLEAN');
    expect(row).not.toContain('[SYSTEM-CHECK REMOVED');
    expect(out.join('\n')).toContain('| `e2e/src/screenplay/tasks` |');
  });

  it('a FULL path that does not exist keeps the OLD behaviour (the row is replaced)', () => {
    const report = '| # | Claim | Status |\n|---|---|---|\n| 1 | Bug in backend/src/ghost.ts:10 | FP |';
    const out = sanitizeReport(report, ROOT, SESSION).text;
    expect(out).toContain('[SYSTEM-CHECK REMOVED');
  });
});

describe('SA4E-445 vòng 6.2 HM3 — addSystemChecks() really runs (the sessionId reaches it)', () => {
  it('sanitizeVisibleReport(text, root, sessionId) produces a [SYSTEM-CHECK: ...] label', () => {
    writeLedger(ROOT, SESSION);
    const report = '- Đã read `backend/src/modules/pega/semantic/analyzer-flow.ts` — không thấy lỗi.';
    const out = sanitizeVisibleReport(report, ROOT, SESSION);
    expect(out).toContain('[SYSTEM-CHECK: not read this session]');
  });

  it('the 2-argument call stays backward compatible (no throw)', () => {
    const report = '- Đã read `backend/src/modules/pega/semantic/analyzer-flow.ts` — không thấy lỗi.';
    expect(() => sanitizeVisibleReport(report, ROOT)).not.toThrow();
    expect(sanitizeVisibleReport(report, undefined)).toBe(report);
  });
});

describe('SA4E-445 vòng 6.2 HM3 — the guards of the new labels', () => {
  it('a DENIAL line is never labelled', () => {
    const report = '- `foo.ts:10` không tồn tại / REFUTED';
    expect(sanitizeReport(report, ROOT, SESSION).text).not.toContain('SYSTEM-CHECK UNVERIFIED');
  });

  it('sanitizing twice does not duplicate the labels (idempotency)', () => {
    const { text } = liveReport();
    const once = sanitizeReport(text, ROOT, SESSION).text;
    const twice = sanitizeReport(once, ROOT, SESSION).text;
    expect(countOf(twice, '[SYSTEM-CHECK UNVERIFIED')).toBe(countOf(once, '[SYSTEM-CHECK UNVERIFIED'));
  });

  it('a member access is NOT a file citation (`shape.pyFlowActionName`)', () => {
    const report = '- the property `shape.pyFlowActionName` is read from the flow.';
    expect(sanitizeReport(report, ROOT, SESSION).text).not.toContain('SYSTEM-CHECK UNVERIFIED');
  });
});
