/**
 * SA4E-445 PHẦN 12 (FF1..FF4) — the regression suite of the SECOND review.
 *
 * The second external review of PHẦN 11 confirmed the 10 P0+P1 groups of the
 * first review and found 5 REMAINING defects (3.1..3.5) + nits. Every claim
 * was verified ON THE SOURCE before the fix; each fix gets a regression test
 * that FAILS on the old code:
 *
 *   FF1 the decorated prefix (`**FINDING:**`) broke the cited path, so EVERY
 *       conclusion of that shape was rejected as `file-missing`;
 *   FF2 a full-file read (`end_line` absent) stored an EMPTY range, so the
 *       coverage map dropped the file and the grounding rejected the citation;
 *   FF3 the path shape was normalized in the wrong order (`.\src\a.ts`);
 *   FF4 the digest header regex ate a plain sentence of a section.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseConclusionLine } from '../peer/models/worker-conclusion.js';
import { normalizePathKey, verifyConclusions } from '../peer/worker-conclusion-verify.js';
import { canonicalPath, pathKey } from '../peer/worker-path-key.js';
import { emptyLedger, recordToolResult, saveLedger } from '../peer/evidence-ledger.js';
import { coveredRangesByFile } from '../peer/worker-read-coverage.js';
import { parseCompactionSummary } from '../peer/models/compaction-summary.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import { makeFixture, FIXTURE_FILE } from './helpers/sa4e-445-cc-fixtures.js';

/** A finished tool event (the ledger records the END phase). */
const ev = (name: string, args: Record<string, unknown>): ToolLiveEvent =>
  ({ phase: 'end', id: name + Math.random(), name, args, result: 'code' });

/** A workspace with ONE file + the ledger of ONE read of it. */
function makeLedgerFixture(file: string, content: string): { root: string; sessionId: string; cleanup: () => void } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-ff-'));
  const sessionId = 'tab-ff-fixture';
  fs.writeFileSync(path.join(root, file), content, 'utf8');
  const ledger = emptyLedger(sessionId, root);
  recordToolResult(ledger, ev('read_code_block', { file_path: file, start_line: 1, end_line: 1 }), root);
  saveLedger(ledger);
  return {
    root, sessionId,
    cleanup: () => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ } },
  };
}

// ── FF1 — the decorated conclusion keeps its citation ───────────────────────

describe('SA4E-445 FF1 — the decorated conclusion keeps its citation', () => {
  it('parses `**FINDING:** path:line` (the stars sit AFTER the colon)', () => {
    const parsed = parseConclusionLine('**FINDING:** src/a.ts:3 — the value is hard-coded');
    expect(parsed?.file_path).toBe('src/a.ts');
    expect(parsed?.line).toBe(3);
  });

  it('parses a path the model wrapped in backticks', () => {
    const parsed = parseConclusionLine('FINDING: `src/a.ts:3` — the value is hard-coded');
    expect(parsed?.file_path).toBe('src/a.ts');
    expect(parsed?.line).toBe(3);
  });

  it('grounds a conclusion the model wrote as `**FINDING:**`', () => {
    const fixture = makeFixture({ start: 1, end: 3 });
    try {
      const parsed = parseConclusionLine(`**FINDING:** ${FIXTURE_FILE}:2 — the value is hard-coded`);
      const verdicts = verifyConclusions(fixture.sessionId, fixture.root, parsed ? [parsed] : []);
      expect(verdicts[0]?.grounded).toBe(true);
      expect(verdicts[0]?.reason).toBeUndefined();
    } finally {
      fixture.cleanup();
    }
  });
});

// ── FF2 — a full-file read is a real coverage ───────────────────────────────

describe('SA4E-445 FF2 — a full-file read is a real coverage', () => {
  it('stores the effective range of a read without an end line', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-ff2-'));
    try {
      fs.writeFileSync(path.join(root, 'a.ts'), 'const a = 1;\nconst b = 2;\n', 'utf8');
      const ledger = emptyLedger('ff2', root);
      const entry = recordToolResult(ledger, ev('read', { file_path: 'a.ts' }), root);
      expect(entry?.lineStart).toBe(1);
      expect(entry?.lineEnd).toBe(2);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('grounds a conclusion into a file that was read in full', () => {
    // the OLD ledger shape (`end = 0`) — the file WAS read, the range was empty
    const fixture = makeFixture({ start: 1, end: 0 });
    try {
      const parsed = parseConclusionLine(`FINDING: ${FIXTURE_FILE}:2 — the value is hard-coded`);
      const verdicts = verifyConclusions(fixture.sessionId, fixture.root, parsed ? [parsed] : []);
      expect(verdicts[0]?.grounded).toBe(true);
      expect(verdicts[0]?.reason).toBeUndefined();
    } finally {
      fixture.cleanup();
    }
  });

  it('keeps a full-file read in the coverage map', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-ff2b-'));
    try {
      fs.writeFileSync(path.join(root, 'a.ts'), 'const a = 1;\nconst b = 2;\n', 'utf8');
      const ledger = emptyLedger('ff2b', root);
      recordToolResult(ledger, ev('read', { file_path: 'a.ts' }), root);
      expect(coveredRangesByFile(ledger.entries, root).get('a.ts')?.[0]).toEqual({ start: 1, end: 2 });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

// ── FF3 — one path shape for the ledger and the conclusion ──────────────────

describe('SA4E-445 FF3 — one path shape for the ledger and the conclusion', () => {
  it('normalizes the Windows spelling of a relative path', () => {
    expect(normalizePathKey('.\\src\\a.ts')).toBe('src/a.ts');
    expect(canonicalPath('.\\src\\a.ts')).toBe('src/a.ts');
    expect(pathKey('./src/a.ts')).toBe('src/a.ts');
  });

  it('stores the canonical path in the ledger', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-ff3-'));
    try {
      fs.mkdirSync(path.join(root, 'src'), { recursive: true });
      fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'const a = 1;\n', 'utf8');
      const ledger = emptyLedger('ff3', root);
      const entry = recordToolResult(
        ledger, ev('read_code_block', { file_path: '.\\src\\a.ts', start_line: 1, end_line: 1 }), root,
      );
      expect(entry?.file).toBe('src/a.ts');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('does NOT reject a file whose name starts with two dots', () => {
    const fixture = makeLedgerFixture('..env', 'const a = 1;\n');
    try {
      const parsed = parseConclusionLine('FINDING: ..env:1 — the value is hard-coded');
      const verdicts = verifyConclusions(fixture.sessionId, fixture.root, parsed ? [parsed] : []);
      expect(verdicts[0]?.grounded).toBe(true);
      expect(verdicts[0]?.reason).toBeUndefined();
    } finally {
      fixture.cleanup();
    }
  });
});

// ── FF4 — a plain sentence is not a section header ──────────────────────────

describe('SA4E-445 FF4 — a plain sentence is not a section header', () => {
  it('keeps a sentence that starts with "Decisions" inside its own section', () => {
    const reply = 'IMPORTANT CONTEXT:\nDecisions in src/a.ts:10 are not persisted.\nDECISIONS:\n- the value is hard-coded';
    const parsed = parseCompactionSummary(reply);
    expect(parsed.context.join(' ')).toContain('Decisions in src/a.ts:10 are not persisted.');
    expect(parsed.decisions).toContain('the value is hard-coded');
    expect(parsed.decisions.join(' ')).not.toContain('are not persisted');
  });
});
