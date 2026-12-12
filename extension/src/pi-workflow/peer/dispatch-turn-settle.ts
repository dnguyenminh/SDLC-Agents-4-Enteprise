/**
 * SA4E-445 — the SETTLEMENT surface of one peer turn: the stop/cancel guards,
 * the continuation completion, the awaiting-children handover and the normal
 * completion (reply + transcript row).
 * (Split out of dispatch.ts — one concern per file, ≤20 lines per function.)
 */
import { logger } from '../../logger.js';
import { debugLog } from '../../debug-logger.js';
import { isPeerCancelled, clearPeerCancelled } from './peer-cancel.js';
import { isPeerStopped } from './peer-stop.js';
import { awaitingChildrenWatchdogMs } from './worker-watchdog.js';
import { hasPendingChildren, clearChildren, armAwaitingWatchdog } from './worker-children.js';
import { closeSpawnedWorker } from './tab-cleanup.js';
import { failTask } from './dispatch-failure.js';
import { applyReportSanitizer, writeWorkerDebugLog } from './dispatch-report.js';
import { recordExchange } from './dispatch-thread.js';
import type { PeerBus } from './bus.js';
import type { TurnContext, TurnResult } from './dispatch-turn-types.js';

/** The visible marker of a report that was cut by the watchdog. */
export const CUT_REPORT_MARKER =
  '[WORKER CUT BY THE WATCHDOG — partial report: only what was verified before the cut]';

/**
 * SA4E-445 D1: the tab was STOPPED (watchdog timeout / user cancel) —
 * the turn must never be reported as a successful completion.
 */
export function handleTurnStop(ctx: TurnContext, result?: TurnResult): boolean {
  const { bus, taskId, peer } = ctx;
  if (isPeerStopped(peer.tabId)) return failStoppedTurn(ctx, result);
  // SA4E-445: a user cancel settles the turn (abort) — surface CANCELLED so
  // the coordinator knows it was cancelled, not a crash.
  if (!isPeerCancelled(peer.tabId)) return false;
  return failCancelledTurn(bus, taskId, peer.tabId);
}

/** Settle a successful turn: the reply, the completion and the transcript row. */
export function settleTurn(ctx: TurnContext, result: TurnResult): void {
  const { peer } = ctx;
  ctx.thinking.flush();
  try {
    debugLog(
      `[PeerWorker] ${peer.role} done: text=${(result.text ?? '').length} chars, ` +
      `toolCalls=${result.toolCalls?.length ?? 0}, stop=${result.stopReason ?? 'n/a'}`
    );
  } catch { /* diagnostics must never break the turn */ }
  writeWorkerDebugLog(peer.workspaceRoot, peer.role, result);
  if (settleContinuation(ctx, result)) return;
  if (settleAwaitingChildren(ctx)) return;
  completeTurn(ctx, result);
}

/**
 * Fail the task as stopped (watchdog timeout / user cancel) - never a success.
 *
 * SA4E-445 A2: the worker was cut AFTER it produced a report. The report is
 * KEPT: the task completes with the partial answer + a visible marker, so the
 * coordinator keeps the findings instead of losing the whole worker.
 */
function failStoppedTurn(ctx: TurnContext, result?: TurnResult): true {
  const { bus, taskId, peer, task } = ctx;
  const cancelled = isPeerCancelled(peer.tabId);
  const reason = cancelled
    ? 'WORKER_CANCELLED: worker cancelled by user'
    : `WORKER_TIMEOUT: worker ${peer.tabId} was stopped (no progress)`;
  clearPeerCancelled(peer.tabId);
  const partial = cancelled ? '' : (result?.text ?? '').trim();
  if (partial) {
    const text = `${applyReportSanitizer(partial, peer.workspaceRoot, peer.tabId)}\n\n${CUT_REPORT_MARKER}`.trim();
    bus.deps.tasks.setCompleted(taskId, text);
    recordExchange(bus, task, text);
    bus.emit('peer:turn-settled', { tabId: peer.tabId, taskId, ok: true, text });
    return true;
  }
  failTask(bus, taskId, peer.tabId, new Error(reason));
  return true;
}

/** Fail the task as a user cancel (the coordinator sees CANCELLED, not a crash). */
function failCancelledTurn(bus: PeerBus, taskId: string, tabId: string): true {
  clearPeerCancelled(tabId);
  failTask(bus, taskId, tabId, new Error('WORKER_CANCELLED: worker cancelled by user'));
  return true;
}

/**
 * SA4E-445: a CONTINUATION self-turn completes the ORIGINAL task (W's final
 * report, now including the children's summary).
 */
function settleContinuation(ctx: TurnContext, result: TurnResult): boolean {
  const { bus, taskId, peer, task } = ctx;
  if (!task.continuationOf) return false;
  const finalText = applyReportSanitizer(result.text, peer.workspaceRoot, peer.tabId);
  bus.deps.tasks.setCompleted(task.continuationOf, finalText);
  bus.deps.tasks.setCompleted(taskId, ''); // settle the internal continuation
  clearChildren(peer.tabId);
  bus.emit('peer:turn-settled', { tabId: peer.tabId, taskId: task.continuationOf, ok: true, text: finalText });
  logger.debug('peer continuation completed', { taskId, original: task.continuationOf });
  return true;
}

/**
 * SA4E-445: W is a coordinator with children still running → do NOT settle
 * yet; wait for them (the continuation will complete this task).
 */
function settleAwaitingChildren(ctx: TurnContext): boolean {
  const { bus, taskId, peer } = ctx;
  if (!peer.spawnedByPeer || !hasPendingChildren(peer.tabId, bus.deps.tasks)) return false;
  bus.deps.tasks.setAwaitingChildren(taskId);
  logger.debug('peer awaiting children', { taskId, toTabId: peer.tabId });
  // SA4E-445: if the children never settle, fail W (free the coordinator)
  // and cascade-close the children instead of waiting forever.
  // fix #7: the budget is the DELEGATION budget (the children are
  // collected when it expires) — the plain worker watchdog (20 min) would
  // kill the coordinator before its own 30-min delegation budget expired.
  armAwaitingWatchdog(peer.tabId, awaitingChildrenWatchdogMs(), () => {
    failTask(bus, taskId, peer.tabId, new Error('WORKER_TIMEOUT: worker awaited children too long'));
    void closeSpawnedWorker(bus, undefined, peer.tabId, peer.workspaceRoot).catch(() => {});
  });
  return true;
}

/** The normal completion: sanitize the reply, complete the task and render the transcript row. */
function completeTurn(ctx: TurnContext, result: TurnResult): void {
  const { bus, taskId, peer, task } = ctx;
  const finalText = applyReportSanitizer(result.text, peer.workspaceRoot, peer.tabId);
  bus.deps.tasks.setCompleted(taskId, finalText);
  recordExchange(bus, task, finalText);
  // AC4: the receiving tab's transcript shows the auto-run turn's reply.
  bus.emit('peer:turn-settled', { tabId: peer.tabId, taskId, ok: true, text: finalText });
  logger.debug('peer turn completed', { taskId, toTabId: peer.tabId });
}
