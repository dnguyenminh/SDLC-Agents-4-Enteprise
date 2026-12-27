/**
 * SA4E-454 dot 8.4 — the PROPORTIONAL budget SSOT (continuous ratios, NO cliffs).
 *
 * WHY (dogfood 2026-12-16, LMStudio 32K `qwen-text`): every harness budget was
 * a HARDCODED tier (`if nCtx <= 16384 …`), so the 32K window fell off a cliff:
 * the coordinator's L4 system ballooned to 70.563 chars (68% of 32K) because
 * the AGENTS.md cap was skipped on non-small tier, workers burned 24K–40K
 * chars of thinking because the cap switched OFF above 16384, and a verifier
 * died `stop=length` at 8.192 output tokens.
 *
 * THE RULE: every budget is a CONTINUOUS function of `usable`
 * (= `usableTokensOf(budget)`) and, when known, `maxOutputTokens`
 * (= `model.maxOutputTokens || budget.reserveOutput`), shaped as
 * `clamp(min, floor(usable × ratio), max)` — ONE source of truth, no model
 * names, no `16384`/`32768` branches. `ContextBudget.staticBudget =
 * floor(usable × 0.70)` (SA4E-355 contract) stays in context-budget-resolver.
 */

import { deriveBudgetSnapshot, clampRange, type BudgetPolicy } from './parametric-budget.js';

/** Pure clamp: `val` bounded into `[lo, hi]` (inclusive). */
export function clamp(lo: number, val: number, hi: number): number {
  return clampRange(lo, val, hi);
}

/**
 * `usable` derived from a BARE nCtx via the parametric budget SSOT
 * (`deriveBudgetSnapshot`: `nCtx − rOut − ceil(safetyMarginRatio × nCtx)`).
 * Callers that already hold a `ContextBudget` use `usableTokensOf(budget)`.
 */
export function usableFromNCtx(nCtx: number, policy?: Partial<BudgetPolicy>, maxTokens?: number): number {
  if (!Number.isFinite(nCtx) || nCtx <= 0) return 0;
  return Math.max(1, deriveBudgetSnapshot({ nCtx, maxTokens, policy }).usable);
}

/**
 * The base agents files (AGENTS.md family) cap — 12% of usable, [1K, 8K].
 * 16K → ~1.5K, 32K → ~3.4K (the 28K-char AGENTS.md is cut smoothly), 128K+ →
 * the 8K soft ceiling (real files fit ⇒ automatic no-op).
 */
export function proportionalBaseAgentsCap(usable: number): number {
  return clamp(1_000, Math.floor(usable * 0.12), 8_000);
}

/**
 * The skeleton (file map) cap — coordinator 14% of usable [0, 12K]; worker
 * 8% with a 1.2K admission floor (a small window gets NO skeleton instead of
 * a starved one) and a 4K ceiling. Continuous: no `16384` switch.
 */
export function proportionalSkeletonCap(usable: number, isWorker: boolean): number {
  if (!isWorker) return clamp(0, Math.floor(usable * 0.14), 12_000);
  const raw = Math.floor(usable * 0.08);
  return raw < 1_200 ? 0 : Math.min(raw, 4_000);
}

/**
 * The exploration thinking cap (CHARS) — 9%/12% of usable for verifier/doer,
 * bounded [1.6K, 4K] / [2K, 6K] tokens, then crossed with the OUTPUT share
 * (55%/60% of `maxOutputTokens`) so 40–45% of the output budget is ALWAYS left
 * for the text/tool calls — a thinking turn can never die `stop=length` with
 * `textLen=0` again. Result ×4 = chars (≥ 1.000 tokens floor).
 */
export function proportionalThinkingCapChars(
  usable: number, maxOutputTokens?: number, isVerifier?: boolean,
): number {
  const ratio = isVerifier ? 0.09 : 0.12;
  const [minTok, maxTok] = isVerifier ? [1_600, 4_000] : [2_000, 6_000];
  const byCtx = clamp(minTok, Math.floor(usable * ratio), maxTok);
  const outRatio = isVerifier ? 0.55 : 0.60;
  const byOut = (maxOutputTokens && maxOutputTokens > 0) ? Math.floor(maxOutputTokens * outRatio) : byCtx;
  return Math.max(1_000, Math.min(byCtx, byOut)) * 4;
}

/**
 * The headroom limit (tokens) — the synthesis reserve is 15% of usable
 * [3K, 8K]; the brake may use at most `usable − reserve`, capped at 85% of
 * usable. Above 32K the old flat 70% ratio cut the worker at ~62% of the
 * window; the reserve keeps the synthesis safe at EVERY window size.
 */
export function proportionalHeadroomLimit(usable: number): number {
  if (!(usable > 0)) return 0;
  const synthesisReserve = clamp(3_000, Math.floor(usable * 0.15), 8_000);
  return Math.min(Math.max(0, usable - synthesisReserve), Math.floor(usable * 0.85));
}

/**
 * The headroom RATIO equivalent of {@link proportionalHeadroomLimit} — the
 * repetitive guard compares `usedTokens / usableBudget < headroomRatio`, so
 * the production wiring derives the ratio instead of hardcoding 0.70.
 */
export function proportionalHeadroomRatio(usable: number): number {
  if (!(usable > 0)) return 0.70;
  return proportionalHeadroomLimit(usable) / usable;
}

/**
 * The `worker_findings_recall` budget (CHARS) — 30% of usable tokens at
 * 3.5 chars/token, [6K, 36K]. 16K → ~13.7K, 128K+ → the 36K ceiling (~30 KB
 * of worker entries fit in ONE recall).
 */
export function proportionalRecallChars(usable: number): number {
  return clamp(6_000, Math.floor(usable * 0.30 * 3.5), 36_000);
}

/**
 * SA4E-454 dot 8.6 Muc 2 — the static-files budget (AGENTS.md + skeleton) of a
 * non-worker host: the WHOLE static prefix (basePrompt + toolSchemas + files)
 * stays <= 42% of usable so >= 58% remains for the live history + recall.
 * LIVE EVIDENCE (dogfood `15eb370a`, 32K coordinator): the static prefix
 * measured 16.513 tokens (59% of usable) and the coordinator's compaction only
 * moved 24.5K → 23.4K — the SDK could never fold the static bulk.
 */
export function proportionalStaticFilesBudget(
  usable: number, basePromptTokens: number, toolSchemaTokens: number,
): number {
  return Math.max(0, Math.floor(usable * 0.42) - Math.max(0, basePromptTokens) - Math.max(0, toolSchemaTokens));
}

/**
 * SA4E-454 dot 8.7.1 Muc 2 — TRUE when the coordinator must use the COMPACT
 * (slim) prompt. The old cliff keyed on `nCtx <= 16384`, so a 17,664 window
 * (tierSmall = false) got the FULL SM persona + SDK default + 30 tool schemas
 * (~16,300 static tokens = 92% of the window) and died 3/3 with
 * `400 exceed_context_size_error` (live `6d14a4b6`). The compact prompt applies
 * CONTINUOUSLY up to `usable <= 28_500` (covers 16K / 17,664 / 24K / 32K, where
 * the full prompt eats >40% of usable); 64K / 128K+ keep the full prompt.
 */
export function shouldUseCompactCoordinatorPrompt(usable: number): boolean {
  return usable > 0 && usable <= 28_500;
}

/**
 * SA4E-454 dot 8.7.1 Muc 2 — the tool-schema cap of a non-leaf session:
 * `min(25% of staticBudget, 22% of usable)`. On 17,664 (usable 14,250) ⇒
 * <= 3,135 tokens; on 32K ⇒ <= 6,192; on 128K it stays roomy. This keeps the
 * 30+ tool schemas from ever pushing a request past the small window.
 */
export function proportionalToolSchemaCap(usable: number, staticBudget: number): number {
  return Math.min(Math.floor(Math.max(0, staticBudget) * 0.25), Math.floor(Math.max(0, usable) * 0.22));
}

/**
 * SA4E-454 dot 8.5 Muc 1 — the Pi SDK CompactionSettings, PROPORTIONAL.
 *
 * LIVE EVIDENCE (dogfood `dfbfb54d`, 12/12 qwen-text 32K): the SDK default
 * `{ reserveTokens: 16384, keepRecentTokens: 20000 }` auto-triggered at ~50%
 * of a 32K window and KEPT 20K recent tokens ⇒ compaction never shrank the
 * context (9/11 workers were aborted at 35–58% with zero shrinkage).
 *
 * `reserveTokens = nCtx − ⌊usable × 0.80⌋` ⇒ the SDK `shouldCompact` fires
 * EXACTLY at the 80% high-water of usable (~22.5K on 32K, ~92K on 128K).
 * SA4E-454 dot 8.6 Muc 2 — `estimatedStaticTokens` (the measured static
 * prefix) splits the budget: `dynamicBudget = max(4K, usable − static)` and
 * `keepRecentTokens = clamp(800, ⌊dynamic × 0.15⌋, 10_000)` — the coordinator
 * keeps ~2.5K recent (not 4.2K) so a stale 11.2K `worker_findings_recall`
 * result folds INTO the summary instead of surviving every compaction.
 * Without a static estimate the legacy usable-based behaviour holds (BC).
 */
export function proportionalCompactionSettings(
  nCtx: number, usable: number, estimatedStaticTokens?: number,
): { reserveTokens: number; keepRecentTokens: number; dynamicBudget: number } {
  const reserveTokens = Math.max(2_048, Math.floor(nCtx) - Math.floor(usable * 0.80));
  const staticTokens = Number.isFinite(estimatedStaticTokens) ? Math.max(0, estimatedStaticTokens!) : 0;
  const dynamicBudget = staticTokens > 0 ? Math.max(4_000, usable - staticTokens) : usable;
  return { reserveTokens, dynamicBudget, keepRecentTokens: clamp(800, Math.floor(dynamicBudget * 0.15), 10_000) };
}

/**
 * SA4E-454 dot 8.5 Muc 1 / dot 8.6 Muc 2 — the output budget of ONE compaction
 * summary call: 8% of the DYNAMIC budget (`dynamicBudget ?? usable`), bounded
 * [800, 3.5K] tokens — the summary never balloons to 6.1K chars on a small or
 * mid window again.
 */
export function proportionalCompactionMaxOutputTokens(usable: number, dynamicBudget?: number): number {
  const base = (typeof dynamicBudget === 'number' && dynamicBudget > 0) ? dynamicBudget : usable;
  return clamp(800, Math.floor(base * 0.08), 3_500);
}