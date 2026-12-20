/**
 * SA4E-460 UT — the broadened controlled-migration scan of the memory module.
 *
 * F-4 (TDD §4.6): the scan covers EVERY `.ts` file of the memory module; the
 * controlled migrations themselves (`migrations/`) and the controlled-only
 * registry (`MigrationRunner.ts`) are exempt.
 */
import { describe, it, expect, beforeAll } from 'vitest';

let listScannedMemoryFiles: () => string[];
let readScannedMemorySources: () => { file: string; source: string }[];
let checkMemoryModuleReadOnly: (sources?: unknown) => { ok: boolean; code: string | null; file: string | null; scanned: number };

beforeAll(async () => {
  const schema = await import('../../../../../../scripts/kb-chunk-store/lib/kb-chunk-schema.mjs');
  listScannedMemoryFiles = schema.listScannedMemoryFiles as typeof listScannedMemoryFiles;
  readScannedMemorySources = schema.readScannedMemorySources as typeof readScannedMemorySources;
  checkMemoryModuleReadOnly = schema.checkMemoryModuleReadOnly as typeof checkMemoryModuleReadOnly;
});

describe('SA4E-460 UT — the broadened boot-path scan (F-4)', () => {
  it('UT-SCAN-01: the scan covers the production files of the memory module', () => {
    const files = listScannedMemoryFiles().map((file) => file.replaceAll('\\', '/'));
    expect(files.some((file) => file.endsWith('/memory-db-bootstrap.ts'))).toBe(true);
    expect(files.length).toBeGreaterThan(10);
  });

  it('UT-SCAN-02: the controlled migrations and the registry are EXEMPT', () => {
    const files = listScannedMemoryFiles().map((file) => file.replaceAll('\\', '/'));
    expect(files.some((file) => file.includes('/migrations/'))).toBe(false);
    expect(files.some((file) => file.endsWith('/MigrationRunner.ts'))).toBe(false);
  });

  it('UT-SCAN-03: the REAL memory module never imports a controlled migration', () => {
    const guard = checkMemoryModuleReadOnly();
    expect(guard.ok).toBe(true);
    expect(guard.code).toBeNull();
    expect(guard.scanned).toBeGreaterThan(10);
  });

  it('UT-SCAN-04: a violating file is detected with its path', () => {
    const guard = checkMemoryModuleReadOnly([
      { file: 'dispatchers/crud-ingest.ts', source: 'const a = 1;' },
      {
        file: 'dispatchers/crud-ingest.ts',
        source: "import { applyChunkMigration } from '../migrations/010-add-knowledge-chunk.js';",
      },
    ]);
    expect(guard.ok).toBe(false);
    expect(guard.code).toBe('KB_CHUNK_BOOT_AUTO_APPLY_DETECTED');
    expect(guard.file).toBe('dispatchers/crud-ingest.ts');
  });

  it('UT-SCAN-05: the sources of the scanned files are readable', () => {
    const sources = readScannedMemorySources();
    expect(sources.length).toBe(listScannedMemoryFiles().length);
    const bootstrap = sources.find((entry) => entry.file.endsWith('memory-db-bootstrap.ts'));
    expect(bootstrap?.source).toContain('ChunkSchemaReconciler');
    expect(new Set(sources.map((entry) => entry.file)).size).toBe(sources.length);
  });

  // SA4E-461 Wave 2 — test fixtures legitimately exercise the controlled
  // migrations; the guard protects the BOOT path (a test file is never
  // imported by it). Production files stay fully scanned (UT-SCAN-01).
  it('UT-SCAN-06: __tests__ directories are exempt; production files are scanned', () => {
    const files = listScannedMemoryFiles().map((file) => file.replaceAll('\\', '/'));
    expect(files.some((file) => file.includes('/__tests__/'))).toBe(false);
    expect(files.some((file) => file.endsWith('/memory-db-bootstrap.ts'))).toBe(true);
    expect(files.some((file) => file.endsWith('/dispatchers/search.ts'))).toBe(true);
  });
});
