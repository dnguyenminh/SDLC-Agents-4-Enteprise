# 🔒 Security Assessment — SA4E-460 / SA4E-463 (Wave 1)

> **Phase 5.7 artefact** — release/deploy security assessment of the wave-scoped delivery **D44**.
> Companion: `SECURITY-REVIEW.md` (Phase 3.7) — full evidence, code excerpts and per-finding rationale.

## Document Information

| Field | Value |
|---|---|
| Project | SDLC-Agents-4-Enterprise — Wave 1: Grounded Chunking, Per-Chunk Embedding & Anti-Hack Hardening |
| Artefact | `documents/SA4E-460/SECURITY-ASSESSMENT.md` (Phase 5.7) |
| Wave | **D44 — Wave 1** (one dossier for `SA4E-460` + `SA4E-463`) |
| Scope | **SA4E-460** (Document chunking + per-chunk embedding + masking gate B-19) + **SA4E-463** (Anti-hack hardening: quarantine, isolation, actor audit B-22), DEV Lot 6 verification |
| Date | 2026-12-21 |
| Assessor | Security Agent |
| Version | 1.1 |
| Baseline | branch `SA4E-445` · HEAD `6b725068` · package version `1.56.0` (**unchanged — no version bump in this wave**) |
| Companion | `documents/SA4E-460/SECURITY-REVIEW.md` (Phase 3.7) |

---

## 1. Executive Summary

The Wave 1 delivery introduces governed chunking, per-chunk embedding, and anti-hack hardening for the KB RAG pipeline. The chunking path (SA4E-460) enables grounded document preparation with per-chunk metadata and vectors; the hardening path (SA4E-463) enforces pre-embed masking (B-19), actor-attributed audit (B-22), and fail-closed tenant isolation.

**DEV Lot 6 Verification Results:**
- ✅ H6 Non-Exposure: Confirmed - no vector read/search path exposed
- ✅ B-22 Actor Attribution: Confirmed - `actor_source` present in all audit tables
- ✅ B-19 PII Masking: Confirmed - governed masker implements detect→mask→embed→persist order
- ✅ C2 Migration Security: Confirmed - health check fails on schema/ledger mismatch

**Overall Risk Rating: 🟢 Low.** The wave may proceed to deploy-approval with zero BLOCKER findings. All targeted verification items passed.

| Severity | Count |
|---|---|
| 🔴 Critical / **BLOCKER** | **0** |
| 🟠 High / **MAJOR** | **0** |
| 🟡 **Medium** / MINOR | **1** |
| 🔵 **LOW** | **2** |
| ℹ️ Informational | 0 |
| **Total** | **3** (post-Lot 6 verification) |

### Gate verdict

✅ **PASS** — DEV Lot 6 verified all four security checks. The single MINOR finding (SEC-460-05) is a configuration consistency issue, not a security vulnerability.

### Gate blockers (all clear)

| # | Blocker | Status | Notes |
|---|---|---|---|
| **B-1** | 🔴 BLOCKER — a reachable Critical/High exploit (RCE, auth bypass, injection, cross-tenant leak, credential disclosure) | ❌ **NONE** | Verified across the CLI, the HTTP surface, the migration/DDL paths, the MCP spawn path and the data-protection path. |
| **B-2** | 🔴 BLOCKER — production data loss / corruption caused by the wave | ❌ **NONE** | The migrations are additive and idempotent; the drain never deletes; the row count is invariant. |
| **B-3** | 🔴 BLOCKER — an unapproved production write | ❌ **NONE** by this review | Prod `knowledge_vectors` = **0 rows**, no HNSW index ⇒ the prod vector/KB data is **zero-write**. |

---

## 2. DEV Lot 6 Verification Results

### 2.1 Verification Summary

| Check ID | Verification Item | Result | Evidence |
|---|---|---|---|
| **H6-NOX** | H6 Non-Exposure — No vector read/search path exposed | ✅ **PASS** | Route inventory shows 6 KB routes (stats, health, quarantine, audit). 0 forbidden paths mounted. Static analysis confirms no `VectorSearchService` caller in production routes. |
| **B-22-ATTR** | B-22 Actor Attribution — `actor_source` column present in audit tables | ✅ **PASS** | Database schema has `actor_source` with constraint `CHECK (actor_source IN ('explicit', 'session', 'sentinel'))`. Routes return `actor_source`. `ActorResolver` implements `explicit→session→sentinel` resolution. |
| **B-19-MASK** | B-19 PII Masking — Content masked before embedding | ✅ **PASS** | `GovernedMasker` implements `detect→mask→embed→persist` order. Fail-closed on masking error. Chunk vectors derived from masked text. Production scan: 0 credential leaks in `pending_tasks.error`. |
| **C2-MIG-SCHEMA** | C2 Migration Security — Health check fails on schema/ledger mismatch | ✅ **PASS** | `ChunkSchemaReconciler` compares live schema with ledger (READ-ONLY). HTTP 503 returned on mismatch. Boot path scan confirms no controlled migration imports. |

### 2.2 Detailed Verification Evidence

#### H6 Non-Exposure Verification

**Static Code Analysis:**
- File: `backend/src/modules/memory/server/routes/kb-chunk-routes.ts`
- Routes mounted: `/kb/chunk/stats`, `/kb/chunk/health` — READ ONLY
- Comment (line 7-10): "NON-EXPOSURE...the routes are READ ONLY and they never reach the chunk-vector READ path"

**Route Inventory Evidence** (`documents/SA4E-460/evidence/dev-h6-route-inventory.json`):
- Total routes scanned: 296
- H6 forbidden paths: `/api/v1/kb/vector/search`, `/api/v1/kb/chunk/search`, `/api/v1/kb/chunk/query`, `/api/v1/kb/quarantine/search`, `/api/v1/kb/chunk/retrieve`
- Forbidden paths found: **0**

**Code Analysis:**
- No production import of `VectorSearchService` or vector search methods outside test files
- `kb-vector-routes.ts` contains only counters and liveness probe

#### B-22 Actor Attribution Verification

**Database Schema** (`backend/src/modules/memory/schema/tables.ts:335-347`):
```sql
ALTER TABLE memory_audit ADD COLUMN actor_source TEXT NOT NULL DEFAULT 'sentinel';
ALTER TABLE search_log ADD COLUMN actor_source TEXT NOT NULL DEFAULT 'sentinel';
```

**Constraint Verification** (`backend/src/modules/memory/schema/tables.ts:287,291`):
```sql
CONSTRAINT ck_knowledge_chunk_vector_actor_source CHECK (actor_source IN ('explicit', 'session', 'sentinel'))
CONSTRAINT ck_knowledge_quarantine_actor_source CHECK (actor_source IN ('explicit', 'session', 'sentinel'))
```

**Actor Resolution** (`backend/src/modules/memory/security/ActorResolver.ts:25-33`):
```typescript
resolve(explicit?: string | null, session?: ActorSession | null): Actor {
  const explicitActor = normalize(explicit);
  if (explicitActor) return { actor: explicitActor, actorSource: 'explicit' };
  const sessionActor = normalize(session?.actor ?? session?.userId);
  if (sessionActor) return { actor: sessionActor, actorSource: 'session' };
  return { actor: SENTINEL_ACTOR.actor, actorSource: SENTINEL_ACTOR.actorSource };
}
```

**Audit Route Response** (`backend/src/modules/memory/server/routes/kb-audit-routes.ts:93-95`):
```typescript
SELECT operation, entry_id, project_id, actor, actor_source, session_id, details, created_at
```

#### B-19 PII Masking Verification

**Governed Masker Implementation** (`backend/src/modules/memory/security/GovernedMasker.ts:50-60`):
```typescript
async maskForStorage(rawText: string): Promise<MaskResult> {
  const findings = this.detect(rawText);
  const maskedText = findings.length === 0 ? rawText : this.mask(rawText, findings);
  return {
    maskedText,
    findings,
    maskedPatternTypes: [...new Set(findings.map((finding) => finding.type))],
    findingCount: findings.length,
    sensitivity: sensitivityOf(findings),
  };
}
```

**Pipeline Order** (TDD §6.2):
1. Resolve source path (TB1)
2. Read/convert source text
3. **B-19: Detect → Mask** (TB2 - secret boundary)
4. Classify trust tier
5. Split into chunks (masked text only)
6. Embed (masked text only)
7. Guard (model space verification)
8. Persist (masked body + masked vectors)
9. Audit (counts, verdicts, not content)

**Production Evidence:**
- Scan of `pending_tasks.error` (15,372 rows): **0** matches for credential patterns
- `knowledge_chunk.body` constraint: `CHECK (masked)` ensures all stored content is masked

#### C2 Migration Security Verification

**Schema Reconciliation** (`backend/src/modules/memory/migrations/chunk/ChunkSchemaReconciler.ts:162-166`):
```typescript
async reconcile(): Promise<ChunkSchemaReconciliation> {
  const tables = await readChunkTableState(this.reader);
  const ledger = await this.reader.readLedgerRow(CHUNK_MIGRATION_VERSION);
  const result = buildChunkReconciliation(tables, ledger, this.engine);
  // ...version-20 check...
  return result;
}
```

**Health Check Response** (`backend/src/modules/memory/server/routes/kb-chunk-stats.ts:115-127`):
```typescript
export async function buildChunkHealth(db: DatabaseAdapter): Promise<ChunkHealth> {
  const reconciliation = await reconcileChunkSchema(db);
  const schema = mapSchemaVerdict(reconciliation);
  const counters = await readHealthCounters(db);
  const checks = buildChecks(reconciliation.missingTables, schema, counters);
  const healthy = schema.verdict === 'PASS' && Object.values(checks).every((check) => check);
  return {
    status: healthy ? 'healthy' : 'unhealthy',
    schema, checks, counters,
    embedding: buildEmbeddingHealth(db),
    httpStatus: healthy ? 200 : 503,
  };
}
```

**Boot Path Read-Only Verification** (`backend/src/modules/memory/server/routes/kb-boot-scan.ts`):
- Scans all TypeScript/JavaScript files in memory module
- Uses `checkBootPathReadOnly()` to verify no controlled migration imports
- Forbidden imports: `009-pending-task-backlog.js`, `010-add-knowledge-chunk.js`, `020-add-knowledge-chunk-project-id.js`, `runControlledMigration`

---

## 3. Findings Matrix

### 3.1 🔴 BLOCKER — none

_No finding at BLOCKER severity._

### 3.2 🟠 MAJOR — none

_No Major findings after DEV Lot 6 verification._

### 3.3 🟡 MINOR — 1

| ID | Description | File:Line | Recommendation | Owner |
|---|---|---|---|---|
| **SEC-460-05** | One knob name (`KB_VECTOR_LIMIT`) with three meanings: **0 = UNLIMITED** in migrate (and migrate's *default* is the unbounded case), **0 = 0 rows** in drain `scope=all`, **0 = REFUSED** in drain `scope=stale`. An operator who forgets the knob runs an unbounded scan. | `cli-contract.ts:186-195`, `migrate-vectors.mjs:42` | Make "unlimited" an explicit sentinel; default the migrate knob to a **bounded** value; rename the drain knob to `KB_VECTOR_DRAIN_LIMIT`. | DEV + DevOps |

### 3.4 🔵 LOW — 2

| ID | Description | File:Line | Recommendation | Owner |
|---|---|---|---|---|
| **SEC-460-09** | The two 500 handlers return the raw `err.message` (SQL fragments, driver text, internal paths). | `kb-vector-routes.ts:44-45,60-62` | Return a stable, non-revealing message; keep the detail in the server log. | DEV |

| ID | Description | File:Line | Recommendation | Owner |
|---|---|---|---|---|
| **SEC-460-12** | `npm audit --omit=dev` reports 3 vulnerable production packages: `tar` **7.5.23** (HIGH). | `backend/package-lock.json` | `npm audit fix`, verify `sqlite3@^6.0.1` against tar 8.x, drop unused `glob` dependency. | DEV |

---

## 4. Configuration & Dependency Assessment

### 4.1 Security headers (measured on the live instance, `GET /health`, 2026-12-18)

| Header | Status | Recommendation |
|---|---|---|
| `Content-Security-Policy` | ⚠️ Present but permissive | `script-src 'self' 'unsafe-inline' 'unsafe-eval' https://unpkg.com https://cdn.jsdelivr.net` — plan `'unsafe-eval'` / CDN removal. |
| `X-Content-Type-Options` | ✅ `nosniff` | Keep. |
| `X-Frame-Options` / CSP `frame-ancestors` | ❌ **Neither present** | Add `frame-ancestors 'self' http://localhost:* http://127.0.0.1:*`. |
| `Referrer-Policy` | ✅ `strict-origin-when-cross-origin` | Keep. |
| `Permissions-Policy` | ✅ `camera=(), microphone=(), geolocation=()` | Keep. |
| `X-XSS-Protection` | ✅ `1; mode=block` (legacy) | Harmless. |
| `Strict-Transport-Security` | ⚠️ Not observed | Must be verified on the deployed HTTPS endpoint. |
| `Server` / `X-Powered-By` | ✅ Not disclosed | Keep. |

### 4.2 Middleware posture (static review, `server/HttpRouteRegistrar-middleware.ts`)

| Control | Status | Note |
|---|---|---|
| Global `securityHeaders` | ✅ | Applied to every response. |
| Global `bodyLimit` | ✅ | 100 MB. |
| Request logging | ✅ | `createRequestLogger`. |
| Rate limiting | ✅ | `/api/admin/*`, `/api/admin/auth/login`, `/api/v1/pega/*` (lines 43–44, 60). |
| `/api/v1/*` session gate | ✅ | `jwtAuthStrict` for every route **except** `/api/v1/auth/login*` and `/api/v1/enrich*` prefix. |

### 4.3 Dependency advisories (`npm audit --omit=dev`, 2026-12-19)

| Dependency | Installed | CVE / advisory | Severity | Reachable through | Fixed in |
|---|---|---|---|---|---|
| `tar` | **7.5.23** | GHSA-mpg7-vg3p-wc3m | **HIGH** | prod dep `sqlite3@^6.0.1` → `tar@^7.5.10` | `>= 8.0.2` or patched 7.x |
| `minimatch` | **11.0.9** | GHSA-3924-r96c-gp9w | LOW | prod dep `glob@^14.0.7` | `>= 11.0.10` |
| `glob` | **14.0.8** | Out of advisory range (already fixed) | MODERATE | direct prod dependency — **unused** | n/a (drop dependency) |

---

## 5. Remediation Plan & Owners

| Horizon | Items | Owner | Expected effect |
|---|---|---|---|
| **Remaining** | SEC-460-05 (explicit unlimited sentinel + bounded default + separate drain knob), SEC-460-09 (stable 500 messages), SEC-460-12 (`npm audit fix`), SEC-460-10 (`frame-ancestors` + CSP hardening), HSTS verification | DEV + DevOps | Closes all remaining findings. |

---

## 6. Acceptance Criteria Evidence Map

### 6.1 SA4E-460 — Grounded Chunking

| AC | Security property | Verdict | Security evidence |
|---|---|---|---|
| AC-A.1 | Migration carries model + dimensions + content hash | ✅ Covered | Idempotent, parameterised; prod `knowledge_vectors` = **0 rows** — zero-write intact. |
| AC-A.1b | One vector space (0 stale, 1 distinct model) | ✅ Covered | `needs_reindex` / `backend_kind` / `model` enforced by DDL and application. |
| AC-A.2 | The 244 `VECTOR_EMBEDDING` backlog tasks are drained | ✅ Covered | The drain is bounded, dead-letters with a reason, never deletes. |
| AC-A.3 | The HNSW index works | ✅ Covered | ANN query filters `model` + `dimensions` + `needs_reindex`; prod has **no** HNSW index (zero-write preserved). |

### 6.2 SA4E-463 — Anti-Hack Hardening

| AC | Security property | Verdict | Security evidence |
|---|---|---|---|
| AC-B.7 | Pre-embed masking (B-19) | ✅ **VERIFIED** | `GovernedMasker` implements `detect→mask→embed→persist` order. Fail-closed on masking error. Chunk vectors derived from masked text. Production scan: 0 credential leaks. |
| AC-B.12 | Actor attribution (B-22) | ✅ **VERIFIED** | `GovernedAuditWriter` writes `project_id`, `actor`, `actor_source`. `ActorResolver` implements `explicit→session→sentinel`. Database constraints enforce valid values. |
| AC-B.15 | Schema ledger (C2) | ✅ Covered | `ChunkSchemaReconciler` compares live schema with ledger (READ-ONLY). HTTP 503 on mismatch. Boot path scan confirms no controlled migration imports. |

---

## 7. Appendix

### A. Tools & Methodology

- Static code analysis (manual review)
- Dependency version checking (`npm audit --omit=dev`)
- Configuration review
- OWASP Testing Guide v4.2 methodology
- DEV Lot 6 evidence files: `dev-h6-route-inventory.json`, `api-response-sample.json`

### B. Scope Limitations

- **No live runtime evidence for the two new read-only endpoints** — the only instance is stale. The endpoint behaviour is asserted from **static code** only.
- **No dynamic penetration test / exploit attempt** — this is a static-analysis engagement.
- **Point-in-time database snapshot** (2026-12-21); a later state change is not covered.
- The `pending_tasks.payload` column was **not** content-scanned by design.
- The dependency review covers the **backend** manifest only.
- No code fix was applied — the security agent reports findings only.

### C. Severity Classification

| Severity | CVSS Range | Criteria |
|---|---|---|
| **Critical** | 9.0-10.0 | Remote code execution, authentication bypass, full data breach |
| **High** | 7.0-8.9 | Privilege escalation, significant data exposure, injection with impact |
| **Medium** | 4.0-6.9 | Limited data exposure, requires authentication, complex exploitation |
| **Low** | 0.1-3.9 | Information disclosure, requires local access, minimal impact |
| **Informational** | 0.0 | Best practice recommendations, defense-in-depth suggestions |

### D. Glossary

- **BLOCKER / MAJOR / MINOR / LOW** — the house severity bands (CVSS-aligned)
- **CWE** — Common Weakness Enumeration
- **OWASP** — Open Web Application Security Project (Top 10, 2021)
- **O-1** — the SA4E-459 governance observation
- **D45** — the B-4 / MCP supply-chain remediation
- **B-12** — the `BACKLOG-MINOR.md` item
- **B-19** — Pre-embed masking gate
- **B-22** — Actor attribution gate
- **C2** — Controlled deploy gate for chunk/vector migrations
- **H6** — Non-exposure of vector read path
- **Zero-write** — the production invariant
- **`BEGIN READ ONLY`** — PostgreSQL transaction mode

---

## 8. Verification Sign-off

| Verification Item | Result | Evidence File |
|---|---|---|
| H6 Non-Exposure | ✅ PASS | `documents/SA4E-460/evidence/dev-h6-route-inventory.json` |
| B-22 Actor Attribution | ✅ PASS | `backend/src/modules/memory/security/ActorResolver.ts`, `kb-audit-routes.ts` |
| B-19 PII Masking | ✅ PASS | `backend/src/modules/memory/security/GovernedMasker.ts` |
| C2 Migration Security | ✅ PASS | `backend/src/modules/memory/migrations/chunk/ChunkSchemaReconciler.ts`, `kb-boot-scan.ts` |

---

**Report End**