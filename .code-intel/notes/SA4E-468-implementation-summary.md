## Implementation Summary — SA4E-468 batch R7 (resolve duplicate-live → backfill `content_hash`)

> **Ghi chú thủ công của index (Step 8.5 fallback):** indexer **KHÔNG cập nhật được** từ phiên DEV này —
> repo **không có** script `npm run index` (root lẫn `backend/package.json` đều không có), và
> `code_index_status(reindex=true)` qua MCP (`.code-intel/settings.json` → `http://127.0.0.1:9183/mcp`,
> PID 20736) **giữ nguyên** trạng thái `State: Indexing...` với số liệu không đổi
> (7.815 files / 31.056 symbols / 37 modules) — full index không hoàn tất trong phiên này.
> Đo được trước khi ghi chú này: `code_file_meta("backend/src/modules/memory/task-queue/backlog-hash-runner.ts")`
> ⇒ `found:false`; `code_file_meta("backend/src/modules/memory/task-queue/dead-letter.ts")` ⇒ `line_count:165`
> trong khi file trên disk là **171** dòng ⇒ **index Còn cũ** ⇒ ghi chú này là kênh thay thế cho các agent khác
> (đúng convention của `.code-intel/notes/SA4E-475-implementation-summary.md`).
> Tóm tắt cho KB: **IMPLEMENTATION_SUMMARY id 658869**, **LESSON_LEARNED id 659068**.

### Vấn đề (đo được, không phải giả định)

Partial unique index `idx_pending_tasks_dedupe`
(`UNIQUE (entry_id, task_type, content_hash) WHERE content_hash <> '' AND status IN ('PENDING','PROCESSING')`)
**bảo vệ KHÔNG có gì**: 100 % live row mang `content_hash = ''` ⇒ index **INERT**, duplicate live row vẫn insert
được mà không có `23505`. Batch R7 đóng đúng lỗ hổng này theo TDD §7.4.

### Implement (2 commit — không amend)

| Commit | Nội dung |
|--------|----------|
| `49718655` | `feat(SA4E-468): R7 batch - resolve duplicate-live rows and backfill content_hash` |
| `9d9d9725` | `fix(SA4E-468): R7 - the probe also proves the colliding INSERT (AC-B.13.3)` |

**Module mới** (`backend/src/modules/memory/task-queue/`, mỗi file ≤ 200 dòng — gate `lint:lines` PASS):

| File | Symbol chính | Trách nhiệm |
|------|--------------|--------------|
| `backlog-hash-types.ts` | `LiveHashRow`, `CanonicalGroup`, `ResolvedDuplicateGroup`, `HardStopGroup`, `SelfResolvingPair`, `DedupeIndexProbe` | kiểu dữ liệu của R7 |
| `backlog-hash-groups.ts` | `groupByCanonicalHash`, `findDuplicateGroups`, `findHardStopGroups`, `pickSurvivor`, `pickMovedRows`, `toResolvedGroup` | grouping CANONICAL + chọn survivor (id nhỏ hơn) |
| `backlog-hash-entry-groups.ts` | `findSelfResolvingPairs`, `countMultiRowEntryGroups` | cặp self-resolving (cùng `entry_id`+`task_type`, hash KHÁC) |
| `backlog-hash-rows.ts` | `selectLiveRows`, `moveDuplicateToFailed`, `backfillContentHash` | SELECT/UPDATE (parameterised, project-scoped WHERE, CASE theo chunk 200) |
| `backlog-hash-tx.ts` | `runInTransaction` | transaction theo engine (PG `transactionAsync` / SQLite BEGIN-COMMIT-ROLLBACK tường minh) |
| `backlog-hash-global.ts` | `countGlobalLiveWithoutHash`, `countLiveWithoutHashByProject`, `countLiveWithoutHashByTaskType`, `countPendingTasks` | context toàn cục (D28) |
| `backlog-hash-errors.ts` | `isUniqueViolation`, `toDuplicateResolutionPending`, `constraintOf`, `driverCodeOf` | map `23505` → `KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING` |
| `backlog-hash-probe.ts` | `probeDedupeIndex` | probe REAL violation — **2 transaction, cả 2 đều rollback**: (1) hash colliding, (2) INSERT colliding (AC-B.13.3) |
| `backlog-hash-analysis.ts` | `analyzeScope`, `countHashableRows`, `resolveLimit` | phân tích scope + global; chọn dòng **an toàn** để ghi hash |
| `backlog-hash-report.ts` | `BacklogHashReport`, `BacklogHashPass` | shape report (giữ nguyên `BacklogDrainReport` của §10.2 + field R7) |
| `backlog-hash-report-builder.ts` | `buildReport` | dựng report (read-only) |
| `backlog-hash-runner.ts` | `planBacklogHash`, `runBacklogHash` | PLAN (read-only) / APPLY (1 transaction nguyên tử) |
| `backend/scripts/kb-backlog/hash-backlog.mjs` | CLI | header → mode → guard → connect → preflight → report JSON |

**Sửa file cũ:** `dead-letter.ts` (thêm rule/action/reason `duplicate_live` ⇒ terminal `dead_letter`),
`backlog-cli-guards.ts` (thêm `BACKLOG_ERROR_CODES.DUPLICATE_RESOLUTION_PENDING`),
`backend/package.json` (**đúng 2 alias** của TDD §7.4.3 K1, `tsx`): `kb:backlog:hash:plan` + `kb:backlog:hash:apply`
(version `1.56.0` không đổi).

### Quy tắc đã implement (TDD §7.4)

- **R7-1** survivor = `id` **nhỏ hơn** (`pickSurvivor`, `backlog-hash-groups.ts:75`).
- **R7-2** dòng còn lại ⇒ `status='FAILED'` + `error_class='duplicate_live'` + `dead_lettered_at=now()` +
  `error` bắt đầu bằng `duplicate_live` + `completed_at=NULL` + `started_at=NULL`
  (`moveDuplicateToFailed`, `backlog-hash-rows.ts:74`).
- **R7-3/R7-4** **không DELETE** — `COUNT(*)` bất biến.
- **R7-5** survivor giữ nguyên `id` + payload, được hash như mọi dòng khác.
- **R7-6** cặp self-resolving **không bị đụng** (`findSelfResolvingPairs`).
- **R7-7** idempotent — pass thứ hai `resolvedDuplicates = 0`.
- **F-m13** group > 2 dòng ⇒ **HARD STOP**: `KB_BACKLOG_DUPLICATE_RESOLUTION_PENDING`, exit 2, rollback cả pass,
  báo id các dòng, **không auto-retry** (`assertNoHardStop`, `backlog-hash-runner.ts:72`).
- **F-m4** `23505` thật ⇒ cùng mã lỗi + rollback — **không nuốt lỗi** (`applyPass`, `backlog-hash-runner.ts:95`).
- **Thứ tự bắt buộc** (resolve → backfill): chỉ dòng mà group canonical còn **đúng 1** dòng live sau khi resolve
  mới được ghi hash ⇒ việc ghi hash **không thể** sinh `23505` (`countHashableRows`, `backlog-hash-analysis.ts:99`).
- **CLI**: PLAN read-only mặc định; APPLY cần mode signal + `KB_BACKLOG_ALLOW_WRITE=1` +
  `KB_BACKLOG_BACKUP_VERIFIED=1` + target allow-list (`sa4e_db_uat`) + `KB_BACKLOG_PROJECT`
  (2 guard được kiểm **trước khi** kết nối DB).

### Bằng chứng UAT (`sa4e_db_uat`, project `22b039993db3`, `TAG_ENRICHMENT,CODE_ENRICHMENT`, PLAN read-only)

| Số đo | PLAN limit=10 | PLAN limit=1000 | Oracle §4 |
|--------|----------------|-----------------|-----------|
| live rows (scope) | 8.715 | 8.715 | 8.715 ✅ |
| canonical groups | 8.666 | 8.666 | 8.666 ✅ |
| duplicate groups / rows | 49 / 98 | 49 / 98 | 49 / 98 ✅ |
| group > 2 dòng | 0 | 0 | 0 ✅ |
| multi-row entry groups (global) | 51 | 51 | 51 ✅ |
| self-resolving (global) | 2 | 2 | 2 ✅ |
| resolvedDuplicates | 10 | **49** | 49 ✅ |
| remainingDuplicateGroups | 39 | 0 | 0 ✅ |
| hashedRows | 8.627 | **8.666** | 8.666 ✅ |
| budgetExhausted / nextAttemptRequired | true / true | false / false | — |
| liveRowsWithoutHash (scope) | 8.715 | 8.715 | 0 **sau** APPLY ✅ |
| global liveRowsWithoutHash | 9.427 | 9.427 | **712** sau APPLY (D28) |
| `COUNT(*)` | 110.590 | 110.590 | 110.590 bất biến ✅ |

**Probe `23505` (rolled back, `KB_BACKLOG_HASH_PROBE=1`):**
`driverCode=23505`, `constraint=idx_pending_tasks_dedupe`,
`message=duplicate key value violates unique constraint "idx_pending_tasks_dedupe"`;
probe INSERT: `insertDriverCode=23505`, `insertConstraint=idx_pending_tasks_dedupe`;
`rowsBefore 110590 == rowsAfter 110590`; `liveWithoutHashBefore 8715 == liveWithoutHashAfter 8715`;
`rolledBack=true` ⇒ **0 write** tồn tại (kiểm chứng lại bằng 1 PLAN read-only sau probe: 8.715 / 9.427 / 110.590 — không đổi).

Transcript: `C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e-468-r7-plan-limit10.txt`,
`…-plan-limit1000.txt`, `…-probe.txt`, `…-post-probe-verify.txt`.

### Test + gate

- 27 file test trong `task-queue/__tests__/` / **199 test PASS** (SQLite in-memory thật + partial unique index thật).
- `npm run build` PASS · `npm run lint:lines --staged` PASS (mọi file ≤ 200 dòng) ·
  `npm run test:unit` ⇒ **601 file PASS / 4.874 test PASS**, **1 file FAIL có sẵn**:
  `src/engine/map/__tests__/repo-map-service.test.ts` (budget wall-clock < 500 ms của SA4E-418, đo được 1.284 ms).
  File đó **không bị batch này sửa** và module `repo-map-rank.ts` **không có import nào** ⇒ không phải regression.

### Sai lệch với TDD v1.2 (SA cần sửa TDD — DEV KHÔNG tự sửa TDD)

1. **D28** — mutation **scope theo project** (D‑SEC‑02): sau batch, `liveRowsWithoutHash` **toàn cục** = **712**
   (244 `VECTOR_EMBEDDING` + 468 dòng 2-type của project khác: `168fda0c9e4c` 404 / `project_id IS NULL` 63 /
   `default` 1), **không phải 244** như TDD §7.4.1 dòng 9 (TDD scope theo task-type trên **mọi** project).
   Report đã mang cả hai mức: `liveRowsWithoutHash` (scope) + `globalLiveRowsWithoutHash` + breakdown theo
   project/task-type ⇒ residual được **giải thích**, không mâu thuẫn.
2. **`KB_BACKLOG_LIMIT`** bound theo **số group duplicate được resolve** mỗi pass (theo yêu cầu SM), không phải
   "số dòng chạm" (TDD §7.4.3) ⇒ report có `limitUnit` + `hashedRows` + `remainingDuplicateGroups` + `budgetExhausted`.
3. **PLAN bắt buộc `KB_BACKLOG_PROJECT`** (TDD §7.4.3 ghi "optional for the PLAN") ⇒ từ chối bằng
   `KB_BACKLOG_PROJECT_REQUIRED`, exit 2.
