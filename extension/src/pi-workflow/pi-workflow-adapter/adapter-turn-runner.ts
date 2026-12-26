/**
 * SA4E-445 — the serialized turn runner (the FIFO queue + the cancel race).
 *
 * A second invokeChat while one is still running is queued (runs after the
 * current one) and surfaced as a non-fatal notice — never dropped, never
 * overlapped. A per-turn cancel signal lets a turn stuck on a dead endpoint
 * settle immediately.
 *
 * Split out of ./adapter-session-turns.ts so the adapter class stays inside
 * the repo standard (200 lines/file, 20 logical SLOC/function).
 */
import type { ChatExtToWebviewMessage } from '../../chat-panel/message-protocol';
import type { PipelineState } from '../types/pi-workflow-state.js';
import type { TurnImage } from '../session-host/types.js';
import type { UserTurnToken } from '../peer/turn-busy.js';
import { notifyPeerUserActivity } from '../peer/lifecycle.js';
import { setCurrentTurnImages } from '../peer/runtime.js';
import { clearTurnAutoDelegated } from '../peer/direct-checker-runtime.js';

/** The explicit context of ONE queued turn (the state stays owned by the class). */
export interface TurnRunnerCtx {
  turnInFlight: Promise<void> | undefined;
  pendingTurnImages: TurnImage[] | undefined;
  turnCancelReject: ((reason: Error) => void) | undefined;
  /** SA4E-454 1D-2: AbortController for 429 cooldown abort on user Stop. */
  abortController?: AbortController;
  autoDelegatedTabs: Set<string>;
  streamHandler: { setOriginTabId(tabId?: string): void };
  onEvent: (msg: ChatExtToWebviewMessage) => void;
  runTurnOnce(state: PipelineState, chatInput: string, ticketKey: string, originTabId: string, abortSignal?: AbortSignal): Promise<void>;
}

/** The arguments of ONE queued turn. */
export interface TurnArgs {
  state: PipelineState;
  chatInput: string;
  ticketKey: string;
  images?: TurnImage[];
  delegationOnly?: boolean;
  originTabId: string;
  token?: UserTurnToken;
  /** SA4E-454 1D-2: abort signal for user Stop during 429 cooldown. */
  abortSignal?: AbortSignal;
}

/** Tell the user that the previous message is still finishing. */
function emitQueuedNotice(ctx: TurnRunnerCtx, originTabId: string): void {
  ctx.onEvent({
    type: 'chat:workingStatus',
    working: true,
    label: 'Finishing previous message — your message is queued next.',
    tabId: originTabId,
  } as ChatExtToWebviewMessage);
}

/** Swallow the user-cancel rejection (the working bar is stopped instead). */
function handleTurnError(ctx: TurnRunnerCtx, originTabId: string, err: unknown): void {
  if ((err as Error)?.message === 'PI_TURN_CANCELLED') {
    ctx.onEvent({ type: 'chat:workingStatus', working: false, tabId: originTabId } as ChatExtToWebviewMessage);
    return;
  }
  throw err;
}

/**
 * Arm the cancel race: the returned promise rejects with PI_TURN_CANCELLED
 * when the turn's abort signal fires (user Stop) or turnCancelReject is used.
 */
function armCancelRace(ctx: TurnRunnerCtx, args: TurnArgs): Promise<void> {
  const cancelled = new Promise<void>((_, reject) => {
    ctx.turnCancelReject = reject;
    if (!args.abortSignal) return;
    const abortHandler = () => reject(new Error('PI_TURN_CANCELLED'));
    args.abortSignal.addEventListener('abort', abortHandler, { once: true });
  });
  // Swallow the cancel rejection AFTER the race so the chain never prints an
  // unhandled rejection; the chat:workingStatus(false) is emitted below.
  cancelled.catch((e) => { console.debug(`[turn-runner] cancelled race settled (expected on cancel): ${e}`); });
  return cancelled;
}

/** Start the turn: publish the images, arm the cancel signal, race the run. */
function startTurnExecution(ctx: TurnRunnerCtx, args: TurnArgs): Promise<void> {
  // SA4E-391: publish THIS turn's images only when its turn actually starts
  // (turns are FIFO-queued) so a queued turn's images are not overwritten by
  // a later enqueue. `delegationOnly` → DON'T feed the images to this
  // (non-vision) model's own prompt, but DO expose them to peer_send.
  ctx.pendingTurnImages = args.delegationOnly ? undefined : args.images;
  try { setCurrentTurnImages(args.originTabId, args.images); } catch { /* non-fatal */ }
  // SA4E-454 1D-2: keep THIS turn's own signal (set at enqueue). A queued later turn
  // replaces the registry's latest controller, so never re-read it here; cancel()
  // aborts every live controller of the tab. Fallback: a fresh controller.
  if (!args.abortSignal) {
    ctx.abortController = ctx.abortController ?? new AbortController();
    args.abortSignal = ctx.abortController.signal;
  }
  const cancelled = armCancelRace(ctx, args);
  const run = ctx.runTurnOnce(args.state, args.chatInput, args.ticketKey, args.originTabId, args.abortSignal);
  const raced = Promise.race([run, cancelled]);
  args.token?.bindRun(raced, run); // Group C: release on the RACED promise so a cancel frees the tab
  return raced.catch((err) => handleTurnError(ctx, args.originTabId, err));
}

/** Clear the per-turn state when the turn settles. */
function clearTurnState(ctx: TurnRunnerCtx, originTabId: string, tracked: Promise<void>): void {
  // Clear the signal reference only if it still belongs to this turn — a newer
  // turn may have replaced it (queued message starting).
  ctx.turnCancelReject = undefined;
  ctx.pendingTurnImages = undefined; // SA4E-391: never leak images across turns
  try { setCurrentTurnImages(originTabId, undefined); } catch { /* non-fatal */ }
  // SA4E-391: clear the stream origin at settle so any event emitted BETWEEN
  // turns is not stamped with the finished turn's tab.
  try { ctx.streamHandler.setOriginTabId(undefined); } catch { /* non-fatal */ }
  if (ctx.turnInFlight === tracked) ctx.turnInFlight = undefined;
}

/** Run the turn (FIFO-serialized, cancellable). */
export async function runTurn(ctx: TurnRunnerCtx, args: TurnArgs): Promise<void> {
  // S-01(3)/BR-9: any user msg resets the anti-loop chains of the tab.
  notifyPeerUserActivity(args.originTabId);
  // SA4E-445: auto-delegation is once per USER turn — clear the tab's flag.
  ctx.autoDelegatedTabs.delete(args.originTabId);
  // SA4E-454 M2 (H2): the checker's per-turn skip flag follows the same cycle.
  clearTurnAutoDelegated(args.originTabId);
  if (ctx.turnInFlight) emitQueuedNotice(ctx, args.originTabId);
  const prev = ctx.turnInFlight ?? Promise.resolve();
  // `.catch(() => {})` here is intentional: a failed prior turn must not block
  // the next one from starting — the failure was already reported to the user.
  const exec = prev.catch(() => {}).then(() => startTurnExecution(ctx, args));
  // BUGFIX: the `.finally` must compare against the SAME promise we store in
  // turnInFlight — capture the composed promise in `tracked` and self-compare.
  const tracked: Promise<void> = exec.finally(() => clearTurnState(ctx, args.originTabId, tracked));
  ctx.turnInFlight = tracked;
  return ctx.turnInFlight;
}
