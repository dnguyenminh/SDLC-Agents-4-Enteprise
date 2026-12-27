/**
 * SA4E-454 — Unit tests for the canonical relationship-kind contract.
 *
 * Guards the single-source-of-truth invariant: the TypeScript union, the SQL
 * CHECK clause and the static SQL migration artifact must all list exactly the
 * same kinds, otherwise the schema/parser drift that aborted the full-index run
 * can come back.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  FALLBACK_RELATIONSHIP_KIND,
  RELATIONSHIP_KINDS,
  hasCanonicalRelationshipKindCheck,
  isRelationshipKind,
  normalizeRelationshipKind,
  parseRelationshipKindCheck,
  preserveOriginalRelationshipKind,
  relationshipKindCheckClause,
  relationshipKindSqlLiterals,
} from '../relationship-kinds.js';
import { buildGraphSchema } from '../graph-schema-ddl.js';

const SQL_MIGRATION_PATH = join(process.cwd(), 'src/engine/graph/migrations/002-graph-schema.sql');

describe('SA4E-454: canonical relationship-kind contract', () => {
  it('declares the 12 kinds the parsers emit', () => {
    expect(RELATIONSHIP_KINDS).toHaveLength(12);
    expect([...RELATIONSHIP_KINDS]).toEqual([
      'calls', 'imports', 'inherits', 'implements', 'uses', 'decorates',
      'dml', 'soql', 'trigger-on', 'wire', 'apex-import', 'references',
    ]);
  });

  it('renders the CHECK clause from the canonical list', () => {
    expect(relationshipKindSqlLiterals()).toBe(
      "'calls','imports','inherits','implements','uses','decorates','dml','soql','trigger-on','wire','apex-import','references'",
    );
    expect(relationshipKindCheckClause()).toBe(
      `CHECK(kind IN (${relationshipKindSqlLiterals()}))`,
    );
  });

  it('embeds the canonical CHECK in every runtime DDL builder', () => {
    for (const engine of ['sqlite', 'postgresql']) {
      expect(buildGraphSchema(engine)).toContain(relationshipKindCheckClause());
    }
  });

  it('keeps the static SQL migration artifact in sync with the canonical list', () => {
    const ddl = readFileSync(SQL_MIGRATION_PATH, 'utf-8');
    const kinds = parseRelationshipKindCheck(ddl);
    expect(kinds).not.toBeNull();
    expect([...(kinds ?? [])].sort()).toEqual([...RELATIONSHIP_KINDS].sort());
    expect(hasCanonicalRelationshipKindCheck(ddl)).toBe(true);
  });

  it('recognises canonical kinds and rejects unknown ones', () => {
    for (const kind of RELATIONSHIP_KINDS) expect(isRelationshipKind(kind)).toBe(true);
    expect(isRelationshipKind('future-kind')).toBe(false);
    expect(isRelationshipKind(undefined)).toBe(false);
    expect(isRelationshipKind(42)).toBe(false);
  });
});

describe('SA4E-454: relationship-kind normalization', () => {
  it('keeps canonical kinds untouched', () => {
    for (const kind of RELATIONSHIP_KINDS) {
      expect(normalizeRelationshipKind(kind)).toEqual({ kind, originalKind: null });
    }
  });

  it('normalizes an unknown kind to a contract kind and reports the original', () => {
    const normalized = normalizeRelationshipKind('future-kind');
    expect(normalized.kind).toBe(FALLBACK_RELATIONSHIP_KIND);
    expect(normalized.kind).toBe('uses');
    expect(normalized.originalKind).toBe('future-kind');
  });

  it('preserves the original kind in the relationship metadata', () => {
    expect(preserveOriginalRelationshipKind({ role: 'x' }, 'future-kind')).toEqual({
      role: 'x', originalKind: 'future-kind',
    });
    expect(preserveOriginalRelationshipKind(undefined, 'future-kind')).toEqual({
      originalKind: 'future-kind',
    });
    expect(preserveOriginalRelationshipKind({ role: 'x' }, null)).toEqual({ role: 'x' });
    expect(preserveOriginalRelationshipKind(undefined, null)).toBeNull();
  });
});
