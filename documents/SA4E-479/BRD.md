# Business Requirements Document (BRD)
## SA4E — SA4E-479: Admin Migrations Console (epic SA4E-459)

## Document Information
| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-479 (story under epic SA4E-459, created for this feature; status untouched, "To Do") |
| Title | Admin Migrations Console: plan / apply / verify controlled DB migrations from the server admin page |
| Author | BA Agent |
| Version | 1.0 |
| Status | Draft for review |
| Branch | SA4E-445 (local commits only, prefix `SA4E-459:`) |
| Origin | User request: "Tôi cần trang server admin có phần migration để tương tác" |

## Revision History
| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-05 | BA Agent | Initial BRD from the task brief, Jira epic review and source inspection |

## 1. Business Context
Epic SA4E-459 (KB/RAG) added database changes that the server deliberately does **not** apply at start-up. At boot only migrations 003-007 and 008 (columns and operational indexes; no extension, no HNSW build) run. The following are **controlled-only** and are today run by an operator from a shell, with environment flags and npm scripts:

| Migration | Story | Today's operator path |
|-----------|-------|-----------------------|
| 009 pending_task_backlog (+ backfill/dedupe) | SA4E-468 | `kb:backlog:*` |
| 010 add_knowledge_chunk + 020 project_id | SA4E-460 | `kb:chunk:migrate:plan/apply/verify` |
| 011 kb_graph_unique_index | SA4E-471 | controlled runner |
| 022 generation_tables | SA4E-462 | controlled runner |
| Vector store v2 migrate / drain (pgvector, HNSW) / rollback | SA4E-467 | `kb:vector:*` |
| Backlog drain / requeue / hash | SA4E-468 | `kb:backlog:*` |
| Doc-graph backfill | SA4E-471 | `kb:docgraph:backfill:*` |

Consequences when they are not applied: hybrid `mem_search` degrades to lexical-only with `HYBRID_CHUNK_SCHEMA_MISSING`, and generation health reports `MIGRATION_V022_NOT_APPLIED`. The CLI path requires environment gates (`KB_CHUNK_ALLOW_WRITE`, `KB_CHUNK_BACKUP_VERIFIED`, `KB_CHUNK_ALLOW_PROD`) and a production-database guard. This is error-prone and needs shell access to the server.

## 2. Problem Statement
Operators cannot see which controlled migrations are applied, cannot review what a migration will do, and must use CLI and environment flags to run it. They need an interactive, safe, audited way to do this from the backend server admin page.

## 3. Objectives
| ID | Objective |
|----|-----------|
| O-1 | One screen shows the state of every controlled migration and the target database. |
| O-2 | Operators can Plan, Apply, Verify (and Rollback where a tested rollback exists) from the browser. |
| O-3 | Production safety is at least as strong as the CLI: the UI reuses the same guard logic, never bypasses it. |
| O-4 | Every apply is attributable (who, when, what, plan hash, result). |
| O-5 | CLI scripts keep working as thin wrappers over the same services. |

## 4. Scope
**In scope:** Migrations section in the admin UI; admin REST API; extraction of script logic into importable services; background jobs with a single-job lock; backup record/trigger; admin setting allowing UI-driven production migrations; tests; documents; operator procedure update.

**Out of scope:** new migrations; changes to the boot-time migration path; changing existing CLI guard semantics; running anything against production `sa4e_db`; arbitrary SQL or script execution; pushing to remote; changing Jira statuses.

## 5. Stakeholders
| Role | Interest |
|------|----------|
| Server operator / admin | Runs migrations safely without a shell |
| Security / auditor | Needs a tamper-evident trail and no new attack surface |
| DevOps | Procedure in DPG/RLN; backup handling |
| Developer | Single code path for CLI and UI |

## 6. User Stories and Acceptance Criteria

### US-01 View migration status (requirement 1)
As an operator I want a list of all controlled migrations with their status so that I know what the target database still needs.
- AC-01.1 Each row shows id, story, description, status (`not-applied`, `partially-applied`, `applied`, `drift`, `failed`), applied-at from the ledger, prerequisites and a risk note (for example "REINDEX takes an ACCESS EXCLUSIVE lock").
- AC-01.2 The page shows the current target database name and engine (SQLite or PostgreSQL), pgvector presence and version, and backup status.
- AC-01.3 If the target database cannot be identified or the ledger is unreadable, the page shows an error and offers no write action (fail-closed).

### US-02 Plan a migration
As an operator I want a dry-run showing exact SQL, effects and row counts so that I can review before changing anything.
- AC-02.1 Plan performs no writes.
- AC-02.2 The result shows SQL/effects, row counts and a plan hash with an expiry time.
- AC-02.3 Plan result is shown in the UI; errors are shown, never swallowed.

### US-03 Apply a migration safely (requirement 2)
As an operator I want to apply a planned migration so that the database reaches the required schema.
- AC-03.1 Apply requires the admin role (existing JWT/RBAC): unauthenticated gets 401, non-admin gets 403.
- AC-03.2 Apply requires a successful, unexpired Plan whose hash is bound to the request; a tampered or expired hash is refused.
- AC-03.3 On a production database Apply additionally requires a verified backup record, a typed confirmation of the exact database name, and the admin setting that allows UI-driven production migrations turned ON.
- AC-03.4 The setting defaults to OFF for production and ON for dev/UAT, and is editable on the kbRag/admin config screen.
- AC-03.5 The UI path sets the CLI environment gates only internally after all UI-level checks pass; CLI guards (`KB_CHUNK_ALLOW_PROD` etc.) are not weakened.
- AC-03.6 An audit entry (user, time, migration id, plan hash, database, result) is written in the existing audit mechanism for every apply, refusal and rollback.
- AC-03.7 A second Apply on an already applied migration is a no-op with 0 changes.
- AC-03.8 The client can never supply SQL, file paths or script names; only registry ids are accepted.

### US-04 Run long jobs in the background
As an operator I want drain, backfill and REINDEX to run as jobs so that the page is not blocked.
- AC-04.1 Jobs show progress and logs and survive a page reload.
- AC-04.2 Only one migration job runs at a time (lock); a second request gets a clear "job already running" response.
- AC-04.3 Cancel is offered only where it is safe (drain, backfill), not mid-DDL.

### US-05 Verify
As an operator I want a read-only verify so that I can confirm the result.
- AC-05.1 Verify returns pass/fail with details and updates the status (applied, drift, failed).

### US-06 Rollback where supported
- AC-06.1 Rollback plan/apply exists only for migrations with a tested rollback (the vector rollback, `rollback-vectors.mjs`). Other rows show no Rollback button.
- AC-06.2 Rollback uses the same guards as Apply.

### US-07 Backup record
As an operator I want to record or trigger a backup so that production apply can proceed.
- AC-07.1 If `pg_dump` is usable by the server process, the UI can trigger the existing `db:backup` logic.
- AC-07.2 Otherwise the UI records a verified backup (path, checksum, time, recorder) and says why triggering is unavailable.
- AC-07.3 Backup record expires and is tied to the database name.

### US-08 Non-functional safety
- AC-08.1 Rate limiting on the new endpoints; no secrets in responses or logs.
- AC-08.2 CSRF protection consistent with admin routes (see FSD section 9).
- AC-08.3 Concurrency, audit tampering, SSRF and arbitrary command execution are covered in a threat model.

## 7. Business Rules
| ID | Rule |
|----|------|
| BR-01 | Guard logic exists once and is shared by CLI and UI. |
| BR-02 | Production writes require: admin role, plan hash, verified backup, typed DB name, prod opt-in setting ON, audit entry. |
| BR-03 | Fail-closed: unknown target, unreadable ledger or unreadable setting means refuse. |
| BR-04 | Only registry ids are accepted from clients. |
| BR-05 | One migration job at a time. |
| BR-06 | Rollback is exposed only where a tested rollback exists. |
| BR-07 | Development and tests never touch `sa4e_db`; only `sa4e_db_uat` in throw-away schemas. |
| BR-08 | Jira status is never changed by this work. |

## 8. Decisions on Open Points (with evidence)
| # | Question | Decision | Evidence |
|---|----------|----------|----------|
| D-1 | Rollback for every migration? | No. Only migrations with an existing tested rollback: vector v2 (`rollback-vectors.mjs`, plan/apply). Others are forward-only and the UI says so. | Only `kb:vector:rollback*` exists in `package.json`; 009/010/011/022 have no rollback script. |
| D-2 | Backup trigger from UI feasible? | Capability-detected at runtime: if `pg_dump` runs for the server process and target is PostgreSQL, the "Create backup" button reuses `backup-postgres.mjs` logic. If not, "Record verified backup" (path, SHA-256, size, time) is the supported route. SQLite uses file copy. The UI states which mode is active. | `db:backup` runs `scripts/db/backup-postgres.mjs`, which depends on a `pg_dump` binary that a deployed server container may lack. |
| D-3 | CSRF approach | Admin auth is a Bearer JWT in the `Authorization` header, not a cookie, so classic CSRF does not apply. We still require a custom header and an Origin check on mutating routes for defense in depth. | `context.ts` reads the `Authorization` header; no CSRF middleware exists in `server/`. |

## 9. Assumptions and Dependencies
- Admin portal, JWT/RBAC (`RBAC_MANAGE` permission) and `recordAudit` exist (`admin/db/audit.ts`).
- kbRag config screen and `config-kbrag.ts` (SA4E-461) are the pattern for the new setting.
- Controlled migrations registry `controlled-migrations.ts` and `ChunkSchemaReconciler` are reused.
- PostgreSQL UAT instance `sa4e_db_uat` for parity tests; isolated test credentials.
- Dependencies: SA4E-460, 461, 462, 467, 468, 471.

## 10. Non-Functional Requirements
| ID | Requirement |
|----|-------------|
| NFR-01 | Status list loads in under 2 s on a 20-migration registry (no heavy row counts; counts only in Plan). |
| NFR-02 | Job state survives page reload and server-side polling interval of 2 s. |
| NFR-03 | Code standards: 200 lines per file, 20 lines per function, zod payloads, no swallowed exceptions. |
| NFR-04 | Rate limit: at most 30 requests per minute per user on mutating routes. |
| NFR-05 | Accessibility: dialogs keyboard operable; status not conveyed by colour alone. |

## 11. Risks
| Risk | Mitigation |
|------|-----------|
| Operator applies to the wrong database | Target name always visible; typed confirmation |
| REINDEX lock blocks production traffic | Risk note and plan warning; backup and maintenance window |
| UI becomes a bypass of CLI guards | Single guard module, tested for parity |
| Server restart mid-job | Job record persisted; job marked `interrupted`, re-plan required |

## 12. Diagrams
![Business flow](diagrams/business-flow.png)
![Use cases](diagrams/use-case.png)

### Diagram Index
| # | Diagram | Image | Source (editable) |
|---|---------|-------|-------------------|
| 1 | Business flow | [business-flow.png](diagrams/business-flow.png) | [business-flow.drawio](diagrams/business-flow.drawio) |
| 2 | Use cases | [use-case.png](diagrams/use-case.png) | [use-case.drawio](diagrams/use-case.drawio) |

## 13. Glossary
| Term | Definition | Avoid |
|------|-----------|-------|
| Controlled migration | A migration never run at boot; applied only through plan, apply, verify | auto-migration |
| Plan | Dry-run showing effects and a plan hash; no writes | preview |
| Plan hash | Digest binding an apply request to one reviewed plan | token |
| Migration job | Background run of an apply/drain/backfill, one at a time | task |
| Ledger | Table recording applied migrations with time and actor | log |
| Prod opt-in setting | Admin setting allowing UI-driven production migrations | prod flag |
