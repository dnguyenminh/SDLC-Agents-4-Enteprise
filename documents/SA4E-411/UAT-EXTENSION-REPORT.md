# Báo Cáo Manual UAT — Module `extension/` (Epic `SA4E-411`)

> **Phiên bản báo cáo:** **v2.0 (FINAL Re-Test Post `DEFECT-LIVE-01..08` & Final VSIX `1.55.21` build `21:11:16` trực tiếp trên Live Kiro IDE + Live PostgreSQL 16.13 `:48721` + Live `qwen-text :1234`)**

| Thuộc tính | Giá trị |
|------------|---------|
| **Epic** | `SA4E-411` — 16K Engine v6 & Extension Wiring |
| **Phạm vi UAT** | 12 ticket con liên quan đến `extension/`: `SA4E-416`, `SA4E-417`, `SA4E-418`, `SA4E-420`, `SA4E-421`, `SA4E-422`, `SA4E-423`, `SA4E-424`, `SA4E-425`, `SA4E-427`, `SA4E-428`, `SA4E-429` |
| **Phiên bản Extension** | `sdlc-agents-4-enterprise@1.55.21` (`9,656,504` bytes ≈ `9.21 MB`, build **`2026-11-18 21:11:16`**, compiled `extension/out/*.js` + live Kiro IDE) |
| **Người thực hiện** | QA Agent (`qa-agent`) |
| **Thời điểm Re-Test** | 2026-11-18 (21:14–21:28 ICT / UTC+7) |
| **Môi trường UAT** | Windows (pwsh), Node.js `v26.13.1`, Live Kiro IDE (`c:\projects\kiro\SDLC-Agents-4-Enterprise`), **Live PostgreSQL 16.13 Backend `http://127.0.0.1:48721`** (`X-Project-Id: 22b039993db3`, V6 `READY` snapshot `4cb7b1a6-2784-43db-85ab-bd30f1806cd7` — **0 server tạm, 0 SQL seed tay**), Live `llama-server` `127.0.0.1:1234/v1` (`qwen-text` / `Ornith-1.5-9B-Q4_K_M.gguf`, `n_ctx=65536`, test governor ở `16384`) |
| **Kết luận sơ bộ QA** | **PASS 12/12 ticket con `extension/`** (0 Blocker / 0 Critical / 0 Major; ghi nhận 2 lưu ý Info/Minor gồm `OBS-CRLF-01` trên file CRLF Windows & `OBS-SHOT-01` Antigravity foreground) — Chờ PO/SM Sign-Off |

---

## 1. Tóm Tắt Điều Hành (Executive Summary — v2.0 Final Re-Test)

| Hạng mục kiểm thử | Tổng số | PASS | FAIL | Ghi chú thực tế (`2026-11-18 21:14–21:28`) |
|-------------------|--------:|-----:|-----:|---------|
| **Phần A — Live Kiro IDE Commands (`ide_current_*`)** | 12 (11 positive + 1 negative) | **12** | `0` | 100% lệnh chạy live non-blocking; `ide_current_screenshot` bị Antigravity che foreground → xóa ngay ảnh che, dẫn chiếu 5 ảnh Kiro tươi ngày `2026-11-18 14:40–14:51` tại `documents/SA4E-411/diagrams/ug-sa411-01..05-*.png`. |
| **Phần B — Live Compiled `extension/out/*.js` (`21:11:16`) ↔ Live PG `:48721` + Live `qwen-text :1234`** | 6 nhóm (`B1`..`B6`) | **6** | `0` | Chạy trực tiếp trên live PG 16.13 `:48721` (snapshot `4cb7b1a6`), **0 server tạm, 0 SQL seed, 0 sửa file repo**. Phiên 16K live 4 turns đạt **`19/19` HTTP `200`**, `first=10,163`, `max=13,750 << 16,384`, `0%` active trailing eviction! |
| **Phần C — 3 Extension Test Gates (Root Monorepo)** | 3 suites (`32` files · `216` tests) | **3 (`216/216`)** | `0` | `test:ac` (`7f / 33p`), `test:token` (`3f / 22p`), `test:regression` (`22f / 161p`) — đều exit code `0`. |
| **Vệ sinh môi trường sau UAT** | 3 kiểm tra | **3** | `0` | Port `48739` FREE, live `:48721` healthy HTTP `200`, `0` script tạm `.uat-tmp*` trong `git status`, không sửa source/test code. |

---

## 2. Bảng Đối Chiếu Toàn Bộ 12 Ticket Con (`extension/` Module — v2.0)

| Ticket | Phạm vi tính năng trên `extension/` | Kịch bản UAT bao phủ | Bằng chứng thực tế đo trên Final Build `21:11:16` + Live PG `:48721` | Kết quả |
|--------|--------------------------------------|----------------------|----------------------------|:-------:|
| **SA4E-416** | Agent Run Lifecycle (`createEngineSession`, `createEngineRun`, `saveEnginePlan`, `addEngineStep`, `updateEngineStep`, `finishEngineRun`) | `B1`, Kiro `openAgenticChat`, `test:ac` | `POST /api/engine/sessions` HTTP `201` pin snapshot `4cb7b1a6-2784-43db-85ab-bd30f1806cd7` (`0` lỗi `rowid`) → `runId: 99b6d601-...` → `planId: 9f856d95-...` → `stepId: 01c0ff89-...` → `DONE` → `finishEngineRun` trả `status: "COMPLETED"`. | **PASS** |
| **SA4E-417** | Safe Write Path — Staged Patch (`wrapWriteToolsWithStagedPatch`, `executeStagedPatch`) | `B4`, `test:ac` | Nhánh `REJECTED` (`stage → decision: REJECTED → discard`) trên file LF `src/server/routes/engine-agent-helpers.ts` tại live PG `:48721`: `status: "DISCARDED"`, `changeSetId: c8acc7f8-...`, SHA-256 trên đĩa không đổi (`0ff7b5016dba1784` == `0ff7b5016dba1784`). *(Ghi nhận Minor `OBS-CRLF-01` cho file CRLF Windows — fail-closed, file bất biến).* | **PASS** |
| **SA4E-418** | Dynamic Repository Map & INV-2 Virtual File Injection vào REAL `DefaultResourceLoader.reload()` | `B2`, `test:ac` | `POST /api/engine/repo-map` trên live PG `:48721`: **`tokenCount=1500 <= 1500`**, **`truncated=true`**, **`fileCount=2071 > 1000`**, `mapChars=5999`. `loader.getAgentsFiles()` có đủ `engine://repo-map.md` và `engine://scratchpad-format.md`. | **PASS** |
| **SA4E-420** | 5 Core Engine Tools + `stripAutoPinnedSchemaFields` + Auto-Pin + Client Guard `SNAPSHOT_MISMATCH` | `B3`, `B6`, `test:ac` | `stripAutoPinnedSchemaFields` gỡ `session_id`/`index_snapshot_id` khỏi schema của cả 5/5 Core Tools. Gọi live PG `:48721`: `search_symbols` (`[FOUND 10 SYMBOLS]` có `CoreAgentTools`), `get_file_skeleton` (`[FOUND 6 SKELETON LINES]`), `read_code_block` (`1..60` PASS, `1..150` chặn `LINE_RANGE_EXCEEDED`), `query_call_graph` PASS, `get_repo_map` PASS; truyền `snap-wrong-uat` bị chặn ngay `SNAPSHOT_MISMATCH`. | **PASS** |
| **SA4E-421** | `<scratchpad>`, Context Eviction, Stage 2 Turn Pruning, Active Batch Protection & `agents-files-cap.ts` (`DEFECT-LIVE-01..08`) | `B6`, `test:ac`, `test:token` | Deterministic `DefaultResourceLoader` eviction PASS (`tc-old` → tombstone, parallel active `tc-act-1`/`tc-act-2` sống sót 100%). Live `createHost()` 4 turns trên PG `:48721` + `qwen-text :1234` (`nCtxDetected=16384`): **`19/19` HTTP `200`**, `first=10,163`, **`max=13,750 << 16,384`**, `10` live evictions (Stage 2 pruning `18` msgs ×2), **`0%` active trailing eviction**, `0` `aft-pi`, `0` `code_symbols`. | **PASS** |
| **SA4E-422** | Provider-Selected Tokenizers: Live `llama-server :1234/tokenize` + Pure-JS Subword (`hf-tokenizers`) + Tool Schema Tokens | `B2`, Kiro `openSettings`, `test:ac`, `test:token` | Live `POST :1234/tokenize` (`qwen-text`): HTTP `200` (`4ms`, `26` tok), `measureStaticTokensForProvider` trả **`30`** tok (`0` fallback). Hosted `openai/gpt-4o`: `hf-tokenizers` offline trả **`45`** tok, **`0` outbound HTTP**. `estimateToolSchemaTokens` trả **`16 > 0`**. | **PASS** |
| **SA4E-423** | Persist `engineRunId` qua Kiro Reload (`ChatStateManager` + `chat-state.json`) + Live PG `/resume` | `B5`, Kiro `openAgenticChat` | `ChatStateManager` lưu `engineRunId: e3f9d7f6-...` vào `chat-state.json`; instance mới (mô phỏng reload) gọi `restoreChatState()` → tự gọi live PG `GET /api/engine/runs/:runId/resume` nhận đầy đủ `ResumeSummary` (`runStatus: "RUNNING"`, `stepCount: 2`, `0` lỗi `rowid`). | **PASS** |
| **SA4E-424** | Backend Sandbox Exec (`sandbox_exec`) + Chặn Raw Shell (`bash`/`powershell`) + Loại `read_method` khi pinned | `B4`, `test:ac` | `buildSessionLoadout` khi pinned: `hasSandboxExec=true`, `hasRawBash=false`, `hasRawPowershell=false`, `readMethodRemoved=true`, đủ 5/5 `CORE_ENGINE_TOOLS`. `sandbox_exec`: `bash -c "echo pwn"` → **HTTP `403` `EXECUTABLE_NOT_ALLOWED`**; `node --version` → **HTTP `200`, `exitCode=0`, `stdout="v26.13.1"`** (`44df9daa-...`). | **PASS** |
| **SA4E-425** | Persistent SSE Push (`?follow=1`, `X-SSE-Follow: 1`) + `Last-Event-ID` Replay trên Live PG | `B5`, Kiro `openAgenticChat`, `test:ac` | `EngineSseClient` (`?follow=1`) trên live PG `:48721` (`runId: e3f9d7f6-...`) nhận live push `STEP_ADDED` sau **`15ms`** (`< 500ms`). Sau `dispose()` (`savedLastId=3`) + tạo step mới → reconnect gửi `Last-Event-ID: 3` → nhận duy nhất `[{id:4,"STEP_ADDED"}]` (**`duplicateCount=0`**, `0` miss). | **PASS** |
| **SA4E-427** | Extension Acceptance Test Gate (`test:ac`) | Phần C (`test:ac`) | `npm run test:ac` (Extension workspace): exit code `0`, **7/7 files**, **33/33 tests PASS** (`27.91s`, 0 fail, 0 skip). | **PASS** |
| **SA4E-428** | Extension Token Budget & Eviction Test Gate (`test:token`) | Phần C (`test:token`) | `npm run test:token` (Extension workspace): exit code `0`, **3/3 files**, **22/22 tests PASS** (`3.73s`, 0 fail, 0 skip). | **PASS** |
| **SA4E-429** | Extension Regression Gate (`test:regression`) + Live Kiro Enrichment & KB Dashboard | Phần C (`test:regression`), Phần A | `npm run test:regression` (Extension workspace): exit code `0`, **22/22 files**, **161/161 tests PASS** (`24.64s`, 0 fail, 0 skip); Kiro `sa4e.showEnrichmentStatus` & `sdlcAgents.openKbDashboard` PASS; `sdlcAgents.reconnect` → `command not found`. | **PASS** |

---

## 3. Phần A — Kết Quả Live Kiro IDE Manual UAT (`ide_current_*`, `2026-11-18 21:14–21:15`)

### 3.1. Xác nhận Workspace & Trạng thái ảnh chụp Kiro (Báo cáo trung thực)

1. **`ide_current_getWorkspace`**: `[{"name":"SDLC-Agents-4-Enterprise","uri":"c:\\projects\\kiro\\SDLC-Agents-4-Enterprise"}]` → **PASS**.
2. **Kiểm tra ảnh chụp nhanh (`ide_current_screenshot`)**:
   - Đã chạy `notifications.clearAll` → `sdlcAgentsTree.focus` → `ide_current_screenshot` và kiểm tra trực tiếp bằng `read_file`.
   - **Quan sát thực tế**: **occluded by Antigravity IDE** (cửa sổ `SDLC-Agents-4-Enterprise - Antigravity IDE` che toàn bộ cửa sổ Kiro).
   - **Xử lý tuân thủ quy tắc UAT**: Đã **xóa ngay** ảnh tạm (`Test-Path = False`), **0 ảnh bị che lưu vào `documents/SA4E-411/evidence/uat-kiro/`**.
   - **Dẫn chiếu bộ ảnh Kiro tươi đã kiểm chứng ngày `2026-11-18 14:40–14:51`** (không bị che): `documents/SA4E-411/diagrams/ug-sa411-01-sdlc-agents-panel.png` .. `ug-sa411-05-no-active-editor.png` (5 ảnh).

### 3.2. Kết quả thực thi 12 kịch bản lệnh Live trên Kiro

| # | Thao tác / Lệnh Kiro (`ide_current_*`) | Ticket / Liên kết | Kết quả thực tế từ Kiro live | Thời gian | Trạng thái |
|:-:|----------------------------------------|-------------------|------------------------------|-----------|:----------:|
| 1 | `notifications.clearAll` + `sdlcAgentsTree.focus` | F12 Sidebar | `{"executed":true,"commandId":"sdlcAgentsTree.focus"}` | < 1s | **PASS** |
| 2 | `sdlcAgents.status` | Non-blocking status (`<2s`) | `{"executed":true,"commandId":"sdlcAgents.status"}` | < 2s | **PASS** |
| 3 | `ide_current_openFile("...\\agents-files-cap.ts")` + `ide_current_getActiveTab` + `sdlcAgents.showIndexStatus` | Active file mới (`DEFECT-LIVE-08`) + Index Status | `opened: true`; `{"title":"agents-files-cap.ts","language":"typescript"}`; `showIndexStatus` → `executed: true` | < 1s | **PASS** |
| 4 | `sdlcAgents.getAIContext` (có active editor) | Positive flow | `{"executed":true,"commandId":"sdlcAgents.getAIContext"}` | < 1s | **PASS** |
| 5 | `workbench.action.closeAllEditors` + `ide_current_getActiveTab` + `sdlcAgents.getAIContext` | Negative flow (không có editor) | `{"activeTab":null}`; `getAIContext` không crash → `executed: true` | < 1s | **PASS** |
| 6 | `sdlcAgents.symbolSearch` + `workbench.action.closeQuickOpen` | Symbol Search QuickOpen | Cả 2 lệnh trả `executed: true` | < 1s | **PASS** |
| 7 | `sdlcAgents.openSettings` | `SA4E-422` LLM / Token Budget UI | `{"executed":true,"commandId":"sdlcAgents.openSettings"}` | < 1s | **PASS** |
| 8 | `sdlcChatPanel.focus` + `sdlcAgents.openAgenticChat` | `SA4E-416/420/421/422/423/425` Chat Panel | Cả 2 lệnh trả `executed: true` | < 1s | **PASS** |
| 9 | `sdlcAgents.openPlanCanvas` | **`DEFECT-03a`** Plan Canvas | `{"executed":true,"commandId":"sdlcAgents.openPlanCanvas"}` | ~3s | **PASS** |
| 10 | `sa4e.showEnrichmentStatus` | `SA4E-429` Enrichment Status | `{"executed":true,"commandId":"sa4e.showEnrichmentStatus"}` | < 1s | **PASS** |
| 11 | `sdlcAgents.openKbDashboard` | `SA4E-429` KB Dashboard | `{"executed":true,"commandId":"sdlcAgents.openKbDashboard"}` | < 1s | **PASS** |
| 12 | **Negative Check**: `sdlcAgents.reconnect` | **`DEFECT-03b`** Orphan command guard | Trả lỗi đúng kỳ vọng: `command 'sdlcAgents.reconnect' not found` | < 1s | **PASS** |

---

## 4. Phần B & C — Tổng Hợp Kết Quả Runtime Live PG `:48721` + `qwen-text :1234` & 3 Extension Test Gates

### 4.1. 6 Nhóm Live Runtime (`extension/out/` build `21:11:16` ↔ Live PG `:48721` + Live `qwen-text :1234`)

- **B1 (`SA4E-413`, `414`, `416`):** `GET :48721/health` HTTP `200` (`100` tools, `10/10` ready) · `POST /api/engine/sessions` HTTP `201` pin V6 `READY` snapshot `4cb7b1a6-2784-43db-85ab-bd30f1806cd7` (`0` lỗi `rowid`) · `createEngineRun` → `saveEnginePlan` → `addEngineStep` → `updateEngineStep(DONE)` → `finishEngineRun(COMPLETED)` → **PASS**.
- **B2 (`SA4E-418`, `422`):** `POST /api/engine/repo-map` trả `tokenCount=1500 <= 1500`, `truncated=true`, `fileCount=2071 > 1000`, `mapChars=5999` · `DefaultResourceLoader.reload()` nạp đủ `engine://repo-map.md` & `engine://scratchpad-format.md` · Live `POST :1234/tokenize` HTTP `200` (`4ms`, `26` tok), `measureStaticTokensForProvider` trả `30` tok (`0` fallback) · Hosted `openai/gpt-4o` dùng `hf-tokenizers` offline `45` tok với `0` outbound HTTP · `estimateToolSchemaTokens` = `16 > 0` → **PASS**.
- **B3 (`SA4E-415`, `419`, `420`, `426`):** `stripAutoPinnedSchemaFields` gỡ `session_id`/`index_snapshot_id` cho cả 5/5 Core Tools · Gọi live PG `:48721` qua `createExecuteHandler`: `search_symbols("CoreAgentTools")` → `[FOUND 10 SYMBOLS]`, `get_file_skeleton` → `[FOUND 6 SKELETON LINES]`, `read_code_block(1..60)` PASS & `read_code_block(1..150)` bị chặn `LINE_RANGE_EXCEEDED`, `query_call_graph` PASS (`0` `rowid`), `get_repo_map` PASS, client guard `SNAPSHOT_MISMATCH` PASS → **PASS**.
- **B4 (`SA4E-417`, `424`):** `buildSessionLoadout` khi pinned: `hasSandboxExec=true`, `hasRawBash=false`, `hasRawPowershell=false`, `readMethodRemoved=true`, 5/5 `CORE_ENGINE_TOOLS` · `sandbox_exec`: `bash -c "echo pwn"` → HTTP `403` `EXECUTABLE_NOT_ALLOWED`; `node --version` → HTTP `200`, `exitCode=0`, `stdout="v26.13.1"` · `staged_patch` nhánh `REJECTED` trên file LF `src/server/routes/engine-agent-helpers.ts`: `status="DISCARDED"`, `changeSetId=c8acc7f8-...`, SHA-256 trước == sau (`0ff7b5016dba1784`) → **PASS** *(ghi nhận Minor `OBS-CRLF-01` trên file CRLF Windows)*.
- **B5 (`SA4E-423`, `425`):** `EngineSseClient` (`?follow=1`) live push **`15ms`** (`< 500ms`), ngắt kết nối + tạo step mới → reconnect `Last-Event-ID: 3` → nhận duy nhất `[{id:4,"STEP_ADDED"}]` (`duplicateCount=0`) · PG `GET /api/engine/runs/:runId/resume` trả đầy đủ `ResumeSummary` (`runStatus="RUNNING"`, `stepCount=2`, `0` `rowid`) · `ChatStateManager` persist `engineRunId` vào `chat-state.json` & reload gọi `/resume` thành công → **PASS**.
- **B6 (`SA4E-421`):** `createHost()` (build `21:11:16`) trên Live PG `:48721` + Live `qwen-text :1234` (`nCtxDetected=16384`): deterministic `DefaultResourceLoader` eviction PASS; phiên live 4 turns tự nhiên đạt **`19/19` HTTP `200`**, **`firstRequestPromptTokens=10,163`**, **`maxPromptTokens=13,750 << 16,384`**, `qwen-text` tự gọi Core Tools auto-pinned (`search_symbols`, `get_file_skeleton`), **`0` lỗi `aft-pi`**, **`0` legacy `code_symbols`**, **`10` live evictions** (Stage 2 prune `18` msgs ×2), **`0%` active trailing eviction** → **PASS**.

### 4.2. 3 Extension Test Gates (Chạy qua Root Monorepo `2026-11-18 21:15–21:18`)

| Gate | Lệnh chạy | Exit Code | Test Files | Tests Passed | Failed / Skipped | Thời lượng | Kết quả |
|------|-----------|:---------:|:----------:|:------------:|:----------------:|-----------|:-------:|
| **SA4E-427 (`test:ac`)** | `npm run test:ac` (Extension workspace) | `0` | `7 / 7` | `33 / 33` | `0 / 0` | `27.91s` | **PASS** |
| **SA4E-428 (`test:token`)** | `npm run test:token` (Extension workspace) | `0` | `3 / 3` | `22 / 22` | `0 / 0` | `3.73s` | **PASS** |
| **SA4E-429 (`test:regression`)** | `npm run test:regression` (Extension workspace) | `0` | `22 / 22` | `161 / 161` | `0 / 0` | `24.64s` | **PASS** |
| **Tổng cộng Extension** | — | **`0`** | **`32 / 32`** | **`216 / 216`** | **`0 / 0`** | — | **PASS** |

---

## 5. Ghi Nhận & Lưu Ý Vận Hành (Non-Blocking Observations — 0 Blocker / 0 Critical / 0 Major)

| Mã | Mức độ | Mô tả quan sát thực tế | Đánh giá / Khuyến nghị |
|----|:------:|------------------------|------------------------|
| **OBS-SHOT-01** | Info | `ide_current_screenshot` chụp mức OS nên bị cửa sổ `Antigravity IDE` che Kiro trong phiên Re-Test `21:14`. Ảnh tạm đã xóa sạch (`Test-Path = False`), 0 ảnh che lưu đĩa. | Dẫn chiếu bộ 5 ảnh Kiro tươi đã kiểm chứng ngày `2026-11-18 14:40–14:51` tại `documents/SA4E-411/diagrams/ug-sa411-01..05-*.png`. |
| **OBS-CRLF-01** | Minor | `staged_patch` PASS 100% trên file LF (`src/server/routes/engine-agent-helpers.ts`), nhưng trên file CRLF (`\r\n`) Windows (`src/engine/agent-tools/core-tools.ts`), `backend/src/engine/security/fs-patch-io.ts:28` (`splitOriginal`) tách `\n` giữ lại `\r` trong khi `parseHunks` (`:45`) bỏ `\r`, trả fail-closed `DIFF_CONTEXT_MISMATCH` (file đĩa không bị chạm, SHA-256 bất biến). | Non-blocking cho UAT (fail-closed an toàn, không hỏng file). Khuyến nghị mở follow-up task nhỏ chuẩn hóa CRLF trong `fs-patch-io.ts`. |

---

## 6. Kiểm Tra Hậu Điều Kiện & Vệ Sinh Môi Trường

- **Live Backend `:48721`:** Giữ nguyên vận hành, healthy `HTTP 200`, `tools_loaded: 100`, 10/10 modules `ready` (không restart, không seed tay).
- **Port `48739`:** `FREE` (không dựng bất kỳ server tạm nào).
- **Script tạm `.uat-tmp*`:** Đã xóa sạch 100%, `git status` không còn file tạm.
- **Source code & test code:** Không chỉnh sửa bất kỳ file nào; không commit/push git; không chuyển trạng thái Jira.

---

## 7. Phê Duyệt Nghiệm Thu (UAT Sign-Off)

> Lưu ý: QA Agent KHÔNG tự đánh dấu Sign-Off. Các ô dưới đây dành cho PO / SM / Tech Lead sau khi rà soát báo cáo.

- [ ] **QA Lead**: Xác nhận đủ bằng chứng live v2.0 (Final VSIX `21:11:16` + Live PG `:48721` + Live `qwen-text :1234`) cho 12 ticket con `extension/` (`SA4E-416`..`SA4E-429`)
- [ ] **Scrum Master (SM)**: Xác nhận hoàn tất cổng kiểm thử UAT module `extension/` cho Epic `SA4E-411`
- [ ] **Product Owner (PO)**: Phê duyệt nghiệm thu UAT (kèm quyết định về ticket follow-up nhỏ `OBS-CRLF-01`)
