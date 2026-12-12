/** SA4E-445 PHẦN 19 — KK3 (Q3 ledger cross-check): no FALSE "not read this session".
 *
 * UAT `da53d44b`, worker tab `2c9a3c64`: the worker READ 5 files (the ledger
 * has every one of them with `found: true`) but wrote the SHORT names
 * (`ExprOperators.ts:1-92`) in its summary line. The Q3 pass compared the
 * cited path with the ledger path EXACTLY ⇒ every short name was "unread" ⇒
 * the report was downgraded AND the note was inserted BETWEEN the file name
 * and the line number (`ExprOperators.ts [SYSTEM-CHECK: …]:71`), which broke
 * the `file:line` token of every downstream verify (JJ26).
 *
 * Root cause (blueprint L5665-L5679):
 *   1. `normalizeCitedFile` used the typo regex /:\\s*\d+$/ (a LITERAL `\s`).
 *   2. `citedFilesNotInLedger` compared the paths EXACTLY (no suffix match).
 *   3. `annotateCitationLine` replaced the bare path — the `:line` stayed
 *      BEHIND the note.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { citedFilesNotInLedger, normalizeCitedFile } from '../peer/citation/report-citation-parse.js';
import { reportFilesNotInLedger } from '../peer/report-block-downgrade.js';
import { verifyFinding } from '../peer/finding-verify.js';
import { ingestWorkerFindings } from '../peer/worker-findings-kb-ingest.js';
import { setWorkerFindingsKb } from '../peer/worker-findings-kb-port.js';
import type { WorkerFindingMeta } from '../session-host/worker-findings-types.js';

const DIR = 'backend/src/modules/pega/expression';
const FILES = [
  { name: 'ExpressionParser.ts', lines: 60 },
  { name: 'ExprNodeEvaluator.ts', lines: 110 },
  { name: 'ExprOperators.ts', lines: 100 },
  { name: 'ExprReferenceResolver.ts', lines: 45 },
  { name: 'ExprNodeValidator.ts', lines: 95 },
];

/** The evidence ledger of the worker tab `2c9a3c64` — all 5 files were read. */
const LEDGER = FILES.map((f) => ({ file: `${DIR}/${f.name}`, found: true }));

/** The report of the tab `2c9a3c64` — the real bug on line 71 + the short-name summary. */
const REPORT = [
  '### Finding #1 — CONFIRMED',
  "- Evidence: backend/src/modules/pega/expression/ExprOperators.ts:71 — MODULO-by-zero throws `throw new Error('DIVISION_BY_ZERO');`",
  '- Evidence: backend/src/modules/pega/expression/ExprReferenceResolver.ts:41 — returns `return segmentNames;`',
  '',
  'FILES ACTUALLY READ (this session): ExprNodeEvaluator.ts:1-107, ExprOperators.ts:1-92, ExprReferenceResolver.ts:1-43, ExprNodeValidator.ts:1-90.',
  'FINDINGS: 1',
].join('\n');

const META: WorkerFindingMeta = {
  sessionId: 'tab-kk3', role: 'dev-agent', scope: 'dev → backend/src', round: 1, verifier: false, verifiedCount: 0,
};

/** Fake KB: `mem_ingest` keeps the content, `mem_get` reads it back. */
function fakeKb() {
  const store = new Map<number, string>();
  let next = 100;
  const callTool = vi.fn(async (name: string, args: Record<string, unknown>) => {
    if (name === 'mem_ingest') {
      store.set(++next, String(args.content));
      return `Knowledge entry created: id=${next}, type=WORKER_FINDING`;
    }
    if (name === 'mem_get') return `#${args.id} [WORKER_FINDING]\n${store.get(Number(args.id)) ?? ''}`;
    return '';
  });
  return { callTool, store };
}

/** Write the 5 real source files (the modulo guard sits on line 71). */
function writeWorkspace(ws: string): void {
  for (const f of FILES) {
    const lines: string[] = [];
    for (let i = 1; i <= f.lines; i++) {
      if (f.name === 'ExprOperators.ts' && i === 71) lines.push("    throw new Error('DIVISION_BY_ZERO');");
      else if (f.name === 'ExprReferenceResolver.ts' && i === 41) lines.push('  return segmentNames;');
      else lines.push(`export const value${i} = ${i};`);
    }
    const abs = path.join(ws, DIR, f.name);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, `${lines.join('\n')}\n`, 'utf8');
  }
}

describe('SA4E-445 PHẦN 19 — KK3 (Q3 ledger cross-check)', () => {
  let ws = '';
  beforeEach(() => {
    ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-kk3-'));
    writeWorkspace(ws);
  });
  afterEach(() => {
    setWorkerFindingsKb(undefined);
    fs.rmSync(ws, { recursive: true, force: true });
  });

  it('KK3-AC3: normalizeCitedFile strips the `:line` suffix (the `\\s` typo is gone)', () => {
    expect(normalizeCitedFile('a.ts: 42')).toBe('a.ts');
    expect(normalizeCitedFile('a.ts:1-92')).toBe('a.ts');
    expect(normalizeCitedFile('.\\a.ts')).toBe('a.ts');
    expect(normalizeCitedFile('a\\b.ts')).toBe('a/b.ts');
  });

  it('KK3-AC1a: the short names of the FILES ACTUALLY READ line match the ledger (suffix)', () => {
    const cited = ['ExprNodeEvaluator.ts', 'ExprOperators.ts', 'ExprReferenceResolver.ts', 'ExprNodeValidator.ts'];
    const result = citedFilesNotInLedger(cited, LEDGER);
    expect(result.unread).toEqual([]);
    expect(result.normalized).toEqual(cited);
  });

  it('KK3-AC1b: a file the worker did NOT read stays unread (no false "read")', () => {
    expect(citedFilesNotInLedger(['ghost.ts'], LEDGER).unread).toEqual(['ghost.ts']);
  });

  it('KK3-AC1c: the report of the tab 2c9a3c64 is NOT downgraded and carries NO label', () => {
    const result = reportFilesNotInLedger(REPORT, LEDGER, ws);
    expect(result.unread).toEqual([]);
    expect(result.sanitized).not.toContain('not read this session');
    expect(result.sanitized).not.toContain('ExprOperators.ts [SYSTEM-CHECK');
  });

  it('KK3-AC1d: verifyFinding keeps `verified: true` (the Q3 pass changes no verdict)', () => {
    const sanitized = reportFilesNotInLedger(REPORT, LEDGER, ws).sanitized;
    expect(verifyFinding(REPORT, ws).verified).toBe(true);
    expect(verifyFinding(sanitized, ws).verified).toBe(true);
  });

  it('KK3-AC2: a file that was NOT read is labelled AFTER the `:line`', () => {
    const report = '### Finding #2 — CONFIRMED\n- Evidence: ghost.ts:41 — crash on null\nFINDINGS: 1';
    const result = reportFilesNotInLedger(report, LEDGER, ws);
    expect(result.unread).toContain('ghost.ts');
    expect(result.sanitized).toContain('ghost.ts:41 [SYSTEM-CHECK: not read this session]');
    expect(result.sanitized).not.toContain('ghost.ts [SYSTEM-CHECK');
  });

  it('KK3-AC1e: the ingest stores the report with verified:true and WITHOUT the label', async () => {
    const kb = fakeKb();
    setWorkerFindingsKb(kb);
    const entry = await ingestWorkerFindings(META, ws, REPORT, LEDGER);
    expect(entry!.verified).toBe(true);
    expect(entry!.error).toBeUndefined();
    expect(kb.store.get(entry!.kbId!)).not.toContain('not read this session');
  });
});
