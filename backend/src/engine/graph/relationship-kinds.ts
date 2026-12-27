/**
 * SA4E-454 — Canonical relationship-kind contract (single source of truth).
 *
 * ROOT CAUSE of SA4E-454: the `relationships.kind` CHECK constraint allowed only
 * 6 kinds ('calls','imports','inherits','implements','uses','decorates') while the
 * parsers emitted 12. Every 'references' (Pega) and 'dml' / 'soql' /
 * 'trigger-on' / 'wire' / 'apex-import' (Salesforce) edge violated the CHECK and
 * aborted the whole full-index run with SQLITE_CONSTRAINT_CHECK.
 *
 * This module is the ONLY place that lists the allowed kinds. The TypeScript
 * union, the SQL CHECK clause and the runtime normalizer are all derived from
 * RELATIONSHIP_KINDS, so the schema and the parsers can no longer drift apart.
 *
 * Consumers:
 *   - graph-schema-ddl.ts / migration-steps.ts → SQL CHECK clause
 *   - parsers/types.ts                          → TypeScript `RelationshipKind`
 *   - parsers/indexer/storage.ts                → pre-INSERT normalization
 *   - graph/graph-repository.ts                 → pre-INSERT normalization
 */

/** Every relationship kind the code graph can store (ordered, canonical). */
export const RELATIONSHIP_KINDS = [
  'calls',
  'imports',
  'inherits',
  'implements',
  'uses',
  'decorates',
  'dml',
  'soql',
  'trigger-on',
  'wire',
  'apex-import',
  'references',
] as const;

/** The canonical relationship-kind union (derived — never hand-edit). */
export type RelationshipKind = (typeof RELATIONSHIP_KINDS)[number];

/**
 * Bucket used when a parser emits a kind that is not part of the contract.
 * 'uses' is the generic "source uses target" edge and — unlike the extended
 * kinds — it is accepted by the OLD 6-value CHECK too, so a normalized insert
 * succeeds even on a database whose constraint has not been upgraded yet.
 */
export const FALLBACK_RELATIONSHIP_KIND: RelationshipKind = 'uses';

/** Metadata key that preserves the original (normalized-away) relationship kind. */
export const RELATIONSHIP_ORIGINAL_KIND_KEY = 'originalKind';

const KIND_SET: ReadonlySet<string> = new Set<string>(RELATIONSHIP_KINDS);

/** True when `value` is one of the canonical relationship kinds. */
export function isRelationshipKind(value: unknown): value is RelationshipKind {
  return typeof value === 'string' && KIND_SET.has(value);
}

/** SQL literal list: `'calls','imports',…` — for `IN (…)` clauses. */
export function relationshipKindSqlLiterals(): string {
  return RELATIONSHIP_KINDS.map((kind) => `'${kind}'`).join(',');
}

/** The CHECK clause for `relationships.kind`, derived from the canonical list. */
export function relationshipKindCheckClause(): string {
  return `CHECK(kind IN (${relationshipKindSqlLiterals()}))`;
}

/** Result of normalizing a parser-emitted relationship kind. */
export interface NormalizedRelationshipKind {
  /** Kind to persist — always part of the contract. */
  kind: RelationshipKind;
  /** Original kind when it had to be normalized (null when unchanged). */
  originalKind: string | null;
}

/**
 * Normalize a kind emitted by a parser.
 * Unknown/future kinds fall back to a contract kind so the INSERT can never
 * violate the CHECK constraint. The caller preserves the original value in the
 * free-form `metadata` column (see `preserveOriginalRelationshipKind`).
 */
export function normalizeRelationshipKind(kind: string): NormalizedRelationshipKind {
  if (isRelationshipKind(kind)) return { kind, originalKind: null };
  return { kind: FALLBACK_RELATIONSHIP_KIND, originalKind: kind };
}

/**
 * Merge the original kind into the relationship metadata so no information is
 * lost when a kind had to be normalized.
 */
export function preserveOriginalRelationshipKind(
  metadata: Record<string, unknown> | undefined | null,
  originalKind: string | null,
): Record<string, unknown> | null {
  if (!originalKind) return metadata ?? null;
  return { ...(metadata ?? {}), [RELATIONSHIP_ORIGINAL_KIND_KEY]: originalKind };
}

/**
 * Extract the kind literals of a `CHECK(kind IN (…))` clause from a DDL string.
 * Returns null when the DDL carries no such clause.
 */
export function parseRelationshipKindCheck(ddl: string): string[] | null {
  const clause = ddl.match(/CHECK\s*\(\s*kind\s+IN\s*\([^)]*\)\s*\)/i);
  if (!clause) return null;
  const literals = clause[0].match(/'([^']*)'/g) ?? [];
  return literals.map((literal) => literal.slice(1, -1));
}

/** True when a DDL string already carries the canonical kind CHECK clause. */
export function hasCanonicalRelationshipKindCheck(ddl: string): boolean {
  const kinds = parseRelationshipKindCheck(ddl);
  if (!kinds || kinds.length !== RELATIONSHIP_KINDS.length) return false;
  const canonical = new Set<string>(RELATIONSHIP_KINDS);
  return kinds.every((kind) => canonical.has(kind));
}
