/**
 * The CLI contract of the controlled chunk migration — SA4E-460 / C2.
 *
 * TDD §3.6. PURE logic — no I/O, no `process.exit`, no database. The CLI and
 * its unit tests consume the same resolution, so a transcript can never
 * disagree with the behaviour.
 *
 * The modes are FIXED by the three npm aliases:
 *   kb:chunk:migrate:plan   -> --plan
 *   kb:chunk:migrate:apply  -> --apply
 *   kb:chunk:migrate:verify -> --verify
 */

import { CLI_ERROR_CODES } from './cli-error-codes.js';

/** The resolved mode of a run. */
export type ChunkMode = 'PLAN' | 'APPLY' | 'VERIFY';

/** The UAT database — the default (and the only writable target by default). */
export const UAT_DATABASE = 'sa4e_db_uat';

/** The prod database — writable only with `KB_CHUNK_ALLOW_PROD=1`. */
export const PROD_DATABASE = 'sa4e_db';

/**
 * The test-stack database (SA4E-461 Wave 2 — `docker-compose.test.yml`,
 * compose project `sa4e-test`, port 5433). DEV migration verification runs
 * here; it is NOT a production target (the write guards still apply).
 */
export const TEST_DATABASE = 'sa4e_db_test';

/** The environment variables the contract reads. */
export const CONTRACT_ENV_VARS = [
  'KB_CHUNK_MODE',
  'KB_CHUNK_TARGET_DB',
  'KB_CHUNK_ALLOW_WRITE',
  'KB_CHUNK_ALLOW_PROD',
  'KB_CHUNK_BACKUP_VERIFIED',
  'KB_CHUNK_APPLIED_BY',
  'KB_CHUNK_BACKUP_REF',
] as const;

/** The outcome of a guard check. */
export interface GuardResult {
  readonly ok: boolean;
  readonly code: string | null;
  readonly reason: string | null;
}

/** The outcome of the mode resolution. */
export interface ModeResolution {
  readonly mode: ChunkMode | null;
  readonly conflict: boolean;
  readonly reason: string | null;
}

/** A passing guard. */
const PASS: GuardResult = { ok: true, code: null, reason: null };

/** Build a failing guard. */
function fail(code: string, reason: string): GuardResult {
  return { ok: false, code, reason };
}

/** The mode flags of the contract. */
const MODE_FLAGS: Record<string, ChunkMode> = {
  '--plan': 'PLAN',
  '--apply': 'APPLY',
  '--verify': 'VERIFY',
};

/**
 * Resolve the mode of a run.
 *
 * The flag (K3) and the env var (K2) must AGREE: a conflict is refused, the
 * script never silently picks one.
 */
export function resolveMode(
  argv: readonly string[],
  env: Record<string, string | undefined>,
): ModeResolution {
  const flags = argv.map((arg) => MODE_FLAGS[arg]).filter(Boolean) as ChunkMode[];
  const distinct = [...new Set(flags)];
  if (distinct.length > 1) {
    return conflict(`conflicting mode flags: ${distinct.join(', ')}`);
  }
  const raw = (env.KB_CHUNK_MODE ?? '').trim().toUpperCase();
  const envMode = raw === 'PLAN' || raw === 'APPLY' || raw === 'VERIFY' ? raw : null;
  if (raw && !envMode) return conflict(`unknown KB_CHUNK_MODE '${raw}'`);
  const flag = distinct[0] ?? null;
  if (flag && envMode && flag !== envMode) {
    return conflict(`mode conflict: the flag (${flag}) contradicts KB_CHUNK_MODE=${envMode}`);
  }
  const mode = flag ?? envMode;
  if (!mode) return conflict('one mode is required: --plan, --apply or --verify');
  return { mode, conflict: false, reason: null };
}

/** A conflicting mode resolution. */
function conflict(reason: string): ModeResolution {
  return { mode: null, conflict: true, reason };
}

/** The target database of a run (the env var, default UAT). */
export function targetDatabase(env: Record<string, string | undefined>): string {
  return (env.KB_CHUNK_TARGET_DB ?? '').trim() || UAT_DATABASE;
}

/**
 * The target-database guard.
 *
 * `sa4e_db` (prod) needs `KB_CHUNK_ALLOW_PROD=1`; every other name than the
 * expected target is refused with `KB_CHUNK_WRONG_DATABASE`.
 */
export function checkTargetDatabase(
  env: Record<string, string | undefined>,
  measuredDb: string,
): GuardResult {
  if (measuredDb === PROD_DATABASE && (env.KB_CHUNK_ALLOW_PROD ?? '') !== '1') {
    return fail(CLI_ERROR_CODES.PROD_NOT_ALLOWED,
      `prod requires KB_CHUNK_ALLOW_PROD=1 (measured ${PROD_DATABASE})`);
  }
  const target = targetDatabase(env);
  if (measuredDb !== target) {
    return fail(CLI_ERROR_CODES.WRONG_DATABASE,
      `wrong database: expected ${target}, connected to ${measuredDb}`);
  }
  // SA4E-461 Wave 2: the test-stack database joins the allow-list so DEV can
  // verify migration 020 against `sa4e-test` (the write guards still apply).
  if (measuredDb !== UAT_DATABASE && measuredDb !== PROD_DATABASE && measuredDb !== TEST_DATABASE) {
    return fail(CLI_ERROR_CODES.WRONG_DATABASE,
      `unexpected database '${measuredDb}' — it is not in the allow-list`);
  }
  return PASS;
}

/** The write guard + the backup guard (both are required for APPLY). */
export function checkWriteGuards(
  env: Record<string, string | undefined>,
): GuardResult {
  if ((env.KB_CHUNK_ALLOW_WRITE ?? '') !== '1') {
    return fail(CLI_ERROR_CODES.WRITE_NOT_ALLOWED,
      'writes are not allowed: set KB_CHUNK_ALLOW_WRITE=1');
  }
  if ((env.KB_CHUNK_BACKUP_VERIFIED ?? '') !== '1') {
    return fail(CLI_ERROR_CODES.BACKUP_NOT_VERIFIED,
      'the backup is not verified: set KB_CHUNK_BACKUP_VERIFIED=1 after a verified dump');
  }
  return PASS;
}

/**
 * The controlled-migration guard — the memory module must NEVER import a
 * controlled migration (009 / 010) outside the controlled registry.
 *
 * TDD §4.6: the controlled apply refuses when the memory module still reaches
 * a controlled migration (the refusal is a ZERO-WRITE refusal).
 *
 * The DDL helpers (`009-pending-task-backlog-ddl.js`,
 * `010-add-knowledge-chunk-ddl.js`) are NOT controlled migrations — the boot
 * path reconciles them READ-ONLY, so importing them is allowed.
 */
export function checkBootPathReadOnly(source: string): GuardResult {
  const found = FORBIDDEN_CONTROLLED_IMPORTS.find((pattern) => pattern.test(source));
  if (found) {
    return fail(CLI_ERROR_CODES.BOOT_AUTO_APPLY_DETECTED,
      `the memory module imports a controlled migration (${found.source})`);
  }
  return PASS;
}

/** The imports of the controlled migrations — the forbidden set of the scan. */
const FORBIDDEN_CONTROLLED_IMPORTS = [
  /['"][^'"]*009-pending-task-backlog\.js['"]/,
  /['"][^'"]*010-add-knowledge-chunk\.js['"]/,
  // SA4E-461 Wave 2 — version 20 is CONTROLLED-ONLY like 009/010 (TDD §4.4).
  // The DDL helper (`...-project-id-ddl.js`) stays importable: the boot path
  // reconciles it READ-ONLY.
  /['"][^'"]*020-add-knowledge-chunk-project-id\.js['"]/,
  /\brunControlledMigration\b/,
];

/** The actor that applies the version (the ledger `applied_by`). */
export function appliedBy(env: Record<string, string | undefined>): string {
  return (env.KB_CHUNK_APPLIED_BY ?? '').trim() || 'chunk-cli';
}

/** The reference of the verified backup (the ledger `backup_ref`). */
export function backupRef(env: Record<string, string | undefined>): string {
  return (env.KB_CHUNK_BACKUP_REF ?? '').trim() || 'verified-backup';
}
