# LANE F — Size gate (SA4E-445 Vòng 2) — 2 file vi phạm chuẩn kích thước

> **Đặc tả đóng đính.** SM tự viết (đọc source thật, không tin claim agent).
> Mọi thay đổi phải **behavior-preserving** (KHÔNG đổi ngữ nghĩa).

## 1. Bằng chứng (đo thật, không phải claim)

Tầng 1 full run (`scripts/uat/tier1/verify-tier1.ps1`) → bước **5/10 size gate FAIL**:

```
FAIL src/pi-workflow/pi-workflow-adapter/adapter-session-turns.ts: 595 lines | long fns: maybeAutoDelegate@135 (63 lines), describeWorkspaceShape@206 (29 lines), runTurn@238 (70 lines), <anonymous>@267 (26 lines), trySessionTurn@348 (216 lines)
FAIL src/pi-workflow/pi-workflow-adapter/thinking-budget-cap.ts: 175 lines | long fns: coordinatorLines@76 (21 lines)
--- total files: 70, violations: 2 ---
```

Lệnh đo (PHẢI chạy đúng cách này — script nhận **listfile**, không nhận path đơn):

```powershell
cd extension
node ../scripts/uat/tier1/size-scan.cjs ../documents/SA4E-445/evidence/tier1/touched.txt
```

Chuẩn: **≤ 200 dòng/file**, **≤ 20 dòng logical SLOC/hàm** (đo giữa `{` và `}` — xem `scripts/uat/tier1/size-scan-ts.cjs`).

## 2. Provenance (SM đã truy vết)

| File | Nguồn gốc | Ghi chú |
|---|---|---|
| `thinking-budget-cap.ts` | **Vòng 2 Lane A** (file MỚI, untracked, mtime 12-04 09:59) | vi phạm do Vòng 2 ⇒ **BẮT BUỘC sửa** |
| `adapter-session-turns.ts` | #126 Lane B (mtime 12-04 07:17) | **ĐÃ vi phạm ở HEAD**: `git show HEAD:…` = 359 dòng + 3 hàm dài (runTurn 67, anon 26, trySessionTurn 168) ⇒ vi phạm **pre-existing**, nhưng file vẫn được sửa trong ticket này ⇒ đưa về tuân thủ |

## 3. Phạm vi sở hữu (KHÔNG chạm file ngoài danh sách này)

**Được sửa:**
- `extension/src/pi-workflow/pi-workflow-adapter/thinking-budget-cap.ts`
- `extension/src/pi-workflow/pi-workflow-adapter/adapter-session-turns.ts`

**Được TẠO MỚI** (module tách ra, đặt cùng thư mục `extension/src/pi-workflow/pi-workflow-adapter/`):
- `adapter-auto-delegate.ts`
- `adapter-workspace-shape.ts`
- `adapter-turn-runner.ts`
- `adapter-session-turn-stream.ts`
- (tên khác tùy chọn, nhưng phải ≤200 dòng & mọi hàm ≤20 dòng)

**TUYỆT ĐỐI KHÔNG sửa** file khác. Nếu phát hiện cần sửa file ngoài danh sách ⇒ **DỪNG, báo lại SM**.

## 4. Ràng buộc hành vi (bắt buộc)

1. **KHÔNG đổi ngữ nghĩa** — đây là refactor thuần túy. Chuỗi trả về, thứ tự lời gọi, điều kiện, side-effect phải **giống hệt**.
2. **API của class `AdapterSessionTurns` phải giữ nguyên** — subclass `AdapterLegacyTurns` (`adapter-legacy-turns.ts:19`) gọi:
   - `this.trySessionTurn(state, chatInput, ticketKey, sessionRole, chatTimeoutMs, turnStreamId, originTabId)` (`adapter-legacy-turns.ts:101`)
   - `this.postToolLiveEvent(e)` (`adapter-legacy-turns.ts:147`)
   `invoke()` / `invokeChat()` cũng được gọi từ `chat-panel/message-routing.ts` và test e2e.
   ⇒ Giữ **tên + visibility (`protected`/`public`) + số tham số + kiểu trả về** của các method này.
3. **Test hiện có** gọi `trySessionTurn` qua `Object.create(...)` + override:
   - `pi-workflow-adapter/__tests__/local-provider-routing.test.ts`
   - `pi-workflow-adapter/__tests__/context-overflow-recovery.test.ts`
   ⇒ KHÔNG được đổi tên/thứ tự tham số của `trySessionTurn`.
4. `thinking-budget-cap.ts`: `coordinatorLines(ctx)` trả về **mảng dòng** — thứ tự và nội dung **phải giống byte-for-byte** (bao gồm `WORKER_FINDINGS_CITATION_CONTRACT` và `STRICT_GROUNDING_RULE`).

## 5. Cách sửa đề xuất

### 5.1 `thinking-budget-cap.ts` (dễ)
`coordinatorLines` thân hàm = **21 dòng** (giới hạn 20) ⇒ chỉ cần **rút 1 dòng ra**:
- Ví dụ: đưa 2 nhánh `if (ctx.recallExhausted) …` / `if (ctx.groundedFindings?.trim()) …` vào một hàm helper
  `appendGroundedLines(lines, ctx)` (helper mới ≤20 dòng) — hoặc bất kỳ cách nào giữ **đúng** output.
- **Bắt buộc:** `lines.length` và từng phần tử **không đổi** (thêm assertion trong test nếu muốn).

### 5.2 `adapter-session-turns.ts` (khó)
Target: file ≤200 dòng, **mọi** hàm ≤20 dòng logical SLOC.

Đề xuất **composition** (an toàn hơn mixin với class hierarchy `AdapterSessionTurns extends AdapterCore`):

1. `adapter-workspace-shape.ts` — chuyển `describeWorkspaceShape()` ra hàm độc lập
   `describeWorkspaceShape(workspaceRoot: string): string`. Vì hàm gọi `require('node:fs')`/`require('node:path')` **bên trong** method ⇒ khi tách ra vẫn giữ `require` bên trong hàm mới (giữ nguyên hành vi).
2. `adapter-auto-delegate.ts` — chuyển `maybeAutoDelegate()` ra hàm độc lập với **context tường minh**:
   ```ts
   export interface AutoDelegateCtx {
     mcpBridge: unknown; llmProvider: unknown; workspaceRoot: string;
     getDetectedContextWindow(): number; autoDelegatedTabs: Set<string>;
     emitPlan(t: string): void; onEvent(msg: unknown): void;
   }
   export async function maybeAutoDelegate(ctx: AutoDelegateCtx, tabId: string, chatInput: string, streamId: string): Promise<string | undefined>
   ```
   ⇒ method trong class gọi lại hàm này (wrapper ≤20 dòng).
3. `adapter-turn-runner.ts` — tách thân `runTurn` (70 dòng) thành các hàm nhỏ **cùng module** (mỗi ≤20 dòng), ví dụ:
   - `buildTurnRunner(...)` / `handleCancelled(err, onEvent, tabId)` / `clearTurnState(...)`.
   ⇒ Method `runTurn` trong class chỉ còn **skeleton** gọi các hàm này.
4. `adapter-session-turn-stream.ts` — tách `trySessionTurn` (216 dòng) thành **nhiều hàm ≤20 dòng** cùng module, dùng context tường minh
   (`store`, `streamHandler`, `engineLifecycle`, `secrets`, `workspaceRoot`, `mcpBridge`, `onEvent`, `getDetectedContextWindow`, `detectContextWindowEarly`, `activeAgents`, `pendingTurnImages`…).
   ⇒ Method `trySessionTurn` trong class giữ **đúng chữ ký** và gọi hàm đã tách.
5. `<anonymous>@267` (26 dòng) — callback `.then(() => {…})` bên trong `runTurn` ⇒ tách thành hàm có tên.

**Bắt buộc:** sau khi tách, **KHÔNG** để lại class nào >200 dòng và **KHÔNG** hàm nào >20 dòng.

## 6. Cổng nghiệm thu (SM sẽ chạy lại — bạn cũng phải tự chạy)

```powershell
cd extension
npx tsc -p ./ --noEmit                                  # 0 lỗi
npx vitest run src/pi-workflow/pi-workflow-adapter/__tests__/local-provider-routing.test.ts `
            src/pi-workflow/pi-workflow-adapter/__tests__/context-overflow-recovery.test.ts `
            src/pi-workflow/__tests__/pi-workflow-adapter.e2e.test.ts   # PASS
node ../scripts/uat/tier1/size-scan.cjs ../documents/SA4E-445/evidence/tier1/touched.txt  # violations: 0
```

Ngoài ra SM sẽ chạy **full vitest** (719 file / 5.603 test) ⇒ **KHÔNG được làm hỏng test nào**.

## 7. Cấm

- ❌ KHÔNG `git add` / `commit` / `stash` / `reset` / `checkout` / `clean` / `restore` (toàn bộ thay đổi phải **UNCOMMITTED**).
- ❌ KHÔNG sửa `scripts/scorecard/**`, `scripts/uat/tier1/**`, `documents/**` (SM sở hữu).
- ❌ KHÔNG đổi chuỗi trả về / thứ tự side-effect.
- ❌ KHÔNG hạ/skip/xoá test.
