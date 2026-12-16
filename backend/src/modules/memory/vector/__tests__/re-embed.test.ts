/**
 * The re-embed pass — SA4E-467 unit tests (TDD §13.6 / §4.6.5).
 *
 * The abort rules are the critical part: a hash fallback must never reach the
 * ONNX column, and a model mismatch must abort the whole pass.
 */
import { describe, it, expect, vi } from 'vitest';
import pino from 'pino';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';

const markDeadLettered = vi.hoisted(() => vi.fn(async () => undefined));
const decideDeadLetter = vi.hoisted(() => vi.fn((error: string | null | undefined) => ({
  errorClass: 'unknown', action: 'retry_with_backoff' as const, terminal: false, reason: 'r',
})));

vi.mock('../../task-queue/dead-letter.js', () => ({ markDeadLettered, decideDeadLetter }));

const { ReembedPass } = await import('../re-embed.js');
const { checkReembedPreconditions, REEMBED_ERRORS } = await import('../re-embed-guards.js');

const logger = pino({ level: 'silent' });
const MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

/** The preconditions of a healthy pass. */
function preconditions(overrides: Record<string, unknown> = {}) {
  return {
    backendKind: 'onnx' as const,
    activeModel: MODEL,
    targetModel: MODEL,
    database: 'sa4e_db_uat',
    allowProd: false,
    allowWrite: true,
    backupVerified: true,
    ...overrides,
  };
}

/** A fake adapter with the stale rows and the write statements. */
function fakeAdapter(stale: Array<{ entryId: number; summary: string; content: string }>) {
  const statements: string[] = [];
  const adapter = {
    getEngine: () => 'postgresql',
    runAsync: vi.fn(async (sql: string) => {
      statements.push(sql);
      return { changes: 1, lastInsertRowid: 1 };
    }),
    getAsync: vi.fn(async (sql: string) => {
      if (sql.includes('COUNT(*)')) return { cnt: stale.length };
      return undefined;
    }),
    allAsync: vi.fn(async (sql: string) => {
      statements.push(sql);
      if (sql.includes('needs_reindex = true')) return stale;
      return [];
    }),
    execAsync: vi.fn(async () => undefined),
    transactionAsync: vi.fn(async (fn: () => Promise<unknown>) => fn()),
  } as unknown as DatabaseAdapter;
  return { adapter, statements };
}

describe('SA4E-467 the re-embed abort rules', () => {
  it('accepts a healthy pass', () => {
    expect(checkReembedPreconditions(preconditions()).ok).toBe(true);
  });

  it('aborts when the active backend is NOT onnx (RE-A-1)', () => {
    const guard = checkReembedPreconditions(preconditions({ backendKind: 'hash' }));
    expect(guard.ok).toBe(false);
    expect(guard.code).toBe(REEMBED_ERRORS.BACKEND_NOT_ONNX);
  });

  it('aborts on a model mismatch (RE-A-2)', () => {
    const guard = checkReembedPreconditions(preconditions({ activeModel: 'other-model' }));
    expect(guard.ok).toBe(false);
    expect(guard.code).toBe(REEMBED_ERRORS.MODEL_MISMATCH);
  });

  it('aborts on an unexpected database (RE-A-3)', () => {
    const guard = checkReembedPreconditions(preconditions({ database: 'sa4e_db_other' }));
    expect(guard.ok).toBe(false);
    expect(guard.code).toBe(REEMBED_ERRORS.WRONG_DATABASE);
  });

  it('aborts on prod without the explicit opt-in', () => {
    const guard = checkReembedPreconditions(preconditions({ database: 'sa4e_db' }));
    expect(guard.ok).toBe(false);
    expect(guard.code).toBe(REEMBED_ERRORS.WRONG_DATABASE);
  });

  it('accepts prod with the explicit opt-in', () => {
    const guard = checkReembedPreconditions(
      preconditions({ database: 'sa4e_db', allowProd: true }));
    expect(guard.ok).toBe(true);
  });

  it('aborts without the write guard (RE-A-4)', () => {
    const guard = checkReembedPreconditions(preconditions({ allowWrite: false }));
    expect(guard.code).toBe(REEMBED_ERRORS.WRITE_NOT_ALLOWED);
  });

  it('aborts without the backup guard (RE-A-4)', () => {
    const guard = checkReembedPreconditions(preconditions({ backupVerified: false }));
    expect(guard.code).toBe(REEMBED_ERRORS.BACKUP_NOT_VERIFIED);
  });
});

describe('SA4E-467 the re-embed pass', () => {
  it('re-embeds the stale rows with the ONNX provenance', async () => {
    const { adapter, statements } = fakeAdapter([
      { entryId: 1, summary: 's', content: 'c' },
      { entryId: 2, summary: 's2', content: 'c2' },
    ]);
    const embedder = vi.fn(async () => new Array(384).fill(0.1));
    const pass = new ReembedPass({ db: adapter, logger, embedder, activeModel: MODEL });
    const report = await pass.run(10);
    expect(report.staleFound).toBe(2);
    expect(report.reembedded).toBe(2);
    expect(report.failed).toBe(0);
    expect(report.deadLettered).toBe(0);
    const upsert = statements.find((s) => s.includes('ON CONFLICT'));
    expect(upsert).toBeDefined();
  });

  it('is resumable (a re-run over an empty stale set re-embeds nothing)', async () => {
    const { adapter } = fakeAdapter([]);
    const embedder = vi.fn(async () => new Array(384).fill(0.1));
    const pass = new ReembedPass({ db: adapter, logger, embedder, activeModel: MODEL });
    const report = await pass.run(10);
    expect(report.staleFound).toBe(0);
    expect(report.reembedded).toBe(0);
    expect(embedder).not.toHaveBeenCalled();
  });

  it('continues after a failing entry (RE-A-5)', async () => {
    const { adapter } = fakeAdapter([
      { entryId: 1, summary: 's', content: 'c' },
      { entryId: 2, summary: 's2', content: 'c2' },
    ]);
    const embedder = vi.fn(async (text: string) => {
      if (text.startsWith('s ')) throw new Error('model load failed');
      return new Array(384).fill(0.1);
    });
    const pass = new ReembedPass({ db: adapter, logger, embedder, activeModel: MODEL });
    const report = await pass.run(10);
    expect(report.reembedded).toBe(1);
    expect(report.failed).toBe(1);
    expect(report.errors).toHaveLength(1);
  });

  it('dead-letters a terminal failure through the shared helper (SA4E-468)', async () => {
    decideDeadLetter.mockImplementation(() => ({
      errorClass: 'invalid_payload', action: 'dead_letter' as const, terminal: true, reason: 'bad',
    }));
    const { adapter } = fakeAdapter([{ entryId: 9, summary: 's', content: 'c' }]);
    const embedder = vi.fn(async () => { throw new Error('invalid_payload: broken'); });
    const pass = new ReembedPass({ db: adapter, logger, embedder, activeModel: MODEL });
    const report = await pass.run(10);
    expect(report.deadLettered).toBe(1);
    expect(markDeadLettered).toHaveBeenCalledTimes(1);
  });
});
