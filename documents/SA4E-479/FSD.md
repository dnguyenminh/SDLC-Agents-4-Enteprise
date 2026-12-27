# Functional Specification Document (FSD)
## SA4E — SA4E-479: Admin Migrations Console (epic SA4E-459)

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-479 |
| Related BRD | BRD.md (this folder) |
| Version | 1.0 (BA draft; TA enrichment follows) |

## 1. Overview
A "Migrations" section in the backend admin page (`backend/src/viewer/admin/index.html`) backed by REST endpoints under `/api/admin/migrations` (admin router, `backend/src/server/routes/admin/`). A fixed server-side registry maps migration ids to existing services. All guard decisions are made by one shared guard module that the CLI scripts also call.

![System context](diagrams/system-context.png)

## 2. Migration Registry (fixed, server-side)
| Registry id | Story | Backing logic (existing) | Plan | Apply | Verify | Rollback | Job type |
|-------------|-------|--------------------------|------|-------|--------|----------|----------|
| `m009-backlog-schema` | SA4E-468 | `009-pending-task-backlog` | yes | yes | yes | no | short |
| `m010-chunk-schema` | SA4E-460 | `ChunkSchemaReconciler` (010 + 020) | yes | yes | yes | no | short |
| `m011-graph-unique-index` | SA4E-471 | `011-kb-graph-unique-index` | yes | yes | yes | no | short (index build; lock risk) |
| `m022-generation-tables` | SA4E-462 | `022-generation-tables` | yes | yes | yes | no | short |
| `v467-vector-migrate` | SA4E-467 | `migrate-vectors` logic | yes | yes | yes | yes (`rollback-vectors` logic) | long |
| `v467-vector-drain` | SA4E-467 | `drain-vectors` logic (HNSW build/REINDEX) | yes | yes | yes | no | long, cancellable |
| `b468-backlog-drain` | SA4E-468 | `drain-backlog` / `requeue` / `hash` logic | yes | yes | yes (metrics) | no | long, cancellable |
| `g471-docgraph-backfill` | SA4E-471 | `kb-doc-graph/backfill` logic | yes | yes | yes | no | long, cancellable |

The registry is the only source of ids. Prerequisites are data in the registry (for example `m010-chunk-schema` requires pgvector for vector steps; `v467-vector-drain` requires `v467-vector-migrate` applied).

## 3. Status Model
| Status | Meaning |
|--------|---------|
| `not-applied` | No ledger row and schema absent |
| `partially-applied` | Some steps present (for example column present, index missing; drain incomplete) |
| `applied` | Ledger row present and verify passes |
| `drift` | Ledger row present but verify finds schema differences |
| `failed` | Last job failed or was interrupted |

![State](diagrams/state-migration.png)

## 4. Use Cases

### UC-01 View status
- Main: operator opens Admin > Migrations. UI calls `GET /api/admin/migrations`. The page shows the target banner (database name, engine, pgvector version or "absent", backup status) and the table of section 2 with status, applied-at, prerequisites, risk note.
- Alternative: engine is SQLite: pgvector shows "not applicable"; vector migrations show "PostgreSQL only".
- Exception E1: target database cannot be identified, or the ledger query fails: API returns `503 TARGET_UNKNOWN` or `503 LEDGER_UNREADABLE`; UI shows the error and disables all write buttons.

### UC-02 Plan
- Main: operator clicks Plan. `POST /migrations/{id}/plan`. Server runs the service in dry-run mode, stores the plan (id, hash, target DB, user, expiry 15 min) and returns SQL/effects, row counts and warnings. UI shows the result and the plan hash.
- Exception E1: prerequisite not met: `409 PREREQUISITE_NOT_MET` with the missing id.
- Exception E2: dry-run fails: `500 PLAN_FAILED` with a sanitized message.

### UC-03 Apply
- Preconditions: unexpired plan, same user and target DB.
- Main: operator clicks Apply, UI shows the confirmation dialog (database name, plan summary, risk note, backup status, text field for the database name), and sends `POST /migrations/{id}/apply`. Guard evaluates in this order and stops at the first failure: (1) authenticated, (2) admin role, (3) target identified, (4) job lock free, (5) plan exists, hash matches, not expired, same target, (6) if production: prod opt-in setting ON, (7) if production: verified backup record for this database within its validity window, (8) typed database name equals the target. On success the server writes the audit entry "apply started", sets the CLI gate values in-process for this call only, starts the job and returns `202` with the job id.
- Alternative: non-production target (dev/UAT): steps 6 to 8 are skipped; the backup is advisory; plan hash and audit still apply.
- Exception E1: any guard failure returns the error code in section 6, writes an audit entry "apply refused" with the reason, and the UI shows the message.
- Exception E2: job fails: status `failed`, audit entry with result, logs retained.
- Idempotency: a second Apply on an `applied` migration plans 0 changes and finishes with `changes: 0`.

![Sequence](diagrams/sequence-apply.png)

### UC-04 Verify
`POST /migrations/{id}/verify`: read-only; runs on the request thread for short checks or as a job for long ones; returns pass/fail and details; updates the status.

### UC-05 Rollback (vector only)
`POST /migrations/v467-vector-migrate/rollback/plan` and `/rollback/apply`; the same guard chain as Apply with its own plan hash. Other ids return `405 ROLLBACK_NOT_SUPPORTED` and the UI does not render the button.

### UC-06 Backup
- `GET /migrations/backup` returns capability (`canTrigger`, reason) and the latest record.
- `POST /migrations/backup/trigger`: only if `canTrigger`; runs the same backup logic as `db:backup`; stores a record (path, SHA-256, size, time, user, database name).
- `POST /migrations/backup/record`: body `{path, sha256, sizeBytes, takenAt, note}`; the server checks that the file exists under the configured backup directory, recomputes the SHA-256, and refuses on mismatch. The client path must resolve inside the backup directory (no traversal).

### UC-07 Jobs
`GET /migrations/jobs/{jobId}` (status, progress, last N log lines), `GET /migrations/jobs/{jobId}/events` (SSE, same pattern as `/api/admin/sse`; the UI falls back to 2 s polling), `POST /migrations/jobs/{jobId}/cancel` (only for cancellable job types; otherwise `409 NOT_CANCELLABLE`). Job records are persisted so they survive a page reload; after a server restart a `running` job becomes `interrupted`.

### UC-08 Prod opt-in setting
New kbRag key `allowUiProdMigrations` (boolean). Default OFF when the target is the production database, ON otherwise. Changing it uses the existing `PATCH /config/kbRag/{key}` path with its audit history and the env-lock behaviour. It appears on the kbRag configuration screen with a warning text.

### UC-09 Audit review
Audit entries use the existing `recordAudit` mechanism and are visible on the existing audit page with action names `MIGRATION_PLAN`, `MIGRATION_APPLY_START`, `MIGRATION_APPLY_RESULT`, `MIGRATION_APPLY_REFUSED`, `MIGRATION_ROLLBACK`, `MIGRATION_VERIFY`, `BACKUP_RECORD`, `BACKUP_TRIGGER`, `JOB_CANCEL`.

## 5. Business Rules
| ID | Rule | Source |
|----|------|--------|
| BR-01 | Guard logic is one module used by CLI and UI | BRD |
| BR-02 | Production apply needs the checks of UC-03 steps 1 to 8 | BRD |
| BR-03 | Fail-closed on unknown target, unreadable ledger, unreadable setting | BRD |
| BR-04 | Only registry ids; no SQL, paths or script names from the client | BRD |
| BR-05 | Single running job (lock); lock released on finish, failure, cancel or startup recovery | BRD |
| BR-06 | Plan expires after 15 minutes and is bound to user, target database and migration id | FSD |
| BR-07 | Backup record valid for 24 hours and tied to the database name | FSD |
| BR-08 | Rollback only where a tested rollback exists | BRD D-1 |
| BR-09 | Audit write failure on apply start aborts the apply (no unaudited change) | FSD |
| BR-10 | No secrets (connection strings, passwords) in responses, logs or audit details | BRD |

## 6. API Specification (all under `/api/admin/migrations`, zod-validated, JSON)
Common: Bearer JWT; admin permission `RBAC_MANAGE`; mutating routes require header `X-SA4E-Admin-Action: migrations` and an `Origin` that matches the server host; rate limit 30/min/user on mutating routes.

| Method and path | Request | Success | Errors |
|-----------------|---------|---------|--------|
| GET `/` | none | `{target:{database,engine,pgvector,isProduction}, backup:{...}, setting:{allowUiProdMigrations}, migrations:[{id,story,description,status,appliedAt,prerequisites,risk,actions}]}` | 401, 403, 503 |
| POST `/{id}/plan` | `{}` | `{planId, planHash, expiresAt, effects:[...], sql:[...], rowCounts:{...}, warnings:[...]}` | 400 `UNKNOWN_MIGRATION`, 409, 500 |
| POST `/{id}/apply` | `{planId, planHash, confirmDatabase?, backupId?}` | `202 {jobId}` | 400, 401, 403, 409 `JOB_RUNNING`, 409 `PLAN_EXPIRED`, 409 `PLAN_MISMATCH`, 403 `PROD_UI_DISABLED`, 412 `BACKUP_REQUIRED`, 412 `CONFIRMATION_MISMATCH`, 503 |
| POST `/{id}/verify` | `{}` | `{ok, checks:[...], status}` | 400, 409, 500 |
| POST `/{id}/rollback/plan`, `/rollback/apply` | as plan / apply | as plan / apply | 405 `ROLLBACK_NOT_SUPPORTED` plus apply errors |
| GET `/jobs/{jobId}` | none | `{id, migrationId, state, progress, startedAt, endedAt, logTail}` | 404 |
| GET `/jobs/{jobId}/events` | none | SSE stream of the same record | 404 |
| POST `/jobs/{jobId}/cancel` | `{}` | `{state}` | 409 `NOT_CANCELLABLE` |
| GET `/backup` | none | `{canTrigger, reason, latest}` | 503 |
| POST `/backup/trigger` | `{}` | `{backupId, path, sha256, takenAt}` | 409 `TRIGGER_UNAVAILABLE`, 500 |
| POST `/backup/record` | `{path, sha256, sizeBytes, takenAt, note?}` | `{backupId}` | 400, 422 `CHECKSUM_MISMATCH` |

Error body: `{ "error": "<CODE>", "message": "<human text>", "details": {...} }`. The `confirmDatabase` and `backupId` fields are required only for production targets.

## 7. UI Specifications (admin page)
Wireframes are not required for this ticket by the brief; the real screens are captured in the UG from the running build. Screen inventory:

| Screen / state | Elements |
|----------------|----------|
| Migrations list | Target banner; backup panel (status, Create or Record backup); table with status badge (icon plus text), applied-at, prerequisites, risk, actions Plan / Apply / Verify / Rollback (conditional) |
| Plan result panel | Effects list, SQL (read-only), row counts, warnings, plan hash, expiry countdown |
| Apply confirmation dialog | Database name, summary, risk, backup status, field "type the database name", Confirm disabled until it matches (server re-checks) |
| Running job | Progress bar, log tail, Cancel (only if allowed), lock notice for others |
| Verified | Success banner and updated status |
| Errors | Inline error with code and message; never a silent failure |
| Config screen | New switch `allowUiProdMigrations` with warning |

## 8. Data Specifications
| Entity | Fields | Storage |
|--------|--------|---------|
| Plan | planId, migrationId, planHash, database, userId, createdAt, expiresAt, kind (apply or rollback) | in-memory store with TTL (re-plan after restart is acceptable) |
| Job | jobId, migrationId, planHash, userId, state (`queued`, `running`, `succeeded`, `failed`, `cancelled`, `interrupted`), progress, logs (capped) | table `migration_jobs` (created by a non-controlled admin DDL outside any transaction) |
| Backup record | backupId, database, path, sha256, sizeBytes, takenAt, recordedBy, mode (`triggered` or `recorded`) | table `migration_backups` |
| Ledger | existing migration ledger | unchanged, read only here |

The plan hash is a SHA-256 over (migrationId, database, engine, canonical effects, ledger snapshot); the apply re-computes the live state hash and refuses (`PLAN_MISMATCH`) if the database changed since the plan.

## 9. Security Requirements
| Threat | Control |
|--------|---------|
| Privilege escalation | Admin permission checked on every route; 401 and 403 tested |
| CSRF | Bearer header auth, plus custom header and Origin check on mutating routes |
| Arbitrary SQL, path or command | Registry ids only; zod strict schemas; no shell execution from request values; backup path resolved inside the backup directory |
| Tampered plan | Hash bound to migration, database, user, state; TTL |
| Concurrency | Single job lock held in-process and persisted; startup recovery |
| Audit tampering | Append-only use of the existing audit; audit-first rule BR-09; no update or delete route |
| Secret leakage | Sanitised target description (name and engine only) |
| SSRF | No client-supplied URL accepted anywhere |
| Wrong target | Target banner and typed confirmation; fail-closed if unidentifiable |

## 10. Non-Functional
Status response under 2 s; log tail capped at 500 lines; SSE heartbeat 15 s; every function at most 20 lines; every file at most 200 lines; models under `models/`.

## 11. Test Expectations (feed STP/STC)
Registry; guards (each failure code); plan-hash binding and expiry; lock; audit entries; RBAC 401/403; production refusals (no backup, wrong name, tampered hash, setting off); SQLite and PostgreSQL parity on isolated `sa4e_db_uat` schemas for apply, verify and idempotent second apply (0 changes); UI test of the section; CLI parity test proving CLI and UI call the same guard module. Nothing runs against `sa4e_db`.

## 12. Open Issues for TA
| # | Issue |
|---|-------|
| OI-1 | Confirm where `migration_jobs` and `migration_backups` DDL belongs relative to the controlled registry (must not be a controlled migration itself). |
| OI-2 | Confirm in-process lock suffices for a single server instance, or add an advisory lock for multi-instance deployments. |
| OI-3 | Extract script logic from `.mjs` into TypeScript services without changing CLI output. |

### Diagram Index
| # | Diagram | Image | Source (editable) |
|---|---------|-------|-------------------|
| 1 | System context | [system-context.png](diagrams/system-context.png) | [system-context.drawio](diagrams/system-context.drawio) |
| 2 | Apply sequence | [sequence-apply.png](diagrams/sequence-apply.png) | [sequence-apply.drawio](diagrams/sequence-apply.drawio) |
| 3 | Migration state | [state-migration.png](diagrams/state-migration.png) | [state-migration.drawio](diagrams/state-migration.drawio) |
