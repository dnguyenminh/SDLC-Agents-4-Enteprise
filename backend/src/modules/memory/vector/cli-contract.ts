/**
 * The CLI contract of the `kb:vector:*` scripts — SA4E-467 (TDD §4.8, §6.3).
 *
 * PURE logic — no I/O, no `process.exit`, no DB. Every script consumes the
 * same resolution so a transcript can never disagree with the behaviour.
 *
 * The three channels (TDD §4.8): K1 — the `package.json` alias (the flag
 * lives inside the script string); K2 — the env var (`KB_VECTOR_MODE`);
 * K3 — a direct command-line flag (`--apply`).
 *
 * `npm_config_apply` is NEVER an authority (TDD §4.8.4 / the DevOps contract).
 */

/** The resolved mode of a script run. */
export type VectorMode = 'PLAN' | 'APPLY';

/** The environment variables the contract reads. */
export const CONTRACT_ENV_VARS = [
  'KB_VECTOR_MODE',
  'KB_VECTOR_TARGET_DB',
  'KB_VECTOR_ALLOW_WRITE',
  'KB_VECTOR_ALLOW_PROD',
  'KB_VECTOR_BACKUP_VERIFIED',
] as const;

/** The machine-readable refusal codes (TDD §4.8.2.1). */
export const CLI_ERROR_CODES = {
  MODE_CONFLICT: 'KB_VECTOR_MODE_CONFLICT',
  WRONG_DATABASE: 'KB_VECTOR_WRONG_DATABASE',
  PROD_NOT_ALLOWED: 'KB_VECTOR_PROD_NOT_ALLOWED',
  WRITE_NOT_ALLOWED: 'KB_VECTOR_WRITE_NOT_ALLOWED',
  BACKUP_NOT_VERIFIED: 'KB_VECTOR_BACKUP_NOT_VERIFIED',
} as const;

/** The UAT database — the default (and the only writable target by default). */
export const UAT_DATABASE = 'sa4e_db_uat';

/** The prod database — writable only with `KB_VECTOR_ALLOW_PROD=1`. */
export const PROD_DATABASE = 'sa4e_db';

/** The outcome of a resolution — `conflict` means the script must refuse. */
export interface ModeResolution {
  readonly mode: VectorMode;
  readonly conflict: boolean;
  readonly reason: string | null;
  readonly signal: 'flag' | 'env' | 'default';
}

/** The explicit mode signal carried by argv (K3) — `null` when absent. */
export function argvModeSignal(argv: readonly string[]): VectorMode | null {
  if (argv.includes('--apply')) return 'APPLY';
  if (argv.includes('--dry-run')) return 'PLAN';
  return null;
}

/** The mode signal carried by the environment (K2) — `null` when absent. */
export function envModeSignal(env: Record<string, string | undefined>): VectorMode | null {
  const raw = (env.KB_VECTOR_MODE ?? '').trim().toLowerCase();
  if (raw === 'apply') return 'APPLY';
  if (raw === 'plan') return 'PLAN';
  return null;
}

/**
 * Resolve the mode of a run.
 *
 * The mode is APPLY only when an explicit signal is present. When the flag
 * and the env var CONFLICT the run is refused — the script never silently
 * picks one (TDD §4.8 "mode resolution inside the script").
 */
export function resolveMode(
  argv: readonly string[],
  env: Record<string, string | undefined>,
): ModeResolution {
  const flag = argvModeSignal(argv);
  const fromEnv = envModeSignal(env);
  if (flag && fromEnv && flag !== fromEnv) {
    return {
      mode: 'PLAN',
      conflict: true,
      reason: `mode conflict: the command-line signal (${flag}) contradicts KB_VECTOR_MODE=${env.KB_VECTOR_MODE}`,
      signal: 'flag',
    };
  }
  if (flag) return { mode: flag, conflict: false, reason: null, signal: 'flag' };
  if (fromEnv) return { mode: fromEnv, conflict: false, reason: null, signal: 'env' };
  return { mode: 'PLAN', conflict: false, reason: null, signal: 'default' };
}

/** The outcome of a guard check. */
export interface GuardResult {
  readonly ok: boolean;
  readonly code: string | null;
  readonly reason: string | null;
}

/** A passing guard. */
const PASS: GuardResult = { ok: true, code: null, reason: null };

/** Build a failing guard. */
function fail(code: string, reason: string): GuardResult {
  return { ok: false, code, reason };
}

/** The target database of a run (the env var, default UAT). */
export function targetDatabase(env: Record<string, string | undefined>): string {
  return (env.KB_VECTOR_TARGET_DB ?? '').trim() || UAT_DATABASE;
}
/**
 * The target-database guard (condition 1 of §4.8.2.1 P-5).
 * `sa4e_db_uat` is always allowed; `sa4e_db` (prod) needs
 * `KB_VECTOR_ALLOW_PROD=1`; every other name is refused.
 */export function checkTargetDatabase(
  env: Record<string, string | undefined>,
  measuredDb: string,
): GuardResult {
  if (measuredDb !== UAT_DATABASE) {
    if (measuredDb !== PROD_DATABASE) {
      return fail(CLI_ERROR_CODES.WRONG_DATABASE,
        `unexpected database '${measuredDb}' — it is not in the allow-list (${UAT_DATABASE}, ${PROD_DATABASE})`);
    }
    if ((env.KB_VECTOR_ALLOW_PROD ?? '') !== '1') {
      return fail(CLI_ERROR_CODES.PROD_NOT_ALLOWED,
        `prod requires KB_VECTOR_ALLOW_PROD=1 + KB_VECTOR_BACKUP_VERIFIED=1 (measured ${PROD_DATABASE})`);
    }
  }
  const target = targetDatabase(env);
  if (target !== measuredDb) {
    return fail(CLI_ERROR_CODES.WRONG_DATABASE,
      `wrong database: expected ${target}, connected to ${measuredDb}`);
  }
  return PASS;
}

/** The write guard + the backup guard (conditions 2 and 3 of §4.8.2.1 P-6). */
export function checkWriteGuards(
  env: Record<string, string | undefined>,
): GuardResult {
  if ((env.KB_VECTOR_ALLOW_WRITE ?? '') !== '1') {
    return fail(CLI_ERROR_CODES.WRITE_NOT_ALLOWED,
      'writes are not allowed: set KB_VECTOR_ALLOW_WRITE=1');
  }
  if ((env.KB_VECTOR_BACKUP_VERIFIED ?? '') !== '1') {
    return fail(CLI_ERROR_CODES.BACKUP_NOT_VERIFIED,
      'the backup is not verified: set KB_VECTOR_BACKUP_VERIFIED=1 after a verified dump');
  }
  return PASS;
}

/**
 * The mutual-exclusion guard of the two migration sub-modes (SM charter C-1):
 * `KB_VECTOR_MARK_STALE=1` AND `KB_VECTOR_REQUEUE_STALE=1` ⇒ refuse.
 */
export function checkSubModeExclusion(
  env: Record<string, string | undefined>,
): GuardResult {
  const mark = (env.KB_VECTOR_MARK_STALE ?? '') === '1';
  const requeue = (env.KB_VECTOR_REQUEUE_STALE ?? '') === '1';
  if (mark && requeue) {
    return fail(CLI_ERROR_CODES.MODE_CONFLICT,
      'mode conflict: KB_VECTOR_MARK_STALE and KB_VECTOR_REQUEUE_STALE are mutually exclusive');
  }
  return PASS;
}

/** The read-only guard: `verify` / `verify:drift` / `benchmark:plan` are
 * mode-fixed to PLAN — an apply signal is refused (TDD §4.8.2, C-3). */
export function checkReadOnlyMode(
  argv: readonly string[],
  env: Record<string, string | undefined>,
): GuardResult {
  if (envModeSignal(env) === 'APPLY' || argvModeSignal(argv) === 'APPLY') {
    return fail(CLI_ERROR_CODES.MODE_CONFLICT,
      'mode conflict: this command is read-only and its mode is fixed to PLAN');
  }
  return PASS;
}

/** The self-proving header (TDD §4.8) — the FIRST line of every script. */
export function buildHeader(
  argv: readonly string[],
  env: Record<string, string | undefined>,
  mode: VectorMode,
): string {
  const envPart = CONTRACT_ENV_VARS.map((name) => `${name}=${env[name] ?? '-'}`).join(' ');
  return `argv: [${argv.map((a) => `"${a}"`).join(', ')}] · env: ${envPart} · mode: ${mode}`;
}

/** Parse a positive integer env knob; `fallback` when absent or invalid. */
export function envInt(
  env: Record<string, string | undefined>,
  name: string,
  fallback: number,
): number {
  const raw = (env[name] ?? '').trim();
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}
