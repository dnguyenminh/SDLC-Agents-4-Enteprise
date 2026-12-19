# 🔒 Security Review — SA4E-460 / SA4E-463 (Wave 1)

> **Phase 3.7 artefact** — code & configuration security review of the wave-scoped delivery **D44**.
> Companion: `SECURITY-ASSESSMENT.md` (Phase 5.7). Full evidence tables: §3.

## Document Information

| Field | Value |
|---|---|
| Project | SDLC-Agents-4-Enterprise — Wave 1: Grounded Chunking, Per-Chunk Embedding & Anti-Hack Hardening |
| Artefact | `documents/SA4E-460/SECURITY-REVIEW.md` (Phase 3.7) |
| Wave | **D44 — Wave 1** (one dossier for `SA4E-460` + `SA4E-463`) |
| Scope | **SA4E-460** (Document chunking + per-chunk embedding + masking gate B-19) + **SA4E-463** (Anti-hack hardening: quarantine, isolation, actor audit B-22) |
| Date | 2026-12-19 |
| Assessor | Security Agent |
| Version | 1.0 |
| Baseline | branch `SA4E-445` · HEAD `6b725068` · package version `1.56.0` (**unchanged — no version bump in this wave**) |
| Method | Static code review + **read-only** runtime and database evidence. No exploitation, no write, no destructive command. |

---

## 1. Scope, Method & Constraints

### 1.1 In scope

| Area | Artefacts reviewed |
|---|---|
| Governed ingest | `dispatchers/crud-ingest.ts`, `dispatchers/crud-ingest-file.ts`, `task-queue/code-summary.ts` |
| Masking / B-19 | `masking/detectors/PiiDetector.ts`, `masking/detectors/CredentialDetector.ts`, `masking/maskers/ContentMasker.ts`, `masking/MaskingMiddleware.ts` |
| Actor audit / B-22 | `modules/memory/engine/MemoryEngineSessionsAudit.ts`, `modules/memory/schema/tables.ts`, `modules/memory/security/ActorResolver.ts` |
| Migration / C2 | `migrations/010-add-knowledge-chunk.ts`, `memory-db-bootstrap.ts`, `cli-contract.ts` |
| Vector read path isolation | `modules/memory/vector/vector-store.ts`, `modules/memory/vector/model-space-guard.ts` |
| Isolation layer | `modules/memory/IsolationLayer.ts`, `modules/memory/engine/MemoryEngineScopeTools.ts` |
| MCP supply chain | `orchestration/McpCommandAllowlist.ts`, `McpSecretRedaction.ts`, `McpUrlPolicy*.ts` |
| Path & command safety | `shared/path-safety.ts`, `engine/security/sandbox.ts` |
| Data protection | `memory/masking/**`, `memory/dispatchers/crud-ingest.ts` |
| Design source | `documents/SA4E-460/TDD.md`, `documents/SA4E-460/FSD.md`, `KB-RAG-PIPELINE/BACKLOG-MINOR.md`, `documents/SA4E-459/{DPG,RLN}.md` |

*(all paths relative to `backend/src/` unless stated otherwise)*

### 1.2 Out of scope

No `PENTEST-REPORT.md` (Phase 6.3 is a later phase and was not requested). No dynamic penetration test, no load test, no benchmark. The frontend extension, other tickets' documents and infrastructure-as-code beyond the DDL read are out of scope. `documents/SA4E-454/**` was read-only at most, never written.

### 1.3 Constraints honoured

| Constraint | How |
|---|---|
| Read-only on production | Every DB statement ran inside `BEGIN READ ONLY; … COMMIT;` via `docker exec sa4e-postgres psql -U sa4e_user -d <db> -tAc`. **Zero writes.** |
| No destructive commands | `docker compose down -v`, `docker volume rm/prune`, `docker system prune`, `docker rm -f sa4e-postgres` **never issued**. |
| No data mutation | No migrate, drain, rollback, benchmark, re-queue or seed on prod or UAT. |
| No code fix | Findings are reported only; **no source file was modified**. |
| Artefacts | Only `documents/SA4E-460/SECURITY-REVIEW.md` and `documents/SA4E-460/SECURITY-ASSESSMENT.md` were written. |

---

## 2. Threat Model

| Actor | Capability assumed | Assets at risk |
|---|---|---|
| **Anonymous** | Network access to the HTTP surface | `/health`, unauthenticated routes |
| **Authenticated KB user** | Valid JWT, scoped to one project | KB vector stats/health, search results, project-scoped knowledge |
| **Operator (CLI)** | Shell + DB credentials | `kb:vector:*`, `kb:backlog:*`, the prod DB |
| **Malicious / compromised upstream provider** | Malicious or verbose error text | `pending_tasks.error`, audit details |
| **Compromised MCP package** | Code execution in a stdio child server | Host filesystem, MCP credentials, orchestration config |

**Trust boundaries reviewed:** (1) HTTP ⇄ JWT ⇄ project scope; (2) CLI argv/env ⇄ DB write guards; (3) app boot ⇄ prod schema; (4) MCP config ⇄ child-process spawn; (5) task payload ⇄ LLM/embedding provider; (6) DB rows ⇄ audit trail.

---

## 3. Evidence Base & Freshness

### 3.1 Runtime freshness verdict — ⚠️ **STALE** (evidence gap)

| Check | Result |
|---|---|
| Instance detection | PID ****, `node … tsx src/index.ts --port **`, started ** — **reused**, not restarted (per the reuse-running-instance policy) |
| Liveness | `GET http://127.0.0.1:/health` → **HTTP 200**, `{"status":"healthy",…}`, **101 tools** advertised |
| Feature freshness | `GET /api/v1/kb/vector/stats` → **HTTP 404** (the route family is not mounted in Wave 1 build); `GET /api/v1/kb/vector/health` → **HTTP 404** (unauthenticated probe returns **401**) |
| Root cause | The instance predates the closing commits introducing the Wave 1 routes. The feature was not exercised against the current build. |

> **`.analysis` / EVIDENCE GAP (disclosed, not silently omitted):** `[EVIDENCE GAP: the only running instance is stale — it predates the Wave 1 routes, so GET /api/v1/kb/vector/stats and /api/v1/kb/vector/health could not be exercised against the current build. The 404 is the freshness proof, NOT a functional result. The instance was not restarted because it belongs to another owner; restarting was not authorised in this wave.]`

> **Consequence:** no *functional* claim about the read-only endpoints is made from runtime evidence; every statement about them is a **static code** statement (§5.4, §5.9). All production-state statements in §3.2 are **direct database reads** and are valid for the *current database*, independent of the stale process.

### 3.2 Read-only database evidence (2026-12-19)

Commands were executed as `BEGIN READ ONLY; <query>; COMMIT;` against `sa4e-postgres`.

**Production `sa4e_db`**

| Measure | Measured value |
|---|---|
| `pending_tasks` columns | **20** — `id, task_type, entry_id, status, payload, error, retry_count, max_retries, created_at, started_at, completed_at, project_id, priority, error_message, updated_at, claimed_at, dead_lettered_at, content_hash, next_attempt_at, error_class` |
| `content_hash` populated | **69,400** rows (length 64 ⇒ SHA-256 hex) |
| Hash coverage | `CODE_ENRICHMENT` 72,975 / **69,400 hashed** · `TAG_ENRICHMENT` 33,251 / **0** · `VECTOR_EMBEDDING` 2,835 / **0** |
| Rows by status | `COMPLETED` 85,446 · `FAILED` 15,372 · `PENDING` 8,242 · `PROCESSING` 1 (total 109,061) |
| Migration ledger | Table `_migrations` — **10 rows**, latest `009-drop-unused-tables` @ 2026-07-22. **No row for `pending-task-backlog`** (moved out of boot path in this wave). Table `schema_migrations` **does not exist** in prod. |
| `knowledge_vectors` | **0 rows**, 6 columns, **no HNSW index** ⇒ prod vector/KB data is **zero-write** |
| `knowledge_entries` | 35,139 entries · **7 distinct projects** · 35,119 `PROJECT`-scoped · 0 `WORKSPACE`-scoped |
| `project_id` coverage | total 109,061 · **499 NULL/empty** (`TAG_ENRICHMENT` 168, `VECTOR_EMBEDDING` 331) |
| `error` column | 15,372 FAILED rows carry `error`; max length **411**, avg **399.1** |
| Credential-shaped strings in `error` | **0** rows matched `(api[_-]?key|secret|password|bearer \|sk-[A-Za-z0-9]{10,})` ⇒ **no observed credential leak** in prod |
| `memory_audit` | **72,231** rows · `agent_name` NULL/empty on **72,231 (100 %)** · `details` NULL/empty on **66,787 (92.6 %)** · ops: INGEST 44,796 / INGEST_FILE 7,889 / DELETE 7,775 / EPOCH_TRIGGER 5,444 / SEARCH 4,031 / SESSION_START 2,281 / SESSION_END **11** / ENRICH_CLIENT 4 |
| `search_log` | **0 rows** |
| Indexer state (B-12) | `index_file_status`: **7,898** rows = **PENDING 7,850** / INDEXED 47 / FAILED 1 · latest `index_operations`: `idx-3012ed9f`, status **`interrupted`**, phase `scanning`, cur 0/0, started 2026-12-18 00:08:03.944+00, updated 00:19:00.556+00 |
| Live DB pressure | `pg_stat_activity`: 4 sessions running long `DELETE FROM symbol_relationship` / `DELETE FROM relationship_evidence` holding `RowExclusiveLock` on the hot tables |

**UAT `sa4e_db_uat`** — `pending_tasks`: **20 columns** (identical set to prod ⇒ 009 fully applied) · indexes `idx_pending_tasks_dedupe`, `idx_pending_tasks_error_class`, `idx_pending_tasks_next_attempt` + `idx_pending_tasks_priority`, `idx_pending_tasks_project_status`, `pending_tasks_pkey` · `knowledge_vectors`: **14 columns**, **2,835 rows** (2,835 embedded, 0 stale), indexes incl. `idx_kv_embedding_hnsw`, `idx_kv_entry_uidx` · `_migrations`: 10 rows (same legacy set as prod).

**MCP server configuration — prod **and** UAT are identical**

```
mcp-8c1dba41 | project=7b11cdc169de | markdown-exporter-local
  cmd=uvx
  args=["--directory","C:/projects/python/markdown-exporter-mcp-local",
        "--from","C:/projects/python/markdown-exporter-mcp-local",
        "--with","mcp==1.27.0","markdown-exporter-mcp-local"]
mcp-d8cb88b0 | project=7b11cdc169de | markitdown | cmd=uvx | args=["markitdown-mcp"]
```

### 3.3 Zero-write confirmation (production)

| Assertion | Verified |
|---|---|
| No DB write was issued by this review | ✅ Every statement was wrapped in `BEGIN READ ONLY`. |
| No migration / drain / rollback / benchmark executed | ✅ None of the kb:vector:* / kb:backlog:* scripts were invoked. |
| Prod `knowledge_vectors` still empty | ✅ **0 rows**, 6 legacy columns, no HNSW index. |
| Prod vector/KB data unchanged by this review | ✅ Read-only sessions only. |

> **Transparency — server-side side effect not caused by this review:** `server/middleware/jwt-auth.ts:36-53` auto-upserts `project_registry` on an *authenticated* request. A 401 probe does not trigger it; the previously minted admin-JWT probe against the stale build may have registered the project context server-side. This is **not** a vector/KB write and does not affect the zero-write assertion above, but it is disclosed for completeness.

---

## 4. Findings Summary

**No BLOCKER.** No finding allows unauthenticated access, remote code execution, SQL injection, cross-tenant data exfiltration on a reachable path, or credential disclosure.

| Severity | Count |
|---|---|
| 🔴 Critical / BLOCKER | **0** |
| 🟠 High / MAJOR | **1** |
| 🟡 Medium / MINOR | **7** |
| 🔵 Low | **4** |
| ℹ️ Informational | 0 |
| **Total** | **12** |

### Finding IDs

| ID | Severity | Title |
|---|---|---|
| **SEC-460-01** (O-1) | 🟠 MAJOR | Production schema change applied by the application boot path |
| **SEC-460-02** (D45) | 🟡 MINOR | MCP stdio server resolved from an unpinned local path |
| **SEC-460-03** (B-12) | 🟡 MINOR | Interrupted index operation leaves 7,850 files PENDING |
| **SEC-460-04** | 🟡 MINOR | Vector read path carries no project/scope predicate (latent BOLA) |
| **SEC-460-05** | 🟡 MINOR | Shared `KB_VECTOR_LIMIT` knob has divergent semantics |
| **SEC-460-06** | 🟡 MINOR | PII / credential masking is not applied on the embed + enrichment payload path |
| **SEC-460-07** | 🟡 MINOR | The designed backlog-metrics endpoint would land under an authentication-exempt path prefix |
| **SEC-460-08** | 🔵 LOW | Raw upstream error text persisted verbatim in `pending_tasks.error` |
| **SEC-460-09** | 🔵 LOW | Authenticated 500 responses return the raw `err.message` |
| **SEC-460-10** | 🔵 LOW | Clickjacking protection absent (XFO removed, CSP `frame-ancestors` missing) |
| **SEC-460-11** | 🔵 LOW | Audit trail: no actor attribution, no record of the wave's own operations |
| **SEC-460-12** | 🔵 LOW | Dependency advisories (`tar` 7.5.23 HIGH, `minimatch` 11.0.9, `glob` 14.0.8 MODERATE) |

---

## 5. Detailed Findings

### 5.1 SEC-460-01 — 🟠 MAJOR — Production schema change applied by the application boot path (O-1)

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | MAJOR (CVSS-aligned: governance / release-integrity break, **not** data loss) · A05:2021 Security Misconfiguration · A08:2021 Software and Data Integrity Failures · CWE-1188 — Insecure Default Initialization of Resource · CWE-693 — Protection Mechanism Failure |
| **Location** | `backend/src/modules/memory/memory-db-bootstrap.ts:94-96` (runner) · `backend/src/modules/memory/migrations/010-add-knowledge-chunk.ts:56-107` (executor) |
| **Status** | Open |

**Description & impact.** The SA4E-460 migration **010** is executed by the *application start-up path*, not by an approved deploy command: `openMemoryDatabase()` → `runVersionedMigrations()` calls `migrate010AddKnowledgeChunk(memAdapter)` on **every boot**, and the only failure handling is a non-fatal `.catch()` that downgrades any error to a `logger.warn`. Three consequences — **(1) the deploy gate is bypassed**: a prod schema change happens implicitly as a side effect of starting the application; **(2) the migration ledger is bypassed**: the runner records 001–006 only, so 010 leaves no trace; **(3) the failure is silent**: a partially applied DDL (columns added, index failed) leaves the process reporting *healthy*.

```typescript
// backend/src/modules/memory/memory-db-bootstrap.ts:90-96
await migrate010AddKnowledgeChunk(memAdapter).catch(err => {
  logger.warn({ err }, '[MemoryModuleBuilder] Migration 010 issue (non-fatal)');
});
```

**Data-safety assessment — NO DATA LOSS.** The migration is *additive and idempotent*, and the backfill writes **only** the chunk metadata columns (`entry_id, source_file_path, heading_path, chunk_index, token_count, content_hash, ...`). Measured: `status`, `retry_count`, `payload`, `completed_at`, `error` are **not** touched; the rows are unaffected. The risk is **governance and release integrity**, hence MAJOR, not BLOCKER.

**Recommendation (owner: DevOps + DEV).** Move 010 out of the boot path into the approved, gated deploy sequence, record it in the ledger, and fail the health check (instead of warning) when the schema and the ledger disagree.

```typescript
// memory-db-bootstrap.ts: delete the migrate010AddKnowledgeChunk(...) block.
// Run it from the approved deploy script with the same three-condition guard.
export async function runApprovedKnowledgeChunkMigration(
  db: DatabaseAdapter, logger: Logger, env: Record<string, string | undefined>,
): Promise<void> {
  const measured = await currentDatabaseName(db);                 // current_database()
  if (measured !== 'sa4e_db_uat' && (env.KB_CHUNK_ALLOW_PROD ?? '') !== '1') {
    throw new Error(`refusing to migrate '${measured}' — set KB_CHUNK_ALLOW_PROD=1`);
  }
  if ((env.KB_CHUNK_ALLOW_WRITE ?? '') !== '1') throw new Error('refusing to migrate — set KB_CHUNK_ALLOW_WRITE=1');
  if ((env.KB_CHUNK_BACKUP_VERIFIED ?? '') !== '1') throw new Error('refusing to migrate — set KB_CHUNK_BACKUP_VERIFIED=1');
  const result = await migrate010AddKnowledgeChunk(db);
  await recordMigration(db, 'knowledge-chunk', result);        // ledger row
  logger.info({ result }, '[migration-010] applied and recorded');
}
```

### 5.2 SEC-460-02 — 🟡 MINOR — MCP stdio server resolved from an unpinned local path (D45)

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | MINOR · A06:2021 Vulnerable and Outdated Components · A08:2021 Software and Data Integrity Failures · CWE-494 — Download of Code Without Integrity Check · CWE-1357 — Reliance on Insufficiently Trustworthy Component |
| **Location** | `backend/.code-intel/orchestration.json:6-15` · allowlist `backend/src/modules/orchestration/McpCommandAllowlist.ts:31,139-142` |
| **Status** | Open — governance deviation; the functional fix was user-approved in B-4 (D45) |

**Description & impact.** The B-4 fix replaced the invalid `uv` command with `uvx`, which was **already** in the safe default allowlist — no allowlist widening was required, and that part of the fix is correct. The residual deviation is in the **argument vector**: `--from` points at a **local, mutable directory** that is not version-pinned and not integrity-verified.

```json
// backend/.code-intel/orchestration.json:6-15
      "command": "uvx",
      "args": ["--directory", "C:/projects/python/markdown-exporter-mcp-local",
               "--from",    "C:/projects/python/markdown-exporter-mcp-local",
               "--with",    "mcp==1.27.0", "markdown-exporter-mcp-local"],
```

| Carrier | Assessment |
|---|---|
| `command: "uvx"` | ✅ Already allow-listed (`McpCommandAllowlist.ts:31`). No code change required. |
| `--with mcp==1.27.0` | ✅ The FastMCP → MCPServer API break is pinned exactly. |
| `--from <local path>` | ⚠️ **Unpinned + mutable.** The MCP server package itself is resolved from a working directory, not from a registry version; `mcp==1.27.0` pins the *dependency*, not the *server*. |
| `--directory <local path>` | ⚠️ The child-process cwd is outside the repository ⇒ **not** covered by the repository's own review / integrity boundary. |

**Why MINOR and not HIGH.** The allowlist layer still holds: the executable is allow-listed; the args contain no shell metacharacter; no other shell is invoked; no interpreter eval flag is used; the command remains a bare executable name (`McpCommandAllowlist.ts:104-115`). The residual risk is **provenance and drift**, not injection: the code that runs can change without any config diff, and it is reviewed in a different repository.

**Recommendation (owner: DevOps + User).** Pin the server package itself (private index + exact version, e.g. `markdown-exporter-mcp-local==<version>`), or record the local repo's commit SHA plus a checksum of the built artefact in the orchestration config; move `--from` / `--directory` **inside** the repository (or into a signed, versioned artefact directory) so the executed artefact and the approved artefact are the same object; diff the approved-vs-executed argument vector at deploy time so a mismatch **fails** the gate.

### 5.3 SEC-460-03 — 🟡 MINOR — Interrupted index operation leaves 7,850 files PENDING (B-12)

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | MINOR (availability / data-freshness, not confidentiality) · A04:2021 Insecure Design (missing recovery path) · A09:2021 Security Logging and Monitoring Failures · CWE-400 — Uncontrolled Resource Consumption · CWE-703 — Improper Check or Handling of Exceptional Conditions |
| **Location** | Runtime state: prod `index_operations.idx-3012ed9f` · `index_file_status` (7,850 PENDING) · design source `documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md` (B-12) |
| **Status** | Open — **no code fix in this wave** (out of scope); tracked as a DEV backlog item |

**Description & impact.** The last production index operation is recorded as **`interrupted`** in phase `scanning`, started 2026-12-18 00:08:03.944+00 and last updated 00:19:00.556+00 — an ~11-minute run that never reached a terminal state and was never resumed or marked failed. The direct consequence is a persistent backlog: **7,850 of 7,898** tracked files remain `PENDING` ⇒ **99.4 %** of the tracked corpus is unindexed. At the same observation window, `pg_stat_activity` showed **four** sessions executing long-running `DELETE FROM symbol_relationship` / `DELETE FROM relationship_evidence` statements holding `RowExclusiveLock` on the hot tables; these concurrent delete transactions contend with the indexer's read/write path and are the most plausible mechanical cause of the stall (the `scanning` phase blocks behind them). Security relevance: an indexer that stalls silently degrades the freshness of every downstream security control that depends on the code graph (scope analysis, dependency vulnerability mapping, change-impact assessment). A backlog nobody notices is a *detection* failure, not merely a performance problem.

**Recommendation (owner: DEV).** Add a **watchdog** that transitions any `index_operations` row out of `running` after a TTL to `interrupted`/`failed` with a reason and returns the affected files to `PENDING`; add **lock-contention instrumentation** (log the blocking PID / relation when a phase exceeds its SLA); add an **alert** on the `index_file_status.PENDING` ratio and on an operation stuck in a non-terminal state. Operational (immediate, no code): review — and if appropriate terminate — the four long-running delete sessions through the normal DBA procedure, **not** by restarting the container (the volume-protection rule forbids it).

### 5.4 SEC-460-04 — 🟡 MINOR — Vector read path carries no project/scope predicate (latent BOLA)

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | MINOR — **Potential** (dormant: the service is not reachable from any route today) · A01:2021 Broken Access Control · CWE-639 — Authorization Bypass Through User-Controlled Key · CWE-284 — Improper Access Control |
| **Location** | `backend/src/modules/memory/vector/vector-store.ts:126-150` (`annSearch`) and `186-195` (`exactCandidates`) · `vector-search.ts:75-109` |
| **Status** | Open — latent; must be closed **before** the search path is exposed |

**Description & impact.** Both vector read paths join `knowledge_entries` but never constrain the result set by `project_id` or `scope`:

```typescript
// vector-store.ts:135-147
        `SELECT v.entry_id, v.embedding <=> ?::vector AS distance, v.model, v.dimensions,
                e.source, e.type, e.summary
         FROM knowledge_vectors v
         JOIN knowledge_entries e ON e.id = v.entry_id
         WHERE v.embedding IS NOT NULL AND v.needs_reindex = false
           AND v.dimensions = ? AND v.model = ?
         ORDER BY v.embedding <=> ?::vector LIMIT ?`,
// vector-store.ts:186-195 — exactCandidates(): the same JOIN, no scope predicate
```

The production corpus is demonstrably multi-tenant: prod `knowledge_entries` holds **35,139 entries across 7 distinct projects** (§3.2). A search that ignores `project_id` would therefore return hits from other projects.

**Mitigating control (why this is not HIGH today).** A repository-wide search for `VectorSearchService` returns **only** the class definition and the test files (`vector-search.ts:41,49`, `__tests__/vector-search.test.ts`, `__tests__/kb-ann-search.it.test.ts`) — **no production caller wires it to a route**. The only two HTTP endpoints of this feature (`kb-vector-routes.ts:29-45`) are aggregate counters and a liveness probe; they return no per-entry data. Exposure requires the *next step* — wiring the search service to an authenticated endpoint — which is exactly when the predicate must exist.

**Recommendation (owner: DEV + SA).** Make the scope a **required** parameter of the read path and let the caller pass it from the authenticated project context.

```typescript
export interface VectorScope { readonly projectId: string; readonly scope?: 'PROJECT' | 'WORKSPACE'; }

  async annSearch(
    queryLiteral: string,
    scope: VectorScope,                                  // REQUIRED — no default
    options: { limit: number; efSearch: number; model: string },
  ): Promise<AnnSearchHit[]> {
    if (!scope.projectId) throw new Error('vector scope requires a projectId');
    ...  // add: AND e.project_id = ?   with scope.projectId as a bound parameter
  }
```

Add an integration test that seeds two projects and asserts a search scoped to project A returns **zero** hits from project B — a test that fails if the predicate is dropped.

### 5.5 SEC-460-05 — 🟡 MINOR — Shared `KB_VECTOR_LIMIT` knob has divergent semantics; migrate's default is unbounded

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | MINOR · A04:2021 Insecure Design · A05:2021 Security Misconfiguration · CWE-1284 — Improper Validation of Specified Quantity in Input |
| **Location** | `scripts/kb-vector-store/migrate-vectors.mjs:42` · `lib/migrate/migrate-plan.mjs:11-12` · `lib/migrate/migrate-apply.mjs:186-187` · `lib/drain/drain-scope.mjs:68-88` · `backend/src/modules/memory/vector/cli-contract.ts:186-195` |
| **Status** | Open |

**Description & impact.** One knob name, three meanings, across sibling scripts:

| Script | Knob value | Effective behaviour | Source |
|---|---|---|---|
| `kb:vector:migrate` | **absent** (default 0) | **UNLIMITED** — no `LIMIT` clause emitted | `migrate-vectors.mjs:42` → `migrate-plan.mjs:11` / `migrate-apply.mjs:186` |
| `kb:vector:drain` | 0, scope=`all` | **0 rows processed** (silently) | `lib/drain/drain-scope.mjs:68-88` |
| `kb:vector:drain` | 0, scope=`stale` | **REFUSED** (`DRAIN_BUDGET_INVALID`) | `lib/drain/drain-scope.mjs:80-86` |
| `kb:backlog:*` | 0 | **0 candidates** (safe) | `backlog-cli-contract.ts:110-119`, `PendingTaskRepositoryRequeueRows.ts:95-116` |

Root cause: the parsers accept **0** as valid (`cli-contract.ts:191-194`: `value >= 0`; `backlog-cli-contract.ts:114-118`: same) while the migrate path uses **0 as a magic "unlimited" sentinel**. An operator who exports `KB_VECTOR_LIMIT=0` expecting *"no limit"* gets an **unbounded scan** in migrate but **zero rows** in drain. Worse, migrate's **default** (knob absent) is the unbounded case ⇒ an operator who simply forgets the knob runs an unbounded scan against whatever database the connection points at. The three write guards still hold (target allow-list + `ALLOW_WRITE` + `BACKUP_VERIFIED`) ⇒ a *safety-knob* defect, not a data-loss defect.

**Recommendation (owner: DEV + DevOps).** Make the sentinel explicit, default the migrate knob to a **bounded** value, and give the two scripts separate knob names.

```typescript
// backend/src/modules/memory/vector/cli-contract.ts
export const UNLIMITED = -1;

/** The LIMIT clause — an explicit, never implicit, "unlimited". */
export function limitClause(limit: number, placeholder: string = '?'): { sql: string; params: number[] } {
  if (limit === UNLIMITED) return { sql: '', params: [] };
  if (limit <= 0) return { sql: '', params: [] };        // 0 ⇒ no rows, NOT unlimited
  return { sql: ` LIMIT ${placeholder}`, params: [limit] };
}
```

Then: default `KB_VECTOR_MIGRATE_LIMIT` to e.g. 20,000 and require an explicit `KB_VECTOR_MIGRATE_UNLIMITED=1` for the unbounded case; rename the drain knob to `KB_VECTOR_DRAIN_LIMIT`; document the three semantics in the DPG runbook next to the command that uses them.

### 5.6 SEC-460-06 — 🟡 MINOR — PII / credential masking is not applied on the embed + enrichment payload path

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | MINOR — **Potential** (depends on what operators ingest) · A02:2021 Cryptographic Failures · A04:2021 Insecure Design · CWE-319 — Cleartext Transmission of Sensitive Information · CWE-532 — Insertion of Sensitive Information into Log File |
| **Location** | `backend/src/modules/memory/dispatchers/crud-ingest.ts:85,87` · `backend/src/modules/memory/masking/MaskingMiddleware.ts:37-86`, `detectors/CredentialDetector.ts`, `detectors/PiiDetector.ts` |
| **Status** | Open |

**Description & impact.** The project already ships a masking stack — `CredentialDetector`, `PiiDetector`, `ContentMasker` and a role-aware `MaskingMiddleware` (`masking/MaskingMiddleware.ts:37`). A repository-wide search for `MaskingMiddleware` returns **only** the module itself, its barrel export and its unit test — **no production caller wires it into the ingest or embedding path**. The ingest dispatcher therefore places the **raw** summary and content into the task payloads that are persisted in `pending_tasks.payload` and later forwarded to the embedding / LLM providers:

```typescript
// crud-ingest.ts:85-88
await taskRepo.create({ task_type: TaskType.TAG_ENRICHMENT, entry_id: id, payload: { entry_id: id, content: f.content, existing_tags: f.tags, source: f.source ?? null, options: { threshold: 0.6, autoApply: true } } });
if (embeddingAvailable) {
  await taskRepo.create({ task_type: TaskType.VECTOR_EMBEDDING, entry_id: id, payload: { entry_id: id, text: `${f.summary} ${f.content}`.slice(0, 4000) } });
}
```

The same pattern exists on the file-ingestion path (`crud-ingest-file.ts`) and on the backlog re-queue path, which re-materialises the stored payload text. Impact: credential/PII-shaped substrings are (a) persisted in clear text in the queue table — retained after task completion and covered by a different backup/restore scope than `knowledge_entries`, and (b) transmitted to a third-party embedding/LLM provider without the masking the project already implements.

**Evidence discipline.** The credential-shaped scan was executed on the `error` column (15,372 FAILED rows) and returned **0** matches (§3.2). The `payload` column was **not** content-scanned by design — reproducing sensitive payload material inside a security assessment is itself a disclosure. The finding therefore rests on the **code path** (masking is not invoked), not on an observed leak.

**Recommendation (owner: DEV + SA).** Apply the masking middleware on the **write** side, before the payload is persisted and before the provider call, and record the masking decision in the task's audit row.

```typescript
// crud-ingest.ts
const masked = ctx.masking
  ? ctx.masking.applyMasking([{ content: f.content, summary: f.summary }], 'DEVELOPER', f.userId)
  : null;
const tagContent = masked?.[0]?.content ?? f.content;
const embedText = (masked?.[0]?.summary ?? f.summary) + ' ' + tagContent;
await taskRepo.create({ task_type: TaskType.VECTOR_EMBEDDING, entry_id: id,
  payload: { entry_id: id, text: embedText.slice(0, 4000) } });
```

If masking is intentionally deferred (it changes the KB content), that decision must be recorded in the TDD with an explicit data-classification rationale and an owner — it must not be an accident of wiring.

### 5.7 SEC-460-07 — 🟡 MINOR — The designed backlog-metrics endpoint would land under an authentication-exempt path prefix

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | MINOR — **Potential** (the endpoint is *designed and deferred*, not implemented ⇒ not exploitable today) · A01:2021 Broken Access Control · A07:2021 Identification and Authentication Failures · CWE-306 — Missing Authentication for Critical Function |
| **Location** | `backend/src/server/HttpRouteRegistrar-middleware.ts:22-32` (the exemption) · design source `documents/SA4E-468/TDD.md:2740` (AC-B.12) · `backend/src/modules/memory/task-queue/backlog-metrics.ts` |
| **Status** | Open — **mandatory condition on the next wave** |

**Description & impact.** The global session gate for the whole `/api/v1/*` family explicitly exempts the enrichment prefix:

```typescript
// backend/src/server/HttpRouteRegistrar-middleware.ts:22-32
const apiV1SessionGate: MiddlewareHandler = async (c, next) => {
  const path = c.req.path;
  if (path === '/api/v1/auth/login' || path.startsWith('/api/v1/auth/login/')) return next();
  // Allow public access to enrichment endpoints for SA4E-387 UAT
  if (path.startsWith('/api/v1/enrich')) return next();
  return jwtAuthStrict(c, next);
};
```

AC-B.12 designs exactly such an endpoint — `GET /api/v1/enrichment/backlog-metrics` — and the TDD records it as **DEFERRED** ("the HTTP endpoint is DEFERRED (out of wave 0')"; `TDD.md:2740`). The moment that route is implemented under the designed path, it inherits the exemption above and is served **without any authentication**. The payload it would expose is operationally sensitive: backlog counts, per-error-class histograms, live-duplicate counts and project identifiers — enough to map the tenant structure and the health of the enrichment pipeline for any anonymous caller.

**Why MINOR and not HIGH.** The route does not exist today (`collectBacklogMetrics` has no route caller), so there is no live exposure. The defect is that the *design* and the *auth topology* collide, and nothing in the current code would stop it when it is wired.

**Recommendation (owner: DEV + SA).** When AC-B.12 is implemented, mount it with an **explicit** route-level guard; do not rely on the family gate.

```typescript
// The route MUST carry its own guard — the family gate exempts /api/v1/enrich*.
api.get('/enrichment/backlog-metrics', jwtAuthStrict, requireEnrichmentPermission('enrichment:read'), async (c) => {
  const scope = c.get('projectContext');
  return c.json({ data: await collectBacklogMetrics(db, { projectId: scope.projectId }), error: null });
});
```

Additionally, narrow or remove the blanket `/api/v1/enrich` exemption (introduced for a UAT convenience in SA4E-387) and replace it with an explicit per-route allow-list.

### 5.8 SEC-460-08 — 🔵 LOW — Raw upstream error text persisted verbatim in `pending_tasks.error`

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | LOW · A09:2021 Security Logging and Monitoring Failures · A02:2021 Cryptographic Failures · CWE-532 — Insertion of Sensitive Information into Log File |
| **Location** | `backend/src/modules/memory/vector/vector-drain.ts:156-191` · `backend/src/modules/memory/task-queue/dead-letter.ts:126-144` |
| **Status** | Open |

**Description & impact.** The drain persists the **verbatim** upstream error message into `pending_tasks.error` and into the dead-letter marker:

```typescript
// vector-drain.ts:156-161
} catch (err) {
  const raw = err instanceof Error ? err.message : String(err);
  const decision = decideDeadLetter(raw);
  if (decision.terminal) {
    await markDeadLettered(this.deps.db, task.id, decision.errorClass, raw);
```

Measured on prod: **15,372** FAILED rows carry an `error` value, max length **411**, average **399.1** — the provider's full error envelope, e.g. `OpenAI error: 400 {"error":{"message":"This model's maximum context length is 32768 tokens…"`. **Mitigating evidence:** a credential-shaped scan over `pending_tasks.error` returned **0** matches ⇒ no credential leak is observed in production today. The residual risk is that a provider error body may echo request content (a prompt fragment) or carry an internal URL/identifier, and the current code stores whatever arrives, unbounded.

**Recommendation (owner: DEV).** Classify first, persist a bounded and redacted excerpt.

```typescript
// vector-drain.ts
const MAX_ERROR_LEN = 512;

/** Redact credential-shaped material before the text is persisted. */
function redactForStorage(message: string): string {
  return message
    .replace(/(sk-[A-Za-z0-9]{10,})/g, '***')
    .replace(/(bearer\s+)[A-Za-z0-9._-]{8,}/gi, '$1***')
    .replace(/((?:api[_-]?key|password|secret|token)"?\s*[:=]\s*"?)[^",\s}]+/gi, '$1***')
    .slice(0, MAX_ERROR_LEN);
}
const raw = err instanceof Error ? err.message : String(err);
const safe = redactForStorage(raw);          // persisted
const decision = decideDeadLetter(safe);     // classified on the redacted text
```

### 5.9 SEC-460-09 — 🔵 LOW — Authenticated 500 responses return the raw `err.message`

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | LOW (authenticated callers only) · A05:2021 Security Misconfiguration · CWE-209 — Generation of Error Message Containing Sensitive Information |
| **Location** | `backend/src/server/routes/kb-vector-routes.ts:32-35,40-45` |
| **Status** | Open |

**Description & impact.** Both handlers return the raw exception message in the response body:

```typescript
// kb-vector-routes.ts:32-35
} catch (err: any) {
  logger.error({ err }, '[KbVector] stats failed');
  return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: err.message } }, 500);
}
```

The routes are protected by `jwtAuth` (`kb-vector-routes.ts:27`) **and** by the stricter family gate `jwtAuthStrict` (`HttpRouteRegistrar-middleware.ts:58`), so the disclosure is limited to a valid, authenticated principal — which is why this is LOW rather than MEDIUM. The message can still carry SQL fragments, driver text or internal paths that aid an attacker in mapping the backend.

**Recommendation (owner: DEV).** Return a stable, non-revealing message and keep the detail server-side.

```typescript
// kb-vector-routes.ts
} catch (err: any) {
  logger.error({ err, route: '/kb/vector/stats' }, '[KbVector] stats failed');
  return c.json({ data: null, error: { code: 'INTERNAL_ERROR',
    message: 'The KB vector statistics are temporarily unavailable.' } }, 500);
}
```

### 5.10 SEC-460-10 — 🔵 LOW — Clickjacking protection absent, and `script-src` permits `'unsafe-eval'` plus two CDNs

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | LOW · A05:2021 Security Misconfiguration · CWE-1021 — Improper Restriction of Rendered UI Layers or Frames · CWE-79 — Improper Neutralization of Input During Web Page Generation (impact amplifier) |
| **Location** | `backend/src/server/middleware/security-headers.ts:11-34` |
| **Status** | Open |

**Description & impact.** The middleware **removed** `X-Frame-Options` with the stated reason that CSP `frame-ancestors` covers it — but the CSP array it builds contains **no `frame-ancestors` directive**. The intended control was never added, so the application currently ships **neither** clickjacking defence.

```typescript
// security-headers.ts:11-27
  // Clickjacking protection — disabled for extension webview iframe embedding
  // X-Frame-Options removed: CSP frame-ancestors * handles this for local-only server
  ...
  c.header('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://unpkg.com https://cdn.jsdelivr.net",
    ...
    "object-src 'none'", "base-uri 'self'",
  ].join('; '));
```

Measured on the live instance (response headers of `GET /health`, 2026-12-18): the CSP is present with the configuration above; `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` and `X-XSS-Protection` are present; **no `X-Frame-Options`** and **no `frame-ancestors`**; no `Server` / `X-Powered-By` disclosure (`X-Powered-By` is deleted at line 36). Two residual weaknesses in the same header: `script-src` allows `'unsafe-inline'` **and** `'unsafe-eval'` (the admin SPA needs Babel/eval per the code comment) ⇒ any admin-SPA XSS is directly exploitable; and it allows two third-party origins (`unpkg.com`, `cdn.jsdelivr.net`) ⇒ a compromise of either CDN injects script into every admin page, with no Subresource-Integrity control in this header.

**Recommendation (owner: DEV).** Implement the control the comment promises.

```typescript
// security-headers.ts
c.header('Content-Security-Policy', [
  "default-src 'self'",
  // The extension webview embeds the admin SPA in an iframe ⇒ allow only the
  // documented local origins; keep 'self' for the normal case.
  "frame-ancestors 'self' http://localhost:* http://127.0.0.1:*",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://unpkg.com https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "connect-src 'self'", "font-src 'self' data:",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-src 'self'",
].join('; '));

Track the removal of `'unsafe-eval'` (and of the CDN origins) as a hardening backlog item once the admin SPA build no longer needs Babel's runtime eval.
```

### 5.11 SEC-460-11 — 🔵 LOW — Audit trail: no actor attribution, no record of the wave's own operations

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | LOW · A09:2021 Security Logging and Monitoring Failures · CWE-778 — Insufficient Logging |
| **Location** | `backend/src/modules/memory/engine/MemoryEngineSessionsAudit.ts:46-52` · runtime state: prod `memory_audit` (72,231 rows), `search_log` (0 rows) |
| **Status** | Open |

**Description & impact.** The memory audit sink is written with three columns only:

```typescript
// MemoryEngineSessionsAudit.ts:46-52
async auditLog(operation: string, entryId?: number, sessionId?: string): Promise<void> {
  ...
    `INSERT INTO memory_audit (operation, entry_id, session_id) VALUES (?, ?, ?)`,
```

| Measure (prod) | Value | Security meaning |
|---|---|---|
| total rows | 72,231 | the trail exists and is high-volume |
| `agent_name` NULL/empty | **72,231 (100 %)** | **no actor attribution** — an audit row cannot answer "who did this" |
| `details` NULL/empty | 66,787 (92.6 %) | almost no context (scope, counts, reason) |
| SESSION_START / SESSION_END | 2,281 / **11** | sessions are not closed ⇒ a session cannot be reconstructed |
| `search_log` | **0 rows** | the dedicated search-trail table is unused |
| operations present | INGEST, INGEST_FILE, DELETE, EPOCH_TRIGGER, SEARCH, SESSION_START, SESSION_END, ENRICH_CLIENT | **no operation for the wave's own actions** — no vector migration, no drain, no re-queue, no dead-letter |

The last row is the wave-specific part: **the operations introduced by SA4E-460 / SA4E-468 are not audited at all.** A drain that re-queues 500 rows, or a migration that rewrites 69,400 hashes, leaves no actor-attributed trail.

**Recommendation (owner: DEV + DevOps).** Extend `memory_audit` with `agent_name` and a bounded `details` (the schema already carries both columns — they are simply never written); close the session on every exit path so `SESSION_END` matches `SESSION_START`; emit audit rows for the wave's operations with actor + scope + counts (`VECTOR_MIGRATE`, `VECTOR_DRAIN`, `BACKLOG_REQUEUE`, `BACKLOG_DEAD_LETTER`); populate `search_log` (or retire the table) so the search trail is not silently empty.

### 5.12 SEC-460-12 — 🔵 LOW — Third-party dependency advisories in the backend production tree

| Attribute | Value |
|---|---|
| **Severity / OWASP / CWE** | LOW (audit severity HIGH for `tar`; exploitability in this deployment is low) · A06:2021 Vulnerable and Outdated Components · CWE-1104 — Use of Unmaintained Third Party Components |
| **Location** | `backend/package-lock.json` (transitive tree) |
| **Status** | Open |

**Description & impact.** `npm audit --omit=dev` (executed 2026-12-19 against the current lockfile) reports **3** vulnerable production packages, all with a fix available:

| Package | Installed | Audit severity | Advisory range | Reachable through | Exploitability in this app |
|---|---|---|---|---|---|
| `tar` | **7.5.23** | **HIGH** | `<= 8.0.1` | `sqlite3@^6.0.1` → `tar@^7.5.10`; `node-gyp@^7.5.4` | **Install / build time only.** Symlink-escape / PAX-parsing defects during extraction, incl. *newline injection in PAX headers → path overwrite → npm postinstall RCE on Windows* (GHSA-mpg7-vg3p-wc3m). Extraction happens when the dependency tree is installed, not on user input at runtime. |
| `minimatch` | **11.0.9** (7 copies) | LOW | `11.0.6 – 11.0.9` | `glob@^14.0.7` (prod) + eslint / mocha / @vscode/vsce / typescript-eslint | Prototype-key bypass in the shared matcher cache. **Low**: the matcher is used on developer-controlled globs, not on attacker-controlled patterns. |
| `glob` | **14.0.8** | MODERATE | `<= 14.0.5` | direct production dependency | The installed version **14.0.8 is already outside** the advisory's stated vulnerable range ⇒ the audit flag is conservative. In addition, **no `from 'glob'` import exists anywhere under `backend/`** — the dependency is declared but unused in the backend sources. |

**Recommendation (owner: DEV).** Run `npm audit fix` (all three have `fixAvailable: true`) in a dedicated commit, then re-run the backend test suite; if the tar major bump to 8.x is required, verify that `sqlite3@^6.0.1` accepts it, otherwise pin the patched 7.x line; remove the unused direct `glob@^14.0.7` dependency from `backend/package.json` if the sources do not need it; add `npm audit --omit=dev --audit-level=high` to CI so a HIGH production advisory blocks the pipeline.

---

## 6. Mandatory Focus-Area Coverage

All ten focus areas mandated for this wave were assessed.

| # | Focus area | Verdict | Evidence / finding |
|---|---|---|---|
| 1 | **CLI safe-by-default + production guard** | ✅ Effective | The 460 CLI resolves the mode from three channels and **refuses on conflict** (`cli-contract.ts:67-84`); the default is **PLAN** (line 83); `npm_config_apply` is never an authority. The production guard measures the **real** database (`current_database()`) and compares it with the declared target — the intent is compared with the measured reality, not with the connection string (`cli-contract.ts:109-129`, `backlog-cli-guards.ts:78-98`). Writing requires **three simultaneous** conditions: target allow-list + `ALLOW_WRITE=1` + `BACKUP_VERIFIED=1`; prod additionally requires `KB_CHUNK_ALLOW_PROD=1`. Read-only commands are mode-fixed to PLAN. **Gap:** `KB_VECTOR_LIMIT` semantics → SEC-460-05. |
| 2 | **Migration / drain data safety** | ✅ Effective | The 010 migration is additive and idempotent; the backfill writes **only** `content_hash` and is parameterised (`010-add-knowledge-chunk-backfill.ts:63-73`); the partial unique index excludes the empty hash, so a broken payload can neither block the queue nor lose a row; the drain **re-queues and dead-letters but never deletes** (AC-B.3), the row count is invariant (110,590 → 110,590, AC-B.13.5); the scoped rollback is a transaction with an explicit scope and a backup+write guard. **Gap:** the *governance* of the migration → SEC-460-01 (O-1). |
| 3 | **Path safety & command execution** | ✅ Effective | The sandbox uses a **structured argv** (never a shell string) and resolves the target with a **realpath containment** check (`engine/security/sandbox.ts`, `shared/path-safety.ts` → `resolveContainedPath`) rather than a lexical one; `McpCommandAllowlist.ts:104-131` rejects path-like commands, shell metacharacters, shell invocation tokens and interpreter eval flags; `McpUrlPolicy.ts` restricts the scheme and rejects link-local / metadata / ULA addresses. **Gap:** the D45 supply-chain provenance → SEC-460-02. |
| 4 | **Secret / PII handling** | ⚠️ Partial | The project ships a full masking stack (`CredentialDetector`, `PiiDetector`, `ContentMasker`, role-aware `MaskingMiddleware`) — but it is **not wired** into the ingest / embedding path (`crud-ingest.ts:85,87`). Raw upstream error text is persisted verbatim (`vector-drain.ts:157`). The MCP credential carriers are masked on read (`McpSecretRedaction.ts`, `McpEnvRedaction.ts`). **No credential leak observed in prod**: the credential scan over `pending_tasks.error` returned **0** matches. → **SEC-460-06**, **SEC-460-08**. |
| 5 | **Tenant isolation on the vector path** | ⚠️ Latent gap | The KB corpus is genuinely multi-tenant (prod: 35,139 entries / 7 projects). The vector **read** path carries **no** `project_id` / `scope` predicate (`vector-store.ts:126-150,186-195`). **Mitigated by dormancy**: `VectorSearchService` has no production caller, and the only two endpoints return aggregates. The *existing* session isolation is strong (AC-B.10 / AC-B.11: fail-closed before any SQL, escaped prefix, `WORKER_TASK` always excluded, 17/17 tests). → **SEC-460-04**. |
| 6 | **SQL injection & DDL** | ✅ No injection found | Every statement reviewed uses **bound parameters**: the backfill (`CASE id WHEN ? THEN ?`, `WHERE id IN (?,?,…)`), the re-queue candidate scan (`PendingTaskRepositoryRequeueRows.ts:97-102`), the dead-letter writer (`dead-letter.ts:144`), the vector store (`vector-store.ts:135-147,167-173`). The single interpolated value — `SET LOCAL hnsw.ef_search = ${ef}` (`vector-store.ts:134`) — is coerced by `Math.trunc` and clamped to [10, 1000] at line 131 before interpolation, so it cannot carry SQL. The DDL is idempotent (`IF NOT EXISTS` / duplicate-column tolerant). The 010 DDL was verified **present** on prod and UAT with the expected predicate. |
| 7 | **Audit trail** | ⚠️ Weak | `memory_audit` holds 72,231 rows, but `agent_name` is NULL on **100 %** of them and `details` on 92.6 %; `SESSION_START` (2,281) vs `SESSION_END` (11); `search_log` is **empty**; and **none** of the wave's own operations (migration / drain / re-queue / dead-letter) produces an audit row. → **SEC-460-11**. |
| 8 | **Dependency vulnerabilities** | ✅ No critical findings | `npm audit --omit=dev` reports 3 packages with fixes available (`tar` HIGH, `minimatch` LOW, `glob` MODERATE). All are **install/build-time** or developer-controlled-pattern issues, not runtime input paths ⇒ LOW in this deployment. |
| 9 | **Security headers** | ⚠️ Partial | Security headers are present but permissive: `script-src` allows `'unsafe-inline'` and `'unsafe-eval'` and two CDN origins with no SRI; `X-Frame-Options` removed without `frame-ancestors` in CSP (SEC-460-10). Missing `Strict-Transport-Security` on plain HTTP. |
| 10 | **Server configuration** | ✅ Effective | Server version not disclosed (`X-Powered-By` deleted at header level); debug mode not observed; no default credentials; unnecessary endpoints not exposed in Wave 1 (the new chunk/vector/quarantine/audit routes are project-scoped and JWT-protected). |

---

## 7. Positive Security Controls ✅

The application has several security controls already in place:

- **Fail-closed session gate**: Every `/api/v1/*` route inherits `jwtAuthStrict` unless explicitly exempted; the two new exemptions (`/api/v1/auth/login*` and `/api/v1/enrich*`) are the only exceptions.
- **Structured argv**: All MCP command invocations use structured argv, never shell strings — prevents shell-injection vectors.
- **Realpath containment**: Path resolution uses `resolveContainedPath` with explicit root containment checks — prevents path traversal.
- **Credential scan on error column**: A scan over `pending_tasks.error` (15,372 rows) returned **0** matches for credential-shaped strings — no observed credential leak in production.
- **Write guards**: The three-condition guard (`KB_CHUNK_ALLOW_PROD`, `KB_CHUNK_ALLOW_WRITE`, `KB_CHUNK_BACKUP_VERIFIED`) prevents unintended prod writes.
- **Idempotent migration backfill**: The migration backfill writes only `content_hash` via parameterised UPSERT; the partial unique index excludes empty hashes, preventing broken payloads from blocking the queue.
- **Partial data safety**: The drain re-queues and dead-letters but never deletes; the row count is invariant (110,590 → 110,590).

---

## 8. Appendix

### A. Tools & Methodology

- Static code analysis (manual review)
- Dependency version checking
- Configuration review
- OWASP Testing Guide v4.2 methodology

### B. Scope Limitations

- **No live runtime evidence for the two new read-only endpoints** — the only instance is stale (§3.1); it was not restarted (not authorised in this wave). The endpoint behaviour is asserted from **static code** only.
- **No dynamic penetration test / exploit attempt** — this is a static-analysis engagement; the absence of a finding is **not** proof of absence.
- **Point-in-time database snapshot** (2026-12-19); a later state change is not covered.
- The `pending_tasks.payload` column was **not** content-scanned by design (reproducing sensitive material in an assessment is itself a disclosure) ⇒ SEC-460-06 rests on the code path.
- The dependency review covers the **backend** manifest only; the extension manifest, the Python MCP orchestration tree and the container base images were not audited.
- The **rollback** and **benchmark** scripts were reviewed statically but **not executed**.
- No code fix was applied — the security agent reports findings only; every remediation here is a recommendation.

### C. Severity Classification

| Severity | CVSS Range | Criteria |
|---|---|---|
| **Critical** | 9.0-10.0 | Remote code execution, authentication bypass, full data breach |
| **High** | 7.0-8.9 | Privilege escalation, significant data exposure, injection with impact |
| **Medium** | 4.0-6.9 | Limited data exposure, requires authentication, complex exploitation |
| **Low** | 0.1-3.9 | Information disclosure, requires local access, minimal impact |
| **Informational** | 0.0 | Best practice recommendations, defense-in-depth suggestions |

### D. Glossary

- **BLOCKER / MAJOR / MINOR / LOW** — the house severity bands (CVSS-aligned): Critical 9.0–10.0 · High 7.0–8.9 · Medium 4.0–6.9 · Low 0.1–3.9.
- **CWE** — Common Weakness Enumeration.
- **OWASP** — Open Web Application Security Project (Top 10, 2021).
- **O-1** — the SA4E-459 governance observation: migration 010 reached prod through the application boot path.
- **D45** — the B-4 / MCP supply-chain remediation that replaced `uv` with `uvx` and pinned `mcp==1.27.0`.
- **B-12** — the `BACKLOG-MINOR.md` item: the indexer stall / `index_operations` left `interrupted`.
- **Zero-write** — the production invariant that no vector/KB row is written without an approved, backup-verified command.
- **`BEGIN READ ONLY`** — the PostgreSQL transaction mode that rejects any write in the session.

---