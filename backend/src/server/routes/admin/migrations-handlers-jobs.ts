/**
 * SA4E-479 FEAT-003 — job routes of the Migrations console (FSD UC-07, TDD 5, 12).
 * `GET /jobs/:jobId` is readable by any admin; cancel is audited BEFORE the abort is requested
 * (no unaudited change); the SSE stream re-reads the job row and only sends schema-validated
 * payloads (TDD 6.2). Polling every 2 s is the primary UI path (TDD D11).
 */
import { TextEncoder } from 'node:util';
import type { JobRecord } from '../../../modules/memory/migrations/console/models/JobRecord.js';
import { ConsoleError } from '../../../modules/memory/migrations/console/models/ConsoleError.js';
import { JobResponseSchema } from '../../../modules/memory/migrations/console/models/api-schemas.js';
import { getDescriptor } from '../../../modules/memory/migrations/console/registry/MigrationRegistry.js';
import type { ConsoleUser } from './migrations-auth.js';
import { auditActorOf } from './migrations-auth.js';
import { jsonResponse, notFoundResponse, validatedBody } from './migrations-errors.js';
import type { MigrationConsoleServices } from './migrations-services.js';

/** States in which the job lifecycle is over (TDD 9). */
export const TERMINAL_JOB_STATES: readonly string[] = ['succeeded', 'failed', 'cancelled', 'interrupted'];

/** SSE heartbeat interval (FSD section 10). */
const SSE_HEARTBEAT_MS = 15_000;

/** JobRecord -> the wire shape of JobResponseSchema (logTail string -> lines). */
export function jobResponse(job: JobRecord): Record<string, unknown> {
  return {
    id: job.jobId, migrationId: job.migrationId, state: job.state,
    progress: { done: job.progressDone, total: job.progressTotal },
    startedAt: job.startedAt, endedAt: job.endedAt,
    logTail: job.logTail ? job.logTail.split('\n') : [],
  };
}

/** `GET /jobs/:jobId` — one job, 404 when unknown. */
export async function getJobResponse(c: any, svc: MigrationConsoleServices): Promise<Response> {
  const job = await svc.jobs.get(c.req.param('jobId'));
  if (!job) return notFoundResponse('job');
  return jsonResponse(validatedBody(JobResponseSchema, jobResponse(job)));
}

/** `POST /jobs/:jobId/cancel` — audited first, then the cooperative abort. */
export async function cancelJob(
  c: any, svc: MigrationConsoleServices, user: ConsoleUser,
): Promise<Response> {
  await c.req.json().catch(() => ({})); // the body carries no fields (FSD: `{}`)
  const job = await svc.jobs.get(c.req.param('jobId'));
  if (!job) return notFoundResponse('job');
  assertCancellable(job);
  await svc.audit.record(auditActorOf(user), 'JOB_CANCEL', {
    migrationId: job.migrationId, jobId: job.jobId, impersonating: user.impersonating,
  });
  svc.runner.cancel(job.jobId); // may still race a completion; the runner refuses then (409)
  return jsonResponse({ state: 'cancelling' });
}

/** A finished or non-cancellable job cannot be cancelled (409 NOT_CANCELLABLE). */
function assertCancellable(job: JobRecord): void {
  if (TERMINAL_JOB_STATES.includes(job.state)) {
    throw new ConsoleError('NOT_CANCELLABLE', `the job already finished (${job.state})`);
  }
  if (job.migrationId === 'backup') {
    throw new ConsoleError('NOT_CANCELLABLE', 'a backup run cannot be cancelled');
  }
  if (!getDescriptor(job.migrationId).cancellable) {
    throw new ConsoleError('NOT_CANCELLABLE', `${job.migrationId} cannot be cancelled`);
  }
}

/** Headers of the SSE stream (TDD 11: no-store; FSD 10: 15 s heartbeat via `: ping`). */
const SSE_HEADERS = {
  'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store',
  Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
};

/**
 * `GET /jobs/:jobId/events` — SSE of the job record. The stream ends at a terminal state; a
 * client disconnect clears the timers. Unvalidated payloads are never sent.
 */
export async function jobEvents(c: any, svc: MigrationConsoleServices): Promise<Response> {
  const jobId = c.req.param('jobId');
  if (!(await svc.jobs.get(jobId))) return notFoundResponse('job');
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  const send = makeSender(svc, jobId, writer, encoder);
  const close = () => { writer.close().catch(() => undefined); };
  if (await send()) close();
  else startPolling(c, svc, send, close, writer, encoder);
  return new Response(readable, { headers: SSE_HEADERS });
}

/**
 * Build the "read the row, send when changed" sender. @returns true at a terminal state (or a
 * vanished row) so the caller can close the stream.
 *
 * The write is FIRE-AND-FORGET on purpose: a TransformStream write only resolves once the
 * readable side is consumed, so awaiting it before the Response is returned deadlocks (the same
 * reason the existing /api/admin/sse endpoint does not await). Backpressure comes from the
 * stream queue; a gone client rejects the write and the poller stops.
 */
function makeSender(
  svc: MigrationConsoleServices, jobId: string,
  writer: WritableStreamDefaultWriter<Uint8Array>, encoder: TextEncoder,
): () => Promise<boolean> {
  let lastPayload = '';
  return async (): Promise<boolean> => {
    const job = await svc.jobs.get(jobId);
    if (!job) return true;
    const payload = JSON.stringify(validatedBody(JobResponseSchema, jobResponse(job)));
    if (payload !== lastPayload) {
      lastPayload = payload;
      writer.write(encoder.encode(`event: job\ndata: ${payload}\n\n`)).catch(() => undefined);
    }
    return TERMINAL_JOB_STATES.includes(job.state);
  };
}

/** Poll the row until a terminal state; heartbeat every 15 s; clean up on disconnect. */
function startPolling(
  c: any, svc: MigrationConsoleServices, sendCurrent: () => Promise<boolean>, close: () => void,
  writer: WritableStreamDefaultWriter<Uint8Array>, encoder: TextEncoder,
): void {
  const stop = () => { clearInterval(poll); clearInterval(beat); };
  const poll = setInterval(async () => {
    try {
      if (await sendCurrent()) { stop(); close(); }
    } catch { stop(); close(); }
  }, svc.ssePollMs);
  const beat = setInterval(() => {
    writer.write(encoder.encode(': ping\n\n')).catch(() => { stop(); close(); });
  }, SSE_HEARTBEAT_MS);
  c.req.raw.signal.addEventListener('abort', () => { stop(); close(); });
}