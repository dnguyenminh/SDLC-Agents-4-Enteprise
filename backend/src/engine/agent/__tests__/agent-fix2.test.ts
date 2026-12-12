/**
 * SA4E-411 DEV-FIX-2 — reproduction tests for SA4E-423 / SA4E-425 (TA-REVIEW-B §5, §7):
 *  X1/D423-4/425#5  contiguity + replay with ≥2 interleaved runs (per-run run_seq)
 *  425#6 FR-SSE-03  cursor already pruned / ahead of the log
 *  425#7            retention is reachable (transport.runRetention) and safe
 *  SEC-10           tenant-scoped replay + SSE frame injection
 *  SEC-08/D423-2/3  resume summary picks the APPROVED plan, honours step states
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { applyMigrationV6 } from '../../db/migration-v6.js';
import { applyMigrationV8 } from '../../db/migration-v8.js';
import { AgentPersistenceService } from '../agent-persistence.js';
import { createAgentStateRecovery, loadRunState, summarizeForResume, verifyEventContiguity } from '../agent-state-recovery.js';
import { SseEventTransport, SseGapError, SseRunNotFoundError, formatSseFrame } from '../sse-stream.js';

const P = 'proj1';
const OTHER = 'proj2';

const seqOf = (frames: string[]) => frames.map((f) => Number.parseInt(f.split('\n')[0].slice(4), 10));

describe('SA4E-423/425 fixes', () => {
  let db: SqliteAdapter;
  let svc: AgentPersistenceService;
  let transport: SseEventTransport;
  let sessionId: string;

  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    db.exec(`CREATE TABLE schema_version (version INTEGER PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now')));
             INSERT INTO schema_version (version) VALUES (5);`);
    await applyMigrationV6(db as any);
    await applyMigrationV8(db as any);
    db.exec(`
      INSERT INTO repository (id, project_id, origin_url, display_name) VALUES ('r1','${P}','https://x.git','repo'),('r2','${OTHER}','https://y.git','repo2');
      INSERT INTO git_commit (id, project_id, repository_id, commit_sha) VALUES ('c1','${P}','r1','sha1'),('c2','${OTHER}','r2','sha2');
      INSERT INTO code_index_snapshot (id, project_id, repository_id, commit_id, config_fingerprint, code_model_version, status)
        VALUES ('S1','${P}','r1','c1','fp1','v1','READY'),('S2','${OTHER}','r2','c2','fp2','v1','READY');`);
    svc = new AgentPersistenceService(db as any);
    sessionId = await svc.createSession(P, 'r1', 'c1', 'S1');
    transport = new SseEventTransport(db as any);
  });
  afterEach(async () => {
    if (db.isConnected()) await db.disconnect();
  });

  describe('two runs appending interleaved', () => {
    async function interleave() {
      const a = await svc.createRun(sessionId, P);
      const b = await svc.createRun(sessionId, P);
      for (let i = 0; i < 3; i++) {
        await transport.publish(a, P, 'STEP_STATUS', { i });
        await transport.publish(b, P, 'STEP_STATUS', { i });
      }
      return { a, b };
    }

    it('verifyEventContiguity reports each run contiguous (global ids are NOT consecutive per run)', async () => {
      const { a, b } = await interleave();
      const gids = db.all<{ id: number }>(`SELECT id FROM agent_event WHERE agent_run_id = ? ORDER BY id`, [a]).map((r) => r.id);
      expect(gids.at(-1)! - gids[0] + 1).toBeGreaterThan(gids.length); // proves interleaving: the pre-fix check saw gaps here
      for (const run of [a, b]) {
        const rep = await verifyEventContiguity(db as any, run);
        expect(rep.contiguous, run).toBe(true);
        expect(rep.gaps).toEqual([]);
      }
    });

    it('replay of each run returns its own events, ordered, no SseGapError, exactly once after a cursor', async () => {
      const { a, b } = await interleave();
      const all = seqOf(await transport.replay(a, P, 0));
      expect(all).toEqual([1, 2, 3, 4, 5, 6, 7, 8].slice(0, all.length)); // 1..n consecutive per run
      const later = await transport.replay(b, P, 3);
      expect(seqOf(later)).toEqual(all.slice(3));
      expect(await transport.cursor(a, P)).toBe(all.length);
    });
  });

  describe('FR-SSE-03 cursor outside the log', () => {
    it('cursor already pruned → SseGapError(CURSOR_PRUNED); cursor 0 still replays what is left', async () => {
      const run = await svc.createRun(sessionId, P);
      for (let i = 0; i < 8; i++) await transport.publish(run, P, 'STEP_STATUS', { i }); // seq 1..10
      await transport.runRetention({ enabled: true, maxEventsPerRun: 3 }); // keeps 8,9,10
      expect(seqOf(await transport.replay(run, P, 0))).toEqual([8, 9, 10]);
      expect(seqOf(await transport.replay(run, P, 7))).toEqual([8, 9, 10]); // cursor = first-1 is valid
      const err = await transport.replay(run, P, 3).catch((e) => e);
      expect(err).toBeInstanceOf(SseGapError);
      expect((err as SseGapError).reason).toBe('CURSOR_PRUNED');
      expect((err as SseGapError).gaps).toEqual([4, 5, 6, 7]);
    });

    it('cursor ahead of the log → SseGapError(CURSOR_AHEAD)', async () => {
      const run = await svc.createRun(sessionId, P);
      await transport.publish(run, P, 'X', {});
      const err = await transport.replay(run, P, 99).catch((e) => e);
      expect(err).toBeInstanceOf(SseGapError);
      expect((err as SseGapError).reason).toBe('CURSOR_AHEAD');
    });

    it('retention never deletes the newest event of a run (run_seq must not restart)', async () => {
      const run = await svc.createRun(sessionId, P);
      await transport.publish(run, P, 'X', {});
      db.exec(`UPDATE agent_event SET created_at = '2000-01-01 00:00:00'`);
      await transport.runRetention({ enabled: true, keepDays: 1 });
      expect(await transport.cursor(run, P)).toBe(3); // 2 seed events + 1 publish; last one kept
      const next = await transport.publish(run, P, 'Y', {});
      expect(seqOf([next])).toEqual([4]);
    });
  });

  describe('SEC-10 tenant scope and frame injection', () => {
    it('a run of another project is not replayable or cursor-readable', async () => {
      const run = await svc.createRun(sessionId, P);
      await transport.publish(run, P, 'SECRET_EVENT', { approvalId: 'a1' });
      await expect(transport.replay(run, OTHER, 0)).rejects.toBeInstanceOf(SseRunNotFoundError);
      await expect(transport.cursor(run, OTHER)).rejects.toBeInstanceOf(SseRunNotFoundError);
      expect((await transport.replay(run, P, 0)).join('')).toContain('SECRET_EVENT');
    });

    it('event type with newline cannot forge an SSE frame', async () => {
      const run = await svc.createRun(sessionId, P);
      const evil = 'X\nevent: ADMIN\ndata: {}';
      await expect(transport.publish(run, P, evil)).rejects.toThrow(/SSE_INVALID_EVENT_TYPE/);
      expect(() => formatSseFrame({ run_seq: 1, type: evil, payload_json: null })).toThrow(/SSE_INVALID_EVENT_TYPE/);
    });
  });

  describe('SEC-08 resume summary (TDD §4.7)', () => {
    async function plan(run: string, objective: string, status: 'APPROVED' | 'DRAFT' | 'REJECTED') {
      const id = await svc.savePlan(run, P, objective, 'ac');
      if (status !== 'DRAFT') await svc.setPlanStatus(id, P, run, status);
      return id;
    }

    it('takes the APPROVED plan even when a later version is DRAFT/REJECTED', async () => {
      const run = await svc.createRun(sessionId, P);
      const v1 = await plan(run, 'objective v1', 'APPROVED');
      await plan(run, 'objective v2 draft', 'DRAFT');
      await plan(run, 'objective v3 rejected', 'REJECTED');
      await svc.addStep(run, P, v1, 0);
      const s = await summarizeForResume(db as any, run);
      expect(s.objective).toBe('objective v1');
      expect(s.approvedPlan?.id).toBe(v1);
      expect(s.planStatus).toBe('APPROVED');
    });

    it('no approved plan → approvedPlan null (a DRAFT is not current)', async () => {
      const run = await svc.createRun(sessionId, P);
      await plan(run, 'only a draft', 'DRAFT');
      const s = await createAgentStateRecovery(db as any).summarizeForResume(run);
      expect(s.approvedPlan).toBeNull();
      expect(s.objective).toBeNull();
    });

    it('steps: SKIPPED counts as finished, FAILED is not picked as next, other plans ignored, deps honoured', async () => {
      const run = await svc.createRun(sessionId, P);
      const p1 = await plan(run, 'p1', 'APPROVED');
      const old = await plan(run, 'old', 'REJECTED');
      await svc.addStep(run, P, old, 0); // PENDING step of a rejected plan must be ignored
      const s0 = await svc.addStep(run, P, p1, 0);
      const s1 = await svc.addStep(run, P, p1, 1);
      await svc.addStep(run, P, p1, 2, { dependencyIds: [s1] }); // blocked by FAILED s1
      const s3 = await svc.addStep(run, P, p1, 3);
      await svc.setStepStatus(s0, run, P, 'SKIPPED');
      await svc.setStepStatus(s1, run, P, 'FAILED');
      const s = await summarizeForResume(db as any, run);
      expect(s.nextStepId).toBe(s3); // s2 blocked by FAILED s1, s1 FAILED not retried implicitly
      expect(s.stepsTotal).toBe(4);
      expect(s.stepsDone).toBe(1); // SKIPPED
    });

    it('a dependency that finished unblocks its dependant', async () => {
      const run = await svc.createRun(sessionId, P);
      const p1 = await plan(run, 'p1', 'APPROVED');
      const s0 = await svc.addStep(run, P, p1, 0);
      const s1 = await svc.addStep(run, P, p1, 1, { dependencyIds: [s0] });
      expect((await summarizeForResume(db as any, run)).nextStepId).toBe(s0);
      await svc.setStepStatus(s0, run, P, 'DONE');
      const s = await summarizeForResume(db as any, run);
      expect(s.nextStepId).toBe(s1);
      expect(s.nextStepIndex).toBe(1);
    });
    it('pendingApproval is the oldest pending request; decided ones are excluded', async () => {
      const run = await svc.createRun(sessionId, P);
      const a1 = await svc.requestApproval(run, P, 'write_file', 'a.ts');
      const a2 = await svc.requestApproval(run, P, 'write_file', 'b.ts');
      await svc.decideApproval(a1, run, P, 'APPROVED', 'u');
      const s = await summarizeForResume(db as any, run);
      expect(s.pendingApproval?.id).toBe(a2);
      expect(s.pendingApprovalIds).toEqual([a2]);
      expect((await loadRunState(db as any, run)).events.every((e) => typeof e.run_seq === 'number')).toBe(true);
    });
  });
});

describe('migration V8', () => {
  it('backfills run_seq per run on legacy agent_event rows and is idempotent', async () => {
    const db = new SqliteAdapter(':memory:');
    await db.connect();
    db.exec(`CREATE TABLE schema_version (version INTEGER PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now')));
             INSERT INTO schema_version (version) VALUES (5);`);
    await applyMigrationV6(db as any);
    db.exec(`
      INSERT INTO repository (id, project_id, origin_url, display_name) VALUES ('r1','${P}','u','r');
      INSERT INTO git_commit (id, project_id, repository_id, commit_sha) VALUES ('c1','${P}','r1','s');
      INSERT INTO code_index_snapshot (id, project_id, repository_id, commit_id, config_fingerprint, code_model_version, status)
        VALUES ('S1','${P}','r1','c1','f','v','READY');
      INSERT INTO chat_session (id, project_id, repository_id, commit_id, pinned_code_index_snapshot_id) VALUES ('cs','${P}','r1','c1','S1');
      INSERT INTO agent_run (id, project_id, chat_session_id) VALUES ('A','${P}','cs'),('B','${P}','cs');
      INSERT INTO agent_event (project_id, agent_run_id, type) VALUES
        ('${P}','A','T'),('${P}','B','T'),('${P}','A','T'),('${P}','B','T'),('${P}','A','T');`);
    await applyMigrationV8(db as any);
    await applyMigrationV8(db as any); // idempotent
    const rows = db.all<{ agent_run_id: string; run_seq: number }>(
      `SELECT agent_run_id, run_seq FROM agent_event ORDER BY id`);
    expect(rows.map((r) => `${r.agent_run_id}${r.run_seq}`)).toEqual(['A1', 'B1', 'A2', 'B2', 'A3']);
    db.exec(`INSERT INTO agent_event (project_id, agent_run_id, type) VALUES ('${P}','A','T')`); // trigger assigns
    expect(db.get<{ run_seq: number }>(`SELECT MAX(run_seq) AS run_seq FROM agent_event WHERE agent_run_id='A'`)?.run_seq).toBe(4);
    await db.disconnect();
  });
});
