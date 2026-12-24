# Technical Design Document (TDD)
## SDLC-Agents-4-Enterprise — SA4E-478: KB Web Ingest (AC1.8) — Allowlist Domain Crawl → Markdown + Provenance

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-478 (Story, id 14366) |
| Title | [P2] KB Web Ingest (AC1.8): allowlist domain crawl → markdown + provenance URL/fetched_at/content_hash |
| Parent Epic | SA4E-459 — KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening |
| Priority / Status | Medium / Draft |
| Labels | `ac1.8`, `deferred`, `kb`, `rag`, `web-ingest` |
| Author | SA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft — awaiting SM review and scope approval |
| BRD Reference | `documents/SA4E-478/BRD.md` v1.0 |
| FSD Reference | `documents/SA4E-478/FSD.md` v1.0 |

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [System Architecture](#2-system-architecture)
3. [Detailed Design](#3-detailed-design)
4. [Data Design](#4-data-design)
5. [Interface Design](#5-interface-design)
6. [Security Design](#6-security-design)
7. [Deployment Design](#7-deployment-design)
8. [Operational Design](#8-operational-design)
9. [Testing Strategy](#9-testing-strategy)
10. [Migration & Rollback](#10-migration--rollback)
11. [Traceability Matrix](#11-traceability-matrix-fsd-fr--tdd-components)
12. [E2E Test Architecture](#12-e2e-test-architecture)

---

## 1 Introduction

### 1.1 Purpose

This Technical Design Document (TDD) defines the complete technical implementation for **SA4E-478: KB Web Ingest**, the dedicated story that delivers controlled web page ingestion into the Knowledge Base. The feature fetches web pages from an **SM-approved domain allowlist**, converts them to **markdown**, and ingests them as governed KB entries carrying full **provenance** (`URL`, `fetched_at`, `content_hash`, `source`, trust tier `web`, `actor`).

### 1.2 Scope

**In Scope (per BRD §3.1 / FSD §1.2):**
- Web ingest path: URL input → allowlist gate → safe fetch → HTML → markdown conversion → KB entry via SA4E-460 chunking + per-chunk embedding pipeline
- Domain allowlist mechanism with SM-approved web-source catalogue
- Redirect + SSRF policy: scheme allowlist (http/https), block private/link-local/metadata/reserved IPs, bounded redirect chain with per-hop re-validation
- Fetch lifecycle: timeout, max size, content-type allowlist, encoding, retry/backoff, retention
- Provenance contract: `URL`, `fetched_at`, `content_hash`, `source`, trust tier (`web`), `actor`
- Reuse of Wave 1 hardening: B-19 pre-embed masking, AC4.4 quarantine + trust tier, B-22 actor audit, AC4.6 fail-closed isolation, AC4.2 mass-insert detection
- Idempotent re-fetch / re-ingest with content-hash change detection
- Tests + real evidence for every AC (reserved ID `T-AC1.8-DEDICATED`)

**Out of Scope (per BRD §3.2 / FSD §1.2):**
- Adding web ingest to Wave 1 (`SA4E-460`/`SA4E-463`) — requires SM scope amendment
- General-purpose open-web crawling
- Jira/Confluence attachment expansion
- Multimodal/image ingest and OCR (`SA4E-473`), generation/citations (`SA4E-462`), reranking/CRAG/doc-graph
- New vector stores, embedding models, or rewriting Wave 0'/Wave 1 primitives
- Write to production `sa4e_db`; version bump/tag/merge/push/VSIX publish (release remains `1.56.0`)
- New user-facing UI (CLI/API driven)

### 1.3 Technology Stack

| Layer | Technology | Version | Source |
|-------|------------|---------|--------|
| Runtime | Node.js | 20+ LTS | `package.json` |
| HTTP Framework | Hono | 4.x | `backend/src/server/HttpServer.ts` |
| Database (UAT) | PostgreSQL | 16.13 + pgvector 0.8.2 | FSD §6.1 C8 |
| Database (Test) | SQLite | 3.x (better-sqlite3) | Dual-engine parity |
| Embedding | ONNX Runtime + transformers.js | Xenova/paraphrase-multilingual-MiniLM-L12-v2 (384-dim) | `EmbeddingService.ts` |
| Logging | pino | 9.x | Codebase standard |
| Configuration | YAML + TypeScript | `backend/config/` | `loadConfig()` |
| Testing | vitest | 2.x | `backend/tests/` |
| Diagram | draw.io | XML + PNG export | AGENTS.md / drawio-diagrams skill |

### 1.4 Design Principles & Constraints

| ID | Principle | Source |
|----|-----------|--------|
| D1 | **Reuse over rebuild** — No new primitives; exclusively reuse Wave 1: `PiiDetector`, `CredentialDetector`, `QuarantineService`, `TrustTierClassifier`, `AuditLogger`, `IsolationLayer`, `KbChunkingService`, `EmbeddingService`, `PgVectorStore` | BRD K2, FSD C3 |
| D2 | **Fail-closed security** — SSRF/redirect guards, IP blocking, DNS rebinding protection, scheme allowlist enforced BEFORE any network I/O | FSD FR-04, BRD RR-1 |
| D3 | **Transactional integrity** — No partial/silent ingest; any failure after fetch = no KB entry, chunks, or vectors created (BR-07) | FSD BR-07 |
| D4 | **Provenance first-class** — `url`, `fetched_at`, `content_hash`, `source`, `trust_tier`, `actor` all non-null, queryable, citable | FSD FR-03, BR-08 |
| D5 | **Size gates** — `backend/src` files ≤ 200 lines, functions ≤ 20 SLOC (enforced by `npm run lint:lines`) | FSD C2 |
| D6 | **Draw.io only** — All diagrams in draw.io XML format, no Mermaid | AGENTS.md, FSD C4 |
| D7 | **UAT-only execution** — `sa4e_db_uat` only; prod `sa4e_db` zero-write until User approval | FSD C1 |
| D8 | **Migration ledger** — Schema changes via controlled deploy gate with migration ledger (C2 lesson); no boot-path schema application | FSD C6 |
| D9 | **Dual-engine parity** — PostgreSQL 16.13 + pgvector 0.8.2 (UAT) ≡ SQLite (test); tests must pass on both | FSD C8 |
| D10 | **Version freeze** — Release remains `1.56.0`; no version bump, tag, merge, push, VSIX publish | FSD C5 |

---

## 2 System Architecture

### 2.1 High-Level Architecture

![Web Ingest Architecture](diagrams/architecture.png)
*[Edit in draw.io](diagrams/architecture.drawio)*

```mermaid
graph TB
    subgraph "External Actors"
        SM[SM / Admin<br/>Allowlist Management]
        User[User / Agent<br/>Web Ingest Request]
    end

    subgraph "SA4E-478 Web Ingest Service (New)"
        API[POST /api/v1/projects/:id/web-ingest]
        Orch[WebIngestService<br/>Core Orchestrator]
        Gate[AllowlistGate<br/>FR-01, FR-09]
        Fetcher[SafeFetcher<br/>FR-04, FR-05]
        Converter[HtmlToMarkdownConverter<br/>FR-02]
        Prov[ProvenanceManager<br/>FR-03, FR-08]
    end

    subgraph "Wave 1 Hardening (Existing SA4E-463)"
        Pii[PiiDetector<br/>B-19]
        Cred[CredentialDetector<br/>B-19]
        Quarantine[QuarantineService<br/>AC4.4]
        TrustTier[TrustTierClassifier<br/>web = suspicious]
        Audit[AuditLogger<br/>B-22]
        Isolation[IsolationLayer<br/>AC4.6]
    end

    subgraph "SA4E-460 Pipeline (Existing)"
        Chunk[KbChunkingService]
        Embed[EmbeddingService<br/>ONNX 384-dim]
    end

    subgraph "SA4E-467 KB Store (Existing)"
        KBEntries[kb_entries]
        KBChunks[kb_chunks<br/>embedding vector(384)]
        KBProv[kb_provenance<br/>extended]
    end

    subgraph "New Tables (SA4E-478)"
        Allowlist[web_ingest_allowlist]
        Artefacts[web_ingest_artefacts]
    end

    Web[Allowlisted Web Sources] --> Fetcher
    User --> API
    SM --> Gate
    API --> Orch
    Orch --> Gate
    Gate -.->|reject| Audit
    Orch --> Fetcher
    Fetcher -.->|SSRF/redirect error| Audit
    Orch --> Converter
    Converter --> Pii
    Converter --> Cred
    Pii --> Quarantine
    Cred --> Quarantine
    Quarantine --> TrustTier
    TrustTier --> Audit
    TrustTier --> Isolation
    Isolation --> Chunk
    Chunk --> Embed
    Embed --> KBChunks
    Orch --> Prov
    Prov --> KBProv
    Prov --> KBEntries
    Orch --> Audit
    KBEntries -.-> Artefacts
```

### 2.2 Component Diagram

![Component Diagram](diagrams/component.png)
*[Edit in draw.io](diagrams/component.drawio)*

```mermaid
graph TB
    subgraph "API Layer"
        WebIngestRoute["POST /api/v1/projects/:projectId/web-ingest<br/>GET /api/v1/projects/:projectId/web-ingest/history<br/>GET/POST/PATCH/DELETE /api/v1/admin/web-ingest/allowlist"]
    end

    subgraph "Service Layer (SA4E-478)"
        WebIngestService[WebIngestService<br/>orchestrates full pipeline]
        AllowlistGate[AllowlistGate<br/>domain validation + CRUD]
        SafeFetcher[SafeFetcher<br/>SSRF/redirect hardened fetch]
        HtmlToMarkdown[HtmlToMarkdownConverter<br/>HTML → markdown]
        ProvenanceManager[ProvenanceManager<br/>idempotent upsert + content_hash]
    end

    subgraph "Wave 1 Hardening (Reused)"
        PiiDetector[PiiDetector<br/>B-19 masking]
        CredentialDetector[CredentialDetector<br/>B-19 masking]
        QuarantineService[QuarantineService<br/>AC4.4 quarantine + trust_tier=web]
        TrustTierClassifier[TrustTierClassifier<br/>web = suspicious]
        GovernedAuditWriter[GovernedAuditWriter<br/>B-22 actor audit]
        IsolationLayer[IsolationLayer<br/>AC4.6 project isolation]
    end

    subgraph "SA4E-460 Pipeline (Reused)"
        KbChunkingService[KbChunkingService<br/>split-only, 512 tokens max]
        EmbeddingService[EmbeddingService<br/>ONNX 384-dim]
    end

    subgraph "Storage Layer"
        DB[(PostgreSQL 16.13 + pgvector / SQLite)]
        AllowlistTable[(web_ingest_allowlist)]
        ProvenanceTable[(kb_provenance<br/>extended)]
        EntriesTable[(kb_entries<br/>status: superseded)]
        ChunksTable[(kb_chunks<br/>embedding vector(384))]
        ArtefactsTable[(web_ingest_artefacts)]
        AuditTable[(audit_log / memory_audit)]
    end

    WebIngestRoute --> WebIngestService
    WebIngestService --> AllowlistGate
    WebIngestService --> SafeFetcher
    WebIngestService --> HtmlToMarkdown
    WebIngestService --> ProvenanceManager
    WebIngestService --> GovernedAuditWriter
    WebIngestService --> IsolationLayer

    HtmlToMarkdown --> PiiDetector
    HtmlToMarkdown --> CredentialDetector
    PiiDetector --> QuarantineService
    CredentialDetector --> QuarantineService
    QuarantineService --> TrustTierClassifier
    TrustTierClassifier --> KbChunkingService
    KbChunkingService --> EmbeddingService
    EmbeddingService --> ChunksTable
    ProvenanceManager --> ProvenanceTable
    ProvenanceManager --> EntriesTable
    AllowlistGate --> AllowlistTable
    SafeFetcher --> ArtefactsTable
    WebIngestService -.-> ArtefactsTable
```

### 2.3 Deployment Architecture

![Deployment Diagram](diagrams/deployment.png)
*[Edit in draw.io](diagrams/deployment.drawio)*

```mermaid
graph TB
    subgraph "Client"
        CLI[CLI / Extension<br/>HTTPS]
    end

    subgraph "Backend (Hono on Node.js 20+)"
        API[API Gateway<br/>/api/v1/*]
        Auth[jwtAuth Middleware<br/>JWT wid → projectId]
        RateLimit[rateLimiter Middleware]
    end

    subgraph "Module Registry"
        MemModule[MemoryModule<br/>KB RAG Pipeline]
        WebIngestModule[WebIngestModule<br/>SA4E-478 (New)]
    end

    subgraph "Database Layer"
        PG[(PostgreSQL 16.13<br/>+ pgvector 0.8.2<br/>sa4e_db_uat)]
        SQLite[(SQLite<br/>Test parity)]
    end

    subgraph "External"
        WebSources[Allowlisted Web Sources<br/>HTTP/HTTPS]
    end

    CLI --> API
    API --> Auth
    Auth --> RateLimit
    RateLimit --> MemModule
    RateLimit --> WebIngestModule
    MemModule --> PG
    WebIngestModule --> PG
    MemModule --> SQLite
    WebIngestModule --> SQLite
    WebIngestModule --> WebSources
```

### 2.4 Communication Patterns

| Pattern | Usage | Implementation |
|---------|-------|----------------|
| **Synchronous REST** | Primary API: web ingest request/response, allowlist CRUD, history query | Hono routes + `jwtAuth` middleware |
| **Async background** | Mass-insert detection (FR-07) — non-blocking audit alert | Scheduled job / trigger on `kb_provenance` insert |
| **Internal service calls** | Orchestration between `WebIngestService`, `AllowlistGate`, `SafeFetcher`, `HtmlToMarkdownConverter`, `ProvenanceManager` | TypeScript interfaces, DI via constructor |
| **Database transactions** | Quarantine hold + audit (B-22), provenance upsert + entry/chunk writes | `DatabaseAdapter.transactionAsync()` |

---

## 3 Detailed Design

### 3.1 Package Structure

```
backend/src/
├── modules/
│   └── web-ingest/                    # NEW: SA4E-478 module
│       ├── WebIngestModule.ts         # IModule implementation
│       ├── WebIngestModuleBuilder.ts  # Builder pattern (DIP)
│       ├── services/
│       │   ├── WebIngestService.ts           # Core orchestrator (FR-02)
│       │   ├── AllowlistGate.ts              # Domain allowlist gate + CRUD (FR-01, FR-09)
│       │   ├── SafeFetcher.ts                # SSRF/redirect hardened fetch (FR-04, FR-05)
│       │   ├── HtmlToMarkdownConverter.ts    # HTML → markdown conversion (FR-02)
│       │   ├── ProvenanceManager.ts          # Idempotent upsert + content_hash (FR-03, FR-08)
│       │   └── MassInsertDetector.ts         # Async detection (FR-07)
│       ├── routes/
│       │   ├── web-ingest-routes.ts          # POST /web-ingest, GET /history
│       │   └── web-ingest-admin-routes.ts    # Allowlist CRUD (SM/Admin only)
│       ├── models/
│       │   ├── types.ts                       # Request/Response/Error types
│       │   └── errors.ts                      # WebIngestError with codes
│       ├── config/
│       │   └── web-ingest-config.ts          # Configuration loader (YAML)
│       └── __tests__/
│           ├── WebIngestService.test.ts
│           ├── AllowlistGate.test.ts
│           ├── SafeFetcher.test.ts
│           ├── HtmlToMarkdownConverter.test.ts
│           ├── ProvenanceManager.test.ts
│           ├── MassInsertDetector.test.ts
│           └── web-ingest.e2e.test.ts
├── config/
│   └── web-ingest.yaml                  # NEW: Configuration file
└── engine/parsers/embedding/            # Existing (reused)
    ├── EmbeddingService.ts
    ├── OnnxEmbeddingBackend.ts
    └── HashEmbeddingBackend.ts
```

### 3.2 Core Service Interfaces

#### 3.2.1 WebIngestService (Core Orchestrator)

```typescript
// backend/src/modules/web-ingest/services/WebIngestService.ts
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

**Implementation Notes:**
- File: `backend/src/modules/web-ingest/services/WebIngestService.ts` (≤ 200 lines)
- Uses constructor injection for all dependencies (DIP)
- Orchestrates the full pipeline in a single async flow with explicit error handling
- Each pipeline stage is a separate private method for testability
- Transaction boundary: provenance upsert + entry/chunk writes are atomic via `DatabaseAdapter.transactionAsync()`
- Audit logging at each stage via injected `GovernedAuditWriter`

#### 3.2.2 AllowlistGate (Domain Validation)

```typescript
// backend/src/modules/web-ingest/services/AllowlistGate.ts
interface AllowlistGate {
  /**
   * Check if a URL's domain is allowlisted.
   * Returns the matching allowlist entry or throws WebIngestError(WEB_INGEST_DOMAIN_NOT_ALLOWED).
   */
  check(url: URL): Promise<AllowlistEntry>;

  /** Get all allowlist entries (admin). */
  list(): Promise<AllowlistEntry[]>;

  /** Admin CRUD — all mutations audited with actor. */
  create(entry: AllowlistCreateRequest, actor: string): Promise<AllowlistEntry>;
  update(id: string, patch: Partial<AllowlistCreateRequest>, actor: string): Promise<AllowlistEntry>;
  delete(id: string, actor: string): Promise<void>;
}

interface AllowlistEntry {
  id: string;                    // UUID
  domain: string;                // e.g., "example.com" (no scheme, no path)
  source_id: string;             // Catalogue identifier
  priority: number;              // Lower = higher priority
  enabled: boolean;
  notes?: string;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
}
```

**Implementation Notes:**
- File: `backend/src/modules/web-ingest/services/AllowlistGate.ts` (≤ 200 lines)
- In-memory cache with TTL (300s default, configurable) for allowlist lookups
- Cache invalidated on CRUD mutations
- Domain matching: exact match on hostname (punycode normalized)
- Admin endpoints protected by role check (`sm` or `admin`)

#### 3.2.3 SafeFetcher (SSRF/Redirect Hardened)

```typescript
// backend/src/modules/web-ingest/services/SafeFetcher.ts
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

**SSRF/Redirect Protection Implementation (FR-04):**

| Protection | Implementation |
|------------|----------------|
| **Scheme allowlist** | Validate `url.protocol` is `http:` or `https:` BEFORE DNS resolution |
| **IP blocking (pre-DNS)** | Parse hostname; if IP literal, validate against blocked CIDRs before connect |
| **IP blocking (post-DNS)** | Resolve hostname via `dns.resolve4()` + `dns.resolve6()`; validate ALL resolved IPs against blocked CIDRs |
| **Blocked CIDRs** | `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `127.0.0.0/8`, `169.254.0.0/16`, `169.254.169.254/32`, `224.0.0.0/4`, `240.0.0.0/4` |
| **Redirect chain bound** | Custom redirect handler (not `fetch` auto-redirect); track chain, max 5 hops |
| **Per-hop re-validation** | Each redirect target: validate scheme + domain against allowlist + resolved IP against blocked CIDRs |
| **DNS rebinding protection** | Resolve once → validate IP → connect to validated IP with `Host` header set to original hostname |

**Implementation Notes:**
- File: `backend/src/modules/web-ingest/services/SafeFetcher.ts` (≤ 200 lines)
- Uses `undici` or native `fetch` with custom `dispatcher` for redirect control
- Streaming response with size limit enforcement (abort if > maxSizeBytes)
- Charset detection via `content-type` header `charset` param + BOM sniffing; fallback UTF-8
- Retry loop with exponential backoff on 5xx/timeout (configurable)
- Stores raw HTML + metadata to `web_ingest_artefacts` table for retention (FR-05.7)

#### 3.2.4 HtmlToMarkdownConverter

```typescript
// backend/src/modules/web-ingest/services/HtmlToMarkdownConverter.ts
interface HtmlToMarkdownConverter {
  /**
   * Convert HTML to markdown.
   * Strips scripts, styles, iframes, forms, and other non-content elements.
   * @throws {ConversionError} if HTML is malformed or empty after strip
   */
  convert(html: string, baseUrl: URL): Promise<string>;
}
```

**Implementation Notes:**
- File: `backend/src/modules/web-ingest/services/HtmlToMarkdownConverter.ts` (≤ 200 lines)
- Uses `turndown` or similar library for HTML → markdown conversion
- Strips configured selectors (scripts, styles, iframes, forms, nav, header, footer, etc.)
- Resolves relative URLs in links/images to absolute using `baseUrl`
- Empty output after stripping → `WEB_INGEST_CONVERSION_FAILED`

#### 3.2.5 ProvenanceManager (Idempotent Upsert)

```typescript
// backend/src/modules/web-ingest/services/ProvenanceManager.ts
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

**Idempotent Re-Fetch Logic (FR-08):**

```mermaid
sequenceDiagram
    participant S as ProvenanceManager.upsert()
    participant DB as kb_provenance
    participant E as kb_entries
    participant C as kb_chunks
    participant V as kb_chunks.embedding

    S->>DB: SELECT * FROM kb_provenance WHERE url=? AND project_id=? AND source_type='web'
    alt content_hash MATCHES existing
        DB-->>S: existing row
        S->>S: return { action: 'unchanged', entryId: existing }
    else content_hash DIFFERS
        DB-->>S: existing row
        S->>E: UPDATE kb_entries SET status='superseded' WHERE id=?
        S->>C: DELETE FROM kb_chunks WHERE entry_id=?
        S->>V: DELETE vectors (cascades via FK)
        S->>DB: INSERT new provenance row (new content_hash, new fetched_at)
        S->>E: INSERT new kb_entries row (status='active')
        S->>S: return { action: 'superseded', entryId: new }
    else NO existing row
        DB-->>S: null
        S->>DB: INSERT new provenance row
        S->>E: INSERT new kb_entries row (status='active')
        S->>S: return { action: 'created', entryId: new }
    end
```

**Implementation Notes:**
- File: `backend/src/modules/web-ingest/services/ProvenanceManager.ts` (≤ 200 lines)
- Uses `DatabaseAdapter.transactionAsync()` for atomic FK cleanup + new entry creation
- Unique index `uq_kb_provenance_web_url_project` on `(url, project_id) WHERE source_type='web'` handles concurrent race (returns `WEB_INGEST_PROVENANCE_CONFLICT` 409)
- `content_hash` = SHA-256 hex of raw fetched bytes (`FetchResult.body`)

#### 3.2.6 MassInsertDetector (Async)

```typescript
// backend/src/modules/web-ingest/services/MassInsertDetector.ts
interface MassInsertDetector {
  /**
   * Check and record mass-insert detection for a source.
   * Non-blocking — called after successful ingest.
   */
  checkAndRecord(sourceId: string, projectId: string, actor: string): Promise<void>;
}
```

**Implementation Notes:**
- File: `backend/src/modules/web-ingest/services/MassInsertDetector.ts` (≤ 200 lines)
- Queries `kb_provenance` for count of entries with same `source_id` in last 5 minutes (configurable)
- Threshold: > 50 entries (configurable)
- On detection: writes `audit_log` with `action=mass_insert_detected`, `source_id`, `count`, `window_ms`, `actor`
- Alert via existing notification channel (EventBus)
- Non-blocking — does not prevent ingest

### 3.3 Integration with Wave 1 Hardening (Reused Primitives)

| Primitive | Interface | Usage in Web Ingest | File |
|-----------|-----------|---------------------|------|
| `KbChunkingService` | `split(input: KbChunkingInput): Promise<ChunkSet>` | Chunk markdown before embedding | `backend/src/modules/memory/chunking/KbChunkingService.ts` |
| `EmbeddingService` | `generateEmbeddingDetailed(text): Promise<{vector, modelId}>` | Generate 384-dim ONNX embeddings | `backend/src/engine/parsers/embedding/EmbeddingService.ts` |
| `PiiDetector` | `detect(content: string): DetectionResult[]` | B-19 pre-embed masking | `backend/src/modules/memory/masking/detectors/PiiDetector.ts` |
| `CredentialDetector` | `detect(content: string): DetectionResult[]` | B-19 pre-embed masking | `backend/src/modules/memory/masking/detectors/CredentialDetector.ts` |
| `QuarantineService` | `hold(input: QuarantineHoldInput): Promise<QuarantineHoldResult>` | AC4.4 quarantine + trust_tier='web' | `backend/src/modules/memory/security/QuarantineService.ts` |
| `TrustTierClassifier` | `classify(input: TrustInput): TrustDecision` | `web` source → `suspicious` tier, `hold` action | `backend/src/modules/memory/security/TrustTierClassifier.ts` |
| `GovernedAuditWriter` | `writeInTransaction(op, ctx, fn): Promise<number>` | B-22 actor audit at each stage | `backend/src/modules/memory/security/GovernedAuditWriter.ts` |
| `IsolationLayer` | `buildWriteDecorator(ctx, scope): WriteDecorator` | AC4.6 project isolation on writes | `backend/src/modules/memory/IsolationLayer.ts` |
| `PgVectorStore` | `upsert(vectors)` | Vector persistence | `backend/src/modules/memory/vector/PgVectorStore.ts` |

**Integration Flow:**
```mermaid
sequenceDiagram
    participant WIS as WebIngestService
    participant HTM as HtmlToMarkdown
    participant PD as PiiDetector
    participant CD as CredentialDetector
    participant QS as QuarantineService
    participant TTC as TrustTierClassifier
    participant GAW as GovernedAuditWriter
    participant IL as IsolationLayer
    participant KCS as KbChunkingService
    participant ES as EmbeddingService
    participant PVS as PgVectorStore
    participant PM as ProvenanceManager

    WIS->>HTM: convert(html, baseUrl)
    HTM-->>WIS: markdown
    WIS->>PD: detect(markdown)
    PD-->>WIS: piiFindings
    WIS->>CD: detect(markdown)
    CD-->>WIS: credFindings
    WIS->>QS: hold(entryId, null, projectId, 'quarantined', 'TRUST_TIER_WEB', 'web source', trustTier='suspicious', actor)
    QS->>GAW: writeInTransaction(QUARANTINE, ..., insertHoldRow)
    WIS->>TTC: classify({sourceKind: 'web'})
    TTC-->>WIS: {tier: 'suspicious', action: 'hold', searchable: false}
    WIS->>GAW: log(web_ingest_quarantine, ...)
    WIS->>IL: buildWriteDecorator(projectContext, 'PROJECT')
    WIS->>KCS: split({text: markdown, projectId, actor, trustTier: 'suspicious', ...})
    KCS-->>WIS: chunks[]
    WIS->>ES: generateEmbeddingDetailed(chunk.text)
    ES-->>WIS: {vector, modelId}
    WIS->>PVS: upsert(vectors)
    WIS->>PM: upsert({projectId, url, contentHash, sourceId, actor})
    PM-->>WIS: {entryId, provenance, action}
    WIS->>GAW: log(web_ingest_completed, ...)
```

### 3.4 Error Handling Strategy

**Exception Hierarchy:**

```
WebIngestError (base)
├── AllowlistError (WEB_INGEST_DOMAIN_NOT_ALLOWED)
├── FetchError
│   ├── SSRFBlockedError (WEB_INGEST_SSRF_BLOCKED)
│   ├── DNSRebindingError (WEB_INGEST_DNS_REBINDING)
│   ├── RedirectChainExceededError (WEB_INGEST_REDIRECT_CHAIN_EXCEEDED)
│   ├── RedirectDomainBlockedError (WEB_INGEST_REDIRECT_DOMAIN_BLOCKED)
│   ├── TimeoutError (WEB_INGEST_TIMEOUT)
│   ├── ResponseTooLargeError (WEB_INGEST_RESPONSE_TOO_LARGE)
│   ├── UnsupportedContentTypeError (WEB_INGEST_UNSUPPORTED_CONTENT_TYPE)
│   ├── EncodingError (WEB_INGEST_ENCODING_ERROR)
│   ├── FetchFailedError (WEB_INGEST_FETCH_FAILED)
│   └── JSRequiredError (WEB_INGEST_JS_REQUIRED)
├── ConversionError (WEB_INGEST_CONVERSION_FAILED)
├── HardeningError (WEB_INGEST_HARDENING_FAILED)
├── ProvenanceConflictError (WEB_INGEST_PROVENANCE_CONFLICT)
└── MassInsertDetectedError (WEB_INGEST_MASS_INSERT_DETECTED) — audit only, non-blocking
```

**Error Response Format (consistent with existing API):**
```typescript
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
```

---

## 4 Data Design

### 4.1 New Tables (PostgreSQL + pgvector)

#### 4.1.1 `web_ingest_allowlist` — Domain Allowlist Catalogue

```sql
-- PostgreSQL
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

```sql
-- SQLite (logical parity)
CREATE TABLE web_ingest_allowlist (
  id              TEXT PRIMARY KEY,                 -- UUID
  domain          TEXT NOT NULL,
  source_id       TEXT NOT NULL,
  priority        INTEGER NOT NULL DEFAULT 100,
  enabled         INTEGER NOT NULL DEFAULT 1,
  notes           TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  created_by      TEXT NOT NULL,
  updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by      TEXT NOT NULL,
  UNIQUE(domain)
);

CREATE INDEX idx_web_ingest_allowlist_enabled ON web_ingest_allowlist (enabled) WHERE enabled = 1;
CREATE INDEX idx_web_ingest_allowlist_source ON web_ingest_allowlist (source_id);
```

#### 4.1.2 `web_ingest_artefacts` — Fetched Raw HTML + Metadata (Retention)

```sql
-- PostgreSQL
CREATE TABLE web_ingest_artefacts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provenance_id   UUID NOT NULL,                    -- FK to kb_provenance.id
  url             TEXT NOT NULL,
  raw_html        BYTEA NOT NULL,                   -- Raw fetched bytes
  headers         JSONB NOT NULL,                   -- Response headers
  redirect_chain  JSONB NOT NULL,                   -- Array of URLs
  status_code     INTEGER NOT NULL,
  content_type    TEXT NOT NULL,
  charset         TEXT NOT NULL,
  size_bytes      BIGINT NOT NULL,
  fetched_at      TIMESTAMPTZ NOT NULL,
  retained_until  TIMESTAMPTZ NOT NULL,             -- Per retention policy (BRD Q3)
  CONSTRAINT fk_web_ingest_artefacts_provenance
    FOREIGN KEY (provenance_id) REFERENCES kb_provenance(id) ON DELETE CASCADE
);

CREATE INDEX idx_web_ingest_artefacts_provenance ON web_ingest_artefacts (provenance_id);
CREATE INDEX idx_web_ingest_artefacts_retained ON web_ingest_artefacts (retained_until);
```

```sql
-- SQLite (logical parity)
CREATE TABLE web_ingest_artefacts (
  id              TEXT PRIMARY KEY,
  provenance_id   TEXT NOT NULL,
  url             TEXT NOT NULL,
  raw_html        BLOB NOT NULL,
  headers         TEXT NOT NULL,                    -- JSON
  redirect_chain  TEXT NOT NULL,                    -- JSON
  status_code     INTEGER NOT NULL,
  content_type    TEXT NOT NULL,
  charset         TEXT NOT NULL,
  size_bytes      INTEGER NOT NULL,
  fetched_at      TEXT NOT NULL,
  retained_until  TEXT NOT NULL,
  FOREIGN KEY (provenance_id) REFERENCES kb_provenance(id) ON DELETE CASCADE
);

CREATE INDEX idx_web_ingest_artefacts_provenance ON web_ingest_artefacts (provenance_id);
CREATE INDEX idx_web_ingest_artefacts_retained ON web_ingest_artefacts (retained_until);
```

#### 4.1.3 `kb_provenance` — Extended for Web Provenance

```sql
-- PostgreSQL (ALTER TABLE - additive only)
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

```sql
-- SQLite (logical parity)
ALTER TABLE kb_provenance ADD COLUMN source_type TEXT;
ALTER TABLE kb_provenance ADD COLUMN url TEXT;
ALTER TABLE kb_provenance ADD COLUMN fetched_at TEXT;
ALTER TABLE kb_provenance ADD COLUMN content_hash TEXT;
ALTER TABLE kb_provenance ADD COLUMN trust_tier TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_kb_provenance_web_url_project
  ON kb_provenance (url, project_id)
  WHERE source_type = 'web';

CREATE INDEX IF NOT EXISTS idx_kb_provenance_web_project
  ON kb_provenance (project_id, fetched_at DESC)
  WHERE source_type = 'web';
```

#### 4.1.4 `kb_entries` — Status Enum Extended

```sql
-- PostgreSQL
ALTER TYPE kb_entry_status ADD VALUE IF NOT EXISTS 'superseded';

-- SQLite (enum enforced via CHECK constraint)
-- Existing CHECK on kb_entries.status updated to include 'superseded'
```

#### 4.1.5 `audit_log` / `memory_audit` — Web Ingest Events

```sql
-- New event types (recorded in operation/details columns):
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
| `kb_chunk_vector` (PG) / `knowledge_chunk_vector` (PG) | Vector storage | `chunk_id`, `embedding`, `model`, `dimensions` |
| `projects` | Project isolation (AC4.6) | `id`, `name` |
| `audit_log` / `memory_audit` | Actor-attributed audit (B-22) | All columns |
| `knowledge_quarantine` | Quarantine holds | All columns |
| `kb_shared_grants` | SHARED scope grants | `project_id` |

### 4.3 Database Migration Plan

**Migration Version:** 021 (next after 020)

**Migration File:** `backend/src/modules/memory/migrations/021-add-web-ingest-tables.ts`

**Statements (additive only, forward-only, no rollback):**

```typescript
// PostgreSQL statements
export const POSTGRES_WEB_INGEST_STATEMENTS: readonly string[] = [
  // web_ingest_allowlist
  `CREATE TABLE IF NOT EXISTS web_ingest_allowlist (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    domain TEXT NOT NULL,
    source_id TEXT NOT NULL,
    priority INTEGER NOT NULL DEFAULT 100,
    enabled BOOLEAN NOT NULL DEFAULT true,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by TEXT NOT NULL,
    CONSTRAINT uq_web_ingest_allowlist_domain UNIQUE (domain)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_web_ingest_allowlist_enabled ON web_ingest_allowlist (enabled) WHERE enabled`,
  `CREATE INDEX IF NOT EXISTS idx_web_ingest_allowlist_source ON web_ingest_allowlist (source_id)`,

  // web_ingest_artefacts
  `CREATE TABLE IF NOT EXISTS web_ingest_artefacts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provenance_id UUID NOT NULL,
    url TEXT NOT NULL,
    raw_html BYTEA NOT NULL,
    headers JSONB NOT NULL,
    redirect_chain JSONB NOT NULL,
    status_code INTEGER NOT NULL,
    content_type TEXT NOT NULL,
    charset TEXT NOT NULL,
    size_bytes BIGINT NOT NULL,
    fetched_at TIMESTAMPTZ NOT NULL,
    retained_until TIMESTAMPTZ NOT NULL,
    CONSTRAINT fk_web_ingest_artefacts_provenance
      FOREIGN KEY (provenance_id) REFERENCES kb_provenance(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_web_ingest_artefacts_provenance ON web_ingest_artefacts (provenance_id)`,
  `CREATE INDEX IF NOT EXISTS idx_web_ingest_artefacts_retained ON web_ingest_artefacts (retained_until)`,

  // Extend kb_provenance
  `ALTER TABLE kb_provenance ADD COLUMN IF NOT EXISTS source_type TEXT`,
  `ALTER TABLE kb_provenance ADD COLUMN IF NOT EXISTS url TEXT`,
  `ALTER TABLE kb_provenance ADD COLUMN IF NOT EXISTS fetched_at TIMESTAMPTZ`,
  `ALTER TABLE kb_provenance ADD COLUMN IF NOT EXISTS content_hash TEXT`,
  `ALTER TABLE kb_provenance ADD COLUMN IF NOT EXISTS trust_tier TEXT`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_kb_provenance_web_url_project ON kb_provenance (url, project_id) WHERE source_type = 'web'`,
  `CREATE INDEX IF NOT EXISTS idx_kb_provenance_web_project ON kb_provenance (project_id, fetched_at DESC) WHERE source_type = 'web'`,

  // Extend kb_entries status enum
  `ALTER TYPE kb_entry_status ADD VALUE IF NOT EXISTS 'superseded'`,

  // Ledger entry (version 21)
  `INSERT INTO kb_schema_ledger (version, name, applied_at, applied_by, backup_ref, statement_count, checksum)
   VALUES (21, 'add_web_ingest_tables', NOW(), 'migration_runner', 'manual_backup_ref', 14, '<sha256_of_canonical_statements>')
   ON CONFLICT (version) DO NOTHING`,
];
```

**Migration Governance (C2 / FSD C6):**
- Migration applied via controlled deploy gate (not boot path)
- Migration ledger (`kb_schema_ledger`) records version, checksum, backup reference
- Pre-migration backup via `npm run db:backup` (pg_dump + sqlite)
- Post-migration reconciliation via `ChunkSchemaReconciler` pattern extended for web-ingest tables
- Rollback not supported (`KB_CHUNK_ROLLBACK_NOT_SUPPORTED` precedent); recovery via backup restore

### 4.4 Query Patterns & Performance

| Query | Table(s) | Index Used | Est. Rows |
|-------|----------|------------|-----------|
| Allowlist check by domain | `web_ingest_allowlist` | `uq_web_ingest_allowlist_domain` | 1 |
| List enabled allowlist entries | `web_ingest_allowlist` | `idx_web_ingest_allowlist_enabled` | ≤ 100 |
| Provenance lookup by URL + project | `kb_provenance` | `uq_kb_provenance_web_url_project` | 1 |
| Web entries by project (history) | `kb_provenance` | `idx_kb_provenance_web_project` | Paginated (50) |
| Mass-insert detection | `kb_provenance` | `idx_kb_provenance_web_project` + `source_id` filter | Recent 5 min |
| Artefact retention cleanup | `web_ingest_artefacts` | `idx_web_ingest_artefacts_retained` | Batch |

### 4.5 Data Volume Estimates

| Table | Initial Rows | Growth Rate | Retention |
|-------|--------------|-------------|-----------|
| `web_ingest_allowlist` | 10-50 (SM curated) | +5-10/quarter | Permanent |
| `kb_provenance` (web) | 0 | +100-500/day (est.) | 7 years (config) |
| `web_ingest_artefacts` | 0 | +100-500/day | 30 days (config) |
| `kb_entries` (web) | 0 | +100-500/day | Follows provenance |
| `kb_chunks` (web) | 0 | +500-2500/day (5 chunks/entry) | Follows entry |

---

## 5 Interface Design

### 5.1 External REST API

All endpoints mounted at `/api/v1` with `jwtAuth` middleware. Project context extracted from JWT `wid` claim → `projectId`.

#### 5.1.1 Web Ingest API

**POST `/api/v1/projects/:projectId/web-ingest`**

```typescript
// Request
interface IngestWebRequest {
  url: string;                    // Required, valid HTTP(S) URL
  source_id?: string;             // Optional: catalogue source identifier
  metadata?: Record<string, any>; // Optional: custom metadata
}

// Success Response (201)
interface IngestWebSuccessResponse {
  success: true;
  entry_id: string;               // UUID of created kb_entries row
  chunks_created: number;         // Number of chunks generated
  provenance: ProvenanceRecord;   // Full provenance
}

// Error Response (4xx/5xx)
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

**Error Codes & HTTP Status:**

| Code | HTTP | Condition |
|------|------|-----------|
| `WEB_INGEST_DOMAIN_NOT_ALLOWED` | 403 | Domain not in allowlist |
| `WEB_INGEST_SSRF_BLOCKED` | 403 | Private/metadata IP blocked |
| `WEB_INGEST_DNS_REBINDING` | 403 | DNS rebinding detected |
| `WEB_INGEST_REDIRECT_CHAIN_EXCEEDED` | 400 | >5 redirects |
| `WEB_INGEST_REDIRECT_DOMAIN_BLOCKED` | 403 | Redirect target not allowlisted |
| `WEB_INGEST_TIMEOUT` | 408 | Connect/read timeout |
| `WEB_INGEST_RESPONSE_TOO_LARGE` | 413 | >10 MB response |
| `WEB_INGEST_UNSUPPORTED_CONTENT_TYPE` | 415 | Not text/html, application/xhtml+xml, text/plain |
| `WEB_INGEST_ENCODING_ERROR` | 400 | Charset detection failed |
| `WEB_INGEST_FETCH_FAILED` | 502 | Upstream error after retries |
| `WEB_INGEST_JS_REQUIRED` | 422 | Page requires JS (out of scope) |
| `WEB_INGEST_CONVERSION_FAILED` | 500 | HTML→markdown failed |
| `WEB_INGEST_HARDENING_FAILED` | 500 | Wave 1 hardening pipeline failed |
| `WEB_INGEST_PROVENANCE_CONFLICT` | 409 | Concurrent ingest race (idempotent) |

#### 5.1.2 Web Ingest History API

**GET `/api/v1/projects/:projectId/web-ingest/history`**

```typescript
// Query Parameters
interface WebIngestHistoryQuery {
  source_id?: string;
  status?: 'active' | 'superseded' | 'quarantined' | 'rejected';
  from_date?: string;             // ISO 8601
  to_date?: string;
  limit?: number;                 // Default 50, max 200
  offset?: number;
}

// Response (200)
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

#### 5.1.3 Allowlist Management API (Admin/SM Only)

**GET `/api/v1/admin/web-ingest/allowlist`** — List all entries

**POST `/api/v1/admin/web-ingest/allowlist`** — Create entry
```typescript
interface AllowlistCreateRequest {
  domain: string;                 // e.g., "example.com" (no scheme, no path)
  source_id: string;              // Catalogue identifier
  priority: number;               // Lower = higher priority
  enabled: boolean;               // Default true
  notes?: string;
}
```

**PATCH `/api/v1/admin/web-ingest/allowlist/:id`** — Update entry

**DELETE `/api/v1/admin/web-ingest/allowlist/:id`** — Delete entry

**Auth:** Role `sm` or `admin` required (checked in route handler).

### 5.2 Internal TypeScript Interfaces

All interfaces defined in `backend/src/modules/web-ingest/models/types.ts`.

### 5.3 Configuration Schema

**File:** `backend/config/web-ingest.yaml`

```yaml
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

**Loader:** `backend/src/modules/web-ingest/config/web-ingest-config.ts` using existing `loadConfig()` pattern.

---

## 6 Security Design

### 6.1 Threat Model

| Threat | Vector | Mitigation | Verification |
|--------|--------|------------|--------------|
| **SSRF** | Malicious URL → internal service access | Scheme allowlist, IP blocking pre/post DNS, DNS rebinding protection, bounded redirects | FR-04, T-AC1.8-DEDICATED-04 |
| **Redirect Abuse** | Open redirect → SSRF bypass | Max 5 redirects, per-hop allowlist + IP re-validation | FR-04, T-AC1.8-DEDICATED-04 |
| **DNS Rebinding** | Domain resolves to private IP after allowlist check | Resolve once, validate IP, connect to validated IP with Host header | FR-04, T-AC1.8-DEDICATED-04 |
| **Content Poisoning** | Malicious HTML → prompt injection | Trust tier `web` = `suspicious` → quarantine, content treated as data only | FR-06, T-AC1.8-DEDICATED-06 |
| **PII/Credential Leakage** | Web page contains secrets → vector/search log | B-19 pre-embed masking (PiiDetector + CredentialDetector) | FR-06, T-AC1.8-DEDICATED-06 |
| **Mass Insert / DoS** | Flood from single source | Detection threshold (50/5min) + audit alert (non-blocking) | FR-07, T-AC1.8-DEDICATED-07 |
| **Cross-Project Leakage** | Web content crosses project boundary | IsolationLayer enforces project_id on all writes | FR-06, AC4.6 |
| **Replay / Duplicate** | Re-fetch same URL → duplicate entries | content_hash idempotency + unique index | FR-08, T-AC1.8-DEDICATED-08 |

### 6.2 Authentication & Authorization

| Endpoint | Auth | Authorization |
|----------|------|---------------|
| `POST /projects/:id/web-ingest` | JWT (jwtAuth) | Project member (IsolationLayer) |
| `GET /projects/:id/web-ingest/history` | JWT | Project member |
| `GET/POST/PATCH/DELETE /admin/web-ingest/allowlist` | JWT | Role `sm` or `admin` |

- JWT middleware extracts `wid` claim → `projectId` in `projectContext`
- `IsolationLayer.buildWriteDecorator()` stamps `project_id` on all writes
- `IsolationLayer.validateMutationOwnership()` validates ownership on updates

### 6.3 Data Protection

| Data | At Rest | In Transit | Masking |
|------|---------|------------|---------|
| Provenance (URL, hash, timestamps) | PostgreSQL (UAT) | TLS 1.2+ | N/A (non-sensitive) |
| Raw HTML artefacts | PostgreSQL BYTEA / SQLite BLOB | TLS 1.2+ | Retention policy (30d) |
| PII/Credentials in content | N/A (masked before storage) | N/A | B-19 detectors run pre-chunking |
| Audit logs | PostgreSQL / SQLite | TLS 1.2+ | Actor attributed (B-22) |

### 6.4 Input Validation

- URL: RFC 3986 valid, scheme http/https, hostname not empty
- Domain allowlist: exact hostname match (punycode normalized), no wildcards
- Request body: Zod schema validation at route level
- Size limits: enforced at fetch layer (streaming)

---

## 7 Deployment Design

### 7.1 Environment Configuration

| Environment | Database | Write Access | Purpose |
|-------------|----------|--------------|---------|
| **UAT** | `sa4e_db_uat` (PostgreSQL 16.13 + pgvector 0.8.2) | ✅ Full | Implementation, testing, evidence collection |
| **Test** | SQLite (better-sqlite3) | ✅ Full | Unit/integration tests (dual-engine parity) |
| **Production** | `sa4e_db` (PostgreSQL) | ❌ Zero-write | No deployment until User approval |

### 7.2 Deployment Steps

1. **Pre-deploy:** `npm run db:backup` (pg_dump + sqlite, retention 7)
2. **Migration:** Apply migration 021 via controlled deploy gate (not boot path)
   - Verify ledger checksum matches canonical statements
   - Run reconciliation check (extended `ChunkSchemaReconciler` pattern)
3. **Config:** Deploy `backend/config/web-ingest.yaml` with SM-approved values
4. **Allowlist:** SM populates `web_ingest_allowlist` via admin API (entry gate E1)
5. **Health Check:** Verify `/api/v1/admin/status` includes web-ingest module status
6. **Smoke Test:** Run `T-AC1.8-DEDICATED-01` through `T-AC1.8-DEDICATED-08` on UAT

### 7.3 Feature Flags

| Flag | Default | Purpose |
|------|---------|---------|
| `web_ingest.enabled` | `false` | Global kill switch |
| `web_ingest.allow_js_pages` | `false` | BRD Q1 — static fetch only |

### 7.4 Runtime Profile (for UG Evidence)

| Attribute | Value |
|-----------|-------|
| **Start Command** | `npm run start:backend` (from repo root) |
| **Port** | 3000 (configurable via `PORT` env) |
| **Health Endpoint** | `GET /health` (returns `{status: 'ok', modules: {...}}`) |
| **Config File** | `backend/config/web-ingest.yaml` |
| **Detect Running Instance** | `curl -s http://localhost:3000/health | jq -r .status` == `ok` |

### 7.5 Screen Inventory (for UG Evidence)

| Screen / Endpoint | Route / Path | Purpose |
|-------------------|--------------|---------|
| Web Ingest Request | `POST /api/v1/projects/:projectId/web-ingest` | Ingest a URL |
| Ingest History | `GET /api/v1/projects/:projectId/web-ingest/history` | Query history |
| Allowlist Management | `GET/POST/PATCH/DELETE /api/v1/admin/web-ingest/allowlist` | Admin CRUD |

### 7.6 Feature Verification Points

| Feature | Verification Command / Endpoint |
|---------|--------------------------------|
| Allowlist gate rejects non-allowlisted | `POST /web-ingest` with non-allowlisted domain → 403 `WEB_INGEST_DOMAIN_NOT_ALLOWED` |
| Allowlisted URL ingested end-to-end | `POST /web-ingest` with allowlisted domain → 201 with `entry_id`, `provenance` |
| Provenance fields non-null | Check `kb_provenance` row for `url`, `fetched_at`, `content_hash`, `source`, `trust_tier`, `actor` |
| SSRF blocks private IP | `POST /web-ingest` with `http://169.254.169.254` → 403 `WEB_INGEST_SSRF_BLOCKED` |
| Redirect chain bounded | `POST /web-ingest` with URL redirecting 6 times → 400 `WEB_INGEST_REDIRECT_CHAIN_EXCEEDED` |
| Fetch limits enforced | `POST /web-ingest` with >10MB response → 413 `WEB_INGEST_RESPONSE_TOO_LARGE` |
| Hardening reuse verified | Post-ingest scan of vector/search_log/cache/audit = 0 secret/PII findings |
| Mass-insert detection | Ingest 51 entries from same source in 5min → audit_log `mass_insert_detected` |
| Idempotent re-fetch | `POST /web-ingest` same URL twice → 2nd returns `status: 'unchanged'`, 0 new chunks |

---

## 8 Operational Design

### 8.1 Logging Standards

- **Framework:** pino (existing)
- **Log Levels:**
  - `info`: Pipeline stage entry/exit, ingest completion
  - `warn`: Retry attempts, non-critical configuration issues
  - `error`: Fetch failures, hardening failures, provenance conflicts
  - `debug`: Detailed fetch/redirect chain, cache hits/misses
- **Structured Fields:** `traceId`, `projectId`, `actor`, `url`, `stage`, `duration_ms`
- **Audit Events:** All operations via `GovernedAuditWriter` → `memory_audit` / `audit_log`

### 8.2 Metrics to Collect

| Metric | Type | Labels | Target |
|--------|------|--------|--------|
| `web_ingest_requests_total` | Counter | `project_id`, `status` (success/error_code) | — |
| `web_ingest_duration_ms` | Histogram | `project_id`, `stage` (fetch/convert/chunk/embed) | p99 < 30s |
| `web_ingest_fetch_bytes` | Histogram | `project_id` | — |
| `web_ingest_chunks_created` | Counter | `project_id` | — |
| `web_ingest_provenance_conflicts` | Counter | `project_id` | 0 |
| `web_ingest_mass_insert_detected` | Counter | `source_id`, `project_id` | Alert on >0 |
| `web_ingest_allowlist_cache_hits` | Counter | `hit`/`miss` | Hit rate > 90% |

### 8.3 Health Check Endpoint

**GET `/health`** (existing, extended):
```json
{
  "status": "ok",
  "modules": {
    "memory": "ready",
    "web-ingest": "ready",
    "knowledge": "ready"
  },
  "checks": {
    "database": "connected",
    "web_ingest_allowlist_cache": "warm"
  }
}
```

### 8.4 Alerting Thresholds

| Alert | Condition | Severity | Action |
|-------|-----------|----------|--------|
| WebIngestFetchFailureRate | > 10% failures in 5min | Warning | Investigate fetch errors |
| WebIngestLatencyP99 | > 60s p99 in 5min | Warning | Check external source health |
| WebIngestMassInsert | `mass_insert_detected` audit event | Info | Review source activity |
| WebIngestProvenanceConflict | > 5 conflicts/min | Warning | Check concurrent ingest logic |
| WebIngestArtefactsRetention | Cleanup job failed | Critical | Manual cleanup required |

### 8.5 Retention & Cleanup Jobs

| Job | Schedule | Action |
|-----|----------|--------|
| Artefact cleanup | Daily 02:00 UTC | `DELETE FROM web_ingest_artefacts WHERE retained_until < NOW()` |
| Allowlist cache refresh | TTL-based (300s) | Automatic on next lookup |
| Mass-insert detection | Per-ingest (async) | Query recent window, write audit if threshold exceeded |

---

## 9 Testing Strategy

### 9.1 Test Levels

| Level | Scope | Tools | Location |
|-------|-------|-------|----------|
| **Unit** | Individual services (AllowlistGate, SafeFetcher, HtmlToMarkdownConverter, ProvenanceManager, MassInsertDetector) | vitest | `backend/src/modules/web-ingest/__tests__/*.test.ts` |
| **Integration** | Service interactions, DB operations, Wave 1 primitive reuse | vitest + Testcontainers (PG) / better-sqlite3 | `backend/tests/integration/web-ingest.it.test.ts` |
| **E2E-API** | Full HTTP request/response via Hono app | vitest + `app.request()` | `backend/tests/e2e/web-ingest.e2e.test.ts` |
| **E2E-UI** | N/A (CLI/API only) | — | — |
| **Security** | SSRF/redirect/poisoning exploit tests | Custom + Security Agent | `backend/tests/security/web-ingest.security.test.ts` |

### 9.2 Test Data & Fixtures

- **Allowlist fixtures:** 3-5 domains (example.com, docs.example.org, api.test.io)
- **HTML fixtures:** Clean HTML, HTML with scripts/styles/iframes, JS-heavy page, empty body
- **Fetch mocks:** `undici` mock dispatcher / `nock` for controlled responses
- **Database:** Testcontainers PostgreSQL for integration; SQLite for unit (dual-engine parity)

### 9.3 Test Coverage Targets

| Component | Unit Coverage | Integration Coverage |
|-----------|---------------|---------------------|
| AllowlistGate | 90% | 100% (CRUD + cache) |
| SafeFetcher | 85% | 100% (SSRF, redirects, limits, retry) |
| HtmlToMarkdownConverter | 80% | 100% (strip, resolve URLs) |
| ProvenanceManager | 90% | 100% (idempotent: create/supersede/unchanged) |
| MassInsertDetector | 80% | 100% (threshold, audit) |
| WebIngestService (orchestration) | 70% | 100% (full pipeline) |

### 9.4 Real-Run Evidence (UG Policy)

Per BRD §7 / FSD §1.4 E7 / UG Evidence Policy:
- All AC tests (`T-AC1.8-DEDICATED-*`) execute against **running UAT build**
- Screenshots/terminal transcripts captured for each AC
- Evidence stored at `documents/SA4E-478/evidence/`
- No mock-only tests count as pass

---

## 10 Migration & Rollback

### 10.1 Migration Plan

| Step | Action | Owner | Verification |
|------|--------|-------|--------------|
| 1 | `npm run db:backup` (UAT) | DevOps | Backup files exist in `backend/backups/` |
| 2 | Apply migration 021 via deploy gate | DevOps | Ledger row v21 written, checksum matches |
| 3 | Run schema reconciliation | DevOps | Reconciliation verdict = PASS |
| 4 | Deploy `web-ingest.yaml` config | DevOps | Config loaded, allowlist cache warm |
| 5 | SM populates allowlist via admin API | SM | `GET /admin/web-ingest/allowlist` returns entries |
| 6 | Run smoke tests (all 8 ACs) | QA | All `T-AC1.8-DEDICATED-*` pass on UAT |

### 10.2 Rollback Plan

**Rollback is NOT supported for schema changes** (precedent: `KB_CHUNK_ROLLBACK_NOT_SUPPORTED`).

**Recovery Procedure:**
1. Stop backend service
2. Restore database from pre-migration backup (`pg_restore` / sqlite copy)
3. Revert config `web-ingest.yaml` (or disable `web_ingest.enabled=false`)
4. Restart backend
5. Verify health check passes

**RTO:** < 15 minutes (backup restore + restart)
**RPO:** 0 (backup taken immediately before migration)

---

## 11 Traceability Matrix (FSD FR → TDD Components)

| FSD FR | Title | TDD Section | Component / File | Test ID |
|--------|-------|-------------|------------------|---------|
| **FR-01** | Domain Allowlist Gate | §3.2.2, §4.1.1, §5.1.3 | `AllowlistGate`, `web_ingest_allowlist`, admin routes | T-AC1.8-DEDICATED-01 |
| **FR-02** | Allowlisted URL Fetch & Ingest | §3.2.1, §3.2.3, §3.2.4, §3.3 | `WebIngestService`, `SafeFetcher`, `HtmlToMarkdownConverter` | T-AC1.8-DEDICATED-02 |
| **FR-03** | Complete Provenance Contract | §3.2.5, §4.1.3, §5.1.1 | `ProvenanceManager`, `kb_provenance` (extended) | T-AC1.8-DEDICATED-03 |
| **FR-04** | SSRF/Redirect Safety | §3.2.3, §6.1 | `SafeFetcher` (SSRF guards) | T-AC1.8-DEDICATED-04 |
| **FR-05** | Fetch Lifecycle Enforcement | §3.2.3, §4.1.2 | `SafeFetcher` (timeout, size, content-type, encoding, retry, retention) | T-AC1.8-DEDICATED-05 |
| **FR-06** | Wave 1 Hardening Reuse | §3.3, §6.1 | `PiiDetector`, `CredentialDetector`, `QuarantineService`, `TrustTierClassifier`, `GovernedAuditWriter`, `IsolationLayer` | T-AC1.8-DEDICATED-06 |
| **FR-07** | Mass-Insert Detection | §3.2.6, §8.5 | `MassInsertDetector`, async job | T-AC1.8-DEDICATED-07 |
| **FR-08** | Idempotent Re-Fetch | §3.2.5, §4.1.3, §4.1.4 | `ProvenanceManager`, `kb_provenance` unique index, `kb_entries` status | T-AC1.8-DEDICATED-08 |
| **FR-09** | Allowlist Management API | §3.2.2, §5.1.3 | `AllowlistGate` CRUD, admin routes | T-FR09-* |
| **FR-10** | Ingest Status Query | §3.2.1, §5.1.2 | `WebIngestService.getHistory()`, history route | T-FR10-* |

---

## 12 E2E Test Architecture

### 12.1 Framework & Language

| Aspect | Choice | Rationale |
|--------|--------|-----------|
| **Framework** | vitest (E2E-API) | Matches project's main test framework; supports `app.request()` against running Hono server |
| **Language** | TypeScript | Matches project's main language; shares types and utilities with source code |
| **API Test Client** | Hono `app.request()` | Tests run against in-memory Hono app instance; no network overhead |
| **Database** | Testcontainers (PostgreSQL) + better-sqlite3 | Dual-engine parity per FSD C8 |
| **Test Location** | `backend/tests/e2e/web-ingest.e2e.test.ts` | Follows existing pattern: `backend/tests/e2e/*.e2e.test.ts` |

### 12.2 Test Structure

```
backend/tests/
├── e2e/
│   ├── setup/
│   │   ├── web-ingest-e2e-setup.ts       # Shared E2E setup: server, DB, auth
│   │   ├── test-fixtures.ts               # HTML fixtures, allowlist fixtures
│   │   └── auth-helpers.ts                # JWT token generation for tests
│   ├── web-ingest.e2e.test.ts             # E2E-API test cases (8 ACs)
│   └── web-ingest.security.test.ts        # Security exploit tests
├── integration/
│   └── web-ingest.it.test.ts              # Integration tests (service + DB)
└── unit/
    └── modules/web-ingest/                # Unit tests (mirrors src structure)
```

### 12.3 Reusable Components (from existing test infrastructure)

| Component | Location | Reuse Purpose |
|-----------|----------|---------------|
| **E2E server setup** | `backend/tests/e2e/setup/` | Start Hono app, run migrations, seed test DB |
| **Auth helpers** | `backend/tests/e2e/setup/auth-helpers.ts` | Generate test JWT with `wid` claim → `projectId` |
| **DB fixtures** | `backend/tests/e2e/setup/test-fixtures.ts` | Seed allowlist, projects, actors |
| **Assertion helpers** | `backend/tests/e2e/setup/assertions.ts` | Common response assertions (success/error format) |
| **Cleanup helpers** | `backend/tests/e2e/setup/cleanup.ts` | Truncate tables, close connections after tests |

### 12.4 E2E-API Test Design for Web Ingest

**File:** `backend/tests/e2e/web-ingest.e2e.test.ts`

| Test Case | AC | Description |
|-----------|-----|-------------|
| `rejects non-allowlisted domain before fetch` | AC1.8.1 | POST /web-ingest with non-allowlisted domain → 403, no DB writes |
| `ingests allowlisted URL end-to-end` | AC1.8.2 | POST /web-ingest with allowlisted domain → 201, entry+chunks+vectors created |
| `provenance fields non-null and queryable` | AC1.8.3 | Verify `kb_provenance` row has all 6 fields non-null |
| `SSRF blocks private IPs pre and post DNS` | AC1.8.4 | Test 169.254.169.254, 10.x.x.x, 127.0.0.1, DNS rebinding |
| `redirect chain bounded and per-hop validated` | AC1.8.4 | 6 redirects → 400; redirect to non-allowlisted → 403 |
| `fetch lifecycle limits enforced` | AC1.8.5 | Timeout, 11MB response, unsupported content-type, encoding error |
| `hardening reuse: masking + quarantine + audit + isolation` | AC1.8.6 | Verify PiiDetector/CredentialDetector ran, quarantine hold, audit rows, project_id stamped |
| `mass-insert detection triggers audit` | AC1.8.7 | 51 ingests from same source in 5min → audit_log `mass_insert_detected` |
| `idempotent re-fetch: unchanged` | AC1.8.8 | Same URL+project → 2nd returns `unchanged`, 0 new chunks |
| `idempotent re-fetch: superseded on change` | AC1.8.8 | Different content_hash → old entry `superseded`, new entry created |

**Auth Setup:** Each test generates JWT with `wid: 'test-project'`, `sub: 'test-actor'`.

**Data Cleanup:** `afterEach` truncates `web_ingest_allowlist`, `kb_provenance`, `kb_entries`, `kb_chunks`, `web_ingest_artefacts`, `memory_audit`.

### 12.5 E2E-UI Test Design

**Not Applicable** — Web Ingest is CLI/API only (FSD §1.2 Out of Scope: "New user-facing UI").

### 12.6 New Helpers Needed (SA4E-478 Specific)

| Helper | Purpose |
|--------|---------|
| `createAllowlistEntry(domain, sourceId)` | Seed allowlist for tests |
| `mockFetchResponse(html, options)` | Mock `undici`/`fetch` with controlled response (status, headers, redirect chain) |
| `assertProvenanceComplete(entryId)` | Verify all 6 provenance fields present in DB |
| `assertQuarantineHold(entryId, trustTier)` | Verify quarantine row exists with correct trust_tier |
| `assertAuditEvent(action, details)` | Verify audit_log/memory_audit entry |

---

## Diagram Index

| # | Diagram | Image | Source (editable) |
|---|---------|-------|-------------------|
| 1 | High-Level Architecture | [architecture.png](diagrams/architecture.png) | [architecture.drawio](diagrams/architecture.drawio) |
| 2 | Component Diagram | [component.png](diagrams/component.png) | [component.drawio](diagrams/component.drawio) |
| 3 | Deployment Diagram | [deployment.png](diagrams/deployment.png) | [deployment.drawio](diagrams/deployment.drawio) |
| 4 | Data Flow Sequence | [sequence.png](diagrams/sequence.png) | [sequence.drawio](diagrams/sequence.drawio) |

---

## Document Control

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | SA Agent | Initial TDD creation from BRD v1.0 and FSD v1.0 |

---

**End of TDD**

## Addendum 2026-12-24 — thiết kế as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Module: `M/ingest/web/* (SsrfGuard, WebFetcher, web-http, HtmlToMarkdown, MassInsertDetector, WebIngestService), definitions/web-ingest.ts, dispatchers/web-ingest.ts, server/routes/admin/kb-web-ingest.ts` (`M/` = `backend/src/modules/memory/`).
- Wave B3 (805738e1). Wave D: parity PG chạy lần đầu (17d28922).
- Mọi tính năng kbRag đọc cấu hình qua `getKbRag()` (không đọc `process.env` trực tiếp); thứ tự ưu tiên env > admin > default.

![Luồng cấu hình kbRag](diagrams/kbrag-config-flow.png)

### Diagram Index (Addendum)

| # | Diagram | Image | Source (editable) |
|---|---|---|---|
| 1 | Luồng cấu hình kbRag (màn hình → PATCH → history/audit → EventBus → store → tính năng) | [kbrag-config-flow.png](diagrams/kbrag-config-flow.png) | [kbrag-config-flow.drawio](diagrams/kbrag-config-flow.drawio) |

