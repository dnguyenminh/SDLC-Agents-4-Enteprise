/**
 * SA4E-369 — PeerTaskManager: PeerTask store, state machine (TDD §5.4) and the
 * blocking waiter registry. Exactly-once waiter settlement (§5.7 item 5):
 * the waiter map entry is deleted before settling, so the PEER_006 timer and
 * the terminal event can never double-settle. Terminal set is exactly
 * {completed, failed, cancelled} (I-7); PEER_006 is caller-side only.
 */
import { EventEmitter } from 'node:events';
import { POST_TERMINAL_RETENTION_MS } from './constants.js';
import { PEER_MESSAGES, peerError } from './errors.js';
import { BlockingWaiterRegistry, resultOf } from './task-manager-waiter.js';
import type { PeerError, PeerTask, PeerTaskState, SendResult } from './types.js';

const TERMINAL_STATES: ReadonlySet<PeerTaskState> = new Set(['completed', 'failed', 'cancelled']);

export class PeerTaskManager {
  private readonly tasks = new Map<string, PeerTask>();
  private readonly waiters: BlockingWaiterRegistry;
  private readonly retention = new Set<NodeJS.Timeout>();
  /** SA4E-445: tasks waiting for their spawned children (worker-as-coordinator). */
  private readonly awaiting = new Set<string>();
  readonly events = new EventEmitter();

  constructor() {
    this.waiters = new BlockingWaiterRegistry(this.events, this.tasks);
  }

  /** Stores a pre-validated task (bus created it AFTER guards passed, I-7). */
  create(task: PeerTask): PeerTask {
    this.tasks.set(task.taskId, task);
    this.events.emit('updated', structuredClone(task));
    return structuredClone(task);
  }

  /** I-4: deep copy — snapshots never share mutable state with the store. */
  get(taskId: string): PeerTask | undefined {
    const task = this.tasks.get(taskId);
    return task ? structuredClone(task) : undefined;
  }

  /** queued→running; stamps startedAt (§5.4). */
  setRunning(taskId: string): void {
    const task = this.tasks.get(taskId);
    if (!task || task.state !== 'queued') return;
    task.state = 'running';
    task.startedAt = new Date().toISOString();
    this.publish(task);
  }

  /** SA4E-445: mark a task as waiting for its spawned children (stays running). */
  setAwaitingChildren(taskId: string): void { this.awaiting.add(taskId); }
  isAwaitingChildren(taskId: string): boolean { return this.awaiting.has(taskId); }

  /** SA4E-445: the queued/running task addressed TO a tab (the tab's current task). */
  runningTaskFor(tabId: string): string | undefined {
    for (const t of this.tasks.values()) {
      if (t.toTabId === tabId && (t.state === 'queued' || t.state === 'running')) return t.taskId;
    }
    return undefined;
  }

  setCompleted(taskId: string, reply: string): void {
    this.terminal(taskId, (task) => {
      task.state = 'completed';
      task.reply = reply;
    });
  }

  setFailed(taskId: string, error: PeerError): void {
    this.terminal(taskId, (task) => {
      task.state = 'failed';
      task.error = error;
    });
  }

  /** PEER_009 — target deregistered while queued, or host teardown. */
  setCancelled(taskId: string, error: PeerError): void {
    this.terminal(taskId, (task) => {
      task.state = 'cancelled';
      task.error = error;
    });
  }

  /**
   * Blocking waiter: settled by exactly one `task:<id>` event or the timeout.
   * Timeout resolves with a PEER_006 error — the task itself is NOT touched
   * and stays pollable (BR-13, TDD §5.4 "not a task state").
   * SA4E-445 v2.7: timeoutMs <= 0 (NO_TIMEOUT) waits until the task is terminal.
   */
  awaitTerminal(taskId: string, timeoutMs: number): Promise<SendResult> {
    const task = this.tasks.get(taskId);
    if (!task) {
      return Promise.resolve({ taskId, state: 'failed', error: peerError('PEER_008', PEER_MESSAGES.PEER_008(taskId)) });
    }
    if (TERMINAL_STATES.has(task.state)) return Promise.resolve(resultOf(task));
    return this.waiters.wait(taskId, task, timeoutMs);
  }

  /** I-8/PEER_009: cancel every QUEUED task targeted at tabId (running tasks are untouched). */
  cancelQueuedFor(tabId: string, reasonFor: (taskId: string) => PeerError): void {
    for (const task of this.tasks.values()) {
      if (task.toTabId === tabId && task.state === 'queued') {
        this.setCancelled(task.taskId, reasonFor(task.taskId));
      }
    }
  }

  /** Group C: true when `from` has a queued/running task addressed to `to`. */
  hasActiveTask(fromTabId: string, toTabId: string): boolean {
    return this.latestActiveTaskId(fromTabId, toTabId) !== undefined;
  }

  /** Group C: newest queued/running task id of the (from, to) pair. */
  latestActiveTaskId(fromTabId: string, toTabId: string): string | undefined {
    let found: string | undefined;
    for (const t of this.tasks.values()) {
      if (t.fromTabId === fromTabId && t.toTabId === toTabId && (t.state === 'queued' || t.state === 'running')) found = t.taskId;
    }
    return found;
  }

  /** Group C: targets of BLOCKING tasks from `tabId` still queued/running (wait-graph edges). */
  activeEdgesFrom(tabId: string): string[] {
    const out: string[] = [];
    for (const t of this.tasks.values()) {
      if (t.fromTabId === tabId && t.mode === 'blocking' && (t.state === 'queued' || t.state === 'running')) out.push(t.toTabId);
    }
    return out;
  }

  /** §6.5 teardown: reject ALL waiters descriptively; clear retention timers. */
  disposeAll(): void {
    this.waiters.disposeAll();
    for (const timer of this.retention) clearTimeout(timer);
    this.retention.clear();
    this.events.removeAllListeners();
  }

  private terminal(taskId: string, apply: (task: PeerTask) => void): void {
    const task = this.tasks.get(taskId);
    if (!task || TERMINAL_STATES.has(task.state)) return; // no transition FROM terminal (PBT-06)
    apply(task);
    task.completedAt = new Date().toISOString();
    this.awaiting.delete(taskId);
    this.publish(task);
    this.scheduleRetention(taskId);
  }

  private publish(task: PeerTask): void {
    const copy = structuredClone(task);
    this.events.emit('updated', copy);
    // S-05 diag (blocking bc settle): the `task:<id>` channel is the
    // BLOCKING-WAITER settlement channel — TERMINAL transitions only.
    // setRunning also published here and settled the waiter on a running
    // snapshot (state 'running', no reply) before the terminal event arrived.
    if (TERMINAL_STATES.has(task.state)) this.events.emit(`task:${task.taskId}`, copy);
  }

  /** Bounded store: terminal tasks are removed after the retention window. */
  private scheduleRetention(taskId: string): void {
    const timer = setTimeout(() => this.tasks.delete(taskId), POST_TERMINAL_RETENTION_MS);
    if (timer.unref) timer.unref();
    this.retention.add(timer);
  }
}
