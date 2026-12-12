# Software Test Cases (STC) — Detailed — SA4E-427

> **Xuất từ:** `documents/SA4E-411/STC.md` v1.0 (2026-11-10, QA Agent) — trích nguyên văn từng khối TC theo ID, không sửa nội dung test step.

| Field | Value |
|-------|-------|
| **Jira Ticket** | SA4E-427 |
| **Epic** | SA4E-411 [EPIC] Code Agent 16K |
| **Phase** | Phase 4 — 17 Acceptance Criteria Test Suite |
| **Số test case** | 17 |
| **Nguồn section STC epic** | §4.14 Phase 4: 17 Acceptance Criteria Test Suite (SA4E-427) |

## Danh mục Test Case

| # | ID | Tên test | Cấp |
|---|----|----------|-----|
| 1 | E2E-API-01 | AC-01 Re-index Same Commit — New Adapter Keeps Old Snapshot Intact | High |
| 2 | E2E-API-02 | AC-02 Two Embedding Models on Same Snapshot — No Vector Mixing | High |
| 3 | E2E-API-03 | AC-03 Chat Pinned to Old Commit Queries After Branch Moves | High |
| 4 | E2E-API-04 | AC-04 Rename — Old & New Paths Correct at Respective Commits | High |
| 5 | E2E-API-05 | AC-05 Delete — Queryable at Old Commit, Not at New | High |
| 6 | E2E-API-06 | AC-06 Merge Commit with Two Parents Indexed Correctly | High |
| 7 | E2E-API-07 | AC-07 Every Artifact Belongs to Required Snapshot (DB-Enforced) | High |
| 8 | E2E-API-08 | AC-08 Vector Query Never Leaks Across Repo/Snapshot | High |
| 9 | E2E-API-09 | AC-09 Filtered ANN Recall + Result-Count on Multi-Snapshot Dataset | High |
| 10 | E2E-API-10 | AC-10 Semantic Re-run After Dependency/Classpath Change | High |
| 11 | E2E-API-11 | AC-11 Dependency Failure → No Fake Semantic Coverage Cascade | High |
| 12 | E2E-API-12 | AC-12 Agent Restart → Resume from Persisted Plan/Step/Approval | High |
| 13 | E2E-API-13 | AC-13 Patch Rejects Stale Base Hash and Path Traversal | High |
| 14 | E2E-API-14 | AC-14 Original Working Tree Unchanged Before Approval | High |
| 15 | E2E-API-15 | AC-15 Sandbox — No Workspace Escape, No Unrestricted Network | High |
| 16 | E2E-API-16 | AC-16 SSE Reconnect + Replay → No Duplicate/Missing Events | High |
| 17 | E2E-UI-01 | AC-17 Real Tokenizer Prompt/Tool Counting Under Runtime Budget | High |

<a id="e2e-api-01"></a>

#### E2E-API-01: AC-01 Re-index Same Commit — New Adapter Keeps Old Snapshot Intact

| Field | Value |
|-------|-------|
| **ID** | E2E-API-01 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/src/engine/acceptance/__tests__/acceptance-ac01-08.test.ts` |
| **Traces To** | BRD ES-02, AC-01 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create snapshot S1 for commit C1 with adapter A1 | S1 status = READY |
| 2 | Re-index same commit C1 with new adapter A2 | Creates S2 status = READY |
| 3 | Verify S1 remains READY with unchanged symbol/chunk counts | S1 counts unchanged |
| 4 | Verify S2 contains only A2 output | S2 artifacts reference A2 only |

**Test Data:** `pre-seeded-data.csv` repo-001, commit-001
**Postconditions:** Two snapshots for same commit
**Pass/Fail Criteria:** S1 intact, S2 separate → PASS; corruption → FAIL

---

---

<a id="e2e-api-02"></a>

#### E2E-API-02: AC-02 Two Embedding Models on Same Snapshot — No Vector Mixing

| Field | Value |
|-------|-------|
| **ID** | E2E-API-02 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/src/engine/acceptance/__tests__/acceptance-ac01-08.test.ts` |
| **Traces To** | BRD ES-08, AC-02 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create embedding_set ES1 with model `local-minilm` on snapshot S1 | ES1 created |
| 2 | Create embedding_set ES2 with model `other-model` on same S1 | ES2 created |
| 3 | Vector search with `local-minilm` | Returns only ES1 chunks |
| 4 | Vector search with `other-model` | Returns only ES2 chunks |

**Test Data:** `pre-seeded-data.csv` embedding sets
**Postconditions:** Two models on one snapshot
**Pass/Fail Criteria:** Zero cross-model contamination → PASS; mixing → FAIL

---

---

<a id="e2e-api-03"></a>

#### E2E-API-03: AC-03 Chat Pinned to Old Commit Queries After Branch Moves

| Field | Value |
|-------|-------|
| **ID** | E2E-API-03 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/src/engine/acceptance/__tests__/acceptance-ac01-08.test.ts` |
| **Traces To** | BRD ES-13, AC-03 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create chat session pinned to snapshot S1 (commit C1) | Session created |
| 2 | Move branch head to new commit C2 (new snapshot S2) | Branch head updated |
| 3 | Query via pinned session | Returns results from S1/C1 |
| 4 | Verify symbol lookup returns `s-auth1` from old commit | Correct symbol returned |

**Test Data:** `pre-seeded-data.csv` chat sessions
**Postconditions:** Branch moved, session still queries old commit
**Pass/Fail Criteria:** Session queries pinned snapshot, not branch head → PASS; follows branch → FAIL

---

---

<a id="e2e-api-04"></a>

#### E2E-API-04: AC-04 Rename — Old & New Paths Correct at Respective Commits

| Field | Value |
|-------|-------|
| **ID** | E2E-API-04 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/src/engine/acceptance/__tests__/acceptance-ac01-08.test.ts` |
| **Traces To** | BRD ES-04, AC-04 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Index commit C1 with file at `src/old/auth.ts` | S1 has old path |
| 2 | Index commit C2 (rename) with file at `src/new/auth.ts` | S2 has new path |
| 3 | Search `oldPath` in S1 | Returns 1 hit |
| 4 | Search `newPath` in S2 | Returns 1 hit |
| 5 | Search `oldPath` in S2 | Returns 0 |
| 6 | Search `newPath` in S1 | Returns 0 |

**Test Data:** `pre-seeded-data.csv` commits/snapshots
**Postconditions:** N/A
**Pass/Fail Criteria:** Both paths correct at respective commits → PASS; otherwise FAIL

---

---

<a id="e2e-api-05"></a>

#### E2E-API-05: AC-05 Delete — Queryable at Old Commit, Not at New

| Field | Value |
|-------|-------|
| **ID** | E2E-API-05 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/src/engine/acceptance/__tests__/acceptance-ac01-08.test.ts` |
| **Traces To** | BRD ES-05, AC-05 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Index commit C1 with `AuthService` | S1 has file |
| 2 | Index commit C4 (delete) without `AuthService` | S4 lacks file |
| 3 | Search `AuthService` in S1 | Returns 1 hit |
| 4 | Search `AuthService` in S4 | Returns 0 hits |
| 5 | Verify deleted path missing from C4 source_file_revision | No revision row |

**Test Data:** `pre-seeded-data.csv` snapshots
**Postconditions:** N/A
**Pass/Fail Criteria:** Old commit has, new commit doesn't → PASS; otherwise FAIL

---

---

<a id="e2e-api-06"></a>

#### E2E-API-06: AC-06 Merge Commit with Two Parents Indexed Correctly

| Field | Value |
|-------|-------|
| **ID** | E2E-API-06 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/src/engine/acceptance/__tests__/acceptance-ac01-08.test.ts` |
| **Traces To** | BRD ES-03, AC-06 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Create merge commit C3 with parents C1, C2 | git_commit_parent order [C1, C2] |
| 2 | Index merge commit C3 | S3 status = READY |
| 3 | Verify symbols from both parents resolvable in S3 | Cross-lineage symbols found |

**Test Data:** `pre-seeded-data.csv` merge commit
**Postconditions:** Merge indexed
**Pass/Fail Criteria:** Parents ordered, S3 READY, symbols from both → PASS; otherwise FAIL

---

---

<a id="e2e-api-07"></a>

#### E2E-API-07: AC-07 Every Artifact Belongs to Required Snapshot (DB-Enforced)

| Field | Value |
|-------|-------|
| **ID** | E2E-API-07 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/src/engine/acceptance/__tests__/acceptance-ac01-08.test.ts` |
| **Traces To** | BRD ES-04, AC-07 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify all symbol/chunk/embedding snapshot_ids exist in code_index_snapshot | All valid |
| 2 | Attempt cross-snapshot parent insert | Rejected by DB triggers |
| 3 | Attempt cross-repo chat pin | Rejected by DB triggers |

**Test Data:** `pre-seeded-data.csv` snapshots
**Postconditions:** N/A
**Pass/Fail Criteria:** DB triggers enforce ownership → PASS; any cross-snapshot accepted → FAIL

---

---

<a id="e2e-api-08"></a>

#### E2E-API-08: AC-08 Vector Query Never Leaks Across Repo/Snapshot

| Field | Value |
|-------|-------|
| **ID** | E2E-API-08 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/src/engine/acceptance/__tests__/acceptance-ac01-08.test.ts` |
| **Traces To** | BRD ES-04, AC-08 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Vector query on S1 (repo-001) | Returns only S1 chunks (no ch2/ch3/ch5) |
| 2 | Vector query on S5 (repo-002) | Returns only ch5 (repo-002) |
| 3 | Lexical search scoped per snapshot | Per-snapshot results |

**Test Data:** `pre-seeded-data.csv` multi-repo snapshots
**Postconditions:** N/A
**Pass/Fail Criteria:** Zero cross-repo/snapshot leakage → PASS; any leakage → FAIL

---

---

<a id="e2e-api-09"></a>

#### E2E-API-09: AC-09 Filtered ANN Recall + Result-Count on Multi-Snapshot Dataset

| Field | Value |
|-------|-------|
| **ID** | E2E-API-09 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/src/engine/acceptance/__tests__/acceptance-ac09-12.test.ts` |
| **Traces To** | BRD ES-04, AC-09 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute filter-first retrieval on multi-snapshot dataset | Recall@2 = 1.0 (exact cosine) |
| 2 | Verify per-snapshot counts: {S1:2, S2:1, S3:1, S5:1} | Counts match ACCEPTANCE-MATRIX.md |

**Test Data:** `pre-seeded-data.csv` 8 snapshots
**Postconditions:** N/A
**Pass/Fail Criteria:** Recall 1.0, correct counts → PASS; otherwise FAIL

---

---

<a id="e2e-api-10"></a>

#### E2E-API-10: AC-10 Semantic Re-run After Dependency/Classpath Change

| Field | Value |
|-------|-------|
| **ID** | E2E-API-10 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/src/engine/acceptance/__tests__/acceptance-ac09-12.test.ts` |
| **Traces To** | BRD ES-03, AC-10 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Index commit C1 → snapshot S1 | S1 READY |
| 2 | Change dependency/classpath (source unchanged) | config_fingerprint changes |
| 3 | Re-index same commit C1 | New snapshot S7 created |
| 4 | Verify S7 status = READY with new config_fingerprint | S7 READY, new fingerprint |
| 5 | Verify S1 untouched | S1 artifacts unchanged |

**Test Data:** `pre-seeded-data.csv` snapshots
**Postconditions:** N/A
**Pass/Fail Criteria:** Re-run triggered, new snapshot, old intact → PASS; otherwise FAIL

---

---

<a id="e2e-api-11"></a>

#### E2E-API-11: AC-11 Dependency Failure → No Fake Semantic Coverage Cascade

| Field | Value |
|-------|-------|
| **ID** | E2E-API-11 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/src/engine/acceptance/__tests__/acceptance-ac09-12.test.ts` |
| **Traces To** | BRD ES-03, AC-11 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Index with Java resolver failing (broken classpath) | Java capability = FAILED |
| 2 | Verify Stage F never ran for Java | No Java semantic artifacts |
| 3 | Verify snapshot still publishes READY | Snapshot READY (soft failure) |
| 4 | Verify TypeScript capability = SUPPORTED | TS works independently |

**Test Data:** Test repo with broken Java config
**Postconditions:** N/A
**Pass/Fail Criteria:** Java FAILED, never SUPPORTED, snapshot READY, TS works → PASS; otherwise FAIL

---

---

<a id="e2e-api-12"></a>

#### E2E-API-12: AC-12 Agent Restart → Resume from Persisted Plan/Step/Approval

| Field | Value |
|-------|-------|
| **ID** | E2E-API-12 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/src/engine/acceptance/__tests__/acceptance-ac09-12.test.ts` |
| **Traces To** | BRD ES-05, AC-12 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Run agent with plan, steps, approval pending | State persisted |
| 2 | Simulate restart (fresh service instance) | New instance, zero in-memory state |
| 3 | Call `summarizeForResume(agentRunId)` | Returns: objective, APPROVED plan, nextStepIndex=1, pendingApproval |
| 4 | Verify fresh instance continues from step-002 | Execution resumes |

**Test Data:** `agent-persistence-testdata.csv` scenario
**Postconditions:** Agent resumed
**Pass/Fail Criteria:** Resume summary correct, fresh instance continues → PASS; otherwise FAIL

---

---

<a id="e2e-api-13"></a>

#### E2E-API-13: AC-13 Patch Rejects Stale Base Hash and Path Traversal

| Field | Value |
|-------|-------|
| **ID** | E2E-API-13 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/src/engine/acceptance/__tests__/acceptance-ac13-16.test.ts` |
| **Traces To** | BRD ES-06, AC-13 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Stage patch with base commit C1 | Stage succeeds |
| 2 | Apply after approval with workspace at C2 (stale base) | 409 STALE_BASE_HASH; change_set stays OPEN |
| 3 | Stage patch with path `../../etc/passwd` | 400 PATH_TRAVERSAL |
| 4 | Stage patch with absolute path `/absolute/path` | 400 PATH_TRAVERSAL |
| 5 | Verify original file bytes untouched in all cases | Files unchanged |

**Test Data:** `patch-testdata.csv` scenarios
**Postconditions:** N/A
**Pass/Fail Criteria:** Stale base rejected, traversal rejected, files untouched → PASS; otherwise FAIL

---

---

<a id="e2e-api-14"></a>

#### E2E-API-14: AC-14 Original Working Tree Unchanged Before Approval

| Field | Value |
|-------|-------|
| **ID** | E2E-API-14 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/src/engine/acceptance/__tests__/acceptance-ac13-16.test.ts` |
| **Traces To** | BRD ES-06, AC-14 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Stage patch | Working tree fingerprint captured |
| 2 | Verify fingerprint identical after staging | No change |
| 3 | Attempt apply with NOT_APPROVED | Rejected |
| 4 | Verify fingerprint still identical | No change |
| 5 | Approve and apply | Fingerprint changes (patch applied) |

**Test Data:** `patch-testdata.csv` scenarios
**Postconditions:** N/A
**Pass/Fail Criteria:** Tree unchanged until APPROVED apply → PASS; premature change → FAIL

---

---

<a id="e2e-api-15"></a>

#### E2E-API-15: AC-15 Sandbox — No Workspace Escape, No Unrestricted Network

| Field | Value |
|-------|-------|
| **ID** | E2E-API-15 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/src/engine/acceptance/__tests__/acceptance-ac13-16.test.ts` |
| **Traces To** | BRD ES-06, AC-15 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Attempt absolute path | Rejected |
| 2 | Attempt `..` traversal | Rejected |
| 3 | Attempt NUL byte | Rejected |
| 4 | Attempt shell metachars (`;`, `&&`, `|`, `$()`) | Rejected |
| 5 | Verify `--` separator inserted | No shell concat |
| 6 | Attempt network to non-allowlisted host | Denied |
| 7 | Attempt network to allowlisted host (exact match) | Allowed |
| 8 | Verify container limits validated | CPU/memory/disk/process caps |

**Test Data:** N/A
**Postconditions:** N/A
**Pass/Fail Criteria:** All sandbox checks pass → PASS; any bypass → FAIL

---

---

<a id="e2e-api-16"></a>

#### E2E-API-16: AC-16 SSE Reconnect + Replay → No Duplicate/Missing Events

| Field | Value |
|-------|-------|
| **ID** | E2E-API-16 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `backend/src/engine/acceptance/__tests__/acceptance-ac13-16.test.ts` |
| **Traces To** | BRD ES-12, AC-16 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Connect SSE, receive events 1..3 | Events received |
| 2 | Disconnect after event 3 | Connection lost |
| 3 | Reconnect with `Last-Event-ID: 3` | Replay returns events 4..7 |
| 4 | Verify combined: 1,2,3,4,5,6,7 | 0 duplicates, 0 gaps |

**Test Data:** `sse-testdata.csv` scenario
**Postconditions:** N/A
**Pass/Fail Criteria:** No duplicates, no gaps → PASS; any violation → FAIL

---

---

<a id="e2e-ui-01"></a>

#### E2E-UI-01: AC-17 Real Tokenizer Prompt/Tool Counting Under Runtime Budget

| Field | Value |
|-------|-------|
| **ID** | E2E-UI-01 |
| **Priority** | High |
| **Type** | Automated (Playwright) |
| **Feature File** | `extension/src/pi-agent/__tests__/acceptance-ac17.test.ts` |
| **Steps File** | `extension/src/pi-agent/budget-gate/` helpers |
| **Scenario** | `AC-17: real prompt + tool tokens drive the runtime budget decision` |
| **Traces To** | BRD ES-11, AC-17 |

**Playwright:**
```ts
test("AC-17: real prompt + tool tokens drive the runtime budget decision", async ({ page }) => {
  // Inject mock fetchFn for llama.cpp /tokenize returning 4200 tokens
  // Navigate to agent chat
  // Send message triggering budget calculation
  // Verify budget decision uses real token count (4200) not estimate
  // Assert budget-gate output matches expected tier/escalation
});
```

**Test Data:** `token-budget-testdata.csv` row 12 (UT-056)
**Postconditions:** Budget decision verified
**Pass/Fail Criteria:** Real tokenizer count (4200) used, budget decision correct → PASS; estimate used → FAIL

---

---

