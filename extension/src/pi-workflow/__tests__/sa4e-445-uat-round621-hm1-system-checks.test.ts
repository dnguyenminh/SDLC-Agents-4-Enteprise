/**
 * SA4E-445 Vòng 6.2 (HM1) — THE SCOPE LABELS MUST NOT LIE.
 *
 * THE DEFECT IT FIXES (measured by the SM on the live session
 * `2516e41f-8551-47cc-964d-53207d08d452`): 13 scope labels, 10 of them FALSE
 * positives — the report told the user that workers did not read files they
 * HAD read (and the coordinator report inherited the warning).
 *
 * THE RULES THIS SUITE PINS
 *   HM1-1 — the comparison is CASE-INSENSITIVE (`ModuleRegistry.ts` ⇔ the
 *           ledger `moduleregistry.ts`);
 *   HM1-2 — a PROSE token is never a file (`Promise.allSettled`,
 *           `Array.isArray`, `TakeNotes.usingAnEmptyNotepad`,
 *           `BrowseTheWeb.usingBrowserSession`, a bare `d.ts`, `v1.56`,
 *           `.message-list`);
 *   HM1-3 — the BASENAME of a file the worker read is verified (`cast.ts`
 *           ⇔ the ledger `e2e/src/cast.ts`);
 *   HM1-4 — a DENIAL line is never labelled (`could not re-read`,
 *           `not read this session`, `not actually read this session`);
 *   HM1-5 — the COORDINATOR merges the ledgers of its WORKERS (the
 *           coordinator has no ledger of its own);
 *   HM1-6 — a file that is in NEITHER the coordinator NOR a worker IS
 *           labelled (the guard still works).
 *
 * (The LIVE REPLAY of the 10 worker findings lives in the sibling suite
 * `...-hm1-live-replay.test.ts` — one concern per file.)
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { addSystemChecks } from '../peer/report-sanitize-system-checks.js';
import { appendWorkerFindingsIndex } from '../session-host/worker-findings-index.js';

/** The label the sanitizer appends to an unverified scope claim. */
const LABEL = '[SYSTEM-CHECK: not read this session]';

let WS = '';
let SESSION = '';

/** Write the evidence ledger of ONE session (the files it really read). */
function writeLedger(root: string, sessionId: string, files: string[]): void {
  const dir = path.join(root, '.code-intel', 'sessions', sessionId);
  fs.mkdirSync(dir, { recursive: true });
  const entries = files.map((file) => ({
    kind: 'file-read', tool: 'read', found: true, lineStart: 1, lineEnd: 5, file, args: {},
  }));
  const ledger = {
    version: 1, sessionId, workspaceRoot: root, updatedAt: new Date().toISOString(),
    entries, cursor: { findings: [], activeId: null },
  };
  fs.writeFileSync(path.join(dir, 'evidence-ledger.json'), JSON.stringify(ledger), 'utf8');
}

/** Create a source file of the fixture workspace (the ledger needs it on disk). */
function createFile(root: string, rel: string): void {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, 'line\n'.repeat(20), 'utf8');
}

beforeEach(() => {
  WS = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-r621-hm1-'));
  SESSION = `sess-r621-${Date.now()}-${Math.random().toString(36).slice(2)}`;
});
afterEach(() => {
  try { fs.rmSync(WS, { recursive: true, force: true }); } catch { /* best-effort */ }
});

describe('SA4E-445 vòng 6.2 HM1 — the path algebra of the scope labels', () => {
  it('(HM1-1) the comparison is CASE-INSENSITIVE (the ledger is lower-case)', () => {
    createFile(WS, 'src/pi-workflow/peer/moduleregistry.ts');
    writeLedger(WS, SESSION, ['src/pi-workflow/peer/moduleregistry.ts']);
    const out = addSystemChecks('I checked src/pi-workflow/peer/ModuleRegistry.ts', WS, SESSION);
    expect(out).not.toContain(LABEL);
  });

  it('(HM1-2) a PROSE token is never a file (0 false labels)', () => {
    const text = [
      'I checked Promise.allSettled and Array.isArray.',
      'I reviewed TakeNotes.usingAnEmptyNotepad and BrowseTheWeb.usingBrowserSession.',
      'I read the exact d.ts text and the v1.56 tag and the .message-list selector.',
    ].join('\n');
    expect(addSystemChecks(text, WS, SESSION)).not.toContain(LABEL);
  });

  it('(HM1-2b) a PATH form of the same token IS still a file (the guard works)', () => {
    const out = addSystemChecks('I checked types/d.ts and src/pi-workflow/peer/B.ts', WS, SESSION);
    expect(out).toContain(LABEL);
  });

  it('(HM1-3) the BASENAME of a file the worker read is verified', () => {
    createFile(WS, 'e2e/src/cast.ts');
    createFile(WS, 'e2e/src/screenplay/questions/ChatReplyText.ts');
    createFile(WS, 'e2e/src/screenplay/interactions/withWorkbench.ts');
    writeLedger(WS, SESSION, [
      'e2e/src/cast.ts', 'e2e/src/screenplay/questions/ChatReplyText.ts',
      'e2e/src/screenplay/interactions/withWorkbench.ts',
    ]);
    const text = 'I checked cast.ts and ChatReplyText.ts and withWorkbench.ts';
    expect(addSystemChecks(text, WS, SESSION)).not.toContain(LABEL);
  });

  it('(HM1-8) an ABSOLUTE citation of a file the worker read is verified', () => {
    // SA4E-445 Vòng 6.2 (HM1): the model writes the ABSOLUTE path of the file
    // the ledger calls `e2e/src/cast.ts` (the TA fix F7 of the grounding) ⇒
    // the citation is NOT a fabrication ⇒ it must NOT be labelled.
    createFile(WS, 'e2e/src/cast.ts');
    writeLedger(WS, SESSION, ['e2e/src/cast.ts']);
    const text = [
      'I checked C:\\repo\\e2e\\src\\cast.ts',
      'I checked C:\\repo\\e2e\\src\\ghost.ts',
    ].join('\n');
    const out = addSystemChecks(text, WS, SESSION);
    const labelled = out.split('\n').filter((l) => l.includes(LABEL));
    expect(labelled).toHaveLength(1);
    expect(labelled[0]).toContain('ghost.ts');
  });
});

describe('SA4E-445 vòng 6.2 HM1 — the denial lines are never labelled', () => {
  it('(HM1-4) a DENIAL line carries NO label', () => {
    const text = [
      'I could not re-read `node_modules/pino` to confirm the exact d.ts text.',
      '**backend/src/vitest.ksa252.config.ts** — not read this session; marked unverified.',
      '- backend/src/zod-version-guard.test.ts — not actually read this session; cannot verify, so marked unverified.',
    ].join('\n');
    expect(addSystemChecks(text, WS, SESSION)).not.toContain(LABEL);
  });
});

describe('SA4E-445 vòng 6.2 HM1 — the coordinator merges the ledgers of its workers', () => {
  it('(HM1-5/HM1-6) the worker file is verified, the unknown file is labelled', () => {
    const coord = `${SESSION}-coord`;
    const worker = `${SESSION}-worker`;
    createFile(WS, 'src/pi-workflow/peer/A.ts');
    writeLedger(WS, worker, ['src/pi-workflow/peer/A.ts']);
    appendWorkerFindingsIndex(coord, WS, {
      kbId: 1, role: 'dev-agent', scope: 'dev-agent → src', round: 1,
      verifier: false, chars: 10, createdAt: 'x', workerTabId: worker,
    });
    // TWO lines (one file per line) ⇒ each line carries its OWN label (a
    // single line with both paths would carry ONE label for the first
    // unverified file ⇒ the test could not tell the two cases apart).
    const text = [
      'I checked src/pi-workflow/peer/A.ts',
      'I checked src/pi-workflow/peer/B.ts',
    ].join('\n');
    const out = addSystemChecks(text, WS, coord);
    const labelled = out.split('\n').filter((l) => l.includes(LABEL));
    expect(labelled).toHaveLength(1);
    expect(labelled[0]).toContain('src/pi-workflow/peer/B.ts');
  });
});
