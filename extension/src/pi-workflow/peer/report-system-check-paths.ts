/**
 * SA4E-445 Vòng 6.2 (HM1) — the PATH algebra of the scope system-checks.
 *
 * THE FALSE POSITIVES IT KILLS (measured on the live session
 * `2516e41f-8551-47cc-964d-53207d08d452`: 13 labels, 10 of them FALSE):
 *   - `Promise.allSettled`, `Array.isArray`, `TakeNotes.usingAnEmptyNotepad`
 *     were read as FILE PATHS (the old pattern matched ANY `word.word`);
 *   - `cast.ts` (a BARE file name) was NOT the path of the ledger
 *     (`e2e/src/cast.ts`) ⇒ a file the worker REALLY read was labelled;
 *   - `ModuleRegistry.ts` vs the ledger `ModuleRegistry.ts` — the comparison
 *     was CASE-SENSITIVE.
 *
 * THE RULES:
 *   1. the keys are NORMALIZED (`\` → `/`, no `./`, lower-case);
 *   2. a token is a FILE only when its extension is a REAL source extension;
 *   3. a token never starts with `.` (`.message-list` is a CSS selector);
 *   4. the stem of a BARE token is at least 2 chars (`d.ts` alone is prose);
 *   5. a BARE token matches the BASENAME of a file the worker really read.
 */
import { verifiedReadFilesWithRanges } from './worker-read-coverage.js';
import { readWorkerFindingsIndex } from '../session-host/worker-findings-index.js';

/** The extensions a FILE citation may carry (never `allSettled` / `isArray`). */
const FILE_EXTENSIONS = new Set([
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts',
  'py', 'go', 'java', 'cs', 'svelte', 'vue',
  'json', 'md', 'yml', 'yaml', 'sql', 'css', 'scss', 'html', 'sh', 'ps1',
]);

/** A broad path CANDIDATE (the real check is `isFileToken`). */
const CANDIDATE_RE = /[A-Za-z0-9_.\-\/\\]+/g;

/** The comparable form of a path (the separators + the case). */
export function normalizePathKey(file: string): string {
  return (file ?? '').replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
}

/** The last segment of a path (`backend/src/a.ts` → `a.ts`). */
export function basenameOf(file: string): string {
  const key = normalizePathKey(file);
  return key.slice(key.lastIndexOf('/') + 1);
}

/** The extension of a candidate (`a.ts` → `ts`; empty when there is none). */
function extensionOf(candidate: string): string {
  const base = basenameOf(candidate);
  const at = base.lastIndexOf('.');
  return at < 0 ? '' : base.slice(at + 1).toLowerCase();
}

/** The stem of a candidate (`a.ts` → `a`; `types/d.ts` → `types/d`). */
function stemOf(candidate: string): string {
  const base = basenameOf(candidate);
  const at = base.lastIndexOf('.');
  return at < 0 ? base : base.slice(0, at);
}

/**
 * True when the candidate is a FILE citation (a REAL extension + a real stem).
 *
 * A token that starts with `.` is a SELECTOR (`.message-list`), never a file.
 * A BARE token needs a stem of at least 2 chars (`d.ts` in prose is not a
 * file) — a token WITH a folder keeps its stem (`types/d.ts` stays a file).
 */
export function isFileToken(candidate: string): boolean {
  const key = normalizePathKey((candidate ?? '').trim());
  if (!key || key.startsWith('.')) return false;
  if (!FILE_EXTENSIONS.has(extensionOf(key))) return false;
  if (key.includes('/')) return true;
  return stemOf(key).length >= 2;
}

/** The FILE tokens of one line (the prose is never a path). */
export function extractFileTokens(line: string): string[] {
  const out: string[] = [];
  for (const m of (line ?? '').matchAll(CANDIDATE_RE)) {
    if (isFileToken(m[0])) out.push(m[0]);
  }
  return out;
}

/** The files a session REALLY read (the paths + the basenames). */
export interface VerifiedPaths {
  /** The normalized full paths of the verified files. */
  paths: Set<string>;
  /** The normalized basenames of the verified files. */
  basenames: Set<string>;
}

/**
 * True when the candidate names a file the worker REALLY read.
 *
 * A FULL path matches the verified paths; a BARE name matches the BASENAME of
 * a verified file (`cast.ts` ⇔ `e2e/src/cast.ts`); an ABSOLUTE path matches
 * the SUFFIX of a verified file (the TA fix F7 of the grounding: the model
 * writes `C:\repo\e2e\src\cast.ts` for the file the ledger calls
 * `e2e/src/cast.ts` ⇒ the citation is NOT a fabrication).
 */
export function isVerifiedPath(
  candidate: string, paths: ReadonlySet<string>, basenames: ReadonlySet<string>,
): boolean {
  const key = normalizePathKey(candidate);
  if (paths.has(key)) return true;
  if (!key.includes('/')) return basenames.has(basenameOf(key));
  if (!key.startsWith('/')) return false;
  for (const p of paths) {
    if (p && key.endsWith(`/${p}`)) return true;
  }
  return false;
}

/** The paths of the files ONE session really read (its own evidence ledger). */
function ledgerPaths(sessionId: string, workspaceRoot: string): string[] {
  try {
    return verifiedReadFilesWithRanges(sessionId, workspaceRoot).map((r) => r.path);
  } catch {
    return [];
  }
}

/** The worker tab ids of a session (the findings index — fail-open). */
function workerTabIds(sessionId: string, workspaceRoot: string): string[] {
  try {
    return readWorkerFindingsIndex(sessionId, workspaceRoot)
      .map((e) => e.workerTabId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
  } catch {
    return [];
  }
}

/**
 * The verified paths of a session: its OWN ledger PLUS the ledgers of its
 * workers (the coordinator has no ledger of its own — its workers do).
 */
export function getVerifiedPaths(sessionId: string, workspaceRoot: string): VerifiedPaths {
  const raw = [...ledgerPaths(sessionId, workspaceRoot)];
  for (const tabId of workerTabIds(sessionId, workspaceRoot)) {
    raw.push(...ledgerPaths(tabId, workspaceRoot));
  }
  const paths = new Set<string>();
  const basenames = new Set<string>();
  for (const p of raw) {
    const key = normalizePathKey(p);
    if (!key) continue;
    paths.add(key);
    basenames.add(basenameOf(key));
  }
  return { paths, basenames };
}
