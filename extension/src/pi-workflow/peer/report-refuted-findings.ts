/**
 * SA4E-454 dot 8.5.1 Muc 2B — the REFUTED-findings pass of the sanitizer.
 *
 * LIVE EVIDENCE (`dfbfb54d`): Verifier `#658935` REFUTED the `ModuleFactory.ts:61`
 * claim (entry `#658913`), but the coordinator still pulled `#658913`/`#658935`
 * into its "3 confirmed defects" section — a REFUTED claim shipped as fact.
 *
 * THE RULE (mirrors `report-unknown-kb-ids.ts` — in-band, never delete):
 * a line OUTSIDE a `## … Refuted / bị bác` section that cites `#<id>` where
 * `id` belongs to a scope whose FAMILY status is `REFUTED` gets the soft
 * `[SYSTEM-CHECK: REFUTED by verifier]` label and its block is downgraded.
 * Denial lines and already-labelled lines are skipped (idempotent).
 */
import { readWorkerFindingsIndex } from '../session-host/worker-findings-index.js';
import { scopeFamilyRows, scopeStatus } from './worker-findings-status.js';
import { DENIAL_RE, blockEnd, blockStart, downgradeAncestors, downgradeBlock } from './report-block-downgrade.js';


/** The in-band label (idempotent — a labelled line is never re-labelled). */
export const REFUTED_NOTE = '[SYSTEM-CHECK: REFUTED by verifier]';
const REFUTED_NOTED_RE = /\[SYSTEM-CHECK:\s*REFUTED by verifier\]/i;
/** A `## ❌ Refuted / bị bác` section heading (its lines are the HONEST place). */
const REFUTED_SECTION_RE = /^#{1,6}\s.*(?:refuted|bị bác)/i;

/** The kbIds of every scope family whose status is REFUTED (undefined → none). */
export function refutedKbIds(sessionId: string, workspaceRoot: string): Set<number> | undefined {
  if (!sessionId) return undefined;
  const index = readWorkerFindingsIndex(sessionId, workspaceRoot);
  if (index.length === 0) return undefined;
  const refuted = new Set<number>();
  for (const e of index) {
    if (scopeStatus(e, index) !== 'REFUTED') continue;
    // BOTH rounds of the refuted family count (the Round-1 Doer entry AND the
    // Round-2 Verifier verdict share the refuted scope family).
    for (const row of scopeFamilyRows(e, index)) {
      if (row.kbId !== null && row.kbId !== undefined) refuted.add(row.kbId);
    }
  }
  return refuted;
}

/** The ids a line cites that sit inside the refuted set. */
function citedRefutedIds(line: string, refuted: ReadonlySet<number>): boolean {
  for (const m of line.matchAll(/#(\d{4,})/g)) {
    if (refuted.has(Number(m[1]))) return true;
  }
  return false;
}

/** TRUE while line `i` sits inside a `## … Refuted / bị bác` section. */
function inRefutedSection(lines: readonly string[], i: number): boolean {
  for (let j = i; j >= 0; j--) {
    if (!/^#{1,6}\s/.test(lines[j]!)) continue;
    return REFUTED_SECTION_RE.test(lines[j]!);
  }
  return false;
}

/**
 * Label + downgrade every line outside the Refuted section that cites a
 * refuted KB id. No-op without a session index / without refuted scopes.
 */
export function downgradeRefutedFindings(
  lines: readonly string[], out: string[], root: string, sessionId?: string,
): number {
  const refuted = refutedKbIds(sessionId ?? '', root);
  if (!refuted || refuted.size === 0) return 0;
  let downgraded = 0;
  for (let i = 0; i < lines.length; i++) {
    if (!out[i]!.trim() || REFUTED_NOTED_RE.test(out[i]!)) continue;
    if (DENIAL_RE.test(lines[i]!)) continue;
    if (inRefutedSection(lines, i)) continue;
    if (!citedRefutedIds(lines[i]!, refuted)) continue;
    out[i] = `${out[i]} ${REFUTED_NOTE}`;
    downgraded++;
    const start = blockStart(lines, i);
    downgraded += downgradeBlock(out, start, blockEnd(lines, start), 'refuted by verifier')
      + downgradeAncestors(lines, out, start, 'refuted by verifier');
  }
  return downgraded;
}