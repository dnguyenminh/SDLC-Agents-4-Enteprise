# Software Test Cases (STC)
## SDLC-Agents-4-Enterprise — SA4E-469: [P1] KB Reranker — Cross-Encoder MiniLM (RRF top-50 → top-10) + Offline Eval Harness

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-469` |
| Title | [P1] KB Reranker: Cross-Encoder MiniLM (RRF top-50 → top-10) + Offline Eval Harness |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related STP | STP-v1.0-SA4E-469.docx |
| Related FSD | FSD-v1.0-SA4E-469.docx |
| Related TDD | TDD-v1.0-SA4E-469.docx |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | QA Agent | Initiate document — auto-generated from FSD use cases, business rules, and BRD AC |

---

## Test Case Summary

| Category | ID Range | Count | Priority |
|----------|----------|-------|----------|
| Functional — Happy Path | TC-001 to TC-020 | 20 | High |
| Functional — Alternative Flows | TC-100 to TC-110 | 11 | High |
| Functional — Exception/Error Flows | TC-200 to TC-220 | 21 | High |
| Business Rule Validation | TC-300 to TC-315 | 16 | High |
| Boundary & Negative Testing | TC-400 to TC-420 | 21 | Medium |
| Non-Functional (Performance, Security) | TC-500 to TC-515 | 16 | Medium |
| Integration Testing | TC-600 to TC-615 | 16 | High |
| Regression Testing | TC-700 to TC-710 | 11 | Medium |
| **Total (Traditional)** | | **132** | |

### 6-Level Test Classification (SDLC Spec Workflow)

| Level | Prefix | Count | Automation | Tools |
|-------|--------|-------|------------|-------|
| Property-Based Test | PBT-XX | 6 | ✅ Automated | fast-check |
| Unit Test | UT-XX | 22 | ✅ Automated | vitest |
| Integration Test | IT-XX | 18 | ✅ Automated | vitest + Hono `app.request()` |
| E2E-API | E2E-API-XX | 5 | ✅ Automated | vitest + fetch / CLI |
| E2E-UI | E2E-UI-XX | 0 | N/A | N/A (no UI) |
| SIT (Manual) | SIT-XX | 3 | ❌ Manual | Terminal, log viewer |

---

## 1. Functional Test Cases — Happy Path (UC-RERANK-001 Main Flow)

### TC-001: Rerank Stage Invoked After RRF Fusion — KB Document Path

| Field | Value |
|-------|-------|
| **ID** | TC-001 |
| **Priority** | Critical |
| **Type** | Functional — Integration |
| **Requirement** | UC-RERANK-001, FR-01, FR-BR-01, AC-C.6 |
| **Preconditions** | Wave 2 hybrid pipeline operational; KB corpus seeded; cross-encoder model cached; `rerankEnabled: true` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke `HybridSearchService.search()` with KB document query (e.g., "Làm thế nào để tìm kiếm tài liệu trong KB?") | Request accepted, pipeline executes |
| 2 | Verify RRF fusion completes and produces ranked candidates | `RrfFusionStage.fuse()` returns fused candidates with `finalScore` |
| 3 | Verify RerankStage is invoked with top-50 fused candidates | `RerankStage.apply()` called with query + 50 candidates |
| 4 | Verify cross-encoder model loads and scores query-passage pairs | Model loads via transformers.js; 50 scores returned |
| 5 | Verify top-10 reranked results returned with `rerankScore` | Response contains 10 items with `rerankScore` (0-1), `rerankLatencyMs` |
| 6 | Verify results ordered by `rerankScore` descending | First result has highest `rerankScore` |
| 7 | Verify `degraded: false` and no `degradeReason` | All results have `degraded: false` |
| 8 | Verify audit log entry created with queryHash, latency, scores, cacheHit | Log contains `rerank_audit` event with expected fields |

**Test Data:** Query: "Làm thế nào để tìm kiếm tài liệu trong KB?", Corpus: Wave 2 test fixture (100+ entries)

**Postconditions:** HybridSearchResult returned with `stages.rerankMs` populated, `cacheInfo` present

---

### TC-002: Rerank Returns Top-10 from Top-50 Input Window

| Field | Value |
|-------|-------|
| **ID** | TC-002 |
| **Priority** | Critical |
| **Type** | Functional — Unit/Integration |
| **Requirement** | UC-RERANK-001, FR-03, FR-BR-04 |
| **Preconditions** | RRF fusion returns ≥60 candidates; model cached |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute search with query that returns >60 fused candidates | RRF produces 60+ candidates |
| 2 | Verify RerankStage receives exactly top-50 candidates (configurable) | `RerankerService.rerank()` called with 50 candidates |
| 3 | Verify output limited to top-10 reranked results | Response `results.length === 10` |
| 4 | Verify remaining candidates (11-60) appended after reranked top-10 | Results 11-60 maintain original RRF order |

**Test Data:** Query matching many entries (e.g., "KB search")

**Postconditions:** Total results = min(60, corpus size); first 10 reranked, rest original order

---

### TC-003: Cross-Encoder Scoring Uses Batch Processing (batchSize=16)

| Field | Value |
|-------|-------|
| **ID** | TC-003 |
| **Priority** | High |
| **Type** | Functional — Unit |
| **Requirement** | FR-13, FR-BR-12 |
| **Preconditions** | Model cached; `rerankBatchSize: 16` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invoke rerank with 50 candidates | `RerankerService.rerank()` executes |
| 2 | Verify scoring occurs in batches of 16 | Internal batch loop: 16 + 16 + 16 + 2 = 4 batches |
| 3 | Verify all 50 candidates scored | 50 scores returned, no gaps |
| 4 | Verify batch timeout respects `rerankTimeoutMs` | Each batch completes within timeout |

**Test Data:** 50 candidates with varying passage lengths

**Postconditions:** All candidates processed, scores array length = 50

---

### TC-004: Quantization q8 Selected by Default — Lower Latency

| Field | Value |
|-------|-------|
| **ID** | TC-004 |
| **Priority** | High |
| **Type** | Functional — Unit |
| **Requirement** | FR-14, FR-BR-13 |
| **Preconditions** | Config default `quantization: 'q8'`; model cached in q8 format |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Load model with default config | `transformers.js` pipeline created with `dtype: 'q8'` |
| 2 | Verify model loads without error | `RerankerService.isHealthy()` returns `true` |
| 3 | Execute rerank and measure latency | p95 latency ≤ 500ms (threshold) |

**Test Data:** Standard test query

**Postconditions:** Model loaded with q8 quantization

---

### TC-005: Quantization fp32 Configurable — Higher Precision

| Field | Value |
|-------|-------|
| **ID** | TC-005 |
| **Priority** | Medium |
| **Type** | Functional — Unit |
| **Requirement** | FR-14, FR-BR-13 |
| **Preconditions** | Config `quantization: 'fp32'`; model cached in fp32 format |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Load model with `quantization: 'fp32'` | Pipeline created with `dtype: 'fp32'` |
| 2 | Verify model loads without error | `isHealthy()` returns `true` |
| 3 | Compare scores q8 vs fp32 for same query | fp32 scores slightly different (higher precision) |

**Test Data:** Same query and candidates as TC-004

**Postconditions:** Both quantization modes functional

---

### TC-006: Query-Hash Cache Hit — Returns Cached Order, Logs Hit

| Field | Value |
|-------|-------|
| **ID** | TC-006 |
| **Priority** | Critical |
| **Type** | Functional — Integration |
| **Requirement** | FR-05, FR-BR-05, ALT-04 |
| **Preconditions** | Cache enabled (`rerankCacheEnabled: true`), TTL 5 min; same query executed twice |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute search with query Q1 | First run: cache miss, model inference, cache populated |
| 2 | Execute same query Q1 again within TTL | Second run: cache hit, no model inference |
| 3 | Verify response `cacheHit: true` | `HybridSearchResult.cacheInfo.cacheHit === true` |
| 4 | Verify audit log shows `cacheHit: true` | Log entry contains `cacheHit: true`, `rerankLatencyMs ≈ 0` |
| 5 | Verify results identical to first run (deterministic) | Same `rerankScore` order, same top-10 IDs |

**Test Data:** Query: "Cách tìm kiếm văn bản trong knowledge base"

**Postconditions:** Cache entry exists with `queryHash`, `rerankedIds`, `rerankScores`, `timestamp`

---

### TC-007: Query-Hash Cache Miss — Computes, Stores, Returns

| Field | Value |
|-------|-------|
| **ID** | TC-007 |
| **Priority** | Critical |
| **Type** | Functional — Integration |
| **Requirement** | FR-05, FR-BR-05 |
| **Preconditions** | Cache enabled; query not previously cached |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute search with new query Q2 | Cache miss detected |
| 2 | Verify model inference executed | `RerankerService.rerank()` called, scores computed |
| 3 | Verify cache populated with new entry | `RerankCacheService.getStats().size` increased by 1 |
| 4 | Verify response `cacheHit: false` | `cacheInfo.cacheHit === false` |
| 5 | Verify audit log shows `cacheHit: false` | Log entry contains `cacheHit: false`, `rerankLatencyMs > 0` |

**Test Data:** Unique query not in cache

**Postconditions:** New cache entry created

---

### TC-008: Cache TTL Expiry — Entry Invalidated After 5 Minutes

| Field | Value |
|-------|-------|
| **ID** | TC-008 |
| **Priority** | High |
| **Type** | Functional — Unit |
| **Requirement** | FR-05, FR-BR-05 |
| **Preconditions** | Cache enabled, `rerankCacheTtlMs: 300000` (5 min); entry exists |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Populate cache with query Q3 | Cache entry created with timestamp |
| 2 | Advance time > 5 min (mock `Date.now()`) | Cleanup timer or manual check |
| 3 | Execute same query Q3 | Cache miss (entry expired) |
| 4 | Verify model inference executed again | Fresh scores computed |
| 5 | Verify new cache entry created | New timestamp, same queryHash |

**Test Data:** Query Q3, mocked time advancement

**Postconditions:** Expired entry removed, new entry created

---

### TC-009: Cache LRU Eviction — Max 1000 Entries

| Field | Value |
|-------|-------|
| **ID** | TC-009 |
| **Priority** | Medium |
| **Type** | Functional — Unit |
| **Requirement** | FR-05, FR-BR-05 |
| **Preconditions** | Cache enabled, `maxEntries: 1000`; cache near capacity |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Fill cache to 1000 entries with unique queries | `cache.size === 1000` |
| 2 | Execute 1001st unique query | LRU eviction triggered |
| 3 | Verify oldest entry removed | `cache.size === 1000` (not 1001) |
| 4 | Verify new entry added | New queryHash present in cache |

**Test Data:** 1001 unique queries

**Postconditions:** Cache size bounded at 1000

---

### TC-010: Audit Log Contains Query Hash, Latency, Scores, Cache Hit — No PII

| Field | Value |
|-------|-------|
| **ID** | TC-010 |
| **Priority** | Critical |
| **Type** | Functional — Security |
| **Requirement** | FR-06, FR-BR-06, AC-C.7 |
| **Preconditions** | Logging enabled; search executed |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute search with query containing sensitive content (e.g., "user@example.com password123") | Rerank executes |
| 2 | Capture log output for `rerank_audit` event | Log entry captured |
| 3 | Verify log contains: `queryHash`, `rerankLatencyMs`, `cacheHit`, `scoreBefore`, `scoreAfter` | All fields present |
| 4 | Verify log does NOT contain: raw query text, passage content, email, password | No sensitive strings in log |
| 5 | Verify `queryHash` is SHA-256 (64 hex chars) | `queryHash` matches regex `^[a-f0-9]{64}$` |

**Test Data:** Query with PII: "user@example.com password123 tìm kiếm KB"

**Postconditions:** Log hygiene verified

---

### TC-011: Rerank Result Items Include All Required Metadata Fields

| Field | Value |
|-------|-------|
| **ID** | TC-011 |
| **Priority** | High |
| **Type** | Functional — Integration |
| **Requirement** | FR-11, FR-BR-06 |
| **Preconditions** | Rerank executed successfully |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute search, inspect first result item | Item has: `id`, `entryId`, `chunkId?`, `score`, `fusedScore`, `compositeScore`, `source`, `metadata` |
| 2 | Verify NEW rerank fields present | `rerankScore` (number 0-1), `rerankLatencyMs` (number), `degraded` (boolean), `degradeReason?` (string) |
| 3 | Verify `score` equals `rerankScore` (new primary score) | `result.score === result.rerankScore` |
| 4 | Verify `matchType` updated to `hybrid-rrf-reranked` | `result.matchType === 'hybrid-rrf-reranked'` |

**Test Data:** Standard test query

**Postconditions:** Response schema matches FSD §4.1 extended types

---

### TC-012: HybridSearchResult Includes Rerank Stage Timing and Cache Info

| Field | Value |
|-------|-------|
| **ID** | TC-012 |
| **Priority** | High |
| **Type** | Functional — Integration |
| **Requirement** | FR-11, FR-BR-06 |
| **Preconditions** | Search executed with rerank enabled |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute search, inspect `HybridSearchResult` | Response has `stages.rerankMs` (number) |
| 2 | Verify `stages.rerankMs` > 0 when cache miss | `rerankMs` ≈ model inference time |
| 3 | Verify `stages.rerankMs` ≈ 0 when cache hit | `rerankMs` minimal |
| 4 | Verify `cacheInfo` present with `queryHash` and `cacheHit` | `cacheInfo: { queryHash: string, cacheHit: boolean }` |
| 5 | Verify aggregate `degraded` flag includes rerank stage | `degraded: true` if rerank degraded |

**Test Data:** Cache miss and cache hit scenarios

**Postconditions:** Full response metadata available for monitoring

---

### TC-013: Rerank Enabled Flag — Feature Toggle Works

| Field | Value |
|-------|-------|
| **ID** | TC-013 |
| **Priority** | High |
| **Type** | Functional — Integration |
| **Requirement** | FR-12, FR-BR-11 |
| **Preconditions** | Config `rerankEnabled: false` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Set `rerankEnabled: false` in config | Config loaded |
| 2 | Execute search | RerankStage skipped entirely |
| 3 | Verify results in original RRF order | No `rerankScore` fields, `matchType` unchanged |
| 4 | Verify `degraded: true`, `degradeReason: 'RERANK_DISABLED'` | All results marked degraded with reason |
| 5 | Verify `stages.rerankMs` = 0 | No rerank latency recorded |

**Test Data:** Any KB query

**Postconditions:** Emergency rollback via config flag verified

---

### TC-014: Warmup On Start — Model Pre-loaded

| Field | Value |
|-------|-------|
| **ID** | TC-014 |
| **Priority** | Medium |
| **Type** | Functional — Unit |
| **Requirement** | FR-BR-10, config `warmupOnStart: true` |
| **Preconditions** | Service starting, model cached |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Initialize `HybridSearchService` with `warmupOnStart: true` | Constructor calls `rerankStage.warmup()` |
| 2 | Verify model loaded before first request | `RerankerService.isHealthy()` returns `true` immediately |
| 3 | First search request has no model load latency | `rerankLatencyMs` only scoring time, no load time |

**Test Data:** Service startup

**Postconditions:** Model ready for first request

---

### TC-015: Vietnamese Paraphrase Query — Semantic Reordering Improves NDCG

| Field | Value |
|-------|-------|
| **ID** | TC-015 |
| **Priority** | Critical |
| **Type** | Functional — E2E-API (Benchmark) |
| **Requirement** | UC-RERANK-001, FR-08, AC-C.1, AC-C.2 |
| **Preconditions** | Benchmark fixture loaded; baseline and reranked runs |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run benchmark harness on paraphrase query set | Baseline and reranked rankings produced |
| 2 | Compute NDCG@10 for baseline (RRF + composite) | Baseline NDCG@10 recorded |
| 3 | Compute NDCG@10 for reranked | Reranked NDCG@10 recorded |
| 4 | Verify relative gain ≥ +10% | `(reranked - baseline) / baseline ≥ 0.10` |
| 5 | If not met, verify reason + proposal documented | Evidence report contains exception rationale |

**Test Data:** Fixture `reranker-vi-paraphrase-v1.json` (≥30 questions)

**Postconditions:** Gate verdict for AC-C.2 recorded in evidence report

---

### TC-016: Recall@10 Degradation ≤ 2% vs Baseline

| Field | Value |
|-------|-------|
| **ID** | TC-016 |
| **Priority** | Critical |
| **Type** | Functional — E2E-API (Benchmark) |
| **Requirement** | FR-08, AC-C.3 |
| **Preconditions** | Benchmark fixture loaded |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run benchmark, compute recall@10 baseline | Baseline recall@10 recorded |
| 2 | Compute recall@10 reranked | Reranked recall@10 recorded |
| 3 | Verify `reranked_recall ≥ baseline_recall - 0.02` | Degradation ≤ 2 percentage points |
| 4 | Record gate verdict | PASS/FAIL in evidence report |

**Test Data:** Same as TC-015

**Postconditions:** Gate verdict for AC-C.3 recorded

---

### TC-017: MRR Reported — No Gate, But Measured

| Field | Value |
|-------|-------|
| **ID** | TC-017 |
| **Priority** | Medium |
| **Type** | Functional — E2E-API (Benchmark) |
| **Requirement** | FR-08, BRD M3 |
| **Preconditions** | Benchmark fixture loaded |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run benchmark, compute MRR baseline | Baseline MRR recorded |
| 2 | Compute MRR reranked | Reranked MRR recorded |
| 3 | Report delta in evidence | MRR improvement documented |

**Test Data:** Same as TC-015

**Postconditions:** MRR data in evidence report

---

### TC-018: p95 Rerank Latency ≤ 500ms Threshold

| Field | Value |
|-------|-------|
| **ID** | TC-018 |
| **Priority** | Critical |
| **Type** | Performance — E2E-API |
| **Requirement** | FR-07, FR-BR-14, AC-C.4, Q1 |
| **Preconditions** | Benchmark runs; threshold documented as 500ms |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run benchmark harness across all ≥30 questions | Per-query rerank latency recorded |
| 2 | Compute p95 of `rerankLatencyMs` across all queries | p95 value calculated |
| 3 | Verify `p95 ≤ 500ms` | Gate PASS |
| 4 | Record p95 value and threshold in evidence | `latencyThresholdMs: 500`, `p95RerankLatencyMs: <500` |

**Test Data:** All benchmark queries

**Postconditions:** Gate verdict for AC-C.4 recorded

---

### TC-019: Offline Execution — Zero Network Calls During Tests

| Field | Value |
|-------|-------|
| **ID** | TC-019 |
| **Priority** | Critical |
| **Type** | Functional — Security/Integration |
| **Requirement** | FR-09, FR-BR-07, AC-C.8, K3 |
| **Preconditions** | Test environment; network monitor active |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `npm run test:unit` + `npm run test:integration` | Tests execute |
| 2 | Monitor network calls (e.g., via `--network-check` flag or mock) | No outbound HTTP requests to huggingface.co or other |
| 3 | Verify model loaded from local cache only | `env.cacheDir` used, `allowLocalModels: false` but cache hit |
| 4 | Benchmark harness with `--network-check` flag | Exits 0 (no network detected) |

**Test Data:** All test suites

**Postconditions:** Gate verdict for AC-C.8 recorded

---

### TC-020: Model Load Timeout — Degrades Gracefully Within Budget

| Field | Value |
|-------|-------|
| **ID** | TC-020 |
| **Priority** | High |
| **Type** | Functional — Integration |
| **Requirement** | FR-04, FR-BR-03, ALT-02 |
| **Preconditions** | Config `rerankTimeoutMs: 500`; model load artificially delayed |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Mock model load to exceed 500ms | `loadModelWithTimeout` races against timeout |
| 2 | Execute search | Timeout triggers, fallback to RRF order |
| 3 | Verify `degraded: true`, `degradeReason: 'RERANK_TIMEOUT'` | All results marked |
| 4 | Verify warning log emitted | Log contains `degradeReason: 'RERANK_TIMEOUT'` |
| 5 | Verify no HTTP 500, results returned | Response 200, 10 results in RRF order |

**Test Data:** Any query; mocked slow model load

**Postconditions:** Timeout fallback verified

---

## 2. Functional Test Cases — Alternative Flows (UC-RERANK-001 ALT-x)

### TC-100: ALT-01 — Model Not in Cache / Load Fails → RRF Order + Warn

| Field | Value |
|-------|-------|
| **ID** | TC-100 |
| **Priority** | Critical |
| **Type** | Functional — Integration |
| **Requirement** | UC-RERANK-001 ALT-01, FR-04, FR-BR-03, AC-C.5 |
| **Preconditions** | Model file removed from cache; `rerankEnabled: true` |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Remove/delete ONNX model files from cache dir | Model unavailable |
| 2 | Execute search | `RerankerService.loadModelWithTimeout()` fails |
| 3 | Verify fallback to RRF order | Results in original RRF ranking |
| 4 | Verify `degraded: true`, `degradeReason: 'RERANK_MODEL_UNAVAILABLE'` | All results flagged |
| 5 | Verify warning log (not error) | Log level `warn`, message "Rerank degraded — returning RRF order" |
| 6 | Verify HTTP 200, 10 results returned | No 500, no empty results |

**Test Data:** Any KB query

**Postconditions:** Model missing fallback verified

---

### TC-101: ALT-01 Variant — ONNX Runtime Error During Load

| Field | Value |
|-------|-------|
| **ID** | TC-101 |
| **Priority** | Critical |
| **Type** | Functional — Integration |
| **Requirement** | UC-RERANK-001 ALT-01, FR-04, AC-C.5 |
| **Preconditions** | Corrupted model file in cache |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Corrupt ONNX model file (truncate/modify) | Model load throws ONNX runtime error |
| 2 | Execute search | Load fails, fallback triggered |
| 3 | Verify `degradeReason: 'RERANK_MODEL_UNAVAILABLE'` | Same as missing model |
| 4 | Verify warning log with error details | Log contains error message, no stack trace in production |

**Test Data:** Corrupted model file

**Postconditions:** Load error fallback verified

---

### TC-102: ALT-02 — Rerank Timeout During Scoring → RRF Order + Warn

| Field | Value |
|-------|-------|
| **ID** | TC-102 |
| **Priority** | Critical |
| **Type** | Functional — Integration |
| **Requirement** | UC-RERANK-001 ALT-02, FR-04, FR-BR-03, AC-C.5 |
| **Preconditions** | Model loads OK; scoring batch artificially delayed > timeout |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Mock `pipeline()` to delay > `rerankTimeoutMs` | Scoring times out |
| 2 | Execute search | `Promise.race` triggers timeout |
| 3 | Verify fallback to RRF order | Results in original order |
| 4 | Verify `degradeReason: 'RERANK_TIMEOUT'` | All results flagged |
| 5 | Verify warning log | Log contains timeout degrade reason |

**Test Data:** Standard query; mocked slow scoring

**Postconditions:** Scoring timeout fallback verified

---

### TC-103: ALT-02 Variant — Batch Timeout (Partial Batches Completed)

| Field | Value |
|-------|-------|
| **ID** | TC-103 |
| **Priority** | High |
| **Type** | Functional — Integration |
| **Requirement** | UC-RERANK-001 ALT-02, FR-04 |
| **Preconditions** | 50 candidates, batchSize=16; timeout on 3rd batch |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Mock batches 1-2 complete, batch 3 times out | Partial scores computed |
| 2 | Execute search | Timeout on batch 3 |
| 3 | Verify fallback (not partial results) | Full fallback to RRF order |
| 4 | Verify no partial reranked results returned | `degraded: true` for all |

**Test Data:** 50 candidates; batch 3 timeout

**Postconditions:** No partial results on timeout

---

### TC-104: ALT-03 — Candidate List < 2 → Skip Rerank (No-op)

| Field | Value |
|-------|-------|
| **ID** | TC-104 |
| **Priority** | High |
| **Type** | Functional — Unit/Integration |
| **Requirement** | UC-RERANK-001 ALT-03, FR-03, FR-BR-04 |
| **Preconditions** | Query returns 0 or 1 fused candidate |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute query with 0 results (no matches) | RRF returns empty array |
| 2 | Verify rerank skipped | `RerankStage.apply()` returns early |
| 3 | Verify `degraded: true`, `degradeReason: 'RERANK_DISABLED'` | Results marked (empty array) |
| 4 | Execute query with 1 result | RRF returns 1 candidate |
| 5 | Verify rerank skipped (no-op) | Single result returned unchanged |

**Test Data:** Query matching 0 or 1 entries

**Postconditions:** No-op for small candidate sets

---

### TC-105: ALT-04 — Cache Hit Returns Cached Order, Logs Hit

| Field | Value |
|-------|-------|
| **ID** | TC-105 |
| **Priority** | Critical |
| **Type** | Functional — Integration |
| **Requirement** | UC-RERANK-001 ALT-04, FR-05, FR-BR-05 |
| **Preconditions** | Cache populated with query Q1; TTL not expired |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute query Q1 (cache miss, populates cache) | First run |
| 2 | Execute query Q1 again immediately | Second run |
| 3 | Verify `cacheHit: true` in response | `cacheInfo.cacheHit === true` |
| 4 | Verify `rerankLatencyMs` minimal (< 10ms) | No model inference |
| 5 | Verify log shows `cacheHit: true` | Audit log entry |
| 6 | Verify results identical to first run | Deterministic ordering |

**Test Data:** Query Q1

**Postconditions:** Cache hit path verified

---

### TC-106: Cache Invalidation — Config Change Changes ConfigHash

| Field | Value |
|-------|-------|
| **ID** | TC-106 |
| **Priority** | Medium |
| **Type** | Functional — Unit |
| **Requirement** | FR-05, FR-BR-05 |
| **Preconditions** | Cache entry exists for query Q1 |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Change `rerankTopK` from 50 to 40 | Config hash changes |
| 2 | Execute query Q1 | Cache miss (configHash mismatch) |
| 3 | Verify fresh computation | New scores, new cache entry |
| 4 | Change `rerankOutputLimit` from 10 to 5 | Config hash changes again |
| 5 | Verify cache miss again | Fresh computation |

**Test Data:** Query Q1; config changes

**Postconditions:** Config-aware cache invalidation verified

---

### TC-107: Cache Invalidation — Model Version Change

| Field | Value |
|-------|-------|
| **ID** | TC-107 |
| **Priority** | Medium |
| **Type** | Functional — Unit |
| **Requirement** | FR-05, FR-BR-05 |
| **Preconditions** | Cache entry exists with model v1 |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Update model to v2 (different quantization or modelId) | `modelVersion` changes |
| 2 | Execute same query | Cache miss (modelVersion mismatch) |
| 3 | Verify fresh computation with new model | New scores, new cache entry |

**Test Data:** Query Q1; model version change

**Postconditions:** Model-aware cache invalidation verified

---

### TC-108: Manual Cache Invalidation — `cache.invalidate(queryHash)`

| Field | Value |
|-------|-------|
| **ID** | TC-108 |
| **Priority** | Low |
| **Type** | Functional — Unit |
| **Requirement** | FR-05 |
| **Preconditions** | Cache entry exists |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Call `RerankCacheService.invalidate(queryHash)` | Entry removed |
| 2 | Execute same query | Cache miss, fresh computation |
| 3 | Verify new entry created | New timestamp |

**Test Data:** Existing cache entry

**Postconditions:** Manual invalidation works

---

### TC-109: Cache Disabled — `rerankCacheEnabled: false`

| Field | Value |
|-------|-------|
| **ID** | TC-109 |
| **Priority** | Medium |
| **Type** | Functional — Integration |
| **Requirement** | FR-05, FR-BR-05 |
| **Preconditions** | Config `rerankCacheEnabled: false` |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute query Q1 | No cache lookup |
| 2 | Verify model inference every time | `cacheHit: false` always |
| 3 | Verify no cache entries created | `cache.size === 0` |

**Test Data:** Any query

**Postconditions:** Cache bypass verified

---

### TC-110: Rerank Disabled via Config — Emergency Rollback

| Field | Value |
|-------|-------|
| **ID** | TC-110 |
| **Priority** | High |
| **Type** | Functional — Integration |
| **Requirement** | FR-12, FR-BR-11, AC-C.6 |
| **Preconditions** | Config `rerankEnabled: false` |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Set `rerankEnabled: false` | Feature disabled |
| 2 | Execute search | RerankStage skipped at entry |
| 3 | Verify results = RRF order | No rerank fields in results |
| 4 | Verify `degraded: true`, `degradeReason: 'RERANK_DISABLED'` | All results flagged |
| 5 | Verify `search_symbols` / `get_curated_context` unaffected | Regression suites pass |

**Test Data:** Any KB query

**Postconditions:** Emergency rollback verified

---

## 3. Functional Test Cases — Exception/Error Flows

### TC-200: Model File Corrupted — Graceful Degradation

| Field | Value |
|-------|-------|
| **ID** | TC-200 |
| **Priority** | Critical |
| **Type** | Exception Flow |
| **Requirement** | UC-RERANK-001 Error Scenarios, FR-04, AC-C.5 |
| **Preconditions** | ONNX model file corrupted in cache |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Corrupt model file (truncate .onnx file) | File invalid |
| 2 | Execute search | Load fails with ONNX error |
| 3 | Verify `degradeReason: 'RERANK_MODEL_UNAVAILABLE'` | Fallback triggered |
| 4 | Verify warning log (not error) | Log level warn |
| 5 | Verify results returned in RRF order | 10 results, HTTP 200 |

**Test Data:** Corrupted model

**Postconditions:** Corruption handled gracefully

---

### TC-201: ONNX Runtime Error During Inference — Graceful Degradation

| Field | Value |
|-------|-------|
| **ID** | TC-201 |
| **Priority** | Critical |
| **Type** | Exception Flow |
| **Requirement** | UC-RERANK-001 Error Scenarios, FR-04 |
| **Preconditions** | Model loads; inference throws runtime error |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Mock `pipeline()` to throw ONNX runtime error | Inference fails |
| 2 | Execute search | Error caught in `scoreInBatches` |
| 3 | Verify `degradeReason: 'RERANK_INFERENCE_ERROR'` | Fallback triggered |
| 4 | Verify warning log with error message | Log contains error |
| 5 | Verify RRF order returned | No 500 |

**Test Data:** Mocked inference error

**Postconditions:** Inference error fallback verified

---

### TC-202: Memory Pressure / OOM During Scoring — Graceful Degradation

| Field | Value |
|-------|-------|
| **ID** | TC-202 |
| **Priority** | High |
| **Type** | Exception Flow |
| **Requirement** | UC-RERANK-001 Error Scenarios, FR-04 |
| **Preconditions** | Large batch, memory constrained environment |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Simulate OOM during batch scoring (mock) | `OutOfMemoryError` or similar |
| 2 | Execute search | Error caught |
| 3 | Verify fallback to RRF order | `degradeReason: 'RERANK_INFERENCE_ERROR'` |
| 4 | Verify results returned | No crash |

**Test Data:** Mocked OOM

**Postconditions:** OOM handled gracefully

---

### TC-203: Cache Corruption — Entry Invalidated, Recomputed

| Field | Value |
|-------|-------|
| **ID** | TC-203 |
| **Priority** | Medium |
| **Type** | Exception Flow |
| **Requirement** | UC-RERANK-001 Error Scenarios, FR-05 |
| **Preconditions** | Cache entry manually corrupted |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Corrupt cache entry (invalid JSON, missing fields) | Entry invalid |
| 2 | Execute query | `cacheGet` returns null (validation fails) |
| 3 | Verify cache miss path taken | Fresh computation |
| 4 | Verify new valid entry created | Cache populated correctly |

**Test Data:** Corrupted cache entry

**Postconditions:** Cache corruption self-heals

---

### TC-204: Query Hash Computation — Normalization Consistent

| Field | Value |
|-------|-------|
| **ID** | TC-204 |
| **Priority** | High |
| **Type** | Exception Flow / Boundary |
| **Requirement** | FR-06, FR-BR-06 |
| **Preconditions** | Various query formats |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute query "  Tìm KIẾM KB  " (whitespace, case) | Normalized to "tìm kiếm kb" |
| 2 | Execute query "tìm kiếm kb" | Same queryHash |
| 3 | Verify cache hit on second | Case/whitespace insensitive |
| 4 | Verify special chars handled | "tìm-kiếm@kb#" normalized consistently |

**Test Data:** Query variations

**Postconditions:** Query hash deterministic

---

### TC-205: Empty Query — Handled Gracefully

| Field | Value |
|-------|-------|
| **ID** | TC-205 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FR-01, FR-03 |
| **Preconditions** | Empty or whitespace-only query |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute search with `query: ""` | Wave 2 handles (likely validation error) |
| 2 | If passes to rerank, verify no-op | `candidates.length < 2` → skip |

**Test Data:** Empty query

**Postconditions:** No crash on empty query

---

### TC-206: Very Long Query — Truncated to maxSequenceLength (512)

| Field | Value |
|-------|-------|
| **ID** | TC-206 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FR-02, config `maxSequenceLength: 512` |
| **Preconditions** | Query > 512 tokens |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute search with 1000-token query | Cross-encoder truncates |
| 2 | Verify no error | Model handles truncation |
| 3 | Verify rerank executes | Results returned |

**Test Data:** Very long Vietnamese query

**Postconditions:** Long query handled

---

### TC-207: Very Long Passage — Truncated to maxSequenceLength

| Field | Value |
|-------|-------|
| **ID** | TC-207 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FR-02, config `maxSequenceLength: 512` |
| **Preconditions** | Candidate passage > 512 tokens |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute search where top candidate has huge content | Passage truncated |
| 2 | Verify no error | Model handles truncation |
| 3 | Verify rerank executes | Results returned |

**Test Data:** Entry with massive content field

**Postconditions:** Long passage handled

---

### TC-208: Special Characters in Query — No Injection/Error

| Field | Value |
|-------|-------|
| **ID** | TC-208 |
| **Priority** | Medium |
| **Type** | Boundary / Security |
| **Requirement** | FR-06, FR-BR-06 |
| **Preconditions** | Query with SQL, script, path traversal chars |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute query: `'; DROP TABLE users; --` | Treated as text |
| 2 | Execute query: `<script>alert(1)</script>` | Treated as text |
| 3 | Execute query: `../../../etc/passwd` | Treated as text |
| 4 | Verify no error, no injection | Safe handling |
| 5 | Verify log hash only, no raw query in log | Log hygiene |

**Test Data:** Malicious query strings

**Postconditions:** Input sanitization verified

---

### TC-209: Unicode / Emoji in Query — Handled

| Field | Value |
|-------|-------|
| **ID** | TC-209 |
| **Priority** | Low |
| **Type** | Boundary |
| **Requirement** | FR-01 |
| **Preconditions** | Query with emoji, rare Unicode |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute query: "Tìm kiếm 🔍 KB 😀" | Model processes |
| 2 | Verify no crash | Results returned |

**Test Data:** Unicode query

**Postconditions:** Unicode safe

---

### TC-210: Concurrent Requests — Cache Thread Safety (Single-threaded Node)

| Field | Value |
|-------|-------|
| **ID** | TC-210 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | FR-05 |
| **Preconditions** | Multiple concurrent searches same query |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Fire 10 concurrent requests for same query | All hit cache or compute |
| 2 | Verify no race condition | Cache map not corrupted |
| 3 | Verify all get same results | Deterministic |

**Test Data:** Same query, concurrent

**Postconditions:** Concurrency safe (Node single-threaded)

---

### TC-211: Service Shutdown — Cache Cleanup Timer Stopped

| Field | Value |
|-------|-------|
| **ID** | TC-211 |
| **Priority** | Low |
| **Type** | Unit |
| **Requirement** | FR-05 |
| **Preconditions** | Cache cleanup timer running |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Call `RerankCacheService.stop()` | Timer cleared |
| 2 | Verify `cleanupInterval` undefined | No memory leak |
| 3 | Verify process can exit | `unref()` called |

**Test Data:** Service shutdown

**Postconditions:** Clean shutdown

---

### TC-212: HybridSearchService Constructor — Rerank Components Initialized

| Field | Value |
|-------|-------|
| **ID** | TC-212 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FR-01, FR-02 |
| **Preconditions** | Service instantiated with config |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Create `HybridSearchService` with rerankerConfig | `RerankerService`, `RerankCacheService`, `RerankStage` created |
| 2 | Verify `rerankStage` exists | Not null |
| 3 | Verify config merged with defaults | `mergeRerankerConfig` called |

**Test Data:** Partial config

**Postconditions:** Components wired correctly

---

### TC-213: RerankStage.apply() — Merge Logic: Reranked Top-10 + Remaining

| Field | Value |
|-------|-------|
| **ID** | TC-213 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FR-03, FR-BR-04 |
| **Preconditions** | 60 fused candidates; rerank returns 10 |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Call `RerankStage.apply()` with 60 candidates | Rerank top-10 + remaining 50 |
| 2 | Verify result length = 60 | All candidates preserved |
| 3 | Verify positions 0-9 = reranked order | Top-10 reranked |
| 4 | Verify positions 10-59 = original RRF order | Remaining unchanged |

**Test Data:** 60 fused candidates

**Postconditions:** Merge logic correct

---

### TC-214: RerankStage.apply() — Original Entry Mapping Preserved

| Field | Value |
|-------|-------|
| **ID** | TC-214 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FR-11 |
| **Preconditions** | Reranked items need original `entry` object |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute rerank | `toHybridResult` maps back to original entry |
| 2 | Verify result `entry` field populated | Full `KnowledgeEntry` object |
| 3 | Verify `metadata.entryId` matches | Traceability |

**Test Data:** Candidates with entry metadata

**Postconditions:** Entry mapping preserved

---

### TC-215: Degraded Aggregate — Multiple Degrade Reasons Combined

| Field | Value |
|-------|-------|
| **ID** | TC-215 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | FR-11, FR-BR-03 |
| **Preconditions** | Vector leg degraded + rerank degraded |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Simulate vector leg failure + rerank timeout | Both stages degraded |
| 2 | Execute search | `degrade_reason: "VECTOR_LEG_FAILED;RERANK_TIMEOUT"` |
| 3 | Verify `degraded: true` | Aggregate flag |
| 4 | Verify results returned | No 500 |

**Test Data:** Dual degradation

**Postconditions:** Aggregate degrade reason correct

---

### TC-216: RerankDisabled — Results Have RerankScore = finalScore Proxy

| Field | Value |
|-------|-------|
| **ID** | TC-216 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | FR-12, FR-BR-11 |
| **Preconditions** | `rerankEnabled: false` |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute search with rerank disabled | `buildDisabledResult` called |
| 2 | Verify `rerankScore` = original `finalScore` | Proxy score preserved |
| 3 | Verify `rerankLatencyMs = 0` | No latency |
| 4 | Verify `degraded: true`, `degradeReason: 'RERANK_DISABLED'` | Flagged |

**Test Data:** Any query

**Postconditions:** Disabled mode score proxy works

---

### TC-217: Noop Result (<2 candidates) — Preserves Original Score as Proxy

| Field | Value |
|-------|-------|
| **ID** | TC-217 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | UC-RERANK-001 ALT-03 |
| **Preconditions** | 0 or 1 candidate |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute search with 1 candidate | `buildNoopResult` called |
| 2 | Verify `rerankScore` = `finalScore` | Proxy preserved |
| 3 | Verify `degraded: true`, `degradeReason: 'RERANK_DISABLED'` | Flagged |

**Test Data:** 1 candidate

**Postconditions:** Noop score proxy works

---

### TC-218: Unexpected Error in RerankStage — Caught, Logged, Degraded

| Field | Value |
|-------|-------|
| **ID** | TC-218 |
| **Priority** | High |
| **Type** | Exception Flow |
| **Requirement** | UC-RERANK-001 Error Scenarios, FR-04 |
| **Preconditions** | Unexpected exception in `RerankStage.apply()` |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Mock `reranker.rerank()` to throw generic Error | Unexpected error |
| 2 | Execute search | Catch block in `RerankStage.apply()` |
| 3 | Verify `degradeReason: 'RERANK_INFERENCE_ERROR'` | Fallback |
| 4 | Verify warning log "rerank_stage_unexpected_error" | Logged |
| 4 | Verify RRF order returned | No 500 |

**Test Data:** Mocked unexpected error

**Postconditions:** Unexpected error handled

---

### TC-219: Benchmark Harness — Fixture < 30 Questions → Fail

| Field | Value |
|-------|-------|
| **ID** | TC-219 |
| **Priority** | Critical |
| **Type** | Exception Flow |
| **Requirement** | UC-RERANK-002 ALT-02, AC-C.1 |
| **Preconditions** | Fixture with 29 questions |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run `npm run benchmark:reranker` with small fixture | Harness validates count |
| 2 | Verify exit code 1 | Failure |
| 3 | Verify error message mentions < 30 questions | Clear error |

**Test Data:** Fixture with 29 Qs

**Postconditions:** Gate enforcement verified

---

### TC-220: Benchmark Harness — Network Access Detected → Fail

| Field | Value |
|-------|-------|
| **ID** | TC-220 |
| **Priority** | Critical |
| **Type** | Exception Flow |
| **Requirement** | UC-RERANK-002 ALT-01, AC-C.8 |
| **Preconditions** | Network access attempted (mock) |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run benchmark with `--network-check` and mock network call | Network detector triggers |
| 2 | Verify exit code 1 | Failure |
| 3 | Verify error mentions network access | AC-C.8 enforcement |

**Test Data:** Mocked network call

**Postconditions:** Offline enforcement verified

---

## 4. Business Rule Validation

### TC-300: FR-BR-01 — Rerank After RRF, KB Path Only

| Field | Value |
|-------|-------|
| **ID** | TC-300 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | FR-BR-01, BR-W3-01 |
| **Preconditions** | HybridSearchService with both KB and code paths |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Invoke KB document search (HybridSearchService) | RerankStage invoked |
| 2 | Invoke `search_symbols` tool (code path) | RerankStage NOT invoked |
| 3 | Invoke `get_curated_context` tool (code path) | RerankStage NOT invoked |
| 4 | Verify code path regression suites pass | AC-C.6 |

**Test Data:** KB query vs code query

**Postconditions:** Path isolation verified

---

### TC-301: FR-BR-02 — Rerank Never Modifies Scope/Filters/Isolation

| Field | Value |
|-------|-------|
| **ID** | TC-301 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | FR-BR-02, BR-W3-02, K7 |
| **Preconditions** | Multi-tenant corpus with scope filters |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute search with projectId filter | Rerank receives pre-filtered candidates |
| 2 | Verify reranked results all belong to projectId | No cross-tenant leakage |
| 3 | Verify fail-closed `PROJECT_CONTEXT_REQUIRED` still enforced | Gate before rerank |

**Test Data:** Multi-project queries

**Postconditions:** Isolation preserved

---

### TC-302: FR-BR-03 — Model Failure → RRF Order + Warn, No 500, No Lost Results

| Field | Value |
|-------|-------|
| **ID** | TC-302 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | FR-BR-03, BR-W3-03, AC-C.5 |
| **Preconditions** | Various failure modes |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Test model missing → verify RRF order, warn log, 200 OK | PASS |
| 2 | Test load error → verify RRF order, warn log, 200 OK | PASS |
| 3 | Test timeout → verify RRF order, warn log, 200 OK | PASS |
| 4 | Test inference error → verify RRF order, warn log, 200 OK | PASS |
| 5 | Verify result count = min(10, candidates) | No lost results |

**Test Data:** All fallback scenarios

**Postconditions:** Degrade contract fully verified

---

### TC-303: FR-BR-04 — Window Bounded: Top-50 In → Top-10 Out

| Field | Value |
|-------|-------|
| **ID** | TC-303 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | FR-BR-04, BR-W3-04 |
| **Preconditions** | Configurable window |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Default: inputTopK=50, outputLimit=10 → verify | 50 in, 10 out |
| 2 | Config: inputTopK=30, outputLimit=5 → verify | 30 in, 5 out |
| 3 | Config: inputTopK=100, outputLimit=20 → verify | 100 in, 20 out |

**Test Data:** Various configs

**Postconditions:** Window sizing configurable and bounded

---

### TC-304: FR-BR-05 — Cache Key = Query Hash (SHA-256), No Raw Query/Text

| Field | Value |
|-------|-------|
| **ID** | TC-304 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | FR-BR-05, BR-W3-05 |
| **Preconditions** | Cache enabled |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Inspect cache key for query "secret password" | Key = SHA-256 hash (64 hex) |
| 2 | Verify raw query not in key | No "secret password" in key |
| 3 | Verify passage content not in key | No document text in key |
| 4 | Verify modelId + configHash included in hash | Different model/config = different key |

**Test Data:** Sensitive query

**Postconditions:** Cache key privacy verified

---

### TC-305: FR-BR-06 — Logs: Query Hash, Latency, Scores, Cache Hit — NO PII

| Field | Value |
|-------|-------|
| **ID** | TC-305 |
| **Priority** | Critical |
| **Type** | Business Rule / Security |
| **Requirement** | FR-BR-06, BR-W3-06, AC-C.7 |
| **Preconditions** | Logging enabled |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute query with PII | Log captured |
| 2 | Scan log for: query text, email, password, passage content | ZERO findings |
| 3 | Verify present: queryHash, rerankLatencyMs, cacheHit, scoreBefore[], scoreAfter[] | All present |
| 4 | Verify score arrays limited to top-5 | `scoreBefore.length ≤ 5` |

**Test Data:** PII query

**Postconditions:** Log hygiene verified

---

### TC-306: FR-BR-07 — All Tests Run Offline, Model Pre-cached

| Field | Value |
|-------|-------|
| **ID** | TC-306 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | FR-BR-07, BR-W3-07, AC-C.8, K3 |
| **Preconditions** | Test environment |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run unit tests → verify no network | PASS |
| 2 | Run integration tests → verify no network | PASS |
| 3 | Run benchmark with `--network-check` → verify exit 0 | PASS |
| 4 | Verify model loaded from `env.cacheDir` only | No HF Hub calls |

**Test Data:** All test suites

**Postconditions:** Offline execution verified

---

### TC-307: FR-BR-08 — Benchmark Fixture ≥30 VI Paraphrase Qs, Versioned, Reviewed

| Field | Value |
|-------|-------|
| **ID** | TC-307 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | FR-BR-08, BR-W3-08 |
| **Preconditions** | Fixture file exists |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Load `benchmark/fixtures/reranker-vi-paraphrase-v1.json` | File valid JSON |
| 2 | Count questions ≥ 30 | PASS |
| 3 | Verify each has: id, query, paraphrases[], groundTruth[] | Schema valid |
| 4 | Verify groundTruth has entryId, chunkIds[], relevance (1-3) | Graded relevance |
| 5 | Verify metadata: category, difficulty, expectedRecall | Complete |

**Test Data:** Fixture file

**Postconditions:** Fixture quality verified

---

### TC-308: FR-BR-09 — NDCG Target Not Met → Reason + Proposal, No Assertion Lowering

| Field | Value |
|-------|-------|
| **ID** | TC-308 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | FR-BR-09, BR-W3-09, AC-C.2 |
| **Preconditions** | Benchmark run with NDCG gain < 10% |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run benchmark, NDCG gain = +5% | Gate FAIL |
| 2 | Verify evidence report documents: root cause analysis + proposal | Report has exception section |
| 3 | Verify assertion NOT lowered (still requires ≥10%) | Code unchanged |
| 4 | Verify SM decides next step | Process followed |

**Test Data:** Sub-threshold benchmark run

**Postconditions:** No-workaround rule enforced

---

### TC-309: FR-BR-10 — Reuses OnnxEmbeddingBackend Pattern

| Field | Value |
|-------|-------|
| **ID** | TC-309 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | FR-BR-10, BR-W3-10, X6 |
| **Preconditions** | Code inspection |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Verify `RerankerService` uses `transformers.js` pipeline | Same as `OnnxEmbeddingBackend` |
| 2 | Verify `env.cacheDir` set, `allowLocalModels = false` | Cache-first pattern |
| 3 | Verify memoized init (`initPromise` pattern) | Single load |
| 4. | Verify q8 quantization option | Matches embedding pattern |

**Test Data:** Source code review

**Postconditions:** Pattern reuse verified

---

### TC-310: FR-BR-11 — Rerank Disableable via Config Flag

| Field | Value |
|-------|-------|
| **ID** | TC-310 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | FR-BR-11, FR-12, K8 |
| **Preconditions** | Config toggle |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | `rerankEnabled: false` → verify stage skipped | TC-110 |
| 2 | `rerankEnabled: true` → verify stage active | TC-001 |

**Test Data:** Config toggle

**Postconditions:** Feature flag works

---

### TC-311: FR-BR-12 — Batch Processing Configurable

| Field | Value |
|-------|-------|
| **ID** | TC-311 |
| **Priority** | Medium |
| **Type** | Business Rule |
| **Requirement** | FR-BR-12, FR-13 |
| **Preconditions** | Configurable batchSize |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | `batchSize: 8` → verify 7 batches for 50 candidates | Batch count correct |
| 2 | `batchSize: 32` → verify 2 batches | Batch count correct |
| 3 | `batchSize: 50` → verify 1 batch | Single batch |

**Test Data:** Various batch sizes

**Postconditions:** Batch sizing configurable

---

### TC-312: FR-BR-13 — Quantization q8/fp32 Configurable

| Field | Value |
|-------|-------|
| **ID** | TC-312 |
| **Priority** | Medium |
| **Type** | Business Rule |
| **Requirement** | FR-BR-13, FR-14 |
| **Preconditions** | Both quantizations cached |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | `quantization: 'q8'` → verify dtype q8 | TC-004 |
| 2 | `quantization: 'fp32'` → verify dtype fp32 | TC-005 |

**Test Data:** Both quantizations

**Postconditions:** Quantization selection works

---

### TC-313: FR-BR-14 — p95 Latency Threshold Documented, Agreed by SM+QA

| Field | Value |
|-------|-------|
| **ID** | TC-313 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | FR-BR-14, AC-C.4, Q1 |
| **Preconditions** | Threshold documented as 500ms |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Verify `rerankTimeoutMs` default = 500 in config | Code matches doc |
| 2 | Verify benchmark report includes `latencyThresholdMs: 500` | Evidence documented |
| 3 | Verify SM+QA agreement recorded | Meeting notes / Jira comment |

**Test Data:** Config + evidence

**Postconditions:** Threshold agreement verified

---

### TC-314: BR-W3-01 — Rerank Only KB Path, Not Code Path

| Field | Value |
|-------|-------|
| **ID** | TC-314 |
| **Priority** | Critical |
| **Type** | Business Rule |
| **Requirement** | BR-W3-01, AC-C.6 |
| **Preconditions** | Both paths tested |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run `search_symbols` regression suite | All pass |
| 2 | Run `get_curated_context` regression suite | All pass |
| 3 | Verify no rerank code in code path | Code review |

**Test Data:** Regression suites

**Postconditions:** Code path isolation verified

---

### TC-315: BR-W3-07 — Anti-Hack Controls Not Weakened

| Field | Value |
|-------|-------|
| **ID** | TC-315 |
| **Priority** | Critical |
| **Type** | Business Rule / Security |
| **Requirement** | BR-W3-07, K7, Wave 1' anti-hack |
| **Preconditions** | Anti-hack controls active (isolation, masking, audit) |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Verify rerank stage receives pre-filtered candidates | No bypass of isolation |
| 2 | Verify audit log includes rerank metadata | Enhanced audit |
| 3. | Verify masking (if applied pre-rerank) preserved | No unmasking |

**Test Data:** Multi-tenant queries

**Postconditions:** Anti-hack integrity maintained

---

## 5. Boundary & Negative Testing

### TC-400: Input Window Boundary — 0 Candidates

| Field | Value |
|-------|-------|
| **ID** | TC-400 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FR-03, FR-BR-04 |
| **Preconditions** | Query returns 0 fused candidates |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute query with no matches | RRF returns [] |
| 2 | Verify rerank skipped gracefully | No-op, empty result |

**Test Data:** No-match query

**Postconditions:** Empty input handled

---

### TC-401: Input Window Boundary — 1 Candidate

| Field | Value |
|-------|-------|
| **ID** | TC-401 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FR-03, ALT-03 |
| **Preconditions** | Query returns 1 fused candidate |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute query with 1 match | RRF returns [c1] |
| 2 | Verify rerank skipped (no-op) | Single result returned unchanged |

**Test Data:** Single-match query

**Postconditions:** Single candidate handled

---

### TC-402: Input Window Boundary — Exactly 2 Candidates (Minimum for Rerank)

| Field | Value |
|-------|-------|
| **ID** | TC-402 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FR-03 |
| **Preconditions** | Query returns 2 fused candidates |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute query with 2 matches | Rerank executes on 2 candidates |
| 2 | Verify both scored and reordered | 2 results with rerankScore |

**Test Data:** Two-match query

**Postconditions:** Minimum rerank works

---

### TC-403: Input Window — Exactly 50 Candidates (Default TopK)

| Field | Value |
|-------|-------|
| **ID** | TC-403 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FR-03, FR-BR-04 |
| **Preconditions** | Query returns exactly 50 fused candidates |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute query with 50 matches | All 50 reranked |
| 2 | Verify output top-10 | 10 results |

**Test Data:** 50-match query

**Postconditions:** Exact window boundary works

---

### TC-404: Input Window — 51 Candidates (One Over Default TopK)

| Field | Value |
|-------|-------|
| **ID** | TC-404 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FR-03, FR-BR-04 |
| **Preconditions** | Query returns 51 fused candidates |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute query with 51 matches | Top-50 reranked, 51st remains in RRF position |
| 2 | Verify result 0-9 reranked | Top-10 from rerank |
| 3 | Verify result 10 = original position 50 | 51st candidate at position 10 |
| 4 | Verify result 50 = original position 50 | 51st candidate preserved |

**Test Data:** 51-match query

**Postconditions:** Overflow candidate preserved in original order

---

### TC-405: Output Limit Boundary — 1 (Minimum)

| Field | Value |
|-------|-------|
| **ID** | TC-405 |
| **Priority** | Low |
| **Type** | Boundary |
| **Requirement** | FR-BR-04 |
| **Preconditions** | Config `rerankOutputLimit: 1` |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute search | Only 1 reranked result returned |
| 2 | Verify `rerankScore` highest of all | Top-1 correct |

**Test Data:** Config outputLimit=1

**Postconditions:** Minimum output works

---

### TC-406: Output Limit — 50 (Equal to Input TopK)

| Field | Value |
|-------|-------|
| **ID** | TC-406 |
| **Priority** | Low |
| **Type** | Boundary |
| **Requirement** | FR-BR-04 |
| **Preconditions** | Config `rerankOutputLimit: 50`, inputTopK=50 |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute search | All 50 reranked returned |
| 2 | Verify full reranked order | 50 results reordered |

**Test Data:** Config outputLimit=50

**Postconditions:** Full window output works

---

### TC-407: Timeout Boundary — 1ms (Very Low)

| Field | Value |
|-------|-------|
| **ID** | TC-407 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | FR-07, FR-BR-14 |
| **Preconditions** | Config `rerankTimeoutMs: 1` |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute search | Timeout almost certain |
| 2 | Verify fallback to RRF | Degraded, RRF order |
| 3 | Verify `degradeReason: 'RERANK_TIMEOUT'` | Timeout detected |

**Test Data:** Timeout=1ms

**Postconditions:** Extreme timeout handled

---

### TC-408: Timeout — 0 (Invalid, Should Use Default)

| Field | Value |
|-------|-------|
| **ID** | TC-408 |
| **Priority** | Low |
| **Type** | Negative |
| **Requirement** | FR-07, config validation |
| **Preconditions** | Config `rerankTimeoutMs: 0` |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Load config with timeout=0 | Zod validation fails or defaults to 500 |
| 2 | Verify effective timeout > 0 | Default applied |

**Test Data:** Invalid config

**Postconditions:** Config validation works

---

### TC-409: Cache TTL — 0 (Disabled)

| Field | Value |
|-------|-------|
| **ID** | TC-409 |
| **Priority** | Low |
| **Type** | Boundary |
| **Requirement** | FR-05 |
| **Preconditions** | Config `rerankCacheTtlMs: 0` |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute query twice | Both cache miss (TTL=0 = immediate expiry) |
| 2 | Verify no cache hits | `cacheHit: false` always |

**Test Data:** TTL=0

**Postconditions:** Zero TTL = no caching

---

### TC-410: Cache MaxEntries — 1 (Minimal)

| Field | Value |
|-------|-------|
| **ID** | TC-410 |
| **Priority** | Low |
| **Type** | Boundary |
| **Requirement** | FR-05 |
| **Preconditions** | Config `maxEntries: 1` |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute query Q1 | Cache size 1 |
| 2 | Execute query Q2 | Q1 evicted, Q2 cached |
| 3 | Execute query Q1 again | Cache miss, recomputed |

**Test Data:** MaxEntries=1

**Postconditions:** Minimal cache works

---

### TC-411: Batch Size — 1 (No Batching)

| Field | Value |
|-------|-------|
| **ID** | TC-411 |
| **Priority** | Low |
| **Type** | Boundary |
| **Requirement** | FR-13, FR-BR-12 |
| **Preconditions** | Config `rerankBatchSize: 1` |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute search with 50 candidates | 50 sequential batches |
| 2 | Verify all scored | 50 scores |
| 3 | Verify latency higher | No batch efficiency |

**Test Data:** BatchSize=1

**Postconditions:** BatchSize=1 works (slow)

---

### TC-412: Batch Size — 100 (Larger Than Window)

| Field | Value |
|-------|-------|
| **ID** | TC-412 |
| **Priority** | Low |
| **Type** | Boundary |
| **Requirement** | FR-13 |
| **Preconditions** | Config `rerankBatchSize: 100`, inputTopK=50 |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute search | Single batch (50 < 100) |
| 2 | Verify all scored in one call | Efficient |

**Test Data:** BatchSize=100

**Postconditions:** Large batch works

---

### TC-413: MaxSequenceLength — 128 (Very Short)

| Field | Value |
|-------|-------|
| **ID** | TC-413 |
| **Priority** | Low |
| **Type** | Boundary |
| **Requirement** | FR-02, config `maxSequenceLength` |
| **Preconditions** | Config `maxSequenceLength: 128` |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute search with long query/passage | Truncated to 128 tokens |
| 2 | Verify no error | Model handles |
| 3 | Verify rerank executes | Results returned |

**Test Data:** Short sequence length

**Postconditions:** Short truncation works

---

### TC-414: MaxSequenceLength — 1024 (Longer Than Default)

| Field | Value |
|-------|-------|
| **ID** | TC-414 |
| **Priority** | Low |
| **Type** | Boundary |
| **Requirement** | FR-02 |
| **Preconditions** | Config `maxSequenceLength: 1024` |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute search | Up to 1024 tokens processed |
| 2 | Verify no error | Model handles (if supported) |
| 3 | Verify latency higher | More computation |

**Test Data:** Long sequence length

**Postconditions:** Extended length works

---

### TC-415: Negative — Invalid Model ID

| Field | Value |
|-------|-------|
| **ID** | TC-415 |
| **Priority** | Medium |
| **Type** | Negative |
| **Requirement** | FR-02, FR-BR-10 |
| **Preconditions** | Config `rerankModelId: 'invalid/model-id'` |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute search | Model load fails |
| 2 | Verify fallback to RRF | `RERANK_MODEL_UNAVAILABLE` |
| 3 | Verify warning log | Logged |

**Test Data:** Invalid model ID

**Postconditions:** Invalid model handled gracefully

---

### TC-416: Negative — Cache Directory Not Writable

| Field | Value |
|-------|-------|
| **ID** | TC-416 |
| **Priority** | Medium |
| **Type** | Negative |
| **Requirement** | FR-02, FR-BR-10 |
| **Preconditions** | `KB_ONNX_CACHE_DIR` points to read-only dir |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Initialize service | Model load may fail (cache write) |
| 2 | If load fails → fallback | Graceful degradation |
| 3 | If load succeeds (read-only cache) → verify read-only works | Transformers.js reads from cache |

**Test Data:** Read-only cache dir

**Postconditions:** Cache dir permissions handled

---

### TC-417: Negative — Concurrent Cache Writes (Map Safety)

| Field | Value |
|-------|-------|
| **ID** | TC-417 |
| **Priority** | Low |
| **Type** | Negative |
| **Requirement** | FR-05 |
| **Preconditions** | High concurrency same query |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Fire 20 concurrent requests same uncached query | All may compute (cache stampede) |
| 2 | Verify no Map corruption | Node single-threaded = safe |
| 3 | Verify eventual consistency | Final cache state valid |

**Test Data:** Concurrent stampede

**Postconditions:** Cache stampede safe (no locks needed in Node)

---

### TC-418: Negative — Malformed Candidate (Missing Text Field)

| Field | Value |
|-------|-------|
| **ID** | TC-418 |
| **Priority** | Medium |
| **Type** | Negative |
| **Requirement** | FR-01, data validation |
| **Preconditions** | HybridResult with empty `content` and `summary` |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute search where candidate has no text | `toRerankCandidate` produces `text: ''` |
| 2 | Verify candidate filtered out (text.length > 0 check) | Empty text candidates removed |
| 3 | Verify rerank proceeds with valid candidates | No crash |

**Test Data:** Entry with no content/summary

**Postconditions:** Empty passage handled

---

### TC-419: Negative — RerankScore NaN/Infinity Handling

| Field | Value |
|-------|-------|
| **ID** | TC-419 |
| **Priority** | Low |
| **Type** | Negative |
| **Requirement** | FR-11, score validation |
| **Preconditions** | Mock model returns NaN score |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Mock pipeline to return `{score: NaN}` | Invalid score |
| 2 | Verify `reorderByScore` handles NaN (sorts to end) | NaN scores last |
| 3 | Verify no crash | Results returned |

**Test Data:** Mocked NaN score

**Postconditions:** NaN scores handled safely

---

### TC-420: Negative — configHash Collision Unlikely But Handled

| Field | Value |
|-------|-------|
| **ID** | TC-420 |
| **Priority** | Low |
| **Type** | Negative |
| **Requirement** | FR-05, cache key uniqueness |
| **Preconditions** | Two different configs producing same configHash (theoretical) |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Craft two configs with same truncated hash | Collision |
| 2 | Execute both queries | Cache key includes modelId + full configHash |
| 3 | Verify SHA-256 of full string prevents collision | Full hash used in queryHash |

**Test Data:** Config hash collision attempt

**Postconditions:** Cache key collision resistance verified

---

## 6. Non-Functional Testing (Performance, Security)

### TC-500: p95 Rerank Latency ≤ 500ms (Load Test)

| Field | Value |
|-------|-------|
| **ID** | TC-500 |
| **Priority** | Critical |
| **Type** | Performance |
| **Requirement** | FR-07, FR-BR-14, AC-C.4, Q1 |
| **Preconditions** | Benchmark harness; ≥30 queries; model cached |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run `npm run benchmark:reranker` | All queries executed |
| 2 | Collect `rerankLatencyMs` for each query | Array of latencies |
| 3 | Compute p95 (95th percentile) | p95 value |
| 4 | Verify `p95 ≤ 500ms` | PASS |
| 5 | Record in evidence report | `p95RerankLatencyMs`, `latencyThresholdMs` |

**Acceptance Criteria:** p95 ≤ 500ms (SM+QA agreed threshold)

---

### TC-501: Rerank Stage Latency Breakdown — Load vs Score vs Cache

| Field | Value |
|-------|-------|
| **ID** | TC-501 |
| **Priority** | High |
| **Type** | Performance |
| **Requirement** | FR-07, observability |
| **Preconditions** | Instrumented run |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run with cold cache (model not loaded) | Load time + score time |
| 2 | Run with warm cache (model loaded) | Score time only |
| 3 | Run with query cache hit | Near-zero latency |
| 4 | Record breakdown in evidence | LoadMs, ScoreMs, CacheMs |

**Acceptance Criteria:** Breakdown documented

---

### TC-502: Memory Usage — Rerank Stage Heap Within Limits

| Field | Value |
|-------|-------|
| **ID** | TC-502 |
| **Priority** | Medium |
| **Type** | Performance |
| **Requirement** | CON-02 (CPU-only), resource limits |
| **Preconditions** | Memory profiling enabled |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run benchmark, monitor heap | Heap delta measured |
| 2 | Verify no memory leak across queries | Heap stable |
| 3 | Verify model memory released on shutdown | Cleanup works |

**Acceptance Criteria:** No leak, reasonable heap

---

### TC-503: Throughput — Concurrent Rerank Requests

| Field | Value |
|-------|-------|
| **ID** | TC-503 |
| **Priority** | Medium |
| **Type** | Performance |
| **Requirement** | FR-07, scalability |
| **Preconditions** | Load test tool (e.g., autocannon) |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Fire 50 concurrent search requests | All complete |
| 2 | Measure throughput (req/s) | Throughput recorded |
| 3 | Verify p95 latency under load ≤ threshold | Load latency PASS |

**Acceptance Criteria:** Throughput documented, latency under load PASS

---

### TC-504: Cache Hit Latency — Near Zero

| Field | Value |
|-------|-------|
| **ID** | TC-504 |
| **Priority** | High |
| **Type** | Performance |
| **Requirement** | FR-05, FR-BR-05 |
| **Preconditions** | Cache populated |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute cached query 100 times | All cache hits |
| 2 | Measure latency per request | p95 < 10ms |
| 3 | Verify `rerankLatencyMs` minimal | Cache overhead negligible |

**Acceptance Criteria:** Cache hit p95 < 10ms

---

### TC-505: Model Warmup Time — Measured

| Field | Value |
|-------|-------|
| **ID** | TC-505 |
| **Priority** | Medium |
| **Type** | Performance |
| **Requirement** | FR-BR-10, warmupOnStart |
| **Preconditions** | Cold start |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Start service, measure `warmup()` time | Warmup latency recorded |
| 2 | Verify first request no load latency | Warmup effective |

**Acceptance Criteria:** Warmup time documented

---

### TC-506: Benchmark Harness Execution Time — Measured

| Field | Value |
|-------|-------|
| **ID** | TC-506 |
| **Priority** | Medium |
| **Type** | Performance |
| **Requirement** | FR-08, CI time budget |
| **Preconditions** | Full benchmark run |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run `npm run benchmark:reranker` | Total execution time recorded |
| 2 | Verify within CI timeout (e.g., < 10 min) | CI friendly |

**Acceptance Criteria:** Benchmark completes in reasonable time

---

### TC-507: Log Hygiene Scan — Automated Zero Findings

| Field | Value |
|-------|-------|
| **ID** | TC-507 |
| **Priority** | Critical |
| **Type** | Security |
| **Requirement** | FR-06, FR-BR-06, AC-C.7 |
| **Preconditions** | Log capture from test runs |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Collect all logs from test execution | Log corpus |
| 2 | Run automated scan for: query text, passage content, email, password, token, PII patterns | Scan results |
| 3. | Verify ZERO findings | PASS |
| 4 | Record in evidence report | `logHygieneScan: PASS` |

**Acceptance Criteria:** Zero sensitive data in logs

---

### TC-508: Cache Key Hygiene — No Raw Query in Cache Keys

| Field | Value |
|-------|-------|
| **ID** | TC-508 |
| **Priority** | Critical |
| **Type** | Security |
| **Requirement** | FR-BR-05, FR-BR-06 |
| **Preconditions** | Cache populated with sensitive queries |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Inspect all cache keys (`queryHash` field) | All SHA-256 hashes |
| 2 | Verify no raw query strings in keys | ZERO raw text |
| 3 | Verify no passage content in cache values | Only IDs + scores |

**Acceptance Criteria:** Cache privacy verified

---

### TC-509: Model Cache Isolation — allowLocalModels = false

| Field | Value |
|-------|-------|
| **ID** | TC-509 |
| **Priority** | High |
| **Type** | Security |
| **Requirement** | FR-BR-10, K3 |
| **Preconditions** | Transformers.js config |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Verify `env.allowLocalModels = false` in `RerankerService` | Code review |
| 2. | Verify no `./models/` workspace loading | Only cache dir |

**Acceptance Criteria:** No local model loading

---

### TC-510: Offline Proof — Network Monitor Shows Zero Calls

| Field | Value |
|-------|-------|
| **ID** | TC-510 |
| **Priority** | Critical |
| **Type** | Security / Compliance |
| **Requirement** | FR-09, FR-BR-07, AC-C.8, K3 |
| **Preconditions** | Network monitor (e.g., `--network-check`) |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run all tests with network monitor | No outbound connections |
| 2 | Run benchmark with `--network-check` | Exit 0 |
| 3 | Verify model loaded from cache only | No HF Hub requests |

**Acceptance Criteria:** Zero network calls

---

### TC-511: Rerank Score Range Validation — 0 to 1

| Field | Value |
|-------|-------|
| **ID** | TC-511 |
| **Priority** | High |
| **Type** | Functional / Data Quality |
| **Requirement** | FR-11, sigmoid output |
| **Preconditions** | Rerank executed |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Verify all `rerankScore` values in [0, 1] | Sigmoid output |
| 2 | Verify no NaN, no Infinity | Valid numbers |

**Acceptance Criteria:** All scores valid probability range

---

### TC-512: Deterministic Ordering — Same Input = Same Output

| Field | Value |
|-------|-------|
| **ID** | TC-512 |
| **Priority** | High |
| **Type** | Functional / Data Quality |
| **Requirement** | FR-08, benchmark reproducibility |
| **Preconditions** | Same query, same corpus, same model |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute query 10 times | All runs identical ranking |
| 2 | Verify `rerankScore` identical across runs | Deterministic |
| 3 | Benchmark baseline vs reranked runs deterministic | Reproducible |

**Acceptance Criteria:** Deterministic output

---

### TC-513: Tie-Breaking — Stable Sort When Scores Equal

| Field | Value |
|-------|-------|
| **ID** | TC-513 |
| **Priority** | Medium |
| **Type** | Functional |
| **Requirement** | FR-08, FUSION_TIE_EPSILON convention |
| **Preconditions** | Candidates with identical rerankScore |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Mock model to return same score for multiple candidates | Tied scores |
| 2 | Verify stable sort (preserves original RRF order for ties) | Deterministic tie-break |
| 3 | Verify consistent across runs | Stable |

**Acceptance Criteria:** Stable tie-breaking

---

### TC-514: Configuration Validation — Invalid Values Rejected

| Field | Value |
|-------|-------|
| **ID** | TC-514 |
| **Priority** | High |
| **Type** | Functional / Config |
| **Requirement** | Config schema (Zod) |
| **Preconditions** | Various invalid configs |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | `rerankTopK: -1` → Zod error | Validation fails |
| 2 | `rerankOutputLimit: 0` → Zod error | Validation fails |
| 3 | `rerankTimeoutMs: -100` → Zod error | Validation fails |
| 4 | `quantization: 'invalid'` → Zod error | Validation fails |
| 5 | Valid config → parsed successfully | PASS |

**Acceptance Criteria:** Config validation robust

---

### TC-515: Evidence Report Generation — Complete and Schema-Valid

| Field | Value |
|-------|-------|
| **ID** | TC-515 |
| **Priority** | Critical |
| **Type** | Functional / Evidence |
| **Requirement** | FR-08, BRD §4.4 |
| **Preconditions** | Benchmark run completes |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run benchmark harness | Report generated |
| 2 | Verify report at `evidence/phase-1-reranker/reranker-report-<timestamp>.json` | File exists |
| 3 | Validate JSON schema (per FSD §3.4) | All required fields |
| 4 | Verify gates section has all 8 AC verdicts | AC-C.1..C.8 present |
| 5 | Verify per-question breakdown present | `perQuestion` array |

**Acceptance Criteria:** Evidence report complete and valid

---

## 7. Integration Testing

### TC-600: HybridSearchService + RerankStage Integration

| Field | Value |
|-------|-------|
| **ID** | TC-600 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | FR-01, FR-02, FR-03 |
| **Preconditions** | Full service wired |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Call `HybridSearchService.search()` | Full pipeline executes |
| 2 | Verify `RrfFusionStage.fuse()` called | Fusion occurs |
| 3 | Verify `RerankStage.apply()` called after fusion | Hook invoked |
| 4 | Verify results have rerank metadata | `rerankScore`, `stages.rerankMs` |

**Test Data:** Standard KB query

**Postconditions:** Integration wiring verified

---

### TC-601: RerankStage + RerankerService Integration

| Field | Value |
|-------|-------|
| **ID** | TC-601 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | FR-01, FR-02 |
| **Preconditions** | Stage and service instantiated |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Call `RerankStage.apply()` | Delegates to `RerankerService.rerank()` |
| 2 | Verify `RerankerService` receives correct candidates | 50 candidates passed |
| 3 | Verify `RerankResult` mapped back to `HybridResult` | `toHybridResult` used |

**Test Data:** 50 fused candidates

**Postconditions:** Stage-Service contract verified

---

### TC-602: RerankerService + RerankCacheService Integration

| Field | Value |
|-------|-------|
| **ID** | TC-602 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | FR-05, FR-BR-05 |
| **Preconditions** | Service and cache wired |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Call `RerankerService.rerank()` with cache enabled | Cache checked first |
| 2 | On miss: cache populated after compute | `cacheSet` called |
| 3 | On hit: cached result returned | `cacheGet` returns entry |

**Test Data:** Cache miss then hit

**Postconditions:** Service-Cache integration verified

---

### TC-603: RerankStage + HybridSearchService — Degraded Aggregate

| Field | Value |
|-------|-------|
| **ID** | TC-603 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FR-11, FR-BR-03 |
| **Preconditions** | Multiple degrade sources |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Simulate vector leg degraded + rerank degraded | Dual degradation |
| 2 | Call `HybridSearchService.search()` | `degrade_reason` combines both |
| 3 | Verify format: "VECTOR_LEG_FAILED;RERANK_TIMEOUT" | Semicolon-separated |

**Test Data:** Dual degradation

**Postconditions:** Aggregate degrade reason correct

---

### TC-604: Configuration Propagation — Env Vars → Config → Service

| Field | Value |
|-------|-------|
| **ID** | TC-604 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FR-12, config schema |
| **Preconditions** | Env vars set |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Set `KB_RERANK_ENABLED=false` | Config `rerankEnabled: false` |
| 2 | Set `KB_RERANK_TIMEOUT_MS=1000` | Config `rerankTimeoutMs: 1000` |
| 3 | Set `KB_RERANK_MODEL_ID=custom/model` | Config `rerankModelId: 'custom/model'` |
| 4 | Initialize service | All env vars reflected |

**Test Data:** Env var overrides

**Postconditions:** Config propagation verified

---

### TC-605: Rerank Disabled — Code Path Regression Suite Green

| Field | Value |
|-------|-------|
| **ID** | TC-605 |
| **Priority** | Critical |
| **Type** | Integration / Regression |
| **Requirement** | FR-10, FR-BR-11, AC-C.6 |
| **Preconditions** | `rerankEnabled: false`; Wave 2 test suites |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run `search_symbols` test suite | All PASS |
| 2 | Run `get_curated_context` test suite | All PASS |
| 3 | Verify no rerank code executed in code path | Coverage check |

**Test Data:** Existing regression suites

**Postconditions:** Regression gate PASS

---

### TC-606: Rerank Enabled — Code Path Regression Suite Green

| Field | Value |
|-------|-------|
| **ID** | TC-606 |
| **Priority** | Critical |
| **Type** | Integration / Regression |
| **Requirement** | FR-10, AC-C.6 |
| **Preconditions** | `rerankEnabled: true`; Wave 2 test suites |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run `search_symbols` test suite | All PASS |
| 2 | Run `get_curated_context` test suite | All PASS |
| 3 | Verify code path untouched by rerank | No rerank in code path |

**Test Data:** Existing regression suites

**Postconditions:** No regression with rerank enabled

---

### TC-607: Model Load — Transformers.js Pipeline Integration

| Field | Value |
|-------|-------|
| **ID** | TC-607 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | FR-02, FR-BR-10 |
| **Preconditions** | Model cached |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Call `RerankerService.warmup()` | `transformers.js` pipeline created |
| 2 | Verify `pipeline('text-classification', ...)` called | Correct task type |
| 3 | Verify `dtype: 'q8'`, `device: 'cpu'` | Config respected |
| 4 | Verify `env.cacheDir` set | Cache dir used |

**Test Data:** Model load

**Postconditions:** Transformers.js integration verified

---

### TC-608: Benchmark Harness + HybridSearchService Integration

| Field | Value |
|-------|-------|
| **ID** | TC-608 |
| **Priority** | Critical |
| **Type** | Integration / E2E-API |
| **Requirement** | FR-08, UC-RERANK-002 |
| **Preconditions** | Fixture loaded; service running |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Harness calls `HybridSearchService.search()` for baseline | `rerankEnabled: false` |
| 2 | Harness calls `HybridSearchService.search()` for reranked | `rerankEnabled: true` |
| 3 | Verify both use same corpus snapshot | Consistent results |
| 4 | Verify metrics computed correctly | recall@10, NDCG@10, MRR |

**Test Data:** Fixture questions

**Postconditions:** Harness-Service integration verified

---

### TC-609: Benchmark Harness + Fixture Loading

| Field | Value |
|-------|-------|
| **ID** | TC-609 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FR-08, UC-RERANK-002 |
| **Preconditions** | Fixture file exists |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Harness loads `reranker-vi-paraphrase-v1.json` | Parsed successfully |
| 2 | Verify ≥30 questions loaded | Count check |
| 3 | Verify schema valid per FSD §4.3 | All fields present |

**Test Data:** Fixture file

**Postconditions:** Fixture loading verified

---

### TC-610: Benchmark Harness + Evidence Output

| Field | Value |
|-------|-------|
| **ID** | TC-610 |
| **Priority** | Critical |
| **Type** | Integration |
| **Requirement** | FR-08, BRD §4.4 |
| **Preconditions** | Output directory writable |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Harness runs, writes report | File created |
| 2 | Verify path: `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/` | Correct location |
| 3 | Verify report schema (FSD §3.4) | Valid JSON |
| 4 | Verify gates section complete | 8 AC verdicts |

**Test Data:** Benchmark run

**Postconditions:** Evidence output verified

---

### TC-611: Audit Logger + RerankerService Integration

| Field | Value |
|-------|-------|
| **ID** | TC-611 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FR-06, FR-BR-06 |
| **Preconditions** | Logger configured |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute search with rerank | `rerank_audit` log emitted |
| 2 | Verify log fields match FSD §6.2 | All fields present |
| 3 | Verify no sensitive content | Hygiene PASS |

**Test Data:** Search with logging

**Postconditions:** Audit logging integrated

---

### TC-612: HybridFilterPipeline — Runs After Rerank, Before Paging

| Field | Value |
|-------|-------|
| **ID** | TC-612 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FR-01, pipeline order |
| **Preconditions** | Filters configured |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute search with filters | Rerank → Filter → Page |
| 2 | Verify reranked results filtered | Filter applied to reranked order |
| 3 | Verify paging on filtered results | Final 10 results |

**Test Data:** Filtered query

**Postconditions:** Pipeline order correct

---

### TC-613: Anti-Starvation Loop — Runs After Rerank

| Field | Value |
|-------|-------|
| **ID** | TC-613 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | FR-01, Wave 2 loop |
| **Preconditions** | Anti-starvation enabled |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute search triggering anti-starvation | Loop runs after rerank |
| 2 | Verify loop sees reranked order | Reranked candidates in loop |
| 3 | Verify final results respect both | Combined logic |

**Test Data:** Starvation scenario

**Postconditions:** Loop-rerank interaction verified

---

### TC-614: ContextPackager — Packages Reranked Results

| Field | Value |
|-------|-------|
| **ID** | TC-614 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | FR-11, packaging |
| **Preconditions** | Budget tokens specified |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Execute search with `budgetTokens` | `packaged` context returned |
| 2 | Verify packaged context uses reranked order | Top-10 reranked in context |
| 3 | Verify `rerankScore` in packaged items | Metadata preserved |

**Test Data:** Packaging query

**Postconditions:** Packager-rerank integration verified

---

### TC-615: End-to-End — CLI Tool `search_symbols` Unaffected

| Field | Value |
|-------|-------|
| **ID** | TC-615 |
| **Priority** | Critical |
| **Type** | Integration / Regression |
| **Requirement** | AC-C.6, BR-W3-01 |
| **Preconditions** | CLI tool available |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run `search_symbols` via CLI/MCP | Tool executes |
| 2 | Verify results identical to pre-rerank baseline | No rerank in code path |
| 3 | Verify no rerank metadata in response | Code path clean |

**Test Data:** Code search query

**Postconditions:** Code path isolation verified

---

## 8. Regression Testing

### TC-700: Wave 2 Hybrid Search — Full Regression Suite

| Field | Value |
|-------|-------|
| **ID** | TC-700 |
| **Priority** | Critical |
| **Type** | Regression |
| **Requirement** | AC-C.6, FR-10 |
| **Preconditions** | All Wave 2 tests |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run `npm run test:unit` (Wave 2 modules) | All PASS |
| 2 | Run `npm run test:integration` (Wave 2 modules) | All PASS |
| 3 | Verify no new failures introduced | Zero regressions |

**Test Data:** Existing test suites

**Postconditions:** Wave 2 regression PASS

---

### TC-701: `search_symbols` Tool — Full Regression

| Field | Value |
|-------|-------|
| **ID** | TC-701 |
| **Priority** | Critical |
| **Type** | Regression |
| **Requirement** | AC-C.6, BR-W3-01 |
| **Preconditions** | Tool test suite |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run `search_symbols` unit tests | All PASS |
| 2 | Run `search_symbols` integration tests | All PASS |
| 3 | Verify no rerank code in code path | Coverage check |

**Test Data:** Code search tests

**Postconditions:** Code path regression PASS

---

### TC-702: `get_curated_context` Tool — Full Regression

| Field | Value |
|-------|-------|
| **ID** | TC-702 |
| **Priority** | Critical |
| **Type** | Regression |
| **Requirement** | AC-C.6, BR-W3-01 |
| **Preconditions** | Tool test suite |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run `get_curated_context` unit tests | All PASS |
| 2 | Run integration tests | All PASS |
| 3 | Verify no rerank code in code path | Coverage check |

**Test Data:** Context tool tests

**Postconditions:** Context tool regression PASS

---

### TC-703: RRF Fusion — Unchanged Behavior

| Field | Value |
|-------|-------|
| **ID** | TC-703 |
| **Priority** | Critical |
| **Type** | Regression |
| **Requirement** | BR-W2-04, BR-W2-05, X3 |
| **Preconditions** | RRF test suite |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run `RrfFusionStage` tests | All PASS |
| 2 | Verify `RRF_K = 60` unchanged | Constant governed |
| 3 | Verify `CompositeScorer` unchanged | Heuristic preserved |

**Test Data:** Fusion tests

**Postconditions:** RRF unchanged

---

### TC-704: BM25 Leg — Unchanged

| Field | Value |
|-------|-------|
| **ID** | TC-704 |
| **Priority** | High |
| **Type** | Regression |
| **Requirement** | Wave 2 legs |
| **Preconditions** | BM25 tests |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run BM25 leg tests | All PASS |
| 2 | Verify no rerank dependency | Independent |

**Test Data:** BM25 tests

**Postconditions:** BM25 leg regression PASS

---

### TC-705: Vector Leg — Unchanged

| Field | Value |
|-------|-------|
| **ID** | TC-705 |
| **Priority** | High |
| **Type** | Regression |
| **Requirement** | Wave 2 legs |
| **Preconditions** | Vector leg tests |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run Vector leg tests | All PASS |
| 2 | Verify embedding model unchanged | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` |

**Test Data:** Vector tests

**Postconditions:** Vector leg regression PASS

---

### TC-706: Graph Leg — Unchanged

| Field | Value |
|-------|-------|
| **ID** | TC-706 |
| **Priority** | High |
| **Type** | Regression |
| **Requirement** | Wave 2 legs |
| **Preconditions** | Graph leg tests |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run Graph leg tests | All PASS |
| 2 | Verify no rerank dependency | Independent |

**Test Data:** Graph tests

**Postconditions:** Graph leg regression PASS

---

### TC-707: DegradeHandler — Unchanged

| Field | Value |
|-------|-------|
| **ID** | TC-707 |
| **Priority** | High |
| **Type** | Regression |
| **Requirement** | Wave 2 degrade |
| **Preconditions** | DegradeHandler tests |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run DegradeHandler tests | All PASS |
| 2 | Verify leg error handling unchanged | Pre-rerank |

**Test Data:** Degrade tests

**Postconditions:** DegradeHandler regression PASS

---

### TC-708: HybridFilterPipeline — Unchanged

| Field | Value |
|-------|-------|
| **ID** | TC-708 |
| **Priority** | High |
| **Type** | Regression |
| **Requirement** | Wave 2 filters |
| **Preconditions** | Filter pipeline tests |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run Filter pipeline tests | All PASS |
| 2 | Verify filters apply to reranked order (new) | Post-rerank filtering works |

**Test Data:** Filter tests

**Postconditions:** Filter pipeline regression PASS

---

### TC-709: Paging — Unchanged

| Field | Value |
|-------|-------|
| **ID** | TC-709 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | Wave 2 paging |
| **Preconditions** | Paging tests |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run paging tests | All PASS |
| 2 | Verify limit=10 default | Default preserved |

**Test Data:** Paging tests

**Postconditions:** Paging regression PASS

---

### TC-710: ContextPackager — Unchanged

| Field | Value |
|-------|-------|
| **ID** | TC-710 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | Wave 2 packaging |
| **Preconditions** | Packager tests |

**Test Steps:**

| Step | Action | Expected Result |
|----|--------|-----------------|
| 1 | Run ContextPackager tests | All PASS |
| 2 | Verify packaging works with reranked results | New integration PASS |

**Test Data:** Packager tests

**Postconditions:** Packager regression PASS

---

## 9. Requirements Traceability Matrix (RTM)

| Requirement | Source | Test Cases | Coverage |
|-------------|--------|------------|----------|
| **User Stories** |
| US-W3-01 | BRD §2.2 | TC-001, TC-002, TC-015, TC-016, TC-600 | ✅ |
| US-W3-02 | BRD §2.2 | TC-100, TC-101, TC-102, TC-103, TC-200, TC-201, TC-202, TC-302 | ✅ |
| US-W3-03 | BRD §2.2 | TC-015..TC-019, TC-500, TC-515, TC-608..TC-610 | ✅ |
| **Acceptance Criteria** |
| AC-C.1 | BRD §4.1, FSD §7 | TC-015, TC-016, TC-017, TC-307, TC-515, TC-608..TC-610 | ✅ |
| AC-C.2 | BRD §4.1, FSD §7 | TC-015, TC-308, TC-500, TC-515 | ✅ |
| AC-C.3 | BRD §4.1, FSD §7 | TC-016, TC-500, TC-515 | ✅ |
| AC-C.4 | BRD §4.1, FSD §7 | TC-018, TC-313, TC-500, TC-501, TC-515 | ✅ |
| AC-C.5 | BRD §4.1, FSD §7 | TC-100..TC-103, TC-200..TC-202, TC-302 | ✅ |
| AC-C.6 | BRD §4.1, FSD §7 | TC-605, TC-606, TC-615, TC-700..TC-702 | ✅ |
| AC-C.7 | BRD §4.1, FSD §7 | TC-010, TC-305, TC-306, TC-507, TC-508, TC-509, TC-510 | ✅ |
| AC-C.8 | BRD §4.1, FSD §7 | TC-019, TC-306, TC-510 | ✅ |
| **Functional Requirements** |
| FR-01 | FSD §2.3 | TC-001, TC-002, TC-600, TC-612, TC-613, TC-614 | ✅ |
| FR-02 | FSD §2.3 | TC-004, TC-005, TC-309, TC-607 | ✅ |
| FR-03 | FSD §2.3 | TC-002, TC-003, TC-303, TC-400..TC-406 | ✅ |
| FR-04 | FSD §2.3 | TC-100..TC-103, TC-200..TC-203, TC-302 | ✅ |
| FR-05 | FSD §2.3 | TC-006..TC-009, TC-105..TC-109, TC-304, TC-409..TC-410 | ✅ |
| FR-06 | FSD §2.3 | TC-010, TC-011, TC-012, TC-305, TC-507, TC-511, TC-611 | ✅ |
| FR-07 | FSD §2.3 | TC-018, TC-313, TC-500..TC-506 | ✅ |
| FR-08 | FSD §2.3 | TC-015..TC-018, TC-307, TC-515, TC-608..TC-610 | ✅ |
| FR-09 | FSD §2.3 | TC-019, TC-306, TC-510 | ✅ |
| FR-10 | FSD §2.3 | TC-605, TC-606, TC-615, TC-700..TC-710 | ✅ |
| FR-11 | FSD §2.3 | TC-011, TC-012, TC-305, TC-511, TC-614 | ✅ |
| FR-12 | FSD §2.3 | TC-013, TC-110, TC-310 | ✅ |
| FR-13 | FSD §2.3 | TC-003, TC-311, TC-411, TC-412 | ✅ |
| FR-14 | FSD §2.3 | TC-004, TC-005, TC-312 | ✅ |
| **Business Rules** |
| FR-BR-01 | FSD §5 | TC-300, TC-314, TC-615 | ✅ |
| FR-BR-02 | FSD §5 | TC-301, TC-315 | ✅ |
| FR-BR-03 | FSD §5 | TC-302, TC-100..TC-103 | ✅ |
| FR-BR-04 | FSD §5 | TC-303, TC-400..TC-406 | ✅ |
| FR-BR-05 | FSD §5 | TC-304, TC-006..TC-009, TC-508 | ✅ |
| FR-BR-06 | FSD §5 | TC-305, TC-010, TC-507 | ✅ |
| FR-BR-07 | FSD §5 | TC-306, TC-019, TC-510 | ✅ |
| FR-BR-08 | FSD §5 | TC-307, TC-219, TC-609 | ✅ |
| FR-BR-09 | FSD §5 | TC-308, TC-015 | ✅ |
| FR-BR-10 | FSD §5 | TC-309, TC-004, TC-005, TC-607 | ✅ |
| FR-BR-11 | FSD §5 | TC-310, TC-013, TC-110 | ✅ |
| FR-BR-12 | FSD §5 | TC-311, TC-003, TC-411, TC-412 | ✅ |
| FR-BR-13 | FSD §5 | TC-312, TC-004, TC-005 | ✅ |
| FR-BR-14 | FSD §5 | TC-313, TC-018, TC-500 | ✅ |
| **BRD Business Rules** |
| BR-W3-01 | BRD §3.4 | TC-300, TC-314, TC-615 | ✅ |
| BR-W3-02 | BRD §3.4 | TC-301, TC-315 | ✅ |
| BR-W3-03 | BRD §3.4 | TC-302, TC-100..TC-103 | ✅ |
| BR-W3-04 | BRD §3.4 | TC-303, TC-400..TC-406 | ✅ |
| BR-W3-05 | BRD §3.4 | TC-304, TC-508 | ✅ |
| BR-W3-06 | BRD §3.4 | TC-305, TC-010, TC-507 | ✅ |
| BR-W3-07 | BRD §3.4 | TC-306, TC-019, TC-510 | ✅ |
| BR-W3-08 | BRD §3.4 | TC-307, TC-609 | ✅ |
| BR-W3-09 | BRD §3.4 | TC-308 | ✅ |
| BR-W3-10 | BRD §3.4 | TC-309, TC-607 | ✅ |
| **Use Cases** |
| UC-RERANK-001 Main | FSD §2.1 | TC-001..TC-020 | ✅ |
| UC-RERANK-001 ALT-01 | FSD §2.1 | TC-100, TC-101 | ✅ |
| UC-RERANK-001 ALT-02 | FSD §2.1 | TC-102, TC-103, TC-020 | ✅ |
| UC-RERANK-001 ALT-03 | FSD §2.1 | TC-104, TC-400, TC-401 | ✅ |
| UC-RERANK-001 ALT-04 | FSD §2.1 | TC-105, TC-006, TC-007 | ✅ |
| UC-RERANK-002 Main | FSD §2.2 | TC-015..TC-018, TC-515, TC-608..TC-610 | ✅ |
| UC-RERANK-002 ALT-01 | FSD §2.2 | TC-220, TC-510 | ✅ |
| UC-RERANK-002 ALT-02 | FSD §2.2 | TC-219, TC-307 | ✅ |
| UC-RERANK-002 ALT-03 | FSD §2.2 | TC-307 | ✅ |
| **Error Codes** |
| RERANK_MODEL_UNAVAILABLE | FSD §2.1, TDD | TC-100, TC-101, TC-200 | ✅ |
| RERANK_TIMEOUT | FSD §2.1, TDD | TC-102, TC-103, TC-020, TC-407 | ✅ |
| RERANK_INFERENCE_ERROR | FSD §2.1, TDD | TC-101, TC-201, TC-202, TC-218 | ✅ |
| RERANK_DISABLED | FSD §2.1, TDD | TC-104, TC-110, TC-013, TC-216, TC-217 | ✅ |

### Coverage Summary

| Category | Total | Covered | Coverage % |
|----------|-------|---------|------------|
| User Stories | 3 | 3 | 100% |
| Acceptance Criteria | 8 | 8 | 100% |
| Functional Requirements | 14 | 14 | 100% |
| Business Rules (FSD) | 14 | 14 | 100% |
| Business Rules (BRD) | 10 | 10 | 100% |
| Use Cases (Main + ALTs) | 8 | 8 | 100% |
| Error Codes | 4 | 4 | 100% |
| **Overall** | **61** | **61** | **100%** |

---

## 10. Appendix

### Test Data Setup Scripts

```sql
-- SQLite test DB seed for KB corpus (run via npm run db:test:seed)
-- See: backend/tests/fixtures/kb-corpus-seed.sql

-- Minimal schema for test corpus
CREATE TABLE IF NOT EXISTS knowledge_entries (
  id INTEGER PRIMARY KEY,
  project_id TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT,
  summary TEXT,
  created_at INTEGER,
  updated_at INTEGER
);

CREATE TABLE IF NOT EXISTS knowledge_chunk_vector (
  id INTEGER PRIMARY KEY,
  entry_id INTEGER NOT NULL,
  chunk_index INTEGER NOT NULL,
  content TEXT NOT NULL,
  embedding BLOB,  -- serialized vector
  FOREIGN KEY (entry_id) REFERENCES knowledge_entries(id)
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_ke_project ON knowledge_entries(project_id);
CREATE INDEX IF NOT EXISTS idx_kcv_entry ON knowledge_chunk_vector(entry_id);
```

### Benchmark Fixture Sample (`benchmark/fixtures/reranker-vi-paraphrase-v1.json`)

```json
{
  "version": "1.0",
  "description": "Vietnamese paraphrase questions for KB reranker evaluation",
  "createdAt": "2026-12-22T00:00:00.000Z",
  "questions": [
    {
      "id": "q-001",
      "query": "Làm thế nào để tìm kiếm tài liệu trong knowledge base?",
      "paraphrases": [
        "Cách search document trong KB",
        "Tìm kiếm văn bản trong knowledge base như thế nào"
      ],
      "groundTruth": [
        { "entryId": "entry-kb-search-guide", "chunkIds": ["chunk-001", "chunk-003"], "relevance": 3 },
        { "entryId": "entry-search-api", "chunkIds": ["chunk-012"], "relevance": 2 }
      ],
      "metadata": { "category": "kb-usage", "difficulty": "easy", "expectedRecall": 0.8 }
    }
    // ... 29+ more questions
  ]
}
```

### Environment Configuration

```bash
# Required env vars for test execution
export KB_ONNX_CACHE_DIR=./.onnx-cache
export KB_RERANK_ENABLED=true
export KB_RERANK_MODEL_ID=Xenova/ms-marco-MiniLM-L6-v2
export KB_RERANK_QUANTIZATION=q8
export KB_RERANK_TOP_K=50
export KB_RERANK_OUTPUT_LIMIT=10
export KB_RERANK_TIMEOUT_MS=500
export KB_RERANK_CACHE_ENABLED=true
export KB_RERANK_CACHE_TTL_MS=300000
export KB_RERANK_BATCH_SIZE=16

# Test commands
npm run test:unit              # Unit tests (including reranker)
npm run test:integration       # Integration tests (including reranker)
npm run benchmark:reranker     # Offline benchmark harness
npm run benchmark:reranker -- --network-check  # Offline proof
```

### Evidence Output Paths

```
documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/
├── reranker-report-<timestamp>.json      # Main benchmark report
├── ndcg-report.json                      # NDCG@10 detail
├── recall-report.json                    # recall@10 detail
├── latency-report.json                   # p95 latency detail
├── fallback-test.json                    # Fallback verification
├── regression-test.log                   # Regression suite output
├── log-hygiene-scan.json                 # Log hygiene results
├── offline-proof.json                    # Network check results
└── benchmark-report.md                   # Human-readable summary
```

---

*End of STC — SA4E-469 v1.0 (2026-12-22) — QA Agent.*

## Addendum 2026-12-24 — test case đã thực thi (SA4E-459 Wave D, HEAD `d4ea1cef`)
| Test file | Mức | Kết quả 2026-12-24 |
|---|---|---|
| `rerank/__tests__/rerank-stage.test.ts` | UT/IT | Passed |
| `rerank-hybrid.it.test.ts` | UT/IT | Passed |
| `rerank-pg.test.ts (PG)` | UT/IT/PG parity | Passed |
| `server/routes/__tests__/admin.config-kbrag-b1.test.ts` | UT/IT | Passed |

