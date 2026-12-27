/**
 * SA4E-460 AC1.1 — `page` comes from the converter's page markers, never fabricated:
 * pure reader tests + the governed ingest writing `knowledge_chunk.page` on a real SQLite.
 */
import { describe, it, expect } from 'vitest';
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { SqliteDbAdapter } from '../../task-queue/SqliteDbAdapter.js';
import { MEMORY_SCHEMA } from '../../schema/index.js';
import { SQLITE_CHUNK_SCHEMA_STATEMENTS } from '../../migrations/010-add-knowledge-chunk-ddl.js';
import { applyChunkMigration020 } from '../../migrations/020-add-knowledge-chunk-project-id.js';
import { GovernedChunkIngest } from '../GovernedChunkIngest.js';
import { AstBodyChunkSource, NoTreeProvider } from '../AstBodyChunkSource.js';
import { ActorResolver } from '../../security/ActorResolver.js';
import { pagesAt } from '../page-markers.js';

describe('pagesAt — the page reader', () => {
  it('no marker ⇒ every page is null (plain markdown has no page)', () => {
    expect(pagesAt('# Title\nbody text', [0, 8])).toEqual([null, null]);
  });
  it('form feeds count pages from 1', () => {
    const text = 'one\ftwo\fthree';
    expect(pagesAt(text, [0, text.indexOf('two'), text.indexOf('three')])).toEqual([1, 2, 3]);
  });
  it('a page-break placeholder and an explicit page comment are honoured', () => {
    const text = 'a <!-- page_break --> b <!-- page: 7 --> c <!-- page break --> d';
    const at = (s: string) => text.indexOf(s);
    expect(pagesAt(text, [at('a'), at('b'), at('c'), at('d')])).toEqual([1, 2, 7, 8]);
  });
});

const ATTRIBUTION_DDL = [
  `ALTER TABLE memory_audit ADD COLUMN project_id TEXT NOT NULL DEFAULT 'legacy'`,
  `ALTER TABLE memory_audit ADD COLUMN actor TEXT NOT NULL DEFAULT 'system'`,
  `ALTER TABLE memory_audit ADD COLUMN actor_source TEXT NOT NULL DEFAULT 'sentinel'`,
];
const embedder = {
  backendKind: () => 'onnx',
  embed: async (texts: string[]) => texts.map(() => ({ vector: new Array(384).fill(0.1), modelId: 'model-a' })),
};

/** A real chunk DB + an ingest over it. */
async function setup(): Promise<{ db: SqliteAdapter; ingest: GovernedChunkIngest }> {
  const db = new SqliteAdapter(':memory:');
  await db.connect();
  await db.exec(MEMORY_SCHEMA);
  for (const ddl of ATTRIBUTION_DDL) await db.exec(ddl);
  for (const statement of SQLITE_CHUNK_SCHEMA_STATEMENTS) await db.exec(statement);
  await applyChunkMigration020(db, { appliedBy: 'test', backupRef: 'test-backup' });
  await db.runAsync(`INSERT INTO knowledge_entries (id, content, summary, type) VALUES (1, 'b', 's', 'DOCUMENT')`);
  const adapter = new SqliteDbAdapter(db as never) as unknown as DatabaseAdapter;
  return { db, ingest: new GovernedChunkIngest(adapter, { embedder, source: new AstBodyChunkSource(new NoTreeProvider()) }) };
}
const input = (text: string, page?: number) => ({
  entryId: 1, text, sourceFilePath: 'docs/manual.pdf', sourceKind: 'project_file' as const,
  insideAllowedRoot: true, projectId: 'p1', scope: 'PROJECT', type: 'DOCUMENT', tier: 'T1',
  actor: new ActorResolver().resolve('alice'), page,
});
/** Words enough for several chunks (the chunker splits ~4000 chars). */
const pageText = (tag: string) => Array.from({ length: 900 }, (_, i) => `${tag}${i}`).join(' ');

describe('GovernedChunkIngest — knowledge_chunk.page (AC1.1)', () => {
  it('a converted PDF with form feeds stores the page of every chunk', async () => {
    const { db, ingest } = await setup();
    const result = await ingest.ingest(input(`${pageText('alpha')}\f${pageText('beta')}`));
    expect(result.chunksCreated).toBeGreaterThan(1);
    const rows = await db.allAsync<{ page: number | null; body: string }>('SELECT page, body FROM knowledge_chunk ORDER BY chunk_index');
    expect(rows.every((row) => row.page === 1 || row.page === 2)).toBe(true);
    expect(rows[0].page).toBe(1);
    expect(rows[rows.length - 1].page).toBe(2);
    expect(rows.find((row) => row.body.startsWith('beta'))?.page).toBe(2);
  });
  it('a text without page markers stores page NULL', async () => {
    const { db, ingest } = await setup();
    await ingest.ingest(input('# Guide\nA short markdown guide.'));
    const rows = await db.allAsync<{ page: number | null }>('SELECT page FROM knowledge_chunk');
    expect(rows.map((row) => row.page)).toEqual([null]);
  });
  it('an explicit caller page wins over the markers', async () => {
    const { db, ingest } = await setup();
    await ingest.ingest(input('one\ftwo', 5));
    const rows = await db.allAsync<{ page: number | null }>('SELECT page FROM knowledge_chunk');
    expect(rows.map((row) => row.page)).toEqual([5]);
  });
});
