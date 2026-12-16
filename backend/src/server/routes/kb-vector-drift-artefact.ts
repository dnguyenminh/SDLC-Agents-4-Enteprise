/**
 * The legacy-text-drift artefact reader — SA4E-467 (TDD §6.1).
 *
 * The drift metric (V-10) is measured ONCE by the verification run — it
 * re-embeds the migrated rows with the live ONNX backend, which is far too
 * expensive for an HTTP request. The endpoint therefore serves the STORED
 * value; an unmeasured metric is never presented as a number.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

/** Read the stored drift measurement (the unmeasured shape when absent). */
export function readDriftArtefact(dir?: string): Record<string, unknown> {
  try {
    const file = path.join(dir ?? evidenceDir(), DRIFT_ARTEFACT);
    if (!fs.existsSync(file)) return { ...UNMEASURED };
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed?.measured) return { ...UNMEASURED };
    return { ...parsed, populationSource: parsed.populationSource ?? DRIFT_POPULATION_SOURCE };
  } catch {
    return { ...UNMEASURED };
  }
}
