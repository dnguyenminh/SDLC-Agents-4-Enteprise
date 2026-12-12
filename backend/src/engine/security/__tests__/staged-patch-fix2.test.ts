/**
 * SA4E-411 DEV-FIX-2 — SEC-02/SEC-03 reproduction tests (TA-REVIEW-B §6).
 * SEC-02: apply must use the patch that was staged/approved, bound to the approval.
 * SEC-03: invalid patch → no approval; stage is atomic (no orphan rows).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { applyMigrationV6 } from '../../db/migration-v6.js';
import { applyMigrationV8 } from '../../db/migration-v8.js';
import { AgentPersistenceService } from '../../agent/agent-persistence.js';
import { PatchProtocol, sha256Hex, type PatchIo } from '../patch-protocol.js';
import { StagedPatchWorkflow } from '../staged-patch.js';

const P = 'proj1';
const A = 'const a = 1;\n';
const B = 'const b = 2;\n';

describe('SEC-02 / SEC-03 staged patch', () => {
  let db: SqliteAdapter;
  let ws: string;
  let io: PatchIo;
  let flow: StagedPatchWorkflow;
  let svc: AgentPersistenceService;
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
    ws = fs.mkdtempSync(path.join(os.tmpdir(), 'fix2-staged-'));
    fs.mkdirSync(path.join(ws, 'src'));
    fs.writeFileSync(path.join(ws, 'src/a.ts'), 'old-a\n');
    fs.writeFileSync(path.join(ws, 'src/b.ts'), 'old-b\n');
    io = {
      workspaceId: 'ws', workspaceRoot: ws,
      fileExists: async (p) => fs.existsSync(p), readContent: async (p) => fs.readFileSync(p, 'utf8'),
      sha256: sha256Hex, applyDiff: (_o, d) => d, writeContent: async (p, c) => fs.writeFileSync(p, c),
    };
    flow = new StagedPatchWorkflow(db as any, new PatchProtocol(io), io);
    svc = new AgentPersistenceService(db as any);
    runId = await svc.createRun(await svc.createSession(P, 'r1', 'c1', 'S1'), P);
  });
  afterEach(async () => {
    if (db.isConnected()) await db.disconnect();
  });

  const patch = (file: string, base: string, next: string) => ({
    workspaceId: 'ws', baseRevision: 'c1', filePath: file,
    originalContentHash: sha256Hex(base), diff: next, expectedNewHash: sha256Hex(next),
  });

  it('SEC-02: the approved patch A is what gets written — there is no way to substitute patch B', async () => {
    const recA = await flow.stage(runId, P, 'c1', patch('src/a.ts', 'old-a\n', A));
    const recB = await flow.stage(runId, P, 'c1', patch('src/b.ts', 'old-b\n', B));
    await svc.decideApproval(recA.approvalId!, runId, P, 'APPROVED', 'rev');
    // approval of A used against change set B → refused, B untouched
    const cross = await flow.applyAfterApproval(recB.changeSetId, recA.approvalId!, P);
    expect(cross).toMatchObject({ applied: false, rejected: 'APPROVAL_MISMATCH' });
    expect(fs.readFileSync(path.join(ws, 'src/b.ts'), 'utf8')).toBe('old-b\n');
    // approval of A applied to A → A written from the DB copy, B still untouched
    const ok = await flow.applyAfterApproval(recA.changeSetId, recA.approvalId!, P);
    expect(ok.applied).toBe(true);
    expect(fs.readFileSync(path.join(ws, 'src/a.ts'), 'utf8')).toBe(A);
    expect(fs.readFileSync(path.join(ws, 'src/b.ts'), 'utf8')).toBe('old-b\n');
  });

  it('SEC-02: approvals from another run/project or an unknown change set are refused', async () => {
    const rec = await flow.stage(runId, P, 'c1', patch('src/a.ts', 'old-a\n', A));
    await svc.decideApproval(rec.approvalId!, runId, P, 'APPROVED', 'rev');
    expect(await flow.applyAfterApproval(rec.changeSetId, rec.approvalId!, 'other-project'))
      .toMatchObject({ rejected: 'CHANGE_SET_NOT_FOUND' });
    expect(await flow.applyAfterApproval('no-such-cs', rec.approvalId!, P)).toMatchObject({ rejected: 'CHANGE_SET_NOT_FOUND' });
    const other = await svc.createRun(await svc.createSession(P, 'r1', 'c1', 'S1'), P);
    const stranger = await svc.requestApproval(other, P, 'apply_patch', 'src/a.ts', rec.changeSetId);
    await svc.decideApproval(stranger, other, P, 'APPROVED', 'rev');
    expect(await flow.applyAfterApproval(rec.changeSetId, stranger, P)).toMatchObject({ rejected: 'APPROVAL_MISMATCH' });
    expect(fs.readFileSync(path.join(ws, 'src/a.ts'), 'utf8')).toBe('old-a\n');
  });

  it('SEC-02: a staged patch cannot be edited after stage (immutable) and a tampered row is refused', async () => {
    const rec = await flow.stage(runId, P, 'c1', patch('src/a.ts', 'old-a\n', A));
    await svc.decideApproval(rec.approvalId!, runId, P, 'APPROVED', 'rev');
    expect(() => db.exec(`UPDATE staged_patch SET diff = 'evil' WHERE change_set_id = '${rec.changeSetId}'`))
      .toThrow(/immutable/);
    db.exec(`DROP TRIGGER trg_16k_staged_patch_immutable`); // simulate a privileged DB tamper
    db.exec(`UPDATE staged_patch SET diff = 'evil' WHERE change_set_id = '${rec.changeSetId}'`);
    expect(await flow.applyAfterApproval(rec.changeSetId, rec.approvalId!, P)).toMatchObject({ rejected: 'PATCH_TAMPERED' });
    expect(fs.readFileSync(path.join(ws, 'src/a.ts'), 'utf8')).toBe('old-a\n');
  });

  it('SEC-03: stale-base patch at stage time creates NO pending approval', async () => {
    const rec = await flow.stage(runId, P, 'c1', patch('src/a.ts', 'WRONG BASE', A));
    expect(rec.rejection).toBe('STALE_BASE');
    expect(rec.approvalId).toBeNull();
    expect(db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM approval_request WHERE decision = 'PENDING'`)!.n).toBe(0);
  });

  it('SEC-03: stage is atomic — a failure in the 3rd insert leaves no orphan change_set/staged_patch/approval', async () => {
    db.exec(`CREATE TRIGGER fail_exec BEFORE INSERT ON execution_run BEGIN SELECT RAISE(ABORT, 'injected fault'); END;`);
    await expect(flow.stage(runId, P, 'c1', patch('src/a.ts', 'old-a\n', A))).rejects.toThrow(/injected fault/);
    for (const t of ['change_set', 'staged_patch', 'approval_request']) {
      expect(db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`)!.n, t).toBe(0);
    }
  });

  it('#9 audit: a rejected stage and a rejected apply keep their reason in execution_run.log_ref', async () => {
    const bad = await flow.stage(runId, P, 'c1', patch('src/a.ts', 'WRONG BASE', A));
    const badRun = db.get<{ log_ref: string }>(`SELECT log_ref FROM execution_run WHERE id = ?`, [bad.executionRunId])!;
    expect(badRun.log_ref).toBe('STALE_BASE');
    const ok = await flow.stage(runId, P, 'c1', patch('src/b.ts', 'old-b\n', B));
    await svc.decideApproval(ok.approvalId!, runId, P, 'APPROVED', 'rev');
    fs.writeFileSync(path.join(ws, 'src/b.ts'), 'drifted\n'); // base drifts while waiting for approval
    expect(await flow.applyAfterApproval(ok.changeSetId, ok.approvalId!, P)).toMatchObject({ applied: false, rejected: 'STALE_BASE' });
    const reasons = db.all<{ log_ref: string }>(
      `SELECT log_ref FROM execution_run WHERE change_set_id = ? AND command = 'apply_patch'`, [ok.changeSetId]);
    expect(reasons.map((r) => r.log_ref)).toEqual(['STALE_BASE']);
  });

  it('SEC-03: the APPLIED flip and its execution_run commit together (rollback on fault)', async () => {
    const rec = await flow.stage(runId, P, 'c1', patch('src/a.ts', 'old-a\n', A));
    await svc.decideApproval(rec.approvalId!, runId, P, 'APPROVED', 'rev');
    db.exec(`CREATE TRIGGER fail_apply BEFORE INSERT ON execution_run WHEN NEW.command = 'apply_patch' BEGIN SELECT RAISE(ABORT, 'injected fault'); END;`);
    await expect(flow.applyAfterApproval(rec.changeSetId, rec.approvalId!, P)).rejects.toThrow(/injected fault/);
    expect(db.get<{ status: string }>(`SELECT status FROM change_set WHERE id = ?`, [rec.changeSetId])!.status).toBe('OPEN');
  });
});
