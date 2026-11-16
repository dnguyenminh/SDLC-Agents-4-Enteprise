/**
 * SA4E-413/SA4E-411 DEV-FIX-1 — V7 trigger generators.
 *  1. Same-snapshot ownership triggers missing from V6 (TA-REVIEW-A 413-B1).
 *  2. Snapshot immutability after publication (SEC-09): a READY snapshot can
 *     only move to SUPERSEDED and its graph artifacts become read-only.
 * Triggers are generated (not hand-copied) so insert/update variants cannot drift.
 */

const PREFIX = 'trg_16k_v7';

interface OwnershipRule {
  name: string;
  table: string;
  /** Columns watched by the UPDATE variant. */
  updateOf: string;
  /** Optional NULL-guard, e.g. "NEW.resolved_symbol_id IS NOT NULL". */
  when?: string;
  message: string;
  /** SQL that returns a row when the relation is VALID (trigger aborts otherwise). */
  validIf: string;
}

const SNAP = 'NEW.snapshot_id';
const sfrMatchesSnapshot = (snap: string) =>
  `SELECT 1 FROM source_file_revision f JOIN code_index_snapshot s ON s.id = ${snap}
   WHERE f.id = NEW.sfr_id AND f.repository_id = s.repository_id AND f.commit_id = s.commit_id`;

const OWNERSHIP_RULES: OwnershipRule[] = [
  {
    name: 'embedding_chunk', table: 'code_embedding', updateOf: 'chunk_id, embedding_set_id',
    message: 'code_embedding.chunk_id must belong to the snapshot of its embedding_set',
    validIf: `SELECT 1 FROM code_chunk c JOIN embedding_set es ON es.id = NEW.embedding_set_id
              WHERE c.id = NEW.chunk_id AND c.snapshot_id = es.code_index_snapshot_id`,
  },
  {
    name: 'occres_occ', table: 'symbol_occurrence_resolution', updateOf: 'occurrence_id',
    message: 'symbol_occurrence_resolution.occurrence_id must belong to the same snapshot',
    validIf: `SELECT 1 FROM symbol_occurrence o WHERE o.id = NEW.occurrence_id AND o.snapshot_id = ${SNAP}`,
  },
  {
    name: 'occres_sym', table: 'symbol_occurrence_resolution', updateOf: 'resolved_symbol_id',
    when: 'NEW.resolved_symbol_id IS NOT NULL',
    message: 'symbol_occurrence_resolution.resolved_symbol_id must belong to the same snapshot',
    validIf: `SELECT 1 FROM code_symbol s WHERE s.id = NEW.resolved_symbol_id AND s.snapshot_id = ${SNAP}`,
  },
  {
    name: 'sym_sfr', table: 'code_symbol', updateOf: 'sfr_id', when: 'NEW.sfr_id IS NOT NULL',
    message: 'code_symbol.sfr_id must match the snapshot repository and commit',
    validIf: sfrMatchesSnapshot(SNAP),
  },
  {
    name: 'occ_sfr', table: 'symbol_occurrence', updateOf: 'sfr_id',
    message: 'symbol_occurrence.sfr_id must match the snapshot repository and commit',
    validIf: sfrMatchesSnapshot(SNAP),
  },
  {
    name: 'chunk_sfr', table: 'code_chunk', updateOf: 'sfr_id', when: 'NEW.sfr_id IS NOT NULL',
    message: 'code_chunk.sfr_id must match the snapshot repository and commit',
    validIf: sfrMatchesSnapshot(SNAP),
  },
  {
    name: 'drs_module', table: 'dependency_resolution_snapshot', updateOf: 'module_id',
    message: 'dependency_resolution_snapshot.module_id must belong to the same snapshot',
    validIf: `SELECT 1 FROM code_module m WHERE m.id = NEW.module_id AND m.snapshot_id = ${SNAP}`,
  },
  {
    name: 'refstate_snap', table: 'repository_ref_index_state', updateOf: 'active_code_index_snapshot_id, repository_id',
    message: 'repository_ref_index_state snapshot must belong to the same repository',
    validIf: `SELECT 1 FROM code_index_snapshot s
              WHERE s.id = NEW.active_code_index_snapshot_id AND s.repository_id = NEW.repository_id`,
  },
  {
    name: 'gitref_commit', table: 'git_ref', updateOf: 'target_commit_id, repository_id',
    message: 'git_ref.target_commit_id must belong to the same repository',
    validIf: `SELECT 1 FROM git_commit c WHERE c.id = NEW.target_commit_id AND c.repository_id = NEW.repository_id`,
  },
];

function ownershipSql(r: OwnershipRule): string {
  const when = r.when ? ` WHEN ${r.when}` : '';
  const body = `BEGIN SELECT RAISE(ABORT, 'SA4E-413: ${r.message}') WHERE NOT EXISTS (${r.validIf}); END;`;
  return [
    `CREATE TRIGGER IF NOT EXISTS ${PREFIX}_${r.name}_i BEFORE INSERT ON ${r.table}${when} ${body}`,
    `CREATE TRIGGER IF NOT EXISTS ${PREFIX}_${r.name}_u BEFORE UPDATE OF ${r.updateOf} ON ${r.table}${when} ${body}`,
  ].join('\n');
}

/** Graph artifact tables frozen once the snapshot leaves BUILDING/PENDING. */
export const IMMUTABLE_ARTIFACT_TABLES = [
  'code_module', 'code_symbol', 'symbol_occurrence', 'symbol_occurrence_resolution',
  'symbol_relationship', 'relationship_evidence', 'dependency_resolution_snapshot',
] as const;

const FROZEN = `('READY','SUPERSEDED')`;
const frozenCheck = (ref: 'NEW' | 'OLD') =>
  `SELECT RAISE(ABORT, 'SA4E-413: snapshot is immutable once READY/SUPERSEDED (SEC-09)')
   WHERE EXISTS (SELECT 1 FROM code_index_snapshot s WHERE s.id = ${ref}.snapshot_id AND s.status IN ${FROZEN});`;

function immutabilitySql(): string {
  const statements = [
    `CREATE TRIGGER IF NOT EXISTS ${PREFIX}_snap_status BEFORE UPDATE OF status ON code_index_snapshot
     WHEN (OLD.status = 'READY' AND NEW.status NOT IN ('READY','SUPERSEDED'))
       OR (OLD.status = 'SUPERSEDED' AND NEW.status <> 'SUPERSEDED')
     BEGIN SELECT RAISE(ABORT, 'SA4E-413: READY snapshot can only become SUPERSEDED (SEC-09)'); END;`,
  ];
  for (const t of IMMUTABLE_ARTIFACT_TABLES) {
    statements.push(
      `CREATE TRIGGER IF NOT EXISTS ${PREFIX}_frozen_${t}_i BEFORE INSERT ON ${t} BEGIN ${frozenCheck('NEW')} END;`,
      `CREATE TRIGGER IF NOT EXISTS ${PREFIX}_frozen_${t}_u BEFORE UPDATE ON ${t} BEGIN ${frozenCheck('OLD')} ${frozenCheck('NEW')} END;`,
      `CREATE TRIGGER IF NOT EXISTS ${PREFIX}_frozen_${t}_d BEFORE DELETE ON ${t} BEGIN ${frozenCheck('OLD')} END;`,
    );
  }
  return statements.join('\n');
}

/** SEC-07: an approval decision is final — no UPDATE may change it once not PENDING. */
const APPROVAL_FINAL_SQL = `CREATE TRIGGER IF NOT EXISTS ${PREFIX}_approval_final BEFORE UPDATE OF decision ON approval_request
  WHEN OLD.decision <> 'PENDING'
  BEGIN SELECT RAISE(ABORT, 'SA4E-416: approval decision is final (SEC-07)'); END;`;

/** Full V7 trigger script (ownership, immutability, approval gate). */
export function buildV7TriggerSql(): string {
  return [...OWNERSHIP_RULES.map(ownershipSql), immutabilitySql(), APPROVAL_FINAL_SQL].join('\n');
}
