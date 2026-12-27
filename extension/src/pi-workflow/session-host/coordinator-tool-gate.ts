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
import type { InlineExtension } from '@earendil-works/pi-coding-agent';
import { COORDINATOR_ALLOW_TOOLS } from '../peer/constants.js';
import { SMALL_CONTEXT_WINDOW_THRESHOLD } from '../../pi-agent/model-router.js';
import { formatDenial } from './denial-message.js';
import { isAllowedInReadOnlyMode, readOnlyGateVerdict } from './tool-capability-registry.js';

/** Structural slice of AgentSession used by the gate (keeps the SDK out of tests). */
export interface ActiveToolSetter {
  setActiveToolsByName?(names: string[]): void;
}

/**
 * SA4E-454 1B-D — True when the HIGH-WINDOW tool gate applies (nCtx > 16384).
 * Big windows have schema-token headroom, so there the tool ARRAY stays
 * immutable and the lock is enforced at the `tool_call` hook instead of
 * `setActiveToolsByName`. At nCtx ≤ 16384 / undefined the SDK setter path is
 * byte-exact (the ~600 input tokens saved per synthesis turn matter there).
 */
export function isHighWindowContext(nCtx: number | undefined): boolean {
  return typeof nCtx === 'number' && Number.isFinite(nCtx) && nCtx > SMALL_CONTEXT_WINDOW_THRESHOLD;
}

/** The shared state of one session's coordinator gate (read by the tool_call hook). */
export interface CoordinatorGateState {
  closed: boolean;
  allowlist: readonly string[];
  /** SA4E-454: true on a read-only turn — blocks write/edit on the main session too. */
  readOnly?: boolean;
}

/**
 * SA4E-445 Contract A — legacy alias kept for existing imports.
 * The GATE now consults the capability registry (fail-closed) instead of this
 * blocklist; this set is only the explicitly-known mutating tools.
 *
 * SA4E-445 (Antigravity session 01a2a83a, OBPM): the turn was read-only
 * ("plan only, do not change code"), yet the MCP bridge tool
 * `stream_write_file` wrote 4 scratch files into the repo root — only the SDK
 * `write`/`edit` were listed. The registry inverts the default: an UNDECLARED
 * tool is mutating too, so no future writer can slip through.
 */
export { KNOWN_MUTATING_TOOLS as READ_ONLY_BLOCKED_TOOLS } from './tool-capability-registry.js';

/**
 * Strip non-read-only tools from an allowlist when a turn runs in `read-only`.
 * FAIL-CLOSED (Contract A): a tool not declared 'read-only'/'sandbox-gated' in
 * the capability registry is removed — including unknown/future tools.
 */
export function filterToolsForAccessMode(
  allowlist: readonly string[],
  accessMode?: 'read-only' | 'write',
): string[] {
  if (accessMode !== 'read-only') return [...allowlist];
  return allowlist.filter((name) => isAllowedInReadOnlyMode(name));
}

/** Create the shared coordinator-gate state of one host. */
export function createCoordinatorGateState(allowlist: readonly string[]): CoordinatorGateState {
  return { closed: false, allowlist };
}

/** The tool_call verdict of the high-window coordinator gate (undefined = allow). */
export function coordinatorGateToolCallOutcome(
  state: CoordinatorGateState, toolName: string,
): { block: true; reason: string } | undefined {
  if (state.readOnly) {
    const reason = readOnlyGateVerdict(toolName);
    if (reason) return { block: true, reason };
  }
  if (!state.closed) return undefined;
  if (coordinatorActiveTools(state.allowlist, true).includes(toolName)) return undefined;
  // Contract B — the 3-part standard (what / why / next). The `Coordinator gate
  // closed` prefix is load-bearing: the fidelity + budget tests scan for it.
  return {
    block: true,
    reason: formatDenial({
      what: `Coordinator gate closed: '${toolName}' is disabled during delegation/synthesis (nCtx>16K keeps tool schemas)`,
      why: 'the coordinator is waiting for its delegated children — reading files directly duplicates the work its workers own',
      nextStep: 'call worker_findings_recall or write the final report from the findings already collected.',
    }),
  };
}

/** The inline extension enforcing the high-window coordinator gate at `tool_call`. */
export function createCoordinatorGateExtension(state: CoordinatorGateState): InlineExtension {
  return {
    name: 'sa4e-coordinator-gate-tool-call',
    hidden: true,
    factory: (pi) => {
      pi.on('tool_call', (event) => coordinatorGateToolCallOutcome(state, String(event.toolName)));
    },
  };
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
