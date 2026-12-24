/**
 * SA4E-460 / H6 — the non-exposure proof (TDD §3.7, §11.4).
 *
 * TWO proofs, exactly as the TDD demands:
 *
 *   1. the SOURCE proof — the transitive import closure of the H6 routes and
 *      of every exposed KB read surface contains NO vector read service
 *      (`VectorSearchService`) and NO chunk-vector search method;
 *   2. the RUNTIME proof — a SEPARATE instance, started on a FREE port by
 *      this test, publishes its LIVE route inventory: the H6 routes are
 *      mounted and NO vector/chunk READ route is registered.
 *
 * The production instance (:48721) is NEVER touched — the test spawns its own
 * instance with an isolated temp data directory.
 *
 * `POST /api/engine/search` is the pinned engine snapshot route — it is
 * explicitly OUTSIDE the H6 scope (TDD §3.7) and reaches no KB chunk vector.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  collectImportClosure, findForbiddenSymbols, relativeToBackend,
} from './sa4e-460-h6-import-closure.js';
import {
  startInventoryInstance, stopInventoryInstance, type InventoryInstance,
} from './sa4e-460-h6-instance.js';
import {
  EVIDENCE_DIR, FORBIDDEN_PATHS, H6_PATHS, writeH6Evidence,
} from './sa4e-460-h6-evidence.js';

const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC_ROOT = path.join(BACKEND_ROOT, 'src');

/** The H6 route files (FSD §3.6.6–§3.6.10). */
const H6_ROUTE_FILES = [
  'modules/memory/server/routes/kb-chunk-routes.ts',
  'modules/memory/server/routes/kb-chunk-stats.ts',
  'modules/memory/server/routes/kb-quarantine-routes.ts',
  'modules/memory/server/routes/kb-audit-routes.ts',
  'modules/memory/server/routes/kb-route-scope.ts',
  'modules/memory/server/routes/kb-route-payload.ts',
  'modules/memory/server/routes/kb-boot-scan.ts',
  'server/routes/kb-vector-routes.ts',
  'server/routes/kb-vector-c2.ts',
  'server/routes/kb-vector-stats.ts',
];

/** The exposed KB read surfaces of the H6 table (TDD §3.7). */
const KB_SEARCH_SURFACES = [
  'server/routes/kb-api.ts',
  'modules/memory/dispatchers/dispatcher.ts',
  'modules/memory/dispatchers/search.ts',
  'server/routes/admin/kb-entries.ts',
  'server/routes/admin/kb-graph.ts',
];

/**
 * The vector read primitives that must NOT be reachable from a read surface.
 *
 * `VectorSearchService` is the shipped KB vector read service (TDD §3.3: it
 * is imported only by the tests). The `*ChunkVectorStore*` names are the
 * Wave 2 chunk-vector read store — they must not exist yet.
 *
 * The engine's own `vectorSearch` (the symbol-search / snapshot retrieval of
 * the ENGINE subsystem) is NOT a KB chunk-vector read: `POST /api/engine/search`
 * is explicitly excluded from H6 (TDD §3.7).
 */
const FORBIDDEN_SYMBOLS = [
  'VectorSearchService',
  'ChunkVectorStore',
  'KbChunkVectorStore',
  'searchChunkVectors',
  'searchSimilarChunks',
];

/**
 * The Wave 2 B-20 seam (SA4E-461/467): the entry-level vector search of the
 * hybrid VectorLeg + the service definition it instantiates. First = the seam.
 */
const B20_SEAM_FILES = [
  'modules/memory/engine/hybrid/entry-vector-search.ts',
  'modules/memory/vector/vector-search.ts',
];
let instance: InventoryInstance;

/** The absolute path of a source file of the backend. */
function sourcePath(relative: string): string {
  return path.join(SRC_ROOT, relative);
}

/** The forbidden symbols found in a closure, with a stable label. */
function forbiddenHits(relativeFiles: string[]): string[] {
  const closure = collectImportClosure(relativeFiles.map(sourcePath));
  return findForbiddenSymbols(closure, FORBIDDEN_SYMBOLS).map((hit) =>
    `${relativeToBackend(hit.file, BACKEND_ROOT)}:${hit.line} → ${hit.symbol}`);
}

/** The registered route paths of the H6 route sources (the static inventory). */
function registeredRoutePaths(): string[] {
  const paths: string[] = [];
  for (const file of H6_ROUTE_FILES) {
    const source = fs.readFileSync(sourcePath(file), 'utf-8');
    const pattern = /api\.(?:get|post|put|delete)\('([^']+)'/g;
    let match = pattern.exec(source);
    while (match) {
      paths.push(match[1]);
      match = pattern.exec(source);
    }
  }
  return paths;
}

/** The registered paths of the live instance (the runtime inventory). */
function livePaths(): string[] {
  return instance.inventory.routes.map((route) => route.path);
}

describe('SA4E-460 H6 — the non-exposure proof', () => {
  beforeAll(async () => {
    instance = await startInventoryInstance();
  }, 180_000);

  afterAll(() => {
    stopInventoryInstance(instance);
  });

  it('H6-STATIC-01: the H6 route closure never reaches the vector read service', () => {
    expect(forbiddenHits(H6_ROUTE_FILES)).toEqual([]);
  });

  it('H6-STATIC-02: the KB read surfaces reach the vector read service ONLY through the project-scoped B-20 seam', () => {
    // H6 was the Wave 1 invariant (SA4E-460 TDD §1: "C4/B-20 → SA4E-461 Wave 2;
    // H6 keeps the vector read path unexposed"). Wave 2 (SA4E-461/467, commit
    // 54533576) exposes it through ONE seam whose contract makes projectId
    // mandatory. Any other path to VectorSearchService is still a violation.
    const unscoped = forbiddenHits(KB_SEARCH_SURFACES)
      .filter((hit) => !B20_SEAM_FILES.some((file) => hit.startsWith(`src/${file}:`)));
    expect(unscoped).toEqual([]);
    const seam = fs.readFileSync(sourcePath(B20_SEAM_FILES[0]), 'utf-8');
    expect(seam).toMatch(/options:\s*\{\s*limit:\s*number;\s*projectId:\s*string\s*\}/);
  });

  it('H6-STATIC-03: no registered H6 route is a vector or chunk read route', () => {
    const paths = registeredRoutePaths();
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.filter((route) => /search|query|similar|retrieve/i.test(route))).toEqual([]);
  });

  it('H6-RUNTIME-01: a separate instance runs on a free port (never :48721)', () => {
    expect(instance.inventory.total_routes).toBeGreaterThan(0);
    expect(instance.port).not.toBe(48721);
    expect(instance.inventory.pid).not.toBe(41092);
  });

  it('H6-RUNTIME-02: every H6 route is mounted on the live instance', () => {
    const mounted = livePaths().filter((route) => H6_PATHS.includes(route));
    for (const expected of H6_PATHS) {
      expect(mounted, `${expected} must be mounted`).toContain(expected);
    }
  });

  it('H6-RUNTIME-03: no vector or chunk read route is registered', () => {
    expect(livePaths().filter((route) => FORBIDDEN_PATHS.includes(route))).toEqual([]);
  });

  it('H6-RUNTIME-04: the route inventory evidence is written', () => {
    writeH6Evidence(instance);
    expect(fs.existsSync(path.join(EVIDENCE_DIR, 'dev-h6-route-inventory.json'))).toBe(true);
    expect(fs.existsSync(path.join(EVIDENCE_DIR, 'dev-h6-route-inventory.txt'))).toBe(true);
  });
});
