/**
 * SA4E-445 — Headless per-workspace registry for DurableJobRunner.
 * Keeps `pi-workflow/jobs` free of UI/peer imports while letting both tools
 * and the Chat Panel subscribe to live checkpoint updates and drive
 * pause / resume / cancel safely.
 */
import { debugError } from '../../debug-logger.js';
import { DurableJobRunner } from './durable-job-runner.js';
import { DurableJobStore } from './durable-job-store.js';
import type { DurableJobHandler, DurableJobRecord, DurableJobStartRequest, DurableJobStatus } from './models/durable-job.js';

export interface DurableJobErrorItem { label: string; reason: string; }
export interface DurableJobErrorGroup { reason: string; count: number; }
/** Compact UI/tool summary of a durable job (omits full payload list). */
export interface DurableJobSummary {
  id: string; kind: string; ownerTabId?: string; scope?: Record<string, string>; status: DurableJobStatus;
  total: number; cursor: number; succeeded: number; skipped: number; failed: number;
  errorCount: number; lastError?: string; lastErrorItem?: string;
  recentErrors?: DurableJobErrorItem[]; errorGroups?: DurableJobErrorGroup[];
  createdAt: string; updatedAt: string;
}

export type DurableJobHandlerFactory<T = unknown> = (workspaceRoot: string) => DurableJobHandler<T>;
type JobsListener = (workspaceRoot: string, jobs: DurableJobSummary[]) => void;

const DEFAULT_MAX_CONSECUTIVE_FAILURES = 5;

interface WorkspaceRuntime { store: DurableJobStore; runner: DurableJobRunner; }
const runtimes = new Map<string, WorkspaceRuntime>();
const handlerFactories = new Map<string, DurableJobHandlerFactory<any>>();
const listeners = new Set<JobsListener>();

function getRuntime(workspaceRoot: string): WorkspaceRuntime {
  let rt = runtimes.get(workspaceRoot);
  if (!rt) {
    const store = new DurableJobStore(workspaceRoot);
    rt = { store, runner: new DurableJobRunner(store, { maxConsecutiveFailures: DEFAULT_MAX_CONSECUTIVE_FAILURES }) };
    runtimes.set(workspaceRoot, rt);
  }
  return rt;
}

function groupErrors(errors: DurableJobRecord<unknown>['errors']): DurableJobErrorGroup[] {
  const counts = new Map<string, number>();
  for (const e of errors) counts.set(e.reason, (counts.get(e.reason) ?? 0) + 1);
  return [...counts.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count).slice(0, 5);
}

function errorItemLabel(item: unknown): string {
  if (typeof item === 'string') return item;
  if (item && typeof item === 'object') {
    const o = item as Record<string, unknown>;
    const v = o.relPath ?? o.path ?? o.file ?? o.filePath ?? o.name;
    if (typeof v === 'string' && v.trim()) return v;
  }
  return '';
}

/** Projects a full record into a compact summary for UI / tool responses. */
export function summarizeDurableJob(r: DurableJobRecord<unknown>): DurableJobSummary {
  const lastErr = r.errors.length > 0 ? r.errors[r.errors.length - 1] : undefined;
  const recentErrors = r.errors.slice(-10).reverse().map((e) => ({ label: errorItemLabel(e.item), reason: e.reason }));
  const errorGroups = groupErrors(r.errors);
  const lastLabel = lastErr ? errorItemLabel(lastErr.item) : '';
  return { id: r.id, kind: r.kind, ...(r.ownerTabId ? { ownerTabId: r.ownerTabId } : {}), ...(r.scope ? { scope: r.scope } : {}), status: r.status, total: r.total, cursor: r.cursor,
    succeeded: r.succeeded, skipped: r.skipped, failed: r.failed, errorCount: r.errors.length,
    ...(lastErr ? { lastError: lastErr.reason } : {}),
    ...(lastLabel ? { lastErrorItem: lastLabel } : {}),
    ...(recentErrors.length ? { recentErrors } : {}),
    ...(errorGroups.length ? { errorGroups } : {}),
    createdAt: r.createdAt, updatedAt: r.updatedAt,
  };
}

/** Registers a resumable handler factory for a job kind (e.g. 'kb-doc-index'). */
export function registerDurableJobHandler<T>(kind: string, factory: DurableJobHandlerFactory<T>): void {
  handlerFactories.set(kind, factory);
}

/** Subscribes to job list updates for any workspace; returns unsubscribe fn. */
export function onDurableJobsChanged(listener: JobsListener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Lists all persisted durable jobs for a workspace (newest id first). */
export async function listDurableJobs(workspaceRoot: string): Promise<DurableJobSummary[]> {
  const records = await getRuntime(workspaceRoot).store.list<unknown>();
  return records.map(summarizeDurableJob);
}

/** Reads one full job record (or null). */
export async function getDurableJob<T>(workspaceRoot: string, jobId: string): Promise<DurableJobRecord<T> | null> {
  return getRuntime(workspaceRoot).store.get<T>(jobId);
}

async function emitJobs(workspaceRoot: string): Promise<void> {
  if (listeners.size === 0) return;
  try {
    const jobs = await listDurableJobs(workspaceRoot);
    for (const listener of listeners) listener(workspaceRoot, jobs);
  } catch (err) {
    debugError('[durable-job-registry] failed to emit jobs update', err as Error);
  }
}

function wrapWithNotify<T>(workspaceRoot: string, handler: DurableJobHandler<T>): DurableJobHandler<T> {
  return async (item, index, signal) => {
    const out = await handler(item, index, signal);
    // Notify listeners after the current item completes (microtask avoids racing store.save).
    queueMicrotask(() => { void emitJobs(workspaceRoot); });
    return out;
  };
}

/** Starts a new durable job in the background and returns its initial summary immediately. */
export async function startDurableJobBackground<T>(
  workspaceRoot: string,
  req: DurableJobStartRequest<T>,
  handler: DurableJobHandler<T>,
): Promise<DurableJobSummary> {
  const rt = getRuntime(workspaceRoot);
  const promise = rt.runner.start(req, wrapWithNotify(workspaceRoot, handler));
  promise
    .then(() => emitJobs(workspaceRoot))
    .catch((err) => {
      debugError(`[durable-job-registry] job '${req.id ?? req.kind}' failed`, err as Error);
      void emitJobs(workspaceRoot);
    });
  // Yield once so store.create has written the initial record if callers immediately list.
  await new Promise((resolve) => setTimeout(resolve, 10));
  const created = req.id ? await rt.store.get<T>(req.id) : (await rt.store.list<T>())[0];
  void emitJobs(workspaceRoot);
  if (created) return summarizeDurableJob(created);
  const now = new Date().toISOString();
  return { id: req.id ?? 'pending', kind: req.kind, status: 'queued', total: req.items.length, cursor: 0, succeeded: 0, skipped: 0, failed: 0, errorCount: 0, createdAt: now, updatedAt: now };
}

/** Cooperatively pauses a running job at the next item boundary. */
export function pauseDurableJob(workspaceRoot: string, jobId: string): void {
  getRuntime(workspaceRoot).runner.pause(jobId);
  void emitJobs(workspaceRoot);
}

/** Cancels a running job cooperatively, or marks a paused/orphaned persisted job cancelled. */
export function cancelDurableJob(workspaceRoot: string, jobId: string): void {
  const rt = getRuntime(workspaceRoot);
  if (rt.runner.isRunning(jobId)) { rt.runner.cancel(jobId); void emitJobs(workspaceRoot); return; }
  void rt.store.get<unknown>(jobId).then(async (rec) => {
    if (!rec || rec.status === 'completed' || rec.status === 'cancelled') return;
    rec.status = 'cancelled'; rec.updatedAt = new Date().toISOString();
    await rt.store.save(rec); await emitJobs(workspaceRoot);
  }).catch((err) => debugError(`[durable-job-registry] cancel '${jobId}' failed`, err as Error));
}

/** Resumes a paused/failed/interrupted job strictly at `job.cursor` in the background. */
export async function resumeDurableJobBackground(
  workspaceRoot: string,
  jobId: string,
  overrideHandler?: DurableJobHandler<any>,
): Promise<DurableJobSummary> {
  const rt = getRuntime(workspaceRoot);
  const existing = await rt.store.get<unknown>(jobId);
  if (!existing) throw new Error(`durable job '${jobId}' not found`);
  if (existing.status === 'completed') throw new Error(`durable job '${jobId}' is already completed`);
  if (rt.runner.isRunning(jobId)) return summarizeDurableJob(existing);
  const factory = handlerFactories.get(existing.kind);
  const handler = overrideHandler ?? (factory ? factory(workspaceRoot) : undefined);
  if (!handler) throw new Error(`no handler registered for durable job kind '${existing.kind}'`);
  rt.runner.resume(jobId, wrapWithNotify(workspaceRoot, handler))
    .then(() => emitJobs(workspaceRoot))
    .catch((err) => {
      debugError(`[durable-job-registry] resume '${jobId}' failed`, err as Error);
      void emitJobs(workspaceRoot);
    });
  void emitJobs(workspaceRoot);
  return summarizeDurableJob(existing);
}

/** Removes all finished (completed/failed/cancelled) job records from disk. */
export async function clearFinishedDurableJobs(workspaceRoot: string): Promise<number> {
  const rt = getRuntime(workspaceRoot);
  const records = await rt.store.list<unknown>();
  let removed = 0;
  for (const r of records) {
    if (r.status === 'completed' || r.status === 'failed' || r.status === 'cancelled') {
      if (await rt.store.remove(r.id)) removed += 1;
    }
  }
  await emitJobs(workspaceRoot);
  return removed;
}

/** Test-only helper to reset singleton maps. */
export function resetDurableJobRegistryForTests(): void {
  runtimes.clear();
  handlerFactories.clear();
  listeners.clear();
}
