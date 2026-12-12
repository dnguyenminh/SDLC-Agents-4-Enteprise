/**
 * SA4E-427 — Acceptance criteria 01–08: indexing, snapshots, rename/delete,
 * merge commits, ownership invariants and retrieval isolation (16K Doc §19).
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { SnapshotIndexPipeline } from '../../pipeline/index-pipeline.js';
import { SnapshotRetrievalService } from '../../retrieval/snapshot-retrieval.js';
import { AgentPersistenceService } from '../../agent/agent-persistence.js';
import { resolvePinnedContext } from '../../api/pinned-snapshot-guard.js';
import { CoreAgentTools } from '../../agent-tools/core-tools.js';
import { vec, makeAcceptanceDb, P } from './ac-fixtures.js';

describe('SA4E-427 acceptance criteria 01–08', () => {
  let adapter: SqliteAdapter;
  let retrieval: SnapshotRetrievalService;

  beforeEach(async () => {
    adapter = await makeAcceptanceDb();
    retrieval = new SnapshotRetrievalService(adapter as any);
  });
  afterEach(async () => {
    if (adapter.isConnected()) await adapter.disconnect();
  });

  function counts(snapshotId: string) {
    return {
      symbols: adapter.get<{ n: number }>(`SELECT COUNT(*) AS n FROM code_symbol WHERE snapshot_id = ?`, [snapshotId])?.n,
      chunks: adapter.get<{ n: number }>(`SELECT COUNT(*) AS n FROM code_chunk WHERE snapshot_id = ?`, [snapshotId])?.n,
    };
  }

  it('AC-01 re-index same commit with a new adapter → old snapshot intact', async () => {
    const before = counts('S1');
    const handlers: any = {
      D_SYNTAX_INDEX: {
        kind: 'single',
        handler: async () => {
          adapter.exec(`INSERT INTO code_symbol (id, project_id, snapshot_id, sfr_id, name, kind, start_line, end_line)
            VALUES ('s-adapter2', '${P}', 'S6', 'f1', 'AuthService', 'class', 1, 21)`);
          adapter.exec(`INSERT INTO code_chunk (id, project_id, snapshot_id, symbol_id, sfr_id, chunk_index, start_line, end_line)
            VALUES ('ch6', '${P}', 'S6', 's-adapter2', 'f1', 0, 1, 21)`);
          return { status: 'OK' };
        },
      },
    };
    const result = await new SnapshotIndexPipeline(adapter as any, handlers, {
      projectId: P, repositoryId: 'r1', commitId: 'c1', snapshotId: 'S6',
    }, ['typescript']).run();
    expect(result.snapshotStatus).toBe('READY');
    expect(counts('S1')).toEqual(before); // old snapshot untouched
    expect(adapter.get<any>(`SELECT status FROM code_index_snapshot WHERE id = 'S1'`)?.status).toBe('READY');
    expect(counts('S6')).toEqual({ symbols: 1, chunks: 1 }); // new adapter output
    // Through the REAL tool: S1 and S6 share commit c1 + file f1. The skeleton of S1 must not
    // contain S6's symbol (TA-REVIEW-B D420-1), and vice versa.
    const tools = new CoreAgentTools(adapter as any, retrieval, () => Buffer.alloc(16), async () => '');
    const pin = (snap: string) => ({ repository_id: 'r1', commit_id: 'c1', index_snapshot_id: snap });
    const s1 = await tools.getFileSkeleton(pin('S1'), 'src/old/auth.ts');
    expect(s1.evidenceIds).toEqual(['s-auth1']);
    expect(s1.evidenceIds).not.toContain('s-adapter2');
    const s6 = await tools.getFileSkeleton(pin('S6'), 'src/old/auth.ts');
    expect(s6.evidenceIds).toEqual(['s-adapter2']);
  });

  it('AC-02 two embedding models on the same snapshot → no vector mixing', async () => {
    const local = await retrieval.vectorSearch('S1', 'local-minilm', '1.0', vec(1, 0, 0, 0), 10);
    expect(local.map((h) => h.chunkId)).toEqual(['ch1', 'ch1b']); // es1 only
    const other = await retrieval.vectorSearch('S1', 'other-model', '1.0', vec(0, 1, 0, 0), 10);
    expect(other.map((h) => h.chunkId)).toEqual(['ch-other']); // es1b only
  });

  it('AC-03 chat pinned to old commit keeps querying it after branch head moves', async () => {
    const sessionId = await new AgentPersistenceService(adapter as any).createSession(P, 'r1', 'c1', 'S1');
    const head = await retrieval.resolveActiveSnapshot('r1', 'refs/heads/main');
    expect(head).toMatchObject({ id: 'S2' }); // branch already moved
    const pin = await resolvePinnedContext(adapter as any, retrieval, { session_id: sessionId, index_snapshot_id: 'S1' });
    expect(pin).toMatchObject({ indexSnapshotId: 'S1', commitId: 'c1' });
    const hits = await retrieval.symbolByName(pin.indexSnapshotId, 'AuthService');
    expect(hits.map((h) => h.id)).toEqual(['s-auth1']);
  });

  /** Real CoreAgentTools over the multi-snapshot fixture (snapshot-pinned reads). */
  function tools() {
    return new CoreAgentTools(adapter as any, retrieval, () => Buffer.alloc(16), async () => '');
  }
  const PINS = {
    S1: { repository_id: 'r1', commit_id: 'c1', index_snapshot_id: 'S1' },
    S2: { repository_id: 'r1', commit_id: 'c2', index_snapshot_id: 'S2' },
    S3: { repository_id: 'r1', commit_id: 'c3', index_snapshot_id: 'S3' },
  };
  const OLD = 'src/old/auth.ts';
  const NEW = 'src/new/auth.ts';
  const skeletonIds = async (pin: keyof typeof PINS, file: string) => (await tools().getFileSkeleton(PINS[pin], file)).evidenceIds;
  it('AC-04 rename: the product resolves the OLD path at the old commit and the NEW path at the new commit', async () => {
    // Exercised through the real snapshot-pinned tool, not by re-reading fixture rows.
    // Scope: read-side path-at-commit behaviour. Rename DETECTION at index time (FR-SNAP-06) belongs
    // to the indexer and is not part of this epic's engine (see ACCEPTANCE-MATRIX §5).
    expect(await skeletonIds('S1', OLD)).toEqual(['s-auth1']);
    expect(await skeletonIds('S1', NEW)).toEqual([]);
    expect(await skeletonIds('S2', NEW)).toEqual(['s-auth2']);
    expect(await skeletonIds('S2', OLD)).toEqual([]);
    expect(await skeletonIds('S3', NEW)).toEqual(['s-auth3']); // merge result keeps the new path
    expect(await skeletonIds('S3', OLD)).toEqual([]);
  });

  it('AC-05 delete: queryable at the old commit, absent at the delete commit', async () => {
    expect((await retrieval.symbolByName('S1', 'AuthService')).map((h) => h.id)).toEqual(['s-auth1']);
    expect(await retrieval.symbolByName('S4', 'AuthService')).toEqual([]);
    const oldPaths = adapter.all<{ p: string }>(`SELECT relative_path AS p FROM source_file_revision WHERE commit_id = 'c1'`);
    const delPaths = adapter.all<{ p: string }>(`SELECT relative_path AS p FROM source_file_revision WHERE commit_id = 'cdel'`);
    expect(oldPaths.map((r) => r.p)).toContain('src/old/auth.ts');
    expect(delPaths.map((r) => r.p)).not.toContain('src/old/auth.ts');
    expect(delPaths.map((r) => r.p)).not.toContain('src/new/auth.ts');
  });

  it('AC-06 merge commit with two parents: its snapshot can be pinned and queried like any other', async () => {
    // Scope: read-side. Indexing a merge commit (parent selection) is the indexer's job (see matrix §5);
    // here we assert the merge commit's recorded parents and that the product serves it consistently.
    const parents = adapter.all<{ parent_commit_id: string }>(
      `SELECT parent_commit_id FROM git_commit_parent WHERE commit_id = 'c3' ORDER BY parent_order`,
    );
    expect(parents.map((p) => p.parent_commit_id)).toEqual(['c1', 'c2']);
    const sessionId = await new AgentPersistenceService(adapter as any).createSession(P, 'r1', 'c3', 'S3');
    const pin = await resolvePinnedContext(adapter as any, retrieval, { session_id: sessionId, index_snapshot_id: 'S3' });
    expect(pin).toMatchObject({ indexSnapshotId: 'S3', commitId: 'c3' });
    expect((await retrieval.symbolByName('S3', 'AuthService')).map((h) => h.id)).toEqual(['s-auth3']);
    expect((await retrieval.lexicalSearch('S3', 'authorization', 10)).map((h) => h.chunkId)).toEqual(['ch3']);
    const found = await tools().searchSymbols(PINS.S3, { query: 'authorization', limit: 5 });
    expect(found.data.map((e) => e.symbolId)).toEqual(['s-auth3']);
    // a pin that disagrees with the merge commit is refused
    await expect(tools().getFileSkeleton({ ...PINS.S3, commit_id: 'c1' }, NEW)).rejects.toThrow(/PIN_COMMIT_MISMATCH/);
  });

  it('AC-07 every artifact belongs to its required snapshot (DB-enforced)', async () => {
    const snapshotIds = new Set(adapter.all<{ id: string }>(`SELECT id FROM code_index_snapshot`).map((r) => r.id));
    const symbolSnaps = adapter.all<{ snapshot_id: string }>(`SELECT DISTINCT snapshot_id FROM code_symbol`).map((r) => r.snapshot_id);
    const chunkSnaps = adapter.all<{ snapshot_id: string }>(`SELECT DISTINCT snapshot_id FROM code_chunk`).map((r) => r.snapshot_id);
    const embSnaps = adapter.all<{ code_index_snapshot_id: string }>(
      `SELECT DISTINCT code_index_snapshot_id FROM embedding_set`).map((r) => r.code_index_snapshot_id);
    for (const id of [...symbolSnaps, ...chunkSnaps, ...embSnaps]) expect(snapshotIds.has(id)).toBe(true);
    expect(() => adapter.exec(`INSERT INTO code_symbol (id, project_id, snapshot_id, sfr_id, parent_id, name, kind, start_line, end_line)
      VALUES ('bad-parent', '${P}', 'S2', 'f2', 's-auth1', 'x', 'class', 1, 2)`)).toThrow(/same snapshot/);
    expect(() => adapter.exec(`INSERT INTO chat_session (id, project_id, repository_id, commit_id, pinned_code_index_snapshot_id)
      VALUES ('bad-pin', '${P}', 'r1', 'c1', 'S5')`)).toThrow(/pinned snapshot must match/);
  });

  it('AC-08 vector/lexical queries never leak across snapshot or repository', async () => {
    const s1 = await retrieval.vectorSearch('S1', 'local-minilm', '1.0', vec(1, 0, 0, 0), 10);
    expect(s1.map((h) => h.chunkId)).toEqual(['ch1', 'ch1b']); // no ch2/ch3/ch5/ch6
    const s5 = await retrieval.vectorSearch('S5', 'local-minilm', '1.0', vec(1, 0, 0, 0), 10);
    expect(s5.map((h) => h.chunkId)).toEqual(['ch5']); // r2 only
    const lexical = await retrieval.lexicalSearch('S1', 'authorization', 10);
    expect(lexical.map((h) => h.chunkId)).toEqual(['ch1']);
    const lexicalS2 = await retrieval.lexicalSearch('S2', 'authorization', 10);
    expect(lexicalS2.map((h) => h.chunkId)).toEqual(['ch2']);
  });
});
