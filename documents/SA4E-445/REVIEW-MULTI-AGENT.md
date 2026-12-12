# SA4E-445 — Code Review: Multi-Agent Swarm, Headless Parallel Execution, Model Capability Router

| | |
|---|---|
| **Ticket** | SA4E-445 |
| **Scope** | Extension `extension\src\` — VSIX 1.55.21 |
| **Loại review** | READ-ONLY — xác minh tính năng + code standards (không sửa code) |
| **Phương pháp** | Đọc code thật + trace wiring (tool đăng ký ở đâu, ai gọi) + chạy unit test + PowerShell hash VSIX |
| **Ngày review** | 2026-11-20 |

---

## 1. Bảng tổng kết verdict

| # | Mục | Verdict | Bằng chứng chính |
|---|-----|---------|------------------|
| 1 | UI Tab Spawning (`peer_spawn_tab` + `peer_close_tab`) | ✅ **Implemented** | `tab-tools.ts:266-295`, đăng ký tại `tools.ts:134-135` |
| 2 | Headless Parallel Swarm (`peer_spawn_parallel`) | ✅ **Implemented** | `tab-tools.ts:317-529`; concurrency 2/5 tại `tab-tools.ts:311-315`; `Promise.allSettled` tại `tab-tools.ts:477`; 46/46 test PASS |
| 3 | Model Capability Router | ✅ **Implemented** | `model-capability-router.ts:8-17` (6 nhóm năng lực), fallback 3 tầng tại `:127-190` |
| 4 | VSIX Packaging 1.55.21 | ✅ **Verified — khớp tuyệt đối** | version = 1.55.21; size = 9.684.344 bytes; SHA256 khớp 100% |
| 5 | Code standards — kích thước file/hàm | ⚠️ **Vi phạm một phần** | 2/6 file vượt 200 dòng (`tab-tools.ts` 529; `session-turn-stream-loop.ts` 298); 9 hàm > 20 dòng |
| 6 | SOLID | ⚠️ **Vi phạm một phần** | `tab-tools.ts` god-file (đa trách nhiệm + DRY violation); `runStreamLoopTurn` god-function 206 dòng |

**Kết luận tổng: Chức năng = IMPLEMENT XONG (4/4 mục A). Standards = CÓ VI PHẠM cần refactor (không blocker chức năng).**

---

## 2. Chi tiết từng mục

### Mục 1 — UI Tab Spawning: ✅ Implemented

**Định nghĩa tool:**

| Tool | Vị trí | Ghi chú |
|------|--------|---------|
| `peer_spawn_tab` | `extension\src\pi-workflow\peer\tab-tools.ts:266-280` (`buildPeerSpawnTabTool`, name tại dòng 268) | Params: `role` (bắt buộc, dòng 29), `title`, `task`, `model`, `requiredCapability`, `async`, `headless` (`SpawnTabParams` dòng 28-41) |
| `peer_close_tab` | `tab-tools.ts:282-295` (`buildPeerCloseTabTool`, name tại dòng 284) | Params: `tabId` (dòng 43-45). Chặn tự đóng chính mình: `tab-tools.ts:251-253` → lỗi `PEER_002` |

**Logic thực thi (đã đọc code thật):**
- `executeSpawnTab` (`tab-tools.ts:173-239`): validate role non-empty → lỗi `PEER_010` (dòng 188-190); resolve model qua `ModelCapabilityRegistry.resolveModel` (dòng 196-200); tạo tab qua `tabManager.createTab` (dòng 205-214); đăng ký registry entry (`registerSpawnedTab`, dòng 216); nếu `headless` → emit `peer:progress` "[⚡ Background Agent running: ...]" (dòng 218-227); dispatch task blocking/async (dòng 228).
- `executeCloseTab` (`tab-tools.ts:241-264`): đóng tab qua `tabManager.closeTab` (dòng 255), `bus.handleTabClosed` (dòng 257), **purge evidence store** giải phóng context (dòng 258), notify (dòng 259).

**Wiring (trace):**
- `extension\src\pi-workflow\peer\tools.ts:129-138` — `buildPeerTools()` ghép cả 3 tool vào mảng 6 peer tools: `buildPeerSpawnTabTool` (dòng 134), `buildPeerCloseTabTool` (dòng 135), `buildPeerSpawnParallelTool` (dòng 136). Comment tại dòng 128: *"registration point: create-host"*.
- `extension\src\pi-workflow\session-host\peer-approval.ts:80` — `buildPeerTools(opts.tabId, bus, opts.tabManager ?? getPeerTabManager())` — điểm gắn tool vào session host của mỗi tab.
- `extension\src\pi-workflow\peer\constants.ts:43-50` — `PEER_TOOL_NAMES` gồm cả `peer_spawn_tab`, `peer_close_tab`, `peer_spawn_parallel`; allowlist loadout tại `session-host/loadout.ts:47-49` tham chiếu đúng danh sách này (SDK pi-coding-agent lọc customTools qua allowlist — comment `constants.ts:35-42`).

**Test:** `peer\__tests__\spawn-close-tools.test.ts` — PASS (chạy thật: 3 file / 46 test pass).

---

### Mục 2 — Headless Parallel Swarm: ✅ Implemented

**Tool `peer_spawn_parallel`:**
- Định nghĩa: `tab-tools.ts:515-529` (`buildPeerSpawnParallelTool`, name tại **dòng 517** — khớp gợi ý ~517 của ticket). Params `SpawnParallelParams` (`tab-tools.ts:47-70`): mảng `workers` (role, task, title, headless, timeoutMs, model, requiredCapability) + `joinStrategy`.
- Validation: workers array rỗng → `PEER_010` tại **dòng 336-338** — khớp gợi ý ~337 của ticket; từng worker thiếu role/task → `PEER_010` (dòng 340-345).

**Các claim của ticket — xác minh từng claim:**

| Claim | Verdict | Bằng chứng |
|-------|---------|-----------|
| `headless: true` mặc định, chạy ngầm không chiếm tab | ✅ | `tab-tools.ts:359` — `const isHeadless = worker.headless !== false; // default true for parallel workers`; không đổi activeTabId (test `peer-parallel.test.ts:62-74`) |
| Concurrency **2 workers cho Local LLM, 5 cho Cloud LLM** | ✅ | `resolveConcurrencyLimit` (`tab-tools.ts:311-315`): `isLocalLlm(...) ? 2 : 5`; giới hạn qua `pLimit(concurrency)` (`tab-tools.ts:351-352`). Nhận diện local: provider `ollama/lmstudio/onnx`, baseUrl `localhost/127.0.0.1`, model chứa `ollama/local` (`tab-tools.ts:297-309`) |
| Mỗi worker **thừa hưởng Context Window riêng**, nhận diện **local 16K** | ✅ | (a) `registerSpawnedTab` đặt `nCtxDetected = local ? 16384 : ctx?.nCtxDetected` (`tab-tools.ts:138-139`); (b) `session-gateway.ts:58-76` — `withProviderContext` fallback `isLocal ? 16384 : undefined` (dòng 63-65), comment dòng 56: *"Enforces local 16,384 token fallback for local LLMs to prevent exceed_context_size_error"*; ngưỡng 16K = `SMALL_CONTEXT_WINDOW_THRESHOLD = 16384` (`pi-agent\model-router.ts:8`) |
| **Lược bỏ công cụ đệ quy** (peer_spawn_tab/parallel/close) cho worker | ✅ | `session-host\loadout.ts:45-49`: khi `isSmallTier || isPeerWorker` → loadout chỉ còn `['peer_list', 'peer_send', 'peer_status']`, loại 3 tool đệ quy; `isPeerWorker` nhận diện tab worker (`loadout.ts:117`) |
| Gom kết quả **`Promise.allSettled`** (zero polling) | ✅ | `tab-tools.ts:477` — `await Promise.allSettled(workerPromises)`; map kết quả rejected thành `ParallelWorkerResult` (dòng 478-490); `joinStrategy` mặc định `'allSettled'` (dòng 492), `'all'` fail-fast → lỗi `PEER_003` (dòng 493-504) |
| Timeout per-worker | ✅ | `Promise.race([sendOp, timeoutPromise])` + clearTimeout (`tab-tools.ts:404-417`) |
| Auto-cleanup headless worker (giải phóng RAM/disk) | ✅ | Reactive Aggregator & cleanup: `tabManager.closeTab` + `bus.handleTabClosed` + `purgeSessionEvidence` + `notifyTabClosed` (`tab-tools.ts:424-432`; nhánh lỗi `:454-462`) |

**Test:** `peer\__tests__\peer-parallel.test.ts` (380 dòng, 12 test case) — PASS. Bao phủ: headless spawn + `peer:progress` (37-60), ConversationManager không đổi activeTab / không bị chặn maxTabs (62-108), validation `PEER_010` (111-148), **concurrency 2 local (151-167) / 5 cloud (169-176) / thực thi thực tế maxActive ≤ 2 (178-207)**, fan-out allSettled + summary (210-254), evidenceIds (256-283), timeout resilience (286-318), joinStrategy `all` (320-344), cleanup 100% (347-378).

---

### Mục 3 — Model Capability Router: ✅ Implemented

File: `extension\src\pi-workflow\peer\model-capability-router.ts` (193 dòng).

| Claim | Verdict | Bằng chứng |
|-------|---------|-----------|
| **6 nhóm năng lực**: vision, code, reasoning, fast, audio, default | ✅ | `ModelCapability` type (`:8`) + `MODEL_CAPABILITIES` const (`:10-17`) — đủ 6 giá trị. Được dùng lại trong schema của cả 2 tool spawn (`tab-tools.ts:35`, `:58`) |
| Pattern matching theo năng lực | ✅ | `CAPABILITY_MARKERS` (`:19-38`): ví dụ `vision` → `vl, vision, 4o, llava, bakllava, moondream, pixtral…`; `code` → `coder, deepseek-coder, codellama…`; `reasoning` → `r1, o1, o3, deepseek-r1, qwq…`; `fast` → `haiku, flash, mini, 7b, 8b, turbo…`; `audio` → `whisper, audio, tts, stt…`. `modelMatchesCapability` (`:40-47`), `detectCapabilities` (`:49-58`) |
| **Fallback 3 tầng**: chỉ định tường minh > khám phá theo năng lực > kế thừa model phiên cha | ✅ | `resolveModel` (`:127-190`): **Rule 1** (dòng 130-138) `explicitModel` — precedence cao nhất, `source: 'explicit'`; **Rule 2** (dòng 140-171) tra `registeredModels` theo capability hoặc quét pool `availableModels`, `source: 'capability'`; **Rule 3** (dòng 173-189) fallback `fallbackModel` (model phiên cha do caller truyền — `tab-tools.ts:195,349`) → `'auto'`, `source: 'fallback'`, kèm `logger.warn` |
| Singleton registry có thể đăng ký model theo capability | ✅ | `ModelCapabilityRegistry` (`:73-191`): `registerCapability`, `setAvailableModels`, `clear`, static accessors (`:82-96`) |

**Wiring:** cả `peer_spawn_tab` (`tab-tools.ts:196-203`) và `peer_spawn_parallel` (`tab-tools.ts:365-372`) đều gọi `ModelCapabilityRegistry.resolveModel` trước khi tạo tab; dòng `tab-tools.ts:201-203/370-372` ưu tiên model khai báo trong agent file khi không chỉ định tường minh.

**Test:** `peer\__tests__\model-capability-router.test.ts` — PASS (gồm test tích hợp với `peer_spawn_tab` và `peer_spawn_parallel`, `:237-379`).

---

### Mục 4 — VSIX Packaging: ✅ Verified — khớp tuyệt đối

Kiểm chứng bằng PowerShell (`Get-Item` + `Get-FileHash -Algorithm SHA256`):

| Hạng mục | Kỳ vọng | Thực tế | Verdict |
|----------|---------|---------|---------|
| File tồn tại | `extension\sdlc-agents-4-enterprise-1.55.21.vsix` | Tồn tại | ✅ |
| Version `extension\package.json` | `1.55.21` | `"version": "1.55.21"` (`package.json:5`) | ✅ |
| Kích thước | ~9.684.344 bytes | **9.684.344 bytes** (khớp chính xác từng byte) | ✅ |
| SHA256 | `417C61CB20923CFC50D329E63E2B8612F4B7BF598DD406620001002BBF81B245` | `417C61CB20923CFC50D329E63E2B8612F4B7BF598DD406620001002BBF81B245` | ✅ **khớp 100%** |

Không có mismatch nào. Ngoài ra vitest runtime in `sdlc-agents-4-enterprise-monorepo@1.55.21` — nhất quán version monorepo.

---

### Mục 5 — Code standards: kích thước file & hàm — ⚠️ Vi phạm một phần

Số dòng đo bằng `(Get-Content file).Count`:

| File | Số dòng | Ngưỡng 200 dòng | Hàm > 20 dòng |
|------|--------:|:---:|---------------|
| `session-host\session-evidence-store.ts` | 150 | ✅ OK | Không có (max 19 — `loadFromDisk` 37-55) |
| `session-host\turn-executor.ts` | 188 | ✅ OK | ❌ 2 hàm: `createSessionPromptTurn` 23-71 (**49 dòng**, chứa nested `runOwnTurn` 34-56 = 23 dòng); `promptSession` 162-188 (**27 dòng**) |
| `peer\tab-tools.ts` | **529** | ❌ **Vượt 329 dòng (2,6x)** | ❌ 4 hàm: `executeSpawnParallel` 317-513 (**197 dòng**); `executeSpawnTab` 173-239 (**67 dòng**); `registerSpawnedTab` 128-154 (27 dòng); `executeCloseTab` 241-264 (24 dòng) |
| `peer\model-capability-router.ts` | 193 | ✅ OK (sát ngưỡng) | ❌ 1 hàm: `resolveModel` 127-190 (**64 dòng**) |
| `pi-workflow-adapter\session-turn-stream-loop.ts` | **298** | ❌ **Vượt 98 dòng (1,5x)** | ❌ 2 hàm: `runStreamLoopTurn` 93-298 (**206 dòng**); `checkBatchBudgetOrHeadroomTrip` 60-91 (32 dòng) |
| `session-host\dynamic-tool-budget.ts` | 161 | ✅ OK | ❌ 1 hàm: `resolveBudgetByNCtx` 40-65 (26 dòng — vượt nhẹ) |

**Danh sách vi phạm cụ thể (10 mục):**

| # | File | Vi phạm | Chi tiết |
|---|------|---------|----------|
| V1 | `peer\tab-tools.ts` | 529 dòng > 200 | God-file, gộp nhiều trách nhiệm (xem mục 6) |
| V2 | `peer\tab-tools.ts:317-513` | `executeSpawnParallel` 197 dòng | ~10x ngưỡng 20 dòng/hàm — vi phạm nặng nhất |
| V3 | `peer\tab-tools.ts:173-239` | `executeSpawnTab` 67 dòng | Gộp validate + resolve model + spawn + register + dispatch |
| V4 | `peer\tab-tools.ts:128-154, 241-264` | `registerSpawnedTab` 27; `executeCloseTab` 24 dòng | Vượt nhẹ |
| V5 | `pi-workflow-adapter\session-turn-stream-loop.ts` | 298 dòng > 200 | 1,5x ngưỡng |
| V6 | `pi-workflow-adapter\session-turn-stream-loop.ts:93-298` | `runStreamLoopTurn` 206 dòng | Vòng `for(;;)` xử lý 7+ luồng logic trong 1 hàm |
| V7 | `peer\model-capability-router.ts:127-190` | `resolveModel` 64 dòng | 3 tầng fallback gộp 1 hàm (có comment Rule 1/2/3 rõ) |
| V8 | `session-host\turn-executor.ts:23-71` | `createSessionPromptTurn` 49 dòng (nested `runOwnTurn` 23) | Factory closure |
| V9 | `session-host\turn-executor.ts:162-188` | `promptSession` 27 dòng | Vượt nhẹ |
| V10 | `session-host\dynamic-tool-budget.ts:40-65` | `resolveBudgetByNCtx` 26 dòng | Vượt nhẹ, lặp pattern tier (nên table-driven) |

---

### Mục 6 — SOLID nhanh — ⚠️ Vi phạm một phần

**Điểm tốt (4/6 file):**
- `session-evidence-store.ts` — ✅ SRP chuẩn: class chỉ quản lý evidence storage; models tách riêng (`session-evidence-types.ts`); purge delegate sang `session-evidence-purge.ts` (dòng 14-17, 144-150). File sạch nhất trong 6 file.
- `dynamic-tool-budget.ts` — ✅ Pure functions + constants xuất riêng (dòng 11-20); trách nhiệm duy nhất là budget/headroom thresholds.
- `turn-executor.ts` — ✅ Khá tốt: đã tách helper (`runChunkedTurn`, `runSingleTurn`, `promptSession`, `subscribeTurnEvents`, `handlePromptAbort`); guards ủy quyền cho `turn-guards.ts`. Trừ factory 49 dòng (V8).
- `model-capability-router.ts` — ✅ SRP rõ (capability matching + resolution), Singleton hợp lý, strategy dễ mở rộng (thêm marker/capability không sửa resolveModel → OCP tốt). Nhược nhỏ: `registerCapabilityModel` (`:102-104`) là alias dư thừa của `registerCapability`.

**Vi phạm:**
- ❌ **`peer\tab-tools.ts` — god-file, vi phạm SRP:** gộp trong 1 file: (1) 3 bộ parameter schema; (2) parse persona từ filesystem (`parsePersonaFromContent:93-110`, `resolveAgentPersona:112-126`); (3) đăng ký registry + nhận diện context (`registerSpawnedTab:128-154`); (4) nhận diện local LLM (`isLocalLlm:297-309`); (5) resolve concurrency; (6) thực thi 3 tool spawn/close/parallel. Nên tách thành `persona-resolver.ts`, `llm-detector.ts`, `spawn-parallel-executor.ts`.
- ❌ **DRY violation #1:** `isLocalLlm` được viết 2 lần gần như giống hệt — `tab-tools.ts:297-309` và `session-gateway.ts:37-49` (cùng 3 rule: provider list, localhost baseUrl, model contains). Sửa 1 chỗ dễ quên chỗ kia.
- ❌ **DRY violation #2:** `isAbortError` lặp lại ở `turn-executor.ts:102-111` và `session-turn-stream-loop.ts:36-45` (logic giống hệt).
- ❌ **`runStreamLoopTurn` — god-function (SRP trong hàm):** 1 vòng `for(;;)` xử lý: token streaming, phát hiện repetition (answer/thinking), thinking-budget, timeout/abort, batch-continuation, synthesis, interrupted-turn recovery (206 dòng, 7+ luồng logic, nhiều biến mutable: `lastRes`, `lastSawToken`, `loopKinds`...). Khó unit-test từng nhánh độc lập.
- ⚠️ **Type-safety lỗ hổng nhỏ:** `registerSpawnedTab` dùng cast `as any` khi gọi `registry.register` (`tab-tools.ts:141-153`) — bỏ qua kiểm tra type của registry entry.

---

## 3. Kết luận

### ✅ Tính năng: IMPLEMENT XONG (4/4)

1. **UI Tab Spawning** — `peer_spawn_tab` + `peer_close_tab` implement đầy đủ, wire đúng từ tool definition → `buildPeerTools` (`tools.ts:129-138`) → `peer-approval.ts:80` (session host) → allowlist `loadout.ts`/`constants.ts:43-50`.
2. **Headless Parallel Swarm** — `peer_spawn_parallel` đầy đủ: headless mặc định true, p-limit concurrency **2 (local) / 5 (cloud)** đúng spec, context window 16K fallback cho local LLM, lược tool đệ quy cho worker, `Promise.allSettled` zero polling, timeout per-worker, auto-cleanup 100%. Test suite 12 case PASS.
3. **Model Capability Router** — đủ 6 nhóm năng lực (vision, code, reasoning, fast, audio, default) + fallback 3 tầng đúng thứ tự ưu tiên (explicit > capability discovery > model phiên cha); được cả 2 tool spawn sử dụng.
4. **VSIX Packaging** — version `1.55.21` khớp; size 9.684.344 bytes khớp chính xác; SHA256 `417C61CB…B245` khớp 100%. Không có mismatch.

**Bằng chứng chạy test:** `npx vitest run` trên 3 file peer test → **3 files / 46 tests passed** (peer-parallel, spawn-close-tools, model-capability-router).

### ⚠️ Code standards: CÓ VI PHẠM (không blocker chức năng)

- **2/6 file vượt ngưỡng 200 dòng:** `peer\tab-tools.ts` (529 dòng — nặng nhất) và `pi-workflow-adapter\session-turn-stream-loop.ts` (298 dòng).
- **9 hàm vượt ngưỡng 20 dòng**, nặng nhất: `executeSpawnParallel` (197 dòng), `runStreamLoopTurn` (206 dòng), `resolveModel` (64 dòng), `executeSpawnTab` (67 dòng).
- **2 DRY violations:** `isLocalLlm` trùng lặp (`tab-tools.ts:297-309` vs `session-gateway.ts:37-49`); `isAbortError` trùng lặp (`turn-executor.ts:102-111` vs `session-turn-stream-loop.ts:36-45`).
- **God-file/god-function:** `tab-tools.ts` gộp ≥ 6 trách nhiệm; `runStreamLoopTurn` gộp ≥ 7 luồng logic trong 1 hàm.

**Khuyến nghị (cho ticket refactor sau — không yêu cầu trong review này):**
1. Tách `tab-tools.ts` thành 3-4 module nhỏ (persona-resolver, llm-detector dùng chung với session-gateway, spawn-parallel-executor, tab-schemas).
2. Tách `runStreamLoopTurn` thành các bước có tên (loop-recovery, batch-advance, thinking-guard) để test độc lập.
3. Hợp nhất `isLocalLlm` và `isAbortError` vào util dùng chung; loại alias dư thừa `registerCapabilityModel`.
4. Bỏ cast `as any` tại `tab-tools.ts:153` bằng cách mở rộng type registry entry.

---
*Review thực hiện bởi DEV-agent (subagent), READ-ONLY — không sửa bất kỳ source code nào; chỉ tạo đúng 1 file báo cáo này.*
