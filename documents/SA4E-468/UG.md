# User Guide — SA4E-468: KB Backlog Drain + Corpus Visibility

## 1. Overview

This guide covers **SA4E-468: KB Enrichment Backlog Drain + Corpus Visibility**, a feature that enables safe management and monitoring of the knowledge base enrichment task queue.

### Feature Purpose

The SA4E-468 feature provides:

1. **Backlog Drain** — Safely re-queue and process 9,133 pending enrichment tasks (`TAG_ENRICHMENT` + `CODE_ENRICHMENT`) with proper classification, backoff, and dead-letter semantics
2. **Corpus Visibility Audit** — Expose visibility controls for `WORKER_FINDING` rows (82.5% of corpus) via an explicit opt-in flag `include_worker_findings`
3. **Data Integrity** — No row deletion; failed tasks are classified and moved to dead-letter state for inspection

### Key Statistics

| Metric | Value |
|--------|-------|
| Total FAILED tasks | 15,372 |
| context_overflow failures | 14,886 (96.9%) |
| PENDING tasks (468 scope) | 9,133 (TAG_ENRICHMENT: 5,222 + CODE_ENRICHMENT: 3,911) |
| WORKER_FINDING rows | 28,589 (82.5% of corpus) |

---

## 2. Usage

### 2.1 Health Check

Verify the service is running:

```bash
curl -s http://127.0.0.1:48721/health
```

**Actual response from running build:**
```json
{
  "status": "healthy",
  "version": "1.0.0",
  "uptime": 538,
  "tools_loaded": 98,
  "modules": {
    "memory": "ready",
    "codeIntel": "ready",
    "orchestration": "ready",
    "analytics": "ready",
    "kbGraph": "ready",
    "utility": "ready",
    "knowledge": "ready",
    "security": "ready",
    "sandbox": "ready",
    "enrichment": "ready"
  }
}
```

### 2.2 Enrichment Status

Check the existing enrichment progress:

```bash
curl -s http://127.0.0.1:48721/api/v1/enrichment/status
```

**Actual response from running build:**
```json
{
  "state": "running",
  "projectId": null,
  "totalRules": 110828,
  "completedRules": 85738,
  "failedRules": 15375,
  "pendingRules": 9715,
  "processingRules": 0,
  "percent": 77,
  "isRunning": true,
  "startedAt": "2026-12-21 22:28:31.436329+00",
  "estimatedCompletion": "2026-12-21T22:28:31.438Z",
  "currentFile": "extension/src/tools/drawio/drawio-parser.ts",
  "lastPollAt": "2026-12-21T22:28:31.410Z",
  "maxConcurrency": 1,
  "activeConcurrency": 0,
  "activeTasks": [{"source": "DiagramGraph"}],
  "recentFailures": [
    {"taskId": 1158228, "symbolName": "parseGeometry", "error": "symbol_not_found: 408094"},
    {"taskId": 1158227, "symbolName": "extractGraph", "error": "symbol_not_found: 408093"},
    {"taskId": 1158224, "symbolName": "DiagramEdge", "error": "symbol_not_found: 408090"},
    {"taskId": 1195445, "symbolName": "SymbolIndex", "error": "invalid byte sequence for encoding \"UTF8\": 0x00"},
    {"taskId": 1190989, "symbolName": "migrate003PendingTasks", "error": "llm_timeout"}
  ]
}
```

### 2.3 Enrichment Failures Dashboard

View detailed failure information with error classification:

```bash
curl -s "http://127.0.0.1:48721/api/v1/enrichment/failures?limit=5"
```

**Actual response from running build:**
```json
{
  "data": null,
  "error": {
    "code": "AUTH_REQUIRED",
    "message": "Authentication required"
  }
}
```
> ⚠️ The failures endpoint requires JWT authentication. Admin credentials are needed.

### 2.4 Backlog Metrics CLI

Generate a snapshot of the backlog and corpus state (actual output from running build):

```bash
cd backend && npm run kb:backlog:metrics
```

**Actual output from running build:**
```
argv: [] · env: KB_BACKLOG_MODE=- KB_BACKLOG_TARGET_DB=- KB_BACKLOG_ALLOW_WRITE=- KB_BACKLOG_ALLOW_PROD=- KB_BACKLOG_BACKUP_VERIFIED=- · mode: PLAN

{
  "measuredAt": "2026-12-21T22:28:57.373Z",
  "projectId": null,
  "queue": {
    "byStatus": {
      "PENDING": 9134,
      "PROCESSING": 0,
      "COMPLETED": 83249,
      "FAILED": 15372
    },
    "byStatusAndType": {
      "COMPLETED": {"CODE_ENRICHMENT": 55731, "TAG_ENRICHMENT": 27518},
      "FAILED": {"CODE_ENRICHMENT": 15372},
      "PENDING": {"CODE_ENRICHMENT": 3911, "TAG_ENRICHMENT": 5223}
    },
    "pendingByType": {"CODE_ENRICHMENT": 3911, "TAG_ENRICHMENT": 5223},
    "failedByErrorClass": {
      "context_overflow": 14886,
      "duplicate_live": 49,
      "network": 91,
      "provider_5xx": 53,
      "symbol_not_found": 292,
      "invalid_utf8": 1
    }
  }
}
```

### 2.5 Backlog Re-queue CLI

Re-queue failed tasks after fixes (e.g., context overflow fix deployed):

**PLAN mode (dry-run, no writes):**
```bash
npm run kb:backlog:requeue:plan
```

**APPLY mode (requires verification):**
```bash
KB_BACKLOG_MODE=apply KB_BACKLOG_ALLOW_WRITE=1 KB_BACKLOG_BACKUP_VERIFIED=1 npm run kb:backlog:requeue:apply
```

### 2.6 Backlog Drain CLI

Execute the bounded drain of pending tasks:

**PLAN mode:**
```bash
npm run kb:backlog:drain:plan
```

**APPLY mode:**
```bash
KB_BACKLOG_MODE=apply KB_BACKLOG_ALLOW_WRITE=1 KB_BACKLOG_BACKUP_VERIFIED=1 KB_BACKLOG_TARGET_DB=sa4e_db_uat npm run kb:backlog:drain:apply
```

### 2.7 Duplicate Resolution Hash CLI

Execute the R7 batch to resolve duplicate live rows:

**PLAN mode:**
```bash
npm run kb:backlog:hash:plan
```

**APPLY mode:**
```bash
KB_BACKLOG_MODE=apply KB_BACKLOG_ALLOW_WRITE=1 KB_BACKLOG_BACKUP_VERIFIED=1 KB_BACKLOG_TARGET_DB=sa4e_db_uat npm run kb:backlog:hash:apply
```

### 2.8 Worker Findings Visibility (MCP Tool)

Make `WORKER_FINDING` rows visible in search results using the `mem_search` tool:

**Without the flag (default, backward-compatible):**
```
mem_search(query: "your search term", limit: 10)
```

**With worker findings enabled (requires session prefix):**
```
mem_search(query: "your search term", include_worker_findings: true, source_prefix: "worker-findings/<sessionId>/")
```

⚠️ **Important:** When `include_worker_findings: true`, a `source_prefix` parameter is **required** for security. The prefix must be session-shaped (e.g., `temp-kb/abc123/` or `worker-findings/abc123-four-part-uuid/`).

---

## 3. Key Elements Table

### 3.1 Configuration Variables

| Variable | Default | Purpose |
|----------|---------|---------|
| `CODE_INTEL_PORT` | 48721 | Backend HTTP port |
| `DATABASE_URL` | prod secret | PostgreSQL connection |
| `TASK_WORKER_ENABLED` | enabled | Background worker toggle |
| `KB_BACKLOG_MODE` | `plan` | Operation mode (plan/apply) |
| `KB_BACKLOG_TARGET_DB` | `sa4e_db_uat` | Target database for operations |
| `KB_BACKLOG_ALLOW_WRITE` | unset | Write guard (required for apply) |
| `KB_BACKLOG_ALLOW_PROD` | unset | Allow prod database access |
| `KB_BACKLOG_BACKUP_VERIFIED` | unset | Backup verification signal |
| `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` | unset | Allow re-queuing context_overflow rows |

### 3.2 CLI Commands

| Command | Mode | Purpose |
|---------|------|---------|
| `kb:backlog:metrics` | PLAN only | Get backlog + corpus snapshot |
| `kb:backlog:drain:plan` | PLAN | Preview drain candidates |
| `kb:backlog:drain:apply` | APPLY | Execute bounded drain |
| `kb:backlog:requeue:plan` | PLAN | Preview re-queue candidates |
| `kb:backlog:requeue:apply` | APPLY | Re-queue failed tasks |
| `kb:backlog:hash:plan` | PLAN | Preview duplicate resolution |
| `kb:backlog:hash:apply` | APPLY | Execute R7 batch |

### 3.3 Error Classes (Section 4.2 of TDD)

| Error Class | Rows | Verdict | Action |
|-------------|------|---------|--------|
| `context_overflow` | 14,886 | recoverable_after_fix | Re-queue after §5 fix, then dead-letter |
| `symbol_not_found` | 292 | terminal | Dead-letter |
| `network` | 91 | retryable | Retry with backoff |
| `provider_5xx` | 53 | retryable | Retry with backoff |
| `timeout` | 49 | retryable | Retry with backoff |
| `invalid_utf8` | 1 | terminal | Dead-letter |
| `rate_limit` | 0 | retryable | Retry with backoff (30s floor) |
| `duplicate_live` | 49 (R7) | terminal | Dead-letter (R7 resolved) |

### 3.4 HTTP Endpoints

| Endpoint | Method | Auth | Purpose |
|----------|--------|------|---------|
| `/health` | GET | none | Service health check |
| `/api/v1/enrichment/status` | GET | none | Enrichment progress |
| `/api/v1/enrichment/failures` | GET | JWT | Detailed failures with classification |

---

## 4. Troubleshooting Table

| Issue | Symptom | Cause | Resolution |
|-------|---------|-------|------------|
| E-1 | Drain refuses to run with exit code 2 | Missing safety conditions | Set `KB_BACKLOG_ALLOW_WRITE=1` + `KB_BACKLOG_BACKUP_VERIFIED=1` + `KB_BACKLOG_TARGET_DB=sa4e_db_uat` |
| E-2 | Production database access refused | Guard not satisfied | Requires `KB_BACKLOG_ALLOW_PROD=1` + `KB_BACKLOG_BACKUP_VERIFIED=1` + `KB_BACKLOG_ALLOW_WRITE=1` |
| E-3 | `npm run kb:backlog:metrics` exits with `KB_BACKLOG_MODE_CONFLICT` | Attempted to override PLAN-only mode | Remove `KB_BACKLOG_MODE=apply` flag (metrics is read-only) |
| E-4 | Context overflow rows re-created faster than drained | Root cause not fixed first | Deploy §5 fix first, then re-queue |
| E-5 | `include_worker_findings` returns error | Missing session prefix | Provide valid `source_prefix` parameter (e.g., `temp-kb/abc123/`) |
| E-6 | Duplicate INSERT fails with error 23505 | Content hash conflict | Check if task already exists; the index prevents exact duplicates |
| E-7 | High rate_limit failures | Provider throttling | Backoff automatically applied; check provider status |
| E-8 | `dead_lettered_at` column missing | Migration not run | Run migration 009-pending-task-backlog.ts |
| E-9 | Worker tasks appearing in search | Flag enabled incorrectly | Ensure `include_worker_findings` is `false` (default) or provide valid prefix |
| E-10 | Backlog not shrinking after drain | Arrival rate > drain rate | Check verification points; may need to reduce task creation rate |

---

## 5. Safety Guards & Deployment Order

### Prerequisites

1. ✓ Run migration 009 (adds `content_hash`, `next_attempt_at`, `error_class` columns)
2. ✓ Verified backup exists (`backend/backups/sa4e_db_2026-12-16-10-40-49.dump`)
3. ✓ Section 5 (context overflow fix) deployed and tested

### Deployment Sequence

| Step | Action | Environment |
|------|--------|-------------|
| 1 | Deploy code (without drain) | UAT |
| 2 | Verify health endpoint | UAT |
| 3 | Run migration 009 | UAT |
| 4 | Re-queue after context overflow fix | UAT |
| 5 | Execute drain in bounded batches | UAT |
| 6 | QA sign-off on UAT artifacts | — |
| 7 | Repeat steps 1-6 for prod | prod (if QA passes) |

### Abort Conditions

The operator must abort if:
- Target database is not `sa4e_db_uat` (or explicitly allowed prod)
- `KB_BACKLOG_ALLOW_WRITE` / `KB_BACKLOG_BACKUP_VERIFIED` is missing
- Drain exceeds the bounded `KB_BACKLOG_LIMIT`
- Threshold verdict is not `passed`
- QA has not signed off before prod run

---

## 6. Error Codes

| Code | Name | Description |
|------|------|-------------|
| `KB_BACKLOG_MODE_CONFLICT` | Exit 2 | Mode signal conflicts with `KB_BACKLOG_MODE` env var |
| `KB_BACKLOG_REFUSED` | Exit 2 | Missing safety conditions for write operations |
| `KB_BACKLOG_TARGET_DB` | Exit 2 | Target database guard failed |
| `KB_BACKLOG_PROBE_WRITE_LEAK` | Exit 2 | Probe detected unauthorized write |

---

## 7. FAQ

**Q1: Can I delete failed tasks?**
A: No. All 15,372 failed rows are retained for inspection. Terminal failures are marked `dead_lettered_at` but rows remain visible.

**Q2: Why is `include_worker_findings` opt-in by default?**
A: Backward compatibility (Design Principle P-4). Worker findings (82.5% of corpus) are excluded by default; use the flag with proper session prefix to view them.

**Q3: What is the difference between `PLAN` and `APPLY` modes?**
A: `PLAN` is read-only (no writes). `APPLY` executes mutations. Use `:plan` first to preview, then `:apply` with proper safety guards.

**Q4: How does the backoff work?**
A: Exponential: 5s → 10s → 20s → ... capped at 15 minutes with ±20% jitter. `context_overflow` has no backoff (requires explicit re-queue).

**Q5: Where do I find evidence for audit?**
A: The first line of CLI output shows all environment variables and the resolved mode. All operations log with `component: 'kb-backlog'`.