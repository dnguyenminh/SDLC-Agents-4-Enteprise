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
import { createCoordinatorGate, createToolLock, type ToolLockState } from './session-tool-lock.js';
import { filterToolsForAccessMode, type CoordinatorGateState } from './coordinator-tool-gate.js';
import type { PeerSessionWiring } from './peer-approval.js';
import type { SessionHost, SessionHostOptions } from './types.js';
import type { EngineSessionPin } from './types.js';
import type { SessionTier } from './types-tier.js';
import { createPreTurnRetrievalGate } from '../../chat/engine/rag-grader/pre-turn-gate.js';
import { clearPrewarmedLessons } from './kb-lesson-prewarm.js';
import { clearSessionTelemetry } from './session-parametric-telemetry.js';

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
  /** SA4E-454 1B-D: shared synthesis-lock state (the tool_call hook reads it). */
  toolLockState?: ToolLockState;
  /** SA4E-454 1B-D: shared coordinator-gate state (the tool_call hook reads it). */
  coordinatorGateState?: CoordinatorGateState;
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
    // SA4E-454 1B-D: at nCtx>16384 this only flips the shared state; the
    // registered tool_call hook blocks the locked calls instead.
    createToolLock(session, allowlist, budget.nCtx, input.toolLockState),
    // SA4E-454 1D-1: Pi SDK auto-retry events → chat:workingStatus.
    opts.onWorkingStatus,
    // SA4E-454 m3 Bug #5: real message_end usage → live context gauge.
    opts.onContextUsage,
    // SA4E-454 m3 review P1 (Bug #4): verifier host → 20-call guard cap even at 128K.
    opts.isVerifier === true,
    // SA4E-472: Self-RAG gate before the tool loop (flag in admin config; OFF = no-op).
    createPreTurnRetrievalGate({
      workspaceRoot: opts.workspaceRoot, mcpBridge: opts.mcpBridge, engineSessionConfig: opts.engineSessionConfig,
    }),
  );
}

/**
 * SA4E-454 m3 Bug #6: manual `/compact` on the live SDK session
 * (`AgentSession.compact(customInstructions)`), mapped to the small result
 * shape the chat panel reports (`estimatedTokensAfter` → `tokensAfter`).
 */
function compactOf(session: unknown): SessionHost['compact'] {
  return async (customInstructions?: string) => {
    const s = session as {
      compact?: (instructions?: string) => Promise<{
        summary?: string; tokensBefore?: number; estimatedTokensAfter?: number;
      }>;
    };
    if (typeof s.compact !== 'function') {
      throw new Error('PI_COMPACT_UNAVAILABLE: the SDK session has no compact()');
    }
    const res = await s.compact(customInstructions || undefined);
    return {
      summary: res.summary,
      tokensBefore: res.tokensBefore,
      tokensAfter: res.estimatedTokensAfter,
    };
  };
}

/**
 * SA4E-454 1D-2: switch the model of THIS session only (429 fallback).
 * Runs `session.setModel(model, { persist: false })` — the global VS Code
 * configuration is NEVER written. Returns false when the id does not resolve
 * in the session's model runtime (the caller tries the next fallback).
 */
async function sessionScopedSetModel(session: unknown, providerId: string | undefined, modelId: string): Promise<boolean> {
  const s = session as {
    modelRuntime?: { getModel?: (provider: string, id: string) => unknown };
    model?: { provider?: string };
    setModel?: (model: unknown, options?: { persist?: boolean }) => Promise<void>;
  };
  const provider = s.model?.provider ?? providerId ?? '';
  const model = s.modelRuntime?.getModel?.(provider, modelId);
  if (!model || !s.setModel) return false;
  await s.setModel(model, { persist: false });
  return true;
}

/** Build the surface of ONE session host. */
export function createHostSurface(input: HostSurfaceInput): SessionHost {
  const { session, opts } = input;
  return {
    ...surfaceBaseOf(input),
    promptTurn: promptTurnOf(input),
    setModelId: (modelId) => sessionScopedSetModel(session, opts.providerId, modelId),
    // SA4E-454 m3 Bug #6: /compact on this tab's live session.
    compact: compactOf(session),
  };
}

/** The static part of the host surface (identity, abort, gate, dispose). */
function surfaceBaseOf(input: HostSurfaceInput): Omit<SessionHost, "promptTurn" | "setModelId" | "compact"> {
  const { session, getFile, sseClient, enginePin, allowlist, peer } = input;
  return {
    getSessionFile: getFile,
    getEnginePin: () => enginePin,
    // SA4E-454 dot 8.5 Muc 4: the resolved window of THIS host (budget truth).
    getContextWindow: () => input.budget.nCtx,
    ...stagedPatchOf(input),
    abort: async () => { try { await (session as { abort?: () => Promise<void> }).abort?.(); } catch { /* best-effort */ } },
    // SA4E-445 coordinator gate: engine tools have no per-call seam, so the
    // SDK's own active-tool set is shrunk while this tab awaits its children.
    // SA4E-454 1B-D: at nCtx>16384 the tool array stays immutable and the
    // tool_call hook enforces the gate instead.
    setCoordinatorGate: createCoordinatorGate(session, allowlist, input.budget.nCtx, input.coordinatorGateState),
    setReadOnlyAccess: (readOnly: boolean) => {
      if (input.coordinatorGateState) input.coordinatorGateState.readOnly = readOnly;
      const setter = (session as { setActiveToolsByName?: (names: string[]) => void })?.setActiveToolsByName;
      if (typeof setter === 'function' && !input.coordinatorGateState?.closed) {
        try { setter.call(session, filterToolsForAccessMode(allowlist, readOnly ? 'read-only' : 'write')); } catch { /* best-effort */ }
      }
    },
    // SA4E-445 PHẦN 9 (CC4): the fail-open LLM of the compaction digest.
    compactLlm: peer.compactLlm,
    dispose: () => {
      const key = input.opts.tabId ?? input.opts.workspaceRoot;
      clearPrewarmedLessons(key);
      clearSessionTelemetry(key);
      try { sseClient?.dispose?.(); } catch { /* best-effort */ }
      try { (session as { dispose?: () => void }).dispose?.(); } catch { /* best-effort */ }
    },
  };
}
