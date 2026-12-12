# Worker-as-Coordinator: AwaitingChildren State Machine (Design for review)

> Trạng thái: **DRAFT — chờ review**. Chưa implement.
> Bối cảnh: worker W spawn subagent V (async) rồi **settle trước khi V xong** →
> V về W gây "zombie turn" (W còn sống) hoặc mất (W đã đóng). Root cause: W
- settle trước con. Không reparent lên tổ tiên (C không có context của V).
> Nguyên tắc: **W là coordinator của V → W phải CHỜ con, gom kết quả, rồi mới báo cáo C.**

---

## 1. Vấn đề (2 nhánh, 1 gốc)
- W spawn V async → turn W kết thúc → `setCompleted(W)` → C nhận báo cáo W (thiếu V).
- V xong → `finalizeAsyncWorkers(W)` gửi summary về W (tab-tools:572-574):
  - W còn sống → **turn zombie** (W xử lý lại).
  - W đã đóng → **PEER_001, mất**.
- C không tạo V → không biết tổng hợp V. ⇒ Đưa V về C là sai ngữ nghĩa.

## 2. Nguyên tắc thiết kế
1. **W không settle tới khi mọi con settle** (worker-as-coordinator block on children).
2. **Kết quả V về W** (chỉ W hiểu mục đích V); W lồng vào báo cáo cuối lên C.
3. **Đệ quy**: V lại là coordinator của cháu → V chờ cháu… (theo `MAX_PEER_DEPTH`).
4. **Cancel W = dừng cả nhánh** (cascade cancel con).
5. **Watchdog**: nếu con treo → W bị abort → cascade.

---

## 3. State machine (per task/tab)

### 3.1 Trạng thái task (mở rộng)
```
RUNNING ──turn ends, còn con queued/running──► AWAITING_CHILDREN
   │                                              │
   │ turn ends, hết con                           │ con cuối settle
   ▼                                              ▼
SETTLED(completed)                          CONTINUATION (enqueue summary)
                                               │
                            ┌──────────────────┤
                            │ turn ends, hết con (không spawn thêm)
                            ▼
                     SETTLED(completed)
```

- **RUNNING**: turn đang chạy (như hiện tại).
- **AWAITING_CHILDREN**: turn đã xong, còn con chưa settle; task W **chưa** completed.
- **CONTINUATION**: W chạy turn tiếp với summary của con (để tổng hợp).
- **SETTLED**: completed/failed/cancelled.

### 3.2 Bất biến
- **INV-1** Task W chỉ `setCompleted` khi KHÔNG còn con queued/running.
- **INV-2** Continuation là **self-turn nội bộ** (không phải `peer_send` — tránh PEER_002 self).
- **INV-2a** Continuation task mang `continuationOf = <originalTaskId>`; khi nó settle → complete **originalTaskId** (không tạo task "mới" cho C).
- **INV-3** Cancel W → cascade cancel mọi con (queued + running) → SETTLED(cancelled).
- **INV-4** AWAITING_CHILDREN có watchdog riêng (không để treo vĩnh viễn).
- **INV-5** Đệ quy: mỗi cấp coordinator áp cùng luật (W chờ V, V chờ cháu).

---

## 4. Data model

### 4.1 `worker-children.ts` (mới, per-runtime)
```ts
interface PendingChildren {
  childTaskIds: Set<string>;      // task id của con (queued/running)
  originalTaskId: string;         // task W đang chờ để complete
  awaitingSince: number;          // cho watchdog AWAITING_CHILDREN
}
const pending = new Map<string, PendingChildren>(); // key = parentTabId (W)
```
API:
```ts
registerChildren(parentTabId, originalTaskId, childTaskIds): void
hasPendingChildren(parentTabId): boolean
childSettled(parentTabId, childTaskId): boolean  // true khi con cuối → caller enqueue continuation
clearChildren(parentTabId): void
pendingInfo(parentTabId): PendingChildren | undefined
```

### 4.2 Task (mở rộng `PeerTask` trong types.ts)
```ts
continuationOf?: string;   // task này là continuation của task gốc
internal?: boolean;        // không phải peer_send (bỏ qua self-check/guards)
```

### 4.3 Registry (mở rộng)
```ts
childrenOf(parentTabId: string): PeerRegistryEntry[]  // iterate entries, lọc parentTabId
```
(dùng cho cascade cancel + chẩn đoán).

---

## 5. API / Integration points

### 5.1 `executeSpawnParallel` (tab-tools.ts)
Sau khi `bus.send(caller, child, brief, 'async')` trả `taskId`:
```ts
registerChildren(callerTabId, callerOriginalTaskId, childTaskIds)
```
- `callerOriginalTaskId` = task đang chạy của W (lấy từ `tasks.latestActiveTaskId(C, W)` hoặc truyền vào).
- Nếu spawn **blocking** (không async) → không cần (W đã chờ trong turn).

### 5.2 `finalizeAsyncWorkers` (tab-tools.ts)
Cuối hàm, thay `bus.send(V, W, summary)`:
```ts
if (hasPendingChildren(W)) {
  // con cuối vừa settle → enqueue continuation cho W (KHÔNG phải task mới)
  enqueueContinuation(W, summary, originalTaskId);
} else {
  // W không còn là coordinator (hoặc đã clear) → fallback: gửi V→W như cũ
}
```
`enqueueContinuation` là **method nội bộ của bus** (không qua `assertSendable`/guards):
```ts
bus.enqueueContinuation(tabId, summary, continuationOf): void
// tạo task { fromTabId: tabId, toTabId: tabId, internal: true, continuationOf, message: summary }
// push vào inboundQueues[tabId]; setImmediate(dispatch(tabId))
```

### 5.3 `dispatchPeerTurn` / `runTurn` (dispatch.ts)
Sau `runTurn`, trong `finally` (trước `setCompleted`):
```ts
if (peer.spawnedByPeer && hasPendingChildren(peer.tabId)) {
  tasks.setAwaitingChildren(taskId);   // KHÔNG setCompleted
} else {
  // setCompleted như hiện tại
}
```
- `runTurn` với continuation task: message = summary + directive tổng hợp; kết quả → complete **originalTaskId** (không phải continuation task id).
- `task-manager.setAwaitingChildren(taskId)` — state mới `'running'` + flag, hoặc state riêng.

### 5.4 `closeSpawnedWorker` / `handleTabClosed` (tab-cleanup.ts, bus.ts)
- Trước `deregister(W)`: `childrenOf(W)` → nếu còn con:
  - W cancel → `closeSpawnedWorker(child)` (cascade).
  - (W đóng bình thường chỉ xảy ra sau khi đã SETTLED, không còn con.)
- `clearChildren(W)`.

### 5.5 Watchdog AWAITING_CHILDREN
- Khi vào AWAITING_CHILDREN: `setTimeout(AWAITING_CHILDREN_TIMEOUT_MS)` (vd 20 phút, env override).
- Hết giờ → `failTask(W, WORKER_TIMEOUT/CHILDREN_TIMEOUT)` + cascade cancel con.
- `childSettled` cuối → clearTimeout.

---

## 6. Edge cases
| # | Trường hợp | Xử lý |
|---|---|---|
| 6.1 | Con fail | Vẫn tính là "settled"; summary có dòng FAILED; W tổng hợp bình thường. |
| 6.2 | Con spawn cháu | Đệ quy: W chờ V; V chờ cháu; continuation lan lên. |
| 6.3 | W cancel khi AWAITING | Cascade cancel con; SETTLED(cancelled). |
| 6.4 | Con treo | Watchdog AWAITING → abort W + cascade. |
| 6.5 | W spawn con rồi spawn thêm (nhiều đợt) | `childTaskIds` cộng dồn; chỉ settle khi Set rỗng. |
| 6.6 | Continuation W lại spawn con | Quay lại AWAITING_CHILDREN (vòng lặp có kiểm soát). |
| 6.7 | W không phải worker (top-level) | Không áp (chỉ `spawnedByPeer`). |
| 6.8 | Task gốc đã bị cancel | Continuation không enqueue; clearChildren. |

---

## 7. Test plan
| Test | Nội dung |
|---|---|
| `worker-children.test.ts` | register/has/childSettled/clear; con cuối → true. |
| `dispatch-awaiting.test.ts` | W còn con → KHÔNG setCompleted (task ở awaiting); hết con → continuation → setCompleted. |
| `continuation.test.ts` | enqueueContinuation tạo task internal; runTurn continuation complete originalTaskId. |
| `cascade-cancel.test.ts` | cancel W → con bị closeSpawnedWorker. |
| `awaiting-watchdog.test.ts` | AWAITING quá hạn → failTask + cascade. |
| integration | W spawn V async → W KHÔNG settle → V xong → W tổng hợp → C nhận 1 báo cáo (không zombie). |

---

## 8. Câu hỏi chốt (review)
1. `AWAITING_CHILDREN_TIMEOUT_MS` = 20 phút (env) — OK?
2. Continuation message = summary + directive "tổng hợp báo cáo cuối gồm kết quả con" — OK?
3. `setAwaitingChildren` là state mới hay flag trên `running`? (đề xuất: state mới để `peer_status` rõ).
4. Cascade cancel khi W cancel: cancel cả con **đang chạy** (abort host) — OK?
5. Có cần `childrenOf` cho mục đích khác (peer_list) không?

---

## 9. Tóm tắt 1 câu
W (coordinator) **không settle tới khi con settle**; summary con được bơm thành **continuation self-turn** cho W để W tổng hợp; cancel → cascade; treo → watchdog. Không reparent, không zombie, không mất.