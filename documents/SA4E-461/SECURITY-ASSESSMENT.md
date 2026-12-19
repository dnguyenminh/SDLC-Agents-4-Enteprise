# 🔒 Security Assessment — SA4E-461 (Wave 2 — hybrid scope)

> **Phase 5.7 artefact** — gate verdict for the wave-scoped delivery. Companion: `SECURITY-REVIEW.md` (Phase 3.7 — full evidence, findings, focus-area coverage). Version **2.1** — amendment of v2.0: adds **SEC-461-08** (top-level `_projectContext` forgery — SA working ID "SEC-W2-NEW-01", independently code-verified TRUE by Security 2026-12-19), reviews the TDD v2.1 `c603aa4d` §5.6 fix design, records the **SEC-461-04 disposition** (call-path RBAC deferral confirmed with conditions), and widens **C7** accordingly. Verdict remains **CONDITIONAL PASS**. v2.0 replaced the stale untracked v1.0 predicate-scope draft.

## Document Information

| Field | Value |
|---|---|
| Project | SDLC-Agents-4-Enterprise — Wave 2: KB Semantic Search — Hybrid Retrieval (BM25 + Vector + Graph qua RRF) + Context Packaging + Tenant Isolation 3 Legs |
| Artefact | `documents/SA4E-461/SECURITY-ASSESSMENT.md` (Phase 5.7) — v2.1 |
| Date | 2026-12-19 |
| Assessor | Security Agent |
| Baseline | v2.0: branch `SA4E-445` · HEAD `83bbbe4f` · BRD v2.0 `d37a791b` / FSD v2.1 `f3072bbd` / TDD v2.0 `f99ce872`. **v2.1: design baseline advances to TDD v2.1 `c603aa4d`** (§5.6 FIX-461-01/02/03 + §6.7.1 C7 + §7.6 TS-1…TS-7); code anchors re-verified at HEAD `e89e638e` · package `1.56.0` (unchanged) |
| Review nature | **Design-level** — Wave 2 unimplemented (verified absent: `engine/hybrid/`, migration 020, isolation test). Runtime evidence: read-only prod DB + static gate review only (REVIEW §3.1). v2.1 amendment is likewise static (code-trace re-verification; no exploit executed). |

### Version History

| Version | Date | Commit | Change |
|---|---|---|---|
| 1.0 | (2026-12, untracked) | — | Predicate-scope draft — replaced, never committed |
| 2.0 | 2026-12-19 | `b31406f6` | 7 findings (0/2/3/2), CONDITIONAL PASS subject to C1–C8, C7/C8 raised |
| **2.1** | **2026-12-19** | (this amendment) | **SEC-461-08 added (MAJOR; = SA/SM working ID SEC-W2-NEW-01)** — top-level `_projectContext` forgery, independently code-verified TRUE (REVIEW §5.8); counts → 8 (0 BLOCKER / 3 MAJOR / 3 MINOR / 2 LOW); **C7 scope widened** to SEC-461-08 + required `/mcp`-transport edge-strip extension (TDD v2.1 FIX-461-02 gap) + TS-5b; **C8 unchanged**; **SEC-461-04 disposition: deferral CONFIRMED** with conditions D1–D3 (REVIEW §5.4) — Q4 answered; TDD v2.1 §5.6 fix-design review recorded (FIX-461-01 ✅ / FIX-461-02 ✅+1 extension / FIX-461-03 ✅); verdict **unchanged: CONDITIONAL PASS**. Companion REVIEW amended to v2.1 in the same commit. No source code modified. |

---

## 1. Executive Summary

**Eight** findings stand against the hybrid scope: **0 BLOCKER, 3 MAJOR, 3 MINOR, 2 LOW** (v2.1: +SEC-461-08). The design itself (BRD v2.0 / FSD v2.1 / TDD v2.0→**v2.1**) is coherent and correctly reuses the shipped Wave 1 primitives — the fail-closed `IsolationLayer`, the governed masking (B-19) and audit (B-22) stacks, the controlled migration discipline, and the RRF/composite/packaging primitives. **However, the AC2.6 (3-leg isolation) and C4 (B-20) closure scope was incomplete as written**: three **LIVE** cross-tenant defects exist on the shipped tool surface that Wave 2 inherits and extends — `kb_graph_query` trusts a caller-supplied `project_id` argument (SEC-461-01; prod graph corpus measured at **135,125 nodes across 7 projects**); the `execute_dynamic_tool` nested-argument chain lets a caller override the trusted tenant scope (SEC-461-02); and — added in v2.1 — a **top-level `_projectContext` forgery on the direct `POST /mcp/tools/call` path** (SEC-461-08, SA working ID "SEC-W2-NEW-01", independently code-verified TRUE 2026-12-19) that needs **no nesting at all**: `_projectContext` is missing from `RESERVED_SCOPE_KEYS` and `withScopeContext` prefers it, giving any authenticated tenant cross-tenant KB **read, write and delete** (`mem_search`/`mem_ingest`/`mem_crud`). A fourth conditional defect (SEC-461-03) sits on the graph-fallback path that IC-54 explicitly extends. TDD v2.0 §6.2's claim "handler không tin body override" was **false against shipped code** on all vectors; TDD v2.1 `c603aa4d` amends it and designs the fixes (§5.6) — reviewed and accepted **with one required extension** (the `/mcp`-transport raw-args path; REVIEW §5.8/§8.1).

The DISC-M2 handling is **confirmed correct**: `jwt-auth.ts` carries no role/admin claim (full-file verification), Wave 2 implementing **no** admin cross-project path (all cross-project reads → 403) is the security-correct decision, and BR-W2-15 is properly parked as a documented future exception requiring its own role-claim + audit design. C5/B-21 **carries** (the `/api/v1/enrich` exemption is unchanged and Wave 2 adds no new exempt route). B-19 masking and B-22 actor attribution are verified **wired** in the shipped ingest/search paths.

**Overall Risk Rating: MEDIUM** — no BLOCKER; the three MAJORs are authenticated cross-tenant defects on a surface that is **not yet extended by Wave 2** (design phase), but they become the wave's own responsibility the moment the hybrid search is exposed. With the mandatory amendments (REVIEW §8 + §8.1) and conditions C7/C8, residual risk is acceptable. **v2.1 note:** SEC-461-08 is write-capable (KB poisoning / cross-tenant delete), which is why its fix sits **inside C7** rather than in a follow-up lot — the C7 lot is not complete while any transport passes caller args unstripped into `withScopeContext`.

| Severity | Count |
|----------|-------|
| 🔴 Critical / BLOCKER | **0** |
| 🟠 High / MAJOR | **3** |
| 🟡 Medium / MINOR | **3** |
| 🔵 Low | **2** |
| ℹ️ Informational | 0 |
| **Total** | **8** |

---

## 2. Gate Verdict

### 2.1 Verdict

> **CONDITIONAL PASS (design-level)** — Wave 2 may proceed to Phase 5 (implementation) **subject to C1–C8** (§3). The design is sound for the vector and BM25 legs and for migration/degrade/model-guard governance; the graph leg and tool surface **must** be amended (SEC-461-01/02/03/**08** + tool-surface isolation-test vectors TS-1…TS-7 **plus TS-5b**) **before** the hybrid search surface is exposed. **v2.1: verdict unchanged by the amendment** — TDD v2.1 §5.6 fixes the design gaps for SEC-461-01/02/03 and the REST path of SEC-461-08; the single required extension (`/mcp`-transport edge strip) is folded into C7. **C4 remains OPEN** — its closure plan (AC2.6) is approved **with amendment**; "entry to implementation is not evidence of closure" (FSD §1.5) applies: closure requires the implemented predicate + a two-project test that passes on **all three legs × both engines × the tool-surface vectors (TS-1…TS-7 + TS-5b)**, with reviewer sign-off.

### 2.2 Gate blockers

| # | Item | Status |
|---|---|---|
| — | 🔴 BLOCKER | **None.** No finding allows unauthenticated access, RCE, SQL injection, or credential disclosure on a reachable path. |
| 1 | 🟠 MAJOR — SEC-461-01 (live cross-tenant `kb_graph_query`) | ⚠️ **TRACKED, not wave-blocking at design stage** — must be fixed inside AC2.6 scope **before hybrid surface exposure** (condition **C7**). Not a rollback: the fix removes an argument, adds a mandatory filter. **v2.1: fix designed — TDD v2.1 FIX-461-01 (§5.6.1), reviewed ✅.** |
| 2 | 🟠 MAJOR — SEC-461-02 (nested scope injection) | ⚠️ **TRACKED** — same: fix + regression test before exposure (condition **C7**). **v2.1: fix designed — TDD v2.1 FIX-461-02 (§5.6.2), reviewed ✅ on the REST path.** |
| 3 | 🟠 MAJOR — SEC-461-08 (top-level `_projectContext` forgery — v2.1) | ⚠️ **TRACKED** — same condition **C7**, and stricter: C7 **cannot be satisfied** while any transport (REST **or** `/mcp` streamable-HTTP without `X-Project-Id`) passes caller args unstripped into `withScopeContext`. Fix = FIX-461-02 expanded to the `mcpServer.ts` CallTool edge + TS-5b (REVIEW §5.8). Write-capable impact (KB poisoning / cross-tenant delete) — not deferrable to a later lot. |

### 2.3 Conditions C1–C6 (carried from `documents/SA4E-467/SECURITY-ASSESSMENT.md`) + new C7–C8

| ID | Condition | Owner | Blocking? | Status at this review |
|----|-----------|-------|-----------|----------------------|
| **C1** | Prod vector write performed by an explicit, backup-verified command — never a side effect of app start; verify row counts + HNSW index before/after | DevOps | **Yes** for the prod write | **Unchanged / respected by design** — Wave 2 applies migration 020 **UAT-only**; prod ZERO-WRITE (TDD §4.5 step 6). No prod write occurs in this wave. |
| **C2** | O-1 corrective action (migration out of boot path + ledger row + health-check fail on schema/ledger mismatch) filed as tracked item with owner + target wave | DevOps + DEV | **Yes** — before next prod boot | **Unchanged** — Wave 2's migration 020 follows the shipped controlled-only pattern (verified: `memory-db-bootstrap.ts:92-94,106-119,117`); the C2 corrective item itself remains with its owner. |
| **C3** | D45 deviation (unpinned local MCP path) closed or explicitly re-accepted in the release note | DevOps + User | **Yes** for the release note | **Unchanged** — not Wave 2 scope; no MCP supply-chain change in this wave's design. |
| **C4** | SEC-467-04 (vector read path project/scope predicate + two-project isolation test) closed **before any route exposes the vector search path** | DEV + SA | **Yes** — the wave that exposes the path | **OPEN — closure plan approved WITH AMENDMENT.** Wave 2 closes C4 via AC2.6: predicate design verified sound (IsolationLayer fail-closed shipped; migration 020 adds `knowledge_chunk_vector.project_id`; legs filter before fusion). **Amendment required:** closure scope must include SEC-461-01/02/03 (graph leg + tool surface) and the two-project test must cover the two tool-surface vectors. Until then C4 stays open. |
| **C5** | SEC-467-07 (`/api/v1/enrich` auth exemption) closed before the AC-B.12 backlog-metrics endpoint is implemented | DEV + SA | **Yes** — for the AC-B.12 implementer | **CARRY (B-21)** — Wave 2 adds **no** new route and **no** new exemption (verified: `HttpRouteRegistrar-middleware.ts:27-28` unchanged; TDD §5.5 route surface unchanged). No regression. Carried to the enrich backlog ticket with owner DEV+SA. |
| **C6** | D33 probe discipline + AC-B.13.3 behavioural proof preserved in the next batch run | DEV + QA | **Yes** for the next batch | **Preserved** — this review itself ran strictly `BEGIN READ ONLY` (zero writes, §3.2 of the companion REVIEW); the discipline is the template for Wave 2's migration-020 verification run (TDD §4.5). |
| **C7** *(new — Wave 2; **scope WIDENED in v2.1**)* | **SEC-461-01 + SEC-461-02 + SEC-461-03 + SEC-461-08 fixed before the hybrid search surface is exposed**: `kb_graph_query` takes project scope only from the trusted stamp (`project_id` argument removed/ignored; `searchNodes` projectId mandatory); reserved scope keys — **including `_projectContext`** — stripped at **every nesting level on every transport** (REST edge **and** `mcpServer.ts` CallTool) + `propagateScope` outer-wins; graph fallback threads `scopeCtx.projectId`. Two-project isolation test extended with the tool-surface vectors **TS-1…TS-7 (TDD v2.1 §7.6) + TS-5b (`/mcp` transport, no `X-Project-Id` — v2.1 addition)**. | DEV + SA | **Yes** — blocks AC2.6/C4 closure and hybrid exposure | **Open** — raised by this review (v2.0); fix design landed in TDD v2.1 `c603aa4d` §5.6 and was reviewed ✅ **with one required extension** (the `/mcp`-transport edge strip — REVIEW §5.8 point 4 / §8.1). SM to dispatch SA/DEV for the TDD amendment; C7 closes only when Lot 1 tests (TS-1…TS-7 + TS-5b) pass **and** Security re-verifies the fixed anchors. |
| **C8** *(new — Wave 2)* | **Production auth posture verified and documented before hybrid exposure**: `CODE_INTEL_REQUIRE_AUTH=true`, `KB_TOKEN_SECRET` provisioned, `CODE_INTEL_API_KEY` decision recorded; `jwtAuth` anonymous branch given a production guard (mirroring SEC-12) | DevOps + SA | **Yes** — blocks hybrid exposure | **Open — UNCHANGED in v2.1.** Cross-link: the `/mcp`-transport raw-args path (SEC-461-08 additional vector) is posture-dependent — `apiKeyAuth` on `/mcp/*` is a no-op when `CODE_INTEL_API_KEY` is unset; C8's posture verification therefore also bounds that vector's real-world exposure (the code fix in C7 does not depend on it). |

### 2.4 Carry register

| Item | From | Disposition |
|---|---|---|
| **C5 / B-21** — `/api/v1/enrich` auth exemption | SA4E-467 SEC-467-07 / BACKLOG-MINOR B-21 | **CARRY** to enrich backlog ticket (owner DEV + SA). Wave 2 constraint honoured: no new exempt route. Exemption must be narrowed to a per-route allow-list when AC-B.12 is implemented. |
| **B-20** — vector read path predicate | BACKLOG-MINOR B-20 | **CLOSED-VIA-AC2.6 plan** (same object as C4) — open until implementation + test evidence. |
| **SEC-460-09 legacy** — raw `err.message` in 500 handlers (`kb-vector-routes.ts:45,62`) | Wave 1 | Unchanged, authenticated-only, LOW — Wave 2 hybrid routes must not copy the pattern (stable messages; detail server-side). |
| **SEC-460-11 / B-22 legacy sink** — `MemoryEngineSessionsAudit` writes no actor | Wave 1 | Governed writer (`GovernedAuditWriter`) is the attributed path Wave 2 uses; legacy sink remains as-is (tracked Wave 1 item). |
| **B-30 / B-31 / B-32 / B-33** | BACKLOG-MINOR | Noted, no security objection: B-30 (entry-level `.slice(0,4000)` accepted — chunk path split-only), B-31 (conservative token estimator — binding constraint safe), B-32 (SQLite `transactionAsync` NO-OP — prod/UAT are PostgreSQL; **Wave 2 must not claim cross-engine audit atomicity**), B-33 (fallback index file — not a design source). |

---

## 3. Findings Matrix (summary — full detail in companion REVIEW §5)

### 3.1 🔴 BLOCKER — none

### 3.2 🟠 MAJOR — 3

| ID | Finding | Location | Fix owner |
|----|---------|----------|-----------|
| **SEC-461-01** | `kb_graph_query` trusts caller-supplied `project_id` argument (wins over trusted stamp; omitted ⇒ no filter) — live cross-tenant graph read over 135,125 nodes / 7 projects; no grant check on the argument | `kb-graph-handlers.ts:16` · `kb-graph-tool-definitions.ts:16` · `tools.ts:120-130` | DEV + SA (C7) — **fix designed: TDD v2.1 FIX-461-01 ✅** |
| **SEC-461-02** | `execute_dynamic_tool` nested-argument scope injection: `propagateScope` inner-wins + top-level-only strip ⇒ caller overrides trusted `__projectId`/`_projectContext` → cross-tenant `mem_search`/`mem_get`/`mem_crud` reads; defeats SEC-03 header binding | `OrchestrationModule.ts:176-181` · `tools.ts:117-120` · `ToolHandlerDecorators.ts:44-58` · `MemoryModule.ts:158` | DEV + SA (C7) — **fix designed: TDD v2.1 FIX-461-02 ✅ (REST path)** |
| **SEC-461-08** *(v2.1 — SA working ID "SEC-W2-NEW-01"; independently code-verified TRUE 2026-12-19)* | Top-level `_projectContext` forgery on the **direct** path: key missing from `RESERVED_SCOPE_KEYS` + `withScopeContext` prefers it ⇒ any authenticated tenant overrides the trusted scope with **no nesting** — cross-tenant KB **read + write/delete** (`mem_search`/`mem_ingest`/`mem_crud`; `search.ts:24` gate needs only `projectId`). Same key open on `/mcp` streamable-HTTP when `X-Project-Id` absent (raw-args branch) and in the nested path (= SEC-461-02). SCOPE_KEYS↔RESERVED_SCOPE_KEYS diff = exactly this one key | `tools-scope.ts:13` · `tools.ts:117-120` · `ToolHandlerDecorators.ts:47-49` · `MemoryModule.ts:154-167` · `search.ts:24` · `mcp-endpoint.ts:20-21` · `mcpServer.ts:79-86` | DEV + SA (C7) — **fix = TDD v2.1 FIX-461-02 expanded: reserved list + deep strip + outer-wins ✅, PLUS required `/mcp` edge-strip extension + TS-5b (REVIEW §5.8)** |

### 3.3 🟡 MINOR — 3

| ID | Finding | Location | Fix owner |
|----|---------|----------|-----------|
| **SEC-461-03** | Graph fallback (Pega path) queries nodes with no project filter + global neighbour scan — conditional cross-tenant metadata exposure; IC-54 extends this path | `graph-fallback.ts:90,136-148` · reached via `search.ts:36` | DEV + SA (C7) |
| **SEC-461-04** | `POST /mcp/tools/call` enforces authentication but not MCP_ACCESS RBAC — listing is role-filtered, invocation is not | `tools.ts:98-146` vs `:53-95` | **Disposition (v2.1): deferral from C7 lot CONFIRMED** by Security — conditions D1 (tracked backlog item with owner) / D2 (revisit if any high-privilege/mutation tool joins the call path) / D3 (compensating controls: SEC-12 auth, C7 scope binding, B-22 audit). Detail: REVIEW §5.4 |
| **SEC-461-05** | FTS errors swallowed on both engines — IC-53 covers `curated-helpers.ts` only; the `core.ts` pattern would be copied into the new BM25 leg, violating AC2.9 "không nuốt lỗi" | `core.ts:104-107,126-129` · `curated-helpers.ts:74-77` | DEV + SA |

### 3.4 🔵 LOW — 2

| ID | Finding | Location | Fix owner |
|----|---------|----------|-----------|
| **SEC-461-06** | `mem_crud` delete skips ownership validation when scope context undefined (fail-open; dev-mode reachable only — inconsistent with fail-closed `get`) | `crud-actions.ts:29-33` vs `:17-18` | DEV |
| **SEC-461-07** | Production auth posture unverifiable from repo; `jwtAuth` anonymous mode trusts `X-Project-Id` without authentication (KB family backstopped by `jwtAuthStrict`; SEC-12 has a production guard, the anonymous branch does not) | `jwt-auth.ts:19,103-106,111-113` · `HttpRouteRegistrar-middleware.ts:49,57,58` | DevOps + SA (C8) |

---

## 4. AC2.x Security Coverage Map

| AC | Security control surface | Verified state | Verdict |
|----|--------------------------|----------------|---------|
| **AC2.1** (paraphrase results) | Vector leg on masked chunk vectors; no new exposure | B-19 masking wired pre-embed; chunk store `backend_kind='onnx'` CHECK; vector leg dormant until Wave 2 wires it | ✅ Design sound — verify at Phase 6 |
| **AC2.2** (model/dimension guard) | QueryEmbedGuard reject + log; write-side single-space guard | Write side verified (`model-space-guard.ts`; CHECK constraint; cosine throws; `annSearch` SQL filters). Query guard is Wave 2 work; hash-fallback rejection included in TDD §5.4 design | ✅ Design sound — `EmbeddingService` hash-degrade risk (`:81-88`) explicitly covered by design |
| **AC2.3** (RRF + fail-closed filters) | Filters bound from JWT context; caller body cannot override scope | ⚠️ Design sound for the pipeline, **but** the shipped tool surface contradicts "caller body cannot override" (SEC-461-01/02/**08** — v2.1) | ⚠️ Conditional on C7 |
| **AC2.4** (filter-before-paging) | Anti-starvation pattern | Pattern verified shipped (`symbol-search.ts:90-98` overfetch loop) | ✅ Design sound |
| **AC2.5** (packaging + source labels) | Labels must not leak sensitive paths/credentials | Primitives verified; obligation: labels use **relative** paths (source_file_path can carry absolute paths) | ✅ Design sound + Phase 5 acceptance point |
| **AC2.6** (3-leg isolation — closes C4) | Predicate on all 3 legs + fusion + tool surface; two-project test | Vector/BM25 legs: sound (IsolationLayer fail-closed shipped; 020 design). **Graph leg + tool surface: SEC-461-01/02/03/08** (v2.1 adds the top-level `_projectContext` forgery). TDD v2.1 §5.6 designs all four fixes; §6.1 four-enforcement-point model verified consistent with the code | ❌ **Fix design landed (TDD v2.1) — C4 still OPEN until Lot 1 implemented + TS-1…TS-7 + TS-5b pass + Security re-verify (C7)** |
| **AC2.7** (tool description sync + ranking + threshold) | Description ↔ code parity; kb_graph_query ranking; find_tools threshold | Gaps verified (description mismatch `definitions/search.ts:8`; LIKE-no-ranking `graph-queries.ts:17-20`; threshold ignored `OrchestrationModule.ts:152` vs `:83-94`) — all three are planned Wave 2 fixes (IC-49/50/51). LIKE is parameterised ⇒ no SQLi | ✅ Fixes planned; SEC-461-01 rides along (must be added to IC-50 scope) |
| **AC2.8** (explicit zero-result) | `PROJECT_CONTEXT_REQUIRED` replaces silent "No knowledge found" | Verified gap at `search.ts:24` (DISC-M1 anchor correct); IC-52 fix planned | ✅ Fix planned |
| **AC2.9** (dual-engine parity) | Engine-specific errors not swallowed | ⚠️ Current pattern swallows errors on **both** engines (`core.ts:104-107,126-129`; `curated-helpers.ts:74-77`) — IC-53 covers one site only | ⚠️ **SEC-461-05** — extend IC-53 to `core.ts` pattern |
| **AC2.10** (degrade kèm log) | No silent degrade; logs leak-free | Pattern verified (`symbol-search.ts:56-71`); log-once dedup nuance documented; B-16 redaction obligation for Wave 2 logs | ✅ Design sound |
| **AC2.11** (unit + integration tests, recall) | Test evidence for closure | Two-project test planned (IC-13/14) — **must add tool-surface vectors** (C7); recall threshold agreed with SM/QA before gate | ⚠️ Test design amendment required |

---

## 5. Residual Risk & Open Questions

### 5.1 Accepted / residual risk

| Risk | Disposition |
|---|---|
| Wave 2 unimplemented ⇒ no runtime behavioural evidence | **Accepted for this phase** — design-level review with disclosed evidence gap (REVIEW §3.1); behavioural verification deferred to Phase 6 against the implemented build |
| SEC-461-01/02/**08** live until fixed | **Accepted while Wave 2 is design-phase** — the defects pre-date the wave and affect the shipped tool surface; they become wave-blocking at exposure (C7). Mitigation in the interim: tool surface requires authentication (SEC-12); exposure of graph nodes is metadata-level for SEC-461-03. **v2.1:** SEC-461-08 is write-capable — its fix is inseparable from C7 (not deferrable), and the `/mcp`-transport variant's real-world exposure additionally depends on `CODE_INTEL_API_KEY` posture (C8 cross-link) |
| Deep-strip depth cap 12 leaves scope keys buried deeper than 12 unstripped (v2.1) | **Accepted — inert.** Every scope consumer reads top-level keys only (`withScopeContext:47`, `withProjectId:63`, `propagateScope:177-179`, `sync-code.ts:54`); a depth-13+ key cannot influence a scope decision. Legitimate nesting is ≤3 levels. Obligation: TS-7 wording corrected to "no scope key at any depth influences a scope decision" + a regression assertion that no handler reads nested scope keys (REVIEW §5.8) |
| kb-api `/api/v1/memory/*` routes do not strip body `__projectId`/`__userId` (v2.1 — latent, not live) | **Accepted today, hardening recommended.** Inert because those routes overwrite `_projectContext` with the trusted context and the mem handlers consume only `scopeCtx`; becomes live if a future `withProjectId`-style handler is wired there. Recommendation: use `stampScope()` consistently (LOW, non-C7; REVIEW §5.8) |
| Production auth posture unverified | **Open** — condition C8; KB family backstopped by `jwtAuthStrict` meanwhile |
| `graph_nodes` 8 rows with NULL project_id | **Accepted** — correctly excluded by a mandatory `project_id = ?` filter (they match no project); Wave 2 must not "helpfully" include them |
| CROSS_TENANT edges (crossSync by design) | **Accepted with obligation** — GraphLeg filters candidates at node level (TDD S-12); the design should state explicitly that edge traversal never admits a foreign-project node |
| Mutable dispatcher scope state (`dispatcher.ts:106,125`) | **Accepted today** (synchronous snapshot ⇒ no inter-request race in single-threaded Node); **Wave 2 obligation**: HybridSearchService must take scope per request, not via mutable instance state |
| Dependency advisories (tar/minimatch/glob — Wave 1 SEC-460-12) | Unchanged since SA4E-467; not re-audited this wave |

### 5.2 Open questions (named owners)

| Q | Question | Owner | Links |
|---|----------|-------|-------|
| Q1 | ~~Will the TDD §5.2/§6.2 amendment be issued before Phase 5 DEV starts AC2.6?~~ **Answered (v2.1): TDD v2.1 `c603aa4d` issued §5.6/§6.1/§6.7/§7.6 — remaining SA action: the `/mcp`-transport edge-strip extension + TS-5b amendment (REVIEW §5.8 point 4) before Lot 1 starts.** | SA + SM | C7 / SEC-461-08 |
| Q2 | What is the production `CODE_INTEL_REQUIRE_AUTH` / `KB_TOKEN_SECRET` / `CODE_INTEL_API_KEY` posture, and where is it authoritatively recorded? **v2.1: also bounds the `/mcp`-transport SEC-461-08 variant (apiKeyAuth no-op when the key is unset).** | DevOps | C8 / SEC-461-07 / SEC-461-08 |
| Q3 | Should `execute_dynamic_tool` remain reachable for scoped tools at all, or be restricted to an allow-list (defense in depth for SEC-461-02)? Still open — FIX-461-02 removes the injection vector but the reachability question stands. | SA + DEV | SEC-461-02 |
| Q4 | ~~Will tools/call enforce MCP_ACCESS RBAC, or is an explicit out-of-scope decision preferred?~~ **Answered (v2.1): the explicit out-of-scope decision WITH compensating controls is preferred for Wave 2 — deferral CONFIRMED by Security; conditions D1 (tracked backlog item) / D2 (revisit on any high-privilege/mutation tool on the call path) / D3 (compensating controls named). Detail: REVIEW §5.4.** | ~~SA + DEV~~ → SM (D1 tracking) | SEC-461-04 |
| Q5 | Does the AC2.11 recall threshold include the degrade/parity assertions, or are they separate gates? | SM + QA | AC2.9/AC2.10/AC2.11 |
| **Q6** *(new — v2.1)* | Should the `/mcp` streamable-HTTP endpoint bind `X-Project-Id` to the authenticated identity (as SEC-03 does on the REST path), or is header-trusted tenant selection on that transport an accepted SA4E-85 design? Today any API-key holder (shared secret, not tenant-bound) can select any tenant via the header; the C7 code fix removes the arg-forgery vector but not the header-trust design. | SA + DevOps | SEC-461-08 / C8 |

---

## 6. Baseline Re-validation at Commit Time

| Check | Result |
|---|---|
| Every finding anchored in `backend/src/**` | ✅ — all 7 findings cite file:line verified by reading the real file this session (REVIEW §3.3 anchor register, 50 entries) |
| Verdict sensitivity to HEAD movement | **None** — HEAD advanced `f3072bbd` → `83bbbe4f` during the review (concurrent SM docs commit); both are docs-only commits (`git log`: "docs(sm): STATUS … Security redo in progress"). No `backend/src` change between them ⇒ all code evidence stands |
| Zero-write attestation | ✅ — only `BEGIN READ ONLY` DB statements; no container/volume operations; no source modification |
| Commit scope | ✅ — only the two SECURITY files are committed (pathspec-limited `git add`/`git commit`); no other session's modified/untracked files touched |
| **v2.1 re-validation (2026-12-19)** | ✅ — SEC-461-08 anchors independently re-verified from the working tree at HEAD `e89e638e` **before** the finding was accepted (full chain: `tools-scope.ts:13` → `tools.ts:117-120` → `ToolRouter.ts:39-58` verbatim pass-through → `MemoryModule.ts:154-167` → `ToolHandlerDecorators.ts:47-49` preferred-read → `search.ts:24` projectId-only gate; secondary paths `mcp-endpoint.ts:20-21` + `mcpServer.ts:79-86`, `sync-code.ts:54`). SCOPE_KEYS↔RESERVED_SCOPE_KEYS diff scan: exactly one missing key. TDD v2.1 `c603aa4d` §5.6/§6.7/§7.6 anchors re-read and matched. Hono `/mcp/*` pattern semantics checked with a standalone local router probe. No DB access, no exploit executed, no source modification in this amendment. |

---

## 7. Appendix

### A. Methodology
Static code review + read-only runtime/DB evidence + design-document cross-verification (BRD v2.0, FSD v2.1, TDD v2.0 → **v2.1 `c603aa4d`** in this amendment, DISCREPANCY v2.0, BACKLOG-MINOR, SA4E-467 C1–C6, SA4E-460 Wave 1 baseline). OWASP Testing Guide v4.2; OWASP Top 10 (2021).

### B. Scope limitations
Design-level (Wave 2 unimplemented); no dynamic pentest/exploit; production auth posture unverifiable from repo; point-in-time DB snapshot; extension manifest / Python MCP tree / container images not audited; dependency advisories not re-audited. Full list: companion REVIEW §9.B.

### C. Severity classification
Critical/BLOCKER 9.0–10.0 · High/MAJOR 7.0–8.9 · Medium/MINOR 4.0–6.9 · Low 0.1–3.9 · Informational 0.0 (CVSS-aligned house bands).

### D. Glossary
C1–C8 (conditions, §2.3) · SEC-461-01…08 (findings, §3 — **08 = v2.1 addition, SA working ID "SEC-W2-NEW-01"**) · AC2.1–AC2.11 (Wave 2 Jira acceptance criteria, BRD v2.0) · C4/B-20 (vector-read predicate condition) · C5/B-21 (enrich exemption carry) · DISC-M2/M4 (no admin role; real JWT claims `sub`/`wid`/`pid`) · 3 legs (BM25/vector/graph) · RRF (Reciprocal Rank Fusion, RRF_K=60) · Zero-write (prod invariant) · `BEGIN READ ONLY` (write-rejecting PG transaction) · TS-1…TS-7 + TS-5b (tool-surface test vectors, TDD v2.1 §7.6 + REVIEW §5.8) · FIX-461-01/02/03 (TDD v2.1 §5.6 fix designs) · D1–D3 (SEC-461-04 deferral conditions, REVIEW §5.4).

---

*End of Security Assessment — SA4E-461 Wave 2 (hybrid scope) v2.1. Gate verdict: **CONDITIONAL PASS (design-level), subject to C1–C8** — C7 scope widened in v2.1 to SEC-461-08 (+ `/mcp` edge-strip extension + TS-5b); C8 unchanged; SEC-461-04 deferral confirmed with conditions D1–D3. Companion: `SECURITY-REVIEW.md` (Phase 3.7) v2.1 — same amendment, same commit.*
