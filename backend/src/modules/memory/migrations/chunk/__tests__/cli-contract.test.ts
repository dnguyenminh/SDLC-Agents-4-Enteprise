/**
 * SA4E-460 UT — the CLI contract of the controlled chunk migration (C2).
 *
 * Every refusal code of TDD §3.6 has exactly ONE trigger, and a refusal
 * never reaches a DDL statement.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PROD_DATABASE, UAT_DATABASE, appliedBy, backupRef,
  checkBootPathReadOnly, checkTargetDatabase, checkWriteGuards,
  resolveMode, targetDatabase,
} from '../cli-contract.js';
import {
  FAILURE_EXIT_CODE, REFUSAL_EXIT_CODE, SUCCESS_EXIT_CODE,
} from '../cli-error-codes.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BOOT_PATH = path.resolve(HERE, '../../../memory-db-bootstrap.ts');

describe('SA4E-460 UT — the chunk CLI contract (C2)', () => {
  it('UT-CLI-01: the mode resolution accepts one flag or the env var', () => {
    expect(resolveMode(['--plan'], {})).toEqual({ mode: 'PLAN', conflict: false, reason: null });
    expect(resolveMode(['--apply'], {})).toEqual({ mode: 'APPLY', conflict: false, reason: null });
    expect(resolveMode(['--verify'], {})).toEqual({ mode: 'VERIFY', conflict: false, reason: null });
    expect(resolveMode([], { KB_CHUNK_MODE: 'verify' }).mode).toBe('VERIFY');
  });

  it('UT-CLI-02: a mode conflict is refused', () => {
    expect(resolveMode(['--plan', '--apply'], {}).conflict).toBe(true);
    expect(resolveMode(['--plan'], { KB_CHUNK_MODE: 'apply' }).conflict).toBe(true);
    expect(resolveMode([], {}).conflict).toBe(true);
    expect(resolveMode([], { KB_CHUNK_MODE: 'nope' }).conflict).toBe(true);
  });

  it('UT-CLI-03: the target guard refuses a wrong database', () => {
    const guard = checkTargetDatabase({}, 'sa4e_db_other');
    expect(guard.ok).toBe(false);
    expect(guard.code).toBe('KB_CHUNK_WRONG_DATABASE');
  });

  it('UT-CLI-04: the target guard accepts the UAT default', () => {
    expect(targetDatabase({})).toBe(UAT_DATABASE);
    expect(checkTargetDatabase({}, UAT_DATABASE).ok).toBe(true);
  });

  it('UT-CLI-05: prod requires KB_CHUNK_ALLOW_PROD=1', () => {
    const refused = checkTargetDatabase({ KB_CHUNK_TARGET_DB: PROD_DATABASE }, PROD_DATABASE);
    expect(refused.ok).toBe(false);
    expect(refused.code).toBe('KB_CHUNK_PROD_NOT_ALLOWED');
    const allowed = checkTargetDatabase({
      KB_CHUNK_TARGET_DB: PROD_DATABASE, KB_CHUNK_ALLOW_PROD: '1',
    }, PROD_DATABASE);
    expect(allowed.ok).toBe(true);
  });

  it('UT-CLI-06: the write guard and the backup guard are both required', () => {
    expect(checkWriteGuards({}).code).toBe('KB_CHUNK_WRITE_NOT_ALLOWED');
    expect(checkWriteGuards({ KB_CHUNK_ALLOW_WRITE: '1' }).code).toBe('KB_CHUNK_BACKUP_NOT_VERIFIED');
    expect(checkWriteGuards({
      KB_CHUNK_ALLOW_WRITE: '1', KB_CHUNK_BACKUP_VERIFIED: '1',
    }).ok).toBe(true);
  });

  it('UT-CLI-07: the boot path guard detects a controlled auto-apply', () => {
    const detected = checkBootPathReadOnly(
      "import { migrate009PendingTaskBacklog } from './migrations/009-pending-task-backlog.js';",
    );
    expect(detected.ok).toBe(false);
    expect(detected.code).toBe('KB_CHUNK_BOOT_AUTO_APPLY_DETECTED');
  });

  it('UT-CLI-07b: the guard detects the controlled 010 import', () => {
    const detected = checkBootPathReadOnly(
      "import { applyChunkMigration } from './migrations/010-add-knowledge-chunk.js';",
    );
    expect(detected.ok).toBe(false);
    expect(detected.code).toBe('KB_CHUNK_BOOT_AUTO_APPLY_DETECTED');
  });

  it('UT-CLI-07c: the guard detects the controlled registry', () => {
    const detected = checkBootPathReadOnly(
      "import { runControlledMigration } from './MigrationRunner.js';",
    );
    expect(detected.ok).toBe(false);
    expect(detected.code).toBe('KB_CHUNK_BOOT_AUTO_APPLY_DETECTED');
  });

  it('UT-CLI-07d: the DDL helpers are NOT controlled migrations (they are allowed)', () => {
    const ddl = checkBootPathReadOnly(
      "import { buildCanonicalVersion10Statements } from './migrations/010-add-knowledge-chunk-ddl.js';",
    );
    expect(ddl.ok).toBe(true);
    const backlogDdl = checkBootPathReadOnly(
      "import { addColumnStatements } from './migrations/009-pending-task-backlog-ddl.js';",
    );
    expect(backlogDdl.ok).toBe(true);
  });

  it('UT-CLI-08: the REAL boot path never applies 009/010', () => {
    const source = fs.readFileSync(BOOT_PATH, 'utf8');
    const guard = checkBootPathReadOnly(source);
    expect(guard.ok).toBe(true);
    expect(guard.code).toBeNull();
  });

  it('UT-CLI-09: the exit codes are 0 / 1 / 2', () => {
    expect(SUCCESS_EXIT_CODE).toBe(0);
    expect(FAILURE_EXIT_CODE).toBe(1);
    expect(REFUSAL_EXIT_CODE).toBe(2);
  });

  it('UT-CLI-10: the ledger attribution has deterministic defaults', () => {
    expect(appliedBy({})).toBe('chunk-cli');
    expect(appliedBy({ KB_CHUNK_APPLIED_BY: 'dev-agent' })).toBe('dev-agent');
    expect(backupRef({})).toBe('verified-backup');
    expect(backupRef({ KB_CHUNK_BACKUP_REF: 'dump-2026-12-18' })).toBe('dump-2026-12-18');
  });
});
