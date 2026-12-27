/**
 * The no-orphan LIFECYCLE of the drain — SA4E-467 unit tests (TDD §11.5.1a).
 *
 * ST-5 — EVERY exit of the task processing ends in a terminal state: a task
 * must NEVER stay `PROCESSING` (the orphan that no worker would ever pick up
 * again). The terminal states are:
 *
 *   - `COMPLETED` (the happy path + the stale path);
 *   - `FAILED` + `dead_lettered_at` (a terminal verdict of SA4E-468);
 *   - `FAILED` + `retry_count + 1` (a transient failure);
 *   - `PENDING` + `started_at = NULL` + `next_attempt_at` (even the terminal
 *     write failed ⇒ the task is restored with the backoff of SA4E-468).
 *
 * The evidence is the RECORDED statement list (the fake database) — the test
 * never touches a real database.
 */
import { describe, it, expect } from 'vitest';
import { contentHash } from '../provenance.js';
import { processBatch } from '../../../../../scripts/kb-vector-store/lib/drain/drain-tasks.mjs';
import {
  MODEL,
  candidate,
  fakeDb,
  logger,
  report,
  taskWrites,
} from './drain-test-helpers.js';

describe('SA4E-467 ST-5 — every exit ends the task in a terminal state', () => {
  it('the happy path ⇒ COMPLETED and the content_hash is the hash of the EMBEDDED text', async () => {
    const { runner, conn, recorded } = fakeDb();
    const rep = report();
    await processBatch(conn, runner, async () => new Array(384).fill(0.1), [candidate()], rep,
      { concurrency: 1, logger, model: MODEL });
    expect(rep.completed).toBe(1);
    expect(rep.failed).toBe(0);
    const insert = recorded.find((r) => r.sql.includes('INSERT INTO knowledge_vectors'));
    expect(insert).toBeDefined();
    // params: entry_id, vector, model, dimensions, content_hash, ...
    expect(insert!.params[4]).toBe(contentHash('summary content'));
    const complete = taskWrites(recorded).find((r) => r.sql.includes("'COMPLETED'"));
    expect(complete).toBeDefined();
  });

  it('the STALE path ⇒ COMPLETED + payloadStale = 1 + the detail row (never `skipped`)', async () => {
    const { runner, conn, recorded } = fakeDb();
    const rep = report();
    const embedded: string[] = [];
    await processBatch(conn, runner, async (text: string) => {
      embedded.push(text);
      return new Array(384).fill(0.1);
    }, [candidate({ payload: JSON.stringify({ text: 'the OLD text' }) })], rep,
      { concurrency: 1, logger, model: MODEL });
    expect(rep.completed).toBe(1);
    expect(rep.payloadStale).toBe(1);
    expect(rep.payloadStaleRows).toHaveLength(1);
    expect(rep.skipped).toBe(0);
    // the CURRENT text was embedded (NOT the payload)
    expect(embedded).toEqual(['summary content']);
    const insert = recorded.find((r) => r.sql.includes('INSERT INTO knowledge_vectors'));
    expect(insert!.params[4]).toBe(contentHash('summary content'));
  });

  it('a vanished entry ⇒ the dead-letter write with the 468 class (never PROCESSING)', async () => {
    const { runner, conn, recorded } = fakeDb();
    const rep = report();
    await processBatch(conn, runner, async () => new Array(384).fill(0.1),
      [candidate({ entry_exists: false })], rep, { concurrency: 1, logger, model: MODEL });
    expect(rep.deadLettered).toBe(1);
    expect(rep.completed).toBe(0);
    const dead = recorded.find((r) => r.sql.includes('dead_lettered_at'));
    expect(dead).toBeDefined();
    expect(dead!.params).toContain('entry_not_found');
    expect(dead!.params).toContain('FAILED');
    expect(dead!.sql).toContain('dead_lettered_at');
    expect(dead!.sql).not.toContain("status = 'PROCESSING'");
  });

  it('an empty current text ⇒ the dead-letter write with `invalid_payload`', async () => {
    const { runner, conn, recorded } = fakeDb();
    const rep = report();
    await processBatch(conn, runner, async () => new Array(384).fill(0.1),
      [candidate({ entry_summary: null, entry_content: null })], rep,
      { concurrency: 1, logger, model: MODEL });
    expect(rep.deadLettered).toBe(1);
    const dead = recorded.find((r) => r.sql.includes('dead_lettered_at'));
    expect(dead!.params).toContain('invalid_payload');
  });

  it('a transient embedder failure ⇒ FAILED + retry_count + 1 (NO completed_at)', async () => {
    const { runner, conn, recorded } = fakeDb();
    const rep = report();
    await processBatch(conn, runner, async () => { throw new Error('fetch failed'); },
      [candidate()], rep, { concurrency: 1, logger, model: MODEL });
    expect(rep.failed).toBe(1);
    expect(rep.deadLettered).toBe(0);
    const failed = taskWrites(recorded).find((r) => r.sql.includes("'FAILED'"));
    expect(failed).toBeDefined();
    expect(failed!.sql).not.toContain('completed_at');
    expect(failed!.sql).toContain('retry_count = retry_count + 1');
  });

  it('a terminal write that FAILS ⇒ the task is restored to PENDING (never PROCESSING)', async () => {
    const { runner, conn, recorded } = fakeDb({ failOn: "status = 'FAILED'" });
    const rep = report();
    await processBatch(conn, runner, async () => { throw new Error('fetch failed'); },
      [candidate()], rep, { concurrency: 1, logger, model: MODEL });
    const restored = taskWrites(recorded).find((r) => r.sql.includes("'PENDING'"));
    expect(restored).toBeDefined();
    expect(restored!.sql).toContain('started_at = NULL');
    expect(restored!.sql).toContain('next_attempt_at');
  });

  it('the model-space guard refuses the whole batch BEFORE the embedding (zero write)', async () => {
    const { runner, conn, recorded } = fakeDb({ corpusModels: ['other/model-v1'] });
    const rep = report();
    let embedded = 0;
    await processBatch(conn, runner, async () => { embedded += 1; return new Array(384).fill(0.1); },
      [candidate()], rep, { concurrency: 1, logger, model: MODEL });
    expect(embedded).toBe(0);
    expect(rep.completed).toBe(0);
    expect(JSON.stringify(rep.errors)).toContain('KB_VECTOR_MODEL_MISMATCH');
    expect(recorded.some((r) => r.sql.includes('INSERT INTO knowledge_vectors'))).toBe(false);
  });
});
