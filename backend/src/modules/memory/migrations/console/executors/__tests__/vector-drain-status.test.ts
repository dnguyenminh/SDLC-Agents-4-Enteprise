/**
 * Regression test — VectorDrainExecutor must return `not-applied` instead of
 * throwing (which turns into 503 LEDGER_UNREADABLE on GET /api/admin/migrations)
 * when prerequisite columns (`pending_tasks.content_hash`, `next_attempt_at`,
 * `knowledge_vectors.needs_reindex`) are absent on a fresh/pre-migration PG DB.
 */
import { describe, it, expect, vi } from 'vitest';
import type { ExecContext } from '../../models/ExecutorContract.js';
import { VectorDrainExecutor } from '../vector/VectorDrainExecutor.js';

function makeCtx(columnCount: number, allCount = 0, staleRows = 0): {
  ctx: ExecContext;
  query: ReturnType<typeof vi.fn>;
} {
  const query = vi.fn(async (sql: string) => {
    if (sql.includes('information_schema.columns')) return { rows: [{ c: columnCount }], rowCount: 1 };
    if (sql.includes('pending_tasks')) return { rows: [{ all_count: allCount, stale_count: 0 }], rowCount: 1 };
    if (sql.includes('needs_reindex')) return { rows: [{ c: staleRows }], rowCount: 1 };
    throw new Error(`Unexpected SQL: ${sql}`);
  });
  const ctx = {
    connection: { query },
    target: { engine: 'postgresql' },
    env: {},
    signal: new AbortController().signal,
  } as unknown as ExecContext;
  return { ctx, query };
}

describe('VectorDrainExecutor pre-migration schema guard', () => {
  const executor = new VectorDrainExecutor();

  it('returns not-applied without querying missing columns when prereq schema is absent', async () => {
    const { ctx, query } = makeCtx(1);
    expect(await executor.status(ctx)).toBe('not-applied');
    expect(await executor.verify(ctx)).toMatchObject({ ok: false, status: 'not-applied' });
    expect(query).toHaveBeenCalledTimes(2);
    for (const [sql] of query.mock.calls) {
      expect(String(sql)).toContain('information_schema.columns');
    }
  });

  it('returns applied when schema is ready and no candidates are pending', async () => {
    const { ctx } = makeCtx(3, 0, 0);
    expect(await executor.status(ctx)).toBe('applied');
    expect(await executor.verify(ctx)).toMatchObject({ ok: true, status: 'applied' });
  });

  it('returns not-applied when schema is ready and candidates are pending', async () => {
    const { ctx } = makeCtx(3, 12, 4);
    expect(await executor.status(ctx)).toBe('not-applied');
    expect(await executor.verify(ctx)).toMatchObject({ ok: false, status: 'not-applied' });
  });
});
