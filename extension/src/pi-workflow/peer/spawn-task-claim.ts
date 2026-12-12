/**
 * SA4E-445 Z5 — the OUTBOUND claim-check of ONE delegated worker.
 *
 * One helper for ALL THREE spawn paths (single / blocking parallel / async):
 *   1. the brief is persisted (KB `WORKER_TASK` + local disk);
 *   2. the AgentRunRegistry is stamped with the pointers (`taskKbId`,
 *      `localTaskPath`) — the registry is HOST-owned, so the child can never
 *      forge them;
 *   3. the caller passes the returned ref to `bus.send(...)`.
 *
 * The full brief NEVER travels through the LLM context: only the pointer does.
 */
import { getAgentRuns } from './agent-runs.js';
import { ingestWorkerTask } from './worker-task-kb-store.js';
import type { SubagentTaskRef } from './models/claim-check-envelope.js';

/** The inputs of one outbound claim-check. */
export interface ClaimWorkerTaskOptions {
  /** The coordinator tab (the owner of the task brief). */
  parentTabId: string;
  /** The child tab (the primary correlation key). */
  workerTabId: string;
  /** The agent run to stamp (undefined → no registry entry to patch). */
  runId?: string;
  role: string;
  scope: string;
  round: number;
  workspaceRoot: string;
  /** The FULL brief text (never sent through the LLM context). */
  brief: string;
}

/**
 * Persist the brief + stamp the registry.
 * @returns The pointer the caller passes to `bus.send(...)`.
 */
export async function claimWorkerTask(opts: ClaimWorkerTaskOptions): Promise<SubagentTaskRef> {
  const ref = await ingestWorkerTask(
    { parentTabId: opts.parentTabId, workerTabId: opts.workerTabId, role: opts.role, scope: opts.scope, round: opts.round },
    opts.workspaceRoot,
    opts.brief,
  );
  if (opts.runId) {
    getAgentRuns().update(opts.runId, {
      taskKbId: ref.taskKbId,
      ...(ref.localTaskPath ? { localTaskPath: ref.localTaskPath } : {}),
    });
  }
  return ref;
}

/**
 * SA4E-445 AA2 — the WIRE POINTER of one delegated task.
 *
 * LIVE EVIDENCE (session `67fda168`): the three Round-2 verifiers died after
 * `0 ms` with `"tab closed"`. The real cause was `PEER_010`: the task files
 * were 16.8–19.4 KB while `PEER_MESSAGE_MAX_CHARS` is 16.000 — the FULL brief
 * was still travelling through the bus although the code claimed "only the
 * POINTER travels through the bus".
 *
 * This pointer is ~110 chars, so it can NEVER blow the bus limit. The full
 * brief is hydrated by the HOST from the KB / disk (`hydrateTaskText`).
 */
export function buildWireTaskPointer(
  opts: Pick<ClaimWorkerTaskOptions, 'role' | 'scope' | 'round'>,
  ref: SubagentTaskRef,
): string {
  const kb = ref.taskKbId !== null && ref.taskKbId !== undefined ? `#${ref.taskKbId}` : 'local';
  return `[CLAIM-CHECK TASK POINTER] role=${opts.role} scope=${opts.scope} round=${opts.round} taskKb=${kb} chars=${ref.chars}`;
}
