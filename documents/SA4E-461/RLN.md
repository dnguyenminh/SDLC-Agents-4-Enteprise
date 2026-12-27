# Release Notes (RLN)
## SA4E-461 — Wave 2: KB Semantic Search — Hybrid RRF Retrieval (`1.56.0`)

---

## Release Information

| Field | Value |
|-------|-------|
| Release Version | **1.56.0 — unchanged (NO bump)** |
| Release Date | 2026-12-19 (draft — pending DEV implementation + QA execution) |
| Jira Ticket | SA4E-461 |
| Environment | DEV → SIT → UAT → PROD (prod ZERO-WRITE until User approval; migration 020 UAT-only in this wave) |
| Author | DevOps Agent |
| Status | **Draft — PLANNING** (Wave 2 DEV code not yet implemented at writing time; verified absent: `engine/hybrid/`, migration 020 files) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-19 | DevOps Agent | Initiate release notes from TDD v2.1 (`c603aa4d`), BRD v2.0 (`d37a791b`), FSD v2.1 (`f3072bbd`), STP (`bad83c10`), SECURITY-ASSESSMENT v2.0. Wave 1 RLN (SA4E-460) used as format reference; scope re-derived from SA4E-461 sources only. |
| 1.2 | 2026-12-25 | DevOps Agent | Addendum 2026-12-25: `kbRag.hybridSearchEnabled` ships default ON (`dab57327`); legacy-DB lexical degrade with explicit warning; rollout note (prerequisite migration 010+020, operator OFF via admin screen or env, env lock 409, verification, rollback). Supersedes the draft status above for this change |

---

## 1. What's New — Wave 2 Scope (11 Acceptance Criteria, summary)

Wave 2 makes `mem_search` a **real semantic search**: hybrid retrieval over BM25 + vector + graph legs fused by RRF, with context packaging and tenant isolation on every leg. Package version stays **1.56.0**.

| AC | Summary |
|----|---------|
| **AC2.1** | **Paraphrase semantic search** — `mem_search` returns relevant results for questions with NO keyword overlap with the document (vector leg over Wave 1 chunk vectors); before/after automated evidence vs FTS-only baseline |
| **AC2.2** | **Model/dimension contract** — query embedding must use the same model as index time; mismatch or hash-fallback query embedding ⇒ fail-closed with `QUERY_EMBED_GUARD_REJECT` log; no wrong score returned |
| **AC2.3** | **Hybrid RRF ranking** — 3 legs fused via Reciprocal Rank Fusion (RRF_K=60); existing composite score preserved (`finalScore = fused × composite`); all filters fail-closed across the 3 legs |
| **AC2.4** | **No result-page starvation** — filters apply BEFORE paging (anti-starvation pattern); pages stay adequately filled even when filters remove most candidates |
| **AC2.5** | **Context packaging with source labels** — every packaged segment carries a source label (file + page/heading + chunk id) inside the token budget; progressive disclosure; exclusions listed in manifest |
| **AC2.6** | **Tenant isolation on all 3 legs** — entries of other projects never appear through BM25/vector/graph, tested two-project × both engines × tool-surface vectors. **Closes C4/B-20. Closure REQUIRES C7** (security-fix lot — §2 below); "entry to implementation is not evidence of closure" |
| **AC2.7** | **Tool description ↔ code sync** — `mem_search` description matches actual behaviour (diff = 0); `kb_graph_query` gets real ranking (replaces LIKE-based ordering); `find_tools` actually applies its threshold |
| **AC2.8** | **Explicit zero-result** — zero-result due to missing project context returns a clear error (`PROJECT_CONTEXT_REQUIRED`), not a silent empty/"No knowledge found" response |
| **AC2.9** | **Dual-engine parity** — same semantic assertions for BM25 + vector legs on SQLite AND PostgreSQL; engine-specific errors surfaced, never swallowed |
| **AC2.10** | **Degrade with log** — vector-leg failure degrades to lexical-only WITH `degraded: true` in the response AND a structured `HYBRID_SEARCH_VECTOR_DEGRADE` log entry. Silent degrade = FAIL |
| **AC2.11** | **Test coverage + recall** — unit + integration tests per AC; recall@k measured on a Vietnamese paraphrase question set (22 questions; STP threshold: recall@10 ≥ 0.80 primary — SM/QA confirmed per A16) |

---

## 2. Security Fixes (C7 lot — Direction A; deploys BEFORE hybrid exposure)

Wave 2 absorbs three tool-surface security fixes (SM Direction A; TDD §5.6). These ship in **Lot 1**, verified (test vectors TS-1…TS-7 + regression suite + Security re-verify + SM sign-off) **before** Lot 2 hybrid search is exposed:

| Fix | Finding | Change |
|-----|---------|--------|
| **FIX-461-01** | SEC-461-01 (MAJOR, live): `kb_graph_query` trusted a caller-supplied `project_id` argument; omitted ⇒ no filter ⇒ cross-tenant graph read over 135,125 nodes / 7 projects | Project scope comes ONLY from the authenticated trusted stamp; `project_id` removed from the tool input schema; mismatch ⇒ reject `ISOLATION_VIOLATION` + audit; missing context ⇒ `PROJECT_CONTEXT_REQUIRED`; `searchNodes` projectId becomes compile-time REQUIRED; edges filtered post-fetch so cross-project edge metadata cannot leak |
| **FIX-461-02** | SEC-461-02 (MAJOR, live): nested `execute_dynamic_tool` argument chain let callers override trusted tenant scope (`propagateScope` inner-wins + top-level-only strip; `_projectContext` not reserved) | Reserved scope keys (including `_projectContext`) stripped recursively at every nesting level (depth cap + cycle guard); `propagateScope` outer-trusted-wins; strip events logged as `SCOPE_INJECTION_STRIPPED` (value never logged) |
| **FIX-461-03** | SEC-461-03 (MINOR, conditional): graph fallback queried nodes without project filter + global neighbour scan (also a correctness bug on the 135k-node corpus) | Fallback threads the authenticated `projectId` (required param); neighbour expansion replaced with id-batched, project-scoped query (fail-closed); also fixes neighbour-correctness |

---
## 3. Breaking Changes (communicate to callers BEFORE exposure)

> Source: TDD v2.1 §5.6.1 (FIX-461-01 design) + AC2.8/IC-52. These are INTENTIONAL fail-closed behaviour changes; callers must adapt by sending proper authenticated project context.

| # | Surface | Old behaviour | New behaviour | Migration for callers |
|---|---------|---------------|---------------|----------------------|
| 1 | `kb_graph_query` | Missing `X-Project-Id` / authenticated context ⇒ returned nodes from **ALL projects** (no filter) — SEC-461-01 | **Error `PROJECT_CONTEXT_REQUIRED`** (refuse; 0 nodes). Caller-supplied `project_id` argument is ignored; if it conflicts with the authenticated context ⇒ error `ISOLATION_VIOLATION` | Send a valid `X-Project-Id` header (REST path) or use the MCP trusted context. Remove any `project_id` tool argument |
| 2 | `mem_search` (and mem tools) | Missing project context ⇒ silent "No knowledge found" / empty results | **Error `PROJECT_CONTEXT_REQUIRED`** (explicit zero-result, AC2.8) — distinguishes "no context" from "genuinely no matches" | Send authenticated project context; treat the error as a caller-side configuration issue, not an empty KB |
| 3 | `execute_dynamic_tool` nested args | Nested/inner scope keys could override trusted outer scope (inner-wins) | Reserved scope keys (incl. `_projectContext`) stripped at every level; outer trusted scope always wins; injection attempts logged (`SCOPE_INJECTION_STRIPPED`) | No caller action needed for legitimate flows — legitimate internal setters are unaffected; forged nested scope keys are simply ignored+logged |
| 4 | `find_tools` | `threshold` parameter accepted but ignored | Threshold applied — tools below threshold are not returned | Review integrations that relied on seeing all tools regardless of threshold |

**Non-breaking:** schema migration 020 is purely additive (new nullable→NOT NULL column + index on `knowledge_chunk_vector`); code that does not read `project_id` is unaffected. No route added/removed; no auth exemption changed.

---

## 4. Migration & Data Impact

- **Migration 020 (UAT-only in this wave):** adds `knowledge_chunk_vector.project_id` (backfilled from `knowledge_chunk.project_id`, total by design) + index `idx_kcv_project_id` + `kb_schema_ledger` row `version=20, name='add_knowledge_chunk_project_id'`. Forward-only; idempotent; single transaction (statements + ledger row).
- **`knowledge_entries`: NO schema change** — `project_id` already exists (DISC-H1: FSD's "add `project` column" was a description error; scope predicates use the existing column).
- **No new tables, no new routes, no `CREATE EXTENSION`.**
- **Prod `sa4e_db`: ZERO-WRITE** in this wave — migration 020 is NOT applied to prod (GOV-1/GOV-2); prod apply, if ever, requires explicit User approval + dedicated DPG/RLN.
- **Backfill discipline (F-7 pattern):** backfill runs inside the apply transaction; any un-backfillable row fails LOUD (`SET NOT NULL`); post-apply check `COUNT(*) WHERE project_id IS NULL` must be 0.

---

## 5. Known Issues & Limitations

| Issue | Impact | Disposition | Reference |
|-------|--------|-------------|-----------|
| **B-28 residual** — version 9 (009) schema exists on prod + UAT but has NO `kb_schema_ledger` row | Ledger incomplete for the pre-governance version; reconciler must treat it as a known exemption | **OPEN — closure decision pending User** (Option A: approved prod-write inserts ledger row 9; Option B: grandfathered-legacy annotation — §6 placeholder). Do NOT write ledger row 9 before the decision | TDD §4.4 (DPG); Wave 1 RLN §1.5/§1.7; STATUS.json C2 |
| **B-12 indexer stall** — pre-existing indexer stall issue (fallback index files, e.g. Wave 1 F-13/B-33) | KB indexing may use fallback index paths; unrelated to hybrid retrieval correctness | **Pre-existing, OUT OF Wave 2 scope** — tracked in backlog (B-33 fallback index); no Wave 2 regression introduced | Wave 1 RLN §1.7 (F-13, B-33); BACKLOG-MINOR B-12/B-33 |
| **SEC-461-04** — `POST /mcp/tools/call` enforces authentication but NOT MCP_ACCESS RBAC (listing is role-filtered; invocation is not) | Authenticated caller can invoke a tool outside their role grant (listing hides it, invocation doesn't check) | **Decision point (not fixed in C7 lot):** enforce RBAC on tools/call OR explicit out-of-scope decision with compensating controls. SA + DEV to decide (SECURITY-ASSESSMENT Q4) | SECURITY-ASSESSMENT v2.0 §3.3, §5.2 Q4; TDD SA log (decision point recorded) |
| **SEC-461-05** — FTS errors swallowed on both engines (`core.ts` pattern; IC-53 covered `curated-helpers.ts` only) | Would violate AC2.9 "không nuốt lỗi" if copied into the new BM25 leg | Wave 2 DEV obligation: extend IC-53 to the `core.ts` pattern; AC2.9 tests assert errors surfaced | SECURITY-ASSESSMENT v2.0 §3.3 |
| **SEC-460-09 legacy** — raw `err.message` in 500 handlers (`kb-vector-routes.ts:45,62`) | Authenticated-only, LOW | Unchanged; Wave 2 hybrid routes must NOT copy the pattern (stable messages; detail server-side) | SECURITY-ASSESSMENT v2.0 §2.4 carry register |
| **C5 / B-21 carry** — `/api/v1/enrich` auth exemption | Unchanged; Wave 2 adds no new route and no new exemption | Carry to the enrich backlog ticket (owner DEV + SA); narrow to per-route allow-list when AC-B.12 is implemented | SECURITY-ASSESSMENT v2.0 §2.3 C5, §2.4 |
| **ANN out of scope (O1)** — brute-force vector scan MVP on the 020 predicate path | O(n) exact scan accepted for Wave 2; HNSW index exists from Wave 1 but is not the query path yet | Recorded limitation; ANN optimisation is a later wave (B-1 future `idx_ke_source_prefix` = 011, DISC-L1 numbering note) | TDD §1.2/O1; BRD O1 |
| **Wave 2 planning stage at writing** — DEV Phase 5 not yet complete | This RLN is a draft describing the intended release; behavioural evidence lands with Phase 6 execution | Re-issue/finalise after QA TEST-REPORT; C7/C8 gates enforced by SM at Phase 5/7 | TDD v2.1 status; SECURITY-ASSESSMENT v2.0 verdict (CONDITIONAL PASS, design-level) |

---
## 6. Grandfathered Legacy — B-28 Placeholder (PENDING User decision)

> **Status: PLACEHOLDER — awaiting User decision (Go-Live blocker 2).** Both options are presented in DPG §4.4; nothing is written to any database until the User chooses.

- [ ] **Option A — Approved prod-write:** User approves a controlled, backup-verified prod-write command that inserts `kb_schema_ledger` row `version=9` (name/checksum per 009 statements). Result: ledger complete; no annotation needed.
- [ ] **Option B — Grandfathered legacy:** No DB write. Final RLN will state: *"Migration version 9 (009) predates `kb_schema_ledger` governance; its schema exists on prod and UAT without a ledger row and is formally grandfathered as legacy. The controlled-migration reconciler treats version 9 as an exempted known schema. All future controlled versions (10, 20, …) carry full ledger attribution."*

Whichever option is chosen, the decision + date + actor are recorded in RUN-LOG and STATUS.json by SM.

---

## 7. Dependencies

| Dependency | Status | Notes |
|------------|--------|-------|
| **Wave 1 (SA4E-460 + SA4E-463) deployed** | Required baseline | Chunk vectors (`knowledge_chunk_vector`), `knowledge_chunk`, `kb_schema_ledger` (version 10), controlled-migration CLI + guards, B-19 masking, B-22 actor attribution — the vector leg reads Wave 1 tables |
| PostgreSQL 16.13 + pgvector 0.8.2 (UAT) | Ready | `sa4e_db_uat`, migration 010 applied |
| ONNX 384-dim embedding model | Ready | Same model at index and query time (AC2.2 guard) |
| **C7 gate evidence** | OPEN — blocks hybrid exposure | Lot 1 tests TS-1…TS-7 + regression suite + Security re-verify + SM sign-off |
| **C8 posture verification** | OPEN — blocks hybrid exposure | DevOps procedure defined in DPG §3.1; evidence pending |
| **User prod-write approval** | OPEN — blocks prod | Go-Live blocker 1; Wave 2 is UAT-only until granted |
| **B-28 closure decision** | OPEN | Go-Live blocker 2; §6 above |

---

## 8. Upgrade Steps (summary — full runbook in `documents/SA4E-461/DPG.md`)

1. **Backup:** `npm run db:uat:backup` (UAT) + `npm run db:backup` (prod, mandatory pre-activity) → record filenames → `KB_CHUNK_BACKUP_REF` + `KB_CHUNK_BACKUP_VERIFIED=1`
2. **Plan:** `npm run kb:chunk:migrate:plan` → exit 0, version 20 ABSENT
3. **Apply (UAT only):** `npm run kb:chunk:migrate:apply` with `KB_CHUNK_ALLOW_WRITE=1` + `KB_CHUNK_TARGET_DB=sa4e_db_uat` → exit 0 (single transaction: statements + ledger row 20)
4. **Verify:** `npm run kb:chunk:migrate:verify` → exit 0, reconciled=true
5. **Ledger check:** `SELECT version, name, applied_by, backup_ref, checksum FROM kb_schema_ledger WHERE version = 20;`
6. **Backfill check:** `SELECT COUNT(*) FROM knowledge_chunk_vector WHERE project_id IS NULL;` → 0
7. **Deploy order:** Lot 1 (security fixes) → C7 gate PASS → Lot 2 (hybrid pipeline) → smoke tests (DPG §7.2) → UAT sign-off → prod only with User approval

---

## 9. Rollback Notes

- **Migration 020: forward-only** (`KB_CHUNK_ROLLBACK_NOT_SUPPORTED`) — no down migration; no DB rollback script exists (verified: no `db:rollback` in `backend/package.json`). Recovery = corrective migration with a new ledger version. The 020 column is additive — old code is unaffected, so schema rollback is normally unnecessary.
- **Code rollback:** pathspec-scoped revert of the hybrid path (old FTS + composite behaviour is a valid superset). **Lot 1 security fixes are NOT rolled back** (standalone security value).
- **B-29 recovery** (boot mismatch ⇒ whole-backend `/health` 503): stop traffic → read-only ledger-vs-schema check → guarded `verify`/`apply` after backup → restart correct instance → verify 200 (DPG §4.5).
- **Never** destroy data: no `docker compose down -v` / `volume rm` / `prune` on the prod stack (guardrail SA4E-335).

---

## 10. Approval Gates

| Gate | Who Signs | When | Evidence Stored |
|------|-----------|------|-----------------|
| C7 security-fix gate (Lot 1 tests + Security re-verify) | Security Lead + SM (reviewer) | Before Lot 2 deploy / hybrid exposure | Lot 1 test transcripts + re-verify record (TDD §6.7.1) |
| C8 production auth posture | DevOps + Security | Before hybrid exposure | Posture record DPG §9.4 (answers SECURITY-ASSESSMENT Q2) |
| AC2.6 / C4 closure (3 legs × 2 engines × tool-surface vectors) | QA + Security + SM | Phase 6 | `ac2.6-tenant-isolation-3legs` evidence (TDD §7.2) |
| B-28 closure decision | **User** | Before prod ledger write or legacy annotation | Decision + date in RUN-LOG/STATUS.json; RLN §6 finalised |
| Final approval for prod writes | **User** (+ PM/Business) | Go-Live | Signed approval + dedicated prod DPG/RLN |
| UAT promotion | QA Lead | After Lot 1+2 evidence | TEST-REPORT + ledger readouts |

---

## 11. Artifacts & Traceability

**Linked documents:** BRD v2.0 (`documents/SA4E-461/BRD.md`, `d37a791b`), FSD v2.1 (`documents/SA4E-461/FSD.md`, `f3072bbd`), TDD v2.1 (`documents/SA4E-461/TDD.md`, `c603aa4d`), STP (`documents/SA4E-461/STP.md`, `bad83c10`), STC (`documents/SA4E-461/STC.md`), RTM (`documents/SA4E-461/RTM.md`), SECURITY-REVIEW v2.0 (`b31406f6`), SECURITY-ASSESSMENT v2.0 (`documents/SA4E-461/SECURITY-ASSESSMENT.md`), DISCREPANCY v2.0, DPG v1.0 + this RLN v1.0 (`documents/SA4E-461/`), STATUS.json + RUN-LOG.md.

**AC → evidence map (reserved paths — TDD §7.2):** AC2.1…AC2.11 evidence files under `documents/SA4E-461/evidence/` (`ac2.1-paraphrase-before-after...` … `ac2.11-recall-paraphrase-vi.metrics.txt`); tool-surface vectors TS-1…TS-7 folded into the AC2.6 evidence (QA decides single vs split report).

**Security conditions status (SECURITY-ASSESSMENT v2.0 — CONDITIONAL PASS, design-level):** C1 respected by design (UAT-only apply) · C2 pattern followed (020 controlled-only) · C3 unchanged (not wave scope) · **C4 OPEN — closure plan approved WITH AMENDMENT (AC2.6 + C7)** · C5 carry (no new exempt route) · C6 discipline preserved · **C7 OPEN — blocks exposure** · **C8 OPEN — blocks exposure**.

---

**End of Release Notes — SA4E-461 Wave 2 (`1.56.0`, draft).**

---

## Addendum 2026-12-25 — Hybrid search ON by default (RLN v1.2)

Version **1.56.0** (no bump). Branch `SA4E-445`, commits `dab57327` (code), `63b4a3d0` (tests), `61e618ab`, `da6dda53`, `100f4972` (documents). Not merged, not deployed, not pushed. Deployment steps: DPG Addendum 2026-12-25 (R1–R6).

### What's new

- `mem_search` now uses hybrid retrieval (BM25 + vector + graph, RRF) by default. Setting: `kbRag.hybridSearchEnabled`, default **ON**.
- On a database without the chunk store (migrations 010/020 not applied), `mem_search` no longer fails with `HYBRID_CHUNK_SCHEMA_MISSING`. It returns lexical-only results whose first line is:
  `WARNING [HYBRID_CHUNK_SCHEMA_MISSING]: hybrid search is enabled but the chunk store (migrations 010/020) is not installed; results below are lexical-only (BM25/FTS). Apply it with npm run kb:chunk:migrate:apply, or turn kbRag.hybridSearchEnabled off.`
  Each occurrence is also logged at warn as `HYBRID_SEARCH_CHUNK_SCHEMA_DEGRADE` with the project id.
- The `mem_search` tool description now states that hybrid is the default and describes the degrade (kept in sync by `ToolDescriptionSync.test.ts`).

### Behaviour changes for callers and operators

| Change | Who is affected | What to do |
|---|---|---|
| Default output of `mem_search` is the hybrid JSON envelope (results with source labels, `degraded` flag) instead of lexical text | Callers that parse the text output | Accept both forms: envelope (hybrid) and text (flag OFF or legacy DB) |
| `include_pending` is ignored on hybrid-ready DBs (by design); it still works on the legacy/degraded path | Callers relying on pending entries | Pin the flag OFF if you need that behaviour |
| `POST /api/admin/config/kbRag/reset` now returns the flag to ON | Operators | Use the toggle or env `KB_HYBRID_SEARCH_ENABLED=0` to turn it off |
| First search after a backend restart takes ~1 s longer (ONNX model load); warm query embedding adds p95 5–12 ms | All | None; a stored admin value is never changed by this release |
| Installs with an admin-stored value keep that value | Operators who already set it | None |

### Rollout note

1. **Prerequisite:** backup `sa4e_db` (`npm run db:backup`) and install the chunk store, migrations **010 + 020**, in a maintenance window: `npm run kb:chunk:migrate:plan` → `:apply` → `:verify`. Without it, search still works but stays lexical-only with the warning above.
2. **Turn hybrid off (operator):**
   - Backend admin screen: `/admin` → Configuration → kbRag → untick `hybridSearchEnabled`. Applies immediately, no restart. API equivalent: `PATCH /api/admin/config/kbRag/hybridSearchEnabled` `{"value": false}`.
   - Or env `KB_HYBRID_SEARCH_ENABLED=0` (or `false`), then restart. The env value wins and locks the row (`source: env`); any change from the screen or PATCH returns **409 `LOCKED_BY_ENV`** ("Unset KB_HYBRID_SEARCH_ENABLED to edit it here"). Invalid env values are ignored with a warning.
3. **Verify:** `GET /api/admin/config` shows `kbRag.hybridSearchEnabled` and its `source`; `npm run kb:chunk:migrate:verify` = PASS; `GET /api/v1/kb/chunk/health` = 200; a `mem_search` returns the envelope with no `WARNING [HYBRID_CHUNK_SCHEMA_MISSING]` line; logs show no `HYBRID_SEARCH_CHUNK_SCHEMA_DEGRADE`.
4. **Rollback:** turn the flag off (step 2), no data change. Code rollback: set `HYBRID_SEARCH_DEFAULT` back to `false` (or revert `dab57327`) and redeploy. Migrations 010/020 are forward-only and are not reverted.

### Test evidence

| Item | Result | Source |
|---|---|---|
| Type check | `tsc --noEmit` exit 0 | TEST-REPORT addendum |
| Focused suites (SQLite + PG on isolated `sa4e_db_uat` schemas) | 23 suites / 172 tests, two consecutive green runs | `testdata/vitest-run1.log`, `testdata/vitest-run2.log` |
| Wider regression (config/kb-rag, modules/memory, modules/admin, ToolDescriptionSync) | 228 files, 1671 passed, 2 skipped, 0 failed | `OPEN-DECISION-HYBRID-FLAG.md` |
| Gates: two-project isolation, held-entry exclusion, PG parity, embed-failure degrade, wrong-model skip, legacy DB | PASS (legacy DB fixed from FAIL) | `.agents/tasks/sa4e-461/gates.json`, TDD Addendum 2026-12-25 |
| Query-embed performance | warm p50 4.1–4.8 ms, p95 5.1–11.5 ms; cold load 1.02–1.12 s | `testdata/perf-embed.log` |

Six legacy-contract suites now pin the flag OFF explicitly and each gained a default-ON case; no test was skipped or weakened (TDD Addendum A4).

### Known issues and open items

- UG v3.0 still lacks a screenshot of Configuration → kbRag with the new default (admin login needed).
- Production steps P-1/P-2 (backup, migrations 010/020) are for the operator; the agent did not touch production `sa4e_db`.
- UAT of this change has not run.
- Reranker and CRAG stay default OFF; turning them on is a separate decision (user-actions §2).