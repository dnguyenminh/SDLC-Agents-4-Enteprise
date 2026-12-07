/**
 * SA4E-445 Z5 — the INBOUND reply envelope emitter (Lớp B).
 *
 * ONE place stamps + emits the envelope, so the 4 storage paths (blocking
 * parallel / async / late settle / expired collector) behave identically:
 *   1. the findings index row is written (the reply id = `entry.kbId`);
 *   2. the AgentRunRegistry is stamped (`replyKbId` + `localReplyPath`);
 *   3. the host-stamped envelope is emitted on the bus (`peer:reply-envelope`)
 *      — the UI bridge hydrates the FULL text from it for the user.
 */
import { getAgentRuns } from './agent-runs.js';
import { buildSubagentReplyEnvelope } from './reply-envelope-correlator.js';
import type { PeerBus } from './bus.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import type { PeerReplyEnvelopeEvent } from './types-events.js';
import type { SubagentReplyEnvelope, SubagentReplyStatus } from './models/claim-check-envelope.js';

/** The inputs of one reply-envelope emission. */
export interface EmitReplyEnvelopeOptions {
  bus: PeerBus;
  /** The coordinator tab (the owner of the findings index). */
  parentTabId: string;
  /** The child tab (the primary correlation key). */
  workerTabId: string;
  taskId: string;
  runId: string;
  status: SubagentReplyStatus;
  /** The findings index row of this worker (null when nothing was stored). */
  entry: WorkerFindingIndexEntry | null;
  workspaceRoot: string;
  error?: string;
  /** The reply text as the host still holds it in RAM (the UI hydrates from it). */
  text?: string;
}

/**
 * Stamp the registry + emit the envelope.
 * @returns The envelope (undefined when the emission failed).
 */
export async function emitReplyEnvelope(opts: EmitReplyEnvelopeOptions): Promise<SubagentReplyEnvelope | undefined> {
  try {
    if (opts.entry) {
      getAgentRuns().update(opts.runId, {
        replyKbId: opts.entry.kbId,
        ...(opts.entry.localPath ? { localReplyPath: opts.entry.localPath } : {}),
      });
    }
    const env = buildSubagentReplyEnvelope({
      parentTabId: opts.parentTabId,
      workerTabId: opts.workerTabId,
      taskId: opts.taskId,
      runId: opts.runId,
      status: opts.status,
      entry: opts.entry ?? undefined,
      workspaceRoot: opts.workspaceRoot,
      ...(opts.error ? { error: opts.error } : {}),
    });
    opts.bus.emit('peer:reply-envelope', { ...env, ...(opts.text ? { text: opts.text } : {}) } satisfies PeerReplyEnvelopeEvent);
    return env;
  } catch {
    // A failed envelope must NEVER break the spawn path (the findings are
    // already stored — only the UI hint is lost).
    return undefined;
  }
}
