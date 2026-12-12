# Spawn-time Findings Index Seeding (Design for review)

> Trạng thái: **DRAFT — chờ review**. Chưa implement.
> Bối cảnh: qa-agent nhận task "verify findings" nhưng **recall rỗng** — vì recall là
> **session-scoped** (SEC) và index của qa-agent chỉ chứa temp-kb của chính nó.
> Worker bịa 4 KB ids (622271…) → recall báo gap trung thực.
> Nguyên tắc: **Parent Chủ ĐỘNG trao findings cho con tại lúc spawn** (không chéo session).

---

## 1. Vấn đề
- Coordinator C (có findings index F1..Fn) giao task verify cho worker V.
- V không thể recall F* (session-scoped) → không verify được → bịa ids / kết luận rỗng.

## 2. Nguyên tắc thiết kế
1. **KB toàn cục, index per-session** — `mem_get(id)` hoạt động mọi session; chỉ
   index (bảng liệt kê) là per-session. Seeding = sao chép **bảng liệt kê**, không
   re-ingest nội dung.
2. **SEC — delegation tường minh**: parent chỉ seed những entries **nằm trong index
   của chính parent** (parent trao những gì parent sở hữu). Không blanket-copy.
3. **Ít nhất tính ngạc nhiên**: chỉ seed những ids parent **chỉ định** cho task đó
   (`seedFindingIds`), không kế thừa toàn bộ.
4. **Idempotent**: seed 2 lần không nhân đôi entry (dedup theo kbId).
5. **Không đụng recall/session-scoping**: `readWorkerFindingsIndex(sessionId)` giữ nguyên.

---

## 3. Data flow

```
C (index: F1..Fn)  ── peer_spawn_tab(child, task="verify F3,F7", seedFindingIds=[F3,F7])
     │
     ├─ registerSpawnedTab(child)                       (đã có)
     ├─ seedChildIndex(C, child, [F3,F7], root)         (MỚI)
     │    └─ copy index entries F3,F7 (từ index C) → index(child)
     ├─ bus.send(C, child, task)                        (đã có)
     ▼
   child: worker_findings_recall(F3) → OK (index(child) có F3)
   child: verify → báo về C
```

Chain ngược (đã có, giữ nguyên): child xong → `storeWorkerFindings(callerTabId=C, …)`
→ findings của child vào index C → C recall được.

---

## 4. API

### 4.1 `findings-seed.ts` (mới)
```ts
/**
 * Copy index entries (kbId + metadata) từ index của parent sang index của child.
 * SEC: chỉ những kbId CÓ TRONG index(parent) được seed — parent không thể trao
 * thứ parent không có. Dedup theo kbId. Trả về danh sách đã seed + bị bỏ qua.
 */
export function seedChildIndex(
  parentSessionId: string,
  childSessionId: string,
  kbIds: number[],
  workspaceRoot: string,
): { seeded: number[]; skipped: Array<{ kbId: number; reason: string }> }
```
Logic:
1. `readWorkerFindingsIndex(parentSessionId, root)` → map kbId → entry.
2. Với mỗi id trong `kbIds`:
   - Không có trong index parent → `skipped { reason: 'not in parent index' }` (SEC).
   - Đã có trong index child → `skipped { reason: 'already seeded' }` (idempotent).
   - Còn lại → `appendWorkerFindingsIndex(childSessionId, root, entry)`; `seeded.push(id)`.
3. Không đụng KB backend (entry chỉ là con trỏ kbId + metadata).

### 4.2 Spawn tools (tab-tools.ts) — tham số mới
`peer_spawn_tab` / `peer_spawn_parallel` nhận **`seedFindingIds?: number[]`**:
```ts
if (seedFindingIds?.length) {
  const r = seedChildIndex(callerTabId, spawned.tabId, seedFindingIds, workspaceRoot);
  logger.info('findings seeded to child', { child: spawned.tabId, seeded: r.seeded.length, skipped: r.skipped.length });
}
```
Gọi **SAU** `registerSpawnedTab` (session dir của child sẵn sàng) và **TRƯỚC**
`bus.send(task)` (child recall được từ turn 1).

### 4.3 Tool schema (tools.ts)
Thêm optional param vào schema của `peer_spawn_tab` / `peer_spawn_parallel`:
```ts
seedFindingIds: Type.Optional(Type.Array(Type.Number(), {
  description: 'KB ids from YOUR findings index to seed into the child so it can recall them.'
}))
```

---

## 5. SEC guard (bắt buộc)
| Guard | Nội dung |
|---|---|
| **G1 ownership** | Chỉ seed kbId **có trong index(parent)** — reject 'not in parent index'. |
| **G2 explicit** | Chỉ seed ids nằm trong `seedFindingIds` (tham số tường minh) — không blanket. |
| **G3 read-only pointer** | Entry seed là **con trỏ kbId + metadata** — không copy nội dung findings, không cho child ghi KB. |
| **G4 no reverse** | Child xong → findings child vào index **child**; parent lấy qua `storeWorkerFindings(caller)` (đã có) — không tự động lan ngược. |
| **G5 bounded** | `seedFindingIds` cap (vd ≤ 64 ids) — tránh flood index child. |

---

## 6. Edge cases
| # | Trường hợp | Xử lý |
|---|---|---|
| 6.1 | `seedFindingIds` chứa id không có trong index parent | skipped + reason (SEC G1); log warn. |
| 6.2 | Child đã có kbId đó (spawn lại / 2 lần seed) | skipped 'already seeded' (idempotent). |
| 6.3 | Child không phải spawnedByPeer (top-level) | Vẫn seed được (index per-session, không phụ thuộc spawnedByPeer). |
| 6.4 | `appendWorkerFindingsIndex` throw (disk) | best-effort: log, không fail spawn; child vẫn chạy (recall sẽ báo gap). |
| 6.5 | Child là verifier (isVerifier) | Đúng mục đích chính — verifier recall findings cần verify. |
| 6.6 | Chain: C seed V, V seed cháu | V chỉ seed những gì V có (G1) — chain tự nhiên. |
| 6.7 | Findings > 64 ids | Caller tự chọn những ids liên quan; hoặc spawn nhiều đợt. |

---

## 7. Test plan
| Test | Nội dung |
|---|---|
| `findings-seed.test.ts` | seed copy đúng entry; dedup; id không có trong parent → skipped; bounded. |
| `seed-spawn.test.ts` | peer_spawn_tab với `seedFindingIds` → index child có entries → recall(child) trả về. |
| `seed-sec.test.ts` | id không thuộc parent → KHÔNG seed (G1); không truyền → không seed gì (G2). |
| integration | C spawn verifier với seed → verifier recall được → verify → findings child về index C. |

---

## 8. Câu hỏi chốt (review)
1. Tên tham số `seedFindingIds` (trên `peer_spawn_tab`/`peer_spawn_parallel`) — OK?
2. Cap `seedFindingIds` ≤ 64 — OK?
3. Seed có nên bao gồm **temp-kb digests** của parent (context) hay CHỈ findings/verdicts? (đề xuất: chỉ những id parent chỉ định — mọi loại đều được, parent quyết định).
4. Có cần mirror seed lên **peer_list** (child thấy gì) không? (đề xuất: không — peer_list là peer discovery, khác findings index.)

---

## 9. Tóm tắt 1 câu
Parent **seed đúng những findings nó sở hữu vào index của con tại lúc spawn** (con trỏ kbId, không re-ingest) → verifier recall được → verify → findings chảy ngược về parent qua `storeWorkerFindings(caller)` — SEC giữ nguyên (delegation tường minh), không đụng session-scoping.