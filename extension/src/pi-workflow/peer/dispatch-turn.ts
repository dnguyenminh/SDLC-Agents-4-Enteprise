/**
 * SA4E-369 — the §6.2 dispatch loop: auto-run delivery + reply capture.
 * PeerBus delegates here on the NEXT tick after Tick-1 (setImmediate), so the
 * turn execution (governance, model calls — all await-heavy) never interleaves
 * the atomic send section. Registry is the SINGLE source of session-creation
 * inputs (SEC-08); the provenance envelope is stamped by the RECEIVING bus
 * from its own Registry (SEC-01/C1 L1 — anti-spoof).
 */
import { PEER_MESSAGES, peerError } from './errors.js';
import { wrapPeerPrompt, wrapPeerTaskPrompt } from './envelope.js';
import { hydrateWorkerTask } from './worker-task-kb-store.js';
import { buildWorkerActivitySequencePlan } from './delegation-plan-diagram.js';
import { isLeafWorkerPeer } from './leaf-worker-peer.js';
import { createThinkingForwarder, type ThinkingForwarder } from './thinking-forwarder.js';
import { isPeerCancelled, clearPeerCancelled } from './peer-cancel.js';
import { clearPeerStopped } from './peer-stop.js';
import { createWatchdogActivity, type WatchdogActivity } from './worker-watchdog.js';
import type { PeerBus } from './bus.js';
import type { PeerRegistryEntry, PeerSessionTurnExecutor, PeerTask } from './types.js';
import type { TurnContext } from './dispatch-turn-types.js';
import { createToolEventHandler } from './dispatch-tool-events.js';
import { runTurnWithWatchdog } from './dispatch-turn-execute.js';
import { handleTurnStop, settleTurn } from './dispatch-turn-settle.js';
import { failTask } from './dispatch-failure.js';
import { appendEbvGuidance } from './dispatch-report.js';
import { envelopeHeader, sessionRequest } from './dispatch-session.js';

/** BR-6: at most ONE in-flight turn per tab; queued tasks drain FIFO. */
export async function dispatchPeerTurn(bus: PeerBus, tabId: string): Promise<void> {
  if (bus.isDisposed() || bus.isBusy(tabId)) return;
  const taskId = bus.dequeueForDispatch(tabId);
  if (!taskId) return;
  const peer = bus.entryOf(tabId);
  if (!peer) {
    bus.deps.tasks.cancelQueuedFor(tabId, (id) => peerError('PEER_009', PEER_MESSAGES.PEER_009(id)));
    return;
  }
  bus.markBusy(tabId, true);
  const releaseBusy = bus.deps.registry.acquireBusy(tabId, 'peer-turn'); // busy BEFORE first token (§2.2.1), ref-counted
  bus.deps.tasks.setRunning(taskId);
  try {
    await runTurn(bus, taskId, peer);
  } finally {
    bus.markBusy(tabId, false);
    releaseBusy();
    setImmediate(() => void dispatchPeerTurn(bus, tabId)); // drain FIFO (BR-6)
  }
}

/** AC5: peer prompt enters the SAME promptTurn API as user prompts. */
async function runTurn(bus: PeerBus, taskId: string, peer: PeerRegistryEntry): Promise<void> {
  const task = bus.deps.tasks.get(taskId);
  if (!task) return;
  bus.deps.registry.touchActivity(peer.tabId);
  // SA4E-445 D1: a NEW turn clears the stop flag (the previous turn's
  // timeout/cancel must not silence this one).
  clearPeerStopped(peer.tabId);
  let ctx: TurnContext | undefined;
  try {
    ctx = await resolveTurnContext(bus, taskId, peer, task);
    // SA4E-454 dot 8.7.14: transient retries (429/timeout/network) live at the
    // LLM-CALL level inside the peer session executor (OpenCode semantics) —
    // a recovered call CONTINUES the turn instead of re-running it from the
    // start. The watchdog here keeps its single responsibility.
    const result = await runTurnWithWatchdog(ctx);
    if (handleTurnStop(ctx, result)) return;
    settleTurn(ctx, result);
  } catch (err) {
    handleTurnError(bus, taskId, peer, err);
  } finally {
    ctx?.thinking.dispose();
  }
}

/** Resolve the session host and the per-turn machinery (the forwarder, the watchdog activity). */
async function resolveTurnContext(bus: PeerBus, taskId: string, peer: PeerRegistryEntry, task: PeerTask): Promise<TurnContext> {
  const host = await bus.deps.gateway.ensureSessionHost(sessionRequest(bus, peer));
  // SA4E-445 D4: the watchdog is IDLE-based — every tool event and every
  // thinking delta is a heartbeat, so a worker that keeps working is never
  // killed (UAT: T4 was killed at 20 min while it was still progressing).
  const activity = createWatchdogActivity();
  // SA4E-445 Z5: the HOST hydrates the FULL task brief BEFORE the first model
  // call (RAM cache → local disk → `mem_get`). The child therefore receives
  // its brief as `user #1` — 0 tool turn, no eviction risk on a 16K window.
  const taskText = await hydrateTaskText(task, peer);
  // SA4E-445: stream the worker's tool activity onto the bus so the
  // peer-inbound bridge can render it in the worker tab transcript.
  // Without this a worker ran real tools but its tab showed only the task
  // row + final reply ("0 tool calls" in chat exports).
  // A4: coalesced worker reasoning → `peer:thinking-live`; flushed before each tool event.
  const thinking = createThinkingForwarder((e) => bus.emit('peer:thinking-live', e), peer.tabId);
  return buildTurnContextWithThinking(bus, taskId, peer, task, host, activity, thinking, taskText);
}

/** Build TurnContext, disposing the thinking forwarder on failure (SA4E-445 D4). */
async function buildTurnContextWithThinking(
  bus: PeerBus, taskId: string, peer: PeerRegistryEntry, task: PeerTask,
  host: PeerSessionTurnExecutor, activity: WatchdogActivity, thinking: ThinkingForwarder, taskText: string,
): Promise<TurnContext> {
  try {
    return buildTurnContext(bus, taskId, peer, task, host, activity, thinking, taskText);
  } catch (err) {
    thinking.dispose();
    throw err;
  }
}

/**
 * SA4E-445 Z5 — the FULL task text of a delegated worker.
 * The wire message is only the fallback: the real brief is hydrated from the
 * claim-check pointer (RAM → disk → KB).
 */
async function hydrateTaskText(task: PeerTask, peer: PeerRegistryEntry): Promise<string> {
  if (task.taskKbId === undefined && task.localTaskPath === undefined) return task.message;
  const hydrated = await hydrateWorkerTask({
    taskKbId: task.taskKbId,
    localTaskPath: task.localTaskPath,
    workerTabId: peer.tabId,
    fallbackMessage: task.message,
  });
  return hydrated || task.message;
}

/** The per-turn context: the live handlers, the EBV mode and the wrapped prompt. */
function buildTurnContext(bus: PeerBus, taskId: string, peer: PeerRegistryEntry, task: PeerTask,
  host: PeerSessionTurnExecutor, activity: WatchdogActivity, thinking: ThinkingForwarder,
  taskText: string): TurnContext {
  const onThinking = (t: string) => { activity.mark(); thinking.push(t); };
  // SA4E-445 FIX: a LEAF worker (read-only / 16K) gets NO plan diagram — it
  // described the framework's compaction pipeline (~330 tokens on a 16K
  // window) and told the worker to expect evicted outputs, which made it
  // re-read the same files instead of reporting.
  if (peer.spawnedByPeer && !isLeafWorkerPeer(peer)) {
    thinking.push(buildWorkerActivitySequencePlan(peer.role, peer.agentName || peer.role, taskText));
    thinking.flush();
  }
  const ebvVerify = peer.ebvMode === 'verify' || peer.isVerifier === true;
  return {
    bus, taskId, peer, task, taskText, host, activity, thinking, onThinking,
    onToolEvent: createToolEventHandler(bus, peer, host, activity, thinking),
    ebvVerify,
    wrapped: buildWrappedPrompt(bus, peer, task, ebvVerify, taskText),
  };
}

/** The peer prompt: the TRUSTED task framing for workers, the plain envelope otherwise. */
function buildWrappedPrompt(bus: PeerBus, peer: PeerRegistryEntry, task: PeerTask, ebvVerify: boolean,
  taskText: string): string {
  const header = envelopeHeader(bus, task);
  let wrapped = peer.spawnedByPeer
    ? wrapPeerTaskPrompt(header, taskText, peer.parentTabId)
    : wrapPeerPrompt(header, taskText);
  // EBV: seed the ledger from the report (once) and append the evidence table
  // + cursor directive so the model cites only what was really read.
  if (ebvVerify) wrapped = appendEbvGuidance(wrapped, peer, taskText);
  return wrapped;
}

/** SA4E-445: a user cancel settles the turn (abort) — surface CANCELLED, not a crash. */
function handleTurnError(bus: PeerBus, taskId: string, peer: PeerRegistryEntry, err: unknown): void {
  if (isPeerCancelled(peer.tabId)) {
    clearPeerCancelled(peer.tabId);
    failTask(bus, taskId, peer.tabId, new Error('WORKER_CANCELLED: worker cancelled by user'));
    return;
  }
  failTask(bus, taskId, peer.tabId, err);
}
