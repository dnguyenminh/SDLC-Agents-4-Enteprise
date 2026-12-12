/**
 * SA4E-369 — the blocking waiter registry of PeerTaskManager (TDD §5.4).
 * Exactly-once waiter settlement (§5.7 item 5): the waiter map entry is
 * deleted before settling, so the PEER_006 timer and the terminal event can
 * never double-settle. PEER_006 is caller-side only.
 */
import { EventEmitter } from 'node:events';
import { PEER_MESSAGES, peerError } from './errors.js';
import type { PeerTask, SendResult } from './types.js';

/** A pending blocking waiter (the timeout is absent for NO_TIMEOUT). */
export interface BlockingWaiter {
  taskId: string;
  settle: (result: SendResult) => void;
  /** Undefined when the waiter has no timeout (NO_TIMEOUT). */
  timer: NodeJS.Timeout | undefined;
}

/** The result shape of a settled task. */
export function resultOf(task: PeerTask): SendResult {
  return {
    taskId: task.taskId,
    state: task.state,
    reply: task.reply,
    error: task.error,
  };
}

/** Owns the blocking-waiter map + the exactly-once settlement. */
export class BlockingWaiterRegistry {
  private readonly waiters = new Map<string, BlockingWaiter>();

  constructor(
    private readonly events: EventEmitter,
    private readonly tasks: Map<string, PeerTask>,
  ) {}

  /** Registers a waiter; resolves on the first terminal event or the timeout. */
  wait(taskId: string, task: PeerTask, timeoutMs: number): Promise<SendResult> {
    return new Promise<SendResult>((resolve) => {
      let settled = false;
      let timer: NodeJS.Timeout | undefined;
      let listener: (t: PeerTask) => void = () => {};
      const settle = (result: SendResult): void => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        this.waiters.delete(taskId);
        this.events.off(`task:${taskId}`, listener);
        resolve(result);
      };
      listener = (t: PeerTask): void => settle(resultOf(t));
      timer = this.createTimer(taskId, task, timeoutMs, settle);
      if (timer?.unref) timer.unref();
      this.attach(taskId, settle, timer, listener);
    });
  }

  /** Stores the waiter + subscribes the terminal-event channel. */
  private attach(
    taskId: string,
    settle: (result: SendResult) => void,
    timer: NodeJS.Timeout | undefined,
    listener: (t: PeerTask) => void,
  ): void {
    this.waiters.set(taskId, { taskId, settle, timer });
    this.events.once(`task:${taskId}`, listener);
  }

  /** PEER_006 timeout — resolves the waiter without touching the task. */
  private createTimer(
    taskId: string,
    task: PeerTask,
    timeoutMs: number,
    settle: (result: SendResult) => void,
  ): NodeJS.Timeout | undefined {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return undefined;
    return setTimeout(
      () => settle({ taskId, state: this.tasks.get(taskId)?.state ?? task.state, error: peerError('PEER_006', PEER_MESSAGES.PEER_006(taskId), { timeoutMs }) }),
      timeoutMs,
    );
  }

  /** §6.5 teardown: reject ALL waiters descriptively. */
  disposeAll(): void {
    for (const waiter of this.waiters.values()) {
      waiter.settle({
        taskId: waiter.taskId,
        state: this.tasks.get(waiter.taskId)?.state ?? 'running',
        error: peerError('PEER_003', PEER_MESSAGES.TEARDOWN()),
      });
    }
  }
}
