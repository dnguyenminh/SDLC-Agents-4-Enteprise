/**
 * SA4E-445 PHẦN 19 — REPLAY of the 2 measured UAT failures.
 *
 * Session: `da53d44b-b6dc-4439-81f7-a72237c88751`.
 * The excerpts below are EMBEDDED (never read from `.pi/sessions`) so the
 * replay is deterministic on every machine.
 *
 * CASE `2c9a3c64` (KK3 — Q3 gắn oan + phá vỡ `file:line`):
 *   artifact: worker tab `2c9a3c64-a446-4e49-9018-cf931b8e65c5`, the evidence
 *   ledger `evidence-ledger.json` holds all 5 files with `found: true` and the
 *   report ends with the SHORT names — `FILES ACTUALLY READ (this session):
 *   ExprNodeEvaluator.ts:1-107, ExprOperators.ts:1-92, …`. The buggy Q3 pass
 *   called every short name "unread" and wrote
 *   `ExprOperators.ts [SYSTEM-CHECK: not read this session]:71` — the `:line`
 *   was pushed BEHIND the note, so JJ26 verified the WRONG file.
 *
 * CASE `10235dce` (KK4 — GAP bị chấm `verified` + Verifier nhầm):
 *   artifact: worker tab `10235dce-61ad-4ea4-ae46-da4278e755b4`, findings
 *   `sa-agent-extension-src-pi-workflow-peer-models-r1-10235dce.md`. The
 *   report is an `[INCOMPLETE SYNTHESIS …]` (the worker stopped before
 *   concluding) — the index still said `verified: true` and Round 2 spawned
 *   the phantom Verifier `c6763925-28cb-4d3f-ad2c-6e2ff9d94920` with the
 *   brief `VERIFY these findings: [INCOMPLETE SYNTHESIS …]` (210.9 s burnt).
 *   The REAL ledger of that tab holds 9 `file-read` entries (all `found: true`)
 *   ⇒ the report ends with `(9 files)`; production lists AT MOST 6 of them.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { citedFilesNotInLedger, normalizeCitedFile } from '../peer/citation/report-citation-parse.js';
import { reportFilesNotInLedger } from '../peer/report-block-downgrade.js';
import { verifyFinding } from '../peer/finding-verify.js';
import { newIndexEntry } from '../peer/worker-findings-kb-index-entry.js';
import { ingestVerdict } from '../peer/worker-findings-ingest-verdict.js';
import { nextSpecFor } from '../peer/delegation-next-spec.js';
import type { WorkerFindingMeta } from '../session-host/worker-findings-types.js';
import type { WorkerSpec } from '../peer/delegation-types.js';
import type { ParallelWorkerResult } from '../peer/types.js';

const DIR = 'backend/src/modules/pega/expression';

/** The evidence ledger of the worker tab `2c9a3c64` (all 5 files were read). */
const LEDGER_2C9A = [
  { file: `${DIR}/ExpressionParser.ts`, found: true },
  { file: `${DIR}/ExprNodeEvaluator.ts`, found: true },
  { file: `${DIR}/ExprOperators.ts`, found: true },
  { file: `${DIR}/ExprReferenceResolver.ts`, found: true },
  { file: `${DIR}/ExprNodeValidator.ts`, found: true },
];

/** The report of the tab `2c9a3c64` — the real bug + the short-name summary line. */
const REPORT_2C9A = [
  'FINDINGS:',
  `1. ${DIR}/ExprOperators.ts:71 — MODULO-by-zero throws 'DIVISION_BY_ZERO' for "Modulo by zero"`,
  '',
  'FILES ACTUALLY READ (this session): ExprNodeEvaluator.ts:1-107, ExprOperators.ts:1-92, ExprReferenceResolver.ts:1-43, ExprNodeValidator.ts:1-90.',
].join('\n');

const MODELS = 'extension/src/pi-workflow/peer/models';

/**
 * The 9 files the worker tab `10235dce-61ad-4ea4-ae46-da4278e755b4` really
 * read — the REAL `evidence-ledger.json` of that tab (9 `file-read` entries,
 * every one `found: true`, in ledger order; `readEnd`/`total` are the ledger's
 * `lineEnd`/`totalLines`).
 */
const READ_FILES_10235 = [
  ['negotiator-deps.ts', 58, 58], ['structured-finding.ts', 54, 54], ['role-guidance.ts', 24, 24],
  ['resolution.ts', 73, 73], ['responsibility-profile.ts', 48, 48], ['admission.ts', 27, 27],
  ['delegation-request.ts', 33, 33], ['compaction-summary.ts', 120, 136], ['claim-check-envelope.ts', 79, 79],
] as const;

/**
 * The `FILES READ (verified on disk): …` line of the REAL report — copied
 * VERBATIM from the stored artifact
 * `.pi/sessions/da53d44b-…/findings/sa-agent-extension-src-pi-workflow-peer-models-r1-10235dce.md`.
 *
 * PRODUCTION CAP: `worker-work-loop-incomplete-summary.ts` lists AT MOST 6
 * files (`ranges.slice(0, 6)`) but counts ALL verified reads
 * (`${ranges.length} files`) ⇒ the line lists 6 entries and ends with
 * `(9 files)` — the count is the TRUE number of reads, not the listed count.
 */
const FILES_READ_10235 =
  `FILES READ (verified on disk): ${MODELS}/negotiator-deps.ts (lines 1-58/58), ` +
  `${MODELS}/structured-finding.ts (lines 1-54/54), ${MODELS}/role-guidance.ts (lines 1-24/24), ` +
  `${MODELS}/resolution.ts (lines 1-73/73), ${MODELS}/responsibility-profile.ts (lines 1-48/48), ` +
  `${MODELS}/admission.ts (lines 1-27/27) (9 files)`;

/**
 * The report of the dead worker tab `10235dce` — the REAL excerpt (the worker
 * stopped before concluding; the transcript `11-17-55-613` has NO assistant
 * conclusion, so the extension emitted this deterministic summary).
 */
const REPORT_10235 = [
  '[INCOMPLETE SYNTHESIS — worker stopped before concluding; NOT verified clean]',
  FILES_READ_10235,
].join('\n');

const META: WorkerFindingMeta = {
  sessionId: 'tab-replay', role: 'sa-agent', scope: `sa-agent → ${MODELS}`, round: 1, verifier: false, verifiedCount: 0,
};

const SPEC: WorkerSpec = {
  role: 'sa-agent', title: `sa-agent → ${MODELS}`, task: 'review the models', scope: MODELS, attempt: 1,
};

/** Write the 9 read files on disk (the disk check must not drift from the ledger). */
function writeReadFiles(ws: string): void {
  for (const [name, , total] of READ_FILES_10235) {
    const abs = path.join(ws, MODELS, name);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const body = Array.from({ length: total }, (_, i) => `export const item${i} = ${i};`).join('\n');
    fs.writeFileSync(abs, `${body}\n`, 'utf8');
  }
}

describe('SA4E-445 PHẦN 19 — replay of the measured UAT failures', () => {
  let ws = '';
  beforeEach(() => {
    ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-replay-'));
    writeReadFiles(ws);
  });
  afterEach(() => { fs.rmSync(ws, { recursive: true, force: true }); });

  it('REPLAY 2c9a3c64 / KK3-1: the short names of the summary line match the ledger (suffix)', () => {
    const short = ['ExprNodeEvaluator.ts', 'ExprOperators.ts', 'ExprReferenceResolver.ts', 'ExprNodeValidator.ts'];
    expect(citedFilesNotInLedger(short, LEDGER_2C9A).unread).toEqual([]);
  });

  it('REPLAY 2c9a3c64 / KK3-2: the report gets NO "not read this session" label', () => {
    const result = reportFilesNotInLedger(REPORT_2C9A, LEDGER_2C9A, ws);
    expect(result.unread).toEqual([]);
    expect(result.sanitized).not.toContain('not read this session');
    expect(result.sanitized).not.toContain('ExprOperators.ts [SYSTEM-CHECK');
  });

  it('REPLAY 2c9a3c64 / KK3-3: an unread file is labelled AFTER `:41` (the token stays intact)', () => {
    const report = 'FINDINGS:\n1. ghost.ts:41 — crash on null';
    const result = reportFilesNotInLedger(report, LEDGER_2C9A, ws);
    expect(result.unread).toContain('ghost.ts');
    expect(result.sanitized).toContain('ghost.ts:41 [SYSTEM-CHECK: not read this session]');
    expect(result.sanitized).not.toContain('ghost.ts [SYSTEM-CHECK');
  });

  it('REPLAY 2c9a3c64 / KK3-4: normalizeCitedFile("a.ts: 42") === "a.ts" (the `\\s` typo is gone)', () => {
    expect(normalizeCitedFile('a.ts: 42')).toBe('a.ts');
  });

  it('REPLAY 10235dce / KK4-1: verifyFinding(incomplete synthesis) is NEVER verified', () => {
    expect(verifyFinding(REPORT_10235, ws).verified).toBe(false);
  });

  it('REPLAY 10235dce / KK4-2: the index row keeps verified=false + the synthesis GAP', () => {
    const verify = verifyFinding(REPORT_10235, ws);
    const verdict = ingestVerdict(REPORT_10235, META, ws);
    const entry = newIndexEntry(META, REPORT_10235, null, verdict, verify, null, []);
    expect(entry.verified).toBe(false);
    expect(entry.error).toBe('GAP — synthesis truncated after reading 9 files');
    expect(REPORT_10235).toContain('(9 files)');
  });

  it('REPLAY 10235dce / KK4-4: the excerpt matches the PRODUCTION incomplete-summary format', () => {
    const lines = REPORT_10235.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe('[INCOMPLETE SYNTHESIS — worker stopped before concluding; NOT verified clean]');
    expect(lines[1]!.startsWith('FILES READ (verified on disk): ')).toBe(true);
    const m = / \((\d+) files\)$/.exec(lines[1]!);
    expect(m).not.toBeNull();
    const count = Number(m![1]);
    const listed = lines[1]!.slice('FILES READ (verified on disk): '.length).replace(/ \(\d+ files\)$/, '').split(', ');
    expect(listed.every((e) => /^[^,]+ \(lines \d+-\d+\/\d+\)$/.test(e))).toBe(true);
    // the count is the TRUE number of verified reads (production caps the LIST at 6)
    expect(count).toBe(READ_FILES_10235.length);
    expect(count).toBeGreaterThanOrEqual(listed.length);
    expect(listed.map((e) => e.slice(0, e.indexOf(' (lines ')))).toEqual(
      READ_FILES_10235.slice(0, listed.length).map(([name]) => `${MODELS}/${name}`),
    );
    // the emitter itself still owns this exact header + count template
    const src = fs.readFileSync(path.join(process.cwd(), 'src', 'pi-workflow', 'peer', 'worker-work-loop-incomplete-summary.ts'), 'utf8');
    expect(src).toContain('INCOMPLETE SYNTHESIS — worker stopped before concluding; NOT verified clean]');
    expect(src).toMatch(/\$\{\w+\.length\} files/);
  });

  it('REPLAY 10235dce / KK4-3: Round 1 never spawns the phantom Verifier', () => {
    const res: ParallelWorkerResult = {
      workerId: 'child-1', role: 'sa-agent', title: SPEC.title, status: 'fulfilled',
      output: REPORT_10235, scope: MODELS, attempt: 1,
    };
    const next = nextSpecFor(SPEC, res, 1, {});
    expect(next?.verifier).not.toBe(true);
  });
});
