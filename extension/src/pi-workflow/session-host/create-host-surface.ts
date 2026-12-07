/**
 * SA4E-445 PHẦN 9 — the SURFACE of one session host (the returned object).
 *
 * (Split out of create-host.ts — one concern per file, the repo standard keeps
 * every file inside 200 lines and every function inside 20.)
 *
 * The surface is the SEAM the peer module consumes: the turn executor, the
 * abort, the coordinator gate, the tool lock and — since PHẦN 9 — the
 * fail-open LLM of the compaction digest (RUN-LOG #43/#44).
 */
import { executeStagedPatch } from '../../pi-agent/engine-patch-bridge.js';
import { createSessionPromptTurn } from './turn-executor.js';
import { createCoordinatorGate, createToolLock } from './session-tool-lock.js';
import type { PeerSessionWiring } from './peer-approval.js';
import type { SessionHost, SessionHostOptions } from './types.js';
import type { EngineSessionPin } from './types.js';
import type { SessionTier } from './types-tier.js';

/** The budget of the session (the token budget of the turn). */
type HostBudget = Parameters<typeof createSessionPromptTurn>[2];

/** The inputs of the host surface. */
export interface HostSurfaceInput {
  /** The live SDK agent session. */
  session: unknown;
  /** The SDK session file accessor. */
  getFile: () => string | undefined;
  /** The engine SSE client (disposed with the host). */
  sseClient: { dispose?: () => void } | undefined;
  /** The engine pin (the staged-patch seam). */
  enginePin: EngineSessionPin | undefined;
  /** The options of the host. */
  opts: SessionHostOptions;
  /** The active tool names of the session. */
  allowlist: readonly string[];
  /** The peer wiring of the host (the origin tracker + the digest LLM). */
  peer: PeerSessionWiring;
  /** The behavior tier of the session. */
  tier: SessionTier;
  /** The token budget of the turn. */
  budget: HostBudget;
}

/** The staged-patch seam (only when the engine run is pinned). */
function stagedPatchOf(input: HostSurfaceInput): Partial<SessionHost> {
  const { enginePin, opts } = input;
  if (!enginePin?.runId || !opts.engineSessionConfig) return {};
  return {
    executeStagedPatch: (patchInput, approvalGate) =>
      executeStagedPatch(opts.engineSessionConfig!, enginePin, patchInput, approvalGate),
  };
}

/** The turn executor of the host (the BB2 tool lock is the last argument). */
function promptTurnOf(input: HostSurfaceInput): SessionHost['promptTurn'] {
  const { session, tier, budget, peer, opts, allowlist } = input;
  return createSessionPromptTurn(
    session, tier, budget, input.getFile, peer.turnOriginTracker, opts.strictScratchpad,
    opts.workspaceRoot, opts.tabId,
    // SA4E-445 BB2: the synthesis turn of a worker is REPORT-ONLY — the
    // SDK active tools are emptied for its duration and restored after it.
    createToolLock(session, allowlist),
  );
}

/** Build the surface of ONE session host. */
export function createHostSurface(input: HostSurfaceInput): SessionHost {
  const { session, getFile, sseClient, enginePin, opts, allowlist, peer } = input;
  return {
    getSessionFile: getFile,
    getEnginePin: () => enginePin,
    ...stagedPatchOf(input),
    abort: async () => { try { await (session as { abort?: () => Promise<void> }).abort?.(); } catch { /* best-effort */ } },
    // SA4E-445 coordinator gate: engine tools have no per-call seam, so the
    // SDK's own active-tool set is shrunk while this tab awaits its children.
    setCoordinatorGate: createCoordinatorGate(session, allowlist),
    // SA4E-445 PHẦN 9 (CC4): the fail-open LLM of the compaction digest.
    compactLlm: peer.compactLlm,
    dispose: () => {
      try { sseClient?.dispose?.(); } catch { /* best-effort */ }
      try { (session as { dispose?: () => void }).dispose?.(); } catch { /* best-effort */ }
    },
    promptTurn: promptTurnOf(input),
  };
}
