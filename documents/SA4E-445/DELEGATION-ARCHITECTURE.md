# Kiến trúc Delegation Đệ quy — Thiết kế chi tiết (SA4E-445)

> **Phiên bản:** 2.1 — Thiết kế toàn vẹn + đánh giá phản biện (xem §11–§13)
> **Cập nhật 2.1 (2026-11-22):** thêm đánh giá kiến trúc (§11), bằng chứng chạy thật (§12), thứ tự ưu tiên mới (§13). P3.5 bị hạ cấp; ngân sách token ở §6 được sửa lại.
> **Mục tiêu:** Parent nhỏ (qwen-text 8960–16K) + nhiều sub-agent hoàn thành task lớn, không đầu hàng.
> **Nguyên lý:** MỌI agent (parent hoặc worker) đều theo quy trình 5 pha đệ quy.

---

## 1. Bối cảnh & Vấn đề

### 1.1 Mô hình hiện tại
- **Parent** = SM/coordinator (qwen-text, cửa sổ 8960–16K).
- **Workers** = dev/qa/sa agents (cũng qwen-text, 8960).
- **Ràng buộc:** mỗi agent chỉ xử lý được ~5K token nội dung thực (static ~2K + task ~1.5K + tool output ~5K).

### 1.2 Các lỗi lặp lại (2 ngày)
| Triệu chứng | Nguyên nhân gốc |
|---|---|
| Workers chết `exceed_context_size_error: 12451 > 8960` | Parent forward **nguyên task**; worker 8960 không fit |
| Workers chết `TOKEN_HEADROOM_REACHED` (70%) | Static quá lớn + tool output tích lũy |
| Verify worker hallucinate | Nhận "findings" rác (trip-marker), không có file:line thật |
| Parent tự explore 245 tool calls | Workers chết → parent gánh → small model thiêu context |
| Không có kế hoạch | Parent không plan, chỉ delegate nguyên yêu cầu |
| Không có song song/tuần tự | Sơ đồ chỉ tuần tự, không phân biệt |

### 1.3 Kết luận
**Không phải bug lẻ** — thiếu **kiến trúc delegation hoàn chỉnh**: planning + token estimation + adaptive re-decomposition + recursion.

---

## 2. Nguyên lý thiết kế

### 2.1 6 nguyên lý
1. **Plan first**: parent (và mọi agent) phải lập kế hoạch TRƯỚC khi delegate.
2. **Token estimation**: ước lượng token của mỗi sub-task; nếu > ngưỡng → split.
3. **Parallel/Sequential**: task độc lập → song song; phụ thuộc → tuần tự.
4. **Workload balancing (parent chạy song song)**: parent ước lượng tổng token → quyết định TỰ LÀM bao nhiêu + GIAO bao nhiêu → parent làm phần của mình ĐỒNG THỜI với workers (không delegate rồi chờ).
5. **Adaptive re-decompose**: worker fail → phân tích lý do → split nhỏ hơn → spawn lại (KHÔNG đầu hàng).
6. **Recursion**: worker cũng là parent → áp dụng cùng quy trình cho worker con.

### 2.2 Điều gì KHÔNG làm
- ❌ Parent làm HẾT task một mình (chỉ nhận 1 phần, phần còn lại giao workers).
- ❌ Parent delegate rồi NGỒI CHỜ (parent phải làm song song phần của mình).
- ❌ Forward nguyên task cho worker.
- ❌ Worker nhận task quá 8960.
- ❌ Worker chết im lặng (phải re-decompose).

---

## 3. Kiến trúc 5 pha (đệ quy + song song parent/worker)

```
┌─────────────────────────────────────────────────────────────────┐
│ BẤT KỲ AGENT NÀO (parent hoặc worker) nhận task                  │
└───────────────────────────┬─────────────────────────────────────┘
                            ▼
┌─── PHASE 1: PLAN ──────────────────────────────────────────────┐
│ 1. Decompose theo code area (backend/src, extension/src, ...)    │
│ 2. Gán parallel/sequential                                       │
│ 3. Vẽ sơ đồ activity (ASCII) có lane song song/tuần tự          │
└───────────────────────────┬─────────────────────────────────────┘
                            ▼
┌─── PHASE 2: ESTIMATE + BALANCE ────────────────────────────────┐
│ 1. Ước lượng token mỗi sub-task + tổng task                      │
│ 2. Nếu > 80% × 8960 → SPLIT (theo subdir) → quay lại Phase 1   │
│ 3. WORKLOAD BALANCING: quyết định parent TỰ LÀM bao nhiêu +    │
│    GIAO bao nhiêu (để tối ưu thời gian)                         │
└───────────────────────────┬─────────────────────────────────────┘
                            ▼
┌─── PHASE 3: EXECUTE (SONG SONG parent + workers) ──────────────┐
│ ┌─ Parent ──────────────┐  ┌─ Workers (async) ──────────────┐  │
│ │ Làm scope của mình    │  │ worker-1 → scope A             │  │
│ │ (read_code_block,     │  │ worker-2 → scope B             │  │
│ │  grep) ĐỒNG THỜI      │  │ worker-3 → scope C             │  │
│ └───────────────────────┘  └────────────────────────────────┘  │
│         │                          │                            │
│         └────── PARALLEL ──────────┘                            │
│                    │ (gộp kết quả)                              │
└───────────────────────────┬─────────────────────────────────────┘
                            ▼
┌─── PHASE 4: RE-DECOMPOSE (adaptive) ───────────────────────────┐
│ Worker fail → phân tích error → split nhỏ hơn → spawn lại        │
│ (đệ quy: worker con cũng theo 5 pha, tối đa peer.maxDepth)      │
└───────────────────────────┬─────────────────────────────────────┘
                            ▼
┌─── PHASE 5: VERIFY + SYNTHESIZE ───────────────────────────────┐
│ Verifier re-check [CONFIRMED]/[REFUTED] → tổng hợp               │
│ (gộp: parent findings + worker findings)                        │
└─────────────────────────────────────────────────────────────────┘
```

---

## 4. Chi tiết từng pha

### 4.1 PHASE 1 — Plan

**Decompose:** chia project thành code area (từ `decomposeScopes`):
- Loại trừ `node_modules`, `.git`, `dist`, `documents`, `tests`...
- Mỗi code root = 1 scope (vd `backend/src`, `extension/src`).

**Parallel vs Sequential:**
- **Song song** (độc lập): các area không phụ thuộc → spawn cùng lúc.
- **Tuần tự** (phụ thuộc): sub-task cần kết quả sub-task khác.

**Sơ đồ activity (ASCII) — có lane song song:**
```
=== DELEGATION PLAN ===
Task: review project tìm lỗi

  [SONG SONG — spawn cùng lúc]
  ┌──────────────────────────────────────────────┐
  │ dev-agent → backend/src                      │
  │ qa-agent  → extension/src                    │
  │ sa-agent  → shared                           │
  └──────────────────────────────────────────────┘
                    │ (chờ TẤT CẢ)
                    ▼
  [TUẦN TỰ — sau khi có kết quả]
  ┌──────────────────────────────────────────────┐
  │ Synthesize findings                          │
  └──────────────────────────────────────────────┘
```

### 4.2 PHASE 2 — Estimate (token estimation)

**Công thức:**
```
estimatedTokens = STATIC_OVERHEAD(2000) + TASK_OVERHEAD(1500) + Σ(file_size / 4)
```

**Ngưỡng split:**
```
if estimatedTokens > 8960 × 0.8 (= 7168):
    split scope theo subdir → spawn nhiều worker con
```

**Triển khai (`delegation-estimate.ts`):**
- `listCodeFiles(abs)`: liệt kê file code (bounded 300).
- `estimateScopeTokens(workspaceRoot, scope)`: ước lượng token.
- `isScopeTooBig(workspaceRoot, scope)`: so với ngưỡng.
- `splitScope(workspaceRoot, scope)`: split theo subdir.
- `isTaskTooBig(workspaceRoot, task)`: trích scope từ task → estimate → quyết định.

### 4.3 PHASE 3 — Execute (song song / tuần tự)

- **Song song:** `peer_spawn_parallel` với nhiều worker độc lập (async).
- **Tuần tự:** spawn worker → chờ → spawn worker phụ thuộc.
- Mỗi worker: scope hẹp (1-3 file) + "tối đa 3 findings" + tool strategy (code_search + read_code_block).

### 4.4 PHASE 4 — Re-decompose (adaptive)

Khi worker fail:
1. **Phân tích error:**
   - `exceed_context_size_error` → scope quá lớn → split nhỏ hơn.
   - `TOKEN_HEADROOM` → tool output nhiều → giảm số file.
   - `REPETITIVE` → sai tool → đổi strategy.
2. **Split scope** → spawn lại (fresh worker).
3. **Tối đa 3 vòng** (MAX_DELEGATION_ROUNDS) → nếu vẫn fail → báo gap trung thực.

### 4.5 PHASE 5 — Verify + Synthesize

- **Verifier:** fresh agent re-read `file:line` → `[CONFIRMED]`/`[REFUTED]`/`[CORRECTED]`.
- **Parent tổng hợp:** verified findings + gaps + next steps.
- Parent KHÔNG tự explore — nhưng KHÔNG chỉ chờ: parent đã làm song song phần của mình ở Phase 3.

### 4.6 PHASE 3 (chi tiết) — Workload Balancing + Parallel Parent Execution

> ⛔ **HẠ CẤP / KHUYẾN NGHỊ BỎ (v2.1).** Phiên chạy 2026-11-22 cho thấy phần "parent tự làm ~30%" gây hại:
> parent được giao `backend/src/data` (1 file JSON, giá trị thấp), tự grep `*.kt`, dính `REPETITIVE_EMPTY_SEARCH`, rồi viết kết luận sai
> ("JSON không được tham chiếu" trong khi `engine/indexer/project-type/seed.ts:14` có đọc). Mâu thuẫn với nguyên lý "parent nhỏ chỉ plan + delegate + synthesize"
> (§10). Parent nhận kết quả worker + tự khám phá sẽ chạm ngưỡng 70% sớm hơn. Mục này giữ lại để tham khảo; **không triển khai P3.5** trừ khi
> parent chỉ nhận phần rất nhỏ, chỉ đọc, và có ngân sách token riêng.
> Ví dụ bên dưới cũng không nhất quán (8K + 15K = 23K trên tổng 40K, không nói quyết định giao 17K còn lại).

**Vấn đề:** Parent delegate rồi NGỒI CHỜ = lãng phí thời gian. Parent phải **cùng làm** với workers.

**Workload Balancing (dựa trên token estimation):**

```
T_total   = estimateScopeTokens(workspaceRoot, '.')        # tổng token của task
T_parent  = nCtx - static(2K) - reserve(2K) - safety       # sức chứa của parent
T_worker  = 8960 - static(2K) - task(1.5K)                 # ~5K / worker

# Parent nhận 1 phần vừa sức (tối đa ~30% tổng, để không thiêu context)
parentShare = min(T_total * 0.30, T_parent)

# Phần còn lại giao workers
remaining   = T_total - parentShare
numWorkers  = ceil(remaining / T_worker)

# Gán scope:
# - Parent: scope ƯU TIÊN CAO NHẤT (vd auth/security — rủi ro nhất)
# - Workers: các scope còn lại
```

**Parallel Execution (parent chạy song song workers):**

```
1. Parent spawn workers (async:true) — KHÔNG chờ.
2. Parent LÀM scope của mình NGAY (read_code_block + grep) — trong khi workers chạy.
3. Workers chạy song song (mỗi worker 1 scope).
4. Khi TẤT CẢ xong (parent + workers) → gộp kết quả.
```

**Ví dụ cụ thể:**
```
Task: "review project tìm lỗi" (T_total = 40K tokens)

Parent (sức chứa ~10K):
  - Nhận auth/security (T_parent = 8K) → TỰ LÀM
Workers (mỗi worker ~5K):
  - worker-1 (dev) → backend/src/rag (5K)
  - worker-2 (qa)  → extension/src/config (5K)
  - worker-3 (sa)  → backend/src/engine (5K)

→ Parent làm auth/security ĐỒNG THỜI workers làm rag/config/engine.
→ Tổng: 8K (parent) + 15K (workers) = 23K (còn 17K giao thêm nếu cần).
→ Thời gian = max(parent, workers) thay vì parent + workers (nhanh hơn ~2x).
```

**Vì sao tối ưu thời gian:**
- Tuần tự (delegate rồi chờ): `T = T_parent + T_workers`.
- Song song (parent + workers): `T = max(T_parent, T_workers)`.
- Với 4 workers chạy song song, thời gian giảm ~4x.

**Triển khai:**
- `resolveWorkloadBalance(totalTokens, parentCapacity, workerCapacity)` → `{ parentScope, workerScopes }`.
- Parent spawn workers async → làm scope của mình → merge.
- `peer_spawn_parallel(async:true)` cho workers; parent tiếp tục turn của mình.

---

## 5. Đệ quy (worker = parent)

### 5.1 Nguyên lý
- **Mọi agent** (parent hoặc worker) đều chạy 5 pha.
- Worker nhận task → Phase 2 estimate → nếu fit → execute; nếu không → Phase 1 plan → spawn worker con.

### 5.2 Cơ chế
- `peer.maxDepth` (Settings, default 3): giới hạn độ sâu đệ quy.
- Worker giữ peer tools khi `depth < maxDepth` (spawn được worker con).
- `autoDelegatedTabs` set: mỗi tab chỉ auto-delegate 1 lần/turn.

### 5.3 Ví dụ đệ quy
```
SM (depth 0) → plan → spawn dev (depth 1, scope backend/src)
  dev (depth 1) → estimate: backend/src quá lớn → plan → spawn dev (depth 2, scope backend/src/rag)
    dev (depth 2) → estimate: backend/src/rag fit → execute → findings
  dev (depth 1) → tổng hợp findings từ depth 2
SM → tổng hợp findings từ dev
```

### 5.4 Vì sao đệ quy quan trọng
- Không agent nào nhận task quá lớn.
- Task lớn được chia đệ quy đến khi fit.
- Mỗi agent chỉ làm 1 phần nhỏ, hoàn thành.

---

## 6. Xử lý ràng buộc 8960

| Thành phần | Token | Cách giảm |
|---|---|---|
| Static host | ~2K | skeleton=0 (đã fix), ctxFiles slice |
| Task prompt | ~1.5K | scope hẹp + prompt ngắn |
| Tool output | ~5K | find limit 200, read_code_block (line range) |
| Reserve output | ~2K | giữ |
| **Tổng** | **~10.5K** | **KHÔNG vừa 8960** (bảng cũ ghi ~8.9K là cộng sai) |

> ⚠️ **Sửa (v2.1):** 2K + 1.5K + 5K + 2K = 10.5K, không phải 8.9K. Bảng này chỉ đúng với cửa sổ ≥ ~11K, hoặc phải giảm tool output xuống ~3.4K.
> Cửa sổ KHÔNG được viết cứng: phiên 2026-11-21/22 chạy `n_ctx = 16384` (`staticBudget=9117`), không phải 8960. Ngưỡng split (7168) và "~5K/worker" phải tính từ `nCtx` đọc lúc chạy.
> Phần static thực đo (log 2026-11-22, coordinator): `runtimeStatic=2322` (ctxFiles 1468, engine 67, wsPrompt 612, skeleton 0). Trước các bản sửa preflight, worker có `project_context` ~10K + tool schema ~6K → 18.5K > 16384.

→ Worker chỉ nhận **1-3 file** → mục tiêu fit cửa sổ; phải đo lại bằng log thật, không dùng ước lượng.

---

## 7. File-by-file implementation

| File | Vai trò | Trạng thái |
|---|---|---|
| `peer/delegation-scopes.ts` | `decomposeScopes` (multi-pass ≤8 scope) + `buildDelegationPlan` | ✅ |
| `peer/delegation-estimate.ts` | `estimateScopeTokens` + `isTaskTooBig` + `splitScope` (subdir → file → **line-range**) | ✅ |
| `peer/delegation-budget.ts` | Ngân sách toàn cục: 24 worker/phiên, 4 đồng thời, 400K token/phiên | ✅ |
| `peer/delegation-rounds.ts` | `buildInitialSpecs` (scopes, cycle roles) | ✅ |
| `peer/auto-delegate.ts` | plan + ASCII diagram + spawn (worker review = `readOnly`) | ✅ |
| `peer/tab-tools.ts` | admission theo ngân sách + `sequential` + `readOnly` + ghi token worker | ✅ |
| `peer/approval.ts` | `READ_ONLY_PEER_TOOLS` auto-approve (peer_list/peer_status) | ✅ |
| `session-host/delegation-nudge.ts` | PLANNING NUDGE (plan first) | ✅ |
| `adapter-session-turns.ts` | `isTaskTooBig` gate (recursive) | ✅ |
| `peer/worker-work-loop.ts` | bounded continuation loop | ✅ |
| `peer/findings-directive.ts` | verify directive | ✅ |
| `peer/session-gateway.ts` | nCtx learning + self-heal | ✅ |
| `session-host/create-host.ts` | lean host (skeleton=0, persona=0) | ✅ |
| `session-host/gate-context-files.ts` | **view của context cho budget gate** (base agents file đo dạng đã cap) | ✅ |
| `session-host/loadout.ts` | loadout read-only cho worker review (cắt write/edit/shell) | ✅ |
| `session-host/repetitive-tool-call-guard.ts` | S3 re-arm sau CHECKPOINT trip; doom-loop = hard stop | ✅ |
| `session-host/turn-tool-digest.ts` | harvest evidence từ `read`/`grep`/`ls` | ✅ |
| `transcript-compaction/evidence-compactor.ts` | eviction budget-aware (bảo vệ read gần nhất theo ngân sách 30%) | ✅ |
| `pi-agent/context-budget-resolver.ts` | worker dùng window registry (model đã biết) + self-heal `learnNCtx` | ✅ |
| `peer/delegation-balance.ts` (mới) | `resolveWorkloadBalance` — parent tự làm 1 phần + spawn workers phần còn lại | ⛔ DEMOTED (code còn, không khuyến nghị dùng — §4.6, §11) |

---

## 8. Roadmap

| Phase | Việc | Trạng thái |
|---|---|---|
| **P1** | Plan + sơ đồ ASCII song song/tuần tự | ✅ |
| **P2** | Token estimation + auto-split (+ ngân sách toàn cục, eviction budget-aware) | ✅ |
| **P3** | Execute song song/tuần tự | ✅ (`sequential=true`: blocking concurrency=1; async: mỗi worker chỉ dispatch sau khi worker trước kết thúc) |
| **P3.5** | ~~Workload balancing + parent chạy song song workers~~ | ⛔ khuyến nghị bỏ (xem §4.6, §11) |
| **P4** | Adaptive re-decompose theo token | ✅ (subdir → file → line-range `path#L1-366`; chunk size suy ra từ budget) |
| **P5** | Verify + synthesize | ✅ |
| **P6** | Recursion (worker = parent) | ✅ (peer tools theo depth; `isTaskTooBig` chặn task quá lớn) |

**Ưu tiên tiếp (còn lại):**
1. **Kịch bản e2e 16K**: build lại VSIX → reload cửa sổ → task lớn, 1 worker chết giữa chừng → phải ra **báo cáo cuối** thật.
2. P3: kiểm tra `sequential` trên webview thật (đã có test).
3. P6: worker auto-delegate trên multi-vòng (đã có rounds + `isTaskTooBig`).

---

## 9. Definition of Done

- [x] Parent KHÔNG forward nguyên task (decompose scopes).
- [x] Token estimation + auto-split (P2).
- [x] Sơ đồ ASCII song song/tuần tự (P1).
- [x] Worker lean (skeleton=0, persona=0) → fit 8960.
- [x] nCtx learning + self-heal.
- [x] Verify directive (delegation, không tự explore).
- [x] Recursion gate (isTaskTooBig cho worker).
- [ ] ~~P3.5~~ (bỏ/hạ cấp, xem §11).
- [x] P4: re-decompose theo token (kể cả file đơn lẻ quá lớn → line-range).
- [x] P3: sequential execution (`peer_spawn_parallel.sequential=true`).
- [x] Ngân sách toàn cục: tổng số worker (24), số worker đồng thời (4), tổng token mỗi phiên (400K).
- [x] Worker không có findings → trạng thái `gap`, không phải `succeeded`.
- [x] Worker review chỉ đọc (loadout cắt write/edit/shell; `readOnly=true` cho auto-delegate).
- [x] Cổng phê duyệt: tool chỉ đọc (peer_list/peer_status) không bị chặn ở lượt peer.
- [x] Eviction không bỏ kết quả đọc gần nhất (bảo vệ theo ngân sách 30% history budget).
- [x] S3 hard-stop: re-arm sau CHECKPOINT trip, doom-loop vẫn hard stop, prose không trip headroom.
- [ ] Kịch bản đầu cuối trên 16K: task lớn, có worker chết giữa chừng, phải ra báo cáo cuối (cần build + UAT webview/LM Studio).

---

## 10. Kết luận

- **Không fix bug lẻ tẻ** → kiến trúc 5 pha đệ quy.
- **Mấu chốt:** token estimation (P2) + recursion (P6) — worker không bao giờ nhận task quá lớn, và nếu fail thì split nhỏ hơn.
- **Parent nhỏ** chỉ plan + delegate + synthesize, KHÔNG explore.
- **Mọi agent** (parent/worker) đều theo 5 pha → task lớn hoàn thành qua nhiều tầng.
---

## 11. Đánh giá phản biện kiến trúc (v2.1)

Hướng đi đúng: thiếu kế hoạch + ước lượng token + giao việc theo scope hẹp, không phải bug lẻ. Các điểm cần xử lý trước khi mở rộng đệ quy:

| # | Vấn đề | Hệ quả | Hướng xử lý |
|---|---|---|---|
| 1 | Cửa sổ viết cứng 8960 | Thực tế `n_ctx=16384`; ngưỡng 7168 và "~5K/worker" sai | Đọc `nCtx` lúc chạy, tính ngưỡng từ đó |
| 2 | Bảng §6 cộng sai (10.5K, không phải 8.9K) | Worker vẫn có thể tràn | Đã sửa §6; đo lại bằng log |
| 3 | `file_size/4` là cận dưới | Bỏ qua đọc lặp, output grep/find, thinking | Thêm hệ số an toàn hoặc dùng token thực đo ở lượt trước |
| 4 | P3.5 mâu thuẫn "parent không explore" | Parent thiêu context, kết luận sai | Bỏ/hạ cấp (§4.6) |
| 5 | Chưa có ngân sách toàn cục | Độ sâu 3 × số worker/tầng × 3 vòng re-decompose có thể rất lớn; LM Studio cục bộ thường tuần tự nên song song không nhanh hơn | Giới hạn tổng worker, worker đồng thời, tổng token/phiên |
| 6 | Tổng hợp chưa rõ | Findings trùng; nhiều worker trả cùng lúc có thể vượt context parent; verifier cũng bị 8960 | Worker trả tóm tắt tối đa ~3 findings, chi tiết vào evidence store; parent đọc từ store; giới hạn phạm vi verifier |
| 7 | P4 thiếu điều kiện dừng thực chất | File đơn lẻ quá lớn thì chia theo thư mục vô ích | Chia theo hàm/khoảng dòng, hoặc ghi `gap` |
| 8 | Phụ thuộc hạ tầng chưa ổn định | Đệ quy khuếch đại lỗi: hard-stop sau trip (S3), evidence chỉ ghi stub, spawn lại worker chết ở request đầu | Sửa trước khi mở rộng đệ quy (§13) |
| 9 | Quyền hạn worker | Mỗi tầng có write/edit/shell, bỏ cổng phê duyệt | Worker review chỉ đọc |
| 10 | Mục 7 đánh ✅ nhưng §8 ghi 🟡 | Trạng thái mâu thuẫn; DoD không có test đầu cuối | Thêm kịch bản e2e 16K vào DoD |

Ghi chú: tôi chỉ kiểm tra được rằng các file ở §7 tồn tại; chưa kiểm tra hành vi của từng file.

---

## 12. Bằng chứng chạy thật

### 12.1 Phiên 2026-11-21 17:52 (trước bản sửa preflight)
- Worker dev/qa chết sau ~0,4s: `400 exceed_context_size_error: 18515 > 16384`.
- `project_context` ~35.840 ký tự (~10K token) + tool schema ~6K. Slice theo dòng bảo mật chỉ dùng cho tính ngân sách, không vào prompt thật.
- `curateReason` biến lỗi 665 ký tự thành "details in local log" nên coordinator không biết nguyên nhân.
- `[DELEGATION NUDGE]` bị chèn vào prompt của worker, mâu thuẫn với "EXECUTE NOW".
- `peer_list` liệt kê ~27 tab đã đóng (archived mềm ở webview bị `saveState` đăng ký lại). Đã sửa bằng tombstone + reconcile.

### 12.2 Phiên 2026-11-22 07:39 (sau bản sửa)
Xác nhận bằng `.code-intel/peer-worker-debug.log`:
- Worker 3/3 `stop=stop` (qa 23, dev 25, dev 30 tool call). Không còn tràn context.
- Coordinator `runtimeStatic=2322`.

**Nhưng phiên không ra báo cáo cuối.** Dòng log cuối `00:47:26 … toolCalls=1 stop=toolUse`: lượt coordinator kết thúc ở tool call `peer_status`.

| # | Lỗi | Nguyên nhân (đã đối chiếu code) |
|---|---|---|
| 1 | `peer_status` bị chặn 30s, lượt bị hủy | `peer/approval.ts:63`: mọi tool call của lượt `turnOrigin==='peer'` qua cổng phê duyệt, "no read-only auto-approve" (dòng 4). Không có người duyệt → `PEER_APPROVAL_TIMEOUT_MS` (30s) → từ chối + `terminate:true` |
| 2 | Parent poll lại dù đã có kết quả | Tin nhắn "Workers finished" đã có tóm tắt và lệnh viết báo cáo; không cần `peer_status` |
| 3 | Parent giữ scope kém giá trị | `backend/src/data` (1 file JSON); backend có 20 thư mục con, chỉ phủ `admin`, `bootstrap`, `config` (theo thứ tự chữ cái, không theo rủi ro) |
| 4 | Glob `*.kt` rỗng 3 lần → `REPETITIVE_EMPTY_SEARCH` | `AGENTS.md` ghi backend Kotlin; thực tế `backend/` là TypeScript. Thư mục gốc không có `shared/`/`server/` → `AGENTS.md` có thể lỗi thời, cần kiểm tra cấu trúc thật trước khi sửa |
| 5 | Kết luận sai của parent | "JSON không được tham chiếu" — sai: `engine/indexer/project-type/seed.ts:14` đọc file này |
| 6 | Báo cáo tóm tắt dựa trên tiền đề sai | Prompt tóm tắt nói parent đã chạy "24 bước" tsc/test; export chỉ có 10 tool call, không có tsc/test. Model lặp lại rồi tuyên bố "mất dữ liệu do nén ngữ cảnh" (không có bằng chứng compaction) |
| 7 | Worker "succeeded" dù rỗng | qa bootstrap chỉ đọc đầy đủ 1 file; dev config "không lấy được nội dung"; chỉ dev admin có báo cáo thực chất |
| 8 | Eviction xóa kết quả `read` trước khi dùng | Hai worker mất dữ liệu đọc file (`scratchpad-eviction`) |

### 12.3 Phân tích bên ngoài (`ANALYSIS-20261122-092657.md`)
Đúng: số liệu worker/static, glob `.kt`, `peer_status` timeout. Sai/thiếu:
- Kết luận "mục tiêu chính ĐẠT" sai vì không có báo cáo cuối.
- "Workers có findings thật" quá lời (2/3 là khoảng trống).
- Nguyên nhân `peer_status` đoán sai ("tab đã đóng"); thực tế là cổng phê duyệt. Đề xuất "giảm timeout" chỉ làm chết nhanh hơn.
- Nhầm trip: lượt này là `REPETITIVE_EMPTY_SEARCH`, không phải `TOKEN_HEADROOM`.
- Gán "compaction do pi-ai SDK" không có chứng cứ; bỏ sót tiền đề "24 bước" sai.
- Mâu thuẫn cửa sổ (8960 vs 16384); đề xuất sửa `AGENTS.md` chưa đúng cấu trúc thật.

---

## 13. Thứ tự ưu tiên (v2.1)

| Ưu tiên | Việc | Lý do |
|---|---|---|
| P0 | Tool chỉ đọc (`peer_list`, `peer_status`) đi qua cổng phê duyệt ở lượt peer; bỏ `peer_status` khỏi pool khi tin nhắn đã chứa kết quả | Nguyên nhân phiên không ra báo cáo |
| P0 | Sửa hard-stop sau trip (S3): guard không được vô hiệu sau lần trip đầu; budget lượt tổng hợp | Lỗi chặn từ review đầu |
| P0 | Ghi evidence từ kết quả `read`/`grep`/`ls` thật, không chỉ stub trip | Synthesis không mất phát hiện |
| P1 | Prompt tóm tắt không nêu số bước/hành động export không có | Tránh tiền đề sai |
| P1 | Worker không có findings → `gap`; spawn lại 1 lần với scope nhỏ hơn khi chết ở request đầu | Không gán "succeeded" khi rỗng |
| P1 | Chọn scope theo rủi ro/độ lớn, phủ đủ thư mục chính; bỏ phần parent tự làm | Độ phủ 3/20 là quá thấp |
| P1 | Sửa/cắt `AGENTS.md` cho worker (backend TypeScript) sau khi kiểm tra cấu trúc thật | Tránh glob sai |
| P2 | Chính sách eviction không bỏ kết quả đọc gần nhất khi chưa trích findings | Worker mất dữ liệu |
| P2 | Ngân sách toàn cục (tổng worker, đồng thời, token/phiên) + worker review chỉ đọc | Chặn bùng nổ đệ quy |
| P2 | P4 re-decompose (kể cả file đơn lẻ quá lớn), P3 sequential | Hoàn thiện kiến trúc |
| P3 | Dọn tab idle; kiểm tra báo cáo cuối (không tên/ngày bịa, không ký tự ngoài ngôn ngữ) | Chất lượng đầu ra |

### Đã hoàn thành trong v2.1 (đã có test, chưa kiểm chứng trên webview/LM Studio thật)
- Preflight worker context ≤85% `n_ctx`, slice theo dòng bảo mật cho worker (`session-host/worker-context-preflight.ts`).
- Không chèn DELEGATION NUDGE vào lượt peer.
- PEER_003 mang mã lỗi/số token thật (`exceed_context_size_error: N > M`).
- `peer_list` không còn liệt kê tab đã đóng (tombstone trong registry, reconcile theo `syncPeerTabNames`, `closeSpawnedWorker` luôn deregister).

### Đã hoàn thành trong v21.1 (P0–P4, có test — 2026-11-22)
- **P0** hard-stop S3: `beginBatch()` re-arm sau CHECKPOINT trip (`TOOL_BUDGET`/`TOKEN_HEADROOM`), doom-loop vẫn hard stop, **prose không được trip headroom** (báo cáo cuối không bị abort giữa chừng).
- **P0** harvest evidence từ `read`/`grep`/`ls` (`turn-tool-digest.ts`).
- **P1** summary prompt không còn tiền đề "N bước kiểm tra"; đếm tool call không đếm đôi.
- **P2** eviction budget-aware (`evidence-compactor.ts`): bảo vệ read gần nhất theo **ngân sách** (30% history budget), read mới nhất luôn được giữ.
- **P2** ngân sách toàn cục (`peer/delegation-budget.ts`): 24 worker/phiên, 4 đồng thời, 400K token/phiên; từ chối trả **lý do trung thực** (gap), không im lặng.
- **P2** worker review **chỉ đọc** (`readOnly=true` → loadout cắt write/edit/shell); user spawn `peer_spawn_tab`/`peer_spawn_parallel` vẫn có quyền ghi.
- **P3** `peer_spawn_parallel.sequential=true`: blocking chạy concurrency=1; async mỗi worker chỉ dispatch sau khi worker trước kết thúc.
- **P4** re-decompose theo token: subdir → file → **line-range** (`path#L1-366`); `FILE_CHUNK_LINES` suy ra từ budget nên chunk luôn fit estimator.
- **Gate/budget (root cause 16K)**: `session-host/gate-context-files.ts` — budget gate đo **đúng thứ host sẽ gửi**: *base agents files* (AGENTS.md/CLAUDE.md) đo dạng đã cap, **file context khác đo raw** → fail-safe SA4E-355 (WARN → escalation ladder → REJECT) vẫn sống, còn false-trip 16K (AGENTS.md 7.2K token) biến mất.

### Cần kiểm chứng trước khi đóng
- Build lại VSIX, reload cửa sổ, chạy kịch bản e2e 16K: task lớn, 1 worker chết giữa chừng, phải ra báo cáo cuối.
