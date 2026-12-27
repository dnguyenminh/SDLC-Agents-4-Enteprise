# Business Requirements Document (BRD)
## SDLC-Agents-4-Enterprise — SA4E-471: [P1] KB Doc-Graph: Backfill knowledge_graph_edges + Edge Lifecycle Sync + Multi-hop Expansion

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-471 (Story) — [P1] KB Doc-Graph: Backfill knowledge_graph_edges + Edge Lifecycle Sync + Multi-hop Expansion |
| Epic | SA4E-459 — KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening (In Progress) |
| Wave | **3** (parallel with SA4E-469 reranker + SA4E-470 CRAG) |
| Priority / Component | High (P1) / backend |
| Labels | backend, backfill, doc-graph, graph-rag, kb, p1, rag |
| Author | BA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft — Phase 1 requirements; implementation not started |
| Scope unit | Story BRD feeding the **Wave 3 document set** (D44: 1 document set = 1 wave, shared with SA4E-469 + SA4E-470) |
| Epic BRD | `documents/SA4E-459/BRD.md` |
| Jira | https://jiraassist.atlassian.net/browse/SA4E-471 |

---

## 1. Executive Summary

### 1.1 Business Context

The KB RAG Pipeline epic (`SA4E-459`) upgrades the SDLC-Agents-4-Enterprise knowledge base (KB) from a lexical-only store into a full RAG platform across 7 RAG types. The Graph RAG type (type 3 of the 7-type RAG evaluation, `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` §3.5.2) is already strong on the **code** side — the code graph holds 133,216 nodes / 117,924 edges — but the KB **doc-level** graph is a dead feature: the `knowledge_graph_edges` table holds **0 rows** although the engine ships four edge-creation strategies. `SA4E-471` is the Wave 3 story that brings the KB doc-graph back to life: backfill existing edges, give edges a full lifecycle, tie edges to chunks, and enable true multi-hop traversal on the KB path.

### 1.2 Problem Statement (measured baseline — PostgreSQL `sa4e_db`, 2026-12-15)

| Metric | Value | Meaning |
|--------|-------|---------|
| `graph_nodes` | 133,216 | code graph — strong |
| `graph_edges` | 117,924 | code graph — strong |
| `knowledge_graph_edges` (KB doc-level) | **0** | doc-graph is a dead feature |
| `knowledge_entries` | 34,564 | KB document corpus with zero edges |

Consequences:

- The question **"tài liệu nào liên quan tới quyết định Y"** (which documents are related to decision Y) cannot be answered from the KB — this is exactly the KB use case the code graph does not serve.
- Multi-hop traversal on the KB path is hard-coded to **1 hop**, so even with edges present the context expansion would remain minimal.
- The four edge strategies in code are unreachable in production: the table has never been populated, and the entry-update path does not sync edges.

### 1.3 Verified Current State (code facts — verified by BA on 2026-12-22)

| # | Fact | Source (verified) |
|---|------|-------------------|
| F1 | Four edge strategies exist: `TicketRefStrategy` → DISCUSSES (w=0.5), `FilePathRefStrategy` → REFERENCES (w=0.6), `ClassNameRefStrategy` → REFERENCES (w=0.6), `BelongsToStrategy` → BELONGS_TO (w=0.6) | `backend/src/modules/memory/engine/edge-on-ingest.ts:43-131` |
| F2 | A batch backfill function already exists: `extractAndInsertIngestEdges` (project filter + pagination, page size 1,000) — **reuse, do not re-implement** | `edge-on-ingest.ts:155-190` |
| F3 | Edge inserts are written idempotently (`INSERT OR IGNORE` / `ON CONFLICT (source_id, target_id, relation) DO NOTHING`) | `edge-on-ingest.ts:203-205`; admin route `routes/admin/kb-graph.ts:121-122` |
| F4 | Entry delete removes edges (`DELETE … WHERE source_id = ? OR target_id = ?`) — the delete side of the lifecycle exists | `engine/crud.ts:135-153` (line 138) |
| F5 | The entry-update path does **not** sync edges (`updateTags` updates tags only; no edge refresh on content change) | `engine/crud.ts:155-160` |
| F6 | KB graph fallback expands exactly **1 hop** ("Expand 1-hop neighbors") | `dispatchers/graph-fallback.ts:102-106` |
| F7 | Retrieval path hard-codes `maxDepth: 1` | `engine/retrieval/snapshot-retrieval.ts:183` |
| F8 | Generic `bfsGraph` already supports `maxDepth` (default 2; tests use up to 5) — the KB **caller** is the bottleneck, not the traversal engine | `engine/retrieval/graph-traversal.ts:77` |
| F9 | Canonical schema has **no** `UNIQUE(source_id, target_id, relation)`; the unique constraint exists only in the test fixture — the PG `ON CONFLICT` path (F3) requires a unique index that the canonical schema does not create | `schema/tables.ts:70-80`; `schema/indexes.ts:22-24`; `__tests__/edge-on-ingest.test.ts:34` |
| F10 | Additional edge writers exist: supersession dispatcher (`SUPERSEDES`) and admin populate-edges — extra edge sources the lifecycle must cover | `dispatchers/supersession.ts:42`; `routes/admin/kb-graph.ts:121-122` |

> **Note for SA:** `documents/ARCHITECTURE.md` (line 246) documents a stale `knowledge_graph_edges` schema (TEXT `id`, `source_entry_id`/`target_entry_id`, `relationship`). The live schema uses integer `id`, `source_id`/`target_id`, `relation` (`schema/tables.ts:70-80`). The FSD/TDD must be built on the live schema.

### 1.4 Solution Overview

**Step 1 — Backfill.** Run a batch backfill of `knowledge_graph_edges` over the entire existing entry corpus, reusing the existing `extractAndInsertIngestEdges` / batch-insert functions (F2) — no duplicate implementation. Log the number of edges created per strategy.

**Step 2 — Lifecycle.** Guarantee a full edge lifecycle: ingest creates edges; an entry **update** refreshes edges; an entry **delete** removes edges (F4 covers delete; F5 is the gap to close). Test all three; leave no orphan edges.

**Step 3 — Chunk-level edges.** After `SA4E-460` provides chunking, edges carry `entry_id` + `chunk_id` so citations point to the exact chunk and the question "which documents are related to decision Y" can be answered.

**Step 4 — Multi-hop.** Replace the hard-coded 1 hop (F6, F7) with a configurable depth (default **2**, ceiling **3**) plus a node cap, reusing the existing `bfsGraph` capability (F8). The code path keeps its current `maxDepth` (out of scope).

**Step 5 — Relations.** Record relations between entries — same ticket / same document / same topic — enough to find related documents.

**Step 6 — Cost control.** Cap the number of edges per entry, log the number of edges created, and run the backfill in batches so tables are not locked.

### 1.5 Business Value

| Value | Description |
|-------|-------------|
| Graph RAG for KB documents is revived | RAG type 3 of the 7-type evaluation moves from "code only" to "code + KB documents" |
| Related-document discovery | "Which documents are related to decision Y" becomes answerable, with a ground-truth test |
| Better citations | Chunk-level edges let the Wave 4 citation contract (SA4E-462) point to the exact chunk |
| Richer retrieval context | Multi-hop (depth 2) expansion enriches the context consumed by Wave 2 hybrid retrieval (SA4E-461) |
| Data hygiene | Lifecycle sync prevents orphan edges as the corpus evolves |

---

## 2. Business Objectives

| # | Objective | Quantified target | Source AC |
|---|-----------|-------------------|-----------|
| O1 | The doc-graph is alive in the real DB | `knowledge_graph_edges` > 0 after backfill, with per-strategy edge-count logs | AC-E.1 |
| O2 | The backfill is safe and repeatable | A second run produces **0** duplicate edges (enforced by a unique constraint) | AC-E.2 |
| O3 | The edge lifecycle is complete and tested | ingest → create, update → refresh, delete → remove; **0** orphan edges | AC-E.3 |
| O4 | KB multi-hop is configurable | Depth configurable (default 2, ceiling 3); depth 1 and depth 2 tested | AC-E.4 |
| O5 | The target question is answerable | "Which documents are related to decision Y" returns the correct documents in an automated test with ground truth | AC-E.5 |
| O6 | Edges are chunk-aware | Edges carry `entry_id` + `chunk_id` (after SA4E-460) so citations point to the exact chunk | AC-E.6 |
| O7 | Traversal cost is bounded | Node cap enforced; branch cuts logged as warnings | AC-E.7 |
| O8 | Both DB engines behave identically | Insert / update / delete parity on SQLite and PostgreSQL | AC-E.8 |
| O9 | The evidence is real | Unit + integration tests per AC with actual run evidence | AC-E.9 |

---

## 3. Scope & Constraints

### 3.1 In Scope

| # | Scope item (from Jira) | Mapped AC |
|---|------------------------|-----------|
| S1 | Backfill `knowledge_graph_edges` for all existing entries, reusing the existing batch backfill functions — no duplicate implementation | AC-E.1, AC-E.2 |
| S2 | Full edge lifecycle: ingest creates edges, entry **update** refreshes edges, entry **delete** removes edges; tests for all three; no orphan edges | AC-E.3 |
| S3 | Chunk-level edges: after SA4E-460, edges point to chunk + entry_id to answer "which documents are related to decision Y" | AC-E.5, AC-E.6 |
| S4 | KB multi-hop: configurable depth (default 2, ceiling 3) with node cap, replacing the hard-coded 1 hop | AC-E.4, AC-E.7 |
| S5 | Relations between entries: same ticket / same document / same topic — enough to find related documents | AC-E.1, AC-E.5 |
| S6 | Cost control: cap edges per entry, log edges created, run backfill in batches so tables are not locked | AC-E.1, AC-E.7 |
| S7 | Parity and evidence: SQLite + PostgreSQL parity for edge insert/update/delete; unit + integration tests with real-run evidence | AC-E.8, AC-E.9 |

### 3.2 Out of Scope

- **Code-graph expansion** — the code graph is already strong (133,216 nodes / 117,924 edges); not in scope.
- **Multi-hop on the code path** — the code path keeps its current `maxDepth` (ticket: "Multi-hop trên code path — giữ maxDepth hiện tại").
- **Vector / semantic leg** — owned by `SA4E-461` (hybrid retrieval), not this story.
- **Production writes** — prod `sa4e_db` stays ZERO-WRITE for vector/KB data until the User approves the final deploy (epic constraint K1).
- **Release engineering** — no version bump, no tag, no merge, no push (epic constraint K2; release stays 1.56.0).

### 3.3 Dependencies

| Dependency | Type | Status (2026-12-22) | Impact on this story |
|------------|------|---------------------|----------------------|
| `SA4E-460` — Document Chunking + Per-Chunk Embedding | Internal story (Wave 1) | **In Progress** | Chunk-level edges (AC-E.6) are gated on SA4E-460; the entry-level backfill (AC-E.1…AC-E.5) can proceed first |
| `SA4E-461` — Hybrid retrieval | Internal story (Wave 2) | Not started | Consumer of the multi-hop output; no hard gate for this story |
| Wave 3 document set (D44) | Governance | — | This BRD feeds the Wave 3 document set shared with SA4E-469 + SA4E-470 |
| Migration numbering (epic constraint K7) | Governance | — | `010` belongs to SA4E-460; the next free number is `011` — the SA must reserve a migration number for the unique index (see §3.5 note 1) |

### 3.4 Constraints & Governance

| # | Constraint | Source |
|---|-----------|--------|
| K1 | Prod `sa4e_db` is ZERO-WRITE for vector/KB data until the User approves the final deploy; all backfill/benchmark activity runs on UAT / `sa4e-test` first | Epic BRD §8.3, DPG W1–W7 |
| K2 | No version bump — the release stays `1.56.0` | Epic BRD §8.3 |
| K3 | Every mutating CLI follows **PLAN (read-only) → SM gate → APPLY (approved scope only)** | TDD 467 §4.8, DPG |
| K4 | Backfill must run in batches to avoid locking tables; cost caps per entry are mandatory (scope item S6) | Jira scope item 7 |
| K5 | Reuse existing functions (`extractAndInsertIngestEdges`, `bfsGraph`) — no duplicate implementations (scope items S1, S4) | Jira scope items 1, 4 |
| K6 | **D44**: 1 document set = 1 wave; this story BRD feeds the Wave 3 set (no standalone per-story dossier beyond this BRD + STATUS + RUN-LOG) | User decision 2026-12-18 |

### 3.5 Notes for SA (gaps the SA must resolve in the TDD)

1. **Missing unique index (F9).** AC-E.2 idempotency requires a canonical `UNIQUE(source_id, target_id, relation)` on both engines. Today the constraint exists only in the test fixture, and the PG `ON CONFLICT` insert path cannot work without it. The SA must design the unique-index migration (both dialects) and reserve the migration number (K7).
2. **Update-path gap (F5).** The SA must identify every entry-update path (mem_ingest upsert, `updateTags`, admin edit) and define the edge-refresh contract (what is deleted, re-extracted, re-inserted on update).
3. **Stale architecture doc.** `documents/ARCHITECTURE.md` line 246 shows an outdated `knowledge_graph_edges` schema — the TDD must use the live schema (`schema/tables.ts:70-80`) and schedule the doc fix.
4. **Edge-relation vocabulary.** The ingest strategies map every label to `relation='reference'` (`edge-on-ingest.ts:197-202`), while the supersession dispatcher writes `'SUPERSEDES'` and `crud.addEdge` defaults to `'RELATES_TO'`. The SA must define the canonical relation set needed for scope item S5 (same ticket / same document / same topic) so multi-hop can weight relations meaningfully.
5. **Chunk-id schema change.** AC-E.6 requires `chunk_id` on edges — the SA must specify whether this is a new column on `knowledge_graph_edges` (additive, nullable until SA4E-460 completes) and its FK behavior.

---

## 4. Acceptance Criteria (AC)

### 4.1 Acceptance criteria (verbatim from Jira SA4E-471)

| AC | Criterion (verbatim) |
|----|----------------------|
| AC-E.1 | Sau backfill, `knowledge_graph_edges` khác 0 và số edge được log kèm lý do từng chiến lược. |
| AC-E.2 | Backfill idempotent: chạy 2 lần không sinh edge trùng (ràng buộc unique đã có trong batch insert). |
| AC-E.3 | Vòng đời edge đầy đủ và có test: ingest tạo edge, update entry cập nhật edge, delete entry xóa edge (không để orphan edge). |
| AC-E.4 | Multi-hop KB: depth cấu hình được, mặc định 2, trần 3; có test depth = 1 và depth = 2. |
| AC-E.5 | Câu hỏi "tài liệu nào liên quan tới quyết định Y" trả đúng tài liệu liên quan — test tự động có nhãn ground truth. |
| AC-E.6 | Edge gắn với entry_id + chunk_id (sau SA4E-460) để citation trỏ đúng đoạn. |
| AC-E.7 | Không vượt node cap và log cảnh báo khi bị cắt nhánh. |
| AC-E.8 | Parity SQLite + PostgreSQL cho insert / update / delete edge. |
| AC-E.9 | Unit + integration test cho từng AC, bằng chứng chạy thật. |

> **BA note on AC-E.2:** the Jira wording assumes the unique constraint "đã có" (already exists). BA verification (fact F9, 2026-12-22) shows it exists **only in the test fixture**, not in the canonical schema (`schema/tables.ts:70-80` has no UNIQUE constraint; `schema/indexes.ts:22-24` creates only non-unique indexes). Satisfying AC-E.2 therefore **requires adding the unique index as part of this story** (both dialects). The SA must confirm the migration approach and reserved number (§3.5 note 1).

### 4.2 Traceability matrix (AC → planned test → evidence)

| AC | Planned test | Evidence location |
|----|--------------|-------------------|
| AC-E.1 | Backfill run over the corpus; count > 0; per-strategy log assertion | `documents/KB-RAG-PIPELINE/evidence/phase-1-doc-graph/backfill.report.json` |
| AC-E.2 | Run backfill twice; second run inserts 0 rows; duplicate-group count = 0 | same folder — idempotency report |
| AC-E.3 | Lifecycle suite: ingest creates / update refreshes / delete removes; orphan-edge scan = 0 | `__tests__/doc-graph-lifecycle.test.ts` (planned) |
| AC-E.4 | Multi-hop suite: depth 1 vs depth 2 expansion, ceiling 3 enforced | `__tests__/doc-graph-multi-hop.test.ts` (planned) |
| AC-E.5 | Ground-truth fixture: "tài liệu nào liên quan tới quyết định Y" returns the labeled documents | `__tests__/fixtures/doc-graph-ground-truth.json` (planned) |
| AC-E.6 | Edge row carries entry_id + chunk_id; citation maps to the chunk | integration test (gated on SA4E-460) |
| AC-E.7 | Node-cap test: expansion stops at cap; warning log emitted on cut | multi-hop suite (planned) |
| AC-E.8 | Parity suite run on SQLite and PostgreSQL with identical results | integration test, both engines |
| AC-E.9 | Full unit + integration run recorded | `evidence/phase-1-doc-graph/` + RUN-LOG |

> Test file names are **planned** (BA proposal) — QA/SA finalize them in the Wave 3 document set.

### 4.3 Definition of Done (from the Jira ticket)

- AC-E.1 through AC-E.9 pass.
- Evidence stored in `documents/KB-RAG-PIPELINE/evidence/phase-1-doc-graph/`.
- `npm run build` + `npm run test:unit` + `npm run lint:lines` green.
- KB sync: `mem_ingest_file` + `mem_ingest`.
- Wave 3 D44 document set complete (BRD + FSD + TDD + STP + STC + TEST-REPORT + DPG + RLN + SECURITY-REVIEW + STATUS.json + RUN-LOG.md; UG only if a UI appears — this story has none).

---

## 5. Stakeholders

| Role | Name / Team | Responsibility | Source |
|------|-------------|----------------|--------|
| Reporter / requester | Duc Nguyen Minh | Raised the story; approves the production deploy (K1) | Jira reporter |
| Assignee | — (unassigned) | Implementation | Jira assignee = null |
| Coordinator | SM agent | Wave 3 dispatch, quality gates, Jira transitions, DOCX attachment | `documents/KB-RAG-PIPELINE/STATUS.json` |
| Requirements | BA agent | This BRD (Phase 1) | This document |
| Technical architecture | SA agent | TDD: unique-index migration, update-path contract, relation vocabulary, chunk_id schema (§3.5) | Phase 3 |
| Implementation | DEV agent | Code + unit/integration tests (Phase 5) | Pipeline |
| Verification | QA agent | STP/STC/TEST-REPORT, AC-E.x sign-off, evidence admissibility (Phases 4/6) | Pipeline |
| Security | Security agent | SECURITY-REVIEW for the backfill CLI and edge data paths | Wave gate |
| Operations | DevOps agent | DPG/RLN: batched backfill runbook (PLAN→APPLY, backup, maintenance window) | Phase 7 |
| User / approver | Duc Nguyen Minh | Final deploy approval; ZERO-WRITE policy owner | Epic governance |

---

## 6. Risks & Mitigations

### 6.1 Risks

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| R1 | Backfill over 34,564 entries locks tables or runs too long | High | Medium | Batched run (existing pagination, F2); PLAN→APPLY CLI (K3); validated backup + maintenance window before any prod run (K1); dry-run on `sa4e-test` first |
| R2 | Edge explosion — a dense corpus produces too many edges per entry, degrading quality and storage | High | Medium | Cap edges per entry (scope S6); log edges created per strategy (AC-E.1); measure recall/noise before making multi-hop default-on |
| R3 | Orphan edges after entry updates/deletes | Medium | High (currently unhandled — F5) | Lifecycle sync + tests for all three paths (AC-E.3); delete side already exists (F4); update path is the new work |
| R4 | AC-E.6 blocked by SA4E-460 (In Progress) | Medium | Medium | Ship the entry-level backfill first (explicitly allowed by the ticket dependency note); chunk edges gated on SA4E-460 completion |
| R5 | Multi-hop cost/latency blow-up at depth 2–3 | Medium | Medium | Depth ceiling 3 + node cap + cut-branch warning logs (AC-E.7); reuse `bfsGraph` (F8) instead of writing a new traversal; measure before defaulting to depth 2 |
| R6 | SQLite/PostgreSQL divergence (unique index, conflict handling) | Medium | Medium | AC-E.8 parity tests on both engines; SA designs the unique-index migration for both dialects (§3.5 note 1) |
| R7 | False edges (regex-based strategies) degrade retrieval quality | Medium | Medium | Per-strategy weights + logs (AC-E.1); ground-truth test (AC-E.5); measure quality before the Wave 6 gate; relations vocabulary defined by SA (§3.5 note 4) |
| R8 | Unauthorized write to production vector/KB data | High | Low | K1 ZERO-WRITE; UAT/`sa4e-test` first; DevOps runbook gate (DPG); SM approval before any prod run |

### 6.2 Assumptions

- **A1.** The entry-level backfill does **not** wait for SA4E-460; only chunk-level edges (AC-E.6) wait for it (per the ticket dependency note).
- **A2.** The existing `bfsGraph` traversal engine (F8) is reused for KB multi-hop; no traversal rewrite.
- **A3.** The code path keeps its current `maxDepth` (explicitly out of scope).
- **A4.** Wave 3 uses one shared document set (D44); this story BRD is the story-level input, not a standalone dossier.
- **A5.** This story is backend-only (component = backend) ⇒ no UG requirement for this story; the wave-level UG decision follows D44.
- **A6.** Measured baseline numbers (34,564 entries / 0 edges) come from the 2026-12-15 prod probe; the backfill runbook must re-probe the live counts before applying (counts may have grown).

---

## Appendix A — Related Tickets & Documents

| Item | Location |
|------|----------|
| Epic BRD | `documents/SA4E-459/BRD.md` |
| Implementation plan §3.5.7 (story scope + AC group) | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` |
| Workstream status | `documents/KB-RAG-PIPELINE/STATUS.json` |
| Dependency SA4E-460 (chunk + chunk_id) | Jira — In Progress (Wave 1) |
| Parallel Wave 3 stories | SA4E-469 (reranker), SA4E-470 (CRAG) |
| Jira ticket | https://jiraassist.atlassian.net/browse/SA4E-471 |
| Canonical epic diagrams (Wave 0') | `documents/SA4E-459/diagrams/` — Wave 3 diagrams are produced with the Wave 3 document set |

---

*End of BRD — SA4E-471 v1.0, generated by BA Agent on 2026-12-22. Sources: Jira SA4E-471 (fetched 2026-12-22), `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` §3.5.7, `documents/SA4E-459/BRD.md`, and code verification of `backend/src/modules/memory/**` + `backend/src/engine/retrieval/**` (facts F1–F10).*


## Addendum 2026-12-24 — trạng thái as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Verdict AC: **9/9 PASS** (chi tiết: `documents/SA4E-459/AC-VERIFICATION-REPORT.md` §7.4).
- Cấu hình: kbRag.docGraphEnabled (mặc định TẮT), docGraphMaxDepth 2 (trần 3), docGraphNodeCap 200; trạng thái kbRagStatus.docGraphEdgeCount.
- Thay đổi: Wave B1 (3a666c5e): sửa ON CONFLICT không có unique constraint (cạnh luôn = 0 trên production).
- Việc production (không tự thực hiện): P-12: sau backup production, npm run kb:docgraph:backfill:plan rồi :apply (KB_CHUNK_ALLOW_WRITE, KB_CHUNK_BACKUP_VERIFIED, KB_CHUNK_ALLOW_PROD=1).
- Chuyển trạng thái Jira: không thực hiện trong đợt này; đề xuất ở `.agents/tasks/sa4e-459-complete/user-actions.md`.

