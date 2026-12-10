# Release Notes (RLN)

## Code Intelligence Platform — SA4E-449: Workspace Indexing: sync race + 36 file fetch failed + thiếu trạng thái file

---

## Release Information

| Field | Value |
|-------|-------|
| **Release Version** | v2.1.0 |
| **Release Date** | 2026-12-23 (Planned) |
| **Jira Ticket** | SA4E-449 |
| **Release Type** | Patch (Bug Fixes + Enhancements) |
| **Previous Version** | v2.0.0 |
| **Git Tag** | v2.1.0-sa4e449 |
| **Branch** | `release/sa4e-449` → `master` |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-09 | DevOps Agent | Initial RLN creation from BRD/FSD/TDD |

---

## 1. Release Overview

This release addresses three critical issues in the Workspace Indexing pipeline that have been blocking reliable code intelligence synchronization:

1. **Sync Race Condition**: The symbol synchronization was executing before backend indexing completed, causing misleading "success" messages with zero symbols.

2. **Missing Per-File Status Tracking**: No persistent tracking of individual file indexing state existed, making it impossible to diagnose failures or resume after interruptions.

3. **36 Files Consistently Failing**: A specific set of 36 files in vendor/test directories consistently failed with HTTP Status 0 (socket-level errors), preventing 100% indexing success.

### Impact Summary

| Metric | Before | After |
|--------|--------|-------|
| Sync Reliability | Race condition → false ✅ | Guaranteed post-index sync |
| Failure Visibility | None (lost on reload) | Per-file status: PENDING/INDEXING/INDEXED/FAILED/SYNCED |
| 36 Problematic Files | 100% failure (Status 0) | Indexed successfully OR explicitly excluded |
| Temp File Cleanup | Accumulated indefinitely | Transactional cleanup on INDEXED |
| Retry Logic | Full re-scan | Individual failed file retry (max 5) |

---

## 2. New Features

### 2.1 Per-File Persistent Status Tracking (Issue B)

**User Story**: *As a developer, I want each file to have a durable status (PENDING/INDEXED/FAILED/SYNCED) so that I can track progress and failures across reloads.*

**What's New**:
- New database table `index_file_status` tracks every file through the indexing pipeline
- Status states: `PENDING` → `INDEXING` → `INDEXED` → `SYNCED` (or `FAILED` with retry)
- Survives extension reload, backend restart, network interruption
- Retry logic only processes failed files (attempts < 5), not full re-scan

**User-Facing Changes**:
- Extension Output panel now shows per-file status:
  - `✅ INDEXED: src/main.ts`
  - `❌ FAILED: src/test/parser.ts — Parse error: unexpected token (attempt 3/5)`
  - `⏳ PENDING: src/utils/helpers.ts`
  - `🔄 SYNCED: src/services/api.ts`
- Summary line: `✅ Indexed: 4540 | ❌ Failed: 36 (with reasons) | ⏳ Pending: 0`

**API Endpoints Added**:
- `GET /api/index/file-status?projectId=...` — Query per-file status with filtering
- `POST /api/index/retry-failed` — Trigger retry of failed files only

### 2.2 Sync Race Condition Fix (Issue A)

**User Story**: *As a developer, I want the sync phase to wait for indexing to complete so that symbols are actually available for synchronization.*

**What's New**:
- Extension now polls `/api/index/progress` every 3 seconds after triggering full index
- Sync (`mem_sync_code`) only executes when backend reports `status: 'idle'` AND `indexedFiles > 0`
- 10-minute configurable polling timeout with exponential backoff on network errors

**User-Facing Changes**:
- During polling: `⏳ Waiting for index to complete...` (progress updates every 3s)
- On timeout: `⚠️ Index polling timed out. Index may still be running. Run sync manually.`
- On backend error: `❌ Index failed: {errorMessage}`
- **No more**: `✅ Code symbol sync: ... "No code symbols found to sync."` (false success)

### 2.3 Accurate Status Reporting (Story 5)

**User Story**: *As a developer, I want clear status messages (not misleading ✅) when sync finds 0 symbols so that I understand the actual state.*

**What's New**:
- `mem_sync_code` MCP tool returns structured JSON result instead of plain string
- Three distinct response types:
  - Indexing: `{ "status": "indexing", "pending": 150 }`
  - Completed with symbols: `{ "status": "completed", "symbolCount": 1247, "symbols": [...] }`
  - Completed, 0 symbols: `{ "status": "completed", "symbolCount": 0, "reason": "No TypeScript/Java/Pega classes or interfaces found in indexed files" }`

**User-Facing Changes**:
- Extension parses structured result and displays actionable messages:
  - `⏳ Index still running, 150 files pending. Sync skipped.`
  - `✅ Code symbol sync: 1247 symbols synchronized`
  - `⚠️ Sync completed but 0 symbols found: No TypeScript/Java/Pega classes or interfaces found in indexed files`

### 2.4 Temporary File Cleanup (Story 4)

**User Story**: *As a developer, I want temporary uploaded files to be cleaned up after successful indexing so that disk usage does not grow unbounded.*

**What's New**:
- Temp files deleted transactionally when file reaches `INDEXED` status
- Startup orphan cleanup removes temp files with no corresponding `PENDING`/`INDEXING` status
- `ChecksumService.cleanupDeleted` extended to delete physical temp files

**User-Facing Changes**:
- Temp directory size stays near zero after indexing
- Re-indexing unchanged project: 0 files uploaded, 0 temp files created
- No manual cleanup needed

---

## 3. Bug Fixes

### Issue A: Sync Race Condition (FIXED)

| Aspect | Details |
|--------|---------|
| **Root Cause** | Extension called `syncCodeSymbols()` immediately after `triggerFullIndex()` without waiting for async backend indexing to complete |
| **Symptom** | `✅ Code symbol sync: No code symbols found to sync.` — misleading success message |
| **Fix** | Added `pollIndexProgress()` with 3s interval, 10min timeout in `extension/src/services/IndexingService/core.ts` |
| **Verification** | TC-001, TC-008, TC-009, TC-010 |

### Issue B: Missing Per-File Status (FIXED)

| Aspect | Details |
|--------|---------|
| **Root Cause** | No database table for per-file tracking; status only in RAM, lost on reload |
| **Symptom** | No visibility into which files failed; retry required full re-scan |
| **Fix** | New `index_file_status` table (Migration 011), `FileStatusRepository`, integration in `indexer-run-full.ts` |
| **Verification** | TC-002, TC-006, TC-007, TC-012, TC-013, TC-014 |

### Issue C: 36 Files "fetch failed | Status: 0" (FIXED)

| Aspect | Details |
|--------|---------|
| **Root Cause** | Files in `extension/src/test/svelte-shim/compiler/` and similar vendor/test directories caused handler exceptions → socket close → Status 0 |
| **Symptom** | Batches 175 and 229 consistently failed; 36 files never indexed |
| **Fix** | Two-pronged: (1) Handler try/catch wrapper returns 422 with structured error instead of crashing; (2) Updated ignore rules in `api-index-scope.ts` / `api-index-paths.ts` to exclude vendor/test directories |
| **Verification** | TC-003, TC-015 |

**Note**: If the handler fix alone doesn't resolve all 36 files, the ignore rule exclusion ensures they are explicitly skipped with documented reason (not silently dropped).

---

## 4. Improvements

| # | Improvement | Description |
|---|-------------|-------------|
| 1 | **File-Level Retry** | Only failed files retried (max 5 attempts), not full workspace re-scan |
| 2 | **Checksum Validation** | Prevents stale retries — if file content changed, treated as new file |
| 3 | **Structured Sync Response** | MCP tool returns typed result enabling proper UI handling |
| 4 | **Progress Phase Visibility** | Polling shows scanning → indexing → resolving → complete phases |
| 5 | **Auto-Cancel Previous Index** | New index trigger cancels previous operation for same project |
| 6 | **Backpressure Handling** | 429 responses with `retryAfter` when backend overloaded |
| 7 | **Path Traversal Protection** | `resolveSafeTargetPath` prevents directory escape |
| 8 | **Per-File Size Limit** | 512KB limit enforced per file (not just batch) |
| 9 | **Project Isolation (BOLA)** | All endpoints validate `X-Project-Id` matches JWT claims |
| 10 | **Error Response Sanitization** | No stack traces in production HTTP responses |

---

## 5. Breaking Changes

### ⚠️ API Response Format Change: `mem_sync_code` MCP Tool

**Before (v2.0.0)**:
```json
// Plain text response (treated as success)
"content": [{ "type": "text", "text": "No code symbols found to sync." }]
```

**After (v2.1.0)**:
```json
// Structured JSON in content[0].text
"content": [{ "type": "text", "text": "{\"status\":\"completed\",\"symbolCount\":0,\"reason\":\"No TypeScript/Java/Pega classes or interfaces found in indexed files\"}" }]
```

**Impact**: 
- Extension MUST be updated to parse JSON from `content[0].text`
- Old extension versions will show raw JSON in Output panel
- **Mitigation**: Extension and backend deployed together; no mixed-version compatibility

### ⚠️ New Required Database Table

**Change**: `index_file_status` table must exist (Migration 011)

**Impact**:
- Backend will fail to start if migration not applied
- **Mitigation**: Migration is idempotent and runs automatically in DEV; manual execution required in SIT/UAT/PROD

### ⚠️ Extension Polling Behavior

**Change**: Extension now waits for index completion before sync (default 10 min timeout)

**Impact**:
- Indexing + sync cycle takes longer (waits for backend)
- **Mitigation**: Configurable via `INDEX_POLL_TIMEOUT_MS`; can be disabled via `ENABLE_INDEX_POLLING=false` (not recommended)

---

## 6. Migration Guide

### 6.1 Database Migration

**Required**: Run Migration 011 before deploying new backend version.

```bash
# PostgreSQL (SIT/UAT/PROD)
export DATABASE_URL="postgresql://user:pass@host:5432/dbname"
cd backend
npx tsx scripts/migrations/011-index-file-status.ts

# SQLite (DEV) - Auto-applied on backend start via ensure-schema
npm run dev
```

**Rollback** (Emergency only — DATA LOSS):
```sql
DROP TABLE IF EXISTS index_file_status;
DELETE FROM _migrations WHERE name = '011-index-file-status';
```

### 6.2 Configuration Migration

**New Environment Variables** (add to all environments):

| Variable | Default | Required |
|----------|---------|----------|
| `MAX_INDEX_RETRIES` | `5` | No |
| `INDEX_POLL_INTERVAL_MS` | `3000` | No |
| `INDEX_POLL_TIMEOUT_MS` | `600000` | No |
| `ENABLE_FILE_STATUS_TRACKING` | `true` | No |
| `ENABLE_INDEX_POLLING` | `true` | No |
| `ENABLE_TEMP_CLEANUP` | `true` | No |

**Action**: Add to `.env` / secret manager / config service. Defaults work for most cases.

### 6.3 Ignore Rules Update

**Files Modified**:
- `extension/src/services/IndexerHttpClientChain/api-index-scope.ts`
- `extension/src/services/IndexerHttpClientChain/api-index-paths.ts`

**Change**: Added patterns to exclude vendor/test directories:
```typescript
// Added to ignore patterns
'**/test/**',
'**/vendor/**',
'**/svelte-shim/**',
'**/node_modules/**',
```

**Impact**: Files in these directories will no longer be uploaded for indexing. If any legitimate code exists in these paths, update ignore rules accordingly.

### 6.4 Extension Update

**Required**: Users must update VS Code Extension to v2.1.0-sa4e449.

**Distribution**:
- VS Code Marketplace (public)
- Internal distribution (private)
- Manual VSIX install: `code --install-extension code-intelligence-2.1.0-sa4e449.vsix`

**Backward Compatibility**: 
- Extension v2.1.0 requires Backend v2.1.0 (due to structured sync response)
- Backend v2.1.0 works with Extension v2.0.0 (legacy sync still functions but shows raw JSON)

---

## 7. Known Issues & Limitations

| ID | Issue | Severity | Workaround | Target Fix |
|----|-------|----------|------------|------------|
| KI-001 | Polling timeout too aggressive for very large projects (>10k files) | Medium | Increase `INDEX_POLL_TIMEOUT_MS` to 1800000 (30 min) | v2.1.1 |
| KI-002 | Per-file status table may grow large over time (millions of rows) | Low | Add TTL cleanup job for old SYNCED entries; partition by projectId | v2.2.0 |
| KI-003 | 36 files excluded by ignore rules — not actually indexed | Low | If these files contain needed symbols, move them out of test/vendor dirs | v2.1.1 (if needed) |
| KI-004 | Extension reload during polling shows stale progress until next poll | Low | Minor UX issue; next poll (3s) updates correctly | v2.1.1 |
| KI-005 | SQLite migration uses TEXT PK instead of UUID (PostgreSQL uses UUID) | Low | Application generates UUID for both; no functional impact | N/A (by design) |

---

## 8. Security Advisories

### Fixed in This Release

| CVE/ID | Component | Severity | Description | Fix |
|--------|-----------|----------|-------------|-----|
| SEC-01 | `/api/index/source` | High | Uncaught exceptions in handler caused socket close (Status 0) | Try/catch wrapper, structured error responses |
| SEC-02 | File Upload | High | Path traversal via `../../../etc/passwd` in file paths | `resolveSafeTargetPath` validation |
| SEC-03 | File Upload | Medium | No per-file size limit (only batch limit) | 512KB per-file limit enforced |
| SEC-04 | All Endpoints | Critical | Missing project isolation (BOLA) | `verifyIndexProjectBinding` on every endpoint |
| SEC-05 | Error Responses | Medium | Stack traces leaked in production 500 responses | Sanitized errors in production mode |
| SEC-06 | `mem_sync_code` | High | Cross-project symbol sync possible via `__projectId` argument | Project ID validation against JWT claims |

### Security Hardening Applied

- All handlers wrapped in try/catch — no uncaught exceptions reach Node.js process
- Input validation via Zod schemas on all endpoints
- Rate limiting on polling endpoint (30 req/min/user)
- Correlation IDs on all error responses for support tracing
- File path sanitization in error messages (no full paths leaked)

---

## 9. Upgrade Instructions

### 9.1 Pre-Upgrade Checklist

- [ ] Read this Release Notes document completely
- [ ] Review Breaking Changes (Section 5)
- [ ] Schedule maintenance window (PROD: Wed 14:00-16:00 UTC)
- [ ] Notify stakeholders of deployment
- [ ] Verify database backup completed (< 1 hour old)
- [ ] Confirm rollback plan reviewed (DPG Section 8)

### 9.2 Upgrade Procedure (Production - Blue/Green)

```bash
# 1. Provision green environment
# 2. Deploy backend v2.1.0 to green
# 3. Run migration on green database
export DATABASE_URL="postgresql://user:pass@green-db:5432/codeintel_green"
cd backend && npx tsx scripts/migrations/011-index-file-status.ts

# 4. Deploy extension v2.1.0 to green test instances
# 5. Run smoke tests against green (DPG Section 9)
npm run test:smoke -- --baseUrl=https://green.code-intel.local

# 6. Switch traffic to green (instant)
# 7. Monitor for 30 minutes (DPG Section 10)
# 8. If stable: decommission blue after 24h
# 9. If issues: switch back to blue (< 5 min), investigate
```

### 9.3 Upgrade Procedure (SIT/UAT - Rolling)

```bash
# For each instance:
# 1. Drain from LB
# 2. Stop backend
# 3. Run migration (instance 1 only)
# 4. Deploy new backend code
# 5. Start backend
# 6. Health check + smoke test
# 7. Return to LB
# 8. Wait 2 min, proceed to next

# After all instances:
npm run test:integration -- --baseUrl=https://sit.code-intel.local
```

### 9.4 Post-Upgrade Verification

- [ ] Health check: `curl -f https://code-intel.prod.local/health`
- [ ] Smoke test: Index test workspace → verify sync executes after index
- [ ] Per-file status: `GET /api/index/file-status` returns expected structure
- [ ] Temp cleanup: Verify temp directory near empty after indexing
- [ ] 36 files: Confirm no "Status 0" errors in Output panel
- [ ] Monitoring: Check dashboards for error rate, latency, temp dir size
- [ ] Logs: Verify structured logging with correlation IDs

### 9.5 Rollback Procedure (If Needed)

```bash
# Blue/Green: Switch LB back to blue (instant)
# Rolling: Redeploy previous version to each instance
# Feature Flags (partial):
#   ENABLE_INDEX_POLLING=false  # Disable polling, restore legacy sync
#   ENABLE_FILE_STATUS_TRACKING=false  # Disable per-file status
#   ENABLE_TEMP_CLEANUP=false  # Disable auto cleanup

# Database (EMERGENCY ONLY):
#   DROP TABLE index_file_status;
#   DELETE FROM _migrations WHERE name='011-index-file-status';
```

---

## 10. Dependencies

| Dependency | Version | Notes |
|------------|---------|-------|
| Node.js | 22.23.4 | Runtime (unchanged) |
| TypeScript | 5.5.0 | Build (unchanged) |
| Hono | 4.13.14 | Backend framework (unchanged) |
| PostgreSQL | 16+ | Database (unchanged) |
| SQLite | 6.0.1 | Dev database (unchanged) |
| Vitest | 4.1.9 | Testing (unchanged) |
| Playwright | 1.60.0 | E2E testing (unchanged) |
| @modelcontextprotocol/sdk | 1.32.1 | MCP protocol (unchanged) |

**No new external dependencies added.**

---

## 11. Related Tickets

| Ticket | Summary | Status | Relationship |
|--------|---------|--------|--------------|
| SA4E-449 | Workspace Indexing: sync race + 36 file fetch failed + thiếu trạng thái file | Done | Main ticket |
| SA4E-107 | CODE_ENRICHMENT pipeline | Done | Related — symbols flow to KB |
| SA4E-171 | Migrate Pega Rules to symbols table | Done | Related — indexing pipeline |
| SA4E-328 | Index operation manager | In Progress | Related — index orchestration |

---

## 12. Support Information

| Channel | Contact |
|---------|---------|
| Slack | `#code-intel-support` |
| Email | `code-intel-support@company.com` |
| On-Call | PagerDuty: `code-intel-oncall` |
| Documentation | `https://docs.code-intel.internal/sa4e-449` |

---

## 13. Appendix: File List Changes

### Backend Files Modified

| File | Change Type |
|------|-------------|
| `backend/scripts/migrations/011-index-file-status.ts` | NEW — Migration script |
| `backend/src/database/repositories/FileStatusRepository.ts` | NEW — Per-file status CRUD |
| `backend/src/engine/indexer/indexer-run-full.ts` | MODIFIED — Status transitions integration |
| `backend/src/engine/indexer/checksum-service.ts` | MODIFIED — Temp file cleanup extension |
| `backend/src/modules/memory/dispatchers/sync-code.ts` | MODIFIED — Structured sync response |
| `backend/src/server/routes/api-index-source.ts` | MODIFIED — Try/catch wrapper, structured errors |
| `backend/src/server/routes/api-index-file-status.ts` | NEW — Per-file status query endpoint |
| `backend/src/server/routes/api-index-retry-failed.ts` | NEW — Retry failed files endpoint |
| `backend/config/features.ts` | NEW — Feature flag configuration |

### Extension Files Modified

| File | Change Type |
|------|-------------|
| `extension/src/services/IndexingService/core.ts` | MODIFIED — Polling before sync |
| `extension/src/services/IndexerHttpClientChain/progress.ts` | MODIFIED — Proper async/await polling |
| `extension/src/services/IndexerHttpClientChain/api-index-scope.ts` | MODIFIED — Ignore rules for vendor/test |
| `extension/src/services/IndexerHttpClientChain/api-index-paths.ts` | MODIFIED — Ignore rules for vendor/test |

---

**End of RLN**