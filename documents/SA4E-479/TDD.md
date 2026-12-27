# Technical Design Document (TDD)
## SA4E-479: Admin Migrations Console (epic SA4E-459)

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-479 (story under epic SA4E-459) |
| Related docs | BRD.md, FSD.md (this folder) |
| Version | 1.0 |
| Pattern | monolith (Hono admin router + vanilla React-in-browser admin SPA) |

## 1. Scope and design summary
Add a Migrations section to the backend admin page. The server owns every decision. The browser only sends a migration id, a plan reference and confirmations.

Evidence read in the code base (not assumed):

| Fact | Where |
|------|-------|
| Admin routes are Hono modules `createXxxRoutes(ctx)` mounted in `routes/admin/index.ts`. Auth is `ctx.requireAuth` (Bearer session) then `ctx.requirePermission(c, userId, 'RBAC_MANAGE')`. | `routes/admin/index.ts`, `context.ts` |
| A middleware in `index.ts` runs `ensureProjectRegistered` for every `/api/admin/*` path except an explicit skip list. | `routes/admin/index.ts` |
| Audit is `recordAudit(userId, username, action, resource, resourceId, changes, ip)`. It awaits an INSERT into `audit_log` and throws on failure (the "fire-and-forget" comment is wrong), so audit-first is possible. | `admin/db/audit.ts` |
| kbRag settings live in one table `KB_RAG_KEYS` (zod-validated). PATCH goes through `checkKbRagPatch`, which also reports `LOCKED_BY_ENV`. Per-key `meta.source` is `env`, `admin` or `default`. | `config/kb-rag/kb-rag-schema.ts`, `config-kbrag.ts` |
| The SPA is one `index.html` (about 167 KB, `<script type="text/babel">`, `PAGES` array, `renderPage` switch). `/admin/*.js` assets are served by `static.ts` with a traversal check. | `viewer/admin/index.html`, `static.ts` |
| Three CLI families each have their own pure guards over an `env` record: `chunk/cli-contract.ts` (`KB_CHUNK_*`), `vector/cli-contract.ts` (`KB_VECTOR_*`), `task-queue/backlog-cli-contract.ts` (`KB_BACKLOG_*`). Doc-graph backfill reuses the chunk guards. | those files |
| `runChunkMode({mode, env, client, measuredDatabase})` already takes `env` and a pg client. The vector and backlog scripts read `process.env` at module level and run top-level code. | `kb-chunk-runner.mjs`, `migrate-vectors.mjs`, `drain-backlog.mjs` |
| Controlled versions 9, 10, 11, 22 are in `CONTROLLED_MIGRATIONS`; `runControlledMigration(version, db, options)` is the only path. Version 20 is applied through the chunk path (`KB_CHUNK_TARGET_VERSION=20`). | `controlled-migrations.ts`, `cli-target-version.ts` |
| Only one rollback script exists: `rollback-vectors.mjs` (with `drill-rollback-d2a.mjs` as its drill). | `package.json`, `scripts/kb-vector-store` |
| `db:backup` is `backup-postgres.mjs --target prod`: `docker exec` plus `pg_dump -Fc`, PGDMP magic check, retention. | `scripts/db/backup-postgres.mjs` |
| Vector scripts take a PG advisory lock (`ADVISORY_LOCK_KEY`). | `kb-vector-db.mjs` |

![Architecture](diagrams/architecture.png)

## 2. Key decisions
| # | Decision | Reason |
|---|----------|--------|
| D1 | One `MigrationGuardService` evaluates the full chain. It calls the existing pure CLI guards (`checkTargetDatabase`, `checkWriteGuards`, vector and backlog equivalents) through a `GateFamily` descriptor. The CLI wrappers call the same service function for their env gates. | BR-01. No second copy of the rules. |
| D2 | The UI never mutates `process.env`. `GateEnvBuilder` builds a synthetic `env` record (`KB_*_ALLOW_WRITE=1`, `BACKUP_VERIFIED=1`, `ALLOW_PROD=1` for prod, `TARGET_DB=<measured name>`) and passes it to the executor, only after UI-level guards 1 to 9 pass. | `process.env` is global and shared by concurrent requests. The brief's wording "set internally" is met without global state. |
| D3 | The target is always the server's own database. The client cannot choose a database, schema, host or path. `current_database()` is re-read on the job connection. | Fail-closed, no SSRF or wrong-target surface. |
| D4 | Plan hash is SHA-256 over canonical JSON; apply recomputes it from live state. Plans live in memory with a 15 minute TTL. | Tamper and stale-state detection. A restart forces a re-plan, which is safe. |
| D5 | Single job lock = in-process mutex plus a PG advisory lock (new key `MIGRATION_CONSOLE_LOCK_KEY`). Vector executors also take the existing `ADVISORY_LOCK_KEY`, so a CLI run and a UI run exclude each other. | Resolves FSD OI-2. Multi-instance safe on PG. SQLite has a single writer, so the mutex suffices. |
| D6 | `migration_jobs` and `migration_backups` are created by `ConsoleSchemaBootstrap` using `CREATE TABLE IF NOT EXISTS` at admin DB init, outside any transaction. They are not controlled migrations and not in the registry. | Resolves OI-1. The console must work before any controlled migration exists. |
| D7 | Rollback is exposed only for `v467-vector-migrate`. The registry flag `rollback: 'rollback-vectors'` drives API and UI. Other ids return `405 ROLLBACK_NOT_SUPPORTED`. | The only rollback with a script and a drill. 009, 010, 011, 020, 022 are forward-only. |
| D8 | Backup: `BackupService.capability()` runs `pg_dump --version` with `execFile` (no shell) and compares its major version to the server's. If usable, `canTrigger=true` and the trigger runs `pg_dump -Fc` with fixed arguments into the backup directory, then checks the PGDMP magic and computes SHA-256. If not, only "record" is offered, with the probe reason shown. SQLite: trigger copies the DB file via the SQLite backup API and records it. | `db:backup` needs Docker, which the server process may lack. The logic is extracted from `backup-postgres.mjs` into a shared lib so `db:backup` and the UI use one implementation. |
| D9 | `allowUiProdMigrations` is a kbRag boolean, default `false`. The effective value is the explicit env/admin value when `meta.source !== 'default'`, otherwise `!isProduction` (so dev and UAT behave as ON). Changing it additionally requires `RBAC_MANAGE`, not only `CONFIG_EDIT`. | Matches the brief (default OFF prod, ON dev/UAT). Prevents a config editor from lifting the prod block. |
| D10 | Mutating routes require a custom header `X-SA4E-Admin-Action: migrations` and an `Origin` equal to the request host (if `Origin` is present; absent Origin is allowed only with the Bearer header). | Defence in depth. Admin auth is a Bearer header, so classic CSRF does not apply. |
| D11 | Job progress: the UI polls `GET /jobs/{id}` every 2 s. The SSE endpoint is provided too, but `EventSource` cannot send an Authorization header, so the UI would need a fetch stream. Polling is the primary path. | Simpler and robust across reloads. |
| D12 | Production = measured database equals `PROD_DATABASE` (`sa4e_db`), or, for SQLite, `NODE_ENV=production`. A measured PG name outside `{sa4e_db, sa4e_db_uat, sa4e_db_test}` is `TARGET_UNKNOWN` and refused. | Reuses the CLI allow-list, fail-closed. |

## 3. Module layout (200 lines per file, 20 per function)
New code under `backend/src/modules/memory/migrations/console/`; models in `models/`.

| Path | Responsibility |
|------|----------------|
| `models/MigrationDescriptor.ts`, `MigrationStatus.ts`, `PlanRecord.ts`, `JobRecord.ts`, `BackupRecord.ts`, `GuardContext.ts`, `ConsoleError.ts` | Types, enums, error codes |
| `models/api-schemas.ts` | zod request and response schemas (section 6) |
| `registry/MigrationRegistry.ts` + `registry/entries/*.ts` (one per family) | The 8 fixed descriptors (FSD section 2) |
| `guards/GateFamily.ts`, `guards/GateEnvBuilder.ts`, `guards/MigrationGuardService.ts` | Guard chain (section 4) |
| `target/TargetResolver.ts` | Database name, engine, pgvector, `isProduction`; fail-closed |
| `plan/PlanHasher.ts`, `PlanStore.ts`, `PlanService.ts` | Plan hash and TTL store |
| `jobs/JobRunner.ts`, `JobLock.ts`, `JobStore.ts`, `JobRecovery.ts`, `JobLogBuffer.ts` | Single-job runner (section 5) |
| `backup/BackupService.ts`, `BackupCapability.ts`, `BackupTrigger.ts`, `BackupRecorder.ts`, `BackupRepository.ts` | Backup trigger and record |
| `audit/MigrationAudit.ts` | Audit-first wrapper over `recordAudit` |
| `settings/ProdOptIn.ts` | Effective value of `allowUiProdMigrations` |
| `executors/MigrationExecutor.ts` (interface), `ControlledVersionExecutor.ts`, `ChunkExecutor.ts`, `VectorExecutor.ts`, `BacklogExecutor.ts`, `DocGraphExecutor.ts` | One adapter per family |
| `schema/ConsoleSchemaBootstrap.ts` | DDL of the two tables |

Routes under `backend/src/server/routes/admin/migrations/`: `index.ts` (mount), `guard-middleware.ts` (auth, RBAC, Origin, header), `rate-limit.ts`, `list-routes.ts`, `plan-routes.ts`, `apply-routes.ts`, `job-routes.ts`, `backup-routes.ts`. In `routes/admin/index.ts`: add `app.route('/', createMigrationRoutes(ctx))` and add `/api/admin/migrations` to the project-guard skip list.

UI: `backend/src/viewer/admin/migrations-page.js` (loaded with `<script type="text/babel" src="/admin/migrations-page.js">`), plus a `PAGES` entry `{id:'migrations', label:'Migrations', perm:'RBAC_MANAGE'}` and a `renderPage` case in `index.html`. The config screen gets the switch automatically from `KB_RAG_KEYS`, with a warning text in the description.

CLI wrappers: `scripts/**/*.mjs` keep their npm aliases and exit codes. Script logic moves into the executors; each script only parses argv, builds env from `process.env`, and calls the executor and `MigrationGuardService`. A golden-output test compares CLI JSON before and after extraction (FSD OI-3).

### 3.1 Executor contract
```ts
export interface MigrationExecutor {
  plan(ctx: ExecContext): Promise<PlanEffects>;      // read-only
  apply(ctx: ExecContext, sink: JobSink): Promise<ApplyResult>;
  verify(ctx: ExecContext): Promise<VerifyResult>;   // read-only
  rollbackPlan?(ctx: ExecContext): Promise<PlanEffects>;
  rollbackApply?(ctx: ExecContext, sink: JobSink): Promise<ApplyResult>;
  stateFingerprint(ctx: ExecContext): Promise<string>; // input of the plan hash
}
```
`ExecContext = { db, connection, env (synthetic), target, signal: AbortSignal }`. Executors never read `process.env`. Cancel is cooperative through `signal`, checked at batch boundaries (drain, backfill). Short migrations are not cancellable.

Status per id comes from `ChunkSchemaReconciler` (ledger vs schema) for 010 and 020, from the ledger plus an index or table probe for 009, 011, 022, from provenance counts for vector ids, and from backlog or edge counts for backlog and doc-graph. `failed` is read from the last row of `migration_jobs`.

SQLite: ids 010, 020, vector, drain need PostgreSQL and pgvector. Their descriptor has `engines: ['postgresql']`; on SQLite the list shows "PostgreSQL only" and every action returns `409 ENGINE_NOT_SUPPORTED`. 009, 011, 022 run on both engines through `DatabaseAdapter`.

## 4. Guard chain
Order is fixed and stops at the first failure. Each refusal writes `MIGRATION_APPLY_REFUSED` (reason code only) and returns the error code.

| # | Check | Code | Source |
|---|-------|------|--------|
| 1 | Authenticated | 401 | `ctx.requireAuth` |
| 2 | `RBAC_MANAGE` | 403 | `ctx.requirePermission` |
| 3 | Origin and custom header | 403 `CSRF_CHECK_FAILED` | `guard-middleware.ts` |
| 4 | Rate limit (30 per minute per user) | 429 | `rate-limit.ts` |
| 5 | Body valid (zod strict) and id in registry | 400 | `api-schemas.ts` |
| 6 | Target identified, ledger readable | 503 | `TargetResolver` |
| 7 | Engine supports the id; prerequisites met | 409 | registry |
| 8 | Job lock free | 409 `JOB_RUNNING` | `JobLock` |
| 9 | Plan exists, same user, id, database, kind; not expired; hash equal (constant time) and live fingerprint unchanged | 409 `PLAN_EXPIRED` or `PLAN_MISMATCH` | `PlanService` |
| 10 | Prod only: opt-in effective value is true | 403 `PROD_UI_DISABLED` | `ProdOptIn` |
| 11 | Prod only: backup record for this database, under 24 h old, file checksum still matches | 412 `BACKUP_REQUIRED` | `BackupService` |
| 12 | Prod only: `confirmDatabase` equals the measured name (exact, case sensitive) | 412 `CONFIRMATION_MISMATCH` | service |
| 13 | CLI gates: `GateEnvBuilder` output passes the family's own `checkTargetDatabase` and `checkWriteGuards` | the CLI code (for example `KB_CHUNK_PROD_NOT_ALLOWED`) | `cli-contract` |
| 14 | Audit `MIGRATION_APPLY_START` written (failure aborts) | 500 `AUDIT_FAILED` | `MigrationAudit` |

Check 13 runs the unchanged CLI guards as a last line, so a bug in checks 1 to 12 cannot bypass them. Non-prod skips 10 to 12; the backup stays advisory.

## 5. Job runner and lock
![Job state machine](diagrams/state-job.png)

- `JobRunner.start(descriptor, plan, user)`: acquire `JobLock` (mutex, then PG advisory try-lock on a dedicated connection that lives for the job); insert `migration_jobs` row `queued`; run the executor in the background (not awaited by the request); return the id. The lock is released in `finally` on every end state.
- Progress and logs: `JobSink.progress(done,total)` and `log(line)` update an in-memory ring buffer (500 lines) and flush to the row every 1 s or 50 lines. Log lines pass a redactor that removes connection strings and anything matching `password=`, `PGPASSWORD`, `postgres://user:pass@`.
- Transactions: DDL plus ledger row stay in one transaction inside the executor, with no try/catch fallback inside it (code-standards). Errors propagate; the runner records `failed`.
- Startup recovery (`JobRecovery`): rows left `running` or `queued` become `interrupted`, an audit entry `MIGRATION_APPLY_RESULT` with `interrupted` is written, and stale advisory locks vanish with their dead sessions. The operator re-plans.
- `GET /jobs/{id}` is readable by any admin; only the starter's plan hash and user id are stored, never the synthetic env.

## 6. Plan hash and API contracts
### 6.1 Plan hash
```
planHash = sha256( canonicalJson({ v:1, migrationId, kind, database, engine,
                                   effectsChecksum, ledgerSnapshot, stateFingerprint }) )
```
`canonicalJson` sorts keys. `effectsChecksum` is the existing `computeChunkSchemaChecksum` pattern over the statement list. `ledgerSnapshot` is `[ {version, checksum, applied_at} ]` for the id. `stateFingerprint` is executor specific (for example column and index presence, row counts of the tables touched, backlog count). Bound server side to `userId` and `planId`. Apply: recompute from live state and require equality with the stored hash and the client hash (`crypto.timingSafeEqual`). A second plan for the same id replaces the first.

### 6.2 zod schemas (all `.strict()`, in `models/api-schemas.ts`, top-level exports)
```ts
export const MigrationIdSchema = z.enum(MIGRATION_IDS);            // from registry
export const PlanRequestSchema = z.object({}).strict();
export const ApplyRequestSchema = z.object({
  planId: z.string().uuid(),
  planHash: z.string().regex(/^[a-f0-9]{64}$/),
  confirmDatabase: z.string().min(1).max(63).optional(),
  backupId: z.string().uuid().optional(),
}).strict();
export const BackupRecordSchema = z.object({
  fileName: z.string().min(1).max(200).regex(/^[A-Za-z0-9._-]+$/),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  sizeBytes: z.number().int().positive(),
  takenAt: z.string().datetime(),
  note: z.string().max(200).optional(),
}).strict();
```
The FSD says the record body has `path`. This TDD changes it to `fileName`: the server joins it to the configured backup directory and rejects anything else, so the client never sends a path. Responses are validated with response schemas before sending (`PlanResponseSchema`, `JobResponseSchema`, `ListResponseSchema`) so a sanitiser bug cannot leak extra fields.

### 6.3 Endpoints
As in FSD section 6, with these additions: `GET /api/admin/migrations` returns `engines` support per row and `rollback: boolean`; errors use `{error, message, details}`; `ConsoleError` maps codes to statuses in one table. Route handlers stay under 20 lines: parse, call a service, map result.

## 7. Sequence: plan, apply, verify
![Sequence](diagrams/sequence-plan-apply-verify.png)

## 8. Backup design
| Piece | Design |
|-------|--------|
| Directory | `MIGRATION_BACKUP_DIR` env or `backend/backups` (same default as `db:backup`). Created with mode 0700 where the OS supports it. |
| Capability | `BackupCapability.probe()`: `execFile('pg_dump', ['--version'])`, 5 s timeout, parse major, compare with `SHOW server_version`. Cached 60 s. Result `{canTrigger, reason}`. |
| Trigger | `execFile('pg_dump', ['-Fc','-h',host,'-p',port,'-U',user,'-d',db,'-f',file])` with `PGPASSWORD` in the child env only. No value from the client enters the command. Then magic bytes `PGDMP`, SHA-256, size; insert `migration_backups` (`mode='triggered'`). Runs as a job type `backup` under the same lock. |
| Record | Server resolves `join(backupDir, fileName)`, rejects if it is not a regular file inside the directory (after `realpath`), recomputes SHA-256, compares to the body, checks size, checks PGDMP magic for PG. Mismatch is `422 CHECKSUM_MISMATCH`. Mode `recorded`. |
| Use | Apply stores `backupId` in the job row. Validity 24 h. Check 11 recomputes the file checksum again, so a file replaced after recording is refused. |
| Honest limit | A recorded backup proves the file exists and is a pg_dump archive. It does not prove a restore works. The UI text says so and the DPG keeps the manual restore test. |

## 9. Data design
```sql
CREATE TABLE IF NOT EXISTS migration_jobs (
  job_id TEXT PRIMARY KEY, migration_id TEXT NOT NULL, kind TEXT NOT NULL,
  state TEXT NOT NULL, plan_hash TEXT, database_name TEXT NOT NULL,
  user_id TEXT NOT NULL, backup_id TEXT, progress_done BIGINT, progress_total BIGINT,
  log_tail TEXT, error_code TEXT, started_at TEXT, ended_at TEXT);
CREATE TABLE IF NOT EXISTS migration_backups (
  backup_id TEXT PRIMARY KEY, database_name TEXT NOT NULL, file_name TEXT NOT NULL,
  sha256 TEXT NOT NULL, size_bytes BIGINT NOT NULL, taken_at TEXT NOT NULL,
  recorded_by TEXT NOT NULL, mode TEXT NOT NULL, note TEXT);
```
Portable types (TEXT, BIGINT) work on SQLite and PostgreSQL. No update or delete route exists for either table; `log_tail` is the only column updated, by the runner.

## 10. UI design
`migrations-page.js` follows the existing page style (function components, `api()` helper, status badges). It is split into files of at most 200 lines if it grows: `migrations-page.js` (page and polling), `migrations-dialogs.js` (plan panel, confirm dialog). All text goes through React (no `dangerouslySetInnerHTML`); SQL and logs render in `<pre>` as text. The Confirm button stays disabled until the typed name equals the target, and the server re-checks. Errors show inline with code and message. On load the page fetches the list and any non-terminal job, so a reload resumes progress. The stored token is the existing `admin_token` in localStorage; no new storage.

### Screen inventory (for UG evidence)
| # | Route or state | How to reach it | Evidence name |
|---|----------------|-----------------|---------------|
| S1 | `/admin?page=migrations`, list | sidebar Migrations | `screenshot-migrations-list.png` |
| S2 | Plan result panel | Plan on `m022-generation-tables` | `screenshot-migrations-plan.png` |
| S3 | Apply confirmation dialog | Apply after plan (prod-like target) | `screenshot-migrations-confirm.png` |
| S4 | Running job | Apply on a long id in UAT (backlog drain) | `screenshot-migrations-running.png` |
| S5 | Verified state | Verify after apply | `screenshot-migrations-verified.png` |
| S6 | Refusal (for example `PROD_UI_DISABLED` or `BACKUP_REQUIRED`) | Apply with the setting off | `screenshot-migrations-refused.png` |
| S7 | Config screen switch `allowUiProdMigrations` | Configuration, kbRag | `screenshot-config-allow-ui-prod.png` |

### Runtime profile
| Item | Value |
|------|-------|
| Start command | Resolved from the project (backend `package.json` scripts or the extension host). Do not assume `npm start`. |
| Port and URL | Read `.code-intel/settings.json` (`mcpUrl`, port). Admin page: `/admin`. |
| Health | `GET /health` (existing) plus `GET /api/admin/migrations` returns 200 with the list. |
| Reuse | Detect an existing instance by health endpoint, then by port or PID. Reuse it; never start a second one. |
| Freshness | `GET /api/admin/migrations` must return 200 (the route exists in this build) and `/admin/migrations-page.js` must return 200. If either is 404, the instance is stale: restart that same instance and record why. |
| Test target | An isolated UAT instance on `sa4e_db_uat` with throw-away schemas, test admin credentials that are not production ones. Never `sa4e_db`. |
| Capture | Browser automation or `orca computer`, one image per row of the screen inventory. |

### Feature verification points (UG and QA)
1. List shows 8 rows, target banner shows the UAT database and engine.
2. Plan on a not-applied id returns a hash and effects; the same id after apply plans 0 changes.
3. Apply without a valid plan, with a changed hash, or after expiry is refused with the documented code.
4. On a prod-classified target: setting OFF, missing backup and wrong typed name are each refused.
5. A second concurrent apply returns `JOB_RUNNING`.
6. Audit page lists `MIGRATION_*` entries with the plan hash and job id.
7. CLI parity: running the same family from the CLI with missing gates returns the same code as the UI's check 13.

## 11. Security design
| Area | Design |
|------|--------|
| AuthN and AuthZ | Every route: `requireAuth`, then `RBAC_MANAGE`. No anonymous route. Impersonation (`X-Impersonate`) is allowed by `authenticate()` only for admins; the audit entry records the effective user and a flag `impersonating`. Migrations apply is refused while impersonating (`403 IMPERSONATION_NOT_ALLOWED`) so the audited actor is the real admin. |
| CSRF | Bearer header auth (not cookie), so CSRF does not apply. Custom header plus Origin check added. Response `Cache-Control: no-store`. |
| Injection | No SQL, path, script name, URL or schema from the client. Ids come from a fixed enum. DDL strings come only from code. `pg_dump` runs through `execFile` with a fixed argument array. `searchPath` is never taken from the request. |
| Path traversal | `fileName` regex, `realpath` inside the backup directory, regular file check. |
| SSRF | No outbound request is built from client input. |
| Privilege escalation | The prod opt-in key needs `RBAC_MANAGE` to change (D9). Plans and jobs are bound to the user id. |
| Concurrency | Mutex plus advisory lock; startup recovery; one job at a time across UI and CLI vector runs. |
| Audit integrity | Audit-first (no unaudited change). `changes` is a JSON string holding `{migrationId, planHash, jobId, backupId, result, prevHash, entryHash}` where `entryHash = sha256(prevHash + payload)` and `prevHash` is the previous `MIGRATION_*` entry hash. A tampered or deleted row breaks the chain; `GET /audit-chain/verify` is out of scope here and listed as a follow-up. No update or delete code path exists for these entries. Residual risk: a DB superuser can rewrite the whole chain. |
| Secrets | Target description is name, engine, pgvector version only. Log redactor (section 5). Errors return a code and a sanitised message; stack traces go to the server log only. Backup files are never served over HTTP. |
| Fail-closed | Unknown target, unreadable ledger, unreadable setting, audit failure, lock acquisition error, or probe failure all refuse the write. |
| Rate limiting | 30 per minute per user on mutating routes, in-memory sliding window `RateLimiter`. Before coding, grep the admin routes for an existing limiter and reuse it if present (not verified in this design pass). |
| Output encoding | React text nodes only; logs and SQL as text. |
| Dependencies | No new runtime dependency (`node:crypto`, `node:child_process`, `zod`, `pg` already used). |
| CLI guards | Unchanged. Check 13 re-runs them with the synthetic env. |

Threats mapped to tests: non-admin 403, unauthenticated 401, tampered hash, expired plan, replay of another user's plan, traversal in `fileName`, replaced backup file, setting off, concurrent apply, audit failure aborts, secret redaction in logs.

## 12. Error handling
| Condition | Behaviour |
|-----------|-----------|
| Guard refusal | Code, message, audit refusal entry, nothing written |
| Executor error | Transaction rolled back by the adapter, job `failed`, `error_code` stored, log kept, lock released, UI shows the message |
| Cancel | Cooperative at batch boundary, job `cancelled`, resumable (drain and backfill are idempotent) |
| Server restart | `interrupted` (section 5) |
| Audit write fails at start | `500 AUDIT_FAILED`, job not started |
| Audit write fails at the end | Logged as an error on the server, job row holds the result, and the next list response carries `auditPending: true` so the failure is visible |
| Executor uses a transaction | No try/catch fallback and no DDL inside it |

## 13. Performance and limits
List under 2 s: ledger reads are cheap; row counts for large tables (backlog, vectors) use an estimate (`pg_class.reltuples`) in the list and exact counts only in Plan. Log buffer 500 lines. Plan store capped at 50 entries (oldest evicted). Rate limit as above.

## 14. Test design
| Level | Cases |
|-------|-------|
| Unit | registry integrity (ids unique, prerequisites resolve, only vector has rollback); each guard code; `GateEnvBuilder` per family; `PlanHasher` determinism; `ProdOptIn` effective value; log redactor; `fileName` validator |
| Integration (SQLite and PG, `sa4e_db_uat` throw-away schemas) | plan, apply, verify, second apply with 0 changes for 009, 011, 022 on both engines and 010+020 on PG; lock concurrency; interrupted recovery; audit rows and chain; RBAC 401 and 403; prod classification via a faked measured name (never the real prod DB) |
| CLI parity | golden JSON of each script before and after extraction; the same missing gate yields the same code from CLI and UI |
| UI | page renders the list, plan panel, disabled confirm button until the name matches, error display |
| Gates | `tsc` clean, `lint:lines`, function-length gate, vitest twice |

## 15. Implementation checklist (for DEV)
1. Models, zod schemas, `ConsoleError` table.
2. `TargetResolver`, `ConsoleSchemaBootstrap`, `MigrationAudit`, `ProdOptIn` and the new `KB_RAG_KEYS` entry (plus RBAC check in the PATCH path).
3. Registry and the `MigrationExecutor` implementations; extract script logic from `.mjs`; golden CLI tests.
4. `GateFamily`, `GateEnvBuilder`, `MigrationGuardService`; make CLI scripts call it.
5. `PlanHasher`, `PlanStore`, `PlanService`.
6. `JobLock`, `JobStore`, `JobRunner`, `JobRecovery`, redactor; call recovery at server start.
7. Backup lib extraction from `backup-postgres.mjs`; `BackupService`.
8. Routes, middleware, wiring in `routes/admin/index.ts` (including the project-guard skip entry).
9. UI page, `PAGES` entry, `renderPage` case; run `design_gate_run` on the new JS and HTML.
10. Tests, docs (mem and tool docs for the new setting and endpoints), DPG and RLN updates.

## 16. Risks and open items
| # | Item | Mitigation |
|---|------|------------|
| R1 | Vector and backlog scripts run top-level code on `process.env`; extraction is the largest change | Golden-output tests before and after; extract one family at a time |
| R2 | Long REINDEX holds ACCESS EXCLUSIVE; a UI user may start it at a bad time | Risk text in the list, Plan warning, typed confirmation; cancel is not offered for REINDEX |
| R3 | `index.html` is a 167 KB monolith | New code lives in separate files; only two small edits in `index.html` |
| R4 | Rate limiter reuse not yet checked | Checklist item 8 |
| R5 | Audit chain is tamper-evident only against partial edits | Documented residual risk; a verify endpoint is a follow-up |
| R6 | Backup record is not a restore proof | UI wording and DPG manual restore step |

### Diagram Index
| # | Diagram | Image | Source (editable) |
|---|---------|-------|-------------------|
| 1 | Architecture | [architecture.png](diagrams/architecture.png) | [architecture.drawio](diagrams/architecture.drawio) |
| 2 | Plan, apply, verify sequence | [sequence-plan-apply-verify.png](diagrams/sequence-plan-apply-verify.png) | [sequence-plan-apply-verify.drawio](diagrams/sequence-plan-apply-verify.drawio) |
| 3 | Job state machine | [state-job.png](diagrams/state-job.png) | [state-job.drawio](diagrams/state-job.drawio) |
