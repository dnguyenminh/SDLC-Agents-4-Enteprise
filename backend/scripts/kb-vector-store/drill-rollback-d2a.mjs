#!/usr/bin/env node
/**
 * drill-rollback-d2a.mjs — the D-2a rollback drill of SA4E-467 (B1).
 *
 * The drill proves, on the REAL UAT database, that the rollback:
 *   ① deletes ONLY the rows of this ticket — a fake `live_onnx` row SURVIVES;
 *   ② REFUSES (exit ≠ 0, `KB_VECTOR_ROLLBACK_LIVE_ROWS_PRESENT`, ZERO writes)
 *      when such a live row is present;
 *   ③ leaves the corpus restorable — `migrate:apply` brings the 2,591 rows back.
 *
 * The transcript (the console output of every step) is written to
 * `documents/SA4E-467/evidence/kb-vector-rollback-drill-d2a.log` and the
 * machine-readable summary to `kb-vector-rollback-drill-d2a.json`.
 *
 * Usage: node backend/scripts/kb-vector-store/drill-rollback-d2a.mjs
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect } from './lib/kb-vector-db.mjs';
import { resolveEvidenceDir } from './lib/kb-vector-evidence.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(HERE, '..', '..');
const EVIDENCE = resolveEvidenceDir();
const TRANSCRIPT = path.join(EVIDENCE, 'kb-vector-rollback-drill-d2a.log');
const SUMMARY = path.join(EVIDENCE, 'kb-vector-rollback-drill-d2a.json');

/** The entry id of the fake live row (a drill artefact — never production data). */
const FAKE_ENTRY_ID = 999999001;
const steps = [];
let transcript = '';

/** Append a line to the transcript. */
function say(line) {
  transcript += `${line}\n`;
  console.log(line);
}

/** The state of the corpus (the observable evidence of every step). */
async function measure(conn) {
  const total = await conn.client.query('SELECT COUNT(*)::int AS c FROM knowledge_vectors');
  const hasColumn = await conn.client.query(
    `SELECT COUNT(*)::int AS c FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'knowledge_vectors'
        AND column_name = 'provenance_source'`);
  const state = { totalRows: total.rows[0].c, provenanceColumn: hasColumn.rows[0].c > 0 };
  if (state.provenanceColumn) {
    const bySource = await conn.client.query(
      `SELECT COALESCE(provenance_source, '<null>') AS source, COUNT(*)::int AS c
         FROM knowledge_vectors GROUP BY 1 ORDER BY 1`);
    state.bySource = Object.fromEntries(bySource.rows.map((r) => [r.source, r.c]));
    const live = await conn.client.query(
      `SELECT COUNT(*)::int AS c FROM knowledge_vectors WHERE provenance_source = 'live_onnx'`);
    state.liveOnnxRows = live.rows[0].c;
  } else {
    state.bySource = {};
    state.liveOnnxRows = null;
  }
  const fake = await conn.client.query(
    'SELECT COUNT(*)::int AS c FROM knowledge_vectors WHERE entry_id = $1', [FAKE_ENTRY_ID]);
  state.fakeLiveRow = fake.rows[0].c;
  return state;
}

/** Run one npm alias and capture its output + exit code. */
function runAlias(alias, env) {
  const run = spawnSync('npm', ['run', alias], {
    cwd: BACKEND_ROOT,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    shell: true,
  });
  const output = `${run.stdout ?? ''}${run.stderr ?? ''}`;
  return { exitCode: run.status ?? -1, output };
}

/** Insert the fake live row (the row this ticket does NOT own). */
async function insertFakeLiveRow(conn) {
  await conn.client.query(
    `INSERT INTO knowledge_vectors
       (entry_id, vector, embedding, model, dimensions, content_hash, source,
        backend_kind, needs_reindex, provenance_source, provenance_confidence)
     VALUES ($1, $2, $3::vector, 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', 384,
        'drill-fake-live', 'documents/SA4E-467/drill', 'onnx', FALSE, 'live_onnx', 'measured')`,
    [FAKE_ENTRY_ID, Buffer.alloc(384 * 4), `[${new Array(384).fill('0.1').join(',')}]`],
  );
}

/** The steps of the drill. */
async function run() {
  // The drill NEVER touches prod: the target is pinned to the UAT database.
  const drillEnv = {
    ...process.env,
    KB_VECTOR_TARGET_DB: 'sa4e_db_uat',
    KB_VECTOR_MODE: 'apply',
    KB_VECTOR_ALLOW_WRITE: '1',
    KB_VECTOR_BACKUP_VERIFIED: '1',
    KB_VECTOR_ALLOW_PROD: '0',
  };
  const conn = await connect(drillEnv);
  const applyEnv = {
    KB_VECTOR_MODE: 'apply',
    KB_VECTOR_ALLOW_WRITE: '1',
    KB_VECTOR_BACKUP_VERIFIED: '1',
    KB_VECTOR_ALLOW_PROD: '0',
    KB_VECTOR_TARGET_DB: 'sa4e_db_uat',
  };
  try {
    say('=== SA4E-467 D-2a — the scoped rollback drill (B1) ===');
    say(`target database: ${conn.client.database ?? 'sa4e_db_uat'}`);
    say(`started at: ${new Date().toISOString()}`);
    say('');
    say('--- STEP 0 — the state before the drill ---');
    const before = await measure(conn);
    say(JSON.stringify(before, null, 2));
    steps.push({ step: 'before', state: before });

    say('');
    say('--- STEP 1 — insert a FAKE live_onnx row (a row the ticket does not own) ---');
    await insertFakeLiveRow(conn);
    const afterInsert = await measure(conn);
    say(JSON.stringify(afterInsert, null, 2));
    steps.push({ step: 'insert-fake-live-row', state: afterInsert });

    say('');
    say('--- STEP 2 — rollback #1 with KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1');
    say('    (the ticket rows go, the live row survives) ---');
    const first = runAlias('kb:vector:rollback:apply', {
      ...applyEnv,
      KB_VECTOR_ROLLBACK_PRESERVE_LIVE: '1',
    });
    say(first.output);
    say(`exit code: ${first.exitCode}`);
    const afterFirst = await measure(conn);
    say(JSON.stringify(afterFirst, null, 2));
    steps.push({ step: 'rollback-1', exitCode: first.exitCode, state: afterFirst });

    say('');
    say('--- STEP 3 — rollback #2 WITHOUT the flag (the live row is present');
    say('    ⇒ the rollback REFUSES with KB_VECTOR_ROLLBACK_LIVE_ROWS_PRESENT) ---');
    const second = runAlias('kb:vector:rollback:apply', applyEnv);
    say(second.output);
    say(`exit code: ${second.exitCode}`);
    const afterSecond = await measure(conn);
    say(JSON.stringify(afterSecond, null, 2));
    steps.push({ step: 'rollback-2', exitCode: second.exitCode, state: afterSecond });

    say('');
    say('--- STEP 4 — the drill removes its fake live row (a drill artefact) ---');
    await conn.client.query('DELETE FROM knowledge_vectors WHERE entry_id = $1', [FAKE_ENTRY_ID]);
    const afterCleanup = await measure(conn);
    say(JSON.stringify(afterCleanup, null, 2));
    steps.push({ step: 'cleanup-fake-live-row', state: afterCleanup });

    say('');
    say('--- STEP 5 — migrate:apply (the corpus is restorable) ---');
    const migrate = runAlias('kb:vector:migrate:apply', applyEnv);
    say(migrate.output);
    say(`exit code: ${migrate.exitCode}`);
    const afterMigrate = await measure(conn);
    say(JSON.stringify(afterMigrate, null, 2));
    steps.push({ step: 'migrate-apply', exitCode: migrate.exitCode, state: afterMigrate });

    const checks = {
      liveRowSurvivedTheRollback: steps.find((s) => s.step === 'rollback-1')?.state.fakeLiveRow === 1,
      ticketRowsDeleted: (steps.find((s) => s.step === 'rollback-1')?.state.totalRows ?? -1) === 1,
      secondRollbackRefused: (steps.find((s) => s.step === 'rollback-2')?.exitCode ?? 0) !== 0,
      secondRollbackWroteNothing:
        JSON.stringify(steps.find((s) => s.step === 'rollback-1')?.state)
        === JSON.stringify(steps.find((s) => s.step === 'rollback-2')?.state),
      corpusRestored: (steps.find((s) => s.step === 'migrate-apply')?.state.totalRows ?? -1) === 2591,
    };
    say('');
    say('--- THE CHECKS ---');
    say(JSON.stringify(checks, null, 2));
    const summary = {
      drill: 'SA4E-467 D-2a — the scoped rollback (B1)',
      measuredAt: new Date().toISOString(),
      steps,
      checks,
      passed: Object.values(checks).every(Boolean),
    };
    fs.mkdirSync(EVIDENCE, { recursive: true });
    fs.writeFileSync(SUMMARY, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
    fs.writeFileSync(TRANSCRIPT, transcript, 'utf8');
    console.log(`\ntranscript: ${TRANSCRIPT}`);
    console.log(`summary:    ${SUMMARY}`);
    process.exitCode = summary.passed ? 0 : 1;
  } finally {
    await conn.client.end().catch((e) => console.error('[cleanup] ' + (e?.message ?? e)));
  }
}

await run();
