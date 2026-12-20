/**
 * The durable schema ledger of the controlled migrations.
 *
 * SA4E-460 / C2 (TDD §4.6). The ledger row is written in the SAME transaction
 * as the DDL of its version — a schema without its ledger row (and a ledger
 * row without its schema) is a mismatch in either direction.
 *
 * The checksum is the sha256 of the ORDERED statement list of the version —
 * deterministic, engine-aware and reproducible by the CLI and by the
 * read-only reconciler.
 */

import { createHash } from 'node:crypto';
import {
  CHUNK_MIGRATION_NAME, CHUNK_MIGRATION_VERSION,
} from '../010-add-knowledge-chunk-ddl.js';

/** The ledger row of one controlled version. */
export interface ChunkSchemaLedgerRow {
  readonly version: number;
  readonly name: string;
  readonly applied_at: string;
  readonly applied_by: string;
  readonly backup_ref: string;
  readonly statement_count: number;
  readonly checksum: string;
}

/** The sha256 of the ordered statement list (hex). */
export function computeChunkSchemaChecksum(statements: readonly string[]): string {
  const canonical = statements.map((statement) => statement.trim()).join('\n');
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/** The options of a ledger row. */
export interface ChunkLedgerOptions {
  readonly appliedBy: string;
  readonly backupRef: string;
  readonly statements: readonly string[];
  readonly appliedAt?: string;
}

/** Build the ledger row of version 010. */
export function buildChunkLedgerRow(options: ChunkLedgerOptions): ChunkSchemaLedgerRow {
  return buildVersionedLedgerRow(options, CHUNK_MIGRATION_VERSION, CHUNK_MIGRATION_NAME);
}

/**
 * Build the ledger row of ANY controlled version — SA4E-461 Wave 2 (TDD §4.4:
 * version 20 `add_knowledge_chunk_project_id` rides the same ledger contract:
 * one row per version, checksum = sha256 of the ordered statement list).
 */
export function buildVersionedLedgerRow(
  options: ChunkLedgerOptions, version: number, name: string,
): ChunkSchemaLedgerRow {
  return {
    version,
    name,
    applied_at: options.appliedAt ?? new Date().toISOString(),
    applied_by: options.appliedBy,
    backup_ref: options.backupRef,
    statement_count: options.statements.length,
    checksum: computeChunkSchemaChecksum(options.statements),
  };
}
