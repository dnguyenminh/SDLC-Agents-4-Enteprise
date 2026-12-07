/**
 * SA4E-445 — coordinator tool gate at the SDK active-tool layer.
 *
 * The peer-level gate (peer/tools.ts) can only reject CUSTOM peer tools; the
 * engine tools (read/grep/find/ls/code_search/get_curated_context/…) are SDK
 * built-ins with no per-call seam. AgentSession exposes
 * `setActiveToolsByName(names)` — the active set is replaced and the change
 * applies to the NEXT agent request, so the model literally cannot call a
 * denied tool while its children run (turn survives; no error round-trip).
 *
 * Restore passes the ORIGINAL allowlist (the loadout is never mutated).
 */
import { COORDINATOR_ALLOW_TOOLS } from '../peer/constants.js';

/** Structural slice of AgentSession used by the gate (keeps the SDK out of tests). */
export interface ActiveToolSetter {
  setActiveToolsByName?(names: string[]): void;
}

/**
 * SA4E-411 (12-Factor P2-3) — evidence-heavy tools that MUST be closed while
 * the coordinator waits for its children.
 *
 * The allowlist filter already drops anything absent from
 * COORDINATOR_ALLOW_TOOLS, so these are blocked today. This set makes the
 * intent EXPLICIT and regression-proof: even if a future change adds one of
 * these to the allowlist, the gate still removes it. The coordinator must not
 * re-investigate a scope its workers already own (duplicate work).
 */
export const EVIDENCE_HEAVY_TOOLS: ReadonlySet<string> = new Set([
  'read',
  'read_code_block',
  'read_method',
  'ls',
  'grep',
  'find',
  'code_search',
  'get_curated_context',
  'get_workspace_info',
]);

/**
 * Tools that remain active when the gate is closed (allowlist, not blocklist —
 * MCP/extension/future tools are blocked by default).
 */
export function coordinatorActiveTools(allowlist: readonly string[], closed: boolean): string[] {
  if (!closed) return [...allowlist];
  return allowlist.filter(
    (name) => COORDINATOR_ALLOW_TOOLS.has(name) && !EVIDENCE_HEAVY_TOOLS.has(name),
  );
}

/**
 * Apply the gate to a session. Best-effort by contract: a session without the
 * setter (older SDK / mock) or a throwing setter must never break the turn.
 */
export function applyCoordinatorToolGate(
  session: unknown,
  allowlist: readonly string[],
  closed: boolean,
): void {
  const setter = (session as ActiveToolSetter | undefined)?.setActiveToolsByName;
  if (typeof setter !== 'function') return;
  try {
    setter.call(session, coordinatorActiveTools(allowlist, closed));
  } catch { /* best-effort: a gate failure must never break the turn */ }
}
