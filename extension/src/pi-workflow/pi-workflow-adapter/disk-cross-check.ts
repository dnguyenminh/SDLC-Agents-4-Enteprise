/**
 * SA4E-445 fix #7 — disk cross-check for file paths and line counts in final reports.
 *
 * Before emitting a final report that contains file paths and line numbers,
 * verify against actual disk:
 * - File not found → append `[UNVERIFIED: file not found on disk]`
 * - Line count mismatch → append `[UNVERIFIED: disk has N lines, claimed M]`
 * Fail-open: never silently drop content, only annotate.
 *
 * This is the main entry point — re-exports from sub-modules.
 */
export {
  FileVerificationResult,
  verifyFileOnDisk,
  verifyFilesBatch,
} from './disk-cross-check-verify.js';

export {
  extractFileLineClaims,
} from './disk-cross-check-extract.js';

export {
  crossCheckAndAnnotate,
} from './disk-cross-check-annotate.js';