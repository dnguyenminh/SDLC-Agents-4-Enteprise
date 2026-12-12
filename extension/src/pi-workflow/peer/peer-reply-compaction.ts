/**
 * SA4E-445 AA4 — the CLAIM-CHECK of a LARGE peer reply.
 *
 * LIVE EVIDENCE (session `67fda168`): the coordinator called the MANUAL
 * `peer_spawn_tab` / `peer_send` and the raw reply (16K–25K chars of `<think>`)
 * was pushed straight into the coordinator's OWN 16K context. The reply then
 * filled the window and the coordinator degenerated into a `peer_send` spam
 * (12 calls → `PEER_004` → `circuit-breaker`).
 *
 * THE FIX (the same claim-check the spawn paths already use):
 *   - the FULL reply is stored in the KB + pushed to the UI (the USER still
 *     sees everything);
 *   - the LLM receives a COMPACT POINTER (`replyKbId` + a short preview).
 */
import { storeWorkerFindings } from './worker-findings-store.js';
import { emitReplyEnvelope } from './reply-envelope-emitter.js';
import { getAgentRuns } from './agent-runs.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import type { CompactPeerReplyPointer } from './models/compact-reply-pointer.js';
import type { PeerBus } from './bus.js';

export type { CompactPeerReplyPointer };

/** The max chars of a reply that is still inlined into the caller's context. */
export const MAX_INLINE_REPLY_CHARS = 1500;

/** The note that tells the coordinator where the full reply lives. */
export const COMPACT_REPLY_NOTE =
  'Full reply stored in KB — use worker_findings_recall(ids: [<id>]) for specific details.';

/** The options of ONE reply compaction. */
export interface CompactPeerReplyOptions {
  callerTabId: string;
  workspaceRoot: string;
  targetTabId: string;
  role: string;
  title: string;
  reply: string;
  /** The bus (the UI hydration event travels through it). */
  bus?: PeerBus;
  /** The task id of the reply (the envelope correlation key). */
  taskId?: string;
  /** The max inline chars (default: `MAX_INLINE_REPLY_CHARS`). */
  maxInlineChars?: number;
}

/** The pointer of a reply that is too large for the caller's context. */
function pointerOf(replyKbId: number | null, tabId: string, reply: string, maxInlineChars: number): CompactPeerReplyPointer {
  return {
    replyKbId,
    tabId,
    chars: reply.length,
    preview: reply.slice(0, maxInlineChars),
    note: COMPACT_REPLY_NOTE,
  };
}

/** Store the reply in the KB (the findings index + the full text). */
async function storeReply(opts: CompactPeerReplyOptions): Promise<WorkerFindingIndexEntry | null> {
  return storeWorkerFindings(
    opts.callerTabId,
    opts.workspaceRoot,
    { round: 1 },
    opts.role,
    opts.title,
    opts.reply,
    opts.targetTabId,
  );
}

/** Push the full reply to the UI (the USER must still see everything). */
async function publishReply(opts: CompactPeerReplyOptions, entry: WorkerFindingIndexEntry | null): Promise<void> {
  if (!opts.bus) return;
  const runId = getAgentRuns().getByTab(opts.targetTabId)?.runId ?? `manual-${opts.targetTabId}`;
  await emitReplyEnvelope({
    bus: opts.bus,
    parentTabId: opts.callerTabId,
    workerTabId: opts.targetTabId,
    taskId: opts.taskId ?? `manual-${opts.targetTabId}`,
    runId,
    status: 'completed',
    entry,
    workspaceRoot: opts.workspaceRoot,
    text: opts.reply,
  });
}

/**
 * Compact a peer reply that does not fit into the caller's context.
 *
 * @returns the pointer (a large reply) or undefined (the reply is small).
 */
export async function compactPeerToolReply(opts: CompactPeerReplyOptions): Promise<CompactPeerReplyPointer | undefined> {
  const maxInlineChars = opts.maxInlineChars ?? MAX_INLINE_REPLY_CHARS;
  const reply = opts.reply ?? '';
  if (reply.length <= maxInlineChars) return undefined;
  const entry = await storeReply(opts);
  await publishReply(opts, entry);
  return pointerOf(entry?.kbId ?? null, opts.targetTabId, reply, maxInlineChars);}
