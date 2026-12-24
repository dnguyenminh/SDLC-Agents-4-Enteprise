/**
 * The legacy-text-drift artefact reader — SA4E-467 (TDD §6.1).
 *
 * The drift metric (V-10) is measured ONCE by the verification run — it
 * re-embeds the migrated rows with the live ONNX backend, which is far too
 * expensive for an HTTP request. The endpoint therefore serves the STORED
 * value; an unmeasured metric is never presented as a number.
 *
 * V-11 (TDD §4.8.3): `population` is the ROW COUNT (a NUMBER) — the reader
 * NORMALISES the artefact so the public contract (`population: number | null`)
 * holds for an artefact of either vintage ⇒ the shape of the file on disk
 * never leaks into the API.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pino from 'pino';
const logger = pino({ name: 'kb-vector-drift-artefact' });

/** The artefact file (written by `verify-vectors.mjs`). */
export const DRIFT_ARTEFACT = 'kb-vector-drift.json';

/**
 * The pinned provenance filter of the drift population (V-11, TDD §4.8.3).
 *
 * The population MUST stay the rows this ticket migrated
 * (`legacy_bytea_converted`) ⇒ the rate is comparable before and after the
 * re-embed.
 */
export const DRIFT_POPULATION_SOURCE = 'legacy_bytea_converted';

/** The unmeasured shape — `drifted` is explicitly null. */
const UNMEASURED = {
  measured: false,
  population: null,
  populationSource: DRIFT_POPULATION_SOURCE,
  recipe: 'summary_content_4000',
  threshold: 0.95,
  drifted: null,
  driftedRate: null,
  measuredAt: null,
};

/** Resolve the evidence directory (repo root → documents/SA4E-467/evidence). */
export function evidenceDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const backendRoot = path.resolve(here, '..', '..', '..');
  return path.join(backendRoot, '..', 'documents', 'SA4E-467', 'evidence');
}

/**
 * The row count of the measured population (V-11 — `population` is a NUMBER).
 *
 * The D33 artefact published `population` as an OBJECT (`{ filter, count }`)
 * ⇒ the reader NORMALISES it back to the row count ⇒ the public contract of
 * `legacyTextDrift.population` (`number | null`) holds for an artefact of
 * either vintage — a reader never has to know which producer wrote the file.
 */
function populationCountOf(parsed: any): number | null {
  if (Number.isFinite(parsed?.population)) return parsed.population;
  const count = parsed?.population?.count;
  return Number.isFinite(count) ? count : null;
}

/**
 * The filter literal of the measured population (V-11 — additive).
 *
 * The producer publishes it as `populationFilter`; the D33 artefact carried it
 * inside the `population` object ⇒ both are read ⇒ a reader can always tell
 * WHICH population the number describes.
 */
function populationFilterOf(parsed: any): string {
  return parsed?.populationFilter ?? parsed?.population?.filter ?? '';
}

/** Read the stored drift measurement (the unmeasured shape when absent). */
export function readDriftArtefact(dir?: string): Record<string, unknown> {
  try {
    const file = path.join(dir ?? evidenceDir(), DRIFT_ARTEFACT);
    if (!fs.existsSync(file)) return { ...UNMEASURED };
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed?.measured) return { ...UNMEASURED };
    return {
      ...parsed,
      population: populationCountOf(parsed),
      populationFilter: populationFilterOf(parsed),
      populationSource: parsed.populationSource ?? DRIFT_POPULATION_SOURCE,
    };
  } catch (err) {
    logger.warn({ err }, '[KbVector] the drift artefact is unreadable — reported as unmeasured');
    return { ...UNMEASURED };
  }
}
