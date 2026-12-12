/**
 * Relationship writer for the indexer storage layer.
 * Split out of ./storage.ts so both modules stay within the repo size gate
 * (≤ 200 lines/file, ≤ 20 logical SLOC per function).
 *
 * SA4E-454: the relationship kind is normalized BEFORE the INSERT (deterministic,
 * inside the caller's transaction) so the statement can never violate the
 * relationships.kind CHECK constraint. An unknown/future kind falls back to a
 * contract kind and the original value is preserved in the metadata column.
 */

import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { ParseResult } from '../types.js';
import {
  normalizeRelationshipKind,
  preserveOriginalRelationshipKind,
} from '../../graph/relationship-kinds.js';

/** INSERT statement for a relationship row (kind is pre-normalized). */
const INSERT_RELATIONSHIP_SQL = 'INSERT INTO relationships (project_id, source_symbol_id, target_symbol, target_symbol_id, kind, file_path, line, metadata) VALUES (?, ?, ?, ?, ?, ?, ?, ?)';

/** Build the INSERT parameters of one relationship (SA4E-454). */
function relationshipParams(
  rel: ParseResult['relationships'][number],
  filePath: string, projectId: string,
  sourceId: number, targetId: number | null,
): unknown[] {
  const normalized = normalizeRelationshipKind(rel.kind);
  const metadata = preserveOriginalRelationshipKind(rel.metadata, normalized.originalKind);
  return [
    projectId, sourceId, rel.targetSymbol, targetId,
    normalized.kind, filePath, rel.line,
    metadata ? JSON.stringify(metadata) : null,
  ];
}

/**
 * Insert the relationships of a parsed file.
 * Runs inside the caller's transaction — errors propagate (SA4E-104).
 */
export async function storeRelationships(
  adapter: DatabaseAdapter, filePath: string, result: ParseResult, projectId: string,
  symbolIds: Map<string, number>,
): Promise<void> {
  for (const rel of result.relationships) {
    const sourceId = symbolIds.get(rel.sourceSymbol);
    if (!sourceId) continue;
    const targetId = symbolIds.get(rel.targetSymbol) ?? null;
    await adapter.runAsync(
      INSERT_RELATIONSHIP_SQL,
      relationshipParams(rel, filePath, projectId, sourceId, targetId),
    );
  }
}
