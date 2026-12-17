/**
 * SA4E-467 M2 — the STRICT V-7 reader (the artefact admissibility).
 *
 * The shipped reader accepted `provisional === true` only when the value was
 * truthy ⇒ an ABSENT (`undefined`) or any other truthy value slipped through as
 * an accepted proof, and an ABSENT `staleRows` was coerced to 0.
 *
 * The reader is exercised against REAL artefact files (a temporary directory)
 * ⇒ the evidence is the behaviour of the reader, not a mock of it. The reader
 * never writes ⇒ the content of the artefact is asserted unchanged.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  readBenchmarkPlanProof,
  resolveV7Artifact,
} from '../../../../../scripts/kb-vector-store/lib/verify/verify-explain.mjs';

const TMP_DIR = path.join(os.tmpdir(), 'opencode', 'sa4e-467-v7-reader');

/** The admissible artefact (the M4 schema + the evidence-acceptance rule). */
const ADMISSIBLE = {
  gates: { passed: true },
  provisional: false,
  staleRows: 0,
  corpus: { corpusRows: 12_000, seededRows: 12_000 },
  explain: { ann: { usesIndex: true }, exact: { usesSeqScan: true } },
  measuredAt: '2026-12-17T00:00:00.000Z',
};

/** Write an artefact into the temporary directory and return its path. */
function writeArtefact(name: string, data: unknown): string {
  const file = path.join(TMP_DIR, name);
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
  return file;
}

/** The reader with the artefact override (an absolute path). */
function readerFor(file: string) {
  return readBenchmarkPlanProof({ KB_VECTOR_V7_ARTIFACT: file } as NodeJS.ProcessEnv);
}

describe('SA4E-467 M2 — the strict V-7 reader', () => {
  beforeAll(() => {
    fs.mkdirSync(TMP_DIR, { recursive: true });
  });

  afterAll(() => {
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  });

  it('accepts an admissible artefact and publishes the resolved path', () => {
    const file = writeArtefact('admissible.json', ADMISSIBLE);
    const result = readerFor(file);
    expect(result.rejection).toBeNull();
    expect(result.proof).not.toBeNull();
    expect(result.proof?.corpusRows).toBe(12_000);
    expect(result.proof?.usesIndex).toBe(true);
    expect(result.artifactPath).toBe(file);
  });

  it('REFUSES a provisional artefact (the truthy `true` slips through the old reader)', () => {
    const file = writeArtefact('provisional-true.json', { ...ADMISSIBLE, provisional: true });
    const result = readerFor(file);
    expect(result.proof).toBeNull();
    expect(result.rejection?.code).toBe('KB_VECTOR_V7_PROOF_INVALID');
    expect(result.rejection?.reason).toContain('provisional !== false');
  });

  it('REFUSES an artefact with an ABSENT `provisional` (the old reader accepted it)', () => {
    const { provisional, ...withoutProvisional } = ADMISSIBLE;
    expect(provisional).toBe(false);
    const file = writeArtefact('provisional-absent.json', withoutProvisional);
    const result = readerFor(file);
    expect(result.proof).toBeNull();
    expect(result.rejection?.reason).toContain('provisional !== false');
    expect(result.rejection?.reason).toContain('undefined');
  });

  it('REFUSES an artefact with an ABSENT `staleRows` (the old reader coerced it to 0)', () => {
    const { staleRows, ...withoutStaleRows } = ADMISSIBLE;
    expect(staleRows).toBe(0);
    const file = writeArtefact('stale-rows-absent.json', withoutStaleRows);
    const result = readerFor(file);
    expect(result.proof).toBeNull();
    expect(result.rejection?.reason).toContain('staleRows is absent');
  });

  it('REFUSES an artefact with `staleRows !== 0`', () => {
    const file = writeArtefact('stale-rows-581.json', { ...ADMISSIBLE, staleRows: 581 });
    const result = readerFor(file);
    expect(result.proof).toBeNull();
    expect(result.rejection?.reason).toContain('staleRows !== 0');
  });

  it('REFUSES a non-numeric `corpus.seededRows`', () => {
    const file = writeArtefact('seeded-rows-string.json', {
      ...ADMISSIBLE,
      corpus: { corpusRows: 12_000, seededRows: '12000' },
    });
    const result = readerFor(file);
    expect(result.proof).toBeNull();
    expect(result.rejection?.reason).toContain('corpus.seededRows is not a number');
  });

  it('reads the artefact READ-ONLY (the content is unchanged)', () => {
    const file = writeArtefact('read-only.json', ADMISSIBLE);
    const before = fs.readFileSync(file, 'utf8');
    readerFor(file);
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
  });

  it('resolves the env override and falls back to the canonical name', () => {
    const override = resolveV7Artifact({
      KB_VECTOR_V7_ARTIFACT: 'run-labelled.json',
    } as NodeJS.ProcessEnv);
    expect(override.source).toBe('KB_VECTOR_V7_ARTIFACT');
    expect(override.path.endsWith('run-labelled.json')).toBe(true);

    const canonical = resolveV7Artifact({} as NodeJS.ProcessEnv);
    expect(canonical.source).toBe('canonical');
    expect(canonical.path.endsWith('kb-vector-benchmark-apply.report.json')).toBe(true);
  });
});
