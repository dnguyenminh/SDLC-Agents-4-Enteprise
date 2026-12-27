/**
 * SA4E-355 UAT fix #2: session prompt-turn executor for the PiAgentSessionHost.
 * Owns approximate history growth, auto-chunking, and subscribe/prompt/pump
 * over the real AgentSession (with truncation + SA4E-421 scratchpad guards).
 *
 * SA4E-445 S1: the evidence-store key is resolved ONCE through the
 * single-source helper (`resolveEvidenceSessionKey`) using the owning TAB ID,
 * so the checkpoint writer keys the SAME store every reader queries.
 *
 * SA4E-445 A1: the turn BODY lives in turn-executor-run.ts and the shared
 * state in turn-executor-state.ts (one concern per file, ≤20 lines/function).
 */
import { createTurnState } from './turn-executor-state.js';
import { runTurnInChain } from './turn-executor-chain.js';
import type { SessionHost, SessionTier, SessionTurnOptions, SessionTurnResult } from './types.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import type { ContextBudget } from '../../pi-agent/models/ContextBudget.js';
import type { TurnOriginTracker } from '../peer/types.js';
import type { IPreTurnRetrieval } from '../../chat/engine/rag-grader/pre-turn-gate.js';

/** Builds SessionHost.promptTurn with history-aware auto-chunking and single-flight locking. */
export function createSessionPromptTurn(
  session: unknown, tier: SessionTier, budget: ContextBudget,
  getFile: () => string | undefined, turnOrigin?: TurnOriginTracker,
  strictScratchpad?: boolean, workspaceRoot?: string, tabId?: string,
  setToolsLocked?: (locked: boolean) => void,
  onWorkingStatus?: (working: boolean, label: string) => void,
  onContextUsage?: (usedTokens: number, maxTokens?: number) => void,
  isVerifier?: boolean,
  retrievalGate?: IPreTurnRetrieval,
): SessionHost['promptTurn'] {
  const state = createTurnState({
    session, tier, budget, getFile, turnOrigin, strictScratchpad, workspaceRoot, tabId,
    ...(setToolsLocked ? { setToolsLocked } : {}),
    ...(onWorkingStatus ? { onWorkingStatus } : {}),
    ...(onContextUsage ? { onContextUsage } : {}),
    ...(isVerifier ? { isVerifier: true } : {}),
    ...(retrievalGate ? { retrievalGate } : {}),
  });
  // S-03 (SEC-01/C1 L2): single-flight FIFO lock per session host.
  let inFlight: Promise<unknown> = Promise.resolve();
  return async function promptTurn(
    text: string, onToken?: (t: string) => void, onToolEvent?: (e: ToolLiveEvent) => void,
    onThinking?: (t: string) => void, opts?: SessionTurnOptions
  ): Promise<SessionTurnResult> {
    const mine = runTurnInChain(state, text, onToken, onToolEvent, onThinking, opts, inFlight);
    inFlight = mine.then(() => undefined, () => undefined);
    return mine;
  };
}
