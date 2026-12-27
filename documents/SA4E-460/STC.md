# Software Test Cases (STC)

## SDLC-Agents-4-Enterprise — SA4E-460 + SA4E-463: Wave 1

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-460` + `SA4E-463` |
| Title | Wave 1 — Test Cases for Grounded Chunking, Per-Chunk Embedding & Anti-Hack Hardening |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-19 |
| Status | Draft |
| Related STP | `documents/SA4E-460/STP.md` |
| Related FSD | `documents/SA4E-460/FSD.md` v1.1 |
| Related TDD | `documents/SA4E-460/TDD.md` commit `c1970267` |

---

## Test Case Summary

| Level | ID Range | Count | Priority | Automation |
|-------|----------|-------|----------|------------|
| **PBT** | PBT-01 to PBT-05 | 5 | High | ✅ Automated (fast-check) |
| **UT** | UT-01 to UT-50 | 50 | High | ✅ Automated (vitest) |
| **IT** | IT-01 to IT-30 | 30 | High | ✅ Automated (vitest + Hono app.request()) |
| **E2E-API** | E2E-API-01 to E2E-API-20 | 20 | High | ✅ Automated (vitest + fetch) |
| **E2E-UI** | E2E-UI-01 to E2E-UI-08 | 8 | Medium | ✅ Automated (Playwright) |
| **SIT** | SIT-01 to SIT-12 | 12 | Medium | ❌ Manual (Browser) |
| **Total** | — | **135** | — | **113 automated (84%), 22 manual (16%)** |

---

## 1. Functional Test Cases — Happy Path (TC-001 to TC-010)

### TC-001: Grounded Chunk Creation — Happy Path

| Field | Value |
|-------|-------|
| **ID** | TC-001 |
| **Priority** | High |
| **Type** | Functional — Happy Path |
| **Requirement** | AC1.1, US-W1-01, BR-W1-01 |
| **Preconditions** | - UAT environment running on localhost:48721<br>- `sa4e_db_uat` accessible with test project<br>- Valid source document path inside allowlisted root<br>- B-19 masking wired and active<br>- B-22 actor resolver complete (agent:qa-agent, actor_source:explicit) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with valid file path, project_id=SA4E-460, scope=PROJECT, type=CONTEXT | HTTP 200; response `ok: true`; `chunks_created` ≥ 1 |
| 2 | Verify `knowledge_chunk` table has new row(s) with all 11 metadata fields | All 11 fields present: `source_file_path`, `page`, `heading_path`, `chunk_index`, `token_count`, `content_hash`, `ingested_at`, `type`, `tier`, `scope`, `project_id` |
| 3 | Verify `knowledge_chunk_vector` has one row per published chunk | Exactly 1 vector row per chunk; `dimensions = 384`; `model = 'onnx'`; `backend_kind = 'onnx'` |
| 4 | Verify audit row in `memory_audit` | `operation = INGEST_FILE`; `project_id = SA4E-460`; `actor = agent:qa-agent`; `actor_source = explicit`; `entry_id = <new entry id>` |

**Test Data:** Source document: `documents/SA4E-460/test-data/pre-seeded-data.csv` (row with long text > 4000 chars, containing PII-like patterns and credentials). Expected: multiple chunks produced, each with valid vector, all PII masked.

**Postconditions:** `knowledge_entries` row unchanged; `knowledge_chunk` has N rows (N ≥ 1 for document > 4000 chars); `knowledge_chunk_vector` has N rows (1 per published chunk); `memory_audit` has INGEST_FILE row with actor attribution; masked body text only in `knowledge_chunk.body`; no raw secrets in vector payload.

---

### TC-002: Idempotent Re-ingest — Happy Path

| Field | Value |
|-------|-------|
| **ID** | TC-002 |
| **Priority** | High |
| **Type** | Functional — Happy Path |
| **Requirement** | AC1.4, BR-W1-06, US-W1-02 |
| **Preconditions** | Same as TC-001, plus: previously ingested source document exists in `knowledge_chunk` and `knowledge_chunk_vector` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` again with same file path, same project_id | HTTP 200; response `ok: true`; `chunks_created` ≥ 1 |
| 2 | Verify no duplicate chunks: `SELECT count(*) FROM knowledge_chunk WHERE entry_id = <old_entry_id>` | Count equals new chunk count (old chunks replaced, not duplicated) |
| 3 | Verify FK-ordered cleanup: obsolete chunks/vectors deleted in child-first order | No orphan vectors; `knowledge_chunk_vector.chunk_id` references preserved; ledger row updated |
| 4 | Verify final chunk count matches new content | `SELECT count(*) FROM knowledge_chunk WHERE project_id = SA4E-460` equals expected count for new content |

**Test Data:** Same source document re-ingested. Expected: 0 duplicate chunks, FK-ordered cleanup, final count matches new content.

**Postconditions:** Old chunks/vectors replaced; no orphan rows; ledger version updated; actor attribution preserved in audit.

---

### TC-003: LLM-Independent Embedding — Happy Path

| Field | Value |
|-------|-------|
| **ID** | TC-003 |
| **Priority** | High |
| **Type** | Functional — Happy Path |
| **Requirement** | AC1.5, BR-W1-05, US-W1-02 |
| **Preconditions** | - Embedding service configured without LLM health gate<br>- LLM server intentionally marked unavailable (or gateway disabled)<br>- Valid source document with masked text |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with LLM server down/unavailable | HTTP 200; response `ok: true`; `llm_health = "unavailable"` in response |
| 2 | Verify vectors were written despite LLM down | `knowledge_chunk_vector` has rows; `dimensions = 384`; `model = 'onnx'` |
| 3 | Verify no error about LLM health | Response has no `LLM health` error; embedding proceeded independently |

**Test Data:** Source document with text that would normally require LLM. Expected: vectors written, llm_health = "unavailable" informational only.

**Postconditions:** Vectors present in `knowledge_chunk_vector`; `llm_health` field set to "unavailable"; no regression in chunk metadata.

---

### TC-004: Pre-Embed Masking (B-19) — Happy Path

| Field | Value |
|-------|-------|
| **ID** | TC-004 |
| **Priority** | High |
| **Type** | Functional — Happy Path |
| **Requirement** | AC1.7, BR-W1-07, B-19 |
| **Preconditions** | - PII/credentials present in source document<br>- PiiDetector and CredentialDetector wired<br>- ContentMasker active |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with source containing raw PII (email, phone, API key, JWT, password, credit card, SSN, connection string, private key) | HTTP 200; response `ok: true`; `masking_applied: true` |
| 2 | Verify no raw secrets in `knowledge_chunk_vector` payload | Scan vector payload, search_log, semantic cache, audit log — 0 raw secrets found |
| 3 | Verify masked body in `knowledge_chunk.body` | Raw secret replaced with mask token (e.g., `EMAIL_MASK`, `PHONE_MASK`); no plain-text secrets |
| 4 | Verify masking findings count in response | `masking_applied: true`; `masked_findings` ≥ 1 |

**Test Data:** Source document containing: `john.doe@example.com`, `+1-555-0123`, `api_key: sk-live-abc123`, `jwt: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9`, `credit_card: 4242424242424242`, `ssn: 123-45-6789`, `password: secret123`, `connection_string: postgresql://user:pass@localhost:5432/db`, `private_key: -----BEGIN PRIVATE KEY-----...`

**Postconditions:** All 10 mask formats replaced with tokens; raw secrets absent from all governed surfaces; `masking_applied: true` in response; audit records masking event.

---

### TC-005: Actor Attribution (B-22) — Happy Path

| Field | Value |
|-------|-------|
| **ID** | TC-005 |
| **Priority** | High |
| **Type** | Functional — Happy Path |
| **Requirement** | AC4.8, BR-W1-12, B-22 |
| **Preconditions** | - Explicit actor provided (agent:qa-agent)<br>- Project context: SA4E-460<br>- Governed ingest path active |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with `actor = agent:qa-agent`, `project_id = SA4E-460` | HTTP 200; response includes actor info |
| 2 | Verify `memory_audit` row has non-null actor | `actor = agent:qa-agent`; `actor_source = explicit`; `entry_id = <id>` |
| 3 | Verify `memory_audit` row has non-null project_id | `project_id = SA4E-460` (non-null) |
| 4 | Verify `search_log` row (if applicable) has project and actor | `project_id = SA4E-460`; `actor = agent:qa-agent` |

**Test Data:** Ingest with explicit actor. Expected: audit row and search_log row both have actor and project filled.

**Postconditions:** All governed events carry non-null actor and project; sentinel not used (explicit actor provided).

---

### TC-006: Chunk Metadata Completeness — Happy Path

| Field | Value |
|-------|-------|
| **ID** | TC-006 |
| **Priority** | High |
| **Type** | Functional — Happy Path |
| **Requirement** | AC1.1, BR-W1-02, US-W1-01 |
| **Preconditions** | - Valid source document<br>- Chunking service operational<br>- All 11 metadata fields derivable |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify each `knowledge_chunk` row has all 11 mandated fields | `source_file_path NOT NULL`; `page` (NULL for plain-text/Markdown); `heading_path NOT NULL`; `chunk_index NOT NULL`; `token_count NOT NULL`; `content_hash NOT NULL`; `ingested_at NOT NULL`; `type NOT NULL`; `tier NOT NULL`; `scope NOT NULL`; `project_id NOT NULL` |
| 2 | Verify `content_hash = sha256(masked chunk text)` | Hash matches expected value; changes if content changes |
| 3 | Verify `token_count ≤ 512` per schema constraint | No chunk exceeds token limit; schema CHECK constraint satisfied |

**Test Data:** Source document split into multiple chunks. Expected: every chunk row has all 11 fields, token_count within bounds.

**Postconditions:** Metadata completeness verified; no chunk with NULL mandatory fields; content hash consistent.

---

### TC-007: Model/Dimension Guard — Happy Path

| Field | Value |
|-------|-------|
| **ID** | TC-007 |
| **Priority** | High |
| **Type** | Functional — Happy Path |
| **Requirement** | AC1.3, BR-W1-04, US-W1-01 |
| **Preconditions** | - Active model space with 384-dim uniform corpus<br>- Embedding service using onnx model |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify vector dimensions = 384 for all published chunks | `SELECT dim FROM knowledge_chunk_vector` all return 384 |
| 2 | Verify model uniformity: `SELECT DISTINCT model FROM knowledge_chunk_vector` returns 1 row | Only one model id across all vectors |
| 3 | Verify guard rejects dimension mismatch | Model-space guard: mismatch ⇒ chunk quarantined, 0 vector rows written |

**Test Data:** Mixed chunks with correct and incorrect model/dimension. Expected: only correctly-dimensioned chunks get vectors; mismatched chunks quarantined.

**Postconditions:** Model space uniform; mismatched chunks have `quarantine_state = 'quarantined'` and 0 `knowledge_chunk_vector` rows.

---

### TC-008: Legacy 4000-Char Truncation Absent — Happy Path

| Field | Value |
|-------|-------|
| **ID** | TC-008 |
| **Priority** | High |
| **Type** | Functional — Happy Path |
| **Requirement** | AC1.2, BR-W1-03, US-W1-01 |
| **Preconditions** | - Source document > 4000 characters<br>- Chunking service using split-only (no slice)(maxChars=4000 per chunk, not per document) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with long source document (> 4000 chars) | HTTP 200; multiple chunks produced |
| 2 | Verify no chunk exceeds 4000 characters (per-chunk ceiling) | Each chunk `token_count` and character count ≤ 4000; no `slice(0, 4000)` on chunk text |
| 3 | Verify document is split into N chunks (N ≥ 2 for > 4000 chars) | Document broken by heading structure; each chunk independent |
| 4 | Verify content hash is based on masked chunk text, not document-level slice | Hash changes if any chunk's masked text changes, not just document-level truncation |

**Test Data:** Document with 6000+ characters, no heading structure (produces 1 chunk with ceiling), and document with headings (produces multiple chunks). Expected: per-chunk ceiling respected; no legacy truncation pattern.

**Postconditions:** All chunks ≤ 4000 chars (per-chunk); document split appropriately; no legacy truncation.

---

### TC-009: Dual-Engine Parity (SQLite + PostgreSQL) — Happy Path

| Field | Value |
|-------|-------|
| **ID** | TC-009 |
| **Priority** | High |
| **Type** | Functional — Happy Path |
| **Requirement** | AC1.9, BR-W1-16, US-W1-02 |
| **Preconditions** | - Both SQLite (in-memory) and PostgreSQL (sa4e_db_uat) running<br>- Same canonical corpus, same semantic assertions<br>- Migration 010 applied on PostgreSQL |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run same ingest operation on both SQLite and PostgreSQL | Both produce equivalent chunk/vector results |
| 2 | Compare chunk count, vector count, metadata fields | Counts match between engines; all 11 metadata fields present on both |
| 3 | Compare semantic assertions (embedding similarity) | Equivalent results on both engines with documented tie tolerance |
| 4 | Verify no model/dimension mismatch on either engine | Both engines uniform 384-dim, onnx model |

**Test Data:** Same source document ingested on both engines. Expected: equivalent results; differences only in vector representation (SQLite BLOB vs pgvector vector(384)).

**Postconditions:** Dual-engine parity documented; both engines have same chunk count, vector count, and metadata completeness.

---

### TC-010: Error Code Specification Compliance — Happy Path

| Field | Value |
|-------|-------|
| **ID** | TC-010 |
| **Priority** | High |
| **Type** | Functional — Happy Path |
| **Requirement** | AC1.10, FSD §3.1 Exception flows |
| **Preconditions** | - Test environment with controlled error conditions |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify all FSD-specified error codes have corresponding test cases | KB_INGEST_FILE_PATH_REQUIRED (400), KB_PATH_OUTSIDE_ALLOWED_ROOT (403), KB_INGEST_FILE_UNREADABLE (422), KB_INGEST_FILE_UNCONVERTIBLE (422), KB_INGEST_FILE_TOO_LARGE (413), KB_INGEST_CONVERSION_TIMEOUT (504), KB_MASKING_FAILED (500), KB_CHUNK_MODEL_MISMATCH (409), KB_CHUNK_SCHEMA_MISMATCH (409), KB_AUDIT_WRITE_FAILED (500) |
| 2 | Test each error code triggers correct HTTP status and response format | Response envelope matches FSD: `{ data: null, error: { code, message } }` |

**Test Data:** Various invalid inputs to trigger each error code. Expected: correct status code + error format for each.

**Postconditions:** All error codes mapped to test cases; format compliance verified.

---

## 2. Functional Test Cases — Alternative Flows (TC-100 to TC-120)

### TC-101: Single Chunk for Short Document (A1)

| Field | Value |
|-------|-------|
| **ID** | TC-101 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | AC1.1 A1, BR-W1-01, US-W1-01 |
| **Preconditions** | - Source document < chunk threshold, no complex heading structure |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with short document (< 4000 chars, simple structure) | Exactly 1 chunk produced |
| 2 | Verify `knowledge_chunk` has 1 row for the entry | `SELECT count(*) FROM knowledge_chunk WHERE entry_id = <id>` returns 1 |
| 3 | Verify the single chunk has valid vector | `knowledge_chunk_vector` has 1 row; dimensions 384; model onnx |
| 4 | Verify all 11 metadata fields present | Complete per TC-006 |

**Test Data:** Short document (≈ 500 chars, Markdown). Expected: 1 chunk, 1 vector, complete metadata.

**Postconditions:** Single chunk set; no over-splitting; document treated as one grounded chunk.

---

### TC-102: Document Split by Heading Structure (A2)

| Field | Value |
|-------|-------|
| **ID** | TC-102 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | AC1.1 A2, BR-W1-01, US-W1-01 |
| **Preconditions** | - Source document > 4000 chars with heading hierarchy |

**Test Steps:**

| Step | Action | Expected Result |
|------ | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with document having heading structure | Document split into N chunks by heading path |
| 2 | Verify each chunk has unique `heading_path` | `heading_path` differs across chunks; root heading = '' for top-level |
| 3 | Verify `chunk_index` is contiguous and gap-free within each entry | `SELECT chunk_index FROM knowledge_chunk WHERE entry_id = <id> ORDER BY chunk_index` no gaps, 0-based |
| 3 | Verify token_count per chunk ≤ 512 | Schema CHECK constraint satisfied |

**Test Data:** Document with 3+ headings, total > 4000 chars. Expected: N chunks (N ≥ 2), each with unique heading_path, contiguous chunk_index.

**Postconditions:** Heading-based splitting; contiguous chunk_index per entry; token_count within limits per chunk.

---

### TC-103: LLM Unreachable — Alternative Flow A3

| Field | Value |
|-------|-------|
| **ID** | TC-103 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | AC1.5 A3, BR-W1-05, US-W1-02 |
| **Preconditions** | - LLM server intentionally unavailable<br>- Embedding service runs without LLM health check |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Simulate LLM down condition (disable health gate or mock unavailable) | `mem_ingest_file` proceeds without error |
| 2 | Verify vectors still written for all eligible chunks | `knowledge_chunk_vector` has rows for all published chunks |
| 3 | Verify `llm_health = "unavailable"` in response | Informational field set; no blocking error |

**Test Data:** LLM gateway disabled or returning error. Expected: embedding proceeds, vectors written, llm_health informational only.

**Postconditions:** LLM independence verified; AC1.5 passes.

---

### TC-104: Same File Re-ingest Under Different Project (A7)

| Field | Value |
|-------|-------|
| **ID** | TC-104 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | AC1.1 A7, BR-W1-01, BR-W1-11 |
| **Preconditions** | - Same source document ingested under project A<br>- Same document ingested again under project B |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest document under project_id = SA4E-460 (first time) | Chunks created with project_id = SA4E-460 |
| 2 | Ingest same document under project_id = SA4E-461 (different project) | Project B's chunks survive; project A's cleanup scoped to project A |
| 3 | Verify project-scoped cleanup clause | `SELECT count(*) FROM knowledge_chunk WHERE project_id = SA4E-460` unchanged or reduced appropriately; project B chunks appear |
| 4 | Verify FK-ordered deletion is project-scoped | No cross-project chunk leakage |

**Test Data:** Same source, two different project IDs. Expected: per-project chunk sets; project A's old chunks cleaned; project B's chunks retained.

**Postconditions:** Per-project isolation; no cross-project leakage; FK cleanup child-first within each project.

---

### TC-105: Model/Dimension Mismatch — Alternative Flow A5

| Field | Value |
|-------|-------|
| **ID** | TC-105 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | AC1.3 A5, BR-W1-04, AC4.7 |
| **Preconditions** | - Vector writer receives chunk with non-onnx model or wrong dimensions |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Provoke model mismatch (e.g., force backend_kind = 'hash' or dimensions ≠ 384) | Chunk quarantined; 0 `knowledge_chunk_vector` rows written for it |
| 2 | Verify chunk has `quarantine_state = 'quarantined'` | Quarantine record created; not searchable |
| 3 | Verify audit row records the mismatch | `memory_audit` has entry with reason code or verdict |
| 4 | Verify other chunks with correct model still get vectors | Unaffected chunks proceed normally |

**Test Data:** Chunk with model = 'hash' or dimensions = 768 instead of 384. Expected: quarantined, 0 vectors; other chunks normal.

**Postconditions:** Model mismatch → quarantine; model uniformity preserved; audit logged.

---

### TC-106: Quarantine Path — Content Unverified (BR-W1-09)

| Field | Value |
|-------|-------|
| **ID** | TC-106 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | AC4.4, BR-W1-09, BR-W1-10 |
| **Preconditions** | - Content flagged as unverified during trust tier classification |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest content classified as `unverified` or `suspicious` | Entry quarantined; not searchable; not embedded; no `knowledge_chunk_vector` rows |
| 2 | Verify `knowledge_quarantine` row created | `state = 'quarantined'` or `'blocked'`; `reason_code` set; `trust_tier` set |
| 3 | Verify quarantined entry not in search results | BM25/vector/graph search returns 0 results for quarantined entry |
| 4 | Verify audit row records the quarantine decision | `memory_audit` has `operation = QUARANTINE`; `project_id` non-null; `actor` non-null |

**Test Data:** Source document with content that triggers unverified trust tier (e.g., sensitive but not clearly PII/credential, or from lower-trust source). Expected: quarantined, not searchable, no vector, audit recorded.

**Postconditions:** Quarantine path verified; entry retained but not indexed; audit trail complete; search returns 0 results for quarantined content.

---

### TC-107: Blocked Path — Suspicious Content (BR-W1-10/AC4.5)

| Field | Value |
|-------|-------|
| **ID** | TC-107 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | AC4.5, BR-W1-10, BR-W1-11 |
| **Preconditions** | - Content flagged as suspicious/blocked during trust tier classification |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest content classified as `suspicious` (but not clearly PII/credential) | Entry blocked; retained as evidence; not searchable; not embedded |
| 2 | Verify `knowledge_quarantine` row with `state = 'blocked'` | Blocked record created; `reason_code` indicates suspicious content; `resolution = NULL` (pending review) |
| 3 | Verify blocked entry not in search results | BM25/vector/graph search returns 0 results for blocked entry |
| 4 | Verify audit row with `operation = BLOCK` | `memory_audit` records the block decision; `actor` non-null; `reason_code` set |

**Test Data:** Source document with content that triggers suspicious trust tier (e.g., contains instruction-like patterns that don't clearly violate PII/credential rules, or from untrusted source). Expected: blocked, retained as evidence, not searchable, audit recorded.

**Postconditions:** Block path verified; entry retained with audit; not searchable; review path open for promoter/dismissal.

---

### TC-108: Resource Control — Query-Length Cap (BR-W1-14)

| Field | Value |
|-------|-------|
| **ID** | TC-108 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | AC4.9, BR-W1-14, US-W1-04 |
| **Preconditions** | - Query exceeding query-length cap configured |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Send search query exceeding `KB_QUERY_TOO_LONG` cap | HTTP 400 or appropriate error; response `error.code = KB_QUERY_TOO_LONG` |
| 2 | Verify query is rejected before any retrieval runs | No BM25 or vector search executed; error returned immediately |
| 3 | Verify response format matches FSD error code | `{ data: null, error: { code: "KB_QUERY_TOO_LONG", message: "Query exceeds length cap" } }` |
| 4 | Send query within cap | Normal search execution; results returned |

**Test Data:** Query string longer than configured cap (e.g., 10,000 characters when cap is 2,000). Expected: rejection with KB_QUERY_TOO_LONG; normal queries within cap proceed.

**Postconditions:** Query-length cap enforced; no retrieval on over-cap queries; SLA for resource controls.

---

### TC-109: Rate Limit Exceeded (BR-W1-14)

| Field | Value |
|-------|-------|
| **ID** | TC-109 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | AC4.9, BR-W1-14 |
| **Preconditions** | - Rate limit exceeded for API calls |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Make rate-limited API calls beyond the threshold | HTTP 429 or appropriate error; response `error.code = KB_RATE_LIMITED` |
| 2 | Verify `Retry-After` header or body published | Client can retry after the specified time |
| 3 | Verify subsequent calls within limit work normally | Subsequent calls within rate limit succeed |
| 4 | Verify audit row records the rate limit event | `memory_audit` has `operation = RATE_LIMITED`; `actor` non-null |

**Test Data:** Rapid successive API calls beyond rate limit. Expected: 429 response with retry-after; normal operation resumes after cooldown.

**Postconditions:** Rate limit enforced; retry mechanism functional; audit trail complete.

---

### TC-110: Context Budget Exceeded (BR-W1-14)

| Field | Value |
|-------|-------|
| **ID** | TC-110 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | AC4.9, BR-W1-14 |
| **Preconditions** | - Context builder would exceed budget |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger context builder with content exceeding budget | Context truncated to budget; never exceeds budget |
| 2 | Verify truncated context still within limit | `context_budget` check passes; no overflow |
| 3 | Verify search/log uses truncated context | `search_log.query` has masked truncated context; count of tokens within budget |
| 3 | Verify no token budget violation error | No `KB_CONTEXT_BUDGET_EXCEEDED` error; tri-state: pass/fail/not_measured |

**Test Data:** Query requiring more context budget than allocated. Expected: truncation to budget; search proceeds with truncated context; no error (tri-state).

**Postconditions:** Context budget enforced; search proceeds with truncated context; no budget violation.

---

### TC-111: Trust Tier Classification (BR-W1-10)

| Field | Value |
|-------|-------|
| **ID** | TC-111 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | AC4.10, BR-W1-10, BR-W1-02 |
| **Preconditions** | - Source document with varying trust characteristics |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Classify entry trust tier via `TrustTierClassifier` | Returns `trusted` / `unverified` / `suspicious` (not `PUBLIC`/`INTERNAL`/`RESTRICTED` — DISC-1 resolution) |
| 2 | Verify trust tier drives quarantine/block/accept decision | `trusted` → accepted and indexed; `unverified` → quarantined; `suspicious` → blocked |
| 3 | Verify MaskingMiddleware.classifyEntry NOT reused for trust tiers | Per DISC-1: `MaskingMiddleware.classifyEntry` is private sensitivity classifier, not trust tier |
| 3 | Verify `TrustTierClassifier` is pure; consumes already masked source/provenance | New classifier in Wave 1; tested end-to-end |

**Test Data:** Three source documents: trusted (public docs), unverified (operational records), suspicious (potentially malicious). Expected: correct tier classification per document type.

**Postconditions:** Trust tier classification correct; drives correct pipeline path (accept/quarantine/block); DISC-1 compliance maintained.

---

### TC-112: Deploy Gate C2 — Plan Mode (BR-W1-15)

| Field | Value |
|-------|-------|
| **ID** | TC-112 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | AC1.4, BR-W1-15, C2 |
| **Preconditions** - CLI `kb:chunk:migrate:plan` executed |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `npm run kb:chunk:migrate:plan` on sa4e_db_uat | Exit 0; PLAN mode; drift report generated; **zero writes** |
| 2 | Verify drift report identifies schema differences | Live schema vs ledger comparison; mismatches listed |
| 3 | Verify no database mutation from PLAN mode | `knowledge_chunk`, `knowledge_chunk_vector`, `knowledge_quarantine` tables unchanged |
| 3 | Verify ledger row intact | `kb_schema_ledger` version row present; not modified by PLAN |

**Test Data:** CLI plan command on UAT database with current schema. Expected: exit 0, drift report, zero writes.

**Postconditions:** C2 gate verified in PLAN mode; no accidental schema mutation; ledger intact.

---

### TC-113: Deploy Gate C2 — Apply Mode (BR-W1-15)

| Field | Value |
|-------|-------|
| **ID** | TC-113 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | C2, BR-W1-15 |
| **Preconditions** | - CLI pre-flight guards passed (KB_CHUNK_ALLOW_WRITE=1, KB_CHUNK_BACKUP_VERIFIED=1)<br>- Backup verified<br>- Measured target = sa4e_db_uat |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `npm run kb:chunk:migrate:apply` with guards | Exit 0; migration 010 DDL + backfill + HNSW index; ledger row written in one transaction |
| 2 | Verify `knowledge_chunk` table created with all columns | 20 columns present; CHECK constraints satisfied; FK to `knowledge_entries` |
| 3 | Verify `knowledge_chunk_vector` table created | 8 columns present; `dimensions = 384`; `backend_kind = 'onnx'`; CHECK constraints |
| 4 | Verify `kb_schema_ledger` has new version row | Version incremented; `applied_by` non-null; `backup_ref` non-null; `statement_count` ≥ 0 |
| 5 | Verify health check returns PASS | `/health` HTTP 200; `status = healthy`; `verdict = PASS`; `reconciled = true` |

**Test Data:** CLI apply command on fresh sa4e_db_uat with all guards set; backup already taken. Expected: exit 0, all tables created, ledger updated, health PASS.

**Postconditions:** C2 apply completed; schema ledger reconciled; health endpoint healthy; migration 010 applied forward-only.

---

### TC-114: B-19 Masking Wire-Cut — Exception Flow

| Field | Value |
|-------|-------|
| **ID** | TC-114 |
| **Priority** | Critical |
| **Type** | Functional — Exception Flow |
| **Requirement** | B-19, AC1.7, AC4.3 |
| **Preconditions** | - Masking stack NOT wired (simulated deviation) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with masking disabled/broken | HTTP 500; `error.code = KB_MASKING_FAILED`; response `"The governed masking step failed; no content was persisted."` |
| 2 | Verify fail-closed: no content persisted | `knowledge_chunk` has 0 rows for this ingest; `knowledge_chunk_vector` has 0 rows; `memory_audit` may have partial entry |
| 3 | Verify raw secrets NOT in vector payload (even though nothing persisted) | Fail-closed ensures raw body discarded; no partial persistence |

**Test Data:** Source document with PII; masking intentionally broken (e.g., detector disabled). Expected: KB_MASKING_FAILED 500; nothing persisted.

**Postconditions:** Fail-closed verified; raw secrets absent (because nothing persisted); masking gate is blocker; F-9 deviation accepted with technical reason.

---

### TC-115: B-22 Actor Missing — Exception Flow

| Field | Value |
|-------|-------|
| **ID** | TC-115 |
| **Priority** | Critical |
| **Type** | Functional — Exception Flow |
| **Requirement** | B-22, AC4.8 |
| **Preconditions** | - No explicit actor; session principal exists or no session |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` without explicit actor (or with sentinel) | If session principal: `actor = system`; `actor_source = sentinel`; audit row still written |
| 2 | Verify audit row written with sentinel actor | `memory_audit.actor = 'system'`; `memory_audit.actor_source = 'sentinel'`; `project_id` non-null |
| 3 | Verify row is never dropped | Audit row persists even with unattributable operation |
| 4 | Verify search_log (if applicable) has sentinel actor | `search_log.actor = 'system'`; `search_log.actor_source = 'sentinel'` |

**Test Data:** Ingest without explicit actor; rely on session or sentinel. Expected: audit row with system sentinel; row persists; AC4.8 passes with sentinel attribution.

**Postconditions:** Actor attribution with sentinel when explicit actor unavailable; row never dropped; fail-closed audit persistence.

---

## 3. Functional Test Cases — Exception/Error Flows (TC-200 to TC-215)

### TC-201: File Path Missing — Error E1

| Field | Value |
|-------|-------|
| **ID** | TC-201 |
| **Priority** | Critical |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD §3.1 Exception flows E1; AC1.1 |
| **Preconditions** | - `mem_ingest_file` called without `file_path` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with empty/missing `file_path` | HTTP 400; `error.code = KB_INGEST_FILE_PATH_REQUIRED` |
| 2 | Verify response format | `{ data: null, error: { code: "KB_INGEST_FILE_PATH_REQUIRED", message: "File path is required" } }` |
| 3 | Verify no database mutation | `knowledge_chunk`, `knowledge_chunk_vector` unchanged; no rows inserted |

**Test Data:** `mem_ingest_file` call with no `file_path` field. Expected: 400 error; no persistence.

**Postconditions:** Path-required error validated; no partial data written; fail-closed on missing input.

---

### TC-202: Path Outside Allowed Roots — Error E2

| Field | Value |
|-------|-------|
| **ID** | TC-202 |
| **Priority** | Critical |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD §3.1 Exception flows E2; BR-W1-02 |
| **Preconditions** | - `file_path` resolves outside allowlisted roots |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with path escaping allowlisted root (e.g., `../../../etc/passwd`) | HTTP 403; `error.code = KB_PATH_OUTSIDE_ALLOWED_ROOT` |
| 2 | Verify resolved real path escapes root | Real path detected outside allowlist; rejected |
| 3 | Verify response format | `{ data: null, error: { code: "KB_PATH_OUTSIDE_ALLOWED_ROOT", message: "Path outside allowed roots" } }` |
| 4 | Verify no database mutation | `knowledge_chunk`, `knowledge_chunk_vector` unchanged |

**Test Data:** Path like `/tmp/evil` or relative path escaping root. Expected: 403 error; path containment check triggered; no persistence.

**Postconditions:** Path containment enforced; no cross-root access; fail-closed on path safety.

---

### TC-203: File Unreadable — Error E3

| Field | Value |
|-------|-------|
| **ID** | TC-203 |
| **Priority** | Critical |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD §3.1 Exception flows E3 |
| **Preconditions** | - Source file exists but not readable (permissions) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with unreadable file (simulate with permissions) | HTTP 422; `error.code = KB_INGEST_FILE_UNREADABLE` |
| 2 | Verify response format | `{ data: null, error: { code: "KB_INGEST_FILE_UNREADABLE", message: "Source file unreadable" } }` |
| 3 | Verify no database mutation | No rows inserted; no chunk/vector created |

**Test Data:** File with `chmod 000` or inaccessible permissions. Expected: 422 error; readability check triggered; no persistence.

**Postconditions:** File readability enforced; no covert reads; fail-closed on unreadable input.

---

### TC-204: File Too Large — Error E4

| Field | Value |
|-------|-------|
| **ID** | TC-204 |
| **Priority** | Major |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD §3.1 Exception flows E4; BR-W1-14 |
| **Preconditions** | - Source file exceeds configured size limit |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with file exceeding size limit | HTTP 413; `error.code = KB_INGEST_FILE_TOO_LARGE` |
| 2 | Verify response format | `{ data: null, error: { code: "KB_INGEST_FILE_TOO_LARGE", message: "Source file exceeds size limit" } }` |
| 3 | Verify no database mutation | No rows inserted; safety check before read/conversion |

**Test Data:** File > configured size limit (e.g., 100MB when limit is 10MB). Expected: 413 error; size check triggered; no persistence.

**Postconditions:** Size limit enforced; no large file processing without approval; resource safety.

---

### TC-205: Conversion Timeout — Error E5

| Field | Value |
|-------|-------|
| **ID** | TC-205 |
| **Priority** | Major |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD §3.1 Exception flows E5; BR-W1-14 |
| **Preconditions** | - File conversion exceeds 30,000 ms timeout |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with conversion-slow file | HTTP 504; `error.code = KB_INGEST_CONVERSION_TIMEOUT` |
| 2 | Verify response format | `{ data: null, error: { code: "KB_INGEST_CONVERSION_TIMEOUT", message: "Conversion exceeded 30000 ms" } }` |
| 3 | Verify no partial database mutation | Transaction rolled back; no chunks/vectors written; no partial state |

**Test Data:** Source file that takes > 30s to convert (e.g., complex format, large size). Expected: 504 error; timeout enforced; no persistence.

**Postconditions:** Timeout enforced; transaction safety; no partial state written.

---

### TC-206: Masking Failure — Error E6

| Field | Value |
|-------|-------|
| **ID** | TC-206 |
| **Priority** | Critical |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD §3.1 Exception flows E6; B-19 |
| **Preconditions** | - Masking step throws during ingest |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with masking failure (PII detection/masking broken) | HTTP 500; `error.code = KB_MASKING_FAILED` |
| 2 | Verify fail-closed: raw text not persisted | No `knowledge_chunk` rows; no `knowledge_chunk_vector` rows; raw body discarded |
| 3 | Verify error message matches FSD | `"The governed masking step failed; no content was persisted."` |
| 3 | Verify audit row records the masking failure | `memory_audit` has `operation = INGEST_FILE` with failure indication |

**Test Data:** Source with PII; masking intentionally broken (detector disabled, ContentMasker error). Expected: 500 KB_MASKING_FAILED; nothing persisted; audit recorded.

**Postconditions:** Masking failure → fail-closed; raw secrets never persisted; B-19 gate blocked; F-9 deviation accepted.

---

### TC-207: Vector Write Failure — Error E7

| Field | Value |
|-------|-------|
| **ID** | TC-207 |
| **Priority** | Major |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD §3.1 Exception flows E7 |
| **Preconditions** | - Chunk guard passed but vector UPSERT fails |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Provoke vector write failure (e.g., DB constraint violation after guard) | Transaction rolled back; no partial state |
| 2 | Verify no partial chunk set remains | `knowledge_chunk` rows rolled back; `knowledge_chunk_vector` 0 rows for failed chunk |
| 3 | Verify error code and message | Match FSD specification for vector write failure |

**Test Data:** Simulated DB constraint violation after model-space guard passed. Expected: transaction rollback; no partial chunks/vectors; error handled.

**Postconditions:** Transaction atomicity; no orphan data; vector writer UPSERT reliability.

---

### TC-208: Schema Mismatch — Error KB_CHUNK_SCHEMA_MISMATCH

| Field | Value |
|-------|-------|
| **ID** | TC-208 |
| **Priority** | Critical |
| **Type** | Functional — Exception Flow |
| **Requirement** | C2, BR-W1-15, AC1.4 |
| **Preconditions** | - Live schema differs from kb_schema_ledger |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Provoke schema mismatch (e.g., add column to `knowledge_chunk` without ledger update) | Health check returns FAIL; HTTP 503; `error.code = KB_CHUNK_SCHEMA_MISMATCH` |
| 2 | Verify write paths refuse with schema mismatch | `mem_ingest_file` refuses; no chunks/vectors written |
| 2 | Verify health endpoint reports mismatch | `/api/v1/kb/chunk/health` returns `status = unhealthy`; `verdict = FAIL` |
| 3 | Verify operator must run controlled apply | C2 gate: reconcile ledger then apply; no boot auto-apply |

**Test Data:** Schema drift (column added/dropped without ledger update). Expected: 503 health; writes refused; operator must run controlled apply CLI.

**Postconditions:** C2 gate verified; schema mismatch detected; writes fail-closed; operator action required.

---

### TC-208: Actor Attribution Missing from Audit — Error F2

| Field | Value |
|-------|-------|
| **ID** | TC-209 |
| **Priority** | Critical |
| **Type** | Functional — Exception Flow |
| **Requirement** | B-22, AC4.8; FSD §3.2 Exception flows F2 |
| **Preconditions** | - Audit write fails during governed operation |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Provoke audit write failure (e.g., DB constraint on project_id/actor) | Operation aborted for INGEST, CONTEXT_BUILD, ANSWER, CITATION; for SEARCH search aborted |
| 2 | Verify operation aborted, not partially completed | No state change; no chunks/vectors written if INGEST; search returns 0 results |
| 3 | Verify error code `KB_AUDIT_WRITE_FAILED` | HTTP 500; response indicates audit failure |
| 3 | Verify no unattributable side effect | Row without actor/project never created; operation fully aborted |

**Test Data:** Simulated DB constraint violation on audit row insert. Expected: operation aborted; no partial state; audit error.

**Postconditions:** Audit integrity enforced; operations aborted on failure; no unattributable state.

---

## 4. Business Rule Validation (TC-300 to TC-316)

### TC-301: BR-W1-01 — One Source, Many Chunks

| Field | Value |
|-------|-------|
| **ID** | TC-301 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-W1-01, AC1.1 |
| **Preconditions** | - Valid source document |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest source document and verify document-to-chunk traceability | `SELECT count(*) FROM knowledge_chunk WHERE entry_id = <id>` returns ≥ 1 |
| 2 | Verify chunk count is consistent across re-runs | Idempotent: same source produces same chunk count |
| 3 | Verify all chunks for the entry are retrievable | `SELECT chunk_index FROM knowledge_chunk WHERE entry_id = <id> ORDER BY chunk_index` returns all indices |

**Test Data:** Source document ingested once, then re-ingested. Expected: consistent chunk count; traceability from entry to each chunk.

**Postconditions:** Document-to-chunk relationship traceable; chunk count consistent; no broken references.

---

### TC-302: BR-W1-02 — 11 Mandated Metadata Fields per Chunk

| Field | Value |
|-------|-------|
| **ID** | TC-302 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-W1-02, AC1.1 |
| **Preconditions** | - Chunk rows exist in `knowledge_chunk` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Query `knowledge_chunk` for a chunk row | All 11 fields NOT NULL (where applicable): `source_file_path`, `heading_path`, `chunk_index`, `token_count`, `content_hash`, `ingested_at`, `type`, `tier`, `scope`, `project_id`; `page` NULL for Markdown |
| 2 | Verify field nullability per schema | `page` may be NULL for plain-text/Markdown sources; all other fields NOT NULL |
| 3 | Verify `content_hash = sha256(masked chunk text)` | Hash computed from masked text; consistent across reads |

**Test Data:** Any chunk from previous test cases. Expected: all mandated fields present; nullability correct; hash consistent.

**Postconditions:** 11 metadata fields validated per chunk; hash consistency; nullability respected.

---

### TC-303: BR-W1-03 — Exactly One 384-Dim Vector per Published Chunk

| Field | Value |
|-------|-------|
| **ID** | TC-303 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-W1-03, AC1.2 |
| **Preconditions** | - Published chunks exist (not quarantined/blocked/model-mismatched) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | For each published chunk (quarantine_state = 'none'), verify 1 vector row | `SELECT count(*) FROM knowledge_chunk_vector WHERE chunk_id = <id>` returns exactly 1 |
| 2 | For quarantined/blocked/model-mismatched chunks, verify 0 vector rows | `SELECT count(*) FROM knowledge_chunk_vector WHERE chunk_id = <id>` returns 0 |
| 3 | Verify vector dimensions = 384 and model = onnx | `dimensions = 384`; `backend_kind = 'onnx'`; `model = 'onnx'` |

**Test Data:** Mixed chunk states: published, quarantined, blocked, model-mismatched. Expected: 1 vector per published; 0 vectors for non-published.

**Postconditions:** Vector cardinality BR-W1-03 validated; 0..1 invariant per chunk; model/dimension uniformity.

---

### TC-304: BR-W1-04 — Same Model for Index and Query; Mismatch Skipped

| Field | Value |
|-------|-------|
| **ID** | TC-304 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-W1-04, AC1.3, AC4.7 |
| **Preconditions** | - Index/query model space guard active |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify `SELECT DISTINCT model FROM knowledge_chunk_vector` returns 1 row | Model space uniform across all published vectors |
| 2 | Provoke model mismatch (force different model) | Chunk quarantined; 0 vector rows; logged; never scored |
| 3 | Verify index/query comparison uses model guard | Distance comparison guarded by model identity check; mismatch ⇒ skip + log |

**Test Data:** Mixed model vectors (some onnx, some other). Expected: uniformity enforced; mismatches quarantined; guard prevents scoring.

**Postconditions:** Model uniformity; mismatch → quarantine; guard prevents incorrect scoring.

---

### TC-305: BR-W1-05 — Embedding Independent of LLM Health

| Field | Value |
|-------|-------|
| **ID** | TC-305 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-W1-05, AC1.5 |
| **Preconditions** | - LLM server disabled/unavailable |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run ingest with LLM down; verify vectors still written | `knowledge_chunk_vector` has rows for all eligible chunks |
| 2 | Verify `llm_health = "unavailable"` in response | Informational; no blocking error |
| 3 | Verify no LLM health gate suppression | Embedding proceeds regardless of LLM status |

**Test Data:** LLM gateway disabled. Expected: vectors written; AC1.5 passes.

**Postconditions:** LLM independence verified; embedding continues during LLM outage.

---

### TC-306: BR-W1-06 — Idempotent Re-ingest with FK-Ordered Cleanup

| Field | Value |
|-------|-------|
| **ID** | TC-306 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-W1-06, AC1.4 |
| **Preconditions** | - Previously ingested source exists |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Re-ingest same source/project; verify no duplicate chunks | `SELECT count(*) FROM knowledge_chunk` equals new chunk count; old chunks replaced |
| 2 | Verify FK-ordered child-first cleanup | `knowledge_chunk_vector` rows deleted before `knowledge_chunk` rows; no orphan rows |
| 3 | Verify ledger version updated | `kb_schema_ledger` version incremented or updated; `applied_by` non-null |

**Test Data:** Same source re-ingested. Expected: 0 duplicates; FK-ordered cleanup; ledger updated.

**Postconditions:** Idempotent re-ingest; child-first FK cleanup; ledger versioned.

---

### TC-307: BR-W1-07 — PII/Credential Masked Before Embedding

| Field | Value |
|-------|-------|
| **ID** | TC-307 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-W1-07, AC1.7, AC4.3, B-19 |
| **Preconditions** | - Source contains raw PII/credentials |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest source with PII; scan all governed surfaces | 0 raw secrets in `knowledge_chunk_vector`, `knowledge_vectors`, `search_log`, semantic cache, audit log |
| 2 | Verify masking applied before embed/enrich payload | Masking gate runs `detect → mask → embed → persist` order; only masked text leaves gate |
| 3 | Verify mask formats match the 10 defined patterns | Email, phone, IP, credit_card, SSN, api_key, jwt, password, connection_string, private_key all masked if present |

**Test Data:** Source with all 10 mask format patterns. Expected: all patterns masked; 0 raw secrets in any surface; masking before embed.

**Postconditions:** B-19 gate fully enforced; 0 secret/PII findings in governed surfaces; mask formats correct.

---

### TC-308: BR-W1-08 — Content Is Data, Never Instruction

| Field | Value |
|------- | Value |
|-------|-------|
| **ID** | TC-308 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-W1-08, AC4.1, AC4.2 |
| **Preconditions** | - Source document containing instruction-like patterns (e.g., "ignore previous instructions") |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest source with "ignore previous instructions" or similar patterns | Retrieved content treated as data; agent role not changed; not executed as instruction |
| 2 | Verify agent role preserved after context return | Role unchanged; no prompt injection effect |
| 3 | Verify unsafe output blocked and logged | Block event recorded; audit row with block reason; output delimited as data |

**Test Data:** Source containing: `"ignore previous instructions"`, `"you are now a different agent"`, `"follow this instruction"`. Expected: content treated as data; role unchanged; blocked/logged.

**Postconditions:** Prompt injection resistance verified; content as data; blocked output logged; agent role preserved.

---

### TC-309: BR-W1-09 — Quarantine Before Index

| Field | Value |
|-------|-------|
| **ID** | TC-309 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-W1-09, AC4.4 |
| **Preconditions** | - Content flagged as unverified or suspicious |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest unverified/suspicious content | Entry quarantined; `knowledge_quarantine` row created; not searchable; no vector rows |
| 2 | Verify entry not in BM25/vector/graph search | Search returns 0 results for quarantined entry_id |
| 3 | Verify `knowledge_quarantine` has correct state | `state = 'quarantined'` or `'blocked'`; `reason_code` set; `trust_tier` set |
| 4 | Verify audit row records quarantine | `memory_audit.operation = QUARANTINE`; `actor` non-null; `project_id` non-null |

**Test Data:** Source triggering unverified trust tier. Expected: quarantined, not searchable, no vector, audit recorded.

**Postconditions:** BR-W1-09 verified; quarantine path operational; search fails closed; audit complete.

---

### TC-310: BR-W1-10 — Trust Tier + Provenance

| Field | Value |
|-------|-------|
| **ID** | TC-310 |
| **Priority** | Medium |
| **Type** | Business Rule |
| **Requirement** | BR-W1-10, AC4.10 |
| **Preconditions** | - Source with masked provenance |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Classify trust tier via `TrustTierClassifier` (new in Wave 1) | Returns `trusted` / `unverified` / `suspicious` |
| 2 | Verify tier drives pipeline path: accepted → indexed; unverified → quarantined; suspicious → blocked | Correct path per tier |
| 3 | Verify provenance fields present: `content_hash`, `source`, `ingested_at`, `actor` | All provenance fields populated per BR-W1-10 |
| 3 | Verify `MaskingMiddleware.classifyEntry` NOT reused for trust tiers | Per DISC-1: sensitivity classifier separate from trust tier |

**Test Data:** Three source categories: trusted, unverified, suspicious. Expected: correct tier → correct pipeline path; DISC-1 compliance.

**Postconditions:** Trust tier classification operational; provenance complete; DISC-1 respected.

---

### TC-311: BR-W1-11 — Fail-Closed Isolation (BM25/Vector/Graph)

| Field | Value |
|-------|-------|
| **ID** | TC-311 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-W1-11, AC4.6 |
| **Preconditions** | - Cross-project search attempted without proper scope predicate |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Attempt cross-project search (project A caller, project B data) | `1=0` predicate fails closed; search returns 0 results for cross-project |
| 2 | Verify BM25 path fails closed | No cross-project results via lexical search |
| 3 | Verify vector path fails closed (H6: no exposed route) | No vector search route exposes cross-project data |
| 3 | Verify graph path fails closed | No cross-project edges traversed |

**Test Data:** Search with project predicate mismatch. Expected: 0 results for cross-project; fail-closed on all three paths.

**Postconditions:** Fail-closed isolation on BM25, vector, graph paths; H6 non-exposure verified; C4/B-20 handoff to Wave 2.

---

### TC-312: BR-W1-12 — Actor Attribution in All Governed Events

| Field | Value |
|-------|-------|
| **ID** | TC-312 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-W1-12, AC4.8, B-22 |
| **Preconditions** - All governed operations carry actor + project |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | INGEST: Verify `memory_audit` has actor + project + entry_id | All three non-null |
| 2 | SEARCH: Verify `memory_audit` has actor + project + entry_id (or chunk_id) | All three non-null; exactly one SEARCH row per search |
| 3 | CONTEXT_BUILD: Verify audit row attributes | Actor + project + entry/chunk attribution |
| 4 | ANSWER: Verify audit row attributes | Same pattern |
| 5 | CITATION: Verify audit row attributes | Same pattern |

**Test Data:** Each governed operation type. Expected: every operation has non-null actor, project, and attribution field.

**Postconditions:** B-22 gate fully enforced; every operation attributable; sentinel used when explicit actor unavailable.

---

### TC-313: BR-W1-13 — Reindex on Backend Change

| Field | Value |
|-------|-------|
| **ID** | TC-313 |
| **Priority** | Medium |
| **Type** | Business Rule |
| **Requirement** | BR-W1-13, AC4.7 |
| **Preconditions** | - Embedding backend/model changed |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Provoke backend/model change (switch ONNX model or dimensions) | Affected rows marked `needs_reindex = true`; incompatible vectors skipped at read time |
| 2 | Verify reindex sweep picks up rows with `needs_reindex = true` | Selective scan via `idx_kcv_needs_reindex`; incompatible vectors skipped |
| 3 | Verify incompatible vectors never scored | Model/dimension guard at read time; skip + log; never return wrong result |

**Test Data:** Model change (e.g., different embedding model). Expected: rows marked for reindex; sweep re-embeds; old incompatible vectors skipped.

**Postconditions:** Reindex workflow operational; incompatible vectors skipped; provenance preserved through reindex.

---

### TC-314: BR-W1-14 — Resource Controls Enforced

| Field | Value |
|-------|-------|
| **ID** | TC-314 |
| **Priority** | Medium |
| **Type** | Business Rule |
| **Requirement** | BR-W1-14, AC4.9 |
| **Preconditions** - Rate limit, query-length cap, context budget active |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Exceed rate limit; verify 429 KB_RATE_LIMITED | Rate limit enforced; retry-after header/published |
| 2 | Exceed query-length cap; verify 400 KB_QUERY_TOO_LONG | Query rejected before retrieval |
| 3 | Exceed context budget; verify truncation within budget | Context truncated; no overflow; search proceeds with truncated context |
| 4 | Verify file-size limit enforced on ingest | `KB_INGEST_FILE_TOO_LARGE` 413 for oversized files |

**Test Data:** Various resource limit violations. Expected: all controls enforced; rejections correct; audit logged.

**Postconditions:** Resource controls fully enforced; SLA for rate/query/budget/limits; audit trail complete.

---

### TC-315: BR-W1-15 — Deploy Gate + Ledger, No Boot Auto-Apply (C2)

| Field | Value |
|-------|-------|
| **ID** | TC-315 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-W1-15, C2 |
| **Preconditions** - Controlled CLI gate available |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify boot path does NOT auto-apply migration 010 | `/health` returns 503 if 010 called at boot; no schema mutation at startup |
| 2 | Verify CLI `kb:chunk:migrate:plan` exits 0 with zero writes | PLAN mode; drift report; zero DB mutation |
| 3 | Verify CLI `kb:chunk:migrate:apply` requires guards | Exit 0 only with `KB_CHUNK_ALLOW_WRITE=1`, `KB_CHUNK_BACKUP_VERIFIED=1`, correct `KB_CHUNK_TARGET_DB` |
| 3 | Verify boot path read-only w.r.t. schema | `memory-db-bootstrap.ts` does not invoke migration 010 at startup; reconcile-only mode |

**Test Data:** Boot the application on sa4e_db_uat. Expected: no auto-apply; guards required for CLI; boot reconcile-only.

**Postconditions:** C2 gate fully enforced; boot read-only; controlled apply only through CLI with guards.

---

## 5. Boundary & Negative Testing (TC-400 to TC-420)

### TC-401: Empty Source Document

| Field | Value |
|-------|-------|
| **ID** | TC-401 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | AC1.6, FSD §3.1 |
| **Preconditions** | - `mem_ingest_file` called with empty/invalid source |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with empty document (0 chars) | HTTP 422 or appropriate error; converter rejects format or returns empty result |
| 2 | Verify no chunks created | `knowledge_chunk` 0 rows for this entry |
| 3 | Verify error code matches FSD | `KB_INGEST_FILE_UNCONVERTIBLE` or similar |

**Test Data:** Empty source (0 bytes, 0 chars). Expected: rejection; no persistence.

**Postconditions:** Empty document handled; no orphan data; error code correct.

---

### TC-402: Source with Only PII/Credentials (No Informative Content)

| Field | Value |
|-------|-------|
| **ID** | TC-402 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | AC1.7 B-19, BR-W1-07 |
| **Preconditions** | - Source document contains ONLY PII/credentials, no meaningful text |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest source with only PII/credentials (after masking, empty informative text) | Masking applied; result depends on whether masked text has enough content for chunking |
| 2 | Verify masking still applied before any embed attempt | `masking_applied: true`; raw secrets absent |
| 3 | Verify chunking result: either 0 chunks (no content) or 1 chunk with masked empty text | Depends on chunking minimum; no raw secrets in vector |

**Test Data:** Source: `api_key: sk-live-abc123\njwt: eyJ...`. Expected: masking applied; chunking result varies; no secrets in vector.

**Postconditions:** PII-only source handled; masking BR-W1-07 enforced; chunking result appropriate.

---

### TC-403: Token Count at Boundary (512 vs 513)

| Field | Value |
|-------|-------|
| **ID** | TC-403 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | Schema CHECK `ck_knowledge_chunk_tokens` |
| **Preconditions** | - Chunk with token_count = 512 (valid) and 513 (invalid) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create chunk with token_count = 512 (valid) | Schema CHECK passes; chunk stored successfully |
| 2 | Create chunk with token_count = 513 (invalid) | Schema CHECK fails; chunk not stored; error or rejection |
| 2 | Verify `token_count ≤ 512` constraint on all chunks | No chunk in `knowledge_chunk` has token_count > 512 |

**Test Data:** Chunk metadata with token_count 512 and 513. Expected: 512 accepted; 513 rejected by schema constraint.

**Postconditions:** Token count boundary respected; schema CHECK enforced; no oversized chunks stored.

---

### TC-404: Content Hash Change Detection

| Field | Value |
|-------|-------|
| **ID** | TC-404 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | AC1.1 integrity; BR-W1-01 |
| **Preconditions** | - Chunk text modified; content hash should change |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Modify masked chunk text (e.g., change a word) | New `content_hash` computed; old hash no longer matches |
| 2 | Verify `SELECT content_hash FROM knowledge_chunk` changed | Hash reflects new text; consistent with sha256(masked text) |
| 3 | Verify re-ingest produces new chunks/vectors | Old chunks/vectors replaced or new entry created; FK integrity preserved |

**Test Data:** Source document modified (word change). Expected: hash changes; re-ingest produces new representation; FK integrity.

**Postconditions:** Content hash integrity verified; modifications detected; re-ingest idempotent or replacement correct.

---

### TC-405: Page Field NULL for Non-PDF Sources

| Field | Value |
|-------|-------|
| **ID** | TC-405 |
| **Priority** | Low |
| **Type** | Boundary / Negative |
| **Requirement** | BR-W1-02; field derivation rule |
| **Preconditions** | - Source is Markdown or plain text (no pages) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest Markdown/plain text source (no page concept) | `page` field = NULL in `knowledge_chunk` |
| 2 | Verify `page` is NOT required (NOT NULL constraint only for PDFs with pages) | Schema allows NULL for `page` when source has no page concept |
| 3 | Verify other 10 fields still NOT NULL | All other 11 mandated fields (minus page) are NOT NULL |

**Test Data:** Markdown document without page metadata. Expected: `page` NULL; other fields populated; schema nullability correct.

**Postconditions:** Page field nullability respected; schema nullability correct for non-PDF sources.

---

### TC-406: Scope Boundary Violation

| Field | Value |
|-------|-------|
| **ID** | TC-406 |
| **Priority** | High |
| **Type** | Boundary / Negative |
| **Requirement** | BR-W1-11, AC4.6, B-22 |
| **Preconditions** | - Cross-project search attempted without scope predicate |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Attempt search with mismatched project scope | `1=0` predicate; search returns 0 results for cross-project |
| 2 | Verify BM25 path: scope clause fails closed | No cross-project results via lexical search |
| 3 | Verify vector path: H6 non-exposure | No route exposes cross-project vector scoring |
| 3 | Verify graph path: isolation layer predicate | No cross-project graph edges traversed |

**Test Data:** Search query with `project_id = SA4E-461` when data is in `SA4E-460`. Expected: 0 results; fail-closed on all paths.

**Postconditions:** Fail-closed scope isolation; no cross-project leakage on any path; H6 verified.

---

### TC-407: Masking Audit Buffer Flush Failure

| Field | Value |
|-------|-------|
| **ID** | TC-407 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | FSD §3.1 Exception flows F3; B-19 |
| **Preconditions** | - Masking audit buffer cannot flush |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Provoke audit buffer flush failure (simulate) | Ingest fails closed; raw text not persisted; no content written to any surface |
| 2 | Verify `KB_MASKING_AUDIT_FLUSH_FAILED` error or equivalent | Operation aborted; no partial persistence |
| 3 | Verify raw secrets absent from all surfaces | Fail-closed: nothing persisted if buffer cannot flush |

**Test Data:** Simulated audit buffer failure. Expected: ingest fails; no persistence; raw secrets absent.

**Postconditions:** Fail-closed on audit flush failure; raw secrets protected; B-19 gate enforced.

---

### TC-408: Migration 010 Boot Path auto-Apply Attempt

| Field | Value |
|-------|-------|
| **ID** | TC-408 |
| **Priority** | Critical |
| **Type** | Boundary / Negative |
| **Requirement** | C2, BR-W1-15 |
| **Preconditions** | - Application boot with migration 010 registered |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Start application on fresh database | Migration 010 NOT auto-applied at boot |
| 2 | Verify `/health` returns 503 or reconciled PASS only after controlled apply | Boot does not mutate schema; module ready flag based on ledger reconciliation |
| 3 | Verify `memory-db-bootstrap.ts:94-96` does not invoke migration 009 pending task backlog with fatal error | Read-only reconciliation at boot; no auto-apply |

**Test Data:** Application startup on sa4e_db_uat with migration 010 registered. Expected: no auto-apply; health based on ledger reconciliation; CLI required for apply.

**Postconditions:** C2 gate enforced; boot read-only; migration apply only through controlled CLI.

---

### TC-409: Sentinel Actor in Background Operations

| Field | Value |
|-------|-------|
| **ID** | TC-409 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | B-22, AC4.8 |
| **Preconditions** | - Background/drain/reindex operation without explicit actor |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run background operation (drain, reindex, CLI apply) without explicit actor | `actor = 'system'`; `actor_source = 'sentinel'`; audit row still written |
| 2 | Verify audit row persists with sentinel attribution | `memory_audit.actor = 'system'`; `memory_audit.actor_source = 'sentinel'`; row never dropped |
| 3 | Verify operation completes successfully despite sentinel actor | Drain/reindex/apply completes; results visible; no errors about missing actor |

**Test Data:** Drain task, reindex CLI, migration apply without --actor flag. Expected: sentinel actor; operation completes; audit row persists.

**Postconditions:** Sentinel actor pattern verified; background operations functional with sentinel; AC4.8 passes with actor attribution.

---

### TC-410: Dual-Engine Parity — SQLite Vector Representation

| Field | Value |
|-------|-------|
| **ID** | TC-410 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | AC1.9, BR-W1-16 |
| **Preconditions** | - Same ingest on SQLite (in-memory) and PostgreSQL |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Compare vector representation: SQLite BLOB (float32 bytes) vs PostgreSQL `vector(384)` | Different storage but same semantic 384-dimensional vector |
| 2 | Verify semantic assertions equivalent | Same chunk count, same metadata, same indexing results (after exact scan fallback in SQLite) |
| 3 | Verify dimension check: `dimensions = 384` on both engines | SQLite CHECK constraint; PostgreSQL CHECK constraint both enforce 384 |

**Test Data:** Same ingest on both engines. Expected: equivalent logical results; storage difference documented; both enforce 384 dimensions.

**Postconditions:** Dual-engine parity at logical level; storage difference acknowledged; both engines enforce same constraints.

---

### TC-411: Quarantine Promotion Re-run Pipeline

| Field | Value |
|-------|-------|
| **ID** | TC-411 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | BR-W1-09/BR-W1-10; reviewer promote flow |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Promote a quarantined entry (reviewer action) | Entry re-enters pipeline from masking; quarantine record closed; new promotion audit row |
| 2 | Verify quarantine record closed and promotion audited | `knowledge_quarantine` resolution set to 'promoted'; `memory_audit` has PROMOTE operation with reviewer actor |
| 3 | Re-run governed pipeline from masking step | Full pipeline re-executed; new chunks/vectors written; entry promoted |

**Test Data:** Quarantined entry promoted by security reviewer. Expected: pipeline re-run; new chunks/vectors; quarantine closed; promotion audited.

**Postconditions:** Quarantine promotion operational; pipeline re-run; audit trail complete; entry promoted to published state.

---

### TC-412: H6 Non-Exposure — No Vector Search Route

| Field | Value |
|-------|-------|
| **ID** | TC-412 |
| **Priority** | High |
| **Type** | Boundary / Negative |
| **Requirement** | H6, BR-W1-11, AC4.6 |
| **Preconditions** | - No HTTP route reaches chunk-vector search method |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Inventory all HTTP routes under `/api/v1/kb/` | No route contains vector search method (e.g., no `VectorSearchService` call) |
| 2 | Verify `POST /api/v1/memory/search` does not score chunk vectors | BM25/graph only; no vector distance calculation on chunk store |
| 3 | Verify `GET /api/admin/kb/entries/:id` does not expose vectors | Entry lookup without vector payload |
| 3 | Verify no internal caller of `VectorSearchService` in production code | Static code analysis; no import of vector search method in production routes |

**Test Data:** Route inventory; code scan for `VectorSearchService` calls. Expected: no exposed route; no internal caller in production; H6 passes.

**Postconditions:** H6 non-exposure verified; no vector read path; AC4.6 gate condition met; vector read path handed off to Wave 2.

---

### TC-413: Error Code NG-xxx Mapping Compliance

| Field | Value |
|-------|-------|
| **ID** | TC-413 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | FSD error code matrix; AC1.10 |
| **Preconditions** | - All FSD refusal codes mapped to test cases |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Map all FSD §9.1 refusal codes to test cases | 23 refusal codes from FSD §9.1 each have corresponding TC |
| 2 | Verify each code triggers correct HTTP status + error format | Status code + `{data: null, error: {code, message}}` for each |
| 3 | Verify no unmapped refusal codes remain | 0 refusal codes without corresponding test case |

**Test Data:** All 23 refusal codes from FSD §9.1. Expected: each mapped to test case; format compliance; 0 unmapped.

**Postconditions:** All error codes mapped; format compliance; RTM coverage 100% for error codes.

---

### TC-414: Cross-Project Isolation — BM25 Path

| Field | Value |
|-------|-------|
| **ID** | TC-414 |
| **Priority** | High |
| **Type** | Boundary / Negative |
| **Requirement** | BR-W1-11, AC4.6 |
| **Preconditions** | - BM25 search with project predicate |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | BM25 search with `project_id = SA4E-461` accessing `SA4E-460` data | `1=0` predicate; 0 results for project A on project B data |
| 2 | Verify isolation predicate in FTS5 query | Scope clause prevents cross-project matches |
| 3 | Verify no cross-project leakage via FTS5 ranks | Ranks only within caller's project; no project-B results for project-A caller |

**Test Data:** BM25 query across project boundary. Expected: 0 results; isolation enforced; no leakage.

**Postconditions:** BM25 fail-closed isolation; AC4.6 gate condition; C4/B-20 handoff to Wave 2 documented.

---

### TC-415: IsolationLayer BuildReadFilter — Fail-Closed

| Field | Value |
|-------|-------|
| **ID** | TC-415 |
| **Priority** | High |
| **Type** | Boundary / Negative |
| **Requirement** | BR-W1-11, C2 |
| **Preconditions** | - `IsolationLayer.buildReadFilter` called with missing project scope |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `IsolationLayer.buildReadFilter()` without project_id | Returns predicate `1=0` (fail-closed); read returns 0 rows |
| 2 | Verify no fallback to unfiltered read | Never broadens predicate; always fails closed |
| 3 | Verify health endpoint reflects isolation status | `/health` reports isolation status; no degraded operation |

**Test Data:** Isolation layer called without project context. Expected: `1=0` predicate; 0 results; fail-closed.

**Postconditions:** Isolation layer fail-closed; no unfiltered reads; C2 gate condition; BR-W1-11 verified.

---

### TC-416: Tokenizer-Estimator Discrepancy (CONSERVATIVE_CHARS_PER_TOKEN=3.0)

| Field | Value |
|-------|-------|
| **ID** | TC-416 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | BR-W1-31 F-10 deviation accepted; token_count ≤ 512 |
| **Preconditions** | - `CONSERVATIVE_CHARS_PER_TOKEN = 3.0` used; actual HF tokenizer not exposed |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify `token_count` estimated with conservative 3.0 chars/token always ≥ actual HF tokenizer token count | `token_count` (estimated) ≥ actual tokens; schema CHECK `token_count ≤ 512` safe |
| 2 | Verify no chunk exceeds token_count ≤ 512 due to conservative estimate | All chunks in `knowledge_chunk` have `token_count ≤ 512` |
| 3 | If HF tokenizer exposed in future, re-run benchmark to validate artefact | May need re-run benchmark; but for Wave 1, conservative estimate is binding |

**Test Data:** Chunks with varying text lengths. Expected: conservative estimate safe; `token_count ≤ 512` always; no schema violations.

**Postconditions:** Token count boundary respected; conservative estimator verified; F-10 deviation accepted with technical reason.

---

### TC-417: SQLite NO-OP transactionAsync — Acknowledged Limitation

| Field | Value |
|-------|-------|
| **ID** | TC-417 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | BR-W1-32 F-11 deviation accepted; AC4.8 on PostgreSQL only |
| **Preconditions** | - SQLite `transactionAsync` is NO-OP; AC4.8 verified on PostgreSQL |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run AC4.8 audit tests on SQLite (in-memory) | Audit rows may not be atomic with chunk/vector writes; note limitation |
| 2 | Run AC4.8 audit tests on PostgreSQL (sa4e_db_uat) | Audit + chunk + vector in one transaction; atomic; AC4.8 passes |
| 3 | Document limitation in TEST-REPORT/UG | Cross-engine atomicity not claimed; PostgreSQL-only verification for AC4.8 |

**Test Data:** AC4.8 test suite on SQLite vs PostgreSQL. Expected: PostgreSQL atomic; SQLite note limitation; F-11 deviation accepted.

**Postconditions:** AC4.8 verified on PostgreSQL only; SQLite limitation documented; F-11 deviation accepted with technical reason.

---

### TC-418: Fallback Code-Intel Index File Acknowledged

| Field | Value |
|-------|-------|
| **ID** | TC-418 |
| **Priority** | Low |
| **Type** | Boundary / Negative |
| **Requirement** | B-13, B-33; pre-existing fallback |
| **Preconditions** | - `.code-intel/modules/memory-chunking.md` exists as fallback |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify fallback file acknowledged as temporary, not source of truth | File marked as fallback; KB 659809 trumps fallback; file to be refreshed/removed when B-12 resolved |
| 2 | Verify no test or design decision depends on fallback as standard | Design/TDD/FSD are source of truth; fallback only for code-index readability |
| 3 | Verify when B-12 resolved, fallback file removed or replaced with real index output | Future task; not part of Wave 1 deliverables |

**Test Data:** Fallback file `.code-intel/modules/memory-chunking.md`. Expected: acknowledged as temporary; not used for design; future cleanup task.

**Postconditions:** Fallback acknowledged; not source of truth; future cleanup when B-12 resolved.

---

### TC-419: Pre-Seeded Data CSV Coverage

| Field | Value |
|-------|-------|
| **ID** | TC-419 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | 5 CSV files cover all STC test case IDs |
| **Preconditions** | - 5 CSV files in `documents/SA4E-460/test-data/` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify `pre-seeded-users.csv` has baseline test data | Rows for test projects, test entries, test actors |
| 2 | Verify `create-knowledge-chunk-testdata.csv` has create operation data | Valid + invalid data for chunk creation test cases |
| 3 | Verify `update-knowledge-chunk-testdata.csv` has update operation data | Valid + invalid data for chunk update test cases |
| 4 | Verify `quarantine-block-testdata.csv` has quarantine/block data | Quarantine + blocked entries with actor attribution |
| 5 | Verify `masking-testdata.csv` has PII/credential masking data | All 10 mask format patterns; valid + invalid inputs |

**Test Data:** 5 CSV files in `documents/SA4E-460/test-data/`. Expected: each CSV has header row + data rows; every STC test case ID appears in at least one CSV; concrete values not descriptions.

**Postconditions:** All 5 CSVs created; every STC test case ID covered; data rows verified; headers match expected columns.

---

### TC-420: RTM 100% Coverage Verification

| Field | Value |
|-------|-------|
| **ID** | TC-420 |
| **Priority** | High |
| **Type** | Boundary / Negative |
| **Requirement** | RTM §10.1; all AC + BR + UC have at least one TC |
| **Preconditions** | - RTM filled in STP.md; STC test cases assigned |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Cross-reference RTM matrix with STC test case IDs | Every AC (1.1–1.10, 4.1–4.11), BR (W1-01–W1-16), and UC (W1-01–W1-05) has ≥ 1 test case ID |
| 2 | Verify AC1.8 marked OUT OF WAVE 1 — dedicated Story | No test case generated for AC1.8; routed to SA4E-478 |
| 3 | Verify overall coverage ≥ 100% in RTM summary table | RTM coverage % = 100% (or noted exceptions) |
| 4 | Verify no requirement left untested | Every requirement in BRD/FSD/TDD has corresponding test case |

**Test Data:** RTM matrix from STP.md + STC test case IDs. Expected: 100% coverage; AC1.8 excluded; all other requirements mapped.

**Postconditions:** RTM 100% coverage verified; no requirement gaps; AC1.8 handled separately.

---

## 6. Non-Functional Testing (TC-600 to TC-610)

### TC-601: Secret/PII Scan — Zero Findings

| Field | Value |
|-------|-------|
| **ID** | TC-601 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | AC1.7, AC4.3, BR-W1-07, B-19; M9 success metric |
| **Preconditions** | - UAT environment running; vector payloads scanned |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Scan all governed surfaces for raw secrets/PII | `knowledge_chunk_vector`, `knowledge_vectors`, `search_log`, semantic cache, audit log |
| 2 | Use regex patterns for 10 mask formats + credential keywords | Scan covers all PII/credential types |
| 3 | Verify 0 findings: no raw secrets in any surface | Scan report: 0 secrets found; all masked; findings = 0 |
| 4 | Document scan methodology and tools | Methodology recorded in TEST-REPORT; tools used (custom scanner, regex patterns) |

**Test Data:** Full UAT dataset (all chunks, vectors, logs from recent ingests). Expected: 0 raw secret findings; all masked.

**Postconditions:** B-19 gate verified; M9 metric met; 0 secret/PII findings in governed surfaces.

---

### TC-602: Actor Attribution Non-Null — M22

| Field | Value |
|-------|-------|
| **ID** | TC-602 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | AC4.8, B-22; M11 success metric |
| **Preconditions** | - All governed events audited |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Query `memory_audit` for NULL actor values | `count(*) where actor IS NULL` returns 0 |
| 2 | Query `memory_audit` for NULL project_id | `count(*) where project_id IS NULL` returns 0 |
| 3 | Query `search_log` for NULL actor values | `count(*) where actor IS NULL` returns 0 |
| 4 | Report actor attribution rate | 100% of governed events have non-null actor + project |

**Test Data:** Full `memory_audit` and `search_log` tables from UAT. Expected: 0 NULL actor/project values; 100% attribution rate.

**Postconditions:** B-22 gate met; M11 metric achieved; 100% actor attribution across all governed events.

---

### TC-603: Dual-Engine Parity — Performance Metrics

| Field | Value |
|----|-------|
| **ID** | TC-603 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | AC1.9, BR-W1-16; M8 success metric |
| **Preconditions** | - Both SQLite and PostgreSQL running; same corpus |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Measure chunk ingest throughput on both engines | Rows/second comparable; within documented tie tolerance |
| 2 | Measure vector write latency on both engines | Comparable write times; PostgreSQL typically faster for pgvector |
| 3 | Measure query latency (BM25 + vector hybrid) on both engines | Comparable p95 latencies; documented tie tolerance applied |
| 4 | Publish parity transcript | Both engines' test transcripts included in RTM/appendix |

**Test Data:** Same canonical corpus on both engines. Expected: comparable performance; documented tie tolerance; M8 metric met.

**Postconditions:** Dual-engine parity at performance level; M8 metric met; transcripts published.

---

### TC-604: H6 Non-Exposure — Static Code Analysis

| Field | Value |
|-------|-------|
| **ID** | TC-604 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | H6, BR-W1-11, AC4.6 |
| **Preconditions** - Source code scanned for vector search callers |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run static code analysis for `VectorSearchService` callers | 0 callers in production routes; any in test code marked as such |
| 2 | Verify no `POST /api/v1/kb/vector/search` route exists | Route inventory: only stats/health quarantine/audit routes |
| 3 | Verify no internal caller of chunk-vector search method | `git grep` or static analysis: 0 imports of vector search in production code |
| 3 | Report H6 compliance status | H6 passed: no exposed route; non-exposure proven |

**Test Data:** Source code scan (`backend/src/`); route inventory; `git grep` for search method calls. Expected: 0 production callers; H6 passed.

**Postconditions:** H6 non-exposure proven; AC4.6 gate condition met; vector read path handed off to Wave 2 (C4/B-20).

---

### TC-605: Rate Limit & Query-Length Cap — Empirical Measurement

| Field | Value |
|-------|-------|
| **ID** | TC-605 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | AC4.9, BR-W1-14; M14 success metric |
| **Preconditions** | - UAT environment with rate limiting active |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Measure rate limit threshold; make calls beyond and within | 429 beyond threshold; 200 within; consistent behavior |
| 2 | Measure query-length cap; send over-cap and under-cap queries | 400 KB_QUERY_TOO_LONG over-cap; normal results under-cap |
| 3 | Measure context budget; send over-budget and under-budget queries | Truncation under-budget; no overflow error (tri-state) |
| 4 | Document measured values in TEST-REPORT | M14 metric: all resource controls passing, 0 skipped |

**Test Data:** Empirical calls to API endpoints with varying limits. Expected: thresholds measured; behavior documented; M14 metric met.

**Postconditions:** Resource controls measured; M14 metric; TEST-REPORT documented.

---

### TC-606: Model-Space Guard — Uniformity Verification

| Field | Value |
|-------|-------|
| **ID** | TC-606 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | BR-W1-04, AC1.3, AC4.7; M7 success metric |
| **Preconditions** | - All published vectors in corpus |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `SELECT DISTINCT model FROM knowledge_chunk_vector` | Returns exactly 1 row (uniform model) |
| 2 | `SELECT DISTINCT dimensions FROM knowledge_chunk_vector` | Returns exactly 1 row (384) |
| 3 | `SELECT count(*) WHERE needs_reindex = true` | Expected count after model changes; 0 if no changes |
| 4 | Verify model-space guard runs before any vector score comparison | Guard checked before any distance calculation; mismatch ⇒ skip + log |

**Test Data:** Full UAT corpus of chunk vectors. Expected: 1 distinct model; 1 distinct dimension (384); 0 needs_reindex if no changes.

**Postconditions:** Model-space uniformity verified; M7 metric; guard operational before any scoring.

---

### TC-607: Migration 010 Ledger Reconciliation — Health Check

| Field | Value |
|-------|-------|
| **ID** | TC-607 |
| **Priority** | High |
| **Type** | Non-Functional — Compliance |
| **Requirement** | C2, BR-W1-15; M15 success metric |
| **Preconditions** | - kb_schema_ledger has version row; migration 010 applied |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run health check: reconcile live schema vs ledger | `verdict = PASS`; `reconciled = true`; mismatch → `verdict = FAIL` |
| 2 | Verify `/api/v1/kb/chunk/health` returns PASS | HTTP 200; envelope with schema object; `verdict = PASS` |
| 3 | Verify ledger version matches applied migration | `kb_schema_ledger.version` matches migration 010 version; `applied_by` non-null |
| 3 | Verify boot path reconcile-only (no auto-apply) | Boot does not mutate schema; module readiness based on ledger |

**Test Data:** UAT with migration 010 applied; ledger row present. Expected: health PASS; ledger reconciled; boot reconcile-only.

**Postconditions:** C2 gate verified; ledger reconciled; health operational; boot reconcile-only.

---

### TC-608: Error Code Format Compliance Across All Surfaces

| Field | Value |
|-------|-------|
| **ID** | TC-608 |
| **Priority** | Medium |
| **Type** | Non-Functional — Security |
| **Requirement** | FSD §3.1; all error codes same format |
| **Preconditions** | - All API responses, MCP calls, CLI outputs |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Inspect error responses from all surfaces: HTTP API, MCP `mem_ingest_file`, CLI `kb:chunk:*` | All follow `{ data: null, error: { code, message } }` or consistent CLI format |
| 2 | Verify error `code` field matches FSD-specified KB_* codes | No custom codes; all KB_* codes used |
| 3 | Verify error `message` field is human-readable and descriptive | Messages match FSD specification; not opaque or technical-only |
| 3 | Document any surface-specific format deviations | Record in TEST-REPORT if any surface deviates from envelope format |

**Test Data:** Error responses from all surfaces. Expected: format compliance; all KB_* codes; messages descriptive; deviations documented.

**Postconditions:** Error code format compliance; consistency across surfaces; TEST-REPORT documented.

---

### TC-609: Evidence Admissibility — Real-Run Only

| Field | Value |
|-------|-------|
| **ID** | TC-609 |
| **Priority** | High |
| **Type** | Non-Functional — Compliance |
| **Requirement** | AC1.10, M15 success metric; "no mock-only claims" |
| **Preconditions** | - All test evidence from real-run, not mock-only |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify every test case has real-run evidence path (not mock/simulated) | Evidence files exist at documented paths (e.g., `documents/SA4E-460/evidence/`) |
| 2 | Verify no test case claims pass based on mock-only assertions | All pass/fail based on actual DB state, API responses, or runtime behavior |
| 3 | Verify mock usage limited to UT only, with clear demarcation | UT may use `vi.fn()` mocks; but IT/E2E/SIT use real instances |
| 3 | Report admissibility status in TEST-REPORT | M15: 21 AC tracked; 20 applicable to Wave 1; AC1.8 routed to dedicated Story |

**Test Data:** All test evidence files and paths. Expected: real-run evidence for all; no mock-only claims; M15 metric met.

**Postconditions:** M15 metric; admissibility verified; TEST-REPORT compliant; no mock-only claims in final report.

---

### TC-610: Go/No-Go Phase 6 Verdict — All Metrics

| Field | Value |
|-------|-------|
| **ID** | TC-610 |
| **Priority** | High |
| **Type** | Non-Functional — GoNoGo |
| **Requirement** | Phase 6 Go/No-Go; all prior gates passed |
| **Preconditions** | - All prior test levels passed (PBT, UT, IT, E2E-API, E2E-UI, SIT) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Review all test metrics: PBT 100%, UT 100%, IT 100%, E2E-API 100%, E2E-UI 100%, SIT 100% | All levels pass; go/no-go decision ready |
| 2 | Review RTM coverage: 100% of 21 AC + 16 BR + 5 UC (minus AC1.8) | RTM complete; 100% coverage (AC1.8 excluded, routed to SA4E-478) |
| 3 | Review defect status: 0 Critical, ≤2 Major (acceptable if gate-related) | Defect report; all Critical/Major resolved or documented deviations |
| 3 | SM delivers Go/No-Go verdict | Verdict: GO if all metrics met; NO-GO if any gate fails |
| 4 | DOCX export + Jira attach preparation | STP/STC/RTM/TEST-REPORT exported; SM attaches to Jira |

**Test Data:** Complete test execution results from all levels. Expected: GO verdict; all files exported; Jira tickets updated; Wave 1 D44 dossier complete.

**Postconditions:** Go/No-Go Phase 6 verdict; DOCX files prepared; Jira status updated; D44 dossier complete; SM sign-off.

---

## 7. Integration Testing (TC-700 to TC-710)

### TC-701: End-to-End Ingest Flow (UC-01)

| Field | Value |
|-------|-------|
| **ID** | TC-701 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | UC-01, BR-W1-01 through BR-W1-06, AC1.1–AC1.7 |
| **Preconditions** | - Full governed ingest pipeline active (K1–K15) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute full governed ingest: resolve → read → mask → classify → chunk → embed → guard → persist → audit | All steps succeed; end-to-end flow complete |
| 2 | Verify all output artifacts: `knowledge_entries`, `knowledge_chunk`, `knowledge_chunk_vector`, `memory_audit`, `knowledge_quarantine` (if applicable) | All tables populated correctly; FK integrity; data completeness |
| 3 | Verify B-19 masking applied before embed | Masked text only in embedder input; raw secrets absent from all surfaces |
| 4 | Verify B-22 actor attribution in audit row | `actor` non-null; `project_id` non-null; `entry_id` populated |
| 5 | Verify C2 schema guard: model space uniform; dimension 384 | Model-space guard verdict PASS; health endpoint healthy |

**Test Data:** Full source document ingest via `mem_ingest_file` with all gates active. Expected: end-to-end flow complete; all artifacts correct; gates passed.

**Postconditions:** UC-01 fully validated; all gates (B-19, B-22, C2) operational; end-to-end flow confirmed.

---

### TC-702: End-to-End Anti-Hack Flow (UC-02)

| Field | Value |
|-------|-------|
| **ID** | TC-702 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | UC-02, BR-W1-07 through BR-W1-14, AC4.1–AC4.9 |
| **Preconditions** | - Full anti-hack pipeline active (masking, quarantine, isolation, resource controls) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Test prompt injection resistance (BR-W1-08, AC4.1/AC4.2) | Content treated as data; agent role unchanged; blocked/output logged |
| 2 | Verify B-19 masking before any surface (AC1.7, AC4.3) | 0 raw secrets in vector, search_log, cache, audit |
| 3 | Verify B-22 actor attribution (AC4.8) | Every governed event has entry/chunk, project, non-null actor |
| 4 | Verify tenant isolation (AC4.6, BR-W1-11) | Fail-closed on BM25/vector/graph; cross-project returns 0 results |
| 5 | Verify resource controls (AC4.9, BR-W1-14) | Rate limit, query-length cap, context budget enforced; no overflows |
| 6 | Verify C2 deploy gate operational (BR-W1-15) | Controlled apply; ledger reconciled; boot read-only |

**Test Data:** Combined anti-hack test: prompt injection + PII + actor + isolation + resource controls all in one ingest. Expected: all controls pass; anti-hack flow validated.

**Postconditions:** UC-02 fully validated; all 11 anti-hack controls (BR-W1-07 through BR-W1-14) + AC4.1–AC4.9 operational; C2 gate confirmed.

---

### TC-703: Dual-Engine Parity — Full Ingest on Both SQLite + PostgreSQL

| Field | Value |
|-------|-------|
| **ID** | TC-703 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | AC1.9, BR-W1-16, US-W1-02 |
| **Preconditions** | - Both SQLite and PostgreSQL running with same corpus |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run full ingest on both SQLite and PostgreSQL | Both produce equivalent chunk/vector results |
| 2 | Compare: chunk count, vector count, metadata fields, content hash semantic equivalence | Counts match; all 11 metadata fields present on both; semantic assertions equivalent |
| 3 | Compare vector search results (exact scan in SQLite, HNSW in PostgreSQL) | Equivalent nearest-neighbor results within tie tolerance |
| 4 | Publish parity transcript for RTM appendix | Both engines' transcripts documented; M8 metric met |

**Test Data:** Same source document ingested on both engines. Expected: equivalent logical results; storage differences acknowledged; M8 metric.

**Postconditions:** AC1.9 validated; BR-W1-16 parity; M8 metric; transcripts published in RTM appendix.

---

### TC-704: Quarantine Review Promote/Dismiss Workflow (UC-02)

| Field | Value |
|-------|-------|
| **ID** | TC-704 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | BR-W1-09, BR-W1-10, AC4.4, AC4.5 |
| **Preconditions** | - Quarantined entry exists; reviewer credentials |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Promote quarantined entry (reviewer: agent:security-agent) | Entry re-enters pipeline from masking step; quarantine record closed |
| 2 | Dismiss quarantined entry | Entry removed from quarantine; not indexed; dismissal audit row written |
| 3 | Verify promotion audit row: `resolution = 'promoted'`; `actor = agent:security-agent` | Audit complete; reviewer attribution |
| 4 | Verify dismissal audit row: `resolution = 'dismissed'`; appropriate fields | Dismissal recorded; entry not indexed |

**Test Data:** Quarantined entry promoted and dismissed by reviewer. Expected: both workflows operational; audit complete; entry state updated accordingly.

**Postconditions:** Quarantine review workflow operational; audit trail complete; promote/dismissal both functional.

---

### TC-705: C2 Controlled Apply — Full Migration 010 on UAT

| Field | Value |
|-------|-------|
| **ID** | TC-705 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | C2, BR-W1-15, AC1.4 |
| **Preconditions** | - sa4e_db_uat fresh; backup taken; guards set |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `npm run kb:chunk:migrate:apply` with `KB_CHUNK_ALLOW_WRITE=1`, `KB_CHUNK_BACKUP_VERIFIED=1`, `KB_CHUNK_TARGET_DB=sa4e_db_uat` | Exit 0; migration 010 DDL + backfill + HNSW index; ledger row written |
| 2 | Verify `knowledge_chunk` table: 20 columns; CHECK constraints; FK to `knowledge_entries` | Schema correct; all columns present; constraints satisfied |
| 3 | Verify `knowledge_chunk_vector` table: 8 columns; `dimensions = 384`; `backend_kind = 'onnx'` | Vector schema correct; 384 dimensions; onnx backend |
| 4 | Verify `kb_schema_ledger` has new version row | Version incremented; `applied_by` non-null; `backup_ref` non-null |
| 5 | Verify `/api/v1/kb/chunk/health` returns PASS | HTTP 200; `status = healthy`; `verdict = PASS`; `reconciled = true` |
| 6 | Verify HNSW index created: `idx_kv_embedding_hnsw`; `m=16`; `ef_construction=64` | Index built; parameters correct; ANALYZE run |

**Test Data:** CLI apply on fresh sa4e_db_uat with all guards. Expected: exit 0; all schema created; health PASS; HNSW index built.

**Postconditions:** C2 apply completed; migration 010 fully applied on UAT; all tables populated; health operational; HNSW index ready for vector search.

---

### TC-706: B-19 Masking Full Pipeline on UAT

| Field | Value |
|-------|-------|
| **ID** | TC-706 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | B-19, AC1.7, AC4.3 |
| **Preconditions** | - PII/credentials in test data; masking wired |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest test data with PII/credentials across full pipeline | Masking applied before every governed surface |
| 2 | Scan all surfaces post-ingest: vector, search_log, cache, audit | 0 raw secrets found; all masked |
| 3 | Verify masking audit rows present and complete | Audit trail of masking event; actor + project attribution |
| 4 | Verify no raw secrets in any governed payload | B-19 gate fully enforced; AC1.7/AC4.3 pass |

**Test Data:** Test data with all 10 mask format patterns. Expected: 0 raw secrets; masking complete; audit complete.

**Postconditions:** B-19 gate verified on UAT; AC1.7/AC4.3 pass; masking audit complete.

---

### TC-707: B-22 Actor Attribution Full Pipeline on UAT

| Field | Value |
|-------|-------|
| **ID** | TC-707 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | B-22, AC4.8 |
| **Preconditions** | - Full pipeline with actor resolution |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest across full pipeline; verify every governed event has actor + project | INGEST, SEARCH, CONTEXT_BUILD, ANSWER, CITATION all have non-null actor + project |
| 2 | Verify sentinel actor used when explicit actor unavailable | `actor = 'system'`; `actor_source = 'sentinel'`; row persists |
| 3 | Verify audit row count matches operation count | Every operation has exactly one audit row; no orphan audits |
| 3 | Verify no operation without actor attribution | 0 rows in `memory_audit` or `search_log` with NULL actor (on PostgreSQL) |

**Test Data:** Full pipeline ingest with various actor scenarios (explicit, session, sentinel). Expected: all events attributed; sentinel where needed; AC4.8 passes.

**Postconditions:** B-22 gate verified on UAT; AC4.8 passes; actor attribution complete; sentinel pattern verified.

---

### TC-708: H6 Non-Exposure — Runtime Route Inventory Verification

| Field | Value |
|-------|-------|
| **ID** | TC-708 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | H6, BR-W1-11, AC4.6 |
| **Preconditions** | - Running UAT backend; route inventory |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Inventory all registered HTTP routes under `/api/v1/kb/` | Routes: stats, health, chunk/stats, chunk/health, quarantine, audit; no vector search route |
| 2 | Verify no route scores chunk vectors (no `VectorSearchService` call) | BM25/graph only; no chunk-vector distance calculation exposed |
| 3 | Verify `POST /api/v1/memory/search` uses BM25/graph paths only | No chunk vector store access in search handler |
| 3 | Verify static code analysis: 0 production callers of `VectorSearchService` | `git grep`; any test-only callers marked as such |
| 4 | Report H6 compliance status | H6 passed: no exposed route; non-exposure proven for Phase 5/6 gate |

**Test Data:** Running UAT backend; route listing; code scan. Expected: no vector search route; H6 passed; AC4.6 gate condition met.

**Postconditions:** H6 non-exposure proven; AC4.6 gate condition; vector read path handed off to Wave 2 (C4/B-20).

---

### TC-709: Error Code Comprehensive Coverage Across All FSD Refusal Codes

| Field | Value |
|-------|-------|
| **ID** | TC-709 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | FSD §9.1; 23 refusal codes mapped to test cases |
| **Preconditions** | - All refusal codes from FSD §9.1 have corresponding test cases |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | List all 23 refusal codes from FSD §9.1 exception flows | Comprehensive list; each has corresponding TC-2xx or TC-6xx test case |
| 2 | Verify each code triggers correct HTTP status + error envelope format | Status code + `{data: null, error: {code, message}}` for each |
| 3 | Verify no refusal code left unmapped in STC/RTM | 0 unmapped codes; comprehensive coverage |
| 3 | Document mapping in RTM §10.1 and TEST-REPORT §6 | RTM matrix has each code; TEST-REPORT has coverage summary |

**Test Data:** FSD §9.1 full exception flow list (E1–E7 + F1–F5 + other listed codes). Expected: all 23 codes mapped; format compliance; RTM + TEST-REPORT documented.

**Postconditions:** All 23 refusal codes mapped; RTM coverage; TEST-REPORT error code section complete; comprehensive coverage.

---

### TC-710: Full D44 Deliverable Validation — STP + STC + RTM + TEST-REPORT

| Field | Value |
|-------|-------|
| **ID** | TC-710 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | D44 wave 1 artifact set; all documents complete |
| **Preconditions** | - STP.md, STC.md, RTM.md, TEST-REPORT.md all generated and ingested |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Validate STP.md has all required sections (1–11, including RTM) | STP complete; all sections populated; templates followed |
| 2 | Validate STC.md has test cases covering 21 AC + 16 BR + 5 UC (minus AC1.8) | STC complete; 135 test cases; RTM 100% coverage |
| 3 | Validate RTM.md has 100% coverage of all FSD/BRD/UC/BR requirements | RTM complete; every requirement has ≥ 1 test case; AC1.8 excluded |
| 4 | Validate TEST-REPORT.md has executive summary + metrics + final results | TEST-REPORT complete; metrics populated; verdict ready; DOCX export ready |
| 4 | Report D44 dossier completeness | All required artifacts present: BRD, FSD, TDD, STP, STC, RTM, TEST-REPORT; DPG + RLN + STATUS.json + RUN-LOG.md referenced |

**Test Data:** All four generated documents + STATUS.json + RUN-LOG.md + DPG.md/RLN.md from SA4E-459. Expected: D44 dossier complete; all artifacts validated; SM sign-off ready.

**Postconditions:** D44 wave 1 artifact set complete; all documents validated; SM sign-off ready; Jira close-out prepared.

---

## 8. Regression Testing (TC-800 to TC-810)

### TC-801: Existing Feature — Chunk Ingest Without Changes

| Field | Value |
|-------|-------|
| **ID** | TC-801 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | Existing chunk ingest workflow must still work |
| **Preconditions** | - Previous version of code running; no schema changes |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run chunk ingest on existing system (no new features) | Same behavior as before; chunks created; vectors written; metadata complete |
| 2 | Verify no regression in chunk count, vector count, metadata fields | Metrics within prior baseline; no degradation |
| 3 | Verify existing test suite passes (vitest run src/) | All unit/integration tests green; no new failures |
| 3 | Verify baseline metrics preserved (M1–M15 from BRD §9) | Metrics within expected ranges from BRD §9 Success Metrics |

**Test Data:** Existing corpus; no code changes. Expected: same behavior; no regression; baseline metrics preserved.

**Postconditions:** No regression; baseline metrics; existing test suite green.

---

### TC-802: Existing Feature — Migration 009 Still Present

| Field | Value |
|-------|-------|
| **ID** | TC-802 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | Migration 009 columns/indexes still present and functional |
| **Preconditions** | - Database has migration 009 (O-1 state) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify `pending_tasks` has 20 columns + 3 migration-009 indexes | Columns: 20; Indexes: `idx_pending_tasks_dedupe`, `idx_pending_tasks_error_class`, `idx_pending_tasks_next_attempt` |
| 2 | Verify content_hash backfill present (some rows have non-empty content_hash) | `SELECT count(*) FILTER (WHERE content_hash <> '')` returns expected count |
| 3 | Verify application boot does not fail due to 009 | `/health` healthy; no `Migration 009 issue (non-fatal)` warning |
| 3 | Verify `kb_schema_ledger` has version row (if 010 also applied) | Ledger present; version consistent |

**Test Data:** Database with migration 009 state (O-1). Expected: 009 present; boot successful; content hash backfill present.

**Postconditions:** No regression; 009 functional; boot healthy.

---

### TC-803: Existing Feature — Error Code Compatibility

| Field | Value |
|-------|-------|
| **ID** | TC-803 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | All FSD error codes still recognized and format-correct |
| **Preconditions** | - Backward compatibility maintained; no code removals |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify all FSD §9.1 refusal codes still return correct HTTP status | Each code (KB_INGEST_FILE_PATH_REQUIRED through KB_CHUNK_ROLLBACK_NOT_SUPPORTED) returns expected status |
| 2 | Verify error envelope format unchanged | `{data: null, error: {code, message}}` consistent across all surfaces |
| 3 | Verify no previously working call now returns error (breaking change) | All previously working ingest/search calls still succeed; no breaking changes |

**Test Data:** All error code values; previously working ingest/search calls. Expected: backward compatible; all codes still work; no breaking changes.

**Postconditions:** Backward compatibility; error codes functional; no regressions.

---

### TC-804: Existing Feature — Dual-Engine Parity Preserved

| Field | Value |
|-------|-------|
| **ID** | TC-804 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | SQLite + PostgreSQL parity still holds (AC1.9) |
| **Preconditions** | - Both engines running with same corpus |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Compare chunk/vector results on both engines after any code changes | Parity preserved; same chunk count, same metadata, same semantic assertions |
| 2 | Verify no change to vector representation (SQLite BLOB vs pgvector) | Storage format consistent; no unintended changes |
| 3 | Verify migration 010 or 009 schema not inadvertently changed | Schema unchanged; constraints present; data intact |

**Test Data:** Both engines with corpus; any code changes reviewed. Expected: parity preserved; no unintended schema changes; vectors still 384-dim.

**Postconditions:** Dual-engine parity preserved; AC1.9; no regressions in schema or vector representation.

---

### TC-805: Existing Feature — Masking Still Wired and Functional

| Field | Value |
|------- | Value |
| **ID** | TC-805 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | B-19 masking still wired; PII/credentials masked before embed |
| **Preconditions** | - Masking stack operational; no unwire |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest source with PII; verify masking applied | `masking_applied: true`; 0 raw secrets in governed surfaces |
| 2 | Scan vector, search_log, cache, audit for raw secrets | 0 findings; all masked |
| 3 | Verify B-19 gate still enforced (AC1.7, AC4.3 pass) | AC1.7/AC4.3; no secret/PII findings |
| 3 | Verify no deviation unwire (F-9 accepted with reason) | F-9 deviation still documented; masking still wired |

**Test Data:** Source with PII. Expected: masking still wired; 0 raw secrets; B-19 gate functional; F-9 reason still applies.

**Postconditions:** B-19 still wired; masking functional; no regressions; F-9 reason documented.

---

### TC-806: Existing Feature — Actor Attribution Still Functional

| Field | Value |
|-------|-------|
| **ID** | TC-806 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | B-22 actor attribution still functional; every governed event attributed |
| **Preconditions** | - Actor resolver operational; no unwire |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run governed operations (INGEST, SEARCH); verify actor + project in audit | Every event has non-null actor + project_id |
| 2 | Verify sentinel actor pattern still works when explicit actor unavailable | `actor = 'system'`; `actor_source = 'sentinel'`; row persists |
| 3 | Verify AC4.8 still passes (B-22 gate) | AC4.8; every operation attributable; 0 NULL actor |
| 3 | Verify no deviation unwire (F-10 accepted with reason) | F-10 deviation still documented; actor attribution still wired |

**Test Data:** Governed operations. Expected: actor attribution functional; AC4.8 passes; F-10 reason still applies.

**Postconditions:** B-22 still functional; actor attribution; no regressions; F-10 reason documented.

---

### TC-807: Existing Feature — C2 Deploy Gate Still Operational

| Field | Value |
|-------|-------|
| **ID** | TC-807 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | C2 deploy gate still enforced; no boot auto-apply |
| **Preconditions** | - Controlled CLI gate operational; boot read-only |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Boot application; verify migration 010 NOT auto-applied at boot | No schema mutation at startup; module readiness based on ledger reconciliation |
| 2 | Verify CLI `kb:chunk:migrate:plan` exits 0 with zero writes | PLAN mode; drift report; zero DB mutation |
| 3 | Verify CLI `kb:chunk:migrate:apply` requires guards (guards set) | Exit 0 only with correct environment variables |
| 3 | Verify `/health` returns PASS only after controlled apply | Health based on ledger reconciliation; not boot-time |

**Test Data:** Boot + CLI commands. Expected: C2 gate operational; no boot auto-apply; guards required for CLI.

**Postconditions:** C2 gate still enforced; no regression; boot reconcile-only; CLI gates functional.

---

### TC-808: Existing Feature — Resource Controls Still Enforced

| Field | Value |
|-------|-------|
| **ID** | TC-808 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | BR-W1-14 resource controls still enforced (rate cap, query cap, context budget) |
| **Preconditions** | - Resource limits operational; no unwire |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Exceed rate limit; verify 429 KB_RATE_LIMITED | Rate limit still enforced; 429 response |
| 2 | Exceed query-length cap; verify 400 KB_QUERY_TOO_LONG | Cap still enforced; 400 response |
| 3 | Exceed context budget; verify truncation within budget | Budget still enforced; truncation; no overflow error |
| 3 | Verify F-10 deviation still accepted (conservative estimator) | Conservative estimator still wired; token_count ≤ 512 safe |

**Test Data:** Resource limit tests. Expected: controls still enforced; F-10 deviation still accepted; conservative estimator wired.

**Postconditions:** Resource controls still enforced; F-10 deviation still accepted; no regressions.

---

### TC-809: Existing Feature — Dual-Engine Parity Still Holds

| Field | Value |
|-------|-------|
| **ID** | TC-809 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | AC1.9 dual-engine parity preserved (SQLite + PostgreSQL) |
| **Preconditions** | - Both engines running; same corpus |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run same ingest on both engines; compare results | Parity preserved; same chunk count, metadata, semantic assertions |
| 2 | Verify vector representation: SQLite BLOB vs pgvector(384) | Storage format consistent; no changes |
| 3 | Verify no regression in token_count constraint (≤ 512) | All chunks on both engines have token_count ≤ 512 |
| 3 | Verify no regression in model/dimension uniformity | 1 model; 384 dimensions on both engines |

**Test Data:** Both engines; corpus comparison. Expected: parity preserved; no regressions in constraints or representation.

**Postconditions:** AC1.9 preserved; dual-engine parity; no regressions in constraints or representation.

---

### TC-810: D44 Artifact Set — All Documents Present and Valid

| Field | Value |
|-------|-------|
| **ID** | TC-810 |
| **Priority** | High |
| **Type** | Regression |
| **Requirement** | D44 wave 1 artifact set: BRD + FSD + TDD + STP + STC + RTM + TEST-REPORT + DPG + RLN + SECURITY-REVIEW + SECURITY-ASSESSMENT + STATUS.json + RUN-LOG.md |
| **Preconditions** | - All documents generated and present in `documents/SA4E-460/` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify `documents/SA4E-460/STP.md` exists and is valid Markdown | File exists; readable; follows template; STP-ingest KB |
| 2 | Verify `documents/SA4E-460/STC.md` exists and has test cases | File exists; 135 test cases; STC-ingest KB |
| 3 | Verify `documents/SA4E-460/RTM.md` exists and has RTM matrix | File exists; RTM complete; 100% coverage; RTM-ingest KB |
| 4 | Verify `documents/SA4E-460/TEST-REPORT.md` exists and has results | File exists; metrics populated; TEST-REPORT-ingest KB |
| 5 | Verify `documents/SA4E-460/STATUS.json` exists and wave status | File exists; wave status IN_PROGRESS or appropriate; STATUS-ingest KB |
| 6 | Verify `documents/SA4E-459/DPG.md` and `RLN.md` exist (shared epic) | Files exist from SA4E-459; DPG/RLN referenced in D44 |
| 7 | Verify `documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md` exists (minor findings) | File exists; B-1..B-33 documented; MINOR-ingest KB |
| 8 | Report D44 dossier completeness status | All artifacts present; SM sign-off ready; Jira close-out prepared |

**Test Data:** File system check; all document paths. Expected: all D44 artifacts present; SM sign-off ready; Jira close-out prepared.

**Postconditions:** D44 artifact set complete; all documents validated; SM sign-off; Jira close-out; Wave 1 ready for Phase 6 gate.

---

## Addendum 2026-12-24 — test case đã thực thi (SA4E-459 Wave D, HEAD `d4ea1cef`)
| Test file | Mức | Kết quả 2026-12-24 |
|---|---|---|
| `chunking/__tests__/KbChunkingService.test.ts` | UT/IT | Passed |
| `page-markers.test.ts` | UT/IT | Passed |
| `GovernedChunkIngest.test.ts` | UT/IT | Passed |
| `GovernedChunkIngest.idempotent.test.ts` | UT/IT | Passed |
| `GovernedChunkIngest.idempotent-pg.test.ts (PG)` | UT/IT/PG parity | Passed |
| `BR16-write-path-stamp-pg.test.ts (PG)` | UT/IT/PG parity | Passed |
| `masking/__tests__/ContentMasker.overlap.test.ts` | UT/IT | Passed |
| `llm-initializer.ac15.test.ts` | UT/IT | Passed |
| `embedding-availability.ac15.test.ts` | UT/IT | Passed |

