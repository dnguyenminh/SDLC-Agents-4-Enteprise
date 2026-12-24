# Software Test Cases (STC)

## SDLC-Agents-4-Enterprise — SA4E-474: [P2] Self-Learning Loop: Bật citations + quality_scores + kb_promotion_queue (cơ chế tự học)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-474 |
| Title | [P2] Self-Learning Loop: Bật citations + quality_scores + kb_promotion_queue (cơ chế tự học) |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related STP | STP-v1-SA4E-474.docx |
| Related FSD | FSD-v1.1-SA4E-474.docx |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | QA Agent | Initiate document — auto-generated from FSD use cases and business rules |

---

## Test Case Summary

| Category | ID Range | Count | Priority |
|---------|----------|-------|----------|
| Functional — Happy Path | TC-001 to TC-099 | 18 | High |
| Functional — Alternative Flows | TC-100 to TC-199 | 12 | High |
| Functional — Exception/Error Flows | TC-200 to TC-299 | 10 | High |
| Business Rule Validation | TC-300 to TC-399 | 25 | High |
| Boundary & Negative Testing | TC-400 to TC-499 | 15 | Medium |
| UI/UX Testing | TC-500 to TC-599 | 8 | Medium |
| Non-Functional (Performance, Security) | TC-600 to TC-699 | 12 | Medium |
| Integration Testing | TC-700 to TC-799 | 8 | High |
| Regression Testing | TC-800 to TC-899 | 6 | Medium |

---

## 1. Functional Test Cases — Happy Path

### TC-001: Citation Recording — Valid Evidence IDs Record Citations

| Field | Value |
|-------|-------|
| **ID** | TC-001 |
| **Priority** | Critical |
| **Type** | Functional |
| **Requirement** | UC-001, BR-CIT-01, AC-H.1, US-1 |
| **Preconditions** | - Generation Service (SA4E-462) produces answer with evidenceIds ["ev-001", "ev-002"]<br>- `retrieval_evidence` table has rows for ev-001 (chunk:ch-001, file:src/a.ts, page:1) and ev-002 (chunk:ch-002, file:src/b.ts, page:2)<br>- Chunks ch-001, ch-002 exist in storage<br>- Session ID: "session-test-001", Entry ID: 1001 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `POST /internal/memory/citations/record` with entry_id=1001, cited_by="session-test-001", evidence_ids=["ev-001", "ev-002"], answer_text="Answer based on sources" | HTTP 200, response: {"recorded": 2, "skipped": 0} |
| 2 | Query `SELECT * FROM citations WHERE entry_id = 1001` | 2 rows returned, each with context containing "chunk:ch-001|file:src/a.ts|page:1" and "chunk:ch-002|file:src/b.ts|page:2" |
| 3 | Verify `cited_by` = "session-test-001" and `created_at` is recent | All rows match |

**Test Data:** `citation-testdata.csv` rows 1-2 (valid evidenceIds)
**Postconditions:** 2 citations recorded in DB, citation counters incremented

---

### TC-002: Quality Scoring — Initial Scoring Produces Varying Scores

| Field | Value |
|-------|-------|
| **ID** | TC-002 |
| **Priority** | Critical |
| **Type** | Functional |
| **Requirement** | UC-002, BR-QS-01, BR-QS-06, AC-H.2, US-2 |
| **Preconditions** | - Entry 1001 has 2 citations recorded (from TC-001)<br>- Answer text: "The system uses hybrid retrieval with RRF fusion to combine vector and keyword search results."<br>- Retrieval scores: [0.85, 0.72]<br>- Generation confidence: 0.91<br>- Faithfulness embedding service available |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `POST /internal/memory/quality/score` with entry_id=1001, answer_text, citations, retrieval_scores, generation_confidence | HTTP 200, response contains total_score (0-100) and dimensions object |
| 2 | Verify `dimensions` contains faithfulness, token_coverage, outcome, confidence | All 4 dimensions present with numeric values 0-100 |
| 3 | Verify `outcome` dimension = 50 (neutral initial) | outcome = 50 |
| 4 | Verify `knowledge_entries.quality_score` = total_score for entry 1001 | Denormalized column updated |
| 5 | Repeat with different answer (low faithfulness, low coverage) → entry 1002 | total_score differs significantly from entry 1001 (proves non-constant) |

**Test Data:** `quality-scoring-testdata.csv` rows 1-3 (high/medium/low signal profiles)
**Postconditions:** quality_scores rows created for entries 1001, 1002 with varying scores

---

### TC-003: Promotion Scanner — Candidate Meets 2 Criteria → Queued as PENDING

| Field | Value |
|-------|-------|
| **ID** | TC-003 |
| **Priority** | Critical |
| **Type** | Functional |
| **Requirement** | UC-003, BR-PQ-01, BR-PQ-02, BR-PQ-03, AC-H.3, US-3 |
| **Preconditions** | - Entry 1003: scope=USER, not archived, age > 24h, access_count=12, quality_score=78, citations=3, cross_agent_cites=1<br>- No existing PENDING/APPROVED/cooldown entry for 1003 in kb_promotion_queue<br>- Promotion config: minQualityScore=70, minCriteriaMet=2 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger promotion scanner (call `POST /internal/memory/ranking/recompute` or cron trigger) | Scanner runs, evaluates entry 1003 |
| 2 | Query `SELECT * FROM kb_promotion_queue WHERE entry_id = 1003` | 1 row with status=PENDING, reason contains "citations=3; access_count=12; quality=78", score ≥ 70 |
| 3 | Verify `source_tier` = "USER", `target_tier` = "PROJECT" | Correct tier mapping |
| 4 | Verify `cooldown_until` IS NULL | No cooldown on PENDING |

**Test Data:** `promotion-queue-testdata.csv` row 1 (meets 3 criteria: citations, access, quality)
**Postconditions:** Promotion candidate queued, ready for admin review

---

### TC-004: Admin Approve — Scope Updated USER → PROJECT

| Field | Value |
|-------|-------|
| **ID** | TC-004 |
| **Priority** | Critical |
| **Type** | Functional |
| **Requirement** | UC-003, BR-PQ-08, BR-PQ-10, AC-H.3, US-3 |
| **Preconditions** | - Promotion entry exists: promotion_id="promo-test-001", entry_id=1003, status=PENDING<br>- Admin JWT token with KB Curator role<br>- Entry 1003 not archived |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `POST /admin/kb/promotion-queue/promo-test-001/approve` with review_comment="Approved — high quality" | HTTP 200, response: status=APPROVED, entry_scope="PROJECT" |
| 2 | Query `SELECT status, reviewed_by, reviewed_at FROM kb_promotion_queue WHERE promotion_id = 'promo-test-001'` | status=APPROVED, reviewed_by=admin_user, reviewed_at=recent |
| 3 | Query `SELECT scope FROM knowledge_entries WHERE id = 1003` | scope = "PROJECT" |
| 4 | Verify review_comment stored PII-free | Comment stored as-is (no PII in test data) |

**Test Data:** `admin-review-testdata.csv` row 1 (approve scenario)
**Postconditions:** Entry promoted to PROJECT scope, queue entry APPROVED

---

### TC-005: Admin Reject — Cooldown Set (30 Days Default)

| Field | Value |
|-------|-------|
| **ID** | TC-005 |
| **Priority** | Critical |
| **Type** | Functional |
| **Requirement** | UC-003, BR-PQ-09, BR-PQ-10, AC-H.3, AC-H.4, US-3, US-4 |
| **Preconditions** | - Promotion entry exists: promotion_id="promo-test-002", entry_id=1004, status=PENDING<br>- Admin JWT token with KB Curator role |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `POST /admin/kb/promotion-queue/promo-test-002/reject` with review_comment="Insufficient cross-agent citations" (no cooldown_days) | HTTP 200, response: status=REJECTED, cooldown_until = now + 30 days |
| 2 | Query `SELECT status, cooldown_until FROM kb_promotion_queue WHERE promotion_id = 'promo-test-002'` | status=REJECTED, cooldown_until ≈ 30 days from now |
| 3 | Query `SELECT scope FROM knowledge_entries WHERE id = 1004` | scope remains "USER" (not changed) |
| 4 | Trigger promotion scanner again | Entry 1004 excluded from scan (cooldown_until > now) |

**Test Data:** `admin-review-testdata.csv` row 2 (reject with default cooldown)
**Postconditions:** Entry rejected, cooldown active, scope unchanged

---

### TC-006: Outcome Feedback — mem_outcome Success Updates Quality Score & Ranking

| Field | Value |
|-------|-------|
| **ID** | TC-006 |
| **Priority** | Critical |
| **Type** | Functional |
| **Requirement** | UC-002 (Outcome Update), UC-004, BR-QS-03, BR-FL-01, BR-FL-02, BR-FL-03, AC-H.5, US-5 |
| **Preconditions** | - Entry 1005 has quality_score=70 (dimensions: faithfulness=80, token_coverage=75, outcome=50, confidence=80)<br>- CompositeScorer includes QualityFactorStrategy<br>- Retrieval returns entry 1005 at rank 5 for test query |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Record composite score before: call retrieval for test query, note entry 1005 rank and composite score | baseline_rank=5, baseline_composite recorded |
| 2 | Call MCP tool `mem_outcome` with entry_id=1005, outcome="success", note="Accurate answer" | QualityScorer updates outcome dimension to 100, recomputes total_score |
| 3 | Verify `quality_scores` for entry 1005: outcome=100, total_score increased | total_score > 70 (was 70) |
| 4 | Verify `knowledge_entries.quality_score` updated | denormalized column = new total_score |
| 5 | Call retrieval for same test query, note entry 1005 new rank and composite score | new_rank < baseline_rank (improved), new_composite > baseline_composite |
| 6 | Assert rank_delta = baseline_rank - new_rank > 0 | Ranking demonstrably improved |

**Test Data:** `quality-scoring-testdata.csv` row 4 (outcome update scenario)
**Postconditions:** Quality score increased, composite ranking improved, feedback loop proven

---

### TC-007: Loop Metrics API — Returns All Four Metrics

| Field | Value |
|-------|-------|
| **ID** | TC-007 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-005, BR-MET-01, BR-MET-02, BR-MET-03, AC-H.6, US-6 |
| **Preconditions** | - After TC-001 through TC-006 executed, DB has: citations=5, quality_scores=3, kb_promotion_queue: pending=1, approved=1, rejected=1<br>- Admin JWT token |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `GET /admin/kb/loop-metrics` | HTTP 200, response contains all 4 metrics |
| 2 | Verify `citations_recorded` = 5 | Matches DB count |
| 3 | Verify `entries_scored` = 3 | Matches DB count |
| 4 | Verify `promotion_candidates` = {pending: 1, approved: 1, rejected: 1} | Matches DB counts |
| 5 | Verify `promote_rate` = 50.0 (1 approved / (1+1) * 100) | Correct calculation |
| 6 | Verify `computed_at` is recent timestamp | Within last minute |

**Test Data:** Aggregated from previous test executions
**Postconditions:** Metrics exposed and accurate

---

### TC-008: Citation Recording — PII in Snippet Masked Before Insert

| Field | Value |
|-------|-------|
| **ID** | TC-008 |
| **Priority** | Critical |
| **Type** | Functional / Security |
| **Requirement** | UC-001, UC-006, BR-CIT-03, BR-PII-01, BR-PII-02, BR-PII-04, AC-H.7, US-7 |
| **Preconditions** | - Evidence ev-003 maps to chunk with content containing email "user@example.com"<br>- PiiDetector and CredentialDetector available<br>- Entry 1006, session "session-test-002" |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `POST /internal/memory/citations/record` with evidence_ids=["ev-003"] | HTTP 200, recorded=1 |
| 2 | Query `SELECT context FROM citations WHERE entry_id = 1006` | context contains "[REDACTED:EMAIL]" not "user@example.com" |
| 3 | Verify no PII in any citation context column | All citations PII-free |

**Test Data:** `pii-secret-samples.csv` row 1 (email in chunk content)
**Postconditions:** Citation recorded with masked PII

---

### TC-009: Quality Scoring — PII in Dimensions Masked

| Field | Value |
|-------|-------|
| **ID** | TC-009 |
| **Priority** | Critical |
| **Type** | Functional / Security |
| **Requirement** | UC-002, UC-006, BR-QS-04, BR-PII-01, BR-PII-03, AC-H.7, US-7 |
| **Preconditions** | - Answer text contains API key "sk-1234567890abcdef"<br>- Entry 1007, citations recorded |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `POST /internal/memory/quality/score` with answer containing API key | HTTP 200, quality score computed |
| 2 | Query `SELECT dimensions FROM quality_scores WHERE entry_id = 1007` | dimensions JSON does not contain raw API key; masked as "[REDACTED:API_KEY]" |
| 3 | Verify masking applied before upsert | No secret in DB |

**Test Data:** `pii-secret-samples.csv` row 3 (API key in answer)
**Postconditions:** Quality score stored with masked secrets

---

### TC-010: Promotion Scanner — PII in Reason Masked

| Field | Value |
|-------|-------|
| **ID** | TC-010 |
| **Priority** | Critical |
| **Type** | Functional / Security |
| **Requirement** | UC-003, UC-006, BR-PQ-10, BR-PII-01, AC-H.7, US-7 |
| **Preconditions** | - Entry 1008 meets criteria, but citation context snippets contain phone number<br>- Promotion scanner runs |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger promotion scanner for entry 1008 | Candidate queued |
| 2 | Query `SELECT reason FROM kb_promotion_queue WHERE entry_id = 1008` | reason contains "[REDACTED:PHONE]" not raw phone number |
| 3 | Verify no PII in queue reason | PII-free |

**Test Data:** `pii-secret-samples.csv` row 2 (phone in citation context)
**Postconditions:** Promotion queue reason masked

---

### TC-011: Admin Review — PII in Review Comment Masked

| Field | Value |
|-------|-------|
| **ID** | TC-011 |
| **Priority** | Critical |
| **Type** | Functional / Security |
| **Requirement** | UC-003, UC-006, BR-PQ-10, BR-PII-01, AC-H.7, US-7 |
| **Preconditions** | - Promotion entry promo-test-003 PENDING for entry 1009<br>- Admin provides review_comment with SSN "123-45-6789" |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `POST /admin/kb/promotion-queue/promo-test-003/approve` with review_comment="User John SSN 123-45-6789 approved" | HTTP 200 |
| 2 | Query `SELECT review_comment FROM kb_promotion_queue WHERE promotion_id = 'promo-test-003'` | review_comment contains "[REDACTED:SSN]" not raw SSN |
| 3 | Same test for reject with PII in comment | Masked on reject too |

**Test Data:** `pii-secret-samples.csv` row 4 (SSN in comment)
**Postconditions:** Admin review comments masked

---

### TC-012: Citation Recording — Async Non-Blocking (Fire-and-Forget)

| Field | Value |
|-------|-------|
| **ID** | TC-012 |
| **Priority** | High |
| **Type** | Functional / Performance |
| **Requirement** | UC-001, BR-CIT-04, BRD R-8, TDD §8.3 (answer API latency impact < 50ms) |
| **Preconditions** | - Entry 1010, session "session-test-003", 10 evidenceIds<br>- Generation Service calls dispatcher |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Measure time from dispatcher call to citation recorder return | Returns immediately (< 50ms) — does not wait for DB commits |
| 2 | Verify citations written in background | After 500ms, query shows 10 citations recorded |
| 3 | Simulate DB slowdown (lock) — answer API should not block | Answer returned to user before citation writes complete |

**Test Data:** `citation-testdata.csv` row 10 (10 evidenceIds)
**Postconditions:** Answer latency unaffected by citation recording

---

### TC-013: Quality Scoring — Faithfulness Computation Uses Embedding Similarity

| Field | Value |
|-------|-------|
| **ID** | TC-013 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-002, BR-QS-01, FSD §3.2.2 Step 3, TDD §5.2 QualityScorer.computeFaithfulness |
| **Preconditions** | - Entry 1011, answer semantically similar to cited chunks (high faithfulness)<br>- Embedding service available, flag faithfulness_embedding=true |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call quality scoring with high-faithfulness answer | faithfulness dimension ≥ 80 |
| 2 | Repeat with answer semantically divergent from citations | faithfulness dimension ≤ 40 |
| 3 | Verify cosine similarity used (not heuristic) | Scores correlate with semantic similarity |

**Test Data:** `quality-scoring-testdata.csv` rows 5-6 (high vs low faithfulness)
**Postconditions:** Faithfulness dimension reflects semantic grounding

---

### TC-014: Quality Scoring — Token Coverage Computation

| Field | Value |
|-------|-------|
| **ID** | TC-014 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-002, BR-QS-01, FSD §3.2.2 Step 4, TDD §5.2 QualityScorer.computeTokenCoverage |
| **Preconditions** | - Entry 1012, answer with 100 tokens, citations cover 80 tokens |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call quality scoring | token_coverage dimension = 80 (80%) |
| 2 | Repeat with answer 100 tokens, citations cover 30 tokens | token_coverage dimension = 30 (30%) |
| 3 | Verify formula: covered_tokens / total_answer_tokens * 100 | Correct calculation |

**Test Data:** `quality-scoring-testdata.csv` rows 7-8 (varying coverage)
**Postconditions:** Token coverage accurately computed

---

### TC-015: Quality Scoring — Confidence Computation (Weighted Avg)

| Field | Value |
|-------|-------|
| **ID** | TC-015 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-002, BR-QS-01, FSD §3.2.2 Step 5, TDD §5.2 QualityScorer.computeConfidence |
| **Preconditions** | - Entry 1013, retrieval_scores=[0.9, 0.8, 0.7], generation_confidence=0.95 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call quality scoring | confidence dimension = round(0.6 * avg(retrieval) + 0.4 * generation) * 100 |
| 2 | Verify calculation: avg_retrieval = 0.8, weighted = 0.6*0.8 + 0.4*0.95 = 0.86 → 86 | confidence = 86 |

**Test Data:** `quality-scoring-testdata.csv` row 9 (confidence calculation)
**Postconditions:** Confidence dimension correctly computed

---

### TC-016: Quality Scoring — Weights Match Promotion Criteria

| Field | Value |
|-------|-------|
| **ID** | TC-016 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-002, BR-QS-02, TDD §5.2 QualityScorer.WEIGHTS, FSD §3.5 promotion rules |
| **Preconditions** | - Entry 1014 with known dimension values |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Set dimensions: faithfulness=100, token_coverage=100, outcome=100, confidence=100 | total_score = 100 |
| 2 | Set dimensions: faithfulness=100, token_coverage=0, outcome=0, confidence=0 | total_score = 30 (0.30 * 100) |
| 3 | Set dimensions: faithfulness=0, token_coverage=100, outcome=0, confidence=0 | total_score = 25 (0.25 * 100) |
| 4 | Verify weights: faithfulness=0.30, token_coverage=0.25, outcome=0.25, confidence=0.20 | Matches promotion rules weights |

**Test Data:** `quality-scoring-testdata.csv` rows 10-12 (weight verification)
**Postconditions:** Quality score weights aligned with promotion criteria

---

### TC-017: Promotion Scanner — Cooldown Exclusion Query Uses Index

| Field | Value |
|-------|-------|
| **ID** | TC-017 |
| **Priority** | High |
| **Type** | Functional / Performance |
| **Requirement** | UC-003, BR-PQ-06, TDD §4.3 (idx_kpq_cooldown, idx_kpq_cooldown_status), AC-H.4 |
| **Preconditions** | - 100 entries in kb_promotion_queue with various cooldown_until values<br>- Indexes created per TDD §4.3 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run promotion scanner with EXPLAIN QUERY PLAN | Query uses idx_kpq_cooldown_status for cooldown exclusion |
| 2 | Verify scan completes < 30s for 34K entries (TDD §8.3) | Performance target met |
| 3 | Verify entries with cooldown_until > now excluded | Correct exclusion logic |

**Test Data:** `promotion-queue-testdata.csv` rows 10-15 (cooldown scenarios)
**Postconditions:** Cooldown exclusion efficient and correct

---

### TC-018: CompositeScorer — QualityFactorStrategy Applied

| Field | Value |
|-------|-------|
| **ID** | TC-018 |
| **Priority** | Critical |
| **Type** | Functional |
| **Requirement** | UC-004, BR-FL-02, TDD §5.2 QualityFactorStrategy, TDD §14.2 OI-1 |
| **Preconditions** | - CompositeScorer extended with QualityFactorStrategy<br>- Entry A: quality_score=100, Entry B: quality_score=50, Entry C: quality_score=0<br>- All other scoring factors equal |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Compute composite for Entry A (quality=100) | quality_factor = (100/100)*0.5 + 0.5 = 1.5 |
| 2 | Compute composite for Entry B (quality=50) | quality_factor = (50/100)*0.5 + 0.5 = 1.0 (neutral) |
| 3 | Compute composite for Entry C (quality=0) | quality_factor = (0/100)*0.5 + 0.5 = 0.5 |
| 4 | Verify composite ranking: A > B > C | Quality factor correctly influences ranking |

**Test Data:** `quality-scoring-testdata.csv` rows 13-15 (quality factor verification)
**Postconditions:** Quality factor strategy integrated and functional

---

## 2. Functional Test Cases — Alternative Flows

### TC-100: Citation Recording — Empty Evidence IDs (AF-1)

| Field | Value |
|-------|-------|
| **ID** | TC-100 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-001 AF-1, FSD §3.1.2 |
| **Preconditions** | - Generation Service returns answer with evidence_ids=[]<br>- Entry 1015, session "session-test-004" |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call citation recording with evidence_ids=[] | HTTP 200, recorded=0, skipped=0 |
| 2 | Query citations for entry 1015 | 0 rows |
| 3 | Verify warning logged | Log contains "No evidence IDs provided" |

**Test Data:** `citation-testdata.csv` row 3 (empty evidenceIds)
**Postconditions:** No citations recorded, graceful handling

---

### TC-101: Citation Recording — Partial Evidence IDs Unmapped (AF-2)

| Field | Value |
|-------|-------|
| **ID** | TC-101 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-001 AF-2, FSD §3.1.2 |
| **Preconditions** | - Evidence IDs: ["ev-004" (exists), "ev-999" (not in retrieval_evidence)]<br>- Entry 1016 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call citation recording with mixed evidenceIds | HTTP 200, recorded=1, skipped=1 |
| 2 | Query citations for entry 1016 | 1 row for ev-004 only |
| 3 | Verify warning logged for ev-999 | Log contains "evidenceId ev-999 not found in retrieval_evidence" |

**Test Data:** `citation-testdata.csv` row 4 (partial unmapped)
**Postconditions:** Valid citations recorded, invalid skipped

---

### TC-102: Citation Recording — Chunk Validation Fails (AF-3)

| Field | Value |
|-------|-------|
| **ID** | TC-102 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-001 AF-3, FSD §3.1.2 |
| **Preconditions** | - Evidence ev-005 maps to chunk ch-999 which is deleted/corrupted<br>- Entry 1017 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call citation recording with evidence_ids=["ev-005"] | HTTP 200, recorded=0, skipped=1 |
| 2 | Query citations for entry 1017 | 0 rows |
| 3 | Verify warning logged | Log contains "Chunk ch-999 not found in storage" |

**Test Data:** `citation-testdata.csv` row 5 (chunk validation fail)
**Postconditions:** No fabricated citation written

---

### TC-103: Quality Scoring — No Existing Row (AF-1)

| Field | Value |
|-------|-------|
| **ID** | TC-103 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-002 AF-1, FSD §3.2.2 |
| **Preconditions** | - Entry 1018 has no quality_scores row (first answer) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call initial quality scoring for entry 1018 | HTTP 200, new row INSERTED (not UPSERT) |
| 2 | Query quality_scores for entry 1018 | 1 row with computed dimensions |

**Test Data:** `quality-scoring-testdata.csv` row 13 (first scoring)
**Postconditions:** New quality_scores row created

---

### TC-104: Quality Scoring — Outcome Before Initial Scoring (AF-2)

| Field | Value |
|-------|-------|
| **ID** | TC-104 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-002 AF-2, FSD §3.2.2 |
| **Preconditions** | - Entry 1019 has no quality_scores row<br>- mem_outcome called first with outcome="success" |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `POST /internal/memory/quality/outcome` for entry 1019, outcome="success" | HTTP 200, row CREATED with outcome=100, other dims=50 (neutral) |
| 2 | Later call initial scoring for entry 1019 | Existing row UPDATED, faithfulness/token_coverage/confidence computed, outcome preserved at 100 |

**Test Data:** `quality-scoring-testdata.csv` row 14 (outcome first)
**Postconditions:** Quality score row created from outcome, then enriched

---

### TC-105: Promotion Scanner — No Candidates Meet Criteria (AF-1)

| Field | Value |
|-------|-------|
| **ID** | TC-105 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-003 AF-1, FSD §3.3.2 |
| **Preconditions** | - All USER scope entries have < 2 criteria met (e.g., quality_score=60, citations=1, access=3) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger promotion scanner | Scanner runs, returns 0 candidates queued |
| 2 | Query kb_promotion_queue for new PENDING entries | 0 new rows |

**Test Data:** `promotion-queue-testdata.csv` row 2 (no candidates)
**Postconditions:** Scanner completes without queue pollution

---

### TC-106: Promotion Scanner — Candidate Already PENDING (AF-2)

| Field | Value |
|-------|-------|
| **ID** | TC-106 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-003 AF-2, FSD §3.3.2, BR-PQ-07 |
| **Preconditions** | - Entry 1020 already has PENDING entry in kb_promotion_queue |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger promotion scanner | Scanner excludes entry 1020 (existing PENDING) |
| 2 | Verify no duplicate PENDING for entry 1020 | Count of PENDING for entry 1020 = 1 |

**Test Data:** `promotion-queue-testdata.csv` row 3 (existing pending)
**Postconditions:** No duplicate queue entries

---

### TC-107: Admin Approve — Entry Archived (AF-3)

| Field | Value |
|-------|-------|
| **ID** | TC-107 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-003 AF-3, FSD §3.3.2, TDD §3.7 error ENTRY_ARCHIVED |
| **Preconditions** | - Promotion entry promo-test-004 PENDING for entry 1021<br>- Entry 1021.archived = true |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call approve on promo-test-004 | HTTP 409, error: ENTRY_ARCHIVED "Entry is archived; cannot promote" |
| 2 | Verify queue status remains PENDING | Status unchanged |
| 3 | Verify entry scope unchanged | Still USER (or whatever it was) |

**Test Data:** `admin-review-testdata.csv` row 3 (archived entry)
**Postconditions:** Archived entries cannot be promoted

---

### TC-108: Feedback Loop — CompositeScorer Falls Back on Error (EF-1)

| Field | Value |
|-------|-------|
| **ID** | TC-108 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-004 EF-1, FSD §3.4.2, TDD §5.4 |
| **Preconditions** | - CompositeScorer throws error during quality_factor computation |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger quality update that causes CompositeScorer error | Error logged, fallback to previous composite score |
| 2 | Verify admin alerted | Alert mechanism triggered (log/error tracking) |
| 3 | Verify retrieval still works with previous scores | No system crash |

**Test Data:** Simulated CompositeScorer failure
**Postconditions:** Graceful degradation, no data loss

---

### TC-109: Citation Recording — Masking Failure Falls Back (EF-2)

| Field | Value |
|-------|-------|
| **ID** | TC-109 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-001 EF-2, FSD §3.1.2, BR-PII-05 |
| **Preconditions** | - PiiDetector throws exception during masking<br>- Entry 1022, evidence with PII |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call citation recording with evidence that triggers detector error | HTTP 200, citation recorded with context="[MASKED]" fallback |
| 2 | Query citation context | Contains "[MASKED]" not raw PII |
| 3 | Verify warning logged | Log contains masking failure |

**Test Data:** `pii-secret-samples.csv` row 5 (detector failure scenario)
**Postconditions:** Write not blocked, fallback masking applied

---

### TC-110: Quality Scoring — Faithfulness Embedding Failure (EF-1)

| Field | Value |
|-------|-------|
| **ID** | TC-110 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-002 EF-1, FSD §3.2.2, TDD feature flag faithfulness_embedding |
| **Preconditions** | - Embedding service unavailable<br>- Feature flag faithfulness_embedding=true<br>- Entry 1023 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call quality scoring | HTTP 200, faithfulness=50 (neutral fallback), warning logged |
| 2 | Verify total_score computed with fallback faithfulness | Other dimensions normal, total_score reflects fallback |

**Test Data:** `quality-scoring-testdata.csv` row 15 (embedding failure)
**Postconditions:** Graceful degradation, scoring continues

---

### TC-111: Quality Scoring — DB Upsert Retry Logic

| Field | Value |
|-------|-------|
| **ID** | TC-111 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-002 EF-2, FSD §3.2.2, TDD §5.4 (retry once with backoff) |
| **Preconditions** | - Simulated DB transient error on first upsert attempt<br>- Entry 1024 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call quality scoring with simulated DB error on first try | First attempt fails, retry after 100ms backoff, second succeeds |
| 2 | Verify quality_scores row exists | Row inserted on retry |
| 3 | Verify total retries = 1 | Only one retry attempted |

**Test Data:** Simulated transient DB error
**Postconditions:** Resilient DB writes

---

## 3. Functional Test Cases — Exception/Error Flows

### TC-200: Citation Recording — Invalid Entry ID (404)

| Field | Value |
|-------|-------|
| **ID** | TC-200 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-001 EF-1, TDD §3.2 error ENTRY_NOT_FOUND |
| **Preconditions** | - Entry 99999 does not exist in knowledge_entries |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call citation recording with entry_id=99999 | HTTP 404, error code ENTRY_NOT_FOUND |
| 2 | Verify no citations written | Citations table unchanged |

**Test Data:** `citation-testdata.csv` row 6 (invalid entry_id)
**Postconditions:** Proper error handling, no partial writes

---

### TC-201: Citation Recording — DB Constraint Violation (Duplicate)

| Field | Value |
|-------|-------|
| **ID** | TC-201 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-001 EF-1, TDD §3.2 error INTERNAL_ERROR, BR-CIT-05 (UNIQUE constraint) |
| **Preconditions** | - Citation already exists for entry_id=1025, cited_by="session-dup", context="chunk:ch-001|file:src/x.ts|page:1" |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call citation recording with same entry_id, cited_by, evidence mapping to same context | HTTP 200 (async fire-and-forget), recorded=1 (idempotent), skipped=0 |
| 2 | Verify only 1 citation row exists for that unique key | UNIQUE constraint handled gracefully |

**Test Data:** `citation-testdata.csv` row 7 (duplicate)
**Postconditions:** Idempotent citation recording

---

### TC-202: Quality Scoring — Invalid Entry ID (404)

| Field | Value |
|-------|-------|
| **ID** | TC-202 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-002, TDD §3.3 error ENTRY_NOT_FOUND |
| **Preconditions** | - Entry 99998 does not exist |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call quality scoring with entry_id=99998 | HTTP 404, error code ENTRY_NOT_FOUND |

**Test Data:** `quality-scoring-testdata.csv` row 16 (invalid entry)
**Postconditions:** Proper error response

---

### TC-203: Quality Scoring — Invalid Outcome Value (400)

| Field | Value |
|-------|-------|
| **ID** | TC-203 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-002 Outcome Update, TDD §3.4 error VALIDATION_ERROR |
| **Preconditions** | - Entry 1026 exists |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call outcome update with outcome="invalid_value" | HTTP 400, error code VALIDATION_ERROR "Invalid outcome: must be success/fail/partial" |

**Test Data:** `quality-scoring-testdata.csv` row 17 (invalid outcome)
**Postconditions:** Input validation enforced

---

### TC-204: Promotion Queue List — Unauthorized (401)

| Field | Value |
|-------|-------|
| **ID** | TC-204 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-003, TDD §3.6 error UNAUTHORIZED |
| **Preconditions** | - No JWT token provided |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `GET /admin/kb/promotion-queue` without Authorization header | HTTP 401, error code UNAUTHORIZED |

**Test Data:** N/A
**Postconditions:** Auth required for admin endpoints

---

### TC-205: Promotion Queue List — Forbidden (403)

| Field | Value |
|-------|-------|
| **ID** | TC-205 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-003, TDD §3.6 error FORBIDDEN |
| **Preconditions** | - JWT token with User role (not KB Curator/Admin) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `GET /admin/kb/promotion-queue` with User role token | HTTP 403, error code FORBIDDEN |

**Test Data:** N/A
**Postconditions:** Role-based access control enforced

---

### TC-206: Admin Approve — Not PENDING (409)

| Field | Value |
|-------|-------|
| **ID** | TC-206 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-003, TDD §3.7 error NOT_PENDING |
| **Preconditions** | - Promotion entry promo-test-005 status=APPROVED |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call approve on promo-test-005 | HTTP 409, error code NOT_PENDING "Only PENDING candidates can be approved" |

**Test Data:** `admin-review-testdata.csv` row 4 (already approved)
**Postconditions:** State transition validation enforced

---

### TC-207: Admin Reject — Cooldown Out of Range (400)

| Field | Value |
|-------|-------|
| **ID** | TC-207 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-003, TDD §3.8 error VALIDATION_ERROR |
| **Preconditions** | - Promotion entry promo-test-006 status=PENDING |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call reject with cooldown_days=0 | HTTP 400, error "Cooldown must be 1-365 days" |
| 2 | Call reject with cooldown_days=400 | HTTP 400, error "Cooldown must be 1-365 days" |

**Test Data:** `admin-review-testdata.csv` row 5 (invalid cooldown)
**Postconditions:** Input validation on cooldown_days

---

### TC-208: Admin Reject — Comment Too Long (400)

| Field | Value |
|-------|-------|
| **ID** | TC-208 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-003, TDD §3.7/3.8 error VALIDATION_ERROR |
| **Preconditions** | - Promotion entry promo-test-007 status=PENDING |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call approve with review_comment length=1001 | HTTP 400, error "Comment too long (max 1000 characters)" |
| 2 | Call reject with review_comment length=1001 | HTTP 400, same error |

**Test Data:** `admin-review-testdata.csv` row 6 (long comment)
**Postconditions:** Comment length validated

---

### TC-209: Loop Metrics — Unauthorized (401)

| Field | Value |
|-------|-------|
| **ID** | TC-209 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-005, TDD §3.9 error UNAUTHORIZED |
| **Preconditions** | - No JWT token |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `GET /admin/kb/loop-metrics` without token | HTTP 401, error UNAUTHORIZED |

**Test Data:** N/A
**Postconditions:** Auth required

---

### TC-210: CompositeScorer — DB Read Failure (500)

| Field | Quality |
|-------|---------|
| **ID** | TC-210 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-004 EF-1, TDD §5.4 |
| **Preconditions** | - Simulated DB connection failure during composite computation |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger retrieval that calls CompositeScorer | Error logged, fallback to previous composite, alert admin |
| 2 | Verify system doesn't crash | Retrieval continues with cached/previous scores |

**Test Data:** Simulated DB failure
**Postconditions:** Graceful error handling

---

## 4. Business Rule Validation

### TC-300: BR-CIT-01 — Citations Only for Resolvable Evidence IDs

| Field | Value |
|-------|-------|
| **ID** | TC-300 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-CIT-01, AC-H.1 |
| **Preconditions** | - Mix of resolvable and unresolvable evidenceIds |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call citation recording with evidence_ids=["ev-resolvable", "ev-unresolvable"] | Only resolvable evidenceId produces citation |
| 2 | Verify citation count = 1 | Unresolvable skipped |

**Test Data:** `citation-testdata.csv` row 4 (partial unmapped)
**Postconditions:** Rule enforced

---

### TC-301: BR-CIT-02 — No Fabricated Citations

| Field | Value |
|-------|-------|
| **ID** | TC-301 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-CIT-02, AC-H.1 (fabrication check) |
| **Preconditions** | - EvidenceId maps to chunk that doesn't exist in storage |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call citation recording with evidence pointing to deleted chunk | Citation skipped (recorded=0, skipped=1) |
| 2 | Verify no citation with context referencing non-existent chunk | Fabrication prevented |

**Test Data:** `citation-testdata.csv` row 5 (chunk validation fail)
**Postconditions:** Zero fabricated citations

---

### TC-302: BR-CIT-03 — Citation Context PII-Free

| Field | Value |
|-------|-------|
| **ID** | TC-302 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-CIT-03, BR-PII-01, BR-PII-02, BR-PII-04, AC-H.7 |
| **Preconditions** | - Citation context contains multiple PII types |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Record citation with email, phone, SSN in source snippet | All PII types masked: [REDACTED:EMAIL], [REDACTED:PHONE], [REDACTED:SSN] |
| 2 | Verify no raw PII in citations.context | DB clean |

**Test Data:** `pii-secret-samples.csv` rows 1-4 (multiple PII)
**Postconditions:** PII masking comprehensive

---

### TC-303: BR-CIT-04 — Async Non-Blocking

| Field | Value |
|-------|-------|
| **ID** | TC-303 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-CIT-04, BRD R-8, TDD §8.3 |
| **Preconditions** | - High-volume citation recording (50 parallel) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Fire 50 concurrent citation recording calls | All return immediately (< 50ms each) |
| 2 | Verify all citations eventually written | After 2s, all 50*evidenceIds citations in DB |

**Test Data:** `citation-testdata.csv` row 10 + concurrency
**Postconditions:** Non-blocking verified under load

---

### TC-304: BR-CIT-05 — UNIQUE Constraint Prevents Duplicates

| Field | Value |
|-------|-------|
| **ID** | TC-304 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-CIT-05, BRD §3.4 citations schema |
| **Preconditions** | - Existing citation with same (entry_id, cited_by, context) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Attempt duplicate citation insert | Handled gracefully (idempotent), recorded=1 |

**Test Data:** `citation-testdata.csv` row 7 (duplicate)
**Postconditions:** No duplicate rows

---

### TC-305: BR-QS-01 — Four Real Signals Used

| Field | Value |
|-------|-------|
| **ID** | TC-305 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-QS-01, AC-H.2 |
| **Preconditions** | - Quality scoring with known signal values |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Score entry with all 4 signals provided | dimensions contains all 4: faithfulness, token_coverage, outcome, confidence |
| 2 | Verify no signal missing or hardcoded | All computed from inputs |

**Test Data:** `quality-scoring-testdata.csv` row 1 (full signals)
**Postconditions:** Four-signal computation verified

---

### TC-306: BR-QS-02 — Weights Correct

| Field | Value |
|-------|-------|
| **ID** | TC-306 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-QS-02, TDD §5.2 WEIGHTS |
| **Preconditions** | - Controlled dimension values |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Test each weight in isolation (TC-016) | faithfulness=0.30, token_coverage=0.25, outcome=0.25, confidence=0.20 |

**Test Data:** `quality-scoring-testdata.csv` rows 10-12
**Postconditions:** Weights match promotion criteria

---

### TC-307: BR-QS-03 — Outcome Updated Only via mem_outcome

| Field | Value |
|-------|-------|
| **ID** | TC-307 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-QS-03, AC-H.5 |
| **Preconditions** | - Entry with initial outcome=50 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call initial scoring — outcome=50 | Verified |
| 2 | Call mem_outcome success — outcome=100 | Verified |
| 3 | Call mem_outcome fail — outcome=0 | Verified |
| 4 | Call mem_outcome partial — outcome=50 | Verified |
| 5 | Verify no other path changes outcome | Direct DB update not possible via API |

**Test Data:** `quality-scoring-testdata.csv` row 4 + outcome updates
**Postconditions:** Outcome exclusively via mem_outcome

---

### TC-308: BR-QS-04 — Score Range 0-100, Dimensions JSON

| Field | Value |
|-------|-------|
| **ID** | TC-308 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-QS-04, BRD §3.4 quality_scores schema |
| **Preconditions** | - Various signal combinations |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Score with all dims=100 | total_score=100 |
| 2 | Score with all dims=0 | total_score=0 |
| 3 | Verify dimensions stored as valid JSON | Parseable, contains 4 keys |

**Test Data:** `quality-scoring-testdata.csv` rows 18-19 (boundary scores)
**Postconditions:** Score range and format correct

---

### TC-309: BR-QS-05 — Denormalized Column Synced

| Field | Value |
|-------|-------|
| **ID** | TC-309 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-QS-05, BRD §3.4 supporting column, rules.ts:65 |
| **Preconditions** | - Quality score updated |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call quality scoring or outcome update | knowledge_entries.quality_score = quality_scores.total_score |
| 2 | Verify sync on both initial scoring and outcome update | Always in sync |

**Test Data:** `quality-scoring-testdata.csv` rows 1, 4
**Postconditions:** Denormalized column always current

---

### TC-310: BR-QS-06 — Scores Vary with Signals (Non-Constant)

| Field | Value |
|-------|-------|
| **ID** | TC-310 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-QS-06, AC-H.2 interpretation |
| **Preconditions** | - Two entries with different signal profiles |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Score entry A (high signals) → score_A | score_A > 70 |
| 2 | Score entry B (low signals) → score_B | score_B < 50 |
| 3 | Assert score_A != score_B | Non-constant proven |

**Test Data:** `quality-scoring-testdata.csv` rows 1, 2 (high vs low)
**Postconditions:** Variable scores verified

---

### TC-311: BR-PQ-01 — Promotion Criteria Correct

| Field | Value |
|-------|-------|
| **ID** | TC-311 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-PQ-01, BRD §3.5, rules.ts |
| **Preconditions** | - Entries with known criteria values |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Entry with citations=3, access=10, quality=80, cross_agent=3 | Criteria met: 4 (all), score = 30+25+25+20 = 100 |
| 2 | Entry with citations=1, access=3, quality=60, cross_agent=0 | Criteria met: 0, score = 0 |
| 3 | Verify point allocation: citations≥2=+30, access≥5=+25, quality≥70=+25, cross_agent≥2=+20 | Matches rules.ts |

**Test Data:** `promotion-queue-testdata.csv` rows 1, 2 (criteria verification)
**Postconditions:** Criteria evaluation correct

---

### TC-312: BR-PQ-02 — minCriteriaMet = 2

| Field | Value |
|-------|-------|
| **ID** | TC-312 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-PQ-02, scan-queue.ts:67 |
| **Preconditions** | - Entries meeting exactly 1 or 2 criteria |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Entry meets 1 criterion (e.g., only quality≥70) | NOT queued (criteria_met=1 < 2) |
| 2 | Entry meets 2 criteria (e.g., citations≥2 + quality≥70) | QUEUED (criteria_met=2 ≥ 2) |

**Test Data:** `promotion-queue-testdata.csv` rows 3-4 (1 vs 2 criteria)
**Postconditions:** Minimum criteria threshold enforced

---

### TC-313: BR-PQ-03 — minQualityScore = 70

| Field | Value |
|-------|-------|
| **ID** | TC-313 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-PQ-03, rules.ts:28 |
| **Preconditions** | - Entries with quality_score 69 vs 70 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Entry quality=69, meets other criteria | Quality criterion NOT met (+0 points) |
| 2 | Entry quality=70, meets other criteria | Quality criterion MET (+25 points) |

**Test Data:** `promotion-queue-testdata.csv` rows 5-6 (boundary 69/70)
**Postconditions:** Threshold 70 enforced

---

### TC-314: BR-PQ-04 — minAgeHours = 24

| Field | Value |
|-------|-------|
| **ID** | TC-314 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-PQ-04, scan-queue.ts:49 |
| **Preconditions** | - Entry created 12h ago vs 36h ago, both meet criteria |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Entry age=12h, meets 2 criteria | EXCLUDED from scan (age < 24h) |
| 2 | Entry age=36h, meets 2 criteria | INCLUDED in scan (age ≥ 24h) |

**Test Data:** `promotion-queue-testdata.csv` rows 7-8 (age boundary)
**Postconditions:** Age requirement enforced

---

### TC-315: BR-PQ-05 — autoApproveToProject = false

| Field | Value |
|-------|-------|
| **ID** | TC-315 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-PQ-05, scan-queue.ts:97, BRD §3.6 K6, §3.2 X-1 |
| **Preconditions** | - Scanner runs with candidate meeting all criteria |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger scanner for high-scoring candidate | Candidate queued as PENDING, NOT auto-approved |
| 2 | Verify status = PENDING | Human review required |

**Test Data:** `promotion-queue-testdata.csv` row 9 (auto-approve check)
**Postconditions:** Governance guardrail enforced

---

### TC-316: BR-PQ-06 — Cooldown Exclusion

| Field | Value |
|-------|-------|
| **ID** | TC-316 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-PQ-06, AC-H.4, TDD §4.3 idx_kpq_cooldown |
| **Preconditions** | - Entry rejected with cooldown_until = future |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger scanner while cooldown active | Entry excluded from candidate list |
| 2 | Wait for cooldown to expire (or set past) | Entry re-eligible for scan |

**Test Data:** `promotion-queue-testdata.csv` rows 10-15 (cooldown scenarios)
**Postconditions:** Cooldown respected

---

### TC-317: BR-PQ-07 — PENDING/APPROVED Exclusion

| Field | Value |
|-------|-------|
| **ID** | TC-317 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-PQ-07, scan-queue.ts:57-62 |
| **Preconditions** | - Entries with PENDING and APPROVED status in queue |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger scanner | Entries with PENDING/APPROVED excluded |
| 2 | Verify only entries with no queue entry or REJECTED (cooldown expired) considered | Correct exclusion |

**Test Data:** `promotion-queue-testdata.csv` rows 3, 9 (existing queue entries)
**Postconditions:** Queue status exclusion enforced

---

### TC-318: BR-PQ-08 — Approve Updates Scope

| Field | Value |
|-------|-------|
| **ID** | TC-318 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-PQ-08, BRD §3.4 kb_promotion_queue schema |
| **Preconditions** | - PENDING entry with source_tier=USER, target_tier=PROJECT |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Admin approves | knowledge_entries.scope = PROJECT |
| 2 | Verify queue status = APPROVED | Status updated |

**Test Data:** `admin-review-testdata.csv` row 1
**Postconditions:** Scope promotion on approve

---

### TC-319: BR-PQ-09 — Reject Sets Cooldown

| Field | Value |
|-------|-------|
| **ID** | TC-319 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-PQ-09, BRD §3.4, kb-admin.service.ts |
| **Preconditions** | - PENDING entry |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Admin rejects with cooldown_days=14 | cooldown_until = now + 14 days |
| 2 | Admin rejects without cooldown_days | cooldown_until = now + 30 days (default) |

**Test Data:** `admin-review-testdata.csv` rows 2, 7 (custom vs default cooldown)
**Postconditions:** Cooldown correctly set

---

### TC-320: BR-PQ-10 — PII-Free Reason and Comments

| Field | Value |
|-------|-------|
| **ID** | TC-320 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-PQ-10, AC-H.7, BR-PII-01 |
| **Preconditions** | - Promotion reason generated from criteria with PII in snippets<br>- Admin comment with PII |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Scanner queues candidate with PII in citation contexts | reason masked (PII-free) |
| 2 | Admin approves with PII in comment | review_comment masked |
| 3 | Admin rejects with PII in comment | review_comment masked |

**Test Data:** `pii-secret-samples.csv` rows 1-4, `admin-review-testdata.csv` rows 2, 7
**Postconditions:** All queue text PII-free

---

### TC-321: BR-FL-01 — Outcome Changes Quality Score

| Field | Value |
|-------|-------|
| **ID** | TC-321 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-FL-01, AC-H.5 |
| **Preconditions** | - Entry with baseline quality score |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call mem_outcome success | quality_score increases |
| 2 | Call mem_outcome fail | quality_score decreases |
| 3 | Verify outcome dimension directly maps: success=100, partial=50, fail=0 | Direct mapping |

**Test Data:** `quality-scoring-testdata.csv` row 4
**Postconditions:** Outcome → quality score link proven

---

### TC-322: BR-FL-02 — CompositeScorer Consumes quality_score

| Field | Value |
|-------|-------|
| **ID** | TC-322 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-FL-02, TDD §5.2 QualityFactorStrategy, OI-1 |
| **Preconditions** | - CompositeScorer extended with QualityFactorStrategy |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify CompositeScorer strategies include QualityFactorStrategy | Strategy registered |
| 2 | Verify quality_factor applied as multiplier to composite | TC-018 verified |

**Test Data:** `quality-scoring-testdata.csv` rows 13-15
**Postconditions:** Quality factor integrated in ranking

---

### TC-323: BR-FL-03 — Before/After Test Proves Ranking Change

| Field | Value |
|-------|-------|
| **ID** | TC-323 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-FL-03, AC-H.5 interpretation |
| **Preconditions** | - Test query returns entry at known rank |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute TC-006 (full feedback loop test) | rank_delta > 0 proven |

**Test Data:** TC-006 test data
**Postconditions:** Ranking change demonstrated

---

### TC-324: BR-FL-04 — Ranking Change Measurable

| Field | Value |
|-------|-------|
| **ID** | TC-324 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-FL-04, AC-H.5 |
| **Preconditions** | - Same test query before and after |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Measure rank position delta | rank_delta = integer (e.g., 5 → 3 = +2) |
| 2 | Verify delta ≠ 0 | Measurable change |

**Test Data:** TC-006 test data
**Postconditions:** Quantifiable ranking improvement

---

## 5. Boundary & Negative Testing

### TC-400: Citation Recording — Max Evidence IDs (100)

| Field | Value |
|-------|-------|
| **ID** | TC-400 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | TDD §3.2 validation (max 100 items) |
| **Preconditions** | - Entry 1027, 100 evidenceIds |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call citation recording with 100 evidenceIds | HTTP 200, recorded=100 (or skipped for invalid) |
| 2 | Call with 101 evidenceIds | HTTP 400 VALIDATION_ERROR |

**Test Data:** `citation-testdata.csv` row 8 (100 IDs), row 9 (101 IDs)
**Postconditions:** Array length boundary enforced

---

### TC-401: Citation Recording — Max Answer Text (50000)

| Field | Value |
|-------|-------|
| **ID** | TC-401 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | TDD §3.2 validation (max 50000 chars) |
| **Preconditions** | - Entry 1028 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call with answer_text 50000 chars | HTTP 200 |
| 2 | Call with answer_text 50001 chars | HTTP 400 VALIDATION_ERROR |

**Test Data:** `citation-testdata.csv` rows 11-12 (boundary lengths)
**Postconditions:** String length boundary enforced

---

### TC-402: Quality Scoring — Retrieval Scores Range 0-1

| Field | Value |
|-------|-------|
| **ID** | TC-402 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | TDD §3.3 validation (0-1 range) |
| **Preconditions** | - Entry 1029 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call with retrieval_scores=[0.0, 1.0] | HTTP 200 |
| 2 | Call with retrieval_scores=[-0.1] | HTTP 400 |
| 3 | Call with retrieval_scores=[1.1] | HTTP 400 |

**Test Data:** `quality-scoring-testdata.csv` rows 20-22 (boundary scores)
**Postconditions:** Score range validated

---

### TC-403: Quality Scoring — Generation Confidence Range 0-1

| Field | Value |
|-------|-------|
| **ID** | TC-403 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | TDD §3.3 validation (0-1 range) |
| **Preconditions** | - Entry 1030 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call with generation_confidence=0.0 | HTTP 200 |
| 2 | Call with generation_confidence=1.0 | HTTP 200 |
| 3 | Call with generation_confidence=-0.1 | HTTP 400 |
| 4 | Call with generation_confidence=1.1 | HTTP 400 |

**Test Data:** `quality-scoring-testdata.csv` rows 23-26 (boundary confidence)
**Postconditions:** Confidence range validated

---

### TC-404: Quality Scoring — Outcome Enum Validation

| Field | Value |
|-------|-------|
| **ID** | TC-404 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | TDD §3.4 validation (enum) |
| **Preconditions** | - Entry 1031 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call with outcome="success" | HTTP 200 |
| 2 | Call with outcome="fail" | HTTP 200 |
| 3 | Call with outcome="partial" | HTTP 200 |
| 4 | Call with outcome="SUCCESS" (case) | HTTP 400 |
| 5 | Call with outcome="" (empty) | HTTP 400 |
| 6 | Call with outcome=null | HTTP 400 |

**Test Data:** `quality-scoring-testdata.csv` rows 17, 27-29 (enum validation)
**Postconditions:** Enum strictly validated

---

### TC-405: Promotion Queue — Pagination Limits

| Field | Value |
|-------|-------|
| **ID** | TC-405 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | TDD §3.6 validation (limit 1-200) |
| **Preconditions** | - 50 PENDING entries in queue |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call with limit=1 | Returns 1 item |
| 2 | Call with limit=200 | Returns 50 items (all) |
| 3 | Call with limit=0 | HTTP 400 |
| 4 | Call with limit=201 | HTTP 400 |
| 5 | Call with offset=10, limit=10 | Returns items 11-20 |

**Test Data:** `promotion-queue-testdata.csv` pagination scenarios
**Postconditions:** Pagination boundaries enforced

---

### TC-406: Admin Reject — Cooldown Days Boundary

| Field | Value |
|-------|-------|
| **ID** | TC-406 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | TDD §3.8 validation (1-365) |
| **Preconditions** | - PENDING entry promo-test-008 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call reject with cooldown_days=1 | HTTP 200, cooldown_until = +1 day |
| 2 | Call reject with cooldown_days=365 | HTTP 200, cooldown_until = +365 days |
| 3 | Call reject with cooldown_days=0 | HTTP 400 |
| 4 | Call reject with cooldown_days=366 | HTTP 400 |

**Test Data:** `admin-review-testdata.csv` rows 8-11 (cooldown boundaries)
**Postconditions:** Cooldown range enforced

---

### TC-407: Admin Comment — Max Length 1000

| Field | Value |
|-------|-------|
| **ID** | TC-407 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | TDD §3.7/3.8 validation (max 1000) |
| **Preconditions** | - PENDING entry promo-test-009 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call approve with comment 1000 chars | HTTP 200 |
| 2 | Call approve with comment 1001 chars | HTTP 400 |

**Test Data:** `admin-review-testdata.csv` row 6 (1001 chars)
**Postconditions:** Comment length boundary enforced

---

### TC-408: Citation Recording — Null/Empty cited_by

| Field | Value |
|-------|-------|
| **ID** | TC-408 |
| **Priority** | Medium |
| **Type** | Negative |
| **Requirement** | TDD §3.2 validation (non-empty) |
| **Preconditions** | - Entry 1032 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call with cited_by="" | HTTP 400 VALIDATION_ERROR |
| 2 | Call with cited_by=null | HTTP 400 VALIDATION_ERROR |

**Test Data:** `citation-testdata.csv` row 13 (empty cited_by)
**Postconditions:** Required field validation

---

### TC-409: Quality Scoring — Null answer_text

| Field | Value |
|-------|-------|
| **ID** | TC-409 |
| **Priority** | Medium |
| **Type** | Negative |
| **Requirement** | TDD §3.3 validation (non-empty) |
| **Preconditions** | - Entry 1033 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call with answer_text="" | HTTP 400 VALIDATION_ERROR |
| 2 | Call with answer_text=null | HTTP 400 VALIDATION_ERROR |

**Test Data:** `quality-scoring-testdata.csv` row 30 (empty answer)
**Postconditions:** Required field validation

---

### TC-410: Promotion Scanner — Empty USER Scope Table

| Field | Value |
|-------|-------|
| **ID** | TC-410 |
| **Priority** | Medium |
| **Type** | Negative |
| **Requirement** | UC-003, scanner base query |
| **Preconditions** | - No entries with scope=USER, not archived |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger promotion scanner | Returns 0 candidates, no errors |

**Test Data:** Empty test DB
**Postconditions:** Graceful handling of empty candidate set

---

### TC-411: Quality Scoring — Empty Citations Array

| Field | Value |
|-------|-------|
| **ID** | TC-411 |
| **Priority** | Medium |
| **Type** | Negative |
| **Requirement** | UC-002, FSD §3.2.2 |
| **Preconditions** | - Entry 1034, citations=[] |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call quality scoring with empty citations | HTTP 200, token_coverage=0, faithfulness=50 (neutral) |
| 2 | Verify score computed with neutral citation-dependent dims | Score based on confidence + outcome only |

**Test Data:** `quality-scoring-testdata.csv` row 31 (no citations)
**Postconditions:** Graceful handling of missing citations

---

### TC-412: Citation Recording — Special Characters in Context

| Field | Value |
|-------|-------|
| **ID** | TC-412 |
| **Priority** | Medium |
| **Type** | Negative |
| **Requirement** | UC-001, masking robustness |
| **Preconditions** | - Chunk content with Unicode, emojis, SQL injection attempts |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Record citation with chunk containing "😀🎉'; DROP TABLE--"<br>2 | Citation recorded, special chars preserved (not PII), no SQL injection |

**Test Data:** `citation-testdata.csv` row 14 (special chars)
**Postconditions:** Input sanitization not needed (parameterized queries), masking handles PII only

---

### TC-413: Quality Scoring — Very Long Answer (50000 tokens)

| Field | Value |
|-------|-------|
| **ID** | TC-413 |
| **Priority** | Medium |
| **Type** | Boundary / Performance |
| **Requirement** | UC-002, TDD §8.3 quality scoring < 1000ms |
| **Preconditions** | - Entry 1035, answer with 50000 chars |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call quality scoring | Completes < 1000ms (TDD target) |
| 2 | Verify token_coverage computation handles large input | No timeout, correct % |

**Test Data:** `quality-scoring-testdata.csv` row 32 (large answer)
**Postconditions:** Performance target met for large input

---

### TC-414: Promotion Scanner — 34K Entries Performance

| Field | Value |
|-------|-------|
| **ID** | TC-414 |
| **Priority** | Medium |
| **Type** | Performance / Boundary |
| **Requirement** | UC-003, TDD §8.3 scanner < 30s |
| **Preconditions** | - 34,564 knowledge_entries (production baseline) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger full promotion scan | Completes < 30 seconds |
| 2 | Verify idx_ke_promotion_scan used | Query plan shows index |

**Test Data:** Production-scale test DB
**Postconditions:** Scanner performance target met

---

### TC-415: Concurrent Citation Recording — 50 Parallel

| Field | Value |
|-------|-------|
| **ID** | TC-415 |
| **Priority** | Medium |
| **Type** | Performance / Concurrency |
| **Requirement** | UC-001, BR-CIT-04, TDD §8.3 |
| **Preconditions** | - 50 sessions, each with 5 evidenceIds |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Fire 50 concurrent citation recording requests | All return < 50ms |
| 2 | Verify all citations written correctly | 250 citations in DB, no duplicates/loss |
| 3 | Verify no race conditions on UNIQUE constraint | Idempotent handling |

**Test Data:** `citation-testdata.csv` row 10 × 50 concurrent
**Postconditions:** Concurrency safe, performance target met

---

## 6. UI/UX Testing

### TC-500: KB Promotion Queue — Table Displays PENDING Entries

| Field | Value |
|-------|-------|
| **ID** | TC-500 |
| **Priority** | Medium |
| **Type** | UI/UX |
| **Requirement** | FSD §3.3.5 Screen: KB Promotion Queue, Element 1 |
| **Preconditions** | - Admin logged in, 3 PENDING entries in queue<br>- Navigate to /admin/kb/promotion-queue |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Load promotion queue page | Table shows 3 rows with: entry title, source→target, reason, score, created_at |
| 2 | Verify columns sortable | Click column headers → sorts ascending/descending |
| 3 | Verify filterable | Filter by status/source/target works |

**Test Data:** `promotion-queue-testdata.csv` rows 1, 3, 9
**Postconditions:** Queue table functional

---

### TC-501: KB Promotion Queue — Approve Button Works

| Field | Value |
|-------|-------|
| **ID** | TC-501 |
| **Priority** | Medium |
| **Type** | UI/UX |
| **Requirement** | FSD §3.3.5 Element 2 |
| **Preconditions** | - PENDING entry in queue table |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Click Approve button on PENDING row | Modal/confirmation appears |
| 2 | Submit approve | Row status changes to APPROVED, success toast shown |
| 3 | Verify button disabled for non-PENDING | APPROVED/REJECTED rows have disabled Approve |

**Test Data:** `admin-review-testdata.csv` row 1
**Postconditions:** Approve flow works in UI

---

### TC-502: KB Promotion Queue — Reject Button Opens Modal

| Field | Value |
|-------|-------|
| **ID** | TC-502 |
| **Priority** | Medium |
| **Type** | UI/UX |
| **Requirement** | FSD §3.3.5 Element 3, 4, 5 |
| **Preconditions** | - PENDING entry in queue table |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Click Reject button | Modal opens with: comment textarea, cooldown_days input (default 30) |
| 2 | Fill comment, submit | Row status changes to REJECTED, cooldown_until shown |
| 3 | Verify button disabled for non-PENDING | APPROVED/REJECTED rows have disabled Reject |

**Test Data:** `admin-review-testdata.csv` row 2
**Postconditions:** Reject flow works in UI

---

### TC-503: KB Promotion Queue — Cooldown Days Input Validation

| Field | Value |
|-------|-------|
| **ID** | TC-503 |
| **Priority** | Medium |
| **Type** | UI/UX |
| **Requirement** | FSD §3.3.5 Element 4 |
| **Preconditions** | - Reject modal open |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Enter cooldown_days=0 | Validation error shown |
| 2 | Enter cooldown_days=366 | Validation error shown |
| 3 | Enter cooldown_days=14 | Accepts, submits successfully |

**Test Data:** `admin-review-testdata.csv` rows 8-11
**Postconditions:** Client-side validation works

---

### TC-504: KB Loop Metrics Dashboard — Four Metric Cards

| Field | Value |
|-------|-------|
| **ID** | TC-504 |
| **Priority** | Medium |
| **Type** | UI/UX |
| **Requirement** | FSD §3.5.5 Screen: KB Loop Metrics Dashboard |
| **Preconditions** | - Admin logged in, metrics available<br>- Navigate to /admin/kb/loop-metrics |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Load metrics dashboard | 4 metric cards visible: Citations Recorded, Entries Scored, Pending Candidates, Promote Rate |
| 2 | Verify values match API | Card numbers = GET /admin/kb/loop-metrics response |
| 3 | Click Refresh | Values update from API |

**Test Data:** Aggregated from test executions
**Postconditions:** Dashboard displays accurate metrics

---

### TC-505: KB Loop Metrics — Promote Rate Color Coding

| Field | Value |
|-------|-------|
| **ID** | TC-505 |
| **Priority** | Medium |
| **Type** | UI/UX |
| **Requirement** | FSD §3.5.5 Element 4 |
| **Preconditions** | - Metrics dashboard loaded |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Promote rate ≥ 80% | Card shows green |
| 2 | Promote rate 50-79% | Card shows yellow |
| 3 | Promote rate < 50% | Card shows red |

**Test Data:** `promotion-queue-testdata.csv` with varying rates
**Postconditions:** Visual indicators correct

---

### TC-506: KB Entry Detail — Quality Score Display

| Field | Value |
|-------|-------|
| **ID** | TC-506 |
| **Priority** | Medium |
| **Type** | UI/UX |
| **Requirement** | TDD §10.5 Screen: KB Entry Detail (Quality) |
| **Preconditions** | - Entry with quality_score=78, citations=5<br>- Navigate to /admin/kb/entries/{id} |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Load entry detail page | Shows quality_score=78, citations count=5, promotion history |
| 2 | Verify promotion history shows queue entries | Links to promotion queue entries |

**Test Data:** `quality-scoring-testdata.csv` row 1 + promotion data
**Postconditions:** Entry detail shows quality info

---

### TC-507: Responsive Design — Admin Screens Mobile

| Field | Value |
|-------|-------|
| **ID** | TC-507 |
| **Priority** | Low |
| **Type** | UI/UX |
| **Requirement** | General UI responsiveness |
| **Preconditions** | - Viewport 375x667 (mobile) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Load promotion queue on mobile | Table scrolls horizontally, actions accessible |
| 2 | Load metrics dashboard on mobile | Cards stack vertically, readable |

**Test Data:** N/A
**Postconditions:** Mobile usable

---

### TC-508: Accessibility — Keyboard Navigation

| Field | Value |
|-------|-------|
| **ID** | TC-508 |
| **Priority** | Medium |
| **Type** | UI/UX |
| **Requirement** | WCAG 2.1 AA |
| **Preconditions** | - Admin screens loaded |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Tab through promotion queue | All interactive elements reachable |
| 2 | Enter/Space activates buttons | Approve/Reject work via keyboard |
| 3 | Focus indicators visible | Clear focus rings |

**Test Data:** N/A
**Postconditions:** Keyboard accessible

---

## 7. Non-Functional Testing

### TC-600: Citation Recording Latency — p95 < 500ms

| Field | Value |
|-------|-------|
| **ID** | TC-600 |
| **Priority** | Medium |
| **Type** | Performance |
| **Requirement** | TDD §8.3, BRD R-8 |
| **Preconditions** | - Warm system, 10 evidenceIds per call |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run 100 citation recording calls, measure p95 latency | p95 < 500ms |

**Test Data:** `performance-testdata.csv` citation scenarios
**Postconditions:** Latency target met

---

### TC-601: Quality Scoring Latency — p95 < 1000ms

| Field | Value |
|-------|-------|
| **ID** | TC-601 |
| **Priority** | Medium |
| **Type** | Performance |
| **Requirement** | TDD §8.3 |
| **Preconditions** | - Warm system, embedding service available |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run 100 quality scoring calls, measure p95 latency | p95 < 1000ms |

**Test Data:** `performance-testdata.csv` quality scenarios
**Postconditions:** Latency target met

---

### TC-602: Outcome Feedback Latency — p95 < 200ms

| Field | Value |
|-------|-------|
| **ID** | TC-602 |
| **Priority** | Medium |
| **Type** | Performance |
| **Requirement** | TDD §8.3 |
| **Preconditions** | - Warm system |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run 100 outcome update calls, measure p95 latency | p95 < 200ms |

**Test Data:** `performance-testdata.csv` outcome scenarios
**Postconditions:** Latency target met

---

### TC-603: Promotion Scanner Duration — < 30s

| Field | Value |
|-------|-------|
| **ID** | TC-603 |
| **Priority** | Medium |
| **Type** | Performance |
| **Requirement** | TDD §8.3 |
| **Preconditions** | - 34K knowledge_entries |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger full promotion scan, measure duration | < 30 seconds |

**Test Data:** `performance-testdata.csv` scanner scenario
**Postconditions:** Duration target met

---

### TC-604: Admin Queue List API — p95 < 200ms

| Field | Value |
|-------|-------|
| **ID** | TC-604 |
| **Priority** | Medium |
| **Type** | Performance |
| **Requirement** | TDD §8.3 |
| **Preconditions** | - 50 PENDING entries |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run 100 GET /admin/kb/promotion-queue calls | p95 < 200ms |

**Test Data:** `performance-testdata.csv` queue list scenarios
**Postconditions:** Latency target met

---

### TC-605: Loop Metrics API — p95 < 100ms

| Field | Value |
|-------|-------|
| **ID** | TC-605 |
| **Priority** | Medium |
| **Type** | Performance |
| **Requirement** | TDD §8.3 |
| **Preconditions** | - Warm system |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run 100 GET /admin/kb/loop-metrics calls | p95 < 100ms |

**Test Data:** `performance-testdata.csv` metrics scenarios
**Postconditions:** Latency target met

---

### TC-606: Answer API Latency Impact — < 50ms

| Field | Value |
|-------|-------|
| **ID** | TC-606 |
| **Priority** | Medium |
| **Type** | Performance |
| **Requirement** | TDD §8.3, BRD R-8 |
| **Preconditions** | - Measure answer API with and without loop async writes |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Baseline: answer API without loop | Record latency |
| 2 | With loop: answer API with citation + quality async writes | Latency increase < 50ms |

**Test Data:** `performance-testdata.csv` answer API scenarios
**Postconditions:** Loop adds minimal latency

---

### TC-607: Security — Admin Endpoints Require Auth

| Field | Value |
|-------|-------|
| **ID** | TC-607 |
| **Priority** | High |
| **Type** | Security |
| **Requirement** | TDD §7.1, §7.2, TC-204, TC-205, TC-209 |
| **Preconditions** | - All admin endpoints |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Test each admin endpoint without token | All return 401 |
| 2 | Test each admin endpoint with User role token | All return 403 |

**Test Data:** N/A
**Postconditions:** AuthZ enforced on all admin endpoints

---

### TC-608: Security — Internal Endpoints Not Exposed Externally

| Field | Value |
|-------|-------|
| **ID** | TC-608 |
| **Priority** | High |
| **Type** | Security |
| **Requirement** | TDD §3.1 (internal endpoints), §7.1 |
| **Preconditions** | - External request to internal endpoints |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call POST /internal/memory/citations/record from external (no internal auth) | 401/403 or not routable |
| 2 | Verify internal endpoints only accessible service-to-service | Network isolation |

**Test Data:** N/A
**Postconditions:** Internal endpoints protected

---

### TC-609: Security — PII Masking on All Loop Writes

| Field | Value |
|-------|-------|
| **ID** | TC-609 |
| **Priority** | Critical |
| **Type** | Security |
| **Requirement** | BR-PII-01 to BR-PII-05, AC-H.7, TC-008 to TC-011 |
| **Preconditions** | - PII/secret test data in all loop write paths |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Citations with PII → context masked | Verified TC-008 |
| 2 | Quality scores with PII → dimensions masked | Verified TC-009 |
| 3 | Promotion reason with PII → reason masked | Verified TC-010 |
| 4 | Review comments with PII → comment masked | Verified TC-011 |
| 5 | Logs with PII → log output masked | Verify log files |

**Test Data:** `pii-secret-samples.csv` all rows
**Postconditions:** Zero PII leakage in any loop artifact

---

### TC-610: Security — SQL Injection Prevention

| Field | Value |
|-------|-------|
| **ID** | TC-610 |
| **Priority** | High |
| **Type** | Security |
| **Requirement** | General security, parameterized queries |
| **Preconditions** | - Input fields with SQL injection payloads |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Test all string inputs with '; DROP TABLE-- | No SQL execution, treated as literal |
| 2 | Verify parameterized queries used in all DB access | Code review + test |

**Test Data:** `citation-testdata.csv` row 14, `quality-scoring-testdata.csv` row 33
**Postconditions:** SQL injection prevented

---

### TC-611: SQLite/PostgreSQL Parity — Citation Write

| Field | Value |
|-------|-------|
| **ID** | TC-611 |
| **Priority** | Critical |
| **Type** | Compatibility / Parity |
| **Requirement** | AC-H.8, BRD K4, TDD §4.4 |
| **Preconditions** | - Both SQLite and PostgreSQL test databases available |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run TC-001 on SQLite | Pass |
| 2 | Run TC-001 on PostgreSQL | Pass |
| 3 | Verify identical behavior (row counts, context format, timestamps) | Parity confirmed |

**Test Data:** `parity-testdata.csv` citation scenarios
**Postconditions:** Cross-engine parity verified

---

### TC-612: SQLite/PostgreSQL Parity — Admin Approve/Reject

| Field | Value |
|-------|-------|
| **ID** | TC-612 |
| **Priority** | Critical |
| **Type** | Compatibility / Parity |
| **Requirement** | AC-H.8, BRD K4 |
| **Preconditions** | - Both engines, PENDING promotion entries |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run TC-004 (approve) on SQLite | Pass, scope updated |
| 2 | Run TC-004 on PostgreSQL | Pass, scope updated |
| 3 | Run TC-005 (reject) on SQLite | Pass, cooldown set |
| 4 | Run TC-005 on PostgreSQL | Pass, cooldown set |
| 5 | Verify identical behavior | Parity confirmed |

**Test Data:** `parity-testdata.csv` admin scenarios
**Postconditions:** Cross-engine parity on review path

---

## 8. Integration Testing

### TC-700: Generation Service → Citation Recorder Integration

| Field | Value |
|-------|-------|
| **ID** | TC-700 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §6.1, TDD §6.1 |
| **Preconditions** | - Generation Service (SA4E-462) stubbed to return answer + evidenceIds<br>- CitationRecorder wired in dispatcher |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Simulate answer generation with evidenceIds | Dispatcher calls CitationRecorder |
| 2 | Verify citations recorded with correct entry_id, cited_by, context | Integration functional |
| 3 | Verify async non-blocking | Answer returned before citations committed |

**Test Data:** `integration-testdata.csv` citation flow
**Postconditions:** End-to-end citation flow verified

---

### TC-701: Generation Service → Quality Scorer Integration

| Field | Value |
|-------|-------|
| **ID** | TC-701 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §6.1, TDD §6.1 |
| **Preconditions** | - Citations recorded, quality scorer wired |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Simulate answer generation → citations → quality scoring | QualityScorer receives answer, citations, retrieval_scores, confidence |
| 2 | Verify quality_scores row created with computed dimensions | Integration functional |
| 3 | Verify knowledge_entries.quality_score updated | Denormalized sync |

**Test Data:** `integration-testdata.csv` quality flow
**Postconditions:** End-to-end quality flow verified

---

### TC-702: Quality Scorer → Composite Scorer Event Integration

| Field | Value |
|-------|-------|
| **ID** | TC-702 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §6.3, TDD §6.3, TDD §5.2 (event emission) |
| **Preconditions** | - QualityScorer emits 'quality.updated' event<br>- CompositeScorer listens |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Update quality score via QualityScorer | Event emitted with entryId, totalScore |
| 2 | Verify CompositeScorer receives event | Next retrieval uses updated quality_factor |

**Test Data:** `integration-testdata.csv` event flow
**Postconditions:** Event-driven ranking update verified

---

### TC-703: MCP mem_outcome → Quality Scorer Integration

| Field | Value |
|-------|-------|
| **ID** | TC-703 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §6.4, TDD §6.4 |
| **Preconditions** | - MCP tool mem_outcome registered<br>- Dispatcher routes to QualityScorer.updateOutcome |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call MCP tool mem_outcome with entry_id, outcome="success" | QualityScorer.updateOutcome invoked |
| 2 | Verify quality_score updated, event emitted | Integration functional |

**Test Data:** `integration-testdata.csv` MCP outcome flow
**Postconditions:** MCP → QualityScorer wiring verified

---

### TC-704: MCP mem_promote → Promotion Scanner Integration

| Field | Value |
|-------|-------|
| **ID** | TC-704 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §6.4, TDD §6.4 |
| **Preconditions** | - MCP tool mem_promote registered<br>- Dispatcher triggers PromotionScanner |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call MCP tool mem_promote (no args) | PromotionScanner.scanForPromotionCandidates triggered |
| 2 | Verify candidates queued | Integration functional |

**Test Data:** `integration-testdata.csv` MCP promote flow
**Postconditions:** MCP → Scanner wiring verified

---

### TC-705: Promotion Scanner → Admin Review Service Integration

| Field | Value |
|-------|-------|
| **ID** | TC-705 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §6.3, TDD §6.3 |
| **Preconditions** | - Candidates in kb_promotion_queue PENDING<br>- Admin Review Service wired |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Admin calls approve via Admin Review Service | Queue status → APPROVED, entry scope → PROJECT |
| 2 | Admin calls reject via Admin Review Service | Queue status → REJECTED, cooldown_until set |

**Test Data:** `integration-testdata.csv` admin flow
**Postconditions:** Scanner → Admin wiring verified

---

### TC-706: Masking Pipeline Integration — All Loop Writes

| Field | Value |
|-------|-------|
| **ID** | TC-706 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | FSD §6.5, TDD §6.5, BR-PII-01 |
| **Preconditions** | - PII/secret test data for all write paths |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | CitationRecorder.record() → masking applied | Verified TC-008 |
| 2 | QualityScorer.upsertQualityScore() → masking applied | Verified TC-009 |
| 3 | PromotionScanner.queueCandidates() → masking applied | Verified TC-010 |
| 4 | Admin Review Service → masking applied | Verified TC-011 |

**Test Data:** `pii-secret-samples.csv` all rows
**Postconditions:** Masking pipeline integrated at all write points

---

### TC-707: Retrieval Evidence Bridge — Citation Source Mapping

| Field | Value |
|-------|-------|
| **ID** | TC-707 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD §6.2, TDD §6.2, OI-2 |
| **Preconditions** | - retrieval_evidence table populated by Hybrid Retrieval (SA4E-461)<br>- CitationRecorder lookupEvidence() bridges to KB |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | CitationRecorder.lookupEvidence(evidenceId) | Returns chunk_id, file_path, page_num, content_snippet |
| 2 | Verify mapping works across schemas (UUID PK → integer PK) | Bridge functional |

**Test Data:** `integration-testdata.csv` evidence bridge
**Postconditions:** Citation source mapping verified

---

## 9. Regression Testing

### TC-800: Existing KB Search Unaffected

| Field | Value |
|-------|-------|
| **ID** | TC-800 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | Existing KB search functionality |
| **Preconditions** | - KB with 34K entries, loop components deployed |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute search queries (vector, keyword, hybrid) | Results returned as before |
| 2 | Verify ranking quality unchanged (except quality_factor influence) | No degradation |

**Test Data:** Existing search test suite
**Postconditions:** Search regression-free

---

### TC-801: Existing Admin KB Entry Management Unaffected

| Field | Value |
|-------|-------|
| **ID** | TC-801 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | Existing admin KB entry CRUD |
| **Preconditions** | - Admin UI for KB entries |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create, read, update, delete KB entries via admin | All operations work |
| 2 | Verify quality_score column visible and accurate | New column functional |

**Test Data:** Existing admin test suite
**Postconditions:** Admin KB management regression-free

---

### TC-802: Existing Promotion Rules Unchanged

| Field | Value |
|-------|-------|
| **ID** | TC-802 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | Existing promotion rules (rules.ts) |
| **Preconditions** | - Promotion rules module |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run existing promotion rules unit tests | All pass |
| 2 | Verify criteria weights unchanged | 30/25/25/20 |

**Test Data:** Existing promotion test suite
**Postconditions:** Rules regression-free

---

### TC-803: Existing Composite Scorer Strategies Unaffected

| Field | Value |
|-------|-------|
| **ID** | TC-803 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | Existing CompositeScorer strategies (temporal, confidence, outcome, superseded) |
| **Preconditions** | - CompositeScorer with QualityFactorStrategy added |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run existing CompositeScorer tests | All pass |
| 2 | Verify existing strategies compute same values | No side effects |

**Test Data:** Existing evolution test suite
**Postconditions:** CompositeScorer regression-free

---

### TC-804: Existing Masking Primitives Unaffected

| Field | Value |
|-------|-------|
| **ID** | TC-804 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | Existing PiiDetector, CredentialDetector, ContentMasker |
| **Preconditions** | - Masking module |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run existing masking tests | All pass |
| 2 | Verify detection accuracy unchanged | No regression |

**Test Data:** Existing masking test suite
**Postconditions:** Masking regression-free

---

### TC-805: Existing MCP Tools Unaffected

| Field | Value |
|-------|-------|
| **ID** | TC-805 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | Existing MCP tools (mem_outcome, mem_promote, others) |
| **Preconditions** | - MCP server running |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call existing MCP tools | All work as before |
| 2 | Verify mem_outcome/mem_promote enhanced but compatible | Backward compatible |

**Test Data:** Existing MCP test suite
**Postconditions:** MCP tools regression-free

---

## 10. Requirements Traceability Matrix (RTM)

| Requirement | Source | Test Cases | Coverage |
|-------------|--------|------------|----------|
| **User Stories** | | | |
| US-1: Citations map to real chunk/file/page | BRD §2.3 | TC-001, TC-100, TC-101, TC-102, TC-300, TC-301 | ✅ |
| US-2: Quality score from real signals | BRD §2.3 | TC-002, TC-013, TC-014, TC-015, TC-016, TC-305, TC-306, TC-310 | ✅ |
| US-3: Promotion queue with admin review | BRD §2.3 | TC-003, TC-004, TC-005, TC-105, TC-106, TC-107, TC-311 to TC-320 | ✅ |
| US-4: Cooldown discipline, junk filtering | BRD §2.3 | TC-005, TC-017, TC-316, TC-312 | ✅ |
| US-5: Outcome feedback changes ranking | BRD §2.3 | TC-006, TC-321, TC-322, TC-323, TC-324 | ✅ |
| US-6: Loop metrics queryable | BRD §2.3 | TC-007 | ✅ |
| US-7: No PII/secret leakage | BRD §2.3 | TC-008, TC-009, TC-010, TC-011, TC-302, TC-320, TC-609 | ✅ |
| US-8: SQLite/PostgreSQL parity | BRD §2.3 | TC-611, TC-612 | ✅ |
| US-9: Unit + integration tests with evidence | BRD §2.3 | All test cases produce evidence | ✅ |
| **Use Cases** | | | |
| UC-001: Citation Recording | FSD §3.1 | TC-001, TC-100, TC-101, TC-102, TC-200, TC-201, TC-300-304, TC-400, TC-401, TC-408, TC-412, TC-415 | ✅ |
| UC-002: Quality Scoring | FSD §3.2 | TC-002, TC-013, TC-014, TC-015, TC-016, TC-103, TC-104, TC-110, TC-111, TC-202, TC-203, TC-305-310, TC-402, TC-403, TC-404, TC-409, TC-411, TC-413 | ✅ |
| UC-003: Promotion Queue & Admin Review | FSD §3.3 | TC-003, TC-004, TC-005, TC-105, TC-106, TC-107, TC-204, TC-205, TC-206, TC-207, TC-208, TC-311-320, TC-405, TC-406, TC-407, TC-410, TC-500-503 | ✅ |
| UC-004: Feedback Loop & Ranking | FSD §3.4 | TC-006, TC-018, TC-108, TC-210, TC-321-324 | ✅ |
| UC-005: Loop Metrics | FSD §3.5 | TC-007, TC-209, TC-504, TC-505 | ✅ |
| UC-006: PII/Secret Protection | FSD §3.6 | TC-008-011, TC-109, TC-302, TC-320, TC-609 | ✅ |
| **Business Rules** | | | |
| BR-CIT-01 to BR-CIT-05 | FSD §3.1.3 | TC-300 to TC-304 | ✅ |
| BR-QS-01 to BR-QS-06 | FSD §3.2.3 | TC-305 to TC-310 | ✅ |
| BR-PQ-01 to BR-PQ-10 | FSD §3.3.3 | TC-311 to TC-320 | ✅ |
| BR-FL-01 to BR-FL-04 | FSD §3.4.3 | TC-321 to TC-324 | ✅ |
| BR-MET-01 to BR-MET-04 | FSD §3.5.3 | TC-007 | ✅ |
| BR-PII-01 to BR-PII-05 | FSD §3.6.3 | TC-302, TC-320, TC-609 | ✅ |
| **Acceptance Criteria** | | | |
| AC-H.1: Citations recorded, real, no fabrication | BRD §4.1 | TC-001, TC-300, TC-301 | ✅ |
| AC-H.2: Quality scores from real signals, varying | BRD §4.1 | TC-002, TC-310 | ✅ |
| AC-H.3: Promotion queue with approve/reject | BRD §4.1 | TC-003, TC-004, TC-005 | ✅ |
| AC-H.4: Cooldown enforced, junk filtered | BRD §4.1 | TC-005, TC-316, TC-312 | ✅ |
| AC-H.5: Outcome feedback changes ranking | BRD §4.1 | TC-006, TC-323 | ✅ |
| AC-H.6: Four metrics queryable | BRD §4.1 | TC-007 | ✅ |
| AC-H.7: No PII/secret leakage | BRD §4.1 | TC-008, TC-009, TC-010, TC-011, TC-609 | ✅ |
| AC-H.8: SQLite/PostgreSQL parity | BRD §4.1 | TC-611, TC-612 | ✅ |
| AC-H.9: Unit + integration tests with evidence | BRD §4.1 | All test cases | ✅ |

### Coverage Summary

| Category | Total | Covered | Coverage % |
|----------|-------|---------|------------|
| Use Cases | 6 | 6 | 100% |
| Business Rules | 25 | 25 | 100% |
| Acceptance Criteria | 9 | 9 | 100% |
| User Stories | 9 | 9 | 100% |
| Error Codes | 10 | 10 | 100% |
| **Overall** | **59** | **59** | **100%** |

---

## 11. Appendix

### 11.1 Test Data Setup Scripts

```sql
-- Seed test knowledge entries
INSERT INTO knowledge_entries (id, title, content, scope, access_count, quality_score, archived, created_at) VALUES
(1001, 'Test Entry 1', 'Content about hybrid retrieval', 'USER', 12, NULL, 0, datetime('now', '-48 hours')),
(1002, 'Test Entry 2', 'Content about vector search', 'USER', 8, NULL, 0, datetime('now', '-72 hours')),
(1003, 'Test Entry 3', 'High quality entry', 'USER', 12, 78, 0, datetime('now', '-48 hours')),
(1004, 'Test Entry 4', 'Entry for reject test', 'USER', 10, 75, 0, datetime('now', '-36 hours')),
(1005, 'Test Entry 5', 'Entry for outcome test', 'USER', 15, 70, 0, datetime('now', '-60 hours')),
(1006, 'Test Entry 6', 'Contact user@example.com for info', 'USER', 5, NULL, 0, datetime('now', '-24 hours')),
(1007, 'Test Entry 7', 'API key sk-1234567890abcdef here', 'USER', 3, NULL, 0, datetime('now', '-24 hours')),
(1008, 'Test Entry 8', 'Phone 555-123-4567 in content', 'USER', 6, NULL, 0, datetime('now', '-24 hours')),
(1009, 'Test Entry 9', 'SSN 123-45-6789 for admin', 'USER', 7, NULL, 0, datetime('now', '-24 hours'));

-- Seed retrieval_evidence (bridged from agent-persistence schema)
INSERT INTO retrieval_evidence (id, project_id, agent_run_id, snapshot_id, query, result_refs, score, at) VALUES
('ev-001', 'test-proj', 'run-001', 'snap-001', 'hybrid retrieval', '["ch-001"]', 0.85, datetime('now')),
('ev-002', 'test-proj', 'run-001', 'snap-001', 'hybrid retrieval', '["ch-002"]', 0.72, datetime('now')),
('ev-003', 'test-proj', 'run-002', 'snap-001', 'contact info', '["ch-003"]', 0.90, datetime('now')),
('ev-004', 'test-proj', 'run-001', 'snap-001', 'hybrid retrieval', '["ch-001"]', 0.85, datetime('now')),
('ev-999', 'test-proj', 'run-001', 'snap-001', 'not found', '[]', 0.10, datetime('now'));

-- Seed chunks (simulated file storage)
-- ch-001: file:src/retrieval/hybrid.ts, page:1, content: "Hybrid retrieval combines vector and keyword search..."
-- ch-002: file:src/retrieval/vector.ts, page:2, content: "Vector search uses embeddings..."
-- ch-003: file:src/contact.ts, page:1, content: "Contact user@example.com or call 555-123-4567..."
```

### 11.2 Test Data CSV Files (in `documents/SA4E-474/testdata/`)

All CSV files follow the format: first row = headers, subsequent rows = test cases with concrete values.

### 11.3 Environment Configuration

- **Backend**: `npm run start:backend` (runs `tsx backend/src/index.ts`) on port 3000
- **Health Check**: `GET /health` → `{"status":"healthy"}`
- **Test DB**: SQLite (`.code-intel/knowledge.db`) for UT/IT, PostgreSQL (`sa4e_db_uat`) for parity
- **Feature Flags**: All `self_learning_loop.*` = true in test environments
- **Admin JWT**: Generated via test helper `generateAdminToken()`

### 11.4 Evidence Storage

Per AC-H.9 and BRD K8:
`documents/KB-RAG-PIPELINE/evidence/phase-2-self-learning/`

Contains: test run logs, DB query results, screenshots (E2E-UI), performance metrics, parity verification outputs.

---

*End of STC — SA4E-474 v1.0 (QA Agent, 2026-12-22). Next: BA Review Gate, then Test Execution (Phase 6).*

## Addendum 2026-12-24 — test case đã thực thi (SA4E-459 Wave D, HEAD `d4ea1cef`)
| Test file | Mức | Kết quả 2026-12-24 |
|---|---|---|
| `self-learning/__tests__/self-learning.unit.test.ts` | UT/IT | Passed |
| `self-learning.integration.test.ts` | UT/IT | Passed |
| `self-learning.parity.test.ts (PG)` | UT/IT/PG parity | Passed |
| `admin.self-learning.test.ts` | UT/IT | Passed |
| `ScopePromotionService.test.ts` | UT/IT | Passed |
| `admin.config-kbrag-b2.test.ts` | UT/IT | Passed |

