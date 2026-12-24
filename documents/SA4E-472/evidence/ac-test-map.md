# SA4E-472 - AC to test map and run evidence (2026-12-24 20:29)

Code: `extension/src/chat/engine/rag-grader-nodes.ts` + `chat/engine/rag-grader/*` + `pi-agent/models/RetrievalGate.ts`; wired at `PiSessionFactory` (optional `IRetrievalGate`); admin keys `kbRag.selfRag*` (backend config screen, env `KB_SELF_RAG_*`).
Fake LLM only (no network). Real-LLM transcript: see wave C4 (user-action list).

| AC | Proof (test file > test) |
|----|--------------------------|
| F.1 node at the F7 location/name | `rag-grader-nodes.ts` exists; `retrieval-gate.integration.test.ts` runs it in front of `PiSessionFactory` (the pre-tool-loop point) |
| F.2 gate decides, skip proven by tool-not-called | `rag-grader-nodes.test.ts` > necessity scorer matrix (8 rows); `retrieval-gate.integration.test.ts` > SKIP: the retrieval tool is not called (`retrieve` `not.toHaveBeenCalled`) and RETRIEVE attaches context |
| F.3 per-segment scoring drops irrelevant | `rag-grader-nodes.test.ts` > segment scoring (drop + SEC-328-01 path-name cannot game it); integration > RETRIEVE drops `b.ts` |
| F.4 bounded rewrite retry, with log | `rag-grader-nodes.test.ts` > retry bounded by rounds / token budget / success / no rewrite fn; `rag-grader.e2e.test.ts` (fake LLM rewrite) |
| F.5 existing suites green | run below: verification-loop, hallucination-grader, faithfulness, turn-budget-guard (loop guards), map-reduce circuit-breaker, economizer loop-rules/loop-judge, session-factory - all in the same 16-file run |
| F.6 decision log + false-block-rate, no sensitive content | `rag-grader-nodes.test.ts` > log redaction (hash only, secret absent) and false-block-rate; e2e asserts the logged record |
| F.7 Langgraph-Module-Reference matches code | `documents/SA4E-125/Langgraph-Module-Reference.md` section "Self-RAG retrieval gate (SA4E-472)" |
| F.8 test per decision branch + real-run evidence | SKIP / RETRIEVE / RETRIEVE_THEN_RETRY (success, max_rounds, budget_exhausted, rewrite_failed) / fail-open / flag off; this file |
| BR-472-10 fail-open | `rag-grader-nodes.test.ts` > fail-open grader error; integration > backend down = gate off |
| Config screen | backend `admin.config-kbrag-b2.test.ts` (6 selfRag keys: visible, PATCH hot, 400 on bad value) |

Sync mechanism: the extension has no copy of the flag. `AdminConfigGateSettingsSource` reads `config.kbRag.selfRag*` from `GET /api/admin/config` (30 s cache, zod `safeParse`); unreachable/invalid => gate OFF (every question retrieves as before).

## Run: `cd extension; npx vitest run --reporter=verbose <gate + regression suites>` => 16 files, 141 tests passed
✓ |unit| src/pi-agent/__tests__/session-factory.integration.test.ts > PiSessionFactory integration > uses resolver output as cwd 6ms
✓ |unit| src/pi-agent/__tests__/session-factory.test.ts > PiSessionFactory > creates session with cwd and sessionManager 9ms
✓ |unit| src/pi-agent/__tests__/session-factory.test.ts > PiSessionFactory > TC-801: session works unchanged without context retriever 3ms
✓ |unit| src/pi-agent/__tests__/session-factory.test.ts > PiSessionFactory > TC-702: session receives contextFiles from retriever 2ms
✓ |unit| src/pi-agent/__tests__/session-factory.test.ts > PiSessionFactory > continues with empty context when retrieval fails 2ms
✓ |unit| src/pi-agent/map-reduce/__tests__/circuit-breaker.test.ts > CircuitBreaker (SA4E-327 sub-agent protection) > stays closed below the failure threshold 2ms
✓ |unit| src/pi-agent/map-reduce/__tests__/circuit-breaker.test.ts > CircuitBreaker (SA4E-327 sub-agent protection) > opens after the failure threshold is reached 1ms
✓ |unit| src/pi-agent/map-reduce/__tests__/circuit-breaker.test.ts > CircuitBreaker (SA4E-327 sub-agent protection) > moves to half-open after the cooldown elapses 3ms
✓ |unit| src/pi-agent/map-reduce/__tests__/circuit-breaker.test.ts > CircuitBreaker (SA4E-327 sub-agent protection) > closes again after a successful half-open trial 1ms
✓ |unit| src/pi-agent/map-reduce/__tests__/circuit-breaker.test.ts > CircuitBreaker (SA4E-327 sub-agent protection) > re-opens when a half-open trial fails 1ms
✓ |unit| src/pi-agent/map-reduce/__tests__/circuit-breaker.test.ts > CircuitBreaker (SA4E-327 sub-agent protection) > resets the failure counter on success while closed 1ms
✓ |unit| src/pi-agent/__tests__/faithfulness.test.ts > faithfulness rubric > tokenizes and splits claims 4ms
✓ |unit| src/pi-agent/__tests__/faithfulness.test.ts > faithfulness rubric > grounded answer scores high with no issues 1ms
✓ |unit| src/pi-agent/__tests__/faithfulness.test.ts > faithfulness rubric > matches the FSD example shape (answer + source citations → score) 0ms
✓ |unit| src/pi-agent/__tests__/faithfulness.test.ts > faithfulness rubric > hallucinated answer scores low with issues 0ms
✓ |unit| src/pi-agent/__tests__/faithfulness.test.ts > faithfulness rubric > mixed answer scores proportionally 2ms
✓ |unit| src/pi-agent/__tests__/faithfulness.test.ts > faithfulness rubric > empty answer scores 0 1ms
✓ |unit| src/pi-agent/__tests__/faithfulness.test.ts > faithfulness rubric > score is clamped to [0,1] and rounded to 2 decimals 0ms
✓ |unit| src/pi-agent/__tests__/faithfulness.test.ts > faithfulness rubric > path-only citations do not ground a claim (SEC-328-01) 0ms
✓ |unit| src/pi-agent/__tests__/faithfulness.test.ts > faithfulness rubric > grounding uses only source excerpts, not paths (SEC-328-01 adversarial) 0ms
✓ |unit| src/pi-agent/__tests__/verification-loop.integration.test.ts > resolveVerifyStrategy > small tier routes to external grader 3ms
✓ |unit| src/pi-agent/__tests__/verification-loop.integration.test.ts > resolveVerifyStrategy > large tier keeps self-verify 0ms
✓ |unit| src/pi-agent/__tests__/verification-loop.integration.test.ts > resolveVerifyStrategy > medium and unknown tiers keep self-verify 1ms
✓ |unit| src/pi-agent/__tests__/verification-loop.integration.test.ts > verifyAfterExecuteTools > TC-701: invoked after execute_tools with tool-derived sources 3ms
✓ |unit| src/pi-agent/__tests__/verification-loop.integration.test.ts > verifyAfterExecuteTools > small model routes to external-grader strategy 1ms
✓ |unit| src/pi-agent/__tests__/verification-loop.integration.test.ts > verifyAfterExecuteTools > TC-704: low faithfulness triggers regeneration via the hook 2ms
✓ |unit| src/pi-agent/__tests__/verification-loop.integration.test.ts > verifyAfterExecuteTools > accepts injected grader 1ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-rules.test.ts > gateForJudge > stays CLOSED before the loop has had time to form 4ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-rules.test.ts > gateForJudge > OPENS on a repeated identical failure 1ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-rules.test.ts > isStuck > requires churn AND errors AND stagnation 1ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-rules.test.ts > isStuck > accepts a real spiral 1ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-rules.test.ts > assessAbort > never aborts a productive trajectory (no judge, no envelope) 1ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-rules.test.ts > assessAbort > aborts on the FREE fallback only past the envelope 1ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-rules.test.ts > assessAbort > lets the judge VETO an over-envelope trajectory (ambiguity spares the turn) 1ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-rules.test.ts > assessAbort > aborts when the judge is confident the trajectory is stuck 1ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-rules.test.ts > assessAbort > does NOT consult the judge while the free gate is closed 1ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-rules.test.ts > assessAbort > applies the HARD BACKSTOP before the judge — the judge cannot veto it 1ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-rules.test.ts > nudgeText > mirrors the agent own actions and NEVER tells it to stop 1ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-rules.test.ts > nudgeText > includes repeated tool call signature when the same call is repeated (SA4E-445 fix #2) 0ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-rules.test.ts > scaledThresholds > returns the base verbatim for the default level 1ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-rules.test.ts > scaledThresholds > makes the aggressive level more trigger-happy 0ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-rules.test.ts > scaledThresholds > falls back to the base for an unknown level 0ms
✓ |unit| src/pi-agent/__tests__/faithfulness-metrics.test.ts > evaluateGoldenSet > TC-102: reports faithfulness metrics for the golden set 6ms
✓ |unit| src/pi-agent/__tests__/faithfulness-metrics.test.ts > evaluateGoldenSet > TC-302: grounded cases pass, hallucinated cases fail at threshold 0.7 1ms
✓ |unit| src/pi-agent/__tests__/faithfulness-metrics.test.ts > evaluateGoldenSet > empty golden set reports zeroed metrics gracefully 1ms
✓ |unit| src/pi-agent/__tests__/faithfulness-metrics.test.ts > evaluateGoldenSet > works with a custom-threshold grader 1ms
✓ |unit| src/pi-agent/__tests__/verification-loop.test.ts > VerificationLoop > verified answer passes without retry 4ms
✓ |unit| src/pi-agent/__tests__/verification-loop.test.ts > VerificationLoop > low faithfulness triggers a retry 1ms
✓ |unit| src/pi-agent/__tests__/verification-loop.test.ts > VerificationLoop > wrong facts are caught and retried (computeFaithfulness default grader) 1ms
✓ |unit| src/pi-agent/__tests__/verification-loop.test.ts > VerificationLoop > retry still low → fallback accepts the best answer 1ms
✓ |unit| src/pi-agent/__tests__/verification-loop.test.ts > VerificationLoop > no regenerate dependency → accepts original after first attempt 1ms
✓ |unit| src/pi-agent/__tests__/verification-loop.test.ts > VerificationLoop > original answer wins when retry scores worse 1ms
✓ |unit| src/pi-agent/__tests__/verification-loop.test.ts > VerificationLoop > loop invokes the injected grader with answer and sources 2ms
✓ |unit| src/pi-agent/__tests__/hallucination-grader.test.ts > HallucinationGrader > TC-001: grade returns a faithfulness score with issues list 4ms
✓ |unit| src/pi-agent/__tests__/hallucination-grader.test.ts > HallucinationGrader > uses default threshold 0.7 and 2s grading timeout (FSD 12.3/12.5) 1ms
✓ |unit| src/pi-agent/__tests__/hallucination-grader.test.ts > HallucinationGrader > supports custom config 0ms
✓ |unit| src/pi-agent/__tests__/hallucination-grader.test.ts > HallucinationGrader > accepts an injected LLM grader function (DI) 3ms
✓ |unit| src/pi-agent/__tests__/hallucination-grader.test.ts > HallucinationGrader > grader function throwing → GRADE_ERROR → score 0 5ms
✓ |unit| src/pi-agent/__tests__/hallucination-grader.test.ts > HallucinationGrader > invalid grader output → score 0 1ms
✓ |unit| src/pi-agent/__tests__/hallucination-grader.test.ts > HallucinationGrader > SEC-328-04: non-object grader output → score 0 1ms
✓ |unit| src/pi-agent/__tests__/hallucination-grader.test.ts > HallucinationGrader > SEC-328-04: array-shaped grader output → score 0 0ms
✓ |unit| src/pi-agent/__tests__/hallucination-grader.test.ts > HallucinationGrader > SEC-328-04: non-numeric score in shape → score 0 0ms
✓ |unit| src/pi-agent/__tests__/hallucination-grader.test.ts > HallucinationGrader > SEC-328-04: non-string issues element → score 0 (shape abuse) 0ms
✓ |unit| src/pi-agent/__tests__/hallucination-grader.test.ts > HallucinationGrader > SEC-328-04: hostile grader issues[] is capped (memory amplification guard) 1ms
✓ |unit| src/pi-agent/__tests__/hallucination-grader.test.ts > HallucinationGrader > clamps and rounds out-of-range scores 0ms
✓ |unit| src/pi-agent/__tests__/hallucination-grader.test.ts > HallucinationGrader > grading timeout resolves within the configured budget (<2s) 105ms
✓ |unit| src/pi-agent/__tests__/hallucination-grader.test.ts > HallucinationGrader > default grader completes well under 2s (FSD 12.5 latency) 1ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-repeat.test.ts > TurnBudgetGuard (repetition-based loop guard) > observeTextBlock ignores short blocks, steers then aborts on repeats 4ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-repeat.test.ts > TurnBudgetGuard (repetition-based loop guard) > tool and text signatures do not collide 1ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-repeat.test.ts > TurnBudgetGuard (repetition-based loop guard) > buildTextSteerCorrection tells the model to continue with new content 0ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-repeat.test.ts > TurnBudgetGuard (repetition-based loop guard) > observeToolFailure steers then aborts on the same error even when args vary (Bug I) 1ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-repeat.test.ts > TurnBudgetGuard (repetition-based loop guard) > observeToolFailure keys only the first error line (multi-line errors collapse) 1ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-repeat.test.ts > TurnBudgetGuard (repetition-based loop guard) > observeToolFailure without error text keys on the tool name only 0ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-repeat.test.ts > TurnBudgetGuard (repetition-based loop guard) > failure signatures are independent per tool name 0ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-repeat.test.ts > TurnBudgetGuard (repetition-based loop guard) > buildFailureSteerCorrection names the tool, shell dialect and alternatives 0ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-repeat.test.ts > TurnBudgetGuard (repetition-based loop guard) > TC-07: buildFailureSteerCorrection gives PowerShell dialect for powershell 0ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-repeat.test.ts > TurnBudgetGuard (repetition-based loop guard) > generic tool gets neutral correction (no shell dialect) 0ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-reread.test.ts > read-target re-read guard (SA4E-368 — "review all files" re-read loop) > steers then aborts when the SAME target is re-read with VARYING args 4ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-reread.test.ts > read-target re-read guard (SA4E-368 — "review all files" re-read loop) > DISTINCT targets never trip, however many 1ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-reread.test.ts > read-target re-read guard (SA4E-368 — "review all files" re-read loop) > args without a recognizable target field fall back to the identical-args ladder 0ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-reread.test.ts > read-target re-read guard (SA4E-368 — "review all files" re-read loop) > malformed args JSON falls back to the raw-args ladder without throwing 0ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-reread.test.ts > read-target re-read guard (SA4E-368 — "review all files" re-read loop) > sweep tools (grep) do NOT trip on the same pattern across DIFFERENT paths — that is legitimate exploration 0ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-reread.test.ts > read-target re-read guard (SA4E-368 — "review all files" re-read loop) > extractReadTarget reads file_path ?? path ?? pattern ?? glob; junk tolerated 0ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-reread.test.ts > read-target re-read guard (SA4E-368 — "review all files" re-read loop) > buildRereadSteerCorrection names the target and pushes synthesis — never more exploration 1ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-reread.test.ts > read-target re-read guard (SA4E-368 — "review all files" re-read loop) > buildTextSteerCorrection offers the synthesis escape hatch for review loops 0ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-reread.test.ts > read-target re-read guard (SA4E-368 — "review all files" re-read loop) > every steer correction states it is NOT a signal to end the turn 0ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-reread.test.ts > read-target re-read guard (SA4E-368 — "review all files" re-read loop) > buildFailureSteerCorrection gives the one-level-off __tests__ fix for ls 0ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-reread.test.ts > read-target re-read guard (SA4E-368 — "review all files" re-read loop) > tripNow trips the guard like an internal detection (reason + abort + once) 0ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-reread.test.ts > splitCompletedBlocks > splits paragraphs on blank lines, drops trailing partial 1ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-reread.test.ts > splitCompletedBlocks > treats a closed fence as one atomic block 0ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-reread.test.ts > splitCompletedBlocks > never yields lines inside an unclosed fence 0ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard-reread.test.ts > splitCompletedBlocks > skips oversized text 0ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard.test.ts > TurnBudgetGuard (repetition-based loop guard) > resolves defaults and clamps N into range 4ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard.test.ts > TurnBudgetGuard (repetition-based loop guard) > never trips on varied calls, however many 3ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard.test.ts > TurnBudgetGuard (repetition-based loop guard) > steers on first repeat, aborts only on persistence after correction 1ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard.test.ts > TurnBudgetGuard (repetition-based loop guard) > trips on timeout and aborts exactly once 3ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard.test.ts > TurnBudgetGuard (repetition-based loop guard) > does NOT arm a wall-clock timeout when timeoutMs <= 0 (repeat-only mode) 1ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard.test.ts > TurnBudgetGuard (repetition-based loop guard) > repeat guard still trips with the wall-clock timeout disabled (timeoutMs=0) 1ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard.test.ts > TurnBudgetGuard (repetition-based loop guard) > default budget disables the wall-clock timeout (DEFAULT_TURN_TIMEOUT_MS === 0) 1ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard.test.ts > TurnBudgetGuard (repetition-based loop guard) > observes nothing more after abort 0ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard.test.ts > TurnBudgetGuard (repetition-based loop guard) > buildStopNote explains repeat/timeout with partial-results guidance 1ms
✓ |unit| src/pi-workflow/__tests__/turn-budget-guard.test.ts > TurnBudgetGuard (repetition-based loop guard) > buildSteerCorrection names the stuck tool and the concrete alternative 0ms
✓ |unit| src/pi-agent/__tests__/verification-loop.test.ts > VerificationLoop > loop timeout → returns original answer with 0 attempts 114ms
✓ |unit| src/pi-agent/__tests__/verification-loop.test.ts > VerificationLoop > grader internal GRADE_TIMEOUT → score 0 → accepts original (fallback) 58ms
✓ |unit| src/pi-agent/__tests__/verification-loop.test.ts > VerificationLoop > regenerate throwing → returns original answer 1ms
✓ |unit| src/pi-agent/__tests__/verification-loop.test.ts > VerificationLoop > custom maxRetries=2 retries twice before accepting 1ms
✓ |unit| src/pi-agent/__tests__/verification-loop.test.ts > VerificationLoop > SEC-328-04: regenerate returning non-string breaks the retry loop 0ms
✓ |unit| src/pi-agent/__tests__/verification-loop.test.ts > VerificationLoop > SEC-328-04: regenerate returning oversized text breaks the retry loop 0ms
✓ |unit| src/pi-agent/__tests__/verification-loop.test.ts > VerificationLoop > SEC-328-04: regenerate output within the cap is graded normally 0ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-judge-extension.test.ts > loop-judge extension > sends NO redirect on a productive trajectory 7ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-judge-extension.test.ts > loop-judge extension > redirects a spiral ONCE, as a steer, and never stops the turn 11ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-judge-extension.test.ts > loop-judge extension > sends at most ONE redirect per turn 7ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-judge-extension.test.ts > loop-judge extension > calls the judge at most ONCE per turn 8ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-judge-extension.test.ts > loop-judge extension > allows a fresh redirect in the NEXT turn (a fair window to recover) 8ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-judge-extension.test.ts > loop-judge extension > spares the turn when the judge says the trajectory is productive 6ms
✓ |unit| src/pi-workflow/economizer/__tests__/loop-judge-extension.test.ts > loop-judge extension > never throws when the tool result has no content 3ms
✓ |unit| src/chat/engine/__tests__/rag-grader.e2e.test.ts > Self-RAG gate E2E (fake LLM) > low first score -> LLM rewrite -> relevant retrieval -> logged decision 13ms
✓ |unit| src/pi-agent/__tests__/retrieval-gate.integration.test.ts > Self-RAG gate before the tool loop (PiSessionFactory) > SKIP: the retrieval tool is not called and no context is attached (AC-F.2) 13ms
✓ |unit| src/pi-agent/__tests__/retrieval-gate.integration.test.ts > Self-RAG gate before the tool loop (PiSessionFactory) > RETRIEVE: relevant context is attached, irrelevant segments dropped (AC-F.3) 3ms
✓ |unit| src/pi-agent/__tests__/retrieval-gate.integration.test.ts > Self-RAG gate before the tool loop (PiSessionFactory) > flag off in the backend config screen => every question retrieves, nothing filtered 1ms
✓ |unit| src/pi-agent/__tests__/retrieval-gate.integration.test.ts > Self-RAG gate before the tool loop (PiSessionFactory) > backend down or malformed => gate stays off (safe default), warning logged, settings cached 30 s 3ms
✓ |unit| src/pi-agent/__tests__/retrieval-gate.integration.test.ts > Self-RAG gate before the tool loop (PiSessionFactory) > a change in the admin screen is picked up after the cache TTL, no restart 1ms
✓ |unit| src/chat/engine/__tests__/rag-grader-nodes.test.ts > necessity scorer (AC-F.2 decision matrix) > hello there => skip 3ms
✓ |unit| src/chat/engine/__tests__/rag-grader-nodes.test.ts > necessity scorer (AC-F.2 decision matrix) > thanks => skip 1ms
✓ |unit| src/chat/engine/__tests__/rag-grader-nodes.test.ts > necessity scorer (AC-F.2 decision matrix) > read file src/a.ts => skip 0ms
✓ |unit| src/chat/engine/__tests__/rag-grader-nodes.test.ts > necessity scorer (AC-F.2 decision matrix) > implement a function that adds => skip 0ms
✓ |unit| src/chat/engine/__tests__/rag-grader-nodes.test.ts > necessity scorer (AC-F.2 decision matrix) > what is the cache ttl => retrieve 0ms
✓ |unit| src/chat/engine/__tests__/rag-grader-nodes.test.ts > necessity scorer (AC-F.2 decision matrix) > how does login work => retrieve 0ms
✓ |unit| src/chat/engine/__tests__/rag-grader-nodes.test.ts > necessity scorer (AC-F.2 decision matrix) > explain the retry logic => retrieve 0ms
✓ |unit| src/chat/engine/__tests__/rag-grader-nodes.test.ts > necessity scorer (AC-F.2 decision matrix) > write a function using the documentation example => retrieve 0ms
✓ |unit| src/chat/engine/__tests__/rag-grader-nodes.test.ts > necessity scorer (AC-F.2 decision matrix) > is deterministic and bounded for extreme input 1ms
✓ |unit| src/chat/engine/__tests__/rag-grader-nodes.test.ts > segment scoring (AC-F.3) > scores in [0,1] and drops the irrelevant segment 2ms
✓ |unit| src/chat/engine/__tests__/rag-grader-nodes.test.ts > segment scoring (AC-F.3) > SEC-328-01: the path name alone never makes a segment relevant 0ms
✓ |unit| src/chat/engine/__tests__/rag-grader-nodes.test.ts > RetrievalGraderNode > flag off = plain retrieval, no record, unfiltered 4ms
✓ |unit| src/chat/engine/__tests__/rag-grader-nodes.test.ts > RetrievalGraderNode > retry is bounded by rounds (AC-F.4) 7ms
✓ |unit| src/chat/engine/__tests__/rag-grader-nodes.test.ts > RetrievalGraderNode > retry is bounded by the token budget (AC-F.4) 2ms
✓ |unit| src/chat/engine/__tests__/rag-grader-nodes.test.ts > RetrievalGraderNode > a rewrite that finds relevant context stops with success 2ms
✓ |unit| src/chat/engine/__tests__/rag-grader-nodes.test.ts > RetrievalGraderNode > a missing rewrite function stops the retry with rewrite_failed 2ms
✓ |unit| src/chat/engine/__tests__/rag-grader-nodes.test.ts > RetrievalGraderNode > fail-open: a grader timeout retrieves normally (BR-472-10) 2ms
✓ |unit| src/chat/engine/__tests__/rag-grader-nodes.test.ts > RetrievalGraderNode > log redaction: the record and the log line hold the hash, never the question or segment text (AC-F.6) 2ms
✓ |unit| src/chat/engine/__tests__/rag-grader-nodes.test.ts > RetrievalGraderNode > false-block-rate: a skipped session that later retrieves counts once 3ms
