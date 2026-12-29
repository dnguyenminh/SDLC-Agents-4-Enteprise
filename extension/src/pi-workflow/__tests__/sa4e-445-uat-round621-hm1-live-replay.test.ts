/**
 * SA4E-445 Vòng 6.2 (HM1) — THE LIVE REPLAY OF THE 10 WORKER FINDINGS.
 *
 * THE EVIDENCE (the live UAT session `2516e41f-8551-47cc-964d-53207d08d452`):
 *   13 scope labels were attached to the 10 worker findings files and 10 of
 *   them were FALSE positives — a worker that said "I could not re-read
 *   `node_modules/pino`" was labelled as if it HAD read the file, and a
 *   worker that read `e2e/src/cast.ts` was labelled because it wrote the BARE
 *   name `cast.ts`.
 *
 * THE RULE THIS SUITE PINS
 *   HM1-7 — the replay of the REAL findings files leaves ZERO labels
 *           (the baseline on disk is 13).
 *
 * The replay restores the ORIGINAL text (the old label is stripped from the
 * end of the line) and re-runs `addSystemChecks()` with the worker tab id of
 * each file (the findings index maps them). When the live session is gone the
 * suite SKIPS (a missing artifact is never a red proof).
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { addSystemChecks } from '../peer/report-sanitize-system-checks.js';

const REPO = path.resolve(__dirname, '../../../..');
const LIVE_SESSION = '2516e41f-8551-47cc-964d-53207d08d452';
const LIVE_DIR = path.join(REPO, '.code-intel', 'sessions', LIVE_SESSION);
const FINDINGS_DIR = path.join(LIVE_DIR, 'findings');
const INDEX_FILE = path.join(LIVE_DIR, 'worker-findings-index.json');

/** The label the live run appended (the replay removes it first). */
const OLD_LABEL = ' [SYSTEM-CHECK: not read this session]';

/** One row of the worker-findings index (the worker tab id + its file). */
interface IndexRow {
  workerTabId?: string;
  localPath?: string;
}

/** The rows of the live worker-findings index ([] when the artifact is gone). */
function readIndex(): IndexRow[] {
  if (!fs.existsSync(INDEX_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
    return Array.isArray(parsed?.entries) ? parsed.entries : [];
  } catch {
    return [];
  }
}

/** The worker tab id of ONE findings file (the index maps it by its name). */
function tabIdOf(index: readonly IndexRow[], file: string): string {
  const base = path.basename(file).toLowerCase();
  const row = index.find((e) => path.basename(e.localPath ?? '').toLowerCase() === base);
  return row?.workerTabId ?? '';
}

/** The ORIGINAL text of a findings file (the old label is stripped). */
function originalText(file: string): string {
  return fs.readFileSync(file, 'utf8').split(OLD_LABEL).join('');
}

/** How many scope labels the text still carries. */
function labelCount(text: string): number {
  return text.split('[SYSTEM-CHECK: not read this session]').length - 1;
}

describe('SA4E-445 vòng 6.2 HM1 — the LIVE REPLAY of the worker findings', () => {
  it('(HM1-7) the 10 live findings files carry ZERO scope labels', () => {
    if (!fs.existsSync(FINDINGS_DIR) || !fs.existsSync(INDEX_FILE)) {
      process.stdout.write('[SA4E-445 r621 HM1] live session artifact missing — the replay is SKIPPED\n');
      return;
    }
    const index = readIndex();
    const files = fs.readdirSync(FINDINGS_DIR).filter((f) => f.endsWith('.md'));
    expect(files.length).toBeGreaterThan(0);
    let baseline = 0;
    for (const name of files) {
      const file = path.join(FINDINGS_DIR, name);
      const before = labelCount(fs.readFileSync(file, 'utf8'));
      baseline += before;
      const tabId = tabIdOf(index, file);
      expect(tabId).not.toBe('');
      const after = labelCount(addSystemChecks(originalText(file), REPO, tabId));
      expect(after, `the replay of ${name} left ${after} label(s)`).toBe(0);
    }
    process.stdout.write(`[SA4E-445 r621 HM1] live replay: ${files.length} files, baseline labels = ${baseline}\n`);
    expect(baseline).toBe(13);
  });
});
