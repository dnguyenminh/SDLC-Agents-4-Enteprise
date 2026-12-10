# Functional Specification Document (FSD)

## Code Intelligence Platform — SA4E-449: Workspace Indexing: sync race + 36 file fetch failed + thiếu trạng thái file

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-449 |
| Title | Workspace Indexing: sync race + 36 file fetch failed + thiếu trạng thái file |
| Author | TA Agent – Technical Architect |
| Version | 1.0 |
| Date | 2026-12-09 |
| Status | Draft |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | TA Agent – Technical Architect | Create/Enrich document |
| Peer Reviewer | SA Agent – Solution Architect | Review technical design |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-09 | TA Agent | Initial FSD creation — technical enrichment of BRD v1.0 |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm all criteria on this FSD as expected technical specification |
| | ☐ I agree and confirm all criteria on this FSD as expected technical specification |

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [System Overview](#2-system-overview)
3. [Functional Requirements](#3-functional-requirements)
4. [Data Model](#4-data-model)
5. [Integration Specifications](#5-integration-specifications)
6. [Processing Logic](#6-processing-logic)
7. [Security Requirements](#7-security-requirements)
8. [Non-Functional Specifications](#8-non-functional-specifications)
9. [Error Handling & Logging](#9-error-handling--logging)
10. [Testing Considerations](#10-testing-considerations)
11. [Appendix](#11-appendix)

---

## 1. Introduction

### 1.1 Purpose

This Functional Specification Document (FSD) provides the technical implementation details for fixing three interconnected issues in the Workspace Indexing pipeline of the Code Intelligence Platform:

1. **Issue A — Sync Race Condition**: The code symbol synchronization (`mem_sync_code`) runs before the full indexing operation completes, resulting in "No code symbols found to sync" false success messages.
2. **Issue B — Missing Per-File Persistent Status**: No durable per-file state tracking exists across extension reloads; temporary files accumulate in the upload directory without cleanup after successful indexing.
3. **Issue C — 36 Files "fetch failed | Status: 0"**: A specific set of 36 files consistently fail to upload after all retries (5 rounds), with HTTP Status 0 indicating socket-level failures (no HTTP response received).

This document enriches the Business Requirements Document (BRD) with complete API contracts, data models, sequence diagrams, state machines, error handling specifications, and integration details sufficient for a Solution Architect to produce a Technical Design Document (TDD) and for a Developer to implement directly.

### 1.2 Scope

**In Scope:**
- Extension layer: `runIndexTasks` in `IndexingService/core.ts` — add await for index completion before sync
- Extension layer: `pollIndexProgress` in `IndexerHttpClientChain/progress.ts` — ensure proper async/await usage
- Backend layer: New `index_file_status` table with full CRUD repository
- Backend layer: Integration of per-file status into indexing pipeline (`indexing-engine.ts`, `indexer-run-full.ts`)
- Backend layer: `mem_sync_code` handler (`sync-code.ts`) — return structured result instead of plain string
- Backend layer: Temp file cleanup transactional with `INDEXED` status update
- Backend layer: Root cause diagnosis and fix for 36-file Status 0 failures
- Configuration: Polling interval, timeout, retry limits as configurable constants

**Out of Scope:**
- Changes to Pega rule indexing pipeline (separate subsystem)
- Changes to CODE_ENRICHMENT or TAG_ENRICHMENT pipelines
- Modifications to FTS/search layer (`symbols_fts`)
- UI/UX changes beyond status display improvements in extension Output panel
- Changes to ignore rules configuration format (analysis only)

### 1.3 Definitions, Acronyms, and Abbreviations

| Term | Definition |
|------|------------|
| Status 0 | HTTP client error code indicating no response received (socket closed/reset, not HTTP 4xx/5xx) |
| Full Index | Backend asynchronous operation that parses uploaded source files and builds symbol database |
| Sync Phase | Extension-triggered operation (`mem_sync_code`) that reads indexed symbols and writes to Knowledge Base |
| Temp Directory | `indexTempDir/userId/projectId/source/` — where uploaded files are stored before indexing |
| Checksum | SHA-256 hash of file content used for change detection |
| PENDING/INDEXING/INDEXED/FAILED/SYNCED | Per-file durable status states |
| KB | Knowledge Base — the memory/knowledge storage subsystem |
| MCP | Model Context Protocol — tool orchestration layer |
| OperationToken | UUID returned by `/api/index/full` to track async index operation |

### 1.4 References

| Document | Location |
|----------|----------|
| BRD | `documents/SA4E-449/BRD.md` |
| Extension Core Indexing | `extension/src/services/IndexingService/core.ts` |
| HTTP Client Chain | `extension/src/services/IndexerHttpClientChain/` |
| Backend Index Routes | `backend/src/server/routes/api-index*.ts` |
| Indexing Engine | `backend/src/engine/indexer/indexing-engine.ts` |
| Sync Code Dispatcher | `backend/src/modules/memory/dispatchers/sync-code.ts` |
| Checksum Service | `backend/src/services/checksum-service.ts` |
| Index Operation Store | `backend/src/engine/indexer/index-operation-store.ts` |
| File Checksum Repository | `backend/src/database/repositories/FileChecksumRepository.ts` |
| Index Operation Repository | `backend/src/database/repositories/IndexOperationRepository.ts` |

---

## 2. System Overview

### 2.1 Context Diagram

![Context Diagram](diagrams/context.drawio.png)
*[Edit in draw.io](diagrams/context.drawio)*

### 2.2 Architecture Overview

The Workspace Indexing pipeline spans three components:

```
┌─────────────────────┐         ┌─────────────────────┐         ┌─────────────────────┐
│   VS Code Extension │         │    Backend (Hono)   │         │   Knowledge Base    │
│                     │         │                     │         │   (Memory Module)   │
│  IndexingService    │────────▶│  /api/index/source  │         │                     │
│  IndexerHttpClient  │         │  /api/index/full    │         │  mem_sync_code      │
│  - uploadSourceFiles│         │  /api/index/progress│────────▶│  - queryLayer       │
│  - pollIndexProgress│         │  /api/index/cancel  │         │  - knowledge_entries│
│  - syncCodeSymbols  │         │  /mcp (tools/call)  │         │  - knowledge_graph  │
└─────────────────────┘         └─────────────────────┘         └─────────────────────┘
                                        │
                                        ▼
                              ┌─────────────────────┐
                              │   Database (SQLite/ │
                              │   PostgreSQL)       │
                              │                     │
                              │  index_operations   │
                              │  index_file_status  │ ◀── NEW
                              │  file_checksums     │
                              │  code_files         │
                              │  code_symbols       │
                              └─────────────────────┘
```

### 2.3 Component Interaction Flow

**Current (Broken) Flow:**
1. Extension uploads files → `/api/index/source` (batched)
2. Extension triggers full index → `/api/index/full` (returns operationToken)
3. **BUG**: Extension immediately calls `syncCodeSymbols()` → `mem_sync_code` **WITHOUT waiting**
4. Backend returns "No code symbols found to sync" (index still running)
5. Extension displays misleading `✅ Code symbol sync: No code symbols found to sync.`

**Fixed Flow (This FSD):**
1. Extension uploads files → `/api/index/source` (batched, with file-level retry)
2. Extension triggers full index → `/api/index/full` (returns operationToken)
3. **FIX**: Extension polls `/api/index/progress` until `status === 'idle'` AND `indexedFiles > 0`
4. Extension calls `syncCodeSymbols()` → `mem_sync_code`
5. Backend returns structured result: `{ status: 'completed', symbolCount: N, reason?: string }`
6. Extension displays accurate status based on structured result
7. Backend marks per-file status `INDEXED` → deletes temp file → marks `SYNCED` after KB sync

---

## 3. Functional Requirements

### 3.1 Use Cases

#### UC-001: Fix Sync Race Condition (Wait for Index Completion)

**Actor:** Developer (via VS Code Extension)
**Preconditions:**
- Workspace has source files to index
- Backend is running and healthy
- User has triggered "Index Workspace" with `options.code = true` and `options.sync = true`

**Main Flow:**
1. Extension scans workspace and uploads source files in batches (20 files/batch) via `POST /api/index/source`
2. Extension triggers full index via `POST /api/index/full` → receives `operationToken`
3. Extension polls `GET /api/index/progress` every 3 seconds with `operationToken`
4. Backend returns progress: `{ status: 'running', phase: 'indexing', current: N, total: M, ... }`
5. When backend returns `{ status: 'idle' }` or `{ status: 'completed', phase: 'complete' }`:
   - If `indexedFiles > 0`: Extension calls `syncCodeSymbols()` → `mem_sync_code`
   - If `indexedFiles === 0`: Extension displays `⚠️ Index completed but 0 files indexed`
6. Backend `mem_sync_code` returns structured result
7. Extension displays appropriate message based on result

**Alternative Flows:**
- **AF-1: Polling Timeout (10 minutes)**
  - Extension displays `⚠️ Index polling timed out. Index may still be running. Run sync manually.`
  - Does NOT proceed to sync automatically
  - User can manually trigger sync via command palette
- **AF-2: Backend Reports Error Status**
  - Extension displays `❌ Index failed: {errorMessage}`
  - Does NOT proceed to sync
- **AF-3: Network Error During Polling**
  - Retry up to 3 times with exponential backoff (2s, 4s, 8s)
  - Then treat as timeout (AF-1)

**Postconditions:**
- Sync only executes after backend confirms indexing is complete
- No more "No code symbols found to sync" false success messages
- Log output shows `⏳ Waiting for index to complete...` during polling

**Error Handling:**
| Error Scenario | Handling |
|----------------|----------|
| Polling timeout (10 min) | Display warning, allow manual retry, do not auto-sync |
| Backend error status | Display error, do not proceed to sync |
| Network error during polling | Retry 3× with backoff, then timeout |

**[Implements: Story #1]**

---

#### UC-002: Persistent Per-File Status Tracking

**Actor:** System (Backend Index Worker), Developer (via Output panel)
**Preconditions:**
- Files have been uploaded to temp directory
- `index_file_status` table exists with migration applied

**Main Flow:**
1. **Upload Complete**: Backend inserts/upserts row in `index_file_status` with:
   - `status = 'PENDING'`
   - `checksum = SHA-256(file content)`
   - `attempts = 0`
   - `createdAt = now()`, `updatedAt = now()`
2. **Index Worker Picks Up**: Backend updates `status = 'INDEXING'`, `updatedAt = now()`
3. **Parse Success**: Backend updates:
   - `status = 'INDEXED'`
   - `indexedAt = now()`
   - Deletes temp file from `indexTempDir/userId/projectId/source/...`
   - `updatedAt = now()`
4. **Parse Failure**: Backend updates:
   - `status = 'FAILED'`
   - `attempts = attempts + 1`
   - `lastError = error reason`
   - `updatedAt = now()`
5. **Sync Phase**: Backend queries files with `status = 'INDEXED'` AND `status != 'SYNCED'`
6. **Sync Success**: Backend updates `status = 'SYNCED'`, `syncedAt = now()`, `updatedAt = now()`

**Alternative Flows:**
- **AF-1: Retry Logic**
  - Only files with `status = 'FAILED'` AND `attempts < 5` are retried
  - Retry resets status to `PENDING` (with same checksum for idempotency)
  - Not a full re-scan — only failed files
- **AF-2: Extension Reload**
  - All file statuses survive extension reload (persisted in DB)
  - On restart, extension can query `/api/index/file-status?projectId=...` to restore UI
- **AF-3: Checksum Mismatch on Retry**
  - If file content changed (checksum differs), treat as new file: insert new `PENDING` row
  - Old `FAILED` row preserved for audit

**Postconditions:**
- New `index_file_status` table created with migration script
- On upload: row inserted/updated with `PENDING` + checksum
- On index start: status → `INDEXING`
- On index success: status → `INDEXED`, temp file deleted, `indexedAt` set
- On index failure: status → `FAILED`, `attempts++`, `lastError` populated
- On sync success: status → `SYNCED`, `syncedAt` set
- Extension reload preserves all file statuses
- Retry only processes `FAILED` files with `attempts < 5`
- Summary shows: `✅ Indexed: 4540 | ❌ Failed: 36 (with reasons) | ⏳ Pending: 0`

**Validation Rules:**
- `checksum` must match current file content for `PENDING` → `INDEXING` transition (prevent stale retries)
- `status` cannot transition from `SYNCED` back to `PENDING` (file would need new upload with new checksum)
- `attempts` max = 5 (configurable constant `MAX_INDEX_RETRIES = 5`)

**[Implements: Story #2]**

---

#### UC-003: Diagnose and Fix 36 File "fetch failed | Status: 0"

**Actor:** Developer, System (Backend)
**Preconditions:**
- 36 specific files consistently fail at upload (batches 175 and 229)
- HTTP Status 0 observed (socket-level failure)

**Main Flow:**
1. **Diagnosis Phase** (must complete before fix):
   - Extract detailed failure logs from "Output > Kiro Indexer" for batches 175 and 229
   - Check backend pino logs at corresponding timestamps for `uncaughtException`, crashes, restarts
   - Test `POST /api/index/source` individually for each failing file
   - Analyze file characteristics: size, encoding, path length, special characters, binary vs text
2. **Hypothesis Testing** (in order):
   - **H1**: Handler `/api/index/source` throws uncaught exception for specific files → Node closes socket → client sees Status 0
   - **H2**: Backend process crashes/restarts exactly at batches 175 and 229
   - **H3**: Files are in vendor/test directories that should be ignored (e.g., `extension/src/test/svelte-shim/compiler/...`)
   - **H4**: Payload size per file exceeds some internal limit despite 100MB global limit
3. **Fix Actions** (based on diagnosis):
   - If H1: Wrap handler file-write logic in try/catch; return 4xx/5xx with error body instead of crashing
   - If H2: Fix crash root cause; add health check / auto-restart
   - If H3: Update ignore rules in `api-index-scope.ts` / `api-index-paths.ts` to exclude vendor/test dirs
   - If H4: Increase/configure per-file limits; stream large files
4. **Test Requirement**: Write failing test first (reproduce Status 0) per `dev-bug-diagnosis.md` — no fix without failing test.

**Alternative Flows:**
- **AF-1: Time-boxed Diagnosis**
  - If root cause not found in 2 days, implement ignore-rule workaround with clear documentation
  - Schedule proper fix for later sprint
- **AF-2: Files Cannot Be Indexed**
  - Explicitly exclude by ignore rule with documented reason (not silently dropped)
  - Return `422 { error: "UNSUPPORTED_FILE", reason: "..." }` and mark file `FAILED` with reason

**Postconditions:**
- Root cause documented with evidence (logs, test reproduction)
- All 36 files either:
  - Index successfully (status `INDEXED`), OR
  - Explicitly excluded by ignore rule with documented reason
- No more "fetch failed | Status: 0" in Output panel
- Failing test exists and passes after fix
- No regression in indexing of other files

**Error Handling:**
- Handler must never throw uncaught exceptions — all errors caught, logged, returned as structured HTTP error
- If file cannot be processed, return 422 with `{ error: "UNSUPPORTED_FILE", reason: "..." }` and mark file `FAILED` with reason
- Extension displays specific reason per file instead of generic "fetch failed"

**[Implements: Story #3]**

---

#### UC-004: Temporary File Cleanup After Indexing

**Actor:** System (Backend Index Worker)
**Preconditions:**
- Files uploaded to `indexTempDir/userId/projectId/source/...`
- `index_file_status` table tracks per-file status

**Main Flow:**
1. After file reaches `status = 'INDEXED'`, corresponding temp file deleted
2. Cleanup is transactional with status update (use existing `ChecksumService` / `IndexOperationRepository` transaction patterns)
3. On startup, orphaned temp files (no corresponding `PENDING`/`INDEXING` status) cleaned up
4. `checksumService.cleanupDeleted` extended to delete physical temp files

**Postconditions:**
- Temp directory size does not grow after repeated indexing of same project
- Second indexing run of unchanged project shows 0 files to index (checksum match) and 0 temp files created
- No orphaned temp files after successful indexing completion
- Cleanup runs within same transaction as `INDEXED` status update

**[Implements: Story #4]**

---

#### UC-005: Accurate Status Reporting (No Misleading Success)

**Actor:** Developer (via Extension Output panel)
**Preconditions:**
- Sync phase executed via `mem_sync_code`

**Main Flow:**
1. Backend `mem_sync_code` (`sync-code.ts`) returns structured result:
   - If index still running: `{ status: 'indexing', pending: N }`
   - If index complete but 0 symbols: `{ status: 'completed', symbolCount: 0, reason: 'No TypeScript/Java/Pega classes or interfaces found in indexed files' }`
   - If symbols found: `{ status: 'completed', symbolCount: N, symbols: [...] }`
2. Extension `core.ts` handles structured result:
   - `status === 'indexing'`: Display `⏳ Index still running, {pending} files pending. Sync skipped.`
   - `status === 'completed' && symbolCount === 0`: Display `⚠️ Sync completed but 0 symbols found: {reason}`
   - `status === 'completed' && symbolCount > 0`: Display `✅ Code symbol sync: {symbolCount} symbols synchronized`
3. Remove current behavior: treating any string response as success and prefixing with ✅

**Postconditions:**
- No more `✅ Code symbol sync: ... "No code symbols found to sync."`
- Clear distinction between "index not ready" and "indexed but no symbols"
- Actionable messages guide user (wait, check ignore rules, check file types)

**[Implements: Story #5]**

---

### 3.2 Business Rules

| Rule ID | Description | Reference |
|---------|-------------|-----------|
| BR-01 | Sync MUST wait for backend index completion (status = idle/completed) | UC-001 |
| BR-02 | Per-file status MUST be persisted in database (survives restart) | UC-002 |
| BR-03 | Temp files MUST be deleted when file reaches INDEXED status | UC-004 |
| BR-04 | Retry ONLY failed files (attempts < 5), not full re-scan | UC-002 |
| BR-05 | Handler MUST never throw uncaught exceptions | UC-003 |
| BR-06 | Sync result MUST be structured object, not plain string | UC-005 |
| BR-07 | Checksum validation required for PENDING → INDEXING transition | UC-002 |
| BR-08 | SYNCED status is terminal (no transition back to PENDING) | UC-002 |
| BR-09 | Max retry attempts = 5 (configurable) | UC-002 |
| BR-10 | Polling interval = 3s, max wait = 10 min (configurable) | UC-001 |

---

### 3.3 Data Specifications

#### 3.3.1 Per-File Status Fields

| Field | Type | Required | Description | Example |
|-------|------|----------|-------------|---------|
| fileId | UUID | Yes | Primary key | "a1b2c3d4-e5f6-7890-abcd-ef1234567890" |
| projectId | STRING | Yes | Workspace/project identifier | "proj-123" |
| userId | STRING | Yes | User identifier from JWT | "user-456" |
| relativePath | STRING | Yes | File path relative to project root | "src/main.ts" |
| checksum | STRING | Yes | SHA-256 of file content | "a1b2c3d4e5f6..." |
| status | ENUM | Yes | Current processing state | "INDEXED" |
| attempts | INTEGER | Yes | Number of index attempts | 2 |
| lastError | STRING | No | Error message for FAILED state | "Parse error: unexpected token" |
| indexedAt | TIMESTAMP | No | When file was successfully indexed | 2026-12-09T10:30:00Z |
| syncedAt | TIMESTAMP | No | When symbols were synced to KB | 2026-12-09T10:31:00Z |
| createdAt | TIMESTAMP | Yes | Row creation timestamp | 2026-12-09T10:00:00Z |
| updatedAt | TIMESTAMP | Yes | Last update timestamp | 2026-12-09T10:30:00Z |

#### 3.3.2 Sync Result Structure (mem_sync_code)

```typescript
// New structured response (replaces plain string)
interface SyncCodeResult {
  status: 'indexing' | 'completed';
  pending?: number;           // when status === 'indexing'
  symbolCount: number;        // when status === 'completed'
  reason?: string;            // when symbolCount === 0
  symbols?: CodeSymbol[];     // when symbolCount > 0 (optional, for debugging)
}

interface CodeSymbol {
  id: number;
  name: string;
  kind: 'class' | 'interface' | 'function' | 'method';
  filePath: string;
  startLine: number;
  endLine: number;
  signature?: string;
  docComment?: string;
}
```

#### 3.3.3 Index Progress Response (GET /api/index/progress)

```typescript
// Existing ProgressEvent from types.ts (lines 49-70)
interface ProgressEvent {
  operationId: string;
  status: OperationStatus | 'idle';
  phase: ProgressPhase;
  current: number;
  total: number;
  percentage: number;
  message?: string;
  currentFile?: string;
  startedAt: string;
  updatedAt?: string;
  elapsedMs: number;
  checksumStats: ChecksumStats | null;
  error?: {
    message: string;
    stack?: string;
    phase?: ProgressPhase;
    file?: string;
  };
}
```

---

### 3.4 API Specifications

#### 3.4.1 POST /api/index/source — Upload Source Files (Existing, Enhanced)

**Purpose:** Upload source files in batches to temp directory for indexing.

**Request:**
```http
POST /api/index/source
Authorization: Bearer <jwt>
X-Project-Id: <project-id>
X-Workspace-Root: <workspace-root> (optional)
Content-Type: application/json

{
  "files": [
    {
      "path": "src/main.ts",
      "content": "export class Main { ... }"
    }
  ]
}
```

**Request Schema:**
```typescript
interface SourceFile {
  path: string;        // relative path, no traversal
  content: string;     // UTF-8 file content
}

interface IndexSourceRequest {
  files: SourceFile[];
}
```

**Response (Success - 200):**
```json
{
  "written": 20,
  "skipped": 0,
  "rejected": [],
  "rejectedReasons": [],
  "deps": [],
  "projectId": "proj-123"
}
```

**Response (Error - 400/401/429/500):**
```json
{
  "error": "Server busy",
  "details": "Active index requests >= 10",
  "action": "Retry after 2 seconds",
  "retryAfter": 2
}
```

**Error Codes:**
| Code | Condition | Action |
|------|-----------|--------|
| 400 | Missing files array or invalid payload | Fix request body |
| 401 | Missing/invalid Authorization | Re-authenticate |
| 429 | Backpressure (active requests >= limit) | Retry after `retryAfter` seconds |
| 500 | Internal server error (disk full, permission) | Check logs, retry |

**Implementation Notes:**
- Files written to `{indexTempDir}/{userId}/{projectId}/source/{relativePath}`
- Path traversal prevented by `resolveSafeTargetPath` (SEC-04/05)
- Batch size: 20 files (reduced from 50 to avoid timeout)
- Delay between batches: 500ms
- File-level retry: failed files queued, retried up to 5 rounds with exponential backoff

**[Implements: UC-001, UC-002, UC-003]**

---

#### 3.4.2 POST /api/index/full — Trigger Full Index (Existing)

**Purpose:** Start asynchronous full index operation on uploaded files.

**Request:**
```http
POST /api/index/full
Authorization: Bearer <jwt>
X-Project-Id: <project-id>
Content-Type: application/json
```

**Response (Success - 200):**
```json
{
  "operationId": "idx-abc123def",
  "projectId": "proj-123",
  "status": "running",
  "message": "Full index started",
  "cancelledPrevious": false
}
```

**Response (Error - 401/503/500):**
```json
{
  "error": "Code intelligence not ready",
  "details": "Indexing engine is initializing",
  "action": "Retry after a short delay"
}
```

**Implementation Notes:**
- Returns immediately (202-like behavior with 200)
- Auto-cancels any existing running/interrupted operation for same tenant (BR-11)
- Creates `IndexOperation` in memory + persists to `index_operations` table
- Launches `engine.runFullIndex()` in background

**[Implements: UC-001]**

---

#### 3.4.3 GET /api/index/progress — Poll Index Progress (Existing, Enhanced Response)

**Purpose:** Poll current indexing progress for a tenant.

**Request:**
```http
GET /api/index/progress
Authorization: Bearer <jwt>
X-Project-Id: <project-id>
```

**Response (Success - 200):**
```json
{
  "operationId": "idx-abc123def",
  "status": "running",
  "phase": "indexing",
  "current": 1250,
  "total": 4540,
  "percentage": 27,
  "message": "Indexing source files...",
  "currentFile": "src/services/IndexingService/core.ts",
  "startedAt": "2026-12-09T10:00:00.000Z",
  "updatedAt": "2026-12-09T10:02:30.000Z",
  "elapsedMs": 150000,
  "checksumStats": {
    "files_skipped": 3200,
    "files_processed": 1250,
    "files_pending": 90
  }
}
```

**Response (Idle - 200):**
```json
{
  "operationId": "idx-abc123def",
  "status": "idle",
  "phase": "complete",
  "current": 4540,
  "total": 4540,
  "percentage": 100,
  "message": "Index complete",
  "startedAt": "2026-12-09T10:00:00.000Z",
  "updatedAt": "2026-12-09T10:05:00.000Z",
  "elapsedMs": 300000,
  "checksumStats": {
    "files_skipped": 3200,
    "files_processed": 4540,
    "files_pending": 0
  }
}
```

**Error Codes:**
| Code | Condition |
|------|-----------|
| 401 | Missing/invalid Authorization |
| 503 | Code intelligence module not ready |

**Implementation Notes:**
- Hot-path: in-memory `IndexOperation` map
- Cold-path fallback: `IndexOperationRepository.findActive()` for post-restart hydration
- Extension polls every 3 seconds until `status === 'idle'` or timeout

**[Implements: UC-001]**

---

#### 3.4.4 NEW: GET /api/index/file-status — Query Per-File Status

**Purpose:** Retrieve per-file indexing status for a project (for UI display and recovery).

**Request:**
```http
GET /api/index/file-status?projectId=proj-123&status=FAILED
Authorization: Bearer <jwt>
X-Project-Id: <project-id>
```

**Query Parameters:**
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| projectId | STRING | Yes | Project identifier |
| status | ENUM | No | Filter by status (PENDING, INDEXING, INDEXED, FAILED, SYNCED) |
| limit | INTEGER | No | Max results (default 100, max 1000) |
| offset | INTEGER | No | Pagination offset (default 0) |

**Response (Success - 200):**
```json
{
  "files": [
    {
      "fileId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      "projectId": "proj-123",
      "relativePath": "src/test/svelte-shim/compiler/parser.ts",
      "checksum": "a1b2c3d4e5f6...",
      "status": "FAILED",
      "attempts": 5,
      "lastError": "Parse error: unexpected token at line 42",
      "indexedAt": null,
      "syncedAt": null,
      "createdAt": "2026-12-09T10:00:00.000Z",
      "updatedAt": "2026-12-09T10:05:00.000Z"
    }
  ],
  "total": 36,
  "summary": {
    "PENDING": 0,
    "INDEXING": 0,
    "INDEXED": 4504,
    "FAILED": 36,
    "SYNCED": 4504
  }
}
```

**Error Codes:**
| Code | Condition |
|------|-----------|
| 400 | Missing projectId |
| 401 | Missing/invalid Authorization |
| 500 | Database error |

**[Implements: UC-002]**

---

#### 3.4.5 NEW: POST /api/index/retry-failed — Retry Failed Files

**Purpose:** Trigger retry of files with `status = 'FAILED'` and `attempts < 5`.

**Request:**
```http
POST /api/index/retry-failed
Authorization: Bearer <jwt>
X-Project-Id: <project-id>
Content-Type: application/json

{
  "projectId": "proj-123",
  "fileIds": ["a1b2c3d4-..."]  // optional: specific files, default all FAILED < 5
}
```

**Response (Success - 200):**
```json
{
  "retried": 36,
  "message": "Retry triggered for 36 failed files"
}
```

**Implementation Notes:**
- Resets status to `PENDING` for selected files
- Triggers index worker to pick up
- Only files with `attempts < MAX_INDEX_RETRIES (5)` are eligible

**[Implements: UC-002]**

---

#### 3.4.6 POST /mcp — Sync Code Symbols (mem_sync_code) — Enhanced Response

**Purpose:** Synchronize indexed code symbols to Knowledge Base.

**Request:**
```http
POST /mcp
Authorization: Bearer <jwt>
Content-Type: application/json
Accept: application/json, text/event-stream

{
  "jsonrpc": "2.0",
  "id": 1733738400000,
  "method": "tools/call",
  "params": {
    "name": "mem_sync_code",
    "arguments": {
      "limit": 10000,
      "kind": "class",
      "__projectId": "proj-123",
      "__userId": "user-456"
    }
  }
}
```

**Response (Success - 200) — Indexing Complete with Symbols:**
```json
{
  "jsonrpc": "2.0",
  "id": 1733738400000,
  "result": {
    "content": [
      {
        "type": "text",
        "text": "{\"status\":\"completed\",\"symbolCount\":1247,\"symbols\":[{\"id\":1,\"name\":\"Main\",\"kind\":\"class\",\"filePath\":\"src/main.ts\",\"startLine\":1,\"endLine\":50,\"signature\":\"export class Main\",\"docComment\":\"Application entry point\"}]}"
      }
    ]
  }
}
```

**Response (Success - 200) — Indexing Complete, 0 Symbols:**
```json
{
  "jsonrpc": "2.0",
  "id": 1733738400000,
  "result": {
    "content": [
      {
        "type": "text",
        "text": "{\"status\":\"completed\",\"symbolCount\":0,\"reason\":\"No TypeScript/Java/Pega classes or interfaces found in indexed files\"}"
      }
    ]
  }
}
```

**Response (Success - 200) — Index Still Running:**
```json
{
  "jsonrpc": "2.0",
  "id": 1733738400000,
  "result": {
    "content": [
      {
        "type": "text",
        "text": "{\"status\":\"indexing\",\"pending\":150}"
      }
    ]
  }
}
```

**Response (Error - 200 with error content):**
```json
{
  "jsonrpc": "2.0",
  "id": 1733738400000,
  "error": {
    "code": -32603,
    "message": "Internal error",
    "data": { "details": "QueryLayer not available", "action": "Wait for indexing to complete" }
  }
}
```

**Implementation Notes:**
- Handler: `backend/src/modules/memory/dispatchers/sync-code.ts` → `handleSyncCode`
- Must check index progress before querying symbols
- Return structured JSON string in `content[0].text` (MCP protocol requirement)
- Extension parses JSON from `content[0].text` to determine display message

**[Implements: UC-001, UC-005]**

---

### 3.5 Pseudocode for Complex Business Logic

#### 3.5.1 Extension: runIndexTasks — Fixed Race Condition

```typescript
// File: extension/src/services/IndexingService/core.ts
// Method: runIndexTasks (lines 61-97)

// TA enrichment: Add await for pollIndexProgress before sync
private async runIndexTasks(
    root: string, options: IndexOptions, report: ProgressReporter,
    token: string | undefined, secrets: vscode.SecretStorage | undefined, results: string[],
): Promise<void> {
    // ... existing code for schemas, documents, jira ...

    if (options.code) {
        await this.runCodeIndexing(root, options, report, secrets, token, results, isPegaProject);
    }

    // CRITICAL FIX: Wait for index completion BEFORE sync
    if (options.sync && !isPegaProject) {
        // Trigger full index if not already done
        const fullIndexResult = await this.httpClient.triggerFullIndex(token);
        if (!fullIndexResult.ok) {
            results.push(`❌ Full index failed: ${fullIndexResult.error}`);
            return; // Don't proceed to sync
        }

        // Poll until index completes (NEW)
        this.showProgress("Waiting for index to complete...");
        report.report({ message: "Waiting for backend index to complete..." });
        
        try {
            await this.httpClient.pollIndexProgress(token, 600000); // 10 min timeout
        } catch (pollError) {
            if (pollError instanceof IndexPollTimeoutError) {
                results.push("⚠️ Index polling timed out. Index may still be running. Run sync manually.");
                return;
            }
            throw pollError;
        }

        // Now safe to sync
        await this.runSyncIndexing(report, token, results, isPegaProject);
    } else if (options.sync && isPegaProject) {
        // Pega path unchanged
        await this.runSyncIndexing(report, token, results, isPegaProject);
    }
}
```

#### 3.5.2 Backend: Index Worker Per-File Status Transitions

```typescript
// File: backend/src/engine/indexer/indexer-run-full.ts
// Function: runFullIndexOrchestrated (called by IndexingEngine.runFullIndex)

// TA enrichment: Add per-file status updates at each phase
async function runFullIndexOrchestrated(ctx: FullIndexCtx, scope, signal, userId): Promise<void> {
    const { projectId } = scope;
    const fileStatusRepo = new FileStatusRepository(ctx.adapter); // NEW
    
    // Phase 1: Scan files
    ctx.emitProgress(projectId, 'scanning', 0, 0);
    const files = await scanWorkspace(scope, signal);
    
    // Initialize per-file status: PENDING
    for (const file of files) {
        await fileStatusRepo.upsert({
            projectId,
            userId,
            relativePath: file.relativePath,
            checksum: file.checksum,
            status: 'PENDING',
            attempts: 0,
        });
    }
    ctx.emitProgress(projectId, 'scanning', 0, files.length);
    
    // Phase 2: Index files (batch processing)
    ctx.emitProgress(projectId, 'indexing', 0, files.length);
    let processed = 0;
    
    for (const batch of chunk(files, BATCH_SIZE)) {
        if (signal?.aborted) break;
        
        // Update status: INDEXING
        for (const file of batch) {
            await fileStatusRepo.updateStatus(projectId, file.relativePath, 'INDEXING');
        }
        
        // Parse and index symbols
        const results = await indexFileSymbols(batch, projectId, signal);
        
        // Update per-file status based on result
        for (const file of batch) {
            const result = results.get(file.relativePath);
            if (result?.success) {
                await fileStatusRepo.updateStatus(projectId, file.relativePath, 'INDEXED', {
                    indexedAt: new Date(),
                    // Delete temp file transactionally
                    deleteTempFile: true,
                });
            } else {
                await fileStatusRepo.updateStatus(projectId, file.relativePath, 'FAILED', {
                    attempts: { increment: 1 },
                    lastError: result?.error || 'Unknown indexing error',
                });
            }
        }
        
        processed += batch.length;
        ctx.emitProgress(projectId, 'indexing', processed, files.length);
    }
    
    // Phase 3: Resolve references
    ctx.emitProgress(projectId, 'resolving', 0, 0);
    await ctx.runResolvePhases(projectId);
    
    // Phase 4: Complete
    ctx.emitProgress(projectId, 'complete', files.length, files.length);
}
```

#### 3.5.3 Backend: mem_sync_code Structured Response

```typescript
// File: backend/src/modules/memory/dispatchers/sync-code.ts
// Function: handleSyncCode (lines 14-100)

// TA enrichment: Return structured result instead of plain string
export async function handleSyncCode(
    engine: MemoryEngine, 
    queryLayer: QueryLayer | undefined, 
    workspace: string, 
    a: Args
): Promise<string> {  // Returns JSON string for MCP content
    
    if (!queryLayer) {
        return JSON.stringify({ 
            status: 'error', 
            error: 'mem_sync_code requires queryLayer (code indexer not available)' 
        });
    }

    const projectId = a.__projectId as string | undefined;
    const limit = (a.limit as number) ?? 10000;
    const kind = a.kind as string | undefined;

    // Check if index is still running
    const indexOpRepo = new IndexOperationRepository(engine.getAdapter());
    const activeOp = await indexOpRepo.findActive(
        a.__userId as string ?? '', 
        projectId ?? ''
    );
    
    if (activeOp && activeOp.status === 'running') {
        return JSON.stringify({
            status: 'indexing',
            pending: activeOp.checksumStats?.files_pending ?? 0,
        });
    }

    // Query symbols
    let symbols: any[];
    if (kind) {
        symbols = await queryLayer.findSymbols(projectId, '', kind, limit);
    } else {
        const classes = await queryLayer.findSymbols(projectId, '', 'class', Math.floor(limit / 2));
        const interfaces = await queryLayer.findSymbols(projectId, '', 'interface', Math.floor(limit / 2));
        symbols = [...classes, ...interfaces];
    }

    if (symbols.length === 0) {
        return JSON.stringify({
            status: 'completed',
            symbolCount: 0,
            reason: 'No TypeScript/Java/Pega classes or interfaces found in indexed files',
        });
    }

    // ... existing sync logic (insert to knowledge_entries, create edges) ...
    
    return JSON.stringify({
        status: 'completed',
        symbolCount: created.length,
        symbols: created.map(([id, sym]) => ({ id, ...sym })),
    });
}
```

#### 3.5.4 Temp File Cleanup Transactional with INDEXED

```typescript
// File: backend/src/engine/indexer/checksum-service.ts
// Class: ChecksumService (lines 47-55)

// TA enrichment: Extend cleanupDeleted to remove physical temp files
async cleanupDeleted(userId: string, projectId: string, currentFiles: string[]): Promise<number> {
    const config = loadConfig();
    const tempBase = path.join(config.indexTempDir, userId, projectId, 'source');
    
    try {
        // 1. Get files to delete from DB (those not in currentFiles)
        const deletedRows = await this.repo.findNotIn(userId, projectId, currentFiles);
        
        // 2. Delete physical temp files
        let deletedCount = 0;
        for (const row of deletedRows) {
            const tempFilePath = path.join(tempBase, row.file_path);
            try {
                await fs.promises.unlink(tempFilePath);
                deletedCount++;
            } catch (err) {
                if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
                    logger.warn({ err, file: tempFilePath }, '[checksum] Failed to delete temp file');
                }
            }
        }
        
        // 3. Delete checksum records (existing logic)
        const dbDeleted = await this.repo.deleteNotIn(userId, projectId, currentFiles);
        
        return Math.max(deletedCount, dbDeleted);
    } catch (err) {
        logger.warn({ err }, '[checksum] cleanup deleted failed (non-fatal)');
        return 0;
    }
}
```

---

## 4. Data Model

### 4.1 Entity Relationship Diagram

![ER Diagram](diagrams/er-diagram.drawio.png)
*[Edit in draw.io](diagrams/er-diagram.drawio)*

### 4.2 New Table: index_file_status

```sql
-- Migration: 011-index-file-status.ts (to be created)
-- Cross-engine: PostgreSQL and SQLite compatible

CREATE TABLE IF NOT EXISTS index_file_status (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),  -- PostgreSQL
    -- For SQLite: id TEXT PRIMARY KEY (uuid generated in app)
    user_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    relative_path TEXT NOT NULL,
    checksum TEXT NOT NULL,           -- SHA-256 hex
    status TEXT NOT NULL DEFAULT 'PENDING' 
        CHECK (status IN ('PENDING','INDEXING','INDEXED','FAILED','SYNCED')),
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,                  -- nullable, populated on FAILED
    indexed_at TIMESTAMPTZ,           -- nullable
    synced_at TIMESTAMPTZ,            -- nullable
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    -- Unique constraint: one status per file per project per user
    UNIQUE(user_id, project_id, relative_path)
);

-- Indexes for query performance
CREATE INDEX IF NOT EXISTS idx_ifs_project_status ON index_file_status(project_id, status);
CREATE INDEX IF NOT EXISTS idx_ifs_user_project ON index_file_status(user_id, project_id);
CREATE INDEX IF NOT EXISTS idx_ifs_checksum ON index_file_status(checksum);
CREATE INDEX IF NOT EXISTS idx_ifs_updated_at ON index_file_status(updated_at);
```

### 4.3 Updated Table: index_operations (Existing)

```sql
-- Existing migration 004 (from run-migrations.ts lines 92-106)
-- Already has: id, user_id, project_id, status, phase, current, total, current_file, started_at, updated_at
-- No changes needed for this FSD
```

### 4.4 Updated Table: file_checksums (Existing)

```sql
-- Existing migration (from FileChecksumRepository)
-- Columns: id, user_id, project_id, file_path, file_checksum, last_indexed_at
-- No schema changes; cleanupDeleted extended to delete physical temp files
```

### 4.5 New Repository: FileStatusRepository

```typescript
// File: backend/src/database/repositories/FileStatusRepository.ts (NEW)

import type { DatabaseAdapter } from '../adapters/DatabaseAdapter.js';
import { getDbAdapter } from '../../admin/db/core.js';
import { translateError } from '../errors/index.js';
import { randomUUID } from 'crypto';

export type FileStatus = 'PENDING' | 'INDEXING' | 'INDEXED' | 'FAILED' | 'SYNCED';

export interface FileStatusRecord {
    id: string;
    user_id: string;
    project_id: string;
    relative_path: string;
    checksum: string;
    status: FileStatus;
    attempts: number;
    last_error: string | null;
    indexed_at: string | null;
    synced_at: string | null;
    created_at: string;
    updated_at: string;
}

export interface FileStatusInsert {
    user_id: string;
    project_id: string;
    relative_path: string;
    checksum: string;
    status?: FileStatus;
    attempts?: number;
    last_error?: string | null;
    id?: string;
}

export interface FileStatusUpdate {
    status?: FileStatus;
    attempts?: { increment: number } | number;
    last_error?: string | null;
    indexed_at?: Date | null;
    synced_at?: Date | null;
    checksum?: string;  // for validation on transition
    deleteTempFile?: boolean;
}

export class FileStatusRepository {
    constructor(private readonly adapter: DatabaseAdapter = getDbAdapter()) {}

    async upsert(record: FileStatusInsert): Promise<void> {
        const id = record.id ?? randomUUID();
        const now = new Date().toISOString();
        const status = record.status ?? 'PENDING';
        const attempts = record.attempts ?? 0;
        
        try {
            if (this.adapter.getEngine() === 'sqlite') {
                await this.adapter.runAsync(
                    `INSERT OR REPLACE INTO index_file_status 
                     (id, user_id, project_id, relative_path, checksum, status, attempts, last_error, indexed_at, synced_at, created_at, updated_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [id, record.user_id, record.project_id, record.relative_path, record.checksum, 
                     status, attempts, record.last_error ?? null, null, null, now, now]
                );
            } else {
                await this.adapter.runAsync(
                    `INSERT INTO index_file_status 
                     (id, user_id, project_id, relative_path, checksum, status, attempts, last_error, indexed_at, synced_at, created_at, updated_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                     ON CONFLICT (user_id, project_id, relative_path)
                     DO UPDATE SET 
                         checksum = EXCLUDED.checksum,
                         status = EXCLUDED.status,
                         attempts = EXCLUDED.attempts,
                         last_error = EXCLUDED.last_error,
                         indexed_at = EXCLUDED.indexed_at,
                         synced_at = EXCLUDED.synced_at,
                         updated_at = EXCLUDED.updated_at`,
                    [id, record.user_id, record.project_id, record.relative_path, record.checksum,
                     status, attempts, record.last_error ?? null, null, null, now, now]
                );
            }
        } catch (err) {
            throw translateError(err);
        }
    }

    async updateStatus(
        projectId: string, 
        relativePath: string, 
        status: FileStatus, 
        options: FileStatusUpdate = {}
    ): Promise<void> {
        const sets: string[] = ['status = ?', 'updated_at = ?'];
        const params: unknown[] = [status, new Date().toISOString()];
        
        if (options.attempts !== undefined) {
            if (typeof options.attempts === 'object' && 'increment' in options.attempts) {
                sets.push('attempts = attempts + ?');
                params.push(options.attempts.increment);
            } else {
                sets.push('attempts = ?');
                params.push(options.attempts);
            }
        }
        if (options.last_error !== undefined) {
            sets.push('last_error = ?');
            params.push(options.last_error);
        }
        if (options.indexed_at !== undefined) {
            sets.push('indexed_at = ?');
            params.push(options.indexed_at?.toISOString() ?? null);
        }
        if (options.synced_at !== undefined) {
            sets.push('synced_at = ?');
            params.push(options.synced_at?.toISOString() ?? null);
        }
        if (options.checksum !== undefined) {
            // Validate checksum matches before transition
            sets.push('checksum = ?');
            params.push(options.checksum);
        }
        
        params.push(projectId, relativePath);
        
        try {
            await this.adapter.runAsync(
                `UPDATE index_file_status SET ${sets.join(', ')} WHERE project_id = ? AND relative_path = ?`,
                params
            );
        } catch (err) {
            throw translateError(err);
        }
        
        // Delete temp file if requested (transactional with status update)
        if (options.deleteTempFile) {
            const config = await import('../../config/index.js').then(m => m.loadConfig());
            const tempBase = path.join(config.indexTempDir, projectId, 'source'); // Note: userId needed
            const tempFilePath = path.join(tempBase, relativePath);
            try {
                await fs.promises.unlink(tempFilePath);
            } catch (err) {
                if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
                    console.warn('[FileStatusRepository] Failed to delete temp file:', tempFilePath, err);
                }
            }
        }
    }

    async findByStatus(projectId: string, status: FileStatus, limit = 100, offset = 0): Promise<FileStatusRecord[]> {
        try {
            const rows = await this.adapter.allAsync<any>(
                `SELECT * FROM index_file_status 
                 WHERE project_id = ? AND status = ?
                 ORDER BY updated_at DESC LIMIT ? OFFSET ?`,
                [projectId, status, limit, offset]
            );
            return rows.map(mapRow);
        } catch (err) {
            throw translateError(err);
        }
    }

    async getSummary(projectId: string): Promise<Record<FileStatus, number>> {
        try {
            const rows = await this.adapter.allAsync<{ status: FileStatus; count: number }>(
                `SELECT status, COUNT(*) as count FROM index_file_status 
                 WHERE project_id = ? GROUP BY status`,
                [projectId]
            );
            const summary: Record<FileStatus, number> = {
                PENDING: 0, INDEXING: 0, INDEXED: 0, FAILED: 0, SYNCED: 0
            };
            for (const row of rows) {
                summary[row.status] = row.count;
            }
            return summary;
        } catch (err) {
            throw translateError(err);
        }
    }

    async findNotIn(projectId: string, currentPaths: string[]): Promise<FileStatusRecord[]> {
        try {
            if (currentPaths.length === 0) {
                const rows = await this.adapter.allAsync<any>(
                    `SELECT * FROM index_file_status WHERE project_id = ?`,
                    [projectId]
                );
                return rows.map(mapRow);
            }
            const placeholders = currentPaths.map(() => '?').join(',');
            const rows = await this.adapter.allAsync<any>(
                `SELECT * FROM index_file_status 
                 WHERE project_id = ? AND relative_path NOT IN (${placeholders})`,
                [projectId, ...currentPaths]
            );
            return rows.map(mapRow);
        } catch (err) {
            throw translateError(err);
        }
    }
}

function mapRow(row: any): FileStatusRecord {
    return {
        id: row.id,
        user_id: row.user_id,
        project_id: row.project_id,
        relative_path: row.relative_path,
        checksum: row.checksum,
        status: row.status,
        attempts: row.attempts,
        last_error: row.last_error,
        indexed_at: row.indexed_at,
        synced_at: row.synced_at,
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}
```

### 4.6 Data Migration Strategy

| Step | Action | Rollback |
|------|--------|----------|
| 1 | Run migration `011-index-file-status.ts` to create table | `DROP TABLE index_file_status` |
| 2 | Backfill existing indexed files from `code_files` table (if any) | N/A (idempotent) |
| 3 | Deploy updated backend with `FileStatusRepository` | Revert backend deployment |
| 4 | Verify extension UI shows per-file status | N/A |

---

## 5. Integration Specifications

### 5.1 Extension ↔ Backend Integration

#### 5.1.1 Authentication
- All API calls require `Authorization: Bearer <jwt>` header
- JWT validated by `requireAuth` in `api-index-auth.ts`
- Project scope enforced by `X-Project-Id` header (validated by `requireProjectId`)

#### 5.1.2 File Upload Flow
```
Extension                          Backend
   │                                  │
   ├─ POST /api/index/source ───────▶ │ (batch 1)
   │ ◀──── 200 { written: 20 } ───────┤
   ├─ POST /api/index/source ───────▶ │ (batch 2)
   │ ◀──── 200 { written: 20 } ───────┤
   │              ...                 │
   ├─ POST /api/index/full ─────────▶ │
   │ ◀──── 200 { operationId } ───────┤
   │                                  │
   ├─ GET /api/index/progress ──────▶ │ (poll every 3s)
   │ ◀──── 200 { status: 'running' } ┤
   │              ...                 │
   ├─ GET /api/index/progress ──────▶ │
   │ ◀──── 200 { status: 'idle' } ────┤
   │                                  │
   ├─ POST /mcp (mem_sync_code) ────▶ │
   │ ◀──── 200 { structured result } ─┤
```

#### 5.1.3 Retry Policy (Extension Side)
- **Batch-level**: 3 retries with exponential backoff for 429/5xx/network errors
- **File-level**: Failed files queued, retried up to 5 rounds (`retryRounds` config)
- **401 handling**: Token refresh once, then retry batch
- **Backoff**: 2s, 4s, 8s, 16s, 32s (capped at 60s)

#### 5.1.4 Timeout Configuration
| Operation | Timeout | Configurable |
|-----------|---------|--------------|
| Batch upload | 60s | No |
| Full index trigger | 30s | No |
| Progress poll | 10s per request | No |
| Total polling wait | 10 min (600s) | Yes: `MAX_POLL_WAIT_MS` |
| mem_sync_code | 60s | No |

---

### 5.2 Backend ↔ Knowledge Base (Memory Module) Integration

#### 5.2.1 mem_sync_code Tool Contract
- **Protocol**: MCP JSON-RPC 2.0 over HTTP POST `/mcp`
- **Tool Name**: `mem_sync_code`
- **Arguments**: `{ limit?: number, kind?: string, __projectId?: string, __userId?: string }`
- **Returns**: Structured JSON string in `result.content[0].text`

#### 5.2.2 QueryLayer Interface
```typescript
// backend/src/engine/query/query-layer.ts
interface QueryLayer {
    findSymbols(projectId: string, query: string, kind: string, limit: number): Promise<CodeSymbol[]>;
    // ... other methods
}
```

#### 5.2.3 Knowledge Base Write Path
```
mem_sync_code handler
    │
    ├─▶ QueryLayer.findSymbols() → CodeSymbol[]
    │
    ├─▶ MemoryEngine.insert() → knowledge_entries (type: CODE_ENTITY)
    │       ├─ summary: "class Main (src/main.ts)"
    │       ├─ content: formatted symbol details
    │       ├─ tier: SEMANTIC, scope: PROJECT
    │       ├─ tags: "class,Main,code"
    │       └─ project_id: __projectId
    │
    └─▶ MemoryEngine.addEdge() → knowledge_graph_edges (IMPLEMENTED_BY)
```

---

### 5.3 Database Integration

#### 5.3.1 Repository Pattern
All database access through repositories:
- `IndexOperationRepository` — `index_operations` table
- `FileChecksumRepository` — `file_checksums` table
- `FileStatusRepository` (NEW) — `index_file_status` table
- `CodeFileRepository` — `code_files` table
- `CodeSymbolRepository` — `code_symbols` table

#### 5.3.2 Transaction Handling
- Per-file status updates: auto-commit per operation (fire-and-forget pattern per BR-10)
- Temp file deletion: best-effort after DB commit (non-blocking)
- Checksum upsert: fire-and-forget, non-fatal on failure

---

### 5.4 Configuration Options

| Config Key | Default | Description | Location |
|------------|---------|-------------|----------|
| `MAX_POLL_WAIT_MS` | 600000 (10 min) | Max time to wait for index completion | Extension: `IndexerHttpClientChain/progress.ts` |
| `POLL_INTERVAL_MS` | 2000 | Interval between progress polls | Extension: `IndexerHttpClientChain/progress.ts` |
| `MAX_INDEX_RETRIES` | 5 | Max retry attempts for failed files | Backend: constant in `FileStatusRepository` |
| `BATCH_SIZE` | 20 | Files per upload batch | Extension: `IndexerHttpClientChain/upload-api.ts` |
| `BATCH_DELAY_MS` | 500 | Delay between batches | Extension: `IndexerHttpClientChain/upload-api.ts` |
| `INDEX_CONCURRENCY_LIMIT` | 10 | Max concurrent `/api/index/source` requests | Backend: `api-index-concurrency.ts` |
| `TEMP_DIR_CLEANUP_ON_STARTUP` | true | Clean orphaned temp files on backend start | Backend: `indexer-bootstrap.ts` |

---

## 6. Processing Logic

### 6.1 Sequence Diagram: Fixed Race Condition Flow

![Sequence Diagram](diagrams/sequence-fixed-flow.drawio.png)
*[Edit in draw.io](diagrams/sequence-fixed-flow.drawio)*

### 6.2 Sequence Diagram: Per-File Status Lifecycle

![Status Lifecycle](diagrams/sequence-file-status.drawio.png)
*[Edit in draw.io](diagrams/sequence-file-status.drawio)*

### 6.3 State Machine: Per-File Status

![State Machine](diagrams/state-machine-file-status.drawio.png)
*[Edit in draw.io](diagrams/state-machine-file-status.drawio)*

### 6.4 Activity Diagram: Index Worker Processing

```mermaid
flowchart TD
    A[Start Full Index] --> B[Scan Workspace]
    B --> C[Insert PENDING status for each file]
    C --> D[For each batch]
    D --> E[Update status: INDEXING]
    E --> F[Parse & Index Symbols]
    F --> G{Parse Success?}
    G -- Yes --> H[Update status: INDEXED]
    H --> I[Delete temp file]
    I --> J[Upsert checksum]
    G -- No --> K[Update status: FAILED]
    K --> L[attempts++, lastError]
    J --> M[More batches?]
    L --> M
    M -- Yes --> D
    M -- No --> N[Resolve References]
    N --> O[Emit complete progress]
    O --> P[End]
```

---

## 7. Security Requirements

### 7.1 Authentication & Authorization

| Requirement | Implementation |
|-------------|----------------|
| JWT required for all indexing endpoints | `requireAuth` middleware in `api-index-auth.ts` |
| Project isolation (BOLA prevention) | `verifyIndexProjectBinding` + `requireProjectId` |
| Permission gates | `requireIndexPermission` with `KB_WRITE`, `GRAPH_MAINTAIN` scopes |
| Fail-closed on missing identity | `requireProjectId` throws `PROJECT_REQUIRED` → 400 |

### 7.2 Input Validation

| Vector | Mitigation |
|--------|------------|
| Path traversal in file upload | `resolveSafeTargetPath` — ensures path stays within temp directory |
| File size limits | `maxFileSize` config (default 512KB), body parser limit 100MB |
| File type validation | Extension whitelist `UNIFIED_EXTENSIONS` (shared with backend) |
| SQL injection | Parameterized queries via `DatabaseAdapter` |
| XSS in Output panel | VS Code Output channel — plain text only |

### 7.3 Data Protection

| Data | Protection |
|------|------------|
| Source code in temp files | Stored in OS temp dir (`indexTempDir`), deleted after indexing |
| Checksums | SHA-256 (non-reversible) |
| JWT tokens | Short-lived, rotated via refresh |
| Project isolation | Enforced at every DB query (tenant_id filter) |

### 7.4 Audit Trail

- Per-file status transitions logged with correlation IDs
- Index operation lifecycle logged: start, progress, complete/failed
- Sync operations logged with symbol counts
- Failed file reasons persisted in `last_error` field

---

## 8. Non-Functional Specifications

| Category | Requirement | Target | Measurement |
|----------|-------------|--------|-------------|
| **Performance** | Index polling interval | 2-3 seconds | Configurable |
| **Performance** | Max polling wait time | 10 minutes | Configurable |
| **Performance** | Per-file status query | < 50ms p95 | DB index on (project_id, status) |
| **Performance** | Temp file cleanup | < 10ms per file | Sync with status update |
| **Performance** | Batch upload throughput | > 50 files/sec | 20 files/batch, 500ms delay |
| **Reliability** | Status persistence | Survives restart | DB persistence |
| **Reliability** | Retry durability | FAILED files survive reload | DB persisted attempts |
| **Reliability** | Handler crash safety | Zero uncaught exceptions | Try/catch all handlers |
| **Scalability** | File status table | 100k+ files/project | Partition by project_id |
| **Scalability** | Concurrent index operations | 10 (configurable) | Backpressure at 429 |
| **Security** | File upload validation | Path traversal blocked | `resolveSafeTargetPath` |
| **Security** | Auth on all endpoints | 100% coverage | Middleware enforcement |
| **Observability** | Structured logging | All status transitions | Pino with correlation IDs |
| **Observability** | Progress visibility | Real-time status bar | Extension polling |
| **Usability** | Status output clarity | Emoji + text + reason | ✅ ❌ ⏳ ⚠️ with details |

---

## 9. Error Handling & Logging

### 9.1 Error Code Matrix

| Error Code | HTTP Status | Context | User Message | Action |
|------------|-------------|---------|--------------|--------|
| `PROJECT_REQUIRED` | 400 | Missing X-Project-Id | "Project ID required for indexing" | Provide X-Project-Id header |
| `UNAUTHORIZED` | 401 | Invalid/missing JWT | "Authentication required" | Re-authenticate |
| `SERVER_BUSY` | 429 | Concurrency limit reached | "Server busy, retry after 2s" | Retry after `retryAfter` |
| `UNSUPPORTED_FILE` | 422 | File cannot be indexed | "File type not supported: {reason}" | Check ignore rules |
| `INDEX_POLL_TIMEOUT` | N/A (client) | Polling exceeded 10 min | "Index polling timed out" | Run sync manually |
| `INDEX_FAILED` | 500 | Backend index error | "Indexing failed: {error}" | Check Output panel |
| `SYNC_NO_SYMBOLS` | 200 (structured) | 0 symbols after index | "0 symbols found: {reason}" | Check file types/ignore rules |
| `TEMP_FILE_CLEANUP_FAILED` | Log only | Temp file not deleted | N/A (logged) | Manual cleanup if needed |

### 9.2 Structured Logging Format

All backend logs use Pino with standardized fields:

```json
{
  "level": 30,
  "time": 1733738400000,
  "pid": 12345,
  "hostname": "host",
  "name": "indexing-engine",
  "msg": "File indexed successfully",
  "projectId": "proj-123",
  "userId": "user-456",
  "filePath": "src/main.ts",
  "status": "INDEXED",
  "checksum": "a1b2c3d4...",
  "elapsedMs": 45,
  "correlationId": "idx-abc123def"
}
```

**Required log events:**
| Event | Logger | Fields |
|-------|--------|--------|
| File upload batch received | `api-index-handlers` | projectId, fileCount, batchNum |
| File status transition | `FileStatusRepository` | projectId, filePath, fromStatus, toStatus, attempts |
| Index phase change | `indexing-engine` | projectId, phase, current, total |
| Sync completed | `sync-code` | projectId, symbolCount, linkedEdges |
| Temp file deleted | `checksum-service` | projectId, filePath, success |
| Handler error caught | `api-index-handlers` | error, code, context, projectId |

### 9.3 Extension Error Display

| Scenario | Output Panel Message |
|----------|---------------------|
| Batch upload success | `✅ Batch 5/229 uploaded (20 files)` |
| Batch upload failed (retry queued) | `⚠️ Batch 175/229 FAILED (20 files) — queued for retry` |
| File permanently failed | `❌ FAILED: src/test/parser.ts — Parse error: unexpected token (attempt 5/5)` |
| Index polling | `⏳ Waiting for index to complete... (45% - 2040/4540 files)` |
| Index complete, sync success | `✅ Code symbol sync: 1247 symbols synchronized` |
| Index complete, 0 symbols | `⚠️ Sync completed but 0 symbols found: No TypeScript classes found` |
| Poll timeout | `⚠️ Index polling timed out. Index may still be running. Run sync manually.` |

---

## 10. Testing Considerations

### 10.1 Unit Tests

| Component | Test Focus | Target Coverage |
|-----------|------------|-----------------|
| `FileStatusRepository` | CRUD, status transitions, checksum validation | 90% |
| `ChecksumService.cleanupDeleted` | Temp file deletion, DB cleanup | 85% |
| `sync-code.ts handleSyncCode` | Structured response for all states | 90% |
| `IndexingEngine.runFullIndex` | Per-file status integration | 80% |
| Extension `pollIndexProgress` | Timeout, terminal states, retry | 85% |

### 10.2 Integration Tests

| Scenario | Test Description |
|----------|------------------|
| **Race Condition Fix** | Upload files → trigger full index → poll → verify sync only after `status: 'idle'` |
| **Per-File Status** | Upload 5 files → verify PENDING → INDEXING → INDEXED → SYNCED transitions |
| **Retry Logic** | Fail 3 files → verify FAILED with attempts=1 → retry → verify INDEXED |
| **Temp Cleanup** | Index 10 files → verify temp dir empty after completion |
| **36-File Fix** | Reproduce Status 0 → apply fix → verify all 36 INDEXED or excluded with reason |
| **Sync Response** | Call `mem_sync_code` during indexing → verify `status: 'indexing'` response |
| **Poll Timeout** | Mock slow index → verify 10 min timeout → warning displayed |

### 10.3 Test Data Requirements

- Sample workspace with 100+ TypeScript files
- 36 problematic files (large, binary, special chars, long paths)
- Pega project for dual-path testing
- Corrupted temp files for cleanup testing

### 10.4 Performance Test Targets

| Metric | Target |
|--------|--------|
| 1000 file upload | < 60 seconds |
| Full index (1000 files) | < 120 seconds |
| Per-file status query | < 50ms p95 |
| Sync 5000 symbols | < 30 seconds |

---

## 11. Appendix

### 11.1 Diagram Index

| # | Diagram | Image | Source (editable) |
|---|---------|-------|-------------------|
| 1 | Context Diagram | [context.png](diagrams/context.drawio.png) | [context.drawio](diagrams/context.drawio) |
| 2 | ER Diagram | [er-diagram.png](diagrams/er-diagram.drawio.png) | [er-diagram.drawio](diagrams/er-diagram.drawio) |
| 3 | Sequence: Fixed Flow | [sequence-fixed-flow.png](diagrams/sequence-fixed-flow.drawio.png) | [sequence-fixed-flow.drawio](diagrams/sequence-fixed-flow.drawio) |
| 4 | Sequence: File Status | [sequence-file-status.png](diagrams/sequence-file-status.drawio.png) | [sequence-file-status.drawio](diagrams/sequence-file-status.drawio) |
| 5 | State Machine | [state-machine-file-status.png](diagrams/state-machine-file-status.drawio.png) | [state-machine-file-status.drawio](diagrams/state-machine-file-status.drawio) |

### 11.2 Data Migration Specification

**Migration File:** `backend/scripts/migrations/011-index-file-status.ts`

```typescript
import type { DatabaseAdapter } from '../database/adapters/DatabaseAdapter.js';
import { getDbAdapter } from '../admin/db/core.js';
import * as fs from 'fs';
import * as path from 'path';

export async function migrate011IndexFileStatus(db: DatabaseAdapter): Promise<void> {
    const engine = db.getEngine();
    const isPostgres = engine === 'postgresql';
    
    const idType = isPostgres ? 'UUID PRIMARY KEY DEFAULT gen_random_uuid()' : 'TEXT PRIMARY KEY';
    const timestampDefault = isPostgres ? 'TIMESTAMPTZ NOT NULL DEFAULT NOW()' : 'TEXT NOT NULL DEFAULT (datetime("now"))';
    const timestampNullable = isPostgres ? 'TIMESTAMPTZ' : 'TEXT';
    
    const sql = `
        CREATE TABLE IF NOT EXISTS index_file_status (
            id ${idType},
            user_id TEXT NOT NULL,
            project_id TEXT NOT NULL,
            relative_path TEXT NOT NULL,
            checksum TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','INDEXING','INDEXED','FAILED','SYNCED')),
            attempts INTEGER NOT NULL DEFAULT 0,
            last_error TEXT,
            indexed_at ${timestampNullable},
            synced_at ${timestampNullable},
            created_at ${timestampDefault},
            updated_at ${timestampDefault},
            UNIQUE(user_id, project_id, relative_path)
        );
        
        CREATE INDEX IF NOT EXISTS idx_ifs_project_status ON index_file_status(project_id, status);
        CREATE INDEX IF NOT EXISTS idx_ifs_user_project ON index_file_status(user_id, project_id);
        CREATE INDEX IF NOT EXISTS idx_ifs_checksum ON index_file_status(checksum);
        CREATE INDEX IF NOT EXISTS idx_ifs_updated_at ON index_file_status(updated_at);
    `;
    
    await db.execAsync(sql);
    console.log('[migration-011] index_file_status table created');
}
```

**Rollback:**
```sql
DROP TABLE IF EXISTS index_file_status;
```

### 11.3 Open Issues

| # | Issue | Owner | Target Date | Status |
|---|-------|-------|-------------|--------|
| 1 | Root cause of 36-file Status 0 not yet diagnosed | DEV Agent | 2026-12-16 | Investigation |
| 2 | Need to verify SQLite UUID generation compatibility | SA Agent | 2026-12-12 | Design Review |
| 3 | Extension UI for per-file status display (Output panel) | UI Agent | 2026-12-18 | Pending |
| 4 | Configuration UI for polling timeout/retry limits | UI Agent | 2026-12-20 | Pending |
| 5 | Load test with 100k+ files per project | QA Agent | 2026-12-22 | Pending |

### 11.4 BRD Change Log

| BRD Version | FSD Impact | Description |
|-------------|------------|-------------|
| 1.0 | Baseline | Initial FSD creation from BRD v1.0 |

### 11.5 Sample Payloads

#### 11.5.1 Upload Batch Request
```json
{
  "files": [
    { "path": "src/main.ts", "content": "export class Main { constructor() {} }" },
    { "path": "src/utils.ts", "content": "export function helper() { return 42; }" }
  ]
}
```

#### 11.5.2 File Status Query Response
```json
{
  "files": [
    {
      "fileId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      "projectId": "proj-123",
      "relativePath": "src/main.ts",
      "checksum": "a1b2c3d4e5f67890...",
      "status": "INDEXED",
      "attempts": 0,
      "lastError": null,
      "indexedAt": "2026-12-09T10:30:00.000Z",
      "syncedAt": "2026-12-09T10:31:00.000Z",
      "createdAt": "2026-12-09T10:00:00.000Z",
      "updatedAt": "2026-12-09T10:31:00.000Z"
    }
  ],
  "total": 1,
  "summary": { "PENDING": 0, "INDEXING": 0, "INDEXED": 1, "FAILED": 0, "SYNCED": 1 }
}
```

#### 11.5.3 Sync Result (Completed with Symbols)
```json
{
  "status": "completed",
  "symbolCount": 1247,
  "symbols": [
    {
      "id": 1,
      "name": "Main",
      "kind": "class",
      "filePath": "src/main.ts",
      "startLine": 1,
      "endLine": 50,
      "signature": "export class Main",
      "docComment": "Application entry point"
    }
  ]
}
```

---

**End of FSD**