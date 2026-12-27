/**
 * The shared helpers of the drain unit tests — SA4E-467.
 *
 * The helpers are NOT a test file (the vitest `include` pattern only collects
 * `*.test.ts`) ⇒ they carry no suite of their own. They live in one module so
 * the pure-guard suite and the lifecycle suite share ONE fake database (the
 * recorded statements ARE the evidence of the zero-write property).
 */
import { vi } from 'vitest';
import pino from 'pino';

/** The ONNX model of the corpus (the model id of the live backend). */
export const MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

/** A silent logger (the WARN of the guard is asserted through the report). */
export const logger = pino({ level: 'silent' });

/** A recorded statement. */
export interface Recorded {
  sql: string;
  params: unknown[];
}

/** The fake database of the drain (the runner + the raw client). */
export interface FakeDb {
  runner: {
    getEngine: () => string;
    runAsync: (sql: string, params?: unknown[]) => Promise<{ changes: number }>;
    allAsync: (sql: string) => Promise<unknown[]>;
  };
  conn: {
    client: {
      query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number }>;
    };
  };
  recorded: Recorded[];
}

/**
 * A fake runner + connection.
 *
 * `corpusModels` — the models of the searchable corpus (the guard).
 * `failOn` — a substring; a statement that contains it throws.
 */
export function fakeDb(options: { corpusModels?: string[]; failOn?: string } = {}): FakeDb {
  const recorded: Recorded[] = [];
  const corpusModels = options.corpusModels ?? [MODEL];
  const runner = {
    getEngine: () => 'postgresql',
    runAsync: vi.fn(async (sql: string, params: unknown[] = []) => {
      recorded.push({ sql, params });
      if (options.failOn && sql.includes(options.failOn)) throw new Error('write refused');
      return { changes: 1 };
    }),
    allAsync: vi.fn(async (sql: string) => {
      if (sql.includes('DISTINCT model')) return corpusModels.map((model) => ({ model }));
      if (sql.includes("'pending_tasks'")) {
        return [
          { name: 'error_class' }, { name: 'dead_lettered_at' }, { name: 'next_attempt_at' },
        ];
      }
      return [];
    }),
  };
  const conn = {
    client: {
      query: vi.fn(async (sql: string, params: unknown[] = []) => {
        recorded.push({ sql, params });
        if (options.failOn && sql.includes(options.failOn)) throw new Error('write refused');
        if (sql.includes('SELECT backend_kind')) {
          return { rows: [{ backend_kind: 'onnx', needs_reindex: false }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      }),
    },
  };
  return { runner, conn, recorded } as unknown as FakeDb;
}

/** The report shape of §11.2 D-7 + §11.5. */
export function report() {
  return {
    completed: 0,
    failed: 0,
    deadLettered: 0,
    skipped: 0,
    errors: [] as unknown[],
    payloadStale: 0,
    payloadStaleRows: [] as unknown[],
  };
}

/** A candidate with the JOIN data of `selectCandidates`. */
export function candidate(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    entry_id: 42,
    payload: JSON.stringify({ text: 'summary content' }),
    retry_count: 0,
    max_retries: 3,
    entry_exists: true,
    entry_summary: 'summary',
    entry_content: 'content',
    ...overrides,
  };
}

/** The statements that write the task row. */
export function taskWrites(recorded: Recorded[]): Recorded[] {
  return recorded.filter((r) => r.sql.includes('UPDATE pending_tasks'));
}
