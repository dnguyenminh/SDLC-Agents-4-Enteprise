/**
 * SA4E-460 / SA4E-479 — the static boot-path guard of the controlled apply (moved from
 * scripts/kb-chunk-store/lib/kb-chunk-schema.mjs): no production file of the memory module
 * may import a controlled migration, otherwise the boot path would mutate the schema.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBootPathReadOnly } from '../../../chunk/cli-contract.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The root of the memory module (chunk -> executors -> console -> migrations -> memory). */
export const MEMORY_MODULE_DIR = path.resolve(HERE, '../../../..');

/** The boot-path file that must stay read-only. */
export const BOOT_PATH_FILE = path.join(MEMORY_MODULE_DIR, 'memory-db-bootstrap.ts');

/** Entries exempt from the scan: the controlled migrations, their registry and tests. */
const SCAN_EXEMPT_ENTRIES = ['migrations', 'MigrationRunner.ts', '__tests__'];

/** One scanned source file. */
export interface ScannedSource { readonly file: string; readonly source: string }

/** The source of the boot path. */
export function readBootPathSource(): string {
  return fs.readFileSync(BOOT_PATH_FILE, 'utf8');
}

/** Every `.ts` file of the memory module that the scan covers. */
export function listScannedMemoryFiles(dir: string = MEMORY_MODULE_DIR): string[] {
  const files: string[] = [];
  collectMemoryFiles(dir, files);
  return files;
}

/** Walk the memory module; exempt entries are skipped. */
function collectMemoryFiles(dir: string, files: string[]): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SCAN_EXEMPT_ENTRIES.includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectMemoryFiles(full, files);
    else if (entry.name.endsWith('.ts')) files.push(full);
  }
}

/** The sources of the scanned files, input of the pure guard. */
export function readScannedMemorySources(dir: string = MEMORY_MODULE_DIR): ScannedSource[] {
  return listScannedMemoryFiles(dir).map((file) => ({
    file: path.relative(dir, file), source: fs.readFileSync(file, 'utf8'),
  }));
}

/** The guard of the WHOLE memory module; the first violation wins. */
export function checkMemoryModuleReadOnly(sources: readonly ScannedSource[] = readScannedMemorySources()) {
  for (const entry of sources) {
    const guard = checkBootPathReadOnly(entry.source);
    if (!guard.ok) return { ...guard, file: entry.file, scanned: sources.length };
  }
  return { ok: true, code: null, reason: null, file: null, scanned: sources.length };
}
