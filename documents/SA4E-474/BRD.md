# Business Requirements Document (BRD)

## SDLC-Agents-4-Enterprise — SA4E-474: [P2] Self-Learning Loop: Bật citations + quality_scores + kb_promotion_queue (cơ chế tự học)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | [SA4E-474](https://jiraassist.atlassian.net/browse/SA4E-474) |
| Title | [P2] Self-Learning Loop: Bật citations + quality_scores + kb_promotion_queue (cơ chế tự học) |
| Epic | SA4E-459 — [Epic] KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening |
| Issue Type | Story |
| Priority | Medium |
| Jira Status | To Do (created 2026-12-15 by Duc Nguyen Minh; unassigned; 1 watcher) |
| Labels | backend, citations, kb, p2, promotion, quality-score, rag, self-learning |
| Component | backend |
| Author | BA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | BA Agent | Initiate document — auto-generated from Jira ticket SA4E-474, epic BRD (documents/SA4E-459/BRD.md), IMPLEMENTATION_PLAN.md §3.5.10, and verified code evidence |

---

## 1. Executive Summary

### 1.1 Problem statement

The knowledge base (KB) of SDLC-Agents-4-Enterprise has a self-learning mechanism **in code but not running**. The three core tables of the loop — `citations`, `quality_scores`, `kb_promotion_queue` — exist in the schema, the promotion service exists, and the MCP tools for outcome feedback exist, yet **all three tables hold 0 rows** in the production database. Every answer the system gives leaves no trace of its sources, no quality signal is ever recorded, and no KB entry is ever proposed for scope promotion. The KB therefore never improves from real usage.

### 1.2 Measured baseline (PostgreSQL `sa4e_db`, measured 2026-12-15)

| Table / Object | Rows | Meaning |
|----------------|------|---------|
| `citations` | **0** | no answer ever stores its citation sources |
| `quality_scores` | **0** | no quality signal exists to learn from |
| `kb_promotion_queue` | **0** | no scope-promotion candidate has ever been proposed |
| `knowledge_entries` | 34,564 | the input corpus for the learning loop |

Source: Jira SA4E-474 description + `documents/KB-RAG-PIPELINE/STATUS.json` (`dbBaseline`, revalidated 2026-12-16).

### 1.3 Root cause

| Component | State | Evidence (verified 2026-12-22) |
|-----------|-------|--------------------------------|
| Schema | ✅ exists | `backend/src/modules/memory/schema/tables.ts` — `quality_scores` (lines 124–130), `citations` (lines 132–140); index `idx_citations_entry` in `schema/indexes.ts:36` |
| Promotion service | ✅ exists | `backend/src/modules/memory/promotion/service.ts`, `promotion/scan-queue.ts`, `promotion/rules.ts` (threshold `minQualityScore = 70` at rules.ts:28) |
| Dispatcher (promote) | ✅ exists | `backend/src/modules/memory/dispatchers/analytics.ts:180` — `handlePromote` |
| Admin review | ✅ exists | `backend/src/admin/services/kb-admin.service.ts:31-44` — approve / reject + cooldown on `kb_promotion_queue` |
| Outcome feedback | ✅ exists | MCP tools `mem_outcome` (success / fail / partial) + `mem_promote` |
| Composite ranking | ✅ exists | `backend/src/modules/memory/evolution/CompositeScorer.ts` — composite score (temporal × confidence × outcome × superseded) |
| **Citations writer** | ❌ **stub** | `backend/src/modules/memory/dispatchers/search-tags.ts:72-80` — `handleCitations` returns static strings (`Recorded citation for #N`, `[]`) without touching the DB |
| **Quality-scores writer** | ❌ missing | no code path writes `quality_scores`; the `backend/src/modules/memory/quality/` module does not exist |
| **Promotion candidate feed** | ❌ disconnected | the queue scanner runs but no real-quality signal ever makes an entry eligible |

### 1.4 Solution summary

SA4E-474 **connects the existing loop** — it does not build a new one:

1. **Connect `citations`**: every answer records citations that map back to chunk / file / page; the citation source is the context actually used (never fabricated).
2. **Connect `quality_scores`**: compute the quality score from signals that already exist (faithfulness / token-coverage / outcome success-fail-partial / confidence) and store it per entry.
3. **Connect `kb_promotion_queue`**: qualifying candidates (e.g. quality_score ≥ 70 per `promotion/rules.ts:28`) enter the review queue with the lifecycle pending → approved / rejected + cooldown.
4. **Close the feedback loop**: the outcome of using an entry adjusts its quality score, which adjusts the composite ranking (existing `CompositeScorer`) and improves later results.
5. **Make the loop measurable**: metrics for citations recorded, entries scored, promotion candidates, promotion success rate.
6. **Keep human curation**: the system never raises an entry's scope on its own — the admin review model is preserved.

### 1.5 Governance guardrails (binding)

- **Admin review is mandatory** — automatic approval without a reviewer is out of scope (Jira "Out of scope" #1).
- **Prod `sa4e_db` is ZERO-WRITE** until all epic waves are complete and the user gives the final deploy approval (User Master Directive 2026-12-17, LEAN-SDLC). All testing runs on `sa4e_db_uat` or the test stack.
- **Reuse, do not reinvent** — `CompositeScorer`, promotion rules, `kb-admin.service`, `mem_outcome`/`mem_promote`, and the Wave-1' masking primitives (`PiiDetector`/`CredentialDetector`) must be reused or extended.
- **Size gate** — every new/modified `.ts` file ≤ 200 lines and ≤ 20 SLOC per function.

### 1.6 Position in the epic

SA4E-474 is **Wave 5** of epic SA4E-459 (13 stories). It depends directly on **SA4E-462** (Generation Service — real citations, Wave 4, currently To Do) and **SA4E-461** (Hybrid Retrieval — source-labelled context, Wave 2, currently To Do). It may run in parallel with SA4E-472 (Self-RAG gate) and SA4E-473 (Multimodal ingest) once its dependencies close. The epic-level requirements, wave map and traceability live in `documents/SA4E-459/BRD.md`; this document is the story-level BRD for SA4E-474.

---

## 2. Business Objectives

### 2.1 Objectives

| # | Objective | Target | Measured by |
|---|-----------|--------|-------------|
| O1 | Answers carry **real, resolvable citations** (chunk / file / page) | After one real session, `citations` holds rows; every citation resolves to a real chunk/file/page; 0 fabricated citations | AC-H.1 |
| O2 | Every answered entry gets a **quality score from real signals** (not constants) | `quality_scores` holds rows whose scores vary with faithfulness / token-coverage / outcome / confidence | AC-H.2 |
| O3 | A **promotion queue with a review lifecycle** proposes and processes candidates | `kb_promotion_queue` holds valid candidates; approve/reject works and updates entry scope (automated test) | AC-H.3 |
| O4 | **Cooldown discipline** — a rejected candidate is not re-proposed during cooldown; junk candidates never enter the queue | Verified by automated test | AC-H.4 |
| O5 | The **feedback loop demonstrably changes ranking** | `mem_outcome` changes the quality score and the score changes the composite ranking — proven by a before/after test | AC-H.5 |
| O6 | The loop is **measurable** | Metrics (citations recorded, entries scored, promotion candidates, promote rate) queryable from admin or CLI | AC-H.6 |

### 2.2 Success metrics (epic definitions, measured for this story)

| Metric | Baseline (2026-12-15) | Target after Wave 5 |
|--------|----------------------|---------------------|
| Rows in `citations` | 0 | > 0 with real signals after one real session |
| Rows in `quality_scores` | 0 | > 0, scores not constant |
| Rows in `kb_promotion_queue` | 0 | > 0 with valid candidates |
| Promotion success rate | not measurable | measurable (approved / proposed) |

Source: epic BRD `documents/SA4E-459/BRD.md` metric M18 + Jira SA4E-474 scope item 5.

### 2.3 User story

> **As a KB curator, I want citations, quality scores and a promotion queue so that the KB improves from real usage.**
> (Epic BRD Story 12, SA4E-474, Wave 5)

**Story breakdown:**

| # | Sub-story | Priority | AC |
|---|-----------|----------|-----|
| US-1 | As a KB consumer, I want every generated answer to carry citations that map to the actual chunk/file/page used, so that I can verify the answer and audit its provenance | MUST HAVE | AC-H.1 |
| US-2 | As a KB curator, I want each entry to receive a quality score computed from real usage signals (faithfulness, token coverage, outcome, confidence), so that quality is visible and comparable | MUST HAVE | AC-H.2 |
| US-3 | As a KB curator, I want qualifying entries to enter a promotion queue that I review (approve / reject), so that scope upgrades stay under human curation | MUST HAVE | AC-H.3 |
| US-4 | As a KB curator, I want rejected candidates to respect a cooldown and junk candidates to be filtered, so that my review queue stays clean | SHOULD HAVE | AC-H.4 |
| US-5 | As the system, I want outcome feedback (`mem_outcome`) to adjust quality scores and the composite ranking, so that frequently useful entries surface and poor ones sink | MUST HAVE | AC-H.5 |
| US-6 | As an operator, I want loop metrics (citations recorded, entries scored, candidates, promote rate) queryable from admin/CLI, so that the loop's health is observable | SHOULD HAVE | AC-H.6 |
| US-7 | As a security owner, I want no PII/secret to leak into citations, scores, queue reasons or logs, so that the loop cannot become a leak vector | MUST HAVE | AC-H.7 |
| US-8 | As a maintainer, I want the write and review paths to behave identically on SQLite and PostgreSQL, so that local and prod deployments stay in parity | MUST HAVE | AC-H.8 |
| US-9 | As QA, I want unit + integration tests with real-run evidence for every AC, so that the loop is proven, not assumed | MUST HAVE | AC-H.9 |

### 2.4 High-level process map

The self-learning loop closes the cycle **answer → cite → score → rank → promote**:

1. A user session asks a question; hybrid retrieval (SA4E-461) returns source-labelled context; the generation service (SA4E-462) produces an answer.
2. **Citation recording**: each answer sentence that is supported by the used context writes a `citations` row (entry, cited_by, context → chunk/file/page). Citations whose source cannot be mapped are **not** written (no fabrication).
3. **Quality scoring**: the scorer combines existing signals — faithfulness, token-coverage, outcome (success/fail/partial via `mem_outcome`), confidence — into `quality_scores.total_score` + per-dimension breakdown (`dimensions` JSON).
4. **Ranking feedback**: the score feeds the existing `CompositeScorer` (temporal × confidence × outcome × superseded), changing later retrieval ranking.
5. **Promotion scan**: entries meeting the existing rules (≥ 2 of: citations ≥ 2, access_count ≥ 5, quality ≥ 70, cross-agent cites ≥ 2; age ≥ 24 h) enter `kb_promotion_queue` as PENDING.
6. **Admin review**: an admin approves (scope raised) or rejects (cooldown set) via the existing `kb-admin.service` flow. Rejected candidates are not re-proposed until `cooldown_until` passes.
7. **Metrics**: counters for citations recorded, entries scored, candidates queued, promote rate are exposed for admin/CLI.

> **Note:** Steps 2–3 consume the outputs of SA4E-462 (real citations) and SA4E-461 (labelled context). SA4E-474 wires the existing tables/services; it introduces no new tables and no new approval path.

**Canonical epic diagrams** (owned by epic SA4E-459; referenced here per the Wave 0' precedent to avoid two divergent sources — see Appendix A.2, deviation D-3):

![Epic Business Flow](../SA4E-459/diagrams/business-flow.png)
*[Edit in draw.io](../SA4E-459/diagrams/business-flow.drawio)*

![Epic Use Case Diagram](../SA4E-459/diagrams/use-case.png)
*[Edit in draw.io](../SA4E-459/diagrams/use-case.drawio)*

---

## 3. Scope & Constraints

### 3.1 In scope

| # | Requirement (from Jira SA4E-474, Scope) | AC |
|---|------------------------------------------|-----|
| S-1 | Connect `citations`: every answer records citations mappable to chunk / file / page; the citation source is the context actually used (never fabricated) | AC-H.1 |
| S-2 | Connect `quality_scores`: compute the quality score from existing signals (faithfulness / token-coverage / outcome success-fail-partial / confidence), stored per entry | AC-H.2 |
| S-3 | Connect `kb_promotion_queue`: qualifying candidates (e.g. quality_score ≥ 70 per `promotion/rules.ts:28`) enter the review queue with lifecycle pending → approved / rejected + cooldown | AC-H.3, AC-H.4 |
| S-4 | Feedback loop: the outcome of using an entry adjusts its quality score → adjusts the composite ranking (existing `CompositeScorer`) → improves later results | AC-H.5 |
| S-5 | Measurability: metrics for citations recorded, entries scored, promotion candidates, promote rate | AC-H.6 |
| S-6 | No un-censored scope elevation — the admin review model is preserved | (constraint, §3.6 K6) |

### 3.2 Out of scope (verbatim from Jira)

| # | Excluded item | Owner / where it belongs |
|---|---------------|--------------------------|
| X-1 | Automatic approval without a human reviewer | Never — governance guardrail (§1.5) |
| X-2 | Retraining the embedding model | Separate ticket if needed |
| X-3 | Changing prompts / generation logic | SA4E-462 (Generation Service) |

### 3.3 Current-state evidence (verified by BA on 2026-12-22)

| Evidence | Location (verified) | Note |
|----------|--------------------|------|
| `quality_scores` schema | `backend/src/modules/memory/schema/tables.ts:124-130` | ticket cites 114–130; line drift only (see Appendix A.2 D-1) |
| `citations` schema | `backend/src/modules/memory/schema/tables.ts:132-140` | UNIQUE(entry_id, cited_by, context); FK → knowledge_entries |
| `idx_citations_entry` | `backend/src/modules/memory/schema/indexes.ts:36` | ticket cites line 33; drift only |
| `kb_promotion_queue` DDL | `backend/src/modules/memory/promotion/scan-queue.ts:18-33` | status PENDING/APPROVED/REJECTED + cooldown_until |
| Promotion threshold | `backend/src/modules/memory/promotion/rules.ts:25-32` | `DEFAULT_CONFIG.minQualityScore = 70` (line 28) |
| Criteria evaluation | `backend/src/modules/memory/promotion/rules.ts:38-84` | 4 criteria, weights +30/+25/+25/+20, `minCriteriaMet = 2` |
| Candidate scan | `backend/src/modules/memory/promotion/scan-queue.ts:42-80` | scope='USER', not archived, age ≥ minAgeHours, excludes PENDING/APPROVED |
| Admin review | `backend/src/admin/services/kb-admin.service.ts:31-44` | approve / reject + cooldown write |
| Promote dispatcher | `backend/src/modules/memory/dispatchers/analytics.ts:180` | `handlePromote` (async) |
| **Citations stub** | `backend/src/modules/memory/dispatchers/search-tags.ts:72-80` | `handleCitations` returns static strings — the root connection point |
| Composite scorer | `backend/src/modules/memory/evolution/CompositeScorer.ts` | ticket cites `engine/evolution/` path; verified path differs (see A.2 D-2) |
| Citation source data | `backend/src/engine/agent-tools/tool-context.ts:21` + `backend/src/engine/agent/agent-persistence.ts:138-145` | evidenceIds + `retrieval_evidence` table — the mappable source for citations |

### 3.4 Data model (existing — reuse, no new tables)

**`citations`** (tables.ts:132-140)

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| id | INTEGER PK AUTOINCREMENT | yes | surrogate key |
| entry_id | INTEGER FK → knowledge_entries.id | yes | cited KB entry |
| cited_by | TEXT | yes | agent / session that cited the entry |
| context | TEXT NULL | no | context snippet / mapping to chunk-file-page |
| created_at | TEXT | yes | default now() |

Constraint: `UNIQUE(entry_id, cited_by, context)`.

**`quality_scores`** (tables.ts:124-130)

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| entry_id | INTEGER PK FK → knowledge_entries.id | yes | scored entry (1 row per entry) |
| total_score | INTEGER | yes | default 0; overall quality |
| dimensions | TEXT (JSON) | yes | per-signal breakdown (faithfulness, token-coverage, outcome, confidence) |
| scored_at | TEXT | yes | default now() |

**`kb_promotion_queue`** (scan-queue.ts:18-33)

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| promotion_id | TEXT PK | yes | e.g. `promo-{ts}-{rand}` |
| entry_id | INTEGER FK → knowledge_entries.id (ON DELETE CASCADE) | yes | candidate entry |
| source_tier / target_tier | TEXT | yes | e.g. USER → PROJECT |
| reason | TEXT | yes | criteria met (must stay PII-free — AC-H.7) |
| score | REAL | yes | criteria score |
| status | TEXT | yes | PENDING / APPROVED / REJECTED |
| review_comment, reviewed_by, reviewed_at | TEXT NULL | no | admin review trail |
| cooldown_until | TEXT NULL | no | set on REJECTED; blocks re-proposal (AC-H.4) |
| created_at | TEXT | yes | default now() |

Supporting column: `knowledge_entries.quality_score` (INTEGER NULL) — denormalised current score consumed by rules.ts:65 and the admin KB quality page.

### 3.5 Promotion rules (existing — must be reused, not rewritten)

`DEFAULT_CONFIG` (promotion/rules.ts:25-32):

| Config | Value | Used at |
|--------|-------|---------|
| minCitations | 2 | rules.ts:53 (+30 pts) |
| minAccessCount | 5 | rules.ts:59 (+25 pts) |
| minQualityScore | **70** | rules.ts:65 (+25 pts) — the ticket's reference threshold |
| minAgeHours | 24 | scan-queue.ts:49 |
| minCriteriaMet | 2 | scan-queue.ts:67 |
| autoApproveToProject | **false** | scan-queue.ts:97 — auto-approve stays OFF (governance) |

Additional criterion: cross-agent citations ≥ 2 (+20 pts, rules.ts:77-81).

### 3.6 Constraints

| # | Constraint | Source |
|---|------------|--------|
| K1 | **Dependency order**: SA4E-462 (Wave 4) must deliver real citations first; SA4E-461 (Wave 2) must deliver source-labelled context for mapping | Jira Dependencies + epic wave map |
| K2 | **Reuse existing primitives** — CompositeScorer, promotion rules/scan-queue/service, kb-admin.service, mem_outcome/mem_promote, PiiDetector/CredentialDetector; no re-implementation | IMPLEMENTATION_PLAN §2.2 + epic BRD |
| K3 | **Size gate** — ≤ 200 lines/file, ≤ 20 SLOC/function for all new/modified `.ts` files | User Master Directive 2026-12-17 |
| K4 | **SQLite + PostgreSQL parity** on write and review paths | AC-H.8 |
| K5 | **Prod `sa4e_db` ZERO-WRITE** until all waves complete + final user deploy approval; tests on `sa4e_db_uat` / test stack | User Master Directive 2026-12-17 |
| K6 | **Admin review model preserved** — the system never raises entry scope on its own; `autoApproveToProject` stays false | Jira Scope item 6 + Out of scope #1 |
| K7 | **No PII/secret leakage** into citations, quality scores, promotion reasons, or logs | AC-H.7 |
| K8 | **Evidence** stored under `documents/KB-RAG-PIPELINE/evidence/phase-2-self-learning/`; D44 dossier is managed at wave level (per D44 decision 2026-12-18) | Jira Definition of Done |

### 3.7 Definition of Done (from Jira)

1. AC-H.1 through AC-H.9 pass.
2. Evidence stored in `documents/KB-RAG-PIPELINE/evidence/phase-2-self-learning/`.
3. `npm run build` + `npm run test:unit` + `npm run lint:lines` green.
4. KB sync: `mem_ingest_file` + `mem_ingest`.

---

## 4. Acceptance Criteria (AC)

### 4.1 Verbatim acceptance criteria (Jira SA4E-474)

> **AC-H.1** Sau một phiên hỏi đáp thật, bảng `citations` có dòng và mỗi citation trỏ đúng chunk / file / trang; không có citation không tồn tại.
>
> **AC-H.2** Bảng `quality_scores` có dòng sau khi có câu trả lời được chấm; điểm tính từ tín hiệu thật (không hằng số).
>
> **AC-H.3** Bảng `kb_promotion_queue` có ứng viên hợp lệ; quy trình approve / reject hoạt động và cập nhật scope entry (test tự động).
>
> **AC-H.4** Entry bị reject không bị đề xuất lại trong cooldown; ứng viên rác không vào queue.
>
> **AC-H.5** Outcome feedback (`mem_outcome`) thực sự thay đổi điểm chất lượng và điểm đó ảnh hưởng ranking — test chứng minh trước / sau.
>
> **AC-H.6** Metric đếm: citation ghi, entry có điểm, ứng viên promotion, tỷ lệ promote; truy vấn được từ admin hoặc CLI.
>
> **AC-H.7** Không rò rỉ PII / secret vào bảng citation, quality score hay promotion reason.
>
> **AC-H.8** Test parity SQLite + PostgreSQL cho luồng ghi và duyệt.
>
> **AC-H.9** Unit + integration test cho từng AC, bằng chứng chạy thật.

### 4.2 Business interpretation

| AC | Interpretation | Verifiable by |
|----|----------------|---------------|
| AC-H.1 | After one real question-answer session the `citations` table holds ≥ 1 row; each row's context resolves to a real chunk / file / page that was actually used; a citation pointing at a non-existent chunk/file/page is a defect (fabrication check) | Integration test + row inspection |
| AC-H.2 | `quality_scores` holds rows after answers are scored; `total_score` and `dimensions` must vary with the input signals (two different answers → different scores); a hard-coded constant is a defect | Unit test with ≥ 2 signal profiles + row inspection |
| AC-H.3 | Valid candidates appear in `kb_promotion_queue` (status PENDING); the admin approve/reject flow updates the queue status and, on approval, the entry scope (USER → PROJECT) | Automated test via `kb-admin.service` |
| AC-H.4 | A REJECTED candidate with a future `cooldown_until` is excluded from the next scan (scan-queue already excludes PENDING/APPROVED — cooldown exclusion must be added/verified); junk/low-signal candidates never enter the queue | Automated test |
| AC-H.5 | Calling `mem_outcome` (success / fail / partial) changes the entry's quality score, and the changed score changes its composite ranking position — demonstrated by a before/after test on the same entry | Before/after automated test |
| AC-H.6 | Four counters are queryable from admin UI or CLI: citations recorded, entries scored, promotion candidates, promote rate (approved / proposed) | Admin/CLI query demonstration |
| AC-H.7 | PII and secret patterns never appear in `citations.context`, `quality_scores.dimensions`, `kb_promotion_queue.reason`, or loop logs — masking reuses the Wave-1' primitives | Test with seeded PII/secret content |
| AC-H.8 | The write path (citations, scores, queue) and the review path (approve/reject/cooldown) behave identically on SQLite and PostgreSQL | Parity test suite on both engines |
| AC-H.9 | Every AC has unit and/or integration tests with real-run evidence stored under `documents/KB-RAG-PIPELINE/evidence/phase-2-self-learning/` | Evidence folder + test run logs |

---

## 5. Stakeholders

| Role | Name / Team | Responsibility | Source |
|------|-------------|----------------|--------|
| Reporter / Creator | Duc Nguyen Minh | Raised the story; owns the real-measurement baseline quoted in the ticket | Jira SA4E-474 fields |
| Assignee | — (unassigned) | Implementation owner will be assigned by SM at dispatch | Jira SA4E-474 fields |
| KB curator (beneficiary role) | — | Reviews the promotion queue; beneficiary of citations + quality scores | Epic BRD Story 12 user story |
| Admin / KB reviewer | — | Executes approve / reject on `kb_promotion_queue` via the existing admin service (`kb-admin.service.ts:31-44`) | Jira evidence section |
| DEV agent | — | Implements the wiring (quality module, citation recorder, dispatcher de-stub) within the size gate | D44 process |
| QA agent | — | Builds the AC-H test suites (unit + integration + parity + before/after proof) | AC-H.9 |
| Scrum Master (SM) | — | Coordinates Wave 5, verifies the D44 dossier, transitions Jira | `documents/KB-RAG-PIPELINE/STATUS.json` |
| User / Product owner | — | Final deploy approval; prod zero-write enforcement until then | User Master Directive 2026-12-17 |
| Watchers | 1 watcher | Tracking | Jira SA4E-474 fields |

---

## 6. Risks & Mitigations

### 6.1 Risks

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| R-1 | **Dependencies not done**: SA4E-462 (real citations) and SA4E-461 (labelled context) are both still To Do; without them there is nothing real to cite or score | High | High (schedule) | Story is sequenced in Wave 5 — after Phases 2/3 per the epic wave map; the citation contract (chunk/file/page) is frozen in Wave 1 and reused; SA must verify dependency closure before DEV start |
| R-2 | **Constant / synthetic scores** defeat the purpose of learning (the exact defect the ticket was raised for) | High | Medium | AC-H.2 requires scores from real signals with a non-constant test; QA must seed ≥ 2 signal profiles and assert different scores |
| R-3 | **Fabricated citations** — citations written without a real mappable source | High | Medium | AC-H.1 fabrication check; citation source must come from `retrieval_evidence` / evidenceIds (tool-context.ts:21, agent-persistence.ts:138-145), never from generation text alone |
| R-4 | **PII / secret leakage** into citations, scores, queue reasons or logs | High | Medium | AC-H.7; reuse Wave-1' masking primitives (PiiDetector / CredentialDetector) before any write; test with seeded PII/secret content |
| R-5 | **Un-censored scope elevation** (auto-approve creeping in) breaks the governance model | High | Low | `autoApproveToProject` stays false (rules.ts:31); out-of-scope item X-1; admin review flow is the only approval path |
| R-6 | **Queue spam / junk candidates** flood the admin review queue | Medium | Medium | AC-H.4 junk filtering + cooldown; scan already caps at 50 and excludes PENDING/APPROVED (scan-queue.ts:57-62) |
| R-7 | **SQLite / PostgreSQL divergence** in write or review paths | Medium | Medium | AC-H.8 parity suite; DialectHelper is already used by scan-queue for engine-specific SQL |
| R-8 | **Scoring adds latency** to the answer path | Medium | Low | Scoring/citation writes run async and throttled (same pattern as the existing retag queue, search-tags.ts:30-50); never block the answer |
| R-9 | **Accidental prod writes** during testing (violates the zero-write directive) | High | Low | All tests on `sa4e_db_uat` / test stack (K5); prod backup + maintenance window rules from DPG apply |
| R-10 | **Scope creep** — rewriting existing primitives instead of wiring them | Medium | Medium | K2 reuse rule; SA design review checks file ownership against the ticket's file list |

### 6.2 Assumptions

- A1: SA4E-460's chunk identity (`chunk_id`) exists by Wave 5, so citations can map to chunks (epic dependency table).
- A2: The MCP tools `mem_outcome` (success/fail/partial) and `mem_promote` remain available as the outcome/promote entry points (verified present in the dispatcher layer).
- A3: `CompositeScorer` (temporal × confidence × outcome × superseded) is the single place where quality + outcome affect ranking — the loop extends it, it does not replace it.
- A4: The promotion threshold stays at quality_score ≥ 70 (rules.ts:28) unless SM explicitly approves a config change.
- A5: The admin review UI (`backend/src/viewer/admin` KB quality page) already exists; SA4E-474 adds metrics exposure, not a new UI.

### 6.3 Related tickets

| Ticket Key | Summary | Status | Type | Relationship |
|------------|---------|--------|------|--------------|
| SA4E-474 | [P2] Self-Learning Loop: Bật citations + quality_scores + kb_promotion_queue | To Do | Story | **Main ticket** |
| SA4E-459 | [Epic] KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening | In Progress | Epic | Parent epic (Wave 5) |
| SA4E-462 | [Phase 3] Generation Service: Prompt + Enough-Context Loop + Citations | To Do | Story | **Depends on** — direct prerequisite (real citations) |
| SA4E-461 | [Phase 2] Hybrid Retrieval for KB: Embed Query + Vector Search + RRF Fusion | To Do | Story | **Depends on** — source-labelled context for citation mapping |
| SA4E-460 | [Phase 1] (chunking + per-chunk embedding) | — | Story | Indirect — provides `chunk_id` for the citation contract |
| SA4E-463 | [Phase 4] Anti-Hack Hardening | — | Story | Indirect — masking/quarantine primitives reused for AC-H.7 |
| SA4E-472 | [P2] Self-RAG Gate | To Do | Story | Parallel sibling in Wave 5 |
| SA4E-473 | [P2] Multimodal KB Ingest | To Do | Story | Parallel sibling in Wave 5 |

> Note: Jira SA4E-474 has **no issuelinks**; the dependency graph above comes from the ticket description + `documents/KB-RAG-PIPELINE/STATUS.json` (story `dependsOn`) + epic BRD §3.5.11 dependency table.

---

## Appendix

### A.1 Planned implementation footprint (from Jira — for SA/DEV reference, not a design)

- **New**: `backend/src/modules/memory/quality/quality-scorer.ts` · `backend/src/modules/memory/quality/citation-recorder.ts` · `backend/src/modules/memory/quality/__tests__/quality-loop.test.ts` (module `quality/` does not exist yet — verified 2026-12-22)
- **Modify**: `dispatchers/search-tags.ts:72-80` (de-stub `handleCitations`) · `promotion/service.ts` + `promotion/scan-queue.ts` (feed real candidates) · `dispatchers/analytics.ts:180` · `admin/services/kb-admin.service.ts:31-44` · `schema/tables.ts` (only if parity gaps require — prefer reuse)

### A.2 Deviations and data gaps recorded by the BA agent

| # | Deviation | Reason | Resolution |
|---|-----------|--------|------------|
| D-1 | Ticket cites `tables.ts:114-130` and `indexes.ts:33`; verified current locations are `tables.ts:124-140` and `indexes.ts:36` | Line drift since 2026-12-15 | No semantic change; this BRD cites verified locations |
| D-2 | Ticket cites `engine/evolution/CompositeScorer.ts`; verified path is `backend/src/modules/memory/evolution/CompositeScorer.ts` | Path drift | No semantic change |
| D-3 | Diagrams are referenced from the epic (`../SA4E-459/diagrams/`) instead of being duplicated under `documents/SA4E-474/diagrams/` | The epic diagram pair is the canonical artefact (committed with PNG exports); duplicating creates two divergent sources — same precedent as Wave 0' BRD deviation W-D-2 | Relative links resolve in-repo; editable `.drawio` sources linked next to the PNGs. Per project rule "Draw.io Only", no Mermaid diagrams are used |
| D-4 | Jira ticket has no issuelinks and no assignee | Story created in bulk from the implementation plan | Dependencies recorded from description + STATUS.json; assignee to be set by SM at dispatch |

### A.3 Glossary

| Term | Definition |
|------|------------|
| Self-learning loop | The cycle answer → citation → quality score → ranking → promotion, through which the KB improves from real usage |
| Citation | A stored record linking an answer to the KB entry/chunk/file/page actually used to support it |
| Quality score | Composite quality of a KB entry computed from faithfulness, token-coverage, outcome and confidence signals |
| Promotion | Raising a KB entry's scope (e.g. USER → PROJECT) so it becomes visible to a wider audience; always admin-reviewed |
| Cooldown | Period after a REJECTED promotion during which the entry cannot be re-proposed |
| Composite score | `CompositeScorer` output: temporal × confidence × outcome × superseded — the ranking signal consumed by retrieval |
| D44 | Decision 2026-12-18: one wave is "Done" only with a complete SDLC dossier (BRD + FSD + TDD + STP + STC + TEST-REPORT + UG if UI + DPG + RLN + SECURITY + STATUS.json + RUN-LOG) |
| Wave 5 | The epic wave containing SA4E-472 + SA4E-473 + SA4E-474 (after Phases 2/3) |

### A.4 Reference documents

| Document | Link / Location |
|----------|-----------------|
| Epic BRD (wave map, traceability, metric M18) | `documents/SA4E-459/BRD.md` |
| Implementation plan §3.5.10 (story spec) + §3.5.11 (dependency graph) | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` |
| Workstream status + DB baseline | `documents/KB-RAG-PIPELINE/STATUS.json` |
| Wave 0' BRD (format precedent, deviation W-D-2) | `documents/SA4E-467/BRD.md` |
| Architecture reference (tables `quality_scores`, `kb_promotion_queue`) | `documents/architecture/TECH-REF.md` |
| Promotion rules (threshold 70) | `backend/src/modules/memory/promotion/rules.ts` |
| Admin review flow | `backend/src/admin/services/kb-admin.service.ts` |
| Jira ticket | https://jiraassist.atlassian.net/browse/SA4E-474 |

---

*End of BRD — SA4E-474 v1.0 (BA Agent, 2026-12-22). Next phase: FSD (Phase 2) after SM dispatch; story remains To Do in Jira until SM transitions it.*


## Addendum 2026-12-24 — trạng thái as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Verdict AC: **9/9 PASS** (chi tiết: `documents/SA4E-459/AC-VERIFICATION-REPORT.md` §7.4).
- Cấu hình: kbRag.selfLearningEnabled (mặc định TẮT), selfLearningCooldownDays 30, selfLearningJunkQualityFloor 20, selfLearningMinSummaryChars 3.
- Thay đổi: Wave B2 (684355d4).
- Việc production (không tự thực hiện): Không có; bật cờ khi muốn.
- Chuyển trạng thái Jira: không thực hiện trong đợt này; đề xuất ở `.agents/tasks/sa4e-459-complete/user-actions.md`.

