# Business Requirements Document (BRD)
## SDLC-Agents-4-Enterprise — SA4E-478: KB Web Ingest (AC1.8) — Allowlist Domain Crawl → Markdown + Provenance

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-478 (Story, id 14366) |
| Title | [P2] KB Web Ingest (AC1.8): allowlist domain crawl → markdown + provenance URL/fetched_at/content_hash |
| Parent Epic | SA4E-459 — KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening |
| Priority / Status | Medium / To Do (created 2026-12-18 by Duc Nguyen Minh) |
| Labels | `ac1.8`, `deferred`, `kb`, `rag`, `web-ingest` |
| Author | BA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft — awaiting SM review and scope approval |
| Authoritative sources | Jira `SA4E-478` description (SM, 2026-12-18); Wave 1 BRD `documents/SA4E-460/BRD.md` §1.2.2 (commit `e614e7cb`); `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` §2.3 gap A6 + §3.1 scope item 10; Wave 1 hardening conditions (C2, B-19, B-22) and AC4.2/AC4.4/AC4.6 |

---

## 1. Executive Summary

**What.** SA4E-478 is the dedicated story that delivers **KB Web Ingest**: fetch web pages from an **SM-approved domain allowlist**, convert them to **markdown**, and ingest them into the KB as governed entries carrying full **provenance** (`URL`, `fetched_at`, `content_hash`, `source`, trust tier `web`, `actor`).

**Why.** The KB today has **no URL/web ingest path at all** — `IMPLEMENTATION_PLAN.md` §2.3 gap **A6** records that `ingest_url|url_ingest|web_url` returns 0 hits in `backend/src`. The RAG pipeline (Epic SA4E-459) therefore cannot yet learn from web sources. At the same time, web content is **untrusted external input**: fetching it before the ingest path is hardened would add an external attack surface (SSRF, redirect abuse, poisoning, secret/PII leakage).

**Decision history.** AC1.8 of SA4E-460 (Wave 1) defined web ingest as a **conditional** criterion:

> **AC1.8 (verbatim, from SA4E-460):** Web ingest (nếu triển khai): URL ngoài allowlist bị từ chối; mỗi entry có URL + fetched_at + content_hash.

The Wave 1 BRD (§1.2.2, commit `e614e7cb`) decided that **AC1.8 is OUT OF SCOPE for Wave 1**, because the supplied scope defines no approved web-source catalogue, no domain allowlist, no redirect/SSRF policy, no fetch lifecycle/retention and no full provenance contract; implementing web crawl inside Wave 1 would add an external attack surface before the hardened ingest path (`SA4E-463`) exists. To keep AC1.8 from hanging silently, SM created **SA4E-478** (2026-12-18) as its dedicated owner story. AC1.8 can be **signed only in this story** (reserved test ID `T-AC1.8-DEDICATED`).

**Business value.** Once delivered, KB consumers can ask questions over approved web knowledge with citations traceable to the exact source URL and fetch time; Security and Operations get an auditable, allowlist-gated, idempotent web-ingest path that reuses the Wave 1 hardening instead of creating a new one.

**Placement.** The story is **not assigned to any wave** (Wave 1–6). SM proposal recorded in the ticket: schedule it in a **later wave after Wave 1 (`SA4E-460` + `SA4E-463`) hardening completes**. Adding web ingest to Wave 1 without an explicit SM-approved scope amendment is forbidden (change control, Wave 1 BRD §1.2.2).

---

## 2. Business Objectives

| # | Objective | Quantified target | Source |
|---|-----------|-------------------|--------|
| O1 | Controlled web sources | 100% of ingested web entries originate from a domain in the SM-approved allowlist; 100% of non-allowlisted URLs are rejected with an explicit reason and an audit record; 0 entries created from rejected URLs | Jira §1; AC1.8 |
| O2 | Complete provenance | 100% of web entries carry non-null `URL`, `fetched_at`, `content_hash`, `source`, trust tier (`web`) and `actor` — queryable and citable | Jira §4; AC1.8 |
| O3 | Safe fetch (SSRF/redirect) | 0 fetches reach private/link-local/metadata/reserved IPs; only allowlisted schemes; redirect chains bounded and re-validated hop-by-hop | Jira §2 |
| O4 | Deterministic fetch lifecycle | Timeout, max size, content-type allowlist, encoding, retry/backoff and retention all enforced; limit breaches fail explicitly — no partial or silent ingest | Jira §3 |
| O5 | Reuse of Wave 1 hardening | Web content passes B-19 pre-embed masking, AC4.4 quarantine + trust tier, B-22 actor audit and AC4.6 fail-closed isolation; secret scan over vector/search_log/cache/audit surfaces = 0 findings | Jira §5 |
| O6 | Poisoning resistance | Anomalous mass-insert from one source is detected and audited (AC4.2); fetched web content is treated strictly as data, never as instruction | Jira §6; AC4.2 |
| O7 | Idempotent re-fetch | Re-fetching/re-ingesting the same URL + project yields 0 duplicate entries; `content_hash` drives change detection; cleanup respects FK order | AC1.8; AC1.4 pattern |
| O8 | Admissible evidence | Unit + integration tests with real-run evidence per UG evidence policy; reserved test ID `T-AC1.8-DEDICATED`; AC1.8 signed only in this story | Jira §7 |

---

## 3. Scope & Constraints

### 3.1 In Scope

1. **Web ingest path**: URL input → allowlist gate → safe fetch → **HTML → markdown conversion** → ingest as a KB entry flowing through the SA4E-460 chunking + per-chunk embedding pipeline.
2. **Domain allowlist mechanism**: SM-approved web-source catalogue + allowlist; non-allowlisted URLs rejected with an explicit, auditable error.
3. **Redirect + SSRF policy**: scheme allowlist (http/https), block private/link-local/metadata/reserved IPs (including after DNS resolution), bounded redirect chain with per-hop re-validation against the allowlist.
4. **Fetch lifecycle**: timeout, max size, content-type allowlist, encoding handling, retry/backoff, retention of fetched artefacts/records.
5. **Provenance contract** (business level; physical schema is SA's TDD decision): `URL`, `fetched_at`, `content_hash`, `source`, trust tier (`web`), `actor`.
6. **Reuse of Wave 1 hardening**: PII/credential masking before embedding (B-19), quarantine + trust tier before indexing (AC4.4), audit with actor (B-22), fail-closed project/scope isolation (AC4.6), mass-insert detection (AC4.2).
7. **Idempotent re-fetch / re-ingest** with content-hash change detection.
8. **Tests + real evidence** for every AC of this story (reserved ID `T-AC1.8-DEDICATED`).

### 3.2 Out of Scope

- Adding web ingest to **Wave 1** (`SA4E-460`/`SA4E-463`) — requires an SM-approved scope amendment (Wave 1 BRD §1.2.2).
- **General-purpose open-web crawling**: only URLs/domains in the approved allowlist catalogue; no crawling of arbitrary domains, no following links outside the allowlist.
- Jira/Confluence attachment expansion (no AC; Wave 1 BRD §1.2.3 boundary).
- Multimodal/image ingest and OCR (`SA4E-473`); generation/citations (`SA4E-462`); reranking/CRAG/doc-graph (later waves).
- New vector stores, new embedding models, or rewriting Wave 0'/Wave 1 primitives (`EmbeddingService`, ONNX 384-dim backend, `PiiDetector`/`CredentialDetector`, `IsolationLayer`, path safety, quarantine, audit tables).
- Any write to production `sa4e_db` vector/KB data; version bump, tag, merge, push or VSIX publish (release remains `1.56.0`).
- New user-facing UI (CLI/API driven; if a UI appears, UI spec + real screenshot evidence become mandatory before closure).

### 3.3 Constraints

| # | Constraint | Source |
|---|-----------|--------|
| K1 | UAT-only execution (`sa4e_db_uat`); production `sa4e_db` vector/KB data stays zero-write until User approval | Epic BRD; DPG |
| K2 | Reuse existing primitives — no duplicate wrappers/helpers (no-workaround rule) | IMPLEMENTATION_PLAN §2.2/§2.5 |
| K3 | Size gate: new/changed `.ts` under `backend/src` ≤ 200 lines/file, ≤ 20 SLOC/function (`npm run lint:lines`) | IMPLEMENTATION_PLAN §0.4 |
| K4 | Draw.io only for diagrams — no Mermaid | AGENTS.md |
| K5 | No release actions; version remains `1.56.0` | IMPLEMENTATION_PLAN §0.2 |
| K6 | Schema changes (if any) go through a controlled deploy gate with a migration ledger — never from the application boot path (O-1/C2 lesson) | Wave 1 BRD §1.3 C2 |
| K7 | AC1.8 is signed only in this story (`T-AC1.8-DEDICATED`) | Wave 1 BRD §1.2.2; Jira §7 |
| K8 | Web content is untrusted: trust tier `web` is the lowest tier; quarantine before indexing; content is data, never instruction | AC4.1–AC4.5; Jira §5 |
| K9 | SM approves source catalogue + allowlist + priority before implementation; do not self-add to any wave | Jira description |
| K10 | D44: the full dossier set (BRD → FSD → TDD → STP/STC/RTM → TEST-REPORT → SECURITY → DPG/RLN → STATUS/RUN-LOG) is produced when SM schedules this story into a wave | D44 decision (User, 2026-12-18) |

### 3.4 Entry Conditions (mandatory before implementation)

The Jira description lists 7 mandatory requirements; they are the entry gates of this story:

| # | Entry condition | Owner | Verifiable by |
|---|----------------|-------|---------------|
| E1 | Web-source catalogue + domain allowlist approved by SM | SM | Approved catalogue recorded under `documents/SA4E-478/` |
| E2 | Redirect + SSRF policy: scheme allowlist, block private/link-local/metadata IPs, bounded redirect chains | Security + SA | Policy documented in FSD/TDD; SSRF test suite |
| E3 | Fetch lifecycle: timeout, max size, content-type allowlist, encoding, retry/backoff, retention | SA + SM | Limits configured and tested |
| E4 | Per-entry provenance: URL + fetched_at + content_hash + source + trust tier (web) + actor | SA | Schema + integration test |
| E5 | Reuse Wave 1 hardening: B-19 masking, AC4.4 quarantine + trust tier, B-22 audit actor, AC4.6 isolation | SA + DEV | Security regression tests |
| E6 | Anomalous mass-insert detection from one source (AC4.2) | DEV + QA | Detection test |
| E7 | Real evidence per UG evidence policy; AC1.8 signed only here (`T-AC1.8-DEDICATED`) | QA + BA | Evidence files under `documents/SA4E-478/evidence/` |

### 3.5 Dependencies & Related Tickets

| Ticket / dependency | Type | Relationship |
|--------------------|------|--------------|
| SA4E-459 | Epic | Parent — owns the wave map; this story is an extension story of the epic |
| SA4E-460 | Story | Provides the chunking + metadata + per-chunk embedding pipeline that web entries flow through; its AC1.8 is the conditional AC this story owns |
| SA4E-463 | Story | Provides the hardening (quarantine, trust tier, masking, audit, isolation, injection resistance) that web ingest must pass through — **hard gate** |
| SA4E-467 | Story (Done) | Provides the governed pgvector/HNSW store + provenance baseline (Wave 0') |
| SA4E-473 | Story | Related: multimodal ingest — web images are not embedded here |
| Wave 1 hardening conditions | Compliance | C2 (migration governance), B-19 (pre-embed masking), B-22 (actor audit) must be closed before web ingest implementation |
| UAT database | Infrastructure | `sa4e_db_uat` is the only writable environment |
| SM scope approval | Governance | Source catalogue, allowlist, wave placement, priority |

---

## 4. Acceptance Criteria (AC)

> The canonical AC of this story is **AC1.8** (reproduced verbatim from `SA4E-460`). The story decomposes it into testable sub-criteria AC1.8.1 … AC1.8.8 so each Jira mandatory requirement is independently verifiable. All AC are **OPEN** until real-run evidence is signed by the relevant reviewer.

| AC | Verbatim / derived criterion | Source requirement | Reserved test ID | Status |
|----|------------------------------|--------------------|------------------|--------|
| **AC1.8** | *Web ingest (nếu triển khai): URL ngoài allowlist bị từ chối; mỗi entry có URL + fetched_at + content_hash.* | Jira `SA4E-460` §AC1.8; `SA4E-478` description | `T-AC1.8-DEDICATED` | OPEN |
| AC1.8.1 | A URL whose domain is **not** in the SM-approved allowlist is **rejected** before any fetch; the rejection is logged with an attributable reason and creates **no** entry, chunk or vector. | Jira §1; AC1.8 clause 1 | T-AC1.8-DEDICATED-01 | OPEN |
| AC1.8.2 | A URL **inside** the allowlist is fetched, converted to markdown, and ingested as a KB entry. | Jira title; §3.1 | T-AC1.8-DEDICATED-02 | OPEN |
| AC1.8.3 | Every ingested web entry carries **non-null** `URL`, `fetched_at`, `content_hash`, `source`, trust tier (`web`) and `actor`; the values are queryable and citable. | Jira §4; AC1.8 clause 2 | T-AC1.8-DEDICATED-03 | OPEN |
| AC1.8.4 | **SSRF/redirect safety**: only allowlisted schemes (http/https) are fetched; private/link-local/metadata/reserved IPs are blocked before the request and after DNS resolution; redirect chains are bounded and each hop is re-validated against the allowlist. | Jira §2 | T-AC1.8-DEDICATED-04 | OPEN |
| AC1.8.5 | **Fetch lifecycle** enforced: timeout, max size, content-type allowlist, encoding handling, retry/backoff and retention; a limit breach fails explicitly and produces no partial or silent ingest. | Jira §3 | T-AC1.8-DEDICATED-05 | OPEN |
| AC1.8.6 | **Hardening reuse**: web content passes B-19 pre-embed masking, AC4.4 quarantine + trust tier, B-22 actor audit and AC4.6 fail-closed isolation; a post-ingest scan of vector/search_log/cache/audit surfaces returns 0 secret/PII findings; injection-like page text cannot alter agent behaviour. | Jira §5 | T-AC1.8-DEDICATED-06 | OPEN |
| AC1.8.7 | **Mass-insert detection**: anomalous mass-insert from a single source is detected and audited (AC4.2). | Jira §6 | T-AC1.8-DEDICATED-07 | OPEN |
| AC1.8.8 | **Idempotent re-fetch**: re-fetching/re-ingesting the same URL + project creates 0 duplicate entries; `content_hash` drives change detection; cleanup respects FK order. | AC1.8; AC1.4 pattern | T-AC1.8-DEDICATED-08 | OPEN |

**Acceptance semantics.** An AC may move to **SIGNED** only after: (1) the reserved evidence file exists under `documents/SA4E-478/evidence/` with real-run content, (2) the test passes on the current build (not a mock), and (3) the named reviewer signs it — SM for scope/allowlist ACs, Security for SSRF/hardening ACs (AC1.8.4, AC1.8.6, AC1.8.7). A skipped or mock-only test is never counted as a pass. AC1.8 itself can **only** be signed in this story.

---

## 5. Stakeholders

| Role | Name / team | Responsibility | Source |
|------|-------------|----------------|--------|
| Epic reporter / Product Owner | Duc Nguyen Minh | Owns epic scope, wave order, source catalogue approval and final deploy approval | Jira reporter/creator of SA4E-478 |
| Scrum Master / Release Owner | SM — KB-RAG-PIPELINE | Approves scope (allowlist catalogue, fetch policy), wave placement and priority; gates implementation and sign-off | Jira description ("SM duyệt scope + ưu tiên"); Wave 1 BRD §1.2.2 |
| Business Analyst | BA Agent | This BRD; AC1.8 traceability and sign-off matrix | This document |
| Technical Architect | TA Agent | FSD enrichment without widening scope | Role matrix |
| Solution Architect | SA Agent | TDD: provenance schema, fetch lifecycle design, SSRF controls, migration plan (deploy gate per C2) | Role matrix |
| Developer | DEV Agent | Implementation reusing Wave 1 primitives, on UAT only | Role matrix |
| QA Agent | QA Agent | STP/STC/RTM from §4; real-run evidence; executes `T-AC1.8-DEDICATED` | Role matrix; Jira §7 |
| Security Agent | Security Agent | SSRF/redirect threat model, exploit tests, hardening regression verdict | Role matrix; Jira §2/§5 |
| DevOps Agent | DevOps Agent | DPG/RLN for the wave that hosts this story | Role matrix |
| Operations / DBA | Platform team | Backup-verified UAT operations; prod actions only after User approval | DPG/RLN process |

---

## 6. Risks & Mitigations

### 6.1 Risks

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| RR-1 | **SSRF** — a fetch reaches internal/metadata services via redirect, DNS rebinding or encoded IP | Critical | Medium | Entry gate E2: scheme allowlist; block private/link-local/metadata/reserved ranges before request and after DNS resolution; bounded redirect chain with per-hop allowlist re-validation; SSRF suite (AC1.8.4) + Security review |
| RR-2 | **Web content poisoning / prompt injection** enters the KB before hardening is complete | High | Medium | Implementation gated behind Wave 1 hardening (`SA4E-463` hard gate); quarantine + trust tier `web` (AC4.4); content treated as data only (AC4.1); mass-insert detection (AC4.2 / AC1.8.7) |
| RR-3 | **Secret/PII leakage** from web pages into vector/search log/cache/audit | High | Medium | B-19 pre-embed masking (E5); post-ingest surface scan = 0 findings (AC1.8.6) |
| RR-4 | **Unbounded crawl / DoS / cost blow-up** (huge pages, redirect loops, aggressive re-fetch) | Medium | Medium | Allowlist only (no open web); max size + timeout + redirect cap (E3); retry/backoff; rate limit aligned with AC4.9 |
| RR-5 | **Stale/duplicate web content** pollutes retrieval (page changed, re-fetch variants) | Medium | High | `content_hash` change detection + idempotent re-fetch (AC1.8.8); `fetched_at` freshness visible in provenance; retention policy (E3) |
| RR-6 | **Scope creep into Wave 1** via the conditional AC1.8 wording | Medium | Medium | Change control in Wave 1 BRD §1.2.2; this BRD K7/K9; any addition requires an SM scope amendment + matrix update |
| RR-7 | **O-1 recurrence** — a new schema applied from the boot path, bypassing the deploy gate | High | Low | Constraint K6/C2: controlled deploy gate + migration ledger + health reconciliation; QA verifies the boot path is schema-read-only |
| RR-8 | **Silent failure / partial ingest** (empty markdown entry indexed) | Medium | Medium | Explicit failure states (AC1.8.5); empty extraction is never ingested silently; failed state is terminal until an authorised re-fetch |
| RR-9 | **Mock-only or stale evidence** declared as a pass | Medium | Medium | UG evidence policy (Jira §7); real-run evidence on the current build; a skipped test never counts as a pass (AC1.8.8 semantics) |
| RR-10 | **Legal/ToS exposure** from crawling third-party sites | Medium | Low | SM-approved source catalogue (E1) is the business approval gate; retention policy defined before implementation |

### 6.2 Assumptions

- The existing Wave 1 primitives (masking detectors, isolation layer, path safety, quarantine, audit tables, chunking/embedding pipeline, pgvector/HNSW store) remain compatible and can be reused or extended without changing their business contract.
- Fetching is a **static HTTP(S) fetch** of server-rendered pages; JavaScript rendering / headless browsing is not assumed (see Open Question Q1).
- The SM-approved allowlist is small and curated; this story does not build an open-ended crawler.
- Project/scope identity is available from the authenticated request context and cannot be overridden by the request body.
- PostgreSQL 16.13 + pgvector 0.8.2 remain the UAT engine; SQLite keeps equivalent logical behaviour (dual-engine parity discipline).
- The 384-dim ONNX embedding contract is unchanged; a change triggers the AC4.7 reindex path.

### 6.3 Open Questions (for SM — must be answered before implementation)

| # | Question | Default if unanswered |
|---|----------|----------------------|
| Q1 | Are JavaScript-rendered pages in scope (headless rendering), or is a static HTML fetch sufficient? | Static fetch only — JS-heavy pages fail explicitly with a reason |
| Q2 | Which domains/sources are in the first approved allowlist catalogue? | None — implementation cannot start (entry gate E1) |
| Q3 | What retention period applies to fetched artefacts and provenance records? | SM/platform decides before E3 sign-off |
| Q4 | Do authenticated/private web sources (cookies, tokens) need support? | Out of scope unless SM adds it with an AC |
| Q5 | Which wave hosts this story, and does it depend on Wave 1 close-out? | Proposed: a later wave after Wave 1 hardening; SM decides |
| Q6 | robots.txt / ToS compliance check for allowlisted sources? | SM/PO decision recorded in the source catalogue (E1) |

---

## Appendix A — Source Excerpts

**Jira SA4E-478 (SM description, 2026-12-18) — mandatory requirements before implementation (faithful summary):**

1. Web-source catalogue + domain allowlist approved by SM.
2. Redirect + SSRF policy: scheme allowlist, block private/link-local/metadata IPs, bounded redirect chains.
3. Fetch lifecycle: timeout, max size, content-type allowlist, encoding, retry/backoff, retention.
4. Per-entry provenance: URL + fetched_at + content_hash + source + trust tier (web) + actor.
5. Reuse Wave 1 hardening: PII/credential masking before embedding (B-19), quarantine + trust tier (AC4.4), audit with actor (B-22), fail-closed isolation (AC4.6).
6. Anomalous mass-insert detection from one source (AC4.2).
7. Real evidence per UG evidence policy; AC1.8 signed only in this story (reserved test ID `T-AC1.8-DEDICATED`).

**Owner/priority (Jira):** SM approves scope + priority; not yet in Wave 1–6 (proposal: a later wave after Wave 1 `SA4E-460` + `SA4E-463` hardening completes). Do not self-add to Wave 1 — an SM scope amendment is required.

**Traceability (Jira):** AC1.8 is reproduced verbatim in the Wave 1 BRD §3.1 and the matrix §10.1 with status **OUT OF WAVE 1 — dedicated Story**.

### Glossary

| Term | Definition |
|------|------------|
| AC1.8 | Conditional acceptance criterion of SA4E-460 (Wave 1) governing web ingest; owned by SA4E-478 |
| D44 | User decision (2026-12-18): one complete SDLC dossier per wave; a wave is Done only when the dossier is complete |
| Trust tier | Source trust level (project file > user upload > web); web is the lowest tier |
| B-19 / B-22 / C2 | Wave 1 entry conditions: pre-embed masking / actor-attributed audit / migration governance |
| SSRF | Server-Side Request Forgery — an attacker induces the server to fetch internal resources |
| T-AC1.8-DEDICATED | Reserved test ID under which AC1.8 may only be signed (this story) |
| Provenance | The mandatory record attached to every ingested entry: URL, fetched_at, content_hash, source, trust tier, actor |

### Reference Documents

| Document | Link / location |
|----------|-----------------|
| Wave 1 BRD (AC1.8 decision §1.2.2) | `documents/SA4E-460/BRD.md` |
| Epic BRD (wave map, dependencies) | `documents/SA4E-459/BRD.md` |
| Implementation plan (gap A6, scope item 10) | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` |
| Workstream status | `documents/KB-RAG-PIPELINE/STATUS.json` |
| Wave 1 DPG / RLN | `documents/SA4E-459/DPG.md`, `documents/SA4E-459/RLN.md` |


## Addendum 2026-12-24 — trạng thái as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Verdict AC: **8/8 PASS** (chi tiết: `documents/SA4E-459/AC-VERIFICATION-REPORT.md` §7.4).
- Cấu hình: kbRag.webIngestEnabled (mặc định TẮT), webIngestAllowlist (rỗng = từ chối hết), webIngestMaxBytes 2000000, webIngestTimeoutMs 10000, webIngestMaxRedirects 3, webIngestRetries 2, webIngestMassInsertMax 20.
- Thay đổi: Wave B3 (805738e1). Wave D: parity PG chạy lần đầu (17d28922).
- Việc production (không tự thực hiện): Chọn allowlist cho production (chỉ tên miền tin cậy) trước khi bật.
- Chuyển trạng thái Jira: không thực hiện trong đợt này; đề xuất ở `.agents/tasks/sa4e-459-complete/user-actions.md`.

