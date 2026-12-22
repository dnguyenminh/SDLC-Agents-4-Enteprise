# User Guide (UG)

## Self-RAG Gate — SA4E-472: Retrieval Grader Node ("Do I need to retrieve at all?") Before the Tool Loop

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-472 (id 14360) |
| Title | [P2] Self-RAG Gate: Retrieval Grader Node (cần retrieve không?) trước tool loop |
| Epic | SA4E-459 — KB RAG Pipeline |
| Author | DEV Agent |
| Reviewer | BA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft — design-based (see evidence note) |
| Related BRD | `documents/SA4E-472/BRD.md` (v1.0) |
| Related FSD | `documents/SA4E-472/FSD.md` (v1.1) |
| Related TDD | `documents/SA4E-472/TDD.md` (v1.0) |

> **Evidence note:** At the time this guide was written, the Retrieval Grader Node was at the design stage (TDD v1.0 approved for implementation; code not yet merged). All configuration, behavior, and log examples below come from the approved design documents (BRD v1.0 / FSD v1.1 / TDD v1.0). This is a **headless engine feature — there is no UI and no screenshots apply** (FSD §3.1.5: "None — this is an engine-side node; the chat UX is unchanged"). Per the UG Evidence Policy, behavior examples must be re-verified against the running build during Phase 6 (evidence folder: `documents/KB-RAG-PIPELINE/evidence/phase-2-self-rag/`) before this guide is finalized.

---

## 1. Overview

### 1.1 What is the Self-RAG Gate?

The Self-RAG Gate is a **retrieval grader node** that runs inside the agent's chat pipeline **before the tool loop**. It answers one question automatically for every query you send:

> *"Does answering this question actually require a knowledge-base (KB) search?"*

Instead of letting the language model decide on its own (prompt-only), the gate computes a **score** from the query and makes a deterministic decision. The node is registered as `retrieval_grader` — the **first node** of the LangGraph chat subgraph — and lives at `extension/src/chat/engine/rag-grader-nodes.ts` (exactly as designed in F7 TDD; no parallel concept).

### 1.2 The three gate decisions

| Decision | Meaning | What you observe in chat |
|----------|---------|--------------------------|
| `SKIP_RETRIEVE` | The query does not need the KB (greeting, pure coding task, local-file operation) | Agent answers **without** calling any retrieval tool — faster and cheaper |
| `RETRIEVE` | The query needs the KB | Agent searches the KB, then **filters out irrelevant segments** before answering |
| `RETRIEVE_THEN_RETRY` | The query needs the KB, but the first search scored low | Agent **rewrites the query and searches again** — bounded by a round limit and a token budget |

### 1.3 How the score is computed

The gate extracts intent features from your query and adds weighted signals (heuristic, clamped to the range 0–1):

| Signal detected in the query | Effect on score |
|------------------------------|-----------------|
| Code intent (`function`, `class`, `import`, `interface`, `symbol`…) | **+0.30** |
| Documentation intent (`document`, `readme`, `guide`, `example`, `what is`…) | **+0.30** |
| Fact-seeking intent (starts with *what / where / when / why / how / which / who*) | **+0.20** |
| Greeting (*hi / hello / hey / thanks / bye*) | **−0.50** |
| Local file operation (*read/write/edit/open a file/folder*) | **−0.40** |
| Pure coding task (*write/create/implement/refactor a function/class/test*) | **−0.30** |

A score **≥ `retrieveThreshold` (default 0.5)** → `RETRIEVE`; below → `SKIP_RETRIEVE`.

### 1.4 Per-segment relevance filtering

When retrieval happens, **every returned context segment is scored for relevance** using the existing faithfulness / token-coverage mechanism (no new algorithm). Segments scoring below `segmentRelevanceThreshold` (default 0.6) are **excluded from the final context**, so your answer is built only from passages actually related to the question. Each kept segment keeps its **source label** (file + page/heading + chunk id) for citation traceability.

### 1.5 Safety behavior you can rely on

- **Bounded retry** — re-retrieval stops at `maxRetryRounds` (default 2) or when `retryTokenBudget` (default 2000 tokens) is used up; the agent then proceeds with the best context obtained and logs the stop reason. No infinite loops.
- **Fail-open** — if the grader itself times out or errors, the gate falls back to the previous behavior (**always retrieve**) and logs it. The gate can never block your chat.
- **Existing defenses untouched** — answer-level verification (verification-loop / hallucination-grader), loop-guard, AntiLoopGuards, CircuitBreaker and the session token budget all remain active as the last line of defense.
- **Privacy in logs** — decisions are logged for audit, but queries are masked per SA4E-463; only a `queryHash` correlates gate → retrieval → verification. No secrets/PII in decision logs.

---

## 2. How to Use

### 2.1 Do I need to do anything?

**No.** The gate is **enabled by default** and runs automatically for every chat message. There is no UI change: you keep using the chat webview exactly as before. You interact with the feature only through **VS Code settings** (tuning / rollback) and **logs/metrics** (verification).

### 2.2 Configuration Reference (VS Code settings)

Open *Settings → search `sdlcAgents.retrievalGate`*, or edit `settings.json` directly.

| Setting | Type | Default | Valid Range | Description |
|---------|------|---------|-------------|-------------|
| `sdlcAgents.retrievalGate.enabled` | boolean | `true` | — | **Safety valve.** `false` disables the gate entirely and restores legacy behavior (always retrieve). Use for rollback without code change. |
| `sdlcAgents.retrievalGate.retrieveThreshold` | number | `0.5` | 0 – 1 | Score ≥ this → `RETRIEVE`; < this → `SKIP_RETRIEVE`. **Lower it** if the gate skips retrievals you actually needed (false blocks). **Raise it** if it searches too often. |
| `sdlcAgents.retrievalGate.segmentRelevanceThreshold` | number | `0.6` | 0 – 1 | Per-segment faithfulness threshold (reuses `GROUNDING_MIN_TOKEN_COVERAGE`). Segments below this are dropped from context. |
| `sdlcAgents.retrievalGate.maxRetryRounds` | integer | `2` | 0 – 5 | Maximum re-retrieval rounds for `RETRIEVE_THEN_RETRY`. |
| `sdlcAgents.retrievalGate.retryTokenBudget` | integer | `2000` | 0 – 10000 | Total tokens the retry loop may consume (cannot expand the session budget). |
| `sdlcAgents.retrievalGate.graderTimeoutMs` | integer | `2000` | 500 – 10000 | Timeout for grader computation. On timeout the gate fails open (retrieves) and logs `GRADE_TIMEOUT`. |
| `sdlcAgents.retrievalGate.enableFalseBlockMetric` | boolean | `true` | — | Track the false-block rate (skipped retrievals that were actually needed). |

> Settings take effect on the next chat session after change (no restart of VS Code required for settings reload; behavior is read per decision).

### 2.3 Configuration Examples

**Disable the gate (rollback safety valve):**

```json
{
  "sdlcAgents.retrievalGate.enabled": false
}
```

**Tune the gate to be more selective about relevance (stricter filtering, fewer retries):**

```json
{
  "sdlcAgents.retrievalGate.retrieveThreshold": 0.6,
  "sdlcAgents.retrievalGate.segmentRelevanceThreshold": 0.7,
  "sdlcAgents.retrievalGate.maxRetryRounds": 1
}
```

### 2.4 Behavior Examples

| # | Your query | Gate reasoning (score) | Decision | What happens |
|---|-----------|------------------------|----------|--------------|
| 1 | `hello` | greeting −0.5 → clamped 0.0 | `SKIP_RETRIEVE` | No KB search; instant greeting reply, retrieval tool never called |
| 2 | `Write a function that validates an email format` | code intent +0.3, pure coding task −0.3 → 0.0 | `SKIP_RETRIEVE` | Agent writes code directly without searching the KB |
| 3 | `What is the token-coverage threshold used by faithfulness scoring?` | doc intent ("what is") +0.3, fact-seeking +0.2 → 0.5 | `RETRIEVE` (≥ 0.5) | KB searched; segments below 0.6 relevance are dropped; answer cites kept sources |
| 4 | A KB-needed question whose first search returns weak matches | score ≥ threshold, but average segment score low | `RETRIEVE_THEN_RETRY` | Query rewritten (CRAG, shared with SA4E-470) → re-retrieved → re-scored; stops after 2 rounds or 2000 tokens with the best context so far |

### 2.5 Verifying the Gate (logs & metrics)

**Decision record (structured JSON log, one per chat query).** Correlate via `sessionId` + `queryHash`:

```json
{
  "decision": "RETRIEVE_THEN_RETRY",
  "query": "<masked per SA4E-463>",
  "rewrittenQuery": "<masked per SA4E-463>",
  "gateScore": 0.5,
  "segmentScores": [
    { "segmentId": "seg-012", "sourceLabel": "extension/src/pi-agent/verification-loop.ts · chunkId=7f3a", "relevanceScore": 0.42, "included": false },
    { "segmentId": "seg-013", "sourceLabel": "docs/architecture.md#Verification · chunkId=9c21", "relevanceScore": 0.81, "included": true }
  ],
  "retryCount": 1,
  "source": "hybrid-rrf",
  "decisionReason": "avg segment score 0.48 below retrieveThreshold 0.5; rewrote query (round 1/2)",
  "timestamp": "2026-12-22T09:15:32.100Z",
  "sessionId": "3f8a1c2e-4b5d-4e6f-9a7b-8c9d0e1f2a3b",
  "modelTier": "medium"
}
```

**Metrics (telemetry endpoint / Prometheus-style):**

| Metric | Meaning |
|--------|---------|
| `retrieval_gate_skip_total` | Number of `SKIP_RETRIEVE` decisions |
| `retrieval_gate_false_block_total` | Confirmed false skips (KB was actually needed) |
| `retrieval_gate_false_block_rate` | `false_blocks / skips` — **alert threshold > 0.1 (10 %)** |

**Performance you should expect (p95 targets):** gate decision ≤ 500 ms total; necessity scoring ≤ 50 ms; per-segment scoring of 10 segments ≤ 200 ms; one retry round (incl. rewrite) ≤ 2000 ms; memory < 10 MB per session.

---

## 3. Key Elements Table

| # | Element | Type | Where | What it does |
|---|---------|------|-------|--------------|
| 1 | `retrieval_grader` node | Engine node (first node, before tool loop) | `extension/src/chat/engine/rag-grader-nodes.ts` | Scores retrieval necessity and decides RETRIEVE / SKIP_RETRIEVE / RETRIEVE_THEN_RETRY |
| 2 | Gate score (0–1) | Computed value | Decision record (`gateScore`) | Drives the RETRIEVE vs SKIP decision from query intent signals |
| 3 | `retrieveThreshold` | VS Code setting (default 0.5) | `sdlcAgents.retrievalGate.*` | Cut-off between searching and not searching |
| 4 | `segmentRelevanceThreshold` | VS Code setting (default 0.6) | `sdlcAgents.retrievalGate.*` | Drops irrelevant context segments before answer assembly |
| 5 | Bounded retry loop | Engine behavior | `maxRetryRounds` (2), `retryTokenBudget` (2000) | Rewrites the query and re-retrieves, hard-stopped with a logged reason (`max_rounds` / `budget_exhausted` / `rewrite_failed` / `success`) |
| 6 | Fail-open fallback | Engine behavior | On timeout / error / invalid decision | Falls back to legacy **RETRIEVE**; gate never blocks chat |
| 7 | Decision record | Audit log entry | Structured JSON logs | 100 % of decisions logged: decision, scores, retry count, source, reason, timestamp |
| 8 | False-block metric | Metric | Telemetry endpoint | Measures how often the gate wrongly skipped a needed retrieval |
| 9 | Source label per segment | Provenance (from SA4E-461) | `SegmentScore.sourceLabel` | File + page/heading + chunk id kept for citation traceability |
| 10 | Legacy safeguards | Existing defenses (unchanged) | verification-loop, loop-guard, AntiLoopGuards, CircuitBreaker, session budget | Remain the last line of defense; the gate cannot weaken them |

---

## 4. Troubleshooting

### 4.1 Common Issues

| # | Symptom (what you see) | Cause | Solution |
|---|------------------------|-------|----------|
| 1 | Agent answered **without searching the KB** although the answer was in the KB | False block — gate score landed below `retrieveThreshold` | Check the log for a `SKIP_RETRIEVE` decision; lower `sdlcAgents.retrievalGate.retrieveThreshold` (e.g. 0.4); watch `retrieval_gate_false_block_rate`. As a last resort set `sdlcAgents.retrievalGate.enabled: false` |
| 2 | Log shows `GRADE_TIMEOUT` and the agent still retrieves | Scoring exceeded `graderTimeoutMs` → fail-open by design | Nothing is broken; if it happens often, raise `sdlcAgents.retrievalGate.graderTimeoutMs` (up to 10000) |
| 3 | Log shows `GRADE_ERROR` / `INVALID_DECISION` and the agent still retrieves | Grader exception or invalid decision → fail-open by design | Report the logged `errorMessage`/`rawDecision` to the team; behavior is safe (legacy retrieve) |
| 4 | Gate appears inactive — **every** query retrieves | Gate disabled via `enabled: false`, or fail-open is firing repeatedly | Verify `sdlcAgents.retrievalGate.enabled` is not `false`; inspect logs for repeated `GRADE_TIMEOUT`/`GRADE_ERROR` |
| 5 | Retrieval retries always stop after 1–2 rounds | Bounded by design: `maxRetryRounds` (default 2) / `retryTokenBudget` (default 2000) | Look for `MAX_ROUNDS_EXCEEDED` or `BUDGET_EXHAUSTED` in the log; if you need deeper retries, raise the limits (max 5 rounds / 10000 tokens) |
| 6 | Log shows `REWRITE_UNAVAILABLE`; retry used the original query | CRAG query-rewrite function (SA4E-470) unavailable/failed | Gate proceeds with best context (safe); ensure the CRAG feature is deployed/enabled |
| 7 | Log shows `EMPTY_RETRIEVAL` | Retrieval returned 0 segments | The gate logs it and defers to the CRAG fallback policy (SA4E-470) — there is no silent "no knowledge found" |
| 8 | Log shows `SCORE_ANOMALY` with a raw score | Segment score outside [0, 1] | Non-blocking: score is clamped to [0,1] and the segment is excluded if below threshold; report if recurring |
| 9 | Chat answers feel slower since the gate was enabled | Gate adds bounded latency before the tool loop | Check p95 ≤ 500 ms target; if exceeded, lower `maxRetryRounds` to 1 or report with `sessionId` + `queryHash` from the decision log |
| 10 | Worried the decision log leaks a secret/PII from a query | — | By design only `queryHash` is used for correlation and queries are masked per SA4E-463; if you ever see raw sensitive content, report immediately (violates AC-F.6) |

### 4.2 Quick Health Checklist

1. Send a greeting (`hello`) → confirm a `SKIP_RETRIEVE` decision in the log and **no** retrieval tool call.
2. Send a KB question (`What is …?` about your codebase) → confirm a `RETRIEVE` decision and that kept segments carry source labels.
3. Check `retrieval_gate_false_block_rate` is below **0.1** (10 %).
4. If anything is wrong: set `sdlcAgents.retrievalGate.enabled: false` → behavior returns exactly to pre-gate (always retrieve).

---

*End of User Guide — SA4E-472 v1.0 (Draft, design-based; re-verify against running build in Phase 6).*
