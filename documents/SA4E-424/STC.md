# Software Test Cases (STC) — Detailed — SA4E-424

> **Xuất từ:** `documents/SA4E-411/STC.md` v1.0 (2026-11-10, QA Agent) — trích nguyên văn từng khối TC theo ID, không sửa nội dung test step.

| Field | Value |
|-------|-------|
| **Jira Ticket** | SA4E-424 |
| **Epic** | SA4E-411 [EPIC] Code Agent 16K |
| **Phase** | Phase 1 & 3 — Patch Protocol & Security Sandbox (Sandbox) |
| **Số test case** | 4 |
| **Nguồn section STC epic** | §4.6 Phase 1 & 3: Patch Protocol & Security Sandbox (SA4E-417, 424) |

> ⚠️ Phần 4.6 của STC epic là chung cho SA4E-417 (patch protocol) và SA4E-424 (sandbox). File này chứa UT-035..038; UT-031 (Path Traversal — AC-13, AC-15) ở file SA4E-417 liên quan sandbox.

## Danh mục Test Case

| # | ID | Tên test | Cấp |
|---|----|----------|-----|
| 1 | UT-035 | Sandbox — Shell Metacharacters Rejected — AC-15 | High |
| 2 | UT-036 | Sandbox — NUL Byte Rejected — AC-15 | High |
| 3 | UT-037 | Sandbox — Network Deny by Default — AC-15 | High |
| 4 | UT-038 | Sandbox — Container Limits Validated — AC-15 | Medium |

<a id="ut-035"></a>

#### UT-035: Sandbox — Shell Metacharacters Rejected — AC-15

| Field | Value |
|-------|-------|
| **ID** | UT-035 |
| **Priority** | High |
| **Type** | Security / Negative |
| **Requirement** | FR-PAT-03, AC-15 |
| **Preconditions** | Tool execution context |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute tool with args containing `;` | Zod validation rejects: SANDBOX_VIOLATION |
| 2 | Execute tool with args containing `&&` | Rejected |
| 3 | Execute tool with args containing `|` | Rejected |
| 4 | Execute tool with args containing `$(` | Rejected |

**Test Data:** N/A (direct tool calls with malicious args)
**Postconditions:** No shell execution
**Pass/Fail Criteria:** All 4 metachar patterns rejected → PASS; any executed → FAIL

---

---

<a id="ut-036"></a>

#### UT-036: Sandbox — NUL Byte Rejected — AC-15

| Field | Value |
|-------|-------|
| **ID** | UT-036 |
| **Priority** | High |
| **Type** | Security / Negative |
| **Requirement** | FR-PAT-03, AC-15 |
| **Preconditions** | Tool execution context |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute tool with arg containing `\0` (NUL) | Zod validation rejects: SANDBOX_VIOLATION |

**Test Data:** N/A
**Postconditions:** N/A
**Pass/Fail Criteria:** NUL rejected → PASS; accepted → FAIL

---

---

<a id="ut-037"></a>

#### UT-037: Sandbox — Network Deny by Default — AC-15

| Field | Value |
|-------|-------|
| **ID** | UT-037 |
| **Priority** | High |
| **Type** | Security / Integration |
| **Requirement** | FR-PAT-03, AC-15 |
| **Preconditions** | Container runtime configured |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Attempt network connection to non-allowlisted host | Connection denied (deny-by-default) |
| 2 | Attempt connection to exact allowlisted host | Connection allowed |
| 3 | Attempt connection to subdomain of allowlisted host | Denied (exact host match only) |

**Test Data:** N/A
**Postconditions:** Network policy enforced
**Pass/Fail Criteria:** Deny default, exact allowlist match → PASS; otherwise FAIL

---

---

<a id="ut-038"></a>

#### UT-038: Sandbox — Container Limits Validated — AC-15

| Field | Value |
|-------|-------|
| **ID** | UT-038 |
| **Priority** | Medium |
| **Type** | Security / Integration |
| **Requirement** | FR-PAT-03, AC-15 |
| **Preconditions** | Container runtime configured with limits |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Execute tool exceeding CPU limit | Container killed/throttled |
| 2 | Execute tool exceeding memory limit | Container OOM killed |
| 3 | Execute tool exceeding disk limit | Write fails |
| 4 | Verify rootless, non-root user | Process UID ≠ 0 |

**Test Data:** N/A
**Postconditions:** Limits enforced
**Pass/Fail Criteria:** All limits active, rootless → PASS; any violation → FAIL

---

---

