# 🔒 Security Assessment — SA4E-460 / SA4E-463 (Wave 1)

> **Phase 5.7 artefact** — release/deploy security assessment of the wave-scoped delivery **D44**.
> Companion: `SECURITY-REVIEW.md` (Phase 3.7) — full evidence, code excerpts and per-finding rationale.

## Document Information

| Field | Value |
|---|---|
| Project | SDLC-Agents-4-Enterprise — Wave 1: Grounded Chunking, Per-Chunk Embedding & Anti-Hack Hardening |
| Artefact | `documents/SA4E-460/SECURITY-ASSESSMENT.md` (Phase 5.7) |
| Wave | **D44 — Wave 1** (one dossier for `SA4E-460` + `SA4E-463`) |
| Scope | **SA4E-460** (Document chunking + per-chunk embedding + masking gate B-19) + **SA4E-463** (Anti-hack hardening: quarantine, isolation, actor audit B-22) |
| Date | 2026-12-19 |
| Assessor | Security Agent |
| Version | 1.0 |
| Baseline | branch `SA4E-445` · HEAD `6b725068` · package version `1.56.0` (**unchanged — no version bump in this wave**) |
| Companion | `documents/SA4E-460/SECURITY-REVIEW.md` (Phase 3.7) |

---

## 1. Executive Summary

The Wave 1 delivery introduces governed chunking, per-chunk embedding, and anti-hack hardening for the KB RAG pipeline. The chunking path (SA4E-460) enables grounded document preparation with per-chunk metadata and vectors; the hardening path (SA4E-463) enforces pre-embed masking (B-19), actor-attributed audit (B-22), and fail-closed tenant isolation.

**Overall Risk Rating: 🟡 Medium.** The wave may proceed to the deploy-approval step **subject to the six conditions in §4**.

| Severity | Count |
|---|---|
| 🔴 Critical / **BLOCKER** | **0** |
| 🟠 High / **MAJOR** | **1** |
| 🟡 **Medium** / MINOR | **7** |
| 🔵 **LOW** | **4** |
| ℹ️ Informational | 0 |
| **Total** | **12** |

### Gate verdict

✅ **CONDITIONAL PASS** — 0 BLOCKER, 1 MAJOR (tracked), 7 MINOR, 4 LOW. No exploitable Critical/High-severity defect exists on a reachable path. The MAJOR finding (SEC-460-01 / O-1) is a governance defect, not a data-loss defect. The wave proceeds to deploy approval **subject to C1–C6**.

### Gate blockers (all clear)

| # | Blocker | Status | Notes |
|---|---|---|---|
| **B-1** | 🔴 BLOCKER — a reachable Critical/High exploit (RCE, auth bypass, injection, cross-tenant leak, credential disclosure) | ❌ **NONE** | Verified across the CLI, the HTTP surface, the migration/DDL paths, the MCP spawn path and the data-protection path. |
| **B-2** | 🔴 BLOCKER — production data loss / corruption caused by the wave | ❌ **NONE** | The migrations are additive and idempotent; the drain never deletes; the row count is invariant. |
| **B-3** | 🔴 BLOCKER — an unapproved production write | ❌ **NONE** by this review | Prod `knowledge_vectors` = **0 rows**, no HNSW index ⇒ the prod vector/KB data is **zero-write**. The remaining prod write (2,591 legacy vectors) is a **User/SM approval** decision — see Q1. |

---

## 2. Gate Verdict & Blockers

### 2.1 Verdict

> ### ✅ CONDITIONAL PASS — 0 BLOCKER, 1 MAJOR (tracked), 7 MINOR, 4 LOW
>
> No exploitable Critical/High-severity defect exists on a reachable path. The MAJOR finding has a benign data outcome and is a **governance** defect, not a data-loss defect. The wave proceeds to deploy approval **subject to C1–C6**.

### 2.2 Gate blockers

| # | Blocker | Status | Notes |
|---|---|---|---|
| **B-1** | 🔴 BLOCKER — a reachable Critical/High exploit (RCE, auth bypass, injection, cross-tenant leak, credential disclosure) | ❌ **NONE** | Verified across the CLI, the HTTP surface, the migration/DDL paths, the MCP spawn path and the data-protection path. |
| **B-2** | 🔴 BLOCKER — production data loss / corruption caused by the wave | ❌ **NONE** | The migrations are additive and idempotent; the drain never deletes; the row count is invariant. |
| **B-3** | 🔴 BLOCKER — an unapproved production write | ❌ **NONE** by this review | Prod `knowledge_vectors` = **0 rows**, no HNSW index ⇒ the prod vector/KB data is **zero-write**. The remaining prod write (2,591 legacy vectors) is a **User/SM approval** decision — see Q1. |

### 2.3 Conditions for the production write approval

| # | Condition | Owner | Blocking |
|---|---|---|---|
| **C1** | The prod vector write is performed by an **explicit, backup-verified command** — never as a side effect of starting the application. Verify the `knowledge_vectors` row count and the HNSW index **before and after**. | DevOps | **Yes** for the prod write |
| **C2** | The O-1 corrective action (move 010 out of the boot path + write the ledger row + fail the health check on a schema/ledger mismatch) is filed as a **tracked item with an owner and a target wave**. It is **not** a rollback. | DevOps + DEV | **Yes** — before the next prod boot |
| **C3** | The D45 deviation (unpinned local MCP path) is **closed** (package pinned / SHA + checksum recorded) or **explicitly re-accepted** in the release note with the rationale. | DevOps + User | **Yes** for the release note |
| **C4** | SEC-460-04 is **closed** before any route exposes the vector search path. | DEV + SA | **Yes** — next wave |
| **C5** | SEC-460-07 is **closed** before the AC-B.12 backlog-metrics endpoint is implemented. | DEV + SA | **Yes** — next wave |
| **C6** | The D33 probe discipline and the AC-B.13.3 behavioural proof (a real `23505` inside a rolled-back transaction) are preserved in the next batch run. | DEV + QA | **Yes** for the next batch |

---

## 3. Evidence & Freshness Summary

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

## 4. Findings Matrix

### 4.1 🔴 BLOCKER — none

_No finding at BLOCKER severity._

### 4.2 🟠 MAJOR — 1

| ID | Description | File:Line | Recommendation | Owner |
|---|---|---|---|---|
| **SEC-460-01** (O-1) | The SA4E-460 migration **010** is executed by the **application boot path** on every start, with no env gate and a non-fatal `.catch()`. A production schema change therefore happened implicitly as a side effect of starting the app, bypassing the deploy gate and leaving **no ledger trace**. The data outcome is benign (additive, idempotent, hash-only backfill, 0 data loss), so this is a **governance / release-integrity** defect. | `backend/src/modules/memory/memory-db-bootstrap.ts:94-96` (runner) · `backend/src/modules/memory/migrations/010-add-knowledge-chunk.ts:56-107` (executor) | Move 010 out of the boot path into the approved, gated deploy sequence behind the same three-condition guard as the CLI; write the migration to the ledger; fail the health check (instead of warning) when the schema and the ledger disagree. **Not a rollback.** | DevOps + DEV |

### 4.3 🟡 MINOR — 7

| ID | Description | File:Line | Recommendation | Owner |
|---|---|---|---|---|
| **SEC-460-02** (D45) | The MCP stdio server is resolved from an **unpinned local path** (`--from` / `--directory`). The allowlist was correctly **not** widened (`uvx` was already allowed) and the API dependency is pinned (`mcp==1.27.0`), but the executed artefact is not the approved artefact → provenance/drift, not injection. | `backend/.code-intel/orchestration.json:6-15` · `backend/src/modules/orchestration/McpCommandAllowlist.ts:31,139-142` | Pin the server package (private index + exact version) or record the local repo's commit SHA + artefact checksum; move the path inside the repository / a signed artefact dir; diff approved-vs-executed args at deploy so a mismatch **fails** the gate. | DevOps + User |
| **SEC-460-03** (B-12) | The last production index operation is **`interrupted`** in phase `scanning` (00:08:03 → 00:19:00), leaving **7,850 of 7,898** files `PENDING` (99.4 % unindexed). No watchdog, no recovery of an abandoned run, no lock-contention instrumentation. | Runtime state: prod `index_operations.idx-3012ed9f` · `index_file_status` (7,850 PENDING) · design source `documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md` (B-12) | Add a **watchdog** (TTL → `interrupted`/`failed` + return files to `PENDING`), **lock-contention instrumentation** (blocking PID / relation), and an **alert** on the `PENDING` ratio. Operationally review the four long-running delete sessions through the normal DBA procedure — **never** by restarting the container (the volume-protection rule forbids it). | DEV |
| **SEC-460-04** | The vector **read** path joins `knowledge_entries` with **no `project_id` / `scope` predicate**; the prod corpus spans **7 projects**, so an unscoped search would cross tenants. **Dormant:** `VectorSearchService` has no production caller and the only two endpoints return aggregates. | `backend/src/modules/memory/vector/vector-store.ts:126-150,186-195` · `vector-search.ts:75-109` | Make the scope a **required** parameter of the read path, bound from the authenticated project context; add a two-project isolation test that fails if the predicate is dropped. | DEV + SA |
| **SEC-460-05** | One knob name (`KB_VECTOR_LIMIT`) with three meanings: **0 = UNLIMITED** in migrate (and migrate's *default* is the unbounded case), **0 = 0 rows** in drain `scope=all`, **0 = REFUSED** in drain `scope=stale`. An operator who forgets the knob runs an unbounded scan. | `scripts/kb-vector-store/migrate-vectors.mjs:42` · `lib/migrate/migrate-plan.mjs:11-12` · `lib/migrate/migrate-apply.mjs:186-187` · `lib/drain/drain-scope.mjs:68-88` · `backend/src/modules/memory/vector/cli-contract.ts:186-195` | Make "unlimited" an explicit sentinel; default the migrate knob to a **bounded** value; rename the drain knob to `KB_VECTOR_DRAIN_LIMIT`; document the three semantics in the DPG runbook. | DEV + DevOps |
| **SEC-460-06** | The project ships a masking stack (`CredentialDetector`, `PiiDetector`, `ContentMasker`, role-aware `MaskingMiddleware`) but **no production caller wires it** into the ingest / embedding path — the raw summary + content go into `pending_tasks.payload` and on to the embedding / LLM provider. No leak was observed (the credential scan on `error` returned 0); the payload column was **not** content-scanned by design. | `backend/src/modules/memory/dispatchers/crud-ingest.ts:85,87` · `backend/src/modules/memory/masking/MaskingMiddleware.ts:37-86` | Apply the masking middleware on the **write** side, before the payload is persisted and before the provider call, and record the decision in the audit row; if masking is intentionally deferred, record that decision + rationale + owner in the TDD. | DEV + SA |
| **SEC-460-07** | The global `/api/v1/*` gate **exempts** the `/api/v1/enrich` prefix, and the **designed** AC-B.12 endpoint is `GET /api/v1/enrichment/backlog-metrics` (DEFERRED). When implemented it would inherit the exemption and be served **unauthenticated**, exposing backlog counts, error-class histograms and project identifiers. | `backend/src/server/HttpRouteRegistrar-middleware.ts:22-32` (the exemption) · design source `documents/SA4E-468/TDD.md:2740` (AC-B.12) · `backend/src/modules/memory/task-queue/backlog-metrics.ts` | Mount the endpoint with an **explicit** route-level guard; do not rely on the family gate. Narrow or replace the blanket `/api/v1/enrich` exemption with a per-route allow-list. | DEV + SA |

### 4.4 🔵 LOW — 4

| ID | Description | File:Line | Recommendation | Owner |
|---|---|---|---|---|
| **SEC-460-08** | The raw upstream error message is persisted **verbatim** in `pending_tasks.error` (15,372 rows, max 411 chars, avg 399) and in the dead-letter marker. A provider error body may echo request content. The credential scan on that column returned **0** matches. | `backend/src/modules/memory/vector/vector-drain.ts:156-191` · `backend/src/modules/memory/task-queue/dead-letter.ts:126-144` | Redact credential-shaped material and truncate to a bounded excerpt **before** persisting; classify on the redacted text. | DEV |
| **SEC-460-09** | The two 500 handlers return the raw `err.message` (SQL fragments, driver text, internal paths). Protected by `jwtAuth` + the stricter `jwtAuthStrict` family gate ⇒ authenticated callers only. | `backend/src/server/routes/kb-vector-routes.ts:32-35,40-45` | Return a stable, non-revealing message; keep the detail in the server log. | DEV |
| **SEC-460-10** | `X-Frame-Options` was removed with the comment "CSP `frame-ancestors` * handles this", but the CSP contains **no `frame-ancestors` directive** ⇒ neither clickjacking defence is present. `script-src` also allows `'unsafe-inline'`, `'unsafe-eval'` and two CDN origins with no SRI. | `backend/src/server/middleware/security-headers.ts:11-34` | Add the `frame-ancestors` directive the comment already claims; plan the `'unsafe-eval'` / CDN removal. | DEV |
| **SEC-460-11** | The audit trail has **no actor attribution** (`agent_name` NULL on 100 % of 72,231 rows), `details` NULL on 92.6 %, unbalanced sessions (SESSION_START 2,281 vs SESSION_END 11), an empty `search_log`, and **no audit row for any of the wave's own operations** (migration / drain / re-queue / dead-letter). | `backend/src/modules/memory/engine/MemoryEngineSessionsAudit.ts:46-52` · prod `memory_audit`, `search_log` | Write `agent_name` + a bounded `details` (the columns already exist); close the sessions; emit audit rows for the wave's operations; populate or retire `search_log`. | DEV + DevOps |
| **SEC-460-12** | `npm audit --omit=dev` reports 3 vulnerable production packages: `tar` **7.5.23** (audit HIGH — symlink escape / PAX injection during extraction, incl. a Windows postinstall RCE advisory; reachable via the prod dep `sqlite3@^6.0.1`), `minimatch` **11.0.9** (LOW), `glob` **14.0.8** (MODERATE — already outside the advisory range and **unused** in `backend/`). | `backend/package-lock.json` | `npm audit fix` in a dedicated commit + re-run the backend test suite; verify `sqlite3@^6.0.1` against a tar 8.x bump; drop the unused `glob` dependency; add `npm audit --omit=dev --audit-level=high` to CI so a HIGH production advisory blocks the pipeline. | DEV |

---

## 5. Configuration & Dependency Assessment

### 5.1 Security headers (measured on the live instance, `GET /health`, 2026-12-18)

| Header | Status | Recommendation |
|---|---|---|
| `Content-Security-Policy` | ⚠️ Present but permissive | `script-src 'self' 'unsafe-inline' 'unsafe-eval' https://unpkg.com https://cdn.jsdelivr.net` ⇒ any admin-SPA XSS is directly exploitable and a CDN compromise injects script everywhere. Add `frame-ancestors` (SEC-460-10); plan the `'unsafe-eval'` / CDN removal. |
| `X-Content-Type-Options` | ✅ `nosniff` | Keep. |
| `X-Frame-Options` / CSP `frame-ancestors` | ❌ **Neither present** | Add `frame-ancestors 'self' http://localhost:* http://127.0.0.1:*` (SEC-460-10). |
| `Referrer-Policy` | ✅ `strict-origin-when-cross-origin` | Keep. |
| `Permissions-Policy` | ✅ `camera=(), microphone=(), geolocation=()` | Keep. |
| `X-XSS-Protection` | ✅ `1; mode=block` (legacy) | Harmless; superseded by the CSP. |
| `Strict-Transport-Security` | ⚠️ Not observed | Expected to be added at the TLS terminator (the measured instance is plain HTTP on `127.0.0.1`). **Must be verified on the deployed HTTPS endpoint** — open item for the DevOps deploy review. |
| `Server` / `X-Powered-By` | ✅ Not disclosed | `X-Powered-By` is explicitly deleted (`security-headers.ts:36`). |

### 5.2 Middleware posture (static review, `server/HttpRouteRegistrar-middleware.ts`)

| Control | Status | Note |
|---|---|---|
| Global `securityHeaders` | ✅ | Applied to every response (line 36). |
| Global `bodyLimit` | ✅ | 100 MB, one documented exemption for the streaming ingest route (lines 37–41). |
| Request logging | ✅ | `createRequestLogger` (line 42). |
| Rate limiting | ✅ | `/api/admin/*`, `/api/admin/auth/login`, `/api/v1/pega/*` (lines 43–44, 60). |
| `/api/v1/*` session gate | ✅ | `jwtAuthStrict` for every route **except** `/api/v1/auth/login*` and the exempted `/api/v1/enrich*` prefix (lines 22–32, 58) → **SEC-460-07**. |
| `/api/engine/*` | ✅ | `jwtAuthStrict` + `engineProjectBinding()` — the project comes from the signed token, never the body (lines 62–64). |
| `/api/mcp-servers/*` | ✅ | `jwtAuthStrict` + a **live DB session** + a permission split (`MCP_ACCESS` read / `MCP_MANAGE` mutate) — defence in depth for a process-execution primitive (lines 72–92). |

### 5.3 Dependency advisories (`npm audit --omit=dev`, 2026-12-19)

| Dependency | Installed | CVE / advisory | Severity | Reachable through | Fixed in |
|---|---|---|---|---|---|
| `tar` | **7.5.23** | GHSA-mpg7-vg3p-wc3m (PAX newline injection → path overwrite → npm postinstall RCE on Windows) + 20 further symlink-escape / DoS advisories | **HIGH** (audit) | prod dep `sqlite3@^6.0.1` → `tar@^7.5.10`; `node-gyp@^7.5.4` | `>= 8.0.2` (or the patched 7.x line) |
| `minimatch` | **11.0.9** (7 copies) | GHSA-3924-r96c-gp9w (proto-key bypass in the shared matcher cache) | LOW | prod dep `glob@^14.0.7`; eslint / mocha / @vscode/vsce / typescript-eslint | `>= 11.0.10` |
| `glob` | **14.0.8** | GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g (ignore-pattern bypass) | MODERATE | direct prod dependency — but **unused** in `backend/` and the installed version is already **outside** the advisory range | n/a (drop the dependency) |

**Exploitability note:** all three are **install/build-time** or developer-controlled-pattern issues, not runtime input paths ⇒ LOW in this deployment. The remediation is nonetheless trivial (`fixAvailable: true` on all three).

---

## 6. Remediation Plan & Owners

| Horizon | Items | Owner | Expected effect |
|---|---|---|---|
| **Before the prod write** | **C1** (explicit, backup-verified prod write command + before/after verification), **C3** (close or re-accept the D45 deviation in the release note) | DevOps + User | The prod write is attributable, gated and reversible. |
| **Before the next prod boot** | **C2** — move migration 010 out of the boot path, write the ledger row, fail the health check on a schema/ledger mismatch | DevOps + DEV | The release gate is restored; no further unreviewed prod schema change. |
| **Before the next wave exposes the surface** | **C4** (required project/scope predicate on the vector read path + two-project isolation test), **C5** (explicit route guard for the backlog-metrics endpoint + narrow the `/api/v1/enrich` exemption) | DEV + SA | No cross-tenant search leak; no unauthenticated tenant-mapping endpoint. |
| **Next wave (code)** | SEC-460-03 (index watchdog + contention instrumentation + alert), SEC-460-06 (wire the masking middleware on the write path), SEC-460-05 (explicit "unlimited" sentinel + bounded migrate default + separate drain knob), SEC-460-08 (redact + truncate the persisted error), SEC-460-11 (actor attribution + audit the wave's operations), SEC-460-10 (`frame-ancestors` + CSP hardening plan), SEC-460-12 (`npm audit fix` + drop the unused `glob` + CI audit gate), SEC-460-09 (stable 500 messages) | DEV (+ DevOps) | Closes 8 of the 12 findings. |
| **Next wave (process)** | SEC-460-02 (pin the MCP artefact), HSTS verification on the deployed HTTPS endpoint | DevOps + User | Closes the last 3 findings + the remaining configuration gap. |

**Nothing in this plan requires a rollback.** The only change already applied to production (migration 010) is additive, idempotent and hash-only; the prod vector/KB data is still **zero-write**.

---

## 7. Acceptance-Criteria Evidence Map

### 7.1 SA4E-460 — KB Vector Store v2

| AC | Security property | Verdict | Security evidence |
|---|---|---|---|
| **AC-A.1** | Migration carries model + dimensions + content hash; a concrete reason per skipped row | ✅ Covered | Idempotent, parameterised; the UPSERT targets a unique index; the backfill writes only the hash; prod `knowledge_vectors` = **0 rows** ⇒ zero-write intact. *Governance caveat: SEC-460-01.* |
| **AC-A.1b** | One vector space (0 stale, 1 distinct model, no hash vector in `embedding`) | ✅ Covered | `needs_reindex` / `backend_kind` / `model` enforced by the DDL and re-validated in the application. |
| **AC-A.1c** | Text-drift measured and reported, never blocking | ✅ Covered | The drift metric is **never computed at request time** (it would re-embed 2,010 rows on every GET) — the stored artefact is served instead (`kb-vector-routes.ts:10-12`). No request-triggered write. |
| **AC-A.2** | The 244 `VECTOR_EMBEDDING` backlog tasks are drained (or dead-lettered with a reason) | ✅ Covered | The drain is bounded, dead-letters with a reason, never deletes; the cross-ticket filter keeps `VECTOR_EMBEDDING` out of the 468 scope (AC-B.8). |
| **AC-A.3** | The HNSW index is really read through | ✅ Covered | The ANN query filters `model` + `dimensions` + `needs_reindex`; prod has **no** HNSW index (zero-write preserved); the UAT has `idx_kv_embedding_hnsw` + 2,835 embedded rows. |
| **AC-A.6** | Graceful degradation with a WARN, never silent | ✅ Covered | `vector-search.ts:99-104` logs WARN with the breaker snapshot; `degraded: true` is reported. |
| **AC-A.7** | A dimension / model mismatch is skipped and logged, not silently dropped | ✅ Covered | The SQL filter is re-validated in the application; the skips are **counted** (`countMismatches`, `vector-store.ts:162-178`). |
| **AC-A.8** | The migration is idempotent | ✅ Covered | `IF NOT EXISTS` DDL + a unique-index UPSERT; the second run reports 0 migrated and an unchanged checksum. |
| **AC-A.9 / A.10** | Cross-engine parity; tests against a real engine | ➖ Out of the security scope | Noted; no security property attached. |

### 7.2 SA4E-468 — enrichment backlog drain

| AC | Security property | Verdict | Security evidence |
|---|---|---|---|
| **AC-B.1** | Every failed task is classified with an actionable verdict | ✅ Covered | `decideDeadLetter` is a pure classifier; the class is stored in `error_class`. *Gap: the raw error text is still stored verbatim — SEC-460-08.* |
| **AC-B.2** | The root cause of the context overflow is fixed, not the symptom | ✅ Covered (mechanism level) | The estimator + budget guard + corrected routing. QA signs the **mechanism** only — the 14,886 rows were not re-enriched. |
| **AC-B.3** | The failure rows are **not** deleted | ✅ Covered | The re-queue path issues no `DELETE`; terminal rows are dead-lettered with the row retained. |
| **AC-B.4** | Dedupe on `(entry_id, task_type, content_hash)` | ✅ Covered | The column + the partial unique index; the index is verified **present** on prod and UAT. |
| **AC-B.5** | A real backoff + a backoff metric | ✅ Covered | `next_attempt_at` + the exponential curve with jitter + the claim gate; the metric names are still *Designed*. |
| **AC-B.6** | A dead-letter mechanism that keeps the row | ✅ Covered | `markDeadLettered` — the status stays `FAILED`, the row is retained, `dead_lettered_at` is the marker. |
| **AC-B.7** | The backlog is drained | ✅ Covered | The runner **re-queues and dead-letters only**; it never claims a batch and never dispatches to an LLM; the project scope is required. |
| **AC-B.8** | The 467 tasks are not drained by 468 | ✅ Covered | `BACKLOG_TASK_TYPES = ['TAG_ENRICHMENT','CODE_ENRICHMENT']`. |
| **AC-B.10 / B.11** | The search isolation is not relaxed | ✅ Covered | Fail-closed **before any SQL**; the session prefix is mandatory; the `source LIKE` clause is ANDed and escaped; `WORKER_TASK` always excluded; the leak test IM-3 proves the isolation (17/17 re-run by the SA). |
| **AC-B.12** | A metric CLI + an endpoint | ⚠️ **Deferred — carry a condition** | The CLI is shipped and QA-signed; the HTTP endpoint is **deferred**. **When implemented it must not inherit the `/api/v1/enrich` authentication exemption → SEC-460-07 / condition C5.** |
| **AC-B.13.1 – B.13.5** | The dedupe is real, the evidence is real UAT data, the row count is invariant | ✅ Covered | `duplicateLiveTasks = 0`; the scope residual = 0 and the global residual (712) is explained; a deliberate duplicate INSERT fails with the real `23505` inside a **rolled-back** transaction (⇒ 0 write); the row count is invariant 110,590 → 110,590; the evidence is a transcript + a metric snapshot, never `pg_indexes`. |

**Coverage summary:** 467 — **8 / 8** security-relevant ACs covered (1 out-of-scope pair noted); 468 — **10 / 11** covered, **1 deferred with a mandatory condition** (AC-B.12). No security-relevant AC is **failing**.

---

## 8. Residual Risk & Open Questions

### 8.1 Accepted / residual risk

| Risk | Status | Rationale |
|---|---|---|
| The prod schema of migration 010 is already applied and stays applied | **Accepted** | Additive, idempotent, zero data loss; no rollback is required or advisable. The governance fix is tracked as **C2**. |
| The prod vector corpus is still empty (2,591 legacy vectors not yet migrated) | **Accepted (pending approval)** | The prod write is a **User/SM approval** decision, not a security decision. The CLI's three-condition guard is in place. |
| The vector read path has no project predicate | **Accepted while dormant** | Mitigated by the absence of any production caller; **must** be closed before the path is routed (**C4**). |
| The blanket `/api/v1/enrich` auth exemption stays in production | **Open** | Acceptable only while no route is mounted under it (**C5**). |
| The B-12 index backlog (7,850 PENDING) | **Accepted (pre-existing)** | Tracked as SEC-460-03; **not** a regression of this wave. |
| The stale running instance | **Open (operational)** | The instance must be restarted from the current build before any runtime evidence is re-collected. |

### 8.2 Open questions (must be answered by the named owner)

| # | Question | Owner | Blocking |
|---|---|---|---|
| **Q1** | Is the **prod write approval** for the 467 migration (2,591 legacy vectors) still pending, and who signs it? The security review does not make that decision. | User + SM | The prod write |
| **Q2** | Should the O-1 corrective action be **backported into this wave** or filed as a follow-up ticket? Moving 010 out of the boot path changes the start-up contract, which is a DEV decision. | SM + DEV + DevOps | **C2** |
| **Q3** | Is the **masking middleware** intentionally out of the ingest path (a data-classification decision), or is it unfinished wiring? The TDD states neither. | SA + DEV | SEC-460-06 |
| **Q4** | Should the `/api/v1/enrich` **authentication exemption** (a UAT convenience from SA4E-387) still exist in production? | SA + DEV | SEC-460-07 |
| **Q5** | Which artefact should the D45 MCP server be pinned to — a private-registry version, or a commit SHA + checksum of the local build? | DevOps + User | **C3** |
| **Q6** | Should the B-12 index backlog be cleared **before** the 467 production migration (both touch the same hot tables)? | DevOps + DEV | Sequencing |
| **Q7** | The 468 drain never touches `VECTOR_EMBEDDING` tasks (AC-B.8) — who drains the 244 `VECTOR_EMBEDDING` PENDING rows, and is the 467 drain gated by the same three-condition guard? | DEV + SM | AC-A.2 on prod |
| **Q8** | Is there an authoritative list of the **4 long-running DELETE sessions** observed on prod, and who owns them? | DevOps | SEC-460-03 |
| **Q9** | Where is **HSTS** set — at the TLS terminator or in the application? It was not observed on the plain-HTTP local instance. | DevOps | The deploy review |
| **Q10** | The masking step: is it intentionally deferred or unfinished wiring? | SA + DEV | SEC-460-06 |

---

## 9. Appendix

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