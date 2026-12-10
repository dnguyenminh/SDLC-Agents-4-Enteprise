# Software Test Cases (STC)

## Code Intelligence Platform — SA4E-449: Workspace Indexing: sync race + 36 file fetch failed + thiếu trạng thái file

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-449 |
| Title | Workspace Indexing: sync race + 36 file fetch failed + thiếu trạng thái file |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-09 |
| Status | Draft |
| Related STP | STP-v1.0-SA4E-449.docx |
| Related FSD | FSD-v1.0-SA4E-449.docx |
| Related TDD | TDD-v1.0-SA4E-449.docx |
| Related Security Review | SECURITY-REVIEW-v1.0-SA4E-449.docx |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-09 | QA Agent | Initiate document — auto-generated from FSD use cases, business rules, and security review |

---

## Test Case Summary

| Category | ID Range | Count | Priority |
|----------|----------|-------|----------|
| Functional — Happy Path | TC-001 to TC-025 | 25 | High |
| Functional — Alternative Flows | TC-101 to TC-115 | 15 | High |
| Functional — Exception/Error Flows | TC-201 to TC-225 | 25 | High |
| Business Rule Validation | TC-301 to TC-310 | 10 | High |
| Boundary & Negative Testing | TC-401 to TC-420 | 20 | Medium |
| UI/UX Testing | TC-501 to TC-508 | 8 | Medium |
| Non-Functional (Performance, Security) | TC-601 to TC-622 | 22 | Medium |
| Integration Testing | TC-701 to TC-718 | 18 | High |
| Regression Testing | TC-801 to TC-815 | 15 | Medium |
| **Total** | | **158** | |

---

## 1. Functional Test Cases — Happy Path

### TC-001: Full Indexing Pipeline — Race Condition Fixed

| Field | Value |
|-------|-------|
| **ID** | TC-001 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-001, Story #1, BR-01, BR-06, BR-10 |
| **Preconditions** | Backend running, test project "proj-test-001" exists with 100+ TypeScript files, user authenticated with JWT |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Extension triggers `runCodeIndexing` — uploads all files in batches via `POST /api/index/source` | All batches return 200 with `written` count matching batch size |
| 2 | Extension calls `triggerFullIndex` via `POST /api/index/full` | Returns 200 with `operationId` (e.g., "idx-abc123") and `status: "running"` |
| 3 | Extension polls `GET /api/index/progress` every 3 seconds | Returns progress with `status: "running"`, increasing `current` and `percentage` |
| 4 | Backend completes indexing (all files processed) | `GET /api/index/progress` returns `status: "idle"`, `phase: "complete"`, `percentage: 100`, `files_pending: 0` |
| 5 | Extension calls `syncCodeSymbols` → `mem_sync_code` MCP tool | Returns structured result: `{ "status": "completed", "symbolCount": N, "symbols": [...] }` with N > 0 |
| 6 | Extension Output panel displays | `✅ Code symbol sync: N symbols synchronized` (no misleading message) |
| 7 | Verify per-file status in DB | All files show `status: "SYNCED"`, `syncedAt` populated, temp files deleted |

**Test Data:** Test workspace with 100+ TS files in `documents/SA4E-449/test-data/workspace-happy/`

**Postconditions:** Index operation marked complete, all files SYNCED, temp directory empty for this project

---

### TC-002: Per-File Status — Happy Path Transitions

| Field | Value |
|-------|-------|
| **ID** | TC-002 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-002, Story #2, BR-02, BR-03, BR-07 |
| **Preconditions** | Clean database, test project "proj-test-002", files uploaded but not indexed |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upload 10 files via `POST /api/index/source` | DB `index_file_status` has 10 rows with `status: "PENDING"`, `checksum` populated, `attempts: 0` |
| 2 | Trigger full index `POST /api/index/full` | Index worker starts processing |
| 3 | Wait for indexing to complete | DB shows all 10 files: `status: "INDEXED"`, `indexedAt` populated, temp files deleted |
| 4 | Trigger sync via `mem_sync_code` | DB shows all 10 files: `status: "SYNCED"`, `syncedAt` populated |
| 5 | Query `GET /api/index/file-status?projectId=proj-test-002` | Returns all 10 files with correct status progression timestamps |

**Test Data:** 10 simple TypeScript files with classes/interfaces

**Postconditions:** Complete status lifecycle verified, temp files cleaned up

---

### TC-003: 36 Previously Failing Files — Now Index Successfully

| Field | Value |
|-------|-------|
| **ID** | TC-003 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-003, Story #3 |
| **Preconditions** | Backend with fix for Status 0 root cause deployed, test workspace contains the 36 problematic files (from batches 175 & 229) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upload workspace containing the 36 problematic files | All files accepted, no "fetch failed | Status: 0" errors in Output panel |
| 2 | Trigger full index and wait for completion | All 36 files reach `status: "INDEXED"` (not FAILED) |
| 3 | Verify per-file status for the 36 files | `GET /api/index/file-status?projectId=...&status=FAILED` returns 0 for these files |
| 4 | Trigger sync | Sync completes successfully with symbols from these files |
| 5 | Check backend logs | No uncaught exceptions, no socket errors at batches 175/229 |

**Test Data:** The exact 36 files from `extension/src/test/svelte-shim/compiler/` and similar vendor/test directories

**Postconditions:** 36 files indexed successfully, no Status 0 errors, root cause fixed

---

### TC-004: Temp File Cleanup After Successful Indexing

| Field | Value |
|-------|-------|
| **ID** | TC-004 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-004, Story #4, BR-03 |
| **Preconditions** | Test project "proj-test-004", temp directory `indexTempDir/user-001/proj-test-004/source/` exists |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upload 50 files, trigger full index, wait for completion | Temp directory contains 50 files during indexing |
| 2 | Verify after each file reaches INDEXED | Corresponding temp file deleted immediately (transactional with status update) |
| 3 | After all files INDEXED and SYNCED | Temp directory `indexTempDir/user-001/proj-test-004/source/` is empty |
| 4 | Run second indexing of unchanged project | 0 files uploaded (checksum match), 0 temp files created |

**Test Data:** 50 TypeScript files of varying sizes

**Postconditions:** Zero temp file leakage, idempotent re-indexing produces no temp files

---

### TC-005: Accurate Status Reporting — 0 Symbols Case

| Field | Value |
|-------|-------|
| **ID** | TC-005 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-005, Story #5, BR-06 |
| **Preconditions** | Project with only plain text files (no TypeScript/Java/Pega classes), indexing complete |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upload workspace with only .txt/.md files, complete indexing | Index completes, `indexedFiles > 0` but no symbols extracted |
| 2 | Call `mem_sync_code` MCP tool | Returns `{ "status": "completed", "symbolCount": 0, "reason": "No TypeScript/Java/Pega classes or interfaces found in indexed files" }` |
| 3 | Extension Output panel displays | `⚠️ Sync completed but 0 symbols found: No TypeScript/Java/Pega classes or interfaces found in indexed files` |
| 4 | Verify NO misleading ✅ message | Output does NOT contain `✅ Code symbol sync: ... "No code symbols found to sync."` |

**Test Data:** Workspace with only README.md, package.json, .txt files

**Postconditions:** Clear actionable message guides user to check file types/ignore rules

---

### TC-006: File-Level Retry — Failed Files Retried Individually

| Field | Value |
|-------|-------|
| **ID** | TC-006 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-002, BR-04, BR-09 |
| **Preconditions** | Project with 5 files that will fail indexing (malformed syntax), max retries = 5 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upload files including 5 with syntax errors, trigger index | 5 files reach `status: "FAILED"`, `attempts: 1`, `lastError` populated with parse error |
| 2 | Call `POST /api/index/retry-failed` | 5 files reset to `status: "PENDING"`, `attempts` unchanged |
| 3 | Trigger index again (or wait for worker) | Files reprocessed, `attempts` increments on each failure |
| 4 | After 5 failures | Files stay `FAILED` with `attempts: 5`, no more retries attempted |
| 5 | Fix one file content, call retry | That file transitions to `INDEXED` (checksum changed → new PENDING row) |

**Test Data:** 5 TypeScript files with deliberate syntax errors

**Postconditions:** Retry logic respects max attempts, only failed files retried (not full re-scan)

---

### TC-007: Extension Reload — Status Persists Across Restart

| Field | Value |
|-------|-------|
| **ID** | TC-007 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-002 AF-2, BR-02 |
| **Preconditions** | Project with 20 files at various statuses (PENDING, INDEXED, FAILED, SYNCED) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify DB has correct per-file statuses | 20 rows with mixed statuses |
| 2 | Reload VS Code Extension (Developer: Reload Window) | Extension restarts |
| 3 | Extension queries `GET /api/index/file-status?projectId=...` on startup | Returns all 20 files with correct persisted statuses |
| 4 | Output panel displays | Correct emoji status for each file: `✅ INDEXED`, `❌ FAILED (reason)`, `⏳ PENDING`, `🔄 SYNCED` |
| 5 | Trigger retry for FAILED files | Works correctly — statuses survive reload |

**Test Data:** Mixed status files from previous test runs

**Postconditions:** Zero data loss on extension reload, UI accurately reflects DB state

---

### TC-008: Polling Timeout Handling (10 Minutes)

| Field | Value |
|-------|-------|
| **ID** | TC-008 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-001 AF-1, BR-10 |
| **Preconditions** | Backend with artificially slow indexing (or mocked delay > 10 min), test project |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger full index on large project | Returns operationToken |
| 2 | Extension polls every 3 seconds | Continues polling, shows `⏳ Waiting for index to complete...` |
| 3 | After 10 minutes (200 polls × 3s) without `status: idle` | Extension throws `IndexPollTimeoutError` |
| 4 | Output panel displays | `⚠️ Index polling timed out. Index may still be running. Run sync manually.` |
| 5 | Sync does NOT auto-execute | `runSyncIndexing` not called |
| 6 | User can manually trigger sync via command palette | Manual sync works if index eventually completes |

**Test Data:** Large project or mocked slow indexer

**Postconditions:** Timeout handled gracefully, no false sync, manual override available

---

### TC-009: Network Error During Polling — Retry with Backoff

| Field | Value |
|-------|-------|
| **ID** | TC-009 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-001 AF-3 |
| **Preconditions** | Backend running, network interceptor to simulate failures |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Start polling for index progress | Normal polling begins |
| 2 | Simulate network failure (connection reset) on poll #1 | Extension catches error, waits 2s, retries (poll #2) |
| 3 | Simulate network failure on poll #2 | Extension waits 4s, retries (poll #3) |
| 4 | Simulate network failure on poll #3 | Extension waits 8s, retries (poll #4) |
| 5 | Poll #4 succeeds | Polling continues normally |
| 6 | If all 3 retries fail | Treat as timeout (AF-1), show timeout warning |

**Test Data:** Network chaos proxy or mock fetch rejection

**Postconditions:** Exponential backoff (2s, 4s, 8s) verified, no immediate timeout on transient errors

---

### TC-010: Backend Error Status During Indexing

| Field | Value |
|-------|-------|
| **ID** | TC-010 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-001 AF-2 |
| **Preconditions** | Backend configured to return error status (e.g., DB connection failure during indexing) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger full index | Returns operationToken |
| 2 | Backend encounters error, sets operation status to `error` with message | `GET /api/index/progress` returns `status: "error"`, `error: { message: "..." }` |
| 3 | Extension receives error status | Stops polling immediately |
| 4 | Output panel displays | `❌ Index failed: {errorMessage}` |
| 5 | Sync does NOT execute | `runSyncIndexing` not called |

**Test Data:** Simulated DB failure during indexing

**Postconditions:** Error propagation works, no sync on failed index

---

### TC-011: Pega Project Path — Sync Without Polling (Unchanged)

| Field | Value |
|-------|-------|
| **ID** | TC-011 |
| **Priority** | Medium |
| **Type** | Functional — Regression |
| **Requirement** | UC-001 (else branch), Story #1 (Pega path unchanged) |
| **Preconditions** | Pega project (isPegaProject = true), options.sync = true |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Extension runs indexing with `isPegaProject = true` | Code path skips polling (lines 900-902 in FSD pseudocode) |
| 2 | Directly calls `runSyncIndexing` | Pega sync executes without waiting for code index |
| 3 | Verify no regression in Pega sync | Pega symbols synced correctly |

**Test Data:** Pega project workspace

**Postconditions:** Pega indexing path unaffected by code indexing changes

---

### TC-012: Checksum Validation — Prevents Stale Retries

| Field | Value |
|-------|-------|
| **ID** | TC-012 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-002, BR-07, UC-002 AF-3 |
| **Preconditions** | File previously FAILED with checksum "abc123", file content since changed to checksum "def456" |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `POST /api/index/retry-failed` for the file | File status reset to PENDING |
| 2 | Index worker picks up file | Validates current file checksum against stored checksum |
| 3 | Checksums differ ("abc123" vs "def456") | Treats as new file: inserts new PENDING row with new checksum |
| 4 | Old FAILED row preserved | Original FAILED row remains for audit (different checksum) |

**Test Data:** File modified after initial failure

**Postconditions:** Checksum validation prevents stale retry, audit trail preserved

---

### TC-013: SYNCED Status Is Terminal

| Field | Value |
|-------|-------|
| **ID** | TC-013 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-002, BR-08 |
| **Preconditions** | File with `status: "SYNCED"`, `syncedAt` populated |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Attempt to upload same file again (same checksum) | ChecksumService detects match, skips upload |
| 2 | Attempt to force re-index via retry endpoint | File not eligible (status = SYNCED, not FAILED) |
| 3 | Only way to re-process: change file content (new checksum) | New upload creates new PENDING row with new checksum |

**Test Data:** Already synced file

**Postconditions:** SYNCED is terminal state, no transitions back to PENDING

---

### TC-014: Summary Display — Correct Counts

| Field | Value |
|-------|-------|
| **ID** | TC-014 |
| **Priority** | Medium |
| **Type** | Functional |
| **Requirement** | UC-002, Story #2 AC-9 |
| **Preconditions** | Project with known counts: 4500 INDEXED, 36 FAILED, 0 PENDING, 4500 SYNCED |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Query `GET /api/index/file-status?projectId=...` | Returns summary: `{ "PENDING": 0, "INDEXING": 0, "INDEXED": 4500, "FAILED": 36, "SYNCED": 4500 }` |
| 2 | Extension Output panel summary line | `✅ Indexed: 4500 | ❌ Failed: 36 (with reasons) | ⏳ Pending: 0` |

**Test Data:** Mixed status project

**Postconditions:** Summary matches DB counts exactly

---

### TC-015: Ignore Rules — Vendor/Test Directories Excluded

| Field | Value |
|-------|-------|
| **ID** | TC-015 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-003 H3, Story #3 |
| **Preconditions** | Workspace with files in `extension/src/test/svelte-shim/compiler/` and `node_modules/` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run full workspace indexing | Files in ignored directories (test, vendor, node_modules) NOT uploaded |
| 2 | Verify upload batch count | Total uploaded files excludes ignored paths |
| 3 | 36 previously failing files (in test dirs) | Not present in upload — no Status 0 errors |
| 4 | Ignore rules in `api-index-scope.ts` / `api-index-paths.ts` | Correctly exclude test/vendor directories |

**Test Data:** Workspace with test/vendor directories

**Postconditions:** Ignore rules prevent problematic files from entering pipeline

---

### TC-016: Index Progress — Checksum Stats Accuracy

| Field | Value |
|-------|-------|
| **ID** | TC-016 |
| **Priority** | Medium |
| **Type** | Functional |
| **Requirement** | FSD 3.3.3, UC-001 |
| **Preconditions** | Project with 5000 files, 3000 unchanged (checksum match), 2000 new/changed |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger full index | Indexing starts |
| 2 | Poll progress during indexing | `checksumStats` shows: `files_skipped: 3000`, `files_processed: X`, `files_pending: 2000-X` |
| 3 | At completion | `files_skipped: 3000`, `files_processed: 2000`, `files_pending: 0` |

**Test Data:** Mixed unchanged/changed files

**Postconditions:** Checksum stats accurately reflect skip/process counts

---

### TC-017: Cancel Previous Operation on New Index Trigger

| Field | Value |
|-------|-------|
| **ID** | TC-017 |
| **Priority** | Medium |
| **Type** | Functional |
| **Requirement** | FSD 3.4.2 Implementation Notes (BR-11 from TDD) |
| **Preconditions** | Index operation already running for project |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger full index (operation A) | Returns operationId A, status running |
| 2 | Immediately trigger full index again (operation B) | Returns operationId B, `cancelledPrevious: true` |
| 3 | Operation A is cancelled | Operation A status → cancelled, worker stops |
| 4 | Operation B proceeds normally | Completes successfully |

**Test Data:** Rapid double-trigger

**Postconditions:** Auto-cancel prevents concurrent indexing conflicts

---

### TC-018: Backpressure Handling — 429 on Overload

| Field | Value |
|-------|-------|
| **ID** | TC-018 |
| **Priority** | Medium |
| **Type** | Functional |
| **Requirement** | FSD 3.4.1 Error Codes (429) |
| **Preconditions** | Backend configured with low concurrency limit (e.g., max 2), 5 concurrent upload requests |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Send 5 concurrent `POST /api/index/source` requests | First 2 accepted (200), next 3 return 429 with `retryAfter` |
| 2 | Client respects `retryAfter` and retries | Retried requests eventually succeed |
| 3 | Extension implements backoff | No request storms |

**Test Data:** Concurrent upload simulation

**Postconditions:** Backpressure protects backend, client handles 429 correctly

---

### TC-019: File Upload — Path Traversal Prevention

| Field | Value |
|-------|-------|
| **ID** | TC-019 |
| **Priority** | High |
| **Type** | Functional + Security |
| **Requirement** | FSD 3.4.1 Implementation Notes, SEC-01, SEC-02, SEC-10, INPUT-01 |
| **Preconditions** | Authenticated user, malicious file paths in upload batch |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upload file with path `../../../etc/passwd` | 400 Bad Request, no file written outside temp dir |
| 2 | Upload file with path `..\..\windows\system32\config\sam` | 400 Bad Request |
| 3 | Upload file with null byte `test.ts\0.exe` | 400 Bad Request |
| 4 | Upload file with symlink pointing outside temp dir | 400 Bad Request or safe resolution |
| 5 | Verify temp directory | No files outside `{indexTempDir}/{userId}/{projectId}/source/` |

**Test Data:** Malicious path payloads

**Postconditions:** Path traversal completely blocked, temp dir isolation maintained

---

### TC-020: File Upload — Per-File Size Limit (512KB)

| Field | Value |
|-------|-------|
| **ID** | TC-020 |
| **Priority** | High |
| **Type** | Functional + Security |
| **Requirement** | FSD 3.4.1, SEC-03, INPUT-04 |
| **Preconditions** | Authenticated user, various file sizes |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upload 100KB file | 200 OK, file written |
| 2 | Upload 512KB file (exact limit) | 200 OK |
| 3 | Upload 513KB file (1 byte over) | 413 Payload Too Large, `error: "FILE_TOO_LARGE"` |
| 4 | Upload 10MB file | 413 Payload Too Large |
| 5 | Batch with mixed sizes (some over limit) | Over-limit files rejected with 413, others accepted |

**Test Data:** Files at boundary sizes

**Postconditions:** Per-file limit enforced, not just batch limit

---

### TC-021: File Upload — Content-Type Enforcement

| Field | Value |
|-------|-------|
| **ID** | TC-021 |
| **Priority** | Low |
| **Type** | Functional + Security |
| **Requirement** | SEC-03, INPUT-05 |
| **Preconditions** | Authenticated user |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Send `POST /api/index/source` with `Content-Type: text/plain` | 415 Unsupported Media Type or 400 Bad Request |
| 2 | Send with `Content-Type: application/json` | 200 OK |

**Test Data:** Invalid content types

**Postconditions:** Content-type validation prevents confusion attacks

---

### TC-022: Authentication — Missing JWT Returns 401

| Field | Value |
|-------|-------|
| **ID** | TC-022 |
| **Priority** | High |
| **Type** | Functional + Security |
| **Requirement** | FSD 5.1.1, AUTH-01, AUTH-02, SEC-04 |
| **Preconditions** | No Authorization header |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `POST /api/index/source` without JWT | 401 Unauthorized |
| 2 | Call `GET /api/index/progress` without JWT | 401 Unauthorized |
| 3 | Call `GET /api/index/file-status` without JWT | 401 Unauthorized |
| 4 | Call `POST /api/index/retry-failed` without JWT | 401 Unauthorized |
| 5 | Call `POST /mcp` (mem_sync_code) without JWT | 401 Unauthorized |

**Test Data:** Unauthenticated requests

**Postconditions:** All endpoints enforce authentication

---

### TC-023: Authorization — Project Isolation (BOLA Prevention)

| Field | Value |
|-------|-------|
| **ID** | TC-023 |
| **Priority** | High |
| **Type** | Functional + Security |
| **Requirement** | FSD 5.1.1, AUTH-03, SEC-05, SEC-06, INPUT-06 |
| **Preconditions** | User A (project-A), User B (project-B), valid JWTs for both |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | User A calls `GET /api/index/file-status?projectId=project-B` | 403 Forbidden (projectId header ≠ JWT project claim) |
| 2 | User A calls `mem_sync_code` with `__projectId: "project-B"` | Error response, no cross-project sync |
| 3 | User A calls `POST /api/index/retry-failed` with `projectId: "project-B"` | 403 Forbidden |
| 4 | User A uploads to project-B via `X-Project-Id` header mismatch | 403 Forbidden |

**Test Data:** Two users, two projects

**Postconditions:** Project isolation enforced at every endpoint

---

### TC-024: Concurrent Indexing — No Data Corruption

| Field | Value |
|-------|-------|
| **ID** | TC-024 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | UC-001, UC-002, BR-01, BR-02 |
| **Preconditions** | Two extension instances (User A, User B) same project, simultaneous indexing |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | User A triggers indexing | Operation A starts |
| 2 | User B triggers indexing (same project) | Operation B cancels A (per TC-017), B proceeds |
| 3 | Both complete | No duplicate file status rows, no temp file conflicts |
| 4 | Per-file statuses consistent | Final state reflects last completed operation |

**Test Data:** Two authenticated sessions, same project

**Postconditions:** Concurrency handled via auto-cancel, no corruption

---

### TC-025: End-to-End — Large Workspace (5000+ Files)

| Field | Value |
|-------|-------|
| **ID** | TC-025 |
| **Priority** | High |
| **Type** | E2E-API + E2E-UI |
| **Requirement** | All Stories, Performance NFRs |
| **Preconditions** | Large test workspace (5000+ TS files), backend with production-like config |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger full workspace indexing via Extension UI | Upload batches complete, full index triggered |
| 2 | Monitor progress polling | Updates every 3s, percentage increases smoothly |
| 3 | Index completes within reasonable time | < 5 minutes for 5000 files (NFR) |
| 4 | Sync executes automatically after index | Structured response, symbols synced |
| 5 | Output panel shows summary | `✅ Indexed: 4800 | ❌ Failed: 20 (with reasons) | ⏳ Pending: 0` |
| 6 | Temp directory cleaned up | Zero orphaned temp files |
| 7 | Per-file status query returns all 5000+ | Pagination works (limit/offset) |

**Test Data:** Large workspace from `documents/SA4E-449/test-data/workspace-large/`

**Postconditions:** Scalability verified, all components work together under load

---

## 2. Functional Test Cases — Alternative Flows

### TC-101: UC-001 AF-1 — Polling Timeout

| Field | Value |
|-------|-------|
| **ID** | TC-101 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-001 AF-1 |
| **Preconditions** | Backend index artificially delayed > 10 minutes |

**Test Steps:** (Same as TC-008, documented as alternative flow)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Polling reaches 200 attempts (10 min) | Timeout error thrown |
| 2 | Extension displays timeout warning | `⚠️ Index polling timed out...` |
| 3 | Sync not auto-executed | Manual sync available |

**Test Data:** Slow index mock

**Postconditions:** Graceful timeout handling

---

### TC-102: UC-001 AF-2 — Backend Error Status

| Field | Value |
|-------|-------|
| **ID** | TC-102 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-001 AF-2 |
| **Preconditions** | Backend returns error during indexing |

**Test Steps:** (Same as TC-010)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Progress returns `status: "error"` | Extension stops polling |
| 2 | Displays `❌ Index failed: {message}` | No sync executed |

---

### TC-103: UC-001 AF-3 — Network Error with Backoff

| Field | Value |
|-------|-------|
| **ID** | TC-103 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-001 AF-3 |
| **Preconditions** | Transient network failures during polling |

**Test Steps:** (Same as TC-009)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | 3 retries with 2s/4s/8s backoff | Then timeout if still failing |

---

### TC-104: UC-002 AF-1 — Retry Logic (Failed Files Only)

| Field | Value |
|-------|-------|
| **ID** | TC-104 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-002 AF-1, BR-04, BR-09 |
| **Preconditions** | 10 files: 3 FAILED (attempts < 5), 7 INDEXED |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `POST /api/index/retry-failed` | Only 3 FAILED files reset to PENDING |
| 2 | 7 INDEXED files unaffected | Status unchanged, not re-processed |
| 3 | Retry processes only the 3 | Full re-scan NOT performed |

**Test Data:** Mixed status files

**Postconditions:** Retry targets only failed files

---

### TC-105: UC-002 AF-2 — Extension Reload Recovery

| Field | Value |
|-------|-------|
| **ID** | TC-105 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-002 AF-2 |
| **Preconditions** | Extension mid-indexing, reload triggered |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Extension reloads during indexing | DB statuses preserved |
| 2 | On restart, extension queries file-status | Recovers UI state from DB |
| 3 | Can continue monitoring or retry | No data loss |

---

### TC-106: UC-002 AF-3 — Checksum Mismatch on Retry

| Field | Value |
|-------|-------|
| **ID** | TC-106 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-002 AF-3, BR-07 |
| **Preconditions** | File FAILED with checksum A, file modified to checksum B |

**Test Steps:** (Same as TC-012)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Retry triggered | New PENDING row with checksum B |
| 2 | Old FAILED row (checksum A) preserved | Audit trail maintained |

---

### TC-107: UC-003 AF-1 — Time-boxed Diagnosis Workaround

| Field | Value |
|-------|-------|
| **ID** | TC-107 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-003 AF-1 |
| **Preconditions** | Root cause not found in 2 days, ignore-rule workaround implemented |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ignore rules updated to exclude problematic directories | 36 files no longer uploaded |
| 2 | Indexing completes without Status 0 errors | 100% success for remaining files |
| 3 | Workaround documented with clear reason | Technical debt tracked for proper fix |

---

### TC-108: UC-003 AF-2 — Explicit Exclusion with Reason

| Field | Value |
|-------|-------|
| **ID** | TC-108 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-003 AF-2 |
| **Preconditions** | Files fundamentally cannot be indexed (binary, corrupted, unsupported) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Handler detects unsupported file | Returns 422 `{ error: "UNSUPPORTED_FILE", reason: "Binary file not supported" }` |
| 2 | File status marked `FAILED` with reason | Not silently dropped |
| 3 | Extension displays specific reason | `❌ FAILED: path/file.bin — Binary file not supported (attempt 1/5)` |

---

### TC-109: UC-004 — Startup Orphan Cleanup

| Field | Value |
|-------|-------|
| **ID** | TC-109 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-004, Story #4 |
| **Preconditions** | Orphaned temp files from crashed indexing (no DB status rows) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Backend starts up | `checksumService.cleanupDeleted` runs |
| 2 | Orphaned temp files detected (no PENDING/INDEXING status) | Deleted from filesystem |
| 3 | Temp directory clean | No leftover files from previous runs |

---

### TC-110: UC-005 — Index Still Running During Sync Call

| Field | Value |
|-------|-------|
| **ID** | TC-110 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-005, FSD 3.3.2 (status: 'indexing') |
| **Preconditions** | `mem_sync_code` called while index operation still `running` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_sync_code` before index completes | Returns `{ "status": "indexing", "pending": N }` |
| 2 | Extension displays | `⏳ Index still running, N files pending. Sync skipped.` |
| 3 | No symbols synced | KB unchanged |

---

### TC-111: UC-005 — Sync Error Handling

| Field | Value |
|-------|-------|
| **ID** | TC-111 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-005, FSD 3.4.6 Error Response |
| **Preconditions** | `queryLayer` unavailable (indexer not initialized) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_sync_code` | Returns MCP error: `{ "error": { "code": -32603, "message": "Internal error", "data": { "details": "QueryLayer not available", "action": "Wait for indexing to complete" } } }` |
| 2 | Extension handles gracefully | Displays actionable error |

---

### TC-112: Batch Upload — Partial Failure Handling

| Field | Value |
|-------|-------|
| **ID** | TC-112 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | FSD 3.4.1, file-level retry |
| **Preconditions** | Batch of 20 files, 3 fail (disk full, permission, corrupt) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upload batch | Response: `written: 17, rejected: 3, rejectedReasons: [...]` |
| 2 | Failed files queued for retry | Retried up to 5 rounds with exponential backoff |
| 3 | After max retries | Files marked FAILED in DB with reasons |

---

### TC-113: Progress Polling — Phase Transitions

| Field | Value |
|-------|-------|
| **ID** | TC-113 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | FSD 3.3.3, TDD Section 6.1 |
| **Preconditions** | Indexing in progress |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Poll during scanning phase | `phase: "scanning", current: 0, total: 0` → then `total: fileCount` |
| 2 | Poll during indexing phase | `phase: "indexing", current: X, total: fileCount, currentFile: "..."` |
| 3 | Poll during resolving phase | `phase: "resolving", current: 0, total: 0` |
| 4 | Poll at complete | `phase: "complete", current: fileCount, total: fileCount` |

---

### TC-114: Retry Failed — Specific File IDs

| Field | Value |
|-------|-------|
| **ID** | TC-114 |
| **Priority** | Low |
| **Type** | Functional — Alternative Flow |
| **Requirement** | FSD 3.4.5 |
| **Preconditions** | Multiple FAILED files, user wants to retry only specific ones |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `POST /api/index/retry-failed` with `fileIds: ["id1", "id2"]` | Only those 2 files reset to PENDING |
| 2 | Other FAILED files unchanged | Not retried |

---

### TC-115: Pega Project — Sync Path Unchanged

| Field | Value |
|-------|-------|
| **ID** | TC-115 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow / Regression |
| **Requirement** | UC-001 else branch (FSD pseudocode lines 900-902) |
| **Preconditions** | Pega project, `options.sync = true` |

**Test Steps:** (Same as TC-011)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Extension skips polling for Pega | Direct sync call |
| 2 | Pega sync works as before | No regression |

---

## 3. Functional Test Cases — Exception/Error Flows

### TC-201: Upload — Invalid JSON Payload

| Field | Value |
|-------|-------|
| **ID** | TC-201 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD 3.4.1 Error Codes (400), NG-001 |
| **Preconditions** | Authenticated user |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Send `POST /api/index/source` with missing `files` array | 400 Bad Request, `error: "Missing files array"` |
| 2 | Send with `files` not an array | 400 Bad Request |
| 3 | Send with file missing `path` or `content` | 400 Bad Request |

---

### TC-202: Upload — Unauthorized (401)

| Field | Value |
|-------|-------|
| **ID** | TC-202 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD 3.4.1 Error Codes (401), NG-002 |
| **Preconditions** | No/invalid JWT |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call without Authorization header | 401 Unauthorized |
| 2 | Call with expired JWT | 401 Unauthorized |
| 3 | Call with malformed JWT | 401 Unauthorized |

---

### TC-203: Upload — Backpressure (429)

| Field | Value |
|-------|-------|
| **ID** | TC-203 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD 3.4.1 Error Codes (429), NG-003 |
| **Preconditions** | Backend at max concurrent requests |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Send request when backend busy | 429 Too Many Requests, `retryAfter` provided |
| 2 | Client retries after `retryAfter` | Eventually succeeds |

---

### TC-204: Upload — Internal Server Error (500)

| Field | Value |
|-------|-------|
| **ID** | TC-204 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD 3.4.1 Error Codes (500), NG-004 |
| **Preconditions** | Simulated disk full / permission error |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger disk full condition | 500 Internal Server Error, structured error response |
| 2 | Error response has `error`, `details`, `action` fields | No stack trace in production (ERR-01) |

---

### TC-205: Trigger Full Index — Not Ready (503)

| Field | Value |
|-------|-------|
| **ID** | TC-205 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD 3.4.2 Error Codes (503), NG-005 |
| **Preconditions** | Indexing engine initializing |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `POST /api/index/full` during init | 503 Service Unavailable, `action: "Retry after a short delay"` |

---

### TC-206: Progress Poll — Unauthorized (401)

| Field | Value |
|-------|-------|
| **ID** | TC-206 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD 3.4.3 Error Codes (401) |
| **Preconditions** | No JWT |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `GET /api/index/progress` without auth | 401 Unauthorized |

---

### TC-207: Progress Poll — Module Not Ready (503)

| Field | Value |
|-------|-------|
| **ID** | TC-207 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD 3.4.3 Error Codes (503) |
| **Preconditions** | Code intelligence module not initialized |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Poll before module ready | 503 Service Unavailable |

---

### TC-208: File Status Query — Missing ProjectId (400)

| Field | Value |
|-------|-------|
| **ID** | TC-208 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD 3.4.4 Error Codes (400) |
| **Preconditions** | Authenticated user |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `GET /api/index/file-status` without projectId | 400 Bad Request |

---

### TC-209: File Status Query — Unauthorized (401)

| Field | Value |
|-------|-------|
| **ID** | TC-209 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD 3.4.4 Error Codes (401), AUTH-01 |
| **Preconditions** | No JWT |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call without auth | 401 Unauthorized |

---

### TC-210: File Status Query — Database Error (500)

| Field | Value |
|-------|-------|
| **ID** | TC-210 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD 3.4.4 Error Codes (500) |
| **Preconditions** | DB connection failure |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Simulate DB down | 500 Internal Server Error, sanitized (ERR-01) |

---

### TC-211: Retry Failed — Unauthorized (401)

| Field | Value |
|-------|-------|
| **ID** | TC-211 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD 3.4.5, AUTH-02 |
| **Preconditions** | No JWT |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call without auth | 401 Unauthorized |

---

### TC-212: Retry Failed — Project Mismatch (403)

| Field | Value |
|-------|-------|
| **ID** | TC-212 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD 3.4.5, INPUT-06, SEC-05 |
| **Preconditions** | User A JWT, projectId = project-B in body |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call with mismatched projectId | 403 Forbidden |

---

### TC-213: Sync Code — QueryLayer Unavailable

| Field | Value |
|-------|-------|
| **ID** | TC-213 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | FSD 3.4.6 Error Response, NG-006 |
| **Preconditions** | Indexer not initialized, `queryLayer` undefined |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_sync_code` | MCP error response with `code: -32603`, sanitized data (ERR-05) |

---

### TC-214: Sync Code — Project Mismatch (AUTH-03)

| Field | Value |
|-------|-------|
| **ID** | TC-214 |
| **Priority** | High |
| **Type** | Functional — Exception Flow + Security |
| **Requirement** | FSD 3.4.6, AUTH-03, SEC-06 |
| **Preconditions** | User A JWT, `__projectId: "project-B"` in args |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call with mismatched projectId | Error: `Project ID mismatch: cannot sync symbols for different project` |

---

### TC-215: Sync Code — Invalid MCP Arguments (INPUT-03)

| Field | Value |
|-------|-------|
| **ID** | TC-215 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow + Security |
| **Requirement** | SEC-07, INPUT-03 |
| **Preconditions** | Valid auth |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call with `limit: -1` | Zod validation error, structured response |
| 2 | Call with `kind: "invalid"` | Zod validation error |
| 3 | Call with non-UUID `__projectId` | Zod validation error |

---

### TC-216: Database — Unique Constraint Violation

| Field | Value |
|-------|-------|
| **ID** | TC-216 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | TDD Section 3.4 (UK on user_id, project_id, relative_path) |
| **Preconditions** | Existing file status row |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upsert same (user, project, path) with different checksum | Updates existing row (ON CONFLICT DO UPDATE) |
| 2 | Verify checksum updated, status reset to PENDING | No duplicate row |

---

### TC-217: Database — Check Constraint Violation (Invalid Status)

| Field | Value |
|-------|-------|
| **ID** | TC-217 |
| **Priority** | Low |
| **Type** | Functional — Exception Flow |
| **Requirement** | TDD Section 3.4 (CK on status enum) |
| **Preconditions** | Direct DB insert attempt |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Insert row with `status: 'INVALID'` | DB rejects with constraint violation |

---

### TC-218: Temp File Cleanup — Permission Denied

| Field | Value |
|-------|-------|
| **ID** | TC-218 |
| **Priority** | Low |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-004, FSD 3.5.4 |
| **Preconditions** | Temp file read-only or locked |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | File reaches INDEXED, cleanup attempts unlink | Warn logged (non-fatal), status update succeeds |
| 2 | Orphaned temp file remains | Cleaned up on next startup (TC-109) |

---

### TC-219: Migration — Idempotent Re-run

| Field | Value |
|-------|-------|
| **ID** | TC-219 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | TDD Section 3.5, Migration 011 |
| **Preconditions** | Migration already applied |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run migration again | Skips gracefully: `Skip: 011-index-file-status (already applied)` |
| 2 | No errors, no duplicate tables | Idempotent |

---

### TC-220: Migration — Rollback

| Field | Value |
|-------|-------|
| **ID** | TC-220 |
| **Priority** | Low |
| **Type** | Functional — Exception Flow |
| **Requirement** | TDD Section 3.5 Rollback |
| **Preconditions** | Migration applied, need to revert |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute rollback: `DROP TABLE index_file_status` | Table removed cleanly |
| 2 | Re-apply migration | Works correctly |

---

### TC-221: Rate Limiting — Polling Endpoint (SEC-08, AUTH-04)

| Field | Value |
|-------|-------|
| **ID** | TC-221 |
| **Priority** | High |
| **Type** | Functional — Exception Flow + Security |
| **Requirement** | AUTH-04, SEC-08 |
| **Preconditions** | Rate limiter configured (e.g., 30 req/min/user) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Poll 35 times rapidly | First 30: 200 OK, Next 5: 429 Too Many Requests |
| 2 | Wait for window reset | Polling works again |

---

### TC-222: Signal Handler — Graceful Shutdown Cleanup (DATA-02)

| Field | Value |
|-------|-------|
| **ID** | TC-222 |
| **Priority** | High |
| **Type** | Functional — Exception Flow + Security |
| **Requirement** | DATA-02, SEC-09 |
| **Preconditions** | Indexing in progress, temp files exist |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Send SIGTERM to backend process | Signal handler triggers |
| 2 | Temp files for active operations cleaned up | No orphaned temp files on restart |
| 3 | Process exits cleanly | No data loss |

---

### TC-223: Error Response — No Stack Trace in Production (ERR-01, SEC-07)

| Field | Value |
|-------|-------|
| **ID** | TC-223 |
| **Priority** | High |
| **Type** | Functional — Exception Flow + Security |
| **Requirement** | ERR-01, SEC-07, DATA-03 |
| **Preconditions** | Production mode (NODE_ENV=production) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger 500 error (e.g., DB down) | Response: `{ "error": "Internal server error", "requestId": "..." }` |
| 2 | Verify NO stack trace in response | Stack trace only in logs, not HTTP response |
| 3 | Correlation ID present | `requestId` for support tracing |

---

### TC-224: Error Response — File Path Sanitization (ERR-02, SEC-12)

| Field | Value |
|-------|-------|
| **ID** | TC-224 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow + Security |
| **Requirement** | ERR-02, SEC-12 |
| **Preconditions** | Parse error on file with sensitive path |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger parse error on `/home/user/secret-project/src/auth.ts` | Error message: `Parse error at [PATH]/src/auth.ts:42` |
| 2 | Full path not leaked | Only filename + line shown |

---

### TC-225: Typed Error Codes — Client Handling (ERR-03)

| Field | Value |
|-------|-------|
| **ID** | TC-225 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | ERR-03 |
| **Preconditions** | Various error conditions |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Parse error | Response includes `error: "INDEX_PARSE_ERROR"` |
| 2 | Temp file write failed | `error: "TEMP_FILE_WRITE_FAILED"` |
| 3 | Checksum mismatch | `error: "CHECKSUM_MISMATCH"` |
| 4 | Extension displays appropriate UI per error code | User sees actionable message |

---

## 4. Business Rule Validation

### TC-301: BR-01 — Sync Waits for Index Completion

| Field | Value |
|-------|-------|
| **ID** | TC-301 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-01, UC-001 |
| **Preconditions** | Index triggered but not complete |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_sync_code` before index idle | Returns `status: "indexing"`, sync skipped |
| 2 | Call after index idle | Returns `status: "completed"` with symbols |

---

### TC-302: BR-02 — Per-File Status Persisted in Database

| Field | Value |
|-------|-------|
| **ID** | TC-302 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-02, UC-002 |
| **Preconditions** | Extension reload scenario |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create file statuses, reload extension | Statuses survive, queryable via API |

---

### TC-303: BR-03 — Temp Files Deleted at INDEXED

| Field | Value |
|-------|-------|
| **ID** | TC-303 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-03, UC-004 |
| **Preconditions** | File being indexed |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | File transitions to INDEXED | Temp file deleted in same transaction |

---

### TC-304: BR-04 — Retry Only Failed Files (Attempts < 5)

| Field | Value |
|-------|-------|
| **ID** | TC-304 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-04, UC-002 AF-1 |
| **Preconditions** | Mixed status files |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call retry-failed | Only FAILED + attempts < 5 retried |

---

### TC-305: BR-05 — Handler Never Throws Uncaught Exceptions

| Field | Value |
|-------|-------|
| **ID** | TC-305 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-05, UC-003, SEC-01..SEC-12 |
| **Preconditions** | Various error conditions in handler |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger all error paths in `/api/index/source` | All caught, structured HTTP error returned, no process crash |

---

### TC-306: BR-06 — Sync Result Structured Object

| Field | Value |
|-------|-------|
| **ID** | TC-306 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-06, UC-005 |
| **Preconditions** | Sync called in various states |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call sync during indexing | Returns `{ status: "indexing", pending: N }` |
| 2 | Call sync after index, 0 symbols | Returns `{ status: "completed", symbolCount: 0, reason: "..." }` |
| 3 | Call sync after index, symbols found | Returns `{ status: "completed", symbolCount: N, symbols: [...] }` |

---

### TC-307: BR-07 — Checksum Validation on PENDING→INDEXING

| Field | Value |
|-------|-------|
| **ID** | TC-307 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-07, UC-002, UC-002 AF-3 |
| **Preconditions** | File content changed after PENDING |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Worker picks up file, validates checksum | Mismatch → treats as new file, inserts new PENDING |

---

### TC-308: BR-08 — SYNCED Is Terminal State

| Field | Value |
|-------|-------|
| **ID** | TC-308 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-08, UC-002 |
| **Preconditions** | File SYNCED |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Attempt any transition from SYNCED | Rejected, only new checksum creates new row |

---

### TC-309: BR-09 — Max Retry Attempts = 5

| Field | Value |
|-------|-------|
| **ID** | TC-309 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-09, UC-002 |
| **Preconditions** | File failing repeatedly |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | File fails 5 times | `attempts: 5`, no more retries |
| 2 | 6th retry attempt | Not eligible, stays FAILED |

---

### TC-310: BR-10 — Polling Interval 3s, Max Wait 10min

| Field | Value |
|-------|-------|
| **ID** | TC-310 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-10, UC-001 |
| **Preconditions** | Polling in progress |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Measure poll intervals | ~3000ms between requests |
| 2 | Measure total timeout | ~600,000ms (10 min) before timeout error |

---

## 5. Boundary & Negative Testing

### TC-401: File Path — Maximum Length (260 chars Windows)

| Field | Value |
|-------|-------|
| **ID** | TC-401 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FSD 3.3.1 (relativePath) |
| **Preconditions** | File with 260-char relative path |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upload file with max-length path | 200 OK if within limits, 400 if exceeds |

---

### TC-402: File Path — Unicode/Special Characters

| Field | Value |
|-------|-------|
| **ID** | TC-402 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FSD 3.3.1 |
| **Preconditions** | Files with unicode, spaces, special chars in path |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upload `src/测试/файл/🚀.ts` | Handled correctly, no encoding issues |
| 2 | Upload `src/my file (1).ts` | Handled correctly |

---

### TC-403: File Content — Empty File

| Field | Value |
|-------|-------|
| **ID** | TC-403 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FSD 3.4.1 |
| **Preconditions** | Empty .ts file (0 bytes) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upload empty file | 200 OK, indexed (0 symbols), no crash |

---

### TC-404: File Content — Very Large (512KB boundary)

| Field | Value |
|-------|-------|
| **ID** | TC-404 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FSD 3.4.1, SEC-03 |
| **Preconditions** | File at exactly 512KB, 512KB+1 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | 512KB file | 200 OK |
| 2 | 512KB+1 file | 413 Payload Too Large |

---

### TC-405: Batch Size — Minimum (1 file)

| Field | Value |
|-------|-------|
| **ID** | TC-405 |
| **Priority** | Low |
| **Type** | Boundary |
| **Requirement** | FSD 3.4.1 |
| **Preconditions** | Single file upload |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upload batch with 1 file | 200 OK, processed normally |

---

### TC-406: Batch Size — Maximum (20 files)

| Field | Value |
|-------|-------|
| **ID** | TC-406 |
| **Priority** | Low |
| **Type** | Boundary |
| **Requirement** | FSD 3.4.1 (batch size 20) |
| **Preconditions** | 20 files in one batch |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upload 20 files | 200 OK, all processed |

---

### TC-407: Batch Size — Over Maximum (21 files)

| Field | Value |
|-------|-------|
| **ID** | TC-407 |
| **Priority** | Low |
| **Type** | Boundary |
| **Requirement** | FSD 3.4.1 |
| **Preconditions** | 21 files in batch |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upload 21 files | Handled (split or rejected per implementation) |

---

### TC-408: Polling Interval — Minimum Configurable Value

| Field | Value |
|-------|-------|
| **ID** | TC-408 |
| **Priority** | Low |
| **Type** | Boundary |
| **Requirement** | BR-10, CFG-04 |
| **Preconditions** | Config set to 1000ms |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Poll with 1s interval | Respects config, doesn't exceed rate limit |

---

### TC-409: Polling Timeout — Minimum Configurable Value

| Field | Value |
|-------|-------|
| **ID** | TC-409 |
| **Priority** | Low |
| **Type** | Boundary |
| **Requirement** | BR-10, CFG-04 |
| **Preconditions** | Config set to 60000ms (1 min) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Poll times out at 1 min | Timeout error at configured value |

---

### TC-410: Retry Attempts — Maximum (5)

| Field | Value |
|-------|-------|
| **ID** | TC-410 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | BR-09, CFG-05 |
| **Preconditions** | Config MAX_INDEX_RETRIES = 5 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | File fails 5 times | Stops retrying |
| 2 | Config changed to 3 | Stops at 3 |

---

### TC-411: File Status Query — Pagination Limits

| Field | Value |
|-------|-------|
| **ID** | TC-411 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FSD 3.4.4 (limit default 100, max 1000) |
| **Preconditions** | Project with 5000 files |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Query with `limit=1000` | Returns 1000 |
| 2 | Query with `limit=1001` | Capped at 1000 or 400 error |
| 3 | Query with `limit=0` | Error or default |

---

### TC-412: File Status Query — Offset Pagination

| Field | Value |
|-------|-------|
| **ID** | TC-412 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FSD 3.4.4 |
| **Preconditions** | 5000 files |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `offset=0, limit=100` | First 100 |
| 2 | `offset=100, limit=100` | Next 100 |
| 3 | `offset=5000` | Empty result |

---

### TC-413: Checksum — SHA-256 Format Validation

| Field | Value |
|-------|-------|
| **ID** | TC-413 |
| **Priority** | Low |
| **Type** | Boundary |
| **Requirement** | FSD 3.3.1 (checksum field) |
| **Preconditions** | Various checksum formats |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Valid 64-char hex | Accepted |
| 2 | Non-hex characters | Rejected (if validated) |
| 3 | Wrong length | Rejected (if validated) |

---

### TC-414: Status Enum — Invalid Value

| Field | Value |
|-------|-------|
| **ID** | TC-414 |
| **Priority** | Low |
| **Type** | Boundary |
| **Requirement** | TDD Section 3.4 CK constraint |
| **Preconditions** | Direct DB or API attempt |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Attempt to set `status: "PROCESSING"` | DB constraint rejects |

---

### TC-415: Attempts — Negative Value

| Field | Value |
|-------|-------|
| **ID** | TC-415 |
| **Priority** | Low |
| **Type** | Boundary |
| **Requirement** | FSD 3.3.1 (attempts INTEGER DEFAULT 0) |
| **Preconditions** | Direct DB |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Insert `attempts: -1` | DB accepts (no CHECK constraint) but app logic prevents |

---

### TC-416: Timestamp Fields — Null vs Valid

| Field | Value |
|-------|-------|
| **ID** | TC-416 |
| **Priority** | Low |
| **Type** | Boundary |
| **Requirement** | FSD 3.3.1 (indexedAt, syncedAt nullable) |
| **Preconditions** | Various statuses |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | PENDING row | `indexedAt: null, syncedAt: null` |
| 2 | INDEXED row | `indexedAt: set, syncedAt: null` |
| 3 | SYNCED row | Both set |

---

### TC-417: Sync Result — Missing Fields

| Field | Value |
|-------|-------|
| **ID** | TC-417 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | FSD 3.3.2 SyncCodeResult |
| **Preconditions** | Various sync outcomes |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `status: "indexing"` | Has `pending`, no `symbolCount` |
| 2 | `status: "completed", symbolCount: 0` | Has `reason`, no `symbols` |
| 3 | `status: "completed", symbolCount: >0` | Has `symbols` array |

---

### TC-418: Progress Response — Missing ChecksumStats

| Field | Value |
|-------|-------|
| **ID** | TC-418 |
| **Priority** | Low |
| **Type** | Boundary |
| **Requirement** | FSD 3.3.3 (checksumStats nullable) |
| **Preconditions** | Early progress before stats available |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Poll during scanning | `checksumStats: null` |
| 2 | Poll during indexing | `checksumStats` populated |

---

### TC-419: Concurrent — Same File Upload Twice

| Field | Value |
|-------|-------|
| **ID** | TC-419 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | UC-002, UK constraint |
| **Preconditions** | Two simultaneous uploads of same file |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Concurrent upsert same (user, project, path) | One wins, other updates (ON CONFLICT) |
| 2 | No duplicate rows | UK constraint respected |

---

### TC-420: Negative — SQL Injection Attempt

| Field | Value |
|-------|-------|
| **ID** | TC-420 |
| **Priority** | High |
| **Type** | Security / Negative |
| **Requirement** | FSD 7.2 (SQL injection), SEC-01 |
| **Preconditions** | Malicious input in file path or content |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Path: `test'; DROP TABLE index_file_status; --` | Treated as literal path, no SQL execution |
| 2 | Content with SQL keywords | Parameterized queries prevent injection |

---

## 6. UI/UX Testing

### TC-501: Output Panel — Status Emojis

| Field | Value |
|-------|-------|
| **ID** | TC-501 |
| **Priority** | Medium |
| **Type** | UI/UX |
| **Requirement** | BRD Section 2.3 Story #2 (UI), FSD UC-002 |
| **Preconditions** | Extension running, indexing in progress |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Observe Output panel during indexing | `⏳ Waiting for index to complete...` |
| 2 | File INDEXED | `✅ INDEXED: path/to/file.ts` |
| 3 | File FAILED | `❌ FAILED: path/to/file.ts — {reason} (attempt 3/5)` |
| 4 | File PENDING | `🔄 PENDING: path/to/file.ts` |
| 5 | File SYNCED | `✅ SYNCED: path/to/file.ts` |

---

### TC-502: Output Panel — Summary Line

| Field | Value |
|-------|-------|
| **ID** | TC-502 |
| **Priority** | Medium |
| **Type** | UI/UX |
| **Requirement** | BRD Story #2 AC-9 |
| **Preconditions** | Indexing complete |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Indexing finishes | Summary: `✅ Indexed: 4540 | ❌ Failed: 36 (with reasons) | ⏳ Pending: 0` |

---

### TC-503: Output Panel — No Misleading Success

| Field | Value |
|-------|-------|
| **ID** | TC-503 |
| **Priority** | High |
| **Type** | UI/UX |
| **Requirement** | BRD Story #5, UC-005 |
| **Preconditions** | Sync with 0 symbols |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Sync completes with 0 symbols | `⚠️ Sync completed but 0 symbols found: {reason}` |
| 2 | Verify NO `✅ Code symbol sync: ... "No code symbols found to sync."` | Misleading message eliminated |

---

### TC-504: Output Panel — Timeout Warning

| Field | Value |
|-------|-------|
| **ID** | TC-504 |
| **Priority** | Medium |
| **Type** | UI/UX |
| **Requirement** | UC-001 AF-1 |
| **Preconditions** | Polling timeout |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Timeout occurs | `⚠️ Index polling timed out. Index may still be running. Run sync manually.` |

---

### TC-505: Output Panel — Error Display

| Field | Value |
|-------|-------|
| **ID** | TC-505 |
| **Priority** | Medium |
| **Type** | UI/UX |
| **Requirement** | UC-001 AF-2, UC-003 |
| **Preconditions** | Index error or file failure |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Index fails | `❌ Index failed: {errorMessage}` |
| 2 | File fails with Status 0 | Specific reason shown, not generic "fetch failed" |

---

### TC-506: Progress Reporting — Real-time Updates

| Field | Value |
|-------|-------|
| **ID** | TC-506 |
| **Priority** | Medium |
| **Type** | UI/UX |
| **Requirement** | FSD 3.3.3, UC-001 |
| **Preconditions** | Indexing in progress |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Watch Output panel | Progress updates every ~3s with current file, percentage |

---

### TC-507: Command Palette — Manual Sync Trigger

| Field | Value |
|-------|-------|
| **ID** | TC-507 |
| **Priority** | Low |
| **Type** | UI/UX |
| **Requirement** | UC-001 AF-1 (manual retry) |
| **Preconditions** | After timeout or error |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Open Command Palette, run "Code Intelligence: Sync Symbols" | Manual sync executes |

---

### TC-508: Extension Reload — UI State Recovery

| Field | Value |
|-------|-------|
| **ID** | TC-508 |
| **Priority** | Medium |
| **Type** | UI/UX |
| **Requirement** | UC-002 AF-2 |
| **Preconditions** | Extension reloaded mid-indexing |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Reload extension | Output panel restores file statuses from API |

---

## 7. Non-Functional Testing

### TC-601: Performance — Polling Overhead

| Field | Value |
|-------|-------|
| **ID** | TC-601 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | TDD Section 11, BR-10 |
| **Preconditions** | Indexing in progress, polling active |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Measure CPU/memory during 10-min polling | Negligible overhead (< 1% CPU, < 10MB memory) |
| 2 | Network traffic | ~200 requests × ~2KB = ~400KB total |

**Acceptance Criteria:** Polling overhead minimal

---

### TC-602: Performance — Index Throughput

| Field | Value |
|-------|-------|
| **ID** | TC-602 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | TDD Section 11, TC-025 |
| **Preconditions** | 5000 files |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Full index 5000 files | Completes < 5 minutes |
| 2 | Per-file status updates | < 50ms per file (NFR) |

**Acceptance Criteria:** Index throughput meets NFR targets

---

### TC-603: Performance — Temp File Cleanup Latency

| Field | Value |
|-------|-------|
| **ID** | TC-603 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | BRD NFR: Temp file cleanup < 10ms per file |
| **Preconditions** | Files reaching INDEXED |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Measure time from INDEXED status to temp file deletion | < 10ms per file |

**Acceptance Criteria:** Cleanup latency meets NFR

---

### TC-604: Performance — Per-File Status Query

| Field | Value |
|-------|-------|
| **ID** | TC-604 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | BRD NFR: Per-file status query < 50ms |
| **Preconditions** | Project with 10000 file status rows |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Query `GET /api/index/file-status?projectId=...` | Response < 50ms |

**Acceptance Criteria:** Query performance meets NFR

---

### TC-605: Performance — Large Workspace Memory

| Field | Value |
|-------|-------|
| **ID** | TC-605 |
| **Priority** | Low |
| **Type** | Non-Functional — Performance |
| **Requirement** | TDD Section 11 |
| **Preconditions** | 50000 files |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Index large workspace | Backend memory stable, no OOM |

**Acceptance Criteria:** No memory leaks

---

### TC-606: Security — SEC-01 Path Traversal Upload

| Field | Value |
|-------|-------|
| **ID** | TC-606 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | SEC-01, INPUT-01 |
| **Preconditions** | Authenticated user |

**Test Steps:** (Same as TC-019)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upload `../../../etc/passwd` | 400 Bad Request |

---

### TC-607: Security — SEC-02 Null Byte Injection

| Field | Value |
|-------|-------|
| **ID** | TC-607 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | SEC-02 |
| **Preconditions** | Authenticated user |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upload `test.ts\0.exe` | 400 Bad Request |

---

### TC-608: Security — SEC-03 Per-File Size Limit

| Field | Value |
|-------|-------|
| **ID** | TC-608 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | SEC-03, INPUT-04 |
| **Preconditions** | Authenticated user |

**Test Steps:** (Same as TC-020)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upload 1MB file | 413 Payload Too Large |

---

### TC-609: Security — SEC-04 Missing JWT

| Field | Value |
|-------|-------|
| **ID** | TC-609 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | SEC-04, AUTH-01, AUTH-02 |
| **Preconditions** | No auth |

**Test Steps:** (Same as TC-022)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call all endpoints without JWT | 401 Unauthorized |

---

### TC-610: Security — SEC-05 Project Isolation (File Status)

| Field | Value |
|-------|-------|
| **ID** | TC-610 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | SEC-05, AUTH-01, INPUT-06 |
| **Preconditions** | User A, Project B |

**Test Steps:** (Same as TC-023)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | User A queries Project B file-status | 403 Forbidden |

---

### TC-611: Security — SEC-06 MCP ProjectId Validation

| Field | Value |
|-------|-------|
| **ID** | TC-611 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | SEC-06, AUTH-03 |
| **Preconditions** | User A JWT, `__projectId: "project-B"` |

**Test Steps:** (Same as TC-214)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call mem_sync_code with wrong projectId | Error: Project ID mismatch |

---

### TC-612: Security — SEC-07 500 Error No Stack Trace

| Field | Value |
|-------|-------|
| **ID** | TC-612 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | SEC-07, ERR-01, DATA-03 |
| **Preconditions** | Production mode |

**Test Steps:** (Same as TC-223)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger 500 error | No stack trace in response, correlation ID present |

---

### TC-613: Security — SEC-08 Rate Limiting Polling

| Field | Value |
|-------|-------|
| **ID** | TC-613 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | SEC-08, AUTH-04 |
| **Preconditions** | Rate limiter active |

**Test Steps:** (Same as TC-221)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Exceed rate limit | 429 Too Many Requests |

---

### TC-614: Security — SEC-09 Graceful Shutdown Cleanup

| Field | Value |
|-------|-------|
| **ID** | TC-614 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | SEC-09, DATA-02 |
| **Preconditions** | Indexing in progress |

**Test Steps:** (Same as TC-222)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | SIGTERM during indexing | Temp files cleaned up on restart |

---

### TC-615: Security — SEC-10 Symlink Protection

| Field | Value |
|-------|-------|
| **ID** | TC-615 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | SEC-10, INPUT-01 |
| **Preconditions** | Symlink in upload path |

**Test Steps:** (Same as TC-019)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upload via symlink outside temp dir | 400 Bad Request or safe resolution |

---

### TC-616: Security — SEC-11 Temp Dir Permissions 0700

| Field | Value |
|-------|-------|
| **ID** | TC-616 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | SEC-11, CFG-01 |
| **Preconditions** | Backend starts, creates temp dir |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Check temp dir permissions | `drwx------` (0700) |

---

### TC-617: Security — SEC-12 Error Path Sanitization

| Field | Value |
|-------|-------|
| **ID** | TC-617 |
| **Priority** | Medium |
| **Type** | Non-Functional — Security |
| **Requirement** | SEC-12, ERR-02 |
| **Preconditions** | Parse error on sensitive path |

**Test Steps:** (Same as TC-224)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger error | Path replaced with `[PATH]` in response |

---

### TC-618: Security — Zod Validation on MCP Args (INPUT-03)

| Field | Value |
|-------|-------|
| **ID** | TC-618 |
| **Priority** | Medium |
| **Type** | Non-Functional — Security |
| **Requirement** | INPUT-03, SEC-07 |
| **Preconditions** | Valid auth |

**Test Steps:** (Same as TC-215)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Invalid MCP args | Structured validation error |

---

### TC-619: Security — Typed Error Codes (ERR-03)

| Field | Value |
|-------|-------|
| **ID** | TC-619 |
| **Priority** | Medium |
| **Type** | Non-Functional — Security |
| **Requirement** | ERR-03 |
| **Preconditions** | Various errors |

**Test Steps:** (Same as TC-225)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Each error returns typed code | Extension handles appropriately |

---

### TC-620: Security — Security Event Logging (LOG-01)

| Field | Value |
|-------|-------|
| **ID** | TC-620 |
| **Priority** | Medium |
| **Type** | Non-Functional — Security |
| **Requirement** | LOG-01 |
| **Preconditions** | Security events occur |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Auth failure, traversal attempt, oversized file | Logs contain `securityEvent: true`, `eventType`, `severity` |

---

### TC-621: Security — Correlation ID Propagation (LOG-03)

| Field | Value |
|-------|-------|
| **ID** | TC-621 |
| **Priority** | Low |
| **Type** | Non-Functional — Security |
| **Requirement** | LOG-03 |
| **Preconditions** | Request with correlation ID |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trace request through API → MCP → DB | Correlation ID present in all logs |

---

### TC-622: Security — Dependency Scanning (DEP-01)

| Field | Value |
|-------|-------|
| **ID** | TC-622 |
| **Priority** | Medium |
| **Type** | Non-Functional — Security |
| **Requirement** | DEP-01 |
| **Preconditions** | CI pipeline |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `npm audit --audit-level=high` | Passes (no high/critical vulns) |
| 2 | Snyk/Dependabot scan | Passes |

---

## 8. Integration Testing

### TC-701: Extension → Backend — Upload Source Files

| Field | Value |
|-------|-------|
| **ID** | TC-701 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD 5.1.2, UC-001, UC-002, UC-003 |
| **Preconditions** | Extension + Backend running |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Extension uploads batch via HTTP client | Backend receives, writes temp files, returns ACK |
| 2 | Verify temp files exist | Correct content, correct path structure |

---

### TC-702: Extension → Backend — Trigger Full Index

| Field | Value |
|-------|-------|
| **ID** | TC-702 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD 3.4.2, UC-001 |
| **Preconditions** | Files uploaded |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Extension calls `triggerFullIndex` | Backend returns operationToken, starts background index |

---

### TC-703: Extension → Backend — Poll Progress

| Field | Value |
|-------|-------|
| **ID** | TC-703 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD 3.4.3, UC-001 |
| **Preconditions** | Index running |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Extension polls every 3s | Backend returns real-time progress via EventEmitter |

---

### TC-704: Extension → Backend — Sync Symbols (MCP)

| Field | Value |
|-------|-------|
| **ID** | TC-704 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD 3.4.6, UC-001, UC-005 |
| **Preconditions** | Index complete |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Extension calls `mem_sync_code` via MCP | Backend queries symbols, writes to KB, returns structured result |

---

### TC-705: Backend — Index Worker → FileStatusRepository

| Field | Value |
|-------|-------|
| **ID** | TC-705 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD 3.5.2, UC-002 |
| **Preconditions** | Index worker running |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Worker processes batch | FileStatusRepository.upsert (PENDING) → updateStatus (INDEXING) → updateStatus (INDEXED/FAILED) |

---

### TC-706: Backend — Index Worker → ChecksumService

| Field | Value |
|-------|-------|
| **ID** | TC-706 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD 3.5.2, UC-002, UC-004 |
| **Preconditions** | File indexed successfully |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | File reaches INDEXED | ChecksumService.upsert(checksum) called, temp file deleted |

---

### TC-707: Backend — Sync Dispatcher → FileStatusRepository

| Field | Value |
|-------|-------|
| **ID** | TC-707 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD 3.5.3, UC-002, UC-005 |
| **Preconditions** | Sync completes successfully |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Sync processes INDEXED files | FileStatusRepository.updateStatus(path, SYNCED, {syncedAt}) called |

---

### TC-708: Backend — ChecksumService → Temp File Cleanup

| Field | Value |
|-------|-------|
| **ID** | TC-708 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD 3.5.4, UC-004 |
| **Preconditions** | Files deleted from workspace |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `cleanupDeleted` called | Orphaned temp files deleted, checksum rows removed |

---

### TC-709: Backend — IndexOperationRepository → Progress API

| Field | Value |
|-------|-------|
| **ID** | TC-709 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD 3.4.3, TDD Section 6.1 |
| **Preconditions** | Index operation active |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Progress API called | IndexOperationRepository.findActive returns current operation state |

---

### TC-710: Backend — Sync Dispatcher → IndexOperationRepository

| Field | Value |
|-------|-------|
| **ID** | TC-710 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD 3.5.3, UC-005 |
| **Preconditions** | Sync called |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `handleSyncCode` checks index status | IndexOperationRepository.findActive used to determine `indexing` vs `completed` |

---

### TC-711: Database — FileStatusRepository CRUD

| Field | Value |
|-------|-------|
| **ID** | TC-711 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | TDD Section 4.5, FSD 4.5 |
| **Preconditions** | Clean test DB |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | upsert, findByStatus, getSummary, findNotIn, updateStatus | All operations work, SQLite + PostgreSQL compatible |

---

### TC-712: Database — Migration 011 Apply/Rollback

| Field | Value |
|-------|-------|
| **ID** | TC-712 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | TDD Section 3.2, 3.5 |
| **Preconditions** | Clean DB |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run migration | Table created with indexes, constraints |
| 2 | Rollback | Table dropped cleanly |
| 3 | Re-apply | Works |

---

### TC-713: Database — Unique Constraint Enforcement

| Field | Value |
|-------|-------|
| **ID** | TC-713 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | TDD Section 3.4 UK constraint |
| **Preconditions** | Existing row |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Upsert same (user, project, path) | Updates existing (ON CONFLICT DO UPDATE) |

---

### TC-714: Database — Check Constraint Enforcement

| Field | Value |
|-------|-------|
| **ID** | TC-714 |
| **Priority** | Low |
| **Type** | Integration |
| **Requirement** | TDD Section 3.4 CK constraint |
| **Preconditions** | Direct DB access |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Insert invalid status | Rejected by DB |

---

### TC-715: Database — Index Performance

| Field | Value |
|-------|-------|
| **ID** | TC-715 |
| **Priority** | Medium |
| **Type** | Integration |
| **Requirement** | TDD Section 3.3, 3.6 |
| **Preconditions** | 10000 rows |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Query by project+status | Uses `idx_ifs_project_status`, < 50ms |
| 2 | Query by checksum | Uses `idx_ifs_checksum` |
| 3 | Orphan cleanup query | Uses `idx_ifs_user_project` |

---

### TC-716: Extension — HttpClient Chain Integration

| Field | Value |
|-------|-------|
| **ID** | TC-716 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD 5.1, Extension core.ts |
| **Preconditions** | Extension loaded |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `uploadSourceFiles`, `triggerFullIndex`, `pollIndexProgress`, `syncCodeSymbols` | All methods call correct endpoints, handle responses |

---

### TC-717: Extension — Polling Logic (progress.ts)

| Field | Value |
|-------|-------|
| **ID** | TC-717 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD 3.5.1, BR-10 |
| **Preconditions** | Mock progress responses |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `pollIndexProgress` with various progress states | Correctly waits for idle, handles timeout, retries on network error |

---

### TC-718: Extension — Core Indexing Flow (core.ts)

| Field | Value |
|-------|-------|
| **ID** | TC-718 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | FSD 3.5.1, UC-001, UC-005 |
| **Preconditions** | Full extension + backend |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `runIndexTasks` with options.code && options.sync | Correct sequence: upload → full index → poll → sync |

---

## 9. Regression Testing

### TC-801: Pega Indexing — Unchanged

| Field | Value |
|-------|-------|
| **ID** | TC-801 |
| **Priority** | High |
| **Type** | Regression |
| **Requirement** | BRD Out of Scope, UC-001 else branch |
| **Preconditions** | Pega project |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run Pega indexing | Works exactly as before SA4E-449 changes |

---

### TC-802: Schema Indexing — Unchanged

| Field | Value |
|-------|-------|
| **ID** | TC-802 |
| **Priority** | High |
| **Type** | Regression |
| **Requirement** | BRD Out of Scope |
| **Preconditions** | Schema indexing enabled |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run schema indexing | Works as before |

---

### TC-803: Document Indexing — Unchanged

| Field | Value |
|-------|-------|
| **ID** | TC-803 |
| **Priority** | High |
| **Type** | Regression |
| **Requirement** | BRD Out of Scope |
| **Preconditions** | Document indexing enabled |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run document indexing | Works as before |

---

### TC-804: Jira Indexing — Unchanged

| Field | Value |
|-------|-------|
| **ID** | TC-804 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | BRD Out of Scope |
| **Preconditions** | Jira indexing enabled |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run Jira indexing | Works as before |

---

### TC-805: CODE_ENRICHMENT Pipeline — Unchanged

| Field | Value |
|-------|-------|
| **ID** | TC-805 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | BRD Out of Scope |
| **Preconditions** | Enrichment enabled |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger enrichment | Works as before |

---

### TC-806: TAG_ENRICHMENT Pipeline — Unchanged

| Field | Value |
|-------|-------|
| **ID** | TC-806 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | BRD Out of Scope |
| **Preconditions** | Enrichment enabled |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger enrichment | Works as before |

---

### TC-807: FTS/Search Layer — Unchanged

| Field | Value |
|-------|-------|
| **ID** | TC-807 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | BRD Out of Scope |
| **Preconditions** | Search enabled |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Search symbols | Works as before |

---

### TC-808: Knowledge Base Sync — Existing Functionality

| Field | Value |
|-------|-------|
| **ID** | TC-808 |
| **Priority** | High |
| **Type** | Regression |
| **Requirement** | FSD UC-005 (enhanced, not replaced) |
| **Preconditions** | KB has existing data |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Sync symbols | Existing KB entries preserved, new added |

---

### TC-809: ChecksumService — Existing Logic Preserved

| Field | Value |
|-------|-------|
| **ID** | TC-809 |
| **Priority** | High |
| **Type** | Regression |
| **Requirement** | FSD UC-004 (extended, not replaced) |
| **Preconditions** | Existing checksums |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run checksum operations | Existing behavior works, cleanup extended |

---

### TC-810: IndexOperationRepository — Existing Logic Preserved

| Field | Value |
|-------|-------|
| **ID** | TC-810 |
| **Priority** | High |
| **Type** | Regression |
| **Requirement** | FSD 3.4.2, 3.4.3 |
| **Preconditions** | Existing operations |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create, update, findActive operations | Works as before |

---

### TC-811: Auth Middleware — Existing Protection

| Field | Value |
|-------|-------|
| **ID** | TC-811 |
| **Priority** | High |
| **Type** | Regression |
| **Requirement** | FSD 5.1.1 |
| **Preconditions** | Existing endpoints |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call existing endpoints without auth | 401 Unauthorized |

---

### TC-812: Path Traversal Protection — Existing

| Field | Value |
|-------|-------|
| **ID** | TC-812 |
| **Priority** | High |
| **Type** | Regression |
| **Requirement** | FSD 7.2, SEC-01 |
| **Preconditions** | Existing upload handler |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Attempt traversal on existing endpoints | Blocked as before |

---

### TC-813: Rate Limiting — Existing Endpoints

| Field | Value |
|-------|-------|
| **ID** | TC-813 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | AUTH-04 (new for polling, verify existing) |
| **Preconditions** | Existing endpoints |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Test rate limiting on existing endpoints | Still works |

---

### TC-814: Error Handling — Existing Format

| Field | Value |
|-------|-------|
| **ID** | TC-814 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | FSD 9, ERR-01 (enhanced) |
| **Preconditions** | Existing error paths |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger errors on existing endpoints | Sanitized responses (no stack traces) |

---

### TC-815: Configuration — Existing Constants

| Field | Value |
|-------|-------|
| **ID** | TC-815 |
| **Priority** | Low |
| **Type** | Regression |
| **Requirement** | CFG-04, CFG-05 (centralized) |
| **Preconditions** | Config loaded |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify config constants accessible | Single source of truth |

---

## 10. Requirements Traceability Matrix (RTM)

| Requirement | Source | Test Cases | Coverage |
|-------------|--------|------------|----------|
| Story #1: Sync Race Fix | BRD 2.2 #1, 2.3 | TC-001, TC-008, TC-009, TC-010, TC-101, TC-102, TC-103, TC-301, TC-310 | ✅ |
| Story #2: Per-File Status | BRD 2.2 #2, 2.3 | TC-002, TC-006, TC-007, TC-012, TC-013, TC-014, TC-104, TC-105, TC-106, TC-302, TC-303, TC-304, TC-307, TC-308, TC-309 | ✅ |
| Story #3: 36 File Fix | BRD 2.2 #3, 2.3 | TC-003, TC-015, TC-107, TC-108, TC-305 | ✅ |
| Story #4: Temp Cleanup | BRD 2.2 #4, 2.3 | TC-004, TC-109, TC-218, TC-222, TC-303 | ✅ |
| Story #5: Accurate Status | BRD 2.2 #5, 2.3 | TC-005, TC-110, TC-111, TC-306, TC-503 | ✅ |
| UC-001: Race Condition | FSD 3.1 UC-001 | TC-001, TC-008, TC-009, TC-010, TC-011, TC-101, TC-102, TC-103, TC-115, TC-301, TC-310, TC-701, TC-702, TC-703, TC-716, TC-717, TC-718 | ✅ |
| UC-002: Per-File Status | FSD 3.1 UC-002 | TC-002, TC-006, TC-007, TC-012, TC-013, TC-014, TC-104, TC-105, TC-106, TC-302, TC-303, TC-304, TC-307, TC-308, TC-309, TC-705, TC-706, TC-707, TC-711 | ✅ |
| UC-003: 36 File Fix | FSD 3.1 UC-003 | TC-003, TC-015, TC-107, TC-108, TC-305, TC-701 | ✅ |
| UC-004: Temp Cleanup | FSD 3.1 UC-004 | TC-004, TC-109, TC-218, TC-222, TC-303, TC-706, TC-708 | ✅ |
| UC-005: Accurate Status | FSD 3.1 UC-005 | TC-005, TC-110, TC-111, TC-306, TC-503, TC-704, TC-710 | ✅ |
| BR-01: Sync Waits Index | FSD 3.2 BR-01 | TC-301 | ✅ |
| BR-02: Status Persisted | FSD 3.2 BR-02 | TC-302 | ✅ |
| BR-03: Temp Deleted at INDEXED | FSD 3.2 BR-03 | TC-303 | ✅ |
| BR-04: Retry Only Failed <5 | FSD 3.2 BR-04 | TC-304 | ✅ |
| BR-05: No Uncaught Exceptions | FSD 3.2 BR-05 | TC-305 | ✅ |
| BR-06: Structured Sync Result | FSD 3.2 BR-06 | TC-306 | ✅ |
| BR-07: Checksum Validation | FSD 3.2 BR-07 | TC-307 | ✅ |
| BR-08: SYNCED Terminal | FSD 3.2 BR-08 | TC-308 | ✅ |
| BR-09: Max Retries = 5 | FSD 3.2 BR-09 | TC-309 | ✅ |
| BR-10: Polling 3s/10min | FSD 3.2 BR-10 | TC-310 | ✅ |
| API: POST /api/index/source | FSD 3.4.1 | TC-019, TC-020, TC-021, TC-201, TC-202, TC-203, TC-204, TC-401, TC-402, TC-403, TC-404, TC-405, TC-406, TC-407, TC-419, TC-420, TC-701 | ✅ |
| API: POST /api/index/full | FSD 3.4.2 | TC-017, TC-205, TC-702 | ✅ |
| API: GET /api/index/progress | FSD 3.4.3 | TC-008, TC-009, TC-016, TC-113, TC-206, TC-207, TC-221, TC-613, TC-703, TC-709 | ✅ |
| API: GET /api/index/file-status | FSD 3.4.4 | TC-007, TC-014, TC-208, TC-209, TC-210, TC-411, TC-412, TC-610, TC-705 | ✅ |
| API: POST /api/index/retry-failed | FSD 3.4.5 | TC-006, TC-104, TC-114, TC-211, TC-212, TC-304, TC-704 | ✅ |
| API: POST /mcp (mem_sync_code) | FSD 3.4.6 | TC-001, TC-005, TC-110, TC-111, TC-213, TC-214, TC-215, TC-306, TC-611, TC-704, TC-710 | ✅ |
| SEC-01: Path Traversal | Security 13 | TC-019, TC-420, TC-606 | ✅ |
| SEC-02: Null Byte | Security 13 | TC-019, TC-607 | ✅ |
| SEC-03: File Size Limit | Security 13 | TC-020, TC-608 | ✅ |
| SEC-04: Missing JWT | Security 13 | TC-022, TC-609 | ✅ |
| SEC-05: Project Isolation (File Status) | Security 13 | TC-023, TC-610 | ✅ |
| SEC-06: MCP ProjectId Validation | Security 13 | TC-214, TC-611 | ✅ |
| SEC-07: 500 No Stack Trace | Security 13 | TC-223, TC-612 | ✅ |
| SEC-08: Rate Limit Polling | Security 13 | TC-221, TC-613 | ✅ |
| SEC-09: Graceful Shutdown | Security 13 | TC-222, TC-614 | ✅ |
| SEC-10: Symlink Protection | Security 13 | TC-019, TC-615 | ✅ |
| SEC-11: Temp Dir 0700 | Security 13 | TC-616 | ✅ |
| SEC-12: Error Path Sanitization | Security 13 | TC-224, TC-617 | ✅ |
| Error Code NG-001 | FSD 9 | TC-201 | ✅ |
| Error Code NG-002 | FSD 9 | TC-202 | ✅ |
| Error Code NG-003 | FSD 9 | TC-203 | ✅ |
| Error Code NG-004 | FSD 9 | TC-204 | ✅ |
| Error Code NG-005 | FSD 9 | TC-205 | ✅ |
| Error Code NG-006 | FSD 9 | TC-213 | ✅ |

**Coverage Summary:**

| Category | Total | Covered | Coverage % |
|----------|-------|---------|------------|
| Use Cases | 5 | 5 | 100% |
| Business Rules | 10 | 10 | 100% |
| Acceptance Criteria | 23 | 23 | 100% |
| API Endpoints | 6 | 6 | 100% |
| Security Test Cases | 12 | 12 | 100% |
| Error Codes | 6 | 6 | 100% |
| **Overall** | **62** | **62** | **100%** |

---

## 11. Appendix

### Test Data Setup Scripts

```sql
-- Seed test users
INSERT INTO users (id, email, name, password_hash, created_at) VALUES
('user-001', 'test1@example.com', 'Test User 1', '$2b$10$...', '2026-12-09T00:00:00Z'),
('user-002', 'test2@example.com', 'Test User 2', '$2b$10$...', '2026-12-09T00:00:00Z');

-- Seed test projects
INSERT INTO projects (id, user_id, name, root_path, created_at) VALUES
('proj-test-001', 'user-001', 'Test Project 1', '/workspace/test1', '2026-12-09T00:00:00Z'),
('proj-test-002', 'user-001', 'Test Project 2', '/workspace/test2', '2026-12-09T00:00:00Z');

-- Seed JWT secret for test tokens
-- Use backend/scripts/generate-test-jwt.ts to create valid tokens
```

```bash
# Generate test JWT tokens
cd backend && npx tsx scripts/generate-test-jwt.ts --user user-001 --project proj-test-001
```

### Environment Configuration

```env
# Backend test config (.env.test)
NODE_ENV=test
DATABASE_URL=sqlite:./test.db
INDEX_TEMP_DIR=/tmp/code-intel-index-test
JWT_SECRET=test-secret-key-for-testing-only
MAX_INDEX_RETRIES=5
POLLING_INTERVAL_MS=3000
POLLING_TIMEOUT_MS=600000
MAX_FILE_SIZE=524288
RATE_LIMIT_POLLING=30
```

```json
// Extension test config (package.json test script)
{
  "test:extension": "vitest run extension/src/**/*.test.ts",
  "test:integration": "vitest run backend/tests/integration/**/*.test.ts",
  "test:e2e": "playwright test"
}
```

### Test Data CSV Files

Located in `documents/SA4E-449/test-data/`:

1. `pre-seeded-users.csv` — Test users and projects
2. `create-file-status-testdata.csv` — File status test scenarios (valid/invalid)
3. `upload-test-files.csv` — File upload test cases (path, size, expected result)
4. `sync-result-testdata.csv` — Sync result validation cases
5. `security-testdata.csv` — Security test payloads

### Diagram References

- Test Coverage Overview: `diagrams/test-coverage.drawio` → `diagrams/test-coverage.png`
- Test Execution Flow: `diagrams/test-execution-flow.drawio` → `diagrams/test-execution-flow.png`
- Test Architecture: `diagrams/test-architecture.drawio` → `diagrams/test-architecture.png`

---

**End of STC**