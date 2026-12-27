/**
 * kb-backlog-cli.mjs — the shared CLI shell of the `kb:backlog:*` scripts (SA4E-479).
 *
 * Mode resolution -> header -> refusal (exit 2) -> pre-connect checks -> connect ->
 * pre-flight -> body -> JSON report -> disconnect. A missing overflow fix exits 3.
 * The bodies live in src/.../console/executors/backlog (shared with the admin console).
 */
import { BACKLOG_ERROR_CODES, resolveBacklogMode } from '../../../src/modules/memory/task-queue/backlog-cli-contract.ts';
import { connect, preflight } from './kb-backlog-db.mjs';
import { printHeader, refuse, refuseFixNotDeployed, RefusalError } from './kb-backlog-errors.mjs';

/** Resolve the mode; a conflict is REFUSED (exit 2, ZERO writes), never silently resolved. */
function resolveRun(argv, env) {
  try {
    const resolution = resolveBacklogMode(argv, env);
    if (resolution.conflict) {
      throw new RefusalError(BACKLOG_ERROR_CODES.MODE_CONFLICT, resolution.reason ?? 'mode conflict');
    }
    return { mode: resolution.mode, refusal: null };
  } catch (err) {
    return { mode: 'PLAN', refusal: err };
  }
}

/** Route an error to the right exit (3 = fix not deployed, 2 = refusal). */
function exitFor(err) {
  if (err?.name === 'FixNotDeployedError') refuseFixNotDeployed(err.message);
  refuse(err);
}

/**
 * Run one backlog script.
 * @param spec { argv, env, preConnect?(mode), body(conn, engine, mode) -> output }
 */
export async function runBacklogCli(spec) {
  const { mode, refusal } = resolveRun(spec.argv, spec.env);
  printHeader(spec.argv, spec.env, mode);
  if (refusal) refuse(refusal);
  let conn = null;
  try {
    spec.preConnect?.(mode);
    conn = await connect(spec.env);
    const engine = await preflight(conn, spec.env, { requireWrite: mode === 'APPLY' });
    const output = await spec.body(conn, engine, mode);
    console.log(JSON.stringify(output, null, 2));
  } catch (err) {
    exitFor(err);
  } finally {
    if (conn?.adapter) await conn.adapter.disconnect().catch((e) => console.error('[cleanup] ' + (e?.message ?? e)));
  }
}
