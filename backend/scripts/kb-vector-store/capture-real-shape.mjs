/**
 * capture-real-shape.mjs — the EXPLAIN of the REAL production query shape.
 *
 * SA4E-467 (TDD §15.1a C-A.3-2, §12.5 T+3-7, G-7). The proof that "the
 * planner really uses the index" must be captured on the **real** query of
 * the runtime — `KbVectorStore.annSearch` — i.e. the query **with the
 * `JOIN knowledge_entries`**. A plan over `knowledge_vectors` alone would NOT
 * prove that the production query (which joins) can use the index.
 *
 * The command is READ-ONLY: its mode is FIXED to PLAN, it never seeds the
 * corpus and it never writes to the database — it only reads the plan and
 * publishes it as an evidence artefact.
 *
 * The alias is `kb:vector:benchmark:explain` (the flag lives inside the
 * alias string — the CLI contract of §4.8: NEVER `npm run x -- --flag`).
 */
import { DEFAULT_ACTIVE_MODEL } from '../../src/modules/memory/vector/provenance.ts';
import { checkReadOnlyMode, envInt } from '../../src/modules/memory/vector/cli-contract.ts';
import {
  connect,
  preflight,
  printHeader,
  refuse,
  RefusalError,
  resolveScriptMode,
  writeEvidence,
} from './kb-vector-lib.mjs';
import { explainArm } from './lib/benchmark/benchmark-explain.mjs';
import { explainRealShape } from './lib/benchmark/benchmark-realshape.mjs';

const argv = process.argv.slice(2);
const env = process.env;
const ACTIVE_MODEL = env.CODE_INTEL_EMBEDDING_MODEL || DEFAULT_ACTIVE_MODEL;
const EF_SEARCH = Math.max(10, envInt(env, 'KB_VECTOR_BENCH_EF_SEARCH', 100));

let refusal = null;
try {
  resolveScriptMode(argv, env);
  const readOnly = checkReadOnlyMode(argv, env);
  if (!readOnly.ok) refusal = new RefusalError(readOnly.code, readOnly.reason);
} catch (err) {
  refusal = err;
}
printHeader(argv, env, 'PLAN');
if (refusal) refuse(refusal);

let conn = null;
try {
  conn = await connect(env);
  const engine = await preflight(conn, env, { requireWrite: false });
  const counts = await conn.client.query(
    `SELECT COUNT(*) FILTER (WHERE embedding IS NOT NULL AND needs_reindex = FALSE)::int AS searchable,
            COUNT(*)::int AS total
       FROM knowledge_vectors`);
  const ann = await explainArm(conn, { arm: 'ann', model: ACTIVE_MODEL, efSearch: EF_SEARCH });
  const exact = await explainArm(conn, { arm: 'exact', model: ACTIVE_MODEL });
  const pinned = await explainRealShape(conn, { model: ACTIVE_MODEL, efSearch: EF_SEARCH });
  const natural = await explainRealShape(conn, {
    model: ACTIVE_MODEL, efSearch: EF_SEARCH, pinSequentialScan: false,
  });
  const realShape = { ...pinned, natural };
  const report = {
    mode: 'plan',
    measuredAt: new Date().toISOString(),
    engine,
    model: ACTIVE_MODEL,
    efSearch: EF_SEARCH,
    corpus: counts.rows[0],
    explain: { ann, exact, realShape },
    // C-A.3-2 — the verdict of the REAL shape (the JOIN included).
    realShapeVerdict: {
      hasJoin: realShape.hasJoin === true,
      // G-5 — `usesIndex` means "the ANN (HNSW) index": the JOIN plan can
      // contain the join's btree `Index Scan` while the HNSW is NOT used.
      usesIndex: realShape.usesIndex === true,
      usesAnyIndexScan: realShape.usesAnyIndexScan === true,
      annIndexNames: realShape.indexNames ?? [],
      usesSeqScan: realShape.usesSeqScan === true,
      corpusAtLeast10k: counts.rows[0].searchable >= 10000,
    },
  };
  console.log(JSON.stringify(report, null, 2));
  writeEvidence('kb-vector-real-shape-explain.report.json', `${JSON.stringify(report, null, 2)}\n`);
} catch (err) {
  refuse(err);
} finally {
  if (conn) await conn.client.end().catch((e) => console.error('[cleanup] ' + (e?.message ?? e)));
}
