# FSD-TECH-NOTES — Wave 1 (`SA4E-460` + `SA4E-463`)

> Companion of `documents/SA4E-460/FSD.md` (the same D44 dossier). **This is the input for the SA's TDD.**
> Every entry is a contract the SA must formalise, a deviation the SA must acknowledge, or a question the SA must answer. **FSD v1.1 (2026-12-18)** amends two points per `documents/SA4E-460/DISCREPANCY.md`: the trust-tier primitive is the **new** `TrustTierClassifier` (DISC-1) and `knowledge_chunk_vector` is **0..1 row per chunk** — exactly 1 row for a published chunk, 0 rows for a quarantined, blocked or model-mismatched chunk (DISC-2).

## 1. The API contracts that still need formalising

| # | Contract | What the SA must decide | FSD anchor |
|---|----------|-------------------------|------------|
| N-01 | `GET /api/v1/kb/chunk/stats` and `/kb/chunk/health` | The route module, the SQL behind each counter, and whether they reuse `kb-vector-stats.ts` or a sibling builder | §3.6.6, §3.6.7 |
| N-02 | `GET /api/v1/kb/quarantine` and `POST /api/v1/kb/quarantine/:id/review` | The storage mechanism of the quarantine (a table vs a column + a side table) and the definition of the review role | §3.6.8, §3.4.3 |
| N-03 | `GET /api/v1/kb/audit` | The pagination, the redaction of `details` and the project scoping of the read | §3.6.10 |
| N-04 | The `mem_ingest_file` response | The MCP string envelope vs a JSON envelope — the FSD keeps the shipped string form and extends its payload | §3.6.1 |
| N-05 | `mem_search` with `detail = true` | The chunk-grounding block shape and the `search_log` INSERT | §3.6.2, §3.4.5 |
| N-06 | The C2 CLI aliases | The command names, the env guard names (`KB_CHUNK_ALLOW_WRITE`, `KB_CHUNK_BACKUP_VERIFIED`, `KB_CHUNK_ALLOW_PROD`) and the exit codes | §3.6.9 |
| N-07 | The `memory_audit` extension | The DDL for `actor` + `project_id` + `actor_source` and the backfill of the historical rows | §3.4.4, §4.6 |

## 2. The data-model assumptions

| # | Assumption | Consequence if it is wrong |
|---|-----------|-----------------------------|
| A-01 | **Option A** — a parallel `knowledge_chunk` + `knowledge_chunk_vector`; `knowledge_vectors` is untouched | Option B changes the `knowledge_vectors` cardinality and breaks the artefact `ac3b0db8` (FSD §4.4) |
| A-02 | The chunk body is stored **masked** — the raw text is never persisted | The B-19 evidence (`ac1.7`, `ac4.3`) would have to scan a second raw column |
| A-03 | The trust tier lives on the chunk **and** the quarantine is a separate logical record | The review workflow loses the reviewer, the resolution and the timestamps (§3.4.3, FSD Q3) |
| A-04 | The schema ledger is a **new** durable table, written in the same transaction as the migration | A non-transactional ledger re-opens the C2 half-apply hole |
| A-05 | `actor` is `TEXT NOT NULL` and the `system` sentinel is allowed | A fail-closed actor would block the background drain, the reindex and the CLI (§3.8.6, FSD Q4) |
| A-06 | The chunk vector is a pgvector column on PostgreSQL and a BLOB on SQLite | The parity assertion is on the business outcome, not the bytes (§10.6) |

## 3. The deviations from the BRD

| # | Deviation | Reason |
|---|-----------|--------|
| D-01 | The FSD does not restate the 21 ACs | The BRD owns the business scope; two sources of truth is a defect |
| D-02 | §4 contains **no** DDL | The DDL belongs to the SA's TDD (the SM brief) |
| D-03 | The vector read-path `project_id` predicate is **not** specified | Wave 2 — `SA4E-461` (C4 / B-20); only the contract and the handoff are here |
| D-04 | No web-ingest contract appears | AC1.8 is out of Wave 1 — the dedicated Story `SA4E-478` (Jira id 14366) |
| D-05 | The AC4.1 / AC4.2 **implementation** is not specified, only the guardrail contract | The answer path is Wave 4 — `SA4E-462` |
| D-06 | The raw-error leak of the vector routes is recorded, not fixed | It is the B-16 minor, not a Wave 1 AC |
| D-07 | The BA's `wave1-business-flow.drawio` is referenced, not rewritten | The diagram is signed (commit `e614e7cb`) |

## 4. The open technical questions for the SA

| # | Question | The FSD's default | The SA must answer |
|---|----------|-------------------|--------------------|
| Q-A | The trust-tier storage mechanism | A dedicated quarantine record + a `quarantine_state` discriminator on the chunk | Column, enum or side table — and the migration that creates it |
| Q-B | The chunk budget | 512 tokens preferred, hard ceiling 4 000 characters (`EMBEDDING_TEXT_LIMIT`) | The exact token ceiling and the tokenizer used for `token_count` |
| Q-C | AC1.6 — reuse or remove `Chunker` / `BodyExtractor` | **Reuse** them in the KB ingest path (they are dead code today) | Reuse (a wiring change) or delete (with the tests) — the outcome must be unambiguous |
| Q-D | The audit retention period | Not specified by the FSD | The retention policy of `memory_audit` and the production growth |
| Q-E | The ledger table and the migration version | `011+` is reserved for the backlog; 010 owns the chunk entities | The exact DDL, the unique constraint on `version` and the `applied_by` semantics |
| Q-F | The `search_log` extension | `actor` + `project_id` + `scope` + `entry_id` added | Whether the columns are nullable for the historical rows and how they are backfilled |
| Q-G | The unknown actor | The `system` sentinel with `actor_source = "sentinel"` | Confirm or override — the SM owns this call (FSD Q4) |

## 5. What the SA must NOT do

1. Do not write a chunk vector into a second model space (the G-2 gate, `documents/SA4E-467/TDD.md:2167`).
2. Do not let the boot path apply migration 010 — the C2 gate is the only apply path.
3. Do not redesign `PiiDetector` / `CredentialDetector` / `ContentMasker` — wire them (B-19); `MaskingMiddleware.classifyEntry` stays a private **sensitivity** classifier (`PUBLIC`/`INTERNAL`/`RESTRICTED`) and is **not** the trust-tier source (DISC-1).
4. Do not expose the vector read path — that is Wave 2 (`SA4E-461`) with the `project_id` predicate (C4 / B-20).
5. Do not write to the production `sa4e_db` — Wave 1 is UAT-only (`sa4e_db_uat`).
6. Do not change `knowledge_vectors` — the 1-row-per-entry invariant belongs to 467 and the artefact `ac3b0db8` depends on it.
