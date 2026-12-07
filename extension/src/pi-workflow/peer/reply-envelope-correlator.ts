/**
 * SA4E-445 Z5 — the reply ENVELOPE and its correlation (SEC-01 anti-spoof).
 *
 * The sub-agent never writes its own identity: the HOST stamps the envelope
 * from ITS OWN `AgentRunRegistry`. The parent then correlates the envelope
 * against the registry BEFORE it accepts the reply:
 *   - an unknown `tabId`  → `UNRECOGNIZED_CHILD_TAB`
 *   - a tab of ANOTHER parent → `PARENT_MISMATCH`
 *   - otherwise → the reply is accepted and linked to the spawn record.
 */
import { getAgentRuns } from './agent-runs.js';
import { readVerifiedFindings } from './verified-findings-store.js';
import {
  SubagentReplyEnvelopeSchema,
  type CorrelatedReply,
  type SpawnedChildRecord,
  type SubagentReplyEnvelope,
  type SubagentReplyStatus,
} from './models/claim-check-envelope.js';

/** The options of one host-stamped reply envelope. */
export interface BuildReplyEnvelopeOptions {
  parentTabId: string;
  workerTabId: string;
  taskId: string;
  runId: string;
  status: SubagentReplyStatus;
  /** The findings index row of this worker (the reply id = `entry.kbId`). */
  entry?: { kbId?: number | null; localPath?: string; chars?: number } | null;
  /** The workspace of the parent session (the verified findings live there). */
  workspaceRoot?: string;
  error?: string;
}

/** The number of host-verified findings of ONE worker (Z3 correlation). */
function verifiedCountFor(parentTabId: string, workerTabId: string, workspaceRoot?: string): number {
  if (!workspaceRoot) return 0;
  try {
    return readVerifiedFindings(parentTabId, workspaceRoot).filter((f) => f.workerTabId === workerTabId).length;
  } catch { return 0; }
}

/** Build the host-stamped reply envelope of one sub-agent. */
export function buildSubagentReplyEnvelope(opts: BuildReplyEnvelopeOptions): SubagentReplyEnvelope {
  const run = getAgentRuns().getByTab(opts.workerTabId);
  const entry = opts.entry ?? undefined;
  return SubagentReplyEnvelopeSchema.parse({
    v: 1,
    kind: 'subagent-reply',
    tabId: opts.workerTabId,
    parentTabId: opts.parentTabId,
    taskId: opts.taskId,
    runId: opts.runId,
    role: run?.role ?? 'agent',
    scope: run?.scope ?? '',
    round: Math.max(1, run?.round ?? 1),
    verifier: run?.verifier === true,
    status: opts.status,
    taskKbId: run?.taskKbId ?? null,
    replyKbId: entry?.kbId ?? null,
    ...(entry?.localPath ? { localPath: entry.localPath } : {}),
    verifiedFindingsCount: verifiedCountFor(opts.parentTabId, opts.workerTabId, opts.workspaceRoot),
    chars: entry?.chars ?? 0,
    ...(opts.error ? { error: opts.error } : {}),
    createdAt: new Date().toISOString(),
  });
}

/** The spawn record of ONE child tab (the parent's authoritative copy). */
function spawnedRecord(run: NonNullable<ReturnType<ReturnType<typeof getAgentRuns>['getByTab']>>, parentTabId: string): SpawnedChildRecord {
  return {
    tabId: run.tabId,
    parentTabId,
    runId: run.runId,
    taskId: run.taskId,
    role: run.role,
    scope: run.scope,
    title: run.title,
    round: Math.max(1, run.round),
    verifier: run.verifier === true,
    taskKbId: run.taskKbId ?? null,
    ...(run.localTaskPath ? { localTaskPath: run.localTaskPath } : {}),
    spawnedAt: run.startedAt,
  };
}

/**
 * Correlate a reply envelope with the parent's registry (SEC-01).
 * @param parentTabId - The tab that claims the reply
 * @param envelope - The reply envelope (host-stamped by the child)
 */
export function correlateReplyEnvelope(parentTabId: string, envelope: SubagentReplyEnvelope): CorrelatedReply {
  const parsed = SubagentReplyEnvelopeSchema.safeParse(envelope);
  if (!parsed.success) {
    return { ok: false, code: 'UNRECOGNIZED_CHILD_TAB', reason: `invalid reply envelope: ${parsed.error.issues.map((i) => i.message).join('; ')}` };
  }
  const run = getAgentRuns().getByTab(parsed.data.tabId);
  if (!run) {
    return { ok: false, code: 'UNRECOGNIZED_CHILD_TAB', reason: `tab ${parsed.data.tabId.slice(0, 8)} is not a known child tab` };
  }
  if (run.parentTabId !== parentTabId) {
    return { ok: false, code: 'PARENT_MISMATCH', reason: `tab ${parsed.data.tabId.slice(0, 8)} belongs to another parent` };
  }
  return { ok: true, envelope: parsed.data, spawned: spawnedRecord(run, parentTabId) };
}

/** The ONE line the parent LLM sees instead of the full reply (~110 chars). */
export function formatEnvelopePromptLine(env: SubagentReplyEnvelope): string {
  const tab = env.tabId.slice(0, 8);
  const reply = env.replyKbId !== null ? `#${env.replyKbId}` : 'NOT STORED';
  const task = env.taskKbId !== null ? `(task:#${env.taskKbId})` : '(task:n/a)';
  const kind = env.verifier ? 'verdicts' : 'findings';
  return `- tab:${tab} | reply:${reply} ${task} | ${env.role} → ${env.scope} | r${env.round} ${kind} | verified:${env.verifiedFindingsCount} | ${env.chars} chars`;
}
