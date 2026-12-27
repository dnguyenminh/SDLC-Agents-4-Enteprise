# 🔒 Security Assessment — SA4E-467 / SA4E-468 (Wave 0′)

> **Phase 5.7 artefact** — release/deploy security assessment of the wave-scoped delivery **D44**.
> Companion: `SECURITY-REVIEW.md` (Phase 3.7) — full evidence, code excerpts and per-finding rationale.

## Document Information

| Field | Value |
|---|---|
| Project | SDLC-Agents-4-Enterprise — KB Vector Store v2 + KB enrichment backlog drain |
| Artefact | `documents/SA4E-467/SECURITY-ASSESSMENT.md` (Phase 5.7) |
| Wave | **D44 — Wave 0′** (one dossier for two tickets) |
| Scope | **SA4E-467** (KB Vector Store v2) + **SA4E-468** (enrichment backlog drain) |
| Date | 2026-12-18 |
| Assessor | Security Agent |
| Version | 1.0 |
| Baseline | branch `SA4E-445` · HEAD `78ad4aaf` · package version `1.56.0` (**unchanged — no version bump in this wave**) |
| Companion | `documents/SA4E-467/SECURITY-REVIEW.md` (Phase 3.7) |

---

## 1. Executive Summary

The Wave 0′ delivery introduces a **pgvector/HNSW vector store** with a migration CLI (SA4E-467) and a **bounded enrichment backlog drain** with a backoff / dead-letter / re-queue CLI (SA4E-468). Both surfaces are **read-only by default**, **project-scoped**, and guarded by a three-condition write contract that measures the **real** target database rather than trusting a connection string. The migration is **additive, idempotent and fully parameterised**; the drain **re-queues and dead-letters but never deletes**; the dedupe is proven by a *behavioural* test (a real PostgreSQL `23505` inside a rolled-back transaction) rather than by a catalogue row. No SQL injection, no command-injection path, no unauthenticated data exposure and no credential disclosure was found on any reachable path.

Twelve findings were raised: **0 BLOCKER, 1 MAJOR, 6 MINOR, 5 LOW**. The single MAJOR (**SEC-467-01 / O-1**) is a **release-governance** defect, not a data-loss defect: the migration 009 schema change reached production as a *side effect of starting the application* (`memory-db-bootstrap.ts:94-96`), bypassing both the deploy gate and the migration ledger. The data outcome was benign — the backfill writes only `content_hash`, the partial unique index excludes the empty hash, and 69,400 rows were hashed with **zero** change to `status`, `retry_count`, `payload` or `completed_at`. Two of the three wave-specific deviations (D45, B-12) are confirmed as **MINOR**: the MCP fix correctly did **not** widen the executable allowlist (residual: an unpinned local `--from` path), and the indexer stall is a genuine availability issue but **pre-existing** and not a regression of this wave.

**Overall Risk Rating: 🟡 Medium.** The wave may proceed to the deploy-approval step **subject to the six conditions in §4**.

| Severity | Count |
|---|---|
| 🔴 Critical / **BLOCKER** | **0** |
| 🟠 High / **MAJOR** | **1** |
| 🟡 Medium / **MINOR** | **6** |
| 🔵 **LOW** | **5** |
| ℹ️ Informational | 0 |
| **Total** | **12** |

---

## 2. Gate Verdict & Blockers

### 2.1 Verdict

> ### ✅ CONDITIONAL PASS — 0 BLOCKER, 1 MAJOR (tracked), 6 MINOR, 5 LOW
>
> No exploitable Critical/High-severity defect exists on a reachable path. The MAJOR finding has a benign data outcome and is a **governance** defect, not a data-loss defect. The wave proceeds to deploy approval **subject to C1–C6**.

### 2.2 Gate blockers

| # | Blocker | Status | Notes |
|---|---|---|---|
| **B-1** | 🔴 BLOCKER — a reachable Critical/High exploit (RCE, auth bypass, injection, cross-tenant leak, credential disclosure) | ❌ **NONE** | Verified across the CLI, the HTTP surface, the migration/DDL paths, the MCP spawn path and the data-protection path. |
| **B-2** | 🔴 BLOCKER — production data loss / corruption caused by the wave | ❌ **NONE** | The migration is additive and idempotent; the backfill writes only `content_hash`; the drain never deletes; the row count is invariant. |
| **B-3** | 🔴 BLOCKER — an unapproved production write | ❌ **NONE** by this review | Prod `knowledge_vectors` = **0 rows**, no HNSW index ⇒ the prod vector/KB data is **zero-write**. The remaining prod write (2,591 legacy vectors) is a **User/SM approval** decision — see Q1. |
| **B-4** | 🟠 MAJOR — the deploy gate / migration ledger bypass (SEC-467-01, O-1) | ⚠️ **TRACKED, not blocking** | Must be filed as a tracked item with an owner and a target wave before the next prod boot (**C2**). **Not a rollback**: additive, idempotent, zero data loss. |
| **B-5** | ⚠️ Missing live runtime evidence for the two new read-only endpoints | ⚠️ **EVIDENCE GAP, not a blocker** | The only running instance is stale (§3). The endpoints are read-only and JWT-protected; behaviour is statically verified. |
| **B-6** | ⚠️ B-12 index backlog (7,850 PENDING) | ⚠️ **PRE-EXISTING, not a blocker** | The interrupted operation started 2026-12-18 00:08, before this wave's artefacts ⇒ not a regression of SA4E-467 / SA4E-468. Tracked as SEC-467-03. |

### 2.3 Conditions for the production write approval

| # | Condition | Owner | Blocking |
|---|---|---|---|
| **C1** | The prod vector write is performed by an **explicit, backup-verified command** — never as a side effect of starting the application. Verify the `knowledge_vectors` row count and the HNSW index **before and after**. | DevOps | **Yes** for the prod write |
| **C2** | The O-1 corrective action (move 009 out of the boot path + write the ledger row + fail the health check on a schema/ledger mismatch) is filed as a **tracked item with an owner and a target wave**. It is **not** a rollback. | DevOps + DEV | **Yes** — before the next prod boot |
| **C3** | The D45 deviation (unpinned local MCP path) is **closed** (package pinned / SHA + checksum recorded) or **explicitly re-accepted** in the release note with the rationale. | DevOps + User | **Yes** for the release note |
| **C4** | SEC-467-04 is **closed** before any route exposes the vector search path. | DEV + SA | **Yes** — next wave |
| **C5** | SEC-467-07 is **closed** before the AC-B.12 backlog-metrics endpoint is implemented. | DEV + SA | **Yes** — next wave |
| **C6** | The D33 probe discipline and the AC-B.13.3 behavioural proof (a real `23505` inside a rolled-back transaction) are preserved in the next batch run. | DEV + QA | **Yes** for the next batch |

---

## 3. Evidence & Freshness Summary

### 3.1 Runtime freshness — ⚠️ STALE

| Check | Result |
|---|---|
| Instance | PID **41092**, `node … tsx src/index.ts --port 48721`, started **2026-12-16 02:12:10** — **reused**, not restarted |
| Liveness | `GET /health` → **HTTP 200**, `{"status":"healthy",…}`, **101 tools** |
| Feature freshness | `GET /api/v1/kb/vector/stats` → **404**; `GET /api/v1/kb/vector/health` → **404** (unauthenticated probe → **401** ⇒ the route family is not mounted) |
| Root cause | The instance predates the closing commits **C-1 `159a1f66`** (2026-12-18 01:00:37) and **`747c3222`** (2026-12-18 07:44:46); the routes landed in `553c7076` / `55e55bca` (2026-12-16/17), after the process start. |

> `[EVIDENCE GAP: the only running instance is stale — it predates the Wave 0′ routes, so GET /api/v1/kb/vector/stats and /api/v1/kb/vector/health could not be exercised against the current build. The 404 is the freshness proof, NOT a functional result. The instance was not restarted because it belongs to another owner; restarting was not authorised in this wave.]`

### 3.2 Read-only production evidence (the authoritative evidence base)

| Measure | Value |
|---|---|
| `pending_tasks` schema | **20 columns** (009 applied) · indexes `idx_pending_tasks_dedupe`, `idx_pending_tasks_error_class`, `idx_pending_tasks_next_attempt` |
| `content_hash` backfilled | **69,400** rows (SHA-256, length 64) — `CODE_ENRICHMENT` only; `TAG_ENRICHMENT` and `VECTOR_EMBEDDING` = 0 |
| Row census | total **109,061** · COMPLETED 85,446 · FAILED 15,372 · PENDING 8,242 · PROCESSING 1 |
| Migration ledger | `_migrations` = **10 rows**, latest `009-drop-unused-tables` @ 2026-07-22 — **no `pending-task-backlog` row** ⇒ SEC-467-01 |
| `knowledge_vectors` (prod) | **0 rows**, 6 columns, **no HNSW index** ⇒ zero-write preserved |
| `knowledge_entries` (prod) | 35,139 entries · **7 projects** ⇒ the corpus is multi-tenant (SEC-467-04 precondition) |
| Credential scan on `pending_tasks.error` | **0** matches ⇒ no observed credential leak |
| `memory_audit` | 72,231 rows · `agent_name` NULL **100 %** · `details` NULL 92.6 % · no wave-operation rows ⇒ SEC-467-11 |
| Indexer (B-12) | `index_file_status`: **7,850 PENDING** / 47 INDEXED / 1 FAILED of 7,898 · `index_operations.idx-3012ed9f` = **`interrupted`** (phase `scanning`, 00:08:03 → 00:19:00) |
| UAT `sa4e_db_uat` | `pending_tasks` 20 columns (009 applied) · `knowledge_vectors` 14 columns / 2,835 rows / 0 stale / HNSW index present |
| MCP config (D45) | prod **and** UAT identical: `uvx --directory <local> --from <local> --with mcp==1.27.0 markdown-exporter-mcp-local` |

### 3.3 Zero-write attestation

✅ Every DB statement ran inside `BEGIN READ ONLY; … COMMIT;` · ✅ no migrate / drain / rollback / benchmark / re-queue / seed was executed on prod or UAT · ✅ `docker compose down -v`, `docker volume rm/prune`, `docker system prune`, `docker rm -f sa4e-postgres` were **never** issued · ✅ prod `knowledge_vectors` remains **0 rows** / 6 columns / no HNSW index · ✅ **no source file was modified** (report-only agent).

> **Transparency:** `server/middleware/jwt-auth.ts:36-53` auto-upserts `project_registry` on an *authenticated* request. A 401 probe does not trigger it; the previously minted admin-JWT probe against the stale build may have registered the project context server-side. This is **not** a vector/KB write and does not affect the zero-write attestation.

---

## 4. Findings Matrix

### 4.1 🔴 BLOCKER — none

_No finding at BLOCKER severity._

### 4.2 🟠 MAJOR — 1

| ID | Description | File:Line | Recommendation | Owner |
|---|---|---|---|---|
| **SEC-467-01** (O-1) | The SA4E-468 migration **009** is executed by the **application boot path** on every start, with no env gate and a non-fatal `.catch()`. A production schema change therefore happened implicitly as a side effect of starting the app, bypassing the deploy gate and leaving **no ledger trace**. The data outcome is benign (additive, idempotent, hash-only backfill, 0 data loss), so this is a **governance / release-integrity** defect. | `backend/src/modules/memory/memory-db-bootstrap.ts:94-96` (runner) · `backend/src/modules/memory/migrations/009-pending-task-backlog.ts:56-107` (executor) | Move 009 out of the boot path into the approved, gated deploy sequence behind the same three-condition guard as the CLI; write the migration to the ledger; fail the health check (instead of warning) when the schema and the ledger disagree. **Not a rollback.** | DevOps + DEV |

### 4.3 🟡 MINOR — 6

| ID | Description | File:Line | Recommendation | Owner |
|---|---|---|---|---|
| **SEC-467-02** (D45) | The MCP stdio server is resolved from an **unpinned local path** (`--from` / `--directory`). The allowlist was correctly **not** widened (`uvx` was already allowed) and the API dependency is pinned (`mcp==1.27.0`), but the executed artefact is not the approved artefact → provenance/drift, not injection. Prod and UAT rows are identical. | `backend/.code-intel/orchestration.json:6-15` · `backend/src/modules/orchestration/McpCommandAllowlist.ts:31,139-142` | Pin the server package (private index + exact version) or record the local repo's commit SHA + artefact checksum; move the path inside the repository / a signed artefact dir; diff approved-vs-executed args at deploy so a mismatch **fails** the gate. | DevOps + User |
| **SEC-467-03** (B-12) | The last prod index operation is **`interrupted`** in phase `scanning` (00:08:03 → 00:19:00), leaving **7,850 of 7,898** files `PENDING` (99.4 % unindexed). No watchdog, no recovery of an abandoned run, no lock-contention instrumentation. Four long-running `DELETE` sessions held `RowExclusiveLock` on the hot tables at the same time. | Runtime state: prod `index_operations.idx-3012ed9f` · `index_file_status` · design source `documents/KB-RAG-PIPELINE/BACKLOG-MINOR.md` (B-12) | Add a watchdog (TTL → `interrupted`/`failed` + return files to `PENDING`), lock-contention instrumentation (blocking PID / relation), and an alert on the `PENDING` ratio. Operationally review the four delete sessions through the normal DBA procedure — **never** by restarting the container. | DEV |
| **SEC-467-04** | The vector **read** path joins `knowledge_entries` with **no `project_id` / `scope` predicate**; the prod corpus spans **7 projects**, so an unscoped search would cross tenants. **Dormant:** `VectorSearchService` has no production caller and the only two endpoints return aggregates. | `backend/src/modules/memory/vector/vector-store.ts:126-150,186-195` · `vector-search.ts:75-109` | Make the scope a **required** parameter of the read path, bound from the authenticated project context; add a two-project isolation test that fails if the predicate is dropped. | DEV + SA |
| **SEC-467-05** | One knob name (`KB_VECTOR_LIMIT`) with three meanings: **0 = UNLIMITED** in migrate (and migrate's *default* is the unbounded case), **0 = 0 rows** in drain `scope=all`, **0 = REFUSED** in drain `scope=stale`. An operator who forgets the knob runs an unbounded scan. | `backend/scripts/kb-vector-store/migrate-vectors.mjs:42` · `lib/migrate/migrate-plan.mjs:11-12` · `lib/migrate/migrate-apply.mjs:186-187` · `lib/drain/drain-scope.mjs:68-88` · `backend/src/modules/memory/vector/cli-contract.ts:186-195` | Make "unlimited" an explicit sentinel; default the migrate knob to a **bounded** value; rename the drain knob to `KB_VECTOR_DRAIN_LIMIT`; document the semantics in the DPG runbook. | DEV + DevOps |
| **SEC-467-06** | The project ships a full masking stack (`CredentialDetector`, `PiiDetector`, role-aware `MaskingMiddleware`) but **no production caller wires it** into the ingest / embedding path — the raw summary + content go into `pending_tasks.payload` and on to the embedding / LLM provider. No leak was observed (the credential scan on `error` returned 0); the payload column was deliberately **not** content-scanned. | `backend/src/modules/memory/dispatchers/crud-ingest.ts:85,87` · `backend/src/modules/memory/masking/MaskingMiddleware.ts:37-86` | Apply the masking middleware on the **write** side (before persisting the payload and before the provider call) and record the decision in the audit row; if masking is intentionally deferred, record that decision + rationale + owner in the TDD. | DEV + SA |
| **SEC-467-07** | The global `/api/v1/*` gate **exempts** the `/api/v1/enrich` prefix, and the **designed** AC-B.12 endpoint is `GET /api/v1/enrichment/backlog-metrics` (DEFERRED). When implemented it would inherit the exemption and be served **unauthenticated**, exposing backlog counts, error-class histograms and project identifiers. | `backend/src/server/HttpRouteRegistrar-middleware.ts:28-30` · design source `documents/SA4E-468/TDD.md:2740` | Mount the endpoint with an **explicit** route-level guard (never rely on the family gate); narrow or replace the blanket `/api/v1/enrich` exemption with a per-route allow-list. | DEV + SA |

### 4.4 🔵 LOW — 5

| ID | Description | File:Line | Recommendation | Owner |
|---|---|---|---|---|
| **SEC-467-08** | The raw upstream error message is persisted **verbatim** in `pending_tasks.error` (15,372 rows, max 411 chars, avg 399) and in the dead-letter marker. A provider error body may echo request content. The credential scan on that column returned **0** matches. | `backend/src/modules/memory/vector/vector-drain.ts:156-191` · `backend/src/modules/memory/task-queue/dead-letter.ts:126-144` | Redact credential-shaped material and truncate to a bounded excerpt **before** persisting; classify on the redacted text. | DEV |
| **SEC-467-09** | The two 500 handlers return the raw `err.message` (SQL fragments, driver text, internal paths). Protected by `jwtAuth` + the stricter `jwtAuthStrict` family gate ⇒ authenticated callers only. | `backend/src/server/routes/kb-vector-routes.ts:32-35,40-45` | Return a stable, non-revealing message; keep the detail in the server log. | DEV |
| **SEC-467-10** | `X-Frame-Options` was removed with the comment "CSP `frame-ancestors` * handles this", but the CSP contains **no `frame-ancestors` directive** ⇒ neither clickjacking defence is present. `script-src` also allows `'unsafe-inline'`, `'unsafe-eval'` and two CDN origins with no SRI. | `backend/src/server/middleware/security-headers.ts:11-34` | Add the `frame-ancestors` directive the comment already claims; plan the `'unsafe-eval'` / CDN removal. | DEV |
| **SEC-467-11** | The audit trail has **no actor attribution** (`agent_name` NULL on 100 % of 72,231 rows), `details` NULL on 92.6 %, unbalanced sessions (SESSION_START 2,281 vs SESSION_END 11), an empty `search_log`, and **no audit row for any of the wave's own operations** (migration / drain / re-queue / dead-letter). | `backend/src/modules/memory/engine/MemoryEngineSessionsAudit.ts:46-52` · prod `memory_audit`, `search_log` | Write `agent_name` + a bounded `details` (the columns already exist); close the sessions; emit audit rows for the wave's operations; populate or retire `search_log`. | DEV + DevOps |
| **SEC-467-12** | `npm audit --omit=dev` reports 3 vulnerable production packages: `tar` **7.5.23** (audit HIGH — symlink escape / PAX injection during extraction, incl. a Windows postinstall-RCE advisory; reachable via the prod dep `sqlite3@^6.0.1`), `minimatch` **11.0.9** (LOW), `glob` **14.0.8** (MODERATE — already outside the advisory range and **unused** in `backend/`). | `backend/package-lock.json` | `npm audit fix` in a dedicated commit + re-run the tests; verify `sqlite3@^6.0.1` against a tar 8.x bump; drop the unused `glob` dependency; add `npm audit --omit=dev --audit-level=high` to CI. | DEV |

---

## 5. Configuration & Dependency Assessment

### 5.1 Security headers (measured on the live instance, `GET /health`, 2026-12-18)

| Header | Status | Recommendation |
|---|---|---|
| `Content-Security-Policy` | ⚠️ Present but permissive | `script-src 'self' 'unsafe-inline' 'unsafe-eval' https://unpkg.com https://cdn.jsdelivr.net` ⇒ any admin-SPA XSS is directly exploitable and a CDN compromise injects script everywhere. Add `frame-ancestors` (SEC-467-10); plan the `'unsafe-eval'` / CDN removal. |
| `X-Content-Type-Options` | ✅ `nosniff` | Keep. |
| `X-Frame-Options` / CSP `frame-ancestors` | ❌ **Neither present** | Add `frame-ancestors 'self' http://localhost:* http://127.0.0.1:*` (SEC-467-10). |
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
| `/api/v1/*` session gate | ✅ | `jwtAuthStrict` for every route **except** `/api/v1/auth/login*` and the exempted `/api/v1/enrich*` prefix (lines 22–32, 58) → **SEC-467-07**. |
| `/api/engine/*` | ✅ | `jwtAuthStrict` + `engineProjectBinding()` — the project comes from the signed token, never the body (lines 62–64). |
| `/api/mcp-servers/*` | ✅ | `jwtAuthStrict` + a **live DB session** + a permission split (`MCP_ACCESS` read / `MCP_MANAGE` mutate) — defence in depth for a process-execution primitive (lines 72–92). |

### 5.3 Dependency advisories (`npm audit --omit=dev`, 2026-12-18)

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
| **Before the next prod boot** | **C2** — move migration 009 out of the boot path, write the ledger row, fail the health check on a schema/ledger mismatch | DevOps + DEV | The release gate is restored; no further unreviewed prod schema change. |
| **Before the next wave exposes the surface** | **C4** (required project/scope predicate on the vector read path + two-project isolation test), **C5** (explicit route guard for the backlog-metrics endpoint + narrow the `/api/v1/enrich` exemption) | DEV + SA | No cross-tenant search leak; no unauthenticated tenant-mapping endpoint. |
| **Next wave (code)** | SEC-467-03 (index watchdog + contention instrumentation + alert), SEC-467-06 (wire the masking middleware on the write path), SEC-467-05 (explicit "unlimited" sentinel + bounded migrate default + separate drain knob), SEC-467-08 (redact + truncate the persisted error), SEC-467-11 (actor attribution + audit the wave's operations), SEC-467-10 (`frame-ancestors` + CSP hardening plan), SEC-467-12 (`npm audit fix` + drop the unused `glob` + CI audit gate), SEC-467-09 (stable 500 messages) | DEV (+ DevOps) | Closes 8 of the 12 findings. |
| **Next wave (process)** | SEC-467-02 (pin the MCP artefact), SEC-467-03 operational (review the 4 long-running DELETE sessions), HSTS verification on the deployed HTTPS endpoint | DevOps + User | Closes the last 3 findings + the remaining configuration gap. |

**Nothing in this plan requires a rollback.** The only change already applied to production (migration 009) is additive, idempotent and hash-only; the prod vector/KB data is still **zero-write**.

---

## 7. Acceptance-Criteria Evidence Map

### 7.1 SA4E-467 — KB Vector Store v2

| AC | Security property | Verdict | Security evidence |
|---|---|---|---|
| **AC-A.1** | Migration carries model + dimensions + content hash; a concrete reason per skipped row | ✅ Covered | Idempotent, parameterised; the UPSERT targets a unique index; the backfill writes only the hash; prod `knowledge_vectors` = **0 rows** ⇒ zero-write intact. *Governance caveat: SEC-467-01.* |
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
| **AC-B.1** | Every failed task is classified with an actionable verdict | ✅ Covered | `decideDeadLetter` is a pure classifier; the class is stored in `error_class`. *Gap: the raw error text is still stored verbatim — SEC-467-08.* |
| **AC-B.2** | The root cause of the context overflow is fixed, not the symptom | ✅ Covered (mechanism level) | The estimator + budget guard + corrected routing. QA signs the **mechanism** only — the 14,886 rows were not re-enriched. |
| **AC-B.3** | The failure rows are **not** deleted | ✅ Covered | The re-queue path issues no `DELETE`; terminal rows are dead-lettered with the row retained. |
| **AC-B.4** | Dedupe on `(entry_id, task_type, content_hash)` | ✅ Covered | The column + the partial unique index; the index is verified **present** on prod and UAT. |
| **AC-B.5** | A real backoff + a backoff metric | ✅ Covered | `next_attempt_at` + the exponential curve with jitter + the claim gate; the metric names are still *Designed*. |
| **AC-B.6** | A dead-letter mechanism that keeps the row | ✅ Covered | `markDeadLettered` — the status stays `FAILED`, the row is retained, `dead_lettered_at` is the marker. |
| **AC-B.7** | The backlog is drained | ✅ Covered | The runner **re-queues and dead-letters only**; it never claims a batch and never dispatches to an LLM; the project scope is required. |
| **AC-B.8** | The 467 tasks are not drained by 468 | ✅ Covered | `BACKLOG_TASK_TYPES = ['TAG_ENRICHMENT','CODE_ENRICHMENT']`. |
| **AC-B.10 / B.11** | The search isolation is not relaxed | ✅ Covered | Fail-closed **before any SQL**; the session prefix is mandatory; the `source LIKE` clause is ANDed and escaped; `WORKER_TASK` always excluded; the leak test IM-3 proves the isolation (17/17 re-run by the SA). |
| **AC-B.12** | A metric CLI + an endpoint | ⚠️ **Deferred — carry a condition** | The CLI is shipped and QA-signed; the HTTP endpoint is **deferred**. **When implemented it must not inherit the `/api/v1/enrich` authentication exemption → SEC-467-07 / condition C5.** |
| **AC-B.13.1 – B.13.5** | The dedupe is real, the evidence is real UAT data, the row count is invariant | ✅ Covered | `duplicateLiveTasks = 0`; the scope residual = 0 and the global residual (712) is explained; a deliberate duplicate INSERT fails with the real `23505` inside a **rolled-back** transaction (⇒ 0 write); the row count is invariant 110,590 → 110,590; the evidence is a transcript + a metric snapshot, never `pg_indexes`. |

**Coverage summary:** 467 — **8 / 8** security-relevant ACs covered (1 out-of-scope pair noted); 468 — **10 / 11** covered, **1 deferred with a mandatory condition** (AC-B.12). No security-relevant AC is **failing**.

---

## 8. Residual Risk & Open Questions

### 8.1 Accepted / residual risk

| Risk | Status | Rationale |
|---|---|---|
| The prod schema of migration 009 is already applied and stays applied | **Accepted** | Additive, idempotent, zero data loss; no rollback is required or advisable. The governance fix is tracked as **C2**. |
| The prod vector corpus is still empty (2,591 legacy vectors not yet migrated) | **Accepted (pending approval)** | The prod write is a **User/SM approval** decision (Q1), not a security decision. The CLI's three-condition guard is in place. |
| The vector read path has no project predicate | **Accepted while dormant** | Mitigated by the absence of any production caller; **must** be closed before the path is routed (**C4**). |
| The blanket `/api/v1/enrich` auth exemption stays in production | **Open** | Acceptable only while no route is mounted under it (**C5**). |
| The B-12 index backlog (7,850 PENDING) | **Accepted (pre-existing)** | Tracked as SEC-467-03; **not** a regression of this wave. |
| The stale running instance | **Open (operational)** | The instance must be restarted from the current build before any runtime evidence is re-collected. |

### 8.2 Open questions (must be answered by the named owner)

| # | Question | Owner | Blocking |
|---|---|---|---|
| **Q1** | Is the **prod write approval** for the 467 migration (2,591 legacy vectors) still pending, and who signs it? The security review does not make that decision. | User + SM | The prod write |
| **Q2** | Should the O-1 corrective action be **backported into this wave** or filed as a follow-up ticket? Moving 009 out of the boot path changes the start-up contract, which is a DEV decision. | SM + DEV + DevOps | **C2** |
| **Q3** | Is the **masking middleware** intentionally out of the ingest path (a data-classification decision), or is it unfinished wiring? The TDD states neither. | SA + DEV | SEC-467-06 |
| **Q4** | Should the `/api/v1/enrich` **authentication exemption** (a UAT convenience from SA4E-387) still exist in production? | SA + DEV | SEC-467-07 |
| **Q5** | Which artefact should the D45 MCP server be pinned to — a private-registry version, or a commit SHA + checksum of the local build? | DevOps + User | **C3** |
| **Q6** | Should the B-12 index backlog be cleared **before** the 467 production migration (both touch the same hot tables)? | DevOps + DEV | Sequencing |
| **Q7** | The 468 drain never touches `VECTOR_EMBEDDING` tasks (AC-B.8) — who drains the 244 `VECTOR_EMBEDDING` PENDING rows, and is the 467 drain gated by the same three-condition guard? | DEV + SM | AC-A.2 on prod |
| **Q8** | Is there an authoritative list of the **4 long-running DELETE sessions** observed on prod, and who owns them? | DevOps | SEC-467-03 |
| **Q9** | Where is **HSTS** set — at the TLS terminator or in the application? It was not observed on the plain-HTTP local instance. | DevOps | The deploy review |

---

## 9. Appendix

### 9.1 Methodology

- Static code review of every file listed in `SECURITY-REVIEW.md` §1.1 (read-only; no source modified).
- Dependency review: `npm audit --omit=dev` against the current `backend/package-lock.json`.
- Runtime evidence: the **existing** instance (PID 41092, port 48721) was **reused, not restarted**; `/health` and the two new KB-vector endpoints were probed (read-only).
- Database evidence: `docker exec sa4e-postgres psql -U sa4e_user -d <db> -tAc "BEGIN READ ONLY; … COMMIT;"` on **prod `sa4e_db`** and **UAT `sa4e_db_uat`**.
- Threat modelling across 5 actors and 6 trust boundaries.
- Mapping to OWASP Top 10 (2021) and CWE; severity aligned to the CVSS bands of the house standard.
- Methodology reference: OWASP Testing Guide v4.2 · OWASP ASVS v4.0.3 principles.

### 9.2 Scope limitations

1. **No live runtime evidence for the two new read-only endpoints** — the only instance is stale (§3.1); it was not restarted (not authorised in this wave). The endpoint behaviour is asserted from **static code** only.
2. **No dynamic penetration test / exploit attempt** — this is a static-analysis engagement; the absence of a finding is **not** proof of absence.
3. **Point-in-time database snapshot** (2026-12-18); a later state change is not covered.
4. The `pending_tasks.payload` column was **not** content-scanned by design (reproducing sensitive material in an assessment is itself a disclosure) ⇒ SEC-467-06 rests on the code path.
5. The dependency review covers the **backend** manifest only; the extension manifest, the Python MCP orchestration tree and the container base images were not audited.
6. The **rollback** and **benchmark** scripts were reviewed statically but **not executed**.
7. **No code fix** was applied — the security agent reports findings only; every remediation here is a recommendation.
8. The B-12 stall cause is **inferred** from the concurrent lock observation, not proven by a trace.

### 9.3 Glossary

- **BLOCKER / MAJOR / MINOR / LOW** — the house severity bands (CVSS-aligned): Critical 9.0–10.0 · High 7.0–8.9 · Medium 4.0–6.9 · Low 0.1–3.9.
- **CWE** — Common Weakness Enumeration.
- **OWASP** — Open Web Application Security Project (Top 10, 2021).
- **O-1** — the SA4E-459 governance observation: migration 009 reached prod through the application boot path.
- **D45** — the B-4 / MCP supply-chain remediation that replaced `uv` with `uvx` and pinned `mcp==1.27.0`.
- **B-12** — the `BACKLOG-MINOR.md` item: the indexer stall / `index_operations` left `interrupted`.
- **Zero-write** — the production invariant that no vector/KB row is written without an approved, backup-verified command.
- **`23505`** — PostgreSQL `unique_violation`; the real error code that proves the dedupe index blocks a duplicate.
- **`BEGIN READ ONLY`** — the PostgreSQL transaction mode that rejects any write in the session.

---

**End of SECURITY-ASSESSMENT.md (Phase 5.7).**

---

## 10. Baseline Re-validation at Commit Time

| Item | Value |
|---|---|
| Commit base | `c52914e2` — the branch advanced **after** the assessment, by another session (SA4E-454). |
| Delta vs the assessment baseline `78ad4aaf` | 13 files: RUN-LOG/STATUS + evidence under `documents/`, and `extension/src/pi-workflow/peer/**`. **No `backend/` file changed.** |
| Impact on the verdict | **None** — every finding is anchored in `backend/src/**`, `backend/.code-intel/orchestration.json` or `backend/package-lock.json`; the measured DB state, the header measurements and the freshness verdict are unaffected. The **CONDITIONAL PASS** verdict and the six conditions **C1–C6** stand unchanged. |

**End of SECURITY-ASSESSMENT.md (Phase 5.7).**
