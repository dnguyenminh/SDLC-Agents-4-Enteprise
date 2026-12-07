/**
 * SA4E-445 BB2 + PHẦN 9 (CC3) — the SDK ACTIVE-TOOL lock of one session host.
 *
 * (Split out of create-host.ts — one concern per file.)
 *
 * The synthesis turn of a worker is REPORT-ONLY: the model must not EXPLORE.
 * The lock also removes the tool schemas from the payload, which saves ~600
 * input tokens on a 16K tier.
 *
 * SA4E-445 PHẦN 9 (CC3) — THE LOCK KEEPS TWO TOOLS:
 *   LIVE EVIDENCE (session `72211979`, tab `4072cc67`): the lock emptied the
 *   schema set COMPLETELY, so a worker whose preamble still demanded a tool
 *   call had NO valid schema to call — it emitted the tool call as TEXT:
 *
 *      <tool_call>
 *       <function=read_code_block>…</function>
 *       </tool_call>
 *
 *   That raw XML has no `file:line` citation, so `hasStructuredFinding()`
 *   was false and the scope was flagged `GAP` (KB #651579). The model was
 *   punished for following the preamble.
 *
 *   THE FIX: the lock keeps a MINIMAL allowlist — `submit_finding` (the host
 *   verifies the citation against the real source). It is the ONLY tool a leaf
 *   review worker owns (`LEAF_WORKER_TOOLS`), so keeping it gives the model a
 *   VALID schema to call instead of an empty one. It cannot read a new file,
 *   so the report-only contract holds.
 *
 *   (`worker_findings_recall` is a COORDINATOR peer tool — it is not mounted on
 *   a leaf worker, so it can never appear in a worker's allowlist.)
 *
 *   A schema the model can legitimately call is better than an empty schema.
 */
import { applyCoordinatorToolGate } from './coordinator-tool-gate.js';

/** The tools a REPORT-ONLY turn still keeps (CC3). */
export const SYNTHESIS_KEPT_TOOLS: readonly string[] = ['submit_finding'];

/**
 * Build the tool-lock callback of a session host.
 *
 * @param session - The live SDK agent session.
 * @param allowlist - The tool names of the session (restored on unlock).
 */
export function createToolLock(session: unknown, allowlist: readonly string[]): (locked: boolean, lockAllTools?: boolean) => void {
  const kept = allowlist.filter((name) => SYNTHESIS_KEPT_TOOLS.includes(name));
  return (locked: boolean, lockAllTools = false) => {
    try {
      const s = session as { setActiveToolsByName?: (n: string[]) => void };
      const names = locked
        ? (lockAllTools ? [] : [...kept])
        : [...allowlist];
      s.setActiveToolsByName?.(names);
    } catch { /* best-effort — the lock must never break the turn */ }
  };
}

/** The coordinator gate of a session host (the tab awaits its children). */
export function createCoordinatorGate(session: unknown, allowlist: readonly string[]): (closed: boolean) => void {
  return (closed: boolean) => {
    try { applyCoordinatorToolGate(session, [...allowlist], closed); } catch { /* best-effort */ }
  };
}
