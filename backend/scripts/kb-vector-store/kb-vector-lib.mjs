/**
 * kb-vector-lib.mjs — the public façade of the shared runtime.
 *
 * SA4E-467 (TDD §4.8.2.1, §4.8). The implementation is split by
 * responsibility (each file ≤ 200 lines — the repo standard):
 *   - `lib/kb-vector-errors.mjs`   — the refusal codes + the header
 *   - `lib/kb-vector-mode.mjs`     — the mode resolution (K1/K2/K3)
 *   - `lib/kb-vector-db.mjs`       — the connection, the pre-flight, the lock
 *   - `lib/kb-vector-evidence.mjs` — the JSON artefacts
 *   - `lib/kb-vector-onnx.mjs`     — the REAL ONNX backend loader
 *
 * The PURE parts of the contract live in
 * `backend/src/modules/memory/vector/cli-contract.ts` (unit-tested there);
 * the modules here only wire them to the `pg` driver.
 */
export {
  RefusalError,
  printHeader,
  refuse,
  compareSemver,
} from './lib/kb-vector-errors.mjs';

export { resolveScriptMode } from './lib/kb-vector-mode.mjs';

export {
  MIN_PG_MAJOR,
  MIN_PGVECTOR,
  ADVISORY_LOCK_KEY,
  resolveConnection,
  resolveMinPgMajor,
  resolveMinPgvector,
  connect,
  preflight,
  takeAdvisoryLock,
  releaseAdvisoryLock,
} from './lib/kb-vector-db.mjs';

export {
  BACKEND_ROOT,
  REPO_ROOT,
  EVIDENCE_DIR,
  resolveEvidenceDir,
  writeEvidence,
  checksumOf,
} from './lib/kb-vector-evidence.mjs';

export { loadOnnxEmbedder } from './lib/kb-vector-onnx.mjs';
