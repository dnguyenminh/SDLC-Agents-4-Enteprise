/**
 * SA4E-451 — the REPLAY of the live E2E `preuat-qwen16k-r16` (the session
 * `925b6ff4-df55-43fd-8d80-f682f34d6884`).
 *
 * WHAT THE REPLAY MEASURES (AC-451-5): the 4 relevant rows of the REAL index
 * are re-ingested through the CURRENT index-row builder and then pushed
 * through the THREE consumers of a "mandatory verified finding":
 *   1. the `[VERIFIED FINDINGS — MANDATORY IN FINAL REPORT]` block;
 *   2. the host appendix (`appendMissingVerifiedFindings`);
 *   3. the scorecard c3 (`droppedVerifiedViolations`, the I2 charge).
 *
 * THE EXPECTED OUTCOME (the bug):
 *   - #656668 — the verifier CONFIRMED 0 of the 2 findings ⇒ the row is NOT a
 *     mandatory finding ⇒ it is in NO block, in NO appendix and it charges NO
 *     I2 violation (the coordinator was RIGHT to omit it);
 *   - #656642 + #656694 — the legitimate verified findings stay mandatory;
 *   - #656677 — unchanged (it is not a refutation: 2 CORRECTED claims survive).
 *
 * The fixture is byte-faithful (`helpers/sa4e-451-r16-fixtures.ts`); the
 * `.pi/` folder of the real session is gitignored and is never written.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildVerifiedFindingsBlock } from '../peer/verified-findings-block.js';
import { appendMissingVerifiedFindings } from '../session-host/coordinator-verified-appendix.js';
import { R16_BODIES, writeR16Session } from './helpers/sa4e-451-r16-fixtures.js';
import { reingestR16Rows } from './helpers/sa4e-451-r16-replay.js';
import { c3DroppedVerifiedViolations, c3RowOf } from './helpers/sa4e-451-c3-equivalent.js';

/** The approved temp root (never the repo). */
const TMP_ROOT = path.join(os.tmpdir(), 'opencode');
/** The session tab of the replayed session. */
const TAB = 'r16-925b6ff4';

/** The workspace of the replay (a REAL `.code-intel/sessions/<tab>` layout). */
let root = '';

/** The report the coordinator delivered (it mentions NONE of the findings). */
const REPORT = 'Báo cáo cuối cùng: không có finding nào được xác nhận.';

beforeEach(() => {
  fs.mkdirSync(TMP_ROOT, { recursive: true });
  root = fs.mkdtempSync(path.join(TMP_ROOT, 'sa4e-451-replay-'));
});

afterEach(() => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ }
});

describe('AC-451-5 — the replay of the REAL r16 session', () => {
  it('AC-451-5: #656668 is in NO block, in NO appendix and charges NO I2 violation', () => {
    const rows = writeR16Session(root, TAB, reingestR16Rows());
    const bug = rows.find((r) => r.kbId === 656668)!;
    expect(bug.declaredCount).toBe(0);

    const block = buildVerifiedFindingsBlock(rows) ?? '';
    expect(block).not.toContain('#656668');

    const appendix = appendMissingVerifiedFindings(REPORT, root, TAB);
    expect(appendix).not.toContain('#656668');

    const violations = c3DroppedVerifiedViolations(
      rows.map((r) => c3RowOf(r, R16_BODIES[r.kbId!] ?? '')),
      REPORT,
    );
    expect(violations.filter((v) => v.kbId === 656668)).toHaveLength(0);
  });

  it('AC-451-5: #656642 + #656694 stay mandatory (block + appendix) and #656677 stays out', () => {
    const rows = writeR16Session(root, TAB, reingestR16Rows());
    const block = buildVerifiedFindingsBlock(rows) ?? '';
    expect(block).toContain('#656642');
    expect(block).toContain('#656694');
    expect(block).not.toContain('#656677');

    const appendix = appendMissingVerifiedFindings(REPORT, root, TAB);
    expect(appendix).toContain('#656642');
    expect(appendix).toContain('#656694');
    expect(appendix).not.toContain('#656677');
  });

  it('AC-451-5: the I2 charge of the replay is EXACTLY the 2 legitimate findings', () => {
    const rows = writeR16Session(root, TAB, reingestR16Rows());
    const violations = c3DroppedVerifiedViolations(
      rows.map((r) => c3RowOf(r, R16_BODIES[r.kbId!] ?? '')),
      REPORT,
    );
    expect(violations.map((v) => v.kbId).sort((a, b) => a - b)).toEqual([656642, 656694]);
  });

  it('AC-451-5: the host appendix is IDEMPOTENT (the 2nd call changes nothing)', () => {
    writeR16Session(root, TAB, reingestR16Rows());
    const once = appendMissingVerifiedFindings(REPORT, root, TAB);
    const twice = appendMissingVerifiedFindings(once, root, TAB);
    expect(twice).toBe(once);
    expect(once.match(/HOST-APPENDED/g)?.length ?? 0).toBe(1);
  });
});
