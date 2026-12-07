/**
 * SA4E-445 — the PROMPTS of the Real-LLM E2E.
 *
 * The `full` prompt is the FROZEN 4-scope golden prompt of
 * `documents/SA4E-445/TARGET-AND-HEURISTIC-PLAN.md` (line 135) — byte-exact,
 * because the scorecard compares the run against the frozen benchmark.
 *
 * The `smoke` prompt is the SAME shape over 2 scopes (the two `e2e/` scopes)
 * so a preflight smoke run stays cheap while still driving the real
 * delegation → worker → KB → recall → synthesis pipeline.
 */

/** The frozen golden prompt (4 scopes) — DO NOT reword. */
export const GOLDEN_4_SCOPE_PROMPT =
  '/sm-agent phối hợp team review đúng 4 scope sau và tìm bug thật: ' +
  'e2e/src/screenplay/interactions, backend/src/modules/pega/expression, ' +
  'backend/src/modules/pega/semantic, e2e/src/screenplay/tasks';

/** The smoke prompt (2 scopes) — the same shape, half the cost. */
export const SMOKE_2_SCOPE_PROMPT =
  '/sm-agent phối hợp team review đúng 2 scope sau và tìm bug thật: ' +
  'e2e/src/screenplay/interactions, e2e/src/screenplay/tasks';

/** The run modes of the live E2E. */
export type LiveE2eMode = 'smoke' | 'full';

/** The prompt of ONE mode. */
export function promptOf(mode: LiveE2eMode): string {
  return mode === 'full' ? GOLDEN_4_SCOPE_PROMPT : SMOKE_2_SCOPE_PROMPT;
}
