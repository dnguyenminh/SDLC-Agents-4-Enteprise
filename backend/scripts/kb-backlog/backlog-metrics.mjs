/**
 * backlog-metrics.mjs — the read-only backlog snapshot.
 *
 * SA4E-468 (TDD §11.1-§11.4). The mode is FIXED to PLAN — it never writes.
 * An apply signal (`KB_BACKLOG_MODE=apply` or `--apply`) is REFUSED with
 * exit code 2 and `KB_BACKLOG_MODE_CONFLICT` (zero writes).
 */
import {
  BACKLOG_ERROR_CODES,
  backlogProject,
  backlogTaskTypes,
  checkBacklogReadOnlyMode,
  resolveBacklogMode,
} from '../../src/modules/memory/task-queue/backlog-cli-contract.ts';
import {
  collectBacklogMetrics,
} from '../../src/modules/memory/task-queue/backlog-metrics.ts';
import {
  collectCorpusMetrics,
} from '../../src/modules/memory/task-queue/corpus-metrics.ts';
import {
  BACKLOG_TASK_TYPES,
} from '../../src/modules/memory/task-queue/backlog-drain.ts';
import { connect, preflight } from './lib/kb-backlog-db.mjs';
import { printHeader, refuse, RefusalError } from './lib/kb-backlog-errors.mjs';

const argv = process.argv.slice(2);
const env = process.env;

let mode = 'PLAN';
let refusal = null;
try {
  const resolution = resolveBacklogMode(argv, env);
  if (resolution.conflict) {
    throw new RefusalError(BACKLOG_ERROR_CODES.MODE_CONFLICT, resolution.reason ?? 'mode conflict');
  }
  mode = 'PLAN';
  const readOnly = checkBacklogReadOnlyMode(argv, env);
  if (!readOnly.ok) throw new RefusalError(readOnly.code, readOnly.reason);
} catch (err) {
  refusal = err;
}
printHeader(argv, env, mode);
if (refusal) refuse(refusal);

const PROJECT = backlogProject(env);
const TASK_TYPES = backlogTaskTypes(env).length > 0 ? backlogTaskTypes(env) : [...BACKLOG_TASK_TYPES];

let conn = null;
try {
  conn = await connect(env);
  const engine = await preflight(conn, env, { requireWrite: false });
  const snapshot = await collectBacklogMetrics(conn.adapter, {
    projectId: PROJECT || null,
    taskTypes: TASK_TYPES,
  });
  // AC-B.6/B.7: the corpus visibility (entries by type, searchable ratio, vector count) — read-only.
  const corpus = await collectCorpusMetrics(conn.adapter, { projectId: PROJECT || null });
  console.log(JSON.stringify({ ...snapshot, corpus, engine }, null, 2));
  // R5 — the live duplicates are a DATA CONDITION (the legacy rows have an
  // empty content_hash ⇒ the partial unique index does not protect them).
  // It is reported, NEVER treated as a script error.
  if (snapshot.queue.duplicateLiveTasks > 0) {
    console.error(
      `[kb-backlog] WARNING: ${snapshot.queue.duplicateLiveTasks} dòng live trùng `
      + '(entry_id, task_type) — dedupe index KHÔNG bảo vệ được các dòng này vì '
      + `content_hash đều '' (${snapshot.queue.liveRowsWithoutHash} dòng live không có hash). `
      + 'Đây là DATA CONDITION, không phải lỗi script — cần resolve duplicate-live '
      + 'rồi mới backfill content_hash + bật index (xem đề xuất R7 cho SM).',
    );
  }
} catch (err) {
  refuse(err);
} finally {
  if (conn?.adapter) await conn.adapter.disconnect().catch((e) => console.error('[cleanup] ' + (e?.message ?? e)));
}
