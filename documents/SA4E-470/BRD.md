# Business Requirements Document (BRD)
## SDLC-Agents-4-Enterprise — SA4E-470: Generalized CRAG for KB — Retrieval Evaluator + Query Rewrite + Extended Fallback (Not Pega-Only)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-470 |
| Title | [P1] CRAG tổng quát cho KB: Retrieval Evaluator + Query Rewrite + Fallback mở rộng (không chỉ Pega) |
| Parent Epic | SA4E-459 — KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening |
| Wave | **3** — runs in parallel with SA4E-469 (reranker) and SA4E-471 (doc-graph) |
| Priority | High (P1) |
| Jira Status at authoring | To Do |
| Author | BA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft — business requirements + AC set for SM review |
| Authoritative sources | Jira SA4E-470 (via SM brief); `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` §3.5.2 row 4, §3.5.6, §3.5.11, §4; Epic BRD `documents/SA4E-459/BRD.md` STORY 8 + §8.1; shipped code anchors (see Appendix B) |
| Release constraints | Version remains `1.56.0`; production `sa4e_db` vector/KB data remains zero-write until User approval; UAT (`sa4e_db_uat`) is the only writable environment |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | BA Agent – Business Analyst | Create the SA4E-470 BRD: business objectives, scope/constraints, AC-D.1–AC-D.9, risks |
| Peer Reviewer | SM / Release Owner – Scrum Master | Confirm wave-3 scope, entry gates, file-ownership boundaries and sign-off |
| Business reviewer | Product Owner | Confirm the retrieval-quality bar and the "no silent empty result" commitment |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | BA Agent | Initiate document from the SM brief, `IMPLEMENTATION_PLAN.md` §3.5.6, Epic BRD STORY 8, and shipped-code verification of the current fallback behaviour |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |

---

## 1. Executive Summary

**What this ticket is.** SA4E-470 delivers **Corrective RAG (CRAG)** for the knowledge base — the 4th of the 7 RAG types assessed in `IMPLEMENTATION_PLAN.md` §3.5.2, currently rated *"🟡 fallback hẹp"* (narrow fallback). It generalizes the corrective-retrieval capability that today exists only as a Pega-only, zero-hit-only graph fallback, into a full evaluate → rewrite → fall-back loop that applies to the **whole KB**, not only Pega rule queries.

**Problem statement (verified against shipped code, 2026-12-22 — Appendix B):**

1. **Silent empty results.** `backend/src/modules/memory/dispatchers/search.ts:149` returns the bare string `No knowledge found for "<query>"` when the legacy search path has zero hits — no reason, no indication of which sources were tried, no distinction between "nothing matches" and "we did not look anywhere else".
2. **Pega-only fallback.** `search.ts:55` triggers the graph fallback only when **all three** conditions hold: `results.length === 0` (zero hits), `!narrowed` (no filters), and `isPegaQuery(query)` matches the six Pega regex patterns in `graph-fallback.ts:18-25`. A non-Pega query with zero hits — or with weak, non-zero hits — receives **no corrective action at all**.
3. **No relevance evaluation.** Nothing scores the retrieved context. Weak results (low relevance, non-zero) are returned as if they were good results; only literal zero-hit is treated as failure.
4. **No query rewrite.** There is no mechanism to generate query variants when retrieval is weak; the original query is retried nowhere.
5. **No secondary fallback chain.** The only fallback is `kb_graph_query` label search + 1-hop expansion (`graph-fallback.ts:85-128`); `code_search` / `search_symbols` are never consulted as retrieval fallbacks.

**Root cause (per `IMPLEMENTATION_PLAN.md` §3.5.6):** *"fallback chỉ chạy khi FTS 0 hit và chỉ cho pattern Pega; 'No knowledge found' im lặng."*

**What SA4E-470 changes.** A retrieval **evaluator** scores the relevance of the retrieved context (LLM grader or a configurable heuristic) and logs the score on every search; a weak score triggers a bounded **query rewrite** (round limit + token budget, each round logged); the **fallback activates on a relevance threshold**, not only on zero hits; and the **fallback chain** KB semantic → `code_search`/`search_symbols` → `kb_graph_query` runs in a fixed, logged order. Every not-found outcome returns a **concrete reason plus the sources tried** — the silent `No knowledge found` behaviour is removed. The composite score (`evolution/CompositeScorer.ts`) stays the tie-breaker.

**Delivery context.** Wave 3 of epic SA4E-459, running in parallel with SA4E-469 (reranker) and SA4E-471 (doc-graph). Mandatory dependency: **SA4E-461** (hybrid RRF retrieval + source-labelled context) — its `HybridSearchService` is shipped (`backend/src/modules/memory/engine/hybrid/HybridSearchService.ts`) but dark by default behind the H6 flag (`isHybridSearchEnabled()`, `dispatchers/search.ts:46`), with Lot 2 / C4 / C8 still open (see `documents/SA4E-461/STATUS.json`). Coordination: the "not enough data" **policy** is shared with SA4E-462 (Wave 4 generation); SA4E-470 defines the **retrieval-side contract** that SA4E-462 consumes.

**Success in one line.** A Vietnamese paraphrase question that is **not** Pega-shaped but **is** in the KB returns the right result (measured before/after, AC-D.2); an out-of-scope question returns a concrete reason plus the sources tried (AC-D.3); no search ever ends in a silent empty result.

---

## 2. Business Objectives

| # | Objective | Quantified target | Source |
|---|-----------|-------------------|--------|
| O1 | **No silent empty result** | 100 % of zero-hit and below-threshold outcomes return a concrete reason + the list of sources tried; 0 occurrences of bare `No knowledge found` on the corrective path | Jira scope item 6; AC-D.3, AC-D.6 |
| O2 | **Corrective retrieval generalized beyond Pega** | A non-Pega paraphrase question that exists in the KB returns the right result, measured before/after on the evaluation set | Jira title + AC-D.2 |
| O3 | **Bounded corrective loop** | Rewrite rounds ≤ configured maximum (default decided in FSD/TDD with SM); every round within the token budget; every round logged | Jira scope item 2; AC-D.5 |
| O4 | **Observable retrieval quality** | 100 % of corrective-path searches log the evaluator score + threshold verdict; fallback invocations log the source actually used | Jira scope items 1 + 4; AC-D.1, AC-D.4 |
| O5 | **Deterministic fallback order** | Fallback chain KB semantic → `code_search`/`search_symbols` → `kb_graph_query` executed in fixed order; order and outcome observable | Jira scope item 4; AC-D.4 |
| O6 | **No regression on existing guarantees** | Composite score remains the tie-breaker; code path untouched; fail-closed project/scope isolation preserved on every CRAG leg (inherited from Wave 2 SEC-461 fixes) | AC-D.7; `IMPLEMENTATION_PLAN.md` §3.5.12; Wave 2 TDD v2.3 |

**Success metrics (measured during the wave):**

| # | Metric | Definition | Target |
|---|--------|------------|--------|
| M-470.1 | Evaluation coverage | % of corrective-path searches with a logged evaluator score + verdict | 100 % |
| M-470.2 | Before/after correctness | Correct-result rate on the non-Pega paraphrase evaluation set (≥ 30 Vietnamese questions, ground truth in repo — same discipline as SA4E-469 AC-C.1) | Improvement measured and reported; the AC-D.2 cases return the right result after |
| M-470.3 | Silent-empty rate | Responses that are an empty result without reason + sources tried | 0 |
| M-470.4 | Loop boundedness | Max rewrite rounds observed in the evaluation run ≤ configured max; 0 rounds exceeding the token budget | 0 violations |
| M-470.5 | Latency overhead | p95 added latency of evaluator + rewrite + fallback on the corrective path | ≤ threshold agreed by SM + QA (same discipline as SA4E-469 AC-C.4) |
| M-470.6 | Fallback observability | % of fallback invocations with the source-used log | 100 % |
| M-470.7 | Isolation / code-path regression | Wave-2 isolation tests + code-path suites stay green; no cross-tenant result on any CRAG leg | 0 failed / 0 skipped |

---

## 3. Scope & Constraints

### 3.1 In scope

1. **Retrieval evaluator** — score the relevance of the retrieved context (LLM grader **or** a configurable heuristic with a configurable threshold); log the score on every search. (*"Retrieval evaluator chấm relevance của context (LLM grader hoặc heuristic có ngưỡng cấu hình được), log điểm mỗi lần search."* — `IMPLEMENTATION_PLAN.md` §3.5.6)
2. **Query rewrite** — generate query variants when the evaluator rates the context weak; bounded round count + token budget; each round logged.
3. **Threshold-triggered fallback** — the fallback activates on a **relevance threshold**, not only on zero hits; weak (non-zero) results are also evaluated.
4. **Secondary fallback chain** — fixed order: KB semantic → `code_search`/`search_symbols` → `kb_graph_query`; the source actually used is logged.
5. **Poor-context policy** — retry with the rewritten query → widen sources → return "không đủ dữ liệu" (not enough data) with the reason; the policy is shared with SA4E-462 (SA4E-470 owns the retrieval-side contract).
6. **Remove silence** — keep the composite score as tie-breaker; every not-found case returns reason + sources tried; the Pega-only condition in `dispatchers/graph-fallback.ts` is removed (fallback generalizes to the whole KB).

**Planned code locations (from `IMPLEMENTATION_PLAN.md` §3.5.6):**

| Action | File | Note |
|--------|------|------|
| Create | `backend/src/modules/memory/search/retrieval-evaluator.ts` | Evaluator service + threshold config |
| Create | `backend/src/modules/memory/search/query-rewriter.ts` | Bounded rewrite loop |
| Create | `backend/src/modules/memory/search/fallback-chain.ts` | Ordered fallback chain |
| Create | `backend/src/modules/memory/search/__tests__/crag-fallback.test.ts` | Per-branch unit tests |
| Modify | `backend/src/modules/memory/dispatchers/search.ts` | Wire evaluate → rewrite → fallback; replace silent empty output |
| Modify | `backend/src/modules/memory/dispatchers/graph-fallback.ts` | Remove the Pega-only gate (scope item 6) — **ownership overlap with SA4E-471, see K8** |
| Modify | `backend/src/modules/memory/engine/hybrid/**` (see K10) | Hook the corrective loop after RRF fusion — the plan lists `modules/memory/search/hybrid-search.ts`, a file that **does not exist**; Wave 2 shipped the engine at `engine/hybrid/` (see Appendix B, note N-1) |
| Modify (only if needed for tie-break) | `backend/src/modules/memory/evolution/CompositeScorer.ts` | Tie-breaker role is preserved, not reimplemented |

### 3.2 Out of scope

- **Agentic RAG changes** — the 19 MCP tools, loop-guard, AntiLoopGuards, CircuitBreaker and token budget stay unchanged (Epic BRD §1.2).
- **Generation-side answer policy** — how the generator phrases "not enough data" in the final answer belongs to **SA4E-462** (Wave 4); SA4E-470 only supplies the retrieval-side verdict (score, reason, sources tried, rewritten variants).
- **Self-RAG gate** ("do I need to retrieve at all?") — **SA4E-472** (Wave 5); it will consume the SA4E-470 rewrite mechanism but is a separate node.
- **Reranker** — **SA4E-469** owns the cross-encoder; SA4E-470 must not create or modify reranker files.
- **Doc-graph backfill / edge lifecycle / multi-hop depth** — **SA4E-471** owns those; SA4E-470 only reuses `kb_graph_query` as the last fallback leg.
- **New embedding model, vector schema or chunking changes** — frozen by Waves 0'/1/2.
- **Any write to production `sa4e_db` vector/KB data** — ZERO-WRITE until the User approves the final deploy (Epic BRD §1.2, §8.3).
- **Release engineering** — no version bump, no tag, no merge, no push, no VSIX publish; the release stays `1.56.0`.
- **Documents owned by other roles** (FSD, TDD, STP, STC, TEST-REPORT, DPG, RLN, SECURITY-\*) — this BRD states the business requirements they must satisfy.

### 3.3 Entry conditions / dependencies

| # | Condition | Status at authoring (2026-12-22) | Consequence if unmet |
|---|-----------|----------------------------------|----------------------|
| E1 | **SA4E-461 hybrid retrieval** (RRF fusion + source-labelled context + IC-45 composite + IC-52 structured refusal) | Shipped in `engine/hybrid/HybridSearchService.ts` but **dark by default** behind the H6 flag; Lot 2 in progress; C4 (vector predicate) OPEN; C8 (auth posture) OPEN (`documents/SA4E-461/STATUS.json`) | AC-D.2 / AC-D.9 measurement must state explicitly which path was measured (legacy vs hybrid). SM confirms the measurement environment before the evidence run |
| E2 | **Wave 1 security baseline** — B-19 (mask PII/credentials before embed + logs), B-22 (actor-attributed audit), C2 (controlled migrations) | Shipped / in close-out (Wave 1 dossier) | CRAG logs, rewrite variants and fallback records inherit these rules; no new exception |
| E3 | **Code-index freshness** before design/implementation (guardrail #2) | Routine | Stale index misleads SA/TA/QA |
| E4 | **SM confirmation of file-ownership split** for Wave 3 parallel work (K8) | Pending SM | Overlap on `dispatchers/graph-fallback.ts` with SA4E-471 |

### 3.4 Constraints (binding)

| ID | Constraint |
|----|------------|
| K1 | Version stays `1.56.0`; no bump, tag, merge, push or VSIX publish |
| K2 | Production `sa4e_db` is ZERO-WRITE for vector/KB data; only `sa4e_db_uat` is written; forbidden commands: `docker compose down -v`, `docker compose down --volumes`, `docker volume rm`, `docker volume prune`, `docker system prune`, `docker rm -f sa4e-postgres`; `npm run db:backup` before any DB-touching operation |
| K3 | **Fail-closed isolation** on every CRAG leg — project/scope predicate bound, no global scan, no cross-tenant result (inherits Wave 2 SEC-461-01/02/03/08/09…13 fixes and FIX-461-03 project-scoped graph fallback) |
| K4 | **Bounded loops** — rewrite rounds ≤ configured max; total rewrite cost within the token budget; the LLM grader is **optional** (heuristic default) so a search can never trigger an unbounded LLM burst — the Wave 0' R7 lesson (`pending_tasks` = 111,171; knob-ON without rate limit is a High risk) |
| K5 | **H6 non-exposure discipline** — the corrective path rides behind the same hybrid flag gate (dark by default); no new unauthenticated route; no exposure of the vector read path beyond the Wave-2 posture |
| K6 | **B-19** — no PII/secret in rewrite variants, evaluator logs, fallback logs or caches; masking before logging/embedding |
| K7 | **B-22** — CRAG decision events (score verdict, rewrite round, fallback source) are auditable with actor attribution on the governed SEARCH audit |
| K8 | **Wave-3 file ownership** — SA4E-470 owns `retrieval-evaluator.ts`, `query-rewriter.ts`, `fallback-chain.ts`; `dispatchers/graph-fallback.ts` and `dispatchers/search.ts` overlap with SA4E-471 / SA4E-469 ⇒ one owner per file per lot, coordination via RUN-LOG, explicit-pathspec commits only (never `git add -A`) |
| K9 | **D44 dossier discipline** — the wave evidence set must include the traceability matrix AC → doc → test → evidence (Appendix A); every AC gets a reserved test ID and a reserved evidence path |
| K10 | **Re-anchor stale plan paths** — `IMPLEMENTATION_PLAN.md` §3.5.6 lists `modules/memory/search/hybrid-search.ts` (does not exist); the actual integration point is `engine/hybrid/` (Wave 2). SA must re-anchor in the TDD; this BRD does not prescribe the final file layout |
| K11 | **Output contract change is governed** — removing the bare `No knowledge found` string changes the `mem_search` output contract; the new structured shape (consistent with the Wave-2 JSON envelope `formatHybridOutput`) must be decided in FSD/TDD with SM approval, and tool-description sync is mandatory (Epic BRD AC2.7 discipline: "mọi mô tả tool phải khớp 100 % hành vi") |

---

## 4. Acceptance Criteria (AC)

Nine acceptance criteria, AC-D.1–AC-D.9. The Vietnamese text is verbatim from `IMPLEMENTATION_PLAN.md` §3.5.6 (line 449); the epic BRD (STORY 8) adds the fallback-chain order and the no-silent-error rule. Each AC carries a reserved test ID and a reserved evidence path (K9).

| AC | Verbatim (source: IMPLEMENTATION_PLAN.md §3.5.6) | English rendering | Reserved test ID | Reserved evidence path |
|----|--------------------------------------------------|-------------------|------------------|------------------------|
| AC-D.1 | evaluator có ngưỡng + log điểm | The retrieval evaluator has a configurable threshold and logs the score on every (corrective-path) search | T-ACD.1 | `documents/SA4E-470/evidence/` |
| AC-D.2 | câu hỏi paraphrase ngoài Pega nhưng có trong KB → trả đúng kết quả (đo trước/sau) | A paraphrase question that is not Pega-shaped but exists in the KB returns the right result — measured before/after on the evaluation set | T-ACD.2 | `documents/SA4E-470/evidence/` |
| AC-D.3 | ngoài phạm vi → lý do cụ thể + nguồn đã thử | An out-of-scope question returns a concrete reason plus the sources tried | T-ACD.3 | `documents/SA4E-470/evidence/` |
| AC-D.4 | fallback chain đúng thứ tự + log nguồn | The fallback chain runs in the fixed order KB semantic → `code_search`/`search_symbols` → `kb_graph_query` and logs the source used | T-ACD.4 | `documents/SA4E-470/evidence/` |
| AC-D.5 | rewrite giới hạn vòng + budget | Query rewrite is bounded by a round limit and a token budget; every round is logged | T-ACD.5 | `documents/SA4E-470/evidence/` |
| AC-D.6 | dưới ngưỡng → gắn nhãn "không đủ dữ liệu", không suy đoán | Below the threshold the result is labelled "không đủ dữ liệu" (not enough data) — the system never guesses | T-ACD.6 | `documents/SA4E-470/evidence/` |
| AC-D.7 | composite score còn là tie-breaker | The composite score (`CompositeScorer`) remains the tie-breaker | T-ACD.7 | `documents/SA4E-470/evidence/` |
| AC-D.8 | unit+integration test từng nhánh | Unit + integration tests cover every branch of the corrective path | T-ACD.8 | `documents/SA4E-470/evidence/` |
| AC-D.9 | số đo tự động | The measurements (M-470.1…M-470.7) are produced automatically by the harness | T-ACD.9 | `documents/SA4E-470/evidence/` |

**Epic-level restatement (traceability to `documents/SA4E-459/BRD.md` STORY 8):** the 9 AC are the epic contract for Wave 3 story 8; the epic traceability matrix (§8.1) reserves `evidence/phase-1-crag/` at the workstream level — the story-level evidence directory above is the primary location, and the workstream copy is produced by the SM at wave consolidation if required.

**Verification notes for QA (from the epic BRD + plan):**

- AC-D.2 requires a **before/after measurement** on a paraphrase evaluation set (≥ 30 Vietnamese questions with ground truth stored in the repository — the same discipline as SA4E-469 AC-C.1); the "before" baseline is captured on the current shipped behaviour (Pega-only fallback, verified in Appendix B).
- AC-D.3/D.6 require that **no** response is a bare empty-result string: every not-found carries reason + sources tried (scope item 6).
- AC-D.5 requires proof that the loop terminates: round counter and token consumption are observable and capped.
- AC-D.8 requires per-branch coverage: evaluator pass / evaluator fail / rewrite success / rewrite exhausted / each fallback leg hit / each fallback leg miss / fallback chain exhausted.
- AC-D.9 requires the metrics of §2 to be emitted by an automated harness, not manually.

---

## 5. Stakeholders

| Role | Name / Team | Responsibility | Source |
|------|-------------|----------------|--------|
| Product owner / epic reporter | Duc Nguyen Minh | Owns epic scope, wave order, deploy approval | Jira reporter (all SA4E-459 tickets, Epic BRD §4) |
| Scrum Master / release owner | SM (KB-RAG-PIPELINE workstream) | Coordinates Wave 3 (469 + 470 + 471 in parallel), gates the PLAN → APPLY pairs, owns the file-ownership split (K8), updates STATUS.json / RUN-LOG.md | `documents/KB-RAG-PIPELINE/STATUS.json` coordinator |
| Business Analyst | BA Agent | This BRD, AC traceability, sign-off matrix | This document |
| Technical Architect | TA agent | FSD enrichment, data/log model, integration specs | Role matrix |
| Solution Architect | SA agent | TDD, re-anchoring of stale plan paths (K10), output-contract design (K11) | Role matrix |
| Developer | DEV agent | Implementation of the corrective loop on UAT | Role matrix |
| QA | QA agent | Independent gate re-execution, TEST-REPORT, AC-D.x sign-off, evaluation harness (AC-D.2/D.9) | `documents/SA4E-467/TEST-REPORT.md` precedent |
| Security | Security agent | Review of the CRAG path: isolation (K3), masking (K6), audit (K7), no new exposure (K5) | Wave 0'/2 SECURITY-REVIEW precedent |
| DevOps | DevOps agent | DPG/RLN deltas for the new config surface (thresholds, budgets, flags) | Wave 0' DPG/RLN precedent |

---

## 6. Risks & Mitigations

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| R-470.1 | **Wave 2 hybrid path is still gated** — H6 flag dark by default, Lot 2 in progress, C4 (vector predicate) and C8 (auth posture) OPEN ⇒ the AC-D.2/D.9 measurement environment is not yet stable | High | Medium | Entry condition E1: SM confirms the measurement path (legacy vs hybrid) and environment **before** the evidence run; the TEST-REPORT states explicitly which path was measured; no silent switch of the default flag |
| R-470.2 | **File overlap in Wave 3** — `dispatchers/graph-fallback.ts` must be modified by SA4E-470 (remove Pega gate) while SA4E-471 also touches it (configurable multi-hop depth); `dispatchers/search.ts` is shared | High | Medium | Constraint K8: SM assigns one owner per file per lot; overlap coordinated via RUN-LOG; explicit-pathspec commits only |
| R-470.3 | **LLM grader cost / latency / burst** — an LLM evaluator on every search, or unbounded rewrite rounds, could reproduce the Wave 0' R7 LLM-burst incident | High | Medium | Constraint K4: heuristic default with configurable threshold; LLM grader optional + budgeted; bounded rounds; the drain-runner precedent (never dispatch unbounded LLM work) applies |
| R-470.4 | **Rewrite leaks secrets or bypasses scope** — rewritten variants could carry PII/secrets into logs or lose the project/scope predicate | High | Low | Constraints K3 + K6: every rewritten variant re-binds the project predicate fail-closed; B-19 masking before logging/embedding; Security review of the rewrite log surface |
| R-470.5 | **Output-contract break** — removing the bare `No knowledge found` string changes the `mem_search` response shape consumed by agents | Medium | Medium | Constraint K11: structured envelope decided in FSD/TDD with SM approval; backward-compatibility decision explicit; tool description synced with behaviour (AC2.7 discipline) |
| R-470.6 | **Over-correction / mislabeling** — the widened fallback chain could return weakly relevant content labelled as if relevant, degrading trust | Medium | Medium | AC-D.6: below-threshold results are labelled "không đủ dữ liệu"; every fallback result carries its source label + score (Wave-2 `matchType`/`contributing` discipline); never guess |
| R-470.7 | **Stale plan paths mislead design** — §3.5.6 lists `modules/memory/search/hybrid-search.ts` which does not exist; Wave 2 shipped the engine at `engine/hybrid/` | Medium | High (already true) | Constraint K10: SA re-anchors the integration point in the TDD; this BRD documents the discrepancy (Appendix B, N-1) instead of propagating it |
| R-470.8 | **Zero-write discipline violation** — new CRAG log storage could land in prod via the boot path (the O-1 incident pattern: migration applied at application boot) | High | Low | Constraint K2 + Wave-1 C2 discipline: any schema change goes through the controlled CLI + ledger, never the boot path; UAT-only writes; `npm run db:backup` before DB operations |

**Assumptions:**

- The User grants the final deploy approval before any prod vector/KB write; until then the wave only runs on `sa4e_db_uat`.
- SA4E-461's hybrid contract (RRF output, source labels, degrade handling, structured refusal) is the input the evaluator consumes; if Wave 2 Lot 2 changes that contract, SM re-gates this BRD.
- The evaluation set (≥ 30 Vietnamese paraphrase questions with ground truth) is authored during the wave and stored in the repository (shared discipline with SA4E-469).
- The token budget, context budget and rate limit remain configuration values owned by the platform team.
- Jira ticket details were taken from the SM brief + repository sources because the Jira MCP connector was not available to this session; SM should reconcile against the live Jira description before sign-off (see RUN-LOG).

---

## Appendix A — AC Traceability Matrix (D44)

One row per AC; the matrix is completed as the wave documents land (BRD → FSD → TDD → STP/STC → TEST-REPORT → evidence).

| AC | Requirement (BRD §4) | FSD section (TBD) | TDD section (TBD) | Test ID (reserved) | Evidence path (reserved) | Status |
|----|----------------------|-------------------|-------------------|--------------------|--------------------------|--------|
| AC-D.1 | Evaluator threshold + score log | — | — | T-ACD.1 | `documents/SA4E-470/evidence/` | NOT STARTED |
| AC-D.2 | Non-Pega paraphrase correct result (before/after) | — | — | T-ACD.2 | `documents/SA4E-470/evidence/` | NOT STARTED |
| AC-D.3 | Out-of-scope → reason + sources tried | — | — | T-ACD.3 | `documents/SA4E-470/evidence/` | NOT STARTED |
| AC-D.4 | Fallback chain order + source log | — | — | T-ACD.4 | `documents/SA4E-470/evidence/` | NOT STARTED |
| AC-D.5 | Rewrite bounded (rounds + budget) | — | — | T-ACD.5 | `documents/SA4E-470/evidence/` | NOT STARTED |
| AC-D.6 | Below threshold → "không đủ dữ liệu", no guessing | — | — | T-ACD.6 | `documents/SA4E-470/evidence/` | NOT STARTED |
| AC-D.7 | Composite score stays tie-breaker | — | — | T-ACD.7 | `documents/SA4E-470/evidence/` | NOT STARTED |
| AC-D.8 | Unit + integration test per branch | — | — | T-ACD.8 | `documents/SA4E-470/evidence/` | NOT STARTED |
| AC-D.9 | Automatic measurements | — | — | T-ACD.9 | `documents/SA4E-470/evidence/` | NOT STARTED |

> **Totals:** 9 acceptance criteria — 0 signed, 9 not yet started. Workstream-level copy: `documents/KB-RAG-PIPELINE/evidence/phase-1-crag/` (Epic BRD §8.1).

---

## Appendix B — Current-State Code Evidence (verified 2026-12-22)

The "before" behaviour that SA4E-470 must change, with shipped-code anchors:

| # | Anchor | Verified behaviour | Relevance to SA4E-470 |
|---|--------|--------------------|-----------------------|
| B-1 | `backend/src/modules/memory/dispatchers/search.ts:55` | `if (results.length === 0 && !narrowed && isPegaQuery(query)) return handleGraphFallback(...)` | The fallback gate: zero-hit **AND** no filters **AND** Pega pattern — all three required |
| B-2 | `backend/src/modules/memory/dispatchers/search.ts:149` | `if (results.length === 0) blocks.push(`No knowledge found for "${query}"`)` | The silent empty result — no reason, no sources tried (target of scope item 6) |
| B-3 | `backend/src/modules/memory/dispatchers/graph-fallback.ts:18-25` | `PEGA_PATTERNS` = 6 regexes (`Rule-Obj-`, `Work-`, `Data-`, PascalCase, `pega`, `.py[A-Z]`) | The Pega-only gate to be removed (scope item 6) |
| B-4 | `backend/src/modules/memory/dispatchers/graph-fallback.ts:85-128` | `executeGraphFallback`: label search + 1-hop expansion, project-scoped (Wave-2 FIX-461-03), non-fatal on error | The only existing fallback leg; SA4E-470 generalizes the trigger and adds the chain |
| B-5 | `backend/src/modules/memory/dispatchers/search.ts:43-46` | Hybrid path behind `isHybridSearchEnabled()` (H6 flag, dark by default — DPG §5.3) | Entry condition E1 / constraint K5 |
| B-6 | `backend/src/modules/memory/engine/hybrid/HybridSearchService.ts:41-73` | Wave-2 orchestrator: PROJECT_CONTEXT_REQUIRED gate (IC-52) → guarded query embed (IC-41) → 3 legs fail-closed → RRF fusion + composite (IC-45) → filter-before-paging (IC-47) → context packaging (IC-48) | The retrieval output the evaluator consumes; integration point for the corrective loop (K10) |
| B-7 | `backend/src/modules/memory/engine/hybrid/hybrid-config.ts:17` | `isHybridSearchEnabled(env)` flag resolver | The H6 gate the CRAG path must ride behind (K5) |
| B-8 | `backend/src/modules/memory/evolution/CompositeScorer.ts:25-50` | Composite score = 5 strategies (temporal, confidence, superseded, outcome, predictive) over FTS rank | The tie-breaker to preserve (AC-D.7) |
| B-9 | `documents/SA4E-461/STATUS.json` | Wave 2: BRD v2.0 / FSD v2.1 / TDD v2.3 APPROVED; TEST-REPORT Round A PASS; C4 OPEN, C8 OPEN, Lot 2 in progress; H6 non-exposure | Dependency status for entry condition E1 |

**Note N-1 (stale plan path):** `IMPLEMENTATION_PLAN.md` §3.5.6 lists `backend/src/modules/memory/search/hybrid-search.ts` as a modify target. That path **does not exist** — Wave 2 shipped the hybrid engine at `backend/src/modules/memory/engine/hybrid/` (B-6/B-7). Constraint K10 requires the SA to re-anchor the integration point in the TDD; this BRD does not propagate the stale path as a requirement.

---

## Appendix C — Related Tickets

| Ticket Key | Summary | Status at authoring | Relationship |
|------------|---------|---------------------|--------------|
| SA4E-470 | [P1] CRAG tổng quát cho KB: Retrieval Evaluator + Query Rewrite + Fallback mở rộng (không chỉ Pega) | To Do | **Main ticket** |
| SA4E-459 | KB RAG Pipeline (Epic) | In Progress | Parent epic — Wave 3 story 8 |
| SA4E-461 | Hybrid Retrieval for KB (RRF + context packaging + isolation) | Wave 2 — docs APPROVED, Lot 2 in progress | **Mandatory dependency** (E1): evaluator consumes the RRF output + source-labelled context |
| SA4E-469 | KB Reranker: cross-encoder MiniLM + offline eval harness | To Do | Wave 3 parallel — shares the evaluation-harness discipline (≥ 30 Vietnamese questions); file boundary K8 |
| SA4E-471 | KB Doc-Graph: backfill edges + lifecycle + multi-hop | To Do | Wave 3 parallel — overlap on `dispatchers/graph-fallback.ts` (K8); SA4E-470 reuses `kb_graph_query` as last fallback leg |
| SA4E-462 | Generation Service: prompt + enough-context loop + citations | To Do | Wave 4 — shares the "không đủ dữ liệu" policy; SA4E-470 supplies the retrieval-side contract |
| SA4E-460 / SA4E-463 | Wave 1 chunking + anti-hack hardening | Close-out pending | Security baseline inherited (B-19, B-22, C2 — E2) |
| SA4E-467 / SA4E-468 | Wave 0' vector store v2 + backlog drain | Done 2026-12-18 | Baseline: vector corpus + the R7 LLM-burst lesson (K4) |
| SA4E-472 | Self-RAG gate | To Do | Wave 5 consumer of the rewrite mechanism — out of scope here |

---

## Appendix D — Glossary

| Term | Definition |
|------|------------|
| CRAG | Corrective Retrieval-Augmented Generation — a retrieval-quality evaluation step decides whether to accept, rewrite/retry, or fall back to alternative sources before answering |
| Retrieval evaluator | The component that scores the relevance of the retrieved context against a configurable threshold and logs the verdict (AC-D.1) |
| Query rewrite | Generation of query variants when retrieval is weak, under a round limit + token budget (AC-D.5) |
| Fallback chain | Ordered secondary sources: KB semantic → `code_search`/`search_symbols` → `kb_graph_query` (AC-D.4) |
| RRF | Reciprocal Rank Fusion — the Wave-2 fusion stage combining the BM25 + vector + graph legs (IC-45) |
| H6 | Wave-1 non-exposure discipline: the hybrid/KB vector surface stays dark (flag-gated) until QA execution + C8 |
| D44 | User decision (2026-12-18): 1 wave = 1 SDLC dossier with an AC → doc → test → evidence traceability matrix |
| Composite score | `CompositeScorer` output (temporal/confidence/superseded/outcome/predictive strategies) — retained as tie-breaker (AC-D.7) |
| Pega patterns | The 6 regexes in `graph-fallback.ts:18-25` that gate today's fallback to Pega-shaped queries |
| ZERO-WRITE | Production `sa4e_db` vector/KB data is not written until the User approves the final deploy |

---

## Appendix E — Reference Documents

| Document | Location |
|----------|----------|
| Epic BRD (SA4E-459), STORY 8 + §8.1 traceability | `documents/SA4E-459/BRD.md` |
| Implementation plan §3.5.2 (7 RAG types), §3.5.6 (SA4E-470), §3.5.11 (dependency graph), §4 (wave order) | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` |
| Workstream status + wave map | `documents/KB-RAG-PIPELINE/STATUS.json` |
| Wave 2 dossier (dependency status) | `documents/SA4E-461/` (STATUS.json, BRD v2.0, FSD v2.1, TDD v2.3, TEST-REPORT) |
| Wave 1 BRD (security baseline C2/B-19/B-22) | `documents/SA4E-460/BRD.md` |
| Wave 0' security verdict (C1–C6) | `documents/SA4E-467/SECURITY-REVIEW.md` |
| D44 decision record | `documents/KB-RAG-PIPELINE/RUN-LOG.md` (2026-12-18 entries) |

---

## Diagrams

### Use Case — CRAG for the whole KB

![CRAG Use Case](diagrams/crag-use-case.png)
*[Edit in draw.io](diagrams/crag-use-case.drawio)*

### Business Flow — evaluate → rewrite → fallback

![CRAG Business Flow](diagrams/crag-business-flow.png)
*[Edit in draw.io](diagrams/crag-business-flow.drawio)*

---

*End of BRD — SA4E-470 v1.0 (Draft). Prepared by BA Agent for SM review. Jira attachment, DOCX export and ticket transition are SM responsibilities (Jira MCP connector not available to this session).*


## Addendum 2026-12-24 — trạng thái as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Verdict AC: **9/9 PASS** (chi tiết: `documents/SA4E-459/AC-VERIFICATION-REPORT.md` §7.4).
- Cấu hình: kbRag.cragEnabled (mặc định TẮT), cragThreshold 0.35, cragMaxRounds 2, cragTokenBudget 1200.
- Thay đổi: Wave B1 (3a666c5e); lỗi hybrid không bị che thành "không đủ dữ liệu" (c45834f4).
- Việc production (không tự thực hiện): Không có; bật cờ khi muốn.
- Chuyển trạng thái Jira: không thực hiện trong đợt này; đề xuất ở `.agents/tasks/sa4e-459-complete/user-actions.md`.

