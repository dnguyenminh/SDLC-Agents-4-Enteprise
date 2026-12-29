/**
 * SA4E-445 Vòng 6.2.2 (HM6) — the FIXTURES of the deep-compact suite.
 *
 * The workspace is a REAL temp directory and the ledger is a REAL file on
 * disk (`.code-intel/sessions/<id>/evidence-ledger.json`) — the suite never mocks
 * the ledger: the production code reads it with `loadLedger`.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { emptyLedger, saveLedger, type LedgerEntry, type LedgerFile } from '../../peer/evidence-ledger.js';
import type { CompactionSummary } from '../../peer/models/compaction-summary.js';

/** A temp workspace with a real ledger. */
export interface Workspace {
  root: string;
  sessionId: string;
  cleanup: () => void;
}

/** Create a temp workspace (the ledger starts empty). */
export function makeWorkspace(sessionId = 'hm6-deep-compact'): Workspace {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-hm6-'));
  return { root, sessionId, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

/** A ledger entry of a FAILED read (the ghost file). */
export function failedRead(id: string, file: string, result?: string): LedgerEntry {
  return {
    id, tool: 'read_code_block', kind: 'file-read', args: {}, file,
    lineStart: 1, lineEnd: 90, symbols: [], found: false,
    result, at: new Date().toISOString(),
  };
}

/** A ledger entry of a SUCCESSFUL read (the file really exists). */
export function okRead(id: string, file: string, root: string): LedgerEntry {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), 'const x = 1;\n'.repeat(40));
  return {
    id, tool: 'read_code_block', kind: 'file-read', args: {}, file,
    lineStart: 1, lineEnd: 40, symbols: [], found: true,
    contentHash: id, at: new Date().toISOString(),
  };
}

/** A ledger entry of a FAILED symbol search. */
export function failedSearch(id: string, symbol: string): LedgerEntry {
  return {
    id, tool: 'grep', kind: 'symbol-search', args: {}, symbols: [symbol],
    found: false, at: new Date().toISOString(),
  };
}

/** Write the ledger of a session (the REAL file on disk). */
export function writeLedger(root: string, sessionId: string, entries: LedgerEntry[]): LedgerFile {
  const ledger = emptyLedger(sessionId, root);
  ledger.entries.push(...entries);
  saveLedger(ledger);
  return ledger;
}

/** The section of a block (the lines between its title and the next title). */
export function sectionOf(block: string, title: string): string {
  const at = block.indexOf(`\n${title}\n`);
  if (at < 0) return '';
  const rest = block.slice(at + title.length + 2);
  const next = rest.indexOf('\n\n');
  return next < 0 ? rest : rest.slice(0, next);
}

/** N long lines (the content of a section). */
function many(n: number, text: string): string[] {
  return Array.from({ length: n }, (_, i) => `${text} ${i + 1} ${'detail '.repeat(12)}`);
}

/** A RICH digest (the seven sections, many long lines) — the AC-12 fixture. */
export function richSummary(): CompactionSummary {
  const decisions = many(8, 'DECISION: the value is hard-coded at src/a.ts');
  const context = many(6, 'IMPORTANT: the worker read src/a.ts and found nothing');
  return {
    decisions, context, source: 'llm',
    sections: {
      objective: many(2, 'the review of the compaction'),
      requirements: many(3, 'the agent must cite file:line'),
      decisions,
      completed: many(3, 'the agent read 5 files'),
      active: many(3, 'the agent reviews the auth module'),
      blocked: many(2, 'the agent cannot read the generated file'),
      nextMove: many(2, 'the agent writes the final report'),
      relevantFiles: many(5, 'src/abcdefghijklmnopqrstuvwxy/file'),
      importantContext: context,
    },
  };
}
