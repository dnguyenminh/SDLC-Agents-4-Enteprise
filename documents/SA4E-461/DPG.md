# Deployment Guide (DPG)
## SA4E-461 Wave 2 — KB Semantic Search: Hybrid RRF Retrieval (BM25 + Vector + Graph) + Context Packaging + Tenant Isolation 3 Legs

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-461 |
| Title | KB Semantic Search Wave 2 — Hybrid Retrieval (BM25 + Vector + Graph qua RRF) + Context Packaging + Tenant Isolation 3 Legs |
| Author | DevOps Agent |
| Version | 1.0 |
| Date | 2026-12-19 |
| Status | **Draft — PLANNING** (deployment pending DEV implementation; prod deploy pending User approval) |
| Related TDD | `documents/SA4E-461/TDD.md` v2.1 (commit `c603aa4d`) |
| Package version | **1.56.0 — unchanged (NO bump)** |

> **⚠️ PLANNING ARTEFACT.** This DPG is written BEFORE Wave 2 DEV implementation lands. Verified absent at writing time (2026-12-19): migration files `020-*` (migrations dir contains 001–010 only) and `engine/hybrid/` pipeline. Actual deployment waits for DEV Phase 5 (Lot 1 security fixes → Lot 2 hybrid), C7 gate evidence, and User approval. Every command in this runbook was verified against the repository on 2026-12-19; items that could NOT be verified are explicitly marked `[UNVERIFIED]`.
>
> **⚠️ PROD ZERO-WRITE.** Prod `sa4e_db` is ZERO-WRITE until User approves deployment (GOV-1/GOV-2; TDD §4.5 step 6, §10.1). Migration 020 applies to **UAT only** in this wave.

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-19 | DevOps Agent | Initiate from TDD v2.1 (`c603aa4d`), BRD v2.0 (`d37a791b`), FSD v2.1 (`f3072bbd`), STP (`bad83c10`), SECURITY-ASSESSMENT v2.0 (C4–C8). Wave 1 DPG (SA4E-460) used as format reference; scope re-derived from SA4E-461 sources only. |
| 1.1 | 2026-12-24 | DevOps Agent | SA4E-459 Wave A/D addenda: hybrid setting operated from Configuration → kbRag (default off at that time) |
| 1.2 | 2026-12-25 | DevOps Agent | Addendum 2026-12-25: shipped default of `kbRag.hybridSearchEnabled` = ON (`dab57327`); legacy-DB lexical degrade; rollout note (migration 010+020 prerequisite, operator OFF, env lock 409, verification, rollback); new diagrams deployment-flow-hybrid-default + rollback-flow-hybrid-default |

---

## Sign-Off

| Name | Role | Signature and date |
|------|------|--------------------|
| Dev Lead | ☐ Approved for deployment | |
| QA Lead | ☐ Testing completed (Lot 1 + Lot 2) | |
| Security Lead | ☐ C7 gate PASS + C8 posture verified | |
| Ops Lead | ☐ Infrastructure ready | |
| User | ☐ Prod-write approval (Go-Live blocker 1) | |

---

## 1. Overview

### 1.1 Feature Summary

Wave 2 (`SA4E-461`) delivers **KB semantic search thật**: `mem_search` moves from FTS/composite retrieval to a **hybrid RRF pipeline** — BM25 leg + vector leg (chunk vectors from Wave 1 `knowledge_chunk_vector`) + graph leg, fused with Reciprocal Rank Fusion (RRF_K=60) while preserving the existing composite score — plus **context packaging** with per-segment source labels (file + page/heading + chunk id) inside token budget, and **tenant isolation on all 3 legs** (closes C4/B-20 via AC2.6).

Because hybrid search rides on the shipped tool surface (`mem_search`, `kb_graph_query`, `find_tools`, nested `execute_dynamic_tool`), the wave ABSORBS a **security-fix lot (Direction A / C7)**: FIX-461-01 (`kb_graph_query` scope bound to authenticated context), FIX-461-02 (nested scope-injection: deep strip + `_projectContext` reserved + outer-wins), FIX-461-03 (graph fallback project filter + id-batched neighbour). **Lot 1 (security fixes) deploys and verifies BEFORE Lot 2 (hybrid search); the hybrid surface is NOT exposed before the C7 gate PASSes** (§5, §6.7.1 TDD).

One schema change enables the vector leg predicate: **migration 020** adds `knowledge_chunk_vector.project_id` (+ index `idx_kcv_project_id`), forward-only, ledger-governed (`kb_schema_ledger` version 20), UAT-only in this wave.

### 1.2 Deployment Scope

| Item | Type | Description |
|------|------|-------------|
| `knowledge_chunk_vector.project_id` | New column (migration 020) | TEXT, backfilled from `knowledge_chunk.project_id` (NOT NULL there), `SET NOT NULL` on PG; SQLite enforced via write-path stamp + reconciler |
| `idx_kcv_project_id` | New index | `knowledge_chunk_vector(project_id)` — predicate pushdown before exact scan (IX-6/IX-7) |
| `kb_schema_ledger` row | New row | `version=20`, `name='add_knowledge_chunk_project_id'`, `applied_by` + `backup_ref` NOT NULL, checksum |
| `020-add-knowledge-chunk-project-id.ts` + `-ddl.ts` | New files | DEV Phase 5 deliverable — **absent at DPG writing time (verified)** |
| `engine/hybrid/` pipeline | New | `HybridSearchService`, `QueryEmbedGuard`, `VectorLeg`, `Bm25Leg`, `GraphLeg`, `ContextPackager`, `DegradeHandler`, RRF fusion (K11–K19) |
| `kb_graph_query` surface | Modified | `project_id` REMOVED from inputSchema; scope from trusted stamp only (FIX-461-01); mismatch → `ISOLATION_VIOLATION`; missing context → `PROJECT_CONTEXT_REQUIRED` |
| `graph-queries.ts` | Modified | `searchNodes(..., projectId: string)` REQUIRED; new helper `getNodesByEntryIds` (project-scoped, fail-closed) |
| `tools-scope.ts` / `OrchestrationModule.ts` | Modified | `RESERVED_SCOPE_KEYS += '_projectContext'`; recursive deep strip (depth cap + cycle guard); `propagateScope` outer-wins (FIX-461-02) |
| `graph-fallback.ts` / `search.ts` | Modified | Thread `scopeCtx.projectId` (required param); id-batched project-scoped neighbour query (FIX-461-03) |
| `jwt-auth.ts` anonymous branch | Modified (C8/SEC-461-07 hardening) | `NODE_ENV=production` guard / startup assertion for the anonymous branch, mirroring SEC-12 (`tools-scope.ts:25-28`) |
| New routes | **NONE** | Wave 2 adds no new route and no new auth exemption (SECURITY-ASSESSMENT C5) |
| New tables | **NONE** | Only the additive column + index above |
| Feature flags | Not required | Hybrid replaces the `mem_search` path once UAT-verified (TDD §10.6); canary gating via env config is a DEV proposal, not mandatory |

### 1.3 Target Environments

| Environment | Runtime | DB | Deploy Order | Approval Required |
|-------------|---------|-----|--------------|-------------------|
| DEV | `npm run dev` (backend) / `npx tsx backend/src/index.ts` | SQLite (parity) + test stack | 1st | No |
| SIT | UAT-like host | `sa4e_db_uat` (test scope) | 2nd | No |
| UAT | Hono backend, port 48721 | `sa4e_db_uat` — PostgreSQL 16.13 + pgvector 0.8.2, migration 010 applied — **duy nhất writable** | 3rd | QA Sign-off |
| PROD | compose service `sdlc-agent-4-enterprise`, port 48721 | `sa4e_db` — **ZERO-WRITE** | 4th | **User approval (Go-Live blocker 1)** |

---

## 2. Prerequisites

### 2.1 Infrastructure

| Requirement | Status | Notes |
|-------------|--------|-------|
| Backend Hono container (compose service `sdlc-agent-4-enterprise`, port 48721) | Ready | `backend/docker-compose.yml` (verified). ⚠️ Wave 1 DPG referenced container name `sa4e-backend` — **not found in repo**; use the real compose name `[UNVERIFIED: Wave 1 name]` |
| PostgreSQL 16.13 + pgvector 0.8.2 | Ready (UAT) | `sa4e_db_uat`; migration 010 applied; prod `sa4e_db` read-only/zero-write |
| SQLite parity stack | Ready | No vector storage (BLOB mode); dual-engine parity per AC2.9 |
| Test stack | Ready | `backend/docker-compose.test.yml` via `npm run db:test:up` / `db:test:down` (project `sa4e-test`, volumes `*_test_data`) — guardrail SA4E-335: test stack is SEPARATE from prod stack |
| ONNX embedding model (384 dims) | Ready | Same model as Wave 1 index time; QueryEmbedGuard enforces model/dimension match at query time |
| HNSW index | Present from Wave 1 | `idx_kcv_embedding_hnsw` (m=16, ef_construction=64); ANN out of scope (O1) — brute-force MVP |

### 2.2 Software Dependencies

Unchanged from Wave 1 (verified `backend/package.json`): Node.js 22, TypeScript, Hono 4.x, pgvector 0.8.2, ONNX Transformers, Vitest 4.x, pino. No new runtime dependency introduced by Wave 2 design.

### 2.3 Access Requirements

| Access | Type | Who Needs It |
|--------|------|--------------|
| Container/host access to backend (prod posture verification, C8) | Ops credentials | DevOps |
| UAT database admin (`sa4e_db_uat`) | Credentials | DBA + DevOps |
| CLI migration env vars (`KB_CHUNK_*`) | Environment | Local operator / CI |
| MCP session (for UAT smoke tests via `POST /mcp/tools/call`) | JWT + `X-Project-Id` | QA + DevOps |

### 2.4 Backup Requirements (MANDATORY before any migration activity)

- [ ] **PROD backup:** `npm run db:backup` (`backend/scripts/db/backup-postgres.mjs --target prod`) — verified script. Required even though prod is zero-write: mandatory before ANY prod-affecting activity and before any future approved prod-write window.
- [ ] **UAT backup:** `npm run db:uat:backup` — verified script. Record filename + size → `KB_CHUNK_BACKUP_REF`; set `KB_CHUNK_BACKUP_VERIFIED=1`.
- [ ] Retention: 7 copies in `backend/backups/`; scheduled task `SA4E-PG-Backup` runs daily 02:00 (project guardrail SA4E-335).
- [ ] Application artifact of the CURRENT version retained (previous build) before deploying the Wave 2 build.
- [ ] Ledger `backup_ref` column records the actual backup filename for the version-20 row.
---

## 3. Pre-Deployment Checklist

| # | Item | Responsible | Status |
|---|------|-------------|--------|
| 1 | DEV Phase 5 complete: **Lot 1** (FIX-461-01/02/03 + TS-1…TS-7) merged, then **Lot 2** (hybrid K11–K19 + migration 020) merged | Developer | ☐ |
| 2 | Lot 1 regression suite GREEN: kb-graph tests, `graph-fallback.test.ts`, `Orchestration.dynamic.it.test.ts`, `tools-execute-scope.test.ts`, `mcpServer.calltool.it.test.ts`, `ToolHandlerDecorators.test.ts` (TDD §5.6.4) | Developer | ☐ |
| 3 | **C7 gate evidence:** Lot 1 tests green (TS-1…TS-7) + Security re-verify of fixed anchors + SM reviewer sign-off (TDD §6.7.1) | Security + SM | ☐ |
| 4 | Lot 2 tests green: AC2.1–AC2.11 matrix (TDD §7.2); recall@10 ≥ threshold per STP (**≥ 0.80 primary, ≥ 18/22 queries**, 22-question paraphrase set — SM/QA confirm per A16) | QA | ☐ |
| 5 | **PROD backup completed + verified** — `npm run db:backup` (mandatory before any prod-affecting activity) | DBA / DevOps | ☐ |
| 6 | **UAT backup completed + verified** — `npm run db:uat:backup`; filename recorded; `KB_CHUNK_BACKUP_VERIFIED=1` | DBA / DevOps | ☐ |
| 7 | **Ledger verify (read-only, pre-apply):** `SELECT version, name, applied_at FROM kb_schema_ledger ORDER BY version;` — expect version 10 present, **version 20 ABSENT** before apply; version 20 PRESENT after apply (§4.3) | DevOps | ☐ |
| 8 | B-27 pre-flight: 009 columns present in target DB — else apply refuses `KB_CHUNK_PREREQUISITE_MISSING` (zero writes) | DevOps | ☐ |
| 9 | **DISC-L1:** DEV confirms migration numbers 011–019 unreserved before ledger row version 20 is written (TDD §4.1) | Developer | ☐ |
| 10 | **C8 production auth posture verified + recorded** — procedure §3.1 | DevOps | ☐ |
| 11 | **Prod zero-write window confirmed** — `KB_CHUNK_ALLOW_PROD` UNSET; `KB_CHUNK_TARGET_DB` never `sa4e_db` on prod host; no migration 020 apply on prod (§3.2) | DevOps | ☐ |
| 12 | Rollback plan reviewed — **forward-fix only**, no down migration (§8) | Team | ☐ |
| 13 | **Go-Live blockers §3.3 resolved or explicitly deferred by User/SM** | User / SM | ☐ |
| 14 | Monitoring/alerting configured for Wave 2 log events: `HYBRID_SEARCH_VECTOR_DEGRADE`, `HYBRID_LEG_ERROR`, `QUERY_EMBED_GUARD_REJECT`, `GRAPH_SCOPE_MISMATCH`, `SCOPE_INJECTION_STRIPPED` (TDD §10.5) | DevOps | ☐ |
| 15 | Deployment window confirmed; UAT approval gate schedule agreed | PM | ☐ |

### 3.1 C8 — Production Auth Posture Verification Procedure (DevOps owner, BLOCKS hybrid exposure)

> Source: SECURITY-ASSESSMENT v2.0 condition C8 (§2.3) + TDD §6.7.2 + SEC-461-07. Posture is **not verifiable from the repository** (no `.env`, no compose env entries — SECURITY-REVIEW §5.7); it must be verified on the live prod host and recorded authoritatively (this DPG §9.4 + STATUS.json). This answers SECURITY-ASSESSMENT open question Q2.

| Step | Action | Expected evidence |
|------|--------|-------------------|
| 1 | On the prod host/container, confirm `CODE_INTEL_REQUIRE_AUTH=true` (read at `jwt-auth.ts:19`; if unset → anonymous mode — NOT acceptable for prod) | `docker exec sdlc-agent-4-enterprise printenv CODE_INTEL_REQUIRE_AUTH` → `true` (command shape `[UNVERIFIED: container exec]`; env var name verified) |
| 2 | Confirm `KB_TOKEN_SECRET` provisioned and non-empty (`jwt-auth.ts:20`; the server throws at startup when auth is required and the secret is missing — `jwt-auth.ts:25`) | Startup log shows no `KB_TOKEN_SECRET must be set...` error |
| 3 | Record the `CODE_INTEL_API_KEY` decision — set ⇒ public API endpoints protected (`api-key-auth.ts`); unset ⇒ no auth on public API endpoints (backward compat for local dev). Record **on/off + reason** (TDD §6.7.2) | Decision entry in this DPG §9.4 + STATUS.json |
| 4 | Verify the **anonymous-branch production guard** exists in the deployed build: the `jwtAuth` anonymous branch (`jwt-auth.ts:103-106,111-113`) must carry a `NODE_ENV=production` guard / startup assertion mirroring SEC-12 (`tools-scope.ts:25-28`) — SA/DEV hardening deliverable of C8 | Code review of deployed build + smoke test: anonymous request rejected in prod posture |
| 5 | Record residual-risk posture: KB family `/api/v1/*` backstopped by `jwtAuthStrict` (`HttpRouteRegistrar-middleware.ts:58`); residual: `/api/index/*` + `/api/v1/pega/*` mount plain `jwtAuth` — if REQUIRE_AUTH is off in prod, unauthenticated callers can set project context | Posture statement in §9.4 |

**Blocking scope:** C8 blocks **hybrid exposure**. It does NOT block Lot 1 security-fix deployment (fixes have standalone value — TDD §6.7.2).

### 3.2 Prod Zero-Write Window Confirmation

- Prod `sa4e_db` is **ZERO-WRITE** until User approves deployment (GOV-1/GOV-2; TDD §4.5 step 6, §10.1). No Wave 2 activity writes to prod in this release.
- `KB_CHUNK_ALLOW_PROD` **must remain UNSET** on prod — setting it enables prod write and violates the zero-write policy; the CLI refuses with `KB_CHUNK_PROD_NOT_ALLOWED` otherwise.
- Migration 020 is **NOT applied to prod** in Wave 2. Any future prod apply is a separate action requiring explicit User approval + its own DPG/RLN.
- Test stack discipline (guardrail SA4E-335): test DB always via `npm run db:test:up` (project `sa4e-test`); **NEVER** `docker compose down -v`, `down --volumes`, `volume rm`, `volume prune`, `system prune`, or `docker rm -f sa4e-postgres` on the prod stack. Backup before any DB-adjacent operation: `npm run db:backup` (prod) / `npm run db:uat:backup` (UAT).

### 3.3 Go-Live Blockers (User/Ops — must be resolved before any prod write)

| # | Blocker | Owner | Status at DPG writing |
|---|---------|-------|----------------------|
| 1 | **User approval for prod-write deployment** — migration 020 apply on prod `sa4e_db` + hybrid surface exposure on prod. Wave 2 is UAT-only until granted. | User | ☐ OPEN — not granted |
| 2 | **B-28 closure decision** — version 9 (009) schema exists on prod + UAT but has NO `kb_schema_ledger` row. Two closure options (§4.4): Option A = User-approved prod-write command inserts ledger row 009; Option B = "grandfathered legacy" note in RLN (no DB write). **Awaiting User choice.** | User | ☐ OPEN — decision pending |
| 3 | **C8 posture verification result** — `CODE_INTEL_REQUIRE_AUTH` / `KB_TOKEN_SECRET` / `CODE_INTEL_API_KEY` decision + anonymous-branch production guard verified on the live prod build (§3.1). Evidence must exist BEFORE hybrid exposure. | DevOps | ☐ OPEN — procedure defined, evidence not yet produced |

---
## 4. Database Migration — Migration 020 (Forward-Only, Ledger-Governed, UAT-Only)

> Pattern follows migration 010 (Wave 1): forward-only, additive, ledger-governed, C2 guards, backup-verified apply, UAT-only. `CREATE EXTENSION` is NOT part of the migration (pgvector is an environment pre-flight). Design source: TDD v2.1 §3.2, §4.

### 4.1 Identity + Guards

| Attribute | Value |
|-----------|-------|
| Files (DEV Phase 5 deliverable — **absent at writing time, verified**) | `backend/src/modules/memory/migrations/020-add-knowledge-chunk-project-id.ts` + `020-add-knowledge-chunk-project-id-ddl.ts` |
| Ledger version | `20` |
| Ledger name | `add_knowledge_chunk_project_id` (`kb_schema_ledger`) |
| Guard codes source | `backend/src/modules/memory/migrations/chunk/cli-error-codes.ts` (verified — NOT `vector/cli-error-codes.ts` as FSD P12/P13 cite; DISC-H2) |
| Apply command | Extend Wave 1 CLI: `npm run kb:chunk:migrate:apply` (plan → apply → verify); requires `KB_CHUNK_ALLOW_WRITE=1` + `KB_CHUNK_BACKUP_VERIFIED=1`; `KB_CHUNK_ALLOW_PROD=1` ONLY for an explicitly User-approved prod run (default: refuse `KB_CHUNK_PROD_NOT_ALLOWED`) |
| Rollback | **NONE — forward-only.** `KB_CHUNK_ROLLBACK_NOT_SUPPORTED`. Recovery = corrective migration with a NEW ledger version (§8.1) |
| Idempotency | Re-running preserves schema (COM-3): `ADD COLUMN IF NOT EXISTS` (PG) / column-probe (SQLite); `CREATE INDEX IF NOT EXISTS`; backfill `WHERE project_id IS NULL` |
| Numbering | 020 per FSD/K9. **DISC-L1 (B-1):** next migration number for future `idx_ke_source_prefix` is 011 — DEV must confirm 011–019 unreserved before the ledger row is written |
| Boot path | 020 is **controlled-only**: boot never applies it (same pattern as 009/010 — `memory-db-bootstrap.ts:92-94`); the read-only reconciler compares live schema vs ledger including version 20; drift → `KB_CHUNK_SCHEMA_MISMATCH` throw (`memory-db-bootstrap.ts:117`) → memory module not-ready, `/health` 503, process kept for diagnostics (B-29 behaviour) |

### 4.2 Guards Pre-Check (before any apply)

| Guard | Required value | Refusal if missing |
|-------|----------------|--------------------|
| `KB_CHUNK_ALLOW_WRITE` | exact `1` | `KB_CHUNK_WRITE_NOT_ALLOWED` (exit 2, zero writes) |
| `KB_CHUNK_BACKUP_VERIFIED` | exact `1` (after real backup, filename in `KB_CHUNK_BACKUP_REF`) | `KB_CHUNK_BACKUP_NOT_VERIFIED` (exit 2) |
| `KB_CHUNK_TARGET_DB` | `sa4e_db_uat` (Wave 2 default target) | `KB_CHUNK_WRONG_DATABASE` / `KB_CHUNK_NO_DATABASE` |
| `KB_CHUNK_MODE` | `plan` → `apply` → `verify` (conflict ⇒ refusal) | `KB_CHUNK_MODE_CONFLICT` |
| `KB_CHUNK_ALLOW_PROD` | **UNSET** for Wave 2 (prod zero-write) | refuse `KB_CHUNK_PROD_NOT_ALLOWED` when target is `sa4e_db` |
| 009 columns pre-flight (B-27) | present in target DB | `KB_CHUNK_PREREQUISITE_MISSING` |
| Boot mutation scan | boot must NOT auto-apply 020 | `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` |

**Exit codes (verified `cli-error-codes.ts`):** `0` = success/reconciled · `1` = gate ran but could not reconcile · `2` = guard refusal (zero writes).
**Full refusal-code set:** `KB_CHUNK_MODE_CONFLICT`, `KB_CHUNK_WRONG_DATABASE`, `KB_CHUNK_PROD_NOT_ALLOWED`, `KB_CHUNK_WRITE_NOT_ALLOWED`, `KB_CHUNK_BACKUP_NOT_VERIFIED`, `KB_CHUNK_PREREQUISITE_MISSING`, `KB_CHUNK_SCHEMA_MISMATCH`, `KB_CHUNK_LEDGER_WRITE_FAILED`, `KB_CHUNK_ROLLBACK_NOT_SUPPORTED`, `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED`.

### 4.3 Runbook — Step-by-Step (PostgreSQL, UAT)

```bash
# Step 1 — Backup (MANDATORY; PROD too: npm run db:backup)
npm run db:uat:backup
# Verify success → record filename + size → export guards:
#   KB_CHUNK_BACKUP_REF=<actual filename>
#   KB_CHUNK_BACKUP_VERIFIED=1
#   KB_CHUNK_ALLOW_WRITE=1
#   KB_CHUNK_TARGET_DB=sa4e_db_uat
#   KB_CHUNK_APPLIED_BY=<operator name — prod requires named operator + runbook ref>

# Step 2 — Plan phase (dry-run, zero writes)
npm run kb:chunk:migrate:plan
# Verify: exit 0; verdict shows version 20 ABSENT; statement count + checksum reported

# Step 3 — Apply phase (controlled, guarded; single transaction: statements + ledger row)
npm run kb:chunk:migrate:apply
# exit 0 = success/reconciled; exit 1 = gate failure; exit 2 = guard refusal (zero writes)

# Step 4 — Verify phase (read-only)
npm run kb:chunk:migrate:verify
# Verify: exit 0, verdict=PASS, reconciled=true

# Step 5 — Ledger confirmation
psql "$UAT_DB_URL" -c "SELECT version, name, applied_at, applied_by, backup_ref, statement_count, checksum FROM kb_schema_ledger WHERE version = 20;"
# Verify: version=20, name='add_knowledge_chunk_project_id',
#         applied_by + backup_ref NOT NULL, statement_count >= 1

# Step 6 — EXPLAIN shapes (before/after evidence on UAT)
#   EXPLAIN SELECT ... FROM knowledge_chunk_vector WHERE project_id = ? AND needs_reindex = false;
#   Expect: index scan on idx_kcv_project_id. Capture information_schema.columns as evidence
#   (Wave 1 precedent: "DDL validated against repository sources, not live catalogue — capture before apply").
```

**DDL executed inside apply (PostgreSQL — TDD §4.2):**

```sql
-- Step 1: nullable column first (avoids full-table rewrite lock on direct SET NOT NULL)
ALTER TABLE knowledge_chunk_vector ADD COLUMN IF NOT EXISTS project_id TEXT;

-- Step 2: backfill from owning chunk (knowledge_chunk.project_id is NOT NULL per 010 DDL
--         => backfill is total; any un-backfillable row => Step 3 fails LOUD — fail-closed by design)
UPDATE knowledge_chunk_vector kcv
   SET project_id = kc.project_id
  FROM knowledge_chunk kc
 WHERE kc.id = kcv.chunk_id
   AND kcv.project_id IS NULL;

-- Step 3: enforce NOT NULL (fail loudly if any NULL remains — no silent path)
ALTER TABLE knowledge_chunk_vector ALTER COLUMN project_id SET NOT NULL;

-- Step 4: predicate index (IX-6/IX-7)
CREATE INDEX IF NOT EXISTS idx_kcv_project_id ON knowledge_chunk_vector(project_id);

-- knowledge_entries: NO ADD COLUMN — project_id already exists (MigrationRunner.ts:44)
-- and indexed (idx_ke_project_id / idx_ke_scope_project — schema/indexes.ts:40-41). DISC-H1.

-- Ledger row (same transaction, after statements succeed):
-- INSERT INTO kb_schema_ledger (version, name, applied_at, applied_by, backup_ref,
--                               statement_count, checksum)
-- VALUES (20, 'add_knowledge_chunk_project_id', NOW(), <actor non-null>, <backup ref>,
--         <statement count>, <sha256 of ordered statement list>);
```

**SQLite path (TDD §4.3):** column-probe (`SELECT 1 FROM pragma_table_info('knowledge_chunk_vector') WHERE name = 'project_id'`) → `ALTER TABLE ... ADD COLUMN project_id TEXT` → backfill `WHERE project_id IS NULL` → `CREATE INDEX IF NOT EXISTS idx_kcv_project_id`. SQLite has no `ALTER COLUMN SET NOT NULL`, so NOT NULL is enforced by (a) write-path stamp (chunk writer always sets `project_id` from `knowledge_chunk.project_id`) and (b) reconciler/health check confirming backfill completeness (0 NULL rows) — drift ⇒ `KB_CHUNK_SCHEMA_MISMATCH` (health 503, fail-closed).

### 4.4 B-28 Residual — Version 9 Ledger Row MISSING on prod + UAT (decision pending User)

Version 9 (`009`) schema already exists on prod + UAT but has **NO `kb_schema_ledger` row**. Wave 1 deliberately did NOT write it (prod write blocked). Two closure options — **present both; execution awaits User choice (Go-Live blocker 2):**

| Option | Action | Writes to prod? | Notes |
|--------|--------|-----------------|-------|
| **A — Approved prod-write** | Run a controlled prod-write command (guarded CLI, backup-verified, `KB_CHUNK_ALLOW_PROD=1` under explicit User approval) inserting ledger row `version=9` with correct checksum | **YES** — requires explicit User approval + dedicated runbook | Cleanest state: ledger complete. Must follow GOV-1/GOV-2 discipline; record actor + backup_ref |
| **B — Grandfathered legacy** | No DB write. Annotate RLN (and ledger-adjacent docs) that version 9 is a **grandfathered legacy** schema predating ledger governance; reconciler treats version 9 as exempted | NO | Zero prod risk. Permanently documents the exemption; future audits read the annotation |

Until the User decides: do NOT write ledger row 9 on any environment. The RLN carries the grandfathered-legacy placeholder (§ RLN §6).

### 4.5 B-29 Recovery — Boot Mismatch (schema ≠ ledger)

If boot detects `schema != ledger` (including version 20 drift after an interrupted apply):

1. `openMemoryDatabase` **throws** → entire memory module cannot boot → `/health` returns **503 for the WHOLE backend** (not just KB features). Blast radius = full backend outage.
2. Stop traffic to the instance.
3. Check ledger vs live schema (read-only): `SELECT version, name, checksum FROM kb_schema_ledger ORDER BY version;` + `information_schema.columns` / `PRAGMA table_info`.
4. If ledger missing/inconsistent → run `verify` then `apply` with controlled guards (after fresh backup).
5. If schema missing the 020 changes → run `apply` (idempotent — `IF NOT EXISTS` / column-probe) → restart the CORRECT instance.
6. Verify `/health` returns **200**.
7. Record the incident: blast radius was whole-backend; note why drift occurred (interrupted apply / manual DDL).

**Do NOT** use `docker compose down -v`, `docker volume rm`, `DROP`, or any command that destroys PG data.

### 4.6 Backfill Handling (F-7 pattern) — timeout + monitoring

The 020 backfill (`knowledge_chunk_vector.project_id`) runs **inside the apply transaction, after the ADD COLUMN statement** — it is NOT a separate post-deploy job:

- **Total by design:** `knowledge_chunk.project_id` is NOT NULL (010 DDL), so every vector row has an owning project. Any row that cannot be backfilled ⇒ Step 3 `SET NOT NULL` **fails LOUD** (fail-closed; no silent NULL path).
- **Timeout/monitoring discipline (F-7 precedent — Wave 1 `memory_audit` backfill, 70,991 rows, 300s guard):** treat the apply as a long-running transaction; if it exceeds the expected window on the UAT corpus size, **abort and report** — the transaction rolls back atomically (single transaction: statements + ledger row), leaving schema untouched. Wave 2's corpus is smaller than Wave 1's audit table; still, capture duration as evidence.
- **Post-apply completeness check (MANDATORY):**

```sql
-- Must be 0 after successful apply (PG):
SELECT COUNT(*) FROM knowledge_chunk_vector WHERE project_id IS NULL;
-- SQLite equivalent:
-- SELECT COUNT(*) FROM knowledge_chunk_vector WHERE project_id IS NULL;
```

- **Chunk-vector content backfill (if DEV schedules any re-embedding of legacy chunks post-migrate):** that is a SEPARATE governed operation (reindex path, BR-W2-16, SA ownership) — it must NOT run implicitly during deploy; if scheduled, apply the same timeout/monitoring pattern and record row counts before/after.

### 4.7 Verification Queries After Migration

```sql
-- Ledger row (version 20)
SELECT version, name, applied_at, applied_by, backup_ref, statement_count, checksum
FROM kb_schema_ledger WHERE version = 20;

-- Column present (PG)
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_name = 'knowledge_chunk_vector' AND column_name = 'project_id';

-- Index present
SELECT indexname FROM pg_indexes
WHERE tablename = 'knowledge_chunk_vector' AND indexname = 'idx_kcv_project_id';

-- Backfill complete (must be 0)
SELECT COUNT(*) FROM knowledge_chunk_vector WHERE project_id IS NULL;

-- Invariant: knowledge_entries NOT changed by 020 (DISC-H1 — no new column)
SELECT COUNT(*) FROM information_schema.columns
WHERE table_name = 'knowledge_entries' AND column_name = 'project';   -- expect 0 rows

-- Ledger count sanity (Wave 1 rows + version 20)
SELECT COUNT(*) FROM kb_schema_ledger;
```

---
## 5. Application Deployment — Direction A / C7 Sequencing

> **Direction A (SM decision, TDD §5.6.4):** Wave 2 DEV ABSORBS the security-fix lot. Deployment order is MANDATORY: **Lot 1 first, Lot 2 second.** Reason: hybrid search rides on the very tool surface that carries the defects (`mem_search`, `kb_graph_query`, nested `execute_dynamic_tool`). Exposing hybrid BEFORE the fixes would amplify two LIVE MAJOR cross-tenant read defects (SEC-461-01: 135,125 nodes / 7 projects in prod graph corpus; SEC-461-02: nested scope injection) with a larger corpus and wider trigger surface.

### 5.1 Lot 1 — Security Fixes (deploy + verify FIRST)

| Step | Action | Verification |
|------|--------|--------------|
| L1.1 | Deploy build containing FIX-461-01 (`kb-graph-handlers.ts` trusted-stamp-only scope), FIX-461-02 (`tools-scope.ts` deep strip + `_projectContext` reserved; `OrchestrationModule.ts` outer-wins), FIX-461-03 (`graph-fallback.ts` project filter + id-batched neighbour) | Build deployed; `/health` 200 |
| L1.2 | Run tool-surface test vectors **TS-1…TS-7 through the REAL surface** (`POST /mcp/tools/call` / MCP CallTool — never bypass the route; TDD §7.6): TS-1 cross-project `project_id` arg → `ISOLATION_VIOLATION`; TS-2 missing context → `PROJECT_CONTEXT_REQUIRED`; TS-3/TS-4 nested `__projectId`/`_projectContext` injection → stripped, outer wins, 0 cross-tenant hits + `SCOPE_INJECTION_STRIPPED` log; TS-5 top-level `_projectContext` forgery on direct path → 0 cross-tenant hits; TS-6 Pega-shaped zero-result fallback → 0 foreign nodes; TS-7 adversarial nesting (depth > 12, cycles) → handled, no overflow | All vectors fail-closed as specified |
| L1.3 | Run Lot 1 regression suite (must be GREEN): kb-graph tests, `graph-fallback.test.ts`, `Orchestration.dynamic.it.test.ts`, `tools-execute-scope.test.ts`, `mcpServer.calltool.it.test.ts`, `ToolHandlerDecorators.test.ts` | All green |
| L1.4 | **Security re-verify:** Security agent re-reviews the fixed anchors (re-review evidence) | Evidence recorded |
| L1.5 | **C7 gate sign-off (SM reviewer).** Only AFTER C7 PASS may Lot 2 deploy / hybrid surface be exposed (TDD §6.7.1) | Signed gate entry |

### 5.2 Lot 2 — Hybrid Search + Migration 020 (deploy AFTER C7 PASS)

| Step | Action | Verification |
|------|--------|--------------|
| L2.1 | Apply migration 020 on UAT (§4.3 runbook: plan → backup → apply → verify) | Ledger version 20; §4.7 queries pass |
| L2.2 | Deploy build containing `engine/hybrid/` pipeline (HybridSearchService, QueryEmbedGuard, VectorLeg, Bm25Leg, GraphLeg, ContextPackager, DegradeHandler, RRF fusion) | Build deployed |
| L2.3 | Restart backend; health checks (§7.1) | `/health` 200; `/api/v1/kb/vector/health` 200 |
| L2.4 | Run Lot 2 test suite: AC2.1–AC2.11 evidence (TDD §7.2), recall run on 22-question paraphrase set (threshold per STP: recall@10 ≥ 0.80 primary) | Evidence files per TDD §7.2 |
| L2.5 | Post-deploy verification (§7) + monitoring watch | No `HYBRID_LEG_ERROR`/`QUERY_EMBED_GUARD_REJECT` spikes |

### 5.3 H6 Non-Exposure Interim Control (hybrid surface NOT public before C7)

Until the C7 gate PASS evidence (L1.2–L1.5) is recorded:

1. **Deployment order is the primary control:** Lot 2 (hybrid pipeline) is NOT deployed to any shared environment before C7 PASS.
2. **No early surface:** the hybrid `mem_search` behaviour must not be enabled for real callers (test/eval calls inside the QA test stack are exempt — they run against seeded Project A/B corpora, never prod).
3. **If SM requires a canary** (TDD §10.6: no mandatory flag for Wave 2): gate the hybrid path behind a config env flag (DEV proposal) so the surface stays dark by default in every environment until C7 evidence lands.
4. **Existing tool-surface defects are NOT made worse:** Lot 1 fixes ship independently; between Lot 1 deploy and C7 sign-off, the graph surface is already fail-closed (FIX-461-01) even though hybrid is not yet live.

### 5.4 Deployment Steps (per lot)

| Step | Action | Command (verified unless marked) | Verification |
|------|--------|----------------------------------|--------------|
| 1 | Build artifact | `npm run build` (backend — `tsc` + asset copy, verified script) | Build exit 0 |
| 2 | Deploy | Compose service `sdlc-agent-4-enterprise` (`backend/docker-compose.yml`, `build: .`, port 48721). ⚠️ Wave 1 DPG image name `registry.sa4e.local/sa4e-backend:1.56.0` is **NOT found in the repo** `[UNVERIFIED]` — the verified path is the compose build; registry image name must be confirmed by Ops before prod | Artifact digest recorded |
| 3 | Update configuration | Env vars per §6.1 (`docker exec`/compose environment — shape `[UNVERIFIED]`, var names verified) | `printenv` shows expected posture |
| 4 | Restart service | `docker compose up -d sdlc-agent-4-enterprise` (shape `[UNVERIFIED: exact ops command]`) — NEVER `down -v`/`down --volumes` on prod stack | Container running |
| 5 | Health check | `GET /health` (verified: `backend/src/server/routes/health.ts:15`) | 200 OK |

> **Runtime note (TDD §10.2):** dev start = `npm run dev` (backend script, `tsx watch src/index.ts` — verified) or `npx tsx backend/src/index.ts` from repo root; prod start = `npm start` (`node dist/index.js` — verified, requires `npm run build` first). MCP/orchestration port is resolved at runtime from `.code-intel/settings.json` (`mcpUrl`) — never hardcode. Detect an existing instance via health endpoint BEFORE starting anything; reuse it; never start a second instance.

---

## 6. Configuration Changes

### 6.1 Environment Variables

| Variable | Purpose | DEV | SIT | UAT | PROD |
|----------|---------|-----|-----|-----|------|
| `KB_CHUNK_TARGET_DB` | Migration CLI target DB | `sa4e_db_uat` | `sa4e_db_uat` | `sa4e_db_uat` | **UNSET** (prod zero-write) |
| `KB_CHUNK_ALLOW_WRITE` | Write guard for apply | `1` (only during apply) | `1` (only during apply) | `1` (only during apply) | **UNSET** |
| `KB_CHUNK_BACKUP_VERIFIED` | Backup verified flag | `1` (when applying) | `1` (when applying) | `1` (when applying) | **UNSET** |
| `KB_CHUNK_ALLOW_PROD` | Prod write switch | **UNSET** | **UNSET** | **UNSET** | **UNSET** — exact `1` ONLY in an explicitly User-approved prod run (Go-Live blocker 1) |
| `KB_CHUNK_MODE` | plan / apply / verify | as needed | as needed | plan → apply → verify | **UNSET** |
| `KB_CHUNK_APPLIED_BY` | Ledger actor | `chunk-cli` default — prod: named operator | operator name | operator name | operator name + runbook ref |
| `KB_CHUNK_BACKUP_REF` | Ledger backup reference | default | dated filename | dated filename | real filename + runbook |
| `CODE_INTEL_REQUIRE_AUTH` | JWT auth gate (`jwt-auth.ts:19`) | unset ok (local) | `true` | `true` | **`true` (required — C8)** |
| `KB_TOKEN_SECRET` | JWT signing secret (`jwt-auth.ts:20`; startup throw if auth required and unset — `:25`) | dev value | provisioned | provisioned | **provisioned + non-empty (C8)** |
| `CODE_INTEL_API_KEY` | Public-API key auth (`api-key-auth.ts`; unset ⇒ public endpoints unauthenticated — backward compat) | unset ok | decision recorded | decision recorded | **decision recorded: on/off + reason (C8)** |
| `NODE_ENV` | Prod guard context | `development` | `production` | `production` | `production` (compose sets it — verified `backend/docker-compose.yml`) |

### 6.2 Application Surface Changes (no new routes)

| Surface | Change | AC |
|---------|--------|----|
| `mem_search` (MCP tool) | Hybrid retrieval replaces FTS/composite path (once UAT-verified); packaged context with source labels; `degraded` flag when vector leg errors | AC2.1–AC2.5, AC2.10 |
| `kb_graph_query` (MCP tool) | `project_id` REMOVED from inputSchema; scope from trusted stamp only; ranking replaces LIKE-based ordering | AC2.7 + FIX-461-01 |
| `find_tools` (MCP tool) | Threshold actually applied (was ignored — `OrchestrationModule.ts:152` vs `:83-94`) | AC2.7 |
| Tool descriptions | Synced with code behaviour (diff = 0 enforced by `ToolDescriptionSync` test) | AC2.7 |
| REST routes | **UNCHANGED** — no new route, no new auth exemption (C5/B-21 carry honoured) | — |

### 6.3 Monitoring / Log Events (TDD §10.5)

| Log event | Level | When |
|-----------|-------|------|
| `QUERY_EMBED_GUARD_REJECT` | error | Query model/dimension mismatch (fail-closed, no score returned) |
| `HYBRID_SEARCH_VECTOR_DEGRADE` | warn | Vector leg error — MUST appear on every degrade (silent degrade = FAIL, AC2.10) |
| `HYBRID_LEG_ERROR` | error | BM25/graph leg error (surfaced, never swallowed) |
| `GRAPH_SCOPE_MISMATCH` | warn | `kb_graph_query` caller sent `project_id` ≠ authenticated context (probe signal — FIX-461-01) |
| `SCOPE_INJECTION_STRIPPED` | warn | Deep-strip found a reserved scope key supplied by caller at any nesting level (FIX-461-02 — logs key/path/tool, NEVER the value) |
| Audit rows | governed sink | Every search operation, actor-attributed (B-22) |

**Metrics targets (FSD §8.3):** isolation rate 100%, cross-project leak 0, auth coverage 100%, recall ≥ agreed threshold (STP: recall@10 ≥ 0.80 primary), audit coverage 100%.

---
## 7. Post-Deployment Verification

### 7.1 Health Checks

| Check | Endpoint/Command | Expected Result | Timeout |
|-------|-----------------|-----------------|---------|
| Backend health | `GET /health` (verified: `routes/health.ts:15`) | 200 OK | 30s |
| KB vector/chunk schema health | `GET /api/v1/kb/vector/health` (verified: `kb-vector-routes.ts:34`) | 200 after 020 apply; **503 on schema drift** (`KB_CHUNK_SCHEMA_MISMATCH` verdict) | 30s |
| KB vector stats | `GET /api/v1/kb/vector/stats` (verified: `kb-vector-routes.ts:33`) | Project-scoped counters, no errors | 30s |
| DB connectivity | `SELECT 1` | 1 | 10s |

### 7.2 Smoke Test Scenarios (UAT — key happy paths, all through the REAL tool surface)

| # | Scenario | How | Expected |
|---|----------|-----|----------|
| 1 | Hybrid paraphrase search | `mem_search` with a Vietnamese paraphrase query (no keyword overlap) on seeded UAT corpus, with `X-Project-Id` header / JWT context | Ranked results with source-labelled packaged context; `degraded=false` |
| 2 | Explicit zero-result | `mem_search` WITHOUT project context | Error `PROJECT_CONTEXT_REQUIRED` (NOT "No knowledge found", NOT silent empty) — AC2.8 |
| 3 | Cross-project graph arg | `kb_graph_query` with `project_id: "<other project>"` while header context = project A | Reject `ISOLATION_VIOLATION`; 0 foreign nodes; `GRAPH_SCOPE_MISMATCH` warn logged — TS-1 |
| 4 | Missing graph context | `kb_graph_query` without `X-Project-Id` | Refuse `PROJECT_CONTEXT_REQUIRED`; 0 nodes — TS-2 |
| 5 | Nested scope injection | `execute_dynamic_tool` → nested `mem_search` with `__projectId`/`_projectContext` forged in nested args | Stripped + outer trusted wins; 0 cross-tenant hits; `SCOPE_INJECTION_STRIPPED` log — TS-3/TS-4 |
| 6 | Top-level forgery (direct path) | `POST /mcp/tools/call` `mem_search`/`mem_get`/`mem_crud` with top-level `_projectContext: {projectId: "B"}` | Stripped at edge; scope = authenticated A; 0 cross-tenant hits — TS-5 |
| 7 | Vector degrade | Inject vector-leg error in test env | Lexical-only results + `degraded: true` + `HYBRID_SEARCH_VECTOR_DEGRADE` structured log; filters still fail-closed — AC2.10 |
| 8 | find_tools threshold | `find_tools(query, threshold)` | Tools below threshold absent — AC2.7 |

### 7.3 Ledger + Schema Verification (after Lot 2 / migration 020)

```sql
-- Ledger row 20 exists with full attribution
SELECT version, name, applied_by, backup_ref, statement_count, checksum
FROM kb_schema_ledger WHERE version = 20;

-- Backfill complete
SELECT COUNT(*) FROM knowledge_chunk_vector WHERE project_id IS NULL;   -- must be 0

-- Total ledger rows (Wave 1 rows + version 20; note B-28: version 9 row is ABSENT pending decision)
SELECT version FROM kb_schema_ledger ORDER BY version;
```

```bash
# Column + index present (PG) — information_schema / pg_indexes queries in §4.7
# SQLite parity host:
#   PRAGMA table_info(knowledge_chunk_vector);   -- must list project_id
```

### 7.4 Log Verification

| Log entry | Level | Expected | Where |
|-----------|-------|----------|-------|
| Startup (no `KB_TOKEN_SECRET` error) | INFO | Within 60s of start | console / pino log |
| `SCOPE_INJECTION_STRIPPED` | warn | Appears when smoke test 5/6 run; value NEVER logged | structured log sink |
| `GRAPH_SCOPE_MISMATCH` | warn | Appears when smoke test 3 runs | structured log sink |
| `HYBRID_SEARCH_VECTOR_DEGRADE` | warn | Appears ONLY when smoke test 7 injects an error — absence in normal runs is CORRECT | structured log sink |
| Migration CLI plan/apply/verify | INFO | exit 0 each step | CLI output |

### 7.5 Monitoring Dashboard Checklist

- [ ] Error rate within budget (≤ 1%); no `HYBRID_LEG_ERROR` spike
- [ ] `GET /health` latency < 200ms; `/api/v1/kb/vector/health` = 200 (not 503)
- [ ] Isolation metrics: cross-project leak = 0; audit coverage = 100%
- [ ] Recall run recorded (AC2.11 evidence: `ac2.11-recall-paraphrase-vi.metrics.txt` path reserved — TDD §7.2)
- [ ] No unexpected guard refusals in prod logs (`KB_CHUNK_*` exit 2 events would indicate misconfiguration)

---

## 8. Rollback Plan

### 8.1 Database Rollback Policy — FORWARD-FIX ONLY (no down migration)

- Migration 020 is **forward-only**: `KB_CHUNK_ROLLBACK_NOT_SUPPORTED`. There is **NO down migration** and **NO DB rollback script** (verified: `backend/package.json` contains no `db:rollback` — the Wave 1 DPG's "npm run db:rollback (if available)" is NOT available; do not attempt it).
- **Recovery = corrective migration:** a NEW version (e.g. 021) recorded in `kb_schema_ledger` reverts/repairs the change. Weigh carefully: the 020 column is additive — old code that does not read `project_id` keeps working, so a schema rollback is usually unnecessary.
- **NEVER** destroy data to "roll back": no `docker compose down -v`, no `down --volumes`, no `volume rm/prune`, no `system prune`, no `docker rm -f sa4e-postgres` (guardrail SA4E-335). Restore from the pre-deploy backup (`npm run db:uat:backup` artifacts) ONLY under DBA supervision with User approval.

### 8.2 Code Rollback

| Layer | Action | Notes |
|-------|--------|-------|
| Lot 2 (hybrid path) | Revert the hybrid-path commits, pathspec-scoped (TDD §10.6) | Old behaviour (FTS + composite) is a valid superset; hybrid is additive on the dispatcher. No mandatory feature flag; if SM requires canary-style rollback, gate via config env (DEV proposal) |
| Lot 1 (security fixes) | **Do NOT roll back** | FIX-461-01/02/03 have standalone security value independent of hybrid; rolling them back re-opens two LIVE MAJOR cross-tenant read defects |
| Migration 020 | Leave in place (additive, harmless to old code) | Only a corrective migration if a real defect is proven |

### 8.3 Rollback Decision Criteria

| Condition | Action |
|-----------|--------|
| Health check fail after deploy (`/health` ≠ 200) | **Immediate rollback** (code layer; schema stays — §8.1) |
| Error rate increase > 5% | **Immediate rollback** |
| Smoke test fail (§7.2 scenarios 1–4, 7) | **Immediate rollback** |
| Performance degradation > 50% | **Immediate rollback** |
| Schema/ledger mismatch (B-29 behaviour: `/health` 503 whole backend) | Follow B-29 recovery (§4.5) — NOT a destructive rollback |
| Minor issue, workaround available | Report, wait for decision from SM/PO |

### 8.4 Rollback Steps (Lot 2 code rollback example)

| Step | Action | Verification |
|------|--------|--------------|
| 1 | Stop traffic / graceful shutdown of the new build | No new requests |
| 2 | Revert hybrid-path code (pathspec-scoped revert commit) | Revert commit clean; no security-fix files touched |
| 3 | Rebuild + redeploy previous code (`npm run build` → deploy) | Build exit 0 |
| 4 | Restore configuration to pre-deploy state (§6.1) | `printenv` matches old config |
| 5 | Restart + verify | `GET /health` 200; `GET /api/v1/kb/vector/health` 200 (schema unchanged — 020 additive) |
| 6 | Record incident + rollback report (steps, trigger, verification) | RUN-LOG entry |

### 8.5 Blast Radius Warnings

- **B-29** (schema ≠ ledger at boot) ⇒ `/health` 503 for the **ENTIRE backend**, not just KB features. Recovery per §4.5.
- Lot 1 fixes changing `kb_graph_query` behaviour (breaking change — see RLN §3) can break callers that omit `X-Project-Id`; that is a **caller-comms issue, not a rollback trigger** — communicate per RLN §3 before exposure.
- Migration 020 backfill failure ⇒ apply transaction aborts atomically; schema untouched; re-run after fixing the root cause (forward-fix, idempotent).

---
## 9. Environment-Specific Notes

### 9.1 DEV

- Local runtime: `npm run dev` (backend) or `npx tsx backend/src/index.ts` (verified scripts/conventions — TDD §10.2); SQLite for business-result parity; PG test stack via `npm run db:test:up` (project `sa4e-test` — guardrail SA4E-335) for dual-engine tests (AC2.9).
- `KB_CHUNK_ALLOW_PROD` must remain UNSET — DEV has no prod write authority.
- Migration CLI loop: `plan` → `apply` → `verify` against the test/UAT target only.
- Hybrid canary (if SM requires): gate behind config env; default dark.

### 9.2 SIT

- Same as DEV against SIT database instance; `CODE_INTEL_REQUIRE_AUTH=true` posture enforced.
- QA sign-off required before promoting to UAT; verify all §7.2 smoke scenarios.

### 9.3 UAT

- **Final test environment before PROD approval.** DB: `sa4e_db_uat` — PostgreSQL 16.13 + pgvector 0.8.2, migration 010 applied (verified baseline per mission context).
- Full migration sequence: backup (`npm run db:uat:backup`) → `plan` → `apply` → `verify`; ledger check version 20 (§4.3 step 5).
- Invariants: `knowledge_entries` unchanged (DISC-H1); backfill complete (0 NULL `project_id`); `idx_kcv_project_id` present; EXPLAIN shows index scan.
- Recall run: 22-question paraphrase set; recall@10 ≥ 0.80 primary threshold (STP; SM/QA confirm per A16); before/after baseline recorded (AC2.1).
- **UAT approval gate:** QA Lead + Security (C7 evidence) sign off → promote to PROD only with User approval.
- **Critical:** do NOT set `KB_CHUNK_ALLOW_PROD=1` at UAT — reserved for explicitly approved prod runs.

### 9.4 PROD

- **PROD `sa4e_db` is ZERO-WRITE** in Wave 2 (GOV-1/GOV-2). Migration 020 is NOT applied to prod. No KB/vector writes of any kind until User approval (Go-Live blocker 1).
- `KB_CHUNK_TARGET_DB` must NOT be `sa4e_db`; `KB_CHUNK_ALLOW_PROD` must be UNSET.
- **C8 posture record (authoritative location — fill at verification time, answers SECURITY-ASSESSMENT Q2):**

| Item | Recorded value | Verified by | Date |
|------|----------------|-------------|------|
| `CODE_INTEL_REQUIRE_AUTH` | ☐ to fill (expect `true`) | DevOps | ☐ |
| `KB_TOKEN_SECRET` provisioned | ☐ to fill (yes/no + where stored) | DevOps | ☐ |
| `CODE_INTEL_API_KEY` decision | ☐ to fill (on/off + reason) | DevOps + User | ☐ |
| Anonymous-branch production guard present in build | ☐ to fill (yes/no) | DevOps + Security | ☐ |
| Residual note: `/api/index/*` + `/api/v1/pega/*` mount plain `jwtAuth` | acknowledged | Security | ☐ |

- **Go-Live blockers (from §3.3):** (1) User prod-write approval; (2) B-28 closure decision (Option A approved prod-write vs Option B grandfathered legacy); (3) C8 posture verification result. All three must be resolved before any prod write/exposure.
- Under NO circumstances use `docker compose down -v`, `down --volumes`, `volume rm`, `volume prune`, `system prune`, or `docker rm -f sa4e-postgres` on the prod stack. Backup first: `npm run db:backup` (Task Scheduler `SA4E-PG-Backup` runs daily 02:00; retention 7 copies in `backend/backups/`).

---

## 10. Appendix

### 10.1 Command Reference (verification register — all checked against repo 2026-12-19)

| Command / endpoint | Verified? | Source |
|--------------------|-----------|--------|
| `npm run db:backup` | ✅ | `backend/package.json` → `scripts/db/backup-postgres.mjs --target prod` |
| `npm run db:uat:backup` | ✅ | `backend/package.json` → `scripts/db/uat-db-backup.mjs` |
| `npm run db:uat:info` | ✅ | `backend/package.json` → `scripts/db/uat-db-info.mjs` |
| `npm run db:test:up` / `db:test:down` | ✅ | `backend/package.json` → `scripts/db/test-compose.mjs` (project `sa4e-test`) |
| `npm run kb:chunk:migrate:plan` / `:apply` / `:verify` | ✅ | `backend/package.json` → `scripts/kb-chunk-store/chunk-migrate.mjs` |
| `npm run build` / `npm start` / `npm run dev` (backend) | ✅ | `backend/package.json` scripts |
| `npx tsx backend/src/index.ts` | ✅ (convention) | TDD §10.2; equivalent to `npm run dev` (`tsx watch src/index.ts`) |
| `GET /health` | ✅ | `backend/src/server/routes/health.ts:15` |
| `GET /api/v1/kb/vector/health` / `GET /api/v1/kb/vector/stats` | ✅ | `backend/src/server/routes/kb-vector-routes.ts:33-34` |
| `GET /mcp/tools/list` / `POST /mcp/tools/call` | ✅ | `backend/src/server/routes/tools.ts` |
| Env vars `CODE_INTEL_REQUIRE_AUTH`, `KB_TOKEN_SECRET` | ✅ | `backend/src/server/middleware/jwt-auth.ts:19-25` |
| Env var `CODE_INTEL_API_KEY` | ✅ | `backend/src/server/middleware/api-key-auth.ts` |
| Compose service `sdlc-agent-4-enterprise`, port 48721 | ✅ | `backend/docker-compose.yml` |
| Package version 1.56.0 (unchanged) | ✅ | root + `backend/package.json` |
| Migration files 001–010 present; **020 ABSENT** (DEV deliverable) | ✅ | `backend/src/modules/memory/migrations/` listing |
| `npm run db:rollback` | ❌ **does NOT exist** | not in `backend/package.json` — Wave 2 policy is forward-fix only (§8.1) |
| Container name `sa4e-backend` (Wave 1 DPG) | ❌ not found | real compose container_name is `sdlc-agent-4-enterprise` |
| `registry.sa4e.local/sa4e-backend:1.56.0` (Wave 1 DPG image) | `[UNVERIFIED]` | no registry reference found in repo; compose uses `build: .` — Ops to confirm image name before prod |
| `docker stop/start/compose up` exact ops commands | `[UNVERIFIED]` | generic Docker shapes; exact ops procedure per environment runbook |
| `docker exec ... printenv ...` (posture probe shape) | `[UNVERIFIED]` | env var names verified; exec shape is illustrative |
| Recall threshold recall@10 ≥ 0.80 | ✅ (STP) | `documents/SA4E-461/STP.md` (metrics section) — SM/QA confirm per A16 |

### 10.2 TDD §Reference (v2.1, commit `c603aa4d`)

- Migration 020 identity/guards: TDD §4.1 · PG DDL §4.2 · SQLite DDL §4.3 · boot policy §4.4 · execution + verification §4.5
- Security-fix lot design: §5.6.1 (FIX-461-01), §5.6.2 (FIX-461-02), §5.6.3 (FIX-461-03), §5.6.4 (DEV sequencing Lot 1/Lot 2)
- C7 gate: §6.7.1 · C8 verification: §6.7.2
- Tool-surface test vectors TS-1…TS-7: §7.6 · Per-AC test matrix: §7.2
- Runtime profile: §10.2 · Monitoring: §10.5 · Rollback strategy: §10.6
- Guard codes source of truth: `backend/src/modules/memory/migrations/chunk/cli-error-codes.ts` (DISC-H2 — not `vector/cli-error-codes.ts`)

### 10.3 Glossary

| Term | Definition |
|------|------------|
| Hybrid RRF | BM25 + vector + graph legs fused via Reciprocal Rank Fusion (RRF_K=60); composite score preserved |
| 3 legs | BM25 leg (FTS), vector leg (`knowledge_chunk_vector`), graph leg (`graph_nodes`) |
| Trusted stamp | Server-stamped scope carrier (`__projectId`/`__userId`/`_projectContext`) — the ONLY source of project scope after FIX-461-01/02 |
| Fail-closed | Missing/conflicting context ⇒ refuse with explicit error (`PROJECT_CONTEXT_REQUIRED`/`ISOLATION_VIOLATION`), never partial or cross-tenant results |
| C7 | Security-fix gate: SEC-461-01/02(+03) fixed + verified BEFORE hybrid surface exposure |
| C8 | Production auth posture verification (REQUIRE_AUTH / KB_TOKEN_SECRET / API_KEY decision / anonymous-branch guard) — blocks hybrid exposure |
| B-28 | Residual: version 9 (009) schema exists prod+UAT without a `kb_schema_ledger` row |
| B-29 | Boot mismatch (schema ≠ ledger) ⇒ whole-backend `/health` 503 |
| F-7 pattern | Wave 1 backfill discipline: one transaction, timeout guard, post-apply completeness check |
| Grandfathered legacy | B-28 closure Option B: annotate version 9 as pre-ledger-governance schema; no DB write |
| Zero-write | Prod `sa4e_db` invariant: no Wave 2 write of any kind until User approval |
| H6 (Wave 1) / non-exposure | No route/surface exposes data paths beyond their governed scope; Wave 2 interim: hybrid surface dark before C7 |

---

**End of DPG — SA4E-461 Wave 2 (planning artefact; execution pending DEV Phase 5 + C7 gate + User approval).**

## Addendum — SA4E-459 Wave A: operating the hybrid setting

Setting `kbRag.hybridSearchEnabled` (backend admin config screen, Configuration → kbRag). Precedence env `KB_HYBRID_SEARCH_ENABLED` (1/true/0/false, locks the key) > admin value > default. Restart: not required. Shipped default: ~~off~~ **ON since v1.2 (see Addendum 2026-12-25 below)** — reason in [OPEN-DECISION-HYBRID-FLAG.md](OPEN-DECISION-HYBRID-FLAG.md), gate evidence in [evidence/hybrid-default-gate.md](evidence/hybrid-default-gate.md).

| Step | Action |
|---|---|
| Turn on for one environment | Admin screen → Configuration → kbRag → tick hybridSearchEnabled (applies immediately), or set `KB_HYBRID_SEARCH_ENABLED=1` and restart (env locks the key) |
| Roll back | Untick, or `KB_HYBRID_SEARCH_ENABLED=0`. Since v1.2, `POST /api/admin/config/kbRag/reset` returns to the default (ON) and is no longer a way to turn it off |
| Verify | `GET /api/admin/config` ⇒ `kbRag.hybridSearchEnabled` + `kbRagMeta.source`; Recent Changes lists the change |
| Default of later Part B settings | off in the shipped default; opt in per environment |


## Addendum 2026-12-24 — triển khai (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Mặc định khi phát hành: kbRag.hybridSearchEnabled (env KB_HYBRID_SEARCH_ENABLED = 1/true/0/false). ~~Mặc định TẮT~~ (đã đổi thành BẬT ở v1.2, xem Addendum 2026-12-25). Đổi trong Configuration → kbRag, không restart, env thắng và khóa dòng (409 LOCKED_BY_ENV).
- Lý do mặc định: hành vi truy xuất mới phải được bật có chủ đích (opt-in); mọi tính năng đã được test với cờ bật.
- Việc production (người dùng thực hiện): Quyết định bật cờ trên production (mặc định tắt); production cần migration 010/020 trước khi bật.
- Rollback: tắt cờ trong Configuration → kbRag (có hiệu lực ngay, không restart) hoặc bỏ biến môi trường rồi restart; dữ liệu không bị xóa.
- Sanity sau triển khai: `GET /api/admin/config` có mục `kbRag` và `kbRagStatus`; `GET /api/v1/kb/chunk/health` = 200 trên DB đã có kho chunk.


## Addendum 2026-12-25 — Rollout: hybrid search default ON (SA4E-461, DPG v1.2)

Source: commits `dab57327` (code), `63b4a3d0` (tests), `61e618ab` / `da6dda53` / `100f4972` (BRD/FSD/TDD/UG), TDD Addendum 2026-12-25, `OPEN-DECISION-HYBRID-FLAG.md` (RESOLVED), `.agents/tasks/sa4e-459-complete/user-actions.md` (P-2). Package version stays **1.56.0**. This addendum supersedes the "default off" statements in the two addenda above.

### R1. What changes at deploy

| Item | Before (≤ `2af48357`) | After (`dab57327`) |
|---|---|---|
| `HYBRID_SEARCH_DEFAULT` (`backend/src/config/kb-rag/kb-rag-schema.ts`) | `false` | `true` |
| `mem_search` with no stored value and no env | Lexical FTS (text) | Hybrid RRF BM25 + vector + graph (JSON envelope) |
| `mem_search` on a DB without `knowledge_chunk` (migrations 010/020 missing), flag ON | Error envelope `HYBRID_CHUNK_SCHEMA_MISSING` | Lexical-only result, first line `WARNING [HYBRID_CHUNK_SCHEMA_MISSING]: … npm run kb:chunk:migrate:apply, or turn kbRag.hybridSearchEnabled off.`, plus pino warn `HYBRID_SEARCH_CHUNK_SCHEMA_DEGRADE` (with `project_id`) on every call |
| Admin value already stored (explicit OFF or ON) | kept | kept: a stored value wins over the default |
| `POST /api/admin/config/kbRag/reset` | returned to OFF | returns to **ON** (default) |
| Per-search cost | none | one query embedding (warm p95 5–12 ms; ONNX cold load ~1.0–1.1 s on the first search after start; `testdata/perf-embed.log`) |
| Reranker, CRAG, other kbRag flags | default OFF | unchanged (default OFF) |

No new route, no new env variable, no new migration in this change. The admin UI renders the toggle from the effective-config endpoint, so it needs no UI deploy.

![Deployment flow — hybrid default ON](diagrams/deployment-flow-hybrid-default.png)

### R2. Prerequisites (production)

| # | Prerequisite | Command / check | Blocks |
|---|---|---|---|
| PR-1 | Verified backup of `sa4e_db` and a restore test | `cd backend; npm run db:backup` (user-actions P-1) | PR-2 |
| PR-2 | Chunk store installed: migrations **010 + 020**, in a maintenance window, guards per §4 (`KB_CHUNK_BACKUP_REF`, `KB_CHUNK_BACKUP_VERIFIED=1`, `KB_CHUNK_ALLOW_WRITE=1`, `KB_CHUNK_TARGET_DB`, `KB_CHUNK_APPLIED_BY`) | `npm run kb:chunk:migrate:plan` → `npm run kb:chunk:migrate:apply` → `npm run kb:chunk:migrate:verify` (exit 0, verdict PASS) (user-actions P-2) | Full hybrid behaviour |
| PR-3 | Embedding model present (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`, dim 384) | `GET /api/v1/kb/chunk/health` (authenticated) reports the model verdict; HTTP 200 | Vector leg (without it: `degraded: true`, `HYBRID_SEARCH_VECTOR_DEGRADE`) |
| PR-4 | Operator decision: keep default ON, or pin OFF before deploy | Admin screen or env (R3) | — |
| PR-5 | Callers that parse `mem_search` output | Must accept the JSON envelope (hybrid) and the text form (flag OFF or legacy DB) | — |

⛔ The agent did not run any of PR-1/PR-2 on production `sa4e_db`. Tests for this change ran only on SQLite and on isolated schemas of `sa4e_db_uat` (dropped after each run).

**If PR-2 is not done yet:** deploying is still safe. `mem_search` keeps working on the lexical path and every result carries the warning. To avoid the warning in that window, pin the flag OFF first (R3) and turn it on after PR-2.

### R3. How an operator turns hybrid off

Precedence: env `KB_HYBRID_SEARCH_ENABLED` > admin screen value > default (ON).

| Method | Steps | Restart | Notes |
|---|---|---|---|
| A. Admin screen (preferred) | `/admin` → log in (permission `CONFIG_EDIT`) → **Configuration** → **kbRag** → untick `hybridSearchEnabled` | No (hot reload via `Events.KB_RAG_CONFIG_CHANGED`) | Message `✓ hybridSearchEnabled = false (applied, no restart)`; label becomes `source: admin`; change appears in Recent Changes |
| B. Admin API | `PATCH /api/admin/config/kbRag/hybridSearchEnabled` body `{"value": false}` with an admin session | No | Same effect as A; audited in `GET /api/admin/config/history` |
| C. Environment variable | Set `KB_HYBRID_SEARCH_ENABLED=0` (or `false`) in the backend environment, restart the backend | Yes | Wins over A/B. Accepted values `1/true/0/false`; any other value is ignored with a warning (then admin value / default applies) |

**Env lock (409).** While `KB_HYBRID_SEARCH_ENABLED` is set, the row shows `source: env` and is locked. A PATCH (or a toggle in the screen) returns HTTP **409**:

```json
{ "error": "LOCKED_BY_ENV",
  "details": "hybridSearchEnabled is set by environment variable KB_HYBRID_SEARCH_ENABLED",
  "action": "Unset KB_HYBRID_SEARCH_ENABLED to edit it here" }
```

To manage the flag from the screen again: remove the variable, restart the backend, then use A. An invalid PATCH value returns 400. Do **not** use `POST /api/admin/config/kbRag/reset` to turn hybrid off: since v1.2 it returns to the default, which is ON.

### R4. Verification after deploy

All calls need an authenticated admin session (the endpoints return 401 without one).

| # | Check | Expected |
|---|---|---|
| V-1 | `GET /health` | 200, `status: healthy`, module `memory: ready` |
| V-2 | `GET /api/admin/config` | `kbRag.hybridSearchEnabled = true`, `kbRagMeta.hybridSearchEnabled.source = default` (or `admin`/`env` if pinned); after an OFF: `false` |
| V-3 | `npm run kb:chunk:migrate:verify` (read-only) | exit 0, verdict PASS, reconciled |
| V-4 | `GET /api/v1/kb/chunk/health` | 200 on a DB with the chunk store; 503 on drift |
| V-5 | One `mem_search` from a session with a project | JSON envelope with `results`, source labels, `degraded: false`; no `WARNING [HYBRID_CHUNK_SCHEMA_MISSING]` line |
| V-6 | Backend logs, first hour | `HYBRID_SEARCH_CHUNK_SCHEMA_DEGRADE` count = 0 (non-zero ⇒ PR-2 missing on this DB); `HYBRID_SEARCH_VECTOR_DEGRADE` count ≈ 0 (non-zero ⇒ embedding model problem) |
| V-7 | Admin screen → Configuration → kbRag | Toggle ticked with `source: default`; untick + re-tick round-trip works without restart (Recent Changes shows both) |
| V-8 | With env set: toggle in the screen | 409 `LOCKED_BY_ENV` (R3) |

Pre-deploy evidence for this change (not production): backend `tsc --noEmit` exit 0; 23 suites / 172 tests, two consecutive green runs on SQLite and PG (`sa4e_db_uat` isolated schemas), logs `testdata/vitest-run1.log`, `testdata/vitest-run2.log`; wider run 228 files / 1671 passed / 2 skipped / 0 failed (`OPEN-DECISION-HYBRID-FLAG.md`). On the local backend used during this DPG write-up (port 48721), `GET /health` returned 200 `healthy` with `memory: ready`; the admin routes returned 401 without a session and were not probed further. A screenshot of Configuration → kbRag with the new default is still open in UG v3.0 (`[SCREENSHOT REQUIRED]`, admin credentials needed).

### R5. Rollback

![Rollback flow — hybrid default ON](diagrams/rollback-flow-hybrid-default.png)

| Level | When | Action | Data impact |
|---|---|---|---|
| L1 — config | Hybrid results unwanted, latency, or errors | R3 method A or B (hot, no restart). If 409 `LOCKED_BY_ENV`: method C with `0` and restart | None. Only the search path changes |
| L2 — code | The behaviour must be OFF for every install without a stored value | Revert `HYBRID_SEARCH_DEFAULT` to `false` in `kb-rag-schema.ts` (or `git revert dab57327`, which also restores the old refusal on legacy DBs), rebuild, redeploy | None. Degrade code is inert with the flag OFF |
| L3 — migration | Not applicable | Migrations 010/020 are forward-only and are not rolled back for this change; with hybrid OFF the chunk tables are simply unused | — |

Rollback is verified with R4 V-2 (`false`) and V-5 (text result, no envelope).

### R6. Monitoring

| Signal | Source | Action |
|---|---|---|
| `HYBRID_SEARCH_CHUNK_SCHEMA_DEGRADE` (warn, `project_id`) | pino `hybrid-degrade` | Apply PR-2 on that DB, or turn the flag off |
| `HYBRID_SEARCH_VECTOR_DEGRADE` (warn) | DegradeHandler | Check embedding model / dimension |
| `QUERY_EMBED_GUARD_REJECT` | QueryEmbedGuard | Model mismatch between index and query |
| `mem_search` latency | API / tool timings | Expect +~1 s only on the first search after a restart (ONNX cold load) |

### Diagram Index (Addendum 2026-12-25)

| # | Diagram | Image | Source (editable) |
|---|---|---|---|
| 1 | Deployment flow — hybrid default ON | [deployment-flow-hybrid-default.png](diagrams/deployment-flow-hybrid-default.png) | [deployment-flow-hybrid-default.drawio](diagrams/deployment-flow-hybrid-default.drawio) |
| 2 | Rollback flow — hybrid default ON | [rollback-flow-hybrid-default.png](diagrams/rollback-flow-hybrid-default.png) | [rollback-flow-hybrid-default.drawio](diagrams/rollback-flow-hybrid-default.drawio) |
| 3 | Operator control of the flag (existing) | [hybrid-flag-operator-control.png](diagrams/hybrid-flag-operator-control.png) | [hybrid-flag-operator-control.drawio](diagrams/hybrid-flag-operator-control.drawio) |
| 4 | Legacy-DB degrade (TDD) | [hybrid-legacy-db-degrade.png](diagrams/hybrid-legacy-db-degrade.png) | [hybrid-legacy-db-degrade.drawio](diagrams/hybrid-legacy-db-degrade.drawio) |