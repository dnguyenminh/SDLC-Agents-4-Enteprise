/**
 * SA4E-460 C2 — the runtime boot-path scan matches the deploy gate exemptions.
 * Regression: test fixtures that apply controlled migrations made a server run
 * from the source tree report boot_path_is_read_only=false (503 chunk health).
 */
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { isScannedFile, scanBootPath } from '../kb-boot-scan.js';

const p = (...parts: string[]): string => path.join('src', 'modules', 'memory', ...parts);

describe('kb-boot-scan', () => {
  it('exempts the controlled registry and the __tests__ fixtures, scans the rest', () => {
    expect(isScannedFile(p('migrations', '010-add-knowledge-chunk.ts'))).toBe(false);
    expect(isScannedFile(p('MigrationRunner.ts'))).toBe(false);
    expect(isScannedFile(p('chunking', '__tests__', 'GovernedChunkIngest.test.ts'))).toBe(false);
    expect(isScannedFile(p('engine', 'hybrid', '__tests__', 'hybrid-test-fixtures.ts'))).toBe(false);
    expect(isScannedFile(p('chunking', 'GovernedChunkIngest.ts'))).toBe(true);
    expect(isScannedFile(p('chunking', 'README.md'))).toBe(false);
  });
  it('the real memory module source is read-only on the boot path', () => {
    const result = scanBootPath();
    expect(result.reason).toBeNull();
    expect(result.readOnly).toBe(true);
    expect(result.scannedFiles).toBeGreaterThan(100);
  });
});
