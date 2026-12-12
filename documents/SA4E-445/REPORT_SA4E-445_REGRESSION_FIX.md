# SA4E-445 Regression Fix Report

## Ticket: SA4E-445
## Sub-agent: dev-agent (regression lane)
## Date: 2026-12-03

---

## 1. Root Cause Analysis

The regression occurred in the UAT run of 2026-11-28 where test `"still wakes the coordinator when the worker delivered findings"` failed at `sa4e-445-uat-followup.test.ts:217-229`.

**Root cause** — two files, one logical issue:

### File 1: `extension/src/pi-workflow/peer/worker-findings-kb-store-entry.ts:87`

```typescript
if (entry.systemCheck && !entry.error) entry.error = entry.systemCheck;
```

**Problem**: When a worker delivers structured findings (e.g., `FINDINGS: 1` with citations) but the verify round has not confirmed them, `entry.systemCheck` is set to `'[SYSTEM-CHECK UNVERIFIED — findings not validated against workspace]'`. Line 87 then **overwrites** `entry.error` (which was `undefined` since the worker DID send structured findings) with the UNVERIFIED message.

### File 2: `extension/src/pi-workflow/peer/expired-worker-collector.ts:139`

```typescript
if (!entry || entry.error) {
  emitProgress(c, entry ? lateRow(c, entry) : GAP_ROW);
  return;
}
```

**Problem**: Since `entry.error` now contains the UNVERIFIED message (instead of being `undefined`), the condition `entry.error` is `true`, causing the function to `return` early **without calling `notifyCoordinator()`**. The coordinator is never woken, even though the worker delivered findings that need verification.

---

## 2. The Fix

**File modified**: `extension/src/pi-workflow/peer/worker-findings-kb-store-entry.ts`

**Change**: Removed line 87 entirely:

```diff
-    if (entry.systemCheck && !entry.error) entry.error = entry.systemCheck;
```

**Why this works** — the fix separates two distinct signals:

| Signal | Carried by | Meaning |
|--------|-----------|---------|
| `entry.error` | Set only by `rowError()` | **GAP** = worker sent NO structured finding (no citations, no `FINDINGS` sentinel, no verdict tag). UI shows GAP, coordinator NOT woken. |
| `entry.systemCheck` | Set independently (lines 80-84) | **UNVERIFIED** = worker sent findings but verify round not completed. Coordinator IS woken (needs to know findings exist for verification). |

**Flow after fix**:

1. **Worker with structured findings + UNVERIFIED**:
   - `rowError()` returns `undefined` (has structured finding) → `entry.error` stays `undefined`
   - `entry.systemCheck` = `'[SYSTEM-CHECK UNVERIFIED...]'` (preserved as metadata)
   - `expired-worker-collector.ts:139`: `entry.error` is `undefined` → condition false → **falls through to `notifyCoordinator()`** ✓
   - Status resolution (`resolveScopeStatus`): `row.error` undefined + `declaredOf(family) > 0` → **status = UNVERIFIED** ✓

2. **Worker with NO structured findings (GAP)**:
   - `rowError()` returns `'GAP — worker reply contains no structured finding'` → `entry.error` is set
   - `expired-worker-collector.ts:139`: `entry.error` is truthy → condition true → **shows GAP, does NOT wake coordinator** ✓
   - Status resolution: `row.error` set → **status = GAP** ✓

3. **Narration-only (Vietnamese chatter, no structure)**:
   - `rowError()` returns `'GAP — worker reply contains no structured finding'` → `entry.error` is set
   - Same as case 2 → coordinator NOT woken, UI shows GAP ✓

This preserves the **6-state model** (`NO FINDINGS`, `GAP`, `UNVERIFIED`, `QUOTE-MATCHED`, `VERIFIED`, `REFUTED`) from `worker-findings-status-states.ts` exactly as designed.

---

## 3. Verification Results

### 3.1 TypeScript Compile Check
```
npx tsc -p ./ --noEmit
```
- No new errors from the modified file
- 2 pre-existing errors in unrelated files (`chat-history-command.ts`, `stream-loop-should-continue.ts`) — not related to this change

### 3.2 Unit Tests — All Pass

| Test File | Results |
|-----------|---------|
| `sa4e-445-uat-followup.test.ts` | **54/54 passed** ✓ |
| `sa4e-445-uat-part18-status.test.ts` | **11/11 passed** ✓ |
| `sa4e-445-uat-part18-verdict.test.ts` | **10/10 passed** ✓ |
| `sa4e-445-uat-part18-submit.test.ts` | **8/8 passed** ✓ |
| `sa4e-445-uat-part17.test.ts` | **10/10 passed** ✓ |
| `sa4e-445-uat-part16.test.ts` | **12/12 passed** ✓ |
| `sa4e-445-12factors-16k.test.ts` | 10/12 passed (2 pre-existing failures unrelated to change) |

### 3.3 Critical U3 Tests (from `sa4e-445-uat-followup.test.ts`)

The two tests that directly validate the fix:

- **"does NOT wake the coordinator with a narration-only (GAP) report"** (U3) — ✅ passes, `send` not called, progress contains 'GAP'
- **"still wakes the coordinator when the worker delivered findings"** (U3) — ✅ passes, `send` called 1 time

These were the failing tests before the fix; both now pass.

### 3.4 Size Gate
```
node C:\Users\ASUS\AppData\Local\Temp\opencode\size-check.cjs <file>
```
- `worker-findings-kb-store-entry.ts: 93 lines | long fns: none` — ✅ 0 violations

### 3.5 Git Status
```
git status --porcelain -- extension/src/pi-workflow/peer extension/src/pi-workflow/session-host
```
- Only the intended file was modified: `extension/src/pi-workflow/peer/worker-findings-kb-store-entry.ts`
- No files I was instructed to avoid were modified (`peer/citation/**`, `peer/report-block-downgrade.ts`, `peer/worker-read-coverage*`, `peer/report-sanitize*`, `transcript-compaction/**`, `pi-workflow-adapter/**`, `chat-panel/**`)

---

## 4. Mutation Test (as specified)

**If the core change is reverted**, the test `"still wakes the coordinator when the worker delivered findings"` must FAIL:

- **With fix**: `send` called 1 time ✅
- **Without fix** (revert line 87 removal): `send` called 0 times ❌ (the original bug)

This confirms the fix is not just a workaround — it directly addresses the root cause.

---

## 5. Summary

**The fix is a single-line removal** in `worker-findings-kb-store-entry.ts:87` that properly distinguishes between:
- `entry.error` → GAP (no structured finding) → coordinator NOT woken
- `entry.systemCheck` → UNVERIFIED (findings sent but not verified) → coordinator IS woken

**All critical tests pass**, the 6-state status model is preserved, and the root cause is fixed rather than worked around.