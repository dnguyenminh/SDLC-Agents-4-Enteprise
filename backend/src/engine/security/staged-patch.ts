/**
 * SA4E-424 — Staged patch workflow (16K Doc §12 + §13, AC #14).
 *
 * The agent NEVER writes the working tree directly:
 *   1. stage()              — validates the patch (all §12 rules) WITHOUT
 *                             applying. A VALID patch is recorded atomically:
 *                             change_set (OPEN) + staged_patch (the exact patch)
 *                             + approval_request (PENDING) + execution_run.
 *                             An INVALID patch creates NO approval (SEC-03):
 *                             only an audit change_set (DISCARDED) + execution_run.
 *   2. applyAfterApproval() — SEC-02: takes (changeSetId, approvalId, projectId)
 *                             and reads the patch back from the DB. The approval
 *                             must be APPROVED, belong to the same project/run
 *                             and point at THIS change_set; the stored patch
 *                             must still match its recorded hash. Re-validates
 *                             (stale-base may drift) and applies via PatchProtocol.
 *                             Rejected apply keeps the change_set OPEN for rebase.
 */
import { randomUUID } from 'node:crypto';
import pino from 'pino';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { withTransaction } from '../db/tx.js';
import { PatchProtocol, sha256Hex, type PatchIo, type StructuredPatch } from './patch-protocol.js';

const logger = pino({ name: 'staged-patch' });

export interface StagedPatchRecord {
  changeSetId: string;
  /** null when the patch was invalid: no approval is requested for it (SEC-03). */
  approvalId: string | null;
  executionRunId: string;
  /** true when the patch passed all §12 validations at stage time. */
  valid: boolean;
  rejection?: string;
  detail?: string;
}

export type ApplyRejection =
  | 'NOT_APPROVED' | 'ALREADY_APPLIED' | 'DISCARDED'
  | 'CHANGE_SET_NOT_FOUND' | 'PATCH_NOT_STAGED' | 'PATCH_TAMPERED' | 'APPROVAL_MISMATCH'
  | 'PATCH_TOO_LARGE' | 'PATH_INVALID' | 'SYMLINK_ESCAPE_FORBIDDEN' | 'WORKSPACE_MISMATCH'
  | 'STALE_BASE' | 'EXPECTED_HASH_MISMATCH' | 'FILE_NOT_FOUND';

export interface ApplyOutcome {
  applied: boolean;
  rejected?: ApplyRejection;
  detail?: string;
  newHash?: string;
}

interface ChangeSetRow { id: string; agent_run_id: string; project_id: string; status: string }
interface ApprovalRow { decision: string; agent_run_id: string; project_id: string; proposed_changeset_id: string | null }
interface StagedRow {
  workspace_id: string; base_revision: string; file_path: string; original_content_hash: string;
  expected_new_hash: string; diff: string; diff_hash: string;
}

const reject = (rejected: ApplyRejection, detail?: string): ApplyOutcome => ({ applied: false, rejected, detail });

export class StagedPatchWorkflow {
  constructor(
    private readonly db: QueryDatabaseAdapter,
    private readonly patchProtocol: PatchProtocol,
    private readonly io: PatchIo,
  ) {}

  /** Validate + record WITHOUT touching the working tree (AC #14). */
  async stage(runId: string, projectId: string, baseCommitId: string, patch: StructuredPatch): Promise<StagedPatchRecord> {
    const probe = await this.validateOnly(patch);
    const record: StagedPatchRecord = {
      changeSetId: randomUUID(), approvalId: probe.rejected ? null : randomUUID(), executionRunId: randomUUID(),
      valid: !probe.rejected, rejection: probe.rejected, detail: probe.detail,
    };
    await withTransaction(this.db, async () => {
      await this.insertChangeSet(record, runId, projectId, baseCommitId, patch);
      if (record.valid) await this.insertStagedPatchAndApproval(record, runId, projectId, patch);
      await this.db.runAsync(
        `INSERT INTO execution_run (id, project_id, agent_run_id, change_set_id, command, exit_code, log_ref, started_at, finished_at)
         VALUES (?, ?, ?, ?, 'validate_patch', ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        [record.executionRunId, projectId, runId, record.changeSetId, record.valid ? 0 : 1, probe.rejected ?? null],
      );
    });
    logger.info({ runId, file: patch.filePath, valid: record.valid, rejected: probe.rejected }, '[staged-patch] staged');
    return record;
  }

  /** Apply ONLY the patch that was staged for `changeSetId`, after THAT change set's approval is APPROVED. */
  async applyAfterApproval(changeSetId: string, approvalId: string, projectId: string): Promise<ApplyOutcome> {
    const cs = await this.db.getAsync<ChangeSetRow>(
      `SELECT id, agent_run_id, project_id, status FROM change_set WHERE id = ? AND project_id = ?`, [changeSetId, projectId]);
    if (!cs) return reject('CHANGE_SET_NOT_FOUND', changeSetId);
    const approval = await this.db.getAsync<ApprovalRow>(
      `SELECT decision, agent_run_id, project_id, proposed_changeset_id FROM approval_request WHERE id = ?`, [approvalId]);
    const bad = this.checkApproval(cs, approval);
    if (bad) return bad;
    const staged = await this.db.getAsync<StagedRow>(`SELECT * FROM staged_patch WHERE change_set_id = ?`, [changeSetId]);
    if (!staged) return reject('PATCH_NOT_STAGED', changeSetId);
    if (sha256Hex(staged.diff) !== staged.diff_hash) return reject('PATCH_TAMPERED', changeSetId);
    return this.applyStaged(cs, staged);
  }

  /** Explicit discard (rebase/merge path). */
  async discard(record: StagedPatchRecord, runId: string, projectId: string, reason: string): Promise<void> {
    await withTransaction(this.db, async () => {
      await this.db.runAsync(
        `UPDATE change_set SET status = 'DISCARDED', summary = COALESCE(summary || ?, ?) WHERE id = ?`,
        [` | discarded: ${reason}`, `discarded: ${reason}`, record.changeSetId],
      );
      await this.recordExecution(runId, projectId, record.changeSetId, 'DISCARDED');
    });
  }

  /** Approval must be APPROVED, same project + run, and bound to this change set (SEC-02). */
  private checkApproval(cs: ChangeSetRow, approval: ApprovalRow | undefined): ApplyOutcome | null {
    if (!approval || approval.project_id !== cs.project_id) return reject('NOT_APPROVED', 'approval missing');
    if (approval.agent_run_id !== cs.agent_run_id || approval.proposed_changeset_id !== cs.id) {
      return reject('APPROVAL_MISMATCH', 'approval does not belong to this change set');
    }
    if (approval.decision !== 'APPROVED') return reject('NOT_APPROVED', `decision=${approval.decision}`);
    if (cs.status === 'APPLIED') return reject('ALREADY_APPLIED', cs.id);
    if (cs.status === 'DISCARDED') return reject('DISCARDED', cs.id);
    return null;
  }

  private async applyStaged(cs: ChangeSetRow, row: StagedRow): Promise<ApplyOutcome> {
    const patch: StructuredPatch = {
      workspaceId: row.workspace_id, baseRevision: row.base_revision, filePath: row.file_path,
      originalContentHash: row.original_content_hash, diff: row.diff, expectedNewHash: row.expected_new_hash,
    };
    const result = await this.patchProtocol.validateAndApply(patch);
    if (!result.applied) {
      // stale-base etc. — tree untouched, change_set stays OPEN for rebase
      await this.recordExecution(cs.agent_run_id, cs.project_id, cs.id, result.rejected ?? 'UNKNOWN');
      logger.warn({ runId: cs.agent_run_id, rejected: result.rejected }, '[staged-patch] apply rejected, tree untouched');
      return reject(result.rejected as ApplyRejection, result.detail);
    }
    await withTransaction(this.db, async () => {
      await this.db.runAsync(`UPDATE change_set SET status = 'APPLIED' WHERE id = ? AND status = 'OPEN'`, [cs.id]);
      await this.recordExecution(cs.agent_run_id, cs.project_id, cs.id, 'APPLIED');
    });
    return { applied: true, newHash: result.newHash };
  }

  private async insertChangeSet(r: StagedPatchRecord, runId: string, projectId: string, base: string, p: StructuredPatch): Promise<void> {
    const status = r.valid ? 'OPEN' : 'DISCARDED'; // invalid: audit trail only, never approvable
    const summary = r.valid ? `staged: ${p.filePath}` : `rejected at stage (${r.rejection}): ${p.filePath}`;
    await this.db.runAsync(
      `INSERT INTO change_set (id, project_id, agent_run_id, base_commit_id, summary, status) VALUES (?, ?, ?, ?, ?, ?)`,
      [r.changeSetId, projectId, runId, base, summary, status],
    );
  }

  private async insertStagedPatchAndApproval(r: StagedPatchRecord, runId: string, projectId: string, p: StructuredPatch): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO staged_patch (change_set_id, project_id, workspace_id, base_revision, file_path,
                                 original_content_hash, expected_new_hash, diff, diff_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [r.changeSetId, projectId, p.workspaceId, p.baseRevision, p.filePath, p.originalContentHash,
        p.expectedNewHash, p.diff, sha256Hex(p.diff)],
    );
    await this.db.runAsync(
      `INSERT INTO approval_request (id, project_id, agent_run_id, action, scope, proposed_changeset_id, requested_user, decision)
       VALUES (?, ?, ?, 'apply_patch', ?, ?, 'agent', 'PENDING')`,
      [r.approvalId, projectId, runId, p.filePath, r.changeSetId],
    );
  }

  private async recordExecution(runId: string, projectId: string, changeSetId: string, outcome: string): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO execution_run (id, project_id, agent_run_id, change_set_id, command, exit_code, log_ref, started_at, finished_at)
       VALUES (?, ?, ?, ?, 'apply_patch', ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [randomUUID(), projectId, runId, changeSetId, outcome === 'APPLIED' ? 0 : 1, outcome],
    );
  }

  /** Validate-only probe: identical §12 rules, the write step is a no-op (AC #14). */
  private async validateOnly(patch: StructuredPatch): Promise<{ rejected?: string; detail?: string }> {
    const discardingIo: PatchIo = { ...this.io, writeContent: async () => { /* staging never writes (AC #14) */ } };
    const probe = await new PatchProtocol(discardingIo).validateAndApply(patch);
    return probe.applied ? {} : { rejected: probe.rejected, detail: probe.detail };
  }
}

/**
 * Tree integrity probe (AC #14): deterministic fingerprint of the guarded
 * workspace files — unchanged fingerprint ⇔ unchanged working tree.
 */
export async function workingTreeFingerprint(io: Pick<PatchIo, 'readContent'>, files: string[]): Promise<string> {
  const parts: string[] = [];
  for (const f of files.slice().sort()) {
    let hash = 'MISSING';
    try {
      hash = sha256Hex(await io.readContent(f));
    } catch {
      hash = 'MISSING'; // unreadable == missing for fingerprint purposes (probe, not a user operation)
    }
    parts.push(`${f}:${hash}`);
  }
  return sha256Hex(parts.join('\n'));
}
