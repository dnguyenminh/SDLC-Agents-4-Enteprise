# Business Requirements Document (BRD)
## SDLC-Agents-4-Enterprise — SA4E-472: [P2] Self-RAG Gate — Retrieval Grader Node ("Do I need to retrieve at all?") Before the Tool Loop

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-472 (id 14360) |
| Title | [P2] Self-RAG Gate: Retrieval Grader Node (cần retrieve không?) trước tool loop |
| Epic | SA4E-459 — KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening |
| Workstream / Wave | KB-RAG-PIPELINE · **Wave 5** (parallel with SA4E-473 + SA4E-474) |
| Type / Priority | Story · **Medium (P2)** |
| Jira Status | To Do |
| Labels | extension, kb, langgraph, p2, rag, rag-grader, self-rag |
| Components | backend, extension |
| Author | BA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft — awaiting SM review |
| Epic BRD | `documents/SA4E-459/BRD.md` (v1.0) — STORY 10 |
| Implementation plan | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` §3.5.8 |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | BA Agent – Business Analyst | Create document, AC traceability, business rules |
| Peer Reviewer | SM / Release Owner – Scrum Master | Review document, decide wave gates |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | BA Agent | Initiate document — from Jira `SA4E-472` + epic `SA4E-459` BRD (STORY 10) + `IMPLEMENTATION_PLAN.md` §3.5.8 + code verification on `extension/src/pi-agent` (2026-12-22) |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| SM / Release Owner | ☐ I agree and confirm all criteria on this BRD as expected requirements |
| Product Owner | ☐ I agree and confirm all criteria on this BRD as expected requirements |

---

## 1. Executive Summary

### 1.1 Problem statement

The KB RAG pipeline (epic `SA4E-459`) currently has self-verification **only at the answer level**: after an answer is generated, `verification-loop.ts` + `hallucination-grader.ts` + `faithfulness.ts` grade faithfulness (token-coverage grounding ≥ 0.6, max 1 retry, small models routed to an external grader). **There is no scoring gate at the retrieval level.** The decision to call a retrieval tool is made by the LLM through the prompt alone.

Gaps verified against the code on 2026-12-22:

| # | Gap | Evidence |
|---|-----|----------|
| G1 | The decision to call a retrieval tool is made by the LLM via prompt only — no deterministic scoring gate | No `RETRIEVE / SKIP_RETRIEVE / RETRIEVE_THEN_RETRY` decision constants exist anywhere in `extension/src` (grep verified 2026-12-22) |
| G2 | The designed retrieval grader node was never implemented | `documents/F7-langgraph-pipeline/TDD.md:106` draws `rag-grader-nodes.ts` (+ `rag-grader-prompts.ts` at :107) but no such file exists in the codebase (glob verified 2026-12-22) |
| G3 | Irrelevant retrieved segments are not filtered — every retrieved segment can enter the context, even when unrelated to the question | No per-segment relevance scoring exists on the retrieval path |
| G4 | Architecture documentation describes a "Corrective RAG (chat subgraph)" that the code does not implement | `documents/SA4E-125/Langgraph-Module-Reference.md:225` vs code (only `verify_response` + retry) |

### 1.2 Proposed solution

Add a **retrieval grader node** ("reflection gate") in front of the tool loop, exactly as already designed in `F7-langgraph-pipeline/TDD.md:106` — **no new concept**. The gate:

1. Decides **RETRIEVE / SKIP_RETRIEVE / RETRIEVE_THEN_RETRY** from a computed score, not from the prompt alone.
2. Scores **every retrieved context segment** ("is this segment relevant to the question?") by reusing the existing faithfulness / token-coverage mechanism.
3. Triggers a **bounded re-retrieval** with a rewritten query when the score is low (round limit + token budget).
4. **Logs every decision** (skip / retrieve / retry) for audit and exposes a false-block-rate metric.

The existing answer-level verification, loop-guard, AntiLoopGuards, CircuitBreaker and token budget **remain untouched** as the last line of defense.

### 1.3 Business value

- **Cost / latency**: skipping unnecessary retrieval calls means fewer tool calls and less token spend on irrelevant context.
- **Answer quality**: irrelevant segments are filtered out before context assembly → less noise, fewer hallucinations.
- **Observability**: every retrieval decision becomes auditable; the false-block rate is measurable.
- **Architecture honesty**: the design (F7 TDD) and the documentation (Langgraph Module Reference) finally match the shipped code.

---

## 2. Business Objectives

| # | Objective | Quantified target | Source |
|---|-----------|-------------------|--------|
| O1 | The gate makes a real decision | A test proves that for a KB-unneeded question the retrieval tool is **not** called (SKIP_RETRIEVE) and for a KB-needed question it **is** called (RETRIEVE) | AC-F.2 |
| O2 | Per-segment relevance filtering | Irrelevant segments are excluded from the final context; a test shows the filtered context differs from the raw retrieval | AC-F.3 |
| O3 | Bounded corrective retry | Low score → re-retrieve with a rewritten query; rounds and token budget are bounded; exceeding the limit stops with a log | AC-F.4 |
| O4 | Zero regression | Every existing verification-loop / loop-guard / AntiLoopGuards / CircuitBreaker test stays green | AC-F.5 |
| O5 | Auditability + false-block metric | 100 % of decisions (skip/retrieve/retry) logged; no sensitive content in logs; false-block rate measurable | AC-F.6 |
| O6 | Design & doc fidelity | Node name/location matches the existing design (F7 TDD); Langgraph-Module-Reference updated to match code | AC-F.1, AC-F.7 |

### 2.1 User story

> **As an agent, I want a retrieval gate before the tool loop so that I do not call search when it is not needed.**
> — Epic `SA4E-459` BRD §2.2 story #10 (Wave 5; COULD HAVE at epic level, Jira priority Medium/P2)

Supporting stories:

- As a **KB consumer**, I want retrieved context filtered for relevance so that the answer is not polluted with unrelated passages.
- As a **platform operator**, I want every retrieval decision logged and measurable so that I can detect a gate that blocks wrongly.
- As a **maintainer**, I want the architecture documentation to match the shipped code so that future changes do not drift.

### 2.2 Business flow

![Business Flow](diagrams/business-flow.png)
*[Edit in draw.io](diagrams/business-flow.drawio)*

![Use Case Diagram](diagrams/use-case.png)
*[Edit in draw.io](diagrams/use-case.drawio)*

**Step 1 — Query intake.** A user query reaches the agent (chat / tool loop) via `ChatEngineAdapter` → session orchestrator (`session-orchestrator.ts`).

**Step 2 — Gate evaluation (NEW).** Before any retrieval tool call, the retrieval grader node evaluates the query: "does answering this question require KB retrieval?"

**Step 3 — Decision.** The grader emits one of three decisions from a computed score:

- **SKIP_RETRIEVE** — the query does not need KB (e.g., pure code task, greeting, local-file question) → proceed without retrieval; log the decision.
- **RETRIEVE** — the query needs KB → call the retrieval tool; score every returned segment.
- **RETRIEVE_THEN_RETRY** — the first retrieval scored low → rewrite the query and re-retrieve, within a bounded round count + token budget.

**Step 4 — Segment filtering.** Segments scored as irrelevant are removed from the context before assembly; only relevant segments (carrying source labels, per SA4E-461) enter the final context.

**Step 5 — Bounded retry.** If the score stays low after the round limit or the token budget is exhausted, stop retrying and log the stop reason (no infinite loop).

**Step 6 — Fail-open.** If the grader itself fails (timeout / error), fall back to the previous behaviour (retrieve) and log — the gate must never become a single point of failure.

**Step 7 — Audit + metrics.** Every decision (skip / retrieve / retry / stop / fail-open) is logged with decision, score and source; the false-block-rate metric is exposed.

> **Note:** The existing answer-level verification (verification-loop / hallucination-grader) runs **after** generation and is unchanged. loop-guard, AntiLoopGuards, CircuitBreaker and the token budget remain the last line of defence around the tool loop.

### 2.3 Business rules

| ID | Rule | Source |
|----|------|--------|
| BR-472-01 | The grader node MUST use the name and location already defined in the existing design (`rag-grader-nodes.ts` per F7 TDD:106); no parallel concept / duplicate node may be created | Ticket scope #1, AC-F.1 |
| BR-472-02 | The gate decision (RETRIEVE / SKIP_RETRIEVE / RETRIEVE_THEN_RETRY) MUST be derived from a computed score, not from the prompt alone | Ticket scope #2, AC-F.2 |
| BR-472-03 | Per-segment relevance scoring MUST reuse the existing faithfulness / token-coverage mechanism — no new scoring algorithm | Ticket scope #3, AC-F.3 |
| BR-472-04 | Re-retrieval on a low score MUST be bounded by a round limit AND a token budget; exceeding either stops the retry with a log | Ticket scope #4, AC-F.4 |
| BR-472-05 | Every decision (skip / retrieve / retry) MUST be logged for audit; logs MUST NOT contain sensitive content | Ticket scope #5, AC-F.6 |
| BR-472-06 | The false-block rate MUST be measured as a metric (gate decisions that skipped a needed retrieval) | Ticket scope #5, AC-F.6 |
| BR-472-07 | loop-guard, AntiLoopGuards, CircuitBreaker and the token budget MUST remain intact — the gate may not weaken the last line of defence | Ticket scope #7, AC-F.5 |
| BR-472-08 | The answer-level verification mechanism MUST NOT be replaced (kept as-is) | Ticket out-of-scope |
| BR-472-09 | After implementation, `Langgraph-Module-Reference.md` MUST be updated so the description matches the code | Ticket scope #6, AC-F.7 |
| BR-472-10 | The gate MUST fail open: a grader error falls back to the previous behaviour (retrieve) and is logged | Epic BRD STORY 10 (error handling) |

---

## 3. Scope & Constraints

### 3.1 In scope

1. A retrieval grader node at the retrieval layer, named and located per the existing design (F7 TDD:106 `rag-grader-nodes.ts`).
2. A gate before the tool loop deciding RETRIEVE / SKIP_RETRIEVE / RETRIEVE_THEN_RETRY from a score.
3. Per-context-segment relevance scoring ("is this segment relevant to the question?") reusing the faithfulness / token-coverage mechanism.
4. Bounded re-retrieval with query rewrite on a low score (round limit + token budget).
5. Decision logging (skip / retrieve / retry) for audit + a false-block-rate metric.
6. Documentation sync: update `Langgraph-Module-Reference.md` to match the code.
7. Unit + integration tests for every decision branch; real-run evidence.

### 3.2 Out of scope

| Excluded | Why / where it lives |
|----------|----------------------|
| Replacing the answer-level verify mechanism | Kept as-is (`verification-loop.ts`, `hallucination-grader.ts`, `faithfulness.ts`) |
| Server-side HyDE / multi-query re-ranking | Owned by the CRAG ticket `SA4E-470` |
| Chat UX changes | No UI change; this is an engine-side node |
| Hybrid retrieval / RRF fusion itself | Owned by `SA4E-461` (Wave 2) |
| Query-rewrite algorithm implementation | Coordinated with `SA4E-470` — share the rewrite function if it exists |
| Agentic RAG loop changes (19 MCP tools, loop-guard internals) | Explicitly out of epic scope (epic BRD §1.2) |

### 3.3 Constraints & design directives

| # | Constraint | Detail |
|---|-----------|--------|
| C1 | **Node location (open decision R12)** | The F7 TDD places `rag-grader-nodes.ts` in the LangGraph `graphs/` directory (extension side, chat subgraph). IMPLEMENTATION_PLAN §3.5.8 offers two candidate paths: `extension/src/chat/engine/rag-grader-nodes.ts` OR `extension/src/pi-agent/retrieval-gate.ts` — **pick exactly one, never create both**. The final location MUST be fixed in the TDD after reading F7 TDD:106 + Langgraph-Module-Reference.md:225 |
| C2 | **No new concept** | The node name/location MUST follow the existing design; the implementation plan forbids creating parallel concepts |
| C3 | **Respect existing budget machinery** | `tool-loadout.ts` + `session-budget-gate.ts` + the token budget MUST be respected — the gate may not expand the budget |
| C4 | **Reuse, don't rewrite** | Per-segment scoring reuses faithfulness / token-coverage; query rewrite shares the CRAG function; the existing `CompositeScorer.ts` re-rank heuristic stays a tie-breaker, NOT a replacement for the gate |
| C5 | **Last line of defence untouched** | loop-guard, AntiLoopGuards, CircuitBreaker, token budget remain the final guards |
| C6 | **Code size gate** | New/modified files follow the repo standard: ≤ 200 lines/file, ≤ 20 SLOC/function (`lint:lines`) |
| C7 | **Evidence discipline** | Evidence must come from a real build; save under `documents/KB-RAG-PIPELINE/evidence/phase-2-self-rag/` |
| C8 | **No release actions** | No version bump (stays 1.56.0), no tag/merge/push/VSIX publish |

### 3.4 Dependencies

| Dependency | Type | Ticket | Description |
|------------|------|--------|-------------|
| Hybrid retrieval with source labels | System (blocking) | SA4E-461 | The grader needs per-segment source labels to score each segment; Wave 2 |
| Generation / context policy | System (blocking) | SA4E-462 | The gate interacts with the enough-context policy; Wave 4 |
| Query rewrite | Coordination | SA4E-470 | Share the rewrite function for RETRIEVE_THEN_RETRY; Wave 3 |
| Faithfulness / token-coverage mechanism | Reuse | existing code | `extension/src/pi-agent/faithfulness.ts`, `hallucination-grader.ts` |
| Anti-hack hardening | Compliance | SA4E-463 | Decision logs must not leak secrets/PII (Wave 1', gate for Phase 5/6) |
| UAT DB (sa4e_db_uat) | Infrastructure | SA4E-459 | Test/verification environment; prod remains ZERO-WRITE |

**Wave position:** Wave 5 (`SA4E-472` + `SA4E-473` + `SA4E-474` in parallel). **Cannot start before Wave 2 (SA4E-461) and Wave 4 (SA4E-462) deliver the source-labelled context + context policy.** Current epic status: Wave 0' DONE, Wave 1 in progress ⇒ SA4E-472 is **gated** until its dependencies land.

### 3.5 Non-functional requirements

| Category | Requirement |
|----------|-------------|
| Performance | The gate adds bounded latency: scoring + decision MUST be under the SM/QA-agreed per-query budget; the retry loop MUST NOT exceed the round limit |
| Budget | Re-retrieval MUST respect the token budget + round limit (AC-F.4); the gate MUST NOT expand `session-budget-gate` limits |
| Reliability | Fail-open on grader error (BR-472-10); the gate MUST NOT be a single point of failure for the tool loop |
| Security | Decision logs MUST NOT contain sensitive content / secrets / PII (AC-F.6); comply with SA4E-463 masking |
| Observability | 100 % of decisions logged; false-block-rate metric exposed (AC-F.6) |
| Compatibility | Backward compatible — all existing verification-loop / loop-guard / AntiLoopGuards / CircuitBreaker tests stay green (AC-F.5) |
| Maintainability | ≤ 200 lines/file, ≤ 20 SLOC/function; documentation synced with code (AC-F.7) |

---

## 4. Acceptance Criteria (AC)

> Source: Jira `SA4E-472` (Vietnamese original is the source of truth). Translated to English for cross-team readability. The 8 AC IDs (AC-F.1…AC-F.8) are frozen and match the epic BRD §8.1 traceability matrix.

| AC | Requirement (EN) | Original (VI — ticket) | Verification |
|----|------------------|------------------------|--------------|
| AC-F.1 | The grader node exists with the location and name per the existing design (F7 TDD / Langgraph reference); no parallel concept is created | "Grader node tồn tại với vị trí và tên đúng theo thiết kế đã có (F7 TDD / Langgraph reference), không phát sinh khái niệm song song." | Code review + file-existence check |
| AC-F.2 | The gate decides: a KB-unneeded question skips retrieval (log + test prove the tool is not called); a KB-needed question retrieves | "Gate quyết định được: câu hỏi không cần KB thì bỏ qua retrieve (có log + test chứng minh không gọi tool); câu hỏi cần KB thì retrieve." | Unit + integration test |
| AC-F.3 | Per-context-segment scoring works; irrelevant segments are excluded from the final context | "Điểm chấm từng đoạn context hoạt động; đoạn không liên quan bị loại khỏi context cuối." | Unit + integration test |
| AC-F.4 | On a low score → retry with query rewrite, bounded rounds + budget; exceeding the limit stops with a log | "Khi điểm thấp → retry với query rewrite, giới hạn số vòng + budget; vượt giới hạn thì dừng có log." | Unit + integration test |
| AC-F.5 | Backward compatibility: every existing verification-loop, loop-guard, AntiLoopGuards, CircuitBreaker test stays green | "Tương thích ngược: mọi test hiện có của verification-loop, loop-guard, AntiLoopGuards, CircuitBreaker vẫn xanh." | Regression suite |
| AC-F.6 | Complete decision logging (skip / retrieve / retry) + false-block-rate metric; no sensitive content logged | "Log quyết định đầy đủ (skip / retrieve / retry) + metric tỷ lệ chặn sai; không ghi nội dung nhạy cảm." | Test + log inspection |
| AC-F.7 | Langgraph-Module-Reference updated to match the actual code | "Tài liệu Langgraph-Module-Reference cập nhật để khớp code thực tế." | Doc review |
| AC-F.8 | Unit + integration test for every decision branch; real-run evidence | "Unit + integration test cho từng nhánh quyết định; bằng chứng chạy thật." | Test suite + evidence |

### 4.1 Decision record (data fields)

The gate produces a decision record. The exact schema is fixed in the TDD; the business-level fields are:

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| decision | enum | Yes | `RETRIEVE` / `SKIP_RETRIEVE` / `RETRIEVE_THEN_RETRY` |
| query | string | Yes | The (possibly rewritten) query that was evaluated |
| gateScore | number | Yes | The computed score driving the decision |
| segmentScores | array | Yes | Per-segment relevance scores (one per retrieved segment) |
| retryCount | number | Yes | Number of re-retrieval rounds executed (≤ round limit) |
| source | string | Yes | Which retrieval source produced the context (logged per AC-F.4 / fallback) |
| decisionReason | string | Yes | Why this decision was made (audit) |
| timestamp | datetime | Yes | When the decision was made |

### 4.2 Validation rules

- The decision MUST be one of the three enum values; an unknown value is treated as a grader failure → fail-open (retrieve) + log.
- `retryCount` MUST NOT exceed the configured round limit; exceeding it stops the retry with a log (AC-F.4).
- Segment scores MUST be in [0, 1]; a segment below the relevance threshold is excluded from the final context (AC-F.3).
- The token budget consumed by the gate + retries MUST NOT exceed the session budget (C3).

### 4.3 Error handling

| Error scenario | System behaviour |
|----------------|------------------|
| Grader timeout / error | Fail-open: retrieve anyway (previous behaviour) + log (BR-472-10) |
| Retrieval returns 0 segments | Follow the existing CRAG / fallback policy (SA4E-470); the gate logs the empty result, no silent "No knowledge found" |
| Rewrite function unavailable | Skip the rewrite, retry with the original query within budget, or stop per policy — logged |
| Round limit / budget exhausted | Stop retrying, log the stop reason, proceed with the best context obtained (AC-F.4) |

### 4.4 UI specifications

None — this is an engine-side node; the chat UX is unchanged (explicitly out of scope).

---

## 5. Stakeholders

| Role | Name / Team | Responsibility | Source |
|------|-------------|----------------|--------|
| Epic reporter / product owner | Duc Nguyen Minh | Owns epic scope, wave order, deploy approval | Jira reporter (all SA4E-459 children) |
| Scrum Master / release owner | SM (KB-RAG-PIPELINE workstream) | Coordinates waves, gates PLAN→APPLY, updates STATUS.json / RUN-LOG.md | `documents/KB-RAG-PIPELINE/STATUS.json` coordinator |
| Business Analyst | BA Agent | This BRD, AC traceability | This document |
| Technical Architect | TA agent | FSD enrichment, data model, integration specs | Role matrix |
| Solution Architect | SA agent | TDD (fixes the R12 node location), data model | Role matrix |
| Developer | DEV agent | Implementation on UAT | Role matrix |
| QA | QA agent | Independent gate re-execution, TEST-REPORT, AC sign-off | Role matrix |
| Security | Security agent | Verify decision logs do not leak secrets/PII (AC-F.6) | Role matrix |
| DevOps | DevOps agent | DPG / RLN updates if deployment surface changes | Role matrix |

---

## 6. Risks & Mitigations

### 6.1 Risks

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| R1 | **Gate blocks a needed retrieval (false skip)** → agent answers without KB it needed → wrong / hallucinated answer | High | Medium | False-block-rate metric (AC-F.6); fail-open default; threshold tuning on a Vietnamese paraphrase set before enabling by default |
| R2 | **Node location ambiguity (R12)** — two candidate paths could both be created → parallel concepts, violating AC-F.1 | Medium | Medium | SM fixes ONE location in the TDD after reading F7 TDD:106 + Langgraph-Module-Reference.md:225; AC-F.1 test asserts exactly one node |
| R3 | **Dependency slip** — SA4E-461 / SA4E-462 not done ⇒ no source-labelled context to score | High | Medium (certain until waves land) | SA4E-472 is gated to Wave 5; the BRD/TDD can be drafted early against the frozen source-label contract (SA4E-461 AC2.5) |
| R4 | **Regression on loop-guard / CircuitBreaker tests** | Medium | Medium | AC-F.5 requires all existing tests green; run the full regression suite before sign-off |
| R5 | **Latency added before the tool loop** → slower chat responses | Medium | Medium | Bounded scoring timeout; reuse existing fast mechanisms; measure p95 before/after; SM+QA agree the budget |
| R6 | **Query-rewrite duplication** — building a second rewrite instead of sharing SA4E-470's | Medium | Medium | Coordination rule: share the rewrite function if it exists (ticket dependencies); no-workaround rule |
| R7 | **Documentation drift recurs** — Langgraph-Module-Reference updated but drifts again later | Low | Medium | AC-F.7 + the epic's "tool description must match code 100 %" rule (AC2.7 pattern) |
| R8 | **Secrets in decision logs** (query / segment content logged) | High | Low | AC-F.6 forbids sensitive content; SA4E-463 masking applies; security review before the Phase 5/6 gate |

### 6.2 Assumptions

- The source-labelled context contract from SA4E-461 (AC2.5: every segment carries a source label) is delivered as frozen; the grader scores against it.
- The query-rewrite function from SA4E-470 (CRAG) exists and is shareable; if not, the gate uses a minimal bounded rewrite and logs it.
- The existing faithfulness / token-coverage mechanism (`faithfulness.ts`) is a sound basis for per-segment relevance scoring (verified present on 2026-12-22).
- Wave 5 runs after Waves 2–4; the SM controls the wave gate.
- The embedding / retrieval contract (ONNX MiniLM 384-dim, RRF fusion) is unchanged by this ticket.

### 6.3 Related tickets

| Ticket | Summary | Status | Relationship |
|--------|---------|--------|--------------|
| SA4E-459 | KB RAG Pipeline (Epic) | In Progress | Parent epic — STORY 10 |
| SA4E-461 | Hybrid Retrieval (source labels) | To Do (Wave 2) | Blocking dependency |
| SA4E-462 | Generation Service (context policy) | To Do (Wave 4) | Blocking dependency |
| SA4E-470 | CRAG (query rewrite) | To Do (Wave 3) | Coordination — share rewrite |
| SA4E-463 | Anti-Hack Hardening | To Do (Wave 1') | Compliance — log masking |
| SA4E-473 | Multimodal KB Ingest | To Do (Wave 5) | Parallel sibling |
| SA4E-474 | Self-Learning Loop | To Do (Wave 5) | Parallel sibling |

### 6.4 References

| Document | Location |
|----------|----------|
| Epic BRD | `documents/SA4E-459/BRD.md` (STORY 10, §2.2 #10, §8.1 AC-F row) |
| Implementation plan §3.5.8 | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` |
| F7 TDD (node design) | `documents/F7-langgraph-pipeline/TDD.md:106-107` |
| Langgraph Module Reference | `documents/SA4E-125/Langgraph-Module-Reference.md:225` |
| Answer-level verification | `extension/src/pi-agent/verification-loop.ts`, `hallucination-grader.ts`, `faithfulness.ts` |
| Workstream status | `documents/KB-RAG-PIPELINE/STATUS.json` |

### Glossary

| Term | Definition |
|------|------------|
| Self-RAG | A RAG variant where the model reflects on whether to retrieve and whether retrieved content is useful (Asai et al., 2023) |
| Retrieval grader node | The node that scores retrieval necessity + per-segment relevance before context assembly |
| RETRIEVE / SKIP_RETRIEVE / RETRIEVE_THEN_RETRY | The three gate decisions |
| False-block | A gate decision that skips a retrieval the agent actually needed |
| Fail-open | On grader failure, fall back to the previous behaviour (retrieve) instead of blocking |
| CRAG | Corrective RAG — detects weak retrieval and corrects it (query rewrite / fallback); owned by SA4E-470 |
| Source label | The per-segment provenance label (file + page/heading + chunk id) from SA4E-461 |

## Addendum 2026-12-24 — trạng thái as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Verdict AC: **7 PASS, 1 PARTIAL (F.8 LLM thật)** (chi tiết: `documents/SA4E-459/AC-VERIFICATION-REPORT.md` §7.4).
- Cấu hình: kbRag.selfRagEnabled (mặc định TẮT), selfRagRetrieveThreshold 0.5, selfRagSegmentThreshold 0.6, selfRagMaxRetryRounds 2, selfRagRetryTokenBudget 2000, selfRagGraderTimeoutMs 2000. Extension đọc từ GET /api/admin/config (cache 30 s).
- Thay đổi: Wave B2 (684355d4), nối vào đường turn production (7ab9bf29).
- Việc production (không tự thực hiện): Chạy với LLM không-production để lấy bằng chứng (U-C1).
- Chuyển trạng thái Jira: không thực hiện trong đợt này; đề xuất ở `.agents/tasks/sa4e-459-complete/user-actions.md`.

