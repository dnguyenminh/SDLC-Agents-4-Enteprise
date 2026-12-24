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
import type { InlineExtension } from '@earendil-works/pi-coding-agent';
import {
  applyCoordinatorToolGate, createCoordinatorGateState, isHighWindowContext,
  type CoordinatorGateState,
} from './coordinator-tool-gate.js';
import { formatDenial } from './denial-message.js';

/** The tools a REPORT-ONLY turn still keeps (CC3). */
export const SYNTHESIS_KEPT_TOOLS: readonly string[] = ['submit_finding'];

/**
 * SA4E-454 1B-D Hard Guardrail #1 — after MORE THAN 2 consecutive blocked
 * tool calls in the SAME synthesis turn, the tool loop is force-stopped
 * (`terminate: true` ⇒ the turn settles with a final text immediately)
 * instead of spinning on rejects forever.
 */
const MAX_CONSECUTIVE_LOCKED_CALLS = 2;

/** The shared state of one session's synthesis lock (read by the tool_call hook). */
export interface ToolLockState {
  locked: boolean;
  lockAllTools: boolean;
  /** The tools kept while locked (allowlist ∩ SYNTHESIS_KEPT_TOOLS). */
  kept: readonly string[];
  /** Consecutive blocked tool calls in the CURRENT prompt (reset on agent_start; an allowed kept call also resets). */
  consecutiveBlocks: number;
}

/** Create the shared tool-lock state of one host. */
export function createToolLockState(allowlist: readonly string[]): ToolLockState {
  return {
    locked: false, lockAllTools: false,
    kept: allowlist.filter((name) => SYNTHESIS_KEPT_TOOLS.includes(name)),
    consecutiveBlocks: 0,
  };
}

/**
 * The tool_call verdict of the high-window synthesis lock (undefined = allow).
 *
 * SA4E-454 review P0: a KEPT tool that is allowed resets the counter — the
 * guard counts CONSECUTIVE blocks, so an allowed call in between breaks the
 * streak. `turn_start` must NOT reset: the SDK emits it before EVERY LLM
 * round-trip inside one `prompt()` (agent-loop.js:118), so resetting there
 * would keep the counter at ≤1 and Hard Guardrail #1 could never fire. The
 * counter resets on `agent_start` (one per `prompt()`) instead.
 */
export function toolLockCallOutcome(
  state: ToolLockState, toolName: string,
): { block: true; reason: string; terminate: boolean } | undefined {
  if (!state.locked) return undefined;
  if (!state.lockAllTools && state.kept.includes(toolName)) {
    state.consecutiveBlocks = 0; // an allowed call breaks the consecutive streak
    return undefined;
  }
  state.consecutiveBlocks += 1;
  // Hard Guardrail #1: >2 consecutive rejects in this turn ⇒ stop the loop now.
  const terminate = state.consecutiveBlocks > MAX_CONSECUTIVE_LOCKED_CALLS;
  // SA4E-445 Contract B: 3-part denial (what / why / next). The SDK wraps
  // `{block:true, reason}` into a top-level isError result.
  return {
    block: true,
    reason: formatDenial({
      what: `Synthesis turn is report-only: '${toolName}' blocked (${state.consecutiveBlocks} consecutive in this turn)`,
      why: 'the report-only turn finalizes verified evidence — exploration tools are locked for its duration',
      nextStep: terminate
        ? 'the tool loop stops now — write the final report from the findings already collected.'
        : 'write the final report from the findings already collected, or call a kept tool (submit_finding).',
    }),
    terminate,
  };
}

/**
 * The inline extension enforcing the high-window lock at `tool_call`.
 * The counter resets on `agent_start` (once per prompt), NOT on `turn_start`
 * (emitted per LLM round-trip — resetting there would defeat the guard).
 */
export function createToolLockExtension(state: ToolLockState): InlineExtension {
  return {
    name: 'sa4e-session-tool-lock-tool-call',
    hidden: true,
    factory: (pi) => {
      pi.on('agent_start', () => { state.consecutiveBlocks = 0; });
      pi.on('tool_call', (event) => toolLockCallOutcome(state, String(event.toolName)));
    },
  };
}

/**
 * Build the tool-lock callback of a session host.
 *
 * SA4E-454 1B-D: at nCtx > 16384 the tool ARRAY stays immutable — the callback
 * only flips the shared `state` and the registered tool_call hook blocks the
 * locked calls. At nCtx ≤ 16384 / undefined the SDK `setActiveToolsByName`
 * path is byte-exact (schema removal saves ~600 input tokens on a 16K tier).
 *
 * @param session - The live SDK agent session.
 * @param allowlist - The tool names of the session (restored on unlock).
 * @param nCtx - The resolved context window of the session.
 * @param state - The shared lock state the tool_call hook reads.
 */
export function createToolLock(
  session: unknown, allowlist: readonly string[],
  nCtx?: number, state: ToolLockState = createToolLockState(allowlist),
): (locked: boolean, lockAllTools?: boolean) => void {
  const highWindow = isHighWindowContext(nCtx);
  return (locked: boolean, lockAllTools = false) => {
    if (highWindow) {
      state.locked = locked;
      state.lockAllTools = lockAllTools;
      state.consecutiveBlocks = 0;
      return;
    }
    try {
      const s = session as { setActiveToolsByName?: (n: string[]) => void };
      const names = locked
        ? (lockAllTools ? [] : [...state.kept])
        : [...allowlist];
      s.setActiveToolsByName?.(names);
    } catch { /* best-effort — the lock must never break the turn */ }
  };
}

/**
 * The coordinator gate of a session host (the tab awaits its children).
 * SA4E-454 1B-D: same high-window split as the tool lock — at nCtx > 16384
 * only the shared state flips and the tool_call hook blocks.
 */
export function createCoordinatorGate(
  session: unknown, allowlist: readonly string[],
  nCtx?: number, state: CoordinatorGateState = createCoordinatorGateState(allowlist),
): (closed: boolean) => void {
  const highWindow = isHighWindowContext(nCtx);
  return (closed: boolean) => {
    if (highWindow) { state.closed = closed; return; }
    try { applyCoordinatorToolGate(session, [...allowlist], closed); } catch { /* best-effort */ }
  };
}
