/**
 * SA4E-467 A.2 — the REAL drain path (`drain-tasks.mjs`) end to end on a real
 * PostgreSQL schema (the UAT server, a throw-away schema — NEVER prod):
 * PENDING -> 0, the dead-letter rows carry the reason + the retry count.
 *
 * With `KB_VECTOR_WRITE_EVIDENCE=1` the run is written to
 * `documents/SA4E-467/evidence/kb-vector-drain-apply-test-run.report.json`
 * (the before/after artefact the AC verification asked for). The artefact is
 * labelled as a TEST RUN: it is not a production drain.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pino from 'pino';
import { createPgFixture, type PgFixture } from './pg-fixture.js';
import { createPendingTasks } from './pg-fixture-tasks.js';
import { onnxBytes } from './vector-fixtures.js';
import { NO_PG_REASON, requireDependency } from './skip-guard.js';
import {
  claim, makeRunner, processBatch, selectCandidates,
} from '../../../../../scripts/kb-vector-store/lib/drain/drain-tasks.mjs';

const MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
const logger = pino({ level: 'silent' });
let fixture: PgFixture | null = null;

/** A deterministic 384-dim ONNX-space vector. */
function vectorOf(seed: number): number[] {
  const b = onnxBytes(seed);
  return Array.from(new Float32Array(b.buffer, b.byteOffset, 384));
}

/** The status histogram of the VECTOR_EMBEDDING tasks of the fixture schema. */
async function histogram(pg: PgFixture): Promise<Record<string, number>> {
  const res = await pg.client.query(
    `SELECT status, COUNT(*)::int AS n FROM "${pg.schema}".pending_tasks
      WHERE task_type = 'VECTOR_EMBEDDING' GROUP BY status ORDER BY status`);
  return Object.fromEntries(res.rows.map((r) => [r.status as string, r.n as number]));
}

describe('SA4E-467 A.2 — drain apply on a real PostgreSQL schema', () => {
  beforeAll(async () => {
    fixture = await createPgFixture();
    if (!fixture) return;
    await createPendingTasks(fixture.client, fixture.schema, true);
    for (let id = 1; id <= 6; id++) {
      await fixture.client.query(
        `INSERT INTO knowledge_entries (id, summary, content, type) VALUES ($1, $2, $3, 'CONTEXT')`,
        [id, `summary ${id}`, id === 5 ? 'boom text' : `content ${id}`]);
    }
  }, 120_000);

  afterAll(async () => { await fixture?.cleanup(); });

  it('A2-01: PENDING drains to 0; failures are dead-lettered with reason + retry count', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    const task = (entry: number, payload: string) => pg.client.query(
      `INSERT INTO "${pg.schema}".pending_tasks (task_type, entry_id, status, payload, content_hash)
       VALUES ('VECTOR_EMBEDDING', $1, 'PENDING', $2, '')`, [entry, payload]);
    for (const id of [1, 2, 3, 6]) await task(id, JSON.stringify({ text: `summary ${id} content ${id}` }));
    await task(4, '{not json');                       // invalid_json  -> dead-letter
    await task(7, JSON.stringify({ text: 'x' }));      // no such entry -> dead-letter
    await task(5, JSON.stringify({ text: 'boom' }));   // embedder fails -> FAILED + retry_count 1
    const before = await histogram(pg);

    const conn = { client: pg.client };
    const runner = makeRunner(pg.client);
    const embedder = async (text: string) => {
      if (text.includes('boom')) throw new Error('boom');
      return vectorOf(text.length);
    };
    const report = { claimed: 0, completed: 0, failed: 0, deadLettered: 0, errors: [] as unknown[] };
    const claimedIds = new Set<number>();
    for (;;) {
      const candidates = (await selectCandidates(conn, 50)).filter((c: { id: number }) => !claimedIds.has(c.id));
      if (candidates.length === 0) break;
      const claimed = await claim(conn, candidates, claimedIds);
      report.claimed += claimed.length;
      await processBatch(conn, runner, embedder, claimed, report, { concurrency: 2, logger, model: MODEL });
    }
    const after = await histogram(pg);
    expect(before.PENDING).toBe(7);
    expect(after.PENDING ?? 0).toBe(0);
    expect(after.COMPLETED).toBe(4);
    expect(report.deadLettered).toBe(2);
    const dead = await pg.client.query(
      `SELECT entry_id, status, error_class, error, retry_count, dead_lettered_at IS NOT NULL AS dead
         FROM "${pg.schema}".pending_tasks WHERE status <> 'COMPLETED' ORDER BY entry_id`);
    const deadLettered = dead.rows.filter((r) => r.dead);
    expect(deadLettered).toHaveLength(2);
    for (const row of deadLettered) {
      expect(row.error_class).toBeTruthy();
      expect(row.error).toBeTruthy();
    }
    const transient = dead.rows.find((r) => r.entry_id === 5);
    expect(transient?.status).toBe('FAILED');
    expect(Number(transient?.retry_count)).toBe(1);
    if (process.env.KB_VECTOR_WRITE_EVIDENCE === '1') writeEvidence(pg, before, after, dead.rows, report);
  }, 120_000);
});

/** Write the before/after artefact (a TEST RUN — never a production drain). */
function writeEvidence(
  pg: PgFixture, before: unknown, after: unknown, rows: unknown[], report: unknown,
): void {
  const dir = resolve(process.cwd(), '..', 'documents', 'SA4E-467', 'evidence');
  mkdirSync(dir, { recursive: true });
  const body = {
    kind: 'TEST_RUN_NOT_PRODUCTION', story: 'SA4E-467', ac: 'A.2',
    generatedBy: 'vector/__tests__/kb-vector-drain-apply.it.test.ts',
    target: { server: 'UAT PostgreSQL', database: pg.database, isolatedSchema: pg.schema, pgVersion: pg.pgVersion.split(' ').slice(0, 2).join(' '), pgvector: pg.pgvectorVersion },
    statusBefore: before, statusAfter: after, nonCompletedRows: rows, report,
    note: 'Production drain is a user action (see documents/SA4E-467 runbook); this artefact proves the drain code path only.',
  };
  writeFileSync(resolve(dir, 'kb-vector-drain-apply-test-run.report.json'), `${JSON.stringify(body, null, 2)}\n`);
}
