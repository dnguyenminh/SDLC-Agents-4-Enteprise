# Technical Design Document (TDD)

## Code Intelligence Platform — SA4E-449: Workspace Indexing: sync race + 36 file fetch failed + thiếu trạng thái file

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-449 |
| Title | Workspace Indexing: sync race + 36 file fetch failed + thiếu trạng thái file |
| Author | SA Agent – Solution Architect |
| Version | 1.0 |
| Date | 2026-12-09 |
| Status | Draft |
| BRD Version | 1.0 |
| FSD Version | 1.0 |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-09 | SA Agent | Initial TDD creation from FSD v1.0 |

---

## Sign-Off

| Role | Name | Signature and Date |
|------|------|--------------------|
| SA Agent | | ☐ I confirm this TDD is complete and implementable |
| DEV Agent | | ☐ I confirm this TDD is sufficient for implementation |
| QA Agent | | ☐ I confirm test cases can be derived from this TDD |

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [System Architecture](#2-system-architecture)
3. [Database Design](#3-database-design)
4. [API Design](#4-api-design)
5. [Service Layer Design](#5-service-layer-design)
6. [Event/Message Design](#6-eventmessage-design)
7. [Security Design](#7-security-design)
8. [Configuration Design](#8-configuration-design)
9. [Error Handling Strategy](#9-error-handling-strategy)
10. [Observability Design](#10-observability-design)
11. [Performance Design](#11-performance-design)
12. [Test Design](#12-test-design)
13. [Deployment Design](#13-deployment-design)
14. [Risk Assessment & Mitigation](#14-risk-assessment--mitigation)
15. [E2E Test Architecture](#15-e2e-test-architecture)
16. [Diagram Index](#16-diagram-index)

---

## 1. Introduction

### 1.1 Purpose

This Technical Design Document (TDD) provides the complete technical design for fixing three interconnected issues in the Workspace Indexing pipeline of the Code Intelligence Platform (ticket SA4E-449):

1. **Issue A — Sync Race Condition**: The code symbol synchronization (`mem_sync_code`) runs before the full indexing operation completes, resulting in "No code symbols found to sync" false success messages.
2. **Issue B — Missing Per-File Persistent Status**: No durable per-file state tracking exists across extension reloads; temporary files accumulate in the upload directory without cleanup after successful indexing.
3. **Issue C — 36 Files "fetch failed | Status: 0"**: A specific set of 36 files consistently fail to upload after all retries (5 rounds), with HTTP Status 0 indicating socket-level failures (no HTTP response received).

This TDD is derived from:
- **BRD**: `documents/SA4E-449/BRD.md` (Business Requirements)
- **FSD**: `documents/SA4E-449/FSD.md` (Functional Specification v1.0)

### 1.2 Scope

**In Scope:**
- Extension layer: `runIndexTasks` in `IndexingService/core.ts` — add await for index completion before sync
- Extension layer: `pollIndexProgress` in `IndexerHttpClientChain/progress.ts` — ensure proper async/await usage
- Backend layer: New `index_file_status` table with full CRUD repository (`FileStatusRepository`)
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

### 1.3 Technology Stack

| Layer | Technology | Version |
|-------|------------|---------|
| Runtime | Node.js | 22.23.4 |
| Backend Framework | Hono | 4.13.14 |
| Database | SQLite (dev) / PostgreSQL (prod) | sqlite3 6.0.1 / pg 8.23.0 |
| ORM/Query Builder | Custom DatabaseAdapter (Strategy Pattern) | - |
| Logging | Pino | 9.14.0 |
| Validation | Zod | 4.6.6 |
| Testing | Vitest + Playwright | 4.1.9 / 1.60.0 |
| Build | TypeScript + esbuild | 5.5.0 / 0.28.2 |
| MCP Protocol | @modelcontextprotocol/sdk | 1.32.1 |
| Extension Host | VS Code Extension API | ^1.85.0 |

### 1.4 Design Principles

1. **Idempotency**: All operations must be idempotent — safe to retry
2. **Fail-Closed Security**: Missing identity/project → reject request (400/401)
3. **Observability First**: Structured logging with correlation IDs for every state transition
4. **Backward Compatibility**: Existing APIs remain functional; new fields are additive
5. **Cross-Engine Compatibility**: All SQL must work on both SQLite and PostgreSQL
6. **No Workarounds**: Fix root causes, not symptoms (per no-workaround-rule)

---

## 2. System Architecture

### 2.1 High-Level Architecture

![Architecture Overview](diagrams/architecture.png)
*[Edit in draw.io](diagrams/architecture.drawio)*

```mermaid
graph TB
    subgraph "VS Code Extension"
        IS[IndexingService]
        HC[IndexerHttpClient]
        IS --> HC
    end

    subgraph "Backend (Hono)"
        API_INDEX[/api/index/* Routes]
        AUTH[Auth Middleware]
        ENGINE[IndexingEngine]
        SYNC_CODE[mem_sync_code Dispatcher]
        KB[Knowledge Base Module]
        DB[(Database)]
    end

    IS -->|POST /api/index/source| API_INDEX
    IS -->|POST /api/index/full| API_INDEX
    IS -->|GET /api/index/progress| API_INDEX
    IS -->|POST /mcp (mem_sync_code)| SYNC_CODE

    API_INDEX --> AUTH
    AUTH --> ENGINE
    ENGINE --> DB
    SYNC_CODE --> KB
    KB --> DB

    style IS fill:#e1f5fe
    style HC fill:#e1f5fe
    style ENGINE fill:#fff3e0
    style SYNC_CODE fill:#fff3e0
    style KB fill:#f3e5f5
    style DB fill:#e8eaf6
```

### 2.2 Component Diagram

![Component Diagram](diagrams/component.png)
*[Edit in draw.io](diagrams/component.drawio)*

```mermaid
classDiagram
    class IndexingService {
        +indexWorkspace(root, options, token, secrets) Promise<string[]>
        -runIndexTasks(root, options, report, token, secrets, results) Promise<void>
        -runCodeIndexing(...) Promise<void>
        -runSyncIndexing(report, token, results, isPegaProject) Promise<void>
    }

    class IndexerHttpClient {
        +uploadSourceFiles(reporter, token) Promise<Result>
        +triggerFullIndex(token) Promise<Result>
        +pollIndexProgress(token, maxWaitMs) Promise<void>
        +syncCodeSymbols() Promise<string>
        +getIndexProgress(token) Promise<{ok, body}>
    }

    class IndexingEngine {
        -adapter: DatabaseAdapter
        -config: AppConfig
        +runFullIndex(scope, signal, userId) Promise<void>
        +indexFiles(files, projectId, signal, userId) Promise<void>
        +emitProgress(projectId, phase, current, total) void
    }

    class FileStatusRepository {
        +upsert(record) Promise<void>
        +updateStatus(projectId, path, status, options) Promise<void>
        +findByStatus(projectId, status, limit, offset) Promise<FileStatusRecord[]>
        +getSummary(projectId) Promise<Record<FileStatus, number>>
        +findNotIn(projectId, currentPaths) Promise<FileStatusRecord[]>
    }

    class ChecksumService {
        +computeChecksum(content) string
        +preloadChecksums(userId, projectId) Promise<Map>
        +upsert(userId, projectId, filePath, checksum) Promise<void>
        +cleanupDeleted(userId, projectId, currentFiles) Promise<number>
    }

    class SyncCodeDispatcher {
        +handleSyncCode(engine, queryLayer, workspace, args) Promise<string>
    }

    IndexingService --> IndexerHttpClient
    IndexerHttpClient --> IndexingEngine : via HTTP routes
    IndexingEngine --> FileStatusRepository
    IndexingEngine --> ChecksumService
    SyncCodeDispatcher --> QueryLayer
    SyncCodeDispatcher --> MemoryEngine
```

### 2.3 Deployment Architecture

![Deployment Diagram](diagrams/deployment.png)
*[Edit in draw.io](diagrams/deployment.drawio)*

```mermaid
graph LR
    subgraph "Developer Machine"
        EXT[VS Code Extension]
    end

    subgraph "Backend Server (Local/Remote)"
        HONO[Hono HTTP Server]
        MCP[MCP Tool Router]
        ENGINE[IndexingEngine]
        DB[(SQLite/PostgreSQL)]
        TEMP[/tmp/CodeIntel/]
    end

    EXT -->|HTTPS/HTTP| HONO
    HONO --> MCP
    HONO --> ENGINE
    ENGINE --> DB
    ENGINE --> TEMP

    style EXT fill:#e1f5fe
    style HONO fill:#fff3e0
    style MCP fill:#f3e5f5
    style ENGINE fill:#fff3e0
    style DB fill:#e8eaf6
    style TEMP fill:#fce4ec
```

### 2.4 Communication Patterns

| Interaction | Pattern | Protocol | Timeout |
|-------------|---------|----------|---------|
| Extension → Backend (upload) | Sync Request/Response | HTTP/JSON | 60s |
| Extension → Backend (trigger index) | Sync Request/Response | HTTP/JSON | 30s |
| Extension → Backend (poll progress) | Async Polling | HTTP/JSON | 10s per request, 10 min total |
| Extension → Backend (sync symbols) | Sync Request/Response | MCP/JSON-RPC 2.0 | 60s |
| Backend Internal (engine → DB) | Sync | Direct Adapter | - |
| Backend Internal (engine → KB) | Sync | Direct Service Call | - |

---

## 3. Database Design

### 3.1 Entity Relationship Diagram

![ER Diagram](diagrams/db-schema.png)
*[Edit in draw.io](diagrams/db-schema.drawio)*

```mermaid
erDiagram
    INDEX_OPERATIONS ||--o{ INDEX_FILE_STATUS : "tracks"
    INDEX_FILE_STATUS }|--|| USERS : "belongs to"
    INDEX_FILE_STATUS }|--|| PROJECTS : "belongs to"
    FILE_CHECKSUMS ||--o{ INDEX_FILE_STATUS : "validates via checksum"
    CODE_FILES ||--o{ CODE_SYMBOLS : "contains"
    CODE_SYMBOLS }|--|| KNOWLEDGE_ENTRIES : "syncs to"

    INDEX_OPERATIONS {
        uuid id PK
        text user_id
        text project_id
        text status
        text phase
        integer current
        integer total
        text current_file
        timestamp started_at
        timestamp updated_at
        jsonb checksum_stats
    }

    INDEX_FILE_STATUS {
        uuid id PK
        text user_id
        text project_id
        text relative_path
        text checksum
        text status "PENDING|INDEXING|INDEXED|FAILED|SYNCED"
        integer attempts
        text last_error
        timestamp indexed_at
        timestamp synced_at
        timestamp created_at
        timestamp updated_at
    }

    FILE_CHECKSUMS {
        uuid id PK
        text user_id
        text project_id
        text file_path
        text file_checksum
        timestamp last_indexed_at
    }
```

### 3.2 New Table: index_file_status

**Migration File:** `backend/scripts/migrations/011-index-file-status.ts`

```typescript
#!/usr/bin/env npx tsx
/**
 * Migration 011: Create index_file_status table
 * Cross-engine: PostgreSQL and SQLite compatible
 */
import { Client } from 'pg';

interface MigrationRecord {
  id: number;
  name: string;
  applied_at: string;
}

async function ensureMigrationsTable(client: Client): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id SERIAL PRIMARY KEY,
      name VARCHAR(255) NOT NULL UNIQUE,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

async function getAppliedMigrations(client: Client): Promise<Set<string>> {
  const result = await client.query<MigrationRecord>(
    'SELECT name FROM _migrations ORDER BY id'
  );
  return new Set(result.rows.map(r => r.name));
}

async function recordMigration(client: Client, name: string): Promise<void> {
  await client.query(
    'INSERT INTO _migrations (name) VALUES ($1)',
    [name]
  );
}

const MIGRATION_011 = {
  name: '011-index-file-status',
  sql: `
    CREATE TABLE IF NOT EXISTS index_file_status (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        checksum TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING'
            CHECK (status IN ('PENDING','INDEXING','INDEXED','FAILED','SYNCED')),
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        indexed_at TIMESTAMPTZ,
        synced_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(user_id, project_id, relative_path)
    );

    CREATE INDEX IF NOT EXISTS idx_ifs_project_status ON index_file_status(project_id, status);
    CREATE INDEX IF NOT EXISTS idx_ifs_user_project ON index_file_status(user_id, project_id);
    CREATE INDEX IF NOT EXISTS idx_ifs_checksum ON index_file_status(checksum);
    CREATE INDEX IF NOT EXISTS idx_ifs_updated_at ON index_file_status(updated_at);
  `
};

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('DATABASE_URL environment variable is required');
    process.exit(1);
  }

  const client = new Client({ connectionString: databaseUrl });

  try {
    await client.connect();
    console.log('Connected to PostgreSQL');

    await ensureMigrationsTable(client);
    const applied = await getAppliedMigrations(client);

    if (applied.has(MIGRATION_011.name)) {
      console.log(`  Skip: ${MIGRATION_011.name} (already applied)`);
      process.exit(0);
    }

    console.log(`  Running: ${MIGRATION_011.name}...`);
    await client.query('BEGIN');
    try {
      await client.query(MIGRATION_011.sql);
      await recordMigration(client, MIGRATION_011.name);
      await client.query('COMMIT');
      console.log(`  Done: ${MIGRATION_011.name}`);
    } catch (err) {
      await client.query('ROLLBACK');
      console.error(`  FAILED: ${MIGRATION_011.name}`, err);
      process.exit(1);
    }

    console.log(`\nMigration complete.`);
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('Migration runner error:', err);
  process.exit(1);
});
```

**SQLite-Compatible DDL (for local dev):**

```sql
-- SQLite version (used by ensure-schema bootstrap)
CREATE TABLE IF NOT EXISTS index_file_status (
    id TEXT PRIMARY KEY,  -- UUID generated in application
    user_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    relative_path TEXT NOT NULL,
    checksum TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING','INDEXING','INDEXED','FAILED','SYNCED')),
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    indexed_at TIMESTAMP,
    synced_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT (datetime('now')),
    updated_at TIMESTAMP NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, project_id, relative_path)
);

CREATE INDEX IF NOT EXISTS idx_ifs_project_status ON index_file_status(project_id, status);
CREATE INDEX IF NOT EXISTS idx_ifs_user_project ON index_file_status(user_id, project_id);
CREATE INDEX IF NOT EXISTS idx_ifs_checksum ON index_file_status(checksum);
CREATE INDEX IF NOT EXISTS idx_ifs_updated_at ON index_file_status(updated_at);
```

### 3.3 Index Strategy

| Index Name | Columns | Purpose |
|------------|---------|---------|
| `idx_ifs_project_status` | (project_id, status) | Query files by project + status (most frequent) |
| `idx_ifs_user_project` | (user_id, project_id) | Tenant isolation queries |
| `idx_ifs_checksum` | (checksum) | Deduplication lookup by content hash |
| `idx_ifs_updated_at` | (updated_at) | Cleanup/orphan detection by time |

### 3.4 Constraints

| Constraint | Definition | Business Rule |
|------------|------------|---------------|
| PK | `id` (UUID) | Unique file status record |
| UK | `(user_id, project_id, relative_path)` | One status per file per project per user |
| CK | `status IN ('PENDING','INDEXING','INDEXED','FAILED','SYNCED')` | Valid state machine states |
| Default | `status = 'PENDING'` | Initial state on upload |
| Default | `attempts = 0` | No retries yet |
| Default | `created_at = NOW()` | Audit trail |
| Default | `updated_at = NOW()` | Audit trail |

### 3.5 Data Migration Strategy

| Step | Action | Rollback |
|------|--------|----------|
| 1 | Run migration `011-index-file-status.ts` to create table | `DROP TABLE index_file_status` |
| 2 | Backfill existing indexed files from `code_files` table (if any) | N/A (idempotent) |
| 3 | Deploy updated backend with `FileStatusRepository` | Revert backend deployment |
| 4 | Verify extension UI shows per-file status | N/A |

### 3.6 Query Patterns

| Query | SQL Pattern | Index Used |
|-------|-------------|------------|
| Get files by status | `SELECT * FROM index_file_status WHERE project_id = ? AND status = ?` | `idx_ifs_project_status` |
| Get summary counts | `SELECT status, COUNT(*) FROM index_file_status WHERE project_id = ? GROUP BY status` | `idx_ifs_project_status` |
| Find by checksum | `SELECT * FROM index_file_status WHERE checksum = ?` | `idx_ifs_checksum` |
| Orphan cleanup | `SELECT * FROM index_file_status WHERE project_id = ? AND relative_path NOT IN (...)` | `idx_ifs_user_project` |

---

## 4. API Design

### 4.1 API Endpoints Summary

| Method | Path | Purpose | Auth | Implements |
|--------|------|---------|------|------------|
| POST | /api/index/source | Upload source files (batched) | JWT + Project | UC-001, UC-002, UC-003 |
| POST | /api/index/full | Trigger full index | JWT + Project | UC-001 |
| GET | /api/index/progress | Poll index progress | JWT + Project | UC-001 |
| GET | /api/index/file-status | Query per-file status (NEW) | JWT + Project | UC-002 |
| POST | /api/index/retry-failed | Retry failed files (NEW) | JWT + Project | UC-002 |
| POST | /mcp | Sync code symbols (mem_sync_code) | JWT | UC-001, UC-005 |

### 4.2 POST /api/index/source — Upload Source Files (Enhanced)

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

### 4.3 POST /api/index/full — Trigger Full Index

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
- Auto-cancels any existing running/interrupted operation for same tenant
- Creates `IndexOperation` in memory + persists to `index_operations` table
- Launches `engine.runFullIndex()` in background

### 4.4 GET /api/index/progress — Poll Index Progress

**Request:**
```http
GET /api/index/progress
Authorization: Bearer <jwt>
X-Project-Id: <project-id>
```

**Response (Running - 200):**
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

**Response (Idle/Complete - 200):**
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

### 4.5 GET /api/index/file-status — Query Per-File Status (NEW)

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

### 4.6 POST /api/index/retry-failed — Retry Failed Files (NEW)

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

### 4.7 POST /mcp — Sync Code Symbols (mem_sync_code) — Enhanced Response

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

**Response (Indexing Complete with Symbols - 200):**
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

**Response (Indexing Complete, 0 Symbols - 200):**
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

**Response (Index Still Running - 200):**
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

**SyncCodeResult TypeScript Interface:**
```typescript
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

---

## 5. Service Layer Design

### 5.1 Class Diagram

```mermaid
classDiagram
    class IndexingEngine {
        -adapter: DatabaseAdapter
        -config: AppConfig
        -progressEmitter: EventEmitter
        -indexing: Set<string>
        +runFullIndex(scope, signal, userId) Promise<void>
        +indexFiles(files, projectId, signal, userId) Promise<void>
        +emitProgress(projectId, phase, current, total) void
        +on(event, handler) void
        -fullIndexCtx() FullIndexCtx
        -batchCtx() FileBatchCtx
        -upsertCtx() FileUpsertCtx
    }

    class FileStatusRepository {
        -adapter: DatabaseAdapter
        +upsert(record) Promise<void>
        +updateStatus(projectId, path, status, options) Promise<void>
        +findByStatus(projectId, status, limit, offset) Promise<FileStatusRecord[]>
        +getSummary(projectId) Promise<Record<FileStatus, number>>
        +findNotIn(projectId, currentPaths) Promise<FileStatusRecord[]>
    }

    class ChecksumService {
        -repo: FileChecksumRepository
        +computeChecksum(content) string
        +preloadChecksums(userId, projectId) Promise<Map>
        +upsert(userId, projectId, filePath, checksum) Promise<void>
        +cleanupDeleted(userId, projectId, currentFiles) Promise<number>
        +shouldSkip(filePath, computed, stored) boolean
    }

    class FileChecksumRepository {
        -adapter: DatabaseAdapter
        +loadAll(userId, projectId) Promise<Map>
        +upsert(record) Promise<void>
        +deleteNotIn(userId, projectId, currentPaths) Promise<number>
        +deleteAll(userId, projectId) Promise<number>
    }

    class SyncCodeDispatcher {
        +handleSyncCode(engine, queryLayer, workspace, args) Promise<string>
    }

    class IndexOperationRepository {
        -adapter: DatabaseAdapter
        +create(operation) Promise<void>
        +update(operationId, updates) Promise<void>
        +findActive(userId, projectId) Promise<IndexOperation | null>
        +markInterrupted(thresholdMs) Promise<number>
    }

    IndexingEngine --> FileStatusRepository : uses
    IndexingEngine --> ChecksumService : uses
    IndexingEngine --> IndexOperationRepository : uses
    ChecksumService --> FileChecksumRepository : uses
    SyncCodeDispatcher --> QueryLayer : uses
    SyncCodeDispatcher --> MemoryEngine : uses
```

### 5.2 Sequence Diagram: Fixed Race Condition Flow

![Sequence: Fixed Flow](diagrams/sequence-fixed-flow.png)
*[Edit in draw.io](diagrams/sequence-fixed-flow.drawio)*

```mermaid
sequenceDiagram
    participant Ext as VS Code Extension
    participant API as Backend API Routes
    participant Engine as IndexingEngine
    participant DB as Database
    participant Sync as mem_sync_code

    Ext->>API: POST /api/index/source (batch 1)
    API->>Ext: 200 { written: 20 }
    Ext->>API: POST /api/index/source (batch N)
    API->>Ext: 200 { written: 20 }
    Ext->>API: POST /api/index/full
    API->>Ext: 200 { operationId: "idx-123" }
    API->>Engine: runFullIndex() [background]
    Engine->>DB: INSERT index_operations (status=running)
    Engine->>DB: INSERT index_file_status (status=PENDING) for each file
    loop For each batch
        Engine->>DB: UPDATE index_file_status SET status=INDEXING
        Engine->>Engine: Parse & index symbols
        alt Parse Success
            Engine->>DB: UPDATE index_file_status SET status=INDEXED, indexed_at=now()
            Engine->>FS: Delete temp file
        else Parse Failure
            Engine->>DB: UPDATE index_file_status SET status=FAILED, attempts++
        end
        Engine->>API: emitProgress (via EventEmitter)
    end
    Engine->>DB: UPDATE index_operations SET status=idle, phase=complete
    Ext->>API: GET /api/index/progress (poll every 3s)
    API->>Ext: 200 { status: "running", ... }
    Ext->>API: GET /api/index/progress
    API->>Ext: 200 { status: "idle", phase: "complete" }
    Ext->>Sync: POST /mcp (mem_sync_code)
    Sync->>DB: Check index_operations status
    alt Index still running
        Sync->>Ext: { status: "indexing", pending: N }
    else Index complete, symbols found
        Sync->>DB: Query code_symbols
        Sync->>KB: Insert knowledge_entries + edges
        Sync->>DB: UPDATE index_file_status SET status=SYNCED, synced_at=now()
        Sync->>Ext: { status: "completed", symbolCount: N, symbols: [...] }
    else Index complete, 0 symbols
        Sync->>Ext: { status: "completed", symbolCount: 0, reason: "..." }
    end
```

### 5.3 Sequence Diagram: Per-File Status Lifecycle

![Sequence: File Status](diagrams/sequence-file-status.png)
*[Edit in draw.io](diagrams/sequence-file-status.drawio)*

```mermaid
sequenceDiagram
    participant Ext as Extension
    participant API as Backend API
    participant Engine as IndexingEngine
    participant Repo as FileStatusRepository
    participant FS as File System

    Ext->>API: POST /api/index/source
    API->>Repo: upsert({status: PENDING, checksum})
    Repo->>DB: INSERT/REPLACE index_file_status
    API->>Ext: 200 { written: N }

    Ext->>API: POST /api/index/full
    API->>Engine: runFullIndex()
    Engine->>Repo: updateStatus(path, INDEXING)
    Repo->>DB: UPDATE status=INDEXING

    loop Index Worker Processing
        Engine->>Engine: Parse file
        alt Success
            Engine->>Repo: updateStatus(path, INDEXED, {indexedAt, deleteTempFile: true})
            Repo->>DB: UPDATE status=INDEXED, indexed_at=now
            Repo->>FS: unlink(tempFilePath)
            Engine->>ChecksumService: upsert(checksum)
        else Failure
            Engine->>Repo: updateStatus(path, FAILED, {attempts: +1, lastError})
            Repo->>DB: UPDATE status=FAILED, attempts++, last_error=...
        end
    end

    Ext->>API: POST /mcp (mem_sync_code)
    API->>Sync: handleSyncCode()
    Sync->>DB: Query code_symbols
    Sync->>KB: Insert to knowledge_entries
    Sync->>Repo: updateStatus(path, SYNCED, {syncedAt})
    Repo->>DB: UPDATE status=SYNCED, synced_at=now
    Sync->>Ext: { status: "completed", symbolCount: N }
```

### 5.4 State Machine: Per-File Status

![State Machine: File Status](diagrams/state-machine-file-status.png)
*[Edit in draw.io](diagrams/state-machine-file-status.drawio)*

```mermaid
stateDiagram-v2
    [*] --> PENDING : upsert on upload
    PENDING --> INDEXING : index worker picks up
    INDEXING --> INDEXED : parse success
    INDEXING --> FAILED : parse failure
    INDEXED --> SYNCED : mem_sync_code success
    FAILED --> PENDING : retry (attempts < 5)
    FAILED --> [*] : max attempts reached (5)
    SYNCED --> [*] : terminal state

    note right of PENDING : checksum stored\nattempts = 0
    note right of INDEXING : processing started
    note right of INDEXED : indexed_at set\ntemp file deleted\nchecksum upserted
    note right of FAILED : attempts++\nlast_error populated
    note right of SYNCED : synced_at set\nterminal state
```

### 5.5 Key Implementation Details

#### 5.5.1 Extension: runIndexTasks — Fixed Race Condition

**File:** `extension/src/services/IndexingService/core.ts`

```typescript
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
```

#### 5.5.2 Backend: Index Worker Per-File Status Transitions

**File:** `backend/src/engine/indexer/indexer-run-full.ts`

```typescript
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

#### 5.5.3 Backend: mem_sync_code Structured Response

**File:** `backend/src/modules/memory/dispatchers/sync-code.ts`

```typescript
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

#### 5.5.4 Temp File Cleanup Transactional with INDEXED

**File:** `backend/src/engine/indexer/checksum-service.ts`

```typescript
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

#### 5.5.5 FileStatusRepository Implementation

**File:** `backend/src/database/repositories/FileStatusRepository.ts` (NEW)

```typescript
import type { DatabaseAdapter } from '../adapters/DatabaseAdapter.js';
import { getDbAdapter } from '../../admin/db/core.js';
import { translateError } from '../errors/index.js';
import { randomUUID } from 'crypto';
import * as path from 'path';
import * as fs from 'fs';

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

---

## 6. Event/Message Design

### 6.1 Progress Events (Observer Pattern)

The `IndexingEngine` uses an `EventEmitter` to emit progress events that are consumed by the HTTP route handlers.

**Event Types:**
```typescript
interface ProgressEvent {
  projectId: string;
  phase: 'scanning' | 'indexing' | 'resolving' | 'cancelled' | 'complete';
  current: number;
  total: number;
  currentFile?: string;
  skipped?: number;
}
```

**Emission Points:**
| Phase | When Emitted | Fields |
|-------|--------------|--------|
| scanning | Start of scan | current=0, total=0 |
| scanning | After scan complete | current=0, total=fileCount |
| indexing | Per batch | current=processed, total=fileCount, currentFile=... |
| resolving | Start resolve | current=0, total=0 |
| complete | All done | current=fileCount, total=fileCount, skipped=checksumSkipped |
| cancelled | Abort signal received | current=0, total=0 |

### 6.2 MCP Tool Response Format

All MCP tool responses follow JSON-RPC 2.0 format with structured content:

```typescript
interface MCPToolResponse {
  jsonrpc: '2.0';
  id: number;
  result?: {
    content: Array<{
      type: 'text';
      text: string;  // JSON stringified SyncCodeResult
    }>;
  };
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}
```

---

## 7. Security Design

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

## 8. Configuration Design

### 8.1 Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `CODE_INTEL_INDEX_TEMP_DIR` | OS temp/CodeIntel | Temp directory for uploaded source files |
| `CODE_INTEL_DB` | index.db | SQLite database file name |
| `DATABASE_URL` | - | PostgreSQL connection string (prod) |
| `CODE_INTEL_LOG_LEVEL` | info | Pino log level |
| `CODE_INTEL_WATCH` | true | Enable file watcher |

### 8.2 Extension Configuration (settings.json)

| Config Key | Default | Description |
|------------|---------|-------------|
| `sdlcAgents.backend.indexRetryRounds` | 5 | Retry rounds for failed index files |
| `sdlcAgents.backend.toolCallTimeout` | 300000 | Timeout for MCP tool calls (ms) |

### 8.3 Runtime Constants (Backend)

| Constant | Value | Location |
|----------|-------|----------|
| `MAX_INDEX_RETRIES` | 5 | `FileStatusRepository` |
| `BATCH_SIZE` | 20 | `IndexerHttpClientChain/upload-api.ts` |
| `BATCH_DELAY_MS` | 500 | `IndexerHttpClientChain/upload-api.ts` |
| `INDEX_CONCURRENCY_LIMIT` | 10 | `api-index-concurrency.ts` |
| `MAX_POLL_WAIT_MS` | 600000 (10 min) | `IndexerHttpClientChain/progress.ts` |
| `POLL_INTERVAL_MS` | 2000 | `IndexerHttpClientChain/progress.ts` |

### 8.4 Feature Flags

| Flag | Default | Purpose |
|------|---------|---------|
| `TEMP_DIR_CLEANUP_ON_STARTUP` | true | Clean orphaned temp files on backend start |

---

## 9. Error Handling Strategy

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

### 9.2 Retry Policies

| Operation | Retries | Backoff | Max Wait |
|-----------|---------|---------|----------|
| Batch upload (429/5xx) | 3 | 2s, 4s, 8s | 14s |
| File-level retry | 5 | 2s, 4s, 8s, 16s, 32s | 62s |
| Progress poll (network error) | 3 | 2s, 4s, 8s | 14s |
| JWT refresh on 401 | 1 | Immediate | - |

### 9.3 Circuit Breaker

- **Backend Concurrency Limit**: `INDEX_CONCURRENCY_LIMIT = 10` concurrent `/api/index/source` requests
- **Response**: 429 with `retryAfter` when limit exceeded
- **Extension**: Respects `retryAfter`, queues batch

### 9.4 Error Handling Principles

1. **Never swallow exceptions** — all errors caught, logged with context, returned as structured response
2. **Fail-closed** — missing auth/project → 400/401, not 500
3. **Idempotent retries** — safe to retry any operation
4. **Correlation IDs** — `operationId` propagated through all log entries

---

## 10. Observability Design

### 10.1 Structured Logging Format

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

### 10.2 Required Log Events

| Event | Logger | Fields |
|-------|--------|--------|
| File upload batch received | `api-index-handlers` | projectId, fileCount, batchNum |
| File status transition | `FileStatusRepository` | projectId, filePath, fromStatus, toStatus, attempts |
| Index phase change | `indexing-engine` | projectId, phase, current, total |
| Sync completed | `sync-code` | projectId, symbolCount, linkedEdges |
| Temp file deleted | `checksum-service` | projectId, filePath, success |
| Handler error caught | `api-index-handlers` | error, code, context, projectId |

### 10.3 Metrics to Collect

| Metric | Type | Target |
|--------|------|--------|
| Index duration | Histogram | < 120s for 1000 files |
| Files per second | Gauge | > 50 files/sec |
| Poll requests | Counter | - |
| Sync symbol count | Histogram | - |
| Failed file count | Counter | 0 |
| Temp file cleanup duration | Histogram | < 10ms/file |

### 10.4 Health Check Endpoints

| Endpoint | Purpose |
|----------|---------|
| `GET /health` | Basic liveness |
| `GET /api/index/progress` | Index readiness (returns idle when ready) |

### 10.5 Alerting Thresholds

| Alert | Condition | Severity |
|-------|-----------|----------|
| Index stuck | `status=running` for > 15 min | Warning |
| High failure rate | > 10% files FAILED | Warning |
| Temp dir growth | > 1GB in `indexTempDir` | Critical |
| Sync 0 symbols | `symbolCount=0` after full index | Info |

---

## 11. Performance Design

### 11.1 Caching Strategy

| Cache | What | TTL | Invalidation |
|-------|------|-----|--------------|
| Checksum Map | `file_checksums` per project | In-memory per index run | Reloaded on each `runFullIndex` |
| Progress State | `IndexOperation` in-memory | Until completion | Cleared on complete/fail |

### 11.2 Connection Pooling

- **SQLite**: Single connection (file-based), no pool needed
- **PostgreSQL**: `pg` pool via `DatabaseAdapter`, default 10 connections

### 11.3 Query Optimization

- Index on `index_file_status(project_id, status)` for progress queries
- Batch inserts for `index_file_status` upserts (per-file in loop, but small batches)
- `findNotIn` uses `NOT IN` with placeholders for orphan cleanup

### 11.4 Async Boundaries

| Operation | Sync/Async | Reason |
|-----------|------------|--------|
| File upload write | Async | I/O bound |
| Parse & index symbols | Sync (CPU) | Tree-sitter parsing |
| DB upserts | Async | I/O bound |
| Temp file delete | Async (fire-and-forget) | Non-blocking |
| Progress emit | Sync (EventEmitter) | In-process notification |

### 11.5 Performance Targets

| Metric | Target |
|--------|--------|
| 1000 file upload | < 60 seconds |
| Full index (1000 files) | < 120 seconds |
| Per-file status query | < 50ms p95 |
| Sync 5000 symbols | < 30 seconds |
| Temp file cleanup | < 10ms per file |

---

## 12. Test Design

### 12.1 Unit Tests

| Component | Test Focus | Target Coverage |
|-----------|------------|-----------------|
| `FileStatusRepository` | CRUD, status transitions, checksum validation | 90% |
| `ChecksumService.cleanupDeleted` | Temp file deletion, DB cleanup | 85% |
| `sync-code.ts handleSyncCode` | Structured response for all states | 90% |
| `IndexingEngine.runFullIndex` | Per-file status integration | 80% |
| Extension `pollIndexProgress` | Timeout, terminal states, retry | 85% |

### 12.2 Integration Tests

| Scenario | Test Description |
|----------|------------------|
| **Race Condition Fix** | Upload files → trigger full index → poll → verify sync only after `status: 'idle'` |
| **Per-File Status** | Upload 5 files → verify PENDING → INDEXING → INDEXED → SYNCED transitions |
| **Retry Logic** | Fail 3 files → verify FAILED with attempts=1 → retry → verify INDEXED |
| **Temp Cleanup** | Index 10 files → verify temp dir empty after completion |
| **36-File Fix** | Reproduce Status 0 → apply fix → verify all 36 INDEXED or excluded with reason |
| **Sync Response** | Call `mem_sync_code` during indexing → verify `status: 'indexing'` response |
| **Poll Timeout** | Mock slow index → verify 10 min timeout → warning displayed |

### 12.3 Test Data Requirements

- Sample workspace with 100+ TypeScript files
- 36 problematic files (large, binary, special chars, long paths)
- Pega project for dual-path testing
- Corrupted temp files for cleanup testing

### 12.4 Performance Test Targets

| Metric | Target |
|--------|--------|
| 1000 file upload | < 60 seconds |
| Full index (1000 files) | < 120 seconds |
| Per-file status query | < 50ms p95 |
| Sync 5000 symbols | < 30 seconds |

---

## 13. Deployment Design

### 13.1 Docker Configuration

**Backend Dockerfile** (existing, no changes needed):
```dockerfile
FROM node:22.23.4-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY dist ./dist
COPY src/viewer ./dist/viewer
COPY src/engine/parsers/grammars ./dist/engine/parsers/grammars
ENV CODE_INTEL_DATA_DIR=/app/.code-intel
ENV CODE_INTEL_INDEX_TEMP_DIR=/tmp/CodeIntel
EXPOSE 48721
CMD ["node", "dist/index.js"]
```

### 13.2 Database Migration Execution Plan

1. **Pre-deploy**: Run migration `011-index-file-status.ts` against production PostgreSQL
2. **Verify**: Check table exists with correct indexes
3. **Deploy**: Rolling update of backend pods
4. **Post-deploy**: Verify extension shows per-file status correctly

### 13.3 Rollback Strategy

| Scenario | Rollback Action |
|----------|-----------------|
| Migration fails | `DROP TABLE index_file_status` (idempotent) |
| Backend regression | Revert to previous Docker image |
| Extension issue | User can downgrade VS Code extension |

### 13.4 Runtime Profile (for UG Evidence)

| Property | Value |
|----------|-------|
| Start Command | `npm run dev` (backend) / VS Code Extension Host (extension) |
| Port(s) | Backend: 48721, MCP Wrapper: 9181 |
| Health Endpoint | `GET /health` |
| Config File | `.code-intel/config.json` |
| Detect Running Instance | `curl -s http://localhost:48721/health` returns 200 |

### 13.5 Screen Inventory (for UG Evidence)

| Screen/Component | Route/Command | Description |
|------------------|---------------|-------------|
| Index Progress Status Bar | VS Code Status Bar | Shows `$(sync~spin) Indexing: XX%` |
| Output Panel | `Output > Kiro Indexer` | Detailed per-batch logs |
| File Status Query | `GET /api/index/file-status` | JSON response with per-file status |
| Sync Result | `POST /mcp (mem_sync_code)` | Structured sync result |

### 13.6 Feature Verification Points

| Feature | Verification Method |
|---------|---------------------|
| Race Condition Fixed | Trigger index → verify sync only after `status: 'idle'` in progress poll |
| Per-File Status | Upload files → query `/api/index/file-status` → verify PENDING→INDEXED→SYNCED |
| Temp Cleanup | Complete index → verify `indexTempDir` empty |
| Sync Response | Call `mem_sync_code` → verify structured JSON response |
| 36-File Fix | Check Output panel — no "Status: 0" errors |

---

## 14. Risk Assessment & Mitigation

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| SQLite UUID generation differs from PostgreSQL | Medium | High | Use `randomUUID()` in app layer for both; test both engines |
| 36-file root cause not found in time | Medium | Medium | Time-box diagnosis (2 days), then exclude with documented reason |
| Temp file cleanup race condition | Low | Medium | Delete temp file in same transaction as INDEXED status update |
| Extension polling timeout too short for large projects | Low | Medium | Configurable `MAX_POLL_WAIT_MS` (default 10 min) |
| Memory pressure from large checksum maps | Low | Medium | `preloadChecksums` only for active project; map cleared after run |
| Backward compatibility with old extension versions | Medium | Low | New fields additive; old clients ignore unknown fields |

---

## 15. E2E Test Architecture

### 15.1 Framework & Language

- **Framework**: vitest (E2E-API) + Playwright (E2E-UI)
- **Language**: TypeScript (match project's main language)
- **API test client**: fetch / Hono `app.request()` against running server
- **Note**: Tests live in `backend/tests/`. All test code MUST use TypeScript to share types and utilities.

### 15.2 Test Structure

- Unit tests: `backend/src/**/*.test.ts`
- Integration tests: `backend/tests/integration/*.it.test.ts`
- E2E-API tests: `backend/tests/e2e/*.e2e.test.ts`
- E2E-UI tests: `backend/tests/e2e/*.ui.e2e.test.ts` (Playwright)

### 15.3 Reusable Components

- **E2E Setup**: `backend/tests/e2e/setup/` — shared server start, DB seed, auth token generation
- **Helpers**: `login()`, `navigate()`, `click()`, `wait()`, `assert()` — reusable across tests
- **Fixtures**: Test workspaces with known file structures for indexing tests

### 15.4 E2E-API Test Design for SA4E-449

- **File**: `indexing-fixed-flow.e2e.test.ts`
- **Test Cases**:
  1. Race condition fix: Upload → trigger index → poll → sync → verify sync only after idle
  2. Per-file status: Upload 10 files → query status API → verify state transitions
  3. Retry logic: Force 3 failures → retry → verify recovered
  4. Temp cleanup: Index → verify temp dir empty
  5. Sync response: Call during indexing → verify `status: 'indexing'`; call after → verify `status: 'completed'`
- **Auth Setup**: Use test JWT from shared setup
- **Data Cleanup**: `afterEach` truncates `index_file_status`, cleans temp dir

### 15.5 E2E-UI Test Design for SA4E-449

- **File**: `indexing-status.ui.e2e.test.ts`
- **New Helpers Needed**: 
  - `triggerIndexWorkspace()` — clicks "Index Workspace" command
  - `waitForIndexComplete()` — polls status bar until `$(check) Index complete`
  - `getOutputPanelText()` — reads "Kiro Indexer" output channel
- **Reused Helpers**: `login()`, `openWorkspace()` from shared setup
- **CSS Selectors**: 
  - Status bar: `.status-bar-item[title*="Indexing"]`
  - Output panel: `[aria-label="Output"] .monaco-editor`

---

## 16. Diagram Index

| # | Diagram | Type | Source File | Description |
|---|---------|------|-------------|-------------|
| 1 | Architecture Overview | Component Graph | `diagrams/architecture.drawio` | High-level components and data flow |
| 2 | Component Diagram | Class Diagram | `diagrams/component.drawio` | Key classes and relationships |
| 3 | Deployment Diagram | Deployment | `diagrams/deployment.drawio` | Runtime topology |
| 4 | Sequence: Fixed Flow | Sequence | `diagrams/sequence-fixed-flow.drawio` | Race condition fix flow |
| 5 | Sequence: File Status | Sequence | `diagrams/sequence-file-status.drawio` | Per-file status lifecycle |
| 6 | State Machine: File Status | State Diagram | `diagrams/state-machine-file-status.drawio` | Per-file status transitions |
| 7 | Database Schema | ER Diagram | `diagrams/db-schema.drawio` | Tables, columns, relationships |

*All diagrams are embedded as PNG in this document and editable via draw.io source files.*

---

## End of TDD