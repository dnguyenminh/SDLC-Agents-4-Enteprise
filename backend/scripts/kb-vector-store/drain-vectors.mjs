/**
 * drain-vectors.mjs — the bounded drain of the `VECTOR_EMBEDDING` tasks.
 *
 * SA4E-467 (TDD §11). The drain is a BOUNDED BATCH LOOP, not a daemon:
 * `--limit` (KB_VECTOR_LIMIT), `--batch-size` (KB_VECTOR_BATCH_SIZE) and
 * `--concurrency` (KB_VECTOR_CONCURRENCY). The dead-letter classification is
 * delegated to SA4E-468 (`decideDeadLetter` / `markDeadLettered`).
 *
 * D24 / HI-1 … HI-4 / V2-3 — the SCOPE (`KB_VECTOR_DRAIN_SCOPE`) and the BUDGET
 * (`KB_VECTOR_LIMIT`) are validated BEFORE the database is contacted ⇒ an
 * invalid value aborts with ZERO writes (HI-2).
 *
 * SA4E-479: thin wrapper — the body is `runVectorDrain` in
 * src/.../console/executors/vector/drain/drain-run.ts (shared with the admin console).
 */
import pino from 'pino';
import {
  resolveDrainOptions, runVectorDrain,
} from '../../src/modules/memory/migrations/console/executors/vector/drain/drain-run.ts';
import { runVectorCli } from './lib/kb-vector-cli.mjs';

const logger = pino({ name: 'kb-vector-drain' });
let options = null;

await runVectorCli({
  argv: process.argv.slice(2),
  env: process.env,
  lockHolder: 'run',
  precheck: (env) => { options = resolveDrainOptions(env, process.cwd()); return null; },
  evidence: (mode) => `kb-vector-drain-${mode.toLowerCase()}.report.json`,
  body: (conn, engine, mode) => runVectorDrain(conn, { apply: mode === 'APPLY', engine, options, logger }),
});
