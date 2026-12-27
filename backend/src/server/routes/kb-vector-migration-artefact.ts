/**
 * The migration-artefact reader of the KB vector store — SA4E-467 (TDD §6.1).
 *
 * N6 (TDD §6.1): `legacyPool.skippedByReason` is keyed by the SKIP REASON of
 * the verdict function (`hash_backend_signature_not_comparable`,
 * `byte_length_or_not_finite`, `l2_norm_out_of_range:<value>`) — NEVER by
 * `provenance_source`. The two vocabularies must not be mixed:
 *   - `provenance_source` describes WHERE a row came from
 *     (`vectors.byProvenanceSource`),
 *   - the skip reason describes WHY a row was skipped.
 *
 * The reason breakdown is produced by the migration run (the verdict function
 * lives in the application layer) ⇒ the endpoint serves the STORED artefact.
 */
import fs from 'node:fs';
import path from 'node:path';
import pino from 'pino';
import { evidenceDir } from './kb-vector-drift-artefact.js';

/** The artefact file (written by `migrate-vectors.mjs`). */
export const MIGRATION_ARTEFACT = 'kb-vector-migrate-apply.report.json';

const logger = pino({ name: 'kb-vector-migration-artefact' });
/** The unmeasured shape — every counter is explicitly null. */
const UNMEASURED = {
  measured: false,
  migrated: null,
  skipped: null,
  skippedByReason: {},
  mismatchByReason: {},
  measuredAt: null,
};

/** Read the stored migration measurement (the unmeasured shape when absent or unreadable — the cause is logged). */
export function readMigrationArtefact(
  dir?: string,
  database?: string | null,
): Record<string, unknown> {
  try {
    const file = path.join(dir ?? evidenceDir(), MIGRATION_ARTEFACT);
    if (!fs.existsSync(file)) return { ...UNMEASURED };
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return { ...UNMEASURED };
    // The artefact belongs to ONE database — another database (the SQLite
    // parity fixture, another PostgreSQL database) must never inherit its
    // numbers. An unknown database ⇒ the artefact does not apply.
    const measuredOn = parsed.engine?.database ?? null;
    if (!database || !measuredOn || measuredOn !== database) return { ...UNMEASURED };
    return toMeasured(parsed);
  } catch (err) {
    logger.warn({ err }, '[KbVector] the migration artefact is unreadable — reported as unmeasured');
    return { ...UNMEASURED };
  }
}
/** The measured shape of a valid artefact. */
function toMeasured(parsed: Record<string, any>): Record<string, unknown> {
  return {
    measured: true,
    migrated: Number(parsed.migrated ?? 0),
    skipped: Number(parsed.skipped ?? 0),
    // The REASON vocabulary (N6) — never the provenance vocabulary.
    skippedByReason: parsed.skippedByReason ?? {},
    mismatchByReason: parsed.mismatchByReason ?? {},
    measuredAt: parsed.measuredAt ?? null,
  };
}
