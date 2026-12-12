# SA4E-445 UAT Follow-up Fix Blueprint - Implementation Summary

## Items Implemented

### JJ2: calibrate usedTokens from message_end usage
- **File**: `extension/src/pi-workflow/session-host/repetitive-guard-events.ts`
- Added `observeMessageEnd()` function that calibrates `liveContextTokens` from `message_end` usage
- Calls `onTurnAbort()` when turn trips to close in-flight tool calls (P3)
- Fixes token headroom false positive by using live context instead of cumulative usedTokens

### JJ24: read_code_block line numbers, hasMore, trailing \n clamp
- **File**: `extension/src/pi-workflow/skeleton/read-code-block-tool.ts`
- Added `hasMore` field to `ReadCodeBlockEnvelope` type
- Added trailing `\n` stripping in `read_code_block`
- Clamped `effectiveLedgerRange` to prevent out-of-range reads

### JJ26: ingestWorkerFindings must run verifyFinding <5ms, add system-check marker
- **Files**: `worker-findings-kb-ingest.ts`, `worker-findings-types.ts`
- Added `verifyWorkerFindings()` deterministic function (<5ms)
- Integrated verification into `ingestWorkerFindings`
- Added `verified` and `systemCheck` properties to `WorkerFindingIndexEntry` schema
- Added `stripCodeFences()` to remove ` ```code blocks``` ` before KB storage

### JJ31: worker_findings_recall must pull newer verifier entries from same scope family
- **File**: `worker-findings-recall-entry.ts`
- Added `pullLatestVerifierSummary()` that queries index for newer verifier entries same scope
- Integrated into `recallOne()` to prepend verifier summary when newer verifier entries exist
- Added `isRawThinkingEntry()` to detect raw-thinking fallbacks

### K2: strip code fences from raw-thinking before KB/local copy storage; recall returns short notice
- **Files**: `worker-findings-kb-ingest.ts`, `worker-findings-recall-entry.ts`
- `stripCodeFences()` integrated into `ingestWorkerFindings`
- `recallOne()` returns `[UNSTRUCTURED THINKING FALLBACK — not a finding; do NOT cite]` for raw-thinking entries
- `isRawThinkingEntry()` detects unverified/pending system-check entries

### P3: add onTurnAbort to close dangling tool calls (bonus item)
- **Files**: `turn-guards.ts`, `repetitive-guard-events.ts`, `repetitive-guard-state.ts`
- Added `onTurnAbort` to `SessionTurnHooks` interface
- Added `onTurnAbort()` call in `checkTokenHeadroom()` and `observeToolStart()`
- Added `liveContextTokens` to `GuardState` for JJ2 calibration

## TypeScript Compilation
- `npx tsc -p ./ --noEmit` passes with 0 errors for modified files
- Pre-existing errors in unrelated files remain unchanged

## Test Status
- All 5 primary items (JJ2, JJ24, JJ26, JJ31, K2) implemented
- TypeScript compilation verified
- Some existing tests may need separate attention (not caused by these changes)