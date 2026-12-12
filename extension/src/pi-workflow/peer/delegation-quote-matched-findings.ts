/**
 * SA4E-445 r23 — the verifier brief of a QUOTE-MATCHED scope family.
 *
 * WHY THIS EXISTS
 * LIVE EVIDENCE (r23, coordinator `669c4ab1`): the round policy spawned the
 * ROUND-3 verifier from the DEAD body of the ROUND-2 verifier, so the briefs
 * of tabs `6a9cc988` / `363df108` carried the marker
 * `[INCOMPLETE SYNTHESIS — worker stopped before concluding; NOT verified clean]`
 * ⇒ the scorecard flagged them "sinh nhầm Verifier cho [INCOMPLETE SYNTHESIS]"
 * ⇒ G4 = 69 %.
 *
 * THE FIX (the machine-readable source of truth)
 * When the reply prose is DEAD, the brief is rebuilt from the findings the
 * HOST verified on disk (`verified-findings.json` — every record passed the
 * quote check against the real source). Those records carry `file_path` +
 * `start_line` + the symptom + the root cause ⇒ a brief with REAL citations
 * and NEVER a marker.
 *
 * The scope FAMILY is resolved through the findings INDEX (its rows carry the
 * worker TITLE, exactly like `scopeFamily()` expects), not through the
 * normalised scope of the records.
 */
import { readVerifiedFindings } from './verified-findings-store.js';
import { readWorkerFindingsIndex } from '../session-host/worker-findings-index.js';
import { scopeFamily } from './worker-findings-status.js';
import type { VerifiedFindingRecord } from './models/structured-finding.js';
import type { RoundContext, WorkerSpec } from './delegation-types.js';

/** The worker tabs of a scope family that submitted quote-matched findings. */
function quoteMatchedTabs(spec: WorkerSpec, ctx: RoundContext): Set<string> {
  const tabs = new Set<string>();
  if (!ctx.sessionId || !ctx.workspaceRoot) return tabs;
  const family = scopeFamily(spec.title ?? spec.scope ?? '');
  for (const row of readWorkerFindingsIndex(ctx.sessionId, ctx.workspaceRoot)) {
    if (scopeFamily(row.scope ?? '') !== family) continue;
    if ((row.verifiedCount ?? 0) <= 0) continue;
    if (!row.workerTabId) continue;
    tabs.add(row.workerTabId);
  }
  return tabs;
}

/** One finding as a brief line: `FINDING: <file>:<start>-<end> — symptom — root cause: …`. */
function findingLine(f: VerifiedFindingRecord): string {
  return `FINDING: ${f.file_path}:${f.start_line}-${f.end_line} — ${f.symptom} — root cause: ${f.root_cause}`;
}

/**
 * The verifier brief of a quote-matched scope family.
 *
 * @returns The brief (one `FINDING:` line per host-verified finding), or
 * undefined when the family has NO host-verified finding to verify.
 */
export function quoteMatchedFindingsBrief(spec: WorkerSpec, ctx: RoundContext): string | undefined {
  if (!ctx.sessionId || !ctx.workspaceRoot) return undefined;
  const tabs = quoteMatchedTabs(spec, ctx);
  if (tabs.size === 0) return undefined;
  const records = readVerifiedFindings(ctx.sessionId, ctx.workspaceRoot).filter((f) => tabs.has(f.workerTabId));
  if (records.length === 0) return undefined;
  return records.map(findingLine).join('\n');
}
