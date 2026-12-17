/**
 * ann-index-names.ts — the ANN index NAMES and the plan-text readers.
 *
 * SA4E-467 (TDD §4.8.3, §9.3.4). PURE — no I/O.
 *
 * G-5 (TDD v3.0) — the V-7 proof is about **the ANN index**, not about "an
 * index": the production query JOINs `knowledge_entries`, so its plan can
 * contain a **btree** `Index Scan on knowledge_vectors` (the join's index)
 * even when the HNSW is NOT used. A loose "any index scan" test would turn
 * that plan into a false PASS — the very defect F2/F3 fixed on the read side.
 *
 * M1 — the index is matched by its **EXACT NAME** against a whitelist: a
 * substring test (`includes('hnsw')`) is a false positive with a btree index
 * whose name merely contains "hnsw" (`idx_kv_hnsw_backup`) and a false
 * negative with the IVFFlat fallback that §4.3 documents.
 */

/**
 * The ANN (HNSW / IVFFlat) index of `knowledge_vectors`.
 *
 * The whitelist is EXACT — it is the ONLY test that decides a verdict.
 */
export const ANN_INDEX_NAMES = Object.freeze([
  'idx_kv_embedding_hnsw',
  'idx_kv_embedding_ivfflat',
]);

/** The default ANN index of `knowledge_vectors` (the HNSW one). */
export const ANN_INDEX_NAME = ANN_INDEX_NAMES[0];

/**
 * Is this index name one of the whitelisted ANN indexes?
 *
 * The EXACT-NAME test — it is the ONLY test that decides a verdict.
 */
export function isAnnIndexName(name: string): boolean {
  const value = (name ?? '').trim().toLowerCase();
  return (ANN_INDEX_NAMES as readonly string[]).includes(value);
}

/**
 * The HEURISTIC — a name that merely LOOKS like an ANN index.
 *
 * It is PUBLISHED for transparency (the report names it as such) and it NEVER
 * decides a verdict: `idx_kv_hnsw_backup` matches it but is NOT an ANN index.
 */
export function looksLikeAnnIndexName(name: string): boolean {
  const value = (name ?? '').trim().toLowerCase();
  return value.includes('hnsw') || value.includes('ivfflat');
}

/**
 * The index names that the index-scan nodes of a plan text name.
 *
 * PostgreSQL prints `Index Scan using <index> on <relation>` — the index name
 * is the token after `using`.
 */
export function indexNamesFromPlan(plan: string): string[] {
  const names = new Set<string>();
  const re = /Index Scan using\s+([A-Za-z0-9_."]+)/gi;
  let match = re.exec(plan ?? '');
  while (match !== null) {
    names.add(match[1].replace(/"/g, ''));
    match = re.exec(plan ?? '');
  }
  return [...names];
}

/**
 * The plan uses the ANN (HNSW) index?
 *
 * The check is about the ANN index (G-5): a plan whose only index scan is the
 * join's btree (`idx_kv_entry`) does NOT prove that the ANN path is used.
 */
export function planUsesAnnIndex(plan: string): boolean {
  return indexNamesFromPlan(plan).some(isAnnIndexName);
}

/**
 * The plan uses ANY index scan?
 *
 * The LOOSE proxy — published for transparency only. It is NOT a V-7 proof
 * (a btree index scan of the join satisfies it).
 */
export function planUsesAnyIndexScan(plan: string): boolean {
  return /Index Scan|Bitmap Index Scan/i.test(plan ?? '');
}
