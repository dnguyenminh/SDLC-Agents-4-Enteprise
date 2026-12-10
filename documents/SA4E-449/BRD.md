# Business Requirements Document (BRD)

## Code Intelligence Platform — SA4E-449: Workspace Indexing: sync race + 36 file fetch failed + thiếu trạng thái file

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-449 |
| Title | Workspace Indexing: sync race + 36 file fetch failed + thiếu trạng thái file |
| Author | BA Agent |
| Version | 1.0 |
| Date | 2026-12-09 |
| Status | Draft |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | BA Agent – Business Analyst | Create document |
| Peer Reviewer | TA Agent – Technical Architect | Review document |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-09 | BA Agent | Initiate document — auto-generated from Jira ticket SA4E-449 and linked analysis |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |

---

## 1. Introduction

### 1.1 Scope

This BRD addresses three interconnected issues in the Workspace Indexing pipeline of the Code Intelligence Platform:

1. **Issue A — Sync Race Condition**: The code symbol synchronization (`mem_sync_code`) runs before the full indexing operation completes, resulting in "No code symbols found to sync" false success messages.
2. **Issue B — Missing Per-File Persistent Status**: No durable per-file state tracking exists across extension reloads; temporary files accumulate in the upload directory without cleanup after successful indexing.
3. **Issue C — 36 Files "fetch failed | Status: 0"**: A specific set of 36 files consistently fail to upload after all retries (5 rounds), with HTTP Status 0 indicating socket-level failures (no HTTP response received).

The scope includes fixing the race condition at the extension layer, designing a persistent per-file status model in the backend database, diagnosing and fixing the root cause of the 36 file failures, and implementing cleanup of temporary files after successful indexing.

### 1.2 Out of Scope

- Changes to the Pega rule indexing pipeline (separate subsystem)
- Changes to the CODE_ENRICHMENT or TAG_ENRICHMENT pipelines
- Modifications to the FTS/search layer (symbols_fts)
- UI/UX changes beyond status display improvements in the extension Output panel
- Changes to the ignore rules configuration format (though analysis of current rules is in scope for Issue C)

### 1.3 Preliminary Requirement

- Existing backend database schema must support new migration for per-file status tracking (similar to existing `ChecksumService` / `IndexOperationRepository` patterns)
- Extension must have access to backend API for polling index progress to completion
- Backend HTTP server timeout configuration must be verified (current: keepAliveTimeout 60s, headersTimeout 65s, requestTimeout 120s, body limit 100MB)

---

## 2. Business Requirements

### 2.1 High Level Process Map

![Use Case Diagram](diagrams/use-case.png)
*[Edit in draw.io](diagrams/use-case.drawio)*

The Workspace Indexing pipeline consists of three sequential phases that must execute in order:

1. **Code Indexing Phase**: Extension scans workspace, extracts symbols, uploads source files in batches to `/api/index/source`
2. **Full Index Phase**: Backend asynchronously parses uploaded files, builds symbol database, updates index operation status to `idle`
3. **Sync Phase**: Extension polls for index completion, then triggers `mem_sync_code` to synchronize symbols to Knowledge Base

**Critical Flow Violation (Issue A)**: Currently the extension triggers sync immediately after upload without waiting for the backend index to complete.

**Missing State (Issue B)**: No persistent per-file status exists — files are either in RAM retry queue (lost on reload) or have no record of success/failure.

**Failure Cluster (Issue C)**: 36 specific files fail at the upload phase (batches 175 and 229) with socket-level errors (Status 0).

---

### 2.2 List of User Stories / Use Cases

| # | Story / Use Case / Epic | Priority | Source Ticket |
|---|-------------------------|----------|---------------|
| 1 | As a developer, I want the sync phase to wait for indexing to complete so that symbols are actually available for synchronization | MUST HAVE | SA4E-449 |
| 2 | As a developer, I want each file to have a durable status (PENDING/INDEXED/FAILED/SYNCED) so that I can track progress and failures across reloads | MUST HAVE | SA4E-449 |
| 3 | As a developer, I want the 36 failing files to be indexed successfully or explicitly excluded with clear reason so that indexing reports 100% success | MUST HAVE | SA4E-449 |
| 4 | As a developer, I want temporary uploaded files to be cleaned up after successful indexing so that disk usage does not grow unbounded | MUST HAVE | SA4E-449 |
| 5 | As a developer, I want clear status messages (not misleading ✅) when sync finds 0 symbols so that I understand the actual state | SHOULD HAVE | SA4E-449 |

---

### 2.3 Details of User Stories

---

#### Business Flow

![Business Flow](diagrams/business-flow.png)
*[Edit in draw.io](diagrams/business-flow.drawio)*

**Step 1:** User triggers "Index Workspace" in extension → Extension runs `runCodeIndexing` to scan and extract symbols

**Step 2:** Extension uploads source files in batches (20 files/batch) via `uploadSourceFiles` → POST `/api/index/source`

**Step 3:** Backend receives files, writes to temp directory (`indexTempDir/userId/projectId/source/...`), returns batch acknowledgment

**Step 4:** Extension calls `triggerFullIndex` → POST `/api/index/full` → Backend starts async index operation, returns operation token

**Step 5:** Extension polls `/api/index/progress/{token}` until status = `idle` (NEW: wait for completion)

**Step 6:** Extension calls `runSyncIndexing` → `syncCodeSymbols()` → `mem_sync_code` tool → Backend queries indexed symbols

**Step 7:** Backend returns symbols (or structured status if still indexing) → Extension displays accurate status

**Step 8:** For each file: backend marks status `INDEXED` and deletes temp file; or `FAILED` with reason

**Step 9:** Successfully indexed files transition to `SYNCED` after KB sync completes

> **Note:** Current implementation skips Step 5 (polling) and has no Step 8 (per-file status). Issue C failures occur at Step 3.

---

#### STORY 1: Fix Sync Race Condition (Wait for Index Completion)

> As a developer, I want the sync phase to wait for indexing to complete so that symbols are actually available for synchronization

**Requirement Details:**

1. Modify `extension/src/services/IndexingService/core.ts` → `runIndexTasks` to await index completion before calling `runSyncIndexing`
2. Use `pollIndexProgress(token)` from `IndexerHttpClientChain/progress.ts` with proper async/await (currently fire-and-forget with `.catch(() => {})`)
3. Polling interval: every 2-5 seconds, timeout after 10 minutes (configurable)
4. If polling times out or returns error, display ⚠️ warning and allow manual retry
5. Only proceed to `runSyncIndexing` when backend reports `status: 'idle'` and `indexedFiles > 0`

**Data Fields:**

| Field | Type | Required | Description | Example |
|-------|------|----------|-------------|---------|
| operationToken | STRING | Yes | Token returned from `/api/index/full` | "idx-op-abc123" |
| indexStatus | ENUM | Yes | Backend index operation status | "running" \| "idle" \| "error" |
| indexedFileCount | INTEGER | Yes | Number of files successfully indexed | 4540 |
| pollingIntervalMs | INTEGER | No | Interval between progress polls | 3000 |
| maxPollingAttempts | INTEGER | No | Maximum polling attempts before timeout | 200 |

**Acceptance Criteria:**

1. After triggering full index, extension polls progress until `status === 'idle'`
2. Sync only executes after backend confirms indexing is complete
3. Log output shows `⏳ Waiting for index to complete...` during polling
4. If index reports 0 files indexed, sync displays ⚠️ with reason instead of ✅
5. No more "No code symbols found to sync" false success messages

**Error Handling:**

- **Polling timeout (10 min)**: Display `⚠️ Index polling timed out. Index may still be running. Run sync manually.` — do not proceed to sync automatically
- **Backend error status**: Display `❌ Index failed: {errorMessage}` — do not proceed to sync
- **Network error during polling**: Retry up to 3 times with backoff, then timeout

---

#### STORY 2: Persistent Per-File Status Tracking

> As a developer, I want each file to have a durable status (PENDING/INDEXED/FAILED/SYNCED) so that I can track progress and failures across reloads

**Requirement Details:**

1. **New Database Table**: Create `index_file_status` table (or extend existing index operation schema) with columns:
   - `file_id` (PK, FK to virtual file or composite: projectId + relativePath)
   - `projectId` (FK)
   - `relativePath` (TEXT, NOT NULL)
   - `checksum` (TEXT, NOT NULL) — for change detection
   - `status` (ENUM: 'PENDING'|'INDEXING'|'INDEXED'|'FAILED'|'SYNCED', NOT NULL, DEFAULT 'PENDING')
   - `attempts` (INTEGER, DEFAULT 0)
   - `lastError` (TEXT, NULLABLE) — error message/reason for FAILED
   - `indexedAt` (TIMESTAMP, NULLABLE)
   - `syncedAt` (TIMESTAMP, NULLABLE)
   - `createdAt` / `updatedAt`

2. **Status Transitions**:
   - Upload complete → `PENDING` (with checksum)
   - Index worker picks up → `INDEXING`
   - Parse success → `INDEXED` + delete temp file + `indexedAt = now()`
   - Parse fail → `FAILED` + `attempts++` + `lastError = reason`
   - Sync picks up `INDEXED` + not `SYNCED` → after sync success → `SYNCED` + `syncedAt = now()`

3. **Retry Logic**: Only files with `status = 'FAILED'` and `attempts < maxRetries (5)` are retried. Not full re-scan.

4. **Extension UI**: Display per-file status in Output panel:
   - `✅ INDEXED: path/to/file.ts`
   - `❌ FAILED: path/to/file.ts — {reason} (attempt 3/5)`
   - `🔄 PENDING: path/to/file.ts`

**Data Fields:**

| Field | Type | Required | Description | Example |
|-------|------|----------|-------------|---------|
| projectId | STRING | Yes | Workspace/project identifier | "proj-123" |
| relativePath | STRING | Yes | File path relative to project root | "src/main.ts" |
| checksum | STRING | Yes | SHA-256 of file content | "a1b2c3d4..." |
| status | ENUM | Yes | Current processing state | "INDEXED" |
| attempts | INTEGER | Yes | Number of index attempts | 2 |
| lastError | STRING | No | Error message for FAILED state | "Parse error: unexpected token" |
| indexedAt | TIMESTAMP | No | When file was successfully indexed | 2026-12-09T10:30:00Z |
| syncedAt | TIMESTAMP | No | When symbols were synced to KB | 2026-12-09T10:31:00Z |

**Acceptance Criteria:**

1. New `index_file_status` table created with migration script
2. On upload: row inserted/updated with `PENDING` + checksum
3. On index start: status → `INDEXING`
4. On index success: status → `INDEXED`, temp file deleted, `indexedAt` set
5. On index failure: status → `FAILED`, `attempts++`, `lastError` populated
6. On sync success: status → `SYNCED`, `syncedAt` set
7. Extension reload preserves all file statuses (survives restart)
8. Retry only processes `FAILED` files with `attempts < 5`
9. Summary shows: `✅ Indexed: 4540 | ❌ Failed: 36 (with reasons) | ⏳ Pending: 0`

**Validation Rules:**

- `checksum` must match current file content for `PENDING` → `INDEXING` transition (prevent stale retries)
- `status` cannot transition from `SYNCED` back to `PENDING` (file would need new upload with new checksum)
- `attempts` max = 5 (configurable constant)

---

#### STORY 3: Diagnose and Fix 36 File "fetch failed | Status: 0"

> As a developer, I want the 36 failing files to be indexed successfully or explicitly excluded with clear reason so that indexing reports 100% success

**Requirement Details:**

1. **Root Cause Diagnosis** (must complete before fix):
   - Extract detailed failure logs from "Output > Kiro Indexer" for batches 175 and 229 (file paths, sizes, exact error codes)
   - Check backend pino logs at corresponding timestamps for `uncaughtException`, crashes, restarts
   - Test POST `/api/index/source` individually for each failing file
   - Analyze file characteristics: size, encoding, path length, special characters, binary vs text

2. **Hypotheses to Test** (in order):
   - **H1**: Handler `/api/index/source` throws uncaught exception for specific files (large, binary, special chars, long paths) → Node closes socket → client sees Status 0
   - **H2**: Backend process crashes/restarts exactly at batches 175 and 229
   - **H3**: Files are in vendor/test directories (e.g., `extension/src/test/svelte-shim/compiler/...`) that should be ignored
   - **H4**: Payload size per file exceeds some internal limit despite 100MB global limit

3. **Fix Actions** (based on diagnosis):
   - If H1: Wrap handler file-write logic in try/catch; return 4xx/5xx with error body instead of crashing
   - If H2: Fix crash root cause; add health check / auto-restart
   - If H3: Update ignore rules in `api-index-scope.ts` / `api-index-paths.ts` to exclude vendor/test dirs
   - If H4: Increase/configure per-file limits; stream large files

4. **Test Requirement**: Write failing test first (reproduce Status 0) per `dev-bug-diagnosis.md` — no fix without failing test.

**Data Fields (for diagnosis):**

| Field | Type | Required | Description | Example |
|-------|------|----------|-------------|---------|
| batchNumber | INTEGER | Yes | Failed batch index | 175 |
| fileCount | INTEGER | Yes | Files in failed batch | 20 |
| filePaths | STRING[] | Yes | Relative paths of failing files | ["extension/src/test/...", ...] |
| fileSizes | INTEGER[] | Yes | File sizes in bytes | [1024, 2048, ...] |
| errorCode | STRING | Yes | Client-side error code | "UND_ERR_SOCKET" |
| httpStatus | INTEGER | Yes | HTTP status (0 = no response) | 0 |
| backendLogExcerpt | STRING | No | Relevant backend log lines | "uncaughtException: ..." |

**Acceptance Criteria:**

1. Root cause documented with evidence (logs, test reproduction)
2. All 36 files either:
   - Index successfully (status `INDEXED`), OR
   - Explicitly excluded by ignore rule with documented reason (not silently dropped)
3. No more "fetch failed | Status: 0" in Output panel
4. Failing test exists and passes after fix
5. No regression in indexing of other files

**Error Handling:**

- Handler must never throw uncaught exceptions — all errors caught, logged, returned as structured HTTP error
- If file cannot be processed, return 422 with `{ error: "UNSUPPORTED_FILE", reason: "..." }` and mark file `FAILED` with reason
- Extension displays specific reason per file instead of generic "fetch failed"

---

#### STORY 4: Temporary File Cleanup After Indexing

> As a developer, I want temporary uploaded files to be cleaned up after successful indexing so that disk usage does not grow unbounded

**Requirement Details:**

1. After a file reaches `status = 'INDEXED'`, the corresponding temp file in `indexTempDir/userId/projectId/source/...` must be deleted
2. Cleanup must be transactional with status update (use existing `ChecksumService` / `IndexOperationRepository` transaction patterns)
3. On startup, orphaned temp files (no corresponding `PENDING`/`INDEXING` status) should be cleaned up
4. `checksumService.cleanupDeleted` currently only cleans checksums — extend to delete physical temp files

**Acceptance Criteria:**

1. Temp directory size does not grow after repeated indexing of same project
2. Second indexing run of unchanged project shows 0 files to index (checksum match) and 0 temp files created
3. No orphaned temp files after successful indexing completion
4. Cleanup runs within same transaction as `INDEXED` status update

---

#### STORY 5: Accurate Status Reporting (No Misleading Success)

> As a developer, I want clear status messages (not misleading ✅) when sync finds 0 symbols so that I understand the actual state

**Requirement Details:**

1. Backend `mem_sync_code` (`sync-code.ts`) must return structured result:
   - If index still running: `{ status: 'indexing', pending: N }`
   - If index complete but 0 symbols: `{ status: 'completed', symbolCount: 0, reason: 'No TypeScript/Java/Pega classes or interfaces found in indexed files' }`
   - If symbols found: `{ status: 'completed', symbolCount: N, symbols: [...] }`

2. Extension `core.ts` must handle structured result:
   - `status === 'indexing'`: Display `⏳ Index still running, {pending} files pending. Sync skipped.`
   - `status === 'completed' && symbolCount === 0`: Display `⚠️ Sync completed but 0 symbols found: {reason}`
   - `status === 'completed' && symbolCount > 0`: Display `✅ Code symbol sync: {symbolCount} symbols synchronized`

3. Remove current behavior: treating any string response as success and prefixing with ✅

**Acceptance Criteria:**

1. No more `✅ Code symbol sync: ... "No code symbols found to sync."`
2. Clear distinction between "index not ready" and "indexed but no symbols"
3. Actionable messages guide user (wait, check ignore rules, check file types)

---

## 3. Dependencies

| Dependency | Type | Related Ticket | Description |
|------------|------|----------------|-------------|
| Database Migration | Infrastructure | N/A | New `index_file_status` table migration required |
| Index Operation Manager | System | N/A | Backend `IndexOperationManager` must expose per-file status API |
| Checksum Service | System | N/A | Extend `ChecksumService` to integrate with file status table |
| Extension HTTP Client | System | N/A | `IndexerHttpClientChain` must support polling with timeout |
| Ignore Rules Config | Configuration | N/A | `api-index-scope.ts` / `api-index-paths.ts` ignore patterns may need update |
| Test Infrastructure | Infrastructure | N/A | Test harness for reproducing Status 0 upload failures |

---

## 4. Stakeholders

| Role | Name / Team | Responsibility | Source |
|------|-------------|----------------|--------|
| Product Owner | Project Owner | Define acceptance, prioritize fixes | Ticket reporter |
| Solution Architect | SA Agent | Approve technical design (per-file status schema, race fix) | SA4E-449 |
| Technical Architect | TA Agent | Review FSD enrichment, validate root cause approach | SA4E-449 |
| Developer | DEV Agent | Implement fixes per FSD/TDD | SA4E-449 |
| QA Engineer | QA Agent | Write test cases for race, status, 36-file fix | SA4E-449 |
| DevOps | DevOps Agent | Deploy migration, verify disk cleanup | SA4E-449 |

---

## 5. Risks and Assumptions

### 5.1 Risks

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Root cause of 36-file failure is architectural (e.g., Node.js stream limits) requiring significant rewrite | High | Medium | Time-box diagnosis (2 days); if complex, implement ignore-rule workaround with clear documentation, then schedule proper fix |
| Database migration for `index_file_status` conflicts with existing schema | Medium | Low | Use existing migration patterns (`ChecksumService`, `IndexOperationRepository`); test on staging first |
| Polling timeout too aggressive causes false "index failed" on large projects | Medium | Medium | Make timeout configurable (default 10 min); add progress logging so user sees activity |
| Per-file status table grows large (millions of rows) | Medium | Low | Add partitioning by projectId; TTL for old `SYNCED` entries; index on (projectId, status) |
| Fixing race condition reveals other hidden async issues | Medium | Medium | Comprehensive integration test: index → wait → sync → verify symbols |

### 5.2 Assumptions

- Backend `POST /api/index/full` returns an operation token immediately and runs indexing asynchronously (current behavior)
- Extension has network access to backend throughout indexing (no intermittent disconnects)
- File checksums (SHA-256) are sufficient for change detection (no content-based diff needed)
- Maximum 5 retry attempts is sufficient for transient failures
- Ignore rules can exclude vendor/test directories without losing required code intelligence
- All 36 failing files are in the extension's own source tree (not user workspace)

---

## 6. Non-Functional Requirements

| Category | Requirement | Details |
|----------|-------------|---------|
| Performance | Index polling interval | 2-5 seconds, configurable; max 10 min total wait |
| Performance | Per-file status query | < 50ms for status lookup by projectId + path |
| Performance | Temp file cleanup | Synchronous with INDEXED status; < 10ms per file |
| Reliability | Status persistence | Survives extension reload, backend restart, network interruption |
| Reliability | Retry durability | FAILED files with attempts < 5 survive extension reload |
| Scalability | File status table | Support 100k+ files per project; index on (projectId, status) |
| Security | File upload validation | Handler validates file type, size, path traversal before write |
| Observability | Structured logging | Backend logs file status transitions (PENDING→INDEXING→INDEXED/FAILED) with correlation IDs |
| Usability | Status output | Clear emoji + text: ✅ INDEXED, ❌ FAILED (reason), ⏳ PENDING, 🔄 SYNCING |

> If no specific non-functional requirements are identified from the tickets, state: "No specific non-functional requirements identified. To be confirmed with technical team."

---

## 7. Related Tickets

| Ticket Key | Summary | Status | Type | Relationship |
|------------|---------|--------|------|--------------|
| SA4E-449 | Workspace Indexing: sync race + 36 file fetch failed + thiếu trạng thái file | To Do | Bug | Main ticket |
| SA4E-107 | CODE_ENRICHMENT pipeline | Done | Story | Related — symbols flow to KB |
| SA4E-171 | Migrate Pega Rules to symbols table | Done | Story | Related — indexing pipeline |
| SA4E-328 | Index operation manager | In Progress | Task | Related — index orchestration |

---

## 8. Appendix

### Glossary

| Term | Definition |
|------|------------|
| Status 0 | HTTP client error code indicating no response received (socket closed/reset, not HTTP 4xx/5xx) |
| Full Index | Backend asynchronous operation that parses uploaded source files and builds symbol database |
| Sync Phase | Extension-triggered operation (`mem_sync_code`) that reads indexed symbols and writes to Knowledge Base |
| Temp Directory | `indexTempDir/userId/projectId/source/` — where uploaded files are stored before indexing |
| Checksum | SHA-256 hash of file content used for change detection |
| PENDING/INDEXING/INDEXED/FAILED/SYNCED | Per-file durable status states |

### Reference Documents

| Document | Link / Location |
|----------|-----------------|
| Extension Core Indexing | `extension/src/services/IndexingService/core.ts` |
| HTTP Client Chain | `extension/src/services/IndexerHttpClientChain/` |
| Backend Index Routes | `backend/src/server/routes/api-index*.ts` |
| Indexing Engine | `backend/src/engine/indexer/indexing-engine.ts` |
| Sync Code Dispatcher | `backend/src/modules/memory/dispatchers/sync-code.ts` |
| Checksum Service | `backend/src/services/checksum-service.ts` |
| Index Operation Store | `backend/src/engine/indexer/index-operation-store.ts` |

---

## Mermaid Diagrams

### High-Level Process Map (Flowchart)

```mermaid
flowchart TD
    A[User: Index Workspace] --> B[Extension: runCodeIndexing]
    B --> C[Extension: uploadSourceFiles\nPOST /api/index/source]
    C --> D[Backend: Write temp files\nReturn batch ACK]
    D --> E[Extension: triggerFullIndex\nPOST /api/index/full]
    E --> F[Backend: Start async index\nReturn operationToken]
    F --> G[Extension: pollIndexProgress\nGET /api/index/progress/{token}]
    G --> H{status == idle?}
    H -- No --> G
    H -- Yes --> I[Extension: runSyncIndexing\nmem_sync_code]
    I --> J[Backend: Query indexed symbols]
    J --> K{Symbols found?}
    K -- Yes --> L[✅ Sync: N symbols]
    K -- No --> M[⚠️ 0 symbols: reason]
    L --> N[Per-file: INDEXED → SYNCED]
    M --> N
    N --> O[Cleanup temp files]
```

### Per-File Status State Machine

```mermaid
stateDiagram-v2
    [*] --> PENDING : Upload complete
    PENDING --> INDEXING : Index worker picks up
    INDEXING --> INDEXED : Parse success
    INDEXING --> FAILED : Parse error
    FAILED --> INDEXING : Retry (attempts < 5)
    INDEXED --> SYNCED : KB sync success
    SYNCED --> [*] : Done
    
    note right of FAILED
        lastError populated
        attempts++
    end note
    
    note right of INDEXED
        Temp file deleted
        indexedAt = now()
    end note
    
    note right of SYNCED
        syncedAt = now()
    end note
```

### Sequence: Fixed Race Condition Flow

```mermaid
sequenceDiagram
    participant User
    participant Ext as Extension
    participant API as Backend API
    participant Idx as Index Worker
    participant KB as Knowledge Base
    
    User->>Ext: Index Workspace
    Ext->>API: POST /api/index/source (batches)
    API-->>Ext: Batch ACKs
    Ext->>API: POST /api/index/full
    API-->>Ext: operationToken
    
    loop Poll every 3s
        Ext->>API: GET /api/index/progress/{token}
        API-->>Ext: { status, indexedFiles }
    end
    
    alt status == idle && indexedFiles > 0
        Ext->>API: mem_sync_code (syncCodeSymbols)
        API->>Idx: Query symbols
        Idx-->>API: Symbol list
        API->>KB: Write symbols
        KB-->>API: Success
        API-->>Ext: { status: completed, symbolCount: N }
        Ext->>User: ✅ N symbols synced
    else status == idle && indexedFiles == 0
        Ext->>API: mem_sync_code
        API-->>Ext: { status: completed, symbolCount: 0, reason: ... }
        Ext->>User: ⚠️ 0 symbols: reason
    else timeout/error
        Ext->>User: ❌ Index failed/timed out
    end
```

---

**End of BRD**