/**
 * Types and timeout primitives for session-turn stream-loop execution.
 */
import type { StreamHandler } from '../../mcp/stream-handler.js';
import type { StreamLoopKind } from '../stream-loop-continuation.js';
import type { ThinkingCapOptions } from './thinking-budget-cap.js';
import type { CompactionLlm } from '../peer/worker-compaction-llm-types.js';

export type LoopPromptTurnFn = (
  text: string,
  onToken?: (t: string) => void,
  onToolEvent?: (e: never) => void,
  onThinking?: (t: string) => void,
  opts?: unknown
) => Promise<unknown>;

export interface DrainedSteersBatch {
  text: string;
  images?: Array<{ data: string; mimeType: string }>;
  onInjected: () => void;
  onFailed: (reason?: string) => void;
}

export interface StreamLoopTurnInput<T> extends ThinkingCapOptions {
  promptTurn: LoopPromptTurnFn;
  streamHandler: StreamHandler;
  nodeId?: string;
  initialPrompt: string;
  firstStreamId: string;
  firstAttemptOpts?: unknown;
  maxContinues: number;
  timeoutMs: number;
  onToolEvent: (e: unknown) => void;
  abortActiveSession: () => void;
  maxBatchBudgetContinues?: number;
  sessionId?: string;
  workspaceRoot?: string;
  /**
   * SA4E-445 #2 — the ORIGINAL user request, re-anchored in every
   * continuation/synthesis prompt so the model cannot lose the task after a
   * trip/compaction.
   */
  originalTask?: string;
  /** Optional LLM for compacting full capped thinking before continuation (fail-open). */
  compactionLlm?: CompactionLlm;
  /** SA4E-482: drain pending mid-turn steers synchronously at safe loop boundaries. */
  drainPendingSteers?: () => DrainedSteersBatch | undefined;
}

export type StreamLoopOutcome<T> =
  | { kind: 'timeout'; interruptedStreamId: string }
  | {
      kind: 'done';
      res: T | undefined;
      sawToken: boolean;
      finalStreamId: string;
      continuationPrompts: string[];
      loopKinds: StreamLoopKind[];
      batchCount?: number;
      thinkingChars?: number;
    };

export function createTimeoutRace<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  if (timeoutMs <= 0) return promise;
  return new Promise<T>((resolve, reject) => {
    // SA4E-445: clear the timer when the main promise settles (no leaked timer).
    const timer = setTimeout(() => reject(new Error(`PI_SESSION_TIMEOUT after ${timeoutMs}ms`)), timeoutMs);
    (timer as unknown as { unref?: () => void }).unref?.();
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}
