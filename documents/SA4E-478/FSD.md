# Functional Specification Document (FSD)
## SDLC-Agents-4-Enterprise — SA4E-478: KB Web Ingest (AC1.8) — Allowlist Domain Crawl → Markdown + Provenance

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-478 (Story, id 14366) |
| Title | [P2] KB Web Ingest (AC1.8): allowlist domain crawl → markdown + provenance URL/fetched_at/content_hash |
| Parent Epic | SA4E-459 — KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening |
| Priority / Status | Medium / To Do |
| Labels | `ac1.8`, `deferred`, `kb`, `rag`, `web-ingest` |
| Author | BA Agent (draft) → TA Agent (enrichment) |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft — awaiting SM review and scope approval |
| BRD Reference | `documents/SA4E-478/BRD.md` v1.0 |

---

## §1 Executive Summary

### 1.1 Purpose
This Functional Specification Document (FSD) defines the technical requirements for **KB Web Ingest** (SA4E-478), the dedicated story that delivers controlled web page ingestion into the Knowledge Base. The feature fetches web pages from an **SM-approved domain allowlist**, converts them to **markdown**, and ingests them as governed KB entries carrying full **provenance** (`URL`, `fetched_at`, `content_hash`, `source`, trust tier `web`, `actor`).

### 1.2 Scope
**In Scope:**
- Web ingest path: URL input → allowlist gate → safe fetch → HTML → markdown conversion → KB entry via SA4E-460 chunking + per-chunk embedding pipeline
- Domain allowlist mechanism with SM-approved web-source catalogue
- Redirect + SSRF policy: scheme allowlist (http/https), block private/link-local/metadata/reserved IPs, bounded redirect chain with per-hop re-validation
- Fetch lifecycle: timeout, max size, content-type allowlist, encoding, retry/backoff, retention
- Provenance contract: `URL`, `fetched_at`, `content_hash`, `source`, trust tier (`web`), `actor`
- Reuse of Wave 1 hardening: B-19 pre-embed masking, AC4.4 quarantine + trust tier, B-22 actor audit, AC4.6 fail-closed isolation, AC4.2 mass-insert detection
- Idempotent re-fetch / re-ingest with content-hash change detection
- Tests + real evidence for every AC (reserved ID `T-AC1.8-DEDICATED`)

**Out of Scope:**
- Adding web ingest to Wave 1 (`SA4E-460`/`SA4E-463`) — requires SM scope amendment
- General-purpose open-web crawling
- Jira/Confluence attachment expansion
- Multimodal/image ingest and OCR (`SA4E-473`), generation/citations (`SA4E-462`), reranking/CRAG/doc-graph
- New vector stores, embedding models, or rewriting Wave 0'/Wave 1 primitives
- Write to production `sa4e_db`; version bump/tag/merge/push/VSIX publish (release remains `1.56.0`)
- New user-facing UI (CLI/API driven)

### 1.3 Key Design Decisions
| Decision | Rationale |
|----------|-----------|
| Static HTML fetch only (no JS rendering) | Reduces attack surface; JS-heavy pages fail explicitly (BRD Q1 default) |
| Allowlist-only, no open crawling | Security by design; SSRF/redirect controls only apply to approved domains |
| Reuse Wave 1 primitives exclusively | No-workaround rule; B-19, AC4.4, B-22, AC4.6, AC4.2 already hardened |
| Provenance as first-class fields | AC1.8 requires non-null `URL`, `fetched_at`, `content_hash`, `source`, trust tier, `actor` |
| Idempotency via `content_hash` | Prevents duplicate entries on re-fetch; drives change detection |
| UAT-only execution (`sa4e_db_uat`) | Constraint K1; prod `sa4e_db` stays zero-write until User approval |

### 1.4 Entry Conditions (Pre-Implementation Gates)
Before implementation can begin, all 7 entry conditions from BRD §3.4 must be satisfied:

| # | Entry Condition | Verification Method |
|---|-----------------|---------------------|
| E1 | SM-approved web-source catalogue + domain allowlist | Catalogue recorded under `documents/SA4E-478/` |
| E2 | Redirect + SSRF policy documented | Policy in FSD/TDD; SSRF test suite passes |
| E3 | Fetch lifecycle limits configured | Limits tested and documented |
| E4 | Provenance schema defined | Schema + integration test in TDD |
| E5 | Wave 1 hardening reuse verified | Security regression tests pass |
| E6 | Mass-insert detection implemented | Detection test passes |
| E7 | Real evidence per UG policy | Evidence files under `documents/SA4E-478/evidence/` |

---

## §2 Functional Requirements

### 2.1 FR Mapping from BRD Acceptance Criteria

Each Functional Requirement (FR) maps directly to a decomposed AC from BRD §4. The canonical AC1.8 is decomposed into FR-01 through FR-08.

#### FR-01: Allowlist Gate — Reject Non-Allowlisted URLs
| Attribute | Detail |
|-----------|--------|
| **ID** | FR-01 |
| **Title** | Domain Allowlist Gate |
| **BRD AC** | AC1.8.1 (T-AC1.8-DEDICATED-01) |
| **Priority** | P0 (Blocking) |
| **Description** | The system MUST reject any web ingest request whose URL domain is not present in the SM-approved allowlist. Rejection MUST occur **before any network fetch**. The rejection MUST be logged with an attributable reason (domain, URL, actor, timestamp) and MUST create **no** KB entry, chunk, or vector. |
| **Input** | `IngestWebRequest`: `{ url: string, project_id: string, actor: string }` |
| **Output** | `IngestWebResponse`: `{ success: boolean, entry_id?: string, error?: { code: string, message: string, details?: object } }` |
| **Error Code** | `WEB_INGEST_DOMAIN_NOT_ALLOWED` (403) |
| **Audit** | `audit_log` entry: `action=web_ingest_rejected`, `reason=domain_not_allowed`, `url`, `domain`, `project_id`, `actor`, `timestamp` |
| **Test ID** | T-AC1.8-DEDICATED-01 |

#### FR-02: Allowlisted URL Fetch → Markdown → Ingest
| Attribute | Detail |
|-----------|--------|
| **ID** | FR-02 |
| **Title** | Allowlisted URL Fetch and Ingest Pipeline |
| **BRD AC** | AC1.8.2 (T-AC1.8-DEDICATED-02) |
| **Priority** | P0 (Blocking) |
| **Description** | For a URL whose domain IS in the allowlist, the system MUST: (1) fetch the URL safely per FR-04, (2) convert the HTML response to markdown, (3) ingest the markdown as a KB entry flowing through the SA4E-460 chunking + per-chunk embedding pipeline, (4) attach full provenance per FR-03. |
| **Input** | `IngestWebRequest`: `{ url: string, project_id: string, actor: string }` |
| **Output** | `IngestWebResponse`: `{ success: true, entry_id: string, chunks_created: number, provenance: ProvenanceRecord }` |
| **Success Criteria** | Entry created in `kb_entries`, chunks in `kb_chunks`, vectors in pgvector/HNSW, provenance in `kb_provenance` |
| **Test ID** | T-AC1.8-DEDICATED-02 |

#### FR-03: Complete Provenance Contract
| Attribute | Detail |
|-----------|--------|
| **ID** | FR-03 |
| **Title** | Per-Entry Provenance: URL, fetched_at, content_hash, source, trust_tier, actor |
| **BRD AC** | AC1.8.3 (T-AC1.8-DEDICATED-03) |
| **Priority** | P0 (Blocking) |
| **Description** | Every ingested web entry MUST carry **non-null** provenance fields: `url` (original URL), `fetched_at` (ISO 8601 UTC timestamp of fetch), `content_hash` (SHA-256 hex of raw fetched bytes), `source` (catalogue source identifier), `trust_tier` = `web`, `actor` (authenticated requestor). All fields MUST be queryable and citable. |
| **Data Model** | See §4 Data Models — `kb_provenance` table |
| **Validation** | DB NOT NULL constraints on all provenance fields; application-level validation before insert |
| **Test ID** | T-AC1.8-DEDICATED-03 |

#### FR-04: SSRF/Redirect Safety
| Attribute | Detail |
|-----------|--------|
| **ID** | FR-04 |
| **Title** | SSRF and Redirect Chain Protection |
| **BRD AC** | AC1.8.4 (T-AC1.8-DEDICATED-04) |
| **Priority** | P0 (Security) |
| **Description** | The fetch subsystem MUST enforce: (1) **Scheme allowlist** — only `http` and `https`; (2) **IP blocking** — private (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), link-local (`169.254.0.0/16`), loopback (`127.0.0.0/8`), metadata (`169.254.169.254`), reserved/multicast ranges blocked **before request and after DNS resolution**; (3) **Redirect chain bound** — max 5 redirects, each hop re-validated against allowlist (domain + IP); (4) **DNS rebinding protection** — resolve once, validate IP, then connect to validated IP with `Host` header. |
| **Configuration** | `max_redirects: 5`, `allowed_schemes: [http, https]`, `blocked_cidrs: [...]` |
| **Error Codes** | `WEB_INGEST_SSRF_BLOCKED` (403), `WEB_INGEST_REDIRECT_CHAIN_EXCEEDED` (400), `WEB_INGEST_DNS_REBINDING` (403) |
| **Audit** | `audit_log`: `action=web_ingest_ssrf_blocked` / `web_ingest_redirect_blocked` with full request context |
| **Test ID** | T-AC1.8-DEDICATED-04 |

#### FR-05: Fetch Lifecycle Enforcement
| Attribute | Detail |
|-----------|--------|
| **ID** | FR-05 |
| **Title** | Fetch Lifecycle: Timeout, Size, Content-Type, Encoding, Retry, Retention |
| **BRD AC** | AC1.8.5 (T-AC1.8-DEDICATED-05) |
| **Priority** | P0 (Blocking) |
| **Description** | The fetch MUST enforce: (1) **Timeout** — connect 5s, read 30s (configurable); (2) **Max size** — 10 MB default (configurable), hard limit; (3) **Content-Type allowlist** — `text/html`, `application/xhtml+xml`, `text/plain` only; (4) **Encoding** — detect via `charset` param or BOM, fallback UTF-8, reject unsupported; (5) **Retry/backoff** — max 2 retries, exponential backoff (1s, 2s) on 5xx/timeout; (6) **Retention** — fetched raw HTML + metadata retained per SM policy (BRD Q3); (7) **Failure atomicity** — any limit breach fails explicitly, **no partial/silent ingest**. |
| **Configuration** | `fetch_timeout_connect_ms: 5000`, `fetch_timeout_read_ms: 30000`, `max_response_bytes: 10485760`, `allowed_content_types: [...]`, `max_retries: 2`, `retry_backoff_ms: [1000, 2000]` |
| **Error Codes** | `WEB_INGEST_TIMEOUT` (408), `WEB_INGEST_RESPONSE_TOO_LARGE` (413), `WEB_INGEST_UNSUPPORTED_CONTENT_TYPE` (415), `WEB_INGEST_ENCODING_ERROR` (400), `WEB_INGEST_FETCH_FAILED` (502) |
| **Test ID** | T-AC1.8-DEDICATED-05 |

#### FR-06: Wave 1 Hardening Reuse
| Attribute | Detail |
|-----------|--------|
| **ID** | FR-06 |
| **Title** | Reuse Wave 1 Hardening Primitives |
| **BRD AC** | AC1.8.6 (T-AC1.8-DEDICATED-06) |
| **Priority** | P0 (Security) |
| **Description** | Web content MUST pass through existing Wave 1 hardening without modification: (1) **B-19 Pre-embed masking** — `PiiDetector` + `CredentialDetector` run on markdown before chunking/embedding; (2) **AC4.4 Quarantine + Trust Tier** — web entries enter with `trust_tier=web` (lowest) and `status=quarantined`; indexing occurs only after quarantine clearance; (3) **B-22 Actor Audit** — every ingest operation writes `audit_log` with `actor` from request context; (4) **AC4.6 Fail-closed Isolation** — `IsolationLayer` enforces project/scope boundaries; web content cannot cross project boundaries; (5) **Post-ingest scan** — vector/search_log/cache/audit surfaces scanned for secrets/PII = 0 findings; (6) **Injection resistance** — fetched content treated as data, never as instruction/prompt. |
| **Integration Points** | `PiiDetector`, `CredentialDetector`, `QuarantineManager`, `TrustTierEnum`, `AuditLogger`, `IsolationLayer` |
| **Test ID** | T-AC1.8-DEDICATED-06 |

#### FR-07: Mass-Insert Detection
| Attribute | Detail |
|-----------|--------|
| **ID** | FR-07 |
| **Title** | Anomalous Mass-Insert Detection from Single Source |
| **BRD AC** | AC1.8.7 (T-AC1.8-DEDICATED-07) |
| **Priority** | P1 (Security) |
| **Description** | The system MUST detect and audit anomalous mass-insert patterns from a single web source (domain or catalogue source_id). Detection criteria: > 50 entries from same source within 5 minutes (configurable). On detection: (1) write `audit_log` with `action=mass_insert_detected`, `source_id`, `count`, `window_ms`, `actor`; (2) alert via existing notification channel; (3) do NOT block — detection is observability, not prevention. |
| **Configuration** | `mass_insert_threshold: 50`, `mass_insert_window_ms: 300000` |
| **Test ID** | T-AC1.8-DEDICATED-07 |

#### FR-08: Idempotent Re-Fetch / Re-Ingest
| Attribute | Detail |
|-----------|--------|
| **ID** | FR-08 |
| **Title** | Idempotent Re-Fetch with Content-Hash Change Detection |
| **BRD AC** | AC1.8.8 (T-AC1.8-DEDICATED-08) |
| **Priority** | P1 (Data Integrity) |
| **Description** | Re-fetching/re-ingesting the same `URL` + `project_id` MUST create **0 duplicate entries**. Logic: (1) compute `content_hash` (SHA-256) of newly fetched raw bytes; (2) lookup existing `kb_provenance` for `url` + `project_id`; (3) if `content_hash` matches → return existing `entry_id`, no new chunks/vectors; (4) if `content_hash` differs → mark old entry `status=superseded`, create new entry with new `content_hash` and `fetched_at`, ingest new chunks/vectors; (5) cleanup respects FK order (chunks → vectors → entry → provenance). |
| **Data Model** | `kb_provenance` unique index on (`url`, `project_id`); `kb_entries` `status` enum: `active`, `superseded`, `quarantined` |
| **Error Codes** | `WEB_INGEST_CONFLICT` (409) — only on concurrent ingest race (handled by DB unique constraint) |
| **Test ID** | T-AC1.8-DEDICATED-08 |

### 2.2 Additional Functional Requirements (Derived)

#### FR-09: Allowlist Management API
| Attribute | Detail |
|-----------|--------|
| **ID** | FR-09 |
| **Title** | Allowlist CRUD (Admin/SM only) |
| **Source** | BRD E1, K9 |
| **Priority** | P1 |
| **Description** | Provide admin API to manage the domain allowlist catalogue: list, add, remove, update priority, enable/disable. All mutations audited with `actor`. Only SM/Admin roles authorized. |
| **Endpoints** | `GET /api/admin/web-ingest/allowlist`, `POST /api/admin/web-ingest/allowlist`, `PATCH /api/admin/web-ingest/allowlist/:id`, `DELETE /api/admin/web-ingest/allowlist/:id` |
| **Auth** | Role: `sm` or `admin` |

#### FR-10: Ingest Status Query
| Attribute | Detail |
|-----------|--------|
| **ID** | FR-10 |
| **Title** | Web Ingest Status and History |
| **Source** | BRD O1, O2 |
| **Priority** | P2 |
| **Description** | Allow querying ingest status/history for a project: list web entries with provenance, filter by source, status, date range. |
| **Endpoint** | `GET /api/projects/:projectId/web-ingest/history` |

---

## §3 System Interfaces

### 3.1 External Interfaces

![Context Diagram](diagrams/context.png)
*[Edit in draw.io](diagrams/context.drawio)*

#### 3.1.1 Web Ingest API (Primary)

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/projects/:projectId/web-ingest` | Ingest a single URL (allowlisted) |
| `GET` | `/api/projects/:projectId/web-ingest/history` | Query ingest history with provenance |
| `POST` | `/api/admin/web-ingest/allowlist` | Add domain to allowlist (SM/Admin) |
| `GET` | `/api/admin/web-ingest/allowlist` | List allowlist entries |
| `PATCH` | `/api/admin/web-ingest/allowlist/:id` | Update allowlist entry |
| `DELETE` | `/api/admin/web-ingest/allowlist/:id` | Remove allowlist entry |

#### 3.1.2 Request/Response Schemas

**POST /api/projects/:projectId/web-ingest**
```typescript
// Request
interface IngestWebRequest {
  url: string;                    // Required, valid HTTP(S) URL
  source_id?: string;             // Optional: catalogue source identifier
  metadata?: Record<string, any>; // Optional: custom metadata
}

// Response (Success)
interface IngestWebSuccessResponse {
  success: true;
  entry_id: string;               // UUID of created kb_entries row
  chunks_created: number;         // Number of chunks generated
  provenance: ProvenanceRecord;   // Full provenance
}

// Response (Error)
interface IngestWebErrorResponse {
  success: false;
  error: {
    code: string;                 // e.g., WEB_INGEST_DOMAIN_NOT_ALLOWED
    message: string;              // Human-readable
    details?: {
      domain?: string;
      allowed_domains?: string[];
      redirect_chain?: string[];
      blocked_ip?: string;
      content_type?: string;
      response_size?: number;
    };
  };
}

interface ProvenanceRecord {
  url: string;
  fetched_at: string;             // ISO 8601 UTC
  content_hash: string;           // SHA-256 hex (64 chars)
  source: string;                 // Catalogue source_id or 'manual'
  trust_tier: 'web';              // Fixed value
  actor: string;                  // Authenticated user/agent
}
```

**GET /api/projects/:projectId/web-ingest/history**
```typescript
// Query params
interface WebIngestHistoryQuery {
  source_id?: string;
  status?: 'active' | 'superseded' | 'quarantined' | 'rejected';
  from_date?: string;             // ISO 8601
  to_date?: string;
  limit?: number;                 // Default 50, max 200
  offset?: number;
}

// Response
interface WebIngestHistoryResponse {
  items: Array<{
    entry_id: string;
    url: string;
    source_id: string;
    status: string;
    fetched_at: string;
    content_hash: string;
    chunks_count: number;
    actor: string;
  }>;
  total: number;
  limit: number;
  offset: number;
}
```

**Allowlist Management**
```typescript
// POST /api/admin/web-ingest/allowlist
interface AllowlistCreateRequest {
  domain: string;                 // e.g., "example.com" (no scheme, no path)
  source_id: string;              // Catalogue identifier
  priority: number;               // Lower = higher priority
  enabled: boolean;               // Default true
  notes?: string;
}

// Response
interface AllowlistEntry {
  id: string;                     // UUID
  domain: string;
  source_id: string;
  priority: number;
  enabled: boolean;
  notes?: string;
  created_at: string;
  created_by: string;             // Actor
  updated_at: string;
  updated_by: string;
}
```

### 3.2 Internal Interfaces (TypeScript)

![Sequence Diagram](diagrams/sequence.png)
*[Edit in draw.io](diagrams/sequence.drawio)*

#### 3.2.1 WebIngestService (Core Orchestrator)
```typescript
// backend/src/services/web-ingest/WebIngestService.ts
interface WebIngestService {
  /**
   * Ingest a single URL through the full pipeline.
   * @throws {WebIngestError} with code for each failure mode
   */
  ingest(request: IngestWebRequest, context: IngestContext): Promise<IngestWebResult>;

  /**
   * Query ingest history for a project.
   */
  getHistory(projectId: string, query: WebIngestHistoryQuery): Promise<WebIngestHistoryResponse>;
}

interface IngestContext {
  projectId: string;
  actor: string;           // Authenticated principal
  traceId: string;         // Correlation ID
}

interface IngestWebResult {
  entryId: string;
  chunksCreated: number;
  provenance: ProvenanceRecord;
  status: 'created' | 'superseded' | 'unchanged';
}
```

#### 3.2.2 AllowlistGate (Domain Validation)
```typescript
// backend/src/services/web-ingest/AllowlistGate.ts
interface AllowlistGate {
  /**
   * Check if a URL's domain is allowlisted.
   * Returns the matching allowlist entry or throws.
   */
  check(url: URL): Promise<AllowlistEntry>;

  /**
   * Get all allowlist entries (admin).
   */
  list(): Promise<AllowlistEntry[]>;

  /**
   * Admin CRUD
   */
  create(entry: AllowlistCreateRequest, actor: string): Promise<AllowlistEntry>;
  update(id: string, patch: Partial<AllowlistCreateRequest>, actor: string): Promise<AllowlistEntry>;
  delete(id: string, actor: string): Promise<void>;
}
```

#### 3.2.3 SafeFetcher (SSRF/Redirect Hardened)
```typescript
// backend/src/services/web-ingest/SafeFetcher.ts
interface SafeFetcher {
  /**
   * Fetch a URL with full SSRF/redirect protection.
   * @throws {FetchError} with code for each failure mode
   */
  fetch(url: URL, options?: FetchOptions): Promise<FetchResult>;
}

interface FetchOptions {
  timeoutConnectMs?: number;      // Default 5000
  timeoutReadMs?: number;         // Default 30000
  maxSizeBytes?: number;          // Default 10_485_760 (10 MB)
  allowedContentTypes?: string[]; // Default ['text/html', 'application/xhtml+xml', 'text/plain']
  maxRedirects?: number;          // Default 5
  retryPolicy?: RetryPolicy;      // Default: 2 retries, exponential backoff
}

interface FetchResult {
  url: URL;                       // Final URL after redirects
  statusCode: number;
  headers: Record<string, string>;
  body: Uint8Array;               // Raw bytes (for content_hash)
  text: string;                   // Decoded text (UTF-8)
  contentType: string;
  charset: string;
  redirectChain: URL[];           // Full chain for audit
  fetchedAt: Date;
}

interface RetryPolicy {
  maxRetries: number;
  backoffMs: number[];            // e.g., [1000, 2000]
  retryableStatuses: number[];    // Default [500, 502, 503, 504]
}
```

#### 3.2.4 HtmlToMarkdownConverter
```typescript
// backend/src/services/web-ingest/HtmlToMarkdownConverter.ts
interface HtmlToMarkdownConverter {
  /**
   * Convert HTML to markdown.
   * Strips scripts, styles, iframes, forms, and other non-content elements.
   * @throws {ConversionError} if HTML is malformed or empty after strip
   */
  convert(html: string, baseUrl: URL): Promise<string>;
}
```

#### 3.2.5 ProvenanceManager
```typescript
// backend/src/services/web-ingest/ProvenanceManager.ts
interface ProvenanceManager {
  /**
   * Create or update provenance for a web entry.
   * Implements idempotent re-fetch logic (FR-08).
   */
  upsert(params: {
    projectId: string;
    url: string;
    contentHash: string;
    sourceId: string;
    actor: string;
    entryId?: string;             // If updating existing
  }): Promise<ProvenanceResult>;

  /**
   * Get provenance by URL + project.
   */
  getByUrl(projectId: string, url: string): Promise<ProvenanceRecord | null>;
}

interface ProvenanceResult {
  entryId: string;
  provenance: ProvenanceRecord;
  action: 'created' | 'superseded' | 'unchanged';
}
```

### 3.3 Integration Interfaces (Reused Wave 1 Primitives)

![Integration Architecture](diagrams/integration.png)
*[Edit in draw.io](diagrams/integration.drawio)*

| Primitive | Interface | Usage in Web Ingest |
|-----------|-----------|---------------------|
| `ChunkingService` | `chunk(text: string, options): Chunk[]` | Chunk markdown before embedding |
| `EmbeddingService` | `embed(chunks: Chunk[]): Vector[]` | Generate 384-dim ONNX embeddings |
| `PiiDetector` | `detect(text: string): PiiFinding[]` | B-19 pre-embed masking |
| `CredentialDetector` | `detect(text: string): CredentialFinding[]` | B-19 pre-embed masking |
| `QuarantineManager` | `quarantine(entryId, trustTier): void` | AC4.4 quarantine + trust tier |
| `TrustTierEnum` | `enum TrustTier { project_file, user_upload, web }` | `web` = lowest tier |
| `AuditLogger` | `log(event: AuditEvent): void` | B-22 actor audit, all operations |
| `IsolationLayer` | `enforce(projectId, scope): void` | AC4.6 fail-closed isolation |
| `PgVectorStore` | `upsert(vectors), search(query)` | Vector persistence + retrieval |
|-------|-----------|---------------------|

---

## §4 Data Models

### 4.1 New Tables (PostgreSQL + pgvector)

#### 4.1.1 `web_ingest_allowlist` — Domain Allowlist Catalogue
```sql
CREATE TABLE web_ingest_allowlist (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  domain          TEXT NOT NULL,                    -- e.g., 'example.com'
  source_id       TEXT NOT NULL,                    -- Catalogue source identifier
  priority        INTEGER NOT NULL DEFAULT 100,     -- Lower = higher priority
  enabled         BOOLEAN NOT NULL DEFAULT true,
  notes           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by      TEXT NOT NULL,                    -- Actor (SM/Admin)
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by      TEXT NOT NULL,
  CONSTRAINT uq_web_ingest_allowlist_domain UNIQUE (domain)
);

CREATE INDEX idx_web_ingest_allowlist_enabled ON web_ingest_allowlist (enabled) WHERE enabled;
CREATE INDEX idx_web_ingest_allowlist_source ON web_ingest_allowlist (source_id);
```

#### 4.1.2 `kb_provenance` — Extended for Web Provenance
```sql
-- Extends existing kb_provenance from SA4E-467
-- Adds web-specific fields (nullable for backward compat with file/upload entries)

ALTER TABLE kb_provenance ADD COLUMN IF NOT EXISTS source_type TEXT;      -- 'file' | 'upload' | 'web'
ALTER TABLE kb_provenance ADD COLUMN IF NOT EXISTS url TEXT;              -- Original URL (web only)
ALTER TABLE kb_provenance ADD COLUMN IF NOT EXISTS fetched_at TIMESTAMPTZ;-- Fetch timestamp (web only)
ALTER TABLE kb_provenance ADD COLUMN IF NOT EXISTS content_hash TEXT;     -- SHA-256 hex (web only)
ALTER TABLE kb_provenance ADD COLUMN IF NOT EXISTS trust_tier TEXT;       -- 'project_file' | 'user_upload' | 'web'

-- Unique constraint for idempotent re-fetch (FR-08)
CREATE UNIQUE INDEX IF NOT EXISTS uq_kb_provenance_web_url_project
  ON kb_provenance (url, project_id)
  WHERE source_type = 'web';

-- Index for querying web entries by project
CREATE INDEX IF NOT EXISTS idx_kb_provenance_web_project
  ON kb_provenance (project_id, fetched_at DESC)
  WHERE source_type = 'web';
```

#### 4.1.3 `kb_entries` — Status Enum Extended
```sql
-- Existing status: 'active' | 'quarantined'
-- Add 'superseded' for idempotent re-fetch (FR-08)
ALTER TYPE kb_entry_status ADD VALUE IF NOT EXISTS 'superseded';
```

#### 4.1.4 `audit_log` — Web Ingest Events
```sql
-- Existing audit_log from Wave 1 (SA4E-463/SA4E-467)
-- New event types for web ingest:
-- 'web_ingest_requested', 'web_ingest_allowlist_check', 'web_ingest_fetch_started',
-- 'web_ingest_fetch_completed', 'web_ingest_fetch_failed', 'web_ingest_conversion',
-- 'web_ingest_chunking', 'web_ingest_embedding', 'web_ingest_quarantine',
-- 'web_ingest_completed', 'web_ingest_rejected', 'web_ingest_ssrf_blocked',
-- 'web_ingest_redirect_blocked', 'web_ingest_mass_insert_detected',
-- 'web_ingest_superseded', 'web_ingest_allowlist_created', 'web_ingest_allowlist_updated', 'web_ingest_allowlist_deleted'
```

### 4.2 Existing Tables Reused (No Schema Changes)

| Table | Purpose | Reused Columns |
|-------|---------|----------------|
| `kb_entries` | KB entry metadata | `id`, `project_id`, `status`, `created_at` |
| `kb_chunks` | Chunked content + embeddings | `id`, `entry_id`, `content`, `embedding`, `metadata` |
| `projects` | Project isolation (AC4.6) | `id`, `name` |
| `audit_log` | Actor-attributed audit (B-22) | All columns |

### 4.3 Data Flow Summary

The data flow for web ingest follows an 8-step pipeline from request to vector storage:

![Data Flow Diagram](diagrams/dataflow.png)
*[Edit in draw.io](diagrams/dataflow.drawio)*

**Step-by-step flow:**

1. **AllowlistGate** — Validates domain against SM-approved allowlist (FR-01). Rejects non-allowlisted URLs with `WEB_INGEST_DOMAIN_NOT_ALLOWED` before any network fetch.
2. **SafeFetcher** — Fetches URL with full SSRF/redirect protection (FR-04, FR-05): scheme allowlist, private IP blocking (pre/post DNS), bounded redirect chain (max 5, per-hop re-validation), DNS rebinding protection, timeout/size/content-type limits, retry with exponential backoff.
3. **HtmlToMarkdownConverter** — Converts HTML to markdown, stripping scripts, styles, iframes, forms, and non-content elements.
4. **Wave 1 Hardening** — B-19 pre-embed masking (PiiDetector + CredentialDetector), AC4.4 quarantine with `trust_tier='web'`, B-22 actor audit logging, AC4.6 project isolation (FR-06).
5. **ChunkingService** — Chunks markdown using SA4E-460 pipeline.
6. **EmbeddingService** — Generates 384-dim ONNX embeddings for chunks (SA4E-460).
7. **ProvenanceManager** — Upserts provenance with `content_hash` (SHA-256), implements idempotent re-fetch logic (FR-03, FR-08): unchanged hash → return existing; changed hash → supersede old, create new.
8. **PgVectorStore** — Persists vectors to `kb_chunks.embedding`.

**Async/Background:**
- **Mass-Insert Detection** — Monitors for >50 entries from same source in 5 minutes, writes audit alert (non-blocking) (FR-07).
- **AuditLogger** — Writes audit events at each stage (B-22).

---


## §5 Business Rules

| Rule ID | Description | FR Reference | Enforcement Point |
|---------|-------------|--------------|-------------------|
| BR-01 | **Allowlist mandatory** — No web ingest without SM-approved domain allowlist entry. | FR-01 | `AllowlistGate.check()` — throws if not found |
| BR-02 | **Scheme allowlist only** — Only `http` and `https` schemes permitted. | FR-04 | `SafeFetcher.fetch()` — validates scheme before DNS |
| BR-03 | **Private IP blocking** — All private/link-local/metadata/reserved CIDRs blocked pre-request and post-DNS. | FR-04 | `SafeFetcher.fetch()` — validates resolved IP |
| BR-04 | **Redirect chain bounded** — Max 5 redirects; each hop re-validated against allowlist. | FR-04 | `SafeFetcher.fetch()` — tracks and validates chain |
| BR-05 | **DNS rebinding protection** — Resolve once, validate IP, connect to validated IP with `Host` header. | FR-04 | `SafeFetcher.fetch()` — custom DNS + connect logic |
| BR-06 | **Fetch limits enforced** — Timeout, size, content-type, encoding limits are hard; breach = explicit failure. | FR-05 | `SafeFetcher.fetch()` — streams with limits |
| BR-07 | **No partial ingest** — Any failure after fetch = no KB entry, chunks, or vectors created. | FR-02, FR-05 | Transactional orchestration in `WebIngestService` |
| BR-08 | **Provenance non-null** — `url`, `fetched_at`, `content_hash`, `source`, `trust_tier`, `actor` all required. | FR-03 | `ProvenanceManager.upsert()` — validates before DB |
| BR-09 | **Trust tier = web** — All web entries get lowest trust tier; quarantined before indexing. | FR-06 | `QuarantineManager.quarantine(entryId, 'web')` |
| BR-10 | **Actor audit mandatory** — Every operation writes `audit_log` with authenticated `actor`. | FR-06 | `AuditLogger.log()` — called at each pipeline stage |
| BR-11 | **Project isolation** — Web content cannot cross project boundaries. | FR-06 | `IsolationLayer.enforce(projectId)` at ingress |
| BR-12 | **Idempotent by content_hash** — Same URL+project+content_hash = no new entry. | FR-08 | `ProvenanceManager.upsert()` — unique index + logic |
| BR-13 | **Superseded on change** — Changed content_hash → old entry `superseded`, new entry created. | FR-08 | `ProvenanceManager.upsert()` — status transition |
| BR-14 | **FK cleanup order** — On supersede: chunks → vectors → entry → provenance. | FR-08 | `ProvenanceManager.upsert()` — cascading deletes |
| BR-15 | **Mass-insert detection** — >50 entries from same source in 5min = audit alert (non-blocking). | FR-07 | Background job / trigger on `kb_provenance` insert |
| BR-16 | **Retry policy** — Max 2 retries, exponential backoff (1s, 2s) on 5xx/timeout. | FR-05 | `SafeFetcher.fetch()` — retry loop |
| BR-17 | **Retention policy** — Fetched raw HTML + metadata retained per SM config (BRD Q3). | FR-05 | `SafeFetcher.fetch()` — stores to `web_ingest_artefacts` table |
| BR-18 | **Allowlist mutation audit** — All CRUD on allowlist logged with actor. | FR-09 | `AllowlistGate.create/update/delete()` — audit log |

---

## §6 Constraints & Assumptions

### 6.1 Technical Constraints

| ID | Constraint | Impact |
|----|------------|--------|
| C1 | **UAT-only DB** — `sa4e_db_uat` only; prod `sa4e_db` zero-write | Deployment gate; no prod migration until User approval |
| C2 | **Size gates** — `backend/src` files ≤ 200 lines, functions ≤ 20 SLOC | Enforced by `npm run lint:lines` in CI |
| C3 | **No new primitives** — Reuse Wave 1: `PiiDetector`, `CredentialDetector`, `QuarantineManager`, `AuditLogger`, `IsolationLayer`, `ChunkingService`, `EmbeddingService`, `PgVectorStore` | No duplicate wrappers (no-workaround rule) |
| C4 | **Draw.io only** — All diagrams in draw.io XML format | No Mermaid |
| C5 | **Version freeze** — Release remains `1.56.0` | No version bump, tag, merge, push, VSIX publish |
| C6 | **Schema changes via deploy gate** — Migration ledger required (C2 lesson) | No boot-path schema application |
| C7 | **Static fetch only** — No headless browser/JS rendering (BRD Q1 default) | JS-heavy pages fail with `WEB_INGEST_JS_REQUIRED` |
| C8 | **Dual-engine parity** — PostgreSQL 16.13 + pgvector 0.8.2 (UAT) ≡ SQLite (test) | Tests must pass on both |
| C9 | **384-dim ONNX embedding contract unchanged** | `EmbeddingService` interface stable |
| C10 | **Allowlist catalogue small/curated** — Not an open-ended crawler | No crawl frontier, no link following |

### 6.2 Assumptions

| ID | Assumption | Validation |
|----|------------|------------|
| A1 | Wave 1 primitives remain compatible and reusable | SA validation in TDD |
| A2 | Fetch is static HTTP(S) of server-rendered pages | BRD Q1 default; if JS required → new story |
| A3 | SM-approved allowlist is small and curated | Entry gate E1 |
| A4 | Project/scope identity from auth context, not overridable | `IsolationLayer` enforces |
| A5 | PostgreSQL 16.13 + pgvector 0.8.2 on UAT | Infrastructure confirmed |
| A6 | 384-dim ONNX embedding contract stable | `EmbeddingService` contract test |
| A7 | Authenticated `actor` available in request context | Middleware provides `req.actor` |

### 6.3 Open Questions (Must Be Resolved Before Implementation)

| ID | Question | Owner | Target Resolution |
|----|----------|-------|-------------------|
| Q1 | JavaScript-rendered pages in scope? | SM | Before E1 sign-off |
| Q2 | First approved allowlist domains? | SM | Before E1 sign-off (blocking) |
| Q3 | Retention period for fetched artefacts? | SM + Platform | Before E3 sign-off |
| Q4 | Authenticated/private web sources (cookies/tokens)? | SM | Before E3 sign-off |
| Q5 | Wave placement and Wave 1 dependency? | SM | Before implementation |
| Q6 | robots.txt / ToS compliance check? | SM/PO | Recorded in source catalogue (E1) |

---

## §7 Traceability Matrix (BRD AC → FSD FR)

| BRD AC | BRD Description | FSD FR | FSD Section | Test ID | Status |
|--------|-----------------|--------|-------------|---------|--------|
| **AC1.8** | *Web ingest (nếu triển khai): URL ngoài allowlist bị từ chối; mỗi entry có URL + fetched_at + content_hash.* | FR-01, FR-02, FR-03 | §2.1 | T-AC1.8-DEDICATED | OPEN |
| AC1.8.1 | Non-allowlisted URL rejected before fetch; logged with reason; no entry/chunk/vector created | FR-01 | §2.1 FR-01 | T-AC1.8-DEDICATED-01 | OPEN |
| AC1.8.2 | Allowlisted URL fetched, converted to markdown, ingested via SA4E-460 pipeline | FR-02 | §2.1 FR-02 | T-AC1.8-DEDICATED-02 | OPEN |
| AC1.8.3 | Every web entry has non-null URL, fetched_at, content_hash, source, trust_tier=web, actor; queryable/citable | FR-03 | §2.1 FR-03, §4.1.2 | T-AC1.8-DEDICATED-03 | OPEN |
| AC1.8.4 | SSRF/redirect safety: scheme allowlist, private IP blocking, bounded redirect chain, per-hop re-validation | FR-04 | §2.1 FR-04, §3.2.3 | T-AC1.8-DEDICATED-04 | OPEN |
| AC1.8.5 | Fetch lifecycle: timeout, max size, content-type allowlist, encoding, retry/backoff, retention; explicit failure | FR-05 | §2.1 FR-05, §3.2.3 | T-AC1.8-DEDICATED-05 | OPEN |
| AC1.8.6 | Hardening reuse: B-19 masking, AC4.4 quarantine+trust tier, B-22 audit actor, AC4.6 isolation; 0 secret findings | FR-06 | §2.1 FR-06, §3.3 | T-AC1.8-DEDICATED-06 | OPEN |
| AC1.8.7 | Mass-insert detection from single source detected and audited (AC4.2) | FR-07 | §2.1 FR-07 | T-AC1.8-DEDICATED-07 | OPEN |
| AC1.8.8 | Idempotent re-fetch: same URL+project = 0 duplicates; content_hash drives change detection; FK cleanup | FR-08 | §2.1 FR-08, §4.1.2, §5 BR-12-14 | T-AC1.8-DEDICATED-08 | OPEN |

### 7.1 Additional FR Traceability

| FSD FR | Source | BRD Objective | Test ID |
|--------|--------|---------------|---------|
| FR-09 (Allowlist CRUD) | BRD E1, K9 | O1 (controlled sources) | T-FR09-* |
| FR-10 (History Query) | BRD O1, O2 | O1, O2 (provenance query) | T-FR10-* |

---

## Appendix A — Diagrams

### A.1 Context Diagram (draw.io XML)
```xml
<mxfile host="app.diagrams.net">
  <diagram name="Web Ingest Context" id="web-ingest-context">
    <mxGraphModel dx="1000" dy="700" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
        <!-- External Actor: SM/Admin -->
        <mxCell id="actor-sm" value="SM / Admin&#10;(Allowlist Management)" style="shape=ellipse;whiteSpace=wrap;html=1;fillColor=#E8F5E9;strokeColor=#2E7D32;fontSize=12;" vertex="1" parent="1">
          <mxGeometry x="50" y="100" width="180" height="80" as="geometry" />
        </mxCell>
        <!-- External Actor: User/Agent -->
        <mxCell id="actor-user" value="User / Agent&#10;(Web Ingest Request)" style="shape=ellipse;whiteSpace=wrap;html=1;fillColor=#E3F2FD;strokeColor=#1565C0;fontSize=12;" vertex="1" parent="1">
          <mxGeometry x="50" y="250" width="180" height="80" as="geometry" />
        </mxCell>
        <!-- System: Web Ingest Service -->
        <mxCell id="sys-web-ingest" value="Web Ingest Service&#10;(SA4E-478)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;fontSize=14;fontStyle=1;" vertex="1" parent="1">
          <mxGeometry x="300" y="80" width="350" height="400" as="geometry" />
        </mxCell>
        <!-- Internal: Allowlist Gate -->
        <mxCell id="comp-allowlist" value="AllowlistGate&#10;(FR-01, FR-09)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF8E1;strokeColor=#F9A825;fontSize=11;" vertex="1" parent="sys-web-ingest">
          <mxGeometry x="320" y="120" width="150" height="60" as="geometry" />
        </mxCell>
        <!-- Internal: SafeFetcher -->
        <mxCell id="comp-fetcher" value="SafeFetcher&#10;(FR-04, FR-05)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF8E1;strokeColor=#F9A825;fontSize=11;" vertex="1" parent="sys-web-ingest">
          <mxGeometry x="320" y="200" width="150" height="60" as="geometry" />
        </mxCell>
        <!-- Internal: HTML→MD Converter -->
        <mxCell id="comp-converter" value="HtmlToMarkdown&#10;Converter" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF8E1;strokeColor=#F9A825;fontSize=11;" vertex="1" parent="sys-web-ingest">
          <mxGeometry x="320" y="280" width="150" height="60" as="geometry" />
        </mxCell>
        <!-- Internal: Provenance Manager -->
        <mxCell id="comp-provenance" value="ProvenanceManager&#10;(FR-03, FR-08)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF8E1;strokeColor=#F9A825;fontSize=11;" vertex="1" parent="sys-web-ingest">
          <mxGeometry x="520" y="120" width="150" height="60" as="geometry" />
        </mxCell>
        <!-- External: Web Sources -->
        <mxCell id="ext-web" value="Allowlisted&#10;Web Sources" style="shape=cylinder3;whiteSpace=wrap;html=1;fillColor=#FCE4EC;strokeColor=#C2185B;fontSize=12;" vertex="1" parent="1">
          <mxGeometry x="700" y="200" width="150" height="80" as="geometry" />
        </mxCell>
        <!-- External: KB Store (Wave 1) -->
        <mxCell id="ext-kb" value="KB Store&#10;(pgvector/HNSW)&#10;SA4E-467" style="shape=cylinder3;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#283593;fontSize=12;" vertex="1" parent="1">
          <mxGeometry x="700" y="350" width="150" height="80" as="geometry" />
        </mxCell>
        <!-- External: Wave 1 Hardening -->
        <mxCell id="ext-hardening" value="Wave 1 Hardening&#10;(B-19, AC4.4, B-22, AC4.6)&#10;SA4E-463" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#F3E5F5;strokeColor=#6A1B9A;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="520" y="220" width="180" height="100" as="geometry" />
        </mxCell>
        <!-- External: Audit Log -->
        <mxCell id="ext-audit" value="Audit Log&#10;(B-22)" style="shape=cylinder3;whiteSpace=wrap;html=1;fillColor=#ECEFF1;strokeColor=#37474F;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="520" y="350" width="150" height="60" as="geometry" />
        </mxCell>
        <!-- Edges -->
        <mxCell id="e1" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#2E7D32;strokeWidth=2;" edge="1" parent="1" source="actor-sm" target="comp-allowlist">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e2" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1565C0;strokeWidth=2;" edge="1" parent="1" source="actor-user" target="comp-allowlist">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e3" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#F9A825;strokeWidth=2;" edge="1" parent="1" source="comp-allowlist" target="comp-fetcher">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e4" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#F9A825;strokeWidth=2;" edge="1" parent="1" source="comp-fetcher" target="ext-web">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e5" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#F9A825;strokeWidth=2;" edge="1" parent="1" source="comp-fetcher" target="comp-converter">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e6" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#F9A825;strokeWidth=2;" edge="1" parent="1" source="comp-converter" target="ext-hardening">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e7" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#F9A825;strokeWidth=2;" edge="1" parent="1" source="ext-hardening" target="comp-provenance">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e8" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#F9A825;strokeWidth=2;" edge="1" parent="1" source="comp-provenance" target="ext-kb">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e9" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#37474F;strokeWidth=1;dashed=1;" edge="1" parent="1" source="comp-allowlist" target="ext-audit">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e10" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#37474F;strokeWidth=1;dashed=1;" edge="1" parent="1" source="comp-fetcher" target="ext-audit">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e11" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#37474F;strokeWidth=1;dashed=1;" edge="1" parent="1" source="comp-provenance" target="ext-audit">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
```

### A.2 Data Flow Diagram (draw.io XML)
```xml
<mxfile host="app.diagrams.net">
  <diagram name="Web Ingest Data Flow" id="web-ingest-dataflow">
    <mxGraphModel dx="1200" dy="900" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
        <!-- Start -->
        <mxCell id="start" value="POST /api/projects/:id/web-ingest&#10;{url, project_id, actor}" style="shape=ellipse;whiteSpace=wrap;html=1;fillColor=#E8F5E9;strokeColor=#2E7D32;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="50" y="50" width="200" height="60" as="geometry" />
        </mxCell>
        <!-- Step 1: Allowlist Check -->
        <mxCell id="step1" value="1. AllowlistGate.check(url)&#10;→ domain in allowlist?" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="300" y="50" width="200" height="80" as="geometry" />
        </mxCell>
        <!-- Reject Path -->
        <mxCell id="reject" value="REJECT&#10;WEB_INGEST_DOMAIN_NOT_ALLOWED&#10;Audit: web_ingest_rejected" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFEBEE;strokeColor=#C62828;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="300" y="180" width="200" height="80" as="geometry" />
        </mxCell>
        <!-- Step 2: Safe Fetch -->
        <mxCell id="step2" value="2. SafeFetcher.fetch(url)&#10;• Scheme allowlist (http/https)&#10;• Private IP block (pre/post DNS)&#10;• Redirect chain ≤5, per-hop validate&#10;• DNS rebinding protection&#10;• Timeout/Size/Content-Type limits&#10;• Retry 2x (1s, 2s) on 5xx" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="550" y="50" width="280" height="180" as="geometry" />
        </mxCell>
        <!-- Fetch Error -->
        <mxCell id="fetch_err" value="FETCH ERROR&#10;SSRF/Redirect/Timeout/Size/Type&#10;Audit: web_ingest_fetch_failed" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFEBEE;strokeColor=#C62828;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="550" y="280" width="280" height="80" as="geometry" />
        </mxCell>
        <!-- Step 3: HTML → Markdown -->
        <mxCell id="step3" value="3. HtmlToMarkdown.convert(html)&#10;• Strip scripts, styles, iframes&#10;• Preserve semantic structure" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="880" y="50" width="220" height="80" as="geometry" />
        </mxCell>
        <!-- Step 4: Hardening (Wave 1) -->
        <mxCell id="step4" value="4. Wave 1 Hardening (SA4E-463)&#10;• B-19: PiiDetector + CredentialDetector&#10;• AC4.4: Quarantine + trust_tier='web'&#10;• B-22: AuditLogger with actor&#10;• AC4.6: IsolationLayer (project scope)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#F3E5F5;strokeColor=#6A1B9A;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="880" y="180" width="220" height="180" as="geometry" />
        </mxCell>
        <!-- Step 5: Chunk + Embed -->
        <mxCell id="step5" value="5. ChunkingService.chunk()&#10;   → EmbeddingService.embed()&#10;   (SA4E-460 pipeline)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#283593;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="50" y="300" width="220" height="100" as="geometry" />
        </mxCell>
        <!-- Step 6: Provenance Upsert -->
        <mxCell id="step6" value="6. ProvenanceManager.upsert()&#10;• content_hash = SHA-256(raw_bytes)&#10;• Unique index on (url, project_id) WHERE source_type='web'&#10;• Idempotent: unchanged → return existing&#10;• Changed → supersede old, create new&#10;• FK cleanup: chunks→vectors→entry→provenance" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8F5E9;strokeColor=#2E7D32;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="300" y="300" width="280" height="160" as="geometry" />
        </mxCell>
        <!-- Step 7: Vector Store -->
        <mxCell id="step7" value="7. PgVectorStore.upsert(vectors)&#10;kb_chunks.embedding (384-dim)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#283593;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="620" y="300" width="220" height="80" as="geometry" />
        </mxCell>
        <!-- Step 8: Mass Insert Detection -->
        <mxCell id="step8" value="8. Mass-Insert Detection (async)&#10;• Threshold: >50 entries/source/5min&#10;• Audit: mass_insert_detected&#10;• Non-blocking (observability)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF8E1;strokeColor=#F9A825;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="880" y="300" width="220" height="100" as="geometry" />
        </mxCell>
        <!-- Success End -->
        <mxCell id="success" value="SUCCESS&#10;{entry_id, chunks_created, provenance}&#10;Audit: web_ingest_completed" style="shape=ellipse;whiteSpace=wrap;html=1;fillColor=#E8F5E9;strokeColor=#2E7D32;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="50" y="500" width="200" height="80" as="geometry" />
        </mxCell>
        <!-- DB Tables -->
        <mxCell id="db" value="Database Tables&#10;• web_ingest_allowlist&#10;• kb_provenance (extended)&#10;• kb_entries (status: superseded)&#10;• kb_chunks&#10;• audit_log" style="shape=cylinder3;whiteSpace=wrap;html=1;fillColor=#ECEFF1;strokeColor=#37474F;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="900" y="450" width="200" height="150" as="geometry" />
        </mxCell>
        <!-- Edges -->
        <mxCell id="e1" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#E65100;strokeWidth=2;" edge="1" parent="1" source="start" target="step1">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e2" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#C62828;strokeWidth=2;" edge="1" parent="1" source="step1" target="reject">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e3" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#E65100;strokeWidth=2;" edge="1" parent="1" source="step1" target="step2">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e4" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#C62828;strokeWidth=2;" edge="1" parent="1" source="step2" target="fetch_err">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e5" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#E65100;strokeWidth=2;" edge="1" parent="1" source="step2" target="step3">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e6" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#E65100;strokeWidth=2;" edge="1" parent="1" source="step3" target="step4">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e7" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#6A1B9A;strokeWidth=2;" edge="1" parent="1" source="step4" target="step5">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e8" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#283593;strokeWidth=2;" edge="1" parent="1" source="step5" target="step6">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e9" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#2E7D32;strokeWidth=2;" edge="1" parent="1" source="step6" target="step7">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e10" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#F9A825;strokeWidth=2;dashed=1;" edge="1" parent="1" source="step6" target="step8">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e11" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#2E7D32;strokeWidth=2;" edge="1" parent="1" source="step7" target="success">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e12" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#37474F;strokeWidth=1;dashed=1;" edge="1" parent="1" source="step1" target="db">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e13" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#37474F;strokeWidth=1;dashed=1;" edge="1" parent="1" source="step6" target="db">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e14" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#37474F;strokeWidth=1;dashed=1;" edge="1" parent="1" source="step7" target="db">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
```

### A.3 Sequence Diagram (draw.io XML)
```xml
<mxfile host="app.diagrams.net">
  <diagram name="Web Ingest Sequence" id="web-ingest-sequence">
    <mxGraphModel dx="1400" dy="1000" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
        <!-- Actors -->
        <mxCell id="actor" value="Actor&#10;(User/Agent)" style="shape=umlActor;html=1;fillColor=#E3F2FD;strokeColor=#1565C0;" vertex="1" parent="1">
          <mxGeometry x="50" y="50" width="120" height="100" as="geometry" />
        </mxCell>
        <mxCell id="api" value="API Gateway&#10;/api/projects/:id/web-ingest" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#283593;" vertex="1" parent="1">
          <mxGeometry x="200" y="50" width="180" height="100" as="geometry" />
        </mxCell>
        <mxCell id="svc" value="WebIngestService" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;" vertex="1" parent="1">
          <mxGeometry x="420" y="50" width="180" height="100" as="geometry" />
        </mxCell>
        <mxCell id="gate" value="AllowlistGate" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;" vertex="1" parent="1">
          <mxGeometry x="640" y="50" width="180" height="100" as="geometry" />
        </mxCell>
        <mxCell id="fetcher" value="SafeFetcher" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;" vertex="1" parent="1">
          <mxGeometry x="860" y="50" width="180" height="100" as="geometry" />
        </mxCell>
        <mxCell id="web" value="Web Source" style="shape=cylinder3;whiteSpace=wrap;html=1;fillColor=#FCE4EC;strokeColor=#C2185B;" vertex="1" parent="1">
          <mxGeometry x="1080" y="50" width="180" height="100" as="geometry" />
        </mxCell>
        <mxCell id="converter" value="HtmlToMarkdown" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;" vertex="1" parent="1">
          <mxGeometry x="860" y="180" width="180" height="80" as="geometry" />
        </mxCell>
        <mxCell id="hardening" value="Wave 1 Hardening&#10;(B-19, AC4.4, B-22, AC4.6)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#F3E5F5;strokeColor=#6A1B9A;" vertex="1" parent="1">
          <mxGeometry x="640" y="180" width="180" height="100" as="geometry" />
        </mxCell>
        <mxCell id="chunk" value="ChunkingService" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#283593;" vertex="1" parent="1">
          <mxGeometry x="420" y="180" width="180" height="80" as="geometry" />
        </mxCell>
        <mxCell id="embed" value="EmbeddingService" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#283593;" vertex="1" parent="1">
          <mxGeometry x="200" y="180" width="180" height="80" as="geometry" />
        </mxCell>
        <mxCell id="prov" value="ProvenanceManager" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8F5E9;strokeColor=#2E7D32;" vertex="1" parent="1">
          <mxGeometry x="200" y="300" width="180" height="80" as="geometry" />
        </mxCell>
        <mxCell id="vector" value="PgVectorStore" style="shape=cylinder3;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#283593;" vertex="1" parent="1">
          <mxGeometry x="420" y="300" width="180" height="80" as="geometry" />
        </mxCell>
        <mxCell id="audit" value="AuditLogger" style="shape=cylinder3;whiteSpace=wrap;html=1;fillColor=#ECEFF1;strokeColor=#37474F;" vertex="1" parent="1">
          <mxGeometry x="640" y="300" width="180" height="80" as="geometry" />
        </mxCell>
        <mxCell id="db" value="DB Tables" style="shape=cylinder3;whiteSpace=wrap;html=1;fillColor=#ECEFF1;strokeColor=#37474F;" vertex="1" parent="1">
          <mxGeometry x="860" y="300" width="180" height="80" as="geometry" />
        </mxCell>
        <!-- Messages -->
        <mxCell id="m1" value="POST /web-ingest {url}" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#1565C0;strokeWidth=2;startArrow=none;endArrow=block;" edge="1" parent="1" source="actor" target="api">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m2" value="WebIngestService.ingest()" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#E65100;strokeWidth=2;startArrow=none;endArrow=block;" edge="1" parent="1" source="api" target="svc">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m3" value="AllowlistGate.check(url)" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#E65100;strokeWidth=2;startArrow=none;endArrow=block;" edge="1" parent="1" source="svc" target="gate">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m4" value="AllowlistEntry / throw" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#E65100;strokeWidth=2;startArrow=none;endArrow=block;dashed=1;" edge="1" parent="1" source="gate" target="svc">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m5" value="SafeFetcher.fetch(url)" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#E65100;strokeWidth=2;startArrow=none;endArrow=block;" edge="1" parent="1" source="svc" target="fetcher">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m6" value="HTTP GET (with SSRF guards)" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#C2185B;strokeWidth=2;startArrow=none;endArrow=block;" edge="1" parent="1" source="fetcher" target="web">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m7" value="Response (HTML, headers)" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#C2185B;strokeWidth=2;startArrow=none;endArrow=block;dashed=1;" edge="1" parent="1" source="web" target="fetcher">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m8" value="FetchResult {body, text, redirectChain}" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#E65100;strokeWidth=2;startArrow=none;endArrow=block;dashed=1;" edge="1" parent="1" source="fetcher" target="svc">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m9" value="HtmlToMarkdown.convert(html)" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#E65100;strokeWidth=2;startArrow=none;endArrow=block;" edge="1" parent="1" source="svc" target="converter">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m10" value="markdown" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#E65100;strokeWidth=2;startArrow=none;endArrow=block;dashed=1;" edge="1" parent="1" source="converter" target="svc">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m11" value="Hardening pipeline&#10;(mask → quarantine → audit → isolate)" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#6A1B9A;strokeWidth=2;startArrow=none;endArrow=block;" edge="1" parent="1" source="svc" target="hardening">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m12" value="clean markdown" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#6A1B9A;strokeWidth=2;startArrow=none;endArrow=block;dashed=1;" edge="1" parent="1" source="hardening" target="svc">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m13" value="ChunkingService.chunk()" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#283593;strokeWidth=2;startArrow=none;endArrow=block;" edge="1" parent="1" source="svc" target="chunk">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m14" value="chunks" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#283593;strokeWidth=2;startArrow=none;endArrow=block;dashed=1;" edge="1" parent="1" source="chunk" target="svc">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m15" value="EmbeddingService.embed()" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#283593;strokeWidth=2;startArrow=none;endArrow=block;" edge="1" parent="1" source="svc" target="embed">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m16" value="vectors (384-dim)" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#283593;strokeWidth=2;startArrow=none;endArrow=block;dashed=1;" edge="1" parent="1" source="embed" target="svc">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m17" value="ProvenanceManager.upsert()&#10;(content_hash, idempotent logic)" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#2E7D32;strokeWidth=2;startArrow=none;endArrow=block;" edge="1" parent="1" source="svc" target="prov">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m18" value="entryId, provenance" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#2E7D32;strokeWidth=2;startArrow=none;endArrow=block;dashed=1;" edge="1" parent="1" source="prov" target="svc">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m19" value="PgVectorStore.upsert(vectors)" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#283593;strokeWidth=2;startArrow=none;endArrow=block;" edge="1" parent="1" source="svc" target="vector">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m20" value="AuditLogger.log(web_ingest_completed)" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#37474F;strokeWidth=1;dashed=1;startArrow=none;endArrow=block;" edge="1" parent="1" source="svc" target="audit">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m21" value="DB writes&#10;(provenance, entries, chunks)" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#37474F;strokeWidth=1;dashed=1;startArrow=none;endArrow=block;" edge="1" parent="1" source="svc" target="db">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="m22" value="Response {entry_id, provenance}" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#1565C0;strokeWidth=2;startArrow=none;endArrow=block;dashed=1;" edge="1" parent="1" source="api" target="actor">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
```

### A.4 Integration Architecture Diagram (draw.io XML)
```xml
<mxfile host="app.diagrams.net">
  <diagram name="Integration Architecture" id="web-ingest-integration">
    <mxGraphModel dx="1200" dy="800" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
        <!-- SA4E-478 Web Ingest (New) -->
        <mxCell id="web-ingest" value="SA4E-478&#10;Web Ingest Service" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;fontSize=14;fontStyle=1;" vertex="1" parent="1">
          <mxGeometry x="50" y="50" width="250" height="200" as="geometry" />
        </mxCell>
        <mxCell id="comp1" value="AllowlistGate" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF8E1;strokeColor=#F9A825;fontSize=11;" vertex="1" parent="web-ingest">
          <mxGeometry x="60" y="80" width="120" height="40" as="geometry" />
        </mxCell>
        <mxCell id="comp2" value="SafeFetcher" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF8E1;strokeColor=#F9A825;fontSize=11;" vertex="1" parent="web-ingest">
          <mxGeometry x="60" y="140" width="120" height="40" as="geometry" />
        </mxCell>
        <mxCell id="comp3" value="HtmlToMarkdown" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF8E1;strokeColor=#F9A825;fontSize=11;" vertex="1" parent="web-ingest">
          <mxGeometry x="60" y="200" width="120" height="40" as="geometry" />
        </mxCell>
        <mxCell id="comp4" value="ProvenanceManager" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF8E1;strokeColor=#F9A825;fontSize=11;" vertex="1" parent="web-ingest">
          <mxGeometry x="190" y="80" width="120" height="40" as="geometry" />
        </mxCell>
        <!-- Wave 1 Hardening (Existing) -->
        <mxCell id="wave1" value="SA4E-463&#10;Wave 1 Hardening (Existing)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#F3E5F5;strokeColor=#6A1B9A;fontSize=14;fontStyle=1;" vertex="1" parent="1">
          <mxGeometry x="350" y="50" width="250" height="200" as="geometry" />
        </mxCell>
        <mxCell id="h1" value="PiiDetector" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E1BEE7;strokeColor=#6A1B9A;fontSize=11;" vertex="1" parent="wave1">
          <mxGeometry x="360" y="80" width="110" height="40" as="geometry" />
        </mxCell>
        <mxCell id="h2" value="CredentialDetector" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E1BEE7;strokeColor=#6A1B9A;fontSize=11;" vertex="1" parent="wave1">
          <mxGeometry x="360" y="140" width="110" height="40" as="geometry" />
        </mxCell>
        <mxCell id="h3" value="QuarantineManager" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E1BEE7;strokeColor=#6A1B9A;fontSize=11;" vertex="1" parent="wave1">
          <mxGeometry x="360" y="200" width="110" height="40" as="geometry" />
        </mxCell>
        <mxCell id="h4" value="TrustTier: web" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E1BEE7;strokeColor=#6A1B9A;fontSize=11;" vertex="1" parent="wave1">
          <mxGeometry x="480" y="80" width="110" height="40" as="geometry" />
        </mxCell>
        <mxCell id="h5" value="AuditLogger" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E1BEE7;strokeColor=#6A1B9A;fontSize=11;" vertex="1" parent="wave1">
          <mxGeometry x="480" y="140" width="110" height="40" as="geometry" />
        </mxCell>
        <mxCell id="h6" value="IsolationLayer" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E1BEE7;strokeColor=#6A1B9A;fontSize=11;" vertex="1" parent="wave1">
          <mxGeometry x="480" y="200" width="110" height="40" as="geometry" />
        </mxCell>
        <!-- SA4E-460 Pipeline (Existing) -->
        <mxCell id="pipeline" value="SA4E-460&#10;Chunking + Embedding Pipeline" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#283593;fontSize=14;fontStyle=1;" vertex="1" parent="1">
          <mxGeometry x="650" y="50" width="250" height="150" as="geometry" />
        </mxCell>
        <mxCell id="p1" value="ChunkingService" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#C5CAE9;strokeColor=#283593;fontSize=11;" vertex="1" parent="pipeline">
          <mxGeometry x="660" y="80" width="110" height="40" as="geometry" />
        </mxCell>
        <mxCell id="p2" value="EmbeddingService&#10;(ONNX 384-dim)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#C5CAE9;strokeColor=#283593;fontSize=11;" vertex="1" parent="pipeline">
          <mxGeometry x="660" y="140" width="110" height="40" as="geometry" />
        </mxCell>
        <!-- SA4E-467 KB Store (Existing) -->
        <mxCell id="store" value="SA4E-467&#10;KB Store (pgvector/HNSW)" style="shape=cylinder3;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#283593;fontSize=14;fontStyle=1;" vertex="1" parent="1">
          <mxGeometry x="650" y="250" width="250" height="150" as="geometry" />
        </mxCell>
        <mxCell id="s1" value="kb_entries" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#C5CAE9;strokeColor=#283593;fontSize=11;" vertex="1" parent="store">
          <mxGeometry x="660" y="280" width="110" height="30" as="geometry" />
        </mxCell>
        <mxCell id="s2" value="kb_chunks" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#C5CAE9;strokeColor=#283593;fontSize=11;" vertex="1" parent="store">
          <mxGeometry x="660" y="320" width="110" height="30" as="geometry" />
        </mxCell>
        <mxCell id="s3" value="kb_provenance&#10;(extended)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#C5CAE9;strokeColor=#283593;fontSize=11;" vertex="1" parent="store">
          <mxGeometry x="660" y="360" width="110" height="30" as="geometry" />
        </mxCell>
        <!-- New Tables -->
        <mxCell id="newtables" value="SA4E-478&#10;New Tables" style="shape=cylinder3;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;fontSize=14;fontStyle=1;" vertex="1" parent="1">
          <mxGeometry x="50" y="300" width="250" height="150" as="geometry" />
        </mxCell>
        <mxCell id="nt1" value="web_ingest_allowlist" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF8E1;strokeColor=#F9A825;fontSize=11;" vertex="1" parent="newtables">
          <mxGeometry x="60" y="330" width="120" height="30" as="geometry" />
        </mxCell>
        <mxCell id="nt2" value="web_ingest_artefacts" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF8E1;strokeColor=#F9A825;fontSize=11;" vertex="1" parent="newtables">
          <mxGeometry x="60" y="370" width="120" height="30" as="geometry" />
        </mxCell>
        <!-- Audit Log (Existing) -->
        <mxCell id="audit" value="Audit Log&#10;(B-22, Wave 1)" style="shape=cylinder3;whiteSpace=wrap;html=1;fillColor=#ECEFF1;strokeColor=#37474F;fontSize=14;fontStyle=1;" vertex="1" parent="1">
          <mxGeometry x="350" y="300" width="250" height="100" as="geometry" />
        </mxCell>
        <mxCell id="a1" value="audit_log" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#CFD8DC;strokeColor=#37474F;fontSize=11;" vertex="1" parent="audit">
          <mxGeometry x="360" y="330" width="110" height="30" as="geometry" />
        </mxCell>
        <!-- External: Web Sources -->
        <mxCell id="extweb" value="Allowlisted&#10;Web Sources" style="shape=cylinder3;whiteSpace=wrap;html=1;fillColor=#FCE4EC;strokeColor=#C2185B;fontSize=14;fontStyle=1;" vertex="1" parent="1">
          <mxGeometry x="950" y="50" width="200" height="150" as="geometry" />
        </mxCell>
        <!-- Edges -->
        <mxCell id="e1" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#E65100;strokeWidth=2;" edge="1" parent="1" source="comp2" target="extweb">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e2" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#6A1B9A;strokeWidth=2;" edge="1" parent="1" source="comp3" target="h1">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e3" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#6A1B9A;strokeWidth=2;" edge="1" parent="1" source="comp3" target="h2">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e4" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#6A1B9A;strokeWidth=2;" edge="1" parent="1" source="h1" target="h3">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e5" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#6A1B9A;strokeWidth=2;" edge="1" parent="1" source="h2" target="h4">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e6" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#6A1B9A;strokeWidth=2;" edge="1" parent="1" source="h3" target="h5">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e7" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#6A1B9A;strokeWidth=2;" edge="1" parent="1" source="h4" target="h6">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e8" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#283593;strokeWidth=2;" edge="1" parent="1" source="h6" target="p1">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e9" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#283593;strokeWidth=2;" edge="1" parent="1" source="p1" target="p2">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e10" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#283593;strokeWidth=2;" edge="1" parent="1" source="p2" target="s2">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e11" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#2E7D32;strokeWidth=2;" edge="1" parent="1" source="comp4" target="s1">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e12" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#2E7D32;strokeWidth=2;" edge="1" parent="1" source="comp4" target="s3">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e13" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#37474F;strokeWidth=1;dashed=1;" edge="1" parent="1" source="comp1" target="audit">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e14" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#37474F;strokeWidth=1;dashed=1;" edge="1" parent="1" source="comp2" target="audit">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e15" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#37474F;strokeWidth=1;dashed=1;" edge="1" parent="1" source="comp4" target="audit">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e16" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#37474F;strokeWidth=1;dashed=1;" edge="1" parent="1" source="h5" target="audit">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e17" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#37474F;strokeWidth=1;dashed=1;" edge="1" parent="1" source="h6" target="audit">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
```

---

## Appendix B — Error Code Registry

| Code | HTTP | Message | FR | Retryable |
|------|------|---------|-----|-----------|
| `WEB_INGEST_DOMAIN_NOT_ALLOWED` | 403 | Domain not in approved allowlist | FR-01 | No |
| `WEB_INGEST_SSRF_BLOCKED` | 403 | Request blocked by SSRF protection (private IP) | FR-04 | No |
| `WEB_INGEST_DNS_REBINDING` | 403 | DNS rebinding detected | FR-04 | No |
| `WEB_INGEST_REDIRECT_CHAIN_EXCEEDED` | 400 | Redirect chain exceeds maximum (5) | FR-04 | No |
| `WEB_INGEST_REDIRECT_DOMAIN_BLOCKED` | 403 | Redirect target domain not allowlisted | FR-04 | No |
| `WEB_INGEST_TIMEOUT` | 408 | Fetch timeout (connect/read) | FR-05 | Yes (per retry policy) |
| `WEB_INGEST_RESPONSE_TOO_LARGE` | 413 | Response exceeds max size (10 MB) | FR-05 | No |
| `WEB_INGEST_UNSUPPORTED_CONTENT_TYPE` | 415 | Content-Type not in allowlist | FR-05 | No |
| `WEB_INGEST_ENCODING_ERROR` | 400 | Character encoding detection failed | FR-05 | No |
| `WEB_INGEST_FETCH_FAILED` | 502 | Upstream fetch failed after retries | FR-05 | Yes (per retry policy) |
| `WEB_INGEST_JS_REQUIRED` | 422 | Page requires JavaScript rendering (out of scope) | FR-02 | No |
| `WEB_INGEST_CONVERSION_FAILED` | 500 | HTML to markdown conversion failed | FR-02 | No |
| `WEB_INGEST_HARDENING_FAILED` | 500 | Wave 1 hardening pipeline failed | FR-06 | No |
| `WEB_INGEST_PROVENANCE_CONFLICT` | 409 | Concurrent ingest race (unique constraint) | FR-08 | Yes (idempotent) |
| `WEB_INGEST_MASS_INSERT_DETECTED` | 200 | Mass-insert threshold exceeded (audit only) | FR-07 | N/A |

---

## Appendix C — Configuration Reference

```yaml
# backend/config/web-ingest.yaml (example)
web_ingest:
  # Allowlist
  allowlist:
    cache_ttl_seconds: 300
  
  # Fetch limits
  fetch:
    timeout_connect_ms: 5000
    timeout_read_ms: 30000
    max_response_bytes: 10485760        # 10 MB
    allowed_content_types:
      - "text/html"
      - "application/xhtml+xml"
      - "text/plain"
    max_redirects: 5
    blocked_cidrs:
      - "10.0.0.0/8"
      - "172.16.0.0/12"
      - "192.168.0.0/16"
      - "127.0.0.0/8"
      - "169.254.0.0/16"
      - "169.254.169.254/32"   # AWS/GCP/Azure metadata
      - "224.0.0.0/4"          # Multicast
      - "240.0.0.0/4"          # Reserved
    retry:
      max_retries: 2
      backoff_ms: [1000, 2000]
      retryable_statuses: [500, 502, 503, 504]
  
  # Retention
  retention:
    artefacts_days: 30              # BRD Q3: SM decides
    provenance_years: 7
  
  # Mass-insert detection
  mass_insert:
    threshold: 50
    window_ms: 300000               # 5 minutes
  
  # Conversion
  conversion:
    strip_selectors:
      - "script"
      - "style"
      - "iframe"
      - "form"
      - "input"
      - "button"
      - "nav"
      - "header"
      - "footer"
      - "[role='navigation']"
      - "[role='banner']"
      - "[role='contentinfo']"
```

---

## Appendix D — Open Issues

| ID | Issue | Owner | Target Date | Status |
|----|-------|-------|-------------|--------|
| OI-01 | SM approval for allowlist catalogue (E1) | SM | Before implementation | OPEN |
| OI-02 | SSRF/redirect policy finalization (E2) | Security + SA | Before implementation | OPEN |
| OI-03 | Fetch lifecycle limits sign-off (E3) | SA + SM | Before implementation | OPEN |
| OI-04 | Provenance schema review (E4) | SA | Before TDD | OPEN |
| OI-05 | Wave 1 hardening regression test plan (E5) | Security + QA | Before implementation | OPEN |
| OI-06 | Mass-insert detection threshold tuning (E6) | DEV + QA | During implementation | OPEN |
| OI-07 | Real evidence collection process (E7) | QA + BA | Before test execution | OPEN |
| OI-08 | Wave placement decision (BRD Q5) | SM | Before implementation | OPEN |
| OI-09 | robots.txt/ToS compliance for allowlisted sources (BRD Q6) | SM/PO | With E1 | OPEN |

---

## Document Control

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | BA Agent (draft) → TA Agent (enrichment) | Initial FSD creation from BRD SA4E-478 v1.0 |

---

**End of FSD**

## Addendum 2026-12-24 — hành vi chức năng as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Cấu hình người dùng thấy: kbRag.webIngestEnabled (mặc định TẮT), webIngestAllowlist (rỗng = từ chối hết), webIngestMaxBytes 2000000, webIngestTimeoutMs 10000, webIngestMaxRedirects 3, webIngestRetries 2, webIngestMassInsertMax 20.
- Màn hình: trang admin backend → Configuration → nút **kbRag** / **kbRagStatus** (chỉ với các ticket có khóa kbRag).
- Hướng dẫn người dùng (ảnh thật từ bản build): `UG.md`.

![screenshot-config-kbrag-webingest.png](diagrams/screenshot-config-kbrag-webingest.png)

