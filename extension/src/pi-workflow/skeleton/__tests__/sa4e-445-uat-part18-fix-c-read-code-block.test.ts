/**
 * SA4E-445 — LANE C (JJ24): `read_code_block` NUMBERED lines + the EOF notice.
 *
 * THE LIVE DEFECT (UAT tab `87d428e6` & `0633b037`):
 *   1. the tool returned a BARE code block — no line numbers — so a worker
 *      read `HarnessFetcher.ts:1-90` (128 lines), counted the lines by hand,
 *      mis-cited the range four times and concluded that code was MISSING
 *      while it sat at L91–L93;
 *   2. the tool never said that 38 more lines follow, so the worker believed
 *      it had seen the whole file;
 *   3. the evidence ledger stored a range that reached PAST the end of the
 *      file (`read 1-82 (64 lines)`), so the coverage map claimed lines that
 *      do not exist.
 *
 * THE FIX (the blueprint, L4378–L4379):
 *   - every returned line carries its REAL 1-based number (`86: ...`);
 *   - `hasMore` reflects the lines REALLY left (`to < lines.length`);
 *   - the last line is the EOF notice when the file continues;
 *   - `effectiveLedgerRange` answers `undefined` for a read that is entirely
 *     past the end of the file.
 *
 * The tests use REAL files in a REAL temp dir (`os.tmpdir()`), so they run
 * on Windows exactly like on CI.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { runReadCodeBlock } from '../read-code-block-tool.js';
import type { SymbolLocator } from '../symbol-locator.js';
import { buildEntry, effectiveLedgerRange } from '../../peer/evidence-ledger-entry.js';
import { checkQuotedCode } from '../../peer/submit-finding-source-checks.js';
import type { StructuredFindingInput } from '../../peer/models/structured-finding.js';

let ROOT = '';

/** A locator that always reports a FRESH index (the read is not the subject). */
function freshLocator(): SymbolLocator {
  return {
    locate: vi.fn(async () => ({ rows: [], classMethods: [] })),
    extractSignatures: vi.fn(async () => []),
    fetchSymbolCorpus: vi.fn(async () => []),
    reindex: vi.fn(async () => true),
    fileMeta: vi.fn(async () => ({ found: true, content_hash: null, line_count: null })),
  } as unknown as SymbolLocator;
}

/** Write a file of `count` numbered lines (trailing `\n` when asked). */
function writeLines(rel: string, count: number, trailingNewline = false): string {
  const abs = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const body = Array.from({ length: count }, (_, i) => `const value${i + 1} = ${i + 1};`).join('\n');
  fs.writeFileSync(abs, trailingNewline ? `${body}\n` : body, 'utf8');
  return rel;
}

/** Read a range through the real tool and return its envelope. */
async function read(rel: string, start: number, end: number) {
  const env = await runReadCodeBlock(ROOT, freshLocator(), { file_path: rel, start_line: start, end_line: end });
  expect(env.status).toBe('ok');
  if (env.status !== 'ok') throw new Error('expected an ok envelope');
  return env;
}

beforeEach(() => {
  ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-jj24-'));
});

afterEach(() => {
  fs.rmSync(ROOT, { recursive: true, force: true });
});

describe('SA4E-445 JJ24 — read_code_block numbers its lines', () => {
  it('AC#1 — a 64-line file with a trailing \\n: endLine 64, totalLines 64, hasMore false', async () => {
    const rel = writeLines('src/short.ts', 64, true);
    const env = await read(rel, 1, 80);
    expect(env.endLine).toBe(64);
    expect(env.totalLines).toBe(64);
    expect(env.hasMore).toBe(false);
    // the trailing empty line is NOT a line of the file
    expect(env.content.split('\n')).toHaveLength(64);
    expect(env.content).not.toContain('EOF NOT REACHED');
  });

  it('AC#2 — a 128-line file read 1..90: hasMore true, the lines are numbered, the EOF notice names the rest', async () => {
    const rel = writeLines('src/long.ts', 128);
    const env = await read(rel, 1, 90);
    expect(env.hasMore).toBe(true);
    expect(env.endLine).toBe(90);
    expect(env.totalLines).toBe(128);
    // every returned line carries its REAL number
    expect(env.content).toContain('86: const value86 = 86;');
    expect(env.content.split('\n')[85]).toBe('86: const value86 = 86;');
    expect(env.content).not.toMatch(/^\s*91: /m);
    // the last line names the lines that still follow
    expect(env.content).toContain('EOF NOT REACHED — lines 91-128 follow');
    const last = env.content.split('\n').at(-1)!;
    expect(last.startsWith('// [EOF NOT REACHED')).toBe(true);
    expect(last).not.toMatch(/^\d+: /);
  });

  it('AC#2 — the numbers are the REAL line numbers of the file (a mid-file range)', async () => {
    const rel = writeLines('src/mid.ts', 128);
    const env = await read(rel, 40, 60);
    expect(env.startLine).toBe(40);
    expect(env.endLine).toBe(60);
    expect(env.content.split('\n')[0]).toBe('40: const value40 = 40;');
    expect(env.content.split('\n')[20]).toBe('60: const value60 = 60;');
    expect(env.hasMore).toBe(true);
    expect(env.content).toContain('EOF NOT REACHED — lines 61-128 follow');
  });

  it('the hard cap (800 lines) clamps the slice AND still reports the lines that follow', async () => {
    const rel = writeLines('src/huge.ts', 1000);
    const env = await read(rel, 1, 2000);
    expect(env.hasMore).toBe(true);
    expect(env.endLine).toBe(800);
    expect(env.totalLines).toBe(1000);
    expect(env.content.split('\n')[799]).toBe('800: const value800 = 800;');
    expect(env.content).toContain('EOF NOT REACHED — lines 801-1000 follow');
  });
});

describe('SA4E-445 JJ24 — the ledger never stores a range past the end of the file', () => {
  it('AC#3 — effectiveLedgerRange(65, 82) of a 64-line file is undefined (no range at all)', () => {
    const rel = writeLines('src/short.ts', 64, true);
    expect(effectiveLedgerRange(rel, 65, 82, ROOT)).toBeUndefined();
  });

  it('AC#3 — a read past the end does NOT put "1-82 (64 lines)" into the ledger', () => {
    const rel = writeLines('src/short.ts', 64, true);
    const event = {
      phase: 'end' as const,
      id: 'jj24-1',
      name: 'read_code_block' as const,
      args: { file_path: rel, start_line: 65, end_line: 82 },
      result: '{"status":"ok","content":""}',
    };
    const entry = buildEntry('jj24-1', 'read_code_block', { file_path: rel, start_line: 65, end_line: 82 }, event, ROOT);
    expect(entry.lineEnd).toBe(0);
    expect(entry.found).toBe(false);
    expect(entry.contentHash).toBeUndefined();
    // no range reaches past the file
    expect(`${entry.lineStart}-${entry.lineEnd}`).not.toContain('82');
  });

  it('a read INSIDE the file still stores the effective (clamped) range', () => {
    const rel = writeLines('src/short.ts', 64, true);
    expect(effectiveLedgerRange(rel, 1, 82, ROOT)).toEqual({ start: 1, end: 64 });
  });
});

describe('SA4E-445 JJ24 — the numbered content is still consumable', () => {
  it('a quote copied out of a numbered read still matches the source (JJ23 normalize)', async () => {
    const rel = writeLines('src/quoted.ts', 40);
    const env = await read(rel, 10, 20);
    const quoted = env.content.split('\n').slice(0, 3).join('\n');
    expect(quoted).toContain('10: const value10 = 10;');
    const input: StructuredFindingInput = {
      file_path: rel,
      start_line: 10,
      end_line: 12,
      quoted_code: quoted,
      severity: 'HIGH',
      symptom: 'the quoted block does not match the source on disk',
      root_cause: 'the numbered prefix is not stripped before the comparison',
    };
    const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\n');
    expect(checkQuotedCode(raw, input)).toBeUndefined();
  });
});
