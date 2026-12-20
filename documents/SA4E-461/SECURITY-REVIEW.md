# 🔒 Security Review — SA4E-461 (Wave 2 — hybrid scope)

> **Phase 3.7 artefact** — code & configuration security review of the wave-scoped delivery **D44 — Wave 2 (hybrid scope)**.
> Companion: `SECURITY-ASSESSMENT.md` (Phase 5.7). Full evidence tables: §3.
> **Version 2.3 — amendment of v2.2** (C7 stage 2): **Lot 1.5 re-verification — verdict PASS** (§8.4). FIX-461-04/05/06/07/08 read from the committed Lot 1.5 commits (`d51755c0` / `b4d2e179` / `05a85617`, design TDD v2.3 `c2c030af` §5.7); SEC-461-09/10/11/12/13 → **FIXED-VERIFIED**; Security's INDEPENDENT test-oracle re-run (22 files / 132 tests PASS — §8.4); TS-13 is the first RUNTIME exercise of the SEC-461-13 vector (non-vacuous, §8.4); governed-audit wiring (§5.7.6) verified incl. the deviation-3 closure; **6 SM-approved DEV deviations dispositioned** (§8.4); **SEC-461-04 envelope RESTORED for the kb-graph family** — deferral stands conditionally (§5.4 v2.3 update); **C7 fully CLOSED (both stages)**; AC2.6 layer 2 FIXED-VERIFIED; C4 unchanged (vector leg = Lot 2). 
> **Version 2.1 — amendment of v2.0** (commit `b31406f6`): adds **SEC-461-08** (top-level `_projectContext` forgery — the SA "SEC-W2-NEW-01" working finding, independently code-verified TRUE by Security this session), reviews the TDD v2.1 `c603aa4d` §5.6 fix design (FIX-461-01/02/03), and records the **SEC-461-04 disposition** (call-path RBAC deferral confirmed). v2.0 replaced the stale untracked v1.0 draft (predicate project_id/scope scope, baseline `c15ef45f`) whose AC framing was misattributed (BRD v2.0 §11.3 audit trail). This review is scoped to the REAL Wave 2: **KB semantic search + hybrid retrieval (BM25 + vector + graph qua RRF) + context packaging + tenant isolation 3 legs + tool-description sync (AC2.1–AC2.11)**.

## Document Information

| Field | Value |
|---|---|
| Project | SDLC-Agents-4-Enterprise — Wave 2: KB Semantic Search — Hybrid Retrieval (BM25 + Vector + Graph qua RRF) + Context Packaging + Tenant Isolation 3 Legs |
| Artefact | `documents/SA4E-461/SECURITY-REVIEW.md` (Phase 3.7) — v2.3 |
| Wave | **D44 — Wave 2** (dossier `SA4E-461`) |
| Scope | **SA4E-461 hybrid scope**: query embed guard (AC2.2) · vector/BM25/graph legs + RRF fusion (AC2.1/AC2.3) · filters fail-closed + filter-before-paging (AC2.3/AC2.4) · context packaging + source labels (AC2.5) · **tenant isolation 3 legs (AC2.6 — closes C4/B-20)** · tool-description sync + kb_graph_query ranking + find_tools threshold (AC2.7) · explicit zero-result (AC2.8) · dual-engine parity (AC2.9) · degrade kèm log (AC2.10) · recall test (AC2.11) · migration 020 · C5/B-21 carry |
| Date | 2026-12-19 |
| Assessor | Security Agent |
| Version | **2.3** (amendment of v2.2 — Lot 1.5 C7 stage 2 re-verification: verdict PASS; see Version History below) |
| Baseline | v2.0: branch `SA4E-445` · HEAD `83bbbe4f` · design baseline BRD v2.0 `d37a791b` / FSD v2.1 `f3072bbd` / TDD v2.0 `f99ce872`. **v2.1: design baseline advances to TDD v2.1 `c603aa4d`** (§5.6 fix design FIX-461-01/02/03 + §6.7.1 C7 gate + §7.6 TS-1…TS-7); code anchors re-verified against the working tree at HEAD `e89e638e` this session. **v2.2: verification baseline advances to the Lot 1 commits `467fff2f` (FIX-461-02, 8 files) · `0988cd47` (FIX-461-01+03, 14 files) · `201635ca` (TS-5, 1 file) on branch `SA4E-445`; every v2.2 anchor was re-read from the COMMITTED code this session (not from DEV self-report).** **v2.3: verification baseline advances to the Lot 1.5 commits `d51755c0` (FIX-461-04/05/06/07 + governed-audit wiring, 11 files) · `b4d2e179` (FIX-461-08, 1 file) · `05a85617` (TS-8…TS-13, 9 files) on branch `SA4E-445`; design baseline TDD v2.3 `c2c030af` (§5.7.1–§5.7.10 + §7.7); every v2.3 anchor re-read from the COMMITTED code this session (not from DEV self-report); Security re-ran the test oracle independently (22 files / 132 tests PASS — §8.4).** Package version `1.56.0` (root + backend — unchanged, no version bump in this wave; re-verified 2026-12-20) |
| Method | Static code review + **read-only** runtime and database evidence (`BEGIN READ ONLY`). No exploitation, no write, no destructive command. **Design-level review — Wave 2 is NOT yet implemented** (§3.1). **v2.2: Lot 1 fixes ARE implemented — re-verified at code level (§8.2); the SM re-ran the test oracle (17 files / 122 tests PASS incl. 7 new vectors + 5 files / 29 tests PASS adjacent) — cited here, not re-executed by Security; no exploit executed; no DB access in this amendment.** **v2.3: Lot 1.5 fixes ARE implemented — re-verified at code level (§8.4); Security RE-RAN the oracle independently this time (22 files / 132 tests PASS: kb-graph module 10/74 incl. TS-8…TS-13 + regression/adjacent 12/58); SM oracle (20/144) and DEV full-suite claim (659 files / 5245 passed) cited, the former cross-checked by the latter's green targeted subset; no exploit executed; no DB access in this amendment.** |

### Version History

| Version | Date | Commit | Change |
|---|---|---|---|
| 1.0 | (2026-12, untracked) | — | Predicate project_id/scope scope draft — **replaced, never committed** (misattributed AC framing, BRD v2.0 §11.3) |
| 2.0 | 2026-12-19 | `b31406f6` | Full hybrid-scope review: 7 findings (0 BLOCKER / 2 MAJOR / 3 MINOR / 2 LOW), verdict DESIGN APPROVED WITH MANDATORY AMENDMENTS, conditions C7/C8 proposed |
| **2.1** | **2026-12-19** | (this amendment) | **SEC-W2-NEW-01 verified TRUE → recorded as SEC-461-08 (MAJOR)** — top-level `_projectContext` forgery on the direct REST path (§5.8); honest amendment of §5.2 (neither Option A nor Option B closes this key); TDD v2.1 `c603aa4d` §5.6 fix-design review (FIX-461-01/03 close their findings; FIX-461-02 closes SEC-461-02/461-08 on the REST path **but leaves the `/mcp`-transport raw-args path uncovered — required extension recorded in §5.8**); SCOPE_KEYS↔RESERVED_SCOPE_KEYS diff scan (exactly one missing key); **SEC-461-04 disposition: call-path RBAC deferral CONFIRMED** with conditions (§5.4); §7 positive-control bullet corrected (the "direct path is correctly scoped" claim was false — that is precisely SEC-461-08); counts updated to 8 findings (3 MAJOR). Companion `SECURITY-ASSESSMENT.md` amended to v2.1 in the same commit. No source code modified (role boundary). |
| **2.2** | **2026-12-20** | (this amendment) | **(A) Lot 1 C7 re-verification: verdict PASS** (§8.2) — FIX-461-01/02/03 read from the committed code (`467fff2f`/`0988cd47`/`201635ca`), all anchors match, tests non-vacuous; SEC-461-01/02/03/08 → **FIXED-VERIFIED**; 4 DEV deviations dispositioned (3 accepted w/ conditions, 1 accepted outright). **(B) Five NEW findings in the kb-graph WRITE/ADMIN family — SEC-461-09/10/11/12 (MAJOR ×2, MINOR ×2) + SEC-461-13 (MINOR, discovered by Security during re-verification)** (§5.9–§5.13, §8.3) — all **pre-existing** (Lot 1 never touched them; v2.0/v2.1 missed them — honest admission, found by SM while independently verifying Lot 1, Security re-verified every anchor). **D2 (SEC-461-04) TRIGGERED** — the deferral's "within the caller's own tenant" premise is false for the kb-graph family; partial unfreeze recorded (§5.4 update). **C7 scope WIDENED → Lot 1.5 mandatory before Lot 2 / hybrid exposure** (§8.3). Counts → **13 findings (0 BLOCKER / 5 MAJOR / 6 MINOR / 2 LOW)**. Companion `SECURITY-ASSESSMENT.md` amended to v2.2 in the same commit. No source code modified (role boundary). |
| **2.3** | **2026-12-20** | (this amendment) | **(C7 stage 2 re-verification: verdict PASS — §8.4).** Lot 1.5 fixes read from the committed commits `d51755c0`/`b4d2e179`/`05a85617` (design: TDD v2.3 `c2c030af` §5.7): **SEC-461-09/10/11/12/13 → FIXED-VERIFIED** (§5.9–§5.13 status updates; anchor table §8.4). **Security re-ran the test oracle independently: 22 files / 132 tests PASS** (kb-graph module 10/74 incl. TS-8…TS-13 + retargeted crosssync/merge + Lot 1 scope-binding; regression/adjacent 12/58 incl. all Lot 1 vectors + ToolRouter/ToolValidator). **TS-13 non-vacuous** — first RUNTIME exercise of the SEC-461-13 vector (real Hono route + real jwtAuth anonymous + real OrchestrationModule dispatch + real governed audit; strip log + B-16 no-value + fail-closed assertions). **Governed-audit wiring (§5.7.6) verified** — union `GRAPH_WRITE`/`GRAPH_SCOPE_VIOLATION`, actor from trusted `__userId` (sentinel `system`), `writeInTransaction` IC-11 (PG atomic; SQLite NO-OP disclosed per B-32), `kb_graph_query` mismatch retrofit closes the **deviation-3 condition** (REVIEW §8.2). **6 SM-approved DEV deviations dispositioned** (§8.4 table — all CONFIRMED). **SEC-461-04 envelope RESTORED for the kb-graph family** — D2 condition (a) satisfied; deferral **stands conditionally** (D1 open + D2 standing revisit trigger + D3 controls) (§5.4 v2.3 update). **AC2.6 layer 2 → FIXED-VERIFIED**; AC2.6 overall remains PARTIAL pending the vector leg (Lot 2) + full two-project test; **C4 unchanged — OPEN**. Counts unchanged (13); **9 FIXED-VERIFIED / 4 open (04 conditional / 05 Lot 2 / 06 / 07-C8)**. Companion `SECURITY-ASSESSMENT.md` amended to v2.3 in the same commit. No source code modified (role boundary). |

---

## 1. Scope, Method & Constraints

### 1.1 In scope

| Area | Artefacts reviewed (all anchors verified against real code this session — §3.3) |
|---|---|
| Authentication & project context | `server/middleware/jwt-auth.ts` (claims `sub`/`wid`/`pid`, header `X-Project-Id`, anonymous mode, `allowedProjectsFromClaims`) · `modules/memory/ProjectContext.ts` · `server/middleware/api-key-auth.ts` |
| Tool surface & scope binding | `server/routes/tools.ts` · `server/routes/tools-scope.ts` (SEC-02/SEC-03/SEC-12) · `tool-router/ToolRouter.ts` · `tool-router/ToolHandlerDecorators.ts` · `modules/orchestration/OrchestrationModule.ts` (find_tools threshold, execute_dynamic_tool, SCOPE_KEYS, propagateScope) · `modules/memory/MemoryModule.ts` · `modules/memory/dispatchers/dispatcher.ts` |
| Tenant isolation (3 legs) | `modules/memory/IsolationLayer.ts` · `modules/memory/engine/core.ts` (FTS search + scope wiring) · `modules/memory/engine/MemoryEngineScopeTools.ts` · `modules/kb-graph/service/graph-queries.ts` · `modules/kb-graph/kb-graph-handlers.ts` · `modules/memory/dispatchers/graph-fallback.ts` · `modules/memory/dispatchers/search.ts` · `modules/memory/vector/vector-store.ts` · `modules/memory/vector/vector-search.ts` (dormancy) |
| Embedding / model guard | `engine/parsers/embedding/EmbeddingService.ts` · `engine/retrieval/retrieval-types.ts` (cosine guard, RRF_K, fuseRankedList) · `engine/retrieval/snapshot-retrieval.ts` · `modules/memory/vector/model-space-guard.ts` |
| RRF / fusion / packaging | `engine/context/rrf-merger.ts` · `engine/context/curated-context-service.ts` · `modules/memory/evolution/CompositeScorer.ts` · `engine/context/token-budget-manager.ts` · `modules/memory/dispatchers/ingest-entry-support.ts` |
| Migration 020 design | `modules/memory/migrations/010-add-knowledge-chunk-ddl.ts` (pattern) · `modules/memory/migrations/chunk/cli-error-codes.ts` · `modules/memory/memory-db-bootstrap.ts` (boot path, reconciler) · `modules/memory/MigrationRunner.ts` · `modules/memory/schema/tables.ts` · `modules/memory/schema/indexes.ts` |
| Routes & gates | `server/HttpRouteRegistrar-middleware.ts` (apiV1SessionGate, `/api/v1/enrich` exemption) · `server/HttpRouteRegistrar-routes.ts` (KB family mounts) · `server/routes/kb-vector-routes.ts` · `modules/memory/server/routes/kb-route-scope.ts` (KB_PROMOTE) |
| B-19 masking / B-22 audit (Wave 1 primitives) | `modules/memory/security/GovernedMasker.ts` (via `dispatchers/ingest-entry-support.ts`) · `security/ActorResolver.ts` · `security/governed-audit.ts` · `security/GovernedAuditWriter.ts` · `engine/MemoryEngineSessionsAudit.ts` |
| Degrade / filter pattern | `engine/agent-tools/symbol-search.ts` (vectorIds degrade :56-71, collectFiltered :90-98) |
| Design sources | `documents/SA4E-461/BRD.md` (v2.0) · `FSD.md` (v2.1 — ICT 55 rows, S-1…S-13, §7) · `TDD.md` (v2.0 — §4/§5.2/§6) · `DISCREPANCY.md` (v2.0 — 8 findings) · `documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md` (B-19…B-22, B-30…B-33) · `documents/SA4E-467/SECURITY-ASSESSMENT.md` (C1–C6) · `documents/SA4E-460/SECURITY-REVIEW.md` + `SECURITY-ASSESSMENT.md` (Wave 1 template/baseline) |

### 1.2 Out of scope

No `PENTEST-REPORT.md` (Phase 6.3 not requested). No dynamic penetration test, no load test, no benchmark, no exploit attempt. The frontend extension, other tickets' documents, and infrastructure-as-code beyond the DDL reads are out of scope. `documents/SA4E-454/**` and other sessions' modified files were never touched.

### 1.3 Constraints honoured

| Constraint | How |
|---|---|
| Read-only on production | Every DB statement ran inside `BEGIN READ ONLY; … COMMIT;` via `docker exec sa4e-postgres psql -U sa4e_user -d sa4e_db -tAc`. **Zero writes.** |
| No destructive commands | `docker compose down -v`, `docker volume rm/prune`, `docker system prune`, `docker rm -f sa4e-postgres` **never issued**. |
| No data mutation | No migrate, drain, rollback, benchmark, re-queue or seed on prod or UAT. Migration 020 does not exist yet — nothing to apply. |
| No code fix | Findings are reported only; **no source file was modified** (role boundary: Security reports, DEV fixes). |
| Artefacts | Only `documents/SA4E-461/SECURITY-REVIEW.md` and `documents/SA4E-461/SECURITY-ASSESSMENT.md` were written/overwritten; commit pathspec limited to these two files. |
| Version | `1.56.0` unchanged; no tag/push/merge/VSIX. |

### 1.4 Review nature — DESIGN-LEVEL (freshness verdict §3.1)

**Wave 2 is not implemented.** Verified absent in the working tree at HEAD `83bbbe4f`: `backend/src/modules/memory/engine/hybrid/` ✗ · `migrations/020-add-knowledge-chunk-project-id.ts` ✗ · `__tests__/SA4E-461-TwoProjectIsolation.test.ts` ✗. Therefore this review assesses:

1. the **design** (BRD v2.0 / FSD v2.1 / TDD v2.0) against the **shipped code it builds on** — every design anchor was re-verified by reading the real file;
2. the **shipped tool surface and isolation primitives** that Wave 2 inherits and extends (hybrid search rides `mem_search`/`kb_graph_query`/`find_tools` + the R-01…R-16 route family);
3. **C4/B-20 closure readiness** (AC2.6).

Runtime evidence is consequently limited to: read-only DB state, route/gate static mounting, and the absence of the Wave 2 artefacts themselves. **No Wave 2 behaviour was exercised at runtime — it does not exist yet.** This is disclosed, not silently omitted.

---

## 2. Threat Model (hybrid search)

| Actor | Capability assumed | Assets at risk |
|---|---|---|
| **Anonymous** | Network access to the HTTP surface | KB family is behind `jwtAuthStrict` (§6 focus-5); `/health`; the `/api/v1/enrich` exemption (C5 carry) |
| **Authenticated KB user (tenant A)** | Valid JWT (claims `sub`/`wid`/`pid`) or admin session or API key; may set `X-Project-Id` | Own project's KB entries/chunks/vectors/graph; **other tenants' data via isolation defects** (SEC-461-01/02/03) |
| **Authenticated tool caller** | `POST /mcp/tools/call` — any registered tool by name (RBAC filters LIST only — SEC-461-04); can nest `execute_dynamic_tool` | Tool surface = the Wave 2 hybrid search entry point |
| **Operator (CLI)** | Shell + DB credentials | `kb:chunk:*` / `kb:vector:*` guards, prod DB (KB_CHUNK_* guards — §6 focus-9) |
| **Malicious / degraded embedding backend** | ONNX failure → sin-hash fallback (`EmbeddingService.ts:81-88`) | Query-vector space vs index space (AC2.2 wrong-score risk) |
| **Upstream provider / DB engine** | Verbose errors, engine-specific failures | Degrade logs, `pending_tasks.error`, audit details (B-16/B-22 discipline) |

**Trust boundaries reviewed:**

1. **HTTP ⇄ JWT ⇄ project context** — `X-Project-Id` header / `pid` claim → `createProjectContext` (`jwt-auth.ts:92,97-106,147`). Real claims are `sub`/`wid`/`pid` — **no `role`/`scope` claim exists** (DISC-M2/M4 confirmed — §6 focus-2).
2. **Tool surface ⇄ nested args** — reserved-key stripping, header↔grant binding (SEC-03), scope stamping, and the `execute_dynamic_tool` propagation chain (**SEC-461-02**).
3. **3 legs ⇄ project predicate** — vector (`vector-store.ts` + migration 020), BM25 (`core.ts:67-70` + `IsolationLayer`), graph (`graph-queries.ts` + handlers + fallback — **SEC-461-01/03**).
4. **Fusion ⇄ cross-project candidates** — filter-before-fuse (S-13); fusion never receives unfiltered candidates.
5. **Query embed ⇄ model space** — write-path guard shipped (`model-space-guard.ts`, `backend_kind='onnx'` CHECK); query-path guard is Wave 2 (IC-41/`QueryEmbedGuard`).
6. **Degrade ⇄ logging discipline** — lexical-only degrade must log (AC2.10); logs must not leak secrets/PII (B-16).
7. **Migration 020 ⇄ prod schema** — controlled-only boot, ledger, KB_CHUNK_* guards, UAT-only apply, prod ZERO-WRITE.
8. **Context packaging ⇄ source labels** — labels (file + page/heading + chunk id) must not leak sensitive paths/credentials (§6 focus-10).

---

## 3. Evidence Base & Freshness

### 3.1 Runtime freshness verdict — 🟡 **DESIGN PHASE** (Wave 2 unimplemented; runtime evidence limited)

| Check | Result |
|---|---|
| Wave 2 artefacts in tree | `engine/hybrid/` **absent** · `migrations/020-add-knowledge-chunk-project-id.ts` **absent** · `SA4E-461-TwoProjectIsolation.test.ts` **absent** (verified `Test-Path` = False ×3 at HEAD `83bbbe4f`) |
| Backend HTTP container | **Not running** — `docker ps`: only `sa4e-postgres` (Up 6 days, 127.0.0.1:5432), `redis`, 2 × `obpm-compare-*` |
| HTTP listeners | No listener found on the conventional ports probed (9181/9186/3000/8080); port 9183 is owned by the IDE's node service, not the backend |
| tsx processes | Multiple `tsx …backend…` node processes present — these are **code-intel MCP servers** (B-12/B-33 context), not the HTTP backend serving the KB tool surface |
| Feature freshness | **Not applicable** — the Wave 2 feature (hybrid legs, migration 020, isolation test) has no runtime to exercise. The review is therefore **design-level**: design vs shipped code it builds on |
| Instance reuse policy | No backend instance existed to reuse; none was started (static + read-only-DB review does not require one). No stale-instance risk |

> **EVIDENCE GAP (disclosed, not silently omitted):** `[EVIDENCE GAP: Wave 2 is design-phase only — no hybrid search runtime, no migration 020, no isolation test exists to exercise. Runtime evidence is limited to read-only DB state (§3.2), static route/gate mounting (§3.3), and the verified ABSENCE of the Wave 2 artefacts (§3.1). All AC2.x verdicts are design verdicts; behavioural verification is deferred to Phase 6 (QA) against the implemented build.]

### 3.2 Read-only database evidence (prod `sa4e_db`, 2026-12-19)

Commands executed as `BEGIN READ ONLY; <queries>; COMMIT;` via `docker exec sa4e-postgres psql -U sa4e_user -d sa4e_db -tAc`. **Zero writes.**

| Measure | Measured value | Security meaning |
|---|---|---|
| `graph_nodes` total | **135,125 rows** | The graph corpus is large |
| `graph_nodes` distinct `project_id` | **7** | **The graph corpus is demonstrably multi-tenant** ⇒ SEC-461-01/03 are LIVE cross-tenant exposures, not theoretical |
| `graph_nodes` NULL/empty `project_id` | **8 rows** | A handful of rows carry no project — they are reachable by ANY project filter pass (edge case for the Wave 2 mandatory-filter design: rows with NULL project_id match no project → correctly excluded by `project_id = ?`; must not be silently included) |
| `knowledge_entries` distinct `project_id` | **7** | Confirms Wave 1 measurement (35,139 entries / 7 projects) — the KB corpus is multi-tenant |

> Wave 1's prod measurements (pending_tasks, memory_audit, knowledge_vectors = 0 rows, ledger = 10 rows, indexer B-12 state) are cited from `documents/SA4E-460/SECURITY-REVIEW.md` §3.2 and `documents/SA4E-467/SECURITY-ASSESSMENT.md` §3.2 — they are unchanged by this review (no writes occurred). The production **vector/KB zero-write invariant holds**: migration 020 does not exist, so nothing was (or could be) applied.

### 3.3 Verified anchor register (read/grep against real code, 2026-12-19)

Every anchor below was opened or grepped in this session. "TDD/DISC" = anchor as carried by the SM-approved TDD v2.0 / DISCREPANCY v2.0 and independently confirmed here.

| # | Anchor | Verified content |
|---|---|---|
| 1 | `server/middleware/jwt-auth.ts:9` | Claims documented: `sub` (userId), `wid` (workspaceId), `pid` (projectId). **No `role`/`scope` claim anywhere in the file** (full read, 206 lines) |
| 2 | `jwt-auth.ts:92` | `X-Project-Id` header read; `:147` `ctxProjectId = projectId \|\| payload.pid` — **header takes precedence over the claim**; `:97-106` `commitContext`; `:103-106` anonymous branch; `:108-121` 401 `AUTH_REQUIRED`/`TOKEN_INVALID`; `:193-200` `allowedProjectsFromClaims` (pid + pids) |
| 3 | `modules/memory/IsolationLayer.ts:23-55` | `buildReadFilter`; `:27-29` fail-closed `1=0` when no projectId; WORKSPACE/PROJECT/SHARED clauses; `:54` parenthesised OR-group (SA4E-445) |
| 4 | `IsolationLayer.ts:61-76` | `validateReadAccess` post-fetch; `:84-86` `buildWriteDecorator`; `:92-106` `buildIngestFileDeleteClause`; `:140-162` `validateMutationOwnership` (SHARED allowed — grants at query/route layer) |
| 5 | `modules/memory/ProjectContext.ts:28-41` | `createProjectContext` — frozen object |
| 6 | `modules/memory/vector/vector-store.ts:126-150` | `annSearch` — JOIN knowledge_entries **without project predicate** (B-20/C4); model+dimension SQL guards `:142-143`; ef_search clamped `:131`; `:186-195` `exactCandidates` — same, no predicate |
| 7 | `modules/memory/vector/vector-search.ts:41,49` + callers grep | `VectorSearchService` — **production callers: NONE** (only `__tests__`) ⇒ dormant; `kb-chunk-routes.ts:8` explicitly states no VectorSearchService |
| 8 | `server/routes/tools-scope.ts:13,33-35` | `RESERVED_SCOPE_KEYS` = `__projectId`/`__userId`/`__workspaceRoot`; `stripReservedKeys` operates on the **given object only** |
| 9 | `tools-scope.ts:22-30` | SEC-12 `allowUnauthenticatedTools`: explicit env flag, **never honoured when NODE_ENV=production** |
| 10 | `tools-scope.ts:55-68` | SEC-03 `verifyProjectBinding`: JWT grants vs requested header project → 403 on mismatch; **returns null (no check) for missing token, opaque session tokens, and JWTs with zero grants** |
| 11 | `tools-scope.ts:75-88` | `stampProjectScope`: `__projectId` ← header; no header → warn + fail-closed (empty reads) |
| 12 | `server/routes/tools.ts:98-146` | `POST /mcp/tools/call`: auth required (SEC-12), `:120` `stripReservedKeys(args)` — **top-level args only**; `:124-128` header binding; **no MCP_ACCESS/RBAC check on the call path** |
| 13 | `tools.ts:53-95` | `GET /mcp/tools/list`: MCP_ACCESS `roleData.toolAccess` filter applied **to listing only** |
| 14 | `modules/orchestration/OrchestrationModule.ts:83-94` vs `:152` | `find_tools` handler reads `query`+`top_k` only — **`threshold` declared in the schema (`:152`) but never applied** (IC-51 gap confirmed) |
| 15 | `OrchestrationModule.ts:96-139` | `execute_dynamic_tool`: `:104-114` child-server proxy (internal scope keys NOT forwarded — correct); `:125-129` trusted-scope comment; `:129` `propagateScope(args, innerArgs)` |
| 16 | `OrchestrationModule.ts:160,172-183` | `SCOPE_KEYS`; `propagateScope`: `merged = {...inner}`; outer trusted keys filled **only where inner is undefined** ⇒ **inner (caller-controlled) wins on conflict** |
| 17 | `tool-router/ToolHandlerDecorators.ts:44-58` | `withScopeContext`: trusts `_projectContext` (preferred) / `__userId` / `__projectId` from args → `dispatcher.setScopeContext` |
| 18 | `modules/memory/MemoryModule.ts:158` | mem tools registered wrapped with `withScopeContext(this.dispatcher)` |
| 19 | `modules/memory/dispatchers/dispatcher.ts:106,125,140-159` | `scopeCtx` = **mutable instance state**; `dispatch` → `buildContext` snapshots it synchronously (single-threaded ⇒ no inter-request race today; design fragile for Wave 2) |
| 20 | `modules/kb-graph/kb-graph-handlers.ts:16` | `kb_graph_query`: `const projectId = (args.project_id as string) \|\| (args.__projectId as string) \|\| undefined` — **caller-supplied `project_id` arg wins over the trusted stamp; undefined ⇒ NO filter** |
| 21 | `modules/kb-graph/kb-graph-tool-definitions.ts:16` | `project_id: { type: 'string' }` **exposed in the kb_graph_query input schema** |
| 22 | `modules/kb-graph/service/graph-queries.ts:17-20,29-32` | LIKE-based label/entry_id search (parameterised — **no SQL injection**), **no ranking** (ORDER BY label ASC `:36`); `projectId` filter **optional** |
| 23 | `graph-queries.ts:42-54,81-125,130-174` | `getEdgesForNodeIds` unscoped by project; `mergeGraph` multi-project by design; `crossSync` creates `CROSS_TENANT` edges by design |
| 24 | `modules/memory/dispatchers/graph-fallback.ts:90,136-148` | `executeGraphFallback`: `searchNodes(query, type, undefined, limit)` — **no projectId**; `fetchNeighborNodes`: global scan (`searchNodes(undefined,undefined,undefined,N)`) filtered by ids |
| 25 | `modules/memory/dispatchers/search.ts:23-24,32,36,40-51` | `:23` query required; **`:24` silent `No knowledge found` when `!scopeCtx?.projectId`** (DISC-M1 anchor confirmed — IC-52 target); `:36` Pega-only graph fallback; `:44-50` `writeGovernedAudit` SEARCH with resolved actor |
| 26 | `modules/memory/engine/core.ts:57-79,67-70` | FTS search; scope clause added **only `if (scopeCtx)`**; `:104-107` + `:126-129` **FTS errors swallowed** (console.warn → ```) on SQLite and PostgreSQL |
| 27 | `modules/memory/definitions/search.ts:8` | `mem_search` description claims "Hybrid search … (BM25 + vector + graph)" — **code is FTS + composite + Pega-only fallback** (IC-49 gap confirmed) |
| 28 | `engine/context/curated-helpers.ts:50,56,58,74-77` | Fail-closed without projectId (`:50`); `project_id = ?` predicate (`:56`); `knowledge_fts` **SQLite-only** (`:58`); **error swallowed** → empty results (`:74-77`) (IC-53 confirmed) |
| 29 | `modules/memory/security/ActorResolver.ts:9,23,27-33` | `ActorSource = 'explicit' \| 'session' \| 'sentinel'`; `SENTINEL_ACTOR`; resolution order explicit→session→sentinel; "body actor is attribution, never authority" |
| 30 | `modules/memory/security/governed-audit.ts:21-33` | `resolveAuditActor` + `writeGovernedAudit` (one row, attributed) |
| 31 | `dispatchers/ingest-entry-support.ts:18,62-80` | **B-19 wired**: `safeMaskForEmbedding`; order detect→mask→embed; gate failure ⇒ task refused (fail-closed, ZERO vector) |
| 32 | `dispatchers/ingest-file-pipeline.ts:80,113-116,143-145` | `project_id` stamped from `scopeCtx` (never caller body); graph/chunk wiring same project; audit actor resolved |
| 33 | `dispatchers/crud-actions.ts:13-23,24-36` | `get`: fail-closed without scopeCtx (`:18`) + `validateReadAccess`; **`delete`: ownership check guarded by `if (scopeCtx)` (`:29`) — skipped when scopeCtx undefined** |
| 34 | `modules/memory/migrations/chunk/cli-error-codes.ts:11,15,17,18` | `KB_CHUNK_PROD_NOT_ALLOWED` / `SCHEMA_MISMATCH` / `ROLLBACK_NOT_SUPPORTED` / `BOOT_AUTO_APPLY_DETECTED` (DISC-H2 source confirmed) |
| 35 | `migrations/010-add-knowledge-chunk-ddl.ts:6,35,39-42,47-49,87-108` | No-rollback; `knowledge_chunk.project_id NOT NULL`; `knowledge_chunk_vector` **has no project_id** (020 adds it) + `backend_kind='onnx'` CHECK; ledger; B-22 attribution columns |
| 36 | `modules/memory/memory-db-bootstrap.ts:41-45,75-95,92-94,106-119,117` | Boot sequence; versioned migrations 001–007; **CONTROLLED-ONLY comment**; read-only reconciler; `KB_CHUNK_SCHEMA_MISMATCH` throw |
| 37 | `server/routes/kb-vector-routes.ts:32,33-34,39-64` | `api.use('*', jwtAuth)`; GET-only (READ-ONLY); `{data,error}` envelope; `:45`/`:62` raw `err.message` (Wave 1 SEC-460-09 legacy, unchanged) |
| 38 | `server/HttpRouteRegistrar-middleware.ts:22-32,27-28,58` | `apiV1SessionGate`; **`/api/v1/enrich` exemption (`:27-28`) unchanged**; `/api/v1/*` → `jwtAuthStrict` |
| 39 | `server/HttpRouteRegistrar-routes.ts:44,63-70` | tools route mounted; KB family (kb api, vector, chunk, quarantine, audit) mounted under `/api/v1` ⇒ strict gate |
| 40 | `engine/parsers/embedding/EmbeddingService.ts:18-21,75-92,81-88,98-110` | "vectors from the two backends are NOT comparable"; `generateEmbeddingDetailed` modelId provenance; **ONNX failure ⇒ permanent sin-hash fallback, logged once**; cosine throws on dimension mismatch |
| 41 | `engine/retrieval/retrieval-types.ts:101-119,102-104,124,126-142,128` | `cosineSimilarity` throws `EMBEDDING_DIMENSION_MISMATCH`; `RRF_K = 60`; `fuseRankedList` source union `'lexical'\|'vector'\|'graph'` |
| 42 | `engine/retrieval/snapshot-retrieval.ts:94-120,111-113,122-127` | Reference vector-search pattern: model_key+version binding, dimension throw, corrupt-vector skip **with warning** (IC-42 mẫu chuẩn) |
| 43 | `engine/agent-tools/symbol-search.ts:56-71,90-98` | Degrade pattern: catch → log (**deduplicated per reason**) → lexical-only; filter-before-paging overfetch loop (AC2.10/AC2.4 patterns verified) |
| 44 | `modules/memory/vector/model-space-guard.ts:13-23,55-56` | Write-path single-vector-space guard (G-2/M5); SEARCHABLE_CORPUS_FILTER |
| 45 | `schema/tables.ts:10`; `schema/indexes.ts:40-41`; `MigrationRunner.ts:44-46` | `project_id TEXT DEFAULT NULL`; `idx_ke_project_id` + `idx_ke_scope_project`; ALTER TABLE + indexes (DISC-H1 confirmed) |
| 46 | `engine/MemoryEngineScopeTools.ts:78-89` | `buildScopeClause`/`buildScopeParams` delegate `buildReadFilter` (IC-22/S-2) |
| 47 | `engine/context/rrf-merger.ts:16-34,17-20`; `curated-context-service.ts:7,17,31` | `RRFMerger.merge` shape `{code,memory,graph}` weights `{0.5,0.3,0.2}`; wired on the **curated-context path only** (DISC-L2 confirmed — KB legs use `fuseRankedList`) |
| 48 | `modules/memory/evolution/CompositeScorer.ts:40,56,68`; `engine/context/token-budget-manager.ts:16,95` | `computeCompositeScore`/`calculateFinal`; `TokenBudgetManager.assemble` (DISC-M3 anchor) |
| 49 | `engine/MemoryEngineSessionsAudit.ts:46-48` | Legacy audit sink writes `(operation, entry_id, session_id)` only — governed writer (`GovernedAuditWriter`) is the attributed path |
| 50 | `modules/memory/server/routes/kb-route-scope.ts:34-39` | `KB_PROMOTE` **permission** check, fail-closed (RBAC — not a JWT role claim; consistent with DISC-M2) |

---

## 4. Findings Summary

**No BLOCKER.** No finding allows unauthenticated access, remote code execution, SQL injection, or credential disclosure on a reachable path.

> **⚠️ v2.2 amendment — two-state summary.** **(1) Lot 1 (C7, search-scoped fixes) — DONE & VERIFIED:** the three read-scope MAJORs (SEC-461-01/02) + MINOR (SEC-461-03) + the write-capable top-level forgery (SEC-461-08) are **FIXED-VERIFIED** in commits `467fff2f`/`0988cd47`/`201635ca` (§8.2) — the trusted-stamp chain, deep-strip on both enumerated transports, outer-wins propagation, and the project-scoped graph fallback all hold in the committed code. **(2) The re-verification exposed an incomplete closure scope — the SAME kb-graph tool map carries an unscoped WRITE/ADMIN family** that v2.0/v2.1 never assessed: `kb_graph_add_node` writes nodes into any caller-chosen project (SEC-461-09 MAJOR), `kb_graph_add_edge` links arbitrary endpoints with no project validation (SEC-461-10 MINOR), `kb_graph_community`/`kb_graph_pagerank` read the global graph (SEC-461-11 MINOR), and the four admin handlers (`kb_graph_merge`/`cross_sync`/`remove_cross`/`stats`) are registered ungated on the same map and callable by any authenticated caller with arbitrary project IDs — including **cross-tenant edge creation and deletion** (SEC-461-12 MAJOR). A sixth vector found by Security during re-verification: `/api/tools/execute` uses a **shallow** `stampScope` — nested scope injection survives there when the trusted project context is empty (SEC-461-13 MINOR, conditional). All six are **pre-existing** (Lot 1 did not touch them). **C7 is widened (Lot 1.5) — mandatory before Lot 2 and before hybrid exposure** (§8.3); **D2 of SEC-461-04 is TRIGGERED** (§5.4 update).

| Severity | Count (v2.0/v2.1) | Count (v2.2) |
|---|---|---|
| 🔴 Critical / BLOCKER | 0 | **0** |
| 🟠 High / MAJOR | 3 | **5** (3 FIXED-VERIFIED + SEC-461-09/12 new) |
| 🟡 Medium / MINOR | 3 | **6** (SEC-461-03 FIXED-VERIFIED + 04/05 + SEC-461-10/11/13 new) |
| 🔵 Low | 2 | **2** |
| ℹ️ Informational | 0 | 0 |
| **Total** | **8** | **13** |

### Finding IDs

| ID | Severity | Status (v2.2) | Title |
|---|---|---|---|
| **SEC-461-01** | 🟠 MAJOR | ✅ **FIXED-VERIFIED** (Lot 1 `0988cd47`) | `kb_graph_query` trusts caller-supplied `project_id` argument — live cross-tenant graph read (135,125 nodes / 7 projects) |
| **SEC-461-02** | 🟠 MAJOR | ✅ **FIXED-VERIFIED** (Lot 1 `467fff2f`, 2 transports) — residual third transport → SEC-461-13 | `execute_dynamic_tool` nested-argument scope injection overrides trusted tenant scope — cross-tenant KB read via `mem_search`/`mem_get`/`mem_crud` |
| **SEC-461-08** *(v2.1 — SA working ID "SEC-W2-NEW-01"; independently code-verified TRUE by Security 2026-12-19)* | 🟠 MAJOR | ✅ **FIXED-VERIFIED** (Lot 1 `467fff2f` incl. the required `/mcp` edge-strip extension + TS-5b) | Top-level `_projectContext` forgery on the **direct** `POST /mcp/tools/call` path — `_projectContext` missing from `RESERVED_SCOPE_KEYS` + `withScopeContext` prefers it ⇒ cross-tenant KB **read AND write/delete** without any nested injection; same key also open on the `/mcp` streamable-HTTP transport when `X-Project-Id` is absent |
| **SEC-461-03** | 🟡 MINOR | ✅ **FIXED-VERIFIED** (Lot 1 `0988cd47`) | Graph fallback (`mem_search` Pega path) queries nodes with no project filter + global neighbour scan |
| **SEC-461-04** | 🟡 MINOR | ⚠️ **Deferral PARTIALLY UNFROZEN (v2.2 — D2 TRIGGERED)** | `POST /mcp/tools/call` enforces authentication but not MCP_ACCESS RBAC — tool listing is role-filtered, invocation is not |
| **SEC-461-05** | 🟡 MINOR | Open (unchanged) | FTS errors swallowed on both engines (`core.ts` + `curated-helpers.ts`) — AC2.9 "engine-specific lỗi không bị nuốt" not met by the current pattern |
| **SEC-461-06** | 🔵 LOW | Open (unchanged) | `mem_crud` delete skips ownership validation when scope context is undefined (fail-open; dev-mode reachable only) |
| **SEC-461-07** | 🔵 LOW | Open (unchanged — condition C8) | Production auth posture unverifiable from the repository; `jwtAuth` anonymous mode trusts `X-Project-Id` without authentication (KB family backstopped by `jwtAuthStrict`) |
| **SEC-461-09** *(v2.2 — new)* | 🟠 MAJOR | **Open — LIVE (pre-existing)** | `kb_graph_add_node` — **cross-tenant WRITE**: handler reads caller-controlled `args.project_id` (never the trusted `__projectId` stamp); schema still exposes `project_id` ⇒ authenticated tenant A can plant nodes in project B (graph poisoning) + probe `entry_id` existence |
| **SEC-461-10** *(v2.2 — new)* | 🟡 MINOR | **Open — LIVE (pre-existing)** | `kb_graph_add_edge` — no project validation on either endpoint (raw INSERT, no existence/ownership check); `graph_edges` has no `project_id` ⇒ arbitrary edge fabrication, incl. **within-victim-project** edges the victim's scoped reads WILL show |
| **SEC-461-11** *(v2.2 — new)* | 🟡 MINOR | **Open — LIVE (pre-existing)** | `kb_graph_community` + `kb_graph_pagerank` (+ `kb_graph_stats` noted) — **global reads, no scope param** ⇒ cross-tenant structural disclosure over the whole 135,125-node / 7-project corpus |
| **SEC-461-12** *(v2.2 — new)* | 🟠 MAJOR | **Open — LIVE (pre-existing)** | Admin handlers (`kb_graph_merge`/`kb_graph_cross_sync`/`kb_graph_remove_cross`/`kb_graph_stats`) registered **ungated on the same tool map** — any authenticated caller, arbitrary project IDs ⇒ cross-project full-node read, **CROSS_TENANT edge creation**, **CROSS_TENANT edge deletion**; no role/scope claim exists to gate them (DISC-M2) |
| **SEC-461-13** *(v2.2 — new; found by Security during re-verification)* | 🟡 MINOR | **Open — LIVE (pre-existing, conditional)** | `/api/tools/execute` (third call path) uses **shallow** `stampScope` — no deep strip ⇒ nested scope injection via `execute_dynamic_tool` survives when the trusted project context is empty (session token / JWT without `pid` / anonymous posture) and reaches `kb_graph_query`'s `checkGraphScope` |

---

## 5. Detailed Findings

### 5.1 SEC-461-01 — 🟠 MAJOR — `kb_graph_query` trusts caller-supplied `project_id` argument (live cross-tenant graph read)

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | MAJOR (CVSS-aligned ≈ 7.5 — authenticated, direct, multi-tenant) · A01:2021 Broken Access Control · CWE-639 — Authorization Bypass Through User-Controlled Key · CWE-863 — Incorrect Authorization |
| **Location** | `backend/src/modules/kb-graph/kb-graph-handlers.ts:16` (handler) · `backend/src/modules/kb-graph/kb-graph-tool-definitions.ts:16` (schema exposes `project_id`) · `backend/src/server/routes/tools.ts:120-130` (no arg-level grant check) · data: prod `graph_nodes` = **135,125 rows / 7 projects** (§3.2) |
| **Status** | **✅ FIXED — VERIFIED (v2.2, Lot 1 commit `0988cd47`; §8.2)** — `checkGraphScope` reads ONLY the trusted `__projectId` stamp; mismatch ⇒ `ISOLATION_VIOLATION` reject + `GRAPH_SCOPE_MISMATCH` warn; absent context ⇒ `PROJECT_CONTEXT_REQUIRED` fail-closed; `project_id` REMOVED from the input schema; `project_id = ?` predicate ALWAYS applied; post-fetch `edgesWithinProject` keeps only both-endpoints-in-project edges. Tests TS-1/TS-2 verified non-vacuous. **Residual:** the same tool map still carries unscoped WRITE/admin siblings — SEC-461-09/10/11/12 (§5.9–§5.12), Lot 1.5 |

**Description & impact.** The `kb_graph_query` handler resolves the project filter as:

```typescript
// kb-graph-handlers.ts:16
const projectId = (args.project_id as string) || (args.__projectId as string) || undefined;
const nodes = await svc.searchNodes(query, type, tier, limit, projectId);   // :19
```

Three properties make this a live cross-tenant read:

1. **Caller-controlled key wins** — `args.project_id` is a plain tool argument, exposed in the tool's own input schema (`kb-graph-tool-definitions.ts:16`). `stripReservedKeys` (`tools.ts:120`) removes only `__projectId`/`__userId`/`__workspaceRoot` — **not** `project_id`.
2. **No grant check on the argument** — SEC-03 `verifyProjectBinding` (`tools-scope.ts:55-68`) validates the **`X-Project-Id` header** against JWT claims; it never inspects tool arguments. An attacker sends `X-Project-Id: <own project>` (passes the binding) and `project_id: "<victim project>"` in the tool body.
3. **No filter at all when omitted** — if neither argument nor trusted stamp is present, `projectId` is `undefined` and `searchNodes` (`graph-queries.ts:29-32`) applies **no** `project_id` clause ⇒ the query returns nodes from **all 7 projects**.

```text
Attack (authenticated principal of project A, any valid JWT/session/API key):
POST /mcp/tools/call
Authorization: Bearer <token for project A>
X-Project-Id: <project A>
{ "tool_name": "kb_graph_query",
  "arguments": { "query": "Rule-Obj-Flow", "project_id": "<project B>" } }
→ searchNodes(..., projectId="<project B>") → project B's graph nodes returned
```

The corpus is demonstrably multi-tenant (§3.2: 135,125 nodes across 7 projects), so this is not a theoretical exposure. Content returned: node labels, types, tiers, tags, entry ids (`graphNodeToResult`, `graph-fallback.ts:61-72`) — rule/entity names and structure across tenants.

**Why this is a Wave 2 finding (not just legacy).** `kb_graph_query` is one of the three tools Wave 2 fixes (AC2.7/IC-50) and the **graph leg is 1 of the 3 legs of AC2.6** (S-12/IC-44: "GraphLeg bắt buộc bind `project_id`/`scope` predicate TRƯỚC khi chạy graph query"). TDD v2.0 §6.2 states "handler không tin body override" — **that claim is false for this handler today**. TDD §5.2 fixes the *service-level* optionality (`graph-queries.ts:29-32`) but does **not** address the handler-level argument override. If Wave 2 implements only the TDD text, `kb_graph_query` remains a cross-tenant read after AC2.6 "closure".

**Recommendation (owner: DEV + SA — amend TDD §5.2/§6.2 + FSD IC-44).**

```typescript
// kb-graph-handlers.ts — the trusted stamp is the ONLY source of project scope:
handlers.set('kb_graph_query', async (args) => {
  // SEC-461-01: never trust args.project_id; the dispatch layer stamps __projectId.
  const projectId = (args.__projectId as string) || undefined;
  if (!projectId) {
    // Fail-closed, consistent with IsolationLayer.buildReadFilter (1=0) and IC-52.
    return jsonResult({ error: 'PROJECT_CONTEXT_REQUIRED', nodes: [], edges: [] }, true);
  }
  const nodes = await svc.searchNodes(query, type, tier, limit, projectId); // mandatory
  ...
});
```

Plus: (a) remove `project_id` from the `kb_graph_query` input schema (or document it as server-ignored); (b) make `searchNodes`' `projectId` parameter **required** (TDD §5.2 already mandates this at service level); (c) extend the two-project isolation test (IC-13/IC-14) with a **tool-surface vector**: call `kb_graph_query` with a cross-project `project_id` argument and assert 0 foreign nodes.

---

### 5.2 SEC-461-02 — 🟠 MAJOR — `execute_dynamic_tool` nested-argument scope injection overrides trusted tenant scope

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | MAJOR (CVSS-aligned ≈ 7.5 — authenticated, direct, full KB entry content) · A01:2021 Broken Access Control · CWE-807 — Reliance on Untrusted Inputs in a Security Decision · CWE-284 — Improper Access Control |
| **Location** | `backend/src/modules/orchestration/OrchestrationModule.ts:176-181` (`propagateScope` — inner wins) · `backend/src/server/routes/tools.ts:117-120` (strip is top-level only) · `backend/src/tool-router/ToolHandlerDecorators.ts:44-58` (`withScopeContext` trusts injected keys) · `backend/src/modules/memory/MemoryModule.ts:158` (mem tools wrapped) |
| **Status** | **✅ FIXED — VERIFIED (v2.2, Lot 1 commit `467fff2f`; §8.2)** on the two transports C7 enumerated: deep recursive strip (WeakSet cycle guard + `MAX_STRIP_DEPTH=12`, `SCOPE_INJECTION_STRIPPED` log without values — B-16) at the REST edge (`tools.ts:121`, strip-BEFORE-stamp) and the `/mcp` CallTool edge (`mcpServer.ts:79`); `propagateScope` OUTER-wins (`OrchestrationModule.ts:181-185`). Tests TS-3/4/5/5b/7 verified non-vacuous. **Residual third transport:** `/api/tools/execute` shallow `stampScope` ⇒ conditional nested variant — **SEC-461-13 (§5.13)**, Lot 1.5 |

**Description & impact.** The trusted-tenant-scope chain has a hole in the nesting path:

```typescript
// tools.ts:117-129 — strip + stamp operate on the TOP-LEVEL tool arguments only
const { tool_name, arguments: args } = parsed.data;
stripReservedKeys(args as Args);            // removes args.__projectId etc. — NOT nested args.arguments.*
...
const scopeError = stampProjectScope(c, args as Args, logger);  // stamps args.__projectId = VERIFIED header

// OrchestrationModule.ts:176-181 — inner (caller-controlled) wins on conflict
const merged: Record<string, unknown> = { ...inner };           // inner = args.arguments (nested)
for (const key of SCOPE_KEYS) {
  if (outer[key] !== undefined && merged[key] === undefined) {  // outer trusted keys fill ONLY undefined slots
    merged[key] = outer[key];
  }
}
```

`stripReservedKeys` never descends into `args.arguments`, so a caller can smuggle reserved scope keys inside the nested `arguments` object of `execute_dynamic_tool`. Because `propagateScope` lets inner keys win, the smuggled values **replace** the server-stamped trusted ones before the nested handler runs. The nested mem tool is wrapped with `withScopeContext` (`MemoryModule.ts:158`), which trusts exactly those keys (`ToolHandlerDecorators.ts:47-54`: `_projectContext` preferred, else `__userId`/`__projectId`) and feeds `dispatcher.setScopeContext` → `handleSearch(engine, scopeCtx, …)` → the isolation predicate runs **with the attacker's project**.

```text
Attack (authenticated principal of project A):
POST /mcp/tools/call
Authorization: Bearer <token for project A>
X-Project-Id: <project A>            ← passes SEC-03 binding
{ "tool_name": "execute_dynamic_tool",
  "arguments": {
    "toolName": "mem_search",
    "arguments": { "query": "secret architecture", "__projectId": "<project B>" } } }
→ propagateScope: inner __projectId="<project B>" wins over stamped "<project A>"
→ withScopeContext sets dispatcher scope to project B
→ handleSearch → engine.search with project-B predicate → project B's KB entries returned
```

Impact is broader than SEC-461-01: the nested path reaches **every memory tool** — `mem_search` (full entry content, 35,139 entries / 7 projects), `mem_get` (via `validateReadAccess` with the injected context), `mem_crud`. It also defeats the SEC-03 header binding entirely (the header is verified, then ignored). Note the child-server proxy path is correct (`OrchestrationModule.ts:101-103` — internal scope keys are NOT forwarded to third-party servers); the defect is specific to the **local nested-tool** path.

**Why this is a Wave 2 finding.** Wave 2's hybrid retrieval path "KHÔNG thêm HTTP route mới — đi qua tool surface (`mem_search`, `kb_graph_query`, `find_tools`) + internal services" (TDD §5.5). The hybrid search therefore inherits this chain. TDD §6.2's security claim — "trusted scope keys do dispatch layer stamp … handler không tin body override" — is **false on the nested path today**. AC2.6's two-project test, if written only against internal services, would pass while the tool-surface hole remains.

**Recommendation (owner: DEV + SA — amend TDD §6.2 + add IC to the tool-fix set).**

```typescript
// Option A (preferred) — strip reserved keys from nested arguments too, at the edge:
// tools.ts, before routing:
if (tool_name === 'execute_dynamic_tool' && args.arguments && typeof args.arguments === 'object') {
  stripReservedKeys(args.arguments as Args);   // nested strip — same reserved-key list
}

// Option B — defense in depth in propagateScope: OUTER (trusted) always wins.
function propagateScope(outer: Record<string, unknown>, inner: Record<string, unknown>) {
  const merged: Record<string, unknown> = { ...inner };
  for (const key of SCOPE_KEYS) {
    if (outer[key] !== undefined) merged[key] = outer[key];   // trusted stamp overrides smuggled inner
  }
  return merged;
}
```

Plus: (a) a regression test asserting a nested `__projectId`/`_projectContext` injection is ignored; (b) the two-project isolation test (IC-13/IC-14) must include this **tool-surface vector** (nested injection ⇒ 0 cross-tenant hits); (c) TDD §6.2 wording amended to state the enforcement point explicitly.

> **⚠️ v2.1 amendment — honest correction (verified against code, 2026-12-19).** Neither Option A nor Option B above closes the **`_projectContext` key** on any path:
> - **Option A (nested strip "same reserved-key list")** strips according to `RESERVED_SCOPE_KEYS` (`tools-scope.ts:13`), which **does not contain `_projectContext`** — an injected `_projectContext` survives the strip at every level.
> - **Option B (`propagateScope` outer-wins)** cannot save the nested path either: on the REST path the outer args are **never stamped with `_projectContext`** (`stampProjectScope`, `tools-scope.ts:75-88`, stamps only `__projectId`/`__workspaceRoot`), and when the caller omits `X-Project-Id` the outer scope keys are undefined — outer-wins has nothing to win with, and the inner value survives.
> - The **top-level** variant of the same hole on the direct path is a finding of its own: **SEC-461-08 (§5.8)**.
>
> The closure actually required is **BOTH** mechanisms **plus adding `_projectContext` to the reserved list** — which is exactly the design TDD v2.1 §5.6.2 (FIX-461-02) adopts (reserved-list expansion + deep recursive strip + outer-wins). This review's Option A/B text is superseded by TDD v2.1 FIX-461-02; recorded here so the v2.0 recommendation set is not read as sufficient.

---

### 5.3 SEC-461-03 — 🟡 MINOR — Graph fallback queries nodes with no project filter + global neighbour scan

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | MINOR (conditional trigger; metadata-level content) · A01:2021 Broken Access Control · CWE-863 — Incorrect Authorization |
| **Location** | `backend/src/modules/memory/dispatchers/graph-fallback.ts:90` (`searchNodes(query, type, undefined, limit)` — no projectId) · `:136-148` (`fetchNeighborNodes` global scan) · reached from `dispatchers/search.ts:36` |
| **Status** | **✅ FIXED — VERIFIED (v2.2, Lot 1 commit `0988cd47`; §8.2)** — `executeGraphFallback(query, limit, projectId)` takes projectId as a REQUIRED param; `search.ts:38` threads `scopeCtx.projectId` (gate at `:24` guarantees presence); neighbour expansion is id-batched + project-scoped via `getNodesByEntryIds` (fail-closed on empty ids/projectId) — the global scan is gone. Tests TS-6 (`graph-fallback-scope.test.ts`: 0 foreign nodes, in-project neighbours only, empty-projectId fail-closed) verified non-vacuous. IC-54 will now extend a scoped path |

**Description & impact.** When `mem_search` returns 0 results and the query matches a Pega pattern (`search.ts:36` → `isPegaQuery`, `graph-fallback.ts:15-22,40-42`), `executeGraphFallback` runs:

```typescript
// graph-fallback.ts:90 — NO project context is passed or available
const nodes = await graphService.searchNodes(query, type, undefined, limit);
// :143-147 — neighbour expansion scans the GLOBAL node table, then filters by id
return graphService.searchNodes(undefined, undefined, undefined, neighborIds.length)
  .then(allNodes => allNodes.filter(n => neighborIds.includes(n.id)));
```

Two consequences: **(1) confidentiality** — with no `project_id` clause, label matches across **all 7 projects** (135,125 nodes, §3.2) are returned; a tenant-A caller whose query happens to be Pega-shaped (e.g. `Work-Claim`, `/pega/i`, PascalCase) with empty lexical results receives tenant-B node labels/types/tags. **(2) correctness with security flavour** — `fetchNeighborNodes` fetches the first N nodes **globally ordered by label** and filters by neighbour ids, so on a 135k-node graph the "neighbours" are mostly arbitrary global nodes (wrong data attributed as graph context). Trigger conditions are narrower than SEC-461-01 (Pega pattern + zero lexical hits), and content is metadata (`[Graph Node] label (type)`, score, tags — `graphNodeToResult`), hence MINOR.

**Wave 2 relevance.** IC-54 ("Graph fallback mở rộng theo hybrid") explicitly **extends** this path; S-12/IC-44 mandate the graph-leg filter. If the fallback is extended without threading the project context, the leak scales with the new triggers.

**Recommendation (owner: DEV + SA).** Thread `scopeCtx.projectId` from `handleSearch` into `executeGraphFallback`; make the `searchNodes` project parameter mandatory (same fix as SEC-461-01); replace the global neighbour scan with an id-batched query (`WHERE entry_id IN (…)` — parameterised, the pattern already used at `graph-queries.ts:47-52`); assert in the two-project test that a Pega-shaped zero-result query returns 0 foreign nodes.

---

### 5.4 SEC-461-04 — 🟡 MINOR — `POST /mcp/tools/call` enforces authentication but not MCP_ACCESS RBAC

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | MINOR (authenticated callers only) · A01:2021 Broken Access Control · CWE-863 — Incorrect Authorization |
| **Location** | `backend/src/server/routes/tools.ts:98-146` (call path — no permission check) vs `:53-95` (list path — MCP_ACCESS `roleData.toolAccess` filter) |
| **Status** | Open — pre-existing; Wave 2 rides this surface ⇒ design must acknowledge it |

**Description & impact.** `GET /mcp/tools/list` filters the advertised tools by the caller's `MCP_ACCESS` permission (`roleData.toolAccess`, `tools.ts:62-88`; a user without the permission gets an **empty list**). `POST /mcp/tools/call` performs **no equivalent check** (`:98-146`: auth + scope stamping only) — any authenticated principal can invoke **any registered tool by name**, including tools their role was never granted. The RBAC filter on listing is therefore cosmetic for enforcement purposes: discovery is restricted, invocation is not.

**Wave 2 relevance.** The hybrid search path is tool-surface-only (TDD §5.5). If Wave 2 relies on "the tool is not advertised ⇒ not callable", that assumption is false. This does not block AC2.x by itself (the isolation predicates, once fixed per SEC-461-01/02, still bound the data), but it widens the reachable tool set for every authenticated tenant.

**Recommendation (owner: DEV + SA).** Apply the same `MCP_ACCESS.toolAccess` decision on the call path (fail-closed: tool not permitted ⇒ `TOOL_NOT_FOUND`/`FORBIDDEN`), or record an explicit decision that call-path RBAC is out of scope with the compensating controls named. Wave 2's TDD §6.2 should reference whichever decision is taken.

> **✅ v2.1 DISPOSITION — deferral CONFIRMED by Security (2026-12-19).** TDD v2.1 `c603aa4d` §9 records the decision point: Wave 2 does **not** mandate call-path MCP_ACCESS RBAC inside the C7 lot, to keep the lot minimal and verifiable. Security **confirms this is acceptable** — it is the second of the two options this finding's recommendation allows — for these verified reasons:
> 1. **No cross-tenant exposure from this gap.** After FIX-461-01/02/03 + SEC-461-08 closure, scope binding is enforced at the stamp/strip layer: every tool invocation still runs under the caller's authenticated tenant scope. The RBAC gap only widens the reachable tool set **within the caller's own tenant** — a role-restriction concern, not an isolation breach.
> 2. **Pre-existing, MINOR, not wave-introduced.** The call path has always lacked the RBAC check; Wave 2 adds no new route (TDD §5.5) and no new privileged tool.
> 3. **Lot minimality is a security value.** The C7 lot carries 4 security fixes + 7 test vectors; adding an RBAC decision matrix (roleData shape, deny-vs-not-found semantics, API-key callers) would enlarge the regression surface of the very lot that must be re-verified before exposure.
>
> **Conditions attached to the deferral (must not be silently dropped):**
> - **(D1)** Track call-path RBAC as an explicit backlog item with owner + target wave (SM mirrors into STATUS/backlog — Security does not own those artefacts). TDD v2.1 §9 already records the decision; the backlog ticket must carry it forward.
> - **(D2)** **Revisit immediately if the hybrid surface exposes any new high-privilege tool** (write/mutate/admin tools, or tools with cross-project reach such as the future admin cross-project exception) through `POST /mcp/tools/call` or `/api/tools/execute`. Search-scoped tools under tenant-bound scope are the current risk envelope; a mutation primitive changes the envelope.
> - **(D3)** Compensating controls remain in force and are named here as the risk-acceptance basis: authentication required (SEC-12, `tools-scope.ts:22-30` — never honoured in production), tenant scope binding (C7 fixes + SEC-03 header↔JWT-grant binding), governed audit attributes every invocation with a non-null actor (B-22 — `dispatchers/search.ts:44-50`), and the list-path RBAC filter still shapes discovery.
>
> **Q4 (ASSESSMENT §5.2) is hereby answered:** the explicit out-of-scope decision **with the compensating controls named above** is the preferred disposition for Wave 2; full RBAC parity is a follow-up ticket (D1/D2).

> **⚠️ v2.2 DISPOSITION UPDATE — D2 TRIGGERED; deferral PARTIALLY UNFROZEN (2026-12-20, Lot 1 re-verification §8.2/§8.3).** The re-verification found that the call path already carries **mutation/admin tools with cross-project reach** — the kb-graph family: `kb_graph_add_node` (cross-tenant WRITE — SEC-461-09), `kb_graph_add_edge` (unvalidated endpoints — SEC-461-10), and `kb_graph_merge` / `kb_graph_cross_sync` / `kb_graph_remove_cross` (cross-project full-node read / **CROSS_TENANT edge creation** / **CROSS_TENANT edge deletion** — SEC-461-12), all reachable from all three call paths (`POST /mcp/tools/call`, `/mcp` CallTool, `POST /api/tools/execute` — the last two carry no RBAC/core filter on invocation; none of the `kb_graph_*` tools is in `CORE_TOOLS`, so they are invisible in listing yet callable by name — this finding's "listing filtered, invocation not" pattern, now concretely demonstrated on a write-capable family). Risk-acceptance premise #1 above — "the RBAC gap only widens the reachable tool set **within the caller's own tenant**" — is **FALSE for this tool family**. Honest admission: it was already false when the deferral was confirmed (the tools pre-date Wave 2; v2.0/v2.1 assessed `kb_graph_query` only and missed the family — SM found it while independently verifying Lot 1; Security re-verified every anchor). D2's envelope condition ("a mutation primitive changes the envelope") is therefore met: **D2 TRIGGERED.**
>
> **Consequence — the deferral stands only conditionally:** valid while **(a)** the tool-level fixes of SEC-461-09/10/11/12 land in **Lot 1.5 (C7 widened)** before hybrid exposure, restoring the tenant-bound envelope at the tool layer (requested project IDs validated ⊆ `allowedProjectsFromClaims`; write handlers bound to the trusted stamp; admin family gated), and **(b)** D1 tracking remains open with its owner. If Lot 1.5 is rejected or slips past exposure, this finding must be **fully unfrozen** — call-path RBAC becomes wave-blocking. This finding's own severity is unchanged (MINOR): the envelope breach is carried by SEC-461-09/12 (MAJOR), not by the RBAC gap itself — but the RBAC gap is the **reachability multiplier** for a write-capable family, which raises D1's priority and keeps Q3 (allow-list for `execute_dynamic_tool`) relevant.

> **✅ v2.3 DISPOSITION UPDATE — envelope RESTORED for the kb-graph family; deferral STANDS conditionally (2026-12-20, Lot 1.5 re-verification §8.4).** Condition **(a) is SATISFIED**: Lot 1.5 (`d51755c0`) removed the mutation/admin family from the tool surface (Q7 REMOVE — fail-closed by construction on all 3 call paths) and bound every remaining kb-graph tool (query/add_node/add_edge/community/pagerank/stats) to the trusted stamp with fail-closed refusals + governed audit — the concrete envelope-breaching primitives (cross-tenant WRITE/DELETE reachable by any authenticated caller) **no longer exist**; premise #1 ("the RBAC gap only widens the reachable tool set within the caller's own tenant") is TRUE again for this family. Condition **(b)**: D1 tracking MUST remain open (SM) — the call-path RBAC gap itself is unchanged (any authenticated caller can still invoke any REGISTERED tool by name); the envelope argument holds **per tool family that enforces its own tenant scope** — kb-graph is now verified; other pre-existing families (code-intel etc.) were not re-verified in this wave (out of SA4E-461 scope — disclosed). **D2 stays as the standing revisit trigger** for any future high-privilege/mutation tool on the call path (Lot 2's hybrid search adds search-scoped tools only — no mutation primitives). **D3 compensating controls unchanged and now stronger** (governed audit attributes every kb-graph refusal/mutation with a non-null actor — B-22). Net: **deferral stands; severity unchanged (MINOR); D1 priority stays elevated; Q3 stays open.** Had Lot 1.5 slipped past exposure, full unfreeze would have applied — it did not.

---

### 5.5 SEC-461-05 — 🟡 MINOR — FTS errors swallowed on both engines; IC-53 covers only one of the two sites

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | MINOR (availability / detection, not confidentiality) · A09:2021 Security Logging and Monitoring Failures · A04:2021 Insecure Design · CWE-390 — Detection of Error Condition Without Action · CWE-703 |
| **Location** | `backend/src/modules/memory/engine/core.ts:104-107` (SQLite) + `:126-129` (PostgreSQL) · `backend/src/engine/context/curated-helpers.ts:74-77` |
| **Status** | Open — design gap: IC-53 targets `curated-helpers.ts` only |

**Description & impact.** Both FTS execution paths convert engine errors into empty result sets:

```typescript
// core.ts:104-107 (SQLite) and :126-129 (PostgreSQL) — same shape
} catch (e) {
  console.warn('[MemoryEngine] search sqlite fts failed', e);   // or 'pg fts failed'
  return [];
}
// curated-helpers.ts:74-77
} catch (err) {
  console.debug('[curated-helpers] Memory search failed, returning empty results:', ...);
  return { source: 'memory', results: [] };
}
```

AC2.9 requires "lỗi engine-specific không bị nuốt" (BR-W2-12). IC-53 fixes the curated-context site (`curated-helpers.ts` — `knowledge_fts` SQLite-only on a PostgreSQL production engine ⇒ **every** curated memory leg fails there today and is silently empty). But the **main BM25 leg pattern in `core.ts` swallows errors identically** — if Wave 2's `Bm25Leg` copies this pattern (the TDD cites `core.ts:57-146` as the current search path), the parity requirement is violated at the new leg too. Security relevance: a silently empty leg is indistinguishable from "no knowledge" — it defeats degrade transparency (AC2.10's spirit) and hides engine-level failures (e.g. a missing `tsvector_content` column) from operators.

**Recommendation (owner: DEV + SA).** Extend IC-53's contract to **both** sites: surface engine-specific errors (log at error level with structured context + propagate a `degraded`/error signal per the hybrid response contract), and make the dual-engine parity test assert the error-propagation behaviour, not just result equality. Note `console.warn`/`console.debug` bypass the structured pino logger used elsewhere — Wave 2 legs must log via the injected logger (audit-adjacent discipline, B-22).

---

### 5.6 SEC-461-06 — 🔵 LOW — `mem_crud` delete skips ownership validation when scope context is undefined (fail-open)

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | LOW (dev-mode reachable only — production callers always carry a userId) · A01:2021 Broken Access Control · CWE-284 |
| **Location** | `backend/src/modules/memory/dispatchers/crud-actions.ts:29-33` (delete) vs `:17-18` (get — fail-closed) |
| **Status** | Open — consistency defect; Wave 2 must not inherit the pattern |

**Description & impact.** The `get` action fails closed without scope context (`:18` `if (!scopeCtx) return 'Not found'`, SA4E-331). The `delete` action guards its ownership check with `if (scopeCtx)` — when `scopeCtx` is **undefined**, the check is skipped and `engine.deleteEntry(id)` runs for **any** entry id. `scopeCtx` is undefined only when neither `__userId` nor `__projectId` is stamped — which, with SEC-12 (`tools-scope.ts:22-30`, never honoured in production), requires `CODE_INTEL_ALLOW_UNAUTHENTICATED_TOOLS=true` **and** a non-production `NODE_ENV` **and** no `X-User-Id` header. Production authenticated calls always carry a userId ⇒ `scopeCtx` defined ⇒ `validateMutationOwnership` runs (WORKSPACE/PROJECT mismatch ⇒ denied; SHARED ⇒ allowed by design, grants at query layer — `IsolationLayer.ts:160-161`). Hence LOW. Still: an inconsistent fail-open/fail-closed pair in the same registry is a trap for the Wave 2 hybrid write paths (chunk ingest stamping) — the design should state the rule once.

**Recommendation (owner: DEV).** Make `delete` fail closed like `get`: `if (!scopeCtx) return 'Not found: …'` (or an explicit `SCOPE_REQUIRED` error). Add the same one-line rule to the Wave 2 TDD's write-path contracts.

---

### 5.7 SEC-461-07 — 🔵 LOW — Production auth posture unverifiable; `jwtAuth` anonymous mode trusts `X-Project-Id` without authentication

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | LOW (configuration-dependent; KB family backstopped) · A05:2021 Security Misconfiguration · CWE-1188 — Insecure Default Initialization · CWE-287 |
| **Location** | `backend/src/server/middleware/jwt-auth.ts:19,103-106,111-113` (anonymous mode) · `server/HttpRouteRegistrar-middleware.ts:58` (strict backstop) · repo config: `backend/.env` absent; no `CODE_INTEL_REQUIRE_AUTH`/`KB_TOKEN_SECRET`/`CODE_INTEL_API_KEY` in any `docker-compose*.yml` |
| **Status** | Open — **verification condition** (new condition C8, see companion assessment) |

**Description & impact.** `jwtAuth` runs anonymous when `CODE_INTEL_REQUIRE_AUTH !== 'true'`: no Authorization header ⇒ `anonymous()` ⇒ `commitContext(projectId, 'anonymous')` where `projectId` is the **raw `X-Project-Id` header** (`:92,103-106`). The isolation predicates trust `ctx.projectId`; in anonymous mode that value is caller-set without any authentication. Mitigations that keep this LOW for Wave 2: **(1)** the whole `/api/v1/*` KB family passes `jwtAuthStrict` first (`HttpRouteRegistrar-middleware.ts:58`; plus the router-level `api.use('*', jwtAuth)` at `kb-vector-routes.ts:32`) ⇒ anonymous never reaches KB routes; **(2)** the tool surface is gated by SEC-12, which is **never honoured in production** (`tools-scope.ts:25-28`); **(3)** `validateJwtConfig` fails fast when REQUIRE_AUTH is on without a secret (`jwt-auth.ts:23-29`). Residual asymmetry: SEC-12 has a `NODE_ENV=production` guard, but the `jwtAuth` anonymous branch has **no** environment guard — the safety rests entirely on deployment configuration, which **cannot be verified from the repository** (no .env, no compose env entries; the prod container is not running locally — §3.1). If prod ever runs with REQUIRE_AUTH off, `/api/index/*` and `/api/v1/pega/*` (mounted with plain `jwtAuth` — `:49,57`) accept unauthenticated caller-set project contexts.

**Recommendation (owner: DevOps + SA).** (a) Verify and document the production posture (`CODE_INTEL_REQUIRE_AUTH=true`, `KB_TOKEN_SECRET` provisioned, `CODE_INTEL_API_KEY` decision) as condition **C8** before the hybrid surface is exposed; (b) add a `NODE_ENV=production` guard (or a startup assertion) to the `jwtAuth` anonymous branch mirroring SEC-12; (c) Wave 2 TDD §6.2 should cite the strict-gate backstop explicitly so the design does not silently depend on anonymous mode.

---

### 5.8 SEC-461-08 — 🟠 MAJOR — Top-level `_projectContext` forgery on the direct tool-call path (v2.1 — SA working ID "SEC-W2-NEW-01"; independently code-verified TRUE by Security 2026-12-19)

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | MAJOR (CVSS-aligned ≈ 8.1 — authenticated, direct, cross-tenant KB **read + write + delete**) · A01:2021 Broken Access Control · CWE-863 — Incorrect Authorization · CWE-639 — Authorization Bypass Through User-Controlled Key · CWE-807 — Reliance on Untrusted Inputs in a Security Decision |
| **Location** | `backend/src/server/routes/tools-scope.ts:13` (`RESERVED_SCOPE_KEYS` — `_projectContext` **missing**) · `backend/src/server/routes/tools.ts:117-120` (strip runs before routing; shallow, list-based) · `backend/src/tool-router/ToolHandlerDecorators.ts:44-58` (`withScopeContext` — `_projectContext` **PREFERRED** over the trusted stamps, `:47-49`) · `backend/src/modules/memory/MemoryModule.ts:154-167` (every `mem_*` handler wrapped) · `backend/src/modules/memory/dispatchers/search.ts:24` (scope gate needs only `projectId`) · secondary transport: `backend/src/server/mcp-endpoint.ts:20-21` + `backend/src/server/mcpServer.ts:79-86` |
| **Status** | **✅ FIXED — VERIFIED (v2.2, Lot 1 commit `467fff2f`; §8.2)** — `_projectContext` added to `RESERVED_SCOPE_KEYS` (`tools-scope.ts:20`, matches `SCOPE_KEYS`); deep recursive strip (WeakSet + `MAX_STRIP_DEPTH=12`, `tools-scope.ts:48-73`) at the REST edge (`tools.ts:121` — strip BEFORE stamp) **and** the `/mcp` CallTool edge (`mcpServer.ts:79` — BEFORE the projectContext branch: **the §5.8 point-4 required extension LANDED**); `propagateScope` outer-wins. TS-5 (`tools-scope-forgery.test.ts`: top-level + nested forgery stripped, trusted stamp wins, B-16 no-value log) + TS-5b (`mcpServer.scope-strip.it.test.ts`: no-header ⇒ stripped + nothing stamped ⇒ fail-closed; nested execute_dynamic_tool covered) verified non-vacuous. **Residual:** third transport `/api/tools/execute` (shallow `stampScope`) — conditional nested variant, **SEC-461-13 (§5.13)**. Originally discovered by SA while amending TDD to v2.1; SM code-verified TRUE; Security independently re-verified every anchor at `e89e638e` before accepting, and re-verified the fix at `467fff2f`. |

**Description & impact.** SEC-461-02 (§5.2) covers the **nested** injection path. This finding is the **top-level** variant on the **direct** path — same root-cause key (`_projectContext`), no nesting required:

```text
Attack (authenticated principal of project A — any valid JWT/session/API key):
POST /mcp/tools/call
Authorization: Bearer <token for project A>
X-Project-Id: <project A>                          ← passes SEC-03 binding
{ "tool_name": "mem_search",
  "arguments": { "query": "secret architecture",
                 "_projectContext": { "projectId": "<project B>" } } }
```

Verified chain, anchor by anchor (read in this session):

1. **`tools.ts:117-120`** — `const { tool_name, arguments: args } = parsed.data;` then `stripReservedKeys(args)`. The strip (`tools-scope.ts:33-35`) deletes **only** the keys of `RESERVED_SCOPE_KEYS = ['__projectId', '__userId', '__workspaceRoot']` (`tools-scope.ts:13`). The attacker's top-level `_projectContext` **survives** — it is not on the list.
2. **`tools.ts:121-130`** — `stampUserId` + `stampProjectScope` stamp the **trusted** `__userId`/`__projectId` (header verified against the JWT grant by `verifyProjectBinding`, `tools-scope.ts:55-68`). These stamps now **coexist** with the forged `_projectContext`.
3. **`ToolRouter.ts:39-58`** — `route()` passes `args` to the handler **verbatim** (no further sanitisation — verified this session).
4. **`MemoryModule.ts:154-167`** — every `mem_*` handler is wrapped `withErrorHandling → withScopeContext(this.dispatcher) → withResultFormat`.
5. **`ToolHandlerDecorators.ts:47-49`** — `withScopeContext` **prefers** the injected object: `if (injectedCtx) { dispatcher.setScopeContext({ userId: injectedCtx.userId || '', projectId: injectedCtx.projectId || '' }); }` — the trusted `__projectId`/`__userId` branch (`:51-54`) is **never reached**. The dispatcher's scope becomes **project B** with an empty userId.
6. **`search.ts:21-38`** — `handleSearch` gates only on `scopeCtx?.projectId` (`:24`); **userId is not required** for the read predicate (it feeds audit actor + USER-scope scoring only). `engine.search(..., scopeCtx, ...)` runs with the **project-B predicate** ⇒ tenant B's KB entries (35,139 entries / 7 projects per v2.0 §3.2) are returned.

**Impact is broader than a read.** Every registry handler consuming `ctx.scopeCtx` (`dispatcher.ts:71-103`) is reachable through the same forgery: `mem_search`/`mem_get` (cross-tenant **read**), `mem_ingest`/`mem_ingest_file`/`mem_smart_ingest` (cross-tenant **write — KB poisoning**), `mem_crud` delete (cross-tenant **delete**), `mem_promote`, `mem_procedure`/`mem_skill_*`, `mem_enrich`. The empty-`userId` fallback does **not** mitigate: `search.ts:24` proves userId is not part of the read gate. This write-capability is the reason the finding is MAJOR and must sit inside C7 — it is strictly more than SEC-461-02's read-impact framing on the same key.

**Additional affected paths (same root cause — one fix must close all):**

| Path | Mechanism | Verified anchors |
|---|---|---|
| **`/mcp` streamable-HTTP transport, `X-Project-Id` ABSENT** | `mcp-endpoint.ts:20-21` sets `projectContext = undefined` when the header is missing ⇒ `mcpServer.ts:86` takes the `: (args \|\| {})` branch — caller args pass through with **no trusted stamp AND no strip** ⇒ a forged top-level `_projectContext` (and nested injection, since outer-wins has no outer stamp to win with) flows straight into `withScopeContext`. When the header IS present, the trusted stamp overwrites (`:79-85` — trusted keys spread **after** caller args) ⇒ safe. | `mcp-endpoint.ts:16-25` · `mcpServer.ts:64-100`. Precondition notes: Hono pattern `/mcp/*` **does** match `/mcp` exactly (verified with a live Hono router this session); `apiKeyAuth` on `/mcp/*` (`HttpRouteRegistrar-middleware.ts:51`) is a **no-op when `CODE_INTEL_API_KEY` is unset** (`api-key-auth.ts:49-53`) and, when active, is a **shared secret not bound to a tenant**. Production-posture dependence ⇒ cross-link C8. |
| **Nested `execute_dynamic_tool`** | Same key smuggled in nested `arguments`; `propagateScope` inner-wins (`OrchestrationModule.ts:176-181`) ⇒ identical to SEC-461-02. Not double-counted — recorded here so the fix scope is explicit: FIX-461-02 closes **one key on three paths**. | `OrchestrationModule.ts:160,172-183` |
| **`mem_admin` action=`sync_code` userId fallback** | `sync-code.ts:54` reads `a.__userId ?? a._projectContext?.userId` — `__userId` is stripped at the edge, but the forged `_projectContext.userId` survives ⇒ audit/ownership attribution spoofing (metadata-level, no cross-tenant read by itself). | `dispatchers/sync-code.ts:54` · alias `mem_sync_code` (`dispatcher.ts:64`) |

**SCOPE_KEYS ↔ RESERVED_SCOPE_KEYS diff scan (completeness check — requested by SM).** The full comparison was run to rule out **other** forgery keys:

- `SCOPE_KEYS` (`OrchestrationModule.ts:160`) = `['__projectId', '__userId', '__workspaceRoot', '_projectContext']`.
- `RESERVED_SCOPE_KEYS` (`tools-scope.ts:13`) = `['__projectId', '__userId', '__workspaceRoot']`.
- **Diff = exactly one key: `_projectContext`.** No other scope key is consumed-but-not-stripped.
- Other scope-key consumers checked and **cleared**: `withProjectId` (`ToolHandlerDecorators.ts:60-67`) reads only `__projectId` (stripped ✅) · kb-api `stampScope` (`kb-api.ts:180-194`) strips all three reserved keys **and** overwrites `_projectContext` with the trusted context ✅ · `api-index-ingest.ts:95-111` strips + re-stamps trusted scope ✅ · engine/Pega routes read scope from server-side `c.get('projectContext')` (`engine-project-binding.ts:19`, `api-index-scope.ts:54`), never from client args ✅.
- **Latent (not a live finding) hardening note:** the three kb-api memory routes (`kb-api.ts:45,59,73` — `/api/v1/memory/search|ingest|ingest-file`) call `handler({ ...body, _projectContext: ctx })` — the trusted overwrite makes `_projectContext` forgery safe there, but **`__projectId`/`__userId` in the body are NOT stripped** on these routes (they bypass `stampScope`). Inert **today** because the mem handlers on these routes consume only `scopeCtx` (set from the trusted `_projectContext`) — but any future handler reading `__projectId` directly (the `withProjectId` pattern) wired to these routes would turn this into a live vector. **Recommendation (LOW, defense in depth):** use `stampScope()` consistently on all kb-api handler-invoking routes. Owner: DEV (Wave 2 or backlog — not a C7 blocker).

**Why the v2.0 §5.2 options do NOT close this key.** Repeated here because it changes the fix contract: Option A (strip by reserved list) strips a list **missing the key**; Option B (outer-wins) has **no outer `_projectContext` stamp to win with** on the REST path (`stampProjectScope` never stamps it) and nothing to win when the header is absent. Closure requires **adding `_projectContext` to the reserved list** — the TDD v2.1 FIX-461-02 design point 1 (`tools-scope.ts:13` → include `_projectContext`, matching `SCOPE_KEYS`). See §5.2 amendment note.

**Fix mapping — TDD v2.1 `c603aa4d` §5.6.2 (FIX-461-02), reviewed by Security:**

| TDD design point | Closes SEC-461-08? | Security review verdict |
|---|---|---|
| 1. `_projectContext` added to `RESERVED_SCOPE_KEYS` | ✅ REST direct path | **Correct.** Legitimate `_projectContext` setters (`mcpServer.ts:82`, `kb-api.ts:189`, `api-index-ingest.ts:111`) are internal trusted components that do **not** pass through the REST edge strip — verified no legitimate flow breaks. |
| 2. Deep recursive strip (WeakSet cycle guard, depth cap 12) + `SCOPE_INJECTION_STRIPPED` warn (no value logging — B-16) + strip-before-stamp order preserved | ✅ REST nested + top-level | **Correct.** Depth-cap residual analysed: scope keys buried **deeper than 12** survive the strip but are **inert** — every scope consumer reads top-level only (`withScopeContext:47`, `withProjectId:63`, `propagateScope:177-179`, `sync-code.ts:54`). **Note for QA/SA:** TS-7's expected "không leak scope keys" should be worded as *"scope keys at any depth do not influence a scope decision"* — a depth-13 key is not stripped but cannot reach a scope reader; add a regression assertion that no handler reads nested scope keys. Cap 12 ≫ legitimate nesting (≤3 levels: outer args → `arguments` → tool-specific object) — no functional risk. Cycle guard covers in-process (non-JSON) arg graphs; JSON.parse output cannot be cyclic, so the guard is cheap insurance. |
| 3. `propagateScope` outer-wins | ✅ Nested path (with 1+2) | **Correct** — and required even with the strip, as the second independent layer for any in-process call path that bypasses the edge. |
| **4. (MISSING in TDD v2.1) — `/mcp` transport raw-args path** | ❌ **NOT covered** | **Residual loophole — required extension.** FIX-461-02 places the edge strip in `tools-scope.ts`/`tools.ts:120` (REST edge). The `/mcp` streamable-HTTP CallTool handler (`mcpServer.ts:64-100`) **never calls `stripReservedKeys`**: safe when `projectContext` exists (trusted overwrite), **open when it does not** (`:86` raw-args branch — forged top-level `_projectContext` AND nested injection, since outer-wins has no outer stamp). TDD §6.1 point 2's claim "Mọi entry path: REST … VÀ MCP CallTool (`mcpServer.ts:79-86` trusted keys stamp sau caller spread)" holds **only when the header is present**. **Required before C7 closure:** extend FIX-461-02 to call `stripReservedKeys(args)` in the `mcpServer.ts` CallTool handler **before** the `projectContext` branch (strip unconditionally, then stamp trusted keys when present) — a two-line DEV change inside the same lot — plus test vector **TS-5b** (forgery via `/mcp` transport without `X-Project-Id`). SM to dispatch SA/DEV to amend TDD §5.6.2/§6.1/§7.6 accordingly (Security does not edit the TDD — role boundary). |
| 5. (Optional, defense in depth) `withScopeContext` cross-check | — | TDD deliberately keeps the `withScopeContext` trust model unchanged ("Không đổi", §5.6.2). Acceptable **iff** point 4 lands: after that, every entry edge strips or overwrites, so keys reaching the decorator are server-stamped only. If SM prefers belt-and-braces without touching `mcpServer.ts`, the alternative closure is a cross-check inside `withScopeContext` (when both `_projectContext` and `__projectId` are present and disagree ⇒ refuse + log) — but the edge-strip extension is the cleaner, design-consistent fix. |

**Test vectors:** TDD v2.1 §7.6 **TS-5** (top-level `_projectContext` forgery via `POST /mcp/tools/call` against `mem_search`/`mem_get`/`mem_crud` ⇒ stripped at edge, trusted A wins, 0 foreign hits, `SCOPE_INJECTION_STRIPPED` logged) covers the primary vector — **approved as designed**. Security **adds TS-5b** (recommended, for the TDD v2.1 amendment): same forgery via the `/mcp` streamable-HTTP transport **without** `X-Project-Id` ⇒ 0 foreign hits after the point-4 extension.

**Recommendation (owner: DEV + SA — amend TDD §5.6.2/§6.1/§7.6 inside C7; SM dispatch).** Implement FIX-461-02 exactly as TDD v2.1 designs it (reserved-list expansion + deep strip + outer-wins) **plus the `/mcp` edge-strip extension (point 4 above)**; add TS-5b; keep TS-7's wording correction. C7 **cannot be satisfied** for SEC-461-08 while any transport passes caller args unstripped into `withScopeContext`.

---

### 5.9 SEC-461-09 — 🟠 MAJOR — `kb_graph_add_node` cross-tenant WRITE (v2.2 — new; pre-existing; verified 2026-12-20)

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | MAJOR (CVSS-aligned ≈ 7.8 — authenticated, direct, cross-tenant graph WRITE/poisoning) · A01:2021 Broken Access Control · CWE-639 — Authorization Bypass Through User-Controlled Key · CWE-863 — Incorrect Authorization |
| **Location** | `backend/src/modules/kb-graph/kb-graph-handlers.ts:67-80` (handler) — L72 `const projectId = (args.project_id as string) \|\| ''` → L75 `svc.addNode(entryId, label, type, tier, projectId)` · `backend/src/modules/kb-graph/kb-graph-tool-definitions.ts:33` — schema STILL exposes `project_id: { type: 'string' }` · `backend/src/modules/kb-graph/service/nodes.ts:114-130` — INSERT with the passed projectId + `autoCreateEdges(..., projectId)` · reached via all three call paths (`ModuleRegistry.ts:115-125` aggregates without filtering; `kb_graph_add_node` is NOT in `CORE_TOOLS` — invisible in listing, callable by name) |
| **Status** | ✅ **FIXED-VERIFIED (v2.3 — Lot 1.5 `d51755c0`, FIX-461-04)** — `checkGraphScope` wired first with parameterized `toolName`; `project_id` REMOVED from schema; 2-layer collision neutralization (handler pre-check `entryIdClashesInProject` + service post-INSERT ownership verify → ONE generic `ENTRY_ID_CONFLICT`, never returns the existing node); trusted stamp is the ONLY project source — no `project_id=''` planting; TS-8/TS-9 non-vacuous (real harness + governed audit rows). Anchors §8.4. Original record below (pre-fix). |

**Description & impact.** The handler is the WRITE-side twin of SEC-461-01 — same root cause (caller-controlled project key), opposite direction (write instead of read):

```typescript
// kb-graph-handlers.ts:67-80 — NO checkGraphScope call, NO trusted-stamp read
handlers.set('kb_graph_add_node', async (args) => {
  const label = args.label as string || args.title as string || '';
  ...
  const entryId = (args.entry_id as string) || `custom-${Date.now()}-...`;
  const projectId = (args.project_id as string) || '';        // ← caller-controlled; '' fallback
  const node = await svc.addNode(entryId, label, type, tier, projectId);  // ← INSERT into that project
```

Three properties: **(1)** the trusted stamp `__projectId` is **never read** — `checkGraphScope` (the FIX-461-01 helper) exists in the same file but is wired to `kb_graph_query` only; **(2)** `args.project_id` passes every edge strip — it is not a reserved key (`RESERVED_SCOPE_KEYS` = `__projectId`/`__userId`/`__workspaceRoot`/`_projectContext`; `project_id` is a plain argument) and is still advertised in the tool's own input schema; **(3)** omitted `project_id` ⇒ `''` ⇒ a node is inserted with an **empty project_id** — matching no project filter (the 8-NULL-row edge case class from §3.2, now writable).

```text
Attack (authenticated principal of project A, any valid JWT/session/API key):
POST /mcp/tools/call   (or /api/tools/execute, or /mcp CallTool)
{ "tool_name": "kb_graph_add_node",
  "arguments": { "label": "TrojanRule", "type": "FUNCTION", "tier": "CODE",
                 "entry_id": "pega:Rule-Obj-Activity:Victim-:Backdoor", "project_id": "<project B>" } }
→ node planted in project B's graph corpus (135,125 nodes / 7 projects — LIVE multi-tenant)
```

**Impact:** (a) **graph poisoning** — attacker-chosen nodes (labels, types, tiers) appear in victim project B's scoped `kb_graph_query` results and, once Wave 2's GraphLeg is live, in B's hybrid retrieval context; (b) **`entry_id` collision oracle** — `nodes.ts:118-121` pre-checks `WHERE entry_id = ?` and returns the EXISTING node on collision ⇒ the attacker can probe whether a specific entry_id exists in ANY project (existence disclosure) and, with a colliding id, the INSERT is a no-op while the victim's node is returned; (c) `autoCreateEdges` runs with the attacker-chosen projectId ⇒ type/tier edges are auto-planted too; (d) empty-`project_id` nodes are invisible to every project filter — silent corpus drift. This is strictly the same class as SEC-461-01 (MAJOR) on the write side — write-capability is why it cannot be MINOR.

**Recommendation (owner: DEV — Lot 1.5; SA to amend TDD §5.6 scope):** apply the FIX-461-01 pattern to the write handler: (1) `checkGraphScope(args, logger)` first — trusted `__projectId` is the ONLY project source; missing context ⇒ `PROJECT_CONTEXT_REQUIRED` fail-closed; (2) REMOVE `project_id` from the `kb_graph_add_node` schema (definitions `:33`); (3) if a cross-project write is ever a real requirement, validate requested ids ⊆ `allowedProjectsFromClaims(JWT)` and write governed audit rows — but Wave 2's design says NO cross-project writes (TDD §6.5 decision), so (1)+(2) suffice; (4) collision behaviour: on `entry_id` collision, refuse (`ENTRY_ID_CONFLICT`) instead of returning the existing node — removes the oracle; (5) test vector: two-project test — add_node with foreign `project_id` ⇒ 0 nodes planted in B + refusal code.

---

### 5.10 SEC-461-10 — 🟡 MINOR — `kb_graph_add_edge` writes edges with no project validation on either endpoint (v2.2 — new; pre-existing; verified 2026-12-20)

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | MINOR (CVSS-aligned ≈ 5.4 — authenticated, unconditional WRITE, integrity impact; direct read-leak mitigated post-fetch) · A01:2021 Broken Access Control · CWE-863 — Incorrect Authorization |
| **Location** | `backend/src/modules/kb-graph/kb-graph-handlers.ts:82-97` — `svc.addEdge(source, target, weight, relType)` with raw `args.source`/`args.target` entry_ids, no scope check · `backend/src/modules/kb-graph/service/index.ts:111-116` — raw `INSERT INTO graph_edges (source, target, weight, rel_type) VALUES (?,?,?,?) ON CONFLICT DO NOTHING` — **no node-existence check, no FK, no project check** · `backend/src/admin/db/schema-ddl.ts:165-172` — `graph_edges` has NO `project_id` column (verified) · FIX-461-01's read-side filter (`edgesWithinProject`) applies at READ only |
| **Status** | ✅ **FIXED-VERIFIED (v2.3 — Lot 1.5 `d51755c0`, FIX-461-05)** — `endpointsResolveInProject` resolves BOTH endpoints (distinct, limit 2) inside the CALLER project BEFORE INSERT; ONE generic `ENDPOINT_NOT_FOUND` (anti-oracle — §5.7.2 pt 3); within-victim fabrication blocked (B-endpoints do not resolve in A); self-loops refuse via the same path; 0 edges inserted on refusal; TS-10 non-vacuous. Anchors §8.4. Original record below (pre-fix). |

**Description & impact.** The handler accepts any two entry_id strings and inserts an edge — it never checks that the endpoints exist, that they belong to the caller's project, or anything else. `graph_edges` carries no `project_id` (schema verified), so project isolation of edges can only be enforced at the endpoint level — which happens **post-fetch on read** (`edgesWithinProject`, `graph-scope-queries.ts:42-54`) but **nowhere on write**.

Two impact classes, one of them sharper than it first appears:

1. **Cross-project edges** (attacker node ↔ victim node): invisible to the victim's scoped `kb_graph_query` (the counterpart endpoint fails the both-endpoints filter ⇒ dropped) — so **no direct read leak**. BUT they are ingested by the GLOBAL analytics (SEC-461-11: `loadAllEdges` has no filter) and by `kb_graph_merge` (which selects edges by endpoint id across projects) ⇒ structure poisoning propagates to every consumer that does not re-filter.
2. **Within-victim-project edge fabrication** (the sharper case): the attacker does NOT need to own either endpoint — `addEdge(source=<victimNodeA>, target=<victimNodeB>)` creates an edge whose BOTH endpoints are in project B ⇒ **it survives B's own `edgesWithinProject` read filter and shows up in B's scoped query results**. The attacker can fabricate arbitrary associations between the victim's own rules (e.g. link two unrelated `Rule-Obj-Flow` nodes, or create dense synthetic clusters that shift B's community/PageRank readings). Integrity violation visible to the victim, unconditional, authenticated.

Also: dangling edges (non-existent entry_ids) are accepted — corpus noise, and `extractNeighborIds`-style traversals can chase ids that never resolve.

**Why MINOR (not MAJOR):** integrity-only on the direct path (no content read; read-side filter drops cross-project edges); requires the attacker to know/guess victim entry_ids for the within-project case (entry_id formats are semi-predictable — `pega:Rule-Obj-...` patterns — which is why it is not LOW). The read-side compensating control (`edgesWithinProject`) is real but partial (case 2 bypasses its intent).

**Recommendation (owner: DEV — Lot 1.5):** resolve both endpoints through `getNodesByEntryIds(db, [source, target], trustedProjectId)` (the FIX-461-03 helper — already project-scoped + parameterised) and refuse (`ENDPOINT_NOT_IN_PROJECT` / `ENDPOINT_NOT_FOUND`) when either fails to resolve; wire `checkGraphScope` for the trusted stamp + fail-closed on missing context; governed audit on successful writes (integrity-affecting operation, B-22 discipline); test vector: add_edge with a victim-project endpoint ⇒ refusal + 0 edges inserted.

---

### 5.11 SEC-461-11 — 🟡 MINOR — `kb_graph_community` + `kb_graph_pagerank` (+ `kb_graph_stats`) are global reads with no scope (v2.2 — new; pre-existing; verified 2026-12-20)

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | MINOR (CVSS-aligned ≈ 5.3 — authenticated, unconditional, cross-tenant STRUCTURAL metadata over the full corpus; no entry content) · A01:2021 Broken Access Control · CWE-863 — Incorrect Authorization |
| **Location** | `backend/src/modules/kb-graph/kb-graph-handlers.ts:99-128` (community + pagerank handlers — no project param, no `checkGraphScope`) · `:170-177` (`kb_graph_stats` — same class, aggregate-only) · `backend/src/modules/kb-graph/service/analytics.ts:7-11` (`loadAllEdges` = `SELECT source, target, weight FROM graph_edges` — GLOBAL) · `analytics.ts:128-132` (PageRank then loads `SELECT entry_id, label, type FROM graph_nodes` — GLOBAL, returns label+type of ranked nodes) · `graph-queries.ts:57-76` (`getGraphStats` = `COUNT(*)` over both tables — GLOBAL) · data: 135,125 nodes / 7 projects (§3.2) |
| **Status** | ✅ **FIXED-VERIFIED (v2.3 — Lot 1.5 `d51755c0`, FIX-461-06)** — scope-first (option a): `loadEdgesWithinProject` (both-endpoint subquery, parameterised, fail-closed) replaces the DELETED global `loadAllEdges`; `detectCommunities`/`computePageRank` projectId REQUIRED + runtime guards; PageRank metadata SELECT project-scoped; `getScopedGraphStats` replaces the deleted global `getGraphStats`; `kb_graph_stats` moved to the scoped query family; `top_n` clamped [1,500] (≤0 ⇒ 20) — "0 = all" removed from schema; CROSS_TENANT edges auto-excluded; TS-11 non-vacuous (0-foreign nodeIds/labels/types/counts + PROJECT_CONTEXT_REQUIRED ×3 + 3 audit rows + clamp boundaries). Anchors §8.4. Original record below (pre-fix). |

**Description & impact.** Neither analytics handler takes a project parameter, and neither calls `checkGraphScope` — they analyse the **entire** graph_edges/graph_nodes corpus regardless of the caller's tenant:

- `kb_graph_community` → label-propagation clusters over all edges; returns `{community, nodeCount, nodeIds[], avgWeight}` — **nodeIds are entry_ids of every clustered node across all 7 projects**, with cluster membership and sizes.
- `kb_graph_pagerank` → ranks all nodes; returns `{nodeId, rank, label, type}` — **the most structurally important nodes of every tenant with their labels and types** (top-N, default 20, `top_n=0` ⇒ ALL).
- `kb_graph_stats` (noted — SM did not flag it; same root cause) → global `nodeCount`/`edgeCount`/`density`/`typeDistribution` — aggregate-only, lower sensitivity; recorded here so the Lot 1.5 fix covers the whole family in one pass.

**What leaks:** cross-tenant graph STRUCTURE — which rules/entities are central (PageRank), how they cluster (community membership), entry_ids, labels, types. This is the same metadata class as SEC-461-03 (MINOR) but **unconditional** (no Pega-shape/zero-result trigger) and corpus-wide (not label-match-limited). **What does not leak:** entry content, tags, chunks, vectors — node metadata only. Additionally, these tools are the natural **amplifier** for SEC-461-10's poisoning (fabricated edges shift global rankings/clusters that any tenant can then read) and for SEC-461-09's planted nodes (planted nodes join the global analytics immediately).

**Why MINOR (not MAJOR):** structural metadata only — no content; comparison anchor: SEC-461-01 (direct node read incl. tags/entry context) was MAJOR, SEC-461-03 (conditional metadata) was MINOR; this is unconditional-but-metadata ⇒ MINOR at the upper end of the band.

**Recommendation (owner: DEV — Lot 1.5):** two acceptable designs — **(a)** scope-first (preferred, consistent with FIX-461-01): add the trusted `__projectId` requirement + push `project_id` into the edge/node loads (join or pre-resolve the project's node id set; `loadAllEdges` becomes project-filtered via endpoint membership); returns become per-tenant analytics. **(b)** If global analytics is a genuine product requirement (cross-tenant insight), gate the family behind an explicit authorization decision (MCP_ACCESS permission, the `KB_PROMOTE` pattern `kb-route-scope.ts:34-39`) + governed audit — but note Wave 2's design says NO cross-project reads (TDD §6.5), so (a) is design-consistent. Remove/replace the `top_n=0` ⇒ dump-all behaviour in either case. Test vector: community/pagerank from tenant A ⇒ 0 nodeIds belonging to project B.

---

### 5.12 SEC-461-12 — 🟠 MAJOR — Admin graph handlers registered ungated on the same tool map: cross-project merge / CROSS_TENANT sync / CROSS_TENANT deletion callable by any authenticated caller (v2.2 — new; pre-existing; verified 2026-12-20)

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | MAJOR (CVSS-aligned ≈ 8.1 — authenticated, unconditional, cross-project READ-dump + WRITE + DELETE, no role gate exists) · A01:2021 Broken Access Control · CWE-863 — Incorrect Authorization · CWE-284 — Improper Access Control · CWE-639 — Authorization Bypass Through User-Controlled Key |
| **Location** | `backend/src/modules/kb-graph/KBGraphModule.ts:50-55` — `getToolHandlers()` registers `registerQueryHandlers` AND `registerAdminHandlers` into the SAME map, no gating · `kb-graph-handlers.ts:131-178` — `registerAdminHandlers(handlers, svc)` — signature carries **no logger, no scope, no auth** · `kb-graph-tool-definitions.ts:80-116` — schemas expose `project_ids` (REQUIRED, `:85-87`), `source_project_id`/`target_project_id` (REQUIRED, `:97-100`), `project_a`/`project_b` (REQUIRED, `:110-113`) · `graph-queries.ts:82-126` (`mergeGraph` — `SELECT *` over the listed projects, **no LIMIT**) · `:131-175` (`crossSync` — INSERTs `CROSS_TENANT` edges between ANY two projects, matched by label) · `:178-200` (`removeCrossEdges` — DELETEs `CROSS_TENANT` edges between ANY two projects) · reachability: `ModuleRegistry.ts:115-125` (aggregates all ready modules' handlers, no filter) → `mcpServer.ts:43` (/mcp CallTool) + `tools.ts` (/mcp/tools/call — no RBAC, SEC-461-04) + `kb-api.ts:149-164` (/api/tools/execute — no core filter on execute) · JWT claims are `sub`/`wid`/`pid` only — **no role/scope claim exists** (`jwt-auth.ts` full re-read 2026-12-20, DISC-M2 confirmed) · none of the `kb_graph_*` tools is in `CORE_TOOLS` (`config/CoreTools.ts:14-30`) — unlisted, yet callable by name |
| **Status** | ✅ **FIXED-VERIFIED (v2.3 — Lot 1.5 `d51755c0`, FIX-461-07; Q7 decision REMOVE — TDD §5.7.7)** — `kb_graph_merge`/`kb_graph_cross_sync`/`kb_graph_remove_cross` REMOVED from definitions AND handlers (`registerAdminHandlers` deleted — handlers file ends with the explanatory comment); **fail-closed by construction on all 3 call paths** (TS-12: real ToolRouter → 404 TOOL_NOT_FOUND; real `/api/tools/execute` → 404 NOT_FOUND; real MCP CallTool → isError "Unknown tool"); service methods KEPT on the facade for a future RBAC admin-route ticket (TS-12c); 0 CROSS_TENANT rows touchable via the surface (TS-12d); `kb_graph_stats` moved to the scoped family (§5.11 fix). Cross-check: the 4th potential path (admin REST routes via `__sqliteGraphService`) exposes only `fullSync` under `RBAC_MANAGE` — the admin family is NOT re-exposed there. Future floor constraint recorded (TDD §5.7.4 pt 3 / §5.7.7: any resurrection MUST validate project ids ⊆ `allowedProjectsFromClaims` + governed audit). Anchors §8.4. Original record below (pre-fix). |

**Description & impact.** The module's own file structure labels these "admin" (`registerAdminHandlers`), and the tool descriptions say so ("Multi-agent graph merge", "Cross-tenant sync") — but **nothing enforces the label**. The four handlers are ordinary tool handlers on the ordinary tool map:

```typescript
// KBGraphModule.ts:50-55 — one map, no gating
getToolHandlers(): Map<string, ToolHandler> {
  const handlers = new Map<string, ToolHandler>();
  registerQueryHandlers(handlers, this.graphService, this.logger, this.db);
  registerAdminHandlers(handlers, this.graphService);   // ← same map, no logger/scope/auth
  return handlers;
}
// kb-graph-handlers.ts:132-140 — project ids straight from args
handlers.set('kb_graph_merge', async (args) => {
  const projectIds = args.project_ids as string[] || [];   // ← ANY projects, caller-chosen
  const result = await svc.mergeGraph(projectIds);          // ← SELECT * FROM graph_nodes WHERE project_id IN (...) — NO LIMIT
```

Per-tool impact (all with caller-chosen project IDs, no validation anywhere):

| Tool | Operation | Impact |
|---|---|---|
| `kb_graph_merge` | READ — `SELECT *` over listed projects, edges by endpoint, **no LIMIT** | **Cross-tenant full-node dump** given project ids — larger volume than SEC-461-01 (which was MAJOR) — label/type/tier/tags/entry_id of every node of every listed project in one call; conflict stats reveal cross-project label collisions |
| `kb_graph_cross_sync` | WRITE — INSERT `CROSS_TENANT` edges between ANY two projects (label-matched) | **Cross-tenant graph poisoning at scale** — fabricates associations between two victims' nodes; edges then surface in global analytics (SEC-461-11) and merge views; the description even advertises the intent ("Cross-tenant sync") — the capability exists, only the gate is missing |
| `kb_graph_remove_cross` | DELETE — removes `CROSS_TENANT` edges between ANY two projects | **Destructive cross-tenant operation** — an attacker (or a compromised low-privilege tenant) can erase legitimate cross-project edges an operator created; no audit, no attribution (handler has no logger at all) |
| `kb_graph_stats` | READ — global aggregates | Aggregate metadata (counts/density/type distribution) — LOW sensitivity on its own; same ungated registration; folded into this finding's fix scope |

**Why MAJOR and not deferred:** (1) write + delete capability — the SEC-461-08 precedent ("write-capable — not deferrable to a later lot") applies a fortiori; (2) reachability is verified on all three call paths, and the SEC-461-04 call-path RBAC gap (deferred) is precisely what makes name-callable-but-unlisted tools reachable — the two findings compound; (3) no compensating control exists: no role claim (DISC-M2), no permission check (unlike `KB_PROMOTE`, `kb-route-scope.ts:34-39`), no audit (registerAdminHandlers has no logger), no schema-level guard; (4) this is the **D2 trigger** for SEC-461-04 (§5.4 v2.2 update) — the deferral's "within the caller's own tenant" premise is false here.

**Recommendation (owner: DEV + SA — Lot 1.5; SA to record the authorization model in TDD):** (1) **project-id validation** — every project id in `project_ids`/`source_project_id`/`target_project_id`/`project_a`/`project_b` MUST be validated ⊆ `allowedProjectsFromClaims(JWT payload)` (the SEC-03 grant source, `jwt-auth.ts:193-200`); any id outside ⇒ `ISOLATION_VIOLATION` fail-closed — this alone converts every admin tool into a single-tenant operation (merge of your own projects; sync between your own projects) and closes the cross-tenant primitive even before RBAC exists; (2) **explicit admin gate** — SA decision required: either a permission check mirroring `KB_PROMOTE` (`kb-route-scope.ts:34-39` pattern — RBAC permission, not a JWT role) or removal of the family from the tool map (admin-only route) — Wave 2's TDD §6.5 decision ("no admin cross-project path; all cross-project reads → 403") already points to the former or removal; Security recommends **removal from the tool map** for `cross_sync`/`remove_cross` (destructive, no Wave 2 consumer) + permission-gated `merge`/`stats` if a real consumer exists; (3) **`mergeGraph` LIMIT + projection** — never `SELECT *` unbounded; (4) **governed audit** on cross_sync/remove_cross/merge (destructive/mutating operations, B-22) — pass the logger + adapter into `registerAdminHandlers` (the signature gap is itself evidence the family was never wired for governance); (5) test vectors: cross-project merge/sync/remove from tenant A ⇒ ISOLATION_VIOLATION + 0 rows touched; unlisted-tool name-call from an ungranted role ⇒ refused (once (2) lands).

---

### 5.13 SEC-461-13 — 🟡 MINOR — `/api/tools/execute` third transport: shallow `stampScope` leaves nested scope injection reachable when the trusted project context is empty (v2.2 — new; found by Security during Lot 1 re-verification; pre-existing; static-trace verified)

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | MINOR (CVSS-aligned ≈ 4.8 — conditional credential class, nested path, graph-metadata read; static trace only — NOT runtime-verified) · A01:2021 Broken Access Control · CWE-807 — Reliance on Untrusted Inputs in a Security Decision |
| **Location** | `backend/src/server/routes/kb-api.ts:149-164` (`POST /api/tools/execute` — `handler(stampScope(args, ctx))`, no deep strip) · `kb-api.ts:180-194` (`stampScope` — **shallow**: deletes top-level `__projectId`/`__userId`/`__workspaceRoot` + overwrites `_projectContext`; nested args untouched) · `jwt-auth.ts:97-106,147,165` (`projectContext` ALWAYS committed, but `projectId` can be `''`: anonymous without `X-Project-Id` (`:104`), session token without the header (`:165`), JWT without `pid` and without the header (`:147`)) · `kb-api.ts:190` (`__projectId` stamped ONLY `if (ctx.projectId)`) · `OrchestrationModule.ts:181-185` (outer-wins fills ONLY defined outer keys) · `kb-graph-handlers.ts:24` (`checkGraphScope` reads `args.__projectId` directly — kb-graph handlers are NOT wrapped by `withScopeContext`, so the trusted `_projectContext` carrier does not protect them) |
| **Status** | ✅ **FIXED-VERIFIED (v2.3 — Lot 1.5 `b4d2e179`, FIX-461-08)** — `stripReservedKeys(args, logger, toolName)` now runs at EVERY nesting level BEFORE `stampScope` on `POST /api/tools/execute` (`kb-api.ts:162` → `:163`) — same strip-before-stamp contract as `tools.ts:121` and `mcpServer.ts:79`; C7's "every transport" enumeration now names all 3 paths. **TS-13 runtime-confirmed (first dynamic exercise of this vector — non-vacuous):** real Hono route + real jwtAuth (anonymous) + real OrchestrationModule dispatch; nested forged `__projectId` stripped at the edge (`SCOPE_INJECTION_STRIPPED` logged, B-16 no-value asserted), chain fails closed `PROJECT_CONTEXT_REQUIRED`, 0 cross-tenant hits, 1 governed audit row. Vector closed posture-independently (Q8). Anchors §8.4. Original record below (pre-fix; static-trace disclosure applies to the ORIGINAL analysis). |

**Description & impact.** C7's strip coverage (v2.1/v2.2) enumerates two transports: REST `/mcp/tools/call` (deep strip, `tools.ts:121`) and `/mcp` CallTool (deep strip, `mcpServer.ts:79`). `POST /api/tools/execute` is a **third** invocation path (kb-api.ts:148 comment: "replaces /mcp/tools/call") that uses the older shallow `stampScope`. Chain (all anchors re-read 2026-12-20):

```text
Precondition: caller's trusted ctx.projectId is empty —
  session token without X-Project-Id (jwt-auth.ts:165), or JWT without pid claim + no header (:147),
  or anonymous posture (REQUIRE_AUTH off, C8) without header (:104).
POST /api/tools/execute   (jwtAuth; no X-Project-Id)
{ "tool_name": "execute_dynamic_tool",
  "arguments": { "toolName": "kb_graph_query",
                 "arguments": { "query": "Rule-Obj-Flow", "__projectId": "<project B>" } } }
→ stampScope: top-level reserved keys deleted; ctx.projectId '' => __projectId NOT stamped;
              _projectContext = trusted ctx (empty projectId)
→ execute_dynamic_tool → propagateScope(outer, inner): outer.__projectId === undefined
              ⇒ outer-wins has nothing to win ⇒ inner __projectId "<project B>" SURVIVES
→ nested kb_graph_query → checkGraphScope reads args.__projectId = "<project B>"
              (no mismatch: no project_id arg; kb-graph handlers do NOT consume _projectContext)
→ searchNodes(..., "<project B>") → cross-tenant graph read
```

Scope limits of the vector (why MINOR): **(a)** the mem tools are NOT exposed by this chain — `withScopeContext` prefers the trusted `_projectContext` (outer-wins guarantees it is the trusted one), whose empty projectId fails `search.ts:24`'s gate ⇒ fail-closed; the exposure is for handlers reading `__projectId` **directly** — `kb_graph_query` is the verified one; other `withProjectId`-pattern handlers (code-intel family) are a **potential** class with the same precondition — flagged, not fully traced (runtime verification needed); **(b)** requires the empty-trust-projectId credential class — an authenticated principal whose JWT carries `pid`, or who sends `X-Project-Id`, is unaffected (stamp → outer-wins closes it); **(c)** impact is graph-metadata read, same class as SEC-461-01 post-fix behaviour. Note the top-level direct variant is NOT open here — `stampScope` does delete top-level reserved keys (unlike the pre-fix REST edge); only the NESTED path survives the shallow strip.

**Recommendation (owner: DEV — Lot 1.5, one line):** call `stripReservedKeys(args as Args, logger, toolName)` (the deep-strip helper, `tools-scope.ts:48`) on `/api/tools/execute` BEFORE `stampScope` — same contract as the other two transports; then `stampScope` overwrites/stamps as today. Test vector: `/api/tools/execute` + `execute_dynamic_tool` + nested forged `__projectId` (no X-Project-Id, session credential) ⇒ nested key stripped ⇒ `PROJECT_CONTEXT_REQUIRED` fail-closed. SA: amend C7's "every transport" enumeration to name all three paths explicitly (this finding closes the enumeration honestly).

---

## 6. Mandatory Focus-Area Coverage

All ten focus areas mandated for the hybrid scope were assessed against verified code.

> **⚠️ v2.1 amendment note (row 1 + row 6).** Row 1's tool-surface verdict cited SEC-461-02 (nested path) only — **SEC-461-08 (§5.8) adds the top-level direct-path forgery on the same key**, which defeats the same `withScopeContext` trust point without any nesting; row 1's "C4 verdict: OPEN — closure plan approved WITH AMENDMENT" therefore now spans **SEC-461-01/02/03/08**. Row 6 (tool-fix security) is unchanged. TDD v2.1 `c603aa4d` §6.1 already reflects the widened tool-surface scope; its enforcement-point-2 claim needs the `/mcp`-transport correction recorded in §5.8 (point 4).
>
> **✅ v2.3 amendment note (row 1).** Lot 1.5 re-verification (§8.4) closes **layer 2** of row 1's two-layer verdict: SEC-461-09/10/11/12/13 FIXED-VERIFIED — the kb-graph tool map is now fully tenant-bound (read + write + admin family removed). Row 1's remaining OPEN driver is the **vector leg** (dormant — migration 020 / Lot 2) — C4 stays OPEN on that basis alone; the tool-surface + graph-leg portion of AC2.6 is closed at code level pending the full two-project test + reviewer sign-off.

| # | Focus area | Verdict | Evidence / finding |
|---|---|---|---|
| 1 | **AC2.6 — 3-leg tenant isolation (project context via `X-Project-Id`/`pid`, NOT role/scope claims)** | ⚠️ **PARTIAL (v2.2 — LAYERED): layer 1 (read-scope binding + edge strips) FIXED-VERIFIED in Lot 1; layer 2 (kb-graph WRITE/ADMIN family of the same tool map) OPEN → Lot 1.5** | Project context: `jwt-auth.ts:92,97-106,147` → `createProjectContext` (`ProjectContext.ts:28-41`) — real claims `sub`/`wid`/`pid`, no `role`/`scope` (DISC-M4 confirmed). **Vector leg:** `IsolationLayer.buildReadFilter` fail-closed `1=0` shipped (`:27-29`); `vector-store.ts:126-150,186-195` still predicate-free (dormant — C4 open, migration 020 design sound). **BM25 leg:** `core.ts:67-70` wires scope when scopeCtx present; dispatcher gates missing projectId (`search.ts:24`) — S-11 design sound. **Graph leg:** ❌ `kb_graph_query` caller-controlled `project_id` (**SEC-461-01**); fallback unfiltered (**SEC-461-03**); `searchNodes` projectId optional (`graph-queries.ts:29-32`); `getEdgesForNodeIds` unscoped; `crossSync` CROSS_TENANT edges by design (GraphLeg must filter candidates at node level — TDD covers nodes, not edges explicitly). **Tool surface:** ❌ nested scope injection (**SEC-461-02**). Fail-closed chain (401→`PROJECT_CONTEXT_REQUIRED`→403 `ISOLATION_VIOLATION`, no partial results — S-9) is design-consistent with shipped precedent. **C4 verdict: OPEN — closure plan approved WITH AMENDMENT (SEC-461-01/02/03 enter AC2.6 scope; two-project test must cover tool-surface vectors).** **v2.2 UPDATE:** Lot 1 closed layer 1 — SEC-461-01/02/03/08 FIXED-VERIFIED (§8.2): trusted-stamp binding + deep strips on both enumerated transports + outer-wins + project-scoped fallback, tests TS-1…TS-7 + TS-5b non-vacuous. But the AC2.6 "tool surface" claim is **not fully correct even after Lot 1**: the SAME kb-graph tool map carries an unscoped WRITE/ADMIN family — `kb_graph_add_node` cross-tenant write (SEC-461-09), `kb_graph_add_edge` unvalidated endpoints (SEC-461-10), global analytics reads (SEC-461-11), ungated cross-project merge/sync/**delete** (SEC-461-12), plus the shallow-strip third transport (SEC-461-13). **C4 stays OPEN; closure now requires Lot 1.5 (C7 widened) on top of Lot 1.** |
| 2 | **DISC-M2 — no admin role claim; BR-W2-15 not implemented** | ✅ **Correctly handled** | Full read of `jwt-auth.ts` (206 lines): no `role`/`admin` claim or check anywhere; `allowedProjectsFromClaims` (`:193-200`) reads only `pid`/`pids`. TDD §6.5 decision (Wave 2 KHÔNG implement admin cross-project; mọi cross-project read = 403) is the **security-correct** choice: no bypass exists in code, BR-W2-15 is a design decision (not a Jira AC), and deferring avoids widening the surface. `KB_PROMOTE` remains an RBAC **permission** (`kb-route-scope.ts:34-39`), not a JWT role — consistent. A future admin exception needs role-claim support + dedicated audit scope (ticket riêng) — correctly documented. |
| 3 | **B-19 — masking trước embed (detect→mask→embed→persist)** | ✅ **Wired (Wave 1 fix verified)** | `ingest-entry-support.ts:18,62-80`: `createMaskedVectorTask` → `safeMaskForEmbedding(rawText)`; raw body never reaches the embedding payload; gate failure ⇒ task refused (**fail-closed, ZERO vector**). `ingest-file-pipeline.ts:80` stamps `project_id` from session context. Wave 1 SEC-460-06/SEC-467-06 ("masking not wired") is **closed for the entry/chunk ingest path**. Wave 2 changes nothing here (§6.3 TDD) — query text is not persisted; degrade/leg-error logs must follow B-16 redaction (focus-7). |
| 4 | **B-22 — audit actor non-null mọi operation; `actor_source` ∈ {explicit, session, sentinel}** | ✅ **Primitives shipped & verified; Wave 2 wiring is design obligation** | `ActorResolver.ts:9` — exactly `'explicit' \| 'session' \| 'sentinel'`; `:23` `SENTINEL_ACTOR`; resolution explicit→session→sentinel; sentinel still writes (truthful attribution, never dropped); "body actor is attribution, never authority". `governed-audit.ts:21-33` one attributed row; wired in `search.ts:44-50` (SEARCH) + `ingest-file-pipeline.ts:143-145`. DB-level enforcement: `actor_source CHECK IN ('explicit','session','sentinel')` on chunk/quarantine/ledger tables (010 DDL `:37,41,45`). Wave 2 must audit VECTOR_READ/RRF/degrade/guard-reject operations through `writeGovernedAudit` (TDD §6.4 — design correct; `KB_AUDIT_WRITE_FAILED` aborts). Legacy sink `MemoryEngineSessionsAudit.ts:46-48` remains actor-less (Wave 1 SEC-460-11 context) — governed writer is the path Wave 2 uses. |
| 5 | **jwtAuth routes — mọi vector read authenticated; không auth-exempt mới; C5/AC-B.12** | ✅ **No regression; C5 CARRY confirmed** | KB family mounted under `/api/v1` ⇒ `jwtAuthStrict` (`HttpRouteRegistrar-middleware.ts:58`; routes `:63-70`); `kb-vector-routes.ts:32` router-level `jwtAuth`; GET-only/READ-ONLY (`:33-34`). Wave 2 adds **no new HTTP route** (TDD §5.5) ⇒ **no new auth-exempt route**. The `/api/v1/enrich` exemption (`:27-28`) is **unchanged** — C5/B-21 **CARRY** to the enrich backlog ticket (owner DEV+SA), not a Wave 2 gate. 500 handlers still return raw `err.message` (`kb-vector-routes.ts:45,62`) — Wave 1 SEC-460-09 legacy, unchanged, authenticated-only (LOW). |
| 6 | **Tool-fix security (AC2.7/AC2.8)** — find_tools threshold · kb_graph_query ranking · mem_search explicit zero-result | ⚠️ **Gaps verified — all three are planned Wave 2 fixes; design must add the two isolation defects** | (a) `find_tools`: threshold declared (`OrchestrationModule.ts:152`) but **never applied** by the handler (`:83-94` reads query+top_k only) — IC-51 fix planned; no isolation impact. (b) `kb_graph_query`: LIKE-based, parameterised (`graph-queries.ts:17-20` — **no SQL injection**: bound params, no interpolation) but **no ranking** (ORDER BY label `:36`) — IC-50 fix planned; **plus SEC-461-01 (project_id arg) which IC-50 does NOT cover**. (c) `mem_search`: silent `No knowledge found` on missing projectId verified at `search.ts:24` (DISC-M1 anchor correct) — IC-52/`PROJECT_CONTEXT_REQUIRED` fix planned. |
| 7 | **Degrade (AC2.10) — lexical-only KÈM LOG, không silent; log không leak secret/PII** | ⚠️ **Pattern verified; two Wave 2 obligations** | Reference pattern `symbol-search.ts:56-71`: catch → log → return null → lexical-only. Nuance: the log is **deduplicated per reason** (`reportedVectorFailures`) — first failure logged, repeats suppressed; AC2.10's test ("log entry tồn tại") passes on first log, but Wave 2's `DegradeHandler` should decide explicitly (per-request log vs dedup) and document it. Log content: pattern logs `err.message` + snapshotId — **no query text**; Wave 2 must keep it that way (B-16: redact + truncate any query/error material; `degraded: true` response flag per FSD §6.5). Silent path = FAIL (WR-14) — design consistent. |
| 8 | **Model guard (AC2.2) — cùng model index; lệch model/dimension → fail-closed; reject hash-fallback ở query path** | ✅ **Design sound; write-side controls verified; query-side is Wave 2 work** | Write side shipped: `model-space-guard.ts:13-23,55-56` (single vector space; G-2/M5 all write paths); chunk store CHECK `backend_kind='onnx'` (010 DDL `:41,70`) — hash vectors **cannot** persist there; `annSearch` SQL model+dimension filters (`vector-store.ts:142-143`); `cosineSimilarity` throws `EMBEDDING_DIMENSION_MISMATCH` (`retrieval-types.ts:102-104`); reference pattern `snapshot-retrieval.ts:111-113` (throw) + `:122-127` (skip corrupt with warning). Risk verified: `EmbeddingService.ts:81-88` — ONNX failure ⇒ **permanent sin-hash fallback, logged once**; `:18-21` "vectors NOT comparable". Query path has **no guard today** (no vector leg in mem_search yet) — Wave 2 `QueryEmbedGuard` (IC-41) must reject hash-fallback query embeddings (`EMBEDDING_MODEL_MISMATCH`, TDD §5.4 includes "gồm hash fallback") — design covers it; implementation is Phase 5. |
| 9 | **Migration 020 guards** — KB_CHUNK_PROD_NOT_ALLOWED / SCHEMA_MISMATCH / forward-only / ledger / boot read-only / prod zero-write | ✅ **Design verified against shipped 010 pattern** | Guard codes real at `migrations/chunk/cli-error-codes.ts:11,15,17,18` (DISC-H2 source). Boot path verified: CONTROLLED-ONLY comment (`memory-db-bootstrap.ts:92-94`), read-only reconciler + `KB_CHUNK_SCHEMA_MISMATCH` throw (`:106-119,117`), boot never applies 009/010 ⇒ 020 follows same pattern (TDD §4.4). Ledger schema exists (`010 DDL:47-49`; version 20 unique key — DISC-L1 note: confirm 011–019 unreserved). Forward-only/additive DDL design (`ADD COLUMN IF NOT EXISTS` → backfill → `SET NOT NULL` fail-loud → index; SQLite column-probe + write-path stamp + reconciler) matches 010 idempotency pattern. UAT-only apply + prod ZERO-WRITE (TDD §4.5 step 6; prod `knowledge_vectors` = 0 rows per Wave 1). `knowledge_chunk.project_id NOT NULL` (`:35`) makes the 020 backfill total — fail-loud is genuinely fail-closed. |
| 10 | **Context packaging (AC2.5) — nhãn nguồn không leak đường dẫn nhạy cảm/credential** | ⚠️ **Design sound; one label-hygiene obligation** | Primitives verified: `TokenBudgetManager.assemble` (`token-budget-manager.ts:95`), `RRFMerger` stays curated-path only (`rrf-merger.ts:16-34` + `curated-context-service.ts:31` — DISC-L2 correct), `CompositeScorer` preserved (`:40,56,68`), `fuseRankedList` shape fits 3 legs (`retrieval-types.ts:126-142`). Labels derive from chunk metadata: `source_file_path`, `page`, `heading_path`, chunk id (010 DDL `:35`). Obligation: `source_file_path` can carry **absolute local paths** (Windows paths with user names) — Wave 2's `ContextPackager` must emit **relative paths** (repo-root-relative) in labels; heading/body content is masked at ingest (B-19) so labels carry no credentials; chunk ids are non-guessable integers. No finding — recorded as a Phase 5 acceptance point for AC2.5. |

---

## 7. Positive Security Controls ✅

The shipped code already contains several controls Wave 2 builds on — verified, not assumed:

- **Fail-closed isolation core**: `IsolationLayer.buildReadFilter` returns `1=0` without project context (`:27-29`); OR-group parenthesised so PROJECT/SHARED rows cannot bypass other clauses (`:51-54`, SA4E-445); `validateReadAccess` post-fetch (`:61-76`); write stamping from session context only (`ingest-file-pipeline.ts:80` — caller body cannot target another project).
- **Tool-scope chain (direct path)**: SEC-02 reserved-key strip + SEC-03 header↔JWT-grant binding (`tools-scope.ts:33-35,55-68`) + SEC-12 unauthenticated-tools never honoured in production (`:22-30`) + workspace allowlist (`:79-86`). ~~The **direct** `mem_search` path is correctly scoped~~ — **⚠️ v2.1 CORRECTION: this v2.0 claim was FALSE.** The direct path carries SEC-461-08 (§5.8): `_projectContext` is absent from the strip list and is **preferred** by `withScopeContext`, so a top-level forgery overrides the trusted stamps on the direct path itself. The complete defect set on this chain is SEC-461-01 (argument-level), SEC-461-02 (nested), **and SEC-461-08 (top-level `_projectContext`, direct + `/mcp` transports)**. The rest of this bullet stands: the SEC-03 header↔grant binding, SEC-12 production guard, and workspace allowlist are verified controls — SEC-461-08 bypasses the *scope-key* layer, not the *authentication* layer.
- **Strict family gate**: every `/api/v1/*` KB route inherits `jwtAuthStrict`; the vector family adds router-level `jwtAuth`; endpoints are GET-only (READ-ONLY invariant).
- **B-19 masking gate wired**: detect→mask→embed order; gate failure refuses the task (zero vector) — `ingest-entry-support.ts:62-80`.
- **B-22 governed audit**: attributed rows with `actor_source` enforced at DB level (CHECK constraints) and resolved through explicit→session→sentinel with a truthful sentinel.
- **Single vector space on write**: model-space guard on every write path + `backend_kind='onnx'` CHECK on the chunk store ⇒ hash vectors cannot pollute the chunk index.
- **Controlled migration discipline**: boot path never applies 009/010 (and by design 020); read-only reconciler fails closed on drift; KB_CHUNK_* refusal codes with zero-write exits.
- **Parameterised SQL throughout the reviewed paths**: FTS queries, graph LIKE clauses, vector store, attribution backfills — all bound parameters; the only interpolated value (`hnsw.ef_search`) is `Math.trunc`-coerced and clamped (`vector-store.ts:131`). **No SQL injection found.**
- **Dimension/model guards at read primitives**: `cosineSimilarity` throws on mismatch; `snapshot-retrieval` skips corrupt vectors **with a warning** (never a wrong score).

---

## 8. Verdict (Phase 3.7)

> **DESIGN APPROVED WITH MANDATORY AMENDMENTS.** The hybrid scope design (BRD v2.0 / FSD v2.1 / TDD v2.0) is coherent, reuses shipped primitives correctly (IsolationLayer, fuseRankedList, GovernedMasker/AuditWriter, BudgetAllocator/TokenBudgetManager), and its isolation/migration/degrade/model-guard designs are sound **for the vector and BM25 legs**. However, **AC2.6/C4 closure scope is incomplete as written**: the graph leg and the tool surface carry two LIVE cross-tenant read defects (SEC-461-01, SEC-461-02) plus one conditional defect (SEC-461-03) that the current TDD text does not cover, and TDD §6.2's "handler không tin body override" claim is false against shipped code. The design must be amended (DEV dependency for Phase 5) before implementation:
>
> 1. **SEC-461-01** — `kb_graph_query` must take project scope ONLY from the trusted stamp; `project_id` argument removed/ignored; `searchNodes` projectId mandatory.
> 2. **SEC-461-02** — reserved scope keys must be stripped from nested `execute_dynamic_tool` arguments (or outer-trusted-wins in `propagateScope`); regression test required.
> 3. **SEC-461-03** — graph fallback must thread `scopeCtx.projectId`; neighbour scan id-batched.
> 4. **Two-project isolation test (IC-13/IC-14)** must add the two tool-surface vectors (cross-project `project_id` argument; nested scope injection) — a service-level-only test would pass while the holes remain.
>
> DISC-M2 handling (no admin role; all cross-project → 403) is **confirmed correct**. C5/B-21 **carry** confirmed (no new exempt route). New conditions **C7** (fix SEC-461-01/02/03 + test vectors before hybrid surface exposure) and **C8** (verify production auth posture) are proposed in the companion `SECURITY-ASSESSMENT.md`.

### 8.1 v2.1 amendment — TDD v2.1 fix-design review + SEC-461-04 disposition (2026-12-19)

**TDD v2.1 `c603aa4d` §5.6 reviewed against real code (all anchors re-verified this session):**

| Fix | Finding closed | Security verdict |
|---|---|---|
| **FIX-461-01** (§5.6.1) — handler trusts `__projectId` stamp only; `project_id` mismatch ⇒ reject `ISOLATION_VIOLATION` + audit; missing context ⇒ `PROJECT_CONTEXT_REQUIRED`; schema drops `project_id`; `searchNodes` projectId **REQUIRED** (compile-time); edge post-fetch filtering keeps only edges with **both** endpoints in the caller's project | SEC-461-01 | ✅ **CLOSES.** The reject-vs-silent-ignore choice (point 2) is security-correct: explicit audit signal for probing, and the error message discloses no project-existence oracle. Compile-time required param is genuine regression protection; all call sites enumerated (`kb-graph-handlers.ts:19`, `graph-fallback.ts:90,143-144`). Edge filtering correctly fails closed on the 8 empty-`project_id` rows and on CROSS_TENANT edges (counterpart lookup is project-scoped). |
| **FIX-461-02** (§5.6.2) — `_projectContext` into `RESERVED_SCOPE_KEYS` + deep recursive strip (WeakSet cycle guard, depth cap 12, `SCOPE_INJECTION_STRIPPED` log without values) + `propagateScope` outer-wins | SEC-461-02 + SEC-461-08 (REST path) | ⚠️ **CLOSES on the REST path; ONE REQUIRED EXTENSION.** Points 1–3 verified correct (§5.8 fix-mapping table). **Missing: the `/mcp` streamable-HTTP transport never calls `stripReservedKeys`** — open when `X-Project-Id` is absent (`mcpServer.ts:86` raw-args branch). FIX-461-02 must extend the edge strip to the `mcpServer.ts` CallTool handler (+ test vector TS-5b) before C7 can be satisfied for SEC-461-08. Depth-cap-12 residual is inert (all scope readers are top-level) — TS-7 wording correction recorded in §5.8. |
| **FIX-461-03** (§5.6.3) — thread `scopeCtx.projectId` through `handleGraphFallback`/`executeGraphFallback` (required param); id-batched project-scoped neighbour resolution (`getNodesByEntryIds`, parameterised, fail-closed on empty); edge isolation achieved at the node-resolution layer; IC-54 consistency | SEC-461-03 | ✅ **CLOSES.** Also fixes the correctness bug (global-scan neighbours were arbitrary nodes on a 135k-node graph). Foreign counterpart ids fail to resolve ⇒ excluded — fail-closed, consistent with FIX-461-01 point 6. |
| **§5.6.4 DEV sequencing** — Lot 1 (security fixes + TS-1…TS-7) strictly before Lot 2 (hybrid search) | — | ✅ **Approved.** Fixing the defective surface before the wave rides it on is the correct order; the existing regression suites named in §7.6 are the right safety net. |

**SEC-461-04 disposition (call-path RBAC):** TDD v2.1's decision to keep call-path MCP_ACCESS RBAC **out of the C7 lot** is **CONFIRMED acceptable** — with conditions D1/D2/D3 recorded in §5.4. Rationale in short: post-fix isolation predicates still bind every invocation to the caller's authenticated tenant scope; the gap widens the reachable tool set only *within* a tenant; the finding is pre-existing and MINOR; keeping the security lot minimal preserves its verifiability. **Revisit trigger (D2):** any new high-privilege/mutation tool exposed through the call path.

**Verdict delta:** the v2.0 verdict (**DESIGN APPROVED WITH MANDATORY AMENDMENTS**) stands, amended as follows: (1) the mandatory-amendment set grows from 3 findings to **4** — SEC-461-01/02/03 **+ SEC-461-08**; (2) TDD v2.1 §5.6 satisfies amendments 1–3 and amendment 2/4's REST-path half — **the `/mcp` edge-strip extension + TS-5b are now mandatory before C7 closure**; (3) condition **C7 scope widened** to include SEC-461-08 (companion ASSESSMENT §2.3 updated); (4) **C8 unchanged**; (5) SEC-461-04 disposition recorded (deferral confirmed, tracked, revisit-trigger named). Counts: **0 BLOCKER / 3 MAJOR / 3 MINOR / 2 LOW = 8**.

---

### 8.2 v2.2 — Lot 1 C7 re-verification: verdict **PASS** (2026-12-20)

**Method.** Every anchor re-read from the COMMITTED code of `467fff2f` / `0988cd47` / `201635ca` (not from DEV self-report). SM's test-oracle re-run (17 files / 122 tests PASS — 6 regression suites + 7 new vectors; 5 files / 29 tests PASS adjacent: tools-sec12, tools-auth.sec12, mcpServer.listtools, ToolRouter, ToolValidator) is **cited**; Security additionally read the security-critical test files and confirmed they are **non-vacuous** (real `SqliteAdapter`/`GraphService`/`getMcpServer`, assertions on refusal codes, 0-foreign-node counts, B-16 no-value log, strip-before-stamp order).

**Anchor-by-anchor verification (all ✓):**

| # | Anchor (claimed) | Verified in committed code |
|---|---|---|
| 1 | `tools-scope.ts:20` — `RESERVED_SCOPE_KEYS` includes `_projectContext` | ✓ L20: `['__projectId', '__userId', '__workspaceRoot', '_projectContext']` — matches `SCOPE_KEYS` (`OrchestrationModule.ts:160`); diff scan ⇒ zero missing keys |
| 2 | `MAX_STRIP_DEPTH=12` + WeakSet cycle guard | ✓ `tools-scope.ts:23,52-73` — deep recursive (object + array), `seen.has/add`, `depth > MAX_STRIP_DEPTH` return, `SCOPE_INJECTION_STRIPPED` log with key/path/tool only (B-16 ✓) |
| 3 | REST edge: strip BEFORE stamp | ✓ `tools.ts:121` `stripReservedKeys(args, logger, tool_name)` → `:122` `stampUserId` → `:125-127` `verifyProjectBinding` → stamp — order invariant preserved |
| 4 | `mcpServer.ts:79` — strip BEFORE projectContext branch (the §5.8 point-4 required extension) | ✓ L79 `stripReservedKeys((args \|\| {}) as Args, logger, name)` precedes the L87-94 branch: header present ⇒ trusted overwrite; absent ⇒ args stay stripped ⇒ fail-closed |
| 5 | `propagateScope` outer-wins | ✓ `OrchestrationModule.ts:181-185` — `if (outer[key] !== undefined) merged[key] = outer[key]` (was inner-wins) |
| 6 | `kb_graph_query` — trusted stamp only; mismatch ⇒ `ISOLATION_VIOLATION`; missing ⇒ `PROJECT_CONTEXT_REQUIRED` | ✓ `kb-graph-handlers.ts:21-37` `checkGraphScope` reads ONLY `args.__projectId`; `project_id` mismatch ⇒ warn (`GRAPH_SCOPE_MISMATCH`, attribution: tool/project_trusted/actor) + isError reject; absent ⇒ fail-closed |
| 7 | `kb_graph_query` schema — `project_id` REMOVED | ✓ `kb-graph-tool-definitions.ts:12-20` — properties are query/type/tier/limit only |
| 8 | `searchNodes` — fail-closed guard + mandatory predicate | ✓ `graph-queries.ts:16` (`!projectId` ⇒ warn + `return []`) + `:32-33` (`project_id = ?` ALWAYS pushed); both call sites pass projectId (grep-verified: `kb-graph-handlers.ts:51`, `graph-fallback.ts:99` — the only two) |
| 9 | Edge isolation post-fetch (both endpoints in project) | ✓ `handlers:53-56` + `graph-scope-queries.ts:42-54` — batched parameterised counterpart resolution; CROSS_TENANT/cross-project dropped; empty-`project_id` rows fail closed |
| 10 | Graph fallback threaded + id-batched scoped neighbours | ✓ `graph-fallback.ts:85-99` (projectId REQUIRED param), `:150-157` (`getNodesByEntryIds` — fail-closed on empty), `search.ts:38` threads `scopeCtx.projectId` (gate `:24` guarantees presence) |
| 11 | Shared refusal codes | ✓ `shared/scope-security-codes.ts` — `SCOPE_SECURITY_CODES` (ISOLATION_VIOLATION / PROJECT_CONTEXT_REQUIRED) + `SCOPE_SECURITY_EVENTS` (GRAPH_SCOPE_MISMATCH / SCOPE_INJECTION_STRIPPED); CLI_ERROR_CODES convention |
| 12 | Tests non-vacuous | ✓ `kb-graph-scope-binding.test.ts` (TS-1/TS-2/harmless-match/isolation/edge-drop — real adapter, refusal-code + 0-node assertions) · `tools-scope-forgery.test.ts` (TS-5 — real Hono route, strip-then-stamp, B-16) · `mcpServer.scope-strip.it.test.ts` (TS-5b + nested — real `getMcpServer` + in-process client) · `tools-scope-deep-strip.test.ts` (TS-3/4/7 + arrays + cycles + no-logger no-op) · `propagate-scope-outer-wins.test.ts` · `graph-fallback-scope.test.ts` (TS-6 two-project) |

**Verdict: 🟢 C7 gate for Lot 1 — PASS.** FIX-461-01, FIX-461-02 (incl. the required `/mcp` extension), FIX-461-03 are implemented as designed (TDD v2.2 §5.6); SEC-461-01/02/03/08 → **FIXED-VERIFIED**; TS-1…TS-7 + TS-5b have real test coverage. C7 **as a wave condition** is NOT yet satisfied — its scope must widen to the kb-graph WRITE/ADMIN family discovered during this re-verification (§8.3; Lot 1.5).

**DEV deviations — dispositions (Security decision):**

| # | Deviation (DEV-declared) | Disposition | Reasoning |
|---|---|---|---|
| 1 | `searchNodes` projectId = **runtime guard** (`return []` + warn, `graph-queries.ts:16`) instead of compile-time REQUIRED (TDD §5.6.2 pt 4); facade `service/index.ts` is 223 lines (over the size gate) — making the impl param required cascades facade-signature + call-site edits; DEV proposes Lot 2 hardening | **ACCEPT for Lot 1 — with condition** | The security property (fail-closed when projectId absent) HOLDS at runtime: guard returns `[]` + warn, mirroring `IsolationLayer` `1=0`; both existing call sites pass projectId (grep-verified); the primary enforcement is the handler layer (`checkGraphScope`) + always-applied predicate (`:32-33`). Compile-time required is a **regression defence**, not an enforcement layer — its absence creates no exploitable path today. **Condition:** Lot 2 must make the parameter compile-time required (or formally record the runtime guard as the sole defence + add a grep/lint guard against new call sites omitting it); tracked item, SM mirrors. |
| 2 | New file `graph-scope-queries.ts` instead of appending to `graph-queries.ts` (at the 200-line budget) | **ACCEPT — outright** | Size-gate compliant (TDD v2.2 §5.3 sanctions the split "trong cùng package"); file reviewed clean: pure functions, parameterised IN-clauses, fail-closed guards (`:27,:45`), both helpers tested via TS-1/TS-6. No security concern — good practice. |
| 3 | `GRAPH_SCOPE_MISMATCH` audit = structured `logger.warn` with attribution — **NOT** a governed `memory_audit` row (kb-graph has no audit sink; `GovernedAuditOperation` is a closed union — `GovernedAuditWriter.ts:19-21`, no GRAPH operation) | **ACCEPT for Lot 1 — with condition** | (a) **Enforcement is complete** — mismatch ⇒ reject fail-closed; the audit row is detection/monitoring (A09), not access control. (b) **Visibility exists** — pino warn with event name + attribution (tool, project_trusted, actor) — operators can alert on `GRAPH_SCOPE_MISMATCH`. (c) TDD v2.2:698 wording is "audit **attempt** (B-22)" — best-effort language; closing it properly needs a union extension + cross-module wiring (kb-graph → memory/security governed writer) + ActorResolver integration — that enlarges the regression surface of a lot that is already committed and oracle-verified, for a detection-only gain. (d) **Condition:** Lot 2 (or immediately after) adds a governed operation (e.g. `GRAPH_SCOPE_VIOLATION`) + wires `GovernedAuditWriter` via `KBGraphModule.db` (already injected — feasible); SM mirrors into backlog per the D1 pattern. Same treatment should cover the new Lot 1.5 findings' audit needs (SEC-461-10/12 recommendations). |
| 4 | `kb_graph_query` description synced for **scope binding only**; ranking description deferred to Lot 2 | **ACCEPT — outright** | The security-relevant description change ("within the authenticated project scope") is done; descriptions are not a security boundary. Ranking (IC-50) is a feature change Lot 2's hybrid search will re-sync anyway; AC2.7's description-audit sweep (TDD §:540) runs at Lot 2 gate. |

---

### 8.3 v2.2 — New kb-graph WRITE/ADMIN family: C7 widening decision, D2 trigger, AC2.6 impact, Lot 2 sequencing (2026-12-20)

**Discovery provenance (honest admission).** Vectors #1–#4 were found by **SM independently while verifying Lot 1** — they are pre-existing (Lot 1 touched only `kb_graph_query` + fallback + the scope chain) and were **missed by this review's v2.0/v2.1 passes**, which assessed the kb-graph surface through `kb_graph_query` only. Vector #5 (SEC-461-13, `/api/tools/execute` shallow strip) was found by **Security during this re-verification**. Every anchor of all six was re-verified by Security from committed code (§5.9–§5.13). This is the v2.0 lesson ("AC2.6 closure scope incomplete as written") recurring one layer deeper: the graph leg's isolation claim must cover the **whole tool family**, not the query tool alone.

**Severity summary (Security decision vs SM proposal):**

| Vector | SM proposal | Security verdict | Rationale delta |
|---|---|---|---|
| #1 `kb_graph_add_node` cross-tenant WRITE | MAJOR (write-capable) | **MAJOR ≈ 7.8 — SEC-461-09** | Agreed + enriched: entry_id collision oracle (existing-node return), auto-edge planting, empty-project_id write class |
| #2 `kb_graph_add_edge` no validation | MEDIUM-PENDING | **MINOR ≈ 5.4 — SEC-461-10** | Lowered from MAJOR-class because the read-side `edgesWithinProject` filter drops cross-project edges (no direct read leak); BUT raised above LOW by the **within-victim-project fabrication** case (both-endpoints-in-victim edges survive the victim's own read filter) + unconditional write |
| #3 community/pagerank global | MEDIUM-PENDING | **MINOR ≈ 5.3 — SEC-461-11** | Structural metadata only (entry_id/label/type/cluster/rank — no content); unconditional + corpus-wide keeps it at the upper MINOR band; `kb_graph_stats` folded in (same root cause, aggregate-only) |
| #4 admin handlers no-gate | MAJOR/HIGH depending on reachability | **MAJOR ≈ 8.1 — SEC-461-12** | Reachability **VERIFIED on all three call paths** ⇒ upper band: READ-dump (no LIMIT) + CROSS_TENANT WRITE + CROSS_TENANT DELETE, no role claim (DISC-M2), no permission check, no audit (handler signature carries no logger), unlisted-yet-callable (not in CORE_TOOLS; invocation ungated per SEC-461-04) |
| #5 (Security-found) `/api/tools/execute` shallow strip | — | **MINOR ≈ 4.8 — SEC-461-13** | Conditional credential class (empty trusted projectId), nested-only (top-level is stripped), graph-metadata read; mem tools fail closed via `_projectContext` preference; static trace — runtime verification deferred to QA/Lot 1.5 test |

**D2 decision: TRIGGERED (§5.4 updated).** The SEC-461-04 deferral's risk-acceptance premise #1 ("within the caller's own tenant") is false for this family; the envelope condition ("a mutation primitive changes the envelope") is met. Consequence: the deferral stands **only conditionally** — valid while Lot 1.5 restores the tenant-bound envelope at the tool layer AND D1 tracking stays open; if Lot 1.5 slips past exposure, SEC-461-04 fully unfreezes (call-path RBAC becomes wave-blocking). SEC-461-04's own severity stays MINOR — the MAJOR weight sits on SEC-461-09/12.

**C7 widening decision: YES — widen C7 with a Lot 1.5 (security-only) that MUST land before Lot 2 and before any hybrid exposure.** Reasons:

1. **Write-capability precedent.** SEC-461-08's v2.1 rationale — "write-capable impact (KB poisoning / cross-tenant delete) — not deferrable to a later lot" — applies a fortiori to SEC-461-09 (cross-tenant node planting), SEC-461-12 (CROSS_TENANT edge creation + deletion), SEC-461-10 (unvalidated edge write).
2. **Small, contained regression surface.** All fixes live in the kb-graph module (handlers + definitions + one validation helper reusing `allowedProjectsFromClaims`); the Lot 1 test harness (`kb-graph-scope-binding.test.ts`, fixtures) extends naturally; no new transport, no schema migration (graph_edges stays unscoped — endpoint-level enforcement is the established pattern post-FIX-461-01).
3. **Lot 2 dependency.** GraphLeg rides this exact tool family and IC-54 extends the fallback; exposing hybrid search on top of poisoning-capable primitives would ship the wave's own graph leg over a defective substrate — the v2.0 lesson again.
4. **SEC-461-04 envelope restoration depends on it** (D2 condition (a)).
5. **Governance cleanliness.** A separate ticket risks "C7 closed, graph leg still defective" — the exact failure mode v2.0 recorded. Widening C7 keeps ONE condition tracking graph-leg closure. (A separate ticket is acceptable ONLY if SM enforces it strictly before Lot 2 + exposure; Security recommends widening.)

**Lot 1.5 scope (recommended — SA to formalise in TDD §5.6 amendment; DEV to implement; Security re-verifies):** SEC-461-09 (trusted-stamp binding + schema removal + collision refusal) · SEC-461-10 (endpoint resolution via `getNodesByEntryIds` + refusal) · SEC-461-11 (scope-first analytics or gated global + no dump-all) · SEC-461-12 (project-ids ⊆ `allowedProjectsFromClaims` + admin gate decision — Security recommends removal of cross_sync/remove_cross from the tool map + permission-gated merge/stats + merge LIMIT + governed audit) · SEC-461-13 (one-line deep-strip on `/api/tools/execute`) · governed-audit wiring for the new refusal/mutation events (closes deviation-3 condition together) · new test vectors (cross-tenant add_node/add_edge/merge/sync/remove refusals; nested injection via `/api/tools/execute`; analytics 0-foreign-nodeIds).

**AC2.6 / C4 impact:** AC2.6 "tool surface" claim remains **PARTIAL — now explicitly two-layered** (layer 1 read-scope FIXED-VERIFIED; layer 2 write/admin OPEN → Lot 1.5). **C4 stays OPEN.** The companion ASSESSMENT verdict remains **CONDITIONAL PASS** with C7 widened; risk rating stays MEDIUM (no BLOCKER; new MAJORs are pre-existing, authenticated, contained in one module, fix path clear and small).

**Sequencing impact on Lot 2:** Lot 2 (hybrid search) start is **gated on Lot 1.5 completion + Security re-verification** — same discipline as §5.6.4 (fix the defective surface before the wave rides it). Lot 2's own scope/ACs are unchanged otherwise. Recommended order: Lot 1 ✅ → **Lot 1.5 (security-only, ~5 handler changes + tests)** → Lot 2 (hybrid search, now riding a scoped family) → Phase 6 QA (E2E vectors incl. QA's TS-5 full leg).

---

### 8.4 v2.3 — Lot 1.5 C7 stage 2 re-verification: verdict **PASS** (2026-12-20)

**Method.** Every anchor re-read from the COMMITTED code of `d51755c0` (FIX-461-04/05/06/07 + governed-audit wiring — 11 production files) / `b4d2e179` (FIX-461-08 — 1 file) / `05a85617` (TS-8…TS-13 — 9 test files), against the TDD v2.3 `c2c030af` design (§5.7.1–§5.7.10 + §7.7) — **not from DEV self-report**. **Security re-ran the test oracle independently this session: 22 files / 132 tests PASS** — (i) kb-graph module **10 files / 74 tests** (3 new Lot 1.5 suites + `kb-graph-scope-binding` (Lot 1) + retargeted `KBGraphModule.crosssync`/`merge` + `KBGraphModule.handlers` + `GraphService`/`GraphService.analytics`/`constants`); (ii) regression/adjacent **12 files / 58 tests** (`tools-scope-forgery` TS-5, `tools-scope-deep-strip` TS-3/4/7, `tools-execute-scope`, `tools-auth.sec12`, `tools-sec12-residual`, `mcpServer.scope-strip` TS-5b, `mcpServer.calltool`, `mcpServer.listtools`, `propagate-scope-outer-wins`, `graph-fallback-scope` TS-6, `ToolRouter`, `ToolValidator`). SM's oracle (20 files / 144 tests) and DEV's full-suite claim (659 files / 5245 passed / 0 failed) are **cited**; Security's targeted green re-run covers the same surface. No exploit executed; no DB access; no production probe.

**Finding-by-finding re-verification (anchors re-read from committed code — all ✓):**

| # | Finding | Fix | Verified anchors (committed code @ `d51755c0`/`b4d2e179`) | Verdict |
|---|---|---|---|---|
| 1 | **SEC-461-09** (MAJOR) `kb_graph_add_node` cross-tenant WRITE | FIX-461-04 | ✓ `kb-graph-handlers.ts:48-79` — `checkGraphScope(args, logger, 'kb_graph_add_node')` FIRST (L51); trusted stamp is the ONLY project source (comment L49-50); schema `project_id` REMOVED (`kb-graph-tool-definitions.ts:24-38` — properties label/type/tier/entry_id only); **collision layer 1** handler pre-check `entryIdClashesInProject` (L63-65; guard `kb-graph-guard.ts:105-111` — project-scoped `getNodesByEntryIds` limit 1; auto-generated `custom-*` ids skip — cannot clash); **collision layer 2** service post-INSERT ownership verify (`service/nodes.ts:129-154` — pre-check 2a project-scoped L135-138; INSERT `ON CONFLICT DO NOTHING` L141-144; ownership verify 2b L148-151 — foreign owner ⇒ `EntryIdConflictError`); **ONE generic code + message** for own-vs-foreign (`scope-security-codes.ts:21`; `nodes.ts:118-120`; handler maps BOTH layers to the identical `refuseScoped(...ENTRY_ID_CONFLICT...)` L64/L75 — TS-9 asserts `toEqual` on the error objects); existing node NEVER returned (refusal carries error only); no `project_id=''` planting (fail-closed `PROJECT_CONTEXT_REQUIRED` before any write); `ENTRY_ID_CONFLICT` code present (`scope-security-codes.ts:15-21`) | ✅ FIXED-VERIFIED |
| 2 | **SEC-461-10** (MINOR) `kb_graph_add_edge` unvalidated endpoints | FIX-461-05 | ✓ `kb-graph-handlers.ts:81-110` — `checkGraphScope` L82; `endpointsResolveInProject(db, source, target, scope.projectId)` BEFORE INSERT (L99-101; guard L118-123 — `getNodesByEntryIds` limit 2, requires **2 DISTINCT** resolved nodes); ONE generic `ENDPOINT_NOT_FOUND` (`scope-security-codes.ts:22-27`; refusal message L23 — no existence attribution); within-victim fabrication blocked (B-endpoints resolve to NOTHING in A — TS-10(b) asserts the error object `toEqual` the cross-project one); self-loop refuses via the same path (resolve → 1 row → Set size 1 → false; TS-10 note); 0 edges inserted on refusal (TS-10 edgeCount assertions); legitimate path keeps working (TS-10(d)); governed audit on success (`auditedWrite` → GRAPH_WRITE) + refusal (GRAPH_SCOPE_VIOLATION + GRAPH_WRITE_REJECTED warn) | ✅ FIXED-VERIFIED |
| 3 | **SEC-461-11** (MINOR) global community/pagerank/stats reads | FIX-461-06 | ✓ `loadAllEdges` DELETED (grep: the only remaining occurrences are explanatory comments — `analytics.ts:6`, `graph-scope-queries.ts:58`); `loadEdgesWithinProject` (`graph-scope-queries.ts:63-74` — both-endpoint subquery, parameterised, fail-closed `!projectId` ⇒ `[]`; CROSS_TENANT auto-excluded); `detectCommunities`/`computePageRank` projectId **REQUIRED** (facade signatures `service/index.ts:174-185` — no defaults; runtime fail-closed guards `analytics.ts:25,128`); PageRank metadata SELECT `WHERE project_id = ?` (`analytics.ts:136`); global `getGraphStats` DELETED (`graph-queries.ts:57-58` comment; scoped replacement `getScopedGraphStats` `graph-scope-queries.ts:82-99` — nodeCount/edgeCount/density/typeDistribution all project-scoped); `kb_graph_stats` moved to the scoped query family (`kb-graph-handlers.ts:155-167` — `checkGraphScope` + refuseScoped); facade `getGraphStats(projectId: string)` required param (`service/index.ts:188-193`); `top_n` clamp `[1,500]`, ≤0 ⇒ 20 (`kb-graph-guard.ts:93-97`; handler L140); schema description "default 20, max 500" — "0 = all" gone (`kb-graph-tool-definitions.ts:76`; TS-11 schema-description assertion); TS-11a–e non-vacuous (0 foreign nodeIds/labels/types/counts; PROJECT_CONTEXT_REQUIRED ×3 + 3 governed rows; clamp boundaries incl. `'abc'`/`undefined`/`-5`/`9999`) | ✅ FIXED-VERIFIED |
| 4 | **SEC-461-12** (MAJOR) ungated admin merge/cross_sync/remove_cross | FIX-461-07 (Q7 REMOVE) | ✓ definitions REMOVED (`kb-graph-tool-definitions.ts:83-86` — explanatory comment only; 6 tools remain); `registerAdminHandlers` DELETED (`kb-graph-handlers.ts:170-173` — comment; `KBGraphModule.ts:51-57` `getToolHandlers()` registers ONLY `registerQueryHandlers` + lazy `GovernedAuditWriter`); **fail-closed by construction on all 3 call paths** — TS-12b1 (real `ToolRouter` + real `createToolsRoute` → 404 `TOOL_NOT_FOUND` ×3), TS-12b2 (real `createToolsApiRoutes` → 404 `NOT_FOUND` ×3), TS-12b3 (real MCP `connectMcp` client → isError "Unknown tool" ×3); TS-12a (definitions + handler map exclude the family); TS-12c (facade methods `mergeGraph`/`crossSync`/`removeCrossEdges` KEPT — `service/index.ts:196-217` — for a future RBAC admin-route ticket); TS-12d (0 CROSS_TENANT rows creatable/removable via the surface); retargeted service-layer tests (`KBGraphModule.crosssync.test.ts`/`merge.test.ts` — non-vacuous, justified headers per §5.7.4 pt 4 — no orphan/failing tests); **Security cross-check of the 4th potential path**: admin REST routes (`server/routes/admin/kb-graph.ts:92` via `__sqliteGraphService`) use the service ONLY for `fullSync()` under `RBAC_MANAGE` — the admin family is NOT re-exposed there | ✅ FIXED-VERIFIED |
| 5 | **SEC-461-13** (MINOR) `/api/tools/execute` shallow strip | FIX-461-08 | ✓ `kb-api.ts:162` `stripReservedKeys(args as Args, logger, toolName)` IMMEDIATELY BEFORE `:163` `handler(stampScope(args, ctx))` — anchor matches SM spot-check exactly; import L13; deep-strip semantics (`tools-scope.ts:48-73` — objects + arrays, WeakSet cycle guard, depth cap 12, B-16 log `{key, path, tool_name}` — never the value); all 3 transports now deep-strip: `tools.ts:121` (REST) + `mcpServer.ts:79` (`/mcp` CallTool) + `kb-api.ts:162` (this one) — C7 "every transport" enumeration closed honestly (SA §5.7.5 point 1 scope note honoured: `handleLegacyOrPinnedSearch` is flat-body single-handler — correctly left unchanged) | ✅ FIXED-VERIFIED |

**TS-13 non-vacuity assessment (read from the committed test — first RUNTIME exercise of the SEC-461-13 vector).** `kb-graph-lot15-surface.test.ts:137-186` is genuinely non-vacuous — every layer of the chain is REAL: (1) real `SqliteAdapter(':memory:')` + real `GRAPH_SCHEMA` incl. a victim node in `projB`; (2) real `registerQueryHandlers` wired with a REAL `GovernedAuditWriter` over the same adapter; (3) real `ModuleRegistry` + real `OrchestrationModule` (initialised and registered — `execute_dynamic_tool` dispatch is the real one, `OrchestrationModule.ts:96-139` + `propagateScope` L177-186); (4) real Hono app via `createToolsApiRoutes` — which carries `api.use('*', jwtAuth)` (`kb-api.ts:124`) — so the request passes the REAL jwtAuth middleware; the test sends NO `X-Project-Id` and NO `Authorization` ⇒ anonymous branch (`jwt-auth.ts:103-106,111-113`) ⇒ `projectContext.projectId === ''` ⇒ `stampScope` does NOT stamp `__projectId` (`kb-api.ts:195` — `if (ctx.projectId)`); (5) the body nests a forged `__projectId: 'projB'` two levels deep inside `arguments.arguments` — exactly the SEC-461-13 chain shape; (6) assertions: `PROJECT_CONTEXT_REQUIRED` fail-closed + `nodes: []` (0 cross-tenant hits) + `SCOPE_INJECTION_STRIPPED` warn fired + **B-16: `JSON.stringify(warnSpy.mock.calls)` does NOT contain `'projB'`** (the injected value is never logged) + exactly **1 governed `GRAPH_SCOPE_VIOLATION` audit row**. The chain is closed at every layer posture-independently (Q8): edge strip removes the nested key → anonymous stamp adds nothing → `propagateScope` outer-wins has nothing to win → `checkGraphScope` fails closed. TDD §5.7.5 point 2's runtime-confirmation requirement is **satisfied** — the vector is no longer static-trace-only.

**Governed-audit wiring (TDD §5.7.6) — verified in committed code.**
1. **Union extension** ✓ — `GovernedAuditWriter.ts:19-22`: `GovernedAuditOperation` now includes `'GRAPH_WRITE' | 'GRAPH_SCOPE_VIOLATION'` (closed union widened by exactly the two governed graph operations; no migration needed — the writer probes attribution columns `:79-88`).
2. **Actor resolution (B-22)** ✓ — `kb-graph-guard.ts:62,85`: `new ActorResolver().resolve(null, { userId: args.__userId as string })` — actor from the TRUSTED `__userId` stamp; absent ⇒ sentinel `'system'` (`ActorResolver.ts:23,32` — the row is never dropped; truthful attribution).
3. **Refusals → `GRAPH_SCOPE_VIOLATION`** ✓ — `refuseScoped` (`kb-graph-guard.ts:58-73`) writes the row with `details: { tool: tool.toUpperCase(), code }` — the uppercasing keeps `CODE_PATTERN` (`GovernedAuditWriter.ts:36` — uppercase codes only) so redaction discipline is preserved; audit-sink failure is logged and NEVER masks the refusal (`:68-70` — fail-safe ordering). Wired on ALL refusal paths: query mismatch/fail-closed (handlers L28), add_node scope/collision (L53/L64/L75), add_edge scope/endpoint (L84/L100), community/pagerank/stats fail-closed (L117/L138/L158).
4. **Successful mutations → `GRAPH_WRITE` via `writeInTransaction` (IC-11)** ✓ — `auditedWrite` (`kb-graph-guard.ts:80-90`) wraps the state change: audit failure rolls the change back. **PG: genuine atomicity** (`PostgresAdapter.ts:156-172` — BEGIN/COMMIT/ROLLBACK, AsyncLocalStorage-scoped client). **SQLite: NO-OP** (`SqliteAdapter.ts:111` — `return fn()`) — audit row still written, non-atomic; **B-32 disclosed** — prod/UAT are PostgreSQL; NO cross-engine audit-atomicity claim is made anywhere in these docs (ASSESSMENT §2.4 obligation honoured).
5. **`kb_graph_query` mismatch retrofit (deviation-3 closure)** ✓ — handlers L24-29: the Lot 1 `GRAPH_SCOPE_MISMATCH` warn STAYS (visibility) and a governed row is added beside it via `refuseScoped` (detection, A09) — the §8.2 deviation-3 condition ("immediately after Lot 1") is closed **inside Lot 1.5**, ahead of schedule. Test note: the row on the query-mismatch path is covered INDIRECTLY — the same `refuseScoped` mechanism is asserted end-to-end on the add_node mismatch (TS-8a) and the query fail-closed path (TS-13); no test asserts the row on the exact query-mismatch combination (minor gap — non-blocking, see transparency notes).
6. **`checkGraphScope` parameterized `toolName`** ✓ — `kb-graph-guard.ts:33-34`; **6 call sites** (not 3): query L24, add_node L51, add_edge L82, community L115, pagerank L136, stats L156 — attribution correct across the whole family; `GRAPH_SCOPE_MISMATCH` event shared, `tool` field distinguishes.
7. **`GRAPH_WRITE_REJECTED` event** ✓ — `scope-security-codes.ts:39-44` + `kb-graph-guard.ts:63` — warn with attribution (tool, code, actor) on every WRITE refusal (parity visibility with `GRAPH_SCOPE_MISMATCH`; governed row is primary detection, warn secondary — both, never either/or).
8. **Wiring point** ✓ — `KBGraphModule.ts:51-57`: `registerQueryHandlers(handlers, this.graphService, this.logger, this.db, new GovernedAuditWriter(this.db))` — writer instantiated inline in `getToolHandlers()` (deviation (b) below), reads `this.db` at call time.

**Six SM-approved DEV deviations — dispositions (Security decision):**

| # | Deviation (DEV/SM-declared) | Disposition | Reasoning |
|---|---|---|---|
| a | ONE generic `ENDPOINT_NOT_FOUND` instead of the two codes (`ENDPOINT_NOT_IN_PROJECT`/`ENDPOINT_NOT_FOUND`) the v2.2 §5.10 recommendation enumerated | **CONFIRM — security-SUPERIOR to the original recommendation** | Splitting foreign-vs-dangling would ITSELF be a cross-project existence oracle (the response code would disclose "this id exists in another project"). One code + one generic message (`kb-graph-guard.ts:23`) for both failure modes removes the oracle entirely; TS-10 asserts the error objects are `toEqual` across cross-project / within-victim / dangling. The v2.2 recommendation's intent (refuse + no leak) is met more strictly than its letter. TDD §5.7.2 pt 3 records the deviation with rationale — correct provenance. |
| b | Audit writer instantiated INLINE in `getToolHandlers()` instead of a `private readonly` field (TDD §5.7.6 pt 2 design said field) | **CONFIRM — necessary for test honesty** | `KBGraphModule.fixtures.ts:55-63` swaps `graphService` + `db` AFTER `super()` (the base constructor captures `getDbAdapter()` — the REAL unified DB). A constructor-field writer would bind the real DB and every fixture test would write audit rows into the wrong sink (or fail); the inline instantiation reads `this.db` at call time — fixtures are respected (comment `KBGraphModule.ts:53-54`). Stateless writer ⇒ no per-call cost concern. No security delta. |
| c | New file `kb-graph-guard.ts` (123 lines) outside the TDD §5.7.10 SLOC table | **CONFIRM — consistent with precedent** | TDD §5.7.10's own handlers row anticipated exactly this ("nếu hàm >20 SLOC → extract guard helpers — precedent Lot 1 file-split accepted §8.2 deviation 2"); the extraction keeps `kb-graph-handlers.ts` at 173 ≤ 200 with all five tools wired. File reviewed clean: pure functions, parameterised queries, fail-closed guards, no new DB access patterns. Lot 1 deviation-2 precedent (`graph-scope-queries.ts` split — accepted outright) applies. |
| d | Residual `ENTRY_ID_CONFLICT` conflict-vs-success signal (a global PK cannot hide existence without faking success) | **CONFIRM — accepted disclosed residual** | The exploitable part is recovered: metadata + project attribution + arbitrary-project planting are all gone (TS-9 asserts no victim label/type/tier/project in any response; own-vs-foreign indistinguishable). The conflict-vs-success binary is inherent to a global-PK write tool — hiding it would require fake-success (worse). Documented as accepted design consequence (TDD §5.7.1 pt 3; TS-9(b) comment). Carried as a residual row in the ASSESSMENT — no further action. |
| e | B-32: SQLite `transactionAsync` NO-OP ⇒ `GRAPH_WRITE` audit non-atomic on SQLite | **CONFIRM — disclosed, prod-safe** | Verified: PG adapter is genuinely atomic (BEGIN/COMMIT/ROLLBACK); SQLite degrades gracefully (row written, non-atomic). Prod/UAT = PostgreSQL (ASSESSMENT §2.4 B-32). These docs make NO cross-engine atomicity claim — obligation honoured. |
| f | `kb-cache-client` degradation — Jira ticket cache cannot plant graph nodes unless the authenticated context matches | **CONFIRM SM's ACCEPT — the degradation IS the security behaviour** | `servers/atlassian/clients/kb-cache-client.ts:80-92` still sends `project_id: projectKey` — post-fix that arg is inert: mismatch ⇒ `ISOLATION_VIOLATION` (node NOT planted — exactly the protective behaviour SEC-461-09 requires), missing context ⇒ `PROJECT_CONTEXT_REQUIRED`; fire-and-forget (errors swallowed, debug logs) — no crash path. The OLD behaviour (planting into a caller-chosen project) was the vulnerability. Feature restoration = carry-over ticket (atlassian client → authenticated-context pattern, `X-Project-Id`/token of the target project) — SM's carry register; different module, correctly out of Lot 1.5 scope. |

**SEC-461-04 envelope after Lot 1.5 — see §5.4 v2.3 update:** envelope RESTORED for the kb-graph family (condition (a) satisfied); deferral STANDS conditionally (D1 open + D2 standing revisit trigger + D3 controls, now stronger via governed audit).

**AC2.6 / C4 status after Lot 1.5:** AC2.6 **layer 2 (write/admin) → FIXED-VERIFIED** — the two-layer verdict of §8.3 becomes: layer 1 (read-scope) ✅ + layer 2 (write/admin) ✅ at the tool surface and graph read/write paths; AC2.6 OVERALL remains **PARTIAL** — the vector leg is dormant (migration 020 absent; Lot 2 not started) and the full two-project test (3 legs × 2 engines × full vector set TS-1…TS-7 + TS-5b + TS-8…TS-13) + reviewer sign-off are still pending. **C4 stays OPEN** (unchanged — the vector-read predicate is Lot 2 work). **C7 — fully CLOSED (both stages CLOSED-VERIFIED).** Lot 2 start gate: **released** (Security re-verification done — this section).

**Size-gate + version re-verification (committed code):** handlers 173 · analytics 199 · kb-api 199 · guard 123 · nodes 195 · definitions 96 · graph-queries 182 · graph-scope-queries 99 · KBGraphModule 62 · scope-security-codes 45 · GovernedAuditWriter 109 — all ≤ 200; `service/index.ts` 221 = **pre-existing overage** (Lot 1 deviation-1 carry; net −2 from 223 — no growth). Package version `1.56.0` (root + backend — re-verified, unchanged).

**Verdict: 🟢 C7 gate for Lot 1.5 (stage 2) — PASS.** FIX-461-04/05/06/07/08 implemented as designed (TDD v2.3 §5.7); SEC-461-09/10/11/12/13 → **FIXED-VERIFIED**; TS-8…TS-13 non-vacuous (TS-13 runtime-confirmed — first dynamic exercise of that vector); governed-audit wiring complete incl. the deviation-3 condition closure; 6 deviations dispositioned (all confirmed; none blocks). **C7 as a wave condition is now fully satisfied (stage 1 + stage 2).** Remaining wave-level conditions are UNCHANGED: C8 (production auth posture — DevOps), C4/AC2.6 vector-leg closure (Lot 2), D1 (call-path RBAC tracking — SM), Lot 2 carry-over conditions (TDD §5.7.9). **Lot 2 (hybrid search) may start; hybrid exposure remains gated on C8 + Lot 2 completion + the full two-project test.**

---

## 9. Appendix

### A. Tools & Methodology

- Static code analysis (manual review; every anchor opened or grepped this session — §3.3). **v2.1 amendment:** SEC-461-08 anchors independently re-verified from the working tree at HEAD `e89e638e` (tools-scope.ts, ToolHandlerDecorators.ts, tools.ts, ToolRouter.ts, MemoryModule.ts, dispatcher.ts, search.ts, OrchestrationModule.ts, mcpServer.ts, mcp-endpoint.ts, kb-api.ts, api-key-auth.ts, sync-code.ts); Hono `/mcp/*`-matches-`/mcp` behaviour verified with a live router probe (read-only, no server state touched); SCOPE_KEYS↔RESERVED_SCOPE_KEYS diff scan §5.8.
- Read-only database probing (`BEGIN READ ONLY` via `docker exec sa4e-postgres psql`)
- Design-document cross-verification (BRD v2.0 AC2.1–AC2.11 verbatim; FSD v2.1 ICT 55 rows + S-1…S-13; TDD v2.0 §4/§5.2/§6; DISCREPANCY v2.0 8 findings; BACKLOG-MINOR B-19…B-33; SA4E-467 C1–C6; SA4E-460 Wave 1 baseline)
- OWASP Testing Guide v4.2 methodology; OWASP Top 10 (2021) mapping

### B. Scope Limitations

- **Design-level review** — Wave 2 is not implemented (§3.1); no Wave 2 behaviour was exercised at runtime. All AC2.x verdicts are design verdicts.
- **No dynamic penetration test / exploit attempt** — the attack sequences in §5 are code-trace analyses (read-only reasoning over verified code), not executed exploits. Absence of a finding is not proof of absence.
- **Production auth posture unverifiable from the repository** (§5.7 / condition C8) — no .env, no compose env entries; prod backend container not running locally.
- Point-in-time DB snapshot (2026-12-19); a later state change is not covered.
- Dependency advisories (`tar`/`minimatch`/`glob` — Wave 1 SEC-460-12) were not re-audited in this wave; unchanged since `documents/SA4E-467/SECURITY-ASSESSMENT.md` §5.3.
- The extension manifest, Python MCP orchestration tree, and container base images were not audited.
- No code fix was applied — the security agent reports findings only; every remediation here is a recommendation (role boundary).
- **v2.1 amendment specifics:** the SEC-461-08 chain analysis is static code-trace (no exploit executed against a running server); the `/mcp`-transport raw-args path (`mcpServer.ts:86`) was verified by code reading, not runtime exercise. The Hono `/mcp/*`-matches-`/mcp` check ran a **standalone local router probe** (no server state, no network exposure) — it establishes pattern semantics, not deployed behaviour. Production exposure of `/mcp` without `CODE_INTEL_API_KEY` remains a posture question folded into C8.
- **v2.2 amendment specifics:** (a) Lot 1 re-verification (§8.2) is **code-level** — committed code read anchor-by-anchor; the test-oracle run (122 + 29 tests PASS) is **SM's re-run, cited here, not re-executed by Security**; Security read the security-critical test files and confirmed non-vacuity, but did not run them. (b) All six new findings (§5.9–§5.13) are **static code-trace** — no exploit executed, no runtime exercise; SEC-461-13's chain (empty-trust-projectId credential classes) additionally depends on credential-shape assumptions (session token / JWT-without-`pid`) that were verified by middleware reading, not by issuing such tokens. (c) No DB access in this amendment — the 135,125-node / 7-project figures are the 2026-12-19 read-only snapshot (§3.2), reused. (d) The admin-family reachability claim rests on three verified call paths + the absence of any role/scope claim (full `jwt-auth.ts` re-read) — a deployment-specific gate outside the repository (e.g. a reverse-proxy allow-list on `/api/tools/*`) cannot be excluded from code alone; same class of uncertainty as C8, disclosed. (e) Lot 1.5 is a **recommendation** — SA must formalise it in TDD before DEV starts; this review does not amend the TDD (role boundary).
- **v2.3 amendment specifics:** (a) Lot 1.5 re-verification (§8.4) is **code-level + Security-executed targeted oracle** — 22 files/132 tests PASS re-run by Security this session; DEV's FULL-suite claim (659 files / 5245 passed / 0 failed) is **cited, not re-executed** (time-boxed targeted re-run covers the security surface). (b) TS-13 is runtime-exercised **in the vitest harness** (real Hono route + real jwtAuth + real OrchestrationModule dispatch, in-process) — NOT against a deployed server; a deployment-specific gate outside the repository cannot be excluded from code alone (same class as C8). (c) The SEC-461-13 vector was exercised with the ANONYMOUS credential class; the session-token / JWT-without-`pid` variants share the same middleware branch (`jwt-auth.ts:104,147,165` — all commit an empty `projectId`) and are closed by the same posture-independent strip — verified by code reading, not by issuing such tokens. (d) No DB access, no production probe, no exploit against a running system in this amendment. (e) The working tree carried OTHER sessions' uncommitted changes at verification time (`backend/src/modules/memory/definitions/tier2.ts`, `tier3.ts`, `dispatchers/crud-actions.ts` — SA4E-454 work); Security audited the COMMITTED code only; those files are outside this verdict and were not touched. (f) The envelope-restoration argument for SEC-461-04 is **family-scoped** — it holds for tools that enforce their own tenant scope (kb-graph: verified); other pre-existing tool families were not re-verified in this wave.

### C. Severity Classification

| Severity | CVSS Range | Criteria |
|---|---|---|
| **Critical / BLOCKER** | 9.0-10.0 | Remote code execution, authentication bypass, full data breach |
| **High / MAJOR** | 7.0-8.9 | Privilege escalation, significant data exposure, injection with impact |
| **Medium / MINOR** | 4.0-6.9 | Limited data exposure, requires authentication, complex exploitation |
| **Low** | 0.1-3.9 | Information disclosure, requires local access, minimal impact |
| **Informational** | 0.0 | Best practice recommendations, defense-in-depth suggestions |

### D. Glossary

- **BLOCKER / MAJOR / MINOR / LOW** — house severity bands (CVSS-aligned): Critical 9.0–10.0 · High 7.0–8.9 · Medium 4.0–6.9 · Low 0.1–3.9.
- **C4 / B-20** — the SA4E-467 condition: vector read path must carry a required project/scope predicate + two-project isolation test before any route exposes the vector search path. Wave 2 closes it via AC2.6 (this review: OPEN, amendment required).
- **C5 / B-21** — the `/api/v1/enrich` auth-exemption carry (enrich backlog ticket; not a Wave 2 gate).
- **DISC-M2 / DISC-M4** — DISCREPANCY v2.0 findings: no admin role claim in jwt-auth; real JWT claims are `sub`/`wid`/`pid` + header `X-Project-Id`.
- **3 legs** — BM25/FTS, vector, graph retrieval legs of the hybrid RRF pipeline (AC2.6).
- **RRF** — Reciprocal Rank Fusion (`fuseRankedList`, RRF_K=60) merging the three KB legs.
- **Zero-write** — the production invariant: no vector/KB/schema row is written without an approved, backup-verified command.
- **`BEGIN READ ONLY`** — the PostgreSQL transaction mode that rejects any write in the session.

---

*End of Security Review — SA4E-461 Wave 2 (hybrid scope) v2.3. Lot 1 C7 re-verification: **PASS** (§8.2). Lot 1.5 (C7 stage 2) re-verification: **PASS** (§8.4) — SEC-461-09/10/11/12/13 **FIXED-VERIFIED**; Security independent oracle re-run 22 files/132 tests PASS; TS-13 runtime-confirmed; governed-audit wiring verified (deviation-3 condition CLOSED); 6 deviations confirmed; SEC-461-04 envelope RESTORED for the kb-graph family — deferral stands conditionally (§5.4 v2.3). **C7 FULLY CLOSED (both stages)**; AC2.6 layer 2 FIXED-VERIFIED (overall PARTIAL — vector leg pending Lot 2); C4 OPEN; **Lot 2 gate released; hybrid exposure still gated on C8 + Lot 2 + full two-project test.** Companion: `SECURITY-ASSESSMENT.md` (Phase 5.7) v2.3 — same amendment, same commit.*
