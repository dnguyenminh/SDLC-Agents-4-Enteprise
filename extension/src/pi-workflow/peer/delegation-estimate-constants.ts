/**
 * SA4E-445 — the constants of the peer worker token estimation.
 *
 * P2 of the delegation architecture: before delegating, ESTIMATE each scope's
 * token cost. If a scope is too big for the worker window (8960), SPLIT it into
 * smaller sub-scopes so no worker is ever handed an impossible task.
 */
export const CODE_EXT = /\.(ts|tsx|py|js|jsx|kt|kts|c|cpp|h|hpp|go|rs|java)$/i;
export const MAX_SCAN_FILES = 300;
export const WORKER_WINDOW = 8960;
export const SAFE_RATIO = 0.8;
export const STATIC_OVERHEAD = 2000; // lean host static (skeleton=0)
export const TASK_OVERHEAD = 1500; // task prompt + brief
/** P4: rough bytes-per-line used to estimate a line-range scope. */
export const AVG_BYTES_PER_LINE = 40;
/**
 * P4: lines per chunk when a SINGLE oversized file must be split. DERIVED from
 * the worker budget so every chunk provably fits the same estimator that
 * judges it (static + task + chunk bytes ≤ 80% of the worker window).
 */
export const FILE_CHUNK_LINES = Math.floor(
  ((WORKER_WINDOW * SAFE_RATIO) - STATIC_OVERHEAD - TASK_OVERHEAD) * 4 / AVG_BYTES_PER_LINE,
);
