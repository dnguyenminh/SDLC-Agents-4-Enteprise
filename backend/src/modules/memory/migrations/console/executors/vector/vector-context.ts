/**
 * SA4E-479 — glue between the console `ExecContext` and the vector bodies: the measured
 * connection + pre-flight, and the existing vector advisory lock (TDD D5) around writes,
 * so a CLI run and a console run exclude each other.
 */
import type { ExecContext, JobSink } from '../../models/ExecutorContract.js';
import { requireConnection } from '../support/effects.js';
import type { VectorLogger } from './model-space.js';
import { RefusalError } from './vector-errors.js';
import { preflight, releaseAdvisoryLock, takeAdvisoryLock, type VectorConn } from './vector-preflight.js';

/** Measure the job connection and run the vector pre-flight; returns conn + engine block. */
export async function vectorPreflight(ctx: ExecContext, requireWrite: boolean) {
  const client = requireConnection(ctx);
  const row = (await client.query('SELECT current_database() AS db, version() AS version')).rows[0];
  const conn: VectorConn = { client, measuredDatabase: row.db, pgVersion: row.version, source: 'console' };
  const engine = await preflight(conn, ctx.env, { requireWrite });
  return { conn, engine };
}

/** Run `fn` under the vector advisory lock; the lock is released in finally. @throws RefusalError KB_VECTOR_MIGRATION_ALREADY_RUNNING */
export async function withVectorLock<T>(ctx: ExecContext, fn: () => Promise<T>): Promise<T> {
  const client = requireConnection(ctx);
  if (!(await takeAdvisoryLock(client))) {
    throw new RefusalError('KB_VECTOR_MIGRATION_ALREADY_RUNNING', 'another kb-vector run holds the advisory lock');
  }
  try {
    return await fn();
  } finally {
    await releaseAdvisoryLock(client);
  }
}

/** A pino-like logger that writes into the job log. */
export function sinkLogger(sink: JobSink): VectorLogger {
  const line = (level: string) => (obj: unknown, msg?: string) => sink.log(`[${level}] ${msg ?? ''} ${JSON.stringify(obj)}`.trim());
  return { warn: line('warn'), error: line('error'), info: line('info') };
}
