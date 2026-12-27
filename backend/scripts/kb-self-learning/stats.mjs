/**
 * stats.mjs — `npm run kb:selflearning:stats` (SA4E-474 AC-H.6): the four self-learning counters
 * (citations recorded, entries scored, promotion candidates, promote rate). READ-ONLY: it reuses the
 * kb-backlog connection + target guard (UAT by default, prod only with the existing explicit flag).
 */
import { getSelfLearningStats } from '../../src/modules/memory/self-learning/SelfLearningStats.ts';
import { connect, preflight } from '../kb-backlog/lib/kb-backlog-db.mjs';
import { refuse } from '../kb-backlog/lib/kb-backlog-errors.mjs';

let conn = null;
try {
  conn = await connect(process.env);
  const engine = await preflight(conn, process.env, { requireWrite: false });
  const stats = await getSelfLearningStats(conn.adapter);
  console.log(JSON.stringify({ ...stats, engine }, null, 2));
} catch (err) {
  refuse(err);
} finally {
  if (conn?.adapter) await conn.adapter.disconnect().catch((e) => console.error('[cleanup] ' + (e?.message ?? e)));
}
