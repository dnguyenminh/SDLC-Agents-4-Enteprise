/**
 * SA4E-445 PHẦN 9 — the shared fixtures of the CC1..CC3 suite.
 *
 * The fixture workspace holds ONE real file so the host can verify a citation
 * against the REAL source on disk (the same grounding rules as
 * `submit_finding`).
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { loadLedger, saveLedger, type LedgerEntry } from '../../peer/evidence-ledger.js';

/** The real source of the fixture file (3 lines of executable code). */
export const FIXTURE_FILE = 'src/thing.ts';
export const FIXTURE_CONTENT = [
  'export const thing = () => {',
  '  return 42;',
  '};',
].join('\n');

/** A fixture workspace with ONE real file + an evidence ledger. */
export interface Fixture {
  root: string;
  sessionId: string;
  file: string;
  cleanup: () => void;
}

/** Write the fixture file + the ledger of ONE read range. */
export function makeFixture(readRange?: { start: number; end: number }): Fixture {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-cc-'));
  const sessionId = 'tab-cc-fixture';
  const file = path.join(root, FIXTURE_FILE);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, FIXTURE_CONTENT, 'utf8');
  if (readRange) {
    const entry: LedgerEntry = {
      id: 'e-1', tool: 'read_code_block', kind: 'file-read', args: {},
      file: FIXTURE_FILE, lineStart: readRange.start, lineEnd: readRange.end,
      symbols: [], found: true, contentHash: 'abc123', at: new Date().toISOString(),
    };
    const ledger = loadLedger(sessionId, root);
    ledger.entries.push(entry);
    saveLedger(ledger);
  }
  return { root, sessionId, file: FIXTURE_FILE, cleanup: () => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ } } };
}

/** A conclusion line for the fixture file. */
export function findingLine(line = 2, text = 'the value is hard-coded'): string {
  return `FINDING: ${FIXTURE_FILE}:${line} — ${text}`;
}
