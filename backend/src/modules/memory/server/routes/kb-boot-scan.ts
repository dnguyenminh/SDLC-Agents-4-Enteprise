/**
 * The runtime boot-path scan of the chunk feature (SA4E-460 / C2).
 *
 * The SAME contract as the deploy gate: the memory module must never import a
 * controlled migration (009 / 010) outside the controlled registry. The scan
 * is READ ONLY and its verdict is cached — the boot path cannot change while
 * the process runs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBootPathReadOnly } from '../../migrations/chunk/cli-contract.js';

/** The verdict of the scan. */
export interface BootScanResult {
  readonly readOnly: boolean;
  readonly scannedFiles: number;
  readonly reason: string | null;
}

/** The cached verdict of the process. */
let cached: BootScanResult | null = null;

/** The root of the memory module (the source tree or its compiled twin). */
function memoryRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
}

/** Is the file part of the scan? (the controlled registry is exempt) */
export function isScannedFile(file: string): boolean {
  const normalized = file.split(path.sep).join('/');
  if (!normalized.endsWith('.ts') && !normalized.endsWith('.js')) return false;
  if (normalized.includes('/migrations/')) return false;
  return !normalized.endsWith('/MigrationRunner.ts');
}

/** Collect the scannable files of the memory module. */
function collectFiles(root: string): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (isScannedFile(full)) files.push(full);
    }
  };
  walk(root);
  return files;
}

/** Scan the memory module — READ ONLY, cached per process. */
export function scanBootPath(): BootScanResult {
  if (cached) return cached;
  const root = memoryRoot();
  const files = collectFiles(root);
  for (const file of files) {
    const verdict = checkBootPathReadOnly(fs.readFileSync(file, 'utf-8'));
    if (!verdict.ok) {
      cached = { readOnly: false, scannedFiles: files.length, reason: verdict.reason };
      return cached;
    }
  }
  cached = { readOnly: true, scannedFiles: files.length, reason: null };
  return cached;
}
