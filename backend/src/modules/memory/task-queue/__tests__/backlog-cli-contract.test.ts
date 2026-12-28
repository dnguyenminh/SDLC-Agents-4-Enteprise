/**
 * SA4E-468 — the CLI contract of the `kb:backlog:*` scripts (TDD §8.3, §11.4).
 *
 * Traces: the three mode channels (the alias flag / the env var / the direct
 * flag), the mode-conflict refusal (exit 2, ZERO writes), the three
 * simultaneous APPLY conditions, the prod guard and the self-proving header
 * (the FIRST stdout line).
 */
import { describe, it, expect } from 'vitest';
import {
  BACKLOG_ERROR_CODES,
  PROD_DATABASE,
  UAT_DATABASE,
  argvModeSignal,
  backlogEnvInt,
  backlogProject,
  backlogTargetDatabase,
  backlogTaskTypes,
  buildBacklogHeader,
  checkBacklogReadOnlyMode,
  checkBacklogTargetDatabase,
  checkBacklogWriteGuards,
  envModeSignal,
  resolveBacklogMode,
} from '../backlog-cli-contract.js';

describe('the mode channels (TDD §8.3)', () => {
  it('defaults to PLAN — a run never writes by accident', () => {
    const resolution = resolveBacklogMode([], {});
    expect(resolution).toMatchObject({ mode: 'PLAN', conflict: false, signal: 'default' });
  });

  it('reads the APPLY signal from the alias flag', () => {
    expect(argvModeSignal(['--apply'])).toBe('APPLY');
    expect(argvModeSignal(['--dry-run'])).toBe('PLAN');
    expect(argvModeSignal([])).toBeNull();
    expect(resolveBacklogMode(['--apply'], {}).mode).toBe('APPLY');
  });

  it('reads the APPLY signal from the env var', () => {
    expect(envModeSignal({ KB_BACKLOG_MODE: 'apply' })).toBe('APPLY');
    expect(envModeSignal({ KB_BACKLOG_MODE: 'PLAN' })).toBe('PLAN');
    expect(envModeSignal({ KB_BACKLOG_MODE: 'nonsense' })).toBeNull();
    expect(resolveBacklogMode([], { KB_BACKLOG_MODE: 'apply' }).mode).toBe('APPLY');
  });

  it('REFUSES a conflict — it never silently picks one', () => {
    const resolution = resolveBacklogMode(['--apply'], { KB_BACKLOG_MODE: 'plan' });
    expect(resolution.conflict).toBe(true);
    expect(resolution.reason).toContain('mode conflict');
  });

  it('accepts a conflict-free repetition of the same signal', () => {
    const resolution = resolveBacklogMode(['--apply'], { KB_BACKLOG_MODE: 'apply' });
    expect(resolution.conflict).toBe(false);
    expect(resolution.mode).toBe('APPLY');
  });
});

describe('the target-database guard', () => {
  it('allows the UAT database by default', () => {
    expect(checkBacklogTargetDatabase({}, UAT_DATABASE).ok).toBe(true);
  });

  it('REFUSES prod without KB_BACKLOG_ALLOW_PROD=1', () => {
    const result = checkBacklogTargetDatabase({}, PROD_DATABASE);
    expect(result.ok).toBe(false);
    expect(result.code).toBe(BACKLOG_ERROR_CODES.PROD_NOT_ALLOWED);
  });

  it('allows prod WITH the flag', () => {
    expect(checkBacklogTargetDatabase({ KB_BACKLOG_ALLOW_PROD: '1' }, PROD_DATABASE).ok).toBe(true);
  });

  it('accepts any database name when no conflicting explicit target is set', () => {
    expect(checkBacklogTargetDatabase({}, 'postgres').ok).toBe(true);
    expect(checkBacklogTargetDatabase({}, 'sdlc').ok).toBe(true);
  });

  it('REFUSES a mismatch between the target and the measured database', () => {
    // The prod flag is set ⇒ the prod guard passes and the INTENT check runs.
    const result = checkBacklogTargetDatabase(
      { KB_BACKLOG_TARGET_DB: UAT_DATABASE, KB_BACKLOG_ALLOW_PROD: '1' }, PROD_DATABASE,
    );
    expect(result.ok).toBe(false);
    expect(result.code).toBe(BACKLOG_ERROR_CODES.WRONG_DATABASE);
  });

  it('defaults the target to the UAT database', () => {
    expect(backlogTargetDatabase({})).toBe(UAT_DATABASE);
    expect(backlogTargetDatabase({ KB_BACKLOG_TARGET_DB: 'other' })).toBe('other');
  });
});

describe('the write guards (TDD §8.3 — the THREE simultaneous conditions)', () => {
  it('refuses the write without KB_BACKLOG_ALLOW_WRITE=1', () => {
    const result = checkBacklogWriteGuards({});
    expect(result.ok).toBe(false);
    expect(result.code).toBe(BACKLOG_ERROR_CODES.WRITE_NOT_ALLOWED);
  });

  it('refuses the write without KB_BACKLOG_BACKUP_VERIFIED=1', () => {
    const result = checkBacklogWriteGuards({ KB_BACKLOG_ALLOW_WRITE: '1' });
    expect(result.ok).toBe(false);
    expect(result.code).toBe(BACKLOG_ERROR_CODES.BACKUP_NOT_VERIFIED);
  });

  it('allows the write when BOTH guards are set', () => {
    const result = checkBacklogWriteGuards({
      KB_BACKLOG_ALLOW_WRITE: '1', KB_BACKLOG_BACKUP_VERIFIED: '1',
    });
    expect(result.ok).toBe(true);
  });
});

describe('the read-only mode (kb:backlog:metrics)', () => {
  it('is fixed to PLAN', () => {
    expect(checkBacklogReadOnlyMode([], {}).ok).toBe(true);
  });

  it('refuses an APPLY signal with the mode-conflict code', () => {
    const result = checkBacklogReadOnlyMode([], { KB_BACKLOG_MODE: 'apply' });
    expect(result.ok).toBe(false);
    expect(result.code).toBe(BACKLOG_ERROR_CODES.MODE_CONFLICT);
  });
});

describe('the self-proving header (the FIRST stdout line)', () => {
  it('carries the argv, the env and the mode', () => {
    const header = buildBacklogHeader(['--apply'], { KB_BACKLOG_MODE: 'apply' }, 'APPLY');
    expect(header.startsWith('argv: [')).toBe(true);
    expect(header).toContain('"--apply"');
    expect(header).toContain('KB_BACKLOG_MODE=apply');
    expect(header.endsWith('· mode: APPLY')).toBe(true);
  });

  it('renders a missing env var as a dash', () => {
    const header = buildBacklogHeader([], {}, 'PLAN');
    expect(header).toContain('KB_BACKLOG_MODE=-');
    expect(header.endsWith('· mode: PLAN')).toBe(true);
  });
});

describe('the env knobs', () => {
  it('parses a positive integer with a fallback', () => {
    expect(backlogEnvInt({ KB_BACKLOG_LIMIT: '25' }, 'KB_BACKLOG_LIMIT', 500)).toBe(25);
    expect(backlogEnvInt({}, 'KB_BACKLOG_LIMIT', 500)).toBe(500);
    expect(backlogEnvInt({ KB_BACKLOG_LIMIT: 'abc' }, 'KB_BACKLOG_LIMIT', 500)).toBe(500);
  });

  it('reads the project scope', () => {
    expect(backlogProject({ KB_BACKLOG_PROJECT: ' proj-A ' })).toBe('proj-A');
    expect(backlogProject({})).toBe('');
  });

  it('reads the task-type scope', () => {
    expect(backlogTaskTypes({ KB_BACKLOG_TASK_TYPE: 'CODE_ENRICHMENT, TAG_ENRICHMENT' }))
      .toEqual(['CODE_ENRICHMENT', 'TAG_ENRICHMENT']);
    expect(backlogTaskTypes({})).toEqual([]);
  });
});
