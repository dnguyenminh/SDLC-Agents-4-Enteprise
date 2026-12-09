/**
 * SA4E-445 Vòng 6.2 (HM4) — the FIFO queue of the compaction side-calls.
 *
 * WHY: the compaction of TWO workers ran AT THE SAME TIME (LM Studio serves
 * `--parallel 4`) ⇒ both side-calls sent a 4–5K-token prompt at once ⇒ the
 * KV cache was thrashed and 6 of the 10 workers hit the 20.000 ms timeout.
 *
 * THE TRADE-OFF (documented on purpose): the queue makes the wall-clock of a
 * worker LONGER (a worker waits for the workers ahead of it — FIFO) but the
 * digests are QUALITY (no more timeout caused by the contention).
 *
 * WHY THE TIMEOUT IS NOT CREATED BEFORE THE QUEUE: `AbortSignal.timeout()`
 * is built INSIDE the fold/digest call ⇒ the clock starts when the call
 * REALLY starts (after the queue) ⇒ a worker never aborts while it waits.
 *
 * FAIL-OPEN: a task that throws NEVER breaks the chain (the next task runs)
 * and the caller keeps its own fail-open path (the heuristic).
 */

/** The tail of the FIFO chain (the last scheduled compaction). */
let tail: Promise<unknown> = Promise.resolve();

/**
 * Run ONE compaction inside the FIFO queue (the side-calls never overlap).
 *
 * @param task the compaction (the fold + the digest) — it runs ALONE.
 * @returns whatever the task returned.
 */
export function enqueueCompaction<T>(task: () => Promise<T>): Promise<T> {
  const run = tail.then(task, task);
  tail = run.then(() => undefined, () => undefined);
  return run;
}
