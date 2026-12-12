/**
 * SA4E-419 — read the V6 symbol graph of a snapshot into chunker inputs:
 * symbols grouped per file (external declarations separate) + resolved deps.
 */

import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import type { ChunkDeps, ChunkSymbolInput } from './ast-chunker.js';

export interface ChunkInputs {
  symbolsByFile: Map<string, ChunkSymbolInput[]>;
  external: ChunkSymbolInput[];
  depsBySymbolId: Map<string, ChunkDeps>;
}

export async function loadChunkInputs(db: QueryDatabaseAdapter, snapshotId: string): Promise<ChunkInputs> {
  const symbols = await db.allAsync<any>(
    `SELECT cs.id, cs.name, cs.kind, cs.signature, cs.doc_comment, cs.start_line, cs.end_line,
            cs.parent_id, cs.sfr_id, f.relative_path
     FROM code_symbol cs
     LEFT JOIN source_file_revision f ON f.id = cs.sfr_id
     WHERE cs.snapshot_id = ?
     ORDER BY f.relative_path, cs.start_line`,
    [snapshotId],
  );
  const rels = await db.allAsync<any>(
    `SELECT from_symbol_id, to_symbol_id, kind FROM symbol_relationship WHERE snapshot_id = ?`,
    [snapshotId],
  );
  const symbolsByFile = new Map<string, ChunkSymbolInput[]>();
  const external: ChunkSymbolInput[] = [];
  for (const s of symbols) {
    const input: ChunkSymbolInput = {
      id: s.id, name: s.name, kind: s.kind, signature: s.signature,
      docComment: s.doc_comment, startLine: s.start_line, endLine: s.end_line,
      parentId: s.parent_id, sfrId: s.sfr_id ?? null, isExternal: false,
    };
    if (!s.relative_path) {
      external.push(input);
      continue;
    }
    const list = symbolsByFile.get(s.relative_path) ?? [];
    list.push(input);
    symbolsByFile.set(s.relative_path, list);
  }
  return { symbolsByFile, external, depsBySymbolId: buildDeps(symbols, rels) };
}

/** Dependency names per source symbol; relationships without a resolved target are skipped. */
function buildDeps(symbols: Array<{ id: string; name: string }>, rels: any[]): Map<string, ChunkDeps> {
  const nameById = new Map(symbols.map((s) => [s.id, s.name]));
  const depsBySymbolId = new Map<string, ChunkDeps>();
  for (const r of rels) {
    const targetName = r.to_symbol_id ? nameById.get(r.to_symbol_id) : undefined;
    if (!targetName) continue; // dangling/unresolved target: never emit "null" into embeddings
    const deps = depsBySymbolId.get(r.from_symbol_id) ?? { imports: [], calls: [], refs_types: [] };
    if (r.kind === 'CALLS') deps.calls.push(targetName);
    else if (r.kind === 'IMPORTS') deps.imports.push(targetName);
    else if (r.kind === 'USES' || r.kind === 'INHERITS') deps.refs_types.push(targetName);
    depsBySymbolId.set(r.from_symbol_id, deps);
  }
  return depsBySymbolId;
}
