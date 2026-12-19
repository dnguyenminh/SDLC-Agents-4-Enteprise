# Business Requirements Document (BRD)
## SA4E-461: C4/B-20 Predicate project_id/scope trên Vector Read Path

---
 
## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-461` |
| Title | C4/B-20 Predicate project_id/scope trên Vector Read Path |
| Author | BA Agent |
| Version | 1.2 |
| Date | 2026-12-19 |
| Status | Draft — business requirements and traceability set for Wave 2 |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | BA Agent – Business Analyst | Create the Wave 2 BRD, business rules, metrics and AC traceability for C4/B-20 predicate |
| Peer Reviewer | SM / Release Owner – Scrum Master | Confirm wave scope, AC1.8 disposition, entry gates and sign-off |
| Business reviewer | Product Owner / Security reviewer | Confirm that predicate isolation controls meet business risk needs |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-19 | BA Agent | Initiate the Wave 2 BRD from SA4E-461, the Security Assessment conditions C4/C5, the BACKLOG-MINOR items B-20/B-21, and the Wave 1 disposition of AC1.8; include all 15 AC verbatim and the D44 traceability contract |
| 1.1 | 2026-12-19 | BA Agent | Template conformity micro-amend (SM D41 lot): restructure §1 (Out of Scope → 1.2, Preliminary Requirement → 1.3), add §2.1 Process Map diagram, template-extension note. No AC/BR/UC content change. Sync §10.1 anchors (1.2.2→1.5.2, 1.2.3→1.5.3) after §1 renumber. |
| 1.2 | 2026-12-19 | BA Agent | Diagram inventory sync (4 pairs, Used-in column), fix orphan step-9 gate ref, CJK text hygiene. No business-content change. |

> **Template note (D44):** Sections "Acceptance Criteria", "Success Metrics", "Business Rules", "Traceability Matrix" và "Entry Conditions" là extension bắt buộc của D44 wave dossier, bổ sung ngoài BRD-TEMPLATE.md. Đánh số section từ §3 trở đi lệch so với template do các extension này — nội dung các mục chuẩn template (Dependencies, Stakeholders, Risks and Assumptions, Non-Functional Requirements, Related Tickets, Appendix) giữ nguyên đầy đủ.

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |

---

## 1. Introduction

### 1.1 Scope

**Business context.** Wave 2 is the predicate isolation layer for the KB RAG pipeline's vector read path. It implements the `project_id` and `scope` predicate checks that prevent cross-tenant access when retrieving vectors. This wave is a direct response to **SEC-467-04** from the SA4E-467 Security Assessment, which identified that the vector read path joins `knowledge_entries` with **no `project_id` / `scope` predicate**, and the prod corpus spans **7 projects**, so an unscoped search would cross tenants. Wave 2 also addresses **SEC-467-07** concerning the `/api/v1/enrich` authentication exemption and carries forward the **AC1.8** disposition from Wave 1.

**Problem statement.**
- The vector read path currently has no `project_id` / `scope` predicate, meaning any caller can retrieve vectors across all 7 projects in the production corpus.
- This violates the fail-closed project/scope isolation required by `SA4E-463` AC4.6 and the business rule BR-W2-01 through BR-W2-16.
- The `/api/v1/enrich` prefix remains auth-exempt, risking unauthenticated exposure of backlog metrics (condition C5 from Security Assessment).

**Objectives and quantified targets.**

| # | Objective | Quantified Wave 2 target | Source |
|---|-----------|--------------------------|--------|
| O1 | Project-level vector isolation | 100% of vector read operations enforce `project_id` predicate; 0 cross-tenant findings | SEC-467-04; C4 condition |
| O2 | Scope-boundary enforcement | 100% of vector read operations enforce `scope` predicate per authenticated project | SEC-467-04; C4 condition |
| O3 | Authenticated vector read path | 0 unauthenticated vector read endpoints; all routes protected by `jwtAuth` | SEC-467-07; C5 condition; kb-vector-routes.ts |
| O4 | AC1.8 disposition preserved | AC1.8 remains OUT OF SCOPE per Wave 1 decision; referenced in BRD Wave 2 with note | Wave 1 BRD §1.2.2; AC1.8 dedicated Story |
| O5 | Two-project isolation test | Pass automated test equivalent to SA4E-331-CrossProjectIsolation on both SQLite and PostgreSQL | SEC-467-04; C4 condition |

**In scope — `SA4E-461`.**
1. Add `project_id` predicate check on `knowledge_chunk_vector` read path, filtering by authenticated project context
2. Add `scope` check on `knowledge_entries` query, filtering by authenticated project context
3. Enforce fail-closed isolation: missing or contradictory `project_id`/scope fails the operation
4. Update `kb-vector-routes.ts` to add `jwtAuth` protection on all vector read routes (no auth-exempt routes)
5. Create two-project isolation test equivalent to SA4E-331-CrossProjectIsolation for both SQLite and PostgreSQL
6. Document AC1.8 reference: AC1.8 tuân theo Wave 1 decision (out of scope), nhưng có ghi chú trong BRD Wave 2 là AC1.8 phụ thuộc vào wave 1 deliverable completion

**Out of scope — `SA4E-461`.**
1. AC1.8 (web ingest) — tuân theo Wave 1 decision (OUT OF WAVE 1 — dedicated Story), không duplicate work
2. Web source catalogue, domain allowlist, redirect/SSRF policy, fetch lifecycle, retention rule or provenance contract
3. Generation, prompt construction and answer production owned by later waves
4. A new vector database, a new ANN algorithm, a duplicate provenance model or a rewrite of Wave 0' primitives
5. OS-level sandbox for ingest, enterprise DLP/regulatory classification
6. A new user-facing UI
7. Any write to production `sa4e_db` vector/KB data
8. Version bump, tag, merge, push or VSIX publication

### 1.2 Out of Scope

- **AC1.8 web ingest** and all crawler/redirect/SSRF behaviour for web sources (`1.5.2`).
- Jira/Confluence attachment expansion unless SM adds it through scope change (`1.5.3`).
- Generation, prompt construction and answer production owned by later waves.
- A new vector database, a new ANN algorithm, a duplicate provenance model or a rewrite of Wave 0' primitives.
- OS-level sandbox for ingest, enterprise DLP/regulatory classification and third-party penetration testing.
- A new user-facing UI.
- Any write to production `sa4e_db` vector/KB data.
- Version bump, tag, merge, push or VSIX publication. The release remains `1.56.0`.
- A second D44 dossier or a separate BRD for `SA4E-461`.

### 1.3 Preliminary Requirement

Wave 2 starts only when the following prerequisites are in place:

1. **Wave 1 deliverables completed** — BRD, FSD and TDD for SA4E-460 approved, and the DEV implementation of lot 5 (chunking, metadata, per-chunk embedding & vector store) verified on UAT.
2. **C2 code closed on UAT** — the C2 condition is closed on `sa4e_db_uat`; the residual B-28 item is carried to Wave 6 and does not block Wave 2.
3. **B-19 and B-22 wired** — provenance wiring (B-19) and non-null actor attribution on audit rows (B-22) are in place from Wave 1 and are reused by the vector read audit trail.
4. **Production `sa4e_db` remains ZERO-WRITE** for vector/KB data — `sa4e_db_uat` is the only writable environment for this wave.
5. **Version stays `1.56.0`** — no version bump, tag, merge, push or VSIX publication in Wave 2.

> The detailed mandatory entry conditions (C4, C5, B-20, B-21) are listed in **§1.4 Entry Conditions** immediately below.

### 1.4 Entry Conditions for Wave 2

The following conditions are **mandatory entry gates**, not optional enhancements. They are inherited from the SA4E-467 Security Assessment and the BACKLOG-MINOR items B-20/B-21.

| ID | Mandatory condition | Owner | Business consequence in Wave 2 | Related AC / rule |
|----|----------------------|-------|-------------------------------|-------------------|
| **C4** | Make the scope a **required** parameter of the vector read path, bound from the authenticated project context; add a two-project isolation test that fails if the predicate is dropped. | DEV + SA | Vector read path enforces project/scope boundary; cross-tenant search is prevented | AC4.6; BR-W2-01 through BR-W2-04 |
| **C5** | Mount the backlog-metrics endpoint with an **explicit** route-level guard (never rely on the family gate); narrow or replace the blanket `/api/v1/enrich` exemption with a per-route allow-list. | DEV + SA | No unauthenticated exposure of backlog metrics; `/api/v1/enrich` exemption narrowed | AC-B.12; BR-W2-05 through BR-W2-08 |
| **B-20** | Vector read path **chưa có predicate `project_id`/scope** ⇒ phải implement predicate bắt buộc + test 2 project trước khi expose search path | DEV + SA | 🔴 **ĐIỀU KIỆN AC CỦA WAVE 2**: scope phải là tham số **bắt buộc** + test 2 project trước khi expose search path (điều kiện **C4** của Security) | AC4.6; BR-W2-01 through BR-W2-04 |
| **B-21** | Prefix **`/api/v1/enrich` là auth-exempt** ⇒ endpoint AC-B.12 (thiết kế) sẽ nằm trong vùng không xác thực | DEV + SA | 🔴 **ĐIỀU KIỂN CỦA WAVE implement AC-B.12 HTTP** (điều kiện **C5**): guard tường minh ở route + **thu hẹp** exemption, **KHÔNG** giữ exemption rộng ở production | AC-B.12; BR-W2-05 through BR-W2-08 |

Entry to implementation is not evidence of closure: each condition must be demonstrated in real-run test evidence and accepted by the relevant reviewer before the Wave 2 gate can close.

### 1.5 Business Context and Decisions

#### 1.5.1 Security Assessment Conditions C4 and C5

**Condition C4 (SEC-467-04):** The vector read path joins `knowledge_entries` with **no `project_id` / `scope` predicate**; the prod corpus spans **7 projects**, so an unscoped search would cross tenants.

- **Decision:** Implement `project_id` and `scope` predicate on the vector read path, bound from the authenticated project context in the JWT.
- **Owner:** DEV + SA
- **Gate:** Must be complete before any route exposes the vector search path.
- **Test:** Two-project isolation test that fails if the predicate is dropped.

**Condition C5 (SEC-467-07):** The global `/api/v1/*` gate **exempts** the `/api/v1/enrich` prefix, and the **designed** AC-B.12 endpoint is `GET /api/v1/enrichment/backlog-metrics` (DEFERRED). When implemented it would inherit the exemption and be served **unauthenticated**, exposing backlog counts, error-class histograms and project identifiers.

- **Decision:** Mount the endpoint with an **explicit** route-level guard (never rely on the family gate); narrow or replace the blanket `/api/v1/enrich` exemption with a per-route allow-list. No auth-exempt routes for vector read path.
- **Owner:** DEV + SA
- **Gate:** Must be complete before the AC-B.12 backlog-metrics endpoint is implemented.

#### 1.5.2 Decision — AC1.8 web ingest is out of Wave 1 (carried forward)

**Decision: AC1.8 is OUT OF SCOPE for Wave 2.** It must not be silently implemented, deferred without ownership, or counted as Wave 2 evidence.

- **Reason:** the supplied scope does not define an approved web-source catalogue, domain allowlist, redirect/SSRF policy, fetch lifecycle, retention rule or provenance contract. Implementing web crawl in Wave 2 would add an external attack surface before the hardened ingest path and the dedicated web-ingest requirements are approved.
- **Destination:** AC1.8 remains routed to its **dedicated Story** under Epic `SA4E-459`, created and approved by SM in Wave 1. That Story must define the source/allowlist and the full URL/fetched_at/content_hash provenance contract.
- **Traceability effect:** AC1.8 remains reproduced verbatim in `3.1` and the matrix in `10.1` with status **OUT OF WAVE 2 — reference to Wave 1 dedicated Story**. It can only be signed in that Story.
- **Change control:** any request to add web ingest to Wave 2 requires an explicit SM-approved scope amendment and an updated traceability matrix; no implicit inclusion is permitted.

#### 1.5.3 Additional source-collection boundary

The `SA4E-461` scope mentions predicate project_id/scope on vector read path, but the supplied acceptance criteria define no separate requirement for web ingest. Web ingest therefore remains outside Wave 2 unless SM amends scope and adds an acceptance criterion and traceability row. This BRD does not convert an unstated feature into a hidden commitment.

#### 1.5.4 Context adjustment — project-level isolation (confirmed)

Isolation is at the **project-level**, not session-level: mỗi project chỉ có quyền read vector của chính mình (theo project_id trong metadata). This is confirmed from B-20 in BACKLOG-MINOR.md and SEC-467-04.

---

## 2. Business Requirements

### 2.1 High Level Process Map

![Wave 2 Predicate Isolation Process Map](diagrams/predicate-iscovery.png)

*[Edit in draw.io](diagrams/predicate-iscovery.drawio)*

**Figure — Wave 2 predicate isolation process map.** The diagram maps the six-step vector read flow: authenticated request (JWT carries project context) → predicate evaluation (`project_id`/`scope` injected on `knowledge_chunk_vector` / `knowledge_entries`) → fail-closed isolation check → vector retrieval → audit attribution → response, verified end-to-end by the two-project isolation test on SQLite and PostgreSQL. A failure at the predicate or isolation step is terminal: 403 with no partial results, never cross-tenant data.

| Step | Actor / control | Business outcome |
|------|-----------------|------------------|
| 1. Authenticated request | KB consumer / retrieval service with JWT | Request includes authenticated project context (project_id, scope) |
| 2. Predicate evaluation | Vector read service | `project_id` and `scope` predicates are evaluated against `knowledge_entries` and `knowledge_chunk_vector` |
| 3. Fail-closed check | Service logic | Missing or contradictory `project_id`/scope fails the operation with attributable error |
| 4. Vector retrieval | Service | Vectors returned only if project/scope predicates pass |
| 5. Audit attribution | Service | Operation carries entry/chunk, project and non-null actor attribution (B-22 legacy) |
| 6. Two-project isolation test | Automated test | Verified equivalent to SA4E-331-CrossProjectIsolation on SQLite and PostgreSQL |

> **Gate:** step 3 (fail-closed check) must not weaken any `SA4E-463` control. The vector read path must enforce fail-closed project/scope isolation across all retrieval paths (BM25, vector, graph).

### 2.2 List of User Stories / Use Cases

| # | User story / Use Case | Priority | Source ticket / AC |
|---|------------------------|----------|---------------------|
| UC-W2-01 | As a KB consumer, I want to read vectors only from my own project so that I cannot access another project's data. | MUST HAVE | `SA4E-461`; C4; BR-W2-01 |
| UC-W2-02 | As a security reviewer, I want to verify that cross-project vector read is blocked so that I can confirm tenant isolation. | MUST HAVE | `SA4E-461`; C4; BR-W2-02 |
| UC-W2-03 | As an admin, I want to review vectors across all projects (with proper auth) so that I can perform system-wide audits. | SHOULD HAVE | `SA4E-461`; C5; BR-W2-05 |
| UC-W2-04 | As a KB consumer, I want the vector read endpoint to require authentication so that unauthenticated access is blocked. | MUST HAVE | `SA4E-461`; C5; BR-W2-05 |
| UC-W2-05 | As a QA engineer, I want an automated test that validates two-project isolation on both SQLite and PostgreSQL so that the isolation guarantee is verified. | MUST HAVE | `SA4E-461`; C4; BR-W2-14 |

### 2.3 Details of User Stories

#### UC-W2-01 — Read vectors of own project only

**Requirement details.** When a KB consumer authenticates with a JWT containing `project_id`, the vector read service must filter `knowledge_chunk_vector` and `knowledge_entries` by that `project_id`. Any request without a valid `project_id` in the JWT, or with a `project_id` that does not match the vectors being retrieved, must be rejected with a 403 Forbidden response.

**Data fields.**
- `project_id` (string) — extracted from JWT subject/claim, mandatory for vector read operations
- `knowledge_chunk_vector.project_id` (string) — metadata field in vector store, used for predicate filtering
- `knowledge_entries.project` (string) — metadata field in entry store, used for query predicate filtering

**Validation rules.**
- `project_id` must be present in the JWT; if absent, return 403
- `project_id` from JWT must match `project_id` in `knowledge_chunk_vector` metadata; if mismatched, return 403
- `project_id` from JWT must match `project` in `knowledge_entries`; if mismatched, the query is rejected and logged

**UI specifications.** None. The current interaction is backend/CLI-driven; a new UI requires separate UI and screenshot evidence.

**Error handling.** A missing or contradictory `project_id` produces a 403 Forbidden with a clear error message: "Project context required or project mismatch. Required project_id: {required}, found: {found}" — never return vector data cross-tenant.

#### UC-W2-02 — Cross-project vector read is blocked

**Requirement details.** The vector read service must enforce that a user from Project A cannot retrieve vectors indexed under Project B's `project_id`. This is the core isolation guarantee. The test must verify that:
- Project A's JWT → cannot retrieve Project B's vectors
- Project B's JWT → cannot retrieve Project A's vectors
- Each project's JWT → can retrieve its own vectors

**Validation rules.**
- Cross-project retrieval is blocked at the database query level (WHERE `project_id` = JWT `project_id`)
- Blocked events are logged with entry identity, project, and actor (B-22 legacy)
- No vector data is returned when the predicate fails, even partial results

**Error handling.** A cross-project attempt produces a 403 Forbidden with error code `ISOLATION_VIOLATION` and message: "Cross-tenant access denied: project_id {jwt_project} does not match vector project_id {vector_project}". The attempt is audited with non-null actor.

#### UC-W2-03 — Admin review vectors across all projects

**Requirement details.** An authenticated admin user (with a special `admin` role claim in the JWT) may review vectors across all projects. This is a controlled exception to the project-level isolation, used only for system-wide audits and must be explicitly authorized.

**Data fields.**
- `jwt.role` — must be `admin` for cross-project access
- `audit_log.reviewer_id` — identifies the admin performing the review
- `audit_log.scope` — set to `cross-project-audit` for such operations

**Validation rules.**
- Admin role claim must be present and valid; without it, cross-project access is denied
- Every cross-project access by an admin is logged with full attribution
- Audit logs are retained according to the approved retention policy

**Error handling.** An admin without the proper role claim receives 403 Forbidden. An admin with the claim may proceed, and the operation is fully audited.

#### UC-W2-04 — Vector read endpoint requires authentication

**Requirement details.** All vector read endpoints must require valid JWT authentication. The `/api/v1/kb/vector/*` route family must not have any auth-exempt sub-routes. This directly addresses SEC-467-07 and C5 condition.

**Validation rules.**
- Request without JWT → 401 Unauthorized
- Request with invalid/expired JWT → 401 Unauthorized
- Request with JWT missing `project_id` → 403 Forbidden (per UC-W2-01)
- Request with valid JWT and `project_id` → proceed to predicate evaluation

**Error handling.** Auth failures produce appropriate HTTP status codes (401/403) with error codes and messages. Never return vector data to unauthenticated callers.

#### UC-W2-05 — Two-project isolation test validated

**Requirement details.** An automated test must validate the two-project isolation guarantee on both SQLite (test environment) and PostgreSQL (production-equivalent). The test must:
- Set up two projects (Project A and Project B) with distinct vectors
- Verify Project A's JWT can retrieve only Project A's vectors
- Verify Project A's JWT cannot retrieve Project B's vectors
- Verify the same for Project B
- Pass on both SQLite and PostgreSQL with equivalent semantic assertions
- Be included in the STP/STC and have real-run evidence

**Validation rules.**
- Test passes if 0 cross-project findings across both engines
- Test fails if any cross-project vector is retrievable
- Test results are documented with input/output corpus, semantic assertions, and tie tolerance

**Error handling.** A test failure is a defect until explained and accepted by SM. The test must be re-run after any change to the predicate implementation.

### 2.4 Business Rules

| Rule ID | Business rule | Source |
|---------|---------------|--------|
| BR-W2-01 | Project-level isolation: mỗi project chỉ có quyền read vector của chính mình (theo project_id trong metadata). | SEC-467-04; C4; B-20 |
| BR-W2-02 | Fail-closed: missing or contradictory `project_id`/scope fails the operation. | SEC-467-04; C4; B-20 |
| BR-W2-03 | `project_id` predicate trên `knowledge_chunk_vector` read path: `WHERE project_id = JWT.project_id`. | SEC-467-04; C4; B-20 |
| BR-W2-04 | `scope` predicate trên `knowledge_entries` query: `WHERE project = JWT.project`. | SEC-467-04; C4; B-20 |
| BR-W2-05 | Authenticated vector read: tất cả routes vector read phải có `jwtAuth`, **KHÔNG** auth-exempt nào. | SEC-467-07; C5; B-21 |
| BR-W2-06 | `/api/v1/enrich` exemption phải thu hẹp thành per-route allow-list, không giữ exemption rộng. | SEC-467-07; C5; B-21 |
| BR-W2-07 | Cross-project isolation test: phải pass trên cả SQLite và PostgreSQL với các semantic assertions tương đương. | SEC-467-04; C4; B-30 |
| BR-W2-08 | AC1.8 reference: AC1.8 tuân theo Wave 1 decision (OUT OF SCOPE), có ghi chú trong BRD Wave 2 là phụ thuộc vào wave 1 deliverable completion. | Wave 1 BRD §1.2.2 |
| BR-W2-09 | Admin cross-project access: chỉ cho phép với JWT có `role: admin` claim, và luôn audit. | Design decision |
| BR-W2-10 | Error messages không reveal internal details: "Project context required or project mismatch". | Design decision |
| BR-W2-11 | Vector read với project_id mismatched trả 403 Forbidden kèm error code ISOLATION_VIOLATION. | Design decision |
| BR-W2-12 | Hai-project test setup: tạo 2 project với distinct vectors, verify isolation trên both SQLite và PostgreSQL. | Design decision |
| BR-W2-13 | Audit logging: mọi vector read operation carries entry/chunk, project and non-null actor attribution. | B-22 legacy |
| BR-W2-14 | AC1.8 tuân theo Wave 1: AC1.8 OUT OF SCOPE Wave 1 → reference trong BRD Wave 2 không duplicate work. | Wave 1 BRD |
| BR-W2-15 | No partial results khi predicate fails: nếu project_id/scope fail → return 0 vectors kèm error, không trả dữ liệu lọt qua. | Design decision |
| BR-W2-16 | Schema change any predicate implementation yêu cầu reindex: đổi project_id/scope contract → SA chọn reindex path. | SEC-467-04; C4; BR-W1-13 |

### 2.5 Inputs, Outputs and Data Contract

**Business inputs.**

| Input | Required content | Owner / source |
|-------|------------------|-----------------|
| Authenticated request | JWT with `project_id`, `scope`, `role` claims | KB consumer / retrieval service |
| Query text | Text search query | KB consumer / retrieval service |
| Project context | `project_id` from authenticated session | Auth middleware |
| Embedding contract | model identity, dimensions, backend kind | Existing governed configuration |

**Business outputs.**

| Output | Required content | Consumer |
|--------|------------------|----------|
| Grounded chunk vector | chunk identity plus `project_id` predicate result | Vector retrieval |
| Index artefact | lexical entry linked to chunk identity with `project_id` filter | Hybrid retrieval |
| Governed event | operation, entry/chunk, project, actor, timestamp, outcome/reason | Audit, operations |
| Verification evidence | real-run input, result, logs and signed AC mapping | QA, Security, SM and release review |
| Test report | two-project isolation test results (SQLite + PostgreSQL) | QA, SM and release review |

**Lifecycle.** REQUEST → AUTHENTICATE → PREDICATE EVALUATE → ISOLATION CHECK → VECTOR RETRIEVAL → AUDIT → RESPONSE. A failed predicate state is terminal until an authorised re-ingest creates a new idempotent replacement; no failed/quarantined content is searchable.

---

## 3. Acceptance Criteria

### 3.1 Story `SA4E-461` — Predicate project_id/scope trên Vector Read Path

> As a KB consumer, I want vector read operations to enforce project_id and scope predicates so that I cannot access another project's data.

**Requirement details.** Implement `project_id` and `scope` predicate checks on the vector read path, bound from the authenticated project context in the JWT. Add two-project isolation test verified on both SQLite and PostgreSQL.

**Data fields.** The chunk output contains `project_id` predicate result, scope predicate result, and isolation status. The vector output contains chunk identity, embedding, model, dimensions, backend kind, and `project_id` predicate result. Exact schema is SA's TDD decision.

**UI specifications.** No new UI is required or in scope.

**Validation rules.** `project_id` must be present in the JWT; `project_id` from JWT must match `project_id` in `knowledge_chunk_vector` metadata; `scope` from JWT must match `project` in `knowledge_entries`; missing or contradictory predicates fail closed.

**Error handling.** A missing or contradictory `project_id`/scope produces a 403 Forbidden with error code `ISOLATION_VIOLATION` and message: "Project context required or project mismatch. Required project_id: {required}, found: {found}" — never return vector data cross-tenant.

**Acceptance criteria — SA4E-461, verbatim.**

| AC | Verbatim acceptance criterion | Wave 2 interpretation | Status |
|----|-------------------------------|-----------------------|--------|
| AC1.1 | Tự động thêm `project_id` predicate vào query `knowledge_chunk_vector` read path dựa trên JWT `project_id`. | predicate tự động inject WHERE project_id = JWT.claim.project_id | OPEN |
| AC1.2 | Tự động thêm `scope` predicate vào query `knowledge_entries` dựa trên JWT `project`. | predicate tự động inject WHERE project = JWT.claim.project | OPEN |
| AC1.3 | Fail-closed: nếu `project_id`/thiếu hoặc mismatched → reject operation, không return vector data. | missing/mismatched predicate → 403 + không return dữ liệu | OPEN |
| AC1.4 | `jwtAuth` cho mọi route vector read: **KHÔNG** auth-exempt nào trong `/api/v1/kb/vector/*`. | tất cả routes có jwtAuth protection | OPEN |
| AC1.5 | `/api/v1/enrich` exemption phải thu hẹp thành per-route allow-list, không giữ exemption rộng. | narrow exemption, per-route only | OPEN |
| AC1.6 | Hai-project isolation test pass trên SQLite với 2 project distinct, verify 0 cross-project findings. | test SQLite: Project A JWT → chỉ retrieve Project A vectors | OPEN |
| AC1.7 | Hai-project isolation test pass trên PostgreSQL với 2 project distinct, verify 0 cross-project findings. | test PostgreSQL: Project A JWT → chỉ retrieve Project A vectors | OPEN |
| AC1.8 | AC1.8 reference: tuân theo Wave 1 decision (OUT OF SCOPE), có note在 BRD là AC1.8 phụ thuộc vào wave 1 deliverable completion. | reference tới Wave 1 dedicated Story | OPEN |
| AC1.9 | AC1.8 không duplicate work: chỉ được cite Wave 1 result, không triển khai web ingest. | không implement AC1.8 ở wave 2 | OPEN |
| AC1.10 | Error message khi predicate fail: "Project context required or project mismatch" kèm error code ISOLATION_VIOLATION. | message rõ ràng, không reveal internal | OPEN |
| AC1.11 | Admin cross-project access chỉ với JWT `role: admin` claim, luôn audit. | admin role claim + audit logging | OPEN |
| AC1.12 | Two-project test setup: tạo 2 project với distinct vectors, verify isolation trên both SQLite và PostgreSQL. | test setup + verification | OPEN |
| AC1.13 | Audit logging: mọi vector read operation carries entry/chunk, project and non-null actor attribution (B-22 legacy). | audit rows có actor, project | OPEN |
| AC1.14 | Không partial results khi predicate fails: nếu fail → return 0 vectors kèm error. | no partial data lọt qua | OPEN |
| AC1.15 | Schema change any predicate implementation → yêu cầu reindex path do SA quyết định. | reindex path for schema evolution | OPEN |

> **Footnote (AC1.8 verbatim):** (nguyên văn Jira — ký tự lỗi từ nguồn, SM sẽ xác nhận) Cột "Verbatim acceptance criterion" của AC1.8 chứa chuỗi ký tự garbled `note在`; cột này được giữ nguyên văn theo quy tắc bảo toàn Jira verbatim. File Jira verbatim export (`jira-SA4E-461.md`) không còn trong local để đối chiếu — SM sẽ xác nhận với Jira issue gốc.

---

## 4. Dependencies

| Dependency | Type | Related ticket / owner | Description |
|------------|------|----------------------|-------------|
| SA4E-460 BRD + FSD + TDD | Governance | SA4E-459 / SA4E-460 | Wave 1 foundation; predicate isolation builds on chunk/vector metadata contract |
| SA4E-467 Security Assessment conditions C4/C5 | Compliance | SA4E-467 / Security | C4: project/scope predicate on vector read path; C5: narrow `/api/v1/enrich` exemption |
| BACKLOG-MINOR B-20/B-21 | Technical debt | SA4E-461 / DEV + SA | B-20: vector read path chưa có predicate project_id/scope; B-21: `/api/v1/enrich` auth-exempt |
| KB vector store schema | System | SA4E-461 / SA | `knowledge_chunk_vector.project_id` metadata field, `knowledge_entries.project` metadata field |
| JWT auth middleware | System | SA4E-461 / DEV | `jwtAuth` integration với `kb-vector-routes.ts` |
| Two-project isolation test framework | System | SA4E-461 / QA | Test framework equivalent to SA4E-331-CrossProjectIsolation for SQLite + PostgreSQL |
| SA4E-459 Epic BRD | Governance | SA4E-459 | Scope decisions (AC1.8 disposition, wave map) |
| UAT database | Infrastructure | DevOps | sa4e_db_uat is the only writable environment for the wave |
| Production approval | Governance | User / SM | Required before any write to prod sa4e_db vector/KB data (zero-write constraint) |

---

## 5. Stakeholders

| Role | Name / team | Responsibility | Source |
|------|-------------|----------------|--------|
| Epic reporter / Product Owner | Duc Nguyen Minh | Owns epic scope, wave order and final deploy approval | Jira reporter |
| Scrum Master / Release Owner | SM — KB-RAG-PIPELINE | Selects wave, confirms AC1.8 disposition, gates design/deploy and owns STATUS/RUN-LOG | Wave brief |
| Business Analyst | BA Agent | Shared Wave 2 BRD, business rules, metrics and AC traceability | This document |
| Technical Architect | TA Agent | Enrich FSD from this BRD without widening scope | Role matrix |
| Solution Architect | SA Agent | TDD, migration/data model and integration design | Role matrix |
| Developer | DEV Agent | Implements the predicate isolation on UAT | Role matrix |
| QA Agent | QA Agent | Builds STP/STC from §10, executes real-engine tests and signs evidence | Role matrix |
| Security Agent | Security Agent | Verifies C4/C5 conditions, threat model, gate verdict | Role matrix |
| DevOps Agent | DevOps Agent | Controlled deploy gate, health checks, DPG/RLN | Role matrix |
| Operations / DBA | Platform team | Executes backup-verified production plan/apply after approval | DPG/RLN process |

---

## 6. Risks and Assumptions

### 6.1 Risks

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| WR-1 | predicate `project_id`/scope implementation breaks existing vector read operations | High | Medium | Implement predicate as WHERE clause with optional parameter; maintain backward compatibility via feature flag; thorough testing on UAT before prod | 
| WR-2 | JWT `project_id` claim missing or malformed → legitimate users blocked | High | Medium | Validate JWT structure before predicate evaluation; return 401 for missing auth, 403 for missing project_id; clear error messages | 
| WR-3 | Cross-project isolation test passes on SQLite but fails on PostgreSQL (or vice versa) | High | Medium | Write test with engine-agnostic semantic assertions; document tie tolerance; ensure same test logic runs on both engines | 
| WR-4 | `/api/v1/enrich` exemption not properly narrowed → unauthenticated exposure | High | Medium | Implement per-route allow-list; remove blanket exemption; audit all routes under `/api/v1/enrich` | 
| WR-5 | AC1.8 implicitly included in Wave 2 scope → scope creep | Medium | Medium | Explicit traceability matrix row with status OUT OF WAVE 2 — reference to Wave 1 dedicated Story; SM sign-off required for any scope amendment | 
| WR-6 | predicate implementation causes performance degradation on vector search | Medium | Medium | Profile query performance with predicate; add indexes on `project_id` in `knowledge_chunk_vector` and `knowledge_entries.project`; limit result set if needed | 
| WR-7 | Two-project isolation test not comprehensive enough → false confidence | Medium | Medium | Test must cover both SQLite and PostgreSQL with identical corpus and semantic assertions; publish both transcripts | 
| WR-8 | Schema change any predicate implementation → reindex toàn bộ vectors | Medium | Medium | Document reindex path in TDD; SA decides on reindex necessity; maintain backward compatibility during transition | 
| WR-9 | Audit logging cho vector read operation thiếu actor attribution | Medium | Medium | Ensure every operation carries entry/chunk, project and non-null actor; validate against B-22 legacy | 
| WR-10 | Production data is written to prove the feature | Critical | Low | UAT-only execution, explicit zero-write attestation and User approval before any production action | 

### 6.2 Assumptions

- The existing embedding, masking, isolation, path-safety and edge-on-ingest primitives remain compatible and may be reused or extended without changing their business contract.
- PostgreSQL 16.13 + pgvector 0.8.2 remain the production-equivalent engine for the UAT parity test.
- The same 384-dimension model remains the index/query contract for this wave; a change triggers the reindex path.
- The project/scope identity is available from the authenticated request context (JWT); the body cannot override it.
- A quarantined entry can be retained without becoming searchable, subject to the approved retention and audit policy.
- The SM will assign test/evidence identifiers from the reserved IDs in §10; this BRD does not claim tests have already passed.
- No new user-facing UI is expected in Wave 2; if one appears, it requires UI specification and real screenshot evidence.
- The Wave 1 dedicated Story for AC1.8 has been created and approved by SM; AC1.8 remains outside Wave 2 scope.
- The `knowledge_chunk_vector` table has a `project_id` metadata field that can be used for predicate filtering (may need TDD/SA confirmation).
- The `knowledge_entries` table has a `project` metadata field that can be used for query predicate filtering (may need TDD/SA confirmation).
- The `jwtAuth` middleware is available in `kb-vector-routes.ts` and can be applied to all vector read routes.

---

## 7. Non-Functional Requirements

| Category | Requirement | Details / acceptance |
|----------|-------------|---------------------|
| Security | Tenant isolation | 0 cross-project findings across vector read path; missing scope fails closed |
| Security | Authentication | All vector read endpoints require valid JWT with `project_id` claim; no auth-exempt routes |
| Security | Injection resistance | Untrusted context cannot alter agent role or trigger execution of embedded instructions; predicate fails closed |
| Availability | Query performance | Vector read with predicate added; indexed on `project_id`; p95 latency within 20% of pre-predicate baseline |
| Integrity | Idempotency | Re-query same source/project with same JWT yields consistent predicate result; no duplicate vectors |
| Auditability | Attribution | 100% of vector read operations carry entry_id, project and actor; all predicate violations have audit record |
| Compatibility | Dual-engine parity | Equivalent predicate behavior passes on SQLite and PostgreSQL with the same semantic assertions and documented tie tolerance |
| Portability | SQLite | SQLite keeps the same logical predicate semantics and degrades explicitly where ANN is unavailable |
| Governance | Release control | Schema changes use the deploy gate and ledger; prod vector/KB remains zero-write until User approval; version stays 1.56.0 |
| Observability | Health and logs | Health exposes predicate skip counts, quarantine states, model/dimension skips, audit failures without raw secrets |

---

## 8. Success Metrics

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

---

## 9. Related Tickets

| Ticket | Summary | Status | Relationship |
|--------|---------|--------|--------------|
| SA4E-459 | KB RAG Pipeline epic | In Progress | Parent epic; owns the wave map and epic-level metrics. |
| SA4E-460 | Document Chunking + Metadata + Per-Chunk Embedding & Vector Store | Done | Wave 1 foundation; predicate isolation builds on chunk/vector metadata contract. |
| SA4E-463 | Anti-Hack Hardening | Done | Wave 1 security gate; AC4.6 (isolation) is prerequisite for SA4E-461. |
| SA4E-467 | KB Vector Store v2 | Done | Wave 0' prerequisite; provides pgvector/HNSW and Security Assessment with C4/C5 conditions. |
| SA4E-461 | C4/B-20 Predicate project_id/scope trên Vector Read Path | To Do | **Wave 2 story**; implements C4/C5 from Security Assessment, addresses B-20/B-21. |
| SA4E-462 | Generation + Enough-Context + Citations | To Do | Wave 4 consumer of chunk/page/heading provenance. |
| SA4E-471 | KB Doc-Graph | To Do | Wave 3 consumer of chunk-aligned graph edges. |
| SA4E-473 | Multimodal Ingest | To Do | Wave 5 consumer of the hardened chunk/embedding path. |

---

## 10. Traceability Matrix

### 10.1 AC → Requirement Source → BRD → Reserved Test ID → Reserved Evidence → Status

| AC | Source requirement | BRD section | Reserved test ID | Reserved evidence file | Status |
|----|-------------------|-------------|------------------|----------------------|--------|
| AC1.1 | Jira SA4E-461 §Acceptance Criteria; predicate project_id inject. | BRD §3.1 | T-AC1.1 | documents/SA4E-461/evidence/ac1.1-predicate-inject.json | OPEN |
| AC1.2 | Jira SA4E-461 §Acceptance Criteria; scope predicate inject. | BRD §3.1 | T-AC1.2 | documents/SA4E-461/evidence/ac1.2-scope-inject.json | OPEN |
| AC1.3 | Jira SA4E-461 §Acceptance Criteria; fail-closed predicate. | BRD §3.1 | T-AC1.3 | documents/SA4E-461/evidence/ac1.3-fail-closed.log | OPEN |
| AC1.4 | Jira SA4E-461 §Acceptance Criteria; jwtAuth cho vector read. | BRD §3.1 | T-AC1.4 | documents/SA4E-461/evidence/ac1.4-jwtauth-test-report.txt | OPEN |
| AC1.5 | Jira SA4E-461 §Acceptance Criteria; enrich exemption narrow. | BRD §3.1 | T-AC1.5 | documents/SA4E-461/evidence/ac1.5-enrich-exemption.txt | OPEN |
| AC1.6 | Jira SA4E-461 §Acceptance Criteria; isolation test SQLite. | BRD §3.1 | T-AC1.6 | documents/SA4E-461/evidence/ac1.6-isolation-sqlite.test-report.txt | OPEN |
| AC1.7 | Jira SA4E-461 §Acceptance Criteria; isolation test PostgreSQL. | BRD §3.1 | T-AC1.7 | documents/SA4E-461/evidence/ac1.7-isolation-postgres.test-report.txt | OPEN |
| AC1.8 | Jira SA4E-461 §Acceptance Criteria; AC1.8 reference Wave 1. | BRD §1.5.2, §3.1, §8 | T-AC1.8-REF | BRD Wave 2 note: AC1.8 phụ thuộc vào wave 1 deliverable completion | OPEN |
| AC1.9 | Jira SA4E-461 §Acceptance Criteria; AC1.8 không duplicate work. | BRD §1.5.2, §3.1 | T-AC1.9 | documents/SA4E-461/evidence/ac1.9-no-duplicate.txt | OPEN |
| AC1.10 | Jira SA4E-461 §Acceptance Criteria; error message format. | BRD §3.1 | T-AC1.10 | documents/SA4E-461/evidence/ac1.10-error-message.txt | OPEN |
| AC1.11 | Jira SA4E-461 §Acceptance Criteria; admin cross-project access. | BRD §3.1 | T-AC1.11 | documents/SA4E-461/evidence/ac1.11-admin-access.txt | OPEN |
| AC1.12 | Jira SA4E-461 §Acceptance Criteria; two-project test setup. | BRD §3.1 | T-AC1.12 | documents/SA4E-461/evidence/ac1.12-test-setup.txt | OPEN |
| AC1.13 | Jira SA4E-461 §Acceptance Criteria; audit logging B-22. | BRD §3.1 | T-AC1.13 | documents/SA4E-461/evidence/ac1.13-audit-log.json | OPEN |
| AC1.14 | Jira SA4E-461 §Acceptance Criteria; no partial results on fail. | BRD §3.1 | T-AC1.14 | documents/SA4E-461/evidence/ac1.14-no-partial.txt | OPEN |
| AC1.15 | Jira SA4E-461 §Acceptance Criteria; schema change → reindex path. | BRD §3.1, §6.2 | T-AC1.15 | documents/SA4E-461/evidence/ac1.15-reindex-path.txt | OPEN |

**Matrix semantics.**

- "Source requirement" is the authoritative Jira issue and section. Business interpretation does not replace the Jira wording.
- "BRD section" identifies the requirement location. FSD/TDD/STP/STC and test reports will be added to this shared D44 set; no separate BRD is created for SA4E-461 beyond this document.
- Test IDs and evidence paths are reservations for QA/Security, not claims of execution. A reserved path without a real file does not count as evidence.
- Status may become SIGNED only after the named evidence is present, the test passes, and the relevant reviewer signs it. AC1.8 can only be signed in its dedicated Story (Wave 1).

### 10.2 D44 Wave Artefact Set

The shared Wave 2 set must eventually contain BRD, FSD, TDD, STP, STC, RTM, TEST-REPORT, SECURITY-REVIEW, SECURITY-ASSESSMENT, DPG, RLN, STATUS.json and RUN-LOG.md, plus the AC-to-document-to-test-to-evidence matrix. UG applies only if a user-facing UI is introduced. This BRD is the single business-requirements artefact for the story.

### 10.3 Diagram Set

Wave-level diagram inventory for Wave 2 — shared by this BRD and the Wave 2 FSD (this inventory is not BRD-only). This BRD embeds one diagram, the process map at §2.1; the remaining diagrams are embedded in FSD §4. All diagrams use draw.io as the editable format, with PNG exports for embedding in documents and reports.

<!-- Editable source files (draw.io native XML) -->
- `diagrams/predicate-iscovery.drawio` — vector read path with project_id/scope predicate injection
- `diagrams/jwt-auth-flow.drawio` — JWT auth flow for vector read endpoints
- `diagrams/two-project-isolation-test.drawio` — two-project isolation test flow
- `diagrams/wave2-data-model-erd.drawio` — Wave 2 data model ERD

<!-- PNG exports (embed in reports/UG) -->
- `diagrams/predicate-iscovery.png` — exported from predicate-iscovery.drawio
- `diagrams/jwt-auth-flow.png` — exported from jwt-auth-flow.drawio
- `diagrams/two-project-isolation-test.png` — exported from two-project-isolation-test.drawio
- `diagrams/wave2-data-model-erd.png` — exported from wave2-data-model-erd.drawio

| # | Diagram | Source (editable) | PNG export | Used in |
|---|---------|-------------------|------------|---------|
| 1 | Vector read path with project_id/scope predicates (process map) | [predicate-iscovery.drawio](diagrams/predicate-iscovery.drawio) | [predicate-iscovery.png](diagrams/predicate-iscovery.png) | **BRD §2.1 (embed)** + FSD §4.1 |
| 2 | JWT auth flow for vector read endpoints | [jwt-auth-flow.drawio](diagrams/jwt-auth-flow.drawio) | [jwt-auth-flow.png](diagrams/jwt-auth-flow.png) | FSD §4.2 |
| 3 | Two-project isolation test | [two-project-isolation-test.drawio](diagrams/two-project-isolation-test.drawio) | [two-project-isolation-test.png](diagrams/two-project-isolation-test.png) | FSD §4.3 |
| 4 | Data model ERD | [wave2-data-model-erd.drawio](diagrams/wave2-data-model-erd.drawio) | [wave2-data-model-erd.png](diagrams/wave2-data-model-erd.png) | FSD §4.1 (ERD) |

---

## 11. Appendix

### 11.1 Glossary

| Term | Definition |
|------|------------|
| Predicate | A WHERE clause filter applied to database queries based on authenticated context |
| project_id | Metadata field in `knowledge_chunk_vector` and `knowledge_entries`, used for project-level isolation |
| scope | Alias for `project` in `knowledge_entries`, used interchangeably with `project_id` in query predicates |
| Fail-closed | Deny the operation when required model, dimension, project or scope validation is absent or contradictory |
| ISOLATION_VIOLATION | Error code returned when cross-project access is attempted |
| JWT | JSON Web Token containing authenticated user claims (project_id, scope, role) |
| Two-project isolation test | Automated test verifying that Project A cannot retrieve Project B's vectors and vice versa |

### 11.2 Reference Documents

| Document | Location |
|----------|----------|
| Epic BRD (read-only alignment source) | documents/SA4E-459/BRD.md |
| Wave 1 BRD | documents/SA4E-460/BRD.md |
| SA4E-467 Security Assessment | documents/SA4E-467/SECURITY-ASSESSMENT.md |
| BACKLOG-MINOR.md — B-20/B-21 | documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md |
| Jira SA4E-461 verbatim | C:/Users/ASUS/AppData/Local/Temp/opencode/jira-SA4E-461.md |
| BRD template | documents/templates/BRD-TEMPLATE.md |

### 11.3 Requirement Sources and Adjustments Register

| Source statement | Treatment in this BRD |
|-----------------|------------------------|
| SA4E-467 SEC-467-04 — vector read path has no project_id/scope predicate | Implemented in BRD §3.1, AC1.1–AC1.7; condition C4 must be closed before gate |
| SA4E-467 SEC-467-07 — `/api/v1/enrich` auth exemption | Implemented in BRD §3.1, AC1.5, AC1.10; condition C5 must be closed before gate |
| BACKLOG-MINOR B-20 — vector read path chưa có predicate project_id/scope | Addressed in BRD §2.4, BR-W2-01 through BR-W2-04; AC1.1–AC1.7 |
| BACKLOG-MINOR B-21 — `/api/v1/enrich` là auth-exempt | Addressed in BRD §2.4, BR-W2-05 through BR-W2-08; AC1.4–AC1.5 |
| Wave 1 BRD §1.2.2 — AC1.8 OUT OF SCOPE | Carried forward in BRD §1.5.2, §3.1 AC1.8, §8 success metrics M5; reference only |
| Wave 1 BRD AC1.8 dedicated Story | AC1.8 reference in BRD Wave 2 points to that Story; cannot be signed in Wave 2 | 
| Isolation level: project-level (not session-level) | Confirmed from B-20 and SEC-467-04; mỗi project chỉ có quyền read vector của chính mình |

### 11.4 Business Acceptance Summary

Wave 2 is ready for sign-off when:

1. AC1.1–AC1.7, AC1.9–AC1.10 have real evidence and reviewer signatures; AC1.8 is referenced with note (not implemented); AC1.11–AC1.15 have real evidence and reviewer signatures
2. C4 and C5 evidence is accepted (predicate isolation implemented, two-project test passed, enrichment exemption narrowed)
3. B-20 and B-21 evidence is accepted (vector read path has predicate project_id/scope, jwtAuth on all vector read routes, enrichment exemption narrowed)
4. The wave metrics in §8 meet their targets.
5. The shared D44 dossier and traceability matrix are complete.
6. Phase 5/6 remain blocked until the SA4E-463 security gate is satisfied (AC4.6 prerequisite).
7. No production vector/KB write occurred and the release remains 1.56.0.

**End of BRD.**