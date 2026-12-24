/**
 * SA4E-445 — the mutable STATE of one session host's turn executor.
 *
 * The executor owns the approximate history size, the pump context and the
 * chunk threshold. They are shared by the turn body, the chunked path and the
 * single path — a state object keeps them in ONE place (and lets the turn
 * body live in its own module).
 *
 * (Split out of turn-executor.ts — one concern per file, ≤20 lines/function.)
 */
import { estimateTokenCount } from '../../pi-agent/prompt-compressor.js';
import { usableTokensOf, type ContextBudget } from '../../pi-agent/models/ContextBudget.js';
import { resolveEvidenceSessionKey } from './session-evidence-store.js';
import type { TurnPumpContext } from './turn-pump.js';
import type { SessionTier } from './types.js';
import type { TurnOriginTracker } from '../peer/types.js';
import type { IPreTurnRetrieval } from '../../chat/engine/rag-grader/pre-turn-gate.js';

/** The state shared by every turn of one session host. */
export interface TurnState {
  /** The live agent session (the SDK object). */
  session: unknown;
  /** The tier of the session (small / medium / large). */
  tier: SessionTier;
  /** The context budget of the session. */
  budget: ContextBudget;
  /** The file of the session (the transcript on disk). */
  getFile: () => string | undefined;
  /** The shared origin tracker (the gate reads the CURRENT turn's origin). */
  turnOrigin?: TurnOriginTracker;
  /** The workspace root (the evidence store needs it). */
  workspaceRoot?: string;
  /** The owning tab id (the delegation nudge checks the tab's agent runs). */
  tabId?: string;
  /** The pump context (session + evidence key + budget + scratchpad policy). */
  pumpCtx: TurnPumpContext;
  /** The approximate history size in tokens. */
  historyTokens: number;
  /** The auto-chunk threshold (depends on the current history size). */
  chunkThreshold: () => { usableTokens: number; historyTokens: number };
  /** Add tokens to the approximate history size. */
  addHistoryTokens: (tokens: number) => void;
  /** Record the growth of the history (the turn text + the reply text). */
  recordHistoryGrowth: (turnText: string, replyText: string) => void;
  /**
   * SA4E-445 BB2 — lock / unlock the SDK active tools of this session.
   *
   * The synthesis turn of a worker is REPORT-ONLY: the model must not call a
   * tool (the lock also removes the tool schemas from the payload).
   * `lockAllTools` = true empties the active set completely (forced turn).
   */
  setToolsLocked?: (locked: boolean, lockAllTools?: boolean) => void;
  /** SA4E-454 m3 review P1 (Bug #4): this host is a VERIFIER — cap its tool calls at 20. */
  isVerifier?: boolean;
  /** SA4E-472: Self-RAG gate run before the tool loop of a USER turn (absent = no retrieval). */
  retrievalGate?: IPreTurnRetrieval;
}

/** The inputs of the state (what the caller knows). */
export interface TurnStateInput {
  session: unknown;
  tier: SessionTier;
  budget: ContextBudget;
  getFile: () => string | undefined;
  turnOrigin?: TurnOriginTracker;
  strictScratchpad?: boolean;
  workspaceRoot?: string;
  tabId?: string;
  /** SA4E-445 BB2: the SDK active-tool lock (the synthesis turn). */
  setToolsLocked?: (locked: boolean, lockAllTools?: boolean) => void;
  /** SA4E-454 1D-1: Pi SDK auto-retry events → chat:workingStatus sink. */
  onWorkingStatus?: (working: boolean, label: string) => void;
  /** SA4E-454 m3 Bug #5: REAL message_end usage → live context gauge sink. */
  onContextUsage?: (usedTokens: number, maxTokens?: number) => void;
  /** SA4E-454 m3 review P1 (Bug #4): verifier host flag → guard tool-call cap. */
  isVerifier?: boolean;
  /** SA4E-472: Self-RAG gate run before the tool loop of a USER turn (absent = no retrieval). */
  retrievalGate?: IPreTurnRetrieval;
}

/** The pump context of the session host (the evidence key is resolved ONCE). */
function createPumpContext(input: TurnStateInput): TurnPumpContext {
  // SA4E-445 S1 — ONE resolution for the whole session (single source of truth).
  return {
    session: input.session,
    evidenceSessionId: resolveEvidenceSessionKey({
      tabId: input.tabId, session: input.session, getSessionFile: input.getFile,
    }),
    strictScratchpad: input.strictScratchpad,
    budget: input.budget,
    workspaceRoot: input.workspaceRoot,
    ...(input.onWorkingStatus ? { onWorkingStatus: input.onWorkingStatus } : {}),
    ...(input.onContextUsage ? { onContextUsage: input.onContextUsage } : {}),
  };
}

/** Create the state of one session host. */
export function createTurnState(input: TurnStateInput): TurnState {
  const pumpCtx = createPumpContext(input);
  const state: TurnState = {
    session: input.session,
    tier: input.tier,
    budget: input.budget,
    getFile: input.getFile,
    turnOrigin: input.turnOrigin,
    workspaceRoot: input.workspaceRoot,
    tabId: input.tabId,
    pumpCtx,
    historyTokens: 0,
    chunkThreshold: () => ({ usableTokens: usableTokensOf(input.budget), historyTokens: state.historyTokens }),
    addHistoryTokens: (tokens: number) => { state.historyTokens += tokens; },
    recordHistoryGrowth: (turnText: string, replyText: string) => {
      state.historyTokens += estimateTokenCount(turnText) + estimateTokenCount(replyText);
    },
    ...(input.setToolsLocked ? { setToolsLocked: input.setToolsLocked } : {}),
    ...(input.isVerifier ? { isVerifier: true } : {}),
    ...(input.retrievalGate ? { retrievalGate: input.retrievalGate } : {}),
  };
  return state;
}
