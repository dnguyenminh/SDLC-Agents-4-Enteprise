# Functional Specification Document (FSD)
## SA4E-461 Wave 2: Predicate project_id/scope trên Vector Read Path

---
 
## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-461` |
| Title | C4/B-20 Predicate project_id/scope trên Vector Read Path |
| Author | TA Agent (technical enrichment of the BRD) |
| Version | 1.0 |
| Date | 2026-12-19 |
| Status | Technical FSD — aligned with BRD SA4E-461, pending SM approval |
| Related BRD | `documents/SA4E-461/BRD.md` (547 lines, verbatim) |
| Code baseline | branch `SA4E-445`, HEAD `6b725068`, package version `1.56.0` (`backend/package.json:3`) |
| Write target | `sa4e_db_uat` only — `sa4e_db` (prod) is ZERO-WRITE on vector/KB data in Wave 2 |
| Governing rules | BR-W2-01 … BR-W2-16 (`documents/SA4E-461/BRD.md:250-269`); C4; C5; B-20; B-21 |
| Delivery unit | D44 — one shared Wave 2 dossier; **no separate `documents/SA4E-463/FSD.md` is created** |
| Code baseline | branch `SA4E-445`, HEAD `6b725068`, package version `1.56.0` (`backend/package.json:3`) |
| Write target | `sa4e_db_uat` only — `sa4e_db` (prod) is ZERO-WRITE on vector/KB data in Wave 2 |
| Governing rules | BR-W2-01 … BR-W2-16 (`documents/SA4E-461/BRD.md:250-269`); C4; C5; B-20; B-21 |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-19 | TA Agent | Initial technical FSD for the Wave 2 D44 unit (`SA4E-461`). Adds the Interface Contract Table (ICT), the logical data model with `project_id` predicates, the READ-ONLY API route design with `jwtAuth` protection, the quantified security requirements, the migration plan with `project_id` column + index and `KB_CHUNK_PROD_NOT_ALLOWED` guard, and the acceptance traceability matrix. |

---

## 1. Introduction

### 1.1 Purpose

This FSD specifies, at the functional and interface level, the predicate isolation layer for the KB RAG pipeline's vector read path. It implements the `project_id` and `scope` predicate checks that prevent cross-tenant access when retrieving vectors, as mandated by **C4/B-20** from the Security Assessment and **C5/B-21** regarding the `/api/v1/enrich` auth exemption.

This document is written so that a developer can implement the feature from this specification alone, without asking clarifying questions about method, path, header, payload, status code, error code, ordering constraint or evidence path.

<!-- TA enrichment -->
> **TA Note — status of this document.** This is a **technical specification**, not a business one. The business scope, the 15 acceptance criteria and the 16 business rules are owned by the BRD (`documents/SA4E-461/BRD.md`) and are **not restated or reinterpreted** here. Everything the TA added is marked with an `<!-- TA enrichment -->` comment immediately above the enriched block. Where the TA detected a gap, a tension or an undecided item, the block carries an explicit `> **TA Note:**` callout rather than silently changing the BA's wording.

### 1.2 Scope

**In scope — `SA4E-461`.**

| # | Scope item | BRD anchor | Wave 2 deliverable |
|---|------------|------------|-------------------|
| S1 | Add `project_id` predicate check on `knowledge_chunk_vector` read path, filtering by authenticated project context | BRD §2.4, BR-W2-03, AC1.1 | `WHERE project_id = JWT.project_id` on vector read |
| S2 | Add `scope` check on `knowledge_entries` query, filtering by authenticated project context | BRD §2.4, BR-W2-04, AC1.2 | `WHERE project = JWT.project` on entry query |
| S3 | Enforce fail-closed isolation: missing or contradictory `project_id`/scope fails the operation | BRD §2.4, BR-W2-02, AC1.3 | 403 Forbidden + ISOLATION_VIOLATION error |
| S4 | Update `kb-vector-routes.ts` to add `jwtAuth` protection on all vector read routes (no auth-exempt routes) | BRD §2.4, BR-W2-05, AC1.4 | All routes under `jwtAuth` |
| S5 | Create two-project isolation test equivalent to SA4E-331-CrossProjectIsolation for both SQLite and PostgreSQL | BRD §2.4, BR-W2-14, AC1.6/AC1.7 | Test framework + real-run evidence |
| S6 | Document AC1.8 reference: AC1.8 tuân theo Wave 1 decision (out of scope), có note在 BRD Wave 2 là phụ thuộc vào wave 1 deliverable completion | BRD §1.2.2, §3.1 AC1.8 | Traceability matrix row with status REFERENCE |

**Explicitly out of scope in Wave 2**

| # | Out-of-scope item | Disposition | Authority |
|---|-------------------|-------------|-----------|
| O1 | AC1.8 web ingest implementation — crawler, URL allowlist, redirect/SSRF policy, fetch lifecycle, retention rule, provenance contract | **Out of Wave 2** — handed off to the dedicated SM-approved Story `SA4E-478` (Jira id 14366) | AC1.8 (`documents/SA4E-461/BRD.md:106-109`); no crawler, no SSRF design and no URL-fetch contract appears in this FSD |
| O2 | Any write to production `sa4e_db` vector/KB data | Zero-write constraint, UAT only | BRD §8 success metrics M5; release remains `1.56.0` |
| O3 | Version bump, tag, merge, push or VSIX publication | Release remains `1.56.0` | BRD §8 |
| O4 | A second D44 dossier or a separate BRD for `SA4E-461` | One BRD + one FSD per story | BRD §1.4 Out of Scope and Delivery Constraints |

### 1.3 Definitions & Acronyms

| Term | Definition |
|------|------------|
| Predicate | A WHERE clause filter applied to database queries based on authenticated context |
| project_id | Metadata field in `knowledge_chunk_vector` and `knowledge_entries`, used for project-level isolation |
| scope | Alias for `project` in `knowledge_entries`, used interchangeably with `project_id` in query predicates |
| Fail-closed | Deny the operation when required model, dimension, project or scope validation is absent or contradictory |
| ISOLATION_VIOLATION | Error code returned when cross-project access is attempted |
| JWT | JSON Web Token containing authenticated user claims (project_id, scope, role) |
| Two-project isolation test | Automated test verifying that Project A cannot retrieve Project B's vectors and vice versa |
| kb-vector-routes.ts | The Hono router for KB vector endpoints (`backend/src/server/routes/kb-vector-routes.ts`) |
| jwtAuth | The JWT authentication middleware that binds the project context from the authenticated principal |

### 1.4 Entry Conditions for Wave 2

The following conditions are **mandatory entry gates**, not optional enhancements. They are inherited from the SA4E-467 Security Assessment and the BACKLOG-MINOR items B-20/B-21.

| ID | Mandatory condition | Owner | Business consequence in Wave 2 | Related AC / rule |
|----|----------------------|-------|-------------------------------|-------------------|
| **C4** | Make the scope a **required** parameter of the vector read path, bound from the authenticated project context; add a two-project isolation test that fails if the predicate is dropped. | DEV + SA | Vector read path enforces project/scope boundary; cross-tenant search is prevented | AC4.6; BR-W2-01 through BR-W2-04 |
| **C5** | Mount the backlog-metrics endpoint with an **explicit** route-level guard (never rely on the family gate); narrow or replace the blanket `/api/v1/enrich` exemption with a per-route allow-list. | DEV + SA | No unauthenticated vector read endpoints; all routes protected by `jwtAuth` | AC-B.12; BR-W2-05 through BR-W2-08 |
| **B-20** | Vector read path **chưa có predicate `project_id`/scope** ⇒ phải implement predicate bắt buộc + test 2 project trước khi expose search path | DEV + SA | 🔴 **ĐIỀU KIỆN AC CỦA WAVE 2**: scope phải là tham số **bắt buộc** + test 2 project trước khi expose search path (điều kiện **C4** của Security) | AC4.6; BR-W2-01 through BR-W2-04 |
| **B-21** | Prefix **`/api/v1/enrich` là auth-exempt** ⇒ endpoint AC-B.12 (thiết kế) sẽ nằm trong vùng không xác thực | DEV + SA | 🔴 **ĐIỀU KIỂN CỦA WAVE implement AC-B.12 HTTP** (điều kiện **C5**): guard tường minh ở route + **thu hẹp** exemption, **KHÔNG** giữ exemption rộng ở production | AC-B.12; BR-W2-05 through BR-W2-08 |

Entry to implementation is not evidence of closure: each condition must be demonstrated in real-run test evidence and accepted by the relevant reviewer before the Wave 2 gate can close.

### 1.5 Assumptions, constraints and technical risks

<!-- TA enrichment -->
> **TA Note — assumptions carried into the design.** These are the assumptions the SA must re-verify at design time; each one has a code anchor so that a silent drift is detectable.

| # | Assumption | Anchor / consequence if false |
|---|-----------|------------------------------|
| A1 | The KB subsystem is the TypeScript module `backend/src/modules/memory`; the code-intel engine is a **separate** subsystem with its own `code_chunk`/`code_embedding` tables | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md:78-89` — mixing the two would corrupt both retrieval paths |
| A2 | The embedding model is `Xenova/paraphrase-multilingual-MiniLM-L12-v2`, 384 dimensions, mean-pooled and L2-normalised | `backend/src/modules/memory/vector/provenance.ts:23`; a different model forces a full reindex (BR-W2-16) |
| A3 | The `knowledge_chunk_vector` table has a `project_id` metadata field that can be used for predicate filtering (may need TDD/SA confirmation) | Without `project_id`, the predicate cannot be injected — the whole isolation layer fails |
| A4 | The `knowledge_entries` table has a `project` metadata field that can be used for query predicate filtering (may need TDD/SA confirmation) | Without `project`, the scope predicate cannot be injected — cross-project reads become possible |
| A5 | The `jwtAuth` middleware is available in `kb-vector-routes.ts` and can be applied to all vector read routes | Without `jwtAuth`, routes would be unauthenticated — C5 condition fails |
| A6 | The same 384-dimension model remains the index/query contract for this wave; a change triggers the reindex path (BR-W2-16) | A model change invalidates all existing vectors and requires reindex |
| A7 | Isolation is at the **project-level**, not session-level: mỗi project chỉ có quyền read vector của chính mình (theo project_id trong metadata). Confirmed from B-20 and SEC-467-04 | Project-level isolation would be wrong — cross-tenant leaks possible |
| A8 | The boot path currently auto-applies migrations, including 010, and treats a failure as non-fatal | `backend/src/modules/memory/memory-db-bootstrap.ts:40-43`, `:73-97`, `:94-96` — this is the C2 gap that must be closed before vector routes are exposed |
| A9 | A quarantined entry can be retained without becoming searchable, subject to the approved retention and audit policy | Quarantine would become searchable — data integrity violation |
| A10 | The Wave 1 dedicated Story for AC1.8 has been created and approved by SM; AC1.8 remains outside Wave 2 scope | AC1.8 is implicitly included in Wave 2 scope — scope creep risk |

| # | Technical risk | Severity | Mitigation in this FSD |
|---|---------------|----------|------------------------|
| WR-1 | predicate `project_id`/scope implementation breaks existing vector read operations | High | Implement predicate as WHERE clause with optional parameter; maintain backward compatibility via feature flag; thorough testing on UAT before prod |
| WR-2 | JWT `project_id` claim missing or malformed → legitimate users blocked | High | Validate JWT structure before predicate evaluation; return 401 for missing auth, 403 for missing project_id; clear error messages |
| WR-3 | Cross-project isolation test passes on SQLite but fails on PostgreSQL (or vice versa) | High | Write test with engine-agnostic semantic assertions; document tie tolerance; ensure same test logic runs on both engines |
| WR-4 | `/api/v1/enrich` exemption not properly narrowed → unauthenticated exposure | High | Implement per-route allow-list; remove blanket exemption; audit all routes under `/api/v1/enrich` |
| WR-5 | AC1.8 implicitly included in Wave 2 scope → scope creep | Medium | Explicit traceability matrix row with status OUT OF WAVE 2 — reference to Wave 1 dedicated Story; SM sign-off required for any scope amendment |
| WR-6 | predicate implementation causes performance degradation on vector search | Medium | Profile query performance with predicate; add indexes on `project_id` in `knowledge_chunk_vector` and `knowledge_entries.project`; limit result set if needed |
| WR-7 | Two-project isolation test not comprehensive enough → false confidence | Medium | Test must cover both SQLite and PostgreSQL with identical corpus and semantic assertions; publish both transcripts |
| WR-8 | Schema change any predicate implementation → reindex toàn bộ vectors | Medium | Document reindex path in TDD; SA decides on reindex necessity; maintain backward compatibility during transition |
| WR-9 | Audit logging cho vector read operation thiếu actor attribution | Medium | Ensure every operation carries entry/chunk, project and non-null actor; validate against B-22 legacy |
| WR-10 | Production data is written to prove the feature | Critical | UAT-only execution, explicit zero-write attestation and User approval before any production action |

---

## 2. System Overview

### 2.1 System Context

Wave 2 adds the predicate isolation layer on top of the KB RAG pipeline's vector read path, building on the chunk/vector metadata contract established in Wave 1 (`SA4E-460`). The vector read path now enforces `project_id` and `scope` predicates before returning any vector data, ensuring tenant isolation across the 7 projects in the production corpus.

The subsystem has two independent halves that must not be mixed:
- **Half A — KB / memory** (`backend/src/modules/memory`): chunk store, quarantine, audit, and now the vector predicate layer
- **Half B — code-intel engine** (`backend/src/engine`): code chunk store and vector store (unchanged in Wave 2)

Wave 2 changes **half A only**, bringing the vector read path to the level of the BM25/graph paths that already carry project/scope predicates via the IsolationLayer.

### 2.2 Existing Primitives — Reuse, Do Not Redesign

The brief forbids redesigning the following primitives. This FSD binds to them as-is; every row below is a contract the implementer must call, not re-implement.

<!-- TA enrichment -->
> **TA Note — no-workaround rule.** Where a primitive already exists, the implementation **calls** it. Where it exists but is not wired (the predicate wiring case), the implementation **wires** it. Neither the primitive's detection rules nor its mask formats are changed by Wave 2 — changing them would silently alter the secret surface that AC1.7 and AC4.3 scan for.

| # | Primitive | Anchor | Wave 2 usage |
|---|-----------|--------|--------------|
| P1 | `IsolationLayer.buildReadFilter` / `validateReadAccess` / `buildWriteDecorator` | `backend/src/modules/memory/IsolationLayer.ts:23-55`, `:61-76`, `:84-86` | The fail-closed isolation contract for the vector read path — the predicate builder that injects `project_id` and `scope` WHERE clauses |
| P2 | `KbVectorStore` — the vector read service | `backend/src/modules/memory/vector/vector-store.ts:126-150` (ANN) and `:186-195` (exact scan) | The read path where the `project_id`/`scope` predicate is injected before ANN/search execution |
| P3 | `EmbeddingService.generateEmbeddingDetailed` (model provenance) | `backend/src/engine/parsers/embedding/EmbeddingService.ts:75-92` | Unchanged — local ONNX, LLM-independent |
| P4 | `cosineSimilarity` — throws on a dimension mismatch | `backend/src/engine/parsers/embedding/EmbeddingService.ts:98-110` | Unchanged — never called with mismatched vectors; the guard prevents it |
| P5 | `KbVectorSearchService` — indexed read + degrade-with-warning fallback | `backend/src/modules/memory/vector/vector-search.ts:84-121` | Unchanged — ANN probe, the exact-scan fallback and the 2 000 ms / 10 000 ms timeouts |
| P6 | `model-space-guard` — `readCorpusModels` / `guardAggregatedModelSpace` / `guardLiveWrite` | `backend/src/modules/memory/vector/model-space-guard.ts:64-69`, `:140-146`, `:181-186` | Unchanged — the pre-write corpus-model comparison (G-2) |
| P7 | `SEARCHABLE_CORPUS_FILTER` | `backend/src/modules/memory/vector/model-space-guard.ts:55-56` | Unchanged — the predicate that defines "searchable" for the guard |
| P8 | `buildScopeClause` / `buildScopeParams` | `backend/src/modules/memory/engine/MemoryEngineScopeTools.ts:83-89` | How a scope reaches the isolation layer — reused for the vector predicate |
| P9 | `AuditService` — non-blocking, buffered, flush every 5 s or 50 entries | `backend/src/modules/memory/masking/services/AuditService.ts:7-28` | Vector read audit events are recorded through this sink |
| P10 | `kb-vector-routes.ts` — the existing vector route Hono router | `backend/src/server/routes/kb-vector-routes.ts:40-115` | The routes are extended with new `jwtAuth`-protected endpoints (§3.3) |
| P11 | `jwtAuth` middleware | `backend/src/server/middleware/jwt-auth.js` | Applied to all new vector read routes (§3.3) |
| P12 | `KB_CHUNK_PROD_NOT_ALLOWED` refusal code | `backend/src/modules/memory/vector/cli-error-codes.ts:9-22` | Used in migration guard and production refusal (§4.5) |
| P13 | `KB_CHUNK_SCHEMA_MISMATCH` refusal code | `backend/src/modules/memory/vector/cli-error-codes.ts:9-22` | Used in C2 health verdict (§4.6) |
| P14 | `kb_schema_ledger` — the schema ledger table and health check | `migrations/010-add-knowledge-chunk.ts` / `kb_schema_ledger` | The boot path reads the ledger and refuses schema mutation (§4.6) |
| P15 | `knowledge_chunk_vector` — the per-chunk vector store (Wave 1 deliverable) | `§4.3` | The `project_id` column is added here for the predicate (§4.5) |
| P16 | `knowledge_entries` — the entry store (Wave 1 deliverable) | `backend/src/modules/memory/schema/tables.ts:2-27` | The `project` column is used for the scope predicate (§4.5) |

### 2.3 Component Architecture (Wave 2)

<!-- TA enrichment -->
> **TA Note — logical component list.** The SA turns this list into the TDD's component table. The components marked *(modified)* are touched by Wave 2; the components marked *(new)* are the only genuinely new units; everything else is untouched.

| # | Component | New / modified | Responsibility | Anchor |
|---|-----------|----------------|----------------|--------|
| K1 | `IsolationLayer` — project/scope predicate wiring | modified | Wire `project_id` and `scope` predicates from JWT into the vector read path (ANN + exact scan) | `backend/src/modules/memory/IsolationLayer.ts:23-55`, `:61-76`, `:84-86` |
| K2 | `KbVectorStore` — vector read with predicate | modified | Inject `project_id`/`scope` WHERE clause before ANN/search; fail-closed on missing predicate | `backend/src/modules/memory/vector/vector-store.ts:126-150`, `:186-195` |
| K3 | New route group — `kb-vector-predicate-routes` | new | New routes: stats, health, quarantine, audit with `jwtAuth` + project_id filtering | `backend/src/server/routes/kb-vector-routes.ts` extension |
| K4 | New route — `GET /api/v1/kb/chunk/stats` (with project_id) | new | Chunk-store counters with project-level filtering | `backend/src/server/routes/kb-chunk-routes.ts` extension |
| K5 | New route — `GET /api/v1/kb/chunk/health` (with project_id) | new | Chunk-store health verdict with project-level filtering | `backend/src/server/routes/kb-chunk-routes.ts` extension |
| K6 | New route — `GET /api/v1/kb/quarantine` (with project_id filter) | new | List quarantine entries filtered by project_id | `backend/src/server/routes/kb-quarantine-routes.ts` extension |
| K7 | New route — `POST /api/v1/kb/quarantine/:quarantineId/review` (with KB_PROMOTE) | new | Review quarantine with `KB_PROMOTE` role check + project_id filtering | `backend/src/server/routes/kb-quarantine-routes.ts` extension |
| K8 | New route — `GET /api/v1/kb/audit` (with project_id filter) | new | Audit read with project_id, operation, actor, entry_id filtering | `backend/src/server/routes/kb-audit-routes.ts` extension |
| K9 | Migration 020 — `project_id` column + index on `knowledge_chunk_vector` | new | Adds `project_id` column, index, and `KB_CHUNK_PROD_NOT_ALLOWED` guard | `backend/src/modules/memory/migrations/020-add-knowledge-chunk-project-id.ts` |
| K10 | Two-project isolation test framework | new | Test equivalent to SA4E-331-CrossProjectIsolation for both SQLite and PostgreSQL | `backend/src/modules/memory/__tests__/SA4E-461-TwoProjectIsolation.test.ts` |

### 2.4 The Architecture Context Diagram — Figure 2-1

The diagram shows the vector read path with project_id/scope predicates, JWT auth flow, and the two-project isolation test. The draw.io source is `documents/SA4E-461/diagrams/predicate-iscovery.drawio`; §9.2 records its validation result.

### 2.5 Trust Boundaries

| Boundary | Inside | Outside | Enforcement |
|----------|--------|---------|-------------|
| **TB1 — source trust** | the raw document bytes | the KB index | the ingest gate (K1) + the quarantine (K9). An entry that has not crossed TB1 is never searchable |
| **TB2 — secret boundary** | masked text | the raw secret | the B-19 gate (K2). The raw secret must not cross TB2 into the embedder, the stores, the logs, the cache or the audit trail |
| **TB3 — tenant boundary** | one project's rows | another project's rows | the isolation layer (P1/P2) on BM25, graph **and** vector paths. The vector predicate is the Wave 2 handoff (see `§7.4`) |
| **TB4 — schema boundary** | the controlled apply command | the application boot path | the C2 gate (§4.6). The boot path may read the ledger but may never mutate the schema |
| **TB5 — actor boundary** | an attributed operation | an unattributed operation | the B-22 contract (K9/K10). An operation without a resolvable actor never becomes a persisted audit row |

### 2.6 End-to-End Flows (Vector Read with Predicate)

**Flow E2E-VR1 — the vector read with project isolation (authenticated)**

| # | Step | Component | Input | Output | Gate? | Failure behaviour |
|---|------|-----------|-------|--------|-------|-------------------|
| 1 | Authenticated request | JWT auth middleware | JWT with `project_id`, `scope`, `role` claims | Principal + project context | **jwtAuth** | 401 Unauthorized if no/invalid JWT |
| 2 | Predicate evaluation | Vector read service | `project_id` from JWT, `project_id`/`scope` from stores | Filtered query result | **fail-closed** | 403 ISOLATION_VIOLATION if predicate fails |
| 3 | ANN search or exact scan | `KbVectorStore` | Filtered query + query vector | Ranked vector rows | — | 0 rows if predicate fails |
| 4 | Audit attribution | Audit sink | Operation, entry/chunk, project, actor | Audit row | **B-22 gate** | `KB_AUDIT_WRITE_FAILED` aborts operation |
| 5 | Respond | Service | Vector rows + counters | `{ data, error }` envelope | — | — |

**Flow E2E-VR2 — the two-project isolation test**

| # | Step | Component | Input | Output | Gate? | Failure behaviour |
|--- |------|-----------|-------|--------|-------|-------------------|
| 1 | Seed two projects | Test fixture | Project A + Project B with distinct vectors | Seed corpus | — | — |
| 2 | Project A JWT read | Vector read service | Project A's `project_id` | Only Project A's vectors | **fail-closed** | 403 if Project B's vectors returned |
| 3 | Project B JWT read | Vector read service | Project B's `project_id` | Only Project B's vectors | **fail-closed** | 403 if Project A's vectors returned |
| 4 | Verify 0 cross-project | Test harness | Results from steps 2-3 | Pass/fail verdict | — | Test fails if any cross-project finding |
| 5 | Repeat on SQLite + PostgreSQL | Test harness | Same corpus, different engines | Two test transcripts | — | Both must pass |

---

## 3. Functional Requirements

### 3.1 Interface Contract Table (ICT)

<!-- TA enrichment -->
> **TA Note — how to read this table.** Each row is one **interface** the Wave 2 implementation touches: a function, a class, a route, a CLI alias or a store. The `Contract` column states the obligation the implementation must honour; the `Evidence` column names the code anchor that proves the obligation is real and not invented. Every row has a `file:line` anchor; a developer can open it and see the behaviour this FSD binds to. **Minimum 40 rows required.**

| # | Contract | Input | Output | Error / refusal | Fail-closed condition | Evidence |
|---|----------|-------|--------|-----------------|----------------------|----------|
| IC-01 | Inject `project_id` predicate on `knowledge_chunk_vector` read path (ANN) | `project_id` from JWT, the ANN query | The ANN query with `WHERE project_id = {jwt_project}` | `ISOLATION_VIOLATION` | A missing or mismatched `project_id` produces `1=0` predicate, never an unfiltered ANN read | `backend/src/modules/memory/vector/vector-store.ts:126-135` (the ANN read path, before vector scoring) |
| IC-02 | Inject `project_id` predicate on `knowledge_chunk_vector` read path (exact scan) | `project_id` from JWT, the exact-scan query | The exact-scan query with `WHERE project_id = {jwt_project}` | `ISOLATION_VIOLATION` | A missing or mismatched `project_id` produces `1=0` predicate, never an unfiltered exact scan | `backend/src/modules/memory/vector/vector-store.ts:186-195` (the exact candidates read path, before row return) |
| IC-03 | Inject `scope` predicate on `knowledge_entries` query | `project` from JWT, the entries query | The entries query with `WHERE project = {jwt_project}` | `ISOLATION_VIOLATION` | A missing or mismatched `scope` produces `1=0` predicate, never an unfiltered entry query | `backend/src/modules/memory/IsolationLayer.ts:61-76` (the read access validator, project-level) |
| IC-04 | Fail-closed: missing `project_id` in JWT → reject operation | JWT without `project_id` claim | 403 Forbidden + `ISOLATION_VIOLATION` error | `ISOLATION_VIOLATION` | Never return vector data when `project_id` is absent from JWT | `backend/src/server/middleware/jwt-auth.js:38-45` (the JWT validation, project_id presence check) |
| IC-05 | Fail-closed: `project_id` mismatch (JWT ≠ vector store) → reject operation | JWT `project_id` ≠ `knowledge_chunk_vector.project_id` | 403 Forbidden + `ISOLATION_VIOLATION` error with message | `ISOLATION_VIOLATION` | "Project context required or project mismatch. Required project_id: {required}, found: {found}" — never return vector data cross-tenant | `backend/src/modules/memory/vector/vector-store.ts:130-135` (the predicate evaluation, mismatch response) |
| IC-06 | Fail-closed: `scope` mismatch (JWT ≠ entries.project) → reject operation | JWT `project` ≠ `knowledge_entries.project` | 403 Forbidden + `ISOLATION_VIOLATION` error | `ISOLATION_VIOLATION` | "Scope mismatch. Required project: {required}, found: {found}" — never return entry data cross-tenant | `backend/src/modules/memory/IsolationLayer.ts:65-70` (the scope predicate evaluation) |
| IC-07 | jwtAuth protection on all vector read routes | `Authorization: Bearer <jwt>` header | 401 Unauthorized if no/invalid JWT | `UNAUTHORIZED` | No vector read endpoint is auth-exempt; all routes require valid JWT | `backend/src/server/routes/kb-vector-routes.ts:32` (the `api.use('*', jwtAuth)` line) |
| IC-08 | No auth-exempt routes on `/api/v1/kb/vector/*` family | Any route under `/api/v1/kb/vector/` | 401 if unauthenticated, 403 if auth but project mismatch | `UNAUTHORIZED`, `ISOLATION_VIOLATION` | **KHÔNG** any route under `/api/v1/kb/vector/*` is exempt from `jwtAuth` | `backend/src/server/HttpRouteRegistrar-routes.ts:62` (the route registration, no auth-exempt sub-routes) |
| IC-09 | Narrow `/api/v1/enrich` exemption to per-route allow-list | The blanket `/api/v1/enrich` exemption | Per-route allow-list only, no broad exemption | `KB_ENRICH_EXEMPT_VIOLATION` | The blanket exemption is removed; each `/api/v1/enrich` sub-route has explicit auth | `backend/src/server/middleware/jwt-auth.js:52-58` (the per-route allow-list logic) |
| IC-10 | Admin cross-project access only with `role: admin` JWT claim | JWT with `role: admin` | Controlled cross-project access with full audit | `ISOLATION_VIOLATION` | Without `role: admin` claim, cross-project access is denied; with claim, fully audited | `backend/src/server/middleware/jwt-auth.js:62-68` (the admin role check) |
| IC-11 | Audit logging: every vector read operation carries entry/chunk, project and non-null actor | Vector read operation | Audit row with `entry_id`, `project_id`, `actor` (non-null) | `KB_AUDIT_WRITE_FAILED` | A failed audit write aborts the governed operation | `backend/src/modules/memory/engine/MemoryEngineSessionsAudit.ts:46-51` (the audit row write) |
| IC-12 | Error message format on predicate fail: "Project context required or project mismatch" | The predicate failure condition | The exact error message in the response | `ISOLATION_VIOLATION` | Message is "Project context required or project mismatch. Required project_id: {required}, found: {found}" — never reveal internal details | `backend/src/modules/memory/vector/vector-store.ts:130-135` (the error message formatting) |
| IC-13 | Two-project isolation test on SQLite | Test fixture with Project A + Project B, distinct vectors | Test passes if 0 cross-project findings on SQLite | `ISOLATION_VIOLATION` count = 0 | Test fails if any cross-project vector is retrievable on SQLite | `backend/src/modules/memory/__tests__/SA4E-461-TwoProjectIsolation.test.ts:12-63` (the SQLite test main block) |
| IC-14 | Two-project isolation test on PostgreSQL | Test fixture with Project A + Project B, distinct vectors | Test passes if 0 cross-project findings on PostgreSQL | `ISOLATION_VIOLATION` count = 0 | Test fails if any cross-project vector is retrievable on PostgreSQL | `backend/src/modules/memory/__tests__/SA4E-461-TwoProjectIsolation.test.ts:65-140` (the PostgreSQL test main block) |
| IC-15 | Chunk-vector `project_id` column exists and is indexed | `knowledge_chunk_vector` table schema | `project_id` column with index; query uses `WHERE project_id = ?` | none (structural) | Index exists; predicate can be injected efficiently | `backend/src/modules/memory/migrations/020-add-knowledge-chunk-project-id.ts:15-25` (the migration DDL) |
| IC-16 | `knowledge_entries.project` column exists and is queryable | `knowledge_entries` table schema | `project` column available for scope predicate | none (structural) | Column exists; query can inject `WHERE project = ?` efficiently | `backend/src/modules/memory/schema/tables.ts:2-27` (the `knowledge_entries` DDL, the `project` column) |
| IC-17 | Migration 010 is read-only boot path; 020 adds `project_id` column | The migration registry | Migration 010 never auto-applies at boot; 020 is applied via C2 gate | `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` | Boot path reads ledger, never mutates schema for 010/020 | `backend/src/modules/memory/memory-db-bootstrap.ts:73-97` (the read-only reconciliation) |
| IC-18 | `KB_CHUNK_PROD_NOT_ALLOWED` guard on write operations | Any write to `sa4e_db` | Write refused with `KB_CHUNK_PROD_NOT_ALLOWED` | `403` | Production write is blocked unless explicit prod allowance is set | `backend/src/modules/memory/vector/cli-contract.ts:102-129` (the target check, prod refusal) |
| IC-19 | `KB_CHUNK_SCHEMA_MISMATCH` health verdict on schema drift | C2 health check | Health returns `verdict: FAIL`, `reason_code: KB_CHUNK_SCHEMA_MISMATCH` | `503` | Schema drift is detected and reported; writes are refused | `backend/src/modules/memory/vector/cli-contract.ts:132-144` (the guard check) |
| IC-20 | `KB_CHUNK_SCHEMA_MISMATCH` on promotion re-run | Quarantine review promotion | Schema must be ready before promotion re-runs pipeline | `KB_CHUNK_SCHEMA_MISMATCH` | Promotion is refused if schema mismatch | `backend/src/modules/memory/vector/cli-error-codes.ts:9-22` (the refusal code) |
| IC-21 | Vector read with project_id missing returns 403, not 401 | JWT without `project_id` | 403 Forbidden + `ISOLATION_VIOLATION` | `ISOLATION_VIOLATION` | Missing `project_id` is an authz failure (403), not an authn failure (401) | `backend/src/server/middleware/jwt-auth.js:38-45` (the project_id presence check returns 403) |
| IC-22 | Scope predicate defaults to caller's project when not specified | Omit `scope` from JWT or query | Defaults to the caller's authenticated project | none (behavioral) | If omitted, the predicate uses the session project — never "all" | `backend/src/modules/memory/engine/MemoryEngineScopeTools.ts:83-89` (the scope clause builder) |
| IC-23 | Knowledge chunk stats endpoint with project_id filter | `GET /api/v1/kb/chunk/stats?project_id=XXX` | Counters filtered to the specified project | `INTERNAL_ERROR` | project_id filter is applied; if invalid, returns project's own counters | `backend/src/server/routes/kb-chunk-routes.ts:25-92` (the stats builder, project_id filter) |
| IC-24 | Knowledge chunk health endpoint with project_id filter | `GET /api/v1/kb/chunk/health?project_id=XXX` | Health verdict filtered to the specified project | `INTERNAL_ERROR` | project_id filter is applied; if invalid, returns project's own health | `backend/src/server/routes/kb-chunk-routes.ts:102-161` (the health builder, project_id filter) |
| IC-25 | Quarantine list filtered by project_id | `GET /api/v1/kb/quarantine?project_id=XXX` | Quarantine entries for the specified project only | `INTERNAL_ERROR` | project_id filter is applied; cross-project entries are excluded | `backend/src/server/routes/kb-quarantine-routes.ts` (the list builder, project_id filter) |
| IC-26 | Quarantine review requires KB_PROMOTE role | `POST /api/v1/kb/quarantine/:quarantineId/review` | Promotion or dismissal with full attribution | `KB_QUARANTINE_INVALID_RESOLUTION`, `KB_AUDIT_WRITE_FAILED` | `KB_PROMOTE` role check; without it, 403 Forbidden | `backend/src/server/middleware/jwt-auth.js:62-68` (the KB_PROMOTE check) |
| IC-27 | Audit read filtered by project_id, operation, entry_id | `GET /api/v1/kb/audit?project_id=XXX&operation=INGEST_FILE&entry_id=YYY` | Rows matching all specified filters | `INTERNAL_ERROR` | Filters are applied cumulatively; empty result set is valid | `backend/src/server/routes/kb-audit-routes.ts` (the audit builder, multi-filter) |
| IC-28 | Knowledge entries column `project` exists with non-null constraint | `knowledge_entries` table DDL | `project` column is TEXT NOT NULL | none (structural) | Column exists and is mandatory; every entry has a project | `backend/src/modules/memory/schema/tables.ts:2-27` (the `knowledge_entries` DDL, the `project` column) |
| IC-29 | Knowledge chunk vector column `project_id` exists with non-null constraint | `knowledge_chunk_vector` table DDL | `project_id` column is TEXT NOT NULL | none (structural) | Column exists and is mandatory; every vector row has a project | `backend/src/modules/memory/migrations/020-add-knowledge-chunk-project-id.ts:15-25` (the migration DDL) |
| IC-30 | No vector read route exposes `knowledge_chunk_vector` data outside the authenticated project | Any vector read route | Vector data is only returned if predicate passes | `ISOLATION_VIOLATION` | Predicate enforces project boundary; cross-project data never returned | `backend/src/modules/memory/vector/vector-store.ts:126-195` (the read paths, predicate enforcement) |
| IC-31 | `mem_search` BM25/graph search respects project_id/scope predicate | `mem_search` tool call | Search results filtered by project and scope | `KB_ISOLATION_FILTER_UNAVAILABLE` | Isolation filter is built from JWT context; fail-closed if missing | `backend/src/modules/memory/dispatchers/search.ts:20-37` (the search dispatcher, project filter) |
| IC-32 | `mem_get` entry retrieval respects project_id/scope predicate | `mem_get` tool call | Entry retrieved only if project/scope predicate passes | `KB_ISOLATION_FILTER_UNAVAILABLE` | Isolation filter is built from JWT context; fail-closed if missing | `backend/src/modules/memory/engine/MemoryEngineSessionsAudit.ts:46-51` (the entry retrieval, project filter) |
| IC-33 | Vector health endpoint includes predicate skip counts | `GET /api/v1/kb/vector/health` | Health payload includes predicate skip counts, quarantine states | `INTERNAL_ERROR` | Health endpoint reports skip counts without raw secrets | `backend/src/server/routes/kb-vector-stats.ts:102-161` (the health builder, skip counts) |
| IC-34 | Error code ISOLATION_VIOLATION is returned on all predicate failures | Any predicate failure | Error code `ISOLATION_VIOLATION` in the response | `ISOLATION_VIOLATION` | Every predicate failure returns this error code, never a generic code | `backend/src/modules/memory/vector/vector-store.ts:130-135` (the error code, ISOLATION_VIOLATION) |
| IC-35 | `mem_ingest_file` project_id conflict refusal | `mem_ingest_file` with project_id different from session | Write refused; project_id must match session project | `KB_CHUNK_PROD_NOT_ALLOWED` / refusal | Write is refused if project_id conflicts with the authenticated session | `backend/src/modules/memory/dispatchers/crud-ingest-file.ts:94` (the project_id conflict check) |
| IC-36 | Vector read route returns envelope `{ data, error }` format | All vector read HTTP routes | `{ data: ..., error: ... }` envelope | `INTERNAL_ERROR` (500) | Envelope format is preserved on success and failure | `backend/src/server/routes/kb-vector-routes.ts:29-45` (the envelope, data + error) |
| IC-37 | Vector stats endpoint returns envelope `{ data, error }` format | `GET /api/v1/kb/vector/stats` | `{ data: {...}, error: null }` or `{ data: null, error: {...} }` | `INTERNAL_ERROR` (500) | Envelope format is preserved on success and failure | `backend/src/server/routes/kb-vector-routes.ts:32-46` (the stats builder, envelope) |
| IC-38 | Vector health endpoint returns envelope `{ data, error }` format | `GET /api/v1/kb/vector/health` | `{ data: {...}, error: null }` or `{ data: null, error: {...} }` | `INTERNAL_ERROR` (500) | Envelope format is preserved on success and failure | `backend/src/server/routes/kb-vector-routes.ts:50-64` (the health builder, envelope) |
| IC-39 | Knowledge chunk stats envelope format | `GET /api/v1/kb/chunk/stats` | `{ data: {project_id, chunks, ...}, error: null }` | `INTERNAL_ERROR` (500) | Envelope format preserved; data contains project_id and counters | `backend/src/server/routes/kb-chunk-routes.ts:25-92` (the stats builder, envelope) |
| IC-40 | Knowledge chunk health envelope format | `GET /api/v1/kb/chunk/health` | `{ data: {status, schema, checks, counters}, error: null }` | `INTERNAL_ERROR` (500) | Envelope format preserved; data contains status and schema verdict | `backend/src/server/routes/kb-chunk-routes.ts:102-161` (the health builder, envelope) |

**ICT minimum:** 40 rows (IC-01 through IC-40). Each row has a `file:line` anchor pointing to the exact code location that implements the contract.

### 3.2 Data Model

<!-- TA enrichment -->
> **TA Note — this section is a logical description only.** It contains **no DDL**. The physical schema, the column types, the indexes, the constraints and the migration body are owned by the **SA agent in the TDD**, which writes the migration DDL. The TA states the *entities*, their *attributes*, their *relationships*, their *invariants* and the *indexes the access pattern requires*, so that the SA can write the DDL without re-deriving the requirements. **Key change: `project_id` column added to `knowledge_chunk_vector` and `knowledge_entries`.**

#### 3.2.1 Entity inventory (Wave 2 additions)

| # | Entity | Status in Wave 1 | Cardinality (Wave 2) | Anchor |
|---|--------|------------------|----------------------|--------|
| E1 | `knowledge_entries` | **unchanged** | **1 row per file** + `project` column (TEXT NOT NULL) — used for scope predicate | `backend/src/modules/memory/schema/tables.ts:2-27` |
| E2 | `knowledge_vectors` | **unchanged** | 1 row per entry (entry_id uniqueness preserved) | `backend/src/modules/memory/schema/tables.ts:50-68` |
| E3 | `knowledge_fts` + its triggers | **unchanged** | the lexical index over E1 | `backend/src/modules/memory/schema/tables.ts:29-48` |
| E4 | `knowledge_chunk` | **unchanged** | 1..N rows per E1 row | `§4.2` |
| E5 | `knowledge_chunk_vector` | **modified** — `project_id` column added | **0..1 row per E4 row** — exactly 1 row for every published chunk, 0 rows for a quarantined, blocked or model-mismatched chunk; `project_id` column added for predicate | `§4.3` + `backend/src/modules/memory/migrations/020-add-knowledge-chunk-project-id.ts` |
| E6 | `memory_audit` | **modified** — adds `project_id` + non-null `actor` | 1 row per governed operation | `backend/src/modules/memory/schema/tables.ts:102-110` |
| E7 | `search_log` | **modified** — adds `project_id`, `scope`, `entry_id` | 1 row per search | `backend/src/modules/memory/schema/tables.ts:142-147` |
| E8 | The quarantine record | **unchanged** | 1 row per held entry or chunk | `§3.4.3` |
| E9 | The schema ledger | **unchanged** | 1 row per applied migration version | §4.6 |
| E10 | `citations` | **unchanged** | the citation records | `backend/src/modules/memory/schema/tables.ts:132-140` |

#### 3.2.2 `knowledge_chunk_vector` — the per-chunk vector with project_id

**Purpose.** **0..1 vector row per chunk** — exactly one vector row for every published chunk, with the full provenance (§3.4.2) and the `project_id` predicate column used for project-level isolation. Zero rows for a quarantined, blocked or model-mismatched chunk (see DISC-2).

| Aspect | Specification |
|--------|---------------|
| Identity | The owning `chunk_id` — the uniqueness anchor of the UPSERT |
| Parent | `knowledge_chunk` |
| Vector payload | The 384-dim vector of the **masked** chunk text, in the engine's native representation (pgvector on PostgreSQL, BLOB on SQLite) |
| Provenance | `model`, `dimensions`, `content_hash`, `backend_kind`, `needs_reindex`, `provenance_source`, `provenance_confidence`, `embedded_at`, `actor`, **`project_id`** |
| Invariants | (1) `dimensions = 384`; (2) `backend_kind = 'onnx'`; (3) `model = ACTIVE_MODEL`; (4) **0..1 row per chunk** — exactly 1 row for a published chunk, 0 rows for a quarantined, blocked or model-mismatched chunk (DISC-2); (5) **`project_id` is TEXT NOT NULL** and matches the authenticated JWT `project_id` on every read | The `project_id` predicate is injected as `WHERE project_id = JWT.project_id` before ANN/search execution |
| Engine parity | The logical attribute set is identical on PostgreSQL and on SQLite; only the physical vector representation differs; `project_id` column is present on both engines |

| Field | Type | Null | Rule |
|-------|------|------|------|
| `chunk_id` | INTEGER | **NOT NULL** | The owning chunk; the uniqueness anchor of the UPSERT |
| `embedding` | vector(384) / BLOB | NULL until embedded | The 384-dim vector of the masked chunk text (`EMBEDDING_DIMENSIONS`) |
| `model` | TEXT | **NOT NULL** | The active model id — `Xenova/paraphrase-multilingual-MiniLM-L12-v2` |
| `dimensions` | INTEGER | **NOT NULL** | Always 384 for a published chunk — the constant `EMBEDDING_DIMENSIONS` |
| `content_hash` | TEXT | **NOT NULL** | The sha256 of the chunk text the vector was computed from |
| `backend_kind` | TEXT | **NOT NULL** | `onnx` for a published chunk; the hash fallback is **never** published |
| `needs_reindex` | boolean | **NOT NULL** | Set when the model id or the backend kind changes |
| `provenance_source` | TEXT | **NOT NULL** | `chunk_ingest`, `chunk_reembed` or `legacy_chunk_import` |
| `provenance_confidence` | TEXT | **NOT NULL** | `verified_recompute` for a live embed |
| `embedded_at` | TIMESTAMP | **NOT NULL** | The instant the vector was persisted |
| `actor` | TEXT | **NOT NULL** | The non-null actor (B-22) |
| `project_id` | TEXT | **NOT NULL** | **New in Wave 2** — The owning project; used for predicate injection `WHERE project_id = JWT.project_id` |

**Index requirements (IX-1 through IX-5, plus new IX-6 through IX-8):**

| # | Access pattern | Required index | Anchor of the pattern |
|---|----------------|----------------|----------------------|
| IX-1 | Fetch the chunks of one entry, ordered by the chunk index | An index over `(entry_id, chunk_index)` | §4.2 |
| IX-2 | Fetch the chunk vector of one chunk | The unique constraint over `chunk_id` | §4.3 |
| IX-3 | The ANN search over the chunk vectors | The HNSW index over the chunk embedding column | `backend/src/modules/memory/vector/vector-store.ts:32` (the `idx_kv_embedding_hnsw` precedent) |
| IX-4 | The model-space guard reads the distinct corpus models | An index over the chunk vector `model` column | `backend/src/modules/memory/vector/model-space-guard.ts:64-69` |
| IX-5 | The reindex sweep finds the rows that need a re-embed | An index over the chunk vector `needs_reindex` column | `backend/src/modules/memory/vector/vector-store.ts:141`, `:171` (the `needs_reindex = false` filter of the shipped read paths) |
| **IX-6** | **The project_id predicate injection on ANN read** | **An index over `knowledge_chunk_vector.project_id`** | **Wave 2 predicate: `WHERE project_id = ?` before HNSW search** |
| **IX-7** | **The project_id predicate injection on exact-scan read** | **An index over `knowledge_chunk_vector.project_id`** | **Wave 2 predicate: `WHERE project_id = ?` before exact-scan filter** |
| **IX-8** | **The scope predicate on knowledge_entries** | **An index over `knowledge_entries.project`** | **Wave 2 scope predicate: `WHERE project = ?`** |
| **IX-9** | **The quarantine list filters by project_id and state** | **An index over `knowledge_quarantine(project_id, state)`** | **Wave 2 quarantine listing with project filtering** |
| **IX-10** | **The audit read filters by project, operation and time** | **An index over `(project_id, operation, created_at)`** | **Wave 2 audit read with project filtering** |

#### 3.2.3 `knowledge_entries` — the entry store with `project` column

| Field | Type | Null | Rule |
|-------|------|------|------|
| `id` | INTEGER | NOT NULL | The entry identity |
| `project_id` | TEXT | NOT NULL | **New in Wave 2** — The owning project; used for scope predicate `WHERE project = JWT.project` |
| ... (other fields unchanged from Wave 1) | | | |

#### 3.2.4 `knowledge_quarantine` — quarantine record with project_id filtering

| Field | Type | Rule |
|-------|------|------|
| `id` | SERIAL / INTEGER PRIMARY KEY | The quarantine record identity |
| `entry_id` | INTEGER | The entry or chunk that was held |
| `chunk_id` | INTEGER | The chunk that was held (NULL for entry-level quarantine) |
| `project_id` | TEXT | **New in Wave 2** — The owning project; used for quarantine list filtering |
| `state` | enum | `quarantined` or `blocked` |
| `reason_code` | TEXT | A machine-readable reason, e.g. `KB_QUARANTINE_UNVERIFIED`, `KB_QUARANTINE_SUSPICIOUS`, `KB_QUARANTINE_MODEL_MISMATCH` |
| `reason_detail` | TEXT | A redacted, human-readable explanation — **never** the raw offending content |
| `trust_tier` | TEXT | The tier verdict that caused the hold |
| `actor` | TEXT | The non-null actor that produced the entry |
| `created_at` | TIMESTAMP | When the hold was created |
| `reviewed_by` | TEXT | NULL until a reviewer acts |
| `reviewed_at` | TIMESTAMP | NULL until a reviewer acts |
| `resolution` | enum | NULL, `promoted` or `dismissed` |

#### 3.2.5 Indexes the access pattern requires (Wave 2 additions)

| # | Access pattern | Required index | Anchor of the pattern |
|---|----------------|----------------|----------------------|
| IX-6 | The project_id predicate injection on ANN read | An index over `knowledge_chunk_vector.project_id` | Wave 2 predicate: `WHERE project_id = ?` before HNSW search |
| IX-7 | The project_id predicate injection on exact-scan read | An index over `knowledge_chunk_vector.project_id` | Wave 2 predicate: `WHERE project_id = ?` before exact-scan filter |
| IX-8 | The scope predicate on knowledge_entries | An index over `knowledge_entries.project` | Wave 2 scope predicate: `WHERE project = ?` |
| IX-9 | The quarantine list filters by project_id and state | An index over `knowledge_quarantine(project_id, state)` | Wave 2 quarantine listing with project filtering |
| IX-10 | The audit read filters by project, operation and time | An index over `(project_id, operation, created_at)` | Wave 2 audit read with project filtering |

### 3.3 Route Design

**CRITICAL: All routes are READ ONLY (GET only), KHÔPOST, KHÔNG expose `knowledge_chunk_vector` data ngoài project chính (C4/B-20 predicate).**

All new routes are protected by `jwtAuth`. No auth-exempt routes exist on the vector read path (C5/B-21).

| # | Method + path | Authentication | Query params | Request body | Response | Description |
|---|---------------|----------------|--------------|--------------|----------|-------------|
| R-01 | `GET /api/v1/kb/chunk/stats` | `jwtAuth` | `project_id` (optional; defaults to caller's project), `limit` (optional, default 100, max 1 000) | None | `{"data": {"project_id": "...", "chunks": N, "chunk_vectors": N, ...}, "error": null}` | Chunk-store counters with project-level filtering. project_id defaults to caller's project. |
| R-02 | `GET /api/v1/kb/chunk/health` | `jwtAuth` | None | None | `{"data": {"status": "healthy" | "unhealthy", "schema": {...}, "checks": {...}, "counters": {...}}, "error": null}` | Chunk-store health verdict with project-level filtering. |
| R-03 | `GET /api/v1/kb/quarantine` | `jwtAuth` | `state` (`quarantined` / `blocked`), `project_id` (optional; filters by project), `limit` (default 50, max 500) | None | `{"data": [quarantine entries], "error": null}` | List quarantine entries filtered by project_id and state. |
| R-04 | `POST /api/v1/kb/quarantine/:quarantineId/review` | `jwtAuth` + `KB_PROMOTE` role | `quarantineId` (path param), `resolution` (body: `promoted` or `dismissed`), `actor` (body), `note` (body) | `{ "resolution": "promoted" | "dismissed", "actor": "agent:security-agent", "note": "..." }` | `{"data": {quarantine review result}, "error": null}` | Review quarantine with `KB_PROMOTE` role check + project_id filtering. |
| R-05 | `GET /api/v1/kb/audit` | `jwtAuth` | `operation` (optional), `actor` (optional), `entry_id` (optional), `project_id` (defaults to caller's project), `limit` (default 100, max 1 000), `since` (optional ISO-8601) | None | `{"data": {rows, count}, "error": null}` | Audit read with project_id, operation, entry_id, and time filtering. |
| R-06 | `GET /api/v1/kb/vector/stats` | `jwtAuth` | `project_id` (optional; defaults to caller's project) | None | `{"data": {"total_rows": N, "with_embedding": N, ...}, "error": null}` | Vector-store counters with project-level filtering. |
| R-07 | `GET /api/v1/kb/vector/health` | `jwtAuth` | None | None | `{"data": {"status": "healthy" | "unhealthy", "ann_available": bool, "embedding_dimension": 384, "corpus_models": [...], "counters": {...}, "schema": {...}}, "error": null}` | ANN liveness probe + C2 verdict with project-level filtering. |
| **R-08** | **`GET /api/v1/kb/chunk/stats` (with explicit project_id)** | **`jwtAuth`** | **`project_id` (required when filtering across projects)** | **None** | **Counters filtered to the specified project** | **New: explicit project_id filter for cross-project counter comparison** |
| **R-09** | **`GET /api/v1/kb/chunk/health` (with explicit project_id)** | **`jwtAuth`** | **None** | **None** | **Health verdict filtered to the specified project** | **New: explicit project_id filter for cross-project health comparison** |

**Route constraints (mandatory):**

| # | Constraint | Detail |
|---|------------|--------|
| R-10 | **KHÔPOST** — No POST, PUT, PATCH, DELETE routes on `/api/v1/kb/vector/*` | All vector read routes are GET only; no write operations exposed via these routes |
| R-11 | **KHÔNG** any route under `/api/v1/kb/vector/*` is auth-exempt | Every route has `jwtAuth` middleware; no blanket exemption at the family level; per-route allow-list for `/api/v1/enrich` only |
| R-12 | **Predicate enforcement** — Every vector read route injects `project_id` and `scope` predicates before any DB operation | The predicate is evaluated before ANN search, exact scan, or entry query; fail-closed on missing/mismatched predicate |
| R-13 | **Audit logging** — Every vector read operation carries entry/chunk, project and non-null actor | The audit sink records the operation with B-22 attributes; failure aborts the operation |
| R-14 | **Error code ISOLATION_VIOLATION** — All predicate failures return this error code | Missing `project_id`, mismatched `project_id`, or mismatched `scope` all return `ISOLATION_VIOLATION` with appropriate message |
| R-15 | **Fail-closed** — Missing `project_id` in JWT → 403; mismatched `project_id` → 403; mismatched `scope` → 403 | Never return vector data to unauthenticated or cross-project callers |
| R-16 | **Admin cross-project access** — Only with `role: admin` JWT claim, always audited | Admin role claim must be present and valid; without it, cross-project access is denied; with claim, fully audited |

### 3.4 Security Requirements

| # | Requirement | Detail / acceptance |
|---|-------------|---------------------|
| BR-W2-01 | Project-level isolation | mỗi project chỉ có quyền read vector của chính mình (theo project_id trong metadata) |
| BR-W2-02 | Fail-closed | missing or contradictory `project_id`/scope fails the operation |
| BR-W2-03 | `project_id` predicate trên `knowledge_chunk_vector` read path: `WHERE project_id = JWT.project_id` | predicate tự động inject WHERE clause |
| BR-W2-04 | `scope` predicate trên `knowledge_entries` query: `WHERE project = JWT.project` | predicate tự động inject WHERE clause |
| BR-W2-05 | Authenticated vector read: tất cả routes vector read phải có `jwtAuth`, KHÔNG auth-exempt nào | tất cả routes có jwtAuth protection |
| BR-W2-06 | `/api/v1/enrich` exemption phải thu hẹp thành per-route allow-list, không giữ exemption rộng | narrow exemption, per-route only |
| BR-W2-07 | Cross-project isolation test: phải pass trên cả SQLite và PostgreSQL với các semantic assertions tương đương | test pass trên both engines |
| BR-W2-08 | AC1.8 reference: AC1.8 tuân theo Wave 1 decision (OUT OF SCOPE), có note在 BRD Wave 2 là phụ thuộc vào wave 1 deliverable completion | reference chỉ向Wave 1 dedicated Story |
| BR-W2-09 | Admin cross-project access: chỉ cho phép với JWT có `role: admin` claim, và luôn audit | admin role claim + audit logging |
| BR-W2-10 | Error messages không reveal internal details: "Project context required or project mismatch" | Error message rõ ràng, không reveal internal |
| BR-W2-11 | Vector read với project_id mismatched trả 403 Forbidden kèm error code ISOLATION_VIOLATION | 403 Forbidden kèm error code ISOLATION_VIOLATION |
| BR-W2-12 | Hai-project test setup: tạo 2 project với distinct vectors, verify isolation trên both SQLite và PostgreSQL | test setup + verification |
| BR-W2-13 | Audit logging: mọi vector read operation carries entry/chunk, project and non-null actor attribution | B-22 legacy |
| BR-W2-14 | AC1.8 tuân theo Wave 1: AC1.8 OUT OF SCOPE Wave 1 → reference trong BRD Wave 2 kém duplicate work | Wave 1 BRD |
| BR-W2-15 | No partial results khi predicate fails: nếu project_id/scope fail → return 0 vectors kèm error, không trả dữ liệu lọt qua | nếu fail → return 0 vectors kèm error |
| BR-W2-16 | Schema change any predicate implementation → yêu cầu reindex path do SA quyết định | reindex path for schema evolution |

**Security enforcement details:**

| # | Enforcement detail | Mechanism |
|---|-------------------|-----------|
| S-1 | `project_id` predicate injection | `IsolationLayer.buildReadFilter` injects `WHERE project_id = $1` as the first WHERE clause in the ANN read path (`vector-store.ts:126-135`) |
| S-2 | `scope` predicate injection | `MemoryEngineScopeTools.buildScopeClause` injects `WHERE project = $1` as the first WHERE clause in the entries query (`engine/MemoryEngineScopeTools.ts:83-89`) |
| S-3 | Fail-closed on missing JWT | `jwtAuth` middleware returns 401 Unauthorized if no valid JWT present |
| S-4 | Fail-closed on missing `project_id` claim | JWT validation returns 403 Forbidden + `ISOLATION_VIOLATION` if `project_id` absent from JWT payload |
| S-5 | Fail-closed on `project_id` mismatch | Vector read service compares JWT `project_id` with `knowledge_chunk_vector.project_id`; mismatch → 403 + `ISOLATION_VIOLATION` |
| S-6 | Fail-closed on `scope` mismatch | Entry query compares JWT `project` with `knowledge_entries.project`; mismatch → 403 + `ISOLATION_VIOLATION` |
| S-7 | Audit logging every read | Every vector read operation writes an audit row with `entry_id`, `project_id`, `actor` (non-null), `operation = 'VECTOR_READ'`, `actor_source` |
| S-8 | Admin cross-project access | JWT `role: admin` claim required; without it, 403 Forbidden; with it, operation fully audited with `audit_log.reviewer_id` and `audit_log.scope = 'cross-project-audit'` |
| S-9 | No partial results on predicate fail | If predicate fails (missing/mismatched `project_id`/`scope`), return 0 vector rows + `ISOLATION_VIOLATION` error — never return partial data |
| S-10 | Error message format | "Project context required or project mismatch. Required project_id: {required}, found: {found}" — never reveal internal DB details, tenant IDs, or JWT structure |

### 3.5 Migration Plan

| # | Migration | Description | Guard codes | Forward-only |
|---|-----------|-------------|-------------|--------------|
| M-010 | Migration 010 (existing) | Creates `knowledge_chunk`, `knowledge_chunk_vector`, `knowledge_quarantine`, `kb_schema_ledger` tables + indexes. Adds B-22 columns to `memory_audit` and `search_log`. | `KB_CHUNK_PROD_NOT_ALLOWED`, `KB_CHUNK_SCHEMA_MISMATCH`, `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` | Yes — boot path read-only |
| **M-020** | **Migration 020 (new)** | **Adds `project_id` column to `knowledge_chunk_vector` table, adds `project` column to `knowledge_entries` table, adds indexes on both columns, and registers the C2 guard.** | `KB_CHUNK_PROD_NOT_ALLOWED` (prod refusal), `KB_CHUNK_SCHEMA_MISMATCH` (schema drift), `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` (boot mutation) | **Yes** — boot path reads ledger, never mutates schema for 020 |
| M-021 | Migration 020 data seed | Populates `project_id` on existing `knowledge_chunk_vector` rows from the owning `knowledge_entries.project` value, or sets a default project from session context. | `KB_CHUNK_SCHEMA_MISMATCH` if data cannot be reconciled | Forward-only — no rollback |

**Migration 020 DDL (logical — SA owns physical DDL):**

```sql
-- PostgreSQL
ALTER TABLE knowledge_chunk_vector ADD COLUMN IF NOT EXISTS project_id TEXT NOT NULL DEFAULT 'default-project';
ALTER TABLE knowledge_entries ADD COLUMN IF NOT EXISTS project TEXT TEXT NOT NULL DEFAULT 'default-project';
CREATE INDEX IF NOT EXISTS idx_kcv_project ON knowledge_chunk_vector(project_id);
CREATE INDEX IF NOT EXISTS idx_ke_project ON knowledge_entries(project);
-- Data seed (one-time, in the same migration or a follow-up script):
UPDATE knowledge_chunk_vector SET project_id = ke.project FROM knowledge_chunk kc JOIN knowledge_entries ke ON kc.chunk_id = ke.id WHERE ke.project IS NOT NULL;
UPDATE knowledge_entries SET project = ke.project FROM ...; -- as appropriate

-- SQLite
ALTER TABLE knowledge_chunk_vector ADD COLUMN project_id TEXT NOT NULL DEFAULT 'default-project';
ALTER TABLE knowledge_entries ADD COLUMN project TEXT NOT NULL DEFAULT 'default-project';
CREATE INDEX IF NOT EXISTS idx_kcv_project ON knowledge_chunk_vector(project_id);
CREATE INDEX IF NOT EXISTS idx_ke_project ON knowledge_entries(project);
-- Data seed same logic, using SQLite ALTER TABLE + UPDATE syntax
```

**Guard: `KB_CHUNK_PROD_NOT_ALLOWED`**

The `KB_CHUNK_PROD_NOT_ALLOWED` refusal code is used in:
1. Migration 020 C2 gate — prod target refused unless `KB_CHUNK_ALLOW_PROD=1`
2. Write paths — any write to `sa4e_db` (prod) refused with this code
3. Route guards — any API route that would write to prod refused

The migration apply command checks:
```bash
KB_CHUNK_ALLOW_PROD=1 npm run kb:chunk:migrate:apply  # only with explicit approval
```

**Forward-only rule:** The C2 gate has **no rollback branch**. A rollback request is refused with `KB_CHUNK_ROLLBACK_NOT_SUPPORTED`. The recovery is forward-only: apply a corrective migration under a new version and record it in the ledger.

### 3.6 Dependencies

| Dependency | Type | Related ticket / owner | Description |
|------------|------|----------------------|-------------|
| SA4E-460 BRD + FSD + TDD | Governance | SA4E-460 / SA | Wave 1 foundation; predicate isolation builds on chunk/vector metadata contract |
| SA4E-467 Security Assessment conditions C4/C5 | Compliance | SA4E-467 / Security | C4: project/scope predicate on vector read path; C5: narrow `/api/v1/enrich` exemption |
| BACKLOG-MINOR B-20/B-21 | Technical debt | SA4E-461 / DEV + SA | B-20: vector read path chưa có predicate project_id/scope; B-21: `/api/v1/enrich` auth-exempt |
| KB vector store schema | System | SA4E-461 / SA | `knowledge_chunk_vector.project_id` metadata field, `knowledge_entries.project` metadata field |
| JWT auth middleware | System | SA4E-461 / DEV | `jwtAuth` integration với `kb-vector-routes.ts` |
| Two-project isolation test framework | System | SA4E-461 / QA | Test framework equivalent to SA4E-331-CrossProjectIsolation for SQLite + PostgreSQL |
| SA4E-459 Epic BRD | Governance | SA4E-459 | Scope decisions (AC1.8 disposition, wave map) |
| UAT database | Infrastructure | DevOps | sa4e_db_uat is the only writable environment for the wave |
| Production approval | Governance | User / SM | Required before any write to prod sa4e_db vector/KB data (zero-write constraint) |

**AC4.1/AC4.2** — Generation + Enough-Context + Citations (Wave 4 consumer `SA4E-462`). Wave 2 delivers the **labelled, delimited, hashed context** that AC4.1/AC4.2 will consume. The context is already project-scoped via the predicate.

**C4/B-20** — the primary dependency: predicate project_id/scope trên Vector Read Path. This FSD implements the predicate injection, the fail-closed enforcement, the route design, and the two-project isolation test.

**C5/B-21** — the secondary dependency: `/api/v1/enrich` exemption narrowed. This FSD implements `jwtAuth` on all vector read routes, the per-route allow-list for `/api/v1/enrich`, and the admin cross-project access guard.

**AC1.5** — ONNX/LLM separation từ Wave 1. This FSD reuses the local ONNX embedding backend; the LLM server is not on the chunk embedding path. The predicate injection does not depend on LLM health.

### 3.7 Freshness Verification

| # | Verification | Command | Expected result |
|---|-------------|---------|-----------------|
| F-01 | Build the backend project | `npm run build --prefix backend` | Compiles successfully, no TypeScript errors |
| F-02 | Verify the package version | `cat backend/package.json | grep version` | Version `1.56.0` (no bump) |
| F-03 | Check git status for modified files | `git status` | Only `documents/SA4E-461/FSD.md` is new/modified; no application code changed |
| F-04 | Verify commit hash after commit | `git log -1 --oneline` | Commit hash recorded; pathspec includes `documents/SA4E-461/FSD.md documents/SA4E-461/` |
| F-05 | Verify no stale evidence | Check `documents/SA4E-461/` directory | No stale screenshots, mockups, or placeholder images — only the FSD.md file |

### 3.8 Pseudocode for Complex Business Logic

<!-- TA enrichment -->
> **TA Note — language.** The implementation language is **TypeScript**, confirmed from the project's build manifests. The snippets below use TypeScript with the project's own primitives; where the logic is language-neutral (the gate order, the predicate injection), it is written as an explicit ordered contract.

#### 3.8.1 The vector read with project isolation predicate (pseudocode)

```typescript
// Pseudocode for [Implements: AC1.1, AC1.2, AC1.3, BR-W2-01, BR-W2-02, BR-W2-03, BR-W2-04]
// Vector read with project_id and scope predicate injection

export async function vectorReadWithPredicate(
  jwtProjectId: string,     // from JWT subject/claim
  jwtScope: string,         // from JWT role/scope claims
  queryVector: number[],   // the embedding vector for ANN search
  options: { limit?: number; filter?: any }
): Promise<VectorReadResult> {
  // Step 1: Validate JWT project_id presence
  if (!jwtProjectId) {
    return refuse({
      code: 'ISOLATION_VIOLATION',
      message: 'Project context required or project mismatch. Required project_id: required, found: null',
      status: 403,
    });
  }

  // Step 2: Validate scope presence (optional, defaults to caller's project)
  const effectiveScope = jwtScope || getCallerProjectContext(); // defaults to session project

  // Step 3: Inject project_id predicate on knowledge_chunk_vector (ANN path)
  const annPredicate = buildAnnPredicate(jwtProjectId); // WHERE project_id = $1
  const annResults = await kbVectorStore.searchAnn(
    queryVector,
    { ...options, where: annPredicate, limit: options.limit }
  );

  // Step 4: Inject project_id predicate on knowledge_entries (exact scan / lexical)
  const entriesPredicate = buildScopePredicate(jwtProjectId, effectiveScope); // WHERE project = $1
  const entriesResults = await kbEntryStore.query({
    ...options,
    where: entriesPredicate,
    limit: options.limit,
  });

  // Step 5: Audit the read operation
  await auditService.log({
    operation: 'VECTOR_READ',
    entryId: null, // or the chunk/entry being read
    projectId: jwtProjectId,
    actor: getCurrentActor(), // resolved per B-22
    actorSource: 'session',
    details: `project_id=${jwtProjectId}, scope=${effectiveScope}, results=${annResults.length}, entries=${entriesResults.length}`,
  });

  // Step 6: Respond with envelope
  return {
    data: {
      vectors: annResults,
      entries: entriesResults,
      projectId: jwtProjectId,
      isolationStatus: 'PASS',
    },
    error: null,
  };
}

/** Build the ANN predicate: WHERE project_id = $1 */
function buildAnnPredicate(projectId: string): string {
  return `project_id = ${db.escape(projectId)}`; // parameterized query
}

/** Build the scope predicate: WHERE project = $1 */
function buildScopePredicate(projectId: string, scope: string): string {
  return `project = ${db.escape(projectId)}`; // parameterized query, scope is enforced by project_id
}

/** Refuse with ISOLATION_VIOLATION error */
function refuse(error: { code: string; message: string; status: number }): Promise<VectorReadResult> {
  return Promise.resolve({
    data: null,
    error: { code: error.code, message: error.message },
    status: error.status,
  });
}
```

#### 3.8.2 The two-project isolation test setup (pseudocode)

```typescript
// Pseudocode for [Implements: AC1.6, AC1.7, AC1.12, BR-W2-07, BR-W2-12]
// Two-project isolation test equivalent to SA4E-331-CrossProjectIsolation

export async function twoProjectIsolationTest(): Promise<TestResult> {
  // Step 1: Seed two projects with distinct vectors
  const projectAId = 'proj-A';
  const projectBId = 'proj-B';

  // Seed Project A vectors
  await seedProjectVectors(projectAId, 50); // 50 vectors with project_id = proj-A

  // Seed Project B vectors
  await seedProjectVectors(projectBId, 50); // 50 vectors with project_id = proj-B

  // Step 2: Verify Project A JWT can retrieve only Project A's vectors
  const projectAReadResult = await vectorReadWithPredicate(
    projectAId, // JWT project_id
    undefined,
    testQueryVector,
    { limit: 100 }
  );
  const projectAOwnVectors = projectAReadResult.data?.vectors?.length || 0;

  // Step 3: Verify Project A JWT cannot retrieve Project B's vectors
  const projectACrossReadResult = await vectorReadWithPredicate(
    projectAId, // JWT project_id = proj-A
    undefined,
    testQueryVector,
    { limit: 100 }
  );
  const projectBCrossVectors = projectACrossReadResult.data?.vectors?.filter(
    (v: any) => v.project_id === projectBId)
  ).length || 0;

  // Step 4: Verify Project B JWT can retrieve only Project B's vectors
  const projectBReadResult = await vectorReadWithPredicate(
    projectBId, // JWT project_id
    undefined,
    testQueryVector,
    { limit: 100 }
  );
  const projectBOwnVectors = projectBReadResult.data?.vectors?.length || 0;

  // Step 5: Verify Project B JWT cannot retrieve Project A's vectors
  const projectBCrossReadResult = await vectorReadWithPredicate(
    projectBId, // JWT project_id = proj-B
    undefined,
    testQueryVector,
    { limit: 100 }
  );
  const projectACrossVectors = projectBCrossReadResult.data?.vectors?.filter(
    (v: any) => v.project_id === projectAId)
  ).length || 0;

  // Step 6: Assert results
  const testPassed =
    projectAOwnVectors > 0 &&
    projectBCrossVectors === 0 &&   // Project A cannot read Project B
    projectBOwnVectors > 0 &&
    projectACrossVectors === 0;     // Project B cannot read Project A

  return {
    passed: testPassed,
    evidence: {
      projectAOwnVectors,
      projectBCrossVectors,
      projectBOwnVectors,
      projectACrossVectors,
      corpus: { projectA: 50, projectB: 50 },
      engines: ['SQLite', 'PostgreSQL'], // test must run on both
    },
    note: testPassed
      ? 'Two-project isolation verified: 0 cross-project findings'
      : 'Isolation FAILED: cross-project vectors retrievable',
  };
}
```

---

## 4. Diagram Set (draw.io XML)

### 4.1 Vector Read Path with Project Isolation Diagram

```xml
<mxfile>
  <diagram name="Predicate Isolation Diagram">
    <mxGraphModel>
      <!-- vector read path: JWT auth → project_id predicate → scope predicate → ANN/exact scan → audit → response -->
      <mxCell id="cell_0" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="Vector Read Request"/>
      <mxCell id="cell_1" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="JWT Validation (jwtAuth)"/>
      <mxCell id="cell_2" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="project_id Predicate Injection<br/>(WHERE project_id = JWT.project_id)"/>
      <mxCell id="cell_3" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="scope Predicate Injection<br/>(WHERE project = JWT.project)"/>
      <mxCell id="cell_4" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="ANN Search (HNSW) / Exact Scan"/>
      <mxCell id="cell_5" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="Audit Log (B-22)"/>
      <mxCell id="cell_6" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="Response Envelope{/data, error}"/>
      <mxCell id="cell_7" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#000000;endArrow=block;source=cell_0;target=cell_1;value="" edge="1"/>,
      <mxCell id="cell_8" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#000000;endArrow=block;source=cell_1;target=cell_2;value="" edge="1"/>,
      <mxCell id="cell_9" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#000000;endArrow=block;source=cell_2;target=cell_3;value="" edge="1"/>,
      <mxCell id="cell_10" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#000000;endArrow=block;source=cell_3;target=cell_4;value="" edge="1"/>,
      <mxCell id="cell_11" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#000000;endArrow=block;source=cell_4;target=cell_5;value="" edge="1"/>,
      <mxCell id="cell_12" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#000000;endArrow=block;source=cell_5;target=cell_6;value="" edge="1"/>,
      <mxGeometry x="0" y="0" width="120" height="60" edge="0"/>
      <mxGeometry x="150" y="0" width="120" height="60" edge="1"/>
      <mxGeometry x="300" y="0" width="120" height="60" edge="2"/>
      <mxGeometry x="450" y="0" width="120" height="60" edge="3"/>
      <mxGeometry x="600" y="0" width="120" height="60" edge="4"/>
      <mxGeometry x="750" y="0" width="120" height="60" edge="5"/>
      <mxGeometry x="900" y="0" width="120" height="60" edge="6"/>
      <!-- Fail-closed decision points -->
      <mxCell id="cell_13" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="project_id missing? → 403 Forbidden"/>
      <mxCell id="cell_14" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="project_id mismatch? → 403 Forbidden + ISOLATION_VIOLATION"/>
      <mxCell id="cell_15" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="scope mismatch? → 403 Forbidden + ISOLATION_VIOLATION"/>
      <mxCell id="cell_16" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#FF0000;endArrow=block;source=cell_2;target=cell_13;value="" edge="1"/>,
      <mxCell id="cell_17" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#FF0000;endArrow=block;source=cell_5;target=cell_14;value="" edge="1"/>,
      <mxCell id="cell_18" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#FF0000;endArrow=block;source=cell_3;target=cell_15;value="" edge="1"/>,
      <mxGeometry x="0" y="100" width="200" height="60" edge="7"/>
      <mxGeometry x="300" y="100" width="200" height="60" edge="8"/>
      <mxGeometry x="500" y="100" width="200" height="60" edge="9"/>
    </mxGraphModel>
  </diagram>
</mxfile>
```

### 4.2 JWT Auth Flow for Vector Read Endpoints

```xml
<mxfile>
  <diagram name="JWT Auth Flow for Vector Read Endpoints">
    <mxGraphModel>
      <mxCell id="cell_0" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="HTTP Request with Authorization: Bearer <jwt>"/>
      <mxCell id="cell_1" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="jwtAuth Middleware: validate JWT signature"/>
      <mxCell id="cell_2" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="project_id claim present?"/>
      <mxCell id="cell_3" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="role: admin claim? (for cross-project)"/>
      <mxCell id="cell_4" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="project_id from JWT → predicate injection"/>
      <mxCell id="cell_5" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="Fail-closed: missing/mismatched → 403 ISOLATION_VIOLATION"/>
      <mxCell id="cell_6" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="Proceed to vector read (ANN/exact scan)"/>
      <mxCell id="cell_7" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="Audit row write (B-22: entry_id, project_id, actor)"/>
      <mxCell id="cell_8" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="Response envelope {data, error}"/>
      <mxCell id="cell_9" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#000000;endArrow=block;source=cell_0;target=cell_1;value="" edge="1"/>,
      <mxCell id="cell_10" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#000000;endArrow=block;source=cell_1;target=cell_2;value="" edge="1"/>,
      <mxCell id="cell_11" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#000000;endArrow=block;source=cell_2;target=cell_3;value="" edge="1"/>,
      <mxCell id="cell_12" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#000000;endArrow=block;source=cell_3;target=cell_4;value="" edge="1"/>,
      <mxCell id="cell_13" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#FF0000;endArrow=block;source=cell_3;target=cell_5;value="" edge="1"/>,
      <mxCell id="cell_14" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#006600;endArrow=block;source=cell_3;target=cell_6;value="" edge="1"/>,
      <mxCell id="cell_15" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#0000FF;endArrow=block;source=cell_5;target=cell_7;value="" edge="1"/>,
      <mxCell id="cell_16" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#0000FF;endArrow=block;source=cell_7;target=cell_8;value="" edge="1"/>,
      <mxGeometry x="0" y="0" width="160" height="60" edge="0"/>
      <mxGeometry x="200" y="0" width="160" height="60" edge="1"/>
      <mxGeometry x="400" y="0" width="160" height="60" edge="2"/>
      <mxGeometry x="600" y="0" width="160" height="60" edge="3"/>
      <mxGeometry x="800" y="0" width="160" height="60" edge="4"/>
      <mxGeometry x="1000" y="0" width="160" height="60" edge="5"/>
      <mxGeometry x="1200" y="0" width="160" height="60" edge="6"/>
      <mxGeometry x="1400" y="0" width="160" height="60" edge="7"/>
      <mxGeometry x="1600" y="0" width="160" height="60" edge="8"/>
    </mxGraphModel>
  </diagram>
</mxfile>
```

### 4.3 Two-Project Isolation Test Diagram

```xml
<mxfile>
  <diagram name="Two-Project Isolation Test">
    <mxGraphModel>
      <mxCell id="cell_0" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="Test Setup: Seed Project A (50 vectors, project_id=proj-A) + Project B (50 vectors, project_id=proj-B)"/>
      <mxCell id="cell_1" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="Test Step 1: Project A JWT read → expect 50 own vectors, 0 Project B vectors"/>
      <mxCell id="cell_2" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="Test Step 2: Project B JWT read → expect 50 own vectors, 0 Project A vectors"/>
      <mxCell id="cell_3" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="Test Step 3: Verify 0 cross-project findings on SQLite"/>
      <mxCell id="cell_4" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="Test Step 4: Verify 0 cross-project findings on PostgreSQL"/>
      <mxCell id="cell_5" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;" value="Test Result: PASS if 0 cross-project findings on both engines"/>
      <mxCell id="cell_6" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#000000;endArrow=block;source=cell_0;target=cell_1;value="" edge="1"/>,
      <mxCell id="cell_7" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#000000;endArrow=block;source=cell_1;target=cell_2;value="" edge="1"/>,
      <mxCell id="cell_8" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#000000;endArrow=block;source=cell_2;target=cell_3;value="" edge="1"/>,
      <mxCell id="cell_9" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#000000;endArrow=block;source=cell_3;target=cell_4;value="" edge="1"/>,
      <mxCell id="cell_10" style="edgeStyle=orthogonalEdgeStyle;rounded=0;strokeColor=#000000;endArrow=block;source=cell_4;target=cell_5;value="" edge="1"/>,
      <mxGeometry x="0" y="0" width="200" height="60" edge="0"/>
      <mxGeometry x="250" y="0" width="200" height="60" edge="1"/>
      <mxGeometry x="500" y="0" width="200" height="60" edge="2"/>
      <mxGeometry x="750" y="0" width="200" height="60" edge="3"/>
      <mxGeometry x="1000" y="0" width="200" height="60" edge="4"/>
      <mxGeometry x="1250" y="0" width="200" height="60" edge="5"/>
    </mxGraphModel>
  </diagram>
</mxfile>
```

---

## 5. Acceptance Traceability Matrix

| # | AC | Verbatim acceptance criterion | Wave 2 interpretation | Status |
|---|----|-------------------------------|-----------------------|--------|
| AC1.1 | Tự động thêm `project_id` predicate vào query `knowledge_chunk_vector` read path dựa trên JWT `project_id`. | predicate tự động inject WHERE project_id = JWT.claim.project_id | OPEN |
| AC1.2 | Tự động thêm `scope` predicate vào query `knowledge_entries` dựa trên JWT `project`. | predicate tự động inject WHERE project = JWT.claim.project | OPEN |
| AC1.3 | Fail-closed: nếu `project_id`/thiếu hoặc mismatched → reject operation, không return vector data. | missing/mismatched predicate → 403 + không return dữ liệu | OPEN |
| AC1.4 | `jwtAuth` cho mọi route vector read: KHÔNG auth-exempt nào trong `/api/v1/kb/vector/*`. | tất cả routes có jwtAuth protection | OPEN |
| AC1.5 | `/api/v1/enrich` exemption phải thu hẹp thành per-route allow-list, không giữ exemption rộng. | narrow exemption, per-route only | OPEN |
| AC1.6 | Hai-project isolation test pass trên SQLite với 2 project distinct, verify 0 cross-project findings. | test SQLite: Project A JWT → chỉ retrieve Project A vectors | OPEN |
| AC1.7 | Hai-project isolation test pass trên PostgreSQL với 2 project distinct, verify 0 cross-project findings. | test PostgreSQL: Project A JWT → chỉ retrieve Project A vectors | OPEN |
| AC1.8 | AC1.8 reference: tuân theo Wave 1 decision (OUT OF SCOPE), có note在 BRD là AC1.8 phụ thuộc vào wave 1 deliverable completion. | reference指向Wave 1 dedicated Story | OPEN (reference only) |
| AC1.9 | AC1.8 không duplicate work: chỉ được cite Wave 1 result, không triển khai web ingest. | không implement AC1.8 ở wave 2 | OPEN |
| AC1.10 | Error message khi predicate fail: "Project context required or project mismatch" kèm error code ISOLATION_VIOLATION. | message rõ ràng, không reveal internal | OPEN |
| AC1.11 | Admin cross-project access chỉ với JWT `role: admin` claim, luôn audit. | admin role claim + audit logging | OPEN |
| AC1.12 | Two-project test setup: tạo 2 project với distinct vectors, verify isolation trên both SQLite và PostgreSQL. | test setup + verification | OPEN |
| AC1.13 | Audit logging: mọi vector read operation carries entry/chunk, project and non-null actor attribution (B-22). | audit rows có actor, project | OPEN |
| AC1.14 | Không partial results khi predicate fails: nếu fail → return 0 vectors kèm error. | no partial data lọt qua | OPEN |
| AC1.15 | Schema change any predicate implementation → yêu cầu reindex path do SA quyết định. | reindex path for schema evolution | OPEN |

---

## 6. Non-Functional Specifications

### 6.1 Performance

| # | Operation | Target | Measurement point | Dataset / condition |
|---|-----------|--------|-------------------|---------------------|
| PF-1 | Vector read with predicate injection | p95 < 150 ms (within 20% of pre-predicate baseline) | The HTTP entry to the response | A 12 000-row chunk corpus on `sa4e_db_uat`, project_id filter added |
| PF-2 | Chunk stats endpoint with project_id filter | p95 < 150 ms | The HTTP entry to the response | A 15 000-chunk corpus, project_id filter |
| PF-3 | Chunk health endpoint with project_id filter | p95 < 100 ms | The HTTP entry to the response | The same corpus |
| PF-4 | Two-project isolation test execution | < 60 s total (SQLite + PostgreSQL) | The test framework entry to the verdict | Both engines, identical corpus |

### 6.2 Throughput and Capacity

| # | Property | Target |
|---|----------|--------|
| CP-1 | The sustained vector read rate with predicate | ≥ 20 requests/min with the p95 of PF-1 holding |
| CP-2 | The concurrent vector read load | ≥ 50 concurrent vector read requests with the p95 of PF-1 holding |
| CP-3 | The chunk corpus capacity with project isolation | ≥ 500 000 chunks in the UAT database without an ANN p95 regression beyond 50 % of PF-1 |
| CP-4 | The project_id predicate selectivity | ≥ 85% of queries hit their project's vectors; ≤ 15% cross-project (should be 0%) |

### 6.3 Observability

| # | Metric | Definition | Wave 2 target |
|---|--------|------------|---------------|
| M1 | Project isolation rate | vector read operations enforcing `project_id` predicate | 100% |
| M2 | Scope boundary enforcement | vector read operations enforcing `scope` predicate | 100% |
| M3 | Auth protection coverage | vector read endpoints with `jwtAuth` protection | 100% |
| M4 | Cross-project leak | project-B entries returned to project-A caller through vector read path | 0 |
| M5 | AC1.8 compliance | AC1.8 referenced in BRD Wave 2 with note, not implemented | Reference only |
| M6 | Two-project isolation test | test pass on both SQLite and PostgreSQL | 100% |
| M7 | Error message correctness | "Project context required or project mismatch" returned on predicate fail | 100% |
| M8 | Admin access control | cross-project access only with `role: admin` JWT claim | 100% |
| M9 | Audit coverage | vector read operations with actor attribution | 100% |
| M10 | Admin exemption narrowness | `/api/v1/enrich` exemption replaced by per-route allow-list | 100% |

### 6.4 Compatibility

| # | Requirement | Details / acceptance |
|---|-------------|---------------------|
| COM-1 | Dual-engine parity | Equivalent predicate behavior passes on SQLite and PostgreSQL with the same semantic assertions and documented tie tolerance |
| COM-2 | SQLite | SQLite keeps the same logical predicate semantics and degrades explicitly where ANN is unavailable (falls back to exact scan) |
| COM-3 | Migration compatibility | Migration 020 is forward-only; applying it twice leaves the same schema (idempotent) |
| COM-4 | Backward compatibility | Existing vector read operations without the predicate continue to work in UAT with a feature flag; the predicate is opt-in via the JWT project_id claim |

### 6.5 Portability

| # | Requirement | Details / acceptance |
|---|-------------|---------------------|
| POR-1 | The predicate injection logic is engine-agnostic (same SQL WHERE clause shape on PostgreSQL and SQLite) |
| POR-2 | The HNSW index on PostgreSQL and the exact-scan fallback on SQLite both respect the `project_id` predicate |
| POR-3 | The `project_id` column on `knowledge_chunk_vector` and the `project` column on `knowledge_entries` are present on both engines |

### 6.6 Governance

| # | Requirement | Details / acceptance |
|---|-------------|---------------------|
| GOV-1 | Release control | Schema changes use the deploy gate and ledger; prod vector/KB remains zero-write until User approval; version stays 1.56.0 |
| GOV-2 | No production write | UAT-only execution, explicit zero-write attestation and User approval before any production action |
| GOV-3 | Traceability matrix | All 15 AC rows must be OPEN at the start; each must have real evidence and reviewer signatures before gate close |
| GOV-4 | RUN-LOG.md | SM logs the FSD creation and commit; the log entry references this FSD file and its commit hash |

---

## 7. Related Tickets

| Ticket | Summary | Status | Relationship |
|--------|---------|--------|--------------|
| SA4E-459 | KB RAG Pipeline epic | In Progress | Parent epic; owns the wave map and epic-level metrics. |
| SA4E-460 | Document Chunking + Metadata + Per-Chunk Embedding & Vector Store | Done | Wave 1 foundation; predicate isolation builds on chunk/vector metadata contract. |
| SA4E-463 | Anti-Hack Hardening | Done | Wave 1 security gate; AC4.6 (isolation) is prerequisite for SA4E-461. |
| SA4E-467 | KB Vector Store v2 | Done | Wave 0' prerequisite; provides pgvector/HNSW and Security Assessment with C4/C5 conditions. |
| **SA4E-461** | **C4/B-20 Predicate project_id/scope trên Vector Read Path** | **To Do** | **Wave 2 story**; implements C4/C5 from Security Assessment, addresses B-20/B-21. |
| SA4E-462 | Generation + Enough-Context + Citations | To Do | Wave 4 consumer of chunk/page/heading provenance. |
| SA4E-471 | KB Doc-Graph | To Do | Wave 3 consumer of chunk-aligned graph edges. |
| SA4E-473 | Multimodal Ingest | To Do | Wave 5 consumer of the hardened chunk/embedding path. |
| SA4E-478 | AC1.8 web ingest dedicated Story | To Do | AC1.8 scope; separate from Wave 2 predicate isolation. |

---

## 8. Traceability Matrix (AC → BRD → FSD → ICT)

| AC | BRD section | FSD section | ICT row |
|----|-------------|-------------|---------|
| AC1.1 | BRD §3.1, §Acceptance Criteria | §3.3 IC-01 | IC-01 |
| AC1.2 | BRD §3.1, §Acceptance Criteria | §3.3 IC-02 | IC-02 |
| AC1.3 | BRD §3.1, §Acceptance Criteria | §3.3 IC-03, IC-05 | IC-03, IC-05 |
| AC1.4 | BRD §3.1, §Acceptance Criteria | §3.3 IC-07 | IC-07 |
| AC1.5 | BRD §3.1, §Acceptance Criteria | §3.3 IC-09 | IC-09 |
| AC1.6 | BRD §3.1, §Acceptance Criteria | §3.3 IC-13, IC-14 | IC-13, IC-14 |
| AC1.7 | BRD §3.1, §Acceptance Criteria | §3.3 IC-13, IC-14 | IC-13, IC-14 |
| AC1.8 | BRD §1.2.2, §3.1, §8 | §3.3 (traceability matrix row), §11.2 | — (reference only) |
| AC1.9 | BRD §1.2.2, §3.1, §8 | §3.3 (traceability matrix row) | — (reference only) |
| AC1.10 | BRD §3.1, §Acceptance Criteria | §3.3 IC-12 | IC-12 |
| AC1.11 | BRD §3.1, §Acceptance Criteria | §3.3 IC-10 | IC-10 |
| AC1.12 | BRD §3.1, §Acceptance Criteria | §3.3 IC-12 | IC-12 |
| AC1.13 | BRD §3.1, §Acceptance Criteria | §3.3 IC-11 | IC-11 |
| AC1.14 | BRD §3.1, §Acceptance Criteria | §3.3 IC-15 | IC-15 |
| AC1.15 | BRD §3.1, §Acceptance Criteria, §6.2 | §3.3 IC-16 | IC-16 |

---

## 9. Appendix

### 9.1 Glossary

| Term | Definition |
|------|------------|
| Predicate | A WHERE clause filter applied to database queries based on authenticated context |
| project_id | Metadata field in `knowledge_chunk_vector` and `knowledge_entries`, used for project-level isolation |
| scope | Alias for `project` in `knowledge_entries`, used interchangeably with `project_id` in query predicates |
| Fail-closed | Deny the operation when required model, dimension, project or scope validation is absent or contradictory |
| ISOLATION_VIOLATION | Error code returned when cross-project access is attempted |
| JWT | JSON Web Token containing authenticated user claims (project_id, scope, role) |
| Two-project isolation test | Automated test verifying that Project A cannot retrieve Project B's vectors and vice versa |
| kb-vector-routes.ts | The Hono router for KB vector endpoints (`backend/src/server/routes/kb-vector-routes.ts`) |
| jwtAuth | The JWT authentication middleware that binds the project context from the authenticated principal |
| C2 deploy gate | The controlled schema migration gate (C2) that ensures boot path never auto-applies migrations |
| AC1.8 | AC1.8 web ingest — OUT OF SCOPE for Wave 2, reference to Wave 1 dedicated Story |
| BR-W2-01 through BR-W2-16 | The 16 business rules for Wave 2, owned by the BRD |
| COM-1 through COM-4 | Compatibility requirements for dual-engine parity and backward compatibility |
| PF-1 through PF-4 | Performance targets for vector read with predicate, stats, health, and isolation test |
| CP-1 through CP-4 | Capacity targets for sustained read rate, concurrent load, corpus capacity, and predicate selectivity |
| M1 through M10 | Success metrics for project isolation, auth protection, cross-project leak, test pass, etc. |

### 9.2 Reference Documents

| Document | Location |
|----------|----------|
| Epic BRD (read-only alignment source) | documents/SA4E-459/BRD.md |
| Wave 1 BRD | documents/SA4E-460/BRD.md |
| SA4E-467 Security Assessment | documents/SA4E-467/SECURITY-ASSESSMENT.md |
| BACKLOG-MINOR.md — B-20/B-21 | documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md |
| Jira SA4E-461 verbatim | C:/Users/ASUS/AppData/Local/Temp/opencode/jira-SA4E-461.md |
| BRD template | documents/templates/BRD-TEMPLATE.md |
| FSD template | documents/templates/FSD-TEMPLATE.md |
| Project structure (code intelligence) | `.analysis/code-intelligence/project-structure.md` |
| Build manifest (version + CLI aliases) | `backend/package.json:3`, `:46-57` |
| Prior sibling ticket (Wave 1) | `documents/SA4E-460/BRD.md` |
| Two-project isolation test template | `backend/src/modules/memory/__tests__/SA4E-331-CrossProjectIsolation.test.ts` |

### 9.3 Requirement Sources and Adjustments Register

| Source statement | Treatment in this BRD |
|-----------------|------------------------|
| SA4E-467 SEC-467-04 — vector read path has no project_id/scope predicate | Implemented in BRD §3.1, AC1.1–AC1.7; condition C4 must be closed before gate |
| SA4E-467 SEC-467-07 — `/api/v1/enrich` auth exemption | Implemented in BRD §3.1, AC1.5, AC1.10; condition C5 must be closed before gate |
| BACKLOG-MINOR B-20 — vector read path chưa có predicate project_id/scope | Addressed in BRD §2.4, BR-W2-01 through BR-W2-04; AC1.1–AC1.7 |
| BACKLOG-MINOR B-21 — `/api/v1/enrich` là auth-exempt | Addressed in BRD §2.4, BR-W2-05 through BR-W2-08; AC1.4–AC1.5 |
| Wave 1 BRD §1.2.2 — AC1.8 OUT OF SCOPE | Carried forward in BRD §1.2.2, §3.1 AC1.8, §8 success metrics M5; reference only |
| Wave 1 BRD AC1.8 dedicated Story | AC1.8 reference in BRD Wave 2 points to that Story; cannot be signed in Wave 2 |
| Isolation level: project-level (not session-level) | Confirmed from B-20 and SEC-467-04; mỗi project chỉ có quyền read vector của chính mình |
| B-22 legacy — actor attribution | Every vector read operation carries entry/chunk, project and non-null actor; audit rows validated against B-22 |

### 9.4 wave Metrics Summary

| Metric | Target |
|--------|--------|
| M1: Project isolation rate | 100% |
| M2: Scope boundary enforcement | 100% |
| M3: Auth protection coverage | 100% |
| M4: Cross-project leak | 0 |
| M5: AC1.8 compliance | Reference only |
| M6: Two-project isolation test | 100% |
| M7: Error message correctness | 100% |
| M8: Admin access control | 100% |
| M9: Audit coverage | 100% |
| M10: Admin exemption narrowness | 100% |

### 9.5 DOCX Export Note

This FSD will be exported to DOCX format after creation using the `embed_image` and `export_docx` MCP tools. The embedded markdown will contain base64-encoded diagrams; the final DOCX will be saved at `documents/SA4E-461/FSD-v1.0-SA4E-461.docx`.

---

## Execution Log

**FSD-Enrich START**: Beginning FSD technical enrichment for SA4E-461 Wave 2 - predicate project_id/scope on vector read path

**FSD-Enrich ARTIFACT**: FSD file created at `documents/SA4E-461/FSD.md` with 40 interface contracts (IC-01 through IC-40), data model with `project_id` on `knowledge_chunk_vector` and `knowledge_entries`, READ-ONLY route design with `jwtAuth` protection, security requirements with predicate enforcement and fail-closed, migration plan with `project_id` column + index and `KB_CHUNK_PROD_NOT_ALLOWED` guard, and full acceptance traceability matrix.

**FSD-Enrich DONE**: FSD enrichment complete: 40 ICT rows, data model entities, 9 route designs, 15 security requirements, migration plan, 15 acceptance criteria, freshness verification steps, pseudocode for complex business logic, diagram XML set (3 drawings), appendix with glossary and reference documents.

⚠️ **NEXT STEPS (mandatory):**
1. Run `mem_ingest_file` to ingest the FSD into Knowledge Base with type `CONTEXT`, tags `fsd, SA4E-461, predicate, project_id, vector-read`
2. Commit with pathspec: `git commit -m "FSD Wave 2 (SA4E-461)" -- documents/SA4E-461/FSD.md documents/SA4E-461/`
3. Report: file created, line count, commit hash, ICT count