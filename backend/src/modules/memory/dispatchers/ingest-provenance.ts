/**
 * SA4E-473 / SA4E-478 — provenance of an extracted (multimodal) or fetched (web) entry.
 * The contract lives in `knowledge_entries.structured_map.provenance` (+ the `source` column and
 * provenance tags), so no migration is needed and it is queryable on SQLite and PostgreSQL alike.
 */
import { loadFileMetadata } from '../../../engine/indexer/file-scanner.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';

/** The provenance record stored per entry (all values are non-null strings). */
export type ProvenanceRecord = Record<string, string>;

/** Drop the undefined fields of a typed provenance (every stored value is a non-null string). */
export function toProvenanceRecord(p: object): ProvenanceRecord {
  return Object.fromEntries(Object.entries(p).filter(([, v]) => typeof v === 'string')) as ProvenanceRecord;
}

/** The structured map of an ingested entry: git file metadata + the provenance (when extracted/fetched). */
export function buildStructuredMap(workspace: string, filePath: string, provenance?: ProvenanceRecord): string | undefined {
  const meta = loadFileMetadata(workspace)[filePath.replace(/\\/g, '/')];
  const map: Record<string, unknown> = meta
    ? { fileCreatedAt: meta.fileCreatedAt, fileAuthor: meta.fileAuthor, fileVersion: meta.fileVersion }
    : {};
  if (provenance) map.provenance = provenance;
  return Object.keys(map).length > 0 ? JSON.stringify(map) : undefined;
}

/** Searchable tags that mirror the provenance (media type + extraction method). */
export function provenanceTags(provenance?: ProvenanceRecord): string[] {
  if (!provenance) return [];
  return [`media:${provenance.mediaType}`, `extraction:${provenance.extractionMethod}`];
}

/** Read the stored provenance of an entry (null when the entry has none). */
export async function readEntryProvenance(db: DatabaseAdapter, entryId: number): Promise<ProvenanceRecord | null> {
  const row = await db.getAsync<{ structured_map: string | null }>('SELECT structured_map FROM knowledge_entries WHERE id = ?', [entryId]);
  if (!row?.structured_map) return null;
  const parsed = JSON.parse(row.structured_map) as { provenance?: ProvenanceRecord };
  return parsed.provenance ?? null;
}
