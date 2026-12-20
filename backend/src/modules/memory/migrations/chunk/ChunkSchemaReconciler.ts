/**
 * The READ-ONLY reconciler of the chunk schema.
 *
 * SA4E-460 / C2 (TDD §4.6). It compares the live schema with the durable
 * ledger and NEVER mutates the database — no DDL, no DML, no transaction.
 *
 * Two-way mismatch (both directions fail):
 *   - a ledger row without its schema  -> FAIL
 *   - a schema without its ledger row  -> FAIL
 *
 * The verdict drives the chunk health: a mismatch is HTTP 503.
 */

import {
  CHUNK_MIGRATION_VERSION, CHUNK_SCHEMA_TABLES,
  buildCanonicalVersion10Statements, type ChunkMigrationEngine,
} from '../010-add-knowledge-chunk-ddl.js';
import { CHUNK_VECTOR_PROJECT_VERSION } from '../020-add-knowledge-chunk-project-id-ddl.js';
import { computeChunkSchemaChecksum, type ChunkSchemaLedgerRow } from './ChunkSchemaLedger.js';
import { CLI_ERROR_CODES } from './cli-error-codes.js';

/** The verdict of the reconciliation. */
export type ChunkSchemaVerdict = 'PASS' | 'FAIL' | 'ABSENT';

/** The read-only view of the live schema the reconciler needs. */
export interface ChunkSchemaReader {
  /** Does the named table exist in the CURRENT schema? */
  tableExists(table: string): Promise<boolean>;
  /** The ledger row of the version — `null` when it does not exist. */
  readLedgerRow(version: number): Promise<ChunkSchemaLedgerRow | null>;
  /**
   * SA4E-461 Wave 2 — does the named column exist in the CURRENT schema?
   * (version-20 drift detection: `knowledge_chunk_vector.project_id`).
   */
  columnExists?(table: string, column: string): Promise<boolean>;
}

/** The measured state of the four chunk tables. */
export interface ChunkTableState {
  readonly present: readonly string[];
  readonly missing: readonly string[];
}

/** The result of one reconciliation. */
export interface ChunkSchemaReconciliation {
  readonly verdict: ChunkSchemaVerdict;
  readonly reconciled: boolean;
  readonly status: 'healthy' | 'unhealthy';
  readonly httpStatus: 200 | 503;
  readonly reasonCode: string | null;
  readonly reason: string | null;
  readonly ledgerVersion: number | null;
  readonly liveVersion: number | null;
  readonly missingTables: readonly string[];
  readonly expectedChecksum: string;
  readonly ledgerChecksum: string | null;
  /**
   * SA4E-461 Wave 2 — the version-20 state (TDD §4.4): `APPLIED` (ledger row
   * 20 + the `project_id` column), `ABSENT` (neither — the version was never
   * installed; NOT a mismatch, the vector predicate simply stays off) or
   * `MISMATCH` (exactly one of the two — drift, KB_CHUNK_SCHEMA_MISMATCH).
   * `null` when the version-20 check did not run (verdict not PASS, or the
   * reader cannot probe columns).
   */
  readonly version20: 'APPLIED' | 'ABSENT' | 'MISMATCH' | null;
  readonly ledgerVersion20: number | null;
}

/** Measure which of the four chunk tables exist. */
export async function readChunkTableState(reader: ChunkSchemaReader): Promise<ChunkTableState> {
  const present: string[] = [];
  const missing: string[] = [];
  for (const table of CHUNK_SCHEMA_TABLES) {
    if (await reader.tableExists(table)) present.push(table);
    else missing.push(table);
  }
  return { present, missing };
}

/**
 * The pure verdict — the reconciliation logic without any I/O.
 *
 * `ABSENT` means the chunk schema was never installed (no ledger row and no
 * table): that is NOT a mismatch, the chunk feature is simply disabled.
 */
export function buildChunkReconciliation(
  tables: ChunkTableState,
  ledger: ChunkSchemaLedgerRow | null,
  engine: ChunkMigrationEngine,
): ChunkSchemaReconciliation {
  const base = buildReconciliationBase(tables, ledger, engine);
  if (!ledger && tables.missing.length === CHUNK_SCHEMA_TABLES.length) {
    return absentReconciliation(base);
  }
  if (!ledger) {
    return failReconciliation(base, 'the chunk schema exists without its ledger row');
  }
  if (tables.missing.length > 0) {
    return failReconciliation(base, 'the ledger row exists without the complete chunk schema');
  }
  if (ledger.checksum !== base.expectedChecksum) {
    return failReconciliation(base, 'the ledger checksum differs from the canonical statement list');
  }
  return passReconciliation(base);
}

/** The measured part of the verdict — the same for every branch. */
function buildReconciliationBase(
  tables: ChunkTableState,
  ledger: ChunkSchemaLedgerRow | null,
  engine: ChunkMigrationEngine,
): ReconciliationBase {
  return {
    ledgerVersion: ledger?.version ?? null,
    liveVersion: tables.missing.length === 0 ? CHUNK_MIGRATION_VERSION : null,
    missingTables: tables.missing,
    expectedChecksum: computeChunkSchemaChecksum(buildCanonicalVersion10Statements(engine)),
    ledgerChecksum: ledger?.checksum ?? null,
    version20: null,
    ledgerVersion20: null,
  };
}

/**
 * SA4E-461 Wave 2 — the pure version-20 verdict (TDD §4.4).
 *
 * ABSENT-tolerant by design: version 20 is a CONTROLLED-ONLY migration that
 * is NOT installed on every environment yet — `ABSENT` (neither the ledger
 * row nor the column) keeps the boot healthy; exactly ONE of the two is
 * drift (`MISMATCH` => KB_CHUNK_SCHEMA_MISMATCH, HTTP 503).
 */
export function buildVersion20State(
  ledger20: ChunkSchemaLedgerRow | null,
  columnPresent: boolean,
): 'APPLIED' | 'ABSENT' | 'MISMATCH' {
  if (ledger20 && columnPresent) return 'APPLIED';
  if (!ledger20 && !columnPresent) return 'ABSENT';
  return 'MISMATCH';
}

/** The chunk schema was never installed — NOT a mismatch. */
function absentReconciliation(base: ReconciliationBase): ChunkSchemaReconciliation {
  return {
    ...base, verdict: 'ABSENT', reconciled: false, status: 'unhealthy', httpStatus: 503,
    reasonCode: null, reason: 'the chunk schema is not installed',
  };
}

/** The live schema and the ledger agree. */
function passReconciliation(base: ReconciliationBase): ChunkSchemaReconciliation {
  return {
    ...base, verdict: 'PASS', reconciled: true, status: 'healthy', httpStatus: 200,
    reasonCode: null, reason: null,
  };
}

/** The measured part of the verdict. */
type ReconciliationBase = Omit<ChunkSchemaReconciliation,
  'verdict' | 'reconciled' | 'status' | 'httpStatus' | 'reasonCode' | 'reason'>;

/** A failing reconciliation — always HTTP 503 with the schema-mismatch code. */
function failReconciliation(base: ReconciliationBase, reason: string): ChunkSchemaReconciliation {
  return {
    ...base, verdict: 'FAIL', reconciled: false, status: 'unhealthy', httpStatus: 503,
    reasonCode: CLI_ERROR_CODES.SCHEMA_MISMATCH, reason,
  };
}

/** The read-only reconciler — the only public entry point of this module. */
export class ChunkSchemaReconciler {
  constructor(
    private readonly reader: ChunkSchemaReader,
    private readonly engine: ChunkMigrationEngine,
  ) {}

  /** Reconcile the live schema with the ledger — READ ONLY. */
  async reconcile(): Promise<ChunkSchemaReconciliation> {
    const tables = await readChunkTableState(this.reader);
    const ledger = await this.reader.readLedgerRow(CHUNK_MIGRATION_VERSION);
    const result = buildChunkReconciliation(tables, ledger, this.engine);
    // SA4E-461 Wave 2 (TDD §4.4): the version-20 check runs ONLY on a PASSing
    // version-10 baseline — ABSENT/FAIL keep their verdict untouched.
    if (result.verdict !== 'PASS' || !this.reader.columnExists) return result;
    const ledger20 = await this.reader.readLedgerRow(CHUNK_VECTOR_PROJECT_VERSION);
    const columnPresent = await this.reader.columnExists('knowledge_chunk_vector', 'project_id');
    const version20 = buildVersion20State(ledger20, columnPresent);
    if (version20 === 'MISMATCH') {
      const drifted = ledger20
        ? 'the version-20 ledger row exists without the project_id column'
        : 'the project_id column exists without its version-20 ledger row';
      return {
        ...result,
        verdict: 'FAIL', reconciled: false, status: 'unhealthy', httpStatus: 503,
        reasonCode: CLI_ERROR_CODES.SCHEMA_MISMATCH,
        reason: `version 20 drift: ${drifted}`,
        version20, ledgerVersion20: ledger20?.version ?? null,
      };
    }
    return { ...result, version20, ledgerVersion20: ledger20?.version ?? null };
  }
}
