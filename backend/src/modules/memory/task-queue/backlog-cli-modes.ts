/**
 * The CLI contract of the `kb:backlog:*` scripts — the MODE channels.
 *
 * SA4E-468 (TDD §8.3, §11.4). PURE logic — no I/O, no `process.exit`, no DB.
 *
 * The three channels (TDD §8.3):
 *   K1 — the `package.json` alias (the flag lives INSIDE the script string —
 *        `npm run x -- --flag` swallows the flag on npm >= 11.12.0);
 *   K2 — the env var (`KB_BACKLOG_MODE`);
 *   K3 — a direct command-line flag (`--apply`, only when `node`/`tsx` is
 *        invoked directly).
 *
 * The names mirror SA4E-467 (`KB_VECTOR_*` → `KB_BACKLOG_*`) — the same
 * shape, a different namespace.
 */

/** The resolved mode of a script run. */
export type BacklogMode = 'PLAN' | 'APPLY';

/** The outcome of a resolution — `conflict` means the script must refuse. */
export interface BacklogModeResolution {
  readonly mode: BacklogMode;
  readonly conflict: boolean;
  readonly reason: string | null;
  readonly signal: 'flag' | 'env' | 'default';
}

/** The explicit mode signal carried by argv (K3) — `null` when absent. */
export function argvModeSignal(argv: readonly string[]): BacklogMode | null {
  if (argv.includes('--apply')) return 'APPLY';
  if (argv.includes('--dry-run')) return 'PLAN';
  return null;
}

/** The mode signal carried by the environment (K2) — `null` when absent. */
export function envModeSignal(env: Record<string, string | undefined>): BacklogMode | null {
  const raw = (env.KB_BACKLOG_MODE ?? '').trim().toLowerCase();
  if (raw === 'apply') return 'APPLY';
  if (raw === 'plan') return 'PLAN';
  return null;
}

/**
 * Resolve the mode of a run.
 *
 * The mode is APPLY only when an explicit signal is present. When the flag
 * and the env var CONFLICT the run is refused — the script never silently
 * picks one (TDD §8.3).
 */
export function resolveBacklogMode(
  argv: readonly string[],
  env: Record<string, string | undefined>,
): BacklogModeResolution {
  const flag = argvModeSignal(argv);
  const fromEnv = envModeSignal(env);
  if (flag && fromEnv && flag !== fromEnv) {
    return {
      mode: 'PLAN',
      conflict: true,
      reason: `mode conflict: the command-line signal (${flag}) contradicts KB_BACKLOG_MODE=${env.KB_BACKLOG_MODE}`,
      signal: 'flag',
    };
  }
  if (flag) return { mode: flag, conflict: false, reason: null, signal: 'flag' };
  if (fromEnv) return { mode: fromEnv, conflict: false, reason: null, signal: 'env' };
  return { mode: 'PLAN', conflict: false, reason: null, signal: 'default' };
}
