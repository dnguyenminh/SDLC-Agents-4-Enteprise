// SA4E-445 — the 15 MUTATIONS của vòng 6.2 (HM0 + HM1 + HM2 + metrics) — DÙNG CHUNG.
//
// 3 NHÓM / 15 MUTATION: HM0 a..b · HM1 a..e · HM2 a..f (fold) + g..h (metrics).
// MỖI mutation: [label | the production file | the [from, to] pairs | the suites that must go RED].
// (Dùng chung cho `mutation-proof-preuat-vong62-hm1-hm2-compaction.mjs` — log CŨ —
//  và `mutation-proof-preuat-vong62-measurement.mjs` — log MỚI, 17 mutation.)
/** The test path of a suite (relative to extension/). */
const t = (name) => `src/pi-workflow/__tests__/${name}`;
/** The regression suites: HM0 (toggle) · HM1 (forced turn) · HM2 (fold) · metrics. */
export const T_HM0 = ['src/mcp/providers/__tests__/openai-provider.disable-thinking.test.ts'];
export const T_HM1 = [t('sa4e-445-uat-round62-hm1-compaction-before-forced-turn.test.ts')];
export const T_HM2 = [t('sa4e-445-uat-round62-hm2-rolling-fold.test.ts'), t('sa4e-445-uat-round62-hm2-rolling-fold-budget.test.ts')];
export const T_METRICS = [t('sa4e-445-uat-round62-compaction-metrics.test.ts')];

/** The 15 mutations of the round 6.2 (the core fixes). */
export const MUTATIONS_VONG62 = [
  ['HM0-a the toggle is INVERTED (the reasoning stays ON)',
    'extension/src/mcp/providers/openai-helpers.ts',
    [[`  body.chat_template_kwargs = { enable_thinking: false };`,
      `  body.chat_template_kwargs = { enable_thinking: true };`]], T_HM0],
  ['HM0-b the 4xx retry is GONE (a local server that rejects the field breaks)',
    'extension/src/mcp/providers/openai-helpers.ts',
    [[`  if (!RETRYABLE_STATUSES.has(response.status) || !body.chat_template_kwargs) return response;`,
      `  if (!body.chat_template_kwargs) return response;`]], T_HM0],
  ['HM1-a the publish guard is the HEADROOM-ONLY predicate again',
    'extension/src/pi-workflow/peer/worker-context-compaction.ts',
    [[`  if (!ctx || !needsCompactionForTurn(state)) return '';`,
      `  if (!ctx || !isHeadroomTrip(state.result)) return '';`]], T_HM1],
  ['HM1-b the forced turn runs WITHOUT the compaction (the digest is lost again)',
    'extension/src/pi-workflow/peer/worker-forced-turn.ts',
    [[`  const promptWithDigest = await maybeCompactForHeadroom(state, prompt, sessionCtx, onToolEvent, true);`,
      `  const promptWithDigest = prompt;`]], T_HM1],
  ['HM1-c the event always claims the context brake',
    'extension/src/pi-workflow/peer/worker-compaction-trip.ts',
    [[`  return isHeadroomTrip(state.result) ? HEADROOM_TRIP_REASON : THINKING_BUDGET_TRIP_REASON;`,
      `  return HEADROOM_TRIP_REASON;`]], T_HM1],
  ['HM1-d the FIRST turn is never counted as a trip',
    'extension/src/pi-workflow/peer/worker-work-loop-state.ts',
    [[`    headroomTrips: isCompactionTripFor(first, initialThinking) ? 1 : 0,`,
      `    headroomTrips: 0,`]], T_HM1],
  ['HM1-e a cut turn with thinking is NOT a trip again',
    'extension/src/pi-workflow/peer/worker-compaction-trip.ts',
    [[`  return (thinking ?? '').trim().length > 0;`,
      `  return false;`]], T_HM1],
  ['HM2-a the digest takes the RAW thinking again (the fold is gone)',
    'extension/src/pi-workflow/peer/worker-compaction-llm.ts',
    [[`  const fold = await foldThinking({
    llm, thinkingBlocks: input.thinkingBlocks, thinking: input.thinking,
    files: input.files, nCtx: input.nCtx,
  });
  onFold?.(fold.passes, fold.failed);
  if (fold.failed) return undefined;
  const thinking = fold.text ?? input.thinking ?? '';`,
      `  onFold?.(0, false);
  const thinking = input.thinking ?? '';`]], T_HM2],
  ['HM2-b the ratio guard is GONE (a fold that does not compress is accepted)',
    'extension/src/pi-workflow/peer/worker-compaction-rolling-fold.ts',
    [[`  const compacted = enforceGrounding(reply, files);
  if (estimateTokens(compacted) >= estimateTokens(chunk) * COMPACT_MAX_OUTPUT_RATIO) return undefined;
  return compacted;`,
      `  const compacted = enforceGrounding(reply, files);
  return compacted;`]], T_HM2],
  ['HM2-c the grounding demotion is GONE (an invented file stays a fact)',
    'extension/src/pi-workflow/peer/worker-compaction-fold-text.ts',
    [[`    if (citesUnknownFile(text, allow)) open.push(text);`,
      `    if (citesUnknownFile(text, allow)) kept.push(text);`]], T_HM2],
  ['HM2-d the budget drops the prompt shell + the answer reserve',
    'extension/src/pi-workflow/peer/worker-compaction-fold-budget.ts',
    [[`    - COMPACT_PROMPT_OVERHEAD - COMPACT_OUTPUT_RESERVE);`,
      `    - 0 - 0);`]], T_HM2],
  ['HM2-e the final cap of the digest prompt is GONE',
    'extension/src/pi-workflow/peer/worker-compaction-llm.ts',
    [[`  const thinking = (input.thinking ?? '').slice(-cap);`,
      `  const thinking = input.thinking ?? '';`]], T_HM2],
  ['HM2-f the Temp-KB collection CLEARS the store (it is not read-only)',
    'extension/src/pi-workflow/peer/worker-compaction-fold-text.ts',
    [[`    const store = getOrCreateTempKbStore(sessionId, workspaceRoot);`,
      `    const store = getOrCreateTempKbStore(sessionId, workspaceRoot);
    store.clear();`]], T_HM2],
  ['HM2-g the metrics artifact is NEVER written (the live run cannot measure it)',
    'extension/src/pi-workflow/peer/worker-context-compaction.ts',
    [[`  writeCompactionMetrics(ctx.sessionId, ctx.workspaceRoot, deltaOf(before, countersOf(state)));`,
      `  void state; void ctx; void before;`]], T_METRICS],
  ['HM2-h the fold passes are NOT counted on the state (the counter is lost)',
    'extension/src/pi-workflow/peer/worker-compaction-digest.ts',
    [[`  state.compactionFoldPasses = (state.compactionFoldPasses ?? 0) + passes;`,
      `  void passes;`]], T_METRICS],
];
