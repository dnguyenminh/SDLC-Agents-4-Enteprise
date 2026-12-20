/**
 * SA4E-461 BR-W2-16 — UAT corpus + gate runner + reindex documentation
 * (TDD §5.8.2/§5.8.3, §7.8).
 *
 * BR16-IT-3: the UAT seed + recall gate artifacts — the controlled seed
 *   script (guards: write/backup, target, 020, ONNX, conflict, 2-chunks/doc
 *   contract), the recall runner (OFFICIAL question set + manifest + metrics
 *   file), and the npm aliases. The LIVE leg (seed + official gate on UAT)
 *   is the QA EXECUTION phase: this suite skips it with a reason when the UAT
 *   corpus is not seeded yet (never a silent pass).
 * BR16-IT-4: the reindex path documentation (TC-315 step 3) — TDD §5.8.2
 *   documents trigger/governance/blast radius/scope; the primitive regression
 *   `VectorLeg.test.ts` UT-VL-05 (needs_reindex exclusion) stays green.
 */
import { describe, it, expect } from 'vitest';
import type { TestContext } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(HERE, '..', '..', '..', '..', '..');
const REPO_ROOT = path.resolve(BACKEND_ROOT, '..');
const SCRIPTS = path.join(BACKEND_ROOT, 'scripts', 'kb-chunk-store');
const MANIFEST_PATH = path.join(REPO_ROOT, 'documents', 'SA4E-461', 'evidence', 'seed-manifest-uat.json');
const METRICS_PATH = path.join(REPO_ROOT, 'documents', 'SA4E-461', 'evidence', 'ac2.11-recall-paraphrase-vi.metrics.txt');

const read = (file: string): string => fs.readFileSync(file, 'utf8');

describe('SA4E-461 BR16-IT-3 — UAT seed + recall gate artifacts', () => {
  it('the seed script carries the full guard chain + the contract assertion', () => {
    const seed = read(path.join(SCRIPTS, 'chunk-seed-uat.mjs'));
    const guards = read(path.join(SCRIPTS, 'lib', 'kb-chunk-seed-guards.mjs'));
    const run = read(path.join(SCRIPTS, 'lib', 'kb-chunk-seed-run.mjs'));
    const corpus = read(path.join(SCRIPTS, 'fixtures', 'seed-a-corpus.mjs'));
    // Write + backup guards (SA4E-335) and the target assertion (prod refused).
    expect(seed).toContain('assertSeedWriteGuards');
    expect(guards).toContain('checkWriteGuards');
    expect(guards).toContain('checkTargetDatabase');
    expect(guards).toContain('KB_CHUNK_PROD_NOT_ALLOWED');
    // The 020 prerequisite + the ONNX probe (hash backend would poison the corpus).
    expect(guards).toContain('assertChunk020Applied');
    expect(guards).toContain('HASH_BACKEND_MODEL');
    // The conflict pre-check + the 2-chunks/doc contract (abort LOUD).
    expect(seed).toContain('assertNoSeedConflict');
    expect(run).toContain('KB_CHUNK_SEED_CONTRACT_VIOLATION');
    expect(run).toContain('chunksCreated');
    // The SEED-A spec (8 docs) + the isolation markers + the manifest path.
    for (let doc = 1; doc <= 8; doc++) {
      expect(corpus).toContain(`SEED-A-DOC0${doc}`);
    }
    expect(corpus).toContain('MAT-A');
    expect(seed).toContain('seed-manifest-uat.json');
    expect(seed).toContain('--cleanup');
  });

  it('the recall runner reads the OFFICIAL question set + writes the metrics file', () => {
    const runner = read(path.join(SCRIPTS, 'recall-gate-uat.mjs'));
    expect(runner).toContain('paraphrase-questions.csv');
    expect(runner).toContain('seed-manifest-uat.json');
    expect(runner).toContain('ac2.11-recall-paraphrase-vi.metrics.txt');
    expect(runner).toContain('HybridSearchService');
    // The runner REPORTS — the thresholds are STP §10.3 references, QA decides.
    expect(runner).toContain('THRESHOLDS');
    expect(runner).toContain('QA decides');
    // The npm aliases of both scripts.
    const pkg = JSON.parse(read(path.join(BACKEND_ROOT, 'package.json'))) as { scripts: Record<string, string> };
    expect(pkg.scripts['kb:chunk:seed:uat']).toContain('chunk-seed-uat.mjs');
    expect(pkg.scripts['kb:recall:uat']).toContain('recall-gate-uat.mjs');
  });

  it('the LIVE leg skips until the UAT corpus is seeded (QA execution phase)', (ctx: TestContext) => {
    if (!fs.existsSync(MANIFEST_PATH)) {
      ctx.skip('the UAT corpus is not seeded (no seed-manifest-uat.json) — the official '
        + 'seed + recall gate run is the QA EXECUTION phase (TDD §5.8.3), never a silent pass');
    }
    // The corpus exists ⇒ the live gate is runnable: the metrics file must be
    // produced by the runner (read-only against UAT — no write in this suite).
    expect(fs.existsSync(METRICS_PATH),
      'the UAT corpus is seeded but the metrics file is missing — run kb:recall:uat').toBe(true);
  });
});

describe('SA4E-461 BR16-IT-4 — reindex path documentation (TC-315 step 3)', () => {
  it('TDD §5.8.2 documents the reindex path (trigger/governance/blast radius/scope)', () => {
    const tdd = read(path.join(REPO_ROOT, 'documents', 'SA4E-461', 'TDD.md'));
    expect(tdd).toContain('#### 5.8.2 (b) Reindex path');
    // The documented mechanism — the primitives + the governance steps.
    expect(tdd).toContain('needs_reindex');
    expect(tdd).toContain('ChunkModelSpaceGuard');
    expect(tdd).toContain('PLAN (dry-run, zero writes)');
    expect(tdd).toContain('Blast radius');
    // The Wave 2 scope decision — documented procedure, NO CLI driver.
    expect(tdd).toContain('KHÔNG build driver CLI trong Wave 2');
  });

  it('the primitive regression UT-VL-05 (needs_reindex exclusion) is present', () => {
    const vectorLeg = read(path.join(
      BACKEND_ROOT, 'src', 'modules', 'memory', 'engine', 'hybrid', '__tests__', 'legs', 'VectorLeg.test.ts',
    ));
    expect(vectorLeg).toContain('UT-VL-05');
    expect(vectorLeg).toContain('needs_reindex');
  });
});
