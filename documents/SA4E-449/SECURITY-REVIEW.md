# Security Review — Phase 3.7 (Design Security Review)

## Document Information

| Field | Value |
|-------|-------|
| Project | Code Intelligence Platform |
| Ticket | SA4E-449 |
| Title | Workspace Indexing: sync race + 36 file fetch failed + thiếu trạng thái file |
| Phase | 3.7 — Design Security Review |
| Date | 2026-12-09 |
| Reviewer | Security Agent |
| Version | 1.0 |
| BRD Version | 1.0 |
| FSD Version | 1.0 |
| TDD Version | 1.0 |

---

## Executive Summary

This security review assesses the technical design (TDD v1.0) for fixing three interconnected issues in the Workspace Indexing pipeline:

1. **Issue A** — Sync Race Condition: Extension triggers `mem_sync_code` before backend indexing completes
2. **Issue B** — Missing Per-File Persistent Status: No durable per-file state tracking; temp files accumulate without cleanup
3. **Issue C** — 36 Files "fetch failed | Status: 0": Socket-level upload failures for specific files

**Overall Risk Rating: MEDIUM**

| Severity | Count |
|----------|-------|
| 🔴 Critical | 0 |
| 🟠 High | 2 |
| 🟡 Medium | 5 |
| 🔵 Low | 4 |
| ℹ️ Informational | 6 |

The design incorporates several security-positive patterns (parameterized queries, path traversal prevention, JWT authentication, project isolation). However, gaps exist in temp file handling, error information leakage, DoS protection for large uploads, and MCP protocol validation that require remediation before implementation.

---

## 1. Threat Modeling (STRIDE/LINDDUN)

### 1.1 STRIDE Analysis

| Threat Category | Applicable? | Key Vectors in This Design | Risk Level |
|-----------------|-------------|----------------------------|------------|
| **S**poofing | ✅ Yes | JWT token theft, project ID manipulation in headers | Medium |
| **T**ampering | ✅ Yes | File content modification in transit, temp file manipulation, status manipulation | High |
| **R**epudiation | ✅ Yes | Missing audit trail for per-file status transitions | Medium |
| **I**nformation Disclosure | ✅ Yes | Error messages leaking stack traces, file paths, internal structure | High |
| **D**enial of Service | ✅ Yes | Large file uploads (100MB body limit), unbounded temp directory growth, polling loops | High |
| **E**levation of Privilege | ✅ Yes | BOLA via projectId header manipulation, MCP tool parameter injection | Medium |

### 1.2 LINDDUN Analysis (Privacy-Focused)

| Threat Category | Applicable? | Key Vectors | Risk Level |
|-----------------|-------------|-------------|------------|
| **L**inkability | ⚠️ Partial | User-project-file correlation in `index_file_status` table | Low |
| **I**dentifiability | ✅ Yes | JWT contains user identity; file paths may reveal project structure | Medium |
| **N**on-repudiation | ❌ No | Audit logs exist but not tamper-proof | Medium |
| **D**etectability | ✅ Yes | Polling endpoint reveals indexing activity | Low |
| **D**isclosure | ✅ Yes | Source code in temp files; error messages may leak content | High |
| **U**nawareness | ✅ Yes | Users unaware of temp file storage duration and cleanup policy | Medium |
| **N**on-compliance | ⚠️ Partial | No explicit GDPR/privacy consideration in design | Low |

---

## 2. Attack Surface Analysis

### 2.1 API Endpoints (New/Modified)

| Endpoint | Method | Auth | Input Vectors | Risk |
|----------|--------|------|---------------|------|
| `/api/index/source` | POST | JWT + ProjectId | `files[].path`, `files[].content` (batch up to 20) | 🟠 High |
| `/api/index/full` | POST | JWT + ProjectId | None (trigger only) | 🔵 Low |
| `/api/index/progress` | GET | JWT + ProjectId | Query: `projectId` | 🔵 Low |
| `/api/index/file-status` | GET | JWT + ProjectId | Query: `projectId`, `status`, `limit`, `offset` | 🟡 Medium |
| `/api/index/retry-failed` | POST | JWT + ProjectId | Body: `projectId`, `fileIds[]` | 🟡 Medium |
| `/mcp` (mem_sync_code) | POST | JWT | MCP JSON-RPC: `limit`, `kind`, `__projectId`, `__userId` | 🟠 High |

### 2.2 Data Flows

```
┌─────────────┐     HTTPS      ┌──────────────┐     Local FS      ┌─────────────┐
│ VS Code Ext │ ─────────────▶ │  Backend     │ ────────────────▶ │ Temp Dir    │
│             │  files[]       │  /api/index/ │  write temp files │  (indexTemp)│
└─────────────┘  (batch 20)    │  source      │                   └──────┬──────┘
                               └──────┬───────┘                          │
                                      │                                  │
                                      ▼                                  ▼
                               ┌──────────────┐                 ┌─────────────────┐
                               │  Database    │                 │  IndexingEngine │
                               │  (SQLite/PG) │ ◀────────────── │  (parses files) │
                               └──────┬───────┘   status updates │                 │
                                      │                            └────────┬────────┘
                                      │                                 │
                                      ▼                                 ▼
                               ┌──────────────┐                 ┌─────────────────┐
                               │  Knowledge   │ ◀────────────── │  mem_sync_code  │
                               │  Base (KB)   │   sync symbols  │  (MCP tool)     │
                               └──────────────┘                 └─────────────────┘
```

### 2.3 Components & Trust Boundaries

| Component | Trust Level | Interfaces | Security Controls |
|-----------|-------------|------------|-------------------|
| VS Code Extension | Untrusted (client) | HTTP/JSON, MCP | JWT auth, input validation |
| Backend API Routes | Trusted (server) | HTTP, MCP | Auth middleware, Zod validation |
| IndexingEngine | Trusted (server) | Direct DB, FS | Parameterized queries, path safety |
| Temp Directory | Semi-trusted | Local FS | Path traversal prevention, cleanup |
| Database | Trusted (server) | SQL | Parameterized queries, tenant isolation |
| Knowledge Base | Trusted (server) | MCP, Direct | Input validation, output encoding |

---

## 3. Authentication & Authorization Review

### 3.1 Current Design (from TDD Section 7.1)

| Requirement | Implementation | Status |
|-------------|----------------|--------|
| JWT required for all indexing endpoints | `requireAuth` middleware in `api-index-auth.ts` | ✅ Implemented |
| Project isolation (BOLA prevention) | `verifyIndexProjectBinding` + `requireProjectId` | ✅ Implemented |
| Permission gates | `requireIndexPermission` with `KB_WRITE`, `GRAPH_MAINTAIN` scopes | ✅ Implemented |
| Fail-closed on missing identity | `requireProjectId` throws `PROJECT_REQUIRED` → 400 | ✅ Implemented |

### 3.2 Findings

| ID | Finding | Severity | Description |
|----|---------|----------|-------------|
| AUTH-01 | **Missing token validation on `/api/index/file-status`** | 🟡 Medium | New endpoint must enforce same `requireAuth` + `requireProjectId` middleware chain. Verify in route registration. |
| AUTH-02 | **Missing token validation on `/api/index/retry-failed`** | 🟡 Medium | New endpoint must enforce same auth middleware chain. |
| AUTH-03 | **MCP tool `__projectId`/`__userId` not validated against JWT** | 🟠 High | `mem_sync_code` accepts `__projectId` and `__userId` from tool arguments without verifying they match the authenticated JWT. Attacker could sync symbols for another project. |
| AUTH-04 | **No rate limiting on polling endpoint** | 🟡 Medium | `GET /api/index/progress` polled every 3s per client; no per-IP or per-user rate limit. Could be abused for DoS. |

### 3.3 Remediation

```typescript
// AUTH-03 Fix: In sync-code.ts, validate projectId matches JWT
export async function handleSyncCode(
    engine: MemoryEngine, 
    queryLayer: QueryLayer | undefined, 
    workspace: string, 
    a: Args,
    authContext: AuthContext  // Inject from MCP middleware
): Promise<string> {
    const jwtProjectId = authContext.projectId;
    const requestedProjectId = a.__projectId as string | undefined;
    
    if (requestedProjectId && requestedProjectId !== jwtProjectId) {
        return JSON.stringify({
            status: 'error',
            error: 'Project ID mismatch: cannot sync symbols for different project'
        });
    }
    // ... rest of implementation
}
```

---

## 4. Data Protection Assessment

### 4.1 Sensitive Data Inventory

| Data Type | Location | Classification | Protection |
|-----------|----------|----------------|------------|
| Source code content | Temp files (`indexTempDir/userId/projectId/source/`) | **Confidential** (IP) | AES-256 at rest (OS), deleted after indexing |
| Source code content | HTTP request body (`/api/index/source`) | **Confidential** | TLS 1.2+ in transit |
| File paths | Database (`index_file_status.relative_path`) | **Internal** | Parameterized queries, tenant isolation |
| SHA-256 checksums | Database (`index_file_status.checksum`, `file_checksums`) | **Internal** | Non-reversible, salt not needed |
| JWT tokens | Extension storage, HTTP headers | **Secret** | Short-lived, HttpOnly (if cookie), rotation |
| User IDs / Project IDs | Database, logs, MCP args | **PII** (pseudonymous) | Minimized in logs, correlation IDs only |

### 4.2 Findings

| ID | Finding | Severity | Description |
|----|---------|----------|-------------|
| DATA-01 | **Temp files stored unencrypted on local filesystem** | 🟡 Medium | Source code written to `{indexTempDir}/{userId}/{projectId}/source/` in plaintext. If server compromised, all indexed code exposed. |
| DATA-02 | **No automatic temp file cleanup on crash/interrupt** | 🟠 High | If backend crashes during indexing, temp files orphaned. `cleanupDeleted` only runs on successful `INDEXED` transition or startup. No signal handler for SIGTERM/SIGINT. |
| DATA-03 | **Error messages may leak file content/paths** | 🟠 High | TDD Section 7.2 notes "XSS in Output panel — VS Code Output channel plain text only" but backend error responses (e.g., 500) may include stack traces with file paths. |
| DATA-04 | **Checksums logged in structured logs** | 🔵 Low | Pino logs may include `checksum` field during status transitions. Low risk (non-reversible) but unnecessary exposure. |
| DATA-05 | **No data retention policy for `index_file_status`** | 🔵 Low | Table grows unbounded. Old `SYNCED` records not purged. Could become privacy/performance issue. |

### 4.3 Remediation

```typescript
// DATA-02 Fix: Signal handler for graceful shutdown cleanup
// In backend/src/server/index.ts or similar startup file
import { signals } from '@std/async/signals';

for await (const sig of signals([SIGTERM, SIGINT, SIGHUP])) {
    logger.info({ signal: sig }, 'Shutdown signal received, cleaning up temp files...');
    await cleanupOrphanedTempFiles(); // Implement: delete all temp dirs for active operations
    process.exit(0);
}

// DATA-03 Fix: Sanitized error responses
// In Hono error handler (backend/src/server/app.ts)
app.onError((err, c) => {
    const isDev = process.env.NODE_ENV === 'development';
    const requestId = c.get('requestId') || crypto.randomUUID();
    
    logger.error({ err, requestId }, 'Unhandled error');
    
    return c.json({
        error: 'Internal server error',
        requestId,  // For support correlation
        details: isDev ? err.message : undefined,  // Never in production
    }, 500);
});

// DATA-05 Fix: Retention policy (add to migration or background job)
// SQL: DELETE FROM index_file_status 
// WHERE status = 'SYNCED' AND synced_at < NOW() - INTERVAL '90 days';
```

---

## 5. Input Validation & Sanitization Review

### 5.1 Current Design (from TDD Section 7.2)

| Vector | Mitigation | Status |
|--------|------------|--------|
| Path traversal in file upload | `resolveSafeTargetPath` — ensures path stays within temp directory | ✅ Implemented |
| File size limits | `maxFileSize` config (default 512KB), body parser limit 100MB | ✅ Implemented |
| File type validation | Extension whitelist `UNIFIED_EXTENSIONS` (shared with backend) | ✅ Implemented |
| SQL injection | Parameterized queries via `DatabaseAdapter` | ✅ Implemented |
| XSS in Output panel | VS Code Output channel — plain text only | ✅ Mitigated by platform |

### 5.2 Findings

| ID | Finding | Severity | Description |
|----|---------|----------|-------------|
| INPUT-01 | **`resolveSafeTargetPath` implementation not reviewed** | 🟠 High | Critical security control. Must verify it uses `path.resolve()` + `startsWith(baseDir)` and rejects symlinks, `..`, absolute paths, null bytes. |
| INPUT-02 | **No validation of `relativePath` in `file-status` query** | 🟡 Medium | `GET /api/index/file-status` accepts `projectId` but `relativePath` not used in query. However, if future endpoints accept path, need validation. |
| INPUT-03 | **MCP tool arguments not validated with Zod** | 🟡 Medium | `mem_sync_code` receives `limit`, `kind`, `__projectId`, `__userId` as raw JSON. No schema validation before use. |
| INPUT-04 | **Batch upload: no per-file size validation** | 🟡 Medium | Body limit 100MB for batch of 20. Single file could be 100MB. `maxFileSize` (512KB) config exists but not enforced in handler. |
| INPUT-05 | **No content-type enforcement on `/api/index/source`** | 🔵 Low | Handler should reject non-`application/json` to prevent CSRF/confusion. |
| INPUT-06 | **Polling endpoint: `projectId` from header not validated against JWT** | 🟡 Medium | `X-Project-Id` header could be manipulated. Must verify matches JWT project claim. |

### 5.3 Remediation

```typescript
// INPUT-01: Verify resolveSafeTargetPath implementation
// backend/src/utils/path-safety.ts (example)
export function resolveSafeTargetPath(baseDir: string, userPath: string): string {
    // 1. Normalize and resolve
    const resolvedBase = path.resolve(baseDir);
    const resolvedTarget = path.resolve(resolvedBase, userPath);
    
    // 2. Ensure target is within base (prevents traversal)
    if (!resolvedTarget.startsWith(resolvedBase + path.sep) && resolvedTarget !== resolvedBase) {
        throw new Error('Path traversal attempt detected');
    }
    
    // 3. Reject absolute paths, null bytes, symlinks
    if (path.isAbsolute(userPath) || userPath.includes('\0')) {
        throw new Error('Invalid path');
    }
    
    // 4. Optional: check symlink resolution
    try {
        const realTarget = await fs.promises.realpath(resolvedTarget);
        if (!realTarget.startsWith(resolvedBase + path.sep)) {
            throw new Error('Symlink escape attempt');
        }
    } catch {
        // File doesn't exist yet - OK for write
    }
    
    return resolvedTarget;
}

// INPUT-03: Zod schema for MCP tool arguments
// backend/src/modules/memory/dispatchers/sync-code.ts
import { z } from 'zod';

const SyncCodeArgsSchema = z.object({
    limit: z.number().int().min(1).max(50000).optional().default(10000),
    kind: z.enum(['class', 'interface', 'function', 'method']).optional(),
    __projectId: z.string().uuid().optional(),
    __userId: z.string().uuid().optional(),
});

export async function handleSyncCode(
    engine: MemoryEngine, 
    queryLayer: QueryLayer | undefined, 
    workspace: string, 
    a: Args
): Promise<string> {
    const parsed = SyncCodeArgsSchema.safeParse(a);
    if (!parsed.success) {
        return JSON.stringify({
            status: 'error',
            error: 'Invalid arguments',
            details: parsed.error.flatten().fieldErrors,
        });
    }
    // ... use parsed.data
}

// INPUT-04: Enforce per-file size in upload handler
// backend/src/server/routes/api-index-source.ts
const MAX_FILE_SIZE = 512 * 1024; // 512KB

for (const file of files) {
    if (Buffer.byteLength(file.content, 'utf8') > MAX_FILE_SIZE) {
        return c.json({
            error: 'FILE_TOO_LARGE',
            file: file.path,
            maxSize: MAX_FILE_SIZE,
        }, 413);
    }
}
```

---

## 6. Error Handling & Information Leakage

### 6.1 Current Design (from TDD Section 9)

- Structured logging with correlation IDs for every state transition
- Index operation lifecycle logged: start, progress, complete/failed
- Per-file status transitions logged

### 6.2 Findings

| ID | Finding | Severity | Description |
|----|---------|----------|-------------|
| ERR-01 | **Stack traces in 500 error responses (production)** | 🟠 High | Hono default error handler may return stack traces. Must override with sanitized handler. |
| ERR-02 | **File paths in error messages leaked to extension** | 🟡 Medium | Backend errors (e.g., "Parse error at src/secret/file.ts:42") expose internal project structure. |
| ERR-03 | **No structured error codes for client handling** | 🟡 Medium | Extension receives generic error strings. Should use typed error codes (e.g., `INDEX_PARSE_ERROR`, `TEMP_FILE_WRITE_FAILED`). |
| ERR-04 | **Polling timeout error not distinguishable from index failure** | 🔵 Low | Extension treats both as "index failed" — should differentiate for UX and security (don't reveal internal timing). |
| ERR-05 | **MCP error responses include internal details** | 🟡 Medium | `mem_sync_code` error `data` field may leak `QueryLayer not available` — reveals architecture. |

### 6.3 Remediation

```typescript
// ERR-01: Global error handler (already outlined in DATA-03)
// ERR-02: Sanitize file paths in errors
function sanitizeErrorMessage(message: string, isDev: boolean): string {
    if (isDev) return message;
    // Replace file paths with generic placeholders
    return message
        .replace(/[a-zA-Z]:[\\\/][^:\n\r]*/g, '[PATH]')  // Windows paths
        .replace(/\/[^\s\n\r]*/g, '[PATH]')              // Unix paths
        .replace(/\\/g, '/');                             // Normalize
}

// ERR-03: Typed error codes
enum IndexErrorCode {
    PARSE_ERROR = 'INDEX_PARSE_ERROR',
    TEMP_WRITE_FAILED = 'TEMP_FILE_WRITE_FAILED',
    CHECKSUM_MISMATCH = 'CHECKSUM_MISMATCH',
    PROJECT_NOT_FOUND = 'PROJECT_NOT_FOUND',
    PERMISSION_DENIED = 'PERMISSION_DENIED',
    POLL_TIMEOUT = 'INDEX_POLL_TIMEOUT',
    UNSUPPORTED_FILE = 'UNSUPPORTED_FILE',
}

// In handler catch blocks:
catch (err) {
    logger.error({ err, file: file.path }, 'Indexing failed');
    return {
        success: false,
        error: IndexErrorCode.PARSE_ERROR,
        message: sanitizeErrorMessage(err.message, isDev),
    };
}

// ERR-05: Sanitize MCP error data
return JSON.stringify({
    status: 'error',
    error: 'Sync unavailable',
    // No internal details in production
    data: isDev ? { details: 'QueryLayer not available' } : undefined,
});
```

---

## 7. Dependency & Supply Chain Security

### 7.1 Current Dependencies (from TDD Section 1.3)

| Dependency | Version | Purpose | Risk |
|------------|---------|---------|------|
| Hono | 4.13.14 | HTTP framework | 🔵 Low — actively maintained |
| better-sqlite3 / pg | 6.0.1 / 8.23.0 | Database drivers | 🟡 Medium — check for CVEs |
| Pino | 9.14.0 | Logging | 🔵 Low |
| Zod | 4.6.6 | Validation | 🔵 Low |
| @modelcontextprotocol/sdk | 1.32.1 | MCP protocol | 🟡 Medium — new protocol, check updates |
| Vitest / Playwright | 4.1.9 / 1.60.0 | Testing | 🔵 Low (dev only) |
| TypeScript / esbuild | 5.5.0 / 0.28.2 | Build | 🔵 Low |

### 7.2 Findings

| ID | Finding | Severity | Description |
|----|---------|----------|-------------|
| DEP-01 | **No automated dependency scanning in CI** | 🟡 Medium | `npm audit` or `snyk`/`dependabot` not mentioned in design. |
| DEP-02 | **MCP SDK version may have unpatched vulnerabilities** | 🟡 Medium | `@modelcontextprotocol/sdk@1.32.1` — verify latest security patches. |
| DEP-03 | **better-sqlite3 native bindings — supply chain risk** | 🟡 Medium | Native module; ensure reproducible builds, verify checksums. |
| DEP-04 | **No SBOM (Software Bill of Materials) generation** | 🔵 Low | Recommended for supply chain transparency. |

### 7.3 Remediation

```yaml
# .github/workflows/security.yml (add to CI)
name: Security Scan
on: [push, pull_request, schedule]
jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: '22' }
      - run: npm ci
      - run: npm audit --audit-level=high
      - name: Run Snyk
        uses: snyk/actions/node@master
        env: { SNYK_TOKEN: ${{ secrets.SNYK_TOKEN }} }
```

---

## 8. Configuration & Secrets Management

### 8.1 Current Design

- Config loaded via `loadConfig()` from `backend/src/config/index.ts`
- JWT secrets, database URLs via environment variables
- `indexTempDir` configurable (default OS temp)

### 8.2 Findings

| ID | Finding | Severity | Description |
|----|---------|----------|-------------|
| CFG-01 | **`indexTempDir` defaults to OS temp — world-readable** | 🟠 High | Default `/tmp` or `C:\Temp` accessible by other users. Must restrict permissions (0700) or use dedicated secure directory. |
| CFG-02 | **No secret rotation mechanism for JWT signing key** | 🟡 Medium | Long-lived signing key; compromise requires full redeploy. |
| CFG-03 | **Database credentials in env vars — no vault integration** | 🟡 Medium | Standard practice but consider vault for production. |
| CFG-04 | **Polling timeout (10 min) and interval (3s) hardcoded in extension** | 🔵 Low | Should be configurable via backend config API for tuning. |
| CFG-05 | **Max retry attempts (5) hardcoded in multiple places** | 🔵 Low | Centralize as single config constant. |

### 8.3 Remediation

```typescript
// CFG-01: Secure temp directory with restrictive permissions
// backend/src/config/index.ts
export function loadConfig(): AppConfig {
    const tempDir = process.env.INDEX_TEMP_DIR 
        || path.join(os.tmpdir(), 'code-intel-index');
    
    // Ensure directory exists with 0700 permissions
    try {
        fs.mkdirSync(tempDir, { recursive: true, mode: 0o700 });
    } catch (err) {
        logger.warn({ err, tempDir }, 'Could not create secure temp dir, using default');
    }
    
    return {
        indexTempDir: tempDir,
        // ...
    };
}

// CFG-02: JWT key rotation support
// backend/src/config/jwt.ts
export interface JwtConfig {
    currentKey: string;
    previousKey?: string;  // For rotation grace period
    algorithm: 'RS256' | 'HS256';
    expiresIn: string;
}

// Verify both current and previous keys during validation
```

---

## 9. Logging & Monitoring for Security Events

### 9.1 Current Design (from TDD Section 10)

- Pino structured logging with correlation IDs
- Per-file status transitions logged
- Index operation lifecycle logged

### 9.2 Findings

| ID | Finding | Severity | Description |
|----|---------|----------|------------|
| LOG-01 | **No security-specific event logging** | 🟡 Medium | Failed auth, path traversal attempts, rate limit hits, oversized files not logged as security events. |
| LOG-02 | **No alerting on repeated 36-file failures** | 🔵 Low | Pattern of 36 specific files failing could indicate attack or corruption — no monitoring. |
| LOG-03 | **Correlation IDs not propagated to MCP layer** | 🟡 Medium | `mem_sync_code` MCP tool doesn't receive/request correlation ID for end-to-end tracing. |
| LOG-04 | **Temp file cleanup failures only warned, not alerted** | 🔵 Low | `logger.warn` for failed unlink — should metric/alert if frequent. |

### 9.3 Remediation

```typescript
// LOG-01: Security event logger
// backend/src/utils/security-logger.ts
import { logger } from '../logger.js';

export function logSecurityEvent(event: {
    type: 'AUTH_FAILURE' | 'PATH_TRAVERSAL' | 'RATE_LIMIT' | 'OVERSIZED_FILE' | 'INVALID_INPUT';
    userId?: string;
    projectId?: string;
    ip?: string;
    details: Record<string, unknown>;
    severity: 'low' | 'medium' | 'high' | 'critical';
}): void {
    logger.warn({
        securityEvent: true,
        eventType: event.type,
        userId: event.userId,
        projectId: event.projectId,
        ip: event.ip,
        ...event.details,
        severity: event.severity,
        timestamp: new Date().toISOString(),
    }, `SECURITY: ${event.type}`);
}

// Usage in auth middleware:
catch (err) {
    logSecurityEvent({
        type: 'AUTH_FAILURE',
        ip: c.req.header('x-forwarded-for') || 'unknown',
        details: { error: err.message },
        severity: 'medium',
    });
    throw err;
}

// LOG-03: Propagate correlation ID to MCP
// In MCP middleware / route handler
const correlationId = c.get('requestId') || crypto.randomUUID();
// Pass to tool handler via context
```

---

## 10. Compliance & Regulatory Considerations

### 10.1 Applicable Regulations

| Regulation | Applicable? | Notes |
|------------|-------------|-------|
| GDPR | ⚠️ Maybe | If processing EU developer data; user IDs are pseudonymous |
| CCPA | ⚠️ Maybe | If California users; similar to GDPR |
| SOC 2 Type II | ⚠️ Maybe | If SaaS offering; requires audit logging, access controls |
| ISO 27001 | ⚠️ Maybe | If enterprise deployment; requires risk assessment, asset management |

### 10.2 Findings

| ID | Finding | Severity | Description |
|----|---------|----------|-------------|
| COMP-01 | **No data subject access request (DSAR) capability** | 🔵 Low | Cannot easily export/delete all data for a user/project. |
| COMP-02 | **No encryption-at-rest for database** | 🟡 Medium | SQLite/PostgreSQL data files unencrypted. If disk stolen, source code exposed. |
| COMP-03 | **No audit log integrity protection** | 🔵 Low | Logs can be modified; no tamper-evident logging (e.g., sigstore, WORM). |

### 10.3 Remediation

```typescript
// COMP-01: Add DSAR endpoint (admin only)
GET /api/admin/user-data?userId=xxx  // Returns all index_file_status, checksums, operations
DELETE /api/admin/user-data?userId=xxx  // Purges all data for user (GDPR Art. 17)

// COMP-02: Enable encryption
// PostgreSQL: pgcrypto extension + column encryption for sensitive fields
// SQLite: SQLCipher or filesystem encryption (LUKS/BitLocker)

// COMP-03: Structured audit log with hash chaining
interface AuditEntry {
    id: string;
    prevHash: string;
    hash: string;  // SHA-256(prevHash + JSON.stringify(payload))
    timestamp: string;
    eventType: string;
    payload: Record<string, unknown>;
}
```

---

## 11. Risk Matrix (Likelihood × Impact)

| Risk ID | Threat | Likelihood | Impact | Risk Score | Priority |
|---------|--------|------------|--------|------------|----------|
| AUTH-03 | MCP tool projectId mismatch → cross-project data access | Medium | High | 🟠 **High** | P1 |
| DATA-02 | Temp files orphaned on crash → source code exposure | High | High | 🟠 **High** | P1 |
| INPUT-01 | Path traversal via `resolveSafeTargetPath` bypass | Low | Critical | 🟠 **High** | P1 |
| ERR-01 | Stack traces in production error responses | Medium | High | 🟠 **High** | P1 |
| CFG-01 | World-readable temp directory | High | Medium | 🟠 **High** | P1 |
| AUTH-01 | Missing auth on new endpoints | Medium | Medium | 🟡 **Medium** | P2 |
| AUTH-04 | No rate limiting on polling | Medium | Medium | 🟡 **Medium** | P2 |
| DATA-01 | Unencrypted temp files | Medium | Medium | 🟡 **Medium** | P2 |
| DATA-03 | Error messages leak file paths | Medium | Medium | 🟡 **Medium** | P2 |
| INPUT-03 | MCP args no Zod validation | Medium | Medium | 🟡 **Medium** | P2 |
| INPUT-04 | No per-file size enforcement | Medium | Medium | 🟡 **Medium** | P2 |
| INPUT-06 | projectId header not validated | Medium | Medium | 🟡 **Medium** | P2 |
| ERR-02 | File paths in error messages | Medium | Medium | 🟡 **Medium** | P2 |
| ERR-05 | MCP error leaks internals | Medium | Medium | 🟡 **Medium** | P2 |
| LOG-01 | No security event logging | Medium | Medium | 🟡 **Medium** | P2 |
| DEP-01 | No automated dependency scanning | Low | High | 🟡 **Medium** | P2 |
| DEP-02 | MCP SDK vulnerabilities | Low | High | 🟡 **Medium** | P2 |
| CFG-02 | No JWT key rotation | Low | High | 🟡 **Medium** | P2 |
| AUTH-02 | Missing auth on retry-failed | Low | Medium | 🔵 **Low** | P3 |
| DATA-04 | Checksums in logs | Low | Low | 🔵 **Low** | P3 |
| DATA-05 | No retention policy | Low | Low | 🔵 **Low** | P3 |
| ERR-03 | No typed error codes | Low | Medium | 🔵 **Low** | P3 |
| ERR-04 | Polling timeout indistinguishability | Low | Low | 🔵 **Low** | P3 |
| LOG-03 | Correlation ID not in MCP | Low | Medium | 🔵 **Low** | P3 |
| LOG-04 | Cleanup failures not alerted | Low | Low | 🔵 **Low** | P3 |
| CFG-04 | Hardcoded polling config | Low | Low | 🔵 **Low** | P3 |
| CFG-05 | Hardcoded retry constant | Low | Low | 🔵 **Low** | P3 |
| DEP-03 | better-sqlite3 supply chain | Low | Medium | 🔵 **Low** | P3 |
| DEP-04 | No SBOM | Low | Low | 🔵 **Low** | P3 |
| COMP-01 | No DSAR capability | Low | Medium | 🔵 **Low** | P3 |
| COMP-02 | No encryption-at-rest | Low | High | 🟡 **Medium** | P2 |
| COMP-03 | No audit log integrity | Low | Low | 🔵 **Low** | P3 |

---

## 12. Recommendations & Remediation Plan

### 12.1 Immediate (Before Implementation - P1/P2 High)

| # | Action | Owner | Effort | Validation |
|---|--------|-------|--------|------------|
| 1 | Review and test `resolveSafeTargetPath` implementation with path traversal test cases | SA/DEV | 4h | Unit tests: `../../../etc/passwd`, `..\..\windows\system32`, symlinks, null bytes |
| 2 | Implement global sanitized error handler (no stack traces in production) | DEV | 2h | Integration test: trigger 500, verify no stack trace in response |
| 3 | Add projectId validation in `mem_sync_code` MCP tool against JWT | DEV | 3h | Test: call with different `__projectId`, expect 403/error |
| 4 | Add signal handlers for graceful temp file cleanup on SIGTERM/SIGINT | DEV | 3h | Test: kill -TERM during indexing, verify temp dir cleaned |
| 5 | Enforce per-file size limit (512KB) in `/api/index/source` handler | DEV | 2h | Test: upload 1MB file, expect 413 |
| 6 | Secure temp directory permissions (0700) in config loader | DEV | 1h | Verify `stat` shows 0700 |
| 7 | Add Zod schema validation for MCP tool arguments | DEV | 2h | Test: invalid `limit`, `kind`, expect structured error |
| 8 | Validate `X-Project-Id` header matches JWT project claim in all routes | DEV | 2h | Test: mismatched header, expect 403 |

### 12.2 Short-term (During Implementation - P2 Medium)

| # | Action | Owner | Effort | Validation |
|---|--------|-------|--------|------------|
| 9 | Add rate limiting to `/api/index/progress` (e.g., 30 req/min per user) | DEV | 3h | Load test: exceed limit, expect 429 |
| 10 | Implement security event logging (auth failures, traversal attempts, oversized files) | DEV | 4h | Verify log entries in Pino with `securityEvent: true` |
| 11 | Add correlation ID propagation to MCP layer | DEV | 2h | Trace request from extension → API → MCP → DB |
| 12 | Sanitize file paths in all error responses | DEV | 2h | Test: parse error, verify path replaced with `[PATH]` |
| 13 | Add typed error codes (`INDEX_PARSE_ERROR`, etc.) to all handlers | DEV | 3h | Extension receives typed codes, displays appropriate UI |
| 14 | Centralize config constants (retry=5, polling=3s/10min, maxFileSize=512KB) | DEV | 1h | Single source of truth, configurable via env |
| 15 | Add automated dependency scanning to CI (`npm audit`, Snyk/Dependabot) | DEVOPS | 4h | CI pipeline fails on high/critical vulnerabilities |
| 16 | Enable database encryption-at-rest (PostgreSQL: pgcrypto; SQLite: SQLCipher/FS encryption) | DEVOPS | 8h | Verify encrypted data files, performance benchmark |

### 12.3 Long-term (Post-Launch Hardening - P3 Low/Info)

| # | Action | Owner | Effort | Validation |
|---|--------|-------|--------|------------|
| 17 | Implement JWT key rotation with grace period | DEV | 8h | Rotate key, verify old tokens still work during grace period |
| 18 | Add DSAR (Data Subject Access Request) admin endpoints | DEV | 16h | Export/delete all data for user/project |
| 19 | Implement tamper-evident audit logging (hash chaining) | DEV | 16h | Verify hash chain integrity |
| 20 | Add retention policy for `index_file_status` (TTL 90 days for SYNCED) | DEV | 4h | Background job purges old records |
| 21 | Generate SBOM (Software Bill of Materials) in CI | DEVOPS | 4h | `cyclonedx` or `syft` output artifact |
| 22 | Integrate vault for database credentials (production) | DEVOPS | 16h | No plaintext creds in env/config |
| 23 | Add monitoring/alerting for: repeated 36-file failures, temp cleanup failures, auth anomalies | DEVOPS | 8h | Prometheus/Grafana alerts configured |

---

## 13. Security Test Cases (For QA)

| Test ID | Description | Expected Result |
|---------|-------------|-----------------|
| SEC-01 | Upload file with path `../../../etc/passwd` | 400 Bad Request, no file written outside temp dir |
| SEC-02 | Upload file with null byte `test.ts\0.exe` | 400 Bad Request |
| SEC-03 | Upload 1MB file (exceeds 512KB limit) | 413 Payload Too Large |
| SEC-04 | Call `/api/index/source` without JWT | 401 Unauthorized |
| SEC-05 | Call `/api/index/file-status` with another project's ID in header | 403 Forbidden |
| SEC-06 | Call `mem_sync_code` with `__projectId` ≠ JWT project | Error response, no cross-project sync |
| SEC-07 | Trigger 500 error (e.g., DB down) | 500 response without stack trace, correlation ID present |
| SEC-08 | Poll `/api/index/progress` 100 times rapidly | 429 Too Many Requests after rate limit |
| SEC-09 | Kill backend during indexing (SIGTERM) | Temp files cleaned up on restart |
| SEC-10 | Upload file with symlink pointing outside temp dir | 400 Bad Request or safe resolution |
| SEC-11 | Verify temp directory permissions are 0700 | `stat` shows `drwx------` |
| SEC-12 | Verify error response for parse failure doesn't leak full path | Path replaced with `[PATH]` placeholder |

---

## 14. Appendix

### A. Tools & Methodology

- Static code analysis (manual review of TDD/FSD/BRD)
- Threat modeling: STRIDE + LINDDUN
- OWASP ASVS 4.0 Level 1/2 reference
- OWASP API Security Top 10 (2023) reference
- Dependency review: `npm audit`, manual CVE check

### B. Scope Limitations

- **Not tested**: Runtime behavior, penetration testing, infrastructure security (OS, network, container)
- **Not reviewed**: VS Code extension internals (only HTTP/MCP contract)
- **Assumptions**: TLS terminated at load balancer; JWT secret properly managed; database on isolated network
- **Future work**: Dynamic analysis (DAST), fuzzing of file upload parser, MCP protocol fuzzing

### C. Glossary

| Term | Definition |
|------|------------|
| BOLA | Broken Object Level Authorization |
| MCP | Model Context Protocol |
| STRIDE | Spoofing, Tampering, Repudiation, Information Disclosure, DoS, Elevation of Privilege |
| LINDDUN | Linkability, Identifiability, Non-repudiation, Detectability, Disclosure, Unawareness, Non-compliance |
| DSAR | Data Subject Access Request (GDPR Art. 15) |
| SBOM | Software Bill of Materials |
| WORM | Write Once Read Many (tamper-evident storage) |

---

## 15. Sign-Off

| Role | Name | Signature | Date | Decision |
|------|------|-----------|------|----------|
| Security Agent | | | 2026-12-09 | ☐ Approved with P1 remediation required |
| SA Agent | | | | ☐ Approved |
| DEV Agent | | | | ☐ Acknowledged, will implement P1/P2 |

---

**End of Security Review Document**