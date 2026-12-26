/**
 * SA4E-479 — BackupRecorder: verifies an operator-made backup before it is recorded (TDD 8):
 * file confined to the backup dir, size and SHA-256 recomputed, PGDMP magic on PostgreSQL.
 * Any difference is `422 CHECKSUM_MISMATCH`.
 */
import { ConsoleError } from '../models/ConsoleError.js';
import type { ConsoleEngine } from '../models/MigrationDescriptor.js';
import { hasPgDumpMagic } from './backup-archive.mjs';
import { resolveBackupFile, sha256File } from './backup-file.js';
import fs from 'node:fs';

/** The claimed facts of a backup (validated body of the record route). */
export interface BackupClaim { readonly fileName: string; readonly sha256: string; readonly sizeBytes: number }

/**
 * Verify that the file still is what the claim says.
 * @returns the resolved absolute path
 * @throws ConsoleError VALIDATION_FAILED | CHECKSUM_MISMATCH
 */
export async function verifyBackupFile(dir: string, claim: BackupClaim, engine: ConsoleEngine): Promise<string> {
  const file = resolveBackupFile(dir, claim.fileName);
  const size = fs.statSync(file).size;
  if (size !== claim.sizeBytes) throw new ConsoleError('CHECKSUM_MISMATCH', `size differs: file has ${size} bytes, claim ${claim.sizeBytes}`);
  if (engine === 'postgresql' && !hasPgDumpMagic(file)) throw new ConsoleError('CHECKSUM_MISMATCH', 'the file is not a pg_dump custom-format archive (missing PGDMP magic)');
  const actual = await sha256File(file);
  if (actual !== claim.sha256.toLowerCase()) throw new ConsoleError('CHECKSUM_MISMATCH', 'the SHA-256 of the file does not match');
  return file;
}
