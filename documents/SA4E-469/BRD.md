# Business Requirements Document (BRD)
## SDLC-Agents-4-Enterprise — SA4E-469: KB Reranker — Cross-Encoder MiniLM (RRF top-50 → top-10) + Offline Eval Harness

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-469` (Story, issue id `14357`) |
| Title | [P1] KB Reranker: Cross-Encoder MiniLM (RRF top-50 → top-10) + Offline Eval Harness |
| Parent Epic | `SA4E-459` — KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening (Epic, In Progress) |
| Wave | **3** — `SA4E-469` + `SA4E-470` + `SA4E-471` (run in parallel) |
| Priority | High (Jira P1) |
| Jira Status | To Do (as of 2026-12-22) |
| Labels / Component | `backend` · `cross-encoder` · `evaluation` · `kb` · `p1` · `rag` · `reranker` / component `backend` |
| Author | BA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | **Draft** — awaiting SM verification |
| D44 note | D44 (User, 2026-12-18): **1 document set = 1 WAVE**. The Wave 3 dossier is shared by `SA4E-469` + `SA4E-470` + `SA4E-471`. This BRD is the `SA4E-469` slice dispatched by the SM on 2026-12-22 and is filed under `documents/SA4E-469/`; the SM owns the decision on how the remaining Wave 3 artefacts (FSD, TDD, STP, STC, TEST-REPORT, DPG, RLN, SECURITY-REVIEW) are organised. |
| Authoritative sources | Verbatim Jira `SA4E-469` (fetched via MCP `jira_get_issue`, 2026-12-22); Epic BRD `documents/SA4E-459/BRD.md` (v1.0, commit `01ba0538`); `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` §3.5.5; Wave 2 status `documents/SA4E-461/STATUS.json`; codebase verified 2026-12-22 (§3.6) |
| Release constraints | Version stays `1.56.0` (no bump/tag/merge/push/VSIX); production `sa4e_db` is **ZERO-WRITE for vector/KB data** until the User approves the final deploy; all test/verify activity runs on `sa4e_db_uat` or the test stack |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | BA Agent – Business Analyst | This BRD, AC traceability, open-question register |
| Peer Reviewer | SM / Release Owner – Scrum Master | Wave scope, entry gate, D44 dossier decision, sign-off |
| Business reviewer | Product Owner | Jira reporter of the epic and of this story |
| Independent verifier | QA Agent | TEST-REPORT, AC sign-off, evidence admissibility (later phase) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | BA Agent | Initiate document from the verbatim Jira `SA4E-469` (fetched 2026-12-22), the Epic BRD, IMPLEMENTATION_PLAN §3.5.5, the Wave 2 status and the codebase state verified the same day |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| SM / Release Owner | ☐ I agree and confirm all criteria on this BRD as expected requirements |
| Product Owner | ☐ I agree and confirm all criteria on this BRD as expected requirements |
| QA Agent (independent verification, later phase) | ☐ TEST-REPORT + AC sign-off |

---

## 1. Executive Summary

**What.** `SA4E-469` adds the first **real semantic rerank layer** to the KB retrieval path of the SDLC-Agents-4-Enterprise knowledge base. After Wave 2 (`SA4E-461`) fused the three retrieval legs with RRF, top candidates are ordered only by rank fusion (`fusedScore`, RRF_K = 60) multiplied by a heuristic composite score (temporal × confidence × superseded × outcome). Neither component understands the *semantics* of the query–passage pair. This story inserts an ONNX **cross-encoder MiniLM** stage **after RRF, on the KB document path only**, which rescores the top-50 fused candidates against the query and returns the best **top-10**.

**Why.** A grep of `backend/src` finds **no reranker and no cross-encoder** anywhere in the repository (verified 2026-12-22). The Jira ticket's own problem statement quotes `fuseRankedList` (`retrieval-types.ts:124-142`) as merging ranks only — "không đánh giá ngữ nghĩa sâu" (no deep semantic evaluation) — and `CompositeScorer` as "a heuristic, not a reranker". For Vietnamese paraphrase questions — the primary usage pattern of the KB — the current ordering can bury the right passage below dozens of lexically similar but semantically irrelevant candidates. The reranker is the epic's designated answer to that gap (Epic BRD story 7, Wave 3).

**How (business contract, not implementation).** Six obligations, taken from the Jira scope:

1. An ONNX cross-encoder reranker that **reuses the existing ONNX loader pattern** — no new inference infrastructure.
2. Wired **after RRF, on the KB document path only** — the code path (`search_symbols`, `get_curated_context`) keeps its behaviour exactly, to avoid regression.
3. An **automated offline benchmark harness** with ≥ 30 Vietnamese paraphrase questions and ground-truth labels stored in the repo, measuring recall@10, NDCG@10 and MRR.
4. **Degrade-with-warning fallback** — model missing, load failure or timeout keeps the RRF order with a warning log; never a 500, never lost results.
5. A **latency budget + short-TTL query-hash cache** with before/after score logging for audit.
6. **No network dependency in tests** — the model is cached in the repo or a CI artefact.

**Value and measurability.** The business outcome is quantified by the acceptance criteria themselves: NDCG@10 up **≥ 10 % relative** over the RRF baseline (AC-C.2), recall@10 down **≤ 2 %** (AC-C.3), p95 rerank latency within an SM+QA-agreed, documented threshold (AC-C.4), zero code-path regression (AC-C.6), fully offline and auditable operation (AC-C.7, AC-C.8). If the NDCG target is not met, the team must record the reason and a proposal — **never lower an assertion to make a metric green** (AC-C.2; D41 no-workaround rule).

**Status and dependencies.** Jira status **To Do**, priority **High**, no assignee, reporter Duc Nguyen Minh. Hard dependency: `SA4E-461` (Wave 2 hybrid RRF path) — the hook target. As of 2026-12-22 Wave 2 is **READY_FOR_DEPLOY** (DEV complete, QA Round A PASS, documents approved) and the Wave 2 hybrid pipeline (`backend/src/modules/memory/engine/hybrid/`) exists in the codebase with the fusion stage the reranker will extend. Wave 3 opens only on the SM gate.

![Reranker Business Flow](diagrams/reranker-business-flow.png)
*[Edit in draw.io](diagrams/reranker-business-flow.drawio)*

---

## 2. Business Objectives

### 2.1 Objectives and quantified targets

| # | Objective | Quantified target | Source |
|---|-----------|-------------------|--------|
| O1 | Better top-10 ordering for KB consumers | NDCG@10 after rerank **higher** than the RRF baseline; target **≥ +10 % relative**; if not met: documented reason + proposal, no assertion lowering | Jira AC-C.2 |
| O2 | Recall protection | recall@10 degradation **≤ 2 %** vs the RRF baseline | Jira AC-C.3 |
| O3 | Latency safety | p95 rerank latency **≤ the SM+QA-agreed threshold**; the threshold is **documented before implementation** | Jira AC-C.4 |
| O4 | Availability under model failure | Model missing / load error / timeout ⇒ **RRF order preserved + warning log**; 0 HTTP 500; 0 lost results | Jira scope 4, AC-C.5 |
| O5 | Measurable ranking quality | Automated harness; **≥ 30 Vietnamese paraphrase questions** with ground truth **in the repo**; recall@10 + NDCG@10 + MRR computed automatically | Jira AC-C.1, scope 3 |
| O6 | Zero code-path regression | `search_symbols` / `get_curated_context` test suites **green**; the code path is untouched | Jira AC-C.6, scope 2 |
| O7 | Auditable, privacy-safe operation | Rerank logs carry **scores (before/after) + elapsed time**; **no sensitive content** in logs or cache | Jira AC-C.7, scope 5 |
| O8 | Offline operability | Unit + integration tests run **without network**; the model is pre-cached (repo / CI artefact) | Jira AC-C.8, scope 6 |
| O9 | No new infrastructure | The reranker **reuses the existing ONNX loader pattern**; no new DB schema, no new inference stack, no RRF replacement | Jira scope 1; out-of-scope 3 |

### 2.2 User story

| # | User story | Priority | Source |
|---|------------|----------|--------|
| US-W3-01 | As a KB consumer, I want the top results reranked by a cross-encoder so that the best passage is first. | High (Jira P1) — the epic wave map classifies it SHOULD HAVE within the epic | `SA4E-469`; Epic BRD story 7 |
| US-W3-02 | As a platform operator, I want the reranker to degrade to the RRF order with a warning when the model is missing, broken or slow, so that KB search never fails and never silently changes behaviour. | MUST HAVE for O4 | `SA4E-469` scope 4, AC-C.5 |
| US-W3-03 | As a QA / release reviewer, I want an automated offline benchmark with repo-stored ground truth so that the ranking gain is measured, reproducible and admissible as evidence. | MUST HAVE for O5 | `SA4E-469` AC-C.1, AC-C.8; DoD |

### 2.3 Success metrics (before/after protocol)

All metrics are computed by the harness (AC-C.1) on the **same fixture, same corpus snapshot and same engine**, before rerank (baseline = the Wave 2 RRF + composite ordering) and after rerank:

| # | Metric | Definition | Gate |
|---|--------|------------|------|
| M1 | NDCG@10 (relative gain) | normalized discounted cumulative gain at rank 10, reranked vs baseline | ≥ +10 % relative, else documented exception (AC-C.2) |
| M2 | recall@10 | share of the 10 expected (ground-truth) hits returned | ≥ baseline − 2 % (AC-C.3) |
| M3 | MRR | mean reciprocal rank of the first relevant hit | reported; no gate in the Jira ticket |
| M4 | p95 rerank latency | 95th percentile of the rerank stage per query | ≤ SM+QA threshold (AC-C.4) |
| M5 | Fallback behaviour | model failure injection ⇒ order equals the RRF baseline + warn log | 100 % (AC-C.5) |
| M6 | Code-path regression | existing `search_symbols` / `get_curated_context` suites | 0 failed (AC-C.6) |
| M7 | Log hygiene scan | rerank log lines scanned for query text / passage content / PII | 0 findings (AC-C.7) |
| M8 | Offline proof | test run with network disabled | 0 network calls (AC-C.8) |

---

## 3. Scope & Constraints

### 3.1 In scope

1. **Cross-encoder reranker (ONNX).** A multilingual MiniLM cross-encoder *if present in the local cache*, run through the **existing ONNX loader pattern** (`OnnxEmbeddingBackend` — transformers.js, cache-first, memoized init). The exact model id and the scoring seam are TDD decisions; the business contract is the measured outcome (O1–O3), not a specific model.
2. **Post-RRF hook, KB document path only.** The rerank stage sits after the Wave 2 RRF fusion (`RrfFusionStage.fuse()` → ranked candidates) inside `HybridSearchService`, rescoreing/reordering the **top-50** fused candidates into the returned **top-10**. The code path (`search_symbols`, `get_curated_context`, the code-graph retrieval under `engine/retrieval/`) keeps its current behaviour exactly.
3. **Offline evaluation harness.** An automated benchmark: ≥ 30 Vietnamese paraphrase questions with ground-truth labels, stored as a repo fixture; computes recall@10, NDCG@10 and MRR before/after rerank; the output is a measurement report saved under `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/`.
4. **Degrade-with-warning fallback.** Model missing, load error or timeout ⇒ keep the RRF order, emit a warning log, return results normally — no 500, no empty result, no silent behaviour change.
5. **Latency budget + short-TTL cache + score logging.** A bounded latency budget for the rerank stage; results cached by **query hash** with a short TTL; rerank scores (before/after) and elapsed time logged for audit — without sensitive content.
6. **Offline tests.** All unit + integration tests run with the model pre-cached (repo or CI artefact); no network access required.

### 3.2 Out of scope

| # | Excluded | Reason / owner |
|---|----------|----------------|
| X1 | Rerank on the code path (`search_symbols`, `get_curated_context`, code-graph retrieval) | Jira out-of-scope 1 — kept as-is to avoid regression (AC-C.6) |
| X2 | Query rewrite / CRAG (retrieval evaluator, rewrite rounds, extended fallback chain) | Jira out-of-scope 2 — dedicated story `SA4E-470` (Wave 3, parallel) |
| X3 | Replacing RRF with a weighted-sum fusion | Jira out-of-scope 3 — RRF stays the governed fusion (RRF_K = 60 is a governed constant, BR-W2-04) |
| X4 | Doc-graph backfill / multi-hop | Story `SA4E-471` (Wave 3, parallel) |
| X5 | New user-facing UI | No UI in the ticket; search-path + eval/CLI surface only |
| X6 | New DB schema / tables / migrations | The reranker adds no persisted state; the cache is in-process, keyed by query hash, short TTL. Any schema need would be a scope change requiring SM approval |
| X7 | Changing the embedding model contract (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`, 384-dim) | The index/query model contract is frozen by Waves 0'/1/2; a change would force a reindex (AC4.7) and is not this story's scope |
| X8 | Writes to production `sa4e_db` | Epic constraint K1 — ZERO-WRITE until the User approves the final deploy |
| X9 | Version bump / tag / merge / push / VSIX publish | Epic constraint K2 — the release stays `1.56.0` |

### 3.3 Constraints & governance

| # | Constraint | Source |
|---|-----------|--------|
| K1 | Version stays `1.56.0`; no tag, merge, push or VSIX publish | Epic BRD §8.3 K2; `documents/SA4E-459/RLN.md` |
| K2 | Prod `sa4e_db` ZERO-WRITE for vector/KB data; test/verify on `sa4e_db_uat` / test stack only | Epic BRD §8.3 K1; `documents/SA4E-461/STATUS.json` releaseConstraints |
| K3 | Offline-first: the cross-encoder model must be cacheable (repo / CI artefact / baked image cache); the test path never touches the network | Jira scope 6; AC-C.8 |
| K4 | D41 code standards: ≤ 200 lines/file, ≤ 20 SLOC/function, separate models; **no assertion lowering** to make a metric green | AGENTS.md; AC-C.2 |
| K5 | D44: the Wave 3 dossier is one set covering `SA4E-469` + `SA4E-470` + `SA4E-471`; this BRD is the SA4E-469 slice per the SM dispatch of 2026-12-22 | D44 (User, 2026-12-18); SM dispatch |
| K6 | Commits use explicit pathspec (`git commit -m "…" -- <paths>`); no `git add -A` | Workstream rule; `documents/SA4E-461/STATUS.json` gitRules |
| K7 | The reranker must not weaken any Wave 1' anti-hack control (isolation, masking, audit) — it reorders candidates that already passed those gates | Epic BRD O5; `SA4E-463` AC4.x |
| K8 | The Wave 2 hybrid contract is preserved: `HybridSearchError` codes, the fail-closed `PROJECT_CONTEXT_REQUIRED`, and the degrade flags (`degraded`, `degrade_reason`, `leg_errors`) keep their meaning; the rerank stage is additive | `HybridSearchService.ts`, `types.ts` (verified 2026-12-22) |

### 3.4 Business rules

| ID | Rule | Source |
|----|------|--------|
| BR-W3-01 | Rerank executes **after** RRF fusion and **only** on the KB document path; the code path is untouched. | Jira scope 2; AC-C.6 |
| BR-W3-02 | The reranker never changes scope/project filters, tenant isolation or the fail-closed posture — it only reorders candidates that already passed them. | Wave 2 contract; K7 |
| BR-W3-03 | Model missing / load failure / timeout ⇒ the RRF order is returned with a warning log (degrade-with-warning); never a 500, never lost results. | Jira scope 4; AC-C.5 |
| BR-W3-04 | The rerank window is bounded (target: top-50 in → top-10 out); the stage cost is bounded by the latency budget. | Jira title/scope 5; AC-C.4 |
| BR-W3-05 | Rerank results are cached by **query hash** with a short TTL; the cache key never embeds raw query text or document content. | Jira scope 5; AC-C.7 |
| BR-W3-06 | Rerank logs carry scores (before/after) and elapsed time; no query text, passage content or PII is logged. | Jira scope 5; AC-C.7 |
| BR-W3-07 | All tests run offline; the model is pre-cached; a network-dependent test is a failing test. | Jira scope 6; AC-C.8 |
| BR-W3-08 | The benchmark fixture (≥ 30 Vietnamese paraphrase questions + ground truth) lives in the repo, is versioned, and is reviewed before it is used as gate evidence. | Jira AC-C.1 |
| BR-W3-09 | If the NDCG@10 target is not met, the reason and a proposal are recorded; assertions are never lowered to make a metric green. | Jira AC-C.2; D41 |
| BR-W3-10 | The reranker reuses the existing ONNX loader pattern; no new inference infrastructure, no new persisted state. | Jira scope 1; X6 |

### 3.5 Dependencies & entry conditions

| Dependency | Type | Status (2026-12-22) | Impact on this story |
|------------|------|---------------------|----------------------|
| `SA4E-461` — KB hybrid retrieval (RRF path) | System — **hard dependency** | Wave 2 **READY_FOR_DEPLOY**: DEV complete, QA Round A PASS, documents approved; the hybrid pipeline exists at `backend/src/modules/memory/engine/hybrid/` | The rerank hook attaches to the Wave 2 fusion output; the exact seam is fixed in the TDD |
| Wave 0' (`SA4E-467` + `SA4E-468`) — vector store v2 + backlog | System | **DONE 2026-12-18** | Provides the governed vector corpus the legs (and therefore the rerank input) run on |
| Wave 1 / 1' (`SA4E-460` + `SA4E-463`) — chunking + anti-hack | System / Compliance | Wave 1 COMPLETE (close-out in progress at dispatch time) | Chunk identity + isolation/masking/audit gates the reranker must not weaken |
| ONNX MiniLM cross-encoder model availability | External model | **To verify** — the embedding model (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`) is cached; a cross-encoder variant must be located or added to the cache (K3) | Blocks AC-C.1/C.8 if absent; the fallback path (BR-W3-03) is testable regardless |
| SM Wave 3 gate | Governance | Wave 3 not yet opened | Implementation starts only after the SM opens Wave 3 |

### 3.6 Current-state evidence (verified 2026-12-22)

| Fact | Evidence |
|------|----------|
| No reranker / cross-encoder exists in `backend/src` | grep `rerank` / `cross-encoder` → 0 implementation hits (only the embedding model id appears) |
| RRF is rank fusion only | `backend/src/engine/retrieval/retrieval-types.ts:124-142` — `RRF_K = 60`, `fuseRankedList` merges ranks, no semantic scoring |
| The "rerank" today is a heuristic | `backend/src/modules/memory/evolution/CompositeScorer.ts` — temporal × confidence × superseded × outcome × predictive; no query–passage semantics |
| The KB hybrid path exists and is the hook target | `backend/src/modules/memory/engine/hybrid/HybridSearchService.ts:59-102` — legs → `DegradeHandler` → `RrfFusionStage.fuse()` → filters → paging → packaging |
| Fusion output is unsliced and composite-scored | `backend/src/modules/memory/engine/hybrid/RrfFusionStage.ts:56-65` — `fuse()` returns `ranked` (finalScore = fusedScore × compositeScore, BR-W2-05) |
| Candidate window constants | `backend/src/modules/memory/engine/hybrid/types.ts:116-120` — `HYBRID_OVERFETCH = 4`, `HYBRID_MAX_CANDIDATES = 200`, `HYBRID_DEFAULT_LIMIT = 10` |
| ONNX loader pattern to reuse | `backend/src/engine/parsers/embedding/OnnxEmbeddingBackend.ts:56-91` — transformers.js, cache-first (`env.cacheDir`, `allowLocalModels = false`), memoized init, q8 option |
| Embedding model contract (frozen) | `backend/src/modules/memory/vector/provenance.ts:23`; `backend/src/config/schema.ts:38` — `Xenova/paraphrase-multilingual-MiniLM-L12-v2`, 384-dim |
| Jira ticket state | `jira_get_issue("SA4E-469")` 2026-12-22 — To Do, High, id `14357`, epic `SA4E-459` (`14347`), reporter Duc Nguyen Minh, 0 comments, 0 attachments |

> **Note on planned file locations.** `IMPLEMENTATION_PLAN.md` §3.5.5 (written before Wave 2 landed) proposed `backend/src/modules/memory/search/reranker.ts`. Wave 2 actually shipped the hybrid path at `backend/src/modules/memory/engine/hybrid/`. The final file placement is a TDD decision (open question Q6, §6.3); the business contract (BR-W3-01…10) is location-independent.

---

## 4. Acceptance Criteria (AC)

### 4.1 Acceptance criteria — Jira `SA4E-469`, verbatim

> The eight criteria below are quoted **verbatim** from the Jira description (fetched via MCP `jira_get_issue`, 2026-12-22). The English column is the BA interpretation for cross-team readability; the Vietnamese text is authoritative.

| AC | Verbatim acceptance criterion (Jira, vi) | Interpretation (en) | Status |
|----|------------------------------------------|---------------------|--------|
| AC-C.1 | Benchmark harness chạy tự động, bộ câu hỏi tối thiểu 30 câu tiếng Việt paraphrase có nhãn đúng, fixture nằm trong repo. | The automated benchmark harness runs end-to-end; the question set holds ≥ 30 Vietnamese paraphrase questions with correct ground-truth labels; the fixture is versioned in the repo. | OPEN |
| AC-C.2 | NDCG@10 sau rerank _cao hơn_ trước rerank; mục tiêu tăng tối thiểu 10% tương đối; nếu không đạt phải ghi rõ lý do và đề xuất, không hạ assertion để làm xanh. | NDCG@10 after rerank is **higher** than before; target ≥ +10 % relative; if not met, the reason and a proposal must be recorded — assertions are never lowered to make the metric green. | OPEN |
| AC-C.3 | recall@10 không giảm quá 2% so với baseline RRF. | recall@10 does not drop more than 2 % against the RRF baseline. | OPEN |
| AC-C.4 | p95 latency của rerank không vượt ngưỡng do SM và QA thống nhất; ngưỡng phải được ghi rõ trong tài liệu. | p95 rerank latency stays within the threshold agreed by SM and QA; the threshold must be written down in the documentation. | OPEN — threshold pending (Q1) |
| AC-C.5 | Model lỗi / thiếu → fallback thứ tự RRF kèm log, không 500, không mất kết quả. | Model error / missing ⇒ fallback to the RRF order with a log; no HTTP 500; no lost results. | OPEN |
| AC-C.6 | Regression: test của code path (search_symbols, get_curated_context) vẫn xanh. | Regression: the code-path tests (`search_symbols`, `get_curated_context`) stay green. | OPEN |
| AC-C.7 | Log rerank lưu điểm và thời gian; không ghi nội dung nhạy cảm vào log. | Rerank logs store scores and time; no sensitive content is written to logs. | OPEN |
| AC-C.8 | Unit + integration test, chạy offline, không cần mạng. | Unit + integration tests run offline, without network. | OPEN |

### 4.2 D44 traceability matrix (AC → test → evidence → doc)

| AC | Reserved test ID | Evidence path (reserved) | Owning documents | Status |
|----|------------------|--------------------------|------------------|--------|
| AC-C.1 | `T-AC-C.1` (harness suite) | `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/` | BRD §4.1 → FSD → TDD → STC → TEST-REPORT | OPEN |
| AC-C.2 | `T-AC-C.2` (NDCG measurement) | `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/` (before/after report) | idem | OPEN |
| AC-C.3 | `T-AC-C.3` (recall measurement) | `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/` | idem | OPEN |
| AC-C.4 | `T-AC-C.4` (p95 latency) | `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/` (latency report + threshold record) | idem + threshold decision (Q1) | OPEN |
| AC-C.5 | `T-AC-C.5` (fallback injection) | `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/` | idem | OPEN |
| AC-C.6 | `T-AC-C.6` (code-path regression) | `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/` (regression run log) | idem | OPEN |
| AC-C.7 | `T-AC-C.7` (log hygiene scan) | `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/` | idem | OPEN |
| AC-C.8 | `T-AC-C.8` (offline run proof) | `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/` | idem | OPEN |

> The matrix is completed (reserved test IDs → real test names, evidence files) by QA in the STC/TEST-REPORT step; the reserved IDs above are the contract fixed by this BRD.

### 4.3 Definition of Done (Jira obligations)

1. AC-C.1 through AC-C.8 pass.
2. Before/after measurement reports saved to `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/`.
3. `npm run build` + `npm run test:unit` + `npm run lint:lines` green.
4. KB sync: `mem_ingest_file` + `mem_ingest`.

> On top of the ticket DoD, the D44 wave gate adds the full Wave 3 document set (BRD · FSD · TDD · STP · STC · TEST-REPORT · DPG · RLN · SECURITY-REVIEW · STATUS.json · RUN-LOG.md) before the wave can be marked Done — the organisation of the shared set is an SM decision (K5).

### 4.4 Measurement protocol

1. **Fixture**: ≥ 30 Vietnamese paraphrase questions, each with ground-truth entry/chunk labels, stored in the repo (location per the TDD), reviewed by BA/SM before gate use (BR-W3-08).
2. **Baseline**: the Wave 2 ordering (RRF fusion × composite score) without the rerank stage, on the pinned corpus snapshot.
3. **Run**: the harness executes every question against both orderings on the same engine (SQLite test stack or the UAT read path), offline, with the model pre-cached.
4. **Report**: recall@10, NDCG@10 and MRR (per question + aggregate) and p95 rerank latency, saved as JSON/MD evidence under `evidence/phase-1-reranker/`; the gate verdicts map 1:1 to AC-C.2 / AC-C.3 / AC-C.4.
5. **Failure handling**: a failed gate is recorded with reason + proposal (AC-C.2), never re-parameterised silently; the SM decides the next step.

---

## 5. Stakeholders

| Role | Name / Team | Responsibility | Source |
|------|-------------|----------------|--------|
| Product owner / reporter | Duc Nguyen Minh | Story + epic scope, deploy approval | Jira creator/reporter of `SA4E-469` and `SA4E-459` |
| Scrum Master / release owner | SM (KB-RAG-PIPELINE workstream) | Wave 3 gate, D44 dossier decision, p95 threshold (Q1), sign-off | `documents/KB-RAG-PIPELINE/STATUS.json` coordinator |
| Business Analyst | BA Agent | This BRD, AC traceability, open questions | This document |
| Technical Architect | TA Agent | FSD enrichment (interface contracts, harness design) | Role matrix |
| Solution Architect | SA Agent | TDD — hook seam, model choice, file placement, cache design | Role matrix |
| Developer | DEV Agent | Implementation on UAT/test stack, offline harness | Role matrix |
| QA | QA Agent | STP/STC, harness re-execution, TEST-REPORT, AC sign-off | `documents/SA4E-467/TEST-REPORT.md` precedent |
| Security | Security Agent | Log/cache hygiene (AC-C.7), isolation non-regression, SECURITY-REVIEW | Role matrix; `documents/SA4E-467/SECURITY-REVIEW.md` precedent |
| DevOps | DevOps Agent | Model cache artefact (repo / CI / baked image), DPG/RLN | Role matrix; K3 |

> The Jira ticket currently has **no assignee** (verified 2026-12-22); the SM assigns the story when opening Wave 3.

---

## 6. Risks & Mitigations

### 6.1 Risks

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| R-W3-01 | The cross-encoder model is not in the local ONNX cache and cannot be fetched offline ⇒ AC-C.1/C.8 fail | High | Medium | Locate a multilingual MiniLM cross-encoder compatible with the transformers.js pipeline early (pre-DEV check); cache it as a repo/CI artefact or baked image cache (K3); the fallback path (BR-W3-03) is implemented and tested regardless |
| R-W3-02 | NDCG@10 gain < 10 % relative ⇒ AC-C.2 fails | Medium | Medium | Measure on a reviewed fixture first; tune within the business contract (window size, q8 vs fp32, fusion interaction) before declaring; if still short, record reason + proposal per AC-C.2 — never lower the assertion (BR-W3-09) |
| R-W3-03 | p95 latency overrun — CPU cross-encoder scoring up to 50 (query, passage) pairs per query | Medium | Medium | Bounded window (top-50), q8 quantization, batch scoring, short-TTL query-hash cache; agree the numeric threshold with QA **before** implementation (AC-C.4, Q1); measure p95 in the harness, not in production |
| R-W3-04 | Regression on the code path (`search_symbols`, `get_curated_context`) | High | Low | The hook is KB-path-only (BR-W3-01); `fuseRankedList`/`RRF_K` are not modified; the existing code-path regression suites are part of the gate (AC-C.6) |
| R-W3-05 | Dependency slip — Wave 2 gates not fully closed (C4 vector predicate Lot 2, C8 posture) when Wave 3 opens | Medium | Medium | SM gates Wave 3 entry; the rerank seam is designed against the `HybridSearchService` stage interface (TDD); the stage is additive and can be disabled via the fallback path without breaking Wave 2 behaviour (K8) |
| R-W3-06 | Sensitive data leaks through rerank logs or the query-hash cache | Medium | Low | Log only scores + timestamps + query hash (BR-W3-06); the cache key is a hash, never raw text; the log-hygiene scan is an explicit test (AC-C.7); Security reviews in the wave SECURITY-REVIEW |
| R-W3-07 | False confidence from a weak benchmark (bad ground truth, non-reproducible runs) | Medium | Medium | Fixture reviewed by BA/SM before gate use (BR-W3-08); deterministic ordering (the Wave 2 tie-break convention, `FUSION_TIE_EPSILON`); the same fixture/corpus/engine for baseline and reranked runs; evidence committed |
| R-W3-08 | Ordering conflict with the existing composite score — Wave 2 already multiplies fusedScore × compositeScore (BR-W2-05); an uncoordinated rerank stage could double-count or contradict it | Medium | Medium | The TDD must state the exact composition (rerank replaces the order, or rescores within the fused window) and keep the Wave 2 behaviour as the fallback; recorded as open question Q4 |

### 6.2 Assumptions

- `SA4E-461` delivers the KB RRF path as the hook target (status READY_FOR_DEPLOY at dispatch time; the hybrid pipeline exists in the codebase).
- A multilingual MiniLM cross-encoder compatible with the existing transformers.js ONNX pipeline can be obtained and cached offline (to verify — R-W3-01).
- No new DB schema is required; the reranker adds no persisted state (X6). If implementation proves otherwise, it is a scope change for SM approval.
- The embedding model contract (384-dim MiniLM) is unchanged; the reranker consumes text pairs, not vectors.
- The release stays `1.56.0`; prod stays ZERO-WRITE for vector/KB data (K1/K2).
- The Wave 3 parallel stories (`SA4E-470` CRAG, `SA4E-471` doc-graph) do not modify the fusion stage this story hooks into; file-ownership conflicts are resolved by the SM's file-zone rule (IMPLEMENTATION_PLAN §4).

### 6.3 Open questions for the SM (before or at DEV dispatch)

| # | Question | Owner | Blocking? |
|---|----------|-------|-----------|
| Q1 | The numeric p95 latency threshold for AC-C.4 ("ngưỡng do SM và QA thống nhất") must be fixed and documented before DEV | SM + QA | **Yes** — blocks AC-C.4 sign-off |
| Q2 | Cross-encoder model choice (id, quantization, cache location) — SA proposes, SM approves; must satisfy K3 | SA → SM | **Yes** — blocks implementation start |
| Q3 | Rerank input window: the Jira contract says top-50 → top-10; Wave 2's anti-starvation loop can produce up to `HYBRID_MAX_CANDIDATES = 200` candidates — confirm the rerank stage takes exactly the top-50 of the fused ranking | SM + SA | No — TDD can decide, must be recorded |
| Q4 | Composition with the existing composite score (BR-W2-05): does the reranker replace the final order, or rescore inside the fused window? | SA → SM | No — TDD decision, but must not break the fallback (R-W3-08) |
| Q5 | Wave 3 D44 dossier organisation: one shared set for `469` + `470` + `471` (D44 default) vs per-story slices — this BRD is filed under `documents/SA4E-469/` per the SM dispatch of 2026-12-22 | SM | No — affects packaging only |
| Q6 | File placement: `IMPLEMENTATION_PLAN.md` §3.5.5 predates Wave 2 (`modules/memory/search/`); the actual hybrid path lives at `modules/memory/engine/hybrid/` — the TDD aligns the reranker location (e.g. a stage beside `RrfFusionStage`) | SA | No — TDD decision |

---

## Appendix A — Glossary & References

### A.1 Glossary

| Term | Definition |
|------|------------|
| Cross-encoder | A reranking model that scores a (query, passage) pair jointly — more accurate than bi-encoder similarity, more expensive; run here on the top-50 fused candidates |
| RRF | Reciprocal Rank Fusion — the governed merge of the BM25/vector/graph legs (`fuseRankedList`, RRF_K = 60) |
| Composite score | The Wave 2 heuristic multiplier (temporal × confidence × superseded × outcome) applied after RRF (`CompositeScorer`, BR-W2-05) |
| NDCG@10 | Normalized Discounted Cumulative Gain at rank 10 — ranking-quality metric against graded ground truth |
| recall@10 | Share of the 10 expected (ground-truth) hits returned in the top 10 |
| MRR | Mean Reciprocal Rank — average of 1/rank of the first relevant hit |
| Degrade-with-warning | The fallback contract: on model failure, keep the RRF order and log a warning — never fail the request |
| D44 | User decision 2026-12-18 — one SDLC document set per wave, with an AC → doc → test → evidence traceability matrix |
| D41 | LEAN-SDLC decision — size gates, no workaround, no assertion lowering |

### A.2 Reference documents

| Document | Location |
|----------|----------|
| Jira story | https://jiraassist.atlassian.net/browse/SA4E-469 (issue id `14357`) |
| Epic BRD | `documents/SA4E-459/BRD.md` (v1.0, commit `01ba0538`) |
| Implementation plan §3.5.5 (story scope) | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` |
| Workstream status / run log | `documents/KB-RAG-PIPELINE/STATUS.json`, `documents/KB-RAG-PIPELINE/RUN-LOG.md` |
| Wave 2 dossier (dependency) | `documents/SA4E-461/` (BRD v2.0, FSD v2.1, TDD v2.3, STATUS.json) |
| Wave 0' BRD (baseline precedent) | `documents/SA4E-467/BRD.md` |
| Wave 1 BRD (AC-verbatim precedent) | `documents/SA4E-460/BRD.md` |
| Evidence target | `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/` |
| Code anchors | BRD §3.6 |

---
*End of BRD — SA4E-469 v1.0 (2026-12-22) — BA Agent.*


## Addendum 2026-12-24 — trạng thái as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Verdict AC: **8/8 PASS** (chi tiết: `documents/SA4E-459/AC-VERIFICATION-REPORT.md` §7.4).
- Cấu hình: kbRag.rerankerEnabled (mặc định TẮT), rerankerModelId (onnx-community/bge-reranker-v2-m3-ONNX, cần restart), rerankerTopIn 50, rerankerTopOut 10, rerankerTimeoutMs 3000, rerankerCacheTtlSec 300; trạng thái chỉ đọc kbRagStatus.rerankerModelPresent. Chỉ chạy khi hybridSearchEnabled cũng bật.
- Thay đổi: Wave B1 (3a666c5e). Mô hình đổi từ MiniLM (tiếng Anh, −3,2 % NDCG) sang bge-reranker-v2-m3 (+14,7 %).
- Việc production (không tự thực hiện): Tải mô hình một lần trên máy production: cd backend; npm run kb:reranker:fetch (≈544 MB, kiểm mã băm với evidence/model-manifest.json). Mô hình đã có trong .code-intel/models-cache của workspace.
- Chuyển trạng thái Jira: không thực hiện trong đợt này; đề xuất ở `.agents/tasks/sa4e-459-complete/user-actions.md`.

