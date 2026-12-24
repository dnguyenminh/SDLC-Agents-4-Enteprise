/**
 * chunk-seed-uat.mjs — the UAT corpus seed of the official recall gate.
 *
 * SA4E-461 BR-W2-16 (TDD §5.8.3). Controlled script — the npm alias
 * `kb:chunk:seed:uat` runs it. Profiles:
 *   --corpus recall     SEED-A (8 docs × 2 sections = 16 chunks / 8 entries)
 *                       under project A — MANDATORY for the official gate.
 *   --corpus isolation  Project A + B (50+50 markers MAT-A/MAT-B per
 *                       `isolation-fixtures.csv`) — the two-project full run.
 *   --cleanup           delete the seeded rows by manifest IDs (same guards).
 *
 * Guards (ALL before any write): KB_CHUNK_ALLOW_WRITE=1 +
 * KB_CHUNK_BACKUP_VERIFIED=1, target assertion (prod refused HARD), migration
 * 020 prerequisite, ONNX backend probe, seed-conflict pre-check, and the
 * 2-chunks/doc contract assertion (abort LOUD on drift).
 *
 * Exit codes: 0 = seeded/cleaned, 1 = contract violation or failed run,
 * 2 = a guard refusal (ZERO writes).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertChunk020Applied, assertNoSeedConflict, assertOnnxBackend, assertSeedWriteGuards,
  assertSourceUniqueIndex, connectSeedDatabase,
} from './lib/kb-chunk-seed-guards.mjs';
import {
  ChunkSeedFailure, countProjectRows, readHealthCounters, seedDoc, seedOperator,
} from './lib/kb-chunk-seed-run.mjs';
import { ChunkMigrationFailure, RefusalError, fail, refuse } from './lib/kb-chunk-errors.mjs';
import { buildDocText, isolationEntries, SEED_A_DOCS } from './fixtures/seed-a-corpus.mjs';
import { MemoryEngine } from '../../src/modules/memory/engine/core.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..', '..');
const EVIDENCE_DIR = path.join(REPO_ROOT, 'documents', 'SA4E-461', 'evidence');
/** The canonical TDD path — `KB_CHUNK_SEED_MANIFEST` redirects it (test-stack runs). */
const MANIFEST_PATH = (process.env.KB_CHUNK_SEED_MANIFEST ?? '').trim()
  || path.join(EVIDENCE_DIR, 'seed-manifest-uat.json');
/** The F-7 timeout guard of one seed run (Wave 1 precedent — 300s). */
const SEED_TIMEOUT_MS = 300_000;

/** The profile resolution — exactly one corpus, or --cleanup. */
function resolveProfile(argv) {
  const cleanup = argv.includes('--cleanup');
  const corpusFlags = argv.filter((arg) => arg === '--corpus');
  const corpusIndex = argv.indexOf('--corpus');
  const corpus = corpusIndex >= 0 ? argv[corpusIndex + 1] : 'recall';
  if (cleanup && corpusFlags.length > 0) {
    throw new RefusalError('KB_CHUNK_MODE_CONFLICT', '--cleanup cannot be combined with --corpus');
  }
  if (corpusFlags.length > 1) {
    throw new RefusalError('KB_CHUNK_MODE_CONFLICT', 'exactly one --corpus profile is allowed');
  }
  if (!['recall', 'isolation'].includes(corpus)) {
    throw new RefusalError('KB_CHUNK_MODE_CONFLICT', `unknown corpus '${corpus}' — use recall or isolation`);
  }
  return { cleanup, corpus };
}

/** The seed specs of one corpus profile — uniform docs {file,title,text,label}. */
function corpusSpecs(profile, env) {
  if (profile.corpus === 'recall') {
    const projectId = (env.KB_CHUNK_SEED_PROJECT_ID ?? '').trim() || 'proj-sa4e461-a';
    return [{
      projectId,
      expectedChunks: 2,
      labelOf: (doc, index) => `${doc.docKey}-${doc.sections[index].label}`,
      docs: SEED_A_DOCS.map((doc) => ({ ...doc, text: buildDocText(doc) })),
    }];
  }
  const projectA = (env.KB_CHUNK_SEED_PROJECT_ID_A ?? '').trim() || 'proj-sa4e461-a';
  const projectB = (env.KB_CHUNK_SEED_PROJECT_ID_B ?? '').trim() || 'proj-sa4e461-b';
  const toDocs = (projectId, marker) => isolationEntries(marker, projectId).map((entry) => ({
    file: `seed/${entry.label}`, title: entry.summary, text: entry.content, label: entry.label,
  }));
  return [
    { projectId: projectA, expectedChunks: 1, labelOf: (doc) => doc.label, docs: toDocs(projectA, 'MAT-A') },
    { projectId: projectB, expectedChunks: 1, labelOf: (doc) => doc.label, docs: toDocs(projectB, 'MAT-B') },
  ];
}

/** One seed run — guards, per-doc governed ingest, manifest + delta verify. */
async function runSeed(conn, profile) {
  const env = process.env;
  const operator = seedOperator(env);
  const specs = corpusSpecs(profile, env);
  for (const spec of specs) {
    await assertNoSeedConflict(conn.adapter, spec.projectId, spec.docs.map((doc) => doc.file));
  }
  const before = {};
  for (const spec of specs) before[spec.projectId] = await countProjectRows(conn.adapter, spec.projectId);
  const healthBefore = await readHealthCounters(conn.adapter);
  const engine = new MemoryEngine(conn.adapter);
  const entries = [];
  for (const spec of specs) {
    for (const doc of spec.docs) {
      const rows = await seedDoc(conn.adapter, engine, spec.projectId,
        { doc, expectedChunks: spec.expectedChunks, labelOf: spec.labelOf }, operator);
      entries.push(...rows);
    }
  }
  const after = {};
  for (const spec of specs) after[spec.projectId] = await countProjectRows(conn.adapter, spec.projectId);
  const healthAfter = await readHealthCounters(conn.adapter);
  assertDelta(before, after, healthBefore, healthAfter, profile, specs);
  const manifest = {
    corpus: profile.corpus, database: conn.database, seededAt: new Date().toISOString(),
    projects: specs.map((spec) => spec.projectId), entries, counts: { before, after },
    health: { before: healthBefore, after: healthAfter },
  };
  fs.mkdirSync(path.dirname(MANIFEST_PATH), { recursive: true });
  fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`[kb-chunk-seed] seed ${JSON.stringify({
    corpus: profile.corpus, projects: manifest.projects,
    entries: entries.length, manifest: path.relative(REPO_ROOT, MANIFEST_PATH),
  })}`);
  return { exitCode: 0, payload: manifest };
}

/** The expected delta — recall: 8/16/16 per doc-set; isolation: 50/50/50. */
function assertDelta(before, after, healthBefore, healthAfter, profile, specs) {
  const expected = profile.corpus === 'recall'
    ? { entries: 8, chunks: 16, vectors: 16 }
    : { entries: 50, chunks: 50, vectors: 50 };
  for (const spec of specs) {
    const delta = {
      entries: after[spec.projectId].entries - before[spec.projectId].entries,
      chunks: after[spec.projectId].chunks - before[spec.projectId].chunks,
      vectors: after[spec.projectId].vectors - before[spec.projectId].vectors,
    };
    if (delta.entries !== expected.entries || delta.chunks !== expected.chunks || delta.vectors !== expected.vectors) {
      throw new ChunkSeedFailure('KB_CHUNK_SEED_CONTRACT_VIOLATION',
        `project ${spec.projectId}: delta ${JSON.stringify(delta)} ≠ expected ${JSON.stringify(expected)}`);
    }
  }
  if (healthAfter.vector_rows_missing_project !== healthBefore.vector_rows_missing_project
      || healthAfter.vectors_without_chunk !== healthBefore.vectors_without_chunk) {
    throw new ChunkSeedFailure('KB_CHUNK_SEED_CONTRACT_VIOLATION',
      `health drift: before ${JSON.stringify(healthBefore)} after ${JSON.stringify(healthAfter)}`);
  }
}

/** The cleanup — delete by manifest IDs (vector → chunk → entry), same guards. */
async function runCleanup(conn) {
  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new RefusalError('KB_CHUNK_MANIFEST_MISSING', `the seed manifest is missing: ${MANIFEST_PATH}`);
  }
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const chunkIds = manifest.entries.map((row) => row.chunkId);
  const entryIds = [...new Set(manifest.entries.map((row) => row.entryId))];
  for (const id of chunkIds) {
    await conn.adapter.runAsync('DELETE FROM knowledge_chunk_vector WHERE chunk_id = ?', [id]);
  }
  for (const id of chunkIds) await conn.adapter.runAsync('DELETE FROM knowledge_chunk WHERE id = ?', [id]);
  for (const id of entryIds) await conn.adapter.runAsync('DELETE FROM knowledge_entries WHERE id = ?', [id]);
  manifest.cleanedAt = new Date().toISOString();
  fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`[kb-chunk-seed] cleanup ${JSON.stringify({ chunks: chunkIds.length, entries: entryIds.length })}`);
  return { exitCode: 0, payload: manifest };
}

/** The entry — env guards first, then the connection, then the profile. */
async function main() {
  const profile = resolveProfile(process.argv.slice(2));
  assertSeedWriteGuards(process.env);
  const conn = await connectSeedDatabase(process.env);
  try {
    await assertChunk020Applied(conn.adapter);
    if (!profile.cleanup) {
      await assertSourceUniqueIndex(conn.adapter);
      await assertOnnxBackend();
    }
    const result = profile.cleanup ? await runCleanup(conn) : await runSeed(conn, profile);
    return result;
  } finally {
    await conn.adapter.disconnect().catch((e) => console.error('[cleanup] ' + (e?.message ?? e)));
  }
}

try {
  const result = await withTimeout(main(), SEED_TIMEOUT_MS);
  process.exitCode = result?.exitCode ?? 0;
} catch (error) {
  if (error?.name === 'ChunkSeedFailure') fail(error);
  else if (error?.name === 'ChunkMigrationFailure') fail(error);
  else refuse(error);
}

/** The F-7 timeout guard — a hung seed aborts and reports instead of hanging. */
function withTimeout(promise, timeoutMs) {
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new ChunkSeedFailure('KB_CHUNK_SEED_TIMEOUT',
      `the seed exceeded ${timeoutMs}ms — abort and report (F-7)`)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
