/**
 * SA4E-445 Z5 — the CLAIM-CHECK envelopes of the agent wire plane.
 *
 * Two planes are kept strictly apart:
 *   - the AGENT WIRE plane (LLM ↔ bus ↔ KB): the parent and the sub-agent
 *     exchange a SUPER-COMPACT envelope that carries the mandatory `tabId`
 *     (host-stamped) + the `taskKbId` / `replyKbId` pointers + metadata. The
 *     full prompt and the full reply NEVER travel through the LLM context.
 *   - the HOST & UI HYDRATION plane: the host stores the full text (KB + disk)
 *     and pushes it to the webview, so the USER always sees the whole report.
 */
import { z } from 'zod';

/** KB knowledge type for delegated subagent briefs (hidden from normal mem_search). */
export const WORKER_TASK_KB_TYPE = 'WORKER_TASK';

/** Source prefix of delegated task briefs: worker-tasks/{parentTabId}/… */
export const WORKER_TASKS_SOURCE = 'worker-tasks';

/** Pointer to an outbound task brief persisted in KB + local disk fallback. */
export const SubagentTaskRefSchema = z.object({
  taskKbId: z.number().int().nullable(),
  localTaskPath: z.string().optional(),
  chars: z.number().int().min(0),
});
export type SubagentTaskRef = z.infer<typeof SubagentTaskRefSchema>;

/** Authoritative spawn record held by Parent (keyed by the child `tabId`). */
export const SpawnedChildRecordSchema = z.object({
  tabId: z.string().min(1),
  parentTabId: z.string().min(1),
  runId: z.string().min(1),
  taskId: z.string().optional(),
  role: z.string().min(1),
  scope: z.string(),
  title: z.string(),
  round: z.number().int().min(1),
  verifier: z.boolean(),
  taskKbId: z.number().int().nullable(),
  localTaskPath: z.string().optional(),
  spawnedAt: z.string(),
});
export type SpawnedChildRecord = z.infer<typeof SpawnedChildRecordSchema>;

/** The lifecycle state a sub-agent reply reports. */
export const SubagentReplyStatusSchema = z.enum(['completed', 'running', 'dead', 'skipped']);
export type SubagentReplyStatus = z.infer<typeof SubagentReplyStatusSchema>;

/**
 * Canonical inbound envelope from Subagent → Parent.
 * SEC-01 anti-spoof: `tabId` and `parentTabId` MUST be stamped by the Host/Bus
 * from PeerRegistry + AgentRunRegistry — NEVER parsed from model output.
 */
export const SubagentReplyEnvelopeSchema = z.object({
  v: z.literal(1),
  kind: z.literal('subagent-reply'),
  tabId: z.string().min(1),
  parentTabId: z.string().min(1),
  taskId: z.string(),
  runId: z.string(),
  role: z.string(),
  scope: z.string(),
  round: z.number().int().min(1),
  verifier: z.boolean(),
  status: SubagentReplyStatusSchema,
  taskKbId: z.number().int().nullable(),
  replyKbId: z.number().int().nullable(),
  localPath: z.string().optional(),
  verifiedFindingsCount: z.number().int().min(0).default(0),
  chars: z.number().int().min(0),
  error: z.string().optional(),
  createdAt: z.string(),
});
export type SubagentReplyEnvelope = z.infer<typeof SubagentReplyEnvelopeSchema>;

/** The result of correlating an inbound reply envelope against the spawn registry. */
export type CorrelatedReply =
  | { ok: true; envelope: SubagentReplyEnvelope; spawned: SpawnedChildRecord }
  | { ok: false; code: 'UNRECOGNIZED_CHILD_TAB' | 'PARENT_MISMATCH'; reason: string };
