// SA4E-445 — the SHARED failure PATTERNS of the Real-LLM E2E gate.
//
// WHY one file: the progress log (the watcher) and the verdict (the gate)
// must NEVER disagree about what a failure is. A pattern that lives in only
// one of them is a silent blind spot in the other.
//
// The patterns mirror the PRODUCTION messages:
//   - `extension/src/pi-workflow/peer/worker-findings-recall-fold.ts:39`
//     → `#<kbId>: recall failed (<reason>)`   (a rejected per-entry recall)
//   - `extension/src/pi-workflow/peer/worker-findings-recall-entry.ts:107,113,127`
//     → `[#<kbId> …] RECALL ERROR: <gap>`      (the entry could not be read)
//   - `extension/src/pi-workflow/peer/worker-findings-recall-body.ts:49`
//     → `kbId=<id> … system issue, NOT a missing finding` (the KB transport died)

/** The environment-level failures (the LLM/MCP endpoint died). */
export const ENV_DEATH_PATTERNS = [/500\s+proxy/i, /fetch failed/i, /ECONNREFUSED/i];

/** The context-overflow failure (the model window was wrong). */
export const OVERFLOW_PATTERN = /exceed_context_size_error/i;

/** The recall-failure markers (the KB entry could not be read). */
export const RECALL_FAILURE_PATTERNS = [
  /recall failed/i,
  /RECALL ERROR/i,
  /system issue,\s*NOT a missing finding/i,
];

/** Is this text an environment death (the endpoint died)? */
export function isEnvDeath(text) {
  return ENV_DEATH_PATTERNS.some((re) => re.test(String(text ?? '')));
}

/** Is this text a context overflow? */
export function isOverflow(text) {
  return OVERFLOW_PATTERN.test(String(text ?? ''));
}

/** Is this text a recall failure? */
export function isRecallFailure(text) {
  return RECALL_FAILURE_PATTERNS.some((re) => re.test(String(text ?? '')));
}
