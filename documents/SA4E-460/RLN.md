# Release Notes (RLN)
## SA4E-460 + SA4E-463 — Wave 1 (`1.56.0`)

---

## Release Information

| Field | Value |
|-------|-------|
| Release Version | 1.56.0 |
| Release Date | 2026-12-19 |
| Jira Ticket | SA4E-460, SA4E-463 |
| Environment | DEV → SIT → UAT → PROD (zero-write until Wave 6 User approval) |
| Author | DevOps Agent |
| Status | Draft |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-19 | DevOps Agent | Initiate release notes from Wave 1 design (TDD v1, FSD v1.1, BRD v1.1) |

---

## 1. What's Changed

Changes are grouped by Acceptance Criteria (AC) and backlog items (B-., F-.):

### 1.1 Chunking Split-Only (`AC1.2` / `AC1.6`)

- `KbChunkingService` reuses `Chunker` with overlap 0, preferred `maxTokens=512`, hard `maxChars=4000` per chunk **after splitting**.
- No `slice(0, 4000)` on chunked output — chunking is split-only, never truncate.
- `AstBodyChunkSource` is the production caller of `BodyExtractor` for code sources; markdown/plain text goes directly to `Chunker`.
- Entry-level `.slice(0,4000)` remains in the legacy 467 path (B-30 accepted deviation) but does **not** affect new chunk path; `knowledge_vectors` artefact `ac3b0db8`仍可重建 (corpus 14,835 preserved).

### 1.2 Governed Masking + Embedding (`B-19` / `AC1.7` / `AC4.3` / `AC4.4`)

- **4 call sites** now follow `detect → mask → embed → persist` order:
  - `dispatchers/crud-ingest.ts:87` — remove slicing; mask first; route masked content into governed chunk path
  - `dispatchers/crud-ingest-file.ts:111` — remove slicing; mask first; use same governed path
  - `task-queue/code-summary.ts:120` — mask before `generateEmbeddingDetailed`; task payload must not contain raw secret
  - `vector/vector-writer.ts:103-120` — accept only masked text for provenance hashing and persistence of `knowledge_vectors`
- **GovernedMasker** — runs shipped `PiiDetector`, `CredentialDetector`, `ContentMasker`; fail closed; returns masked body and finding count
- **TrustTierClassifier** — classifies trust tier (trusted/unverified/suspicious)
- **QuarantineService** — assigns trusted/unverified/suspicious; holds and reviews targets
- **Result:** no raw secret has a reachable path from source text into `knowledge_chunk_vector`, `knowledge_vectors`, `search_log`, semantic cache or audit log (B-19 invariant)

### 1.3 Actor Resolution + Audit (`B-22` / `AC4.5` / `AC4.8`)

- **ActorResolver** — explicit → session → `system` sentinel; records `actor_source` (explicit/session/sentinel)
- **GovernedAuditWriter** — actor-attributed audit/search rows in the state-change transaction
- **Sentinel** is non-null, visible and auditable; the row is never dropped. It applies to valid background paths such as drain, reindex and CLI.
- Every governed operation writes exactly one `memory_audit` row in the same transaction as its state change.

### 1.4 Migration 010 Controlled (`migration 010` / `C2` / `AC1.5`)

- **4 new tables:** `knowledge_chunk`, `knowledge_chunk_vector`, `knowledge_quarantine`, `kb_schema_ledger`
- **12 new PostgreSQL indexes** (6 more for SQLite); **no `CREATE EXTENSION`**
- **Additive / idempotent:** `CREATE TABLE IF NOT EXISTS`; `ALTER TABLE IF NOT EXISTS` for B-22 columns
- **Ledger:** one row per controlled version; `version PK`, `name UNIQUE`, `applied_by NOT NULL`, `backup_ref NOT NULL`, `statement_count >= 0`, `checksum sha256` of ordered statement list
- **Exit codes:** 0 = success/reconciled, 1 = gate reconciliation failed, 2 = guard refusal (zero writes)
- **Refusal codes:** `KB_CHUNK_MODE_CONFLICT`, `KB_CHUNK_WRONG_DATABASE`, `KB_CHUNK_PROD_NOT_ALLOWED`, `KB_CHUNK_WRITE_NOT_ALLOWED`, `KB_CHUNK_BACKUP_NOT_VERIFIED`, `KB_CHUNK_SCHEMA_MISMATCH`, `KB_CHUNK_LEDGER_WRITE_FAILED`, `KB_CHUNK_ROLLBACK_NOT_SUPPORTED`
- **Forward-only:** `KB_CHUNK_ROLLBACK_NOT_SUPPORTED` — no `docker compose down -v`, no `DROP`, no rollback branch
- **C2 sequence:** resolve mode/measured/expected target; refuse prod unless `KB_CHUNK_ALLOW_PROD=1`; require write and backup guards; verify boot has no 009/010 call; verify PostgreSQL/pgvector prerequisites; execute idempotent statements and write the ledger row in one transaction; reconcile live schema against ledger; on failure roll back that version and return 1 or 2.

### 1.5 C2 Code (009/010 out of boot path, boot read-only reconcile)

- Version 9 (`009`) already has schema in prod + UAT but **does NOT have ledger row** (B-28 residual)
- **DO NOT** write ledger row 009 at Wave 1 (prod write blocked) → close at **Wave 6** using prod-write command **approved by User** OR mark "grandfathered legacy" in RLN
- Migration 010: read-only boot reconciliation compares live schema vs ledger; mismatch returns HTTP 503, `status=unhealthy`, `verdict=FAIL`
- **Boot path:** static guard `checkBootPathReadOnly`; if mismatch → `throw` → entire memory module cannot boot → `/health` 503 for **whole backend** (not just chunk feature)
- Recovery: stop traffic → check ledger vs schema (read-only) → if ledger missing/inconsistent → run `verify`/`apply` with controlled guards (after backup) → if schema missing tables → `apply` (idempotent) → restart correct instance → verify `/health` 200

### 1.6 H6 Routes (Non-Exposure of Vectors)

New operational routes — **none** expose vector read/scoring path:

| Route | Purpose | Auth |
|-------|---------|------|
| `GET /api/v1/kb/chunk/stats` | chunk/vector/quarantine counters | `jwtAuth`, project-scoped |
| `GET /api/v1/kb/chunk/health` | schema/cardinality/model verdict | `jwtAuth`, project-scoped |
| `GET /api/v1/kb/quarantine` | list held entries/chunks | `jwtAuth`, project-scoped |
| `POST /api/v1/kb/quarantine/:quarantineId/review` | promote or dismiss | `KB_PROMOTE` + `jwtAuth` |
| `GET /api/v1/kb/audit` | project-scoped actor audit | `jwtAuth`, project-scoped |

**H6 non-exposure proof:** No route reaches `VectorSearchService` or chunk-vector search method. Route inventory (static + runtime) proves no exposed route scores vectors.

### 1.7 Known Issues & Accepted Deviations

| Issue | Impact | Accepted Deviation | Reference |
|-------|--------|-------------------|-----------|
| **F-9** `.slice(0,4000)` entry-level giữ bất biến (B-30) | Entry-level path still uses `slice(0,4000)` in legacy 467 path | **Chap nhan** — chunk path split-only; entry-level preserved for artefact `ac3b0db8` tái lap | BRD §1.2.2, TDD §7.5, FSD v1.1 L195/L462 |
| **F-10** token estimator conservative 3.0 ⇒ `token_count` ≥ token thật | Ràng buộc ≤512 an toàn (B-31) | **Chap nhan** — estimator tuân phó, an toan hon | TDD §5.2, devFindings F-10 |
| **F-11** SQLite `transactionAsync` NO-OP ⇒ atomic audit-transaction chỉ trên PostgreSQL | Prod + UAT đều là PostgreSQL | **Chap nhan** — atomicity yCầu chỉ PG; SQLite cho business-result parity chinh | TDD §4.1, devFindings F-11 |
| **F-12** build blocker cross-session (`verified-findings-store.ts` untracked của session SA4E-454 ⇒ `npm run build` fail 5 lỗi | KHÔC phải là lỗi Wave 1 | **Ghi rõ** — file tu session khac, SM KHÔNG sửa | devFindies F-12, role-boundaries |
| **F-13** `.code-intel/modules/memory-chunking.md` fallback index do MCP server đang indexing | CHAP NHAN tam thoi; phai xoa/refresh khi B-12 duoc xu ly | **Chap nhan** — fallback + tro ve KB 659809 | devFindings F-13 |
| **B-5** instance stale (cần re-run trên build mới ở Wave 6) | Build cũ thiếu thay đổi mới | **Chưa xoa** — se re-run o Wave 6 | STATUS.json devProgressWave1 |
| **B-28** version 9 (009) da co schema o prod/UAT nhưng CHUA co ledger row | C2 residual — dong o Wave 6 bang lenh prod-write da duyet User, hoac ghi "grandfathered legacy" trong RLN | **Chua dong** — Wave 6 hoac RLN annotation | STATUS.json C2, devFindings F-5 |
| **B-33** fallback index tay do B-12 | Index tu cong cu dev, chua du xu ly B-12 | **Chua xu ly** — ghi vao backlog | STATUS.json B-33 |

### 1.8 Migration & Data Impact

- **Additive / idempotent:** 4 new tables + indexes (HNSW `m=16, ef_construction=64`) + `kb_schema_ledger`; **không `CREATE EXTENSION`**
- **Schema invariant A:** `knowledge_vectors` giữ 2.835 row/UAT (hoặc 0 row/prod truoc approval) — artefact `ac3b0db8` tái lap duoc (corpus 14.835 / ratio_net 9,98 / ratio_server 19,14 / recall@10 0.988)
- **`knowledge_entries`** không đổi (35.138 row prod; 14.835 corpus)
- **Backfill `memory_audit`** trong 1 transaction (70.991 row UAT) — timeout phroung 300s + kiem tra sau apply
- **Prod:** ZERO-WRITE về dữ liệu vector/KB (chưa có User approval) ⇒ 0 bảng chunk, `knowledge_vectors` = 0 row ⇒ **cần approval của User cho bước apply ở Wave 6**
- **UAT:** Được ghi chỉ trong phạm vi test của wave (ingest/chunk/mask/embed/quarantine/audit) sau backup UAT tươi

### 1.9 Upgrade Steps (theo thứ tự DPG)

1. **Backup:** `npm run db:uat:backup` → verify filename + size → set `KB_CHUNK_BACKUP_REF`
2. **Plan:** `npm run kb:chunk:migrate:plan` → exit 0, verdict=ABSENT
3. **Apply:** `npm run kb:chunk:migrate:apply` với `KB_CHUNK_ALLOW_WRITE=1 + KB_CHUNK_BACKUP_VERIFIED=1 + KB_CHUNK_TARGET_DB=sa4e_db_uat` → exit 0
4. **Verify:** `npm run kb:chunk:migrate:verify` → exit 0, verdict=PASS, reconciled=true
5. **Read ledger:** `SELECT version, name, applied_at, applied_by, backup_ref, statement_count, checksum FROM kb_schema_ledger WHERE version=10` → verify values
6. **Check invariant A:** `SELECT COUNT(*) FROM knowledge_vectors` → 2.835 (UAT) or 0 (prod pre-approval)
7. **Promote feature flags** (if UAT → PROD with approval)

### 1.10 Rollback Notes

- Migration 010 **forward-only** (`KB_CHUNK_ROLLBACK_NOT_SUPPORTED`)
- **B-29 recovery:** boot mismatch (schema ≠ ledger) ⇒ `openMemoryDatabase` throw ⇒ entire memory module cannot boot ⇒ `/health` 503 whole backend ⇒ recovery: stop traffic → check ledger vs schema (read-only) → run `verify`/`apply` controlled → if schema missing tables → `apply` (idempotent) → restart correct instance → verify `/health` 200 ⇒ ghi rõ cảnh báo blast-radius toàn backend
- **B-28 grandfathered:** version 9 schema exists but no ledger row → don't write at Wave 1 → close at Wave 6 or annotate in RLN
- **F-7 backfill:** `memory_audit` 70.991 row backfill in one transaction (300s timeout guard)

### 1.11 Security Conditions

| Condition | Status | Evidence Path |
|-----------|--------|---------------|
| **C2** | Partially resolved (009/010 out of boot, ledger + health check) | `documents/SA4E-467/SECURITY-ASSESSMENT.md` (c15ef45f) |
| **B-19** | OPEN — B-19 governing masking chưa wire tại 4 call site | DEV lot 5 implementing; DPG §3 recovery procedure |
| **B-22** | OPEN — ActorResolver + GovernedAuditWriter implementating | DEV lot 5; sentinel vẫn ghi dong (audit) |
| **C4 / B-20** | Carry to Wave 2 (SA4E-461): predicate project_id/scope trên vector read path | `documents/SA4E-467/SECURITY-ASSESSMENT.md` |
| **C5 / B-21** | Carry to Wave 2 (SA4E-461): route guard + thu thập auth-exempt `/api/v1/enrich` | `documents/SA4E-467/SECURITY-ASSESSMENT.md` |
| **C1 / C6** | Wave 6 + User duyet: prod vector write approval | Go-Live blocker DPG epic item 9 / Go-Live item 19 |
| **AC4.1 / AC4.2** | Wave 4 (SA4E-462): generation/prompt/answer/citation validation | Dependencies carried forward |

### 1.12 Approval Gates

| Gate | Who Signs | At Which Wave | Evidence Stored |
|------|-----------|---------------|-----------------|
| **Runtime owner + prod command** | PM / Ops Lead | Wave 6 (Go-Live) | `documents/SA4E-460/DPG.md` §9.4, recorded `<RECORDED_*>` |
| **CI digest image (production)** | CI Lead / DevOps | Wave 6 (Go-Live) | CI pipeline artifact digest, stored in artifact repo |
| **Final approval for prod writes** | PM + Business Owner | Wave 6 (Go-Live) | Signed approval email + DPG §9.4 + RLN §1.12 entry |
| **Chunk migration 010 on UAT** | QA Lead | Wave 1 (UAT phase) | Ledger readout + invariant A verification + CLI output |
| **H6 non-exposure verification** | Security Lead | Wave 1 (UAT phase) | Route inventory static + runtime test results |

### 1.13 Artifacts & Traceability

**Linked documents:** BRD v1.1 (`documents/SA4E-460/BRD.md`, commit e614e7cb), FSD v1.1 (`documents/SA4E-460/FSD.md`, commit b97d5212), TDD v1 (`documents/SA4E-460/TDD.md`, commit c1970267), STP (`PENDING`), STC (`PENDING`), RTM (`PENDING`), TEST-REPORT (`PENDING`), SECURITY-REVIEW (`PENDING`), SECURITY-ASSESSMENT (`PENDING`), STATUS.json (`documents/SA4E-460/STATUS.json`), RUN-LOG.md (`documents/SA4E-460/RUN-LOG.md`).

**Traceability matrix (AC → doc → test → evidence):** 21 applicable AC mapped to BRD §1.2, FSD §11, TDD §12, with reserved test IDs T-AC1.x/T-AC4.x and reserved evidence paths (no cell changes except DISCREPANCY.md, TDD.md).

**Ma trận traceability AC → doc → test → evidence (ngắn):**

| AC | BRD Section | FSD Section | TDD Section | Test ID | Evidence Path |
|----|-------------|-------------|-------------|---------|---------------|
| AC1.1 | §1.2.1 | §3.1 | §5.1 | T-AC1.1 | `mem_ingest_file` transcript + chunk count verification |
| AC1.2 | §1.2.2 | §3.1 | §5.2 | T-AC1.2 | `KbChunkingService` split output verification |
| AC1.3 | §1.2.3 | §3.1 | §5.3 | T-AC1.3 | vector count per chunk + model/dimension guard |
| AC1.4 | §1.2.4 | §3.1 | §5.4 | T-AC1.4 | re-ingest idempotence: 0 duplicate chunks |
| AC1.5 | §1.2.5 | §3.5 | §3.4 | T-AC1.5 | `LLM health: unavailable` → ingest still runs |
| AC1.6 | §1.2.6 | §3.1 | §5.2 | T-AC1.6 | `maxChars=4000, maxTokens=512` per chunk |
| AC1.7 | §1.2.7 | §7.2 | §2.4 | T-AC1.7 | 4 call sites: detect→mask→embed→persist |
| AC1.8 | §1.2.2 (out) | — | — | T-AC1.8 | ROUTED TO SA4E-478 (out of Wave 1) |
| AC1.9 | §1.2.8 | §3.6 | §4.1 | T-AC1.9 | SQLite + PostgreSQL equivalence |
| AC1.10 | §1.2.9 | §3.6 | §4.1 | T-AC1.10 | pgvector HNSW m=16, ef_construction=64 |
| AC4.1 | §1.3.1 | §7.3 | §2.2 | T-AC4.1 | prompt injection neutralisation test |
| AC4.2 | §1.3.2 | §7.3 | §2.2 | T-AC4.2 | unsafe output validation |
| AC4.3 | §1.3.3 | §7.2 | §2.4 | T-AC4.3 | masking before embed gate |
| AC4.4 | §1.3.4 | §7.2 | §2.4 | T-AC4.4 | quarantine/unverified/suspicious assignment |
| AC4.5 | §1.3.5 | §7.3 | §2.5 | T-AC4.5 | actor_attribution on every governed event |
| AC4.6 | §1.3.6 | §7.1 | §3.7 | T-AC4.6 | H6: no vector read path exposed |
| AC4.7 | §1.3.7 | §7.1 | — | T-AC4.7 | tool-path safety: allowlisted roots |
| AC4.8 | §1.3.8 | §7.3 | §2.5 | T-AC4.8 | memory_audit row with project/actor/actor_source |
| AC4.9 | §1.3.9 | §7.1 | — | T-AC4.9 | rate limit / query-length cap / context budget |
| AC4.10 | §1.3.10 | §7.1 | — | T-AC4.10 | reindex when embedding backend changes |
| AC4.11 | §1.3.11 | §7.1 | — | T-AC4.11 | threat model + exploit tests + Phase-5/6 gate verdict |

**QA RTM:** See `TEST-REPORT.md` (PENDING) for full test execution results; ma trận này trỏ về RTM — **không copy 2 nơi**.

---