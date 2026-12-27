/**
 * The fixture of the ANN read-path suite — SA4E-467.
 *
 * The suite runs against a REAL PostgreSQL with pgvector and seeds the REAL
 * ONNX corpus (TDD §9.3 G-4) — a mixed or synthetic corpus would make the
 * recall metric meaningless.
 *
 * The setup lives in its own module so the test file keeps its size budget;
 * the state is exposed through the two accessors below.
 */
import pino from 'pino';
import { createPgFixture, type PgFixture } from './pg-fixture.js';
import { migrate008KbVectorAnn } from '../../migrations/008-kb-vector-ann.js';
import { seedCorpus } from './ann-test-helpers.js';
import { buildOnnxCorpus, type OnnxCorpus } from './onnx-corpus.js';

const logger = pino({ level: 'silent' });

/** The fixture state of the ANN suite. */
interface AnnSuiteFixture {
  fixture: PgFixture | null;
  corpus: OnnxCorpus | null;
}

let current: AnnSuiteFixture = { fixture: null, corpus: null };

/** The fixture (the PostgreSQL schema of this run) — `null` when unreachable. */
export function annFixture(): PgFixture | null {
  return current.fixture;
}

/** The real ONNX corpus of this run — `null` when it could not be built. */
export function annCorpus(): OnnxCorpus | null {
  return current.corpus;
}

/**
 * Create the fixture schema and seed the real ONNX corpus.
 *
 * A missing target is NOT an error: the suite then skips every test with a
 * reason (U-20) and the release gate fails the run (a skipped assertion is
 * never a green run).
 */
export async function setupAnnFixture(): Promise<void> {
  const fixture = await createPgFixture();
  if (!fixture) {
    logger.warn('[SA4E-467] no PostgreSQL target is configured — the suite is skipped');
    current = { fixture: null, corpus: null };
    return;
  }
  const corpus = await buildOnnxCorpus();
  await seedCorpus(fixture, corpus.corpus);
  await migrate008KbVectorAnn(fixture.adapter);
  current = { fixture, corpus };
}

/** Drop the fixture schema (the production tables are never touched). */
export async function teardownAnnFixture(): Promise<void> {
  await current.fixture?.cleanup();
  current = { fixture: null, corpus: null };
}
