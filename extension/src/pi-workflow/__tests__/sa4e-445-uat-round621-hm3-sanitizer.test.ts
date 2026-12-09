/**
 * SA4E-445 Vòng 6.2 (HM3) — THE SANITIZER MUST NOT SWALLOW A LABEL.
 *
 * THE DEFECTS IT FIXES (measured by the SM on the live run):
 *   - the unknown-KB-id pass used the SHARED `ALREADY_NOTED_RE` ⇒ a line
 *     that already carried the "file not found" label was SKIPPED ⇒ the
 *     `unknown KB id: #655250` label was SWALLOWED (a fabricated pointer
 *     reached the user as evidence);
 *   - the write guard only replaced the content when a verdict was
 *     DOWNGRADED ⇒ a report with a bare fake file (but no `[CONFIRMED]`) was
 *     written to disk WITHOUT the sanitizer;
 *   - the bare-file lookbehind did not know the `\` of a WINDOWS path ⇒
 *     `backend\src\foo.ts:12` was reported as a bare (missing) file.
 *
 * THE RULES THIS SUITE PINS
 *   HM3-1 — one line carries BOTH labels (the file AND the unknown KB id);
 *   HM3-2 — the write guard writes the SANITIZED content (never the raw one);
 *   HM3-3 — a WINDOWS path is never a bare citation.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { sanitizeReport } from '../peer/report-sanitize.js';
import { bareFileNamesOf } from '../peer/report-missing-bare-files.js';
import { appendWorkerFindingsIndex } from '../session-host/worker-findings-index.js';
import { wrapWriteToolWithReportGuard } from '../session-host/report-write-guard.js';

const SESSION = 'round621-hm3-fixture';
let ROOT = '';

/** The line that carries BOTH a fake file AND a fake KB id. */
const BOTH_LINE = '| F-01 | #655250 | screenplay.expression.ts:95-240 | [CONFIRMED] bug |';

beforeAll(() => {
  ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-r621-hm3-'));
  appendWorkerFindingsIndex(SESSION, ROOT, {
    kbId: 655248, role: 'qa-agent', scope: 's', round: 1, verifier: false, chars: 10, createdAt: 'x',
  });
});
afterAll(() => {
  try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch { /* cleanup */ }
});

describe('SA4E-445 vòng 6.2 HM3 — the two labels are independent', () => {
  it('(HM3-1) one line carries BOTH the file label AND the unknown KB id', () => {
    const out = sanitizeReport(BOTH_LINE, ROOT, SESSION).text;
    const line = out.split('\n').find((l) => l.includes('#655250')) ?? '';
    expect(line).toContain('file not found');
    expect(line).toContain('unknown KB id: #655250');
  });

  it('(HM3-1b) the sanitizing is idempotent (the labels are never duplicated)', () => {
    const once = sanitizeReport(BOTH_LINE, ROOT, SESSION).text;
    const twice = sanitizeReport(once, ROOT, SESSION).text;
    const count = (t: string, n: string): number => t.split(n).length - 1;
    expect(count(twice, 'unknown KB id: #655250')).toBe(count(once, 'unknown KB id: #655250'));
    expect(count(twice, 'file not found')).toBe(count(once, 'file not found'));
  });
});

describe('SA4E-445 vòng 6.2 HM3 — the write guard writes the SANITIZED content', () => {
  it('(HM3-2) a report WITHOUT [CONFIRMED] is still sanitized on disk', async () => {
    const written: Array<{ path: string; content: string }> = [];
    const tool = {
      name: 'write',
      execute: async (_id: never, params: never): Promise<unknown> => {
        written.push(params as unknown as { path: string; content: string });
        return { content: [{ type: 'text', text: 'ok' }] };
      },
    };
    const guarded = wrapWriteToolWithReportGuard(tool, ROOT, SESSION);
    const report = '- the fake file screenplay.expression.ts:95-240 is broken and #655250 proves it';
    await guarded.execute('call-1' as never, {
      path: path.join(ROOT, 'docs', 'report.md'), content: report,
    } as never);
    expect(written).toHaveLength(1);
    expect(written[0]!.content).toContain('[SYSTEM-CHECK UNVERIFIED');
    expect(written[0]!.content).toContain('unknown KB id: #655250');
  });
});

describe('SA4E-445 vòng 6.2 HM3 — a WINDOWS path is never a bare citation', () => {
  it('(HM3-3) `backend\\src\\foo.ts:12` is NOT a bare file', () => {
    expect(bareFileNamesOf('backend\\src\\foo.ts:12')).toHaveLength(0);
  });

  it('(HM3-3b) a real bare citation IS still detected', () => {
    expect(bareFileNamesOf('screenplay.expression.ts:95')).toHaveLength(1);
  });
});
