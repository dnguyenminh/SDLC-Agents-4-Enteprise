/**
 * kb-vector-cli.mjs — the shared CLI shell of the `kb:vector:*` write scripts (SA4E-479).
 *
 * Mode resolution -> header -> refusal (exit 2, ZERO writes) -> connect -> pre-flight ->
 * advisory lock (APPLY) -> body -> JSON report + evidence -> unlock + disconnect.
 * The bodies live in src/.../console/executors/vector (shared with the admin console);
 * the scripts only parse argv/env and call them.
 */
import {
  connect, preflight, printHeader, refuse, RefusalError, releaseAdvisoryLock,
  resolveScriptMode, takeAdvisoryLock, writeEvidence,
} from '../kb-vector-lib.mjs';

/** Resolve the mode, then the extra pre-DB refusal (scope, sub-mode exclusion, …). */
function resolveRun(argv, env, precheck) {
  let mode = 'PLAN';
  let refusal = null;
  try {
    mode = resolveScriptMode(argv, env).mode;
    refusal = precheck?.(env) ?? null;
  } catch (err) {
    refusal = err;
  }
  return { mode, refusal };
}

/** Release the lock and close the client; cleanup errors are logged, never masked. */
async function cleanup(conn, lockTaken) {
  if (!conn) return;
  try { if (lockTaken) await releaseAdvisoryLock(conn.client); } catch (e) { console.error('[cleanup] releaseAdvisoryLock failed: ' + (e?.message ?? e)); }
  await conn.client.end().catch((e) => console.error('[cleanup] ' + (e?.message ?? e)));
}

/** Take the advisory lock in APPLY mode or refuse. */
async function lockForApply(conn, mode, holder) {
  if (mode !== 'APPLY') return false;
  if (await takeAdvisoryLock(conn.client)) return true;
  throw new RefusalError('KB_VECTOR_MIGRATION_ALREADY_RUNNING', `another kb-vector ${holder} holds the advisory lock`);
}

/**
 * Run one vector script.
 * @param spec { argv, env, precheck?, lockHolder, evidence(mode, report) -> fileName|null, body(conn, engine, mode) }
 */
export async function runVectorCli(spec) {
  const { mode, refusal } = resolveRun(spec.argv, spec.env, spec.precheck);
  printHeader(spec.argv, spec.env, mode);
  if (refusal) refuse(refusal);
  let conn = null;
  let lockTaken = false;
  try {
    conn = await connect(spec.env);
    const engine = await preflight(conn, spec.env, { requireWrite: mode === 'APPLY' });
    lockTaken = await lockForApply(conn, mode, spec.lockHolder);
    const report = await spec.body(conn, engine, mode);
    console.log(JSON.stringify(report, null, 2));
    const file = spec.evidence(mode, report);
    if (file) writeEvidence(file, `${JSON.stringify(report, null, 2)}\n`);
  } catch (err) {
    refuse(err);
  } finally {
    await cleanup(conn, lockTaken);
  }
}
