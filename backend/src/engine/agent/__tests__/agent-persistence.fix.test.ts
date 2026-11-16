/**
 * SA4E-411 DEV-FIX-1 / SA4E-416 (+SEC-07) — approval gate is immutable, event ids
 * are exact, mutation+event are atomic, runs/change sets can be finished.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { applyMigrationV6 } from '../../db/migration-v6.js';
import { applyMigrationV8 } from '../../db/migration-v8.js';
import { AgentPersistenceService } from '../agent-persistence.js';
import { AgentEventLog } from '../agent-event-log.js';

const P = 'proj1';

describe('SA4E-416 fix', () => {
  let adapter: SqliteAdapter;
  let svc: AgentPersistenceService;
  let sessionId: string;
  beforeEach(async () => {
    adapter = new SqliteAdapter(':memory:');
    await adapter.connect();
    adapter.exec(`CREATE TABLE schema_version (version INTEGER PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now')));
      INSERT INTO schema_version (version) VALUES (5);`);
    await applyMigrationV6(adapter as any);
  await applyMigrationV8(adapter as any);
    adapter.exec(`
      INSERT INTO repository (id, project_id, display_name) VALUES ('r1', '${P}', 'repo');
      INSERT INTO git_commit (id, project_id, repository_id, commit_sha) VALUES ('c1', '${P}', 'r1', 'sha-1');
      INSERT INTO code_index_snapshot (id, project_id, repository_id, commit_id, config_fingerprint, code_model_version, status)
        VALUES ('S1', '${P}', 'r1', 'c1', 'fp1', 'v1', 'READY');`);
    svc = new AgentPersistenceService(adapter as any);
    sessionId = await svc.createSession(P, 'r1', 'c1', 'S1');
  });
  afterEach(async () => { if (adapter.isConnected()) await adapter.disconnect(); });

  const approvalRow = (id: string) =>
    adapter.get<{ decision: string; decided_by: string | null }>(`SELECT decision, decided_by FROM approval_request WHERE id = ?`, [id]);
  const eventTypes = (runId: string) => adapter.all<{ type: string }>(`SELECT type FROM agent_event WHERE agent_run_id = ? ORDER BY id`, [runId]).map((r) => r.type);

  describe('B1 / SEC-07 decideApproval', () => {
    it('a decided approval cannot be overwritten and emits no second event', async () => {
      const runId = await svc.createRun(sessionId, P);
      const id = await svc.requestApproval(runId, P, 'write_file', 'src/a.ts');
      await svc.decideApproval(id, runId, P, 'APPROVED', 'u1');
      await expect(svc.decideApproval(id, runId, P, 'REJECTED', 'u2')).rejects.toThrow(/APPROVAL_ALREADY_DECIDED/);
      expect(approvalRow(id)).toEqual({ decision: 'APPROVED', decided_by: 'u1' });
      expect(eventTypes(runId).filter((t) => t === 'APPROVAL_DECIDED')).toHaveLength(1);
    });

    it('unknown approval id throws and emits no event', async () => {
      const runId = await svc.createRun(sessionId, P);
      await expect(svc.decideApproval('missing', runId, P, 'APPROVED', 'u1')).rejects.toThrow(/APPROVAL_NOT_FOUND/);
      expect(eventTypes(runId)).not.toContain('APPROVAL_DECIDED');
    });

    it('runId / projectId mismatch is rejected (cannot decide another run\'s approval)', async () => {
      const run1 = await svc.createRun(sessionId, P);
      const run2 = await svc.createRun(sessionId, P);
      const id = await svc.requestApproval(run1, P, 'write_file', 'x');
      await expect(svc.decideApproval(id, run2, P, 'APPROVED', 'u')).rejects.toThrow(/APPROVAL_NOT_FOUND/);
      await expect(svc.decideApproval(id, run1, 'other', 'APPROVED', 'u')).rejects.toThrow(/APPROVAL_NOT_FOUND/);
      expect(approvalRow(id)?.decision).toBe('PENDING');
    });
  });

  describe('B1 plan / step transitions are scoped and validated', () => {
    it('setPlanStatus rejects wrong run and illegal transitions', async () => {
      const run1 = await svc.createRun(sessionId, P);
      const run2 = await svc.createRun(sessionId, P);
      const plan = await svc.savePlan(run1, P, 'obj');
      await expect(svc.setPlanStatus(plan, P, run2, 'APPROVED')).rejects.toThrow(/PLAN_NOT_FOUND/);
      await expect(svc.setPlanStatus(plan, P, run1, 'DONE')).rejects.toThrow(/INVALID_TRANSITION/);
      await svc.setPlanStatus(plan, P, run1, 'APPROVED');
    });

    it('setStepStatus: DONE is terminal and unknown step throws', async () => {
      const run = await svc.createRun(sessionId, P);
      const step = await svc.addStep(run, P, null, 0);
      await svc.setStepStatus(step, run, P, 'RUNNING');
      await svc.setStepStatus(step, run, P, 'DONE');
      await expect(svc.setStepStatus(step, run, P, 'RUNNING')).rejects.toThrow(/INVALID_TRANSITION/);
      await expect(svc.setStepStatus('nope', run, P, 'RUNNING')).rejects.toThrow(/STEP_NOT_FOUND/);
    });
  });

  describe('B2 event id + atomicity', () => {
    it('append returns the id of ITS OWN row even if another writer inserts in between', async () => {
      const runId = await svc.createRun(sessionId, P);
      let injected = false;
      const racing = new Proxy(adapter as any, {
        get(target, prop) {
          if (prop !== 'runAsync') return typeof target[prop] === 'function' ? target[prop].bind(target) : target[prop];
          return async (sql: string, params?: unknown[]) => {
            const res = await target.runAsync(sql, params);
            if (!injected && sql.includes('INSERT INTO agent_event')) {
              injected = true; // a concurrent writer appends to the SAME run right after our INSERT
              await target.runAsync(`INSERT INTO agent_event (project_id, agent_run_id, type) VALUES (?, ?, 'OTHER')`, [P, runId]);
            }
            return res;
          };
        },
      });
      const id = await new AgentEventLog(racing).append(runId, P, 'MINE', { a: 1 });
      const row = adapter.get<{ type: string }>(`SELECT type FROM agent_event WHERE id = ?`, [id]);
      expect(row?.type).toBe('MINE');
    });

    it('state change and its event commit together: failing event insert rolls back the decision', async () => {
      const runId = await svc.createRun(sessionId, P);
      const id = await svc.requestApproval(runId, P, 'write_file', 'x');
      const failing = new Proxy(adapter as any, {
        get(target, prop) {
          if (prop !== 'runAsync') return typeof target[prop] === 'function' ? target[prop].bind(target) : target[prop];
          return async (sql: string, params?: unknown[]) => {
            if (sql.includes('INSERT INTO agent_event')) throw new Error('disk full');
            return target.runAsync(sql, params);
          };
        },
      });
      await expect(new AgentPersistenceService(failing).decideApproval(id, runId, P, 'APPROVED', 'u1')).rejects.toThrow(/disk full/);
      expect(approvalRow(id)?.decision).toBe('PENDING'); // rolled back, not half-applied
      await svc.decideApproval(id, runId, P, 'APPROVED', 'u1'); // and the connection is usable afterwards
    });
  });

  describe('B4 run / change-set lifecycle', () => {
    it('finishRun sets status + finished_at, records transition + event, and is single-shot', async () => {
      const runId = await svc.createRun(sessionId, P);
      await svc.finishRun(runId, P, 'COMPLETED', 'all steps done');
      const run = adapter.get<{ status: string; finished_at: string | null }>(`SELECT status, finished_at FROM agent_run WHERE id = ?`, [runId]);
      expect(run?.status).toBe('COMPLETED');
      expect(run?.finished_at).toBeTruthy();
      expect(eventTypes(runId)).toContain('RUN_FINISHED');
      const last = adapter.get<{ old_state: string; new_state: string }>(
        `SELECT old_state, new_state FROM agent_state_transition WHERE agent_run_id = ? ORDER BY rowid DESC LIMIT 1`, [runId]);
      expect(last).toEqual({ old_state: 'RUNNING', new_state: 'COMPLETED' });
      await expect(svc.finishRun(runId, P, 'FAILED')).rejects.toThrow(/RUN_NOT_RUNNING/);
    });

    it('finishRun on unknown run throws RUN_NOT_FOUND', async () => {
      await expect(svc.finishRun('nope', P, 'CANCELLED')).rejects.toThrow(/RUN_NOT_FOUND/);
    });

    it('setChangeSetStatus OPEN → APPLIED/DISCARDED once', async () => {
      const runId = await svc.createRun(sessionId, P);
      const cs = await svc.createChangeSet(runId, P, 'c1');
      await svc.setChangeSetStatus(cs, runId, P, 'APPLIED');
      expect(adapter.get<{ status: string }>(`SELECT status FROM change_set WHERE id = ?`, [cs])?.status).toBe('APPLIED');
      await expect(svc.setChangeSetStatus(cs, runId, P, 'DISCARDED')).rejects.toThrow(/INVALID_TRANSITION/);
      await expect(svc.setChangeSetStatus('nope', runId, P, 'APPLIED')).rejects.toThrow(/CHANGE_SET_NOT_FOUND/);
    });
  });

  it('N1 resumePoint skips SKIPPED steps', async () => {
    const run = await svc.createRun(sessionId, P);
    const s0 = await svc.addStep(run, P, null, 0);
    const s1 = await svc.addStep(run, P, null, 1);
    await svc.setStepStatus(s0, run, P, 'SKIPPED');
    expect((await svc.resumePoint(run)).nextStepId).toBe(s1);
  });
});
