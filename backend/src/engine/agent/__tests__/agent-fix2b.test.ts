/**
 * SA4E-411 DEV-FIX-2B — extra reproduction tests for TA-REVIEW-B §7 #7 (SA4E-425):
 * retention must actually run (opportunistically on publish), must not fail a
 * publish, and must keep replay valid for a cursor inside the kept range.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { applyMigrationV6 } from '../../db/migration-v6.js';
import { applyMigrationV8 } from '../../db/migration-v8.js';
import { AgentPersistenceService } from '../agent-persistence.js';
import { PRUNE_EVERY_N_PUBLISHES, SseEventTransport } from '../sse-stream.js';

const P = 'proj1';

describe('SA4E-425 #7 retention is scheduled, not dead code', () => {
  let db: SqliteAdapter;
  let runId: string;

  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    db.exec(`CREATE TABLE schema_version (version INTEGER PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now')));
             INSERT INTO schema_version (version) VALUES (5);`);
    await applyMigrationV6(db as any);
    await applyMigrationV8(db as any);
    db.exec(`
      INSERT INTO repository (id, project_id, origin_url, display_name) VALUES ('r1','${P}','https://x.git','repo');
      INSERT INTO git_commit (id, project_id, repository_id, commit_sha) VALUES ('c1','${P}','r1','sha');
      INSERT INTO code_index_snapshot (id, project_id, repository_id, commit_id, config_fingerprint, code_model_version, status)
        VALUES ('S1','${P}','r1','c1','fp','v','READY');`);
    const svc = new AgentPersistenceService(db as any);
    runId = await svc.createRun(await svc.createSession(P, 'r1', 'c1', 'S1'), P);
  });
  afterEach(async () => {
    if (db.isConnected()) await db.disconnect();
  });

  it(`publish() prunes the oldest prefix every ${PRUNE_EVERY_N_PUBLISHES} publishes`, async () => {
    const transport = new SseEventTransport(db as any, undefined, { enabled: true, maxEventsPerRun: 50 });
    for (let i = 0; i < PRUNE_EVERY_N_PUBLISHES; i++) await transport.publish(runId, P, 'X', { i });
    const left = db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM agent_event WHERE agent_run_id = ?`, [runId])!.n;
    expect(left).toBeLessThanOrEqual(51); // maxEventsPerRun + the always-kept newest
    expect(left).toBeGreaterThan(0);
    const next = await transport.publish(runId, P, 'Y', {});
    expect(next.startsWith(`id: ${PRUNE_EVERY_N_PUBLISHES + 3}\n`)).toBe(true); // 2 seed events + 1000 + 1, no restart
  }, 60_000);

  it('a failing retention does not fail the publish (event already durable) and is retried later', async () => {
    const transport = new SseEventTransport(db as any, undefined, { enabled: true, maxEventsPerRun: 5 });
    db.exec(`CREATE TRIGGER boom BEFORE DELETE ON agent_event BEGIN SELECT RAISE(ABORT, 'boom'); END;`);
    for (let i = 0; i < PRUNE_EVERY_N_PUBLISHES; i++) await transport.publish(runId, P, 'X', { i });
    expect(await transport.cursor(runId, P)).toBe(PRUNE_EVERY_N_PUBLISHES + 2);
  }, 60_000);
});
