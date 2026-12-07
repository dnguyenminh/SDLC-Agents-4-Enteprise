/**
 * SA4E-445 — the RESULT of the SINGLE spawn path (`peer_spawn_tab`).
 *
 * Moved out of tab-tools.ts so every file stays inside the 200-line budget
 * (the repo standard: ≤200 lines/file, ≤20 lines/function). The logic is
 * UNCHANGED — it is a move.
 */
import { textResult } from './tool-results.js';
import type { PeerSpawnedTab } from './tab-types.js';
import type { SingleSpawnParams } from './spawn-single-setup.js';

/** The payload of a single spawn whose blocking wait expired (the child lives). */
export function runningSinglePayload(
  p: SingleSpawnParams,
  spawned: PeerSpawnedTab,
  taskId: string,
  runId: string,
): Record<string, unknown> {
  return {
    tabId: spawned.tabId,
    workerId: spawned.tabId,
    role: p.role,
    status: 'running',
    taskId,
    scope: p.scope,
    runId,
    note: 'The child worker is still running (the blocking wait expired). Use peer_wait with this taskId — do NOT spawn a duplicate worker.',
  };
}

/**
 * SA4E-445 AA4 — the raw reply must NEVER survive the claim-check.
 *
 * The spawn result embeds the bus result (`result.reply`). When the reply was
 * claim-checked, that copy would re-inject the 16K–25K raw text into the
 * coordinator's context and silently defeat the compaction — the pointer at
 * the top level would be a lie.
 */
function sanitizedTaskResult(taskResult: unknown, reply: unknown): unknown {
  if (reply === undefined || taskResult === null || typeof taskResult !== 'object') return taskResult;
  return { ...(taskResult as Record<string, unknown>), reply };
}

/** The result of a single spawn that reached a terminal state. */
export function spawnedSingleResult(
  p: SingleSpawnParams,
  spawned: PeerSpawnedTab,
  taskResult: unknown,
  runId: string,
  taskKbId: number | null = null,
  reply?: unknown,
): unknown {
  return textResult({
    // SA4E-445 Z5: `tabId` is the standard field (the `workerId` alias keeps
    // the old callers working) + the claim-check pointer of the brief.
    tabId: spawned.tabId,
    workerId: spawned.tabId,
    role: p.role,
    status: 'spawned',
    ...(p.headless ? { headless: true } : {}),
    ...(p.scope ? { scope: p.scope } : {}),
    runId,
    taskKbId,
    // SA4E-445 AA4: a LARGE reply is claim-checked — the caller gets the
    // compact pointer, never 16K–25K chars of raw monologue.
    ...(reply !== undefined ? { reply } : {}),
    ...(taskResult ? { result: sanitizedTaskResult(taskResult, reply) } : {}),
  });
}
