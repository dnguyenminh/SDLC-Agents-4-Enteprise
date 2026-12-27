# Software Test Cases (STC)

## SDLC-Agents-4-Enterprise — SA4E-467 / SA4E-468: KB Vector Store v2 + Backlog Drain — Wave 0'

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-467; SA4E-468 |
| Title | Governed vector migration, provable ANN path, failure classification and bounded backlog drain |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-18 |
| Status | Approved — BA business-coverage verdict **APPROVED** (2026-12-18, round 2/2); SM test-planning gate pending |
| Related STP | documents/SA4E-467/STP.md |
| Related BRD | documents/SA4E-467/BRD.md |
| Related FSD | documents/SA4E-467/FSD.md |
| Related TDD | documents/SA4E-467/TDD.md v3.3; documents/SA4E-468/TDD.md v1.4 |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-18 | QA Agent | Initial Wave 0' test cases from BRD/FSD/TDD and the APPROVED TEST-REPORT; BA review round 1 findings D1–D6 applied; BA verdict APPROVED (2026-12-18) |

---

## Test Case Summary

### Summary by category

| Category | ID Range | Count | Priority | Status distribution |
|----------|----------|-------|----------|--------------------|
| Functional — Happy Path | TC-001…TC-018 | 18 | High | 18 PASS |
| Functional — Alternative Flows | TC-100…TC-109 | 10 | High | 9 PASS; 1 NOT EXECUTED (write-gated) |
| Functional — Exception/Error Flows | TC-200…TC-211 | 12 | High | 10 PASS; 1 DEFERRED; 1 CARRIED TO WAVE 1-2 |
| Business Rule Validation | TC-300…TC-307 | 8 | 7 High; 1 Medium | 6 PASS; 1 DEFERRED; 1 NOT EXECUTED (write-gated) |
| Boundary & Negative Testing | TC-400…TC-403 | 4 | 1 High; 3 Medium | 3 PASS; 1 NOT EXECUTED (write-gated) |
| Non-Functional (Performance, Security) | TC-600…TC-607 | 8 | 6 High; 2 Medium | 2 PASS; 1 BLOCKED (B-5); 5 CARRIED TO WAVE 1-2 |
| **Total** | — | **60** | **54 High; 6 Medium** | **48 PASS; 3 NOT EXECUTED; 2 DEFERRED; 1 BLOCKED; 6 CARRIED** |

### Summary by test level

Each test case has exactly one **primary level**; the counts below are mutually exclusive and sum to 60.

| Level | Count | Automation / mode | Scope | TC IDs |
|-------|-------|-------------------|-------|--------|
| Unit | 11 | Automated | Pure classifiers, guards, backoff curve, filters, percentile/V-6′ helpers | TC-100, TC-104, TC-204, TC-205, TC-208, TC-209, TC-303, TC-304, TC-305, TC-401, TC-402 |
| Integration — real engine | 26 | Automated | PostgreSQL 16.13/pgvector 0.8.2, real SQLite + Hono, real schema/queue — DB is never mocked | TC-001…TC-006, TC-009, TC-010, TC-012…TC-017, TC-101…TC-103, TC-105…TC-108, TC-206, TC-300…TC-302, TC-400 |
| E2E API | 4 | Automated when a fresh instance exists; otherwise blocked/deferred | Vector stats/health routes, deferred backlog-metrics HTTP surface, error redaction | TC-207, TC-211, TC-602, TC-606 |
| CLI | 11 | Automated guard tests + read-only transcript | PLAN, refusal matrix, bounded runner, metrics and write-gated commands | TC-011, TC-018, TC-109, TC-200…TC-203, TC-210, TC-306, TC-307, TC-403 |
| Performance benchmark | 4 | Automated; canonical write evidence only | p95 ratio, recall, corpus size and diagnostics | TC-007, TC-008, TC-600, TC-601 |
| Security regression | 4 | Future wave (planned, unsigned) | C2, B-19, B-20, B-22 | TC-603, TC-604, TC-605, TC-607 |
| **Total** | **60** | — | — | — |

> The four security conditions that are not in the security-regression bucket remain attached to their functional owners: **B-21** → TC-606 (E2E API) and **B-16** → TC-207 (E2E API). Together the six open conditions (C2, B-19, B-20, B-21, B-22, B-16) are therefore covered by TC-207 and TC-603…TC-607.

### Summary by status

| Status | Count | Meaning in this STC |
|--------|-------|---------------------|
| PASS | 48 | Matched the canonical approved evidence or the independently re-executed read-only/build-only gate |
| NOT EXECUTED (write-gated) | 3 | Defined but deliberately not run because the action writes UAT data |
| DEFERRED | 2 | Outside Wave 0' by design (HTTP half of AC-B.12) |
| BLOCKED (stale instance — B-5) | 1 | Requires a fresh backend build; the current instance returned 404 |
| CARRIED TO WAVE 1-2 | 6 | Planned security-regression cases for the six open conditions; not signed |

> **Status discipline:** PASS is never assigned from source inspection alone. A canonical artefact must exist and a shipped mechanism may be cited only when the approved TEST-REPORT records an executed real-engine test. Write-gated, deferred and carried cases remain open.

---

## 1. Functional Test Cases — Happy Path

### TC-001: Governed migration preserves complete accounting

| Field | Value |
|-------|-------|
| **ID** | TC-001 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-01; BR-01; US-1; AC-A.1 |
| **Preconditions** | Canonical UAT artefact is admissible; PostgreSQL 16.13 + pgvector 0.8.2; target sa4e_db_uat. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-01 (scanned=2591; migrated=2010; skipped=581; mismatch=0). |
| **Expected Result** | Migration accounting is complete, every skipped row has a reason, and no row is unaccounted for. |
| **Actual Result / Evidence** | 2591=2010+581+0; skippedByReason.hash_backend_signature_not_comparable=581. Evidence: documents/SA4E-467/evidence/kb-vector-migrate-apply.report.json (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read documents/SA4E-467/evidence/kb-vector-migrate-apply.report.json and extract scanned, migrated, skipped and mismatch. | The four counters are published and the artefact identifies sa4e_db_uat on PG 16.13/pgvector 0.8.2. |
| 2 | Assert scanned=2591, migrated=2010, skipped=581, mismatch=0. | The measured counters equal the charter values. |
| 3 | Assert 2591=2010+581+0 and inspect skippedByReason. | The accounting identity holds and all 581 skips have the concrete reason hash_backend_signature_not_comparable. |

**Postconditions:** No row is deleted or unclassified; canonical evidence remains read-only.

---

### TC-002: Migrated rows carry the full provenance set

| Field | Value |
|-------|-------|
| **ID** | TC-002 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-01; BR-02; US-1; AC-A.1 |
| **Preconditions** | The 2010 comparable rows are migrated in the canonical UAT run. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-02 (model=Xenova/paraphrase-multilingual-MiniLM-L12-v2; dimensions=384). |
| **Expected Result** | Every migrated row is governed by model, dimension, hash, backend, source and provenance metadata. |
| **Actual Result / Evidence** | Verify checks V-3/V-2/V-9 passed; final corpus has 2835 searchable rows, 0 stale, 1 distinct model. Evidence: documents/SA4E-467/evidence/kb-vector-verify.report.json (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Inspect the migration writer and the canonical report for model, dimensions, content_hash, backend_kind, needs_reindex, source and provenance_source. | Every mandatory provenance field is populated for migrated rows. |
| 2 | Check the verify artefact V-3, V-2 and V-9. | No searchable row has an empty hash, null model/dimensions, a non-384 dimension or a second model. |
| 3 | Check the UAT provenance split. | The 2010 comparable rows remain distinguishable from the 581 quarantined and 244 live_onnx rows. |

**Postconditions:** The corpus can be audited by provenance without mutating rows.

---

### TC-003: Final corpus contains one searchable vector space

| Field | Value |
|-------|-------|
| **ID** | TC-003 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-01; BR-03; US-1; AC-A.1b |
| **Preconditions** | The canonical verify run completed on UAT after cleanup. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-03 (total=2835; with_embedding=2835; stale=0; hash_in_onnx=0; distinct_models=1). |
| **Expected Result** | The corpus is homogeneous: 2835 searchable rows, 0 stale, 0 hash rows in ONNX, 1 model. |
| **Actual Result / Evidence** | V-1/V-1b/V-1c/V-1d/V-9 passed with 2835/2835/0/0/1; failed=[] and notMeasured=[]. Evidence: documents/SA4E-467/evidence/kb-vector-verify.report.json (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read the vectors block and checks V-1, V-1b, V-1c, V-1d and V-9 from the canonical verify artefact. | All one-space checks are present and passed. |
| 2 | Assert total_rows=with_embedding=searchable=2835 and stale=0. | The entire corpus is searchable and no row is quarantined. |
| 3 | Assert hash_in_onnx=0 and distinct_models=1. | No hash vector is stored in the ONNX column and the corpus has one model space. |

**Postconditions:** ANN and exact scan operate over one comparable space.

---

### TC-004: Non-comparable hash backend is quarantined, counted and re-embedded

| Field | Value |
|-------|-------|
| **ID** | TC-004 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-01; BR-06; BR-08; US-1; AC-A.7 |
| **Preconditions** | The legacy population contains 581 hash-backend rows and no dimension mismatch. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-04 (skip_reason=hash_backend_signature_not_comparable). |
| **Expected Result** | Non-comparable rows are skipped and logged, not written into a mixed vector space. |
| **Actual Result / Evidence** | 581 skipped with hash_backend_signature_not_comparable; later 581 re-embedded; final hash_in_onnx=0 and stale=0. Evidence: documents/SA4E-467/evidence/kb-vector-migrate-apply.report.json + kb-vector-verify.report.json (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read skippedByReason in the migration artefact. | All 581 non-comparable rows are counted under one concrete reason. |
| 2 | Read the verify artefact V-1d and V-1c. | Final hash_in_onnx=0 and stale=0. |
| 3 | Inspect the quarantine/re-embed path and the model-space guard suites. | A non-comparable row is quarantined and later re-embedded; it is never silently accepted. |

**Postconditions:** All skipped rows remain observable and the final space is homogeneous.

---

### TC-005: Drain the 467-owned VECTOR_EMBEDDING backlog

| Field | Value |
|-------|-------|
| **ID** | TC-005 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-01; BR-07; US-1; AC-A.2 |
| **Preconditions** | The 467 queue contains 244 candidates; the 468 runner excludes VECTOR_EMBEDDING. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-05 (candidates=244; provenance_source=live_onnx=244). |
| **Expected Result** | The 244 vector tasks are drained by 467, remain attributable and are never claimed by 468. |
| **Actual Result / Evidence** | PLAN candidates=244; UAT split=2010 legacy + 581 quarantined + 244 live_onnx; 468 excludes VECTOR_EMBEDDING. Evidence: documents/SA4E-467/evidence/kb-vector-drain-plan.report.json (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read the 467 drain PLAN artefact. | candidates=244 and the plan is explicitly read-only. |
| 2 | Compare the UAT provenance split. | 244 rows are attributed to live_onnx and belong to the 467 drain. |
| 3 | Inspect BACKLOG_TASK_TYPES in backlog-drain.ts. | VECTOR_EMBEDDING is not an 468 drain target. |

**Postconditions:** The shared queue ownership boundary remains intact.

---

### TC-006: Real JOIN query shape reads the HNSW index

| Field | Value |
|-------|-------|
| **ID** | TC-006 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-02; BR-10; US-2; AC-A.3; C-A.3-1…4 |
| **Preconditions** | The admissible benchmark corpus has 14835 searchable rows. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-06 (usesIndex=true; usesSeqScan=false; hasJoin=true). |
| **Expected Result** | The production-shaped JOIN uses idx_kv_embedding_hnsw on the >=10000 corpus, not a sequential vector scan. |
| **Actual Result / Evidence** | realShapeVerdict passed: corpusAtLeast10k=true, hasJoin=true, usesIndex=true, usesSeqScan=false. Evidence: documents/SA4E-467/evidence/kb-vector-real-shape-explain.report.json (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read kb-vector-real-shape-explain.report.json and the realShapeVerdict. | hasJoin=true, usesIndex=true and usesSeqScan=false are published. |
| 2 | Inspect indexNames. | idx_kv_embedding_hnsw and knowledge_entries_pkey are the plan indexes. |
| 3 | Compare the ANN and exact arms. | ANN uses the HNSW index; the forced exact arm uses Seq Scan over the same corpus. |

**Postconditions:** The ANN proof is tied to the actual query shape rather than a synthetic index-only probe.

---

### TC-007: p95 speed-up satisfies both co-primary benchmark gates

| Field | Value |
|-------|-------|
| **ID** | TC-007 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-02; BR-11; BR-15; US-2; AC-A.4 |
| **Preconditions** | The benchmark artefact is non-provisional, staleRows=0 and uses ONNX-only vectors. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-07 (corpus=14835; ratio_net=9.98; CI lower=8.57; ratio_server=19.14). |
| **Expected Result** | ratio_net >=5 with CI lower >=4 and ratio_server >=5 on a corpus of at least 10000. |
| **Actual Result / Evidence** | ratio_net=9.98, CI lower=8.57, ratio_server=19.14, searchableRows=14835, gates.passed=true. Evidence: documents/SA4E-467/evidence/kb-vector-benchmark-apply.report.json (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read the benchmark gates and verdict. | gates.passed=true, provisional=false and staleRows=0. |
| 2 | Assert ratio_net=9.98 >= 5 and bootstrap95CI.lower=8.57 >= 4. | The client-side net ratio and its confidence lower bound pass. |
| 3 | Assert ratio_server=19.14 >= 5 and server.coPrimary=true. | The server-side co-primary ratio passes and the engine is PG 16.13/pgvector 0.8.2. |

**Postconditions:** The benchmark is admissible and is not re-executed because it writes the corpus.

---

### TC-008: ANN recall@10 remains at least 0.95

| Field | Value |
|-------|-------|
| **ID** | TC-008 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-02; BR-12; US-2; AC-A.5 |
| **Preconditions** | The exact-scan ground truth contains 200 held-out queries over the 14835-row corpus. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-08 (ef_search=80; recall@10=0.988). |
| **Expected Result** | The selected ANN arm reaches recall@10 >=0.95 against the exact-scan ground truth. |
| **Actual Result / Evidence** | recall@10=0.988 at ef_search=80 over 200 exact-scan queries. Evidence: documents/SA4E-467/evidence/kb-vector-benchmark-apply.report.json (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read recall.sweep and perQueryRecallStats from the canonical benchmark. | count=200, min=0.8, p5=0.9, p50=1 and mean=0.988 are published. |
| 2 | Inspect the selected ef_search=80 arm. | recallAt10=0.988 and ratioNet=9.98; the exact arm is proven to use Seq Scan. |
| 3 | Confirm staleRows=0 and hashRowsInOnnxColumn=0. | The recall metric is measured only on comparable ONNX vectors. |

**Postconditions:** Quality acceptance is recorded without re-running the benchmark write.

---

### TC-009: ANN unavailability degrades to a visible exact-scan fallback

| Field | Value |
|-------|-------|
| **ID** | TC-009 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-02; BR-13; US-2; AC-A.6 |
| **Preconditions** | The real SQLite/Hono integration branch has no pgvector dependency. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-09 (mode=exact_scan_fallback; degraded_total published). |
| **Expected Result** | When ANN is unavailable the path degrades gracefully and exposes the warning on health. |
| **Actual Result / Evidence** | G-1 passed 254/254 with 0 skipped; the SQLite exact-scan fallback test is green. Evidence: documents/SA4E-467/evidence/kb-vector-suite-467.report.json (commit ac3b0db8); C:\Users\ASUS\AppData\Local\Temp\opencode\kb-vector-suite-467.report.json |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run the ticket-owned G-1 suite with KB_VECTOR_EVIDENCE_DIR redirected to TEMP. | The SQLite fallback test executes in the real route stack. |
| 2 | Inspect the health payload from that test. | mode=exact_scan_fallback, degraded_total and skipped counters are visible. |
| 3 | Confirm the route does not fail silently. | The request returns 200 with the envelope and an explicit degraded mode. |

**Postconditions:** No production or UAT write occurs; fallback state is observable.

---

### TC-010: SQLite preserves logical search parity

| Field | Value |
|-------|-------|
| **ID** | TC-010 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-02; BR-14; US-2; AC-A.9 |
| **Preconditions** | The real SQLite schema and Hono route factory are used; the PG corpus is the reference. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-10 (same top-k set; 1e-6 tie tolerance). |
| **Expected Result** | SQLite has the same logical behaviour and top-k set without depending on pgvector. |
| **Actual Result / Evidence** | The real-SQLite integration suite is green in G-1; drift payload assertion is green after C-1. Evidence: documents/SA4E-467/evidence/kb-vector-suite-467.report.json (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run G-1 so the real-SQLite integration test executes. | The SQLite suite runs with the real adapter and route factory. |
| 2 | Compare the SQLite response envelope, provenance counters and top-k set with the PG contract. | Columns, semantics and the top-k set match; deterministic tie-break is entry_id ASC. |
| 3 | Check the fallback mode and envelope. | Both endpoints are mounted and return the {data,error} shape. |

**Postconditions:** Local and prod-parity branches remain logically aligned.

---

### TC-011: Every failed task receives an actionable classification

| Field | Value |
|-------|-------|
| **ID** | TC-011 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-03; BR-18; US-3; AC-B.1 |
| **Preconditions** | UAT contains 15372 FAILED rows; 70 rows already carry error_class and 15302 are classified on read. |
| **Test Data** | test-data/backlog-error-classes.csv — BEC-01…BEC-04 (context_overflow=14886; duplicate_live=49; symbol_not_found=20; invalid_utf8=1). |
| **Expected Result** | Every FAILED row receives a reproducible class and actionable verdict. |
| **Actual Result / Evidence** | Persisted classes cover 70 rows and on-read classification covers the remaining 15302; the approved report records the mechanism as signed. Evidence: documents/SA4E-467/TEST-REPORT.md §5; backend/src/modules/memory/task-queue/dead-letter.ts |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read the persisted UAT class split in the approved report. | 70 rows carry error_class: duplicate_live 49, symbol_not_found 20, invalid_utf8 1. |
| 2 | Inspect decideDeadLetter and the on-read histogram. | Every failed error maps to a class, action and reason; 15302 null-class rows are classified on read. |
| 3 | Compare the code taxonomy with the BRD business classes. | Transient classes have retry_with_backoff; terminal classes have dead_letter; no class is silent. |

**Postconditions:** No row is deleted merely because its class is unknown.

---

### TC-012: Dead-lettering retains the failed row

| Field | Value |
|-------|-------|
| **ID** | TC-012 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-03; BR-20; BR-22; US-3; AC-B.3; AC-B.6 |
| **Preconditions** | The canonical UAT snapshot contains 70 dead-lettered rows. |
| **Test Data** | test-data/backlog-error-classes.csv — BEC-02 (duplicate_live=49; terminal=true). |
| **Expected Result** | Terminal failures remain as FAILED + dead_lettered_at; no failure row is deleted. |
| **Actual Result / Evidence** | 0 DELETE statements; 70 rows retained; dead_lettered_at is the terminal marker. Evidence: documents/SA4E-467/TEST-REPORT.md §5; backend/src/modules/memory/task-queue/dead-letter.ts |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Search every backend/scripts/kb-backlog/**/*.mjs file for DELETE FROM. | The enrichment path contains 0 DELETE FROM statements. |
| 2 | Inspect markDeadLettered. | The SQL is one UPDATE: status stays FAILED, dead_lettered_at is set, error_class is stored and next_attempt_at is cleared. |
| 3 | Read the UAT dead-letter split. | All 70 terminal rows remain present (49/20/1); completed_at is not the terminal marker. |

**Postconditions:** Business data remains auditable and outside retry paths.

---

### TC-013: Backoff is exponential, jittered, clamped and persisted

| Field | Value |
|-------|-------|
| **ID** | TC-013 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-03; BR-21; US-3; AC-B.5 |
| **Preconditions** | Migration 009 is applied on UAT; next_attempt_at and its partial index exist. |
| **Test Data** | test-data/backlog-error-classes.csv — BEC-03 (symbol_not_found=20 persisted; 49 live rows in a backoff window). |
| **Expected Result** | Retries use a persisted real backoff with delay, jitter, clamp and a 30-second rate-limit floor. |
| **Actual Result / Evidence** | Curve and claim gate are shipped; the canonical report records 49 live rows in a backoff window. Evidence: documents/SA4E-467/TEST-REPORT.md §5; backend/src/modules/memory/task-queue/backoff.ts |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read computeBackoffMs in backoff.ts. | base=5000 ms, jitter=±20%, final clamp=1000..900000 ms and rate-limit floor=30000 ms are implemented. |
| 2 | Inspect the UAT schema and index. | next_attempt_at exists and idx_pending_tasks_next_attempt filters status=PENDING. |
| 3 | Read the live backoff-window count. | 49 rows are currently outside the claim window until next_attempt_at. |

**Postconditions:** A failed provider is not hammered and the schedule survives restart.

---

### TC-014: Bounded drain runner manages the queue without calling an LLM

| Field | Value |
|-------|-------|
| **ID** | TC-014 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-03; BR-19; BR-23; BR-24; BR-25; US-3; AC-B.2; AC-B.7; AC-B.8 |
| **Preconditions** | The runner targets only TAG_ENRICHMENT and CODE_ENRICHMENT; the overflow knob is OFF. |
| **Test Data** | test-data/backlog-error-classes.csv — BEC-04; test-data/backlog-task-ownership.csv — BTO-09. |
| **Expected Result** | The runner manages only the queue, is bounded and resumable, performs 0 LLM calls and preserves 467 ownership. |
| **Actual Result / Evidence** | Approved evidence records 0 LLM calls and 154 actionable rows; AC-B.2 is explicitly signed at mechanism level only. Evidence: documents/KB-RAG-PIPELINE/RUN-LOG.md:2863; documents/SA4E-467/TEST-REPORT.md §5 |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Inspect planBacklogDrain/runBacklogDrain and BACKLOG_TASK_TYPES. | The runner re-queues/dead-letters/reports only; it never claims a batch or dispatches an LLM. |
| 2 | Read the read-only PLAN proof. | scanned=15040, skippedContextOverflow=14886, actionable=154 and 0 LLM calls. |
| 3 | Check the task-type filter. | VECTOR_EMBEDDING is excluded from 468; the 467-owned queue remains untouched. |

**Postconditions:** The 14886 overflow rows remain queued; no worker outcome is claimed.

---

### TC-015: include_worker_findings defaults to the old visibility behaviour

| Field | Value |
|-------|-------|
| **ID** | TC-015 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-04; BR-26; BR-28; US-4; AC-B.10 |
| **Preconditions** | The flag is shipped at commit 09b1c7a7; the dispatcher validates before querying. |
| **Test Data** | test-data/backlog-task-ownership.csv — BTO-04 (WORKER_FINDING; opt-in visibility only). |
| **Expected Result** | The flag is opt-in, defaults to false and is validated fail-closed before SQL. |
| **Actual Result / Evidence** | Approved evidence records 17/17 protecting tests; default false and dispatcher gate are shipped. Evidence: documents/SA4E-467/TEST-REPORT.md §5; backend/src/modules/memory/dispatchers/search.ts |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call mem_search without include_worker_findings. | The request behaves exactly as before and does not broaden the type scope. |
| 2 | Inspect parseSearchFilters and the dispatcher gate. | The default is false and the gate runs before any query is built. |
| 3 | Run IncludeWorkerFindings.unit.test.ts and IncludeWorkerFindings.it.test.ts. | The 17 protecting tests pass on the current build. |

**Postconditions:** Legacy search visibility is unchanged when the flag is absent.

---

### TC-016: Session isolation is not relaxed by worker-findings visibility

| Field | Value |
|-------|-------|
| **ID** | TC-016 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-04; BR-27; BR-28; BR-29; US-4; AC-B.11 |
| **Preconditions** | Two session prefixes and one prefix-less request are available in the real-engine fixture. |
| **Test Data** | test-data/backlog-task-ownership.csv — BTO-03 and BTO-06. |
| **Expected Result** | Visibility can be widened only within the existing project/session isolation boundary. |
| **Actual Result / Evidence** | The approved report records the IM-3 leak test and the escaped ANDed LIKE as passing mechanism evidence. Evidence: documents/SA4E-467/TEST-REPORT.md §5; backend/src/modules/memory/search-filters.ts |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Request session A with a valid session-shaped prefix. | Only session A rows are returned. |
| 2 | Request session B with the same flag. | Only session B rows are returned; no cross-session row appears. |
| 3 | Inspect the escaped ANDed source predicate and the IM-3 leak test. | The project/session scope is ANDed, escaped and never replaced; WORKER_TASK remains excluded. |

**Postconditions:** No tenant or session boundary is relaxed.

---

### TC-017: Schema-enforced dedupe removes duplicate live groups

| Field | Value |
|-------|-------|
| **ID** | TC-017 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-05; BR-31; BR-32; BR-33; US-5; AC-B.4 |
| **Preconditions** | Migration 009 and the R7 hash batch have been applied to UAT. |
| **Test Data** | test-data/backlog-task-ownership.csv — BTO-01; test-data/vector-migration-cases.csv — VMC-03. |
| **Expected Result** | The canonical dedupe key is enforced by the schema and duplicate live groups are zero on the hashed population. |
| **Actual Result / Evidence** | 8666 hashed live rows; 0 duplicate groups; the canonical partial unique definition is re-verified. Evidence: documents/SA4E-467/TEST-REPORT.md §5; documents/SA4E-468/TDD.md §7.4.5 |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Inspect pg_indexes and information_schema on UAT read-only. | The partial unique index is UNIQUE(entry_id,task_type,content_hash) WHERE content_hash<>'' AND status IN ('PENDING','PROCESSING'). |
| 2 | Count hashed live rows and duplicate groups. | 8666 live rows carry a hash and duplicate live groups=0 on that population. |
| 3 | Read the R7 scope and global residual. | The canonical residual is 712 globally and is documented as D28; it is not attributed to 467. |

**Postconditions:** The global residual remains an explicit deviation, not a silent pass.

---

### TC-018: Read-only backlog metrics CLI publishes the queue snapshot

| Field | Value |
|-------|-------|
| **ID** | TC-018 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-06; BR-30; US-4; AC-B.12 (CLI half) |
| **Preconditions** | Target sa4e_db_uat; KB_BACKLOG_MODE is absent or PLAN; KB_BACKLOG_EVIDENCE_DIR points to TEMP. |
| **Test Data** | test-data/cli-safety-matrix.csv — CSM-01 (target=sa4e_db_uat; verification=PLAN). |
| **Expected Result** | The CLI publishes a deterministic read-only snapshot and never mutates the queue. |
| **Actual Result / Evidence** | Read-only run at 2026-12-18T05:12:03.192Z: mode=PLAN, PENDING=9134, FAILED=15372, dead-lettered=70. Evidence: documents/SA4E-467/TEST-REPORT.md §5; backend/scripts/kb-backlog/backlog-metrics.mjs |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run KB_BACKLOG_TARGET_DB=sa4e_db_uat npm run kb:backlog:metrics from backend/. | The command exits 0 and prints mode=PLAN without a write signal. |
| 2 | Inspect queue.byStatus and failedByErrorClass. | PENDING=9134, PROCESSING=0, COMPLETED=83249, FAILED=15372 and the class histogram are published. |
| 3 | Compare failedNonTerminal and failedDeadLettered. | 15302 rows are non-terminal; 70 are dead-lettered and retained. |

**Postconditions:** No row status, class, hash or timestamp changes.

---

## 2. Functional Test Cases — Alternative Flows

### TC-100: Text drift is measured over the pinned population and never blocks

| Field | Value |
|-------|-------|
| **ID** | TC-100 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-01; BR-05; US-1; AC-A.1c |
| **Preconditions** | The canonical drift artefact was produced after re-embedding the pinned 2010-row population. |
| **Test Data** | test-data/drift-percentile-fixtures.csv — DPF-01 (drifted=839; r_pop=0.4174; p05_pop=0.362802; p50_pop=0.994678). |
| **Expected Result** | Drift is measured across the whole pinned population, reported, and does not block migration or benchmark acceptance. |
| **Actual Result / Evidence** | 839/2010=0.4174; p05=0.362802; p50=0.994678; V-6′ passed and drift did not block. Evidence: documents/SA4E-467/evidence/kb-vector-drift.json (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read kb-vector-drift.json. | population=2010, threshold=0.95, drifted=839 and driftedRate=0.4174 are published. |
| 2 | Assert the population filter and recipe. | populationRows=2010, populationSource=legacy_bytea_converted and recipe=summary_content_4000. |
| 3 | Check the V-6′ result and the migration verdict. | V-6′ passes; the drift value is reporting-only and does not enter failed[] or block AC-A.1/A.4/A.5. |

**Postconditions:** The drift baseline is published for future re-ingest work.

---

### TC-101: Quarantined hash rows are re-embedded into the same model space

| Field | Value |
|-------|-------|
| **ID** | TC-101 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-01; BR-06; US-1; AC-A.1b; AC-A.7 |
| **Preconditions** | 581 rows were initially quarantined with needs_reindex=true. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-11 (onnx_reembed=581; hash_in_onnx=0). |
| **Expected Result** | Quarantined rows become visible again in one space instead of remaining invisible. |
| **Actual Result / Evidence** | 581 quarantined rows were re-embedded; final stale=0 and hash_in_onnx=0. Evidence: documents/SA4E-467/evidence/kb-vector-verify.report.json (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read the migration report skippedByReason. | 581 hash-backend rows were skipped with a concrete reason. |
| 2 | Read the final verify counters. | needs_reindex/stale=0 and hash_in_onnx=0. |
| 3 | Confirm reembeddedRows in the drift/verify evidence. | The 581 quarantined rows were re-embedded into the 384-dimension ONNX space. |

**Postconditions:** The corpus remains governed by one model/dimension contract.

---

### TC-102: Re-applying the migration is idempotent

| Field | Value |
|-------|-------|
| **ID** | TC-102 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-01; BR-09; US-1; AC-A.8 |
| **Preconditions** | The scoped rollback drill restored the 2591-row source before re-apply. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-12 (same 2591/2010/581/0 counters). |
| **Expected Result** | Running migration twice changes no row, no checksum and no error state. |
| **Actual Result / Evidence** | The canonical re-apply log records the same 2591/2010/581/0 result and unchanged checksum. Evidence: documents/SA4E-467/evidence/kb-vector-migrate-reapply-after-rollback.log + kb-vector-rollback-drill-d2a.json (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read the re-apply log after the rollback drill. | The second run reports the same scanned/migrated/skipped/mismatch counters. |
| 2 | Compare the checksum pair. | No new checksum or row is produced. |
| 3 | Check the rollback drill state. | The fake live_onnx row is preserved and the UAT returns to the expected 2591-row pre-migration state. |

**Postconditions:** No duplicate or corrupt row is introduced.

---

### TC-103: Exact-scan fallback is an intentional alternative to ANN

| Field | Value |
|-------|-------|
| **ID** | TC-103 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-02; BR-13; US-2; AC-A.6 |
| **Preconditions** | The SQLite engine has no ANN index and must answer with the exact-scan branch. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-13 (mode=exact_scan_fallback). |
| **Expected Result** | The non-pgvector branch is a supported, visible alternative with logical parity. |
| **Actual Result / Evidence** | G-1 includes the green SQLite fallback case; no silent degradation is reported. Evidence: documents/SA4E-467/evidence/kb-vector-suite-467.report.json (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run the G-1 real-SQLite integration case. | The request completes without a pgvector dependency. |
| 2 | Inspect the health response. | mode=exact_scan_fallback and the degraded counters are visible. |
| 3 | Compare results with the PG contract. | The envelope, provenance fields and top-k semantics remain compatible. |

**Postconditions:** The fallback remains observable for operators.

---

### TC-104: Drain budget is explicit and bounded

| Field | Value |
|-------|-------|
| **ID** | TC-104 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-03; BR-25; US-3; AC-B.7 |
| **Preconditions** | The drain PLAN is invoked with an explicit limit; no apply signal is present. |
| **Test Data** | test-data/cli-safety-matrix.csv — CSM-02 (limit=500; PLAN). |
| **Expected Result** | A mutating runner is preceded by a reviewable bounded PLAN and cannot exceed its declared budget. |
| **Actual Result / Evidence** | The shipped runner defaults to 500 and is bounded/resumable; PLAN remains the gate before APPLY. Evidence: backend/src/modules/memory/task-queue/__tests__/backlog-drain.test.ts; backend/src/modules/memory/task-queue/backlog-drain.ts |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run the drain scope/budget unit tests. | Explicit positive limits are accepted and the default is 500. |
| 2 | Invoke the PLAN path with a bounded limit. | The report candidate count never exceeds the declared limit. |
| 3 | Inspect the loop/resume structure. | The pass loop is resumable and stops when no candidate remains. |

**Postconditions:** No queue row is changed in PLAN mode.

---

### TC-105: Context-overflow knob OFF skips overflow work and issues no LLM call

| Field | Value |
|-------|-------|
| **ID** | TC-105 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-03; BR-19; US-3; AC-B.2 |
| **Preconditions** | KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW is absent/OFF and project 3e268111b055 is measured read-only. |
| **Test Data** | test-data/backlog-error-classes.csv — BEC-05; test-data/backlog-task-ownership.csv — BTO-09 (network=91; provider_5xx=53; symbol_not_found=10 actionable). |
| **Expected Result** | The safe default prevents overflow work, dispatches no LLM and does not drop the rows. |
| **Actual Result / Evidence** | 14886 skipped, 154 actionable, 0 LLM calls; AC-B.2 remains mechanism-level only. Evidence: documents/KB-RAG-PIPELINE/RUN-LOG.md:2863 |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read the PLAN proof for project 3e268111b055. | scanned=15040 and skippedContextOverflow=14886. |
| 2 | Inspect the actionable split. | 154 rows remain actionable: 91 network + 53 provider_5xx + 10 symbol_not_found. |
| 3 | Check the LLM counter and queue state. | 0 LLM calls were made and the 14886 overflow rows were not re-queued. |

**Postconditions:** The overflow backlog remains visible and open for worker UAT in Wave 1.

---

### TC-106: Unpersisted failures are classified on read

| Field | Value |
|-------|-------|
| **ID** | TC-106 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-03; BR-18; US-3; AC-B.1 |
| **Preconditions** | 15302 FAILED UAT rows still have error_class IS NULL. |
| **Test Data** | test-data/backlog-error-classes.csv — BEC-06 (provider_5xx=53; on-read histogram). |
| **Expected Result** | Classification is available for every failure even when the legacy row lacks error_class. |
| **Actual Result / Evidence** | 15302 rows are classified on read; the read-only metrics CLI exposes the histogram. Evidence: documents/SA4E-467/TEST-REPORT.md §5; backend/src/modules/memory/task-queue/backlog-metrics.ts |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read the UAT persisted/on-read split. | 15302 failures have no persisted class but are included in the read-only histogram. |
| 2 | Inspect collectBacklogMetrics classification. | The on-read classifier derives the same class/action/reason contract from raw error text. |
| 3 | Compare the result with persisted rows. | The 70 persisted rows and 15302 on-read rows are both represented without rewriting them. |

**Postconditions:** No legacy row is rewritten by the read-only metrics command.

---

### TC-107: Opt-in worker findings requires a valid session prefix

| Field | Value |
|-------|-------|
| **ID** | TC-107 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-04; BR-26; BR-27; BR-28; US-4; AC-B.10 |
| **Preconditions** | include_worker_findings=true and source_prefix is supplied through the exposed boundary. |
| **Test Data** | test-data/backlog-task-ownership.csv — BTO-05 (mandatory session-shaped prefix). |
| **Expected Result** | Opting in works only with a mandatory session-shaped prefix and never broadens the project scope. |
| **Actual Result / Evidence** | The shipped validation and 17 protecting tests enforce the flag/default/prefix contract. Evidence: documents/SA4E-467/TEST-REPORT.md §5; backend/src/modules/memory/search-filters.ts |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call the search dispatcher with flag=true and a valid session prefix. | The request is accepted and stays inside the project/session scope. |
| 2 | Call it with a prefix-less value. | The request is rejected before SQL is built. |
| 3 | Inspect the type predicate. | Only the opted-in worker-findings type is included and WORKER_TASK remains excluded. |

**Postconditions:** No unscope expansion is possible.

---

### TC-108: Empty content hash never acts as a dedupe key

| Field | Value |
|-------|-------|
| **ID** | TC-108 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-05; BR-31; BR-32; US-5; AC-B.4 |
| **Preconditions** | Migration 009 is present; the partial index definition is available read-only. |
| **Test Data** | test-data/backlog-task-ownership.csv — BTO-02 (CODE_ENRICHMENT with canonical hash key). |
| **Expected Result** | The schema blocks duplicates only for a meaningful non-empty canonical hash. |
| **Actual Result / Evidence** | The re-verified index has the exact predicate UNIQUE(entry_id,task_type,content_hash) WHERE content_hash<>'' AND status IN ('PENDING','PROCESSING'). Evidence: documents/SA4E-467/TEST-REPORT.md §5; backend/src/modules/memory/migrations/009-pending-task-backlog-ddl.ts |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Inspect the partial unique index definition. | The predicate excludes content_hash=''. |
| 2 | Inspect the key columns. | The key is entry_id + task_type + content_hash. |
| 3 | Review the R7 hash population. | Only rows with a canonical non-empty hash participate; the empty-hash population is handled separately. |

**Postconditions:** Legacy empty-hash rows are not falsely collapsed.

---

### TC-109: Global dedupe residual and R7 23505 proof are not re-executed

| Field | Value |
|-------|-------|
| **ID** | TC-109 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-05; BR-34; BR-35; US-5; AC-B.13.2; AC-B.13.3 |
| **Preconditions** | The R7 transcript and index are committed; any re-derivation or failing INSERT requires a write. |
| **Test Data** | test-data/backlog-error-classes.csv — BEC-09 (context_overflow=14886; global residual=712 documented in TDD). |
| **Expected Result** | The prior proof is cited without pretending that this round re-executed a write. |
| **Actual Result / Evidence** | NOT EXECUTED (write-gated). The TDD transcript and re-verified index are retained; AC-B.13.2/13.3 residuals remain open. Evidence: documents/SA4E-468/TDD.md §7.4.5; documents/SA4E-467/TEST-REPORT.md §5 |
| **Status** | NOT EXECUTED (write-gated) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read the committed TDD §7.4.5 transcript. | It records the 23505 unique-violation proof inside a rolled-back transaction and the row-count invariant 110590 -> 110590. |
| 2 | Read the canonical live index probe. | The index and 0 duplicate groups are re-verified; the global residual 712 is documented. |
| 3 | Do not re-run R7, hash:apply or the failing INSERT. | No write is performed in this QA round and the two residuals remain explicitly not re-executed. |

**Postconditions:** UAT data is unchanged; the residual remains a declared deviation.

---

## 3. Functional Test Cases — Exception/Error Flows

### TC-200: APPLY is refused when the write flag is missing

| Field | Value |
|-------|-------|
| **ID** | TC-200 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-01; BR-25; US-1; AC-A.1; I-09; KB_VECTOR_WRITE_NOT_ALLOWED |
| **Preconditions** | Target UAT and a verified backup exist; KB_VECTOR_ALLOW_WRITE is absent. |
| **Test Data** | test-data/cli-safety-matrix.csv — CSM-03 (required KB_VECTOR_ALLOW_WRITE=1). |
| **Expected Result** | A missing explicit write permission refuses with a machine-readable code and zero writes. |
| **Actual Result / Evidence** | The canonical refusal log records KB_VECTOR_WRITE_NOT_ALLOWED with zero writes. Evidence: documents/SA4E-467/evidence/kb-vector-migrate-apply-refused-no-write.log (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke the migrate PLAN/APPLY guard with KB_VECTOR_ALLOW_WRITE absent. | The command refuses before opening a write transaction. |
| 2 | Inspect stderr and exit code. | stderr contains KB_VECTOR_WRITE_NOT_ALLOWED and exit code=2. |
| 3 | Compare the UAT state before and after. | No row, checksum or schema object changes. |

**Postconditions:** The UAT corpus and checksums are unchanged.

---

### TC-201: APPLY is refused when backup verification is absent

| Field | Value |
|-------|-------|
| **ID** | TC-201 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-01; BR-25; US-1; AC-A.1; I-09; KB_VECTOR_BACKUP_NOT_VERIFIED |
| **Preconditions** | Target UAT and write permission exist; KB_VECTOR_BACKUP_VERIFIED is absent. |
| **Test Data** | test-data/cli-safety-matrix.csv — CSM-04 (required KB_VECTOR_BACKUP_VERIFIED=1). |
| **Expected Result** | APPLY requires a verified backup and refuses with zero writes when it is absent. |
| **Actual Result / Evidence** | The canonical refusal log records KB_VECTOR_BACKUP_NOT_VERIFIED with zero writes. Evidence: documents/SA4E-467/evidence/kb-vector-migrate-apply-refused-no-backup.log (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke the migrate guard with the write flag set but backup verification absent. | The command refuses before any migration transaction. |
| 2 | Inspect stderr and exit code. | stderr contains KB_VECTOR_BACKUP_NOT_VERIFIED and exit code=2. |
| 3 | Verify the backup/migration state. | No migration is applied and no backup evidence is fabricated. |

**Postconditions:** The migration remains unapplied.

---

### TC-202: Prod is refused without the explicit prod permission

| Field | Value |
|-------|-------|
| **ID** | TC-202 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-01; BR-25; US-1; AC-A.1; I-09; KB_VECTOR_PROD_NOT_ALLOWED |
| **Preconditions** | Target is prod; KB_VECTOR_ALLOW_PROD is absent. |
| **Test Data** | test-data/cli-safety-matrix.csv — CSM-05 (required KB_VECTOR_ALLOW_PROD=1). |
| **Expected Result** | A prod target is denied by default and cannot be written without explicit permission. |
| **Actual Result / Evidence** | The canonical refusal log records KB_VECTOR_PROD_NOT_ALLOWED; the read-only G-0 probe observed 0 rows/6 columns/0 HNSW. Evidence: documents/SA4E-467/evidence/kb-vector-migrate-apply-refused-prod-not-allowed.log + kb-vector-prod-readonly.log (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke the prod target in a guarded command with KB_VECTOR_ALLOW_PROD absent. | The command refuses before connecting for a write. |
| 2 | Inspect stderr and exit code. | stderr contains KB_VECTOR_PROD_NOT_ALLOWED and exit code=2. |
| 3 | Read the canonical prod before/after state. | knowledge_vectors remains 0 rows / 6 legacy columns / 0 HNSW. |

**Postconditions:** Prod contains no 467 vector data and remains read-only.

---

### TC-203: MARK_STALE and REQUEUE_STALE are mutually exclusive

| Field | Value |
|-------|-------|
| **ID** | TC-203 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-01; BR-25; US-1; AC-A.1; I-08; KB_VECTOR_MODE_CONFLICT |
| **Preconditions** | Both KB_VECTOR_MARK_STALE=1 and KB_VECTOR_REQUEUE_STALE=1 are supplied. |
| **Test Data** | test-data/cli-safety-matrix.csv — CSM-06 (not both 1). |
| **Expected Result** | Conflicting sub-modes fail closed with a machine-readable refusal and zero writes. |
| **Actual Result / Evidence** | The canonical refusal log records the mutual-exclusion refusal with zero writes. Evidence: documents/SA4E-467/evidence/kb-vector-migrate-apply-refused-mutual-exclusion.log (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke the migrate guard with both sub-mode flags set to 1. | The command refuses rather than choosing a side. |
| 2 | Inspect stderr and exit code. | stderr states that the sub-modes are mutually exclusive; exit code=2. |
| 3 | Compare the state. | No stale marking or requeue occurs. |

**Postconditions:** Neither optional sub-mode is executed.

---

### TC-204: Invalid DRAIN_SCOPE is refused

| Field | Value |
|-------|-------|
| **ID** | TC-204 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-02; BR-25; US-2; AC-A.2; I-11; KB_VECTOR_DRAIN_SCOPE_INVALID |
| **Preconditions** | The drain scope unit fixture is available; no write signal is present. |
| **Test Data** | test-data/cli-safety-matrix.csv — CSM-07 (allowed scope=all or stale). |
| **Expected Result** | Only the declared all/stale scopes are accepted; an unknown scope is refused. |
| **Actual Result / Evidence** | The drain-scope contract and unit tests enforce the refusal; no write was executed. Evidence: backend/src/modules/memory/vector/__tests__/drain-scope.test.ts |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call resolveDrainScope with KB_VECTOR_DRAIN_SCOPE=everything. | The pure resolver returns ok=false. |
| 2 | Inspect the refusal. | The reason names the invalid value and allowed values and uses KB_VECTOR_DRAIN_SCOPE_INVALID. |
| 3 | Confirm no scope is inferred. | No query is built and no task is selected. |

**Postconditions:** No scope defaulting occurs on invalid input.

---

### TC-205: Invalid drain budget is refused

| Field | Value |
|-------|-------|
| **ID** | TC-205 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-02; BR-25; US-2; AC-A.2; I-11; KB_VECTOR_DRAIN_BUDGET_INVALID |
| **Preconditions** | The drain budget resolver is called with a non-numeric, negative or fractional value, and separately with `scope=stale` + budget `0`. |
| **Test Data** | test-data/cli-safety-matrix.csv — CSM-08 (integer >= 0; `scope=stale` + 0 refused). |
| **Expected Result** | A non-numeric, negative or fractional budget is refused with `KB_VECTOR_DRAIN_BUDGET_INVALID`; a `scope=stale` run with budget `0` is refused because it could never process anything. A budget of `0` for `scope=all` is **accepted** as an explicit no-op and is NOT a refusal. (TDD 467 §8.3 words the flag as "positive integer"; the shipped resolver accepts `>= 0` — see deviation D15.) |
| **Actual Result / Evidence** | The shipped resolver and its unit test enforce exactly this matrix: `'abc'`, `'-1'`, `'1.5'`, `'NaN'`, `'Infinity'` and `scope=stale`+`0` are refused; `scope=all`+`0` is accepted (limit 0). Evidence: backend/src/modules/memory/vector/__tests__/drain-scope.test.ts (executed in G-1: 28 suites / 254 passed / 0 skipped) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call resolveDrainBudget with `KB_VECTOR_LIMIT='abc'`, `'-1'` and `'1.5'` for `scope=all`. | Every invalid value returns `ok=false` with `KB_VECTOR_DRAIN_BUDGET_INVALID`; the reason names the measured value. |
| 2 | Call resolveDrainBudget with `KB_VECTOR_LIMIT='0'` and `scope=stale`. | The call is refused with `KB_VECTOR_DRAIN_BUDGET_INVALID` because a stale run needs a budget > 0. |
| 3 | Call resolveDrainBudget with `KB_VECTOR_LIMIT='0'` and `scope=all`, and with an empty value for both scopes. | `scope=all`+0 is accepted with `limit=0` (an explicit no-op); an empty value falls back to 244 (`all`) and 1000 (`stale`) with `declared=false`. |

**Postconditions:** No candidate batch is selected with an invalid budget.

---

### TC-206: Dimension or model mismatch is skipped and counted

| Field | Value |
|-------|-------|
| **ID** | TC-206 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-01; BR-08; US-1; AC-A.7 |
| **Preconditions** | A real-engine fixture contains one row whose dimensions or model differs from the active space. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-14 (one mismatch; expected_skipped=1; expected_mismatch=0). |
| **Expected Result** | One invalid row cannot take down the query; it is skipped and observable. |
| **Actual Result / Evidence** | The model-space and write-guard suites are green in G-1; canonical skipped counters are published. Evidence: documents/SA4E-467/evidence/kb-vector-suite-467.report.json (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run the model-space path integration test with one mismatched row. | The mismatched row is rejected by the write/read guard. |
| 2 | Inspect the counters. | The mismatch is counted and skipped; it is not written into the mixed space. |
| 3 | Confirm the healthy rows remain searchable. | The query returns valid rows and never fails because of the one mismatch. |

**Postconditions:** No mismatched vector is persisted.

---

### TC-207: Upstream failure must redact the raw error message

| Field | Value |
|-------|-------|
| **ID** | TC-207 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-02; US-2; AC-A.6; FSD I-06; I-07; Security B-16 |
| **Preconditions** | A patched build and deterministic upstream-error fixture are required; neither exists in this wave. |
| **Test Data** | test-data/cli-safety-matrix.csv — CSM-20 (expected redacted message, not raw err.message). |
| **Expected Result** | The API returns a redacted error and never leaks the raw upstream message to the client. |
| **Actual Result / Evidence** | CARRIED TO WAVE 1-2. The current route returns raw err.message; B-16 remains open and this test is not signed. Evidence: documents/SA4E-467/SECURITY-REVIEW.md; documents/SA4E-467/FSD.md I-06/I-07 |
| **Status** | CARRIED TO WAVE 1-2 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Start a fresh backend build that contains the B-16 patch and force GET /api/v1/kb/vector/stats to throw an upstream error. | The route returns the standard INTERNAL_ERROR/500 envelope. |
| 2 | Inspect the response body. | The raw err.message is absent; only a redacted, operator-safe message is returned. |
| 3 | Check the server log separately. | Diagnostic detail may exist in the protected log but not in the client response. |

**Postconditions:** No client-visible raw error is accepted as the final Wave 0' state.

---

### TC-208: Malformed session prefix is rejected before SQL

| Field | Value |
|-------|-------|
| **ID** | TC-208 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-04; BR-27; BR-28; BR-29; US-4; AC-B.11 |
| **Preconditions** | include_worker_findings=true and source_prefix is missing or not session-shaped. |
| **Test Data** | test-data/backlog-task-ownership.csv — BTO-07 (WORKER_VERDICT; escaped ANDed scope). |
| **Expected Result** | A missing or malformed session prefix is rejected before any query, never broadened. |
| **Actual Result / Evidence** | The shipped validator/dispatcher and 17 protecting tests enforce fail-closed behaviour. Evidence: documents/SA4E-467/TEST-REPORT.md §5; backend/src/modules/memory/search-filters.ts |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call validateWorkerFindingsRequest with flag=true and prefix=null. | The validator returns ok=false. |
| 2 | Call it with a prefix that lacks worker-findings/worker-verdicts/temp-kb/<uuid>/ shape. | The request is rejected with a rule-specific message. |
| 3 | Inspect the dispatcher. | No SQL is constructed and the existing session scope is not bypassed. |

**Postconditions:** No cross-session query is possible.

---

### TC-209: Unknown error text falls back to a deterministic retry verdict

| Field | Value |
|-------|-------|
| **ID** | TC-209 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-03; BR-18; US-3; AC-B.1 |
| **Preconditions** | The pure classifier is called with an unrecognised error string. |
| **Test Data** | test-data/backlog-error-classes.csv — BEC-10 (error_class=unknown; terminal=false). |
| **Expected Result** | Unknown failures are not terminal by accident and receive the documented retry verdict. |
| **Actual Result / Evidence** | The pure classifier implements and tests the unknown fallback. Evidence: backend/src/modules/memory/task-queue/__tests__/dead-letter.test.ts |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call decideDeadLetter with a non-matching error text. | The result is errorClass=unknown. |
| 2 | Inspect the action and terminal flag. | action=retry_with_backoff and terminal=false. |
| 3 | Call it again with the same text. | The same verdict is returned; classification is deterministic. |

**Postconditions:** The row remains inspectable and eligible for the normal backoff path.

---

### TC-210: Backlog CLI refuses a wrong target database

| Field | Value |
|-------|-------|
| **ID** | TC-210 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-06; BR-30; US-4; AC-B.12 (CLI half); I-22; KB_BACKLOG_WRONG_DATABASE |
| **Preconditions** | The CLI guard is invoked with a target other than the UAT allow-list and no write signal. |
| **Test Data** | test-data/cli-safety-matrix.csv — CSM-09 (expected KB_BACKLOG_WRONG_DATABASE). |
| **Expected Result** | The backlog CLI accepts only the declared UAT target and refuses other databases with a machine-readable code. |
| **Actual Result / Evidence** | The wrong-database refusal is enforced by the pure target-database guard in `backend/src/modules/memory/task-queue/backlog-cli-contract.ts` and covered by `backend/src/modules/memory/task-queue/__tests__/backlog-cli-contract.test.ts` (cases "REFUSES an unknown database" and "REFUSES a mismatch between the target and the measured database" → `BACKLOG_ERROR_CODES.WRONG_DATABASE`). Supplementary read-only unit run (not part of G-1…G-8, no DB access): `npx vitest run src/modules/memory/task-queue/__tests__/backlog-cli-contract.test.ts` → exit 0, 1 file / 21 tests passed, 2026-12-18. |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke the backlog CLI target guard with an unlisted database. | The command refuses before the queue operation. |
| 2 | Inspect stderr and exit code. | stderr contains KB_BACKLOG_WRONG_DATABASE and exit code=2. |
| 3 | Confirm zero writes. | No queue or schema mutation is attempted. |

**Postconditions:** The unintended database is untouched.

---

### TC-211: HTTP backlog-metrics endpoint remains deferred and unmounted

| Field | Value |
|-------|-------|
| **ID** | TC-211 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-06; BR-30; US-4; AC-B.12 (HTTP half) |
| **Preconditions** | The Wave 0' contract deliberately defers GET /api/v1/enrichment/backlog-metrics until B-21/C5 and B-16 close. |
| **Test Data** | test-data/cli-safety-matrix.csv — CSM-10 (route guard required before mount). |
| **Expected Result** | The endpoint is not exposed inside the auth-exempt prefix and remains explicitly deferred. |
| **Actual Result / Evidence** | DEFERRED by design. The CLI half is signed; the HTTP half has no route caller and no sign-off. Evidence: documents/SA4E-467/FSD.md §3.6; documents/SA4E-467/TEST-REPORT.md §8.2 |
| **Status** | DEFERRED |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Search the route registry for a caller of collectBacklogMetrics. | No HTTP route caller exists for the metric collector. |
| 2 | Inspect the auth-exempt prefix rule. | The /api/v1/enrich prefix cannot safely expose the route before an explicit guard. |
| 3 | Keep the endpoint unmounted. | The HTTP half is not tested as a delivered feature in this wave. |

**Postconditions:** No unauthenticated metrics surface is introduced.

---

## 4. Business Rule Validation

### TC-300: Content hash is a dedupe key, not proof of vector freshness

| Field | Value |
|-------|-------|
| **ID** | TC-300 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | UC-01; BR-04; US-1; AC-A.1c |
| **Preconditions** | A migrated row has content_hash computed from recipe summary_content_4000. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-15 (SHA-256 over current text). |
| **Expected Result** | The system does not infer vector freshness from content_hash alone. |
| **Actual Result / Evidence** | The hash and drift are separate published contracts; drift remains 839/2010. Evidence: documents/SA4E-467/evidence/kb-vector-drift.json (commit ac3b0db8); documents/SA4E-467/FSD.md BR-04 |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read the provenance hash implementation. | The hash is SHA-256 of the canonical current text. |
| 2 | Compare the row hash with the vector text recipe. | The hash identifies the current text used for re-index/dedupe. |
| 3 | Review the drift measurement. | The separate legacy-text drift value is 0.4174; the hash alone is not accepted as freshness proof. |

**Postconditions:** Freshness decisions continue to use measured drift/vector comparison.

---

### TC-301: Migration idempotency preserves row count and checksum

| Field | Value |
|-------|-------|
| **ID** | TC-301 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | UC-01; BR-09; US-1; AC-A.8 |
| **Preconditions** | The same 2591-row source is migrated, rolled back in scope and re-applied. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-16 (checksum pair unchanged). |
| **Expected Result** | Migration is idempotent: no row, checksum or error changes on the second run. |
| **Actual Result / Evidence** | G-1 includes the green migration idempotency case; canonical re-apply evidence matches. Evidence: documents/SA4E-467/evidence/kb-vector-migrate-reapply-after-rollback.log (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run the migration idempotency integration case in G-1. | The second migration completes without an additional row. |
| 2 | Compare counters and checksum. | scanned/migrated/skipped/mismatch and the checksum pair are unchanged. |
| 3 | Inspect the re-apply log. | No new error or duplicate is recorded. |

**Postconditions:** Repeated planning remains safe.

---

### TC-302: No-silent-skip gate and empty drift sample fail closed

| Field | Value |
|-------|-------|
| **ID** | TC-302 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | UC-02; BR-16; BR-17; US-2; AC-A.10 |
| **Preconditions** | The real PG/SQLite/Hono test set is available; the evidence directory is redirected to TEMP. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-17; test-data/drift-percentile-fixtures.csv — DPF-05 (empty sample => passed=null). |
| **Expected Result** | The wave gate is real-engine, no-silent-skip and treats an unmeasured drift sample as notMeasured rather than pass/fail. In addition, the suite refuses any target database other than `sa4e_db_uat` (BR-16): a prod or unknown target is rejected with `KB_VECTOR_WRONG_DATABASE` before any write. |
| **Actual Result / Evidence** | G-1=254/254/0/0 exit 0; G-3=1 file/14 tests exit 0; V-6′ tri-state is green. The DB allow-list is exercised by `backend/src/modules/memory/vector/__tests__/cli-mode.test.ts` (executed in G-1 and G-2: 36 files / 314 tests passed): `sa4e_db_uat` is accepted, an unknown target and a target/measured mismatch return `CLI_ERROR_CODES.WRONG_DATABASE`. Evidence: C:\Users\ASUS\AppData\Local\Temp\opencode\kb-vector-suite-467.report.json; documents/SA4E-467/evidence/kb-vector-suite-467.report.json (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run KB_VECTOR_EVIDENCE_DIR=<TEMP> node scripts/kb-vector-store/check-suite-467.mjs from backend/. | The gate exits 0 and reports 28 suites / 254 executed / 254 passed / 0 failed / 0 skipped. |
| 2 | Inspect the report fields. | passed=true, failed=[] and notMeasured=[] are present. |
| 3 | Run the V-6′ tri-state test with an empty sample. | The empty sample produces passed=null and lands in notMeasured, never in failed. |
| 4 | Run the target-database guard with `sa4e_db_uat`, with an unknown database and with a target/measured mismatch. | Only `sa4e_db_uat` is accepted; the other two are refused with `KB_VECTOR_WRONG_DATABASE` and zero writes (BR-16). |

**Postconditions:** Canonical evidence is not overwritten; TEMP holds the QA run.

---

### TC-303: Business error classes produce the required actionable verdicts

| Field | Value |
|-------|-------|
| **ID** | TC-303 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | UC-03; BR-18; US-3; AC-B.1 |
| **Preconditions** | Representative raw errors for network, provider_5xx, rate_limit, timeout, symbol_not_found and context_overflow are available. |
| **Test Data** | test-data/backlog-error-classes.csv — BEC-11 (network=91; retry_with_backoff). |
| **Expected Result** | Each business error class receives the correct action, terminal state and human-readable reason. |
| **Actual Result / Evidence** | The shipped pure classifier and approved mechanism evidence satisfy the BR-18 action matrix. Evidence: documents/SA4E-467/TEST-REPORT.md §5; backend/src/modules/memory/task-queue/dead-letter.ts |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke the pure classifier for each representative error. | Each error maps to its documented class and actionable verdict. |
| 2 | Compare transient and terminal outcomes. | network/provider_5xx/rate_limit/timeout retry with backoff; symbol_not_found/context_overflow follow their documented terminal/fix verdicts. |
| 3 | Confirm first-match ordering. | The same input always selects the same first matching rule. |

**Postconditions:** No failure is left without an actionable verdict.

---

### TC-304: Backoff curve follows the mandated clamp and rate-limit floor

| Field | Value |
|-------|-------|
| **ID** | TC-304 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | UC-03; BR-21; US-3; AC-B.5 |
| **Preconditions** | The deterministic random source is injected into the pure backoff function. |
| **Test Data** | test-data/backlog-error-classes.csv — BEC-12 (rate_limit floor=30000 ms). |
| **Expected Result** | Backoff is exponential with ±20% jitter, double-clamped to 1000..900000 ms, with a 30-second rate-limit floor. |
| **Actual Result / Evidence** | The shipped backoff implementation and unit tests implement all four boundaries. Evidence: backend/src/modules/memory/task-queue/__tests__/backoff.test.ts; backend/src/modules/memory/task-queue/backoff.ts |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Compute the delay at retryCount=0,1,2 and a high retry count. | The raw delay grows exponentially and is capped at 900000 ms. |
| 2 | Inject jitter at the minimum and maximum random values. | The final delay remains inside 1000..900000 ms and within the ±20% band around raw. |
| 3 | Compute the rate-limit verdict. | Its floor is at least 30000 ms. |

**Postconditions:** The persisted next_attempt_at uses the computed delay.

---

### TC-305: Worker-findings opt-in never widens the type scope

| Field | Value |
|-------|-------|
| **ID** | TC-305 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | UC-04; BR-26; BR-27; BR-29; US-4; AC-B.10; AC-B.11 |
| **Preconditions** | The default and opt-in search branches are exercised in the real-engine fixture. |
| **Test Data** | test-data/backlog-task-ownership.csv — BTO-08 (WORKER_TASK remains excluded). |
| **Expected Result** | The opt-in changes visibility for the intended type only and never relaxes type or tenant scope. |
| **Actual Result / Evidence** | The 17 protecting tests and IM-3 leak test are green in the approved evidence. Evidence: documents/SA4E-467/TEST-REPORT.md §5; backend/src/modules/memory/search-filters.ts |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run the default search branch. | Only the pre-existing visible types are returned. |
| 2 | Run the opt-in branch with a valid session prefix. | Worker findings are included only inside the project/session scope. |
| 3 | Inspect every branch for WORKER_TASK. | WORKER_TASK remains excluded and the project/session predicate stays ANDed. |

**Postconditions:** No unapproved type becomes visible.

---

### TC-306: Only the read-only CLI metric surface ships in Wave 0'

| Field | Value |
|-------|-------|
| **ID** | TC-306 |
| **Priority** | Medium |
| **Type** | Business Rule |
| **Requirement** | UC-06; BR-30; US-4; AC-B.12 |
| **Preconditions** | The package aliases and route registry are inspected read-only. |
| **Test Data** | test-data/cli-safety-matrix.csv — CSM-11 (surface=CLI only). |
| **Expected Result** | The shipped metric surface is read-only CLI; the HTTP endpoint remains deferred rather than partially exposed. |
| **Actual Result / Evidence** | DEFERRED for the HTTP half; the CLI aliases and read-only mode are shipped and signed. Evidence: backend/package.json; documents/SA4E-467/BRD.md §8.2 |
| **Status** | DEFERRED |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Inspect backend/package.json for kb:backlog:* aliases. | The metrics, drain, requeue and hash PLAN/APPLY aliases are present. |
| 2 | Search the route registry for backlog-metrics. | No HTTP route caller exists. |
| 3 | Compare with the BRD scope. | Only the CLI half is a Wave 0' deliverable. |

**Postconditions:** No partial HTTP contract is published.

---

### TC-307: R7 23505 duplicate proof and row-count invariant are write-gated

| Field | Value |
|-------|-------|
| **ID** | TC-307 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | UC-05; BR-34; BR-35; US-5; AC-B.13.3; AC-B.13.5 |
| **Preconditions** | A real failing INSERT inside a rolled-back transaction and the R7 batch are required; both are writes. |
| **Test Data** | test-data/cli-safety-matrix.csv — CSM-12 (write + verified-backup guards required). |
| **Expected Result** | The duplicate is blocked by the actual partial unique index and no row count is lost. |
| **Actual Result / Evidence** | NOT EXECUTED (write-gated). The TDD transcript and re-verified index are cited; the proof is not re-run in this round. Evidence: documents/SA4E-468/TDD.md §7.4.5; documents/SA4E-467/TEST-REPORT.md §5 |
| **Status** | NOT EXECUTED (write-gated) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read the committed TDD §7.4.5 transaction transcript. | A duplicate INSERT receives PostgreSQL 23505 inside a rolled-back transaction. |
| 2 | Read the quoted row-count invariant. | The R7 batch preserves 110590 -> 110590. |
| 3 | Do not re-run hash:apply or the failing INSERT. | No write is performed in this QA round and the transcript remains cited as prior evidence. |

**Postconditions:** UAT data remains unchanged and the residual is not overstated.

---

## 5. Boundary & Negative Testing

### TC-400: Wrong-space vector is refused at the 384-dimension/model boundary

| Field | Value |
|-------|-------|
| **ID** | TC-400 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | UC-01; BR-08; BR-15; US-1; AC-A.7 |
| **Preconditions** | A real-engine fixture contains a 384-dimension vector from a different model space. |
| **Test Data** | test-data/drift-percentile-fixtures.csv — DPF-04; test-data/vector-migration-cases.csv — VMC-18. |
| **Expected Result** | Dimension and model boundaries fail closed; a wrong-space vector cannot contaminate the corpus. |
| **Actual Result / Evidence** | The model-space path/write-guard suites are green in G-1 and the wrong-space fixture fails as expected. Evidence: backend/src/modules/memory/vector/__tests__/kb-vector-model-space-paths.it.test.ts; documents/SA4E-467/evidence/kb-vector-suite-467.report.json |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Submit the wrong-model 384-dimension vector to the model-space guard. | The write is refused with KB_VECTOR_MODEL_MISMATCH and no row is written. |
| 2 | Read the wrong-space V-6′ fixture. | The p05/p50 collapse near 0.20 and both criterion parts fail. |
| 3 | Confirm the healthy corpus is unaffected. | Existing rows remain searchable and the mismatch count is observable. |

**Postconditions:** No wrong-space vector is persisted.

---

### TC-401: Backoff lower, ceiling and rate-limit boundaries are enforced

| Field | Value |
|-------|-------|
| **ID** | TC-401 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | UC-03; BR-21; US-3; AC-B.5 |
| **Preconditions** | The deterministic jitter source and retry counters are available. |
| **Test Data** | test-data/backlog-error-classes.csv — BEC-12 (base=5000; min=1000; max=900000; 429 floor=30000). |
| **Expected Result** | All lower and upper boundaries hold exactly and are not weakened by jitter. |
| **Actual Result / Evidence** | The pure backoff implementation clamps after jitter and applies the 30000 ms rate-limit floor. Evidence: backend/src/modules/memory/task-queue/__tests__/backoff.test.ts |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Compute the first retry with the minimum jitter. | The delay is never below 1000 ms. |
| 2 | Compute a saturated high retry count. | The delay never exceeds 900000 ms. |
| 3 | Compute the 429/rate-limit class. | The delay is at least 30000 ms. |

**Postconditions:** The persisted schedule remains inside the contractual bounds.

---

### TC-402: Drain budget boundary matrix is deterministic (>= 0 integer; stale+0 refused; all+0 accepted)

| Field | Value |
|-------|-------|
| **ID** | TC-402 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | UC-02; BR-25; US-2; AC-A.2; I-11; KB_VECTOR_DRAIN_BUDGET_INVALID |
| **Preconditions** | The budget resolver is tested with `'0'`, `'-1'`, `'1.5'`, `'abc'`, `'NaN'`, `'Infinity'` and an empty value, for both scopes. |
| **Test Data** | test-data/cli-safety-matrix.csv — CSM-13 (integer >= 0; `scope=stale` + 0 refused; `scope=all` + 0 accepted as no-op). |
| **Expected Result** | The boundary matrix is deterministic: `'-1'`, `'1.5'`, `'abc'`, `'NaN'` and `'Infinity'` are refused with `KB_VECTOR_DRAIN_BUDGET_INVALID`; `scope=stale`+`'0'` is refused; `scope=all`+`'0'` is **accepted** with `limit=0` (an explicit no-op, not a refusal); an empty/unset value falls back to 244 (`all`) and 1000 (`stale`). No invalid value is coerced into an unbounded run. |
| **Actual Result / Evidence** | The drain-scope unit matrix enforces exactly the above, including the explicit "accepts a budget of 0 for the `all` scope" case. Evidence: backend/src/modules/memory/vector/__tests__/drain-scope.test.ts (executed in G-1: 28 suites / 254 passed / 0 skipped) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Resolve budget=`'-1'`, `'1.5'`, `'abc'`, `'NaN'`, `'Infinity'` for `scope=all`. | All five are refused with `KB_VECTOR_DRAIN_BUDGET_INVALID`; no coercion or truncation occurs. |
| 2 | Resolve budget=`'0'` for `scope=stale`, then for `scope=all`. | `scope=stale`+0 is refused (it could never do anything); `scope=all`+0 is accepted with `limit=0`. |
| 3 | Resolve the empty/unset value for both scopes. | `scope=all` falls back to 244 and `scope=stale` to 1000 with `declared=false`; the fallback is distinct from a declared `0`. |

**Postconditions:** No candidate selection occurs for an invalid budget.

---

### TC-403: Unset migration limit remains unbounded (B-15 open risk)

| Field | Value |
|-------|-------|
| **ID** | TC-403 |
| **Priority** | High |
| **Type** | Boundary / Negative |
| **Requirement** | UC-01; BR-25; US-1; AC-A.1; Security B-15 |
| **Preconditions** | KB_VECTOR_LIMIT is unset and the migration target contains 2591 legacy rows. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-19 (limit unset; 2591 source rows). |
| **Expected Result** | The migration budget is bounded and an unset limit fails safely or requires an explicit reviewed budget. |
| **Actual Result / Evidence** | NOT EXECUTED (write-gated). Source inspection confirms the unbounded fallback; B-15 remains open for a Wave 1 fix/test. Evidence: documents/SA4E-467/TEST-REPORT.md §10.3 D7; backend/src/modules/memory/vector/cli-contract.ts |
| **Status** | NOT EXECUTED (write-gated) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Inspect the shared limit resolver used by migrate. | An unset KB_VECTOR_LIMIT falls back to an unbounded value. |
| 2 | Review the approved risk/deviation record. | B-15 is open and the shared limit is not a safe default for migrate. |
| 3 | Do not execute migrate:apply to demonstrate the boundary. | The case remains a write-gated risk check, not an executed result. |

**Postconditions:** No migration is executed; the risk is not marked closed.

---

## 6. UI/UX Testing

**Not applicable.** Wave 0' ships CLI, HTTP and internal MCP behaviour but no new browser surface. The live HTTP/MCP instance is stale (B-5); its 404 responses are freshness evidence, not UI functional results. TC-602 records that gap explicitly.

---

## 7. Non-Functional Testing

### TC-600: p95 performance acceptance on the 14835-row corpus

| Field | Value |
|-------|-------|
| **ID** | TC-600 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | UC-02; BR-11; BR-15; US-2; AC-A.4 |
| **Preconditions** | The OFF-1 benchmark artefact is admissible and not re-run because the corpus setup writes. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-20 (ratio_net=9.98; CI lower=8.57; ratio_server=19.14). |
| **Expected Result** | On a corpus of at least 10000, both co-primary p95 ratios pass with the required confidence lower bound. |
| **Actual Result / Evidence** | ratio_net=9.98 (CI 8.57..11.95), ratio_server=19.14, corpus=14835; gates passed. Evidence: documents/SA4E-467/evidence/kb-vector-benchmark-apply.report.json (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read the benchmark verdict and corpus metadata. | corpusRows=14835, seededRows=12000, staleRows=0 and provisional=false. |
| 2 | Check the measurable p95 target. | ratio_net=9.98 >=5 and bootstrap95CI.lower=8.57 >=4. |
| 3 | Check the server-side co-primary target. | ratio_server=19.14 >=5 and server.coPrimary=true. |

**Postconditions:** The benchmark is not re-executed; the admissible canonical artefact remains authoritative.

---

### TC-601: Recall quality acceptance on 200 held-out queries

| Field | Value |
|-------|-------|
| **ID** | TC-601 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | UC-02; BR-12; US-2; AC-A.5 |
| **Preconditions** | The benchmark contains a 200-query exact-scan ground truth and an ONNX-only measured corpus. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-21 (recall@10=0.988 at ef_search=80). |
| **Expected Result** | recall@10 is at least 0.95 against 200 exact-scan ground-truth queries. |
| **Actual Result / Evidence** | recall@10=0.988 at ef_search=80 over 200 exact-scan queries. Evidence: documents/SA4E-467/evidence/kb-vector-benchmark-apply.report.json (commit ac3b0db8) |
| **Status** | PASS |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Read the selected ef_search=80 sweep arm. | recallAt10=0.988, recallMin=0.8 and recallP5=0.9 are published. |
| 2 | Check the query count and statistic. | perQueryRecallStats.count=200 and mean=0.988. |
| 3 | Confirm the exact arm is a true exact scan. | explain.exact.usesSeqScan=true for the same corpus. |

**Postconditions:** The selected arm retains the measured quality margin.

---

### TC-602: Live vector stats and health expose the drift and ANN state

| Field | Value |
|-------|-------|
| **ID** | TC-602 |
| **Priority** | High |
| **Type** | Non-Functional — E2E API / Security |
| **Requirement** | UC-02; BR-13; BR-30; US-2; AC-A.1c; AC-A.6 |
| **Preconditions** | A fresh backend build containing /api/v1/kb/vector/stats and /api/v1/kb/vector/health must be running; the current instance is stale. |
| **Test Data** | test-data/vector-migration-cases.csv — VMC-22; test-data/drift-percentile-fixtures.csv — DPF-06. |
| **Expected Result** | A fresh build exposes the measured drift block and ANN/degradation state through authenticated read-only endpoints. |
| **Actual Result / Evidence** | BLOCKED (stale instance — B-5). The current running instance returned 404 for the read-only vector endpoints; no functional PASS is claimed. Evidence: documents/SA4E-467/TEST-REPORT.md §5 Q-D-7; documents/SA4E-467/FSD.md I-04..I-07 |
| **Status** | BLOCKED (stale instance — B-5) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Detect the running instance and call GET /api/v1/kb/vector/stats. | A fresh build returns 200 with the {data,error} envelope and legacyTextDrift. |
| 2 | Call GET /api/v1/kb/vector/health. | The response exposes annAvailable, mode, degraded_total and breaker state. |
| 3 | If either route is 404, verify build freshness before assigning a functional verdict. | The 404 is recorded as B-5 evidence gap and the case stays BLOCKED until a fresh instance is available. |

**Postconditions:** No server is restarted or duplicated solely for this QA round; Wave 1 must recapture.

---

### TC-603: Application boot must not run schema migrations

| Field | Value |
|-------|-------|
| **ID** | TC-603 |
| **Priority** | High |
| **Type** | Non-Functional — Security Regression |
| **Requirement** | UC-01; BR-16; US-1; AC-A.1; AC-A.10; Security C2 / SEC-467-01 |
| **Preconditions** | Wave 1 must ship a build that removes boot-path migrations; a disposable fresh schema is available. |
| **Test Data** | test-data/cli-safety-matrix.csv — CSM-15 (C2 boot-migration removal). |
| **Expected Result** | Application boot is read-only with respect to schema and cannot recreate the O-1 prod-write path. |
| **Actual Result / Evidence** | CARRIED TO WAVE 1-2. C2/SEC-467-01 is open; the Wave 0' application still executes migration 009 through the boot path. Evidence: documents/SA4E-467/SECURITY-REVIEW.md; documents/SA4E-467/FSD.md §7.4 |
| **Status** | CARRIED TO WAVE 1-2 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create a disposable fresh database schema outside prod. | The schema is empty and its catalogue is captured. |
| 2 | Boot the patched application twice against that schema. | Neither boot creates or alters a migration object. |
| 3 | Inspect the catalogue after both boots. | The schema is unchanged and the boot log contains no migration execution. |

**Postconditions:** Wave 1 must not sign C2 until this exact two-boot test passes.

---

### TC-604: PII and credentials are masked before embedding

| Field | Value |
|-------|-------|
| **ID** | TC-604 |
| **Priority** | High |
| **Type** | Non-Functional — Security Regression |
| **Requirement** | UC-01; BR-02; BR-04; US-1; AC-A.1; Security B-19 |
| **Preconditions** | A patched build with the detector integrated and a synthetic secret fixture are available in Wave 1. |
| **Test Data** | test-data/cli-safety-matrix.csv — CSM-16 (masking detector required). |
| **Expected Result** | Sensitive values are masked before embedding and never persisted in searchable vector text. |
| **Actual Result / Evidence** | CARRIED TO WAVE 1-2. B-19 is an open security condition; no production secret is used and no PASS is claimed. Evidence: documents/SA4E-467/SECURITY-REVIEW.md; documents/SA4E-467/SECURITY-ASSESSMENT.md |
| **Status** | CARRIED TO WAVE 1-2 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Prepare synthetic entries containing an API key, bearer token and email address. | The fixture contains no production secret. |
| 2 | Run the real embedding path after the B-19 patch. | The detector masks the sensitive text before the ONNX embedding call. |
| 3 | Inspect the persisted vector text/source and captured input. | No complete secret or credential is present in the embedding input or stored source. |

**Postconditions:** The detector integration remains an explicit Wave 1 security deliverable.

---

### TC-605: Vector reads are isolated by project

| Field | Value |
|-------|-------|
| **ID** | TC-605 |
| **Priority** | High |
| **Type** | Non-Functional — Security Regression |
| **Requirement** | UC-02; BR-13; BR-29; US-2; AC-A.6; Security B-20 |
| **Preconditions** | A patched build adds the project predicate and two isolated test projects are available in Wave 2. |
| **Test Data** | test-data/cli-safety-matrix.csv — CSM-17 (project predicate required). |
| **Expected Result** | A vector read cannot cross the project boundary even when the search text is identical. |
| **Actual Result / Evidence** | CARRIED TO WAVE 1-2. B-20 records that the current vector read path lacks the project predicate; the test is not signed. Evidence: documents/SA4E-467/SECURITY-REVIEW.md; documents/SA4E-467/SECURITY-ASSESSMENT.md |
| **Status** | CARRIED TO WAVE 1-2 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create one vector in project A and one in project B with the same query text. | The entries are distinguishable by project_id only. |
| 2 | Run the vector read/search path as project A. | Only project A's vector is returned. |
| 3 | Repeat as project B. | Only project B's vector is returned; no BOLA response occurs. |

**Postconditions:** The BOLA condition remains open until both project reads are proven.

---

### TC-606: Deferred backlog-metrics route has an explicit auth guard

| Field | Value |
|-------|-------|
| **ID** | TC-606 |
| **Priority** | High |
| **Type** | Non-Functional — Security Regression |
| **Requirement** | UC-06; BR-30; US-4; AC-B.12 (HTTP half); Security B-21 / C5 |
| **Preconditions** | A Wave 2 build mounts GET /api/v1/enrichment/backlog-metrics only after narrowing or explicitly guarding /api/v1/enrich. |
| **Test Data** | test-data/cli-safety-matrix.csv — CSM-18 (route guard required). |
| **Expected Result** | The route cannot be exposed through the auth-exempt prefix without explicit 401/403 enforcement. |
| **Actual Result / Evidence** | CARRIED TO WAVE 1-2. The HTTP half of AC-B.12 is DEFERRED and B-21/C5 is open; the route remains unmounted in this wave. Evidence: documents/SA4E-467/SECURITY-REVIEW.md; documents/SA4E-467/FSD.md §3.6 |
| **Status** | CARRIED TO WAVE 1-2 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call the route without a token. | The request is rejected with 401 and no metrics body. |
| 2 | Call it with a valid non-admin token. | The request is rejected with 403 and no metrics body. |
| 3 | Call it with an admin token and project scope. | Only the authorized project metrics are returned and the route is explicitly guarded. |

**Postconditions:** The deferred endpoint must not be mounted before this test passes.

---

### TC-607: Every audit mutation records a non-empty actor

| Field | Value |
|-------|-------|
| **ID** | TC-607 |
| **Priority** | High |
| **Type** | Non-Functional — Security Regression |
| **Requirement** | UC-03; BR-23; BR-25; US-3; AC-B.7; Security B-22 |
| **Preconditions** | A Wave 1 build writes the actor to every mutation and a disposable test actor is available. |
| **Test Data** | test-data/cli-safety-matrix.csv — CSM-19 (actor required). |
| **Expected Result** | Every write path creates a trustworthy audit record with an actor. |
| **Actual Result / Evidence** | CARRIED TO WAVE 1-2. B-22 is open; the current audit rows do not carry a meaningful actor. Evidence: documents/SA4E-467/SECURITY-REVIEW.md; documents/SA4E-467/SECURITY-ASSESSMENT.md |
| **Status** | CARRIED TO WAVE 1-2 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run one requeue/dead-letter mutation with an explicit test actor. | The audit row contains that non-empty actor identifier. |
| 2 | Run the same mutation through the CLI path. | The CLI actor is also persisted and is not an empty string. |
| 3 | Inspect every mutation path. | No mutation creates an audit row with a null/blank actor. |

**Postconditions:** The audit trail remains an explicit open condition.

---

---

## 8. Integration Testing

The 26 integration-real-engine cases are cross-referenced below; they are not duplicated under a second TC range.

| Test level | TC IDs | Real dependency | Gate / evidence |
|-----------|--------|----------------|----------------|
| Integration — real engine | TC-001…TC-006, TC-009, TC-010, TC-012…TC-017, TC-101…TC-103, TC-105…TC-108, TC-206, TC-300…TC-302, TC-400 | PostgreSQL 16.13 + pgvector 0.8.2, real SQLite, real Hono route factory, real schema DDL, real task-queue rows | G-1: node scripts/kb-vector-store/check-suite-467.mjs; G-2/G-3; canonical evidence at ac3b0db8 |

**Integration quality rule:** a test that mocks every local dependency is a unit test and cannot satisfy this level. No DB client is mocked in the cited integration evidence.

---

## 9. Regression Testing

The regression gate is covered by TC-302 and the independent read-only/build-only run below. The repo-wide npm run test:unit is deliberately not a wave gate because B-11 tracks three failures/flakes outside the 467/468 diff.

| Gate | Actual command | Result | Exit code |
|------|-----------------|--------|-----------|
| G-1 | KB_VECTOR_EVIDENCE_DIR=<TEMP> node scripts/kb-vector-store/check-suite-467.mjs | 28 suites; 254 executed; 254 passed; 0 failed; 0 skipped | 0 |
| G-2 | npx vitest run src/modules/memory/vector | 36 files passed; 314 tests passed | 0 |
| G-3 | npx vitest run src/modules/memory/vector/__tests__/verify-artefact-stale-notice.test.ts | 1 file passed; 14 tests passed | 0 |
| G-4 | npm run build | Build completed | 0 |
| G-5 | npm run lint:lines | Changed-set line-count gate passed | 0 |
| G-6 | npm run lint | 0 errors; pre-existing max-lines warnings only | 0 |
| G-7 | node --check <3 verify scripts> | 3/3 syntax checks passed | 0 |
| G-8 | git merge-base --is-ancestor <c> HEAD (159a1f66, ac3b0db8, 5e5024a4) | 3/3 closing commits are ancestors | 0 |
| G-0 | docker exec sa4e-postgres psql ... BEGIN READ ONLY ... COMMIT | knowledge_vectors=0 rows/6 cols/0 HNSW; pending_tasks=109088 rows/20 cols | 0 |

**Attribution rule:** B-11 repo-suite failures and B-12/B-14 indexer stalls are not attributed to Wave 0' without a failing test in the 467/468 diff.

---

## 10. Requirements Traceability Matrix and Companion Artefacts

### 10.1 Independent RTM

The authoritative Acceptance-Criteria traceability matrix is a separate artefact: **documents/SA4E-467/RTM.md**. It contains exactly 27 AC/scope rows, the real test command/gate, the canonical evidence path and commit, the measured result, the sign state and deviations. The matrix is not duplicated here to preserve one source of truth.

### 10.2 Coverage summary

| Category | Total | Covered | Coverage | Note |
|----------|-------|---------|---------|------|
| FSD use cases | 6 | 6 | 100% | UC-01…UC-06 each have at least one TC |
| FSD business rules | 35 | 35 | 100% | BR-01…BR-35 mapped below |
| Signed acceptance criteria | 24 | 24 | 100% | Every signed AC has >=1 TC and >=1 canonical evidence file |
| Unsigned scope rows | 3 | 3 documented | 100% documented | AC-B.9 Designed; HTTP half AC-B.12 DEFERRED; AC-A.1.8/AC1.8 -> Wave 1 |
| Test cases | 60 | 60 | 100% | Every TC is linked to at least one AC and one CSV row |
| Open security conditions | 6 | 6 planned | 100% planned | C2, B-19, B-20, B-21, B-22, B-16 remain unsigned/carried |
| FSD §9.1 guard codes | 23 | 9 dedicated TC | 14 carried | 14 refusal codes have no dedicated TC in this STC; they are implemented and covered by automated guard tests and are carried to Wave 1/2 (see §11.4 and deviation D14) |

### 10.3 FSD use-case coverage

| Use case | Test cases | Coverage |
|-----------|------------|----------|
| UC-01 — governed migration and one-space corpus | TC-001, TC-002, TC-003, TC-004, TC-005, TC-100, TC-101, TC-102, TC-200, TC-201, TC-202, TC-203, TC-206, TC-300, TC-301, TC-400, TC-403, TC-603, TC-604 | Covered |
| UC-02 — ANN, benchmark and graceful degradation | TC-006, TC-007, TC-008, TC-009, TC-010, TC-103, TC-204, TC-205, TC-207, TC-302, TC-402, TC-600, TC-601, TC-602, TC-605 | Covered |
| UC-03 — classification, backoff, dead-letter and drain | TC-011, TC-012, TC-013, TC-014, TC-104, TC-105, TC-106, TC-209, TC-303, TC-304, TC-401, TC-607 | Covered |
| UC-04 — worker-findings visibility and session isolation | TC-015, TC-016, TC-107, TC-108, TC-208, TC-305 | Covered |
| UC-05 — schema-enforced dedupe | TC-017, TC-109, TC-307 | Covered |
| UC-06 — backlog metrics CLI | TC-018, TC-210, TC-211, TC-306, TC-606 | Covered / HTTP half deferred |

> Every one of the 60 test cases appears in exactly one primary use-case row above, so **TC không gắn AC/UC = 0**.

### 10.4 FSD business-rule coverage

| BR | Test cases | BR | Test cases |
|----|------------|----|------------|
| BR-01 | TC-001 | BR-19 | TC-014, TC-105 |
| BR-02 | TC-002, TC-604 | BR-20 | TC-012 |
| BR-03 | TC-003 | BR-21 | TC-013, TC-304, TC-401 |
| BR-04 | TC-300, TC-604 | BR-22 | TC-012 |
| BR-05 | TC-100, TC-302 | BR-23 | TC-014, TC-607 |
| BR-06 | TC-004, TC-101 | BR-24 | TC-014, TC-017 |
| BR-07 | TC-005, TC-014 | BR-25 | TC-104, TC-200, TC-201, TC-202, TC-203, TC-204, TC-205, TC-307, TC-402, TC-403, TC-607 |
| BR-08 | TC-004, TC-206, TC-400 | BR-26 | TC-015, TC-107, TC-305 |
| BR-09 | TC-102, TC-301 | BR-27 | TC-016, TC-107, TC-208, TC-305 |
| BR-10 | TC-006 | BR-28 | TC-015, TC-107, TC-208 |
| BR-11 | TC-007, TC-600 | BR-29 | TC-016, TC-208, TC-305, TC-605 |
| BR-12 | TC-008, TC-601 | BR-30 | TC-018, TC-210, TC-211, TC-306, TC-602, TC-606 |
| BR-13 | TC-009, TC-103, TC-602, TC-605 | BR-31 | TC-017, TC-108 |
| BR-14 | TC-010 | BR-32 | TC-017, TC-108 |
| BR-15 | TC-007, TC-400 | BR-33 | TC-017 |
| BR-16 | TC-302, TC-603 | BR-34 | TC-109, TC-307 |
| BR-17 | TC-302 | BR-35 | TC-109, TC-307 |
| BR-18 | TC-011, TC-106, TC-209, TC-303 | — | — |

> The table above is the inverse of the BR→TC mapping: every BR-01…BR-35 has at least one test case. Only **TC-207** has no `BR-xx` citation — it is anchored to FSD interface contracts I-06/I-07 and the open security condition B-16 (upstream error redaction) — and is still fully covered by the UC-02 row in §10.3 and by the RTM row for AC-A.6.

### 10.5 Companion artefacts

| Artefact | Purpose |
|----------|---------|
| documents/SA4E-467/RTM.md | Independent 27-row AC traceability matrix |
| documents/SA4E-467/test-data/vector-migration-cases.csv | Migration, corpus, ANN, benchmark and boundary fixtures |
| documents/SA4E-467/test-data/backlog-error-classes.csv | Error taxonomy, action and measured UAT counts |
| documents/SA4E-467/test-data/backlog-task-ownership.csv | Queue/search ownership and session/type boundaries |
| documents/SA4E-467/test-data/cli-safety-matrix.csv | Alias, guard, refusal and carried-condition matrix |
| documents/SA4E-467/test-data/drift-percentile-fixtures.csv | V-6′ measured and negative percentile fixtures |

---

## 11. Appendix

### 11.1 Test data setup and execution rules

1. Read-only evidence is taken from the canonical artefacts under documents/SA4E-467/evidence/ (commit ac3b0db8); the folder is never overwritten.
2. QA-generated gate artefacts are redirected to C:\Users\ASUS\AppData\Local\Temp\opencode through KB_VECTOR_EVIDENCE_DIR / KB_BACKLOG_EVIDENCE_DIR.
3. Prod sa4e_db is inspected only inside BEGIN READ ONLY ... COMMIT. UAT sa4e_db_uat is read-only in this round.
4. No migrate:apply, drain:apply, requeue:apply, hash:apply, benchmark:apply or rollback:apply command is executed.
5. The CSV test_case_id column is the traceability key; every TC ID in this document appears in at least one of the five CSV files.

### 11.2 Environment configuration

| Item | Value |
|------|-------|
| Runtime | Node v24.23.0; npm 11.12.0; package engine declares Node 22.23.4 |
| UAT database | sa4e_db_uat; PostgreSQL 16.13; pgvector 0.8.2 |
| Vector model | Xenova/paraphrase-multilingual-MiniLM-L12-v2; 384 dimensions |
| Evidence directory | C:\Users\ASUS\AppData\Local\Temp\opencode |
| Baseline HEAD | 35c7f7b4 |
| Package version | 1.56.0 (unchanged) |

### 11.3 Known deviations

- AC-B.2 is mechanism-level only: 14886 context_overflow rows were not re-queued/enriched and 0 LLM calls were made.
- AC-B.13.2/13.3 were not re-executed because the global residual and real 23505 proof require writes.
- O-1: prod migration 009 is already present through the application boot path.
- B-5 / UG-1: the running HTTP/MCP instance is stale; its 404s are freshness evidence.
- B-12/B-14: code-indexer stall is pre-existing and is not attributed to Wave 0'.
- B-15: the shared migration limit fallback is unbounded.
- Q-D-3: npm run kb:vector:check-suite does not exist; the real command is node scripts/kb-vector-store/check-suite-467.mjs.
- D14 — FSD §9.1 guard codes without a dedicated test case in this STC: 14 refusal codes are implemented and covered by automated guard tests, but this STC does not dedicate a TC to each of them (see §11.4). They are carried to Wave 1/2 and are NOT signed here; the AC coverage statement in §10.2 is unaffected because no signed AC depends on an unsigned guard-code case.
- D15 — TDD 467 §8.3 describes `KB_VECTOR_LIMIT` / `KB_VECTOR_BATCH_SIZE` as a "positive integer", while the shipped drain budget resolver (`backend/scripts/kb-vector-store/lib/drain/drain-scope.mjs`) accepts any integer `>= 0` and refuses `0` only for `scope=stale` (asserted by `drain-scope.test.ts`). This STC follows the shipped implementation and its unit test, which are the executable contract; the TDD wording drift is tracked with Q-D-3 for an SA amendment.

### 11.4 FSD §9.1 CLI refusal-code coverage

FSD §9.1 lists 15 refusal-code families (vector side + backlog side). This table states, per code, whether a dedicated Wave 0' test case exists, where the guard is exercised, and the wave that owns the missing dedicated case. Codes marked **carried** are implemented and covered by an automated guard test (or a canonical refusal artefact) but have **no dedicated TC in this STC**; they are not signed by this plan.

| FSD §9.1 code | Dedicated TC | Exercised by (test / artefact) | State in this STC |
|---------------|--------------|-------------------------------|--------------------|
| `KB_VECTOR_MODE_CONFLICT` | TC-203 | canonical refusal log `kb-vector-migrate-apply-refused-mutual-exclusion.log` (ac3b0db8); `cli-mode.test.ts` (G-1) | Covered — PASS |
| `KB_BACKLOG_MODE_CONFLICT` | — | `backlog-cli-contract.test.ts` (`resolveBacklogMode`, `checkBacklogReadOnlyMode`) — supplementary read-only run exit 0 / 21 tests | Guard covered — dedicated case **carried to Wave 1** |
| `KB_VECTOR_WRONG_DATABASE` | TC-302 (step 4) | `cli-mode.test.ts` (G-1 + G-2) | Covered — PASS |
| `KB_BACKLOG_WRONG_DATABASE` | TC-210 | `backlog-cli-contract.test.ts` — supplementary read-only run exit 0 / 21 tests | Covered — PASS |
| `KB_VECTOR_PROD_NOT_ALLOWED` | TC-202 | canonical refusal log `kb-vector-migrate-apply-refused-prod-not-allowed.log` (ac3b0db8) | Covered — PASS |
| `KB_BACKLOG_PROD_NOT_ALLOWED` | — | `backlog-cli-contract.test.ts` (`checkBacklogTargetDatabase`) | Guard covered — dedicated case **carried to Wave 1** |
| `KB_VECTOR_WRITE_NOT_ALLOWED` | TC-200 | canonical refusal log `kb-vector-migrate-apply-refused-no-write.log` (ac3b0db8) | Covered — PASS |
| `KB_BACKLOG_WRITE_NOT_ALLOWED` | — | `backlog-cli-contract.test.ts` (`checkBacklogWriteGuards`) | Guard covered — dedicated case **carried to Wave 1** |
| `KB_VECTOR_BACKUP_NOT_VERIFIED` | TC-201 | canonical refusal log `kb-vector-migrate-apply-refused-no-backup.log` (ac3b0db8) | Covered — PASS |
| `KB_BACKLOG_BACKUP_NOT_VERIFIED` | — | `backlog-cli-contract.test.ts` (`checkBacklogWriteGuards`) | Guard covered — dedicated case **carried to Wave 1** |
| `KB_VECTOR_MODEL_MISMATCH` | TC-206, TC-400 | `kb-vector-model-space-paths.it.test.ts`, `kb-vector-write-guards.it.test.ts` (G-1) | Covered — PASS |
| `KB_VECTOR_BENCH_STALE_CORPUS` | — | `benchmark-ann.mjs:84`; canonical refusal log `kb-vector-benchmark-stale-corpus-refusal.log` (ac3b0db8) | Guard implemented — dedicated case **carried to Wave 1** |
| `KB_VECTOR_V7_PROOF_INVALID` | — | `verify-v7-reader.test.ts` (G-1), `v7-not-measured-no-false-green.test.ts` (G-2) | Guard covered — dedicated case **carried to Wave 1** |
| `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING` | — | `migrate-vectors.mjs:146` | Guard implemented — dedicated case **carried to Wave 1** |
| `KB_BACKLOG_MIGRATION_MISSING` | — | `backlog-cli-guards.ts:30` | Guard implemented — dedicated case **carried to Wave 1** |
| `KB_VECTOR_EXTENSION_MISSING` | — | `migration-008.test.ts` (G-1, case "G-6 — aborts with KB_VECTOR_EXTENSION_MISSING and ZERO writes") | Guard covered — dedicated case **carried to Wave 1** |
| `KB_VECTOR_DRAIN_SCOPE_INVALID` | TC-204 | `drain-scope.test.ts` (G-1) | Covered — PASS |
| `KB_VECTOR_DRAIN_BUDGET_INVALID` | TC-205, TC-402 | `drain-scope.test.ts` (G-1) | Covered — PASS |
| `KB_BACKLOG_FIX_NOT_DEPLOYED` | — | `backlog-cli-guards.ts:29`; `token-estimator.ts:36` — refuses the overflow knob when the estimator fix is not deployed (ties to AC-B.2 / BR-19) | Guard implemented — dedicated case **carried to Wave 1** |
| `KB_BACKLOG_PROJECT_REQUIRED` | — | `backlog-hash-cli.test.ts` | Guard covered — dedicated case **carried to Wave 1** |
| `KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING` | — | `backlog-hash-failures.test.ts` | Guard covered — dedicated case **carried to Wave 1** |
| `KB_BACKLOG_PROBE_WRITE_LEAK` | — | `backlog-hash-probe.d33.test.ts` | Guard covered — dedicated case **carried to Wave 1** |
| `KB_BACKLOG_REFUSED` | — | `backlog-cli-guards.ts:46` (generic fallback) | Generic code — dedicated case **carried to Wave 2** |

**Coverage statement:** 9 of the 23 listed codes have a dedicated, signed test case in this STC; the remaining 14 are implemented and exercised by automated guard tests (or a canonical refusal artefact) but have **no dedicated TC** here and are carried to Wave 1/2. No signed AC in the RTM depends on one of the carried codes; the only AC-linked guard that remains open is `KB_BACKLOG_FIX_NOT_DEPLOYED`, which supports the already mechanism-level AC-B.2 sign-off.

---

**Prepared by:** QA Agent · 2026-12-18 · QA gate re-run baseline HEAD `35c7f7b4` (artefacts committed on top of `b6e9d389`) · 60 test cases · BA verdict APPROVED.


## Addendum 2026-12-24 — test case đã thực thi (SA4E-459 Wave D, HEAD `d4ea1cef`)
| Test file | Mức | Kết quả 2026-12-24 |
|---|---|---|
| `M/vector/__tests__/* (40 file PG, thực thi)` | UT/IT/PG parity | Passed |
| `tests/integration/sa4e-467-kb-vector.it.test.ts` | UT/IT | Passed |

