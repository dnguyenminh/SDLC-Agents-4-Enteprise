/**
 * SA4E-445 Vòng 2 (P0) — mục 4a: the PROMPT + the SUMMARY INDEX of the
 * coordinator (the verified findings can no longer be dropped, the KB id can
 * no longer be mismatched).
 *
 * LIVE EVIDENCE (UAT `6b8fcb54` r1):
 *   - the coordinator DROPPED the verified entry `#653237`
 *     (`backend/src/modules/pega/semantic/analyzer-declare.ts:24-27`,
 *     `verified: true`) ⇒ the final report said `userMetScopes = 0/4`;
 *   - the coordinator attributed the content of `analyzer-flow.ts:89` to the
 *     KB id `#653153` — a KB-ID mismatch invented from memory.
 *
 * THE FIX: the `[VERIFIED FINDINGS — MANDATORY IN FINAL REPORT]` block lists
 * every `verified:true` entry that declared a REAL finding (before the ROUND
 * lines), and the citation contract states the three rules of that block
 * (same-line citation · 100% of the entries · never borrow another #ID).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildRoundsSummary } from '../peer/delegation-summary.js';
import { buildAsyncSummary } from '../peer/spawn-async-report.js';
import {
  MAX_VERIFIED_FINDINGS_LINES, VERIFIED_FINDINGS_HEADER, buildVerifiedFindingsBlock,
} from '../peer/verified-findings-block.js';
import {
  WORKER_FINDINGS_CITATION_CONTRACT, WORKER_FINDINGS_VERIFY_DIRECTIVE, WORKER_SCOPE_TABLE_CONTRACT,
} from '../peer/findings-directive.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';

let root = '';

/** The local copy of the findings text of ONE entry (the source of the citation). */
function writeLocal(name: string, body: string): string {
  const abs = path.join(root, name);
  fs.writeFileSync(abs, body, 'utf8');
  return abs;
}

/** An index row of ONE worker. */
function row(over: Partial<WorkerFindingIndexEntry> = {}): WorkerFindingIndexEntry {
  return {
    kbId: 653237, role: 'sa-agent', scope: 'sa-agent → backend/src/modules/pega/semantic',
    round: 1, verifier: false, chars: 900, createdAt: '2026-12-04T00:00:00.000Z',
    declaredCount: 1, verified: true, ...over,
  };
}

/** The REAL body of the dropped finding (`#653237`). */
const BODY_653237 = [
  'FINDINGS:',
  '1. backend/src/modules/pega/semantic/analyzer-declare.ts:24-27 — the analyzer drops the declared type — null deref',
].join('\n');

describe('SA4E-445 Vòng 2 (mục 4a) — the [VERIFIED FINDINGS] block of the summary', () => {
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-4a-')); });
  afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

  it('REPLAY #653237: the verified entry is listed with its file:line', () => {
    const entry = row({ localPath: writeLocal('f-653237.md', BODY_653237) });
    const summary = buildRoundsSummary([], 'DIRECTIVE', [entry]);
    expect(summary).toContain(VERIFIED_FINDINGS_HEADER);
    expect(summary).toContain('#653237');
    expect(summary).toContain('analyzer-declare.ts:24-27');
  });

  it('the block sits BEFORE the ROUND lines (the coordinator reads it first)', () => {
    const entry = row({ localPath: writeLocal('f-653237.md', BODY_653237) });
    const round = { round: 1, specs: [], results: [] };
    const summary = buildRoundsSummary([round], 'DIRECTIVE', [entry]);
    expect(summary.indexOf(VERIFIED_FINDINGS_HEADER)).toBeLessThan(summary.indexOf('## ROUND 1'));
  });

  it('an entry with declaredCount = 0 is NOT listed (NO FINDINGS is not a finding)', () => {
    const entry = row({ kbId: 653300, declaredCount: 0, localPath: writeLocal('f-empty.md', 'FINDINGS: 0') });
    expect(buildVerifiedFindingsBlock([entry])).toBeUndefined();
    expect(buildRoundsSummary([], 'DIRECTIVE', [entry])).not.toContain(VERIFIED_FINDINGS_HEADER);
  });

  it('an entry with declaredCount = undefined is NOT listed either', () => {
    const entry = row({ kbId: 653301, declaredCount: undefined });
    expect(buildVerifiedFindingsBlock([entry])).toBeUndefined();
  });

  it('an UNVERIFIED entry is NOT listed', () => {
    const entry = row({ kbId: 653302, verified: false });
    expect(buildVerifiedFindingsBlock([entry])).toBeUndefined();
  });

  it('an entry without a kbId is NOT listed (the coordinator recalls by id)', () => {
    const entry = row({ kbId: null });
    expect(buildVerifiedFindingsBlock([entry])).toBeUndefined();
  });

  it('the block NEVER cuts silently — the hidden entries are counted', () => {
    const entries = Array.from({ length: MAX_VERIFIED_FINDINGS_LINES + 3 }, (_, i) =>
      row({ kbId: 653400 + i, localPath: writeLocal(`f-${i}.md`, `FINDINGS:\n1. backend/src/a${i}.ts:1 — bug`) }));
    const block = buildVerifiedFindingsBlock(entries) ?? '';
    expect(block.split('\n').filter((l) => l.startsWith('#'))).toHaveLength(MAX_VERIFIED_FINDINGS_LINES);
    expect(block).toContain('+3 more verified findings');
  });

  it('a body without a citation carries NO file:line (it is never invented)', () => {
    const entry = row({ localPath: writeLocal('f-nocite.md', 'FINDINGS:\n1. the analyzer drops the declared type') });
    const block = buildVerifiedFindingsBlock([entry]) ?? '';
    expect(block).toContain('#653237 | sa-agent → backend/src/modules/pega/semantic');
    expect(block.split('\n')[1]).toBe('#653237 | sa-agent → backend/src/modules/pega/semantic');
  });

  it('no verified finding ⇒ NO block (the prompt stays short)', () => {
    expect(buildVerifiedFindingsBlock([])).toBeUndefined();
    expect(buildRoundsSummary([], 'DIRECTIVE', [])).not.toContain(VERIFIED_FINDINGS_HEADER);
  });
});

describe('SA4E-445 Vòng 2 (mục 4a) — the coordinator directive carries the 3 rules', () => {
  it('the directive budget is NOT relaxed and every pinned phrase stays', () => {
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE.length).toBeLessThanOrEqual(1200);
    expect(WORKER_SCOPE_TABLE_CONTRACT.length).toBeLessThanOrEqual(300);
    for (const phrase of ['do NOT explore or read files yourself', 'REFUTE and DROP', 'MISSING file',
      'NO RELEVANT FINDINGS', 'UNVERIFIED / GAP', 'ROUND CONFLICT', 'CONFLICT for human investigation',
      'superseded', 'NOT RECALLED', 'Entry begins:', 'FAILED', 'peer_spawn_parallel',
      'ORIGINAL USER REQUEST', 'SCOPE OF A "NO RELEVANT FINDINGS" ANSWER', 'INSUFFICIENT VERIFIED DATA',
      '[HOST-VERIFIED STRUCTURED FINDINGS]', '[tab:xxxxxxxx, finished]', 'FULL relative paths', 'SESSION DATE']) {
      expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain(phrase);
    }
  });

  it('the citation contract states the 3 rules of the [VERIFIED FINDINGS] block', () => {
    // 1. the citation sits ON THE SAME LINE as the [CONFIRMED] verdict.
    expect(WORKER_FINDINGS_CITATION_CONTRACT).toContain('ON THE SAME LINE');
    // 2. ALL 100% of the verified entries reach the final report.
    expect(WORKER_FINDINGS_CITATION_CONTRACT).toContain('ALL 100%');
    // 3. a [#ID] carries ONLY what that KB entry really holds.
    expect(WORKER_FINDINGS_CITATION_CONTRACT).toContain('ONLY the file/function that KB entry #ID really holds');
    expect(WORKER_FINDINGS_CITATION_CONTRACT).toContain('NEVER borrow the content of another #ID from memory');
  });

  it('(AC-451-18) the citation contract forbids a verdict tag on a section title (and the budget pins hold)', () => {
    // the live r17 report put the [CONFIRMED] tag on the SECTION TITLE and the
    // citation 4 lines below ⇒ the gate window (the line + 2) held no anchor
    expect(WORKER_FINDINGS_CITATION_CONTRACT).toContain('[CONFIRMED] belongs to a finding line');
    // the budget pins of the OTHER two contracts are NOT relaxed
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE.length).toBeLessThanOrEqual(1200);
    expect(WORKER_SCOPE_TABLE_CONTRACT.length).toBeLessThanOrEqual(300);
    // the new sentence lives in the CITATION contract ONLY
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).not.toContain('belongs to a finding line');
    expect(WORKER_SCOPE_TABLE_CONTRACT).not.toContain('belongs to a finding line');
  });

  it('the scope-table contract points at the block (the pin stays ≤300)', () => {
    expect(WORKER_SCOPE_TABLE_CONTRACT).toContain('[VERIFIED FINDINGS]');
    expect(WORKER_SCOPE_TABLE_CONTRACT.length).toBeLessThanOrEqual(300);
  });

  it('the ASYNC path carries the 3 rules too (it has no index — no data block)', () => {
    const summary = buildAsyncSummary(1, 1, ['- a → b']);
    expect(summary).toContain(WORKER_FINDINGS_CITATION_CONTRACT);
    expect(summary).toContain('ON THE SAME LINE');
    expect(summary).toContain('ALL 100%');
    expect(summary).not.toContain(VERIFIED_FINDINGS_HEADER);
  });
});
