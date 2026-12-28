/**
 * The CLI contract — SA4E-467 unit tests (TDD §13.6 / §4.8).
 *
 * The mode resolution, the header builder and the APPLY guards are PURE
 * functions: a transcript can never disagree with the behaviour because both
 * are produced by the same code.
 */
import { describe, it, expect } from 'vitest';
import {
  buildHeader,
  checkReadOnlyMode,
  checkSubModeExclusion,
  checkTargetDatabase,
  checkWriteGuards,
  CLI_ERROR_CODES,
  resolveMode,
  targetDatabase,
} from '../cli-contract.js';

describe('SA4E-467 mode resolution', () => {
  it('defaults to PLAN when there is no flag and no env var', () => {
    const resolution = resolveMode([], {});
    expect(resolution.mode).toBe('PLAN');
    expect(resolution.signal).toBe('default');
    expect(resolution.conflict).toBe(false);
  });

  it('resolves APPLY from the --apply flag (the package.json alias)', () => {
    const resolution = resolveMode(['--apply'], {});
    expect(resolution.mode).toBe('APPLY');
    expect(resolution.signal).toBe('flag');
  });

  it('resolves APPLY from KB_VECTOR_MODE=apply', () => {
    const resolution = resolveMode([], { KB_VECTOR_MODE: 'apply' });
    expect(resolution.mode).toBe('APPLY');
    expect(resolution.signal).toBe('env');
  });

  it('refuses a conflict between the flag and the env var', () => {
    const resolution = resolveMode(['--apply'], { KB_VECTOR_MODE: 'plan' });
    expect(resolution.conflict).toBe(true);
    expect(resolution.reason).toContain('KB_VECTOR_MODE');
  });

  it('never treats npm_config_apply as an authority', () => {
    const resolution = resolveMode([], { npm_config_apply: 'true' });
    expect(resolution.mode).toBe('PLAN');
  });
});

describe('SA4E-467 the self-proving header', () => {
  it('renders argv, the env contract vars and the mode', () => {
    const header = buildHeader(['--apply'], {
      KB_VECTOR_MODE: 'apply',
      KB_VECTOR_TARGET_DB: 'sa4e_db_uat',
      KB_VECTOR_ALLOW_WRITE: '1',
    }, 'APPLY');
    expect(header.startsWith('argv: ["--apply"] · env: ')).toBe(true);
    expect(header).toContain('KB_VECTOR_MODE=apply');
    expect(header).toContain('KB_VECTOR_TARGET_DB=sa4e_db_uat');
    expect(header).toContain('KB_VECTOR_ALLOW_WRITE=1');
    expect(header).toContain('KB_VECTOR_ALLOW_PROD=-');
    expect(header).toContain('KB_VECTOR_BACKUP_VERIFIED=-');
    expect(header.endsWith('· mode: APPLY')).toBe(true);
  });
});

describe('SA4E-467 the APPLY conditions', () => {
  it('refuses when the write guard is missing', () => {
    const guard = checkWriteGuards({ KB_VECTOR_BACKUP_VERIFIED: '1' });
    expect(guard.ok).toBe(false);
    expect(guard.code).toBe(CLI_ERROR_CODES.WRITE_NOT_ALLOWED);
  });

  it('refuses when the backup guard is missing', () => {
    const guard = checkWriteGuards({ KB_VECTOR_ALLOW_WRITE: '1' });
    expect(guard.ok).toBe(false);
    expect(guard.code).toBe(CLI_ERROR_CODES.BACKUP_NOT_VERIFIED);
  });

  it('passes when both guards are present', () => {
    const guard = checkWriteGuards({ KB_VECTOR_ALLOW_WRITE: '1', KB_VECTOR_BACKUP_VERIFIED: '1' });
    expect(guard.ok).toBe(true);
  });

  it('allows any database matching target and refuses a mismatch', () => {
    expect(checkTargetDatabase({}, 'sa4e_db_uat').ok).toBe(true);
    expect(checkTargetDatabase({ KB_VECTOR_TARGET_DB: 'sdlc' }, 'sdlc').ok).toBe(true);
    const refused = checkTargetDatabase({}, 'sa4e_db_other');
    expect(refused.ok).toBe(false);
    expect(refused.code).toBe(CLI_ERROR_CODES.WRONG_DATABASE);
  });

  it('refuses prod without KB_VECTOR_ALLOW_PROD=1', () => {
    const refused = checkTargetDatabase({}, 'sa4e_db');
    expect(refused.ok).toBe(false);
    expect(refused.code).toBe(CLI_ERROR_CODES.PROD_NOT_ALLOWED);
  });

  it('allows prod with KB_VECTOR_ALLOW_PROD=1 and the prod target', () => {
    const allowed = checkTargetDatabase(
      { KB_VECTOR_TARGET_DB: 'sa4e_db', KB_VECTOR_ALLOW_PROD: '1' }, 'sa4e_db');
    expect(allowed.ok).toBe(true);
  });

  it('refuses prod when the target still points at the UAT (FV-13)', () => {
    const refused = checkTargetDatabase({ KB_VECTOR_TARGET_DB: 'sa4e_db_uat' }, 'sa4e_db');
    expect(refused.ok).toBe(false);
    expect(refused.code).toBe(CLI_ERROR_CODES.PROD_NOT_ALLOWED);
  });

  it('refuses the UAT when the target points at prod', () => {
    const refused = checkTargetDatabase(
      { KB_VECTOR_TARGET_DB: 'sa4e_db', KB_VECTOR_ALLOW_PROD: '1' }, 'sa4e_db_uat');
    expect(refused.ok).toBe(false);
    expect(refused.code).toBe(CLI_ERROR_CODES.WRONG_DATABASE);
  });

  it('defaults the target database to the UAT', () => {
    expect(targetDatabase({})).toBe('sa4e_db_uat');
  });
});

describe('SA4E-467 the two sub-mode exclusions', () => {
  it('refuses MARK_STALE together with REQUEUE_STALE', () => {
    const guard = checkSubModeExclusion({ KB_VECTOR_MARK_STALE: '1', KB_VECTOR_REQUEUE_STALE: '1' });
    expect(guard.ok).toBe(false);
    expect(guard.code).toBe(CLI_ERROR_CODES.MODE_CONFLICT);
    expect(guard.reason).toContain('KB_VECTOR_MARK_STALE');
    expect(guard.reason).toContain('KB_VECTOR_REQUEUE_STALE');
  });

  it('allows each sub-mode alone', () => {
    expect(checkSubModeExclusion({ KB_VECTOR_MARK_STALE: '1' }).ok).toBe(true);
    expect(checkSubModeExclusion({ KB_VECTOR_REQUEUE_STALE: '1' }).ok).toBe(true);
  });

  it('refuses an apply signal on a read-only command', () => {
    const guard = checkReadOnlyMode([], { KB_VECTOR_MODE: 'apply' });
    expect(guard.ok).toBe(false);
    expect(guard.code).toBe(CLI_ERROR_CODES.MODE_CONFLICT);
  });

  it('allows a read-only command without an apply signal', () => {
    expect(checkReadOnlyMode([], {}).ok).toBe(true);
    expect(checkReadOnlyMode(['--dry-run'], {}).ok).toBe(true);
  });
});
