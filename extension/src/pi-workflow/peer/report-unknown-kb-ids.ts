/**
 * SA4E-445 Vòng 6.2 (HM3) — the KB ids a report cites that DO NOT exist.
 *
 * LIVE EVIDENCE (session `2a47cfaf`): the delivered coordinator report cited
 * `#655250` — a KB id that is in NO row of the session's findings index (the
 * 11 real ids are 655248, 655265, 655269, 655282, 655285, 655298, 655303,
 * 655322, 655343, 655344, 655348). The report shipped that line as
 * `[CONFIRMED]` ⇒ a fabricated KB pointer reached the user as evidence.
 *
 * The check is IN-BAND: the line is labelled, never deleted, and the block
 * that carries it is downgraded (a CONFIRMED claim must not stay CONFIRMED).
 */
import { readWorkerFindingsIndex } from '../session-host/worker-findings-index.js';
import {
  DENIAL_RE, blockEnd, blockStart, downgradeAncestors, downgradeBlock,
} from './report-block-downgrade.js';

/** A KB id cited by the report (`#655250`). */
const KB_ID_RE = /#\d{5,}/g;

/**
 * SA4E-445 Vòng 6.2 (HM3) — the label of the UNKNOWN KB id (its idempotency).
 *
 * The shared `ALREADY_NOTED_RE` matches ANY system note (the "file not found"
 * one included) ⇒ a line that already carried the file label was SKIPPED and
 * the unknown-KB-id label was SWALLOWED. The two labels are INDEPENDENT: a
 * line must carry BOTH of them when it deserves both.
 */
const UNKNOWN_KB_NOTED_RE = /\[SYSTEM-CHECK UNVERIFIED\s*[—-]\s*unknown KB id:/i;

/** The real KB ids of a session (the workers' findings index). */
export function realKbIds(sessionId: string, workspaceRoot: string): Set<string> {
  const out = new Set<string>();
  for (const e of readWorkerFindingsIndex(sessionId, workspaceRoot)) {
    if (e.kbId !== null && e.kbId !== undefined) out.add(String(e.kbId));
  }
  return out;
}

/** The KB ids cited by one line that are NOT in the real set. */
export function unknownKbIdsOf(line: string, real: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const m of line.matchAll(KB_ID_RE)) {
    const id = m[0].slice(1);
    if (!real.has(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

/** The note attached at the line that cites an unknown KB id. */
export function unknownKbIdNote(ids: readonly string[]): string {
  return ids.map((id) => `[SYSTEM-CHECK UNVERIFIED — unknown KB id: #${id}]`).join(' ');
}

/**
 * Label every line that cites an unknown KB id + downgrade its block.
 *
 * No-op when the session has no findings index (nothing to compare against).
 */
export function downgradeUnknownKbIds(
  lines: readonly string[], out: string[], root: string, sessionId?: string,
): number {
  if (!sessionId) return 0;
  const real = realKbIds(sessionId, root);
  if (real.size === 0) return 0;
  let downgraded = 0;
  for (let i = 0; i < lines.length; i++) {
    if (!out[i]!.trim() || UNKNOWN_KB_NOTED_RE.test(out[i]!)) continue;
    if (DENIAL_RE.test(lines[i]!)) continue;
    const unknown = unknownKbIdsOf(lines[i]!, real);
    if (unknown.length === 0) continue;
    out[i] = `${out[i]} ${unknownKbIdNote(unknown)}`;
    const start = blockStart(lines, i);
    downgraded += downgradeBlock(out, start, blockEnd(lines, start), unknown[0]) + downgradeAncestors(lines, out, start, unknown[0]);
  }
  return downgraded;
}
