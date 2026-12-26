/**
 * SA4E-445 fix #7 — per-worker work budgets.
 *
 * UAT 2026-11-27: the security reviewer read 81 files and ran 3h39′ on ONE
 * scope; the qa reviewer re-read 27 of the same 94 files in its retry. The
 * worker had no ceiling, so it kept exploring. These constants are the only
 * place the ceiling is tuned (C-4).
 */
import {
  CONTEXT_TIER_16K, CONTEXT_TIER_32K, CONTEXT_TIER_64K, withinWindowTier,
} from '../session-host/window-scaling-policy.js';

/** Max files one worker may inspect before it must report. */
export const WORKER_FILE_BUDGET = 25;

/**
 * Wall-clock work budget of one worker (minutes). DEFAULT 0 = DISABLED.
 *
 * LIVE 2026-12-24 (worker `5a39e444`): the 20-minute ceiling cut a worker that
 * was still progressing — on a local LLM the clock mostly measures model latency
 * (one compaction took 41 min), and the cut threw away 22 minutes of evidence.
 * The worker now decides WHEN to stop from the STOP RULES + the BUDGET STATUS
 * line (worker-stop-rules.ts); the host keeps the file/context budgets and the
 * idle watchdog (no progress at all). `SDLC_WORKER_TIME_BUDGET_MIN` re-enables it.
 */
export const WORKER_TIME_BUDGET_MIN = 0;

/** Max findings one worker reports (keeps the report verifiable). */
export const WORKER_MAX_FINDINGS = 8;

/**
 * SA4E-454 m3 Bug #4 — the VERIFIER exploration budget.
 *
 * UAT 2026-12-14: a round-2 verifier ran 16+ minutes with 50+ tool calls on
 * ONE scope (113 report lines) — it never stopped exploring. A verifier only
 * re-checks cited file:line pairs, so it gets a cap of 20 tool calls (a
 * PROGRESS budget); past the cap the loop stops and runs the verdict
 * synthesis turn straight away. The time cap defaults to 0 (disabled — same
 * reason as WORKER_TIME_BUDGET_MIN); `SDLC_VERIFIER_TIME_BUDGET_MIN` re-enables it.
 */
export const WORKER_VERIFIER_MAX_TOOL_CALLS = 20;
export const WORKER_VERIFIER_TIME_BUDGET_MIN = 0;

/** Max file paths echoed into a retry brief (the "already checked" list). */
export const MAX_COVERED_FILES_IN_BRIEF = 40;

/**
 * Max `worker_findings_recall` calls one session may issue (fix #9, gap c).
 *
 * UAT 2026-11-27: 20 recalls in ONE session produced no added value beyond
 * the first few — the cap is enforced host-side (recall-budget.ts), never by
 * the model itself.
 */
export const WORKER_MAX_RECALL_CALLS = 12;

/**
 * The EFFECTIVE worker budgets (host-enforced, SA4E-445 fix #9 gaps d/e).
 *
 * The ceilings above are the DEFAULTS. Until fix #9 they were injected into
 * the prompt only (delegation-budget.ts `workerBudgetLines`) — a model may
 * ignore a prompt instruction, so the ceilings were advisory. They are now
 * read by the HOST (worker-work-loop-budget.ts, worker-work-loop-synthesis.ts,
 * worker-watchdog-race.ts) and enforced on the evidence the host owns.
 *
 * The env overrides let the host tune the ceilings (and let the tests run
 * with a millisecond budget instead of 20 minutes):
 *   - `SDLC_WORKER_TIME_BUDGET_MIN` — the wall-clock budget of ONE worker (minutes)
 *   - `SDLC_WORKER_FILE_BUDGET`     — the files ONE worker may inspect
 *   - `SDLC_WORKER_MAX_FINDINGS`    — the findings ONE worker may report
 *
 * A value of 0 disables that budget.
 */
/** SA4E-445 X5: a small-tier (16K) worker can only hold ~10 files before eviction. */
export const SMALL_TIER_WORKER_FILE_BUDGET = 10;
/** The context window at/below which the small-tier file budget applies. */
export const SMALL_TIER_NCTX = CONTEXT_TIER_16K;

/**
 * SA4E-445 FIX — the measured cost of ONE file read in tokens.
 *
 * Measured on the live worker (tab `5b3ef1f3`, 2026-11-29): 48 tool calls
 * reached 70% of the 8.750 usable tokens of a 16K window ⇒ ≈450 tokens per
 * read (args + the rendered result).
 */
export const TOKENS_PER_FILE_READ = 450;

/** The share of the usable window one worker may spend on file reads. */
export const CONTEXT_SHARE = 0.5;

/** The usable-token ceiling of one nCtx tier (mirrors the host's own tiers). */
export function usableTokensForTier(nCtx?: number): number {
  if (typeof nCtx !== 'number' || nCtx <= 0) return 8750;
  if (withinWindowTier(nCtx, CONTEXT_TIER_16K)) return 8750;
  if (withinWindowTier(nCtx, CONTEXT_TIER_32K)) return 16000;
  if (withinWindowTier(nCtx, CONTEXT_TIER_64K)) return 28000;
  return 60000;
}

/**
 * SA4E-445 FIX — the file ceiling DERIVED from the usable context.
 *
 * The old ceiling was a constant (25 files) whatever the window was: on a 16K
 * window the PRE-FETCHED module list alone had 21 files, so the worker was
 * guaranteed to thrash before it could read anything twice.
 *
 * `maxFiles = usableTokens × CONTEXT_SHARE ÷ TOKENS_PER_FILE_READ`
 *   16K  → 8.750 × 0.5 / 450  ≈  9 files
 *   32K  → 16.000 × 0.5 / 450 ≈ 17 files
 *   64K  → 28.000 × 0.5 / 450 ≈ 31 files
 *   128K → 60.000 × 0.5 / 450 ≈ 40 files (capped)
 */
export function derivedFileBudget(nCtx?: number): number {
  const usable = usableTokensForTier(nCtx);
  return Math.max(4, Math.min(40, Math.floor((usable * CONTEXT_SHARE) / TOKENS_PER_FILE_READ)));
}

/**
 * SA4E-445 FIX — the file ceiling of ONE worker.
 *
 * When the worker's context window is KNOWN the ceiling is DERIVED from it
 * (a 16K window cannot hold 25 files). When it is unknown the historical
 * ceiling (25 files) applies — the derivation must not silently shrink the
 * budget of a worker whose tier was never detected.
 */
export function workerBudgetLimits(nCtx?: number): { timeMs: number; maxFiles: number; maxFindings: number } {
  const envFiles = process.env.SDLC_WORKER_FILE_BUDGET;
  // SA4E-445 AA6: on the 16K tier the ceiling is the MEASURED constant (10
  // files), not the derived 9 — the derivation floors 9.7 to 9 and contradicted
  // the documented ceiling (`SMALL_TIER_WORKER_FILE_BUDGET`). The prompt AND
  // the host stop use this SAME number, so they can never disagree.
  const defaultFiles = nCtx === undefined
    ? WORKER_FILE_BUDGET
    : nCtx <= SMALL_TIER_NCTX
      ? SMALL_TIER_WORKER_FILE_BUDGET
      : derivedFileBudget(nCtx);
  return {
    timeMs: envLimit('SDLC_WORKER_TIME_BUDGET_MIN', WORKER_TIME_BUDGET_MIN) * 60_000,
    maxFiles: envLimit('SDLC_WORKER_FILE_BUDGET', defaultFiles),
    maxFindings: envLimit('SDLC_WORKER_MAX_FINDINGS', WORKER_MAX_FINDINGS),
  };
}

/** An env override as a non-negative number (the default when unset/invalid). */
function envLimit(name: string, fallback: number): number {
  const raw = Number(process.env[name] ?? fallback);
  return Number.isFinite(raw) && raw >= 0 ? raw : fallback;
}

/**
 * SA4E-454 m3 Bug #4 — the effective VERIFIER exploration budget (ms + tool
 * calls). Env-overridable so the tests can run with a tiny budget:
 *   - `SDLC_VERIFIER_TIME_BUDGET_MIN` — minutes (default 4 = 240_000 ms);
 *   - `SDLC_VERIFIER_MAX_TOOL_CALLS`  — tool calls (default 20).
 * A value of 0 disables that budget.
 */
export function verifierBudgetLimits(): { timeMs: number; maxTools: number } {
  return {
    timeMs: envLimit('SDLC_VERIFIER_TIME_BUDGET_MIN', WORKER_VERIFIER_TIME_BUDGET_MIN) * 60_000,
    maxTools: envLimit('SDLC_VERIFIER_MAX_TOOL_CALLS', WORKER_VERIFIER_MAX_TOOL_CALLS),
  };
}
