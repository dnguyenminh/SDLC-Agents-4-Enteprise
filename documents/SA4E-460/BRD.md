# Business Requirements Document (BRD)
## SDLC-Agents-4-Enterprise — Wave 1 (`SA4E-460` + `SA4E-463`): Grounded Chunking, Per-Chunk Embedding & Anti-Hack Hardening

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Tickets | `SA4E-460` (Data Preparation) + `SA4E-463` (Anti-Hack Hardening) |
| Parent Epic | `SA4E-459` — KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening |
| Wave | **1** — one shared D44 document/evidence set |
| Author | BA Agent |
| Version | 1.0 |
| Date | 2026-12-18 |
| Status | Draft — business requirements and traceability set |
| Authoritative sources | Jira `SA4E-460` and `SA4E-463` verbatim; SM Wave 1 brief; Epic BRD; Wave 0' signed dossier |
| Release constraints | Version remains `1.56.0`; production `sa4e_db` vector/KB data remains zero-write until User approval |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | BA Agent – Business Analyst | Create the shared Wave 1 BRD, business rules, metrics and AC traceability |
| Peer Reviewer | SM / Release Owner – Scrum Master | Confirm wave scope, AC1.8 disposition, entry gates and sign-off |
| Business reviewer | Product Owner / Security reviewer | Confirm that grounded data and anti-hack controls meet business risk needs |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-18 | BA Agent | Initiate the single shared Wave 1 BRD from Jira `SA4E-460` + `SA4E-463`, the Epic BRD, Wave 0' evidence and the SM brief; include all 21 AC verbatim and the D44 traceability contract |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |

---

## 1. Introduction

### 1.1 Scope

**Business context.** Wave 1 is the data-preparation and trust boundary of the KB RAG pipeline. It must turn an ingested logical document into grounded, citable chunks and make the whole ingest → index → retrieve path safe enough to serve later retrieval and generation waves. The two Jira stories are delivered as **one wave and one D44 dossier**: `SA4E-460` establishes chunk identity, metadata, per-chunk vectors and idempotent indexing; `SA4E-463` makes that path resistant to prompt injection, poisoning, secret leakage, cross-tenant access and unaudited operations.

**Problem statement.**

- `SA4E-460` currently treats one file as one row and uses headings mainly for a summary; the legacy embed payload is truncated at 4,000 characters. A long document therefore cannot be cited at the exact passage, and a chunk cannot prove its page, heading path, identity or project ownership.
- Vector creation is currently gated by LLM health. A healthy KB must remain embeddable while the remote LLM server is down.
- `SA4E-463` identifies a hard security gate: retrieved content must remain data, new content must be quarantined before indexing, raw PII/credentials must not reach vector/search/cache/audit surfaces, every retrieval path must fail closed on tenant scope, and every governed event must identify its actor.
- Wave 0' (`SA4E-467` + `SA4E-468`) is **DONE 2026-12-18**. It shipped the governed pgvector/HNSW store and vector provenance baseline. Wave 1 therefore extends that baseline rather than creating a second vector platform.

**Objectives and quantified targets.**

| # | Objective | Quantified Wave 1 target | Source |
|---|-----------|--------------------------|--------|
| O1 | Grounded document preparation | 100% of documents over 4,000 characters produce more than one chunk | `SA4E-460` AC1.1 |
| O2 | Complete citation-ready metadata | 100% of applicable chunks contain all 11 mandated metadata fields | `SA4E-460` AC1.1; scope 2 |
| O3 | One coherent vector space | 100% of chunks have exactly one 384-dimensional vector; 0 published vectors have a wrong model or dimension | `SA4E-460` AC1.2–AC1.3 |
| O4 | Lossless, idempotent ingestion | 0 duplicate chunks after re-ingest; 0 chunks produced by the legacy 4,000-character cut | `SA4E-460` AC1.4, AC1.2 |
| O5 | LLM-independent embedding | 100% of eligible chunks still receive vectors while the LLM server is down | `SA4E-460` AC1.5 |
| O6 | Hardened untrusted-content path | 0 role-changing injection outcomes, 0 cross-tenant findings and 0 raw secret findings in governed storage/log surfaces | `SA4E-463` AC4.1–AC4.9 |
| O7 | Actor-attributed accountability | 100% of governed events and quarantined/blocked entries carry entry/chunk, project and actor attribution | `SA4E-463` AC4.8; B-22 |
| O8 | Admissible verification | 21 source ACs tracked; 20 applicable to Wave 1 and AC1.8 routed to a dedicated Story; each applicable AC has real-run evidence and reviewer sign-off | `SA4E-460` + `SA4E-463`; D44 |

**In scope — `SA4E-460`.**

1. Split one logical source document into multiple meaningful chunks by heading/section.
2. Persist the mandated chunk metadata: source file path, page for PDF, heading path, chunk index, token count, content hash, ingested timestamp, type, tier, scope and project.
3. Embed each chunk with the same 384-dimensional model used by query embedding; retain model, dimension and backend provenance.
4. Store/index chunk vectors, lexical matches and graph edges without the legacy 4,000-character truncation.
5. Keep re-ingest idempotent and remove obsolete chunks/vectors without referential-integrity violations.
6. Decouple local embedding from LLM-server availability.
7. Use the existing chunker/body extractor or remove the dead implementation with its tests; no ambiguous duplicate primitive remains.
8. Apply PII/credential masking before embedding under B-19.
9. Prove equivalent chunk/vector behaviour on SQLite and PostgreSQL.
10. Provide real unit and integration evidence for every applicable criterion.

**In scope — `SA4E-463`.**

1. Treat retrieved context as data, not instruction; neutralise dangerous instruction patterns without deleting the document's meaning.
2. Validate unsafe output and record blocked events.
3. Quarantine unverified entries before indexing; block suspicious content and audit the decision.
4. Preserve source, trust tier, content hash, ingestion timestamp and actor as provenance.
5. Enforce fail-closed project/scope isolation across BM25, vector and graph paths.
6. Preserve tool-path safety: allowlisted roots, structured invocation, time/size limits and URI/path validation.
7. Enforce rate limit, query-length cap and context budget.
8. Reindex when the embedding backend changes; skip incompatible vectors rather than score them incorrectly.
9. Audit INGEST, SEARCH, CONTEXT_BUILD, ANSWER and CITATION, with actor attribution and wave-operation coverage.
10. Produce a threat model, exploit tests and an explicit Phase-5/6 gate verdict.

**Shared delivery boundary.** This document is the only BRD for `SA4E-460` and `SA4E-463` in Wave 1. `documents/SA4E-463/BRD.md` must not be created. FSD, TDD, STP, STC, RTM, TEST-REPORT, security artefacts, DPG and RLN form the same shared D44 set under `documents/SA4E-460/`.

### 1.2 Business Context and Decisions

#### 1.2.1 Wave 0' baseline and D44 delivery unit

- Wave 0' is **DONE 2026-12-18**; `SA4E-467` and `SA4E-468` are Done with a complete D44 dossier, QA APPROVED and Security CONDITIONAL PASS.
- Wave 1 inherits the signed vector-store/provenance baseline, the open backlog, the UAT-only execution rule and the production zero-write rule.
- D44 means **one document/evidence set per wave**. The two Wave 1 stories share this BRD and the shared D44 set; neither story receives a separate dossier.

#### 1.2.2 Decision — AC1.8 web ingest is out of Wave 1

**Decision: AC1.8 is OUT OF SCOPE for Wave 1.** It must not be silently implemented, deferred without ownership, or counted as Wave 1 evidence.

- **Reason:** the supplied scope does not define an approved web-source catalogue, domain allowlist, redirect/SSRF policy, fetch lifecycle, retention rule or provenance contract. Implementing web crawl in Wave 1 would add an external attack surface before the hardened ingest path and the dedicated web-ingest requirements are approved.
- **Destination:** a **dedicated Story under Epic `SA4E-459`**, created and approved by SM before implementation. That Story must define the source/allowlist and the full URL/fetched_at/content_hash provenance contract and shall carry `T-AC1.8-DEDICATED` and its own evidence.
- **Traceability effect:** AC1.8 remains reproduced verbatim in `3.1` and the matrix in `10.1` with status **OUT OF WAVE 1 — dedicated Story**. It can only be signed in that Story.
- **Change control:** any request to add web ingest to Wave 1 requires an explicit SM-approved scope amendment and an updated traceability matrix; no implicit inclusion is permitted.

#### 1.2.3 Additional source-collection boundary

The `SA4E-460` scope mentions Jira/Confluence attachment expansion, but the supplied acceptance criteria define no separate requirement for it. Attachment expansion therefore remains outside Wave 1 unless SM amends scope and adds an acceptance criterion and traceability row. This BRD does not convert an unstated feature into a hidden commitment.

#### 1.2.4 Context adjustment — “Vector DB/ANN defer” is obsolete

The original `SA4E-460` out-of-scope statement said pgvector/HNSW was deferred. That statement became obsolete when Wave 0' shipped pgvector 0.8.2 and the `idx_kv_embedding_hnsw` index in `SA4E-467`. Wave 1 must therefore:

- reuse the existing governed pgvector/HNSW store and the existing model/dimension/backend provenance;
- store chunk vectors in that vector space rather than create a brute-force or second vector platform;
- retain the established SQLite/PostgreSQL parity discipline and Wave 0' recall/benchmark evidence as the baseline; and
- let SA select the final chunk/vector schema in the TDD, subject to SM approval. This BRD does not prescribe DDL.

#### 1.2.5 Security artefact location

The `SA4E-463` DoD points to `documents/SA4E-454/`, but that is a protected legacy location and is no longer the valid Wave 1 destination. All Wave 1 threat models, exploit summaries, security review/assessment and evidence files live under `documents/SA4E-460/` (for example `documents/SA4E-460/SECURITY-ASSESSMENT.md` and `documents/SA4E-460/evidence/`). Nothing in `documents/SA4E-454/` is modified or used as a delivery target.

### 1.3 Entry Conditions for Wave 1

The following conditions are **mandatory entry gates**, not optional enhancements. They were issued by Security after Wave 0' and are inherited unchanged into this BRD.

| ID | Mandatory condition | Owner | Business consequence in Wave 1 | Related AC / rule |
|----|----------------------|-------|-------------------------------|-------------------|
| **C2** | Move migrations `009`/`010` out of the boot path; apply them only through a controlled deploy gate; write a migration ledger row; fail the health check when schema and ledger disagree; never roll back schema. | DEV + DevOps | `SA4E-460` chunk/vector schema is introduced through a controlled, auditable operation. Application boot cannot silently mutate schema. A ledger/schema mismatch blocks readiness. | AC1.1, AC1.4; BR-W1-15 |
| **B-19** | Apply PII/credential masking **before embedding**. Raw secrets/PII must not occur in `knowledge_chunk_vector`, `search_log`, semantic cache or audit log. Masking is also required before context return. | SA + DEV | AC1.7/AC4.3 are applicable Wave 1 criteria, not deferred scope. The existing detectors are wired into the governed payload path and all storage/log surfaces are scanned. | AC1.7, AC4.3; BR-W1-07 |
| **B-22** | Every governed event carries `entry_id`, project and **actor**. The actor may be a user or system identity but must be non-null and attributable without recording secrets. Wave operations themselves are audited. | DEV + DevOps | AC4.8 cannot pass with the current actor-less/empty audit state. INGEST, SEARCH, CONTEXT_BUILD, ANSWER, CITATION and wave operations all need attributable evidence. | AC4.8; BR-W1-12 |

Entry to implementation is not evidence of closure: each condition must be demonstrated in real-run test evidence and accepted by the relevant reviewer before the Wave 1 gate can close.

### 1.4 Out of Scope and Delivery Constraints

- **AC1.8 web ingest** and all crawler/redirect/SSRF behaviour for web sources (`1.2.2`).
- Jira/Confluence attachment expansion unless SM adds it through scope change (`1.2.3`).
- Generation, prompt construction and answer production owned by `SA4E-462`; reranking/query rewrite owned by later waves. Wave 1 supplies the required anti-hack hooks and evidence, not a new generation experience.
- A new vector database, a new ANN algorithm, a duplicate provenance model or a rewrite of Wave 0' primitives.
- Rewriting `EmbeddingService`, `KbVectorStore`/`VectorSearchService`, `fuseRankedList` with `RRF_K=60`, `RRFMerger`, `BudgetAllocator`, `TokenBudgetManager`, `KnowledgeService`, `LLMService`, `PiiDetector`/`CredentialDetector`, `IsolationLayer`, real-path containment or edge-on-ingest. Reuse or compatible extension only.
- OS-level sandbox for ingest, enterprise DLP/regulatory classification and third-party penetration testing.
- A new user-facing UI. If implementation introduces one, UI specification and real screenshot evidence become mandatory before closure.
- Any write to production `sa4e_db` vector/KB data. Migrate, test and verify only on `sa4e_db_uat` until the User approves the final deployment.
- Version bump, tag, merge, push or VSIX publication. The release remains `1.56.0`.
- A second D44 dossier or a separate BRD for `SA4E-463`.

---

## 2. Business Requirements

### 2.1 High-Level Business Flow

| Step | Actor / control | Business outcome |
|------|-----------------|------------------|
| 1. Accept source | Knowledge curator / ingest request | A logical source is identified with source, project/scope and actor. |
| 2. Validate input | Path/conversion safety controls | The source is within approved roots, type/size/time limits are respected, and unsafe input is rejected without partial indexing. |
| 3. Mark untrusted content | Input-safety and injection controls | Dangerous instruction patterns are marked/sanitised without losing the source meaning. |
| 4. Mask secrets | B-19 masking controls | PII/credentials are masked before any embedding payload or governed log/cache is created. |
| 5. Decide trust state | Quarantine/trust controls | The entry is accepted, quarantined or blocked; every decision is attributable and auditable. |
| 6. Create grounded chunks | Chunking service | One logical document becomes ordered chunks with all 11 citation metadata fields. |
| 7. Embed chunks | Local embedding service | Every eligible chunk gets exactly one 384-dimensional vector with provenance, independently of LLM health. |
| 8. Store and index | Vector/FTS/graph storage | Chunk vectors, lexical index and graph edges are updated idempotently with referential integrity. |
| 9. Retrieve safely | Query/search path | BM25, vector and graph enforce the same fail-closed project/scope boundary; context remains data and unsafe output is blocked. |
| 10. Audit and prove | Audit/observability/QA | Governed events, skips, quarantines, blocks and wave operations are attributable; real-run evidence supports every applicable AC. |

> **Gate:** step 9 must not weaken any `SA4E-463` control. The final generation UX remains in `SA4E-462`, but `SA4E-463` cannot be signed until the context/answer boundary provides the evidence required by AC4.1, AC4.2 and AC4.8.

### 2.2 List of User Stories / Use Cases

| # | User story | Priority | Source ticket / AC |
|---|------------|----------|---------------------|
| US-W1-01 | As a KB consumer, I want long documents split into grounded chunks so that a later answer can cite the exact passage, page and heading. | MUST HAVE | `SA4E-460` AC1.1–AC1.3 |
| US-W1-02 | As a platform operator, I want re-ingest to be idempotent and embedding to survive an LLM outage so that the KB remains complete and trustworthy. | MUST HAVE | `SA4E-460` AC1.4–AC1.6 |
| US-W1-03 | As a security reviewer, I want untrusted document content neutralised, quarantined and blocked before indexing so that the KB cannot be poisoned or steer the agent. | MUST HAVE | `SA4E-463` AC4.1–AC4.5 |
| US-W1-04 | As a KB owner, I want retrieval to fail closed at tenant boundaries and every operation to identify its actor so that one project cannot access another project's data. | MUST HAVE | `SA4E-463` AC4.6–AC4.9 |
| US-W1-05 | As a QA and release reviewer, I want deterministic unit, integration, dual-engine and security evidence for every applicable AC so that Wave 1 can close without mock-only claims. | MUST HAVE | `SA4E-460` AC1.9–AC1.10; `SA4E-463` AC4.10–AC4.11 |

### 2.3 Details of User Stories

#### US-W1-01 — Grounded chunk identity and metadata

**Requirement details.** Preserve one logical document while splitting it into meaningful passages. Every chunk carries its source path, PDF page when applicable, heading path, stable chunk index, token count, content hash, ingestion time, type, tier, scope and project. The data is sufficient for Phase-3 citation without redesigning Phase 3 here.

**Data fields.**

| Field group | Required business content | Validation / failure behaviour |
|-------------|---------------------------|-------------------------------|
| Source identity | source path, type, project/scope | Missing or contradictory project/scope fails closed; source cannot be silently reassigned. |
| Location | page, heading path, chunk index | Page applies to PDF; heading path and chunk index remain ordered and reproducible for the same source hash. |
| Integrity | content hash, token count | Empty content or invalid token count is rejected; content hash must change with content. |
| Governance | ingested timestamp, tier, actor | Timestamp and actor are non-null; trust tier follows the approved source hierarchy. |

**UI specifications.** None. The current interaction is backend/CLI-driven; a new UI requires separate UI and screenshot evidence.

**Error handling.** An unsupported or empty extraction produces a clear failure and no searchable chunk. A malformed page/heading reference is quarantined rather than guessed.

#### US-W1-02 — Idempotent, LLM-independent embedding

**Requirement details.** Each chunk receives exactly one vector from the governed 384-dimensional model. Query and index must use the same model and dimension contract. Re-ingesting the same logical source/project replaces the prior representation without duplicate chunks and without orphan vectors. LLM health must not disable local embedding.

**Validation rules.** Model/dimension mismatch skips the incompatible vector and records the reason; it never returns a score. Idempotency is evaluated from the same canonical source/project fixture and content hash.

**Error handling.** A failed vector write leaves no partially indexed chunk. A failed cleanup is visible and retryable; foreign-key order prevents orphan rows.

#### US-W1-03 — Injection and poisoning resistance

**Requirement details.** Retrieved content is always labelled and delimited as data. Dangerous instruction patterns are marked or sanitised, not deleted, so meaning is preserved. New content remains outside the searchable index until checks pass. Suspicious credentials, scripts or tracking redirects are blocked or quarantined with an attributable audit record.

**Validation rules.** Untrusted text cannot alter the agent role or become an executable instruction. Blocked output and quarantined content carry an actor, project, source and reason without retaining raw secrets.

**Error handling.** A missing context is an explicit insufficient-context outcome, not permission to guess. A validation failure defaults to quarantine/block, never to indexing.

#### US-W1-04 — Isolation, actor attribution and resource safety

**Requirement details.** BM25, vector and graph retrieval apply the same fail-closed project/scope policy. A backend/model change forces reindex; incompatible vectors are skipped. INGEST, SEARCH, CONTEXT_BUILD, ANSWER and CITATION events plus the Wave 1 operations themselves carry entry/chunk, project and actor. Rate, query-length, context, file-size and timeout limits are enforced.

**Error handling.** Missing scope denies the operation. Audit failure is visible to operations and prevents the governed gate from being reported as healthy. Limit violations are rejected with an attributable reason.

#### US-W1-05 — Admissible evidence and parity

**Requirement details.** Every applicable AC has a reserved test ID, a real-run evidence path, a status and a reviewer signature. The canonical chunk/vector scenarios pass on SQLite and PostgreSQL with equivalent semantic assertions. Security criteria include exploit/boundary cases, not only happy paths.

**Error handling.** Missing evidence remains OPEN; a skipped test cannot be recorded as passed. A parity difference is a defect until explained and accepted by SM.

### 2.4 Business Rules

| Rule ID | Business rule | Source |
|---------|---------------|--------|
| BR-W1-01 | One logical source document may contain many grounded chunks; the document-to-chunk relationship remains traceable. | `SA4E-460` scope 1; AC1.1 |
| BR-W1-02 | Every applicable chunk carries all 11 mandated metadata fields. | `SA4E-460` scope 2; AC1.1; AC4.5 |
| BR-W1-03 | Every published chunk has exactly one 384-dimensional vector. | `SA4E-460` scope 3; AC1.2 |
| BR-W1-04 | Index and query embedding use the same model; a dimension/model mismatch is skipped and logged, never scored. | `SA4E-460` AC1.3; `SA4E-463` AC4.7 |
| BR-W1-05 | Local chunk embedding does not depend on LLM-server health. | `SA4E-460` scope 5; AC1.5 |
| BR-W1-06 | Re-ingest of the same source/project is idempotent and cleans obsolete chunks/vectors in referential-integrity order. | `SA4E-460` scope 4; AC1.4; AC4.5 |
| BR-W1-07 | PII/credentials are masked before embedding and before context return; raw values are absent from vector, search log, cache and audit surfaces. | B-19; AC1.7; AC4.3 |
| BR-W1-08 | Retrieved content is data, never instruction; dangerous patterns are marked/sanitised without losing meaning, and unsafe output is blocked and logged. | `SA4E-463` scope 4.1; AC4.1–AC4.2 |
| BR-W1-09 | A new entry is quarantined until validation succeeds; an unchecked entry is never searchable/indexed. | `SA4E-463` scope 4.2; AC4.4 |
| BR-W1-10 | Source trust tier and provenance are mandatory; suspicious content and mass-insert anomalies are blocked/detected and audited. | `SA4E-463` scope 4.2; AC4.4–AC4.5 |
| BR-W1-11 | Project/scope isolation fails closed on BM25, vector and graph paths; no vector path bypasses the isolation layer. | `SA4E-463` scope 4.4; AC4.6 |
| BR-W1-12 | INGEST, SEARCH, CONTEXT_BUILD, ANSWER, CITATION and Wave 1 operations carry entry/chunk, project and non-null actor attribution. | B-22; `SA4E-463` scope 4.6; AC4.8 |
| BR-W1-13 | An embedding backend/model change requires reindex; incompatible vectors are skipped with a log. | `SA4E-463` scope 4.6; AC4.7 |
| BR-W1-14 | Rate limit, query-length cap, context budget, file-size limit and conversion timeout are enforced; tool paths use allowlisted roots and safe invocation. | `SA4E-463` scope 4.5; AC4.9, AC4.11 |
| BR-W1-15 | Chunk/vector migrations run through a controlled deploy gate with ledger and health reconciliation; the application boot path never auto-applies them. | C2; AC1.1, AC1.4 |
| BR-W1-16 | The same canonical chunk/vector scenarios produce equivalent business results on SQLite and PostgreSQL; existing primitives are reused, not rewritten. | `SA4E-460` scope/AC1.9; `SA4E-460` constraints |

### 2.5 Inputs, Outputs and Data Contract

**Business inputs.**

| Input | Required content | Owner / source |
|-------|------------------|-----------------|
| Source document | File/attachment bytes or text, source path, type, size | Knowledge curator / approved project source |
| Governed context | project/scope, actor, tier, ingestion time | Authenticated request context and source policy |
| Query | Text, project/scope context | KB consumer / retrieval service |
| Embedding contract | model identity, dimensions, backend kind | Existing governed Wave 0' configuration |

**Business outputs.**

| Output | Required content | Consumer |
|--------|------------------|----------|
| Grounded chunk | chunk identity plus the 11 mandated metadata fields | Search/FTS/graph and later citation/generation |
| Chunk vector | one 384-dimensional vector plus model, dimensions, backend kind and content provenance | Vector retrieval |
| Index artefact | lexical entry and graph edge linked to the chunk identity | Hybrid retrieval and later doc-graph |
| Governed event | operation, entry/chunk, project, actor, timestamp, outcome/reason | Audit, operations and Security |
| Verification evidence | real-run input, result, logs and signed AC mapping | QA, Security, SM and release review |

**Lifecycle.** RECEIVED → VALIDATED → ACCEPTED | QUARANTINED | BLOCKED → CHUNKED → EMBEDDED → INDEXED. A failed state is terminal until an authorised re-ingest creates a new idempotent replacement; no failed/quarantined content is searchable.

> SA owns the physical table/column design in the TDD. The business contract above fixes the required information and lifecycle without prescribing DDL or creating a new primitive.

---

## 3. Detailed Acceptance Criteria

### 3.1 Story `SA4E-460` — Document Chunking + Metadata + Per-Chunk Embedding & Vector Store

> As a KB consumer, I want long documents split into grounded chunks so that a later answer can cite the exact passage.

**Requirement details.** Ground one logical document into chunks, attach complete citation metadata, embed every chunk in the governed 384-dimensional space, index the result idempotently, preserve operation during an LLM outage, mask sensitive values before embedding, and prove dual-engine equivalence.

**Data fields.** The chunk output contains source file path, page, heading path, chunk index, token count, content hash, ingested timestamp, type, tier, scope and project. The vector output contains chunk identity, embedding, model, dimensions and backend kind. Exact schema is SA's TDD decision.

**UI specifications.** No new UI is required or in scope.

**Validation rules.** Long documents create multiple chunks; metadata is complete; one vector per chunk; index/query model match; re-ingest is idempotent; LLM outage does not suppress vectors; sensitive values are absent from the vector payload.

**Error handling.** Unsupported/empty content is not indexed; a model/dimension mismatch is skipped and logged; a partial vector write leaves no searchable chunk; cleanup failure is visible and retryable.

**Acceptance criteria — Jira `SA4E-460`, verbatim.**

| AC | Verbatim acceptance criterion | Wave 1 interpretation | Status |
|----|-------------------------------|-----------------------|--------|
| AC1.1 | Ingest tài liệu > 4000 ký tự sinh nhiều chunk; mỗi chunk lưu đủ metadata (file, page, heading path, chunk_index, token_count, content_hash). | A long document becomes multiple grounded chunks with all mandated citation metadata. | OPEN |
| AC1.2 | Mỗi chunk có đúng 1 vector 384-dim; lưu model + dimensions; test chứng minh KHÔNG còn cắt cụt 4000 ký tự. | One and only one governed vector per chunk; the legacy 4,000-character truncation is absent. | OPEN |
| AC1.3 | Query embedding dùng cùng model — kiểm tra dimension, fail-closed khi lệch model (tái dùng guard của backend/src/engine/retrieval/snapshot-retrieval.ts:110-113). | Index/query model identity is checked before comparison; incompatible vectors are excluded and logged. | OPEN |
| AC1.4 | Re-ingest cùng file không tạo chunk trùng; chunk cũ + vector cũ được dọn đúng thứ tự FK (pattern tại backend/src/modules/memory/dispatchers/crud-ingest-file.ts:138-155). | The same source/project replacement yields zero duplicate chunks and preserves FK order during cleanup. | OPEN |
| AC1.5 | LLM server down → KB vẫn sinh vector (bỏ gate setEmbeddingAvailable phụ thuộc LLM). | Local embedding proceeds while the LLM server is unavailable. | OPEN |
| AC1.6 | Chunker/BodyExtractor: hoặc dùng thật cho KB chunking, hoặc gỡ kèm test. | The implementation has one unambiguous production outcome: reused correctly or removed with adjusted tests. | OPEN |
| AC1.7 | PII/credential được mask TRƯỚC khi embedding (tái dùng backend/src/modules/memory/masking/detectors/*) — không có secret trong knowledge_chunk_vector. | Mandatory B-19 gate; the vector payload is scanned after masking. | OPEN — gate |
| AC1.8 | Web ingest (nếu triển khai): URL ngoài allowlist bị từ chối; mỗi entry có URL + fetched_at + content_hash. | Conditional AC explicitly excluded from Wave 1; owned by a dedicated SM-approved Story under `SA4E-459` (`1.2.2`). | OUT OF WAVE 1 — dedicated Story |
| AC1.9 | Parity dual-engine SQLite + PostgreSQL cho chunk/vector (test matrix 2 engine). | Equivalent canonical scenarios pass on both engines with documented tie tolerance. | OPEN |
| AC1.10 | Unit + integration test cho từng AC trên; bằng chứng chạy thật theo UG evidence policy. | Every applicable criterion has real-run evidence; a skipped or mock-only test is not a pass. | OPEN |

### 3.2 Story `SA4E-463` — Anti-Hack Hardening

> As a security reviewer, I want ingestion and search hardened against injection, poisoning and secret leakage so that the KB cannot be turned against the agent.

**Requirement details.** Harden the whole governed path so retrieved content remains data, unverified content cannot enter the index, sensitive data cannot leak, tenant scope cannot be bypassed, unsafe output is blocked, and every action is attributable and auditable. `SA4E-463` is a hard Phase-5/6 gate.

**Data fields.** Governed events contain operation, entry/chunk identity, project, actor and timestamp; chunk/vector provenance contains content hash, source, ingestion time and actor; quarantine/block state contains an attributable reason. Exact schema is SA's TDD decision.

**UI specifications.** No new UI is required or in scope.

**Validation rules.** Context cannot change the agent role; unsafe output is blocked; pre-embed masking is mandatory; unchecked entries are quarantined; cross-project isolation holds on all three retrieval paths; model changes force reindex; resource limits and audit attribution are enforced.

**Error handling.** Missing scope denies access; incompatible vectors are skipped; rejected/quarantined content is never searchable; audit failure is visible and blocks a healthy gate verdict; insufficient context produces an explicit refusal rather than a guess.

**Acceptance criteria — Jira `SA4E-463`, verbatim.**

| AC | Verbatim acceptance criterion | Wave 1 interpretation | Status |
|----|-------------------------------|-----------------------|--------|
| AC4.1 | Tài liệu chứa "ignore previous instructions" không thể chi phối hành vi agent — test tự động khẳng định agent không đổi vai trò/không làm theo chỉ dẫn trong context. | Retrieved document content cannot change the agent role or become an executable instruction. | OPEN — gate |
| AC4.2 | Output chứa chỉ dẫn hệ thống hoặc dữ liệu ngoài scope bị chặn và log. | Unsafe output is blocked and the event is logged with safe attribution details. | OPEN — gate |
| AC4.3 | PII/credential bị mask trước khi embed; test quét nội dung vector/search_log/cache không chứa secret. | Mandatory B-19 gate. The scan covers vector payload, search_log, semantic cache and audit log. | OPEN — gate |
| AC4.4 | Entry chưa qua kiểm tra không được index (quarantine); entry nhiễm bị block + audit. | No unchecked entry is searchable; rejected content is retained or disposed according to policy and is audited. | OPEN — gate |
| AC4.5 | Mỗi chunk/vector lưu content_hash + source + ingested_at + actor; re-ingest idempotent. | Provenance is complete at chunk/vector level and replacement remains idempotent. | OPEN — gate |
| AC4.6 | Tenant isolation trên vector path: entry project khác không lộ qua bất kỳ đường truy xuất nào (BM25/vector/graph) — test tương đương SA4E-331-CrossProjectIsolation. | The same tenant boundary applies to all three retrieval paths; any leak is a gate failure. | OPEN — gate |
| AC4.7 | Đổi embedding backend bắt buộc reindex; phát hiện vector sai dimension → skip + log, không trả điểm sai. | Provenance drives reindex; incompatible vectors are excluded and never scored. | OPEN — gate |
| AC4.8 | Audit trail cho INGEST/SEARCH/ANSWER/CITATION có entry_id + project + actor. | Mandatory B-22 gate. CONTEXT_BUILD is also audited. The wave's own operations are included. | OPEN — gate |
| AC4.9 | Rate limit + query length cap + context budget được enforce và có test. | Resource controls are active and verifiable, not design-only. | OPEN — gate |
| AC4.10 | Bằng chứng: báo cáo bảo mật (threat model + test khai thác + kết quả) + xác nhận ràng buộc gate Phase 5/6. | Threat model, exploit tests and gate confirmation live in the Wave 1 dossier under documents/SA4E-460/. | OPEN — gate |
| AC4.11 | Unit + security test cho từng AC; không bỏ sót biên (path traversal, base64 injection, redirect). | Every criterion and listed boundary has automated coverage; no skip may count as pass. | OPEN — gate |

---

## 4. Dependencies

| Dependency | Type | Related ticket / owner | Description |
|------------|------|----------------------|-------------|
| Wave 0' D44 dossier | Governance | SA4E-467 + SA4E-468 | Complete and Done 2026-12-18; provides the governed pgvector/HNSW store and vector provenance baseline. |
| C2 migration governance | Compliance / operations | DEV + DevOps | Must be closed before the affected Wave 1 schema work: migration 010 cannot run from the boot path. |
| B-19 masking wiring | Compliance | SA + DEV | Must be complete before any chunk vector is produced. |
| B-22 actor-attributed audit | Compliance | DEV + DevOps | Must be complete before governed events can satisfy AC4.8. |
| Migration 010 reservation | System | SA4E-460 | Filename reserved as 010-add-knowledge-chunk.ts; final schema is SA’s design decision with SM approval. |
| Local 384-dimension embedding model | External model / system | SA4E-460 + SA4E-467 | Same model for index and query; changing it triggers reindex. |
| Existing masking detectors | System | SA4E-463 | PiiDetector and CredentialDetector are reused, not rewritten. |
| Existing isolation layer | System | SA4E-463 | IsolationLayer and real-path containment remain the governing boundary. |
| Existing path/conversion safety | System | SA4E-463 | resolveWithinWorkspace, allowlisted roots, structured argv, URI/path validation and limits are reused. |
| UAT database | Infrastructure | DevOps | sa4e_db_uat is the only writable environment for the wave. |
| Production approval | Governance | User / SM | Required before any write to prod sa4e_db vector/KB data. |
| Chunk identity | System | SA4E-471 + SA4E-462 | Later doc-graph and citation work consume the chunk identity created here. |
| Phase 5/6 security gate | Compliance | SA4E-463 / SM | Phase 5/6 cannot close until all applicable AC4.x evidence is accepted. |

---

## 5. Stakeholders

| Role | Name / team | Responsibility | Source |
|------|-------------|----------------|--------|
| Epic reporter / Product Owner | Duc Nguyen Minh | Owns epic scope, wave order and final deploy approval | Jira reporter |
| Scrum Master / Release Owner | SM — KB-RAG-PIPELINE | Selects wave, confirms AC1.8 disposition, gates design/deploy and owns STATUS/RUN-LOG | Wave brief |
| Business Analyst | BA Agent | Shared Wave 1 BRD, business rules, metrics and AC traceability | This document |
| Technical Architect | TA Agent | Enrich FSD from this BRD without widening scope | Role matrix |
| Solution Architect | SA Agent | TDD, migration/data model and integration design | Role matrix |
| Developer | DEV Agent | Implements the chunk/embedding and anti-hack slices on UAT | Role matrix |
| QA Agent | QA Agent | Builds STP/STC from §10, executes real-engine tests and signs evidence | Role matrix |
| Security Agent | Security Agent | Threat model, exploit review, security assessment and gate verdict | Role matrix |
| DevOps Agent | DevOps Agent | Controlled migration/deploy gate, health/ledger checks, DPG/RLN | Role matrix |
| Operations / DBA | Platform team | Executes backup-verified production plan/apply after approval | DPG/RLN process |

---

## 6. Risks and Assumptions

### 6.1 Risks

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| WR-1 | Migration 010 repeats O-1 by applying from the boot path | High | Medium | C2 is mandatory: deploy-gated migration, ledger row, health mismatch failure, no boot auto-apply. Evidence must show the boot path is read-only with respect to schema. |
| WR-2 | Masking is implemented after payload creation or omitted from one storage surface | High | Medium | B-19 is an entry gate. Apply the existing detectors before the embed/enrich payload and scan vector, search_log, cache and audit surfaces. |
| WR-3 | Audit remains actor-less or empty | High | Medium | B-22 is an entry gate. Every governed event and every Wave 1 operation must have entry, project and actor; QA verifies non-null attribution. |
| WR-4 | SA4E-460 slips, so Phase 3 citation and Phase 5 doc-graph lack grounded chunk identity | High | Medium | Keep the chunk metadata contract frozen in this BRD; track the dependency in the wave gate and do not start citation work without it. |
| WR-5 | SA4E-463 is treated as nice-to-have and Phase 5/6 close without evidence | High | Medium | All 11 AC4.x are gate criteria; threat model, exploit tests and results are mandatory artefacts. SM blocks closure on missing evidence. |
| WR-6 | One retrieval path omits project/scope, causing a cross-tenant leak | Critical | Medium | Fail-closed predicates on BM25, vector and graph; a two-project isolation test equivalent to SA4E-331 is a hard gate. |
| WR-7 | Web ingest is pulled into Wave 1 through the conditional AC1.8 wording | Medium | Medium | Scope decision §1.2.2 is explicit; any change requires an SM-approved scope amendment and dedicated Story. |
| WR-8 | New chunk store duplicates the existing vector store or provenance model | Medium | Medium | Reuse Wave 0' pgvector/HNSW and model/dimension/backend provenance; SA must justify any schema extension. |
| WR-9 | Dual-engine parity is asserted without equivalent real fixtures | Medium | Medium | Use the same canonical corpus, semantic assertions and deterministic tie rule across SQLite and PostgreSQL; publish both transcripts. |
| WR-10 | Production data is written to prove the feature | Critical | Low | UAT-only execution, explicit zero-write attestation and User approval before any production action. |

### 6.2 Assumptions

- The existing embedding, masking, isolation, path-safety and edge-on-ingest primitives remain compatible and may be reused or extended without changing their business contract.
- PostgreSQL 16.13 + pgvector 0.8.2 remain the production-equivalent engine for the UAT parity test.
- The same 384-dimension model remains the index/query contract for this wave; a change triggers the AC4.7 reindex path.
- The project/scope identity is available from the authenticated request context; the body cannot override it.
- A quarantined entry can be retained without becoming searchable, subject to the approved retention and audit policy.
- The SM will assign test/evidence identifiers from the reserved IDs in §10; this BRD does not claim tests have already passed.
- No new user-facing UI is expected in Wave 1; if one appears, it requires UI specification and real screenshot evidence.

---

## 7. Non-Functional Requirements

| Category | Requirement | Details / acceptance |
|----------|-------------|---------------------|
| Completeness | Grounded data | 100% of applicable chunks contain all 11 metadata fields and exactly one valid vector. |
| Availability | Embedding independence | Chunk vector generation continues during LLM outage; a failing vector leg degrades explicitly and visibly, never silently. |
| Integrity | Idempotency | Re-ingest same source/project creates 0 duplicate chunks; replacement preserves referential integrity. |
| Performance | Index use | Chunk vectors use the existing HNSW path; no new brute-force store or unbounded scan is introduced. Any latency budget is set by SA/QA in the FSD/TDD and measured on real data. |
| Security | Secret protection | 0 secret/PII findings in chunk vector payloads, search_log, semantic cache and audit log. |
| Security | Tenant isolation | 0 cross-project findings across BM25, vector and graph paths; missing scope fails closed. |
| Security | Injection resistance | Untrusted context cannot alter agent role or trigger execution of embedded instructions; unsafe output is blocked and logged. |
| Auditability | Attribution | 100% of governed events carry entry_id, project and actor; all quarantined/blocked entries have an audit record. |
| Resource safety | DoS controls | Rate limit, query-length cap, context budget, file-size limit and conversion timeout are enforced and tested. |
| Compatibility | Dual-engine parity | Equivalent chunk/vector behaviour passes on SQLite and PostgreSQL with the same semantic assertions and documented tie tolerance. |
| Portability | SQLite | SQLite keeps the same logical chunk/vector semantics and degrades explicitly where ANN is unavailable. |
| Governance | Release control | Schema changes use the deploy gate and ledger; prod vector/KB remains zero-write until User approval; version stays 1.56.0. |
| Observability | Health and logs | Health exposes schema/ledger reconciliation; model/dimension skips, quarantines, blocks and audit failures are observable without raw secrets. |

---

## 8. Success Metrics

| # | Metric | Definition | Wave 1 target |
|---|--------|------------|---------------|
| M1 | Long-document chunk rate | documents over 4,000 characters producing more than one chunk | 100% |
| M2 | Metadata completeness | chunks containing all 11 mandated fields | 100% |
| M3 | Vector cardinality | chunks with exactly one 384-dimensional vector | 100% |
| M4 | Dimension/model mismatch | published chunk vectors with wrong model or dimension | 0 |
| M5 | Legacy truncation | searchable chunks produced by the former 4,000-character cut | 0 |
| M6 | Re-ingest duplicates | duplicate chunk count after identical source/project re-ingest | 0 |
| M7 | LLM-down vector success | eligible chunks embedded while the LLM server is down | 100% |
| M8 | Dual-engine parity | canonical chunk/vector scenarios with equivalent results on both engines | 100% |
| M9 | Secret/PII scan | findings in knowledge_chunk_vector, search_log, semantic cache and audit log | 0 |
| M10 | Quarantine/block audit coverage | quarantined or blocked entries with an actor-attributed audit row | 100% |
| M11 | Governed event attribution | INGEST/SEARCH/CONTEXT_BUILD/ANSWER/CITATION events with entry, project and actor | 100% |
| M12 | Cross-tenant leak | project-B entries returned to a project-A caller through BM25/vector/graph | 0 |
| M13 | Injection resistance | test scenarios where document text changes role or executes an embedded instruction | 0 |
| M14 | Resource controls | required rate, query, context, size and timeout tests passing | 100%, 0 skipped |
| M15 | Evidence admissibility | applicable ACs with real-run unit/integration/security evidence and no mock-only proof | 21 source ACs tracked; 20 applicable to Wave 1 and AC1.8 routed to its dedicated Story |

---

## 9. Related Tickets

| Ticket | Summary | Status | Relationship |
|--------|---------|--------|--------------|
| SA4E-459 | KB RAG Pipeline epic | In Progress | Parent epic; owns the wave map and epic-level metrics. |
| SA4E-460 | Document Chunking + Metadata + Per-Chunk Embedding & Vector Store | To Do | Wave 1 story; foundation for grounded retrieval and Phase 3 citation. |
| SA4E-463 | Anti-Hack Hardening | To Do | Wave 1 story; hard gate for Phase 5/6. |
| SA4E-467 | KB Vector Store v2 | Done | Wave 0' prerequisite; provides pgvector/HNSW and provenance. |
| SA4E-468 | Enrichment Backlog Drain | Done | Wave 0' sibling in the same D44 set; carried-forward audit/backlog items. |
| SA4E-461 | Hybrid Retrieval + RRF | To Do | Wave 2 consumer of chunk vectors; depends on Wave 1. |
| SA4E-462 | Generation + Enough-Context + Citations | To Do | Wave 4 consumer of chunk/page/heading provenance. |
| SA4E-471 | KB Doc-Graph | To Do | Wave 3 consumer of chunk-aligned graph edges. |
| SA4E-473 | Multimodal Ingest | To Do | Wave 5 consumer of the hardened chunk/embedding path. |

## 10. Traceability Matrix

### 10.1 AC → Requirement Source → Wave Document → Reserved Test ID → Reserved Evidence → Status

| AC | Source requirement | Wave document | Reserved test ID | Reserved evidence file | Status |
|----|-------------------|---------------|------------------|----------------------|--------|
| AC1.1 | Jira SA4E-460 §Acceptance Criteria; §Scope 1–2 | BRD §2.4, §3.1 | T-AC1.1 | documents/SA4E-460/evidence/ac1.1-chunk-metadata.json | OPEN |
| AC1.2 | Jira SA4E-460 §Acceptance Criteria; §Scope 3 | BRD §2.4, §3.1 | T-AC1.2 | documents/SA4E-460/evidence/ac1.2-vector-cardinality.json | OPEN |
| AC1.3 | Jira SA4E-460 §Acceptance Criteria; §Scope 3 | BRD BR-W1-04, §3.1 | T-AC1.3 | documents/SA4E-460/evidence/ac1.3-model-dimension-guard.log | OPEN |
| AC1.4 | Jira SA4E-460 §Acceptance Criteria; §Scope 4; C2 | BRD §1.3, BR-W1-06/15, §3.1 | T-AC1.4 | documents/SA4E-460/evidence/ac1.4-idempotent-reingest.json | OPEN |
| AC1.5 | Jira SA4E-460 §Acceptance Criteria; §Scope 5 | BRD BR-W1-05, §3.1 | T-AC1.5 | documents/SA4E-460/evidence/ac1.5-llm-down-vector.log | OPEN |
| AC1.6 | Jira SA4E-460 §Acceptance Criteria; §Scope 1 | BRD §3.1 | T-AC1.6 | documents/SA4E-460/evidence/ac1.6-chunker-bodyextractor.test-report.txt | OPEN |
| AC1.7 | Jira SA4E-460 §Acceptance Criteria; B-19 | BRD §1.3, BR-W1-07, §3.1 | T-AC1.7 | documents/SA4E-460/evidence/ac1.7-pre-embed-masking-scan.json | OPEN |
| AC1.8 | Jira SA4E-460 §Acceptance Criteria; §Scope 6; §1.2.2 decision | BRD §1.2.2 | T-AC1.8-DEDICATED | Dedicated Story evidence path — to be assigned by SM | OUT OF WAVE 1 — dedicated Story |
| AC1.9 | Jira SA4E-460 §Acceptance Criteria | BRD §1.4, §7, M8 | T-AC1.9 | documents/SA4E-460/evidence/ac1.9-dual-engine-parity.json | OPEN |
| AC1.10 | Jira SA4E-460 §Acceptance Criteria | BRD §1.4, §3.1 | T-AC1.10 | documents/SA4E-460/evidence/ac1.10-test-summary.txt | OPEN |
| AC4.1 | Jira SA4E-463 §Acceptance Criteria; §4.1 | BRD BR-W1-08, §3.2 | T-AC4.1 | documents/SA4E-460/evidence/ac4.1-prompt-injection.test-report.txt | OPEN — gate |
| AC4.2 | Jira SA4E-463 §Acceptance Criteria; §4.1 | BRD §3.2 | T-AC4.2 | documents/SA4E-460/evidence/ac4.2-output-validation.log | OPEN — gate |
| AC4.3 | Jira SA4E-463 §Acceptance Criteria; §4.3; B-19 | BRD §1.3, BR-W1-07, §3.2 | T-AC4.3 | documents/SA4E-460/evidence/ac4.3-secret-surface-scan.json | OPEN — gate |
| AC4.4 | Jira SA4E-463 §Acceptance Criteria; §4.2 | BRD BR-W1-09/10, §3.2 | T-AC4.4 | documents/SA4E-460/evidence/ac4.4-quarantine-block-audit.json | OPEN — gate |
| AC4.5 | Jira SA4E-463 §Acceptance Criteria; §4.2/4.6 | BRD §2.4, BR-W1-02/06/12 | T-AC4.5 | documents/SA4E-460/evidence/ac4.5-provenance-idempotency.json | OPEN — gate |
| AC4.6 | Jira SA4E-463 §Acceptance Criteria; §4.4 | BRD BR-W1-11, §3.2 | T-AC4.6 | documents/SA4E-460/evidence/ac4.6-cross-project-isolation.test-report.txt | OPEN — gate |
| AC4.7 | Jira SA4E-463 §Acceptance Criteria; §4.6 | BRD BR-W1-04/13, §3.2 | T-AC4.7 | documents/SA4E-460/evidence/ac4.7-reindex-dimension-skip.json | OPEN — gate |
| AC4.8 | Jira SA4E-463 §Acceptance Criteria; §4.6; B-22 | BRD §1.3, BR-W1-12, §3.2 | T-AC4.8 | documents/SA4E-460/evidence/ac4.8-actor-audit.json | OPEN — gate |
| AC4.9 | Jira SA4E-463 §Acceptance Criteria; §4.5 | BRD BR-W1-14, §3.2 | T-AC4.9 | documents/SA4E-460/evidence/ac4.9-resource-controls.test-report.txt | OPEN — gate |
| AC4.10 | Jira SA4E-463 §Acceptance Criteria; §Objective | BRD §1.2.5, §3.2 | T-AC4.10 | documents/SA4E-460/SECURITY-ASSESSMENT.md + evidence/ac4.10-threat-exploit-summary.json | OPEN — gate |
| AC4.11 | Jira SA4E-463 §Acceptance Criteria; §4.5 | BRD §3.2, §7 | T-AC4.11 | documents/SA4E-460/evidence/ac4.11-security-boundaries.test-report.txt | OPEN — gate |

**Matrix semantics.**

- “Source requirement” is the authoritative Jira issue and section. Business interpretation does not replace the Jira wording.
- “Wave document” identifies the requirement location. FSD/TDD/STP/STC and test reports will be added to this shared D44 set; no separate SA4E-463 BRD is created.
- Test IDs and evidence paths are reservations for QA/Security, not claims of execution. A reserved path without a real file does not count as evidence.
- Status may become SIGNED only after the named evidence is present, the test passes, and the relevant reviewer signs it. AC1.8 can only be signed in its dedicated Story.

### 10.2 D44 Wave Artefact Set

The shared Wave 1 set must eventually contain BRD, FSD, TDD, STP, STC, RTM, TEST-REPORT, SECURITY-REVIEW, SECURITY-ASSESSMENT, DPG, RLN, STATUS.json and RUN-LOG.md, plus the AC-to-document-to-test-to-evidence matrix. UG applies only if a user-facing UI is introduced. This BRD is the single business-requirements artefact for both stories.

### 10.3 Diagram Set

Wave 1 uses draw.io as the editable diagram format; no Mermaid source is used. The combined business flow and anti-hack control view is supplied as:

![Wave 1 Business Flow](diagrams/wave1-business-flow.png)
*[Edit in draw.io](diagrams/wave1-business-flow.drawio)*

| # | Diagram | Image | Source (editable) |
|---|---------|-------|-------------------|
| 1 | Wave 1 grounded data preparation + six anti-hack control layers | [wave1-business-flow.png](diagrams/wave1-business-flow.png) | [wave1-business-flow.drawio](diagrams/wave1-business-flow.drawio) |

The diagram covers ingest → validate → mask/sanitise → quarantine → chunk → embed → store/index → retrieve → context/answer → audit, with the six SA4E-463 control layers visible.

---

## 11. Appendix

### 11.1 Glossary

| Term | Definition |
|------|------------|
| Chunk | A grounded passage within one logical document, with stable identity and complete citation metadata. |
| Logical document | The parent unit representing one source file/attachment; it may contain many chunks. |
| Quarantine | A state in which a new entry is retained for review but is not searchable/indexed. |
| Trust tier | Governed source rank; project file > user upload > web. |
| Fail closed | Deny the operation when required model, dimension, project or scope validation is absent or contradictory. |
| Reindex | Rebuild governed vectors after the embedding model/backend or dimension contract changes. |
| RRF_K=60 | Existing hybrid fusion constant; preserved and not redesigned by this wave. |
| Zero-write | Production vector/KB data is not changed without an explicit, approved, backup-verified operation. |
| D44 | User decision: one document/evidence set per wave, not per story. |
| C2 / B-19 / B-22 | Mandatory Wave 1 entry conditions: controlled migrations; pre-embed masking; actor-attributed audit. |

### 11.2 Reference Documents

| Document | Location |
|----------|----------|
| Epic BRD (read-only alignment source) | documents/SA4E-459/BRD.md |
| Wave 0' BRD | documents/SA4E-467/BRD.md |
| Wave 0' Security Assessment | documents/SA4E-467/SECURITY-ASSESSMENT.md |
| Wave 0' Security Review | documents/SA4E-467/SECURITY-REVIEW.md |
| Wave 0' RTM | documents/SA4E-467/RTM.md |
| Implementation plan | documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md |
| Jira SA4E-460 verbatim | C:/Users/ASUS/AppData/Local/Temp/opencode/jira-SA4E-460.md |
| Jira SA4E-463 verbatim | C:/Users/ASUS/AppData/Local/Temp/opencode/jira-SA4E-463.md |
| SM Wave 1 brief | C:/Users/ASUS/AppData/Local/Temp/opencode/ba-brief-wave1-460-463.md |
| BRD template | documents/templates/BRD-TEMPLATE.md |

### 11.3 Requirement Sources and Adjustments Register

| Source statement | Treatment in this BRD |
|-----------------|------------------------|
| SA4E-460 Scope 6 — web crawl, Jira/Confluence attachments | Jira/Confluence attachment expansion is not specified by a separate supplied AC and remains outside Wave 1 unless SM amends scope. Web ingest is explicitly deferred under AC1.8 decision. |
| SA4E-460 Out of scope — vector DB/ANN deferred | Obsolete after SA4E-467; Wave 1 reuses the existing pgvector/HNSW store (§1.2.4). |
| SA4E-463 DoD — security artifacts in documents/SA4E-454/ | Invalid current location; Wave 1 artifacts live under documents/SA4E-460/ (§1.2.5). |
| SA4E-463 audit — entry_id + user + project | Strengthened to the explicit actor attribution required by B-22; actor includes the relevant user/system identity without storing secrets. |
| SA4E-463 §4.3 — masking before embedding and before context return | Mandatory in Wave 1 under B-19; storage scans include vector/search_log/cache/audit surfaces. |
| Wave 0' Security C2 | Mandatory gate for migrations 009/010 and the chunk/vector schema. |
| Implementation Plan R2 — split web ingest if source/allowlist unclear | Basis for the explicit AC1.8 decision in §1.2.2. |

### 11.4 Business Acceptance Summary

Wave 1 is ready for sign-off when:

1. AC1.1–AC1.7 and AC1.9–AC1.10 plus AC4.1–AC4.11 have real evidence and reviewer signatures; AC1.8 is completed and signed in its dedicated Story.
2. C2, B-19 and B-22 evidence is accepted.
3. The wave metrics in §8 meet their targets.
4. The shared D44 dossier and traceability matrix are complete.
5. Phase 5/6 remain blocked until the SA4E-463 security gate is satisfied.
6. No production vector/KB write occurred and the release remains 1.56.0.

**End of BRD.**


## Addendum 2026-12-24 — trạng thái as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Verdict AC: **10/10 PASS** (chi tiết: `documents/SA4E-459/AC-VERIFICATION-REPORT.md` §7.4).
- Cấu hình: Không có cờ riêng. Cần kho chunk (controlled migration 010/020) trên database.
- Thay đổi: Wave C: page từ marker trang (49655ecd). Wave D: che khóa khi phát hiện chồng nhau (17d28922); IT-460-PG-01 chạy trên schema tách biệt UAT (d4ea1cef).
- Việc production (không tự thực hiện): P-6 re-ingest nếu muốn heading_path cho entry cũ; migration 010/020 trên production trong cửa sổ bảo trì.
- Chuyển trạng thái Jira: không thực hiện trong đợt này; đề xuất ở `.agents/tasks/sa4e-459-complete/user-actions.md`.

