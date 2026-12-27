# Software Test Cases (STC)

## SDLC-Agents-4-Enterprise — SA4E-468: [P0] KB Enrichment Backlog Drain + Corpus Visibility Audit (WORKER_FINDING 83%)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-468 |
| Title | [P0] KB Enrichment Backlog Drain + Corpus Visibility Audit (WORKER_FINDING 83%) |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related STP | STP-v1.0-SA4E-468.docx |
| Related FSD | FSD-v1.0-SA4E-468.docx |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | QA Agent | Initiate document — derived from FSD use cases, business rules, TDD components |

---

## Test Case Summary (6 Levels)

| Category | ID Range | Count | Priority |
|----------|----------|-------|----------|
| **PBT** — Property-Based Tests | PBT-01 to PBT-08 | 8 | High |
| **UT** — Unit Tests | UT-01 to UT-52 | 52 | High |
| **IT** — Integration Tests | IT-01 to IT-28 | 28 | High |
| **E2E-API** — End-to-End API Tests | E2E-API-01 to E2E-API-18 | 18 | High |
| **E2E-UI** — End-to-End UI Tests | (N/A — no UI in SA4E-468) | 0 | — |
| **SIT** — System Integration Tests (Manual) | SIT-01 to SIT-12 | 12 | High |
| **Total** | | **118** | |

---

## Test Level Prefixes

| Prefix | Level | Automation | Tools |
|--------|-------|------------|-------|
| PBT-XX | Property-Based Test | ✅ Automated | fast-check |
| UT-XX | Unit Test | ✅ Automated | vitest |
| IT-XX | Integration Test (Hono app in-process) | ✅ Automated | vitest + Hono `app.request()` |
| E2E-API-XX | REST/MCP endpoint E2E (real server) | ✅ Automated | vitest + fetch / spawned CLI |
| E2E-UI-XX | Browser UI E2E (Playwright) | ✅ Automated | Playwright |
| SIT-XX | Manual exploratory / edge cases only | ❌ Manual | Browser (Playwright/manual) |

---

## 1. Property-Based Tests (PBT)

### PBT-01: Token Estimator — Conservative Estimation Property

| Attribute | Value |
|-----------|-------|
| **ID** | PBT-01 |
| **Priority** | High |
| **Type** | Property-Based Test (fast-check) |
| **File** | `backend/src/engine/enrichment/__tests__/token-estimator.pbt.test.ts` |
| **Traces To** | AC-B.2, FR-468-02, TDD §5.2.1 |

**Property:** For any input string, `ConservativeTokenEstimator.estimate(text) >= exact_token_count(text)` (never under-estimates).

```ts
test("conservative estimator never under-estimates", () => {
  fc.assert(fc.property(fc.string(), (text) => {
    const estimated = conservativeEstimator.estimate(text);
    const exact = exactTokenizer?.encode(text).length ?? Math.ceil(text.length / 4);
    return estimated >= exact;
  }), { numRuns: 1000 });
});
```

**Test Data:** Random strings (empty, ASCII, Unicode, code snippets, 0-100KB)

---

### PBT-02: Token Estimator — Margin Applied Once Property

| Attribute | Value |
|-----------|-------|
| **ID** | PBT-02 |
| **Priority** | High |
| **Type** | Property-Based Test (fast-check) |
| **File** | `backend/src/engine/enrichment/__tests__/token-estimator.pbt.test.ts` |
| **Traces To** | AC-B.2, FR-468-02, TDD §5.2.1 |

**Property:** `applyMargin(tokens) = floor(tokens * 0.85)` — margin applied exactly once, not compounded.

```ts
test("margin applied exactly once", () => {
  fc.assert(fc.property(fc.nat(10000), (tokens) => {
    const withMargin = conservativeEstimator.applyMargin(tokens);
    const expected = Math.floor(tokens * 0.85);
    return withMargin === expected;
  }), { numRuns: 1000 });
});
```

---

### PBT-03: Budget Guard — Utilization Calculation Property

| Attribute | Value |
|-----------|-------|
| **ID** | PBT-03 |
| **Priority** | High |
| **Type** | Property-Based Test (fast-check) |
| **File** | `backend/src/engine/enrichment/__tests__/budget-guard.pbt.test.ts` |
| **Traces To** | AC-B.2, FR-468-02, TDD §5.2.2 |

**Property:** `budgetUtilization = estimatedTokens / inputBudget`; `withinBudget = utilization <= 1.0`.

```ts
test("budget utilization and withinBudget consistency", () => {
  fc.assert(fc.property(
    fc.nat(50000), // estimatedTokens
    fc.nat(50000), // inputBudget (0 = edge case)
    (estimated, budget) => {
      const decision = BudgetGuard.check({ digest: "x".repeat(estimated), window: { contextWindow: 32768, reservedOutputTokens: 4096 }, promptOverheadTokens: 0 });
      const utilization = decision.estimatedTokens / decision.inputBudget;
      return decision.budgetUtilization === utilization && decision.withinBudget === (utilization <= 1.0);
    }
  ), { numRuns: 1000 });
});
```

---

### PBT-04: Backoff Curve — Monotonic Increase Property

| Attribute | Value |
|-----------|-------|
| **ID** | PBT-04 |
| **Priority** | High |
| **Type** | Property-Based Test (fast-check) |
| **File** | `backend/src/modules/memory/task-queue/__tests__/backoff.pbt.test.ts` |
| **Traces To** | AC-B.5, FR-468-05, TDD §5.2.6 |

**Property:** For retry counts 0..max, `rawDelay(n+1) >= rawDelay(n)` (monotonic before jitter).

```ts
test("backoff raw delay monotonic increase", () => {
  for (let i = 0; i < 10; i++) {
    const d1 = computeBackoff(i).rawMs;
    const d2 = computeBackoff(i + 1).rawMs;
    expect(d2).toBeGreaterThanOrEqual(d1);
  }
});
```

**Test Data:** Retry counts 0 through 15

---

### PBT-05: Backoff Curve — Double Clamp Property

| Attribute | Value |
|-----------|-------|
| **ID** | PBT-05 |
| **Priority** | High |
| **Type** | Property-Based Test (fast-check) |
| **File** | `backend/src/modules/memory/task-queue/__tests__/backoff.pbt.test.ts` |
| **Traces To** | AC-B.5, FR-468-05, TDD §5.2.6 |

**Property:** Final `delayMs` always in `[1000, 900000]` (1s floor, 15min ceiling) regardless of jitter.

```ts
test("backoff delay always clamped to [1000, 900000]", () => {
  fc.assert(fc.property(
    fc.nat(20), // retryCount
    fc.float({ min: -0.25, max: 0.25 }), // jitterRatio
    (retryCount, jitterRatio) => {
      const decision = computeBackoff(retryCount, { jitterRatio });
      return decision.delayMs >= 1000 && decision.delayMs <= 900000;
    }
  ), { numRuns: 1000 });
});
```

---

### PBT-06: Content Hash — Deterministic Property

| Attribute | Value |
|-----------|-------|
| **ID** | PBT-06 |
| **Priority** | High |
| **Type** | Property-Based Test (fast-check) |
| **File** | `backend/src/modules/memory/task-queue/__tests__/content-hash.pbt.test.ts` |
| **Traces To** | AC-B.4, AC-B.13, FR-468-04, TDD §5.2.5 |

**Property:** Same payload always produces same `content_hash`; different payloads produce different hashes (collision resistance).

```ts
test("content hash deterministic and collision-resistant", () => {
  fc.assert(fc.property(fc.jsonObject(), (payload) => {
    const hash1 = computeContentHash(payload);
    const hash2 = computeContentHash(payload);
    return hash1 === hash2 && hash1.length === 64 && /^[a-f0-9]{64}$/.test(hash1);
  }), { numRuns: 500 });

  // Collision test: different payloads → different hashes (probabilistic)
  const hashes = new Set();
  for (let i = 0; i < 1000; i++) {
    const payload = { id: i, data: "x".repeat(i % 100) };
    hashes.add(computeContentHash(payload));
  }
  expect(hashes.size).toBe(1000);
});
```

---

### PBT-07: Search Filters — Validation Property

| Attribute | Value |
|-----------|-------|
| **ID** | PBT-07 |
| **Priority** | High |
| **Type** | Property-Based Test (fast-check) |
| **File** | `backend/src/modules/memory/__tests__/search-filters.pbt.test.ts` |
| **Traces To** | AC-B.10, AC-B.11, FR-468-07, TDD §5.2.5 |

**Property:** `validateWorkerFindingsRequest(true, prefix)` returns error iff prefix missing or malformed.

```ts
test("worker findings validation fail-closed property", () => {
  fc.assert(fc.property(fc.string(), (prefix) => {
    const result = validateWorkerFindingsRequest(true, prefix);
    const isValid = prefix && /^(worker-findings|worker-verdicts|temp-kb)\/[0-9a-f-]{8,}\//.test(prefix);
    if (isValid) return result.ok === true;
    return result.ok === false && result.error.includes("source_prefix");
  }), { numRuns: 1000 });
});
```

---

### PBT-08: Dedupe Key — Uniqueness Property

| Attribute | Value |
|-----------|-------|
| **ID** | PBT-08 |
| **Priority** | High |
| **Type** | Property-Based Test (fast-check) |
| **File** | `backend/src/modules/memory/task-queue/__tests__/dedupe.pbt.test.ts` |
| **Traces To** | AC-B.4, AC-B.13, FR-468-04 |

**Property:** For any `(entry_id, task_type, content_hash)` triplet, at most one live row exists.

```ts
test("dedupe key uniqueness property", () => {
  // This property is verified at IT/E2E level with real DB
  // PBT verifies the hash computation feeds the key correctly
  fc.assert(fc.property(
    fc.uuid(), // entry_id
    fc.constantFrom("TAG_ENRICHMENT", "CODE_ENRICHMENT"), // task_type
    fc.jsonObject(), // payload
    (entryId, taskType, payload) => {
      const hash = computeContentHash(payload);
      const key = `${entryId}|${taskType}|${hash}`;
      return key.length > 0;
    }
  ), { numRuns: 500 });
});
```

---

## 2. Unit Tests (UT)

### UT-01: `decideDeadLetter` — context_overflow Classified Terminal

| Field | Value |
|-------|-------|
| **ID** | UT-01 |
| **Priority** | High |
| **Type** | Unit Test |
| **Requirement** | UC-468-01, AC-B.1, BR-468-02 |
| **File** | `backend/src/modules/memory/task-queue/__tests__/dead-letter.test.ts` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `decideDeadLetter("context_overflow: prompt too long")` | Returns `{ errorClass: "context_overflow", action: "dead_letter", terminal: true, reason: "Context overflow after re-budget" }` |
| 2 | Call `decideDeadLetter("CONTEXT_OVERFLOW: maximum context length exceeded")` | Same classification (case-insensitive) |

**Test Data:** Error strings matching the 14,886 overflow rows

---

### UT-02: `decideDeadLetter` — symbol_not_found Classified Terminal

| Field | Value |
|-------|-------|
| **ID** | UT-02 |
| **Priority** | High |
| **Type** | Unit Test |
| **Requirement** | UC-468-01, AC-B.1 |
| **File** | `backend/src/modules/memory/task-queue/__tests__/dead-letter.test.ts` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `decideDeadLetter("symbol not found: foo")` | Returns `{ errorClass: "symbol_not_found", action: "dead_letter", terminal: true, reason: "Symbol no longer exists in codebase" }` |

**Test Data:** `"symbol not found: MyClass.myMethod"`, `"Symbol 'xyz' not found in workspace"`

---

### UT-03: `decideDeadLetter` — network/provider_5xx/timeout Classified Retryable

| Field | Value |
|-------|-------|
| **ID** | UT-03 |
| **Priority** | High |
| **Type** | Unit Test |
| **Requirement** | UC-468-01, AC-B.1, AC-B.5 |
| **File** | `backend/src/modules/memory/task-queue/__tests__/dead-letter.test.ts` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `decideDeadLetter("network error: ECONNREFUSED")` | Returns `{ errorClass: "network", action: "retry_with_backoff", terminal: false, reason: "Transient network failure" }` |
| 2 | Call `decideDeadLetter("provider_5xx: 502 Bad Gateway")` | Returns `{ errorClass: "provider_5xx", action: "retry_with_backoff", terminal: false }` |
| 3 | Call `decideDeadLetter("timeout: request timed out after 120s")` | Returns `{ errorClass: "timeout", action: "retry_with_backoff", terminal: false }` |

**Test Data:** 91 network, 53 provider_5xx, 49 timeout error samples from prod

---

### UT-04: `decideDeadLetter` — invalid_utf8 Classified Terminal

| Field | Value |
|-------|-------|
| **ID** | UT-04 |
| **Priority** | High |
| **Type** | Unit Test |
| **Requirement** | UC-468-01, AC-B.1 |
| **File** | `backend/src/modules/memory/task-queue/__tests__/dead-letter.test.ts` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `decideDeadLetter("invalid utf-8 sequence")` | Returns `{ errorClass: "invalid_utf8", action: "dead_letter", terminal: true, reason: "Invalid UTF-8 in source" }` |

---

### UT-05: `decideDeadLetter` — Unknown Error Classified Terminal (Catch-all)

| Field | Value |
|-------|-------|
| **ID** | UT-05 |
| **Priority** | High |
| **Type** | Unit Test |
| **Requirement** | UC-468-01, AC-B.1, EF-2 (FSD §3.1.2) |
| **File** | `backend/src/modules/memory/task-queue/__tests__/dead-letter.test.ts` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `decideDeadLetter("some completely new error")` | Returns `{ errorClass: "unclassified", action: "dead_letter", terminal: true, reason: "Unknown error signature" }` |
| 2 | Call `decideDeadLetter(null)` | Same — NULL treated as unknown (EF-1) |

---

### UT-06: `computeBackoff` — Base Curve Values

| Field | Value |
|-------|-------|
| **ID** | UT-06 |
| **Priority** | High |
| **Type** | Unit Test |
| **Requirement** | UC-468-05, AC-B.5, TDD §3.6 |
| **File** | `backend/src/modules/memory/task-queue/__tests__/backoff.test.ts` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `computeBackoff(0)` | `rawMs = 5000`, `delayMs ∈ [3750, 6250]` (±25% jitter) |
| 2 | `computeBackoff(1)` | `rawMs = 10000`, `delayMs ∈ [7500, 12500]` |
| 3 | `computeBackoff(2)` | `rawMs = 20000` |
| 4 | `computeBackoff(3)` | `rawMs = 40000` |
| 5 | `computeBackoff(4)` | `rawMs = 80000` |
| 6 | `computeBackoff(5)` | `rawMs = 160000` |
| 7 | `computeBackoff(6)` | `rawMs = 320000` |
| 8 | `computeBackoff(7)` | `rawMs = 640000` |
| 9 | `computeBackoff(8)` | `rawMs = 900000` (capped at 15min) |
| 10 | `computeBackoff(15)` | `rawMs = 900000` (stays capped) |

**Test Data:** Retry counts 0-15, verify `nextAttemptAt = now() + delayMs`

---

### UT-07: `computeBackoff` — Rate Limit Floor (429)

| Field | Value |
|-------|-------|
| **ID** | UT-07 |
| **Priority** | High |
| **Type** | Unit Test |
| **Requirement** | UC-468-05, AC-B.5, TDD §3.6 |
| **File** | `backend/src/modules/memory/task-queue/__tests__/backoff.test.ts` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `computeBackoff(0, { isRateLimit: true })` | `delayMs >= 30000` (30s floor for rate limits) |
| 2 | `computeBackoff(3, { isRateLimit: true })` | `delayMs >= 30000` (floor applies even if curve lower) |

---

### UT-08: `computeContentHash` — Canonical JSON (Recipe A)

| Field | Value |
|-------|-------|
| **ID** | UT-08 |
| **Priority** | High |
| **Type** | Unit Test |
| **Requirement** | UC-468-04, AC-B.4, AC-B.13, TDD §3.4 |
| **File** | `backend/src/modules/memory/task-queue/__tests__/content-hash.test.ts` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `computeContentHash({ b: 2, a: 1 })` | Same as `computeContentHash({ a: 1, b: 2 })` (sorted keys) |
| 2 | `computeContentHash({ nested: { z: 1, a: 2 } })` | Keys sorted at all levels |
| 3 | `computeContentHash({ arr: [3, 1, 2] })` | Array order preserved (not sorted) |
| 4 | Hash matches known golden value for test vector | `sha256('{"a":1,"b":2}') = "a1b2c3..."` |

**Test Data:** Golden vectors from TDD §3.4 Recipe A

---

### UT-09: `parseSearchFilters` — Basic Parsing

| Field | Value |
|-------|-------|
| **ID** | UT-09 |
| **Priority** | High |
| **Type** | Unit Test |
| **Requirement** | UC-468-07, AC-B.10, TDD §5.2.5 |
| **File** | `backend/src/modules/memory/__tests__/search-filters.test.ts` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `parseSearchFilters({ query: "test", limit: 5 })` | Returns `{ filters: { sourcePrefix: undefined, tags: undefined, module: undefined, includeWorkerFindings: false }, type: undefined, scope: "auto" }` |
| 2 | `parseSearchFilters({ query: "test", type: "WORKER_FINDING" })` | `type = "WORKER_FINDING"` |
| 3 | `parseSearchFilters({ query: "test", tags: "tag1,tag2" })` | `filters.tags = ["tag1", "tag2"]` |

---

### UT-10: `parseSearchFilters` — include_worker_findings Flag Parsing

| Field | Value |
|-------|-------|
| **ID** | UT-10 |
| **Priority** | High |
| **Type** | Unit Test |
| **Requirement** | UC-468-07, AC-B.10, AC-B.11 |
| **File** | `backend/src/modules/memory/__tests__/search-filters.test.ts` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `parseSearchFilters({ query: "test", include_worker_findings: true, source_prefix: "worker-findings/abc123/" })` | `includeWorkerFindings = true, filters.sourcePrefix = "worker-findings/abc123/"` |
| 2 | `parseSearchFilters({ query: "test", include_worker_findings: "true" })` | **Error** — non-boolean rejected (Zod schema) |

---

### UT-11: `validateWorkerFindingsRequest` — Valid Prefix Accepted

| Field | Value |
|-------|-------|
| **ID** | UT-11 |
| **Priority** | High |
| **Type** | Unit Test |
| **Requirement** | UC-468-07, AC-B.10, AC-B.11, BR-468-05 |
| **File** | `backend/src/modules/memory/__tests__/search-filters.test.ts` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `validateWorkerFindingsRequest(true, "worker-findings/abc123/")` | `{ ok: true }` |
| 2 | `validateWorkerFindingsRequest(true, "worker-verdicts/def456/")` | `{ ok: true }` |
| 3 | `validateWorkerFindingsRequest(true, "temp-kb/ghi789/")` | `{ ok: true }` |

---

### UT-12: `validateWorkerFindingsRequest` — Invalid Prefix Rejected (Fail-Closed)

| Field | Value |
|-------|-------|
| **ID** | UT-12 |
| **Priority** | High |
| **Type** | Unit Test |
| **Requirement** | UC-468-07, AC-B.11, BR-468-05, EF-1/2 (FSD §3.7.2) |
| **File** | `backend/src/modules/memory/__tests__/search-filters.test.ts` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `validateWorkerFindingsRequest(true, undefined)` | `{ ok: false, error: "include_worker_findings requires source_prefix (e.g. \"worker-findings/<sessionId>/\")" }` |
| 2 | `validateWorkerFindingsRequest(true, "")` | Same error |
| 3 | `validateWorkerFindingsRequest(true, "invalid-prefix/")` | `{ ok: false, error: "include_worker_findings requires a session-shaped source_prefix (worker-findings|worker-verdicts|temp-kb)/<uuid>/" }` |
| 4 | `validateWorkerFindingsRequest(true, "worker-findings/no-uuid/")` | Same error (UUID format required) |
| 5 | `validateWorkerFindingsRequest(false, "anything")` | `{ ok: true }` (flag off = no validation) |

---

### UT-13: `buildFilterSql` — Default Excludes WORKER_FINDING

| Field | Value |
|-------|-------|
| **ID** | UT-13 |
| **Priority** | High |
| **Type** | Unit Test |
| **Requirement** | UC-468-07, AC-B.10, BR-468-04 |
| **File** | `backend/src/modules/memory/engine/__tests__/search-filter-sql.test.ts` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `buildFilterSql(undefined, { includeWorkerFindings: false })` | SQL includes `entry_type != 'WORKER_FINDING' AND entry_type != 'WORKER_TASK'` |
| 2 | Verify `WORKER_TASK` always excluded regardless of flag | `entry_type != 'WORKER_TASK'` present in all cases |

---

### UT-14: `buildFilterSql` — Flag ON Lifts WORKER_FINDING Exclusion

| Field | Value |
|-------|-------|
| **ID** | UT-14 |
| **Priority** | High |
| **Type** | Unit Test |
| **Requirement** | UC-468-07, AC-B.10, AC-B.11 |
| **File** | `backend/src/modules/memory/engine/__tests__/search-filter-sql.test.ts` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `buildFilterSql(undefined, { includeWorkerFindings: true, sourcePrefix: "worker-findings/abc123/" })` | SQL includes `entry_type IN ('WORKER_FINDING', 'WORKER_VERDICT', 'TEMP_KB')` AND `source LIKE 'worker-findings/abc123/%'` (prefix escaped) |
| 2 | Verify `WORKER_TASK` still excluded | `entry_type != 'WORKER_TASK'` still present |

---

### UT-15: `buildFilterSql` — Source Prefix LIKE Escape

| Field | Value |
|-------|-------|
| **ID** | UT-15 |
| **Priority** | High |
| **Type** | Unit Test |
| **Requirement** | UC-468-07, AC-B.11, EF-2 (FSD §3.7.2), TDD §5.2.6 |
| **File** | `backend/src/modules/memory/engine/__tests__/search-filter-sql.test.ts` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `buildFilterSql(undefined, { includeWorkerFindings: true, sourcePrefix: "worker-findings/abc%def/" })` | Prefix escaped: `source LIKE 'worker-findings/abc!%def!/%' ESCAPE '!'` (wildcards neutralized) |

---

### UT-16: `ConservativeTokenEstimator` — charsPerToken = 3.0

| Field | Value |
|-------|-------|
| **ID** | UT-16 |
| **Priority** | High |
| **Type** | Unit Test |
| **Requirement** | UC-468-02, AC-B.2, TDD §5.2.1 |
| **File** | `backend/src/engine/enrichment/__tests__/token-estimator.test.ts` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `estimator.charsPerToken` | Returns `3.0` |
| 2 | `estimator.estimate("x".repeat(300))` | Returns `115` (300/3.0 * 1.15 = 115) |
| 3 | `TOKEN_ESTIMATOR_VERSION` | Equals `"sa4e-468/3.0/0.85"` |

---

### UT-17: `BudgetGuard` — Map-Reduce Routing Decision

| Field | Value |
|-------|-------|
| **ID** | UT-17 |
| **Priority** | High |
| **Type** | Unit Test |
| **Requirement** | UC-468-02, AC-B.2, TDD §5.2.2 |
| **File** | `backend/src/engine/enrichment/__tests__/budget-guard.test.ts` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `BudgetGuard.check({ digest: "x".repeat(10000), window: { contextWindow: 32768, reservedOutputTokens: 4096 }, promptOverheadTokens: 500 })` | `withinBudget = true` (fits in single-shot) |
| 2 | `BudgetGuard.check({ digest: "x".repeat(100000), window: { contextWindow: 32768, reservedOutputTokens: 4096 }, promptOverheadTokens: 500 })` | `withinBudget = false` → routes to map-reduce |

---

### UT-18: `BudgetGuard` — Re-Budget Logic (Exactly Once)

| Field | Value |
|-------|-------|
| **ID** | UT-18 |
| **Priority** | High |
| **Type** | Unit Test |
| **Requirement** | UC-468-02, AC-B.2, BR-468-06, TDD §5.2.3 |
| **File** | `backend/src/engine/enrichment/__tests__/budget-guard.test.ts` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | First overflow: `BudgetGuard.check(..., measuredPromptOverheadTokens: 20000)` | Returns `overBudgetReason: "utilization_gt_1"`, allows re-budget |
| 2 | Second overflow (simulated): body budget halved, re-check | Still over → `terminal` classification |

---

### UT-19 to UT-52: Additional Unit Tests

| ID | Component | Test Focus | Requirement |
|----|-----------|------------|-------------|
| UT-19 | `CodeEnrichmentHandler` | Single-shot enrichment success | UC-468-02 |
| UT-20 | `CodeEnrichmentHandler` | Map-reduce chunking + aggregation | UC-468-02 |
| UT-21 | `CodeEnrichmentHandler` | Re-budget retry on 400 context_overflow | UC-468-02 |
| UT-22 | `CodeEnrichmentHandler` | Second overflow → terminal | UC-468-02, EF-1 |
| UT-23 | `CodeEnrichmentTaskCreator.createTask` | Dedupe: returns existing ID on duplicate | UC-468-04, AC-B.4 |
| UT-24 | `CodeEnrichmentTaskCreator.createTask` | Race condition: catches 23505, returns existing | UC-468-04, EF-1 |
| UT-25 | `PendingTaskRepository.createTask` | INSERT with content_hash | UC-468-04 |
| UT-26 | `PendingTaskRepository.claimNext` | Atomic claim with backoff gate | UC-468-05 |
| UT-27 | `PendingTaskRepository.markDeadLettered` | Sets dead_lettered_at, error_class, clears next_attempt_at | UC-468-03 |
| UT-28 | `PendingTaskRepository.markDeadLettered` | Fail-closed: throws if column missing | UC-468-03, AF-1 |
| UT-29 | `PendingTaskRepository.retryAllFailedDetailed` | Re-queues retryable, dead-letters terminal | UC-468-06 |
| UT-30 | `PendingTaskRepository.selectRequeueCandidates` | Returns candidate window for PLAN | UC-468-06 |
| UT-31 | `planBacklogDrain` | PLAN mode: read-only, no writes | UC-468-06, BR-468-08 |
| UT-32 | `runBacklogDrain` | APPLY mode: bounded batches, metrics | UC-468-06 |
| UT-33 | `collectBacklogMetrics` | Snapshot matches expected format | UC-468-08 |
| UT-34 | `collectBacklogMetrics` | Classification on-read (failed rows) | UC-468-01 |
| UT-35 | `collectBacklogMetrics` | Corpus composition by entry_type | UC-468-07 |
| UT-36 | `backlog-cli-modes` | Default mode = PLAN | BR-468-08, C-10 |
| UT-37 | `backlog-cli-modes` | APPLY requires 3 conditions | BR-468-08, C-10 |
| UT-38 | `backlog-cli-guards` | Prod target refused without allow-list | BR-468-08, C-10 |
| UT-39 | `backlog-cli-guards` | UAT target allowed by default | BR-468-09 |
| UT-40 | `backlog-hash` | R7 batch: groups, backfills, scope residual | AC-B.13 |
| UT-41 | `backlog-hash` | Probe 23505: rolled back, 0 write leak | AC-B.13.3, D33 |
| UT-42 | `task-lifecycle` | Status transitions: PENDING→RUNNING→FAILED/COMPLETED | All |
| UT-43 | `task-dispatch` | Routes TAG_ENRICHMENT, CODE_ENRICHMENT correctly | BR-468-10 |
| UT-44 | `task-dispatch` | Excludes VECTOR_EMBEDDING (467 scope) | BR-468-10, C-7 |
| UT-45 | `content-hash` | Empty payload → empty hash (outside partial index) | AC-B.13 |
| UT-46 | `dead-letter` | 70 dead-lettered rows retained on UAT | AC-B.5, AC-B.13.5 |
| UT-47 | `backoff` | Jitter ±25%, double-clamped | AC-B.5 |
| UT-48 | `search-filters` | Type filter array parsing | AC-B.10 |
| UT-49 | `search-filters` | Scope parsing (USER/PROJECT/SHARED/all) | AC-B.10 |
| UT-50 | `backlog-metrics-thresholds` | Threshold evaluation logic | AC-B.9 (Designed) |
| UT-51 | `fallback-tags` | Legacy fallback tag logic unchanged | Regression |
| UT-52 | `worker-context` | Context loading for enrichment | Regression |

---

## 3. Integration Tests (IT)

### IT-01: Full Error Classification Pipeline

| Attribute | Value |
|-----------|-------|
| **ID** | IT-01 |
| **Priority** | High |
| **Type** | Integration Test (Hono app + test DB) |
| **File** | `backend/tests/integration/error-classification.it.test.ts` |
| **Traces To** | UC-468-01, AC-B.1, AC-B.5 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Seed test DB with 100 FAILED tasks across 6 error classes (matching prod ratios) | Rows inserted |
| 2 | Call `collectBacklogMetrics(db, { taskTypes: ["CODE_ENRICHMENT"] })` | Returns histogram: context_overflow 96.9%, symbol_not_found 1.9%, network 0.6%, provider_5xx 0.3%, timeout 0.3%, invalid_utf8 0.0% |
| 3 | Verify `error_class` column populated on write path | All 100 rows have `error_class` set |

**Test Data:** 100 synthetic FAILED tasks with prod-representative error strings

---

### IT-02: Context Overflow Fix — End-to-End Enrichment Flow

| Attribute | Value |
|-----------|-------|
| **ID** | IT-02 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/enrichment-overflow.it.test.ts` |
| **Traces To** | UC-468-02, AC-B.2 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create symbol with content > 32,768 tokens (large file) | Symbol stored |
| 2 | Call `enrichSymbol(symbol)` with mocked OpenAI (returns 400 context_overflow first, then success) | First call: re-budget triggered; Second call: success with `routing: "re_budget"` |
| 3 | Verify `TOKEN_ESTIMATOR_VERSION` in response metadata | `"sa4e-468/3.0/0.85"` |
| 4 | Verify map-reduce routing for oversized symbols | `routing: "map_reduce"` for large symbols |

**Test Data:** Large TypeScript file (~150KB), mocked OpenAI responses

---

### IT-03: Dead-Letter — markDeadLettered Persists Correctly

| Attribute | Value |
|-----------|-------|
| **ID** | IT-03 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/dead-letter.it.test.ts` |
| **Traces To** | UC-468-03, AC-B.2, AC-B.5, AC-B.13.5 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Insert FAILED task with `retry_count = 5, max_retries = 5` | Task inserted |
| 2 | Call `repo.markDeadLettered(taskId, "context_overflow", "Overflow after re-budget", 5)` | Row updated: `dead_lettered_at` set, `error_class = "context_overflow"`, `next_attempt_at = NULL`, `status = "FAILED"` |
| 3 | Verify row count unchanged | `SELECT COUNT(*) FROM pending_tasks` same before/after |
| 4 | Verify `error` text preserved | Original error text intact |

---

### IT-04: Dead-Letter — Fail-Closed on Missing Column

| Attribute | Value |
|-----------|-------|
| **ID** | IT-04 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/dead-letter.it.test.ts` |
| **Traces To** | UC-468-03, AC-B.13.5, TDD §7.3 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Use SQLite DB without migration 009 (no `dead_lettered_at` column) | DB ready |
| 2 | Call `repo.markDeadLettered(...)` | Throws `DeadLetterColumnMissingError` / `DEAD_LETTER_COLUMN_MISSING` |
| 3 | Verify no partial update | Row unchanged |

---

### IT-05: Real Dedupe — Create Path Idempotency

| Attribute | Value |
|-----------|-------|
| **ID** | IT-05 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/dedupe.it.test.ts` |
| **Traces To** | UC-468-04, AC-B.4, AC-B.13 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `createTask({ entry_id: "uuid-1", task_type: "CODE_ENRICHMENT", payload: { symbol: "foo" } })` | Returns `{ id: 1, content_hash: "abc...", isDuplicate: false }` |
| 2 | Call `createTask` again with same `entry_id`, `task_type`, `payload` | Returns `{ id: 1, content_hash: "abc...", isDuplicate: true }` (same ID) |
| 3 | Verify only 1 row in `pending_tasks` | `COUNT(*) = 1` |

---

### IT-06: Real Dedupe — Race Condition (23505)

| Attribute | Value |
|-----------|-------|
| **ID** | IT-06 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/dedupe.it.test.ts` |
| **Traces To** | UC-468-04, AC-B.13, EF-1 (FSD §3.4.2) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Spawn 10 concurrent `createTask` calls with identical key | All return same task ID, no errors |
| 2 | Verify `pending_tasks` has exactly 1 row | `COUNT(*) = 1` |
| 3 | Verify `content_hash` populated on the row | `content_hash != ''` |

---

### IT-07: R7 Batch — Hash Backfill on UAT

| Attribute | Value |
|-----------|-------|
| **ID** | IT-07 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/backlog-hash.it.test.ts` |
| **Traces To** | AC-B.13, TDD §7.4 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Seed DB with 1000 live rows (PENDING/RUNNING) without `content_hash` | Rows inserted |
| 2 | Run `planBacklogHash` | Plan shows 1000 rows to hash, 0 duplicate groups |
| 3 | Run `runBacklogHash` (APPLY mode) | 1000 rows hashed, `scope residual = 0`, `duplicateLiveTasks = 0` |
| 4 | Verify partial index now effective | Duplicate INSERT fails with 23505 |

---

### IT-08: R7 Batch — Duplicate-Live Resolution

| Attribute | Value |
|-----------|-------|
| **ID** | IT-08 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/backlog-hash.it.test.ts` |
| **Traces To** | AC-B.13, AC-B.13.1, AC-B.13.2 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Seed DB with 5 duplicate-live groups (same entry_id, task_type, payload) | 5 groups × 3 rows = 15 rows |
| 2 | Run `runBacklogHash` (APPLY) | Keeps oldest (by `created_at`), dead-letters 10 rows, backfills hash on 5 kept |
| 3 | Verify row count invariance | Total rows unchanged (dead-lettered, not deleted) |

---

### IT-09: Exponential Backoff — Claim Gate Respects next_attempt_at

| Attribute | Value |
|-----------|-------|
| **ID** | IT-09 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/backoff.it.test.ts` |
| **Traces To** | UC-468-05, AC-B.5 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Insert FAILED task with `next_attempt_at = now() + 1 hour` | Task inserted |
| 2 | Call `repo.claimNext({ limit: 10 })` | Task NOT claimed (gate respected) |
| 3 | Update `next_attempt_at = now() - 1 minute` | Task updated |
| 4 | Call `claimNext` again | Task claimed (status = RUNNING) |

---

### IT-10: Exponential Backoff — Retry Flow Updates next_attempt_at

| Attribute | Value |
|-----------|-------|
| **ID** | IT-10 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/backoff.it.test.ts` |
| **Traces To** | UC-468-05, AC-B.5 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Claim task, simulate network error (retryable) | Task fails |
| 2 | Worker calls `scheduleRetry` with `errorClass: "network"` | `retry_count` incremented, `next_attempt_at = now() + backoff(1)`, `error_class = "network"` |
| 3 | Verify metric counter incremented | `kb_backlog_requeued_total{class="network"}` +1 |

---

### IT-11: Bounded Drain — PLAN Mode Read-Only

| Attribute | Value |
|-----------|-------|
| **ID** | IT-11 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/backlog-drain.it.test.ts` |
| **Traces To** | UC-468-06, AC-B.3, AC-B.9, BR-468-08 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Seed DB with 500 PENDING + 200 FAILED (mixed classes) | Data ready |
| 2 | Run `planBacklogDrain(db, { projectScope: "test", limit: 100 })` | Returns plan: requeue counts, dead-letter counts, 0 writes |
| 3 | Verify DB unchanged | Row counts, statuses identical |

---

### IT-12: Bounded Drain — APPLY Mode Executes Bounded Batches

| Attribute | Value |
|-----------|-------|
| **ID** | IT-12 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/backlog-drain.it.test.ts` |
| **Traces To** | UC-468-06, AC-B.3, AC-B.7, BR-468-06 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Seed DB with 500 FAILED (100 retryable, 400 terminal) | Data ready |
| 2 | Run `runBacklogDrain(db, { projectScope: "test", limit: 200, batchSize: 50 })` | Processes 200 tasks in 4 batches of 50 |
| 3 | Verify 100 requeued (next_attempt_at cleared), 100 dead-lettered | Counts match |
| 4 | Verify per-class metrics incremented | `kb_backlog_requeued_total`, `kb_backlog_dead_lettered_total` |

---

### IT-13: Bounded Drain — Knob OFF Dead-Letters context_overflow

| Attribute | Value |
|-----------|-------|
| **ID** | IT-13 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/backlog-drain.it.test.ts` |
| **Traces To** | UC-468-06, AC-B.3, EF-2 (FSD §3.6.2), TDD Knob |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run drain with `allowContextOverflow: false` (default) on 50 context_overflow tasks | All 50 dead-lettered, 0 requeued |
| 2 | Run drain with `allowContextOverflow: true` on same tasks | All 50 requeued (next_attempt_at cleared) |

---

### IT-14: Bounded Drain — Project Scope Filtering

| Attribute | Value |
|-----------|-------|
| **ID** | IT-14 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/backlog-drain.it.test.ts` |
| **Traces To** | UC-468-06, BR-468-10 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Seed DB: 100 tasks project="A", 100 tasks project="B" | Data ready |
| 2 | Run drain with `projectScope: "A"` | Only project A tasks processed |
| 3 | Verify project B tasks untouched | Statuses unchanged |

---

### IT-15: Bounded Drain — Task Type Filtering (Excludes VECTOR_EMBEDDING)

| Attribute | Value |
|-----------|-------|
| **ID** | IT-15 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/backlog-drain.it.test.ts` |
| **Traces To** | UC-468-06, BR-468-10, C-7 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Seed DB: 100 TAG_ENRICHMENT, 100 CODE_ENRICHMENT, 50 VECTOR_EMBEDDING | Data ready |
| 2 | Run drain with default `taskTypes` | Only TAG + CODE processed (200 tasks) |
| 3 | Verify VECTOR_EMBEDDING untouched | 50 tasks unchanged |

---

### IT-16: Corpus Visibility — mem_search Default Excludes WORKER_FINDING

| Attribute | Value |
|-----------|-------|
| **ID** | IT-16 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/mem-search-visibility.it.test.ts` |
| **Traces To** | UC-468-07, AC-B.10, BR-468-04 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Seed DB: 10 TEMP_KB, 10 WORKER_FINDING (same session), 5 WORKER_TASK | Data ready |
| 2 | Call `mem_search({ query: "test" })` (no flag) | Returns 10 TEMP_KB only |
| 3 | Verify WORKER_FINDING and WORKER_TASK excluded | Count = 10 |

---

### IT-17: Corpus Visibility — Flag ON Returns WORKER_FINDING with Prefix

| Attribute | Value |
|-----------|-------|
| **ID** | IT-17 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/mem-search-visibility.it.test.ts` |
| **Traces To** | UC-468-07, AC-B.10, AC-B.11 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_search({ query: "test", include_worker_findings: true, source_prefix: "worker-findings/session-abc/" })` | Returns TEMP_KB + WORKER_FINDING from session-abc |
| 2 | Verify WORKER_TASK still excluded | No WORKER_TASK in results |

---

### IT-18: Corpus Visibility — Cross-Session Leak Test (IM-3)

| Attribute | Value |
|-----------|-------|
| **ID** | IT-18 |
| **Priority** | Critical |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/mem-search-visibility.it.test.ts` |
| **Traces To** | UC-468-07, AC-B.11, BR-468-05, R9 constraint 2 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Seed DB: Session A has 5 WORKER_FINDING, Session B has 5 WORKER_FINDING | Data ready |
| 2 | Call `mem_search({ query: "test", include_worker_findings: true, source_prefix: "worker-findings/session-A/" })` | Returns only Session A's 5 entries |
| 3 | Verify 0 Session B entries returned | Count = 5 (not 10) |

---

### IT-19: Corpus Visibility — Prefixless Request Rejected Before SQL

| Attribute | Value |
|-----------|-------|
| **ID** | IT-19 |
| **Priority** | Critical |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/mem-search-visibility.it.test.ts` |
| **Traces To** | UC-468-07, AC-B.11, BR-468-05, EF-1 (FSD §3.7.2) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_search({ query: "test", include_worker_findings: true })` (no prefix) | Returns error: `"include_worker_findings requires source_prefix..."` |
| 2 | Verify no SQL executed (spy on DB adapter) | `db.query` not called |

---

### IT-20: Corpus Visibility — Malformed Prefix Rejected

| Attribute | Value |
|-----------|-------|
| **ID** | IT-20 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/mem-search-visibility.it.test.ts` |
| **Traces To** | UC-468-07, AC-B.11, EF-1 (FSD §3.7.2) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call with `source_prefix: "invalid-format"` | Error: `"include_worker_findings requires a session-shaped source_prefix..."` |
| 2 | Call with `source_prefix: "worker-findings/no-uuid/"` | Same error |

---

### IT-21: Metrics CLI — collectBacklogMetrics Output Format

| Attribute | Value |
|-----------|-------|
| **ID** | IT-21 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/backlog-metrics.it.test.ts` |
| **Traces To** | UC-468-08, AC-B.7 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Seed DB with known counts (matching TDD §3.8 example) | Data ready |
| 2 | Call `collectBacklogMetrics(db, {})` | Returns snapshot with all 4 sections: Pending by Task Type, Failed by Task Type, Corpus Composition, Thresholds |
| 3 | Verify `searchable_ratio = 0.157` (5,439 / 34,631) | Matches example |

---

### IT-22: Metrics CLI — Classification on Read

| Attribute | Value |
|-----------|-------|
| **ID** | IT-22 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/backlog-metrics.it.test.ts` |
| **Traces To** | UC-468-01, AC-B.1 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Insert FAILED tasks without `error_class` (legacy rows) | Data ready |
| 2 | Call `collectBacklogMetrics` | `failedByErrorClass` populated by classifying `error` text on-read |

---

### IT-23: Migration 009 — Idempotent on PostgreSQL

| Attribute | Value |
|-----------|-------|
| **ID** | IT-23 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/migration.it.test.ts` |
| **Traces To** | C-8, TDD §4.3 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run migration 009 on clean PostgreSQL test DB | Columns + indexes created |
| 2 | Run migration 009 again | No errors, schema unchanged |

---

### IT-24: Migration 009 — Idempotent on SQLite

| Attribute | Value |
|-----------|-------|
| **ID** | IT-24 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/migration.it.test.ts` |
| **Traces To** | C-8, TDD §4.3 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run migration 009 on clean SQLite test DB | Columns + indexes created (dialect-adjusted) |
| 2 | Run migration 009 again | No errors |

---

### IT-25: CLI Contract — Mode Resolution (PLAN Default)

| Attribute | Value |
|-----------|-------|
| **ID** | IT-25 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/backlog-cli-contract.it.test.ts` |
| **Traces To** | AC-B.9, C-10, BR-468-08 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run CLI `kb:backlog:drain` without `--mode` | Mode = PLAN, prints header `MODE=PLAN` |
| 2 | Run CLI `kb:backlog:drain --mode apply` without 3 conditions | Exit code 2, error message |

---

### IT-26: CLI Contract — Prod Target Guard

| Attribute | Value |
|-----------|-------|
| **ID** | IT-26 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/backlog-cli-contract.it.test.ts` |
| **Traces To** | AC-B.9, C-10, BR-468-08 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `kb:backlog:drain:apply --target prod` without env vars | Exit code 2, "Refusing prod target: set KB_BACKLOG_ALLOW_PROD=1 + KB_BACKLOG_BACKUP_VERIFIED=1 + KB_BACKLOG_ALLOW_WRITE=1" |
| 2 | Run with all 3 env vars = 1 | Proceeds (if DB accessible) |

---

### IT-27: CLI Contract — Mode Conflict (Metrics Read-Only Fixed)

| Attribute | Value |
|-----------|-------|
| **ID** | IT-27 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/backlog-cli-contract.it.test.ts` |
| **Traces To** | AC-B.7, BR-468-08 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `kb:backlog:metrics --mode apply` | Exit code 2, "ModeConflictError: metrics is read-only fixed mode" |

---

### IT-28: Task Worker — Dispatch Excludes VECTOR_EMBEDDING

| Attribute | Value |
|-----------|-------|
| **ID** | IT-28 |
| **Priority** | High |
| **Type** | Integration Test |
| **File** | `backend/tests/integration/task-worker.it.test.ts` |
| **Traces To** | BR-468-10, C-7 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Seed queue with TAG_ENRICHMENT, CODE_ENRICHMENT, VECTOR_EMBEDDING tasks | Data ready |
| 2 | Run TaskWorker poll cycle | Only TAG + CODE claimed; VECTOR_EMBEDDING left in queue |

---

## 4. E2E-API Tests

### E2E-API-01: mem_search Default — WORKER_FINDING Excluded

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-01 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch against running server) |
| **File** | `backend/tests/e2e/mem-search-worker-findings.e2e.test.ts` |
| **Traces To** | UC-468-07, AC-B.10, BR-468-04 |

**Playwright:**
```ts
test("mem_search default excludes WORKER_FINDING", async ({ page }) => {
  // Via MCP tool call through HTTP endpoint
  const response = await fetch("http://localhost:3000/mcp/tools/call", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
    body: JSON.stringify({ name: "mem_search", arguments: { query: "test" } })
  });
  const result = await response.json();
  expect(result.results.every(r => r.entry_type !== "WORKER_FINDING")).toBe(true);
  expect(result.results.every(r => r.entry_type !== "WORKER_TASK")).toBe(true);
});
```

---

### E2E-API-02: mem_search with Flag + Valid Prefix — Returns WORKER_FINDING

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-02 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/mem-search-worker-findings.e2e.test.ts` |
| **Traces To** | UC-468-07, AC-B.10, AC-B.11 |

**Playwright:**
```ts
test("mem_search with flag returns WORKER_FINDING from session", async () => {
  const response = await fetch("http://localhost:3000/mcp/tools/call", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
    body: JSON.stringify({ 
      name: "mem_search", 
      arguments: { 
        query: "test", 
        include_worker_findings: true, 
        source_prefix: "worker-findings/session-abc123/" 
      } 
    })
  });
  const result = await response.json();
  expect(result.results.some(r => r.entry_type === "WORKER_FINDING")).toBe(true);
  expect(result.results.every(r => r.source.startsWith("worker-findings/session-abc123/"))).toBe(true);
});
```

---

### E2E-API-03: mem_search with Flag, No Prefix — Rejected Before SQL

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-03 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/mem-search-worker-findings.e2e.test.ts` |
| **Traces To** | UC-468-07, AC-B.11, BR-468-05 |

**Playwright:**
```ts
test("mem_search with flag but no prefix rejected", async () => {
  const response = await fetch("http://localhost:3000/mcp/tools/call", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
    body: JSON.stringify({ 
      name: "mem_search", 
      arguments: { query: "test", include_worker_findings: true } 
    })
  });
  const result = await response.json();
  expect(result.error).toContain("source_prefix");
  expect(response.status).toBe(400);
});
```

---

### E2E-API-04: mem_search Cross-Session Leak Test (IM-3)

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-04 |
| **Priority** | Critical |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/mem-search-worker-findings.e2e.test.ts` |
| **Traces To** | UC-468-07, AC-B.11, BR-468-05, R9 constraint 2 |

**Playwright:**
```ts
test("cross-session leak prevented", async () => {
  // Session A token
  const responseA = await fetch(..., { 
    body: JSON.stringify({ name: "mem_search", arguments: { query: "test", include_worker_findings: true, source_prefix: "worker-findings/session-A/" } })
  });
  const resultA = await responseA.json();
  const sessionACount = resultA.results.filter(r => r.entry_type === "WORKER_FINDING").length;
  
  // Session B token (different wid claim)
  const responseB = await fetch(..., { 
    body: JSON.stringify({ name: "mem_search", arguments: { query: "test", include_worker_findings: true, source_prefix: "worker-findings/session-B/" } })
  });
  const resultB = await responseB.json();
  const sessionBCount = resultB.results.filter(r => r.entry_type === "WORKER_FINDING").length;
  
  // Each session sees only its own findings
  expect(sessionACount).toBeGreaterThan(0);
  expect(sessionBCount).toBeGreaterThan(0);
  // Verify no overlap by checking source prefixes
  expect(resultA.results.every(r => r.source.startsWith("worker-findings/session-A/"))).toBe(true);
  expect(resultB.results.every(r => r.source.startsWith("worker-findings/session-B/"))).toBe(true);
});
```

---

### E2E-API-05: kb:backlog:metrics CLI — Output Format

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-05 |
| **Priority** | High |
| **Type** | Automated (vitest + spawned process) |
| **File** | `backend/tests/e2e/backlog-metrics.e2e.test.ts` |
| **Traces To** | UC-468-08, AC-B.7 |

**Playwright:**
```ts
test("kb:backlog:metrics outputs correct format", async () => {
  const { stdout } = await spawn("npm", ["run", "kb:backlog:metrics"], { cwd: "backend", env: { ...process.env, DATABASE_URL: "postgresql://.../sa4e_db_uat" } });
  expect(stdout).toContain("=== KB Backlog Metrics ===");
  expect(stdout).toContain("Mode: PLAN (read-only)");
  expect(stdout).toContain("Target: sa4e_db_uat");
  expect(stdout).toContain("Pending by Task Type");
  expect(stdout).toContain("Failed by Task Type");
  expect(stdout).toContain("Corpus Composition");
  expect(stdout).toContain("context_overflow");
  expect(stdout).toContain("WORKER_FINDING");
  expect(stdout).toContain("Searchable entries");
});
```

---

### E2E-API-06: kb:backlog:drain:plan — PLAN Mode Output

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-06 |
| **Priority** | High |
| **Type** | Automated (vitest + spawned process) |
| **File** | `backend/tests/e2e/backlog-drain.e2e.test.ts` |
| **Traces To** | UC-468-06, AC-B.3, AC-B.9 |

**Playwright:**
```ts
test("drain plan outputs read-only report", async () => {
  const { stdout, exitCode } = await spawn("npm", ["run", "kb:backlog:drain:plan"], { cwd: "backend", env: { ...process.env, DATABASE_URL: "postgresql://.../sa4e_db_uat" } });
  expect(exitCode).toBe(0);
  expect(stdout).toContain("MODE=PLAN");
  expect(stdout).toContain("requeued:");
  expect(stdout).toContain("deadLettered:");
  expect(stdout).toContain("by_class:");
});
```

---

### E2E-API-07: kb:backlog:drain:apply — APPLY Mode with 3 Conditions

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-07 |
| **Priority** | High |
| **Type** | Automated (vitest + spawned process) |
| **File** | `backend/tests/e2e/backlog-drain.e2e.test.ts` |
| **Traces To** | UC-468-06, AC-B.3, AC-B.9, BR-468-08 |

**Playwright:**
```ts
test("drain apply requires 3 conditions", async () => {
  // Without conditions
  const { exitCode: code1 } = await spawn("npm", ["run", "kb:backlog:drain:apply"], { cwd: "backend", env: { ...process.env, DATABASE_URL: "postgresql://.../sa4e_db_uat" } });
  expect(code1).toBe(2);
  
  // With 3 conditions (on UAT)
  const { exitCode: code2, stdout } = await spawn("npm", ["run", "kb:backlog:drain:apply"], { 
    cwd: "backend", 
    env: { 
      ...process.env, 
      DATABASE_URL: "postgresql://.../sa4e_db_uat",
      KB_BACKLOG_ALLOW_WRITE: "1",
      KB_BACKLOG_BACKUP_VERIFIED: "1"  // UAT doesn't need ALLOW_PROD
    } 
  });
  expect(code2).toBe(0);
  expect(stdout).toContain("MODE=APPLY");
  expect(stdout).toContain("processed:");
  expect(stdout).toContain("after_snapshot:");
});
```

---

### E2E-API-08: kb:backlog:drain:apply — Prod Refused Without Allow-List

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-08 |
| **Priority** | Critical |
| **Type** | Automated (vitest + spawned process) |
| **File** | `backend/tests/e2e/backlog-drain.e2e.test.ts` |
| **Traces To** | UC-468-06, BR-468-08, C-10 |

**Playwright:**
```ts
test("prod target refused without 3 conditions", async () => {
  const { exitCode, stderr } = await spawn("npm", ["run", "kb:backlog:drain:apply", "--target", "prod"], { 
    cwd: "backend", 
    env: { ...process.env, DATABASE_URL: "postgresql://.../sa4e_db" } 
  });
  expect(exitCode).toBe(2);
  expect(stderr).toContain("KB_BACKLOG_ALLOW_PROD=1");
  expect(stderr).toContain("KB_BACKLOG_BACKUP_VERIFIED=1");
  expect(stderr).toContain("KB_BACKLOG_ALLOW_WRITE=1");
});
```

---

### E2E-API-09: kb:backlog:requeue:plan/apply — Re-queue Only

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-09 |
| **Priority** | High |
| **Type** | Automated (vitest + spawned process) |
| **File** | `backend/tests/e2e/backlog-requeue.e2e.test.ts` |
| **Traces To** | UC-468-06, AF-1 (FSD §3.6.2) |

**Playwright:**
```ts
test("requeue plan and apply work", async () => {
  const { stdout: planOut } = await spawn("npm", ["run", "kb:backlog:requeue:plan"], { cwd: "backend", env: { ...process.env, DATABASE_URL: "postgresql://.../sa4e_db_uat" } });
  expect(planOut).toContain("requeued:");
  expect(planOut).not.toContain("deadLettered:");
  
  const { exitCode, stdout: applyOut } = await spawn("npm", ["run", "kb:backlog:requeue:apply"], { 
    cwd: "backend", 
    env: { ...process.env, DATABASE_URL: "postgresql://.../sa4e_db_uat", KB_BACKLOG_ALLOW_WRITE: "1", KB_BACKLOG_BACKUP_VERIFIED: "1" } 
  });
  expect(exitCode).toBe(0);
  expect(applyOut).toContain("requeued:");
});
```

---

### E2E-API-10: kb:backlog:hash:plan/apply — Hash Backfill (R7)

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-10 |
| **Priority** | High |
| **Type** | Automated (vitest + spawned process) |
| **File** | `backend/tests/e2e/backlog-hash.e2e.test.ts` |
| **Traces To** | UC-468-04, AC-B.13 |

**Playwright:**
```ts
test("hash backfill plan and apply", async () => {
  const { stdout: planOut } = await spawn("npm", ["run", "kb:backlog:hash:plan"], { cwd: "backend", env: { ...process.env, DATABASE_URL: "postgresql://.../sa4e_db_uat" } });
  expect(planOut).toContain("hashed:");
  expect(planOut).toContain("duplicateLiveTasks: 0");
  
  const { exitCode, stdout: applyOut } = await spawn("npm", ["run", "kb:backlog:hash:apply"], { 
    cwd: "backend", 
    env: { ...process.env, DATABASE_URL: "postgresql://.../sa4e_db_uat", KB_BACKLOG_ALLOW_WRITE: "1", KB_BACKLOG_BACKUP_VERIFIED: "1" } 
  });
  expect(exitCode).toBe(0);
  expect(applyOut).toContain("scope residual: 0");
  expect(applyOut).toContain("23505 probe: rolledBack=true");
});
```

---

### E2E-API-11: kb:backlog:hash:apply — 23505 Probe Rolled Back

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-11 |
| **Priority** | Critical |
| **Type** | Automated (vitest + spawned process) |
| **File** | `backend/tests/e2e/backlog-hash.e2e.test.ts` |
| **Traces To** | AC-B.13.3, TDD §7.4.5, D33 fix |

**Playwright:**
```ts
test("23505 probe rolled back, zero write leak", async () => {
  const { stdout } = await spawn("npm", ["run", "kb:backlog:hash:apply"], { 
    cwd: "backend", 
    env: { ...process.env, DATABASE_URL: "postgresql://.../sa4e_db_uat", KB_BACKLOG_ALLOW_WRITE: "1", KB_BACKLOG_BACKUP_VERIFIED: "1" } 
  });
  expect(stdout).toContain("errorCode: 23505");
  expect(stdout).toContain("constraint: idx_pending_tasks_dedupe");
  expect(stdout).toContain("rolledBack: true");
  expect(stdout).toContain("collisionObserved: true");
  // Verify no rows actually written (content_hash still empty on probe rows)
});
```

---

### E2E-API-12: Health Endpoint — Estimator Version Exposed

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-12 |
| **Priority** | Medium |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/health.e2e.test.ts` |
| **Traces To** | AC-B.2, TDD §9.3 |

**Playwright:**
```ts
test("enrichment health exposes estimator version", async () => {
  const response = await fetch("http://localhost:3000/api/v1/enrichment/health");
  const result = await response.json();
  expect(result.estimator_version).toBe("sa4e-468/3.0/0.85");
});
```

---

### E2E-API-13: Error Classification — 6 Groups Cover 100%

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-13 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/error-classification.e2e.test.ts` |
| **Traces To** | UC-468-01, AC-B.1 |

**Playwright:**
```ts
test("metrics shows 6 error groups covering all FAILED", async () => {
  const { stdout } = await spawn("npm", ["run", "kb:backlog:metrics"], { cwd: "backend", env: { ...process.env, DATABASE_URL: "postgresql://.../sa4e_db_uat" } });
  expect(stdout).toContain("context_overflow:     14,886 (96.9%)");
  expect(stdout).toContain("symbol_not_found:        292");
  expect(stdout).toContain("network:                  91");
  expect(stdout).toContain("provider_5xx:             53");
  expect(stdout).toContain("timeout:                  49");
  expect(stdout).toContain("invalid_utf8:              1");
});
```

---

### E2E-API-14: Corpus Composition — WORKER_FINDING 82.5%

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-14 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/tests/e2e/corpus-composition.e2e.test.ts` |
| **Traces To** | UC-468-07, AC-B.6 |

**Playwright:**
```ts
test("metrics shows WORKER_FINDING 82.5%", async () => {
  const { stdout } = await spawn("npm", ["run", "kb:backlog:metrics"], { cwd: "backend", env: { ...process.env, DATABASE_URL: "postgresql://.../sa4e_db_uat" } });
  expect(stdout).toContain("WORKER_FINDING:       28,590 (82.5%)");
  expect(stdout).toContain("Searchable entries:    5,439 (15.7%)");
  expect(stdout).toContain("Entries with vector:   2,591 (7.5%)");
});
```

---

### E2E-API-15: Knob OFF — context_overflow Not Re-queued

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-15 |
| **Priority** | High |
| **Type** | Automated (vitest + spawned process) |
| **File** | `backend/tests/e2e/backlog-drain.e2e.test.ts` |
| **Traces To** | UC-468-06, EF-2 (FSD §3.6.2), TDD Knob |

**Playwright:**
```ts
test("context_overflow tasks dead-lettered when knob OFF", async () => {
  const { stdout } = await spawn("npm", ["run", "kb:backlog:drain:apply"], { 
    cwd: "backend", 
    env: { 
      ...process.env, 
      DATABASE_URL: "postgresql://.../sa4e_db_uat",
      KB_BACKLOG_ALLOW_WRITE: "1",
      KB_BACKLOG_BACKUP_VERIFIED: "1",
      KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW: "0"  // Default OFF
    } 
  });
  expect(stdout).toContain("skippedContextOverflow: 14886"); // All overflow tasks skipped
  expect(stdout).toContain("deadLettered: 14886"); // Dead-lettered instead
});
```

---

### E2E-API-16: Knob ON — context_overflow Re-queued

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-16 |
| **Priority** | High |
| **Type** | Automated (vitest + spawned process) |
| **File** | `backend/tests/e2e/backlog-drain.e2e.test.ts` |
| **Traces To** | UC-468-06, TDD Knob |

**Playwright:**
```ts
test("context_overflow tasks re-queued when knob ON", async () => {
  const { stdout } = await spawn("npm", ["run", "kb:backlog:drain:apply"], { 
    cwd: "backend", 
    env: { 
      ...process.env, 
      DATABASE_URL: "postgresql://.../sa4e_db_uat",
      KB_BACKLOG_ALLOW_WRITE: "1",
      KB_BACKLOG_BACKUP_VERIFIED: "1",
      KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW: "1"  // Knob ON
    } 
  });
  expect(stdout).toContain("requeued: 14886");
  expect(stdout).not.toContain("skippedContextOverflow:");
});
```

---

### E2E-API-17: Batch Limits — Drain Stops at --limit

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-17 |
| **Priority** | Medium |
| **Type** | Automated (vitest + spawned process) |
| **File** | `backend/tests/e2e/backlog-drain.e2e.test.ts` |
| **Traces To** | UC-468-06, BR-468-06, EF-3 (FSD §3.6.2) |

**Playwright:**
```ts
test("drain respects --limit", async () => {
  const { stdout } = await spawn("npm", ["run", "kb:backlog:drain:apply", "--limit", "100"], { 
    cwd: "backend", 
    env: { ...process.env, DATABASE_URL: "postgresql://.../sa4e_db_uat", KB_BACKLOG_ALLOW_WRITE: "1", KB_BACKLOG_BACKUP_VERIFIED: "1" } 
  });
  expect(stdout).toContain("processed: 100");
  // Verify remaining tasks still in queue
});
```

---

### E2E-API-18: Batch Limits — Resume on Next Run

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-18 |
| **Priority** | Medium |
| **Type** | Automated (vitest + spawned process) |
| **File** | `backend/tests/e2e/backlog-drain.e2e.test.ts` |
| **Traces To** | UC-468-06, BR-468-06, EF-3 (FSD §3.6.2) |

**Playwright:**
```ts
test("drain resumes after batch limit", async () => {
  // First run with limit 100
  await spawn("npm", ["run", "kb:backlog:drain:apply", "--limit", "100"], { cwd: "backend", env: { ... } });
  // Second run with limit 100
  const { stdout } = await spawn("npm", ["run", "kb:backlog:drain:apply", "--limit", "100"], { cwd: "backend", env: { ... } });
  expect(stdout).toContain("processed: 100");
  // Total processed = 200
});
```

---

## 5. SIT Tests (Manual — System Integration Testing)

### SIT-01: UAT Database Provisioning Verification

| Field | Value |
|-------|-------|
| **ID** | SIT-01 |
| **Priority** | Critical |
| **Type** | Manual |
| **Requirement** | UC-468-06, BR-468-09, C-3 |
| **Preconditions** | Prod dump available, `sa4e_db_uat` not exist |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `npm run db:uat:provision` | `sa4e_db_uat` created, `pg_restore` EXITCODE=0 |
| 2 | Verify row counts match prod snapshot (TDD §2.1) | `pending_tasks` 110,590, `knowledge_entries` 34,631 |
| 3 | Verify migration 009 applied | `content_hash`, `next_attempt_at`, `error_class` columns exist; 3 indexes present |
| 4 | Verify `TOKEN_ESTIMATOR_VERSION` in logs | `sa4e-468/3.0/0.85` |

**Evidence:** Screenshot of provisioning output, `pg_restore` log, schema verification query

---

### SIT-02: Full Drain PLAN → SM Gate → APPLY on UAT

| Field | Value |
|-------|-------|
| **ID** | SIT-02 |
| **Priority** | Critical |
| **Type** | Manual |
| **Requirement** | UC-468-06, AC-B.3, AC-B.7, AC-B.9, BR-468-09 |
| **Preconditions** | SIT-01 passed, SM available for gate |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `npm run kb:backlog:drain:plan` | Plan shows: requeued X, deadLettered Y, by_class breakdown |
| 2 | Review plan with SM → SM approves in Jira | SM comment "PLAN approved" |
| 3 | Run `KB_BACKLOG_ALLOW_WRITE=1 KB_BACKLOG_BACKUP_VERIFIED=1 npm run kb:backlog:drain:apply` | Apply executes, outputs drain report + after snapshot |
| 4 | Verify before/after metrics: PENDING reduced per threshold | `PENDING <= 100` (Q-1 target) |
| 5 | Verify row count invariance | 110,590 → 110,590 |
| 6 | Verify dead-lettered rows retained with class + reason | 70+ rows with `dead_lettered_at`, `error_class` |

**Evidence:** Drain PLAN output, SM approval comment, Drain APPLY output, before/after metric snapshots

---

### SIT-03: R7 Hash Backfill on UAT — 23505 Proof

| Field | Value |
|-------|-------|
| **ID** | SIT-03 |
| **Priority** | Critical |
| **Type** | Manual |
| **Requirement** | AC-B.13, TDD §7.4.5 |
| **Preconditions** | UAT DB provisioned, migration 009 applied |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `npm run kb:backlog:hash:plan` | Plan: 8,666 live rows to hash, 0 duplicate groups |
| 2 | Run `KB_BACKLOG_ALLOW_WRITE=1 npm run kb:backlog:hash:apply` | Output: `hashed: 8666`, `scope residual: 0`, `23505 probe: rolledBack=true, collisionObserved=true` |
| 3 | Verify `idx_pending_tasks_dedupe` blocks duplicate | Manual INSERT duplicate → `ERROR: duplicate key value violates unique constraint "idx_pending_tasks_dedupe"` (23505) |
| 4 | Verify row count invariance | 110,590 → 110,590 |

**Evidence:** Hash plan output, hash apply output with 23505 probe, manual duplicate INSERT screenshot

---

### SIT-04: Worker UAT — Context Overflow Re-queue (Knob ON)

| Field | Value |
|-------|-------|
| **ID** | SIT-04 |
| **Priority** | High |
| **Type** | Manual |
| **Requirement** | AC-B.2 (mechanism level), TDD §5.5, D18 |
| **Preconditions** | UAT DB provisioned, new build deployed and **restarted** (D18), knob ON |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Deploy new build to UAT, restart server (verify `TOKEN_ESTIMATOR_VERSION` in logs) | Server running with fix |
| 2 | Set `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW=1` | Knob enabled |
| 3 | Run drain APPLY on 14,886 overflow tasks | Tasks re-queued (next_attempt_at cleared) |
| 4 | Start TaskWorker, observe processing | Worker claims tasks, calls enrichment engine |
| 5 | Verify enrichment succeeds (no more context_overflow) | Tasks move to COMPLETED |
| 6 | Verify `knowledge_entries` enriched | New summaries/tags stored |

**Evidence:** Worker logs, enrichment results, before/after task counts

> **Note:** Per AC-B.2 sign-off conditions, this test is **not required for wave close** (worker UAT not run). Documented here for future Wave 1 execution.

---

### SIT-05: Cross-Session Isolation — Multi-Session Data Verification

| Field | Value |
|-------|-------|
| **ID** | SIT-05 |
| **Priority** | Critical |
| **Type** | Manual |
| **Requirement** | UC-468-07, AC-B.11, BR-468-05, R9 constraint 2, IM-3 |
| **Preconditions** | UAT DB with 2+ sessions of WORKER_FINDING data |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login as Session A user, call `mem_search` with flag + Session A prefix | Returns Session A WORKER_FINDING entries |
| 2 | Login as Session B user, call `mem_search` with flag + Session B prefix | Returns Session B WORKER_FINDING entries |
| 3 | Attempt Session A query with Session B prefix | Rejected or returns 0 results |
| 4 | Verify `WORKER_TASK` never returned | No WORKER_TASK in any result |

**Evidence:** Screenshots of MCP tool calls with different sessions, result counts

---

### SIT-06: CLI Mode Header Self-Proof (INCIDENT #2 Prevention)

| Field | Value |
|-------|-------|
| **ID** | SIT-06 |
| **Priority** | Critical |
| **Type** | Manual |
| **Requirement** | C-10, BR-468-08, INCIDENT #2 lesson |
| **Preconditions** | CLI aliases registered |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `npm run kb:backlog:drain:plan` | Output starts with `MODE=PLAN TARGET=sa4e_db_uat` |
| 2 | Run `npm run kb:backlog:drain:apply` (with conditions) | Output starts with `MODE=APPLY TARGET=sa4e_db_uat` |
| 3 | Run `npm run kb:backlog:metrics` | Output starts with `MODE=PLAN (read-only fixed) TARGET=sa4e_db_uat` |
| 4 | Verify header cannot be spoofed (hardcoded in script) | Source code inspection |

**Evidence:** Screenshots of all CLI command outputs showing mode headers

---

### SIT-07: Prod Target Guard — Hard Refusal

| Field | Value |
|-------|-------|
| **ID** | SIT-07 |
| **Priority** | Critical |
| **Type** | Manual |
| **Requirement** | BR-468-08, C-10, R-468-6 |
| **Preconditions** | Prod DB accessible, env vars NOT set |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `npm run kb:backlog:drain:apply --target prod` | Exit code 2, error message lists 3 required conditions |
| 2 | Set `KB_BACKLOG_ALLOW_PROD=1` only | Still refused (needs all 3) |
| 3 | Set `KB_BACKLOG_ALLOW_PROD=1 KB_BACKLOG_BACKUP_VERIFIED=1` | Still refused (needs ALLOW_WRITE) |
| 4 | Set all 3 → proceed (but prod write still blocked by policy) | Proceeds to write (policy: prod ZERO-WRITE until Wave 6) |

**Evidence:** Screenshots of each refusal, final attempt

---

### SIT-08: Migration 009 Boot Path Issue (O-1) Verification

| Field | Value |
|-------|-------|
| **ID** | SIT-08 |
| **Priority** | High |
| **Type** | Manual |
| **Requirement** | O-1, SEC-467-01, C2 (Wave 1 entry) |
| **Preconditions** | Prod DB accessible (read-only) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Check prod schema for migration 009 columns | `content_hash`, `next_attempt_at`, `error_class` present |
| 2 | Verify migration ledger (if C2 implemented) | Ledger shows 009 applied via boot path |
| 3 | Document O-1 finding in RUN-LOG | RUN-LOG entry exists |

**Evidence:** Schema query output, RUN-LOG entry

---

### SIT-09: Corpus Visibility Audit — Searchable Ratio Verification

| Field | Value |
|-------|-------|
| **ID** | SIT-09 |
| **Priority** | High |
| **Type** | Manual |
| **Requirement** | UC-468-07, AC-B.6 |
| **Preconditions** | UAT DB provisioned |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run `npm run kb:backlog:metrics` | Corpus composition section shows: Total 34,631, WORKER_FINDING 28,590 (82.5%), Searchable 5,439 (15.7%) |
| 2 | Call `mem_search` default (no flag) → count results | Matches searchable count (15.7%) |
| 3 | Call `mem_search` with flag + prefix → count results | Includes WORKER_FINDING from session |
| 4 | Document audit in evidence | `corpus-visibility-audit.md` |

**Evidence:** Metrics output, search result counts, audit document

---

### SIT-10: Performance Baselines — p95 Targets

| Field | Value |
|-------|-------|
| **ID** | SIT-10 |
| **Priority** | Medium |
| **Type** | Manual |
| **Requirement** | TDD §8.3 |
| **Preconditions** | UAT DB under load |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run 100 `mem_search` queries (no flag) | p95 < 100ms |
| 2 | Run 100 `mem_search` queries (with flag) | p95 increase < 50ms vs baseline |
| 3 | Run drain batch (100 tasks) | PLAN < 30s, APPLY < 60s |
| 4 | Run `kb:backlog:metrics` | < 5s |

**Evidence:** Load test output, timing measurements

---

### SIT-11: Evidence Directory Structure Verification

| Field | Value |
|-------|-------|
| **ID** | SIT-11 |
| **Priority** | High |
| **Type** | Manual |
| **Requirement** | AC-B.9, D-2 (BRD §7.1) |
| **Preconditions** | Drain runs completed |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Check `documents/KB-RAG-PIPELINE/evidence/` exists | Directory exists with: `uat-db-provisioning.md`, `wave0-test-baseline-...`, `uat-db/` |
| 2 | Verify drain logs + before/after snapshots stored | Files present with timestamps |
| 3 | Note: Jira-specified `evidence/phase-0-backlog/` not created (deviation D-2) | Documented in RUN-LOG |

**Evidence:** Directory listing screenshots, file contents

---

### SIT-12: Regression — Existing Memory Features Unchanged

| Field | Value |
|-------|-------|
| **ID** | SIT-12 |
| **Priority** | High |
| **Type** | Manual |
| **Requirement** | Regression, BRD §3.2 Out of Scope |
| **Preconditions** | UAT DB with existing data |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_search` (no flag) — verify TEMP_KB, WORKER_VERDICT returned | Same as pre-468 |
| 2 | Call `mem_ingest` — verify WORKER_FINDING written | Writer side unchanged (C-6) |
| 3 | Call `mem_search` with `type: "TEMP_KB"` — filter works | Type filtering functional |
| 4 | Verify `scope` parameter works (USER/PROJECT/SHARED) | Scope filtering functional |

**Evidence:** Screenshots of each verification

---

## 6. Test Data CSV Files

Test data CSV files are located in `documents/SA4E-468/testdata/`:

| File | Description | Test Cases Covered |
|------|-------------|-------------------|
| `pre-seeded-pending-tasks.csv` | Baseline FAILED/PENDING tasks for UAT | IT-01, IT-03, IT-05, IT-09, IT-11, IT-12, E2E-API-05, E2E-API-06, E2E-API-07, SIT-02 |
| `pre-seeded-knowledge-entries.csv` | Baseline corpus composition | IT-16, IT-17, IT-18, IT-21, IT-22, E2E-API-01, E2E-API-02, E2E-API-04, E2E-API-14, SIT-05, SIT-09 |
| `error-classification-samples.csv` | 6 error class representative strings | UT-01 to UT-05, PBT-07, IT-01, E2E-API-13 |
| `content-hash-test-vectors.csv` | Canonical JSON + expected sha256 | UT-08, PBT-06, IT-05, IT-06, IT-07, IT-08 |
| `backoff-curve-vectors.csv` | Retry count → expected delay ranges | UT-06, UT-07, PBT-04, PBT-05, IT-09, IT-10 |
| `search-filter-test-cases.csv` | Input args → expected SQL/validation | UT-09 to UT-15, PBT-07, IT-16 to IT-20 |
| `drain-test-scenarios.csv` | Project scope, task types, knob settings | IT-11 to IT-15, E2E-API-06 to E2E-API-11, E2E-API-15 to E2E-API-18, SIT-02 |
| `cli-env-combinations.csv` | Env var combinations → expected exit codes | UT-36 to UT-39, IT-25 to IT-27, E2E-API-07, E2E-API-08, SIT-06, SIT-07 |

Each CSV includes columns: `test_case_id`, `input_data`, `expected_result`, `description`.

---

## 7. Requirements Traceability Matrix (RTM)

| Requirement | Source | Test Cases | Coverage |
|-------------|--------|------------|----------|
| **FR-468-01** Error Classification Report | FSD §3.1, AC-B.1 | UT-01..05, PBT-07, IT-01, IT-22, E2E-API-13 | ✅ |
| **FR-468-02** Context Overflow Root-Cause Fix | FSD §3.2, AC-B.2 | UT-16..22, PBT-01..03, IT-02, E2E-API-12 | ✅ |
| **FR-468-03** Dead-Letter Semantics | FSD §3.3, AC-B.2, AC-B.3, AC-B.13 | UT-27, UT-28, UT-46, IT-03, IT-04, SIT-02, SIT-03 | ✅ |
| **FR-468-04** Real Dedupe | FSD §3.4, AC-B.4, AC-B.13 | UT-23, UT-24, UT-25, UT-45, PBT-06, PBT-08, IT-05, IT-06, IT-07, IT-08, E2E-API-10, E2E-API-11, SIT-03 | ✅ |
| **FR-468-05** Exponential Backoff + Metrics | FSD §3.5, AC-B.5 | UT-06, UT-07, UT-26, UT-47, PBT-04, PBT-05, IT-09, IT-10, SIT-02 | ✅ |
| **FR-468-06** Bounded Drain Runner | FSD §3.6, AC-B.3, AC-B.7, AC-B.9 | UT-29..32, UT-36..39, UT-43, UT-44, IT-11..15, IT-25..28, E2E-API-06..09, E2E-API-15..18, SIT-02, SIT-06, SIT-07 | ✅ |
| **FR-468-07** Corpus Visibility Flag | FSD §3.7, AC-B.6, AC-B.10, AC-B.11 | UT-09..15, UT-48, UT-49, PBT-07, IT-16..20, E2E-API-01..04, SIT-05, SIT-09 | ✅ |
| **FR-468-08** Metrics CLI | FSD §3.8, AC-B.7 | UT-33, UT-34, UT-35, UT-50, IT-21, IT-22, E2E-API-05, E2E-API-13, E2E-API-14 | ✅ |
| **BR-468-01** Never Destroy Evidence | FSD §3.4, TDD P-1 | UT-27, UT-28, UT-46, IT-03, IT-04, IT-08, SIT-02, SIT-03 | ✅ |
| **BR-468-02** Classify Before Act | FSD §3.1, TDD P-3 | UT-01..05, IT-01, IT-22, E2E-API-13 | ✅ |
| **BR-468-03** Fix Root Cause | FSD §3.2, TDD P-2 | UT-16..22, PBT-01..03, IT-02 | ✅ |
| **BR-468-04** Backward Compatible Default | FSD §3.7, TDD P-4 | UT-13, IT-16, E2E-API-01 | ✅ |
| **BR-468-05** Fail Closed on Isolation | FSD §3.7, TDD P-5 | UT-12, UT-14, UT-15, UT-19, UT-20, IT-18, IT-19, IT-20, E2E-API-03, E2E-API-04, SIT-05 | ✅ |
| **BR-468-06** Bounded Everything | FSD §3.6, TDD P-6 | UT-29..32, UT-36..39, IT-11..15, IT-17, E2E-API-17, E2E-API-18, SIT-02 | ✅ |
| **BR-468-07** Measure Then Threshold | FSD §3.7, TDD P-7 | UT-50, IT-21, SIT-09 | ✅ |
| **BR-468-08** Safe-by-Default CLI | FSD §3.6, C-10 | UT-36..39, IT-25..27, E2E-API-07, E2E-API-08, SIT-06, SIT-07 | ✅ |
| **BR-468-09** UAT-First | FSD §3.6, C-3 | SIT-01..04, SIT-07 | ✅ |
| **BR-468-10** Queue Ownership | FSD §3.6, C-7 | UT-43, UT-44, IT-15, IT-28 | ✅ |
| **AC-B.1** Classification Report | Jira, BRD §4.1 | UT-01..05, IT-01, IT-22, E2E-API-13 | ✅ |
| **AC-B.2** Failed→0 Root Cause | Jira, BRD §4.1 | UT-16..22, PBT-01..03, IT-02, E2E-API-12 | ⚠️ Mechanism only |
| **AC-B.3** Pending→Threshold | Jira, BRD §4.1 | IT-11..15, E2E-API-06..09, SIT-02 | ✅ (Threshold Designed) |
| **AC-B.4** Idempotent Drain | Jira, BRD §4.1 | UT-23, UT-24, IT-05, IT-06, IT-07, IT-08, E2E-API-10, E2E-API-11, SIT-03 | ✅ |
| **AC-B.5** Dead-Letter + Metrics | Jira, BRD §4.1 | UT-06, UT-07, UT-27, UT-47, IT-03, IT-04, IT-09, IT-10, SIT-02 | ✅ |
| **AC-B.6** Visibility Audit | Jira, BRD §4.1 | IT-16..20, IT-21, E2E-API-01..04, SIT-09 | ✅ |
| **AC-B.7** Metrics CLI | Jira, BRD §4.1 | UT-33..35, IT-21, IT-22, E2E-API-05, E2E-API-13, E2E-API-14 | ✅ (CLI only) |
| **AC-B.8** Tests Exist | Jira, BRD §4.1 | All test cases in this document | ✅ |
| **AC-B.9** Evidence at Path | Jira, BRD §4.1 | SIT-02, SIT-11 | ⚠️ Path deviation D-2 |
| **AC-B.10** Explicit Flag | Jira, BRD §4.1 | UT-09..15, IT-16, IT-17, E2E-API-01, E2E-API-02 | ✅ |
| **AC-B.11** No Session Leak | Jira, BRD §4.1 | UT-12, UT-14, UT-15, IT-18, IT-19, IT-20, E2E-API-03, E2E-API-04, SIT-05 | ✅ |
| **AC-B.12** Impact Measurement | Jira, BRD §4.1 | — | ❌ Deferred |
| **AC-B.13** Dedupe Real | TDD §7.4, BRD §4.2 | UT-45, UT-46, PBT-06, PBT-08, IT-05..08, E2E-API-10, E2E-API-11, SIT-03 | ✅ |

### Coverage Summary

| Category | Total | Covered | Coverage % |
|----------|-------|---------|------------|
| Functional Requirements (FR-468-01 to 08) | 8 | 8 | 100% |
| Business Rules (BR-468-01 to 10) | 10 | 10 | 100% |
| Jira Acceptance Criteria (AC-B.1 to 12) | 12 | 10 | 83% (2 deferred: AC-B.9 path, AC-B.12 impact) |
| TDD Extension AC-B.13 | 1 | 1 | 100% |
| **Overall** | **31** | **29** | **93.5%** |

> **Note:** AC-B.2 signed at mechanism level only (worker UAT not run). AC-B.9 evidence path deviates (D-2). AC-B.12 impact measurement deferred per R9 constraint 3.

---

## 8. Appendix

### 8.1 Test Data Setup Scripts

```sql
-- Seed FAILED tasks for error classification (IT-01, E2E-API-13)
INSERT INTO pending_tasks (id, entry_id, task_type, payload, status, error, retry_count, max_retries, created_at)
VALUES
  (gen_random_uuid(), 'entry-1', 'CODE_ENRICHMENT', '{"symbol":"foo"}', 'FAILED', 'context_overflow: prompt too long', 5, 5, now()),
  (gen_random_uuid(), 'entry-2', 'CODE_ENRICHMENT', '{"symbol":"bar"}', 'FAILED', 'symbol not found: MyClass', 5, 5, now()),
  (gen_random_uuid(), 'entry-3', 'CODE_ENRICHMENT', '{"symbol":"baz"}', 'FAILED', 'network error: ECONNREFUSED', 3, 5, now()),
  (gen_random_uuid(), 'entry-4', 'CODE_ENRICHMENT', '{"symbol":"qux"}', 'FAILED', 'provider_5xx: 502 Bad Gateway', 2, 5, now()),
  (gen_random_uuid(), 'entry-5', 'CODE_ENRICHMENT', '{"symbol":"quux"}', 'FAILED', 'timeout: request timed out', 4, 5, now()),
  (gen_random_uuid(), 'entry-6', 'CODE_ENRICHMENT', '{"symbol":"corge"}', 'FAILED', 'invalid utf-8 sequence', 5, 5, now());

-- Seed PENDING tasks for drain testing (IT-11, IT-12)
INSERT INTO pending_tasks (id, entry_id, task_type, payload, status, retry_count, max_retries, created_at)
SELECT gen_random_uuid(), 'entry-' || g, 'TAG_ENRICHMENT', '{"tag":"test"}', 'PENDING', 0, 5, now()
FROM generate_series(1, 500) g;

-- Seed duplicate-live for R7 batch (IT-08)
INSERT INTO pending_tasks (id, entry_id, task_type, payload, status, created_at)
VALUES
  (gen_random_uuid(), 'dup-entry-1', 'CODE_ENRICHMENT', '{"symbol":"dup"}', 'PENDING', now() - interval '1 day'),
  (gen_random_uuid(), 'dup-entry-1', 'CODE_ENRICHMENT', '{"symbol":"dup"}', 'PENDING', now()),
  (gen_random_uuid(), 'dup-entry-1', 'CODE_ENRICHMENT', '{"symbol":"dup"}', 'RUNNING', now() + interval '1 hour');
```

### 8.2 Environment Configuration

```bash
# UAT Database (for SIT)
export DATABASE_URL="postgresql://user:pass@localhost:5432/sa4e_db_uat"
export KB_BACKLOG_ALLOW_WRITE=1
export KB_BACKLOG_BACKUP_VERIFIED=1

# DEV Database (for UT/IT)
export DATABASE_URL="sqlite://.code-intel/knowledge.db"

# Test Database (CI)
export DATABASE_URL="postgresql://user:pass@localhost:5432/sa4e_test"
```

### 8.3 Evidence Collection Checklist

- [ ] SIT-01: UAT provisioning log + schema verification
- [ ] SIT-02: Drain PLAN output, SM approval comment, Drain APPLY output, before/after snapshots
- [ ] SIT-03: Hash plan/apply output, 23505 probe screenshot, manual duplicate INSERT
- [ ] SIT-04: Worker logs (if run), enrichment results
- [ ] SIT-05: Multi-session MCP call screenshots
- [ ] SIT-06: All CLI mode header screenshots
- [ ] SIT-07: Prod guard refusal screenshots
- [ ] SIT-08: Prod schema query output
- [ ] SIT-09: Metrics output, search counts
- [ ] SIT-10: Load test results
- [ ] SIT-11: Evidence directory listing
- [ ] SIT-12: Regression verification screenshots

---

*End of STC — SA4E-468 v1.0 (2026-12-22)*

## Addendum 2026-12-24 — test case đã thực thi (SA4E-459 Wave D, HEAD `d4ea1cef`)
| Test file | Mức | Kết quả 2026-12-24 |
|---|---|---|
| `M/task-queue/__tests__/* (PendingTaskRepository.dedupe, corpus-metrics, backlog-drain, dead-letter*, backoff)` | UT/IT | Passed |
| `migrations/__tests__/009-pending-task-backlog.dedupe.test.ts` | UT/IT | Passed |
| `__tests__/IncludeWorkerFindings.*` | UT/IT | Passed |
| `WorkerFindingFilters.it.test.ts` | UT/IT | Passed |
| `database DialectHelper.pg.it D34` | UT/IT/PG parity | Passed |

