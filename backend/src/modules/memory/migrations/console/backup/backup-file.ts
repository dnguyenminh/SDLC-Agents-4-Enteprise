/**
 * SA4E-479 — file helpers of the backup feature: streaming SHA-256 and the confinement of a
 * client-supplied `fileName` to the backup directory (regex, realpath inside the dir, regular file).
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ConsoleError } from '../models/ConsoleError.js';

/** Allowed backup file names (no separators, no traversal). */
export const BACKUP_FILE_NAME_RE = /^[A-Za-z0-9._-]+$/;

/** SHA-256 (hex) of a file, streamed (dumps can be gigabytes). */
export function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    fs.createReadStream(file).on('error', reject).on('data', (chunk) => hash.update(chunk)).on('end', () => resolve(hash.digest('hex')));
  });
}

/**
 * Resolve `fileName` inside `dir`; refuses names outside the regex, `.`/`..`, paths whose
 * realpath leaves the directory (symlink escape) and anything that is not a regular file.
 * @throws ConsoleError VALIDATION_FAILED
 */
export function resolveBackupFile(dir: string, fileName: string): string {
  if (!BACKUP_FILE_NAME_RE.test(fileName) || fileName === '.' || fileName === '..') {
    throw new ConsoleError('VALIDATION_FAILED', 'fileName must be a plain file name inside the backup directory');
  }
  const candidate = path.join(dir, fileName);
  if (!fs.existsSync(candidate)) throw new ConsoleError('VALIDATION_FAILED', `backup file ${fileName} does not exist in the backup directory`);
  const realDir = fs.realpathSync(dir);
  const real = fs.realpathSync(candidate);
  if (path.dirname(real) !== realDir) throw new ConsoleError('VALIDATION_FAILED', 'the backup file resolves outside the backup directory');
  if (!fs.statSync(real).isFile()) throw new ConsoleError('VALIDATION_FAILED', 'the backup path is not a regular file');
  return real;
}
