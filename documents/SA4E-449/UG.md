# User Guide — SA4E-449: Workspace Indexing Improvements

## Overview

This guide describes the improvements to the Workspace Indexing pipeline in the Code Intelligence Platform, addressing three key issues:

1. **Race Condition Fix** — Code symbol synchronization (`mem_sync_code`) now waits for the full indexing operation to complete before running, eliminating false "No code symbols found to sync" messages.
2. **Per-File Persistent Status** — New `index_file_status` table tracks each file through PENDING → INDEXING → INDEXED → SYNCED states, surviving extension reloads.
3. **36-File "fetch failed | Status: 0" Fix** — Root cause diagnosis and temp file cleanup improvements.

---

## Installation & Setup

### Prerequisites

- Node.js 22.23.4+
- VS Code 1.85+ with the Kiro Code Intelligence extension
- Backend server running (local or remote)

### Backend Server

```bash
# Start backend (from backend/ directory)
npm run dev

# Backend runs on port 48721
# Health check: GET http://localhost:48721/health
```

### VS Code Extension

The extension is installed automatically with the Kiro extension pack. No additional setup required.

---

## Configuration Reference

### Backend Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `CODE_INTEL_INDEX_TEMP_DIR` | OS temp/CodeIntel | Temp directory for uploaded source files |
| `CODE_INTEL_DB` | index.db | SQLite database file name |
| `DATABASE_URL` | - | PostgreSQL connection string (production) |
| `CODE_INTEL_LOG_LEVEL` | info | Pino log level |
| `CODE_INTEL_WATCH` | true | Enable file watcher |

### Extension Settings (settings.json)

| Config Key | Default | Description |
|------------|---------|-------------|
| `sdlcAgents.backend.indexRetryRounds` | 5 | Retry rounds for failed index files |
| `sdlcAgents.backend.toolCallTimeout` | 300000 | Timeout for MCP tool calls (ms) |

### Runtime Constants (Backend)

| Constant | Value | Location |
|----------|-------|----------|
| `MAX_INDEX_RETRIES` | 5 | FileStatusRepository |
| `BATCH_SIZE` | 20 | IndexerHttpClientChain/upload-api.ts |
| `BATCH_DELAY_MS` | 500 | IndexerHttpClientChain/upload-api.ts |
| `INDEX_CONCURRENCY_LIMIT` | 10 | api-index-concurrency.ts |
| `MAX_POLL_WAIT_MS` | 600000 (10 min) | IndexerHttpClientChain/progress.ts |
| `POLL_INTERVAL_MS` | 2000 | IndexerHttpClientChain/progress.ts |

---

## Usage

### 1. Index Workspace (via VS Code Extension)

**Command:** `Kiro: Index Workspace` (Command Palette)

**What happens:**
1. Extension scans workspace for source files (TypeScript, JavaScript, Python, Go, Rust, Kotlin, etc.)
2. Files uploaded in batches of 20 to `/api/index/source`
3. After upload, full index triggered via `POST /api/index/full`
4. **NEW:** Extension polls `/api/index/progress` every 2 seconds until index completes
5. Only after index completes (`status: "idle"`), `mem_sync_code` is called

**Output Panel (Kiro Indexer):**
```
=== Index Workspace Started ===
Scanning and uploading source code files...
Indexing source code: 45% (123/456 files, batch 7/23)
Indexing source code: 100% complete
Running full index on uploaded files...
Waiting for backend index to complete...
⏳ Indexing: 23% (scanning → indexing → resolving)
⏳ Indexing: 67% (current: src/services/IndexingService/core.ts)
✅ Index complete
Syncing code symbols to memory...
✅ Code symbol sync: 1,247 symbols synchronized
```

### 2. Check Per-File Status

**API:** `GET /api/index/file-status?projectId=<project-id>[&status=<STATUS>][&limit=100][&offset=0]`

**Headers:**
- `Authorization: Bearer <jwt>`
- `X-Project-Id: <project-id>`

**Response:**
```json
{
  "files": [
    {
      "fileId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      "projectId": "proj-123",
      "relativePath": "src/main.ts",
      "checksum": "a1b2c3d4e5f6...",
      "status": "SYNCED",
      "attempts": 0,
      "lastError": null,
      "indexedAt": "2026-12-09T10:02:30.000Z",
      "syncedAt": "2026-12-09T10:05:00.000Z",
      "createdAt": "2026-12-09T10:00:00.000Z",
      "updatedAt": "2026-12-09T10:05:00.000Z"
    }
  ],
  "total": 1,
  "summary": {
    "PENDING": 0,
    "INDEXING": 0,
    "INDEXED": 4504,
    "FAILED": 36,
    "SYNCED": 4504
  }
}
```

**Status Values:**
| Status | Description |
|--------|-------------|
| `PENDING` | File uploaded, waiting to be indexed |
| `INDEXING` | File currently being parsed/indexed |
| `INDEXED` | File successfully indexed, temp file deleted |
| `FAILED` | Indexing failed (parse error, etc.) |
| `SYNCED` | Symbols synced to Knowledge Base (terminal state) |

### 3. Retry Failed Files

**API:** `POST /api/index/retry-failed`

**Request:**
```json
{
  "projectId": "proj-123",
  "fileIds": ["optional-file-id-1", "optional-file-id-2"]
}
```

**Response:**
```json
{
  "retried": 36,
  "message": "Retry triggered for 36 failed files"
}
```

**Behavior:**
- Resets status to `PENDING` for failed files with `attempts < 5`
- Clears `lastError` and resets `attempts` to 0
- Triggers index worker to reprocess
- If `fileIds` omitted, retries ALL eligible failed files

### 4. Poll Index Progress

**API:** `GET /api/index/progress`

**Response (Running):**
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

**Response (Complete):**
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

### 5. Sync Code Symbols (MCP Tool)

**Tool:** `mem_sync_code`

**Request:**
```json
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

**Response (Indexing Complete with Symbols):**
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

**Response (Index Still Running):**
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

**Response (No Symbols Found):**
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

**SyncCodeResult TypeScript Interface:**
```typescript
interface SyncCodeResult {
  status: 'indexing' | 'completed' | 'error';
  pending?: number;           // when status === 'indexing'
  symbolCount: number;        // when status === 'completed'
  reason?: string;            // when symbolCount === 0
  symbols?: CodeSymbol[];     // when symbolCount > 0 (optional, for debugging)
  error?: string;             // when status === 'error'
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

## User Interface Guide

### Screen 1: Index Progress Status Bar

![Index Progress Status Bar](diagrams/status-bar-indexing.png)

**Key Elements:**

| Element | Description |
|---------|-------------|
| Spinner icon | `$(sync~spin)` indicates active indexing |
| Percentage | Current progress (0-100%) |
| Tooltip | Shows phase, file counts, elapsed time, current file |

**User Actions:**

| Action | Trigger | Expected Result |
|--------|---------|-----------------|
| Start indexing | `Kiro: Index Workspace` command | Status bar shows `$(sync~spin) Indexing: XX%` |
| Wait for completion | Automatic polling | Status bar shows `$(check) Index complete` after 5s |
| View details | Hover status bar | Tooltip shows phase, current file, elapsed time |

### Screen 2: Output Panel (Kiro Indexer)

![Output Panel](diagrams/output-panel.png)

**Key Elements:**

| Element | Description |
|---------|-------------|
| Batch progress | `Indexing source code: XX% (N/M files, batch X/Y)` |
| Full index trigger | `Running full index on uploaded files...` |
| Polling status | `Waiting for backend index to complete...` |
| Progress updates | `⏳ Indexing: 67% (current: src/services/...)` |
| Completion | `✅ Index complete` |
| Sync result | `✅ Code symbol sync: 1,247 symbols synchronized` |
| Error details | `❌ Failed: path/file.ts — Parse error at line 42` |

**User Actions:**

| Action | Trigger | Expected Result |
|--------|---------|-----------------|
| View batch logs | Automatic during indexing | Each batch logged with file count |
| See failed files | Automatic on failure | `✗ Permanent: file.ts — ERROR_CODE: message` |
| Retry failed | Manual via command | `Retrying 36 file(s) not yet saved (round 1/5)...` |
| Verify sync | After index completes | Structured sync result with symbol count |

### Screen 3: File Status Query (API Response)

![File Status API](diagrams/file-status-api.png)

**Key Elements:**

| Element | Description |
|---------|-------------|
| files[] | Array of file status objects |
| total | Total matching files |
| summary | Counts per status (PENDING, INDEXING, INDEXED, FAILED, SYNCED) |

**User Actions:**

| Action | API Call | Expected Result |
|--------|----------|-----------------|
| View all files | `GET /api/index/file-status?projectId=...` | All files with status |
| Filter failures | `GET /api/index/file-status?projectId=...&status=FAILED` | Only failed files |
| Paginate | `GET /api/index/file-status?projectId=...&limit=50&offset=50` | Page 2 of results |

---

## Administration

### Adding a New Project

1. Open workspace in VS Code
2. Run `Kiro: Index Workspace`
3. Project auto-registered on first upload
4. Verify in `project_registry` table

### Monitoring Index Health

**Health Endpoint:** `GET /health`
```json
{
  "status": "healthy",
  "version": "1.55.21",
  "uptime": 25316,
  "tools_loaded": 101,
  "modules": {
    "memory": "ready",
    "codeIntel": "ready",
    "orchestration": "ready"
  }
}
```

**Index Readiness:** `GET /api/index/progress` returns `status: "idle"` when ready.

### Temp Directory Cleanup

- Automatic: Temp files deleted when file reaches `INDEXED` status
- Startup: Orphaned temp files cleaned on backend startup (`TEMP_DIR_CLEANUP_ON_STARTUP=true`)
- Manual: Check `CODE_INTEL_INDEX_TEMP_DIR` for leftover files

### Configuration Hot-Reload

Not supported for indexing config. Restart backend after changing environment variables.

---

## Troubleshooting

### Common Issues

| Issue | Cause | Solution |
|-------|-------|----------|
| `⚠️ Index polling timed out` | Large project > 10 min | Run sync manually via `mem_sync_code` |
| `❌ Full index FAILED` | Backend error (disk, permission) | Check Output panel, retry |
| `❌ 0 symbols found` | No TS/Java/Pega classes in workspace | Check file types, ignore rules |
| `401 Unauthorized` | Expired/missing JWT | Re-authenticate in VS Code |
| `403 Forbidden` | Project ID mismatch | Use correct `X-Project-Id` header |
| `429 Server busy` | Too many concurrent requests | Wait 2s, retry |
| Files stuck in `FAILED` | Max retries (5) reached | Fix file content, then retry |
| Temp files not deleted | Permission denied on unlink | Check file permissions, manual cleanup |

### Error Codes

| Code | HTTP Status | Meaning | Action |
|------|-------------|---------|--------|
| `PROJECT_REQUIRED` | 400 | Missing X-Project-Id | Provide X-Project-Id header |
| `UNAUTHORIZED` | 401 | Invalid/missing JWT | Re-authenticate |
| `SERVER_BUSY` | 429 | Concurrency limit reached | Retry after 2s |
| `UNSUPPORTED_FILE` | 422 | File cannot be indexed | Check ignore rules |
| `INDEX_POLL_TIMEOUT` | N/A | Polling exceeded 10 min | Run sync manually |
| `INDEX_FAILED` | 500 | Backend index error | Check Output panel |
| `SYNC_NO_SYMBOLS` | 200 | 0 symbols after index | Check file types/ignore rules |
| `TEMP_FILE_CLEANUP_FAILED` | Log only | Temp file not deleted | Manual cleanup if needed |

### Log Locations

- **Backend logs:** Console output (Pino structured JSON)
- **Extension logs:** VS Code Output > "Kiro Indexer"
- **MCP tool logs:** Backend console (logger: `sync-code`)

---

## API Reference

### Endpoints Summary

| Method | Path | Purpose | Auth |
|--------|------|---------|------|
| POST | `/api/index/source` | Upload source files (batched) | JWT + Project |
| POST | `/api/index/full` | Trigger full index | JWT + Project |
| GET | `/api/index/progress` | Poll index progress | JWT + Project |
| GET | `/api/index/file-status` | Query per-file status | JWT + Project |
| POST | `/api/index/retry-failed` | Retry failed files | JWT + Project |
| POST | `/mcp` (mem_sync_code) | Sync code symbols | JWT |

### Request/Response Schemas

See [Usage](#usage) section for detailed request/response examples.

---

## FAQ

### Q: Why does sync say "No code symbols found to sync" even though I have code?

**A:** This was the race condition bug (fixed in SA4E-449). The sync used to run before indexing completed. Now the extension waits for `status: "idle"` before calling sync. If you see this message, the index may have failed — check the Output panel.

### Q: My files show as FAILED. How do I fix them?

**A:** 
1. Check the Output panel for the specific error (e.g., "Parse error at line 42")
2. Fix the code issue (syntax error, missing dependency, etc.)
3. Run `POST /api/index/retry-failed` or use the extension's "Retry Failed" command
4. Files with `attempts < 5` will be reset to PENDING and re-indexed

### Q: How do I exclude vendor/test directories from indexing?

**A:** The extension uses `UNIFIED_EXTENSIONS` and excludes common vendor directories (`node_modules`, `dist`, `.git`, `build`, `vendor`, `packages`, etc.). To customize, modify `libraryExcludes` in `upload-api.ts`.

### Q: Why are temp files not being deleted?

**A:** Temp files are deleted transactionally when a file reaches `INDEXED` status. If cleanup fails (permission denied), the file remains and is cleaned on next backend startup. Check file permissions in `CODE_INTEL_INDEX_TEMP_DIR`.

### Q: Can I run indexing on a Pega project?

**A:** Yes. For Pega projects, the extension uses a different path — it downloads rules from the Pega server instead of uploading source files. The sync path is unchanged (uses `sync-pega-rules` endpoint).

### Q: How do I increase the polling timeout for large projects?

**A:** Set `MAX_POLL_WAIT_MS` in backend config (default 600000ms = 10 min). The extension also respects this via `sdlcAgents.backend.toolCallTimeout` setting.

---

## Feature Verification Checklist

| Feature | How to Verify |
|---------|---------------|
| Race Condition Fixed | Trigger index → verify sync only after `status: 'idle'` in progress poll |
| Per-File Status | Upload files → query `/api/index/file-status` → verify PENDING→INDEXED→SYNCED |
| Temp Cleanup | Complete index → verify `indexTempDir` empty |
| Sync Response | Call `mem_sync_code` → verify structured JSON response |
| 36-File Fix | Check Output panel — no "Status: 0" errors |
| Retry Logic | Fail 3 files → verify FAILED with attempts=1 → retry → verify INDEXED |
| Extension Reload | Reload VS Code → query file status → verify statuses persist |

---

## Version History

| Version | Date | Changes |
|---------|------|---------|
| 1.0.0 | 2026-12-09 | Initial release — race condition fix, per-file status, 36-file fix |

---

*This guide covers the SA4E-449 improvements to the Code Intelligence Platform's workspace indexing pipeline. For API schema details, see the TDD document.*