/**
 * kb-vector-evidence.mjs — the evidence artefacts of the `kb:vector:*` scripts.
 *
 * SA4E-467. Every command writes its JSON report under
 * `documents/SA4E-467/evidence/` so the transcript can be re-checked later.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const BACKEND_ROOT = path.resolve(HERE, '..', '..', '..');
export const REPO_ROOT = path.resolve(BACKEND_ROOT, '..');

/**
 * The evidence directory.
 *
 * `KB_VECTOR_EVIDENCE_DIR` overrides the default
 * (`documents/SA4E-467/evidence/`) — the drill writes its transcript beside
 * the canonical artefacts without touching them.
 */
export function resolveEvidenceDir(env = process.env) {
  const override = (env.KB_VECTOR_EVIDENCE_DIR ?? '').trim();
  if (!override) return path.join(REPO_ROOT, 'documents', 'SA4E-467', 'evidence');
  return path.isAbsolute(override)
    ? override
    : path.resolve(REPO_ROOT, override);
}

/** The evidence directory of the current run. */
export const EVIDENCE_DIR = resolveEvidenceDir();

/** Write an evidence artefact under the evidence directory. */
export function writeEvidence(filename, content) {
  const target = path.join(resolveEvidenceDir(), filename);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
  return target;
}

/** A checksum over the given rows (the idempotency guard, TDD §4.8.2). */
export function checksumOf(rows) {
  const hash = createHash('sha256');
  for (const row of rows) hash.update(String(row));
  return `sha256:${hash.digest('hex')}`;
}
