/**
 * The CLI contract of the `kb:backlog:*` scripts — SA4E-468 (TDD §8.3, §11.4).
 *
 * PURE logic — no I/O, no `process.exit`, no DB. Every script consumes the
 * same resolution, so a transcript can never disagree with the behaviour.
 *
 * The facade re-exports the two split modules (the 200-line gate — BR-18):
 *   - `backlog-cli-modes.ts`  — the mode channels (the alias flag / the env
 *     var / the direct flag) + the mode conflict;
 *   - `backlog-cli-guards.ts` — the target-database / write / backup guards.
 */
import {
  argvModeSignal, envModeSignal,
} from './backlog-cli-modes.js';
import type { BacklogGuardResult } from './backlog-cli-guards.js';

export {
  argvModeSignal, envModeSignal, resolveBacklogMode,
} from './backlog-cli-modes.js';
export {
  BACKLOG_ERROR_CODES, PROD_DATABASE, UAT_DATABASE,
  backlogTargetDatabase, checkBacklogTargetDatabase, checkBacklogWriteGuards,
} from './backlog-cli-guards.js';
export type { BacklogMode, BacklogModeResolution } from './backlog-cli-modes.js';
export type { BacklogGuardResult } from './backlog-cli-guards.js';

/** The environment variables the contract reads. */
export const BACKLOG_ENV_VARS = [
  'KB_BACKLOG_MODE',
  'KB_BACKLOG_TARGET_DB',
  'KB_BACKLOG_ALLOW_WRITE',
  'KB_BACKLOG_ALLOW_PROD',
  'KB_BACKLOG_BACKUP_VERIFIED',
  'KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW',
  'KB_BACKLOG_LIMIT',
  'KB_BACKLOG_BATCH_SIZE',
  'KB_BACKLOG_CONCURRENCY',
  'KB_BACKLOG_TASK_TYPE',
  'KB_BACKLOG_PROJECT',
] as const;

/**
 * The marker of the overflow fix the CLI REQUIRES (SA4E-468 fix batch R1).
 *
 * It is pinned HERE (and not read from the estimator module) so the check is
 * not a tautology: the script refuses to run when the estimator version drifts
 * away from the one this CLI was designed for.
 */
export const REQUIRED_TOKEN_ESTIMATOR_VERSION = 'sa4e-468/3.0/0.85';

/**
 * R1 — the `context_overflow` knob. DEFAULT OFF.
 *
 * The `context_overflow` rows are re-queued ONLY when the operator sets
 * `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW=1` — they need the conservative
 * estimator (3.0 chars/token) to be DEPLOYED in the RUNNING backend, and the
 * CLI cannot prove that (the running instance may still be the old build).
 * The knob is the operator's explicit acknowledgement.
 */
export function backlogAllowContextOverflow(
  env: Record<string, string | undefined>,
): boolean {
  return (env.KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW ?? '').trim() === '1';
}

/** The reason reported when the `context_overflow` rows are NOT re-queued. */
export const CONTEXT_OVERFLOW_SKIPPED_REASON =
  'the context_overflow rows are NOT re-queued: the conservative token estimator '
  + '(3.0 chars/token) must be DEPLOYED in the RUNNING backend first — set '
  + 'KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW=1 to acknowledge that and include them';

/** The warning printed when the knob IS set. */
export const CONTEXT_OVERFLOW_ENABLED_WARNING =
  'KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW=1 — the context_overflow rows WILL be re-queued. '
  + 'This REQUIRES the conservative token estimator (3.0 chars/token, marker '
  + `${REQUIRED_TOKEN_ESTIMATOR_VERSION}) to be DEPLOYED in the RUNNING backend `
  + '(the worker instance must have been restarted with the new build); with the old '
  + 'estimator (/4) the very same failures will be reproduced.';


/**
 * The read-only guard: `kb:backlog:metrics` is mode-fixed to PLAN — an apply
 * signal is refused with exit code 2 and `KB_BACKLOG_MODE_CONFLICT` (TDD §11.4).
 */
export function checkBacklogReadOnlyMode(
  argv: readonly string[],
  env: Record<string, string | undefined>,
): BacklogGuardResult {
  if (envModeSignal(env) === 'APPLY' || argvModeSignal(argv) === 'APPLY') {
    return {
      ok: false,
      code: 'KB_BACKLOG_MODE_CONFLICT',
      reason: 'mode conflict: this command is read-only and its mode is fixed to PLAN',
    };
  }
  return { ok: true, code: null, reason: null };
}

/** The self-proving header (TDD §8.3) — the FIRST line of every script. */
export function buildBacklogHeader(
  argv: readonly string[],
  env: Record<string, string | undefined>,
  mode: 'PLAN' | 'APPLY',
): string {
  const envPart = BACKLOG_ENV_VARS.map((name) => `${name}=${env[name] ?? '-'}`).join(' ');
  return `argv: [${argv.map((a) => `"${a}"`).join(', ')}] · env: ${envPart} · mode: ${mode}`;
}

/** Parse a positive integer env knob; `fallback` when absent or invalid. */
export function backlogEnvInt(
  env: Record<string, string | undefined>,
  name: string,
  fallback: number,
): number {
  const raw = (env[name] ?? '').trim();
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

/** The project scope of a run — REQUIRED for every mutation (TDD §8.3). */
export function backlogProject(env: Record<string, string | undefined>): string {
  return (env.KB_BACKLOG_PROJECT ?? '').trim();
}

/** The task-type scope of a run — the env knob of `--task-type`. */
export function backlogTaskTypes(env: Record<string, string | undefined>): string[] {
  const raw = (env.KB_BACKLOG_TASK_TYPE ?? '').trim();
  if (!raw) return [];
  return raw.split(',').map((type) => type.trim()).filter((type) => type.length > 0);
}
