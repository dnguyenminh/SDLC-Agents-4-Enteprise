/**
 * SA4E-445 fix #7 — the scope claim of a spawned worker.
 *
 * A scope has AT MOST ONE live owner: the claim happens BEFORE the tab
 * exists, so a duplicate scope never creates a tab (UAT 2026-11-27: qa R1 and
 * qa R2 reviewed e2e/src concurrently for 36 minutes).
 *
 * Both spawn paths claim here — the single spawn (peer_spawn_tab) and the
 * parallel spawn (peer_spawn_parallel).
 *
 * SA4E-445 U5 (UAT 2026-11-28): the model often omits `scope` and only writes
 * the area in `title`/`task` (`"security-agent → extension/src/auth"`). Every
 * such worker was stored with `scope: ""` — four workers became ONE
 * `duplicateScopes × 4` group and the ownership check was blind. The scope is
 * now DERIVED from the title/task when it is empty.
 */
import { claimWorkerRun, type RunClaim } from './agent-run-claim.js';
import { normalizeScopeKey } from './agent-runs.js';
import type { SpawnWorkerSpec } from './spawn-types.js';

/** The outcome of a scope claim (the caller may spawn only when `ok`). */
export type ScopeClaimResult =
  | { ok: true; runId: string; scope: string }
  | { ok: false; reason: string; scope: string };

/** Every repo-relative path inside a worker title/task (`backend/src/…`). */
const SCOPE_PATH_RE = /\b(?:backend|extension|e2e|documents|scripts)(?:\/[A-Za-z0-9_.-]+)+/g;

/** The distinct repo paths a title/task names (trailing `/` and `.` stripped). */
function namedPaths(text: string): string[] {
  const found = (text.match(SCOPE_PATH_RE) ?? []).map((p) => p.replace(/[/.]+$/, ''));
  return [...new Set(found.filter((p) => p.length > 0))];
}

/** The deepest directory shared by all paths ('' when they share no root). */
function commonAncestor(paths: string[]): string {
  const split = paths.map((p) => p.split('/'));
  const minLen = Math.min(...split.map((s) => s.length));
  const shared: string[] = [];
  // Paths are distinct, so the shared prefix is always a directory.
  for (let i = 0; i < minLen && split.every((s) => s[i] === split[0][i]); i++) shared.push(split[0][i]);
  return shared.join('/');
}

/**
 * The area covering EVERY path a title/task names.
 *
 * SA4E-445: the scope used to be the FIRST path only. A task listing
 * `backend/src/engine/db/migration-v6.ts` first and `extension/src/…` later
 * was locked to the backend dir, so the scope guard blocked the extension
 * files the coordinator itself assigned (OUT_OF_SCOPE). One path → itself;
 * several → their common ancestor; no shared root → '' (no area lock).
 */
export function scopeOfPaths(text: string): string {
  const paths = namedPaths(text);
  if (paths.length <= 1) return paths[0] ?? '';
  return commonAncestor(paths);
}

/** The scope of a worker: the explicit one, else the area its title/task names. */
export function effectiveScope(scope: string | undefined, title: string, task?: string, role?: string): string {
  const given = (scope ?? '').trim();
  if (given) return given;
  const area = scopeOfPaths(`${title ?? ''} ${task ?? ''}`);
  if (area) return area;
  const named = (title ?? '').trim();
  // A title that is only the role carries no area information — using it as
  // the scope would make two `dev-agent` workers of DIFFERENT tasks collide
  // as duplicates (UAT 2026-11-28: four workers shared `scope: ""`).
  return named && named !== (role ?? '').trim() ? named : '';
}

/** Map a run claim onto a scope claim (a refusal keeps the normalised scope). */
function claimResult(claim: RunClaim, scope: string): ScopeClaimResult {
  return claim.ok
    ? { ok: true, runId: claim.runId, scope: claim.scope }
    : { ok: false, reason: claim.reason, scope: normalizeScopeKey(scope) };
}

/** Claim the ownership scope of ONE spawned worker. */
export function claimWorkerScope(
  worker: SpawnWorkerSpec,
  role: string,
  title: string,
  parentTabId: string,
): ScopeClaimResult {
  const scope = effectiveScope(worker.scope, title, worker.task, role);
  return claimResult(claimWorkerRun({
    scope,
    role,
    title,
    parentTabId,
    round: worker.round ?? 1,
    attempt: worker.attempt ?? 1,
    isVerifier: worker.isVerifier === true,
  }), scope);
}

/**
 * SA4E-445 fix #7 — claim the ownership scope of ONE spawned tab.
 *
 * `peer_spawn_tab` is the manual sibling of `peer_spawn_parallel`: without a
 * scope claim the same area could be reviewed twice (two single spawns, no
 * parallel machinery involved).
 */
export function claimSingleScope(
  parentTabId: string,
  p: { scope?: string; attempt?: number; role: string; title: string; task?: string },
): ScopeClaimResult {
  const scope = effectiveScope(p.scope, p.title, p.task, p.role);
  return claimResult(claimWorkerRun({
    scope,
    role: p.role,
    title: p.title,
    parentTabId,
    round: 1,
    attempt: p.attempt ?? 1,
  }), scope);
}
