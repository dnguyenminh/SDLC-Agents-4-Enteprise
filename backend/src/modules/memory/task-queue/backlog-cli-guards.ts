/**
 * The CLI contract of the `kb:backlog:*` scripts — the GUARDS.
 *
 * SA4E-468 (TDD §8.3). PURE logic — no I/O, no `process.exit`, no DB.
 *
 * The three APPLY conditions (TDD §8.3):
 *   1. the target database allow-list (`sa4e_db_uat`; prod `sa4e_db` only
 *      with `KB_BACKLOG_ALLOW_PROD=1`);
 *   2. `KB_BACKLOG_ALLOW_WRITE=1`;
 *   3. `KB_BACKLOG_BACKUP_VERIFIED=1`.
 *
 * Every refusal carries a machine-readable code — the scripts exit with 2.
 */

/** The outcome of a guard check. */
export interface BacklogGuardResult {
  readonly ok: boolean;
  readonly code: string | null;
  readonly reason: string | null;
}

/** The machine-readable refusal codes (TDD §8.3). */
export const BACKLOG_ERROR_CODES = {
  MODE_CONFLICT: 'KB_BACKLOG_MODE_CONFLICT',
  WRONG_DATABASE: 'KB_BACKLOG_WRONG_DATABASE',
  PROD_NOT_ALLOWED: 'KB_BACKLOG_PROD_NOT_ALLOWED',
  WRITE_NOT_ALLOWED: 'KB_BACKLOG_WRITE_NOT_ALLOWED',
  BACKUP_NOT_VERIFIED: 'KB_BACKLOG_BACKUP_NOT_VERIFIED',
  FIX_NOT_DEPLOYED: 'KB_BACKLOG_FIX_NOT_DEPLOYED',
  MIGRATION_MISSING: 'KB_BACKLOG_MIGRATION_MISSING',
  MISSING_PROJECT: 'KB_BACKLOG_PROJECT_REQUIRED',
  /**
   * SA4E-468 R7 (TDD §7.4.3) — the APPLY stopped because a collision group
   * could not be resolved safely in this pass (a group with more than 2 live
   * rows, or a REAL unique violation `23505` raised by the dedupe index).
   * The pass is ROLLED BACK and the group ids are reported for a manual triage.
   */
  DUPLICATE_RESOLUTION_PENDING: 'KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING',
  /**
   * SA4E-468 R7.1 (D33) — the probe refused to publish its report because its
   * OWN evidence was not consistent: a write survived the probe (the counts or
   * the hashes of the probed rows moved) ⇒ the report would be FALSE evidence
   * ⇒ the run is REFUSED instead of publishing a report.
   */
  PROBE_WRITE_LEAK: 'KB_BACKLOG_PROBE_WRITE_LEAK',
  REFUSED: 'KB_BACKLOG_REFUSED',
} as const;

/** The UAT database — the default (and the only writable target by default). */
export const UAT_DATABASE = 'sa4e_db_uat';

/** The prod database — writable only with `KB_BACKLOG_ALLOW_PROD=1` AND the other two guards. */
export const PROD_DATABASE = 'sa4e_db';

/** A passing guard. */
const PASS: BacklogGuardResult = { ok: true, code: null, reason: null };

/** Build a failing guard. */
function fail(code: string, reason: string): BacklogGuardResult {
  return { ok: false, code, reason };
}

/** The target database of a run (the env var, default UAT). */
export function backlogTargetDatabase(env: Record<string, string | undefined>): string {
  return (env.KB_BACKLOG_TARGET_DB ?? '').trim() || UAT_DATABASE;
}

/**
 * The target-database guard (condition 1 of §8.3).
 *
 * `sa4e_db_uat` is always allowed; `sa4e_db` (prod) needs
 * `KB_BACKLOG_ALLOW_PROD=1`; every other name is refused.
 *
 * When `KB_BACKLOG_TARGET_DB` is set EXPLICITLY it must match the measured
 * database — the guard never trusts the name in the connection string, it
 * compares the INTENT with the MEASURED reality.
 */
export function checkBacklogTargetDatabase(
  env: Record<string, string | undefined>,
  measuredDb: string,
): BacklogGuardResult {
  if (measuredDb !== UAT_DATABASE) {
    if (measuredDb !== PROD_DATABASE) {
      return fail(BACKLOG_ERROR_CODES.WRONG_DATABASE,
        `unexpected database '${measuredDb}' — it is not in the allow-list (${UAT_DATABASE}, ${PROD_DATABASE})`);
    }
    if ((env.KB_BACKLOG_ALLOW_PROD ?? '') !== '1') {
      return fail(BACKLOG_ERROR_CODES.PROD_NOT_ALLOWED,
        `prod requires KB_BACKLOG_ALLOW_PROD=1 (measured ${PROD_DATABASE})`);
    }
  }
  const explicitTarget = (env.KB_BACKLOG_TARGET_DB ?? '').trim();
  if (explicitTarget && explicitTarget !== measuredDb) {
    return fail(BACKLOG_ERROR_CODES.WRONG_DATABASE,
      `wrong database: expected ${explicitTarget}, connected to ${measuredDb}`);
  }
  return PASS;
}

/** The write guard + the backup guard (conditions 2 and 3 of §8.3). */
export function checkBacklogWriteGuards(
  env: Record<string, string | undefined>,
): BacklogGuardResult {
  if ((env.KB_BACKLOG_ALLOW_WRITE ?? '') !== '1') {
    return fail(BACKLOG_ERROR_CODES.WRITE_NOT_ALLOWED,
      'writes are not allowed: set KB_BACKLOG_ALLOW_WRITE=1');
  }
  if ((env.KB_BACKLOG_BACKUP_VERIFIED ?? '') !== '1') {
    return fail(BACKLOG_ERROR_CODES.BACKUP_NOT_VERIFIED,
      'the backup is not verified: set KB_BACKLOG_BACKUP_VERIFIED=1 after a verified dump');
  }
  return PASS;
}
