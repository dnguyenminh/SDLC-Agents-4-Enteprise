/**
 * The target-version selector of the controlled chunk migration CLI —
 * SA4E-461 Wave 2 (TDD §4.1, DPG §4.1).
 *
 * PURE logic — no I/O. The Wave 1 CLI defaults to version 10; Wave 2 selects
 * version 20 (`add_knowledge_chunk_project_id`) with `KB_CHUNK_TARGET_VERSION=20`.
 * An unknown version is a guard refusal (ZERO writes).
 */
import { CLI_ERROR_CODES } from './cli-error-codes.js';

/** The Wave 1 controlled version (default target). */
export const VERSION_10 = 10;

/** The Wave 2 controlled version — `project_id` predicate on chunk vectors. */
export const VERSION_20 = 20;

/** The ledger names of the controlled versions. */
export const VERSION_10_NAME = 'add_knowledge_chunk';
export const VERSION_20_NAME = 'add_knowledge_chunk_project_id';

/** The environment variable that selects the target version. */
export const TARGET_VERSION_ENV_VAR = 'KB_CHUNK_TARGET_VERSION';

/** The outcome of the version resolution. */
export interface TargetVersionResolution {
  readonly ok: boolean;
  readonly version: number | null;
  readonly name: string | null;
  readonly code: string | null;
  readonly reason: string | null;
}

/** A passing resolution. */
function pass(version: number, name: string): TargetVersionResolution {
  return { ok: true, version, name, code: null, reason: null };
}

/** A failing resolution — a guard refusal (ZERO writes). */
function fail(reason: string): TargetVersionResolution {
  return { ok: false, version: null, name: null, code: CLI_ERROR_CODES.TARGET_VERSION_INVALID, reason };
}

/**
 * Resolve the target version of a run.
 *
 * Unset/empty => version 10 (the Wave 1 default — backward compatible).
 * `10`/`20` => that version. Anything else => refusal.
 */
export function resolveTargetVersion(
  env: Record<string, string | undefined>,
): TargetVersionResolution {
  const raw = (env[TARGET_VERSION_ENV_VAR] ?? '').trim();
  if (raw === '' ) return pass(VERSION_10, VERSION_10_NAME);
  if (raw === '10') return pass(VERSION_10, VERSION_10_NAME);
  if (raw === '20') return pass(VERSION_20, VERSION_20_NAME);
  return fail(`unknown ${TARGET_VERSION_ENV_VAR} '${raw}' — supported versions: 10, 20`);
}
