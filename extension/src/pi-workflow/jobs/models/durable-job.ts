/**
 * SA4E-445 — models of the Durable Background Job runner. One record per batch
 * job, checkpointed under `<workspaceRoot>/.pi/jobs/<jobId>.json` (atomic
 * write). Mirrors the backend `migrations/console/jobs` state machine plus the
 * file-world `paused` state; the runner persists after EVERY item so a reload
 * resumes strictly at `cursor` (never re-runs an item).
 */

/** The lifecycle states of a durable job. */
export type DurableJobStatus = 'queued' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';

/** One per-item failure — the payload + the reason, NEVER silently swallowed. */
export interface DurableItemError<TPayload> {
  /** The zero-based index of the failed item in `items`. */
  index: number;
  /** The failed payload (small and sanitized by the caller). */
  item: TPayload;
  /** The thrown error's message (never empty — see {@link durableErrorReason}). */
  reason: string;
}

/** The persisted record of one durable job. */
export interface DurableJobRecord<TPayload = unknown> {
  id: string;
  /** What the job does (e.g. 'kb-doc-index') — free text for the UI/audit. */
  kind: string;
  /** Optional chat tab that started this job (scopes in-chat progress banner). */
  ownerTabId?: string;
  /** Optional compact scope metadata (e.g. jobKey, dir, docType, extensions) for LLM/UI coverage checks. */
  scope?: Record<string, string>;
  status: DurableJobStatus;
  /** The total number of items (`items.length` at creation). */
  total: number;
  /** Index of the NEXT item to process — resume starts strictly here. */
  cursor: number;
  succeeded: number;
  skipped: number;
  failed: number;
  /** The full payload list (small, sanitized — no transcripts/secrets). */
  items: TPayload[];
  errors: DurableItemError<TPayload>[];
  createdAt: string;
  updatedAt: string;
}

/** A handler's per-item outcome: 'skipped' counts as skipped, anything else succeeds. */
export type DurableItemOutcome = 'succeeded' | 'skipped';

/**
 * The per-item handler. Cooperative: a long handler should poll `signal`
 * (aborted by runner pause/cancel) and throw on abort — the runner then leaves
 * the cursor on the UNprocessed item for resume.
 */
export type DurableJobHandler<TPayload> = (
  item: TPayload,
  index: number,
  signal: AbortSignal,
) => Promise<DurableItemOutcome | void> | DurableItemOutcome | void;

/** The inputs of a new job (`id` optional — the runner generates a UUID). */
export interface DurableJobStartRequest<TPayload> {
  id?: string;
  kind: string;
  ownerTabId?: string;
  scope?: Record<string, string>;
  items: TPayload[];
}

/** Builds a fresh QUEUED record (zeroed counters, current timestamps). */
export function newDurableJobRecord<TPayload>(
  req: Pick<DurableJobStartRequest<TPayload>, 'kind' | 'items' | 'ownerTabId' | 'scope'>,
  id: string,
): DurableJobRecord<TPayload> {
  const now = new Date().toISOString();
  return {
    id, kind: req.kind, ...(req.ownerTabId ? { ownerTabId: req.ownerTabId } : {}),
    ...(req.scope ? { scope: req.scope } : {}),
    status: 'queued', total: req.items.length, cursor: 0,
    succeeded: 0, skipped: 0, failed: 0, items: req.items, errors: [],
    createdAt: now, updatedAt: now,
  };
}

/** The reason of any thrown value — never empty (the record must stay readable). */
export function durableErrorReason(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return String(err) || 'unknown error';
}
