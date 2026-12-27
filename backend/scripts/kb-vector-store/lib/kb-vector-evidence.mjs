/**
 * kb-vector-evidence.mjs — the evidence artefacts of the `kb:vector:*` scripts.
 *
 * SA4E-467. Every command writes its JSON report under
 * `documents/SA4E-467/evidence/` so the transcript can be re-checked later.
 */
import fs from 'node:fs';
import path from 'node:path';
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

/** A checksum over the given rows (SA4E-479: shared implementation in src). */
export { checksumOf } from '../../../src/modules/memory/migrations/console/executors/vector/vector-errors.ts';
