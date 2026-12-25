/**
 * SA4E-445 LANE G — the shared test doubles of the JJ12 / JJ29 suites.
 *
 * (Split out of `sa4e-445-uat-part18-fix-g-explore-cap.test.ts`: the file grew
 * past the 200-line repo standard when the KK6 assertions were added — the
 * doubles live here, exactly like the other `sa4e-445-*-helpers.ts` modules.)
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { vi } from 'vitest';
import { AssistantRepetitionMonitor } from '../../assistant-repetition-monitor.js';
import { createTurnCallbacks, type TurnMonitors, type TurnSignal } from '../../pi-workflow-adapter/stream-loop-turn-callbacks.js';
import { WORKER_SYNTHESIS_PROMPT } from '../../peer/worker-prompts.js';
import { WORKER_SYNTHESIS_DIRECT_PROMPT } from '../../peer/worker-thinking-cap.js';
import type { TurnContext } from '../../peer/dispatch-turn-types.js';
import type { PeerSessionTurnExecutor } from '../../peer/types.js';
import type { StreamLoopTurnInput } from '../../pi-workflow-adapter/session-turn-types.js';
import type { WorkerLoopState } from '../../peer/worker-work-loop-types.js';

export const COORD_SESSION = 'coordinator-session';

/** The temp workspace of the LANE G suite. */
export const TB = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-laneg-'));

/** A distinct ~97-char thinking delta (never trips the repetition monitors). */
export function thinkChunk(label: string, i: number): string {
  return `${label} reasoning step ${i}: inspects file${i}, notes detail${i} of module${i}, checksum ${(i * 7919) % 99991}. `;
}

/** Stream `count` thinking deltas into the sink. */
export function streamThinking(sink: ((t: string) => void) | undefined, label: string, count: number): void {
  for (let i = 0; i < count; i++) sink?.(thinkChunk(label, i));
}

/** The stream-loop input of ONE coordinator turn (small tier, 16K). */
export function loopInput(overrides: Partial<StreamLoopTurnInput<{ text: string }>> = {}): StreamLoopTurnInput<{ text: string }> {
  return { promptTurn: vi.fn() as never,
    streamHandler: { emitToken: () => undefined, emitThinking: () => undefined, emitComplete: () => undefined } as never,
    initialPrompt: 'review the scope', firstStreamId: 'sid-1', maxContinues: 2, timeoutMs: 0,
    onToolEvent: () => undefined, abortActiveSession: vi.fn(), sessionId: COORD_SESSION,
    workspaceRoot: TB, originalTask: 'review the scope', nCtx: 16384, ...overrides };
}

/** The turn callbacks of ONE turn (the real factory + real repetition monitors). */
export function turnCallbacks(input: StreamLoopTurnInput<{ text: string }>, signal: TurnSignal) {
  const monitors: TurnMonitors = { thinking: new AssistantRepetitionMonitor(), answer: new AssistantRepetitionMonitor() };
  return createTurnCallbacks(input, { nodeId: 'pi', streamId: 'sid-1' } as never, signal, monitors);
}

/** A turn signal (the defaults of a normal turn). */
export function signal(overrides: Partial<TurnSignal> = {}): TurnSignal {
  return { loopKind: undefined, loopReason: undefined, capped: false, turnThinkingChars: 0, turnThinkingText: '', sawToken: false, live: true, ...overrides };
}

/** The peer turn context of ONE worker turn (the small-tier 16K worker). */
export function workerCtx(host: PeerSessionTurnExecutor, spawnedByPeer = true): TurnContext {
  const peer = { tabId: 'worker-tab-g', workspaceRoot: TB, role: 'dev-agent', spawnedByPeer, parentTabId: COORD_SESSION, nCtxDetected: 16384 };
  return { bus: {} as never, taskId: 'task-g', peer: peer as never, taskText: 'review the small-tier scope',
    task: {} as never, host, activity: undefined as never, thinking: undefined as never,
    onThinking: () => undefined, onToolEvent: () => undefined, ebvVerify: false, wrapped: 'review' } as unknown as TurnContext;
}

/** A bare worker-loop state (the synthesis-turn tests own their state). */
export function loopState(overrides: Partial<WorkerLoopState> = {}): WorkerLoopState {
  return { result: { text: '', toolCalls: [] }, totalTools: 0, idle: 0, checkpoints: 0, startedAt: Date.now(), usedTokens: 0, ...overrides };
}

/** A worker host whose turns are scripted by 1-based call index + prompt text. */
export type TurnScript = (n: number, text: string, onThinking?: (t: string) => void) => { text: string; toolCalls?: unknown[]; stopReason?: string };

/** The scripted worker host (the turn index + the prompt drive the script). */
export function scriptedHost(script: TurnScript): PeerSessionTurnExecutor & { abort: ReturnType<typeof vi.fn> } {
  const abort = vi.fn(async () => undefined);
  const promptTurn = vi.fn(async (text: string, _o?: unknown, _e?: unknown, onThinking?: (t: string) => void) =>
    script(promptTurn.mock.calls.length, text, onThinking));
  return { promptTurn, abort } as unknown as PeerSessionTurnExecutor & { abort: ReturnType<typeof vi.fn> };
}

/** A small-tier worker: the exploration turns ruminate `overCap ? ~8,745 : ~2,600` chars. */
export function exploreHost(overCap: boolean, report: string): PeerSessionTurnExecutor & { abort: ReturnType<typeof vi.fn> } {
  return scriptedHost((n, text, onThinking) => {
    // SA4E-445 KK6: a worker that was CUT during the exploration goes STRAIGHT
    // to the ONE report-only turn (the forced prompt) — the intermediate
    // synthesis prompt is SKIPPED. The script must answer BOTH prompts.
    if (text.includes(WORKER_SYNTHESIS_PROMPT) || text.includes(WORKER_SYNTHESIS_DIRECT_PROMPT)) {
      return { text: report, toolCalls: [] };
    }
    streamThinking(onThinking, 'explore', overCap ? 100 : 30);
    if (overCap) return { text: '', toolCalls: [], stopReason: 'aborted' };
    return n === 1 ? { text: 'partial', toolCalls: [{ name: 'read' }] }
      : { text: report, toolCalls: [{ name: 'read' }, { name: 'read' }, { name: 'read' }] };
  });
}

/** A coordinator promptTurn: two cap trips, then the final report. */
export function ruminatingCoordinator(): { promptTurn: ReturnType<typeof vi.fn>; thinkingChars: number[] } {
  const thinkingChars: number[] = [];
  const report = 'BÁO CÁO: 2 findings đã verified';
  let turn = 0;
  const promptTurn = vi.fn(async (_t: string, onToken?: (t: string) => void, _e?: unknown, onThinking?: (t: string) => void) => {
    const n = ++turn;
    let chars = 0;
    streamThinking((d) => { chars += d.length; onThinking?.(d); }, n <= 2 ? `ruminate-${n}` : 'final', 55);
    thinkingChars.push(chars);
    if (n > 2) { onToken?.(report); return { text: report, toolCalls: [] }; }
    return { text: '', toolCalls: [] };
  });
  return { promptTurn, thinkingChars };
}
