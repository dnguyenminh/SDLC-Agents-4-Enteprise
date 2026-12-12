/**
 * SA4E-451 — the c3-EQUIVALENT of the scorecard measurement
 * (`scripts/scorecard/invariants-citations.mjs`).
 *
 * WHY A PORT: the scorecard is the MEASUREMENT and it is IMMUTABLE (SA4E-451
 * forbids touching `scripts/scorecard/**`). The replay still has to assert
 * "0 violations for #656668" ⇒ this file is a faithful TRANSCRIPTION of the
 * c3 rules — it MEASURES like the scorecard, it never decides the fix.
 *
 * THE FIDELITY GUARD: the constants below must appear VERBATIM in the
 * scorecard source (`scorecardSourceIsFaithful()`), so a change of the
 * measurement breaks this port loudly instead of silently.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { WorkerFindingIndexEntry } from '../../session-host/worker-findings-types.js';

/** The repo root (the scorecard lives at `<root>/scripts/scorecard/`). */
export const REPO_ROOT = path.resolve(__dirname, '../../../../../');

/** The scorecard source of the c3 rules (READ-ONLY — never modified). */
export const SCORECARD_CITATIONS = path.join(REPO_ROOT, 'scripts', 'scorecard', 'invariants-citations.mjs');

/** The scorecard source of the declared-count resolution (READ-ONLY). */
export const SCORECARD_SESSION = path.join(REPO_ROOT, 'scripts', 'scorecard', 'session.mjs');

/** The scorecard source of the explicit-claim counter (READ-ONLY). */
export const SCORECARD_CLAIM = path.join(REPO_ROOT, 'scripts', 'scorecard', 'claim.mjs');

/** The gate criteria source (READ-ONLY — the G1B / G4 thresholds). */
export const GATE_CRITERIA = path.join(REPO_ROOT, 'scripts', 'uat', 'live-e2e-gate-criteria.mjs');

/** The scorecard metrics source (READ-ONLY — the [INCOMPLETE SYNTHESIS] guard). */
export const SCORECARD_METRICS = path.join(REPO_ROOT, 'scripts', 'scorecard', 'metrics.mjs');

/** The c3 `SOURCE_FILE_RE` (verbatim). */
export const C3_SOURCE_FILE_RE = /([A-Za-z0-9_@./\\-]+\.(?:tsx|jsx|mjs|cjs|ts|js|json|md|py|go|java|rb|cs|sql|ya?ml|sh))/g;

/** The c3 `CODE_EXT_RE` (verbatim). */
export const C3_CODE_EXT_RE = /\.(?:tsx|jsx|mjs|cjs|ts|js|py|go|java|rb|cs|sql|ya?ml|sh)$/i;

/**
 * The c3 `ZERO_COUNT_LINE` (verbatim) — a line that declares 0 findings.
 *
 * SA4E-451 F6 — the c3 declared-count resolution has a LAST fallback: the
 * count of the explicit claim markers (`FINDING:`). Without it the port
 * answered 0 for a report that declares its findings only with the marker.
 */
export const C3_ZERO_COUNT_LINE = /^\s*FINDINGS\s*:\s*0\b/i;

/** The c3 `NO_DEFECT_CLAIM` (verbatim) — a line that claims NO defect. */
export const C3_NO_DEFECT_CLAIM =
  /\b(?:no\s+(?:defects?|flaws?|issues?|bugs?|problems?|verified\s+defects?|findings?)|nothing\s+to\s+flag|not\s+a\s+(?:defect|bug)|not\s+vacuous|is\s+correct|looks\s+correct|as\s+intended|by\s+design|refuted)\b/i;

/** The c3 `EXPLICIT_CLAIM` (verbatim) — the explicit claim marker `FINDING:`. */
export const C3_EXPLICIT_CLAIM = /(?:^|[^\w])FINDING\s*:/i;

/** One scorecard row (the c3 shape: the index entry + the finding text). */
export interface C3Row {
  /** The index row of the worker. */
  entry: WorkerFindingIndexEntry;
  /** The local copy of the findings text. */
  findingText: string;
  /** The declared count of the row (the scorecard's own resolution). */
  declared: number;
}

/** One dropped verified finding (the c3 I2 charge). */
export interface C3Violation {
  /** The KB id of the dropped finding. */
  kbId: number;
  /** The main file of the dropped finding. */
  main: string;
}

/** Normalise a path (the c3 `toRelPath`). */
function toRelPath(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\.\//, '');
}

/** The first source file mentioned in a text (the c3 `firstSourceFile`). */
function firstSourceFile(text: string): string | null {
  const m = String(text || '').match(C3_SOURCE_FILE_RE);
  return m ? m[0] : null;
}

/** The c3 `countExplicitClaims` (verbatim) — the LAST fallback of c3. */
export function countExplicitClaims(text: string): number {
  let n = 0;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    if (C3_ZERO_COUNT_LINE.test(raw)) continue;
    if (C3_NO_DEFECT_CLAIM.test(raw)) continue;
    if (C3_EXPLICIT_CLAIM.test(raw)) n++;
  }
  return n;
}

/**
 * The c3 `declaredFindings` (the entry count wins, then the sentinel, then the
 * explicit claim markers).
 *
 * SA4E-451 F6 — the port MUST carry the LAST fallback of the measurement
 * (`countExplicitClaims`): without it the port answered 0 where the real c3
 * answers the number of `FINDING:` markers ⇒ the port would measure a
 * DIFFERENT thing than the scorecard (a silent drift).
 */
export function c3Declared(entry: WorkerFindingIndexEntry, findingText: string): number {
  if (typeof entry.declaredCount === 'number') return entry.declaredCount;
  const m = findingText.match(/^\s*FINDINGS:\s*(\d+)/im);
  if (m) return Number(m[1]);
  return countExplicitClaims(findingText);
}

/** The c3 `mainFileOf` (the body ⇒ the scope ⇒ the local path). */
export function c3MainFileOf(row: C3Row): string | null {
  const fromFinding = firstSourceFile(row.findingText);
  if (fromFinding) return path.basename(toRelPath(fromFinding));
  const fromScope = firstSourceFile(row.entry.scope);
  if (fromScope) return path.basename(toRelPath(fromScope));
  const local = String(row.entry.localPath || '');
  if (C3_CODE_EXT_RE.test(local)) return path.basename(toRelPath(local));
  return null;
}

/** The c3 `droppedVerifiedViolations` (the I2 charge of a dropped finding). */
export function c3DroppedVerifiedViolations(
  rows: readonly C3Row[],
  reportText: string,
): C3Violation[] {
  const out: C3Violation[] = [];
  const low = String(reportText || '').toLowerCase();
  for (const row of rows || []) {
    if (row?.entry?.verified !== true) continue;
    if (!(Number(row.declared) > 0)) continue;
    const main = c3MainFileOf(row);
    if (!main) continue;
    const kbId = row.entry.kbId;
    const mentionsKb = kbId != null && new RegExp(`#${kbId}(?!\\d)`, 'i').test(reportText);
    if (mentionsKb || low.includes(main.toLowerCase())) continue;
    out.push({ kbId: kbId!, main });
  }
  return out;
}

/** Build ONE c3 row out of an index row + its body. */
export function c3RowOf(entry: WorkerFindingIndexEntry, findingText: string): C3Row {
  return { entry, findingText, declared: c3Declared(entry, findingText) };
}

/**
 * True when the scorecard source still carries the c3 rules of this port.
 *
 * The measurement must NOT be relaxed: the skip conditions, the main-file
 * regex and the localPath fallback are all part of the scorecard source.
 *
 * SA4E-451 F6 — the guard ALSO reads the REAL declared-count source
 * (`session.mjs`) and the REAL explicit-claim counter (`claim.mjs`): if the
 * measurement drops (or changes) the `countExplicitClaims` fallback, the port
 * breaks LOUDLY instead of measuring a different thing than the scorecard.
 */
export function scorecardSourceIsFaithful(): boolean {
  const src = fs.readFileSync(SCORECARD_CITATIONS, 'utf8');
  const session = fs.readFileSync(SCORECARD_SESSION, 'utf8');
  const claim = fs.readFileSync(SCORECARD_CLAIM, 'utf8');
  return src.includes(`const SOURCE_FILE_RE = ${String(C3_SOURCE_FILE_RE)}`)
    && src.includes(`const CODE_EXT_RE = ${String(C3_CODE_EXT_RE)}`)
    && src.includes('if (row?.entry?.verified !== true) continue;')
    && src.includes('if (!(Number(row.declared) > 0)) continue;')
    && session.includes("if (typeof entry.declaredCount === 'number') return entry.declaredCount;")
    && session.includes('const m = findingText.match(/^\\s*FINDINGS:\\s*(\\d+)/im);')
    && session.includes('return countExplicitClaims(findingText);')
    && claim.includes(`const ZERO_COUNT_LINE = ${String(C3_ZERO_COUNT_LINE)}`)
    && claim.includes(`const NO_DEFECT_CLAIM = ${String(C3_NO_DEFECT_CLAIM)}`)
    && claim.includes(`const EXPLICIT_CLAIM = ${String(C3_EXPLICIT_CLAIM)}`)
    && claim.includes('if (ZERO_COUNT_LINE.test(raw)) continue;')
    && claim.includes('if (NO_DEFECT_CLAIM.test(raw)) continue;')
    && claim.includes('if (EXPLICIT_CLAIM.test(raw)) n++;');
}

/**
 * True when the gate thresholds + the [INCOMPLETE SYNTHESIS] guard are intact.
 *
 * AC-451-7 — the fix must NOT relax the measurement: the G1B criterion, the
 * `G4 >= 85%` threshold and the [INCOMPLETE SYNTHESIS] guard stay as they are.
 */
export function gateAndSynthesisGuardsAreIntact(): boolean {
  const gate = fs.readFileSync(GATE_CRITERIA, 'utf8');
  const metrics = fs.readFileSync(SCORECARD_METRICS, 'utf8');
  return gate.includes("criterion('G1B'")
    && gate.includes('g4 >= MIN_G4')
    && gate.includes('const MIN_G4 = 85;')
    && metrics.includes('[INCOMPLETE SYNTHESIS');
}
