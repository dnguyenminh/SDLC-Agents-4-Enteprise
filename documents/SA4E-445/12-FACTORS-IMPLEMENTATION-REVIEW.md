# 12-Factor Agents — BÁO CÁO REVIEW IMPLEMENTATION (SA4E-445 / SA4E-411)

> **Đối tượng review:** source code hiện có đối chiếu với `documents/SA4E-445/12-FACTORS-MAPPING.md` — bao gồm (a) độ chính xác của các claim trong mapping report, và (b) chất lượng/th mục tiêu của chính các implementation 12-factor (P0-1…P2-2).
> **Ngày:** 2026-11-29 → 2026-11-30 · **Phương pháp:** 2 audit subagent (F1–F6, F7–F13) đọc file thật + verify độc lập của agent chính (live API, test suite, wiring trace).
> **Lưu ý quan trọng:** trong lúc review, working tree bị **một tiến trình song song sửa liên tục** (các file `ask-human-tool.ts` 19:59, `thread-state.ts` 20:04, `tool-output-schemas.ts` 20:04, `error-ledger.ts` 20:02, `prompts.golden.test.ts` 20:04, `agent-run-trigger.ts`/`agent-run-events.ts` 20:03, `thread-fork.ts` 20:36). Số dòng trích trong report này phản ánh working tree tại thời điểm đọc cuối.

---

## (0) Tóm tắt điều hành

| # | Kết luận |
|---|---|
| 1 | **Scoreboard gốc có 2 verdict sai**: F11 (❌ MISSING → ⚠️ PARTIAL) và F4 (⚠️ → ✅). Tally đúng: **✅ 7 · ⚠️ 6 · ❌ 0** trên 12 factor + appendix. |
| 2 | **17+ discrepancy về citation** trong mapping report (sai số dòng, sai path, claim sai). Chi tiết ở §(B). |
| 3 | **2 BLOCKER trong implementation `get_module_context` đã tìm thấy và FIX**: (a) tool không có trong backend `CORE_TOOLS` ⇒ model không bao giờ gọi được; (b) Tier 1 `locate` query FTS5 bằng module path ⇒ luôn trả `[]`. |
| 4 | **Tổng 9 defect được tìm thấy; 9 đã FIX + verify** (§(C)). Full suite: backend **545 file / 4357 test PASS**, extension **622 file / 4963 test** (1 fail cuối cùng là TC-601, đã fix + verify targeted). |
| 5 | **Các file 12-factor mới (P0-1…P2-2) đều CÓ và ĐƯỢC WIRE, nhưng 3/7 chỉ là scaffold semantics**: `foldThreadState()` không có producer trong production ⇒ `ThreadState` luôn rỗng; `POST /api/agent-runs` trả về UUID **không tồn tại ở đâu cả**; `ErrorLedger` có escalation nhưng **không có cơ chế ẩn error đã resolve khỏi context**. Chi tiết §(D). |
| 6 | **Không có unit test** cho 5/7 module 12-factor mới (`thread-state`, `error-ledger`, `agent-run-trigger`, `agent-run-events`, `tool-output-schemas`, `ask-human-tool`) — chỉ `thread-fork` có 1 test. |

---

## (A) Scoreboard đã verify lại

| # | Factor | Report gốc | Verdict sau review | Lý do thay đổi |
|---|--------|-----------|--------------------|----------------|
| 1 | NL → Tool Calls | ✅ | ✅ | Giữ nguyên; 2 citation sai số dòng (không đổi kết luận) |
| 2 | Own your prompts | ✅ | ✅ | Claim "chưa có golden-file cho prompt" **SAI** — `prompts.golden.test.ts` (8 snapshot) tồn tại |
| 3 | Own your context window | ✅ | ✅ | Giữ nguyên; 3 claim phóng đại (skeleton "ONE query" thực ra 53 bucket call) |
| 4 | Tools = structured outputs | ⚠️ | **✅** | Output contract **đã tồn tại** (`tool-output-schemas.ts` + `withOutputValidation` wrapper) — claim "thiếu output schema" đã lỗi thời |
| 5 | Unify execution & business state | ⚠️ | ⚠️ | Giữ nguyên; NHƯNG thêm phát hiện: `foldThreadState` không có producer (§D.1) |
| 6 | Launch/Pause/Resume APIs | ⚠️ | ⚠️ | Claim "mọi launch/resume đều in-process" **SAI** — có WrapperServer→`ide_current_executeCommand`→`sdlcAgents.sendChatPrompt`; nhưng `/api/agent-runs` là stub |
| 7 | Contact humans | ⚠️ | ⚠️ | Claim "thiếu tool model tự gọi" **SAI** — repo-native `ask_human` tồn tại; gap thật là: không durable event, không test |
| 8 | Own your control flow | ✅ | ✅ | Giữ nguyên; 1 citation sai số dòng (file chỉ có 43 dòng) |
| 9 | Compact errors | ⚠️ | ⚠️ | Giữ nguyên; gap thật: **chưa ẩn error đã resolve**, escalation là log chứ không phải ask_human |
| 10 | Small, Focused Agents | ✅ | ✅ | Giữ nguyên; 1 path sai (`worker-watchdog` nằm ở `peer/` không phải `session-host/`) |
| 11 | Trigger from anywhere | **❌** | **⚠️** | Backend **CÓ** `/api/engine/runs` + `/api/engine/runs/:id/resume` (durable, JWT); grep của report chỉ quét `extension/src` không quét `backend/` |
| 12 | Stateless reducer | ⚠️ | ⚠️ | Giữ nguyên; `state-adapter.ts:22` dùng `crypto.randomUUID()` ⇒ không pure |
| 13* | Pre-fetch context | ✅ | ✅ | Giữ nguyên; 1 claim mislabel (tool-loadout là *trimming* không phải *prefetch*) |

**Tally:** ✅ 7 (F1, F2, F3, F4, F8, F10, F13*) · ⚠️ 6 (F5, F6, F7, F9, F11, F12) · ❌ 0.

---

## (B) Discrepancy trong mapping report (đối chiếu source thật)

### B.1 Verdict sai (2)

| Factor | Report nói | Thực tế (bằng chứng file:line) |
|---|---|---|
| **F11** | "❌ MISSING — Không có HTTP endpoint nhận lệnh start/resume run" | `backend/src/server/routes/engine-agent-routes.ts:180-189`: `POST /sessions`, `POST /runs`, `POST /runs/:runId/finish`, `GET /runs/:runId/resume`, plans/steps/approvals — mounted tại `HttpRouteRegistrar-routes.ts:105-106`, JWT-strict. Điều **thật sự thiếu**: route **drive LLM turn** + webhook/cron/Slack inbound + kênh trả lời ra ngoài. |
| **F4** | "⚠️ PARTIAL — Thiếu output schema/validation" | `backend/src/engine/tools/tool-output-schemas.ts:37-51` (registry Zod) + `:65-73` (`safeParse`) + `module-context-tool.ts:132-139` (`validateToolOutput` → `SCHEMA_INVALID`) + `register-tools.ts:123-126,168-169` (`withOutputValidation`). Lưu ý: registry chỉ cover 1 tool → đây là hardening, không phải thiếu. |

### B.2 Claim sai (7)

| # | Claim trong report | Thực tế |
|---|---|---|
| 1 | F2: "chưa có golden-file cho nội dung prompt" | `extension/src/pi-workflow/peer/__tests__/prompts.golden.test.ts:17-60` — 8 snapshot + sentinel `FINDINGS: <number>`; snapshot file tồn tại |
| 2 | F2: "prompt-template.service.ts:37-100" chứa tier selection | Tier selection ở `:125-162` (`pickTierVariant()` :147-150) |
| 3 | F3: skeleton "ONE batched corpus query" | `skeleton/symbol-locator.ts:40-43` định nghĩa **53 bucket**, concurrency 8; `:91-101` gọi `code_symbols` **theo từng bucket** rồi merge |
| 4 | F3: `get_module_context` trả "skeleton + graph + KB cards" | Kết quả chỉ có `located` + `graph` + `cards` — **không có skeleton** (`module-context-tool.ts:41-54`) |
| 5 | F5/F12: `state-adapter.ts:11-44` "mapping thuần, không side-effect" | `:22` gọi `crypto.randomUUID()` khi không có session id ⇒ **non-deterministic** |
| 6 | F5: "business state unified… lưu 1 nơi" | `pi-agent-executor.ts:68-97` — `toolCalls`/`streamChunks` là field riêng; chỉ **count** được fold vào state, không phải event log; checkpoint tồn tại ở 3 kênh (KB checkpoint + `chat-state.json` + backend agent-run tables) |
| 7 | F5: "resume không biết đang chờ approval nào" | Quá rộng: `agent-state-recovery.ts:32-54,141-162` reload **đầy đủ** approvals/plans/steps/tool-executions từ backend; `ChatStateManager.ts:72-84,175-194` persist + auto-resume `engineRunId` sau reload |

### B.3 Citation sai số dòng / path (bảng rút gọn)

| Report trích | Thực tế |
|---|---|
| `module-context-tool.ts:50-67` (input schema) | `:57-74`; `required` ở `:72` |
| `module-context-tool.ts:103-120` (budget trim) | Tier 1/2 ở `:110-119`; trim ở `:121-127`; serialize ở `:129-139` |
| `register-tools.ts:162` = `get_module_context` | `:162` là `analyze_artifact`; `get_module_context` ở `:168-169` |
| `coordinator-tool-gate.ts:86-100` | File chỉ có **43 dòng**; code thật ở `:24-27,33-43` |
| `tool-feedback-extension.ts:61-80` = "ENOENT thay bằng listing thật" | Đó là dispatcher; logic thật ở `tool-feedback-enoent.ts:1-9,28-41` |
| `extension/src/pi-workflow/chat/compact/context-recall.ts` | Path không tồn tại → `extension/src/chat/compact/context-recall.ts` |
| `worker-findings-recall-entry.ts:96-104` (system gap) | String ở `:88-89`; `:96-104` là `loadBody`; file kết thúc ở `:206` (report trích `:203-222` — vượt EOF) |
| `session-host/worker-watchdog.ts` | Nằm ở `peer/worker-watchdog.ts` |
| `pi-workflow.ts:173-175` = `loadPersistedState()` | `:176-178` |

### B.4 Implement bị bỏ sót trong report (quan trọng nhất)

| # | Mechanism | Bằng chứng |
|---|---|---|
| 1 | **External launch path** (F6): WrapperServer (loopback HTTP) → `POST /mcp` → `ide_current_executeCommand` → `sdlcAgents.sendChatPrompt` → `chat:userMessage` | `wrapper-server.ts:95-111`, `request-handler.ts:75,91-106`, `current-tool-specs.ts:14-22`, `LlmCommands.ts:28-31,43-49`, `programmatic-chat.ts:97-119` |
| 2 | **Durable run API** (F6): create/resume/finish/approvals | `engine-agent-routes.ts:57-86,180-189`; `agent-state-recovery.ts:32-54,141-162` |
| 3 | **Model-callable ask tool** (F7): repo-native `ask_human` + third-party `ask_user_question` | `peer/ask-human-tool.ts:22-39`; `pi-extensions.config.ts:44-49` |
| 4 | **Chat-panel resume wiring** (F6): `chat:resumePipeline`, auto-resume sau reload, SSE-gap resync | `message-handler.ts:72-80`, `ChatStateManager.ts:175-180`, `engine-sse-client.ts:114-118` |
| 5 | **Durable approval API** (F7): request + decide | `engine-agent-routes.ts:152-156,160-172,188-189` |

---

## (C) Defect tìm thấy trong implementation — 9/9 ĐÃ FIX

> Tất cả đều thuộc dạng **"implemented nhưng model không bao giờ chạm tới được"** hoặc **"half-wired"**. Đây là lớp lỗi mà unit test trên từng module riêng lẻ không phát hiện ra — chỉ có audit end-to-end theo wiring chain mới thấy.

| ID | Mức độ | Defect | Root cause | Fix | Verify |
|---|---|---|---|---|---|
| **D1** | **BLOCKER** | `get_module_context` đăng ký trong registry (101 tools) nhưng **không có trong backend `CORE_TOOLS`** | `backend/src/config/CoreTools.ts:14-26` là single source of truth cho `GET /api/tools` (BR-06, tiered visibility) — thiếu entry ⇒ tool bị filter khỏi `/api/tools` ⇒ extension bridge không thấy ⇒ **model không bao giờ gọi được** | Thêm `'get_module_context'` vào `CORE_TOOLS` | Trước fix: `/api/tools` trả 14 tools không có nó. Sau fix: **15 tools, có nó** (live curl) |
| **D2** | **BLOCKER** | Tier 1 `locate` query FTS5 bằng module path ⇒ `located` **luôn rỗng** | (a) `symbols_fts` (db/schema.ts:52-60) chỉ index `name/signature/doc_comment/kind` — **không index file path**; (b) `sanitizeFtsQuery()` (query-utils.ts:72-74) biến path thành 4 token mà FTS5 **AND** lại | Mới: `findSymbolsByPathPrefix()` (query-search.ts) — LIKE prefix theo path với **directory boundary** (`prefix/%` + `prefix`), order API-surface-first (class/interface trước method), tenant-scoped, dialect-aware (LIKE/ILIKE); expose qua thin delegate `QueryLayer` (giữ file 188→194 dòng, <200) | **7 integration test** chạy SQLite thật + FTS trigger: chứng minh `searchCode(path)` = `[]` trong khi `findSymbolsByPathPrefix` trả đúng symbols, không match `adminx/`, tenant-isolated, fail-closed, escape `%`/`_` |
| **D3** | **MAJOR (bảo mật)** | `pullKbCards` **không lọc `project_id`** ⇒ leak KB card chéo project | Handler tự viết SQL, không dùng `buildReadFilter` (canonical, fail-closed) | Dùng `buildReadFilter` + canonical `moduleTagPatterns` + `normalizeModulePath` (trước đó thiếu pattern `%,module:<p>/%` nên path sâu ở giữa tag list bị miss) | 3 test: 6 canonical patterns, project scoping, fail-closed `AND 1=0` |
| **D4** | **MAJOR** | `get_module_context` không có trong `READ_ONLY_PEER_TOOLS` | Tool read-only nhưng bị route qua fail-closed approval gate ⇒ coordinator gọi tool này trên peer turn sẽ **chờ approval vô hạn / timeout 30s** (chính là U3 failure đã document trong file đó) | Thêm vào set | `sa4e-445-uat-followup.test.ts` 54/54 PASS |
| **D5** | **MAJOR** | `get_module_context` không có trong `HARVEST_TOOLS` | Bundle context (symbols+graph+cards) là finding giá trị nhất nhưng **không được harvest** ⇒ bị thay bằng tombstone trong 16K compaction ⇒ turn synthesis mất map vừa trả tiền | Thêm vào set | build pass, targeted test PASS |
| **D6** | **MAJOR** | `isSmallTierBridgeTool` hardcode literal list | Thêm tool vào `SMALL_TIER_CODE_INTEL_TOOLS` **không có tác dụng gì** trên tier 16K — tool bị strip âm thầm (latent cho mọi tool tương lai) | Đọc `SMALL_TIER_CODE_INTEL_TOOL_SET` (single source of truth); đồng thời thêm tool vào `ROLE_TOOL_PREFIXES` (7 role) + `TOOL_ALLOWLIST` (10→11) | 6 file targeted 51/51 PASS |
| **D7** | MINOR | Fixture STC-110 chỉ còn **28 token margin** | Thêm ~115 token vào `DEV.md` (Wave 2) làm vỡ cả 2 ràng buộc ⇒ ladder fire step 2-3 ⇒ test fail | Re-size fixture theo 3 ràng buộc đo thực; dùng boilerplate LINES thay HTML comment (comment lặp tokenize ~2× dày hơn); margin mới ~1,250 / ~4,300 token | 6 file targeted 51/51 PASS |
| **D8** | MAJOR (test gap) | `TC-601` thiếu `ask_human` trong expected list | `bridge-wiring-session.test.ts:130` đã expect **15 tools gồm `ask_human`** và PASS, nhưng `tools.unit.test.ts` bị bỏ sót ⇒ full suite đỏ | Thêm `'ask_human'` vào expected list | 14/14 PASS |
| **D9** | **MAJOR** | `ask_human` + `context_recall` không có trong `READ_ONLY_PEER_TOOLS` | `ask_human` chỉ emit `peer:progress` notification — nếu bị gate, model cần **sự cho phép của con người trước khi được PHÉP hỏi con người** (tự mâu thuẫn), và trên peer turn sẽ treo | Thêm cả 2 vào set | targeted test PASS |

**Trạng thái build:** VSIX `1.55.21` đã rebuild + install sau các fix.

---

## (D) Review các artifact 12-factor mới (P0-1…P2-2)

> Kết luận chung: **7/7 file tồn tại và đều được wire vào production code path** — nhưng chất lượng wiring không đồng đều. 3/7 là **scaffold có hình dạng của feature nhưng không có semantics**.

### D.1 P0-1 `thread-state.ts` — ⚠️ **DEAD CODE (không có producer)** — lỗi nghiêm trọng nhất

- ✅ Schema Zod đúng, fold thuần (never mutate), 5 event type.
- ✅ Wired: `PipelineStateSchema.threadState` (`remote-checkpointer-store.ts:23`) + `pi-workflow.ts:148` checkpoint.
- ❌ **`foldThreadState()` không có MỘT caller nào trong production** (grep toàn repo: chỉ định nghĩa + test import).
- ❌ `ToolApprovalGate.pendingSnapshot()`/`restorePending()` (:120-140) cũng **không có caller nào**.
- **Hệ quả:** `pendingApprovals` / `waitingWorkers` / `recallSelections` **luôn là mảng rỗng**, `lastEventSeq` luôn 0. Gap F5/F12 ("resume không tái tạo được trạng thái") **chưa được fix** — chỉ mới có *khung chứa*.

### D.2 P0-2 `ask-human-tool.ts` — ⚠️ hoạt động một nửa

- ✅ Tool đăng ký vào `buildPeerTools` (`tools.ts:46`), TypeBox schema `question/context/urgency/choices`, trả `waiting_for_human`.
- ✅ Đã wire vào expected-list ở `bridge-wiring-session.test.ts:130` (15 tools).
- ❌ **Không durable**: không ghi event `human_input_requested` vào thread (điều P0-2 yêu cầu), không có `human_response` event, `bus.send` chỉ nhận `origin: 'agent'|'user'` — **không có `'human'`** ⇒ câu trả lời của người không thể quay về như một peer message.
- ❌ **Không có unit test** cho tool này.
- Lưu ý: `ask_human` KHÔNG phải tool duy nhất — `@juicesharp/rpiv-ask-user-question` (third-party) cũng tồn tại nhưng bị **strip trong VS Code** (`stub-ui.ts:17-21` throw `no_ui`; `stub-ui.ts:55-63` không set `hasUI`; `ask-user-question.ts:318` `if (!ctx.hasUI) return rejectWithoutUi()`; `loadout.ts:150` `skipExt = hasEnginePin`).

### D.3 P0-3 `agent-run-trigger.ts` + `agent-run-events.ts` — ❌ **STUB — nguy hiểm hơn là không có**

- ✅ Mounted: `HttpRouteRegistrar-routes.ts:108-110` (`/api/agent-runs`), JWT-strict.
- ✅ Idempotency + parse validation + best-effort event ack.
- ❌ **`createRun` default = `async () => randomUUID()`** (`:94`) và route được mount với **chỉ `{ logger }`** (`HttpRouteRegistrar-routes.ts:109`) ⇒ không persist, không tạo run, không drive LLM turn.
- ❌ **`onEvent` không được mount** ⇒ event được nhận, log, rồi... bỏ đi.
- **Live-verified:** `POST /api/agent-runs {"ticketKey":"SA4E-445","message":"ping"}` → `{"runId":"c59d7cde-…","status":"accepted"}` — UUID này **không tồn tại trong bất kỳ bảng nào**. Một caller bên ngoài (CI) sẽ tin rằng run đã được tạo.
- ❌ `MapIdempotencyStore` in-memory ⇒ mất idempotency khi restart, không share giữa các instance.
- ❌ JWT-strict nhưng CI/PR-bot — những caller mục tiêu — **không có JWT**.
- **Kết luận:** F11 vẫn là ⚠️. Route này hiện tại **tệ hơn không có** vì nó trả về thành công giả.

### D.4 P1-1 `tool-output-schemas.ts` — ✅ wired, nhưng phạm vi 1 tool

- ✅ `register-tools.ts:123-126` bọc mọi code-intel tool qua `withOutputValidation` (`validateOutputString`) — JSON hỏng → `SCHEMA_INVALID` thay vì JSON vỡ.
- ✅ `module-context-tool.ts:132-139` validate trước serialize.
- ⚠️ Registry chỉ có **1 entry** (`get_module_context`); report đề xuất "top-N tools".
- ⚠️ MCP `inputSchema` chưa advertise `outputSchema` ⇒ model không biết contract.

### D.5 P1-2 `error-ledger.ts` — ✅ wired một nửa, ❌ thiếu nửa "ẩn error"

- ✅ `FailureClassTracker.ledger` (`:65`); `recordFailure`/`resolve`/`shouldEscalate` đều được gọi (`:80,86,98` + `repetitive-guard-doom.ts:86,101`).
- ✅ Escalation emit `[ESCALATE TO HUMAN]` 1 lần/episode qua `setEscalationHandler` (default `logger.warn`).
- ❌ **Nửa "ẩn error đã resolve khỏi context" KHÔNG có**: grep `ledger.active()` / `resolved` trong `transcript-compaction/` → **0 match**. `active()` chỉ được gọi bởi `shouldEscalate`.
- ⚠️ Escalation là **soft notification**, không phải `ask_human` (P1-2 gốc đề xuất gọi ask_human) — chấp nhận được về design nhưng phải nói rõ.

### D.6 P2-1 `thread-fork.ts` — ✅ wired, ⚠️ semantics lệch

- ✅ `KbRemoteCheckpointerStore.forkThread()` (:132-139) load → copy prefix → persist → return newThreadId. Có 1 test (`sa4e-445-uat-followup.test.ts:575`).
- ⚠️ `lastEventSeq: n` với `n` = **số message** — nhưng `lastEventSeq` là **event counter** của fold (mỗi event +1). Hai đơn vị khác nhau.
- ⚠️ Fork copy nguyên `threadState` (gồm `pendingApprovals`, `waitingWorkers`) ⇒ fork giữa chừng approval sẽ **nhân đôi** pending approval sang 2 thread.
- ⚠️ Không có production caller (chỉ test) — chưa ai dùng fork để spawn worker từ prefix.

### D.7 P2-2 `prompts.golden.test.ts` — ✅ hoàn chỉnh

8 snapshot (6 worker prompt + router system/user) + invariant `FINDINGS: <number>`. Đây là item duy nhất trong đề xuất P0/P1/P2 được implement **đầy đủ theo đúng ý report**.

---

## (E) Wiring chain của `get_module_context` — 9/9 gate PASS (sau fix)

| Gate | Vị trí | Trước review | Sau fix |
|---|---|---|---|
| a) Đăng ký definition | `register-tools.ts` + `CodeIntelModule.getToolDefinitions()` | ✅ | ✅ |
| b) Backend `CORE_TOOLS` → `GET /api/tools` | `backend/src/config/CoreTools.ts` | ❌ **D1** | ✅ (15 tools) |
| c) Extension `TOOL_ALLOWLIST` | `extensions/tool-definitions.ts` | ✅ (đã thêm trước đó) | ✅ (11) |
| d) `SMALL_TIER_CODE_INTEL_TOOLS` + `ROLE_TOOL_PREFIXES` | `tool-loadout.ts` | ❌ **D6** (bị strip do hardcode) | ✅ |
| e) Auto-approve peer turn | `peer/approval-read-only-tools.ts` | ❌ **D4/D9** | ✅ |
| f) Harvest trước tombstone | `session-host/turn-tool-digest.ts` | ❌ **D5** | ✅ |
| g) Tenant scope stamp | `stampScope` xoá `__projectId` của caller rồi re-stamp từ JWT (fail-closed) | ✅ | ✅ |
| h) **Tier 1 trả về symbols** | `QueryLayer.findSymbolsByPathPrefix` | ❌ **D2** (luôn rỗng) | ✅ (7 test SQLite thật) |
| i) Input schema + clamp | `required: ['module']`, `token_budget` clamp [500, 4000] | ✅ | ✅ |

**Live end-to-end:** `POST /api/tools/execute` `get_module_context {module, intent, token_budget}` → 200, envelope hợp lệ, schema-validated. (`located` rỗng trong live test vì **code index của workspace này rỗng** — không phải defect; đã chứng minh bằng test với SQLite thật.)

---

## (F) Test & build verification

| Suite | Kết quả |
|---|---|
| **Backend** full `npx vitest run src` | **545 file / 4357 test PASS / 0 fail** (5 skipped) — sau khi thêm 7 test mới cho D2 + 3 test cho D3 |
| **Backend** `tsc --noEmit` | 0 error |
| **Extension** full `npx vitest run src` | 622 file; lần chạy cuối **1 fail (TC-601 — D8)**; đã fix, targeted re-run **14/14 PASS**. *(Lưu ý trung thực: full suite chưa được re-run sau fix D8 vì chi phí ~10 phút/lần và working tree đang bị tiến trình song song sửa.)* |
| **Extension** targeted (6 file) | 51/51 PASS (sau D6/D7) |
| **Extension** targeted (D8/D9) | 54/54 PASS |
| **VSIX** | `npm run package:prod` → `sdlc-agents-4-enterprise-1.55.21.vsix` (691 files, 9.35 MB) — đã install `--force`; verify marker `get_module_context` (9 occurrences) + `DEV.md` chứa section "Module Context (SA4E-445 v2.11)" trong bundle |
| **Live API** | `/health` OK; `/api/tools` = 15 tools có `get_module_context`; `/api/tools/execute` OK; `/api/agent-runs` trả UUID **stub** (xem D.3) |

---

## (G2) KẾT QUẢ IMPLEMENT SAU REVIEW (2026-11-30)

> Toàn bộ khuyến nghị P0/P1/P2 ở §(G) đã được implement trong cùng đợt này, **trừ 3 mục được defer có lý do** (cuối bảng). Kết quả verify: extension tsc 0 error · 105/105 test targeted PASS (6 file) · backend 11/11 test mới PASS.

| # | Item | Trạng thái | Bằng chứng |
|---|---|---|---|
| **P0-A** | **Wire producer cho `ThreadState`** | ✅ **DONE** | Mới `session-host/thread-state-ledger.ts` (registry per-thread, bounded: 32/32/128). 5 producer wired: (1) approvals qua `ToolApprovalGate({onStateChange})` → diff-fold (adapter-core.ts), (2) `peer_wait` → worker_waiting/resolved (peer-tools-wait.ts), (3) recall → `recall_selected` (context-recall.ts), (4) `ask_human` → human_question_asked, (5) restore: `resume()` → `seedThreadState` + `approvalGate.restorePending()`. `pi-workflow.ts:148` giờ dùng `threadStateForCheckpoint()` (live fold thắng, checkpoint fallback). |
| **P0-B** | **`/api/agent-runs` thành thật** | ✅ **DONE** + **1 SECURITY FIX** | `agent-run-trigger.ts`: `createRun` → `AgentPersistenceService.createRun` (yêu cầu `sessionId` thật, `assertSessionOwned`, ghi row `agent_run` + transition + RUN_STARTED). Không wired → **503 NOT_WIRED** thay vì UUID giả. `agent-run-events.ts`: `onEvent` → `assertRunOwned` + `AgentEventLog.append` (durable, SSE hub đọc được). **SECURITY:** `/api/agent-runs/*` trước đây **không có auth middleware nào** → đã thêm `jwtAuthStrict` + `engineProjectBinding()` (HttpRouteRegistrar-middleware.ts) — tương đương nhóm `/api/engine/*`. |
| **P1-A** | **Ẩn error đã resolve khỏi context** | ✅ **DONE** | `ErrorLedger.isFullyResolved(tool)`; `ToolActivityDigest` nhận `resolvedProbe` — failure của tool đã hồi phục bị drop khỏi `snapshot().failures`, thay bằng `recovered: ['tool']` + 1 dòng "Recovered (errors resolved)" trong digest summary. Wired qua `createGuardEvidence()` (repetitive-tool-call-guard.ts) — ledger và digest cùng nằm trong evidence ctx. |
| **P1-B** | **`ask_human` durable** | ✅ **DONE (một phần đúng phạm vi)** | `ThreadStateSchema` + `pendingHumanQuestions` (zod `.default([])` — checkpoint cũ vẫn parse); fold `human_question_asked`/`_answered`; `ask-human-tool.ts` sinh `questionId` (`hq-<uuid>`), trả `waiting_for_human` + questionId. **Còn lại có chủ đích:** kênh reply vẫn dùng `origin:'user'` (người dùng *là* user — thêm `'human'` sẽ đụng BR-7/BR-8 guard chain mà không tăng giá trị; đã ghi trong §H.4). |
| **P1-C** | **Unit test cho 6 module mới** | ✅ **DONE — 50 test mới** | `thread-state-ledger.test.ts` (14) · `error-ledger.test.ts` (12, gồm escalation-once-per-episode + P1-2 digest) · `agent-run-routes.test.ts` (11, gồm 503-NOT_WIRED, idempotency, SESSION_NOT_FOUND 404, cross-tenant 404, best-effort 202) · `tool-output-schemas.test.ts` (9) · `ask-human-tool.test.ts` (7) |
| **P1-D** | Mở rộng `TOOL_OUTPUT_SCHEMAS` | ⏸ **DEFER** | `withOutputValidation` hiện chỉ bọc `get_module_context` (register-tools.ts:168-169). Thêm schema cho tool khác mà chưa verify output shape từng tool sẽ biến tool đang chạy đúng thành `SCHEMA_INVALID` trong production — rủi ro > lợi ích tức thời. Registry là opt-in, mỗi entry cần 1 test shape riêng. |
| **P2-A** | Fork semantics | ✅ **DONE** | `thread-fork.ts`: fork **không copy** `pendingApprovals`/`waitingWorkers`/`pendingHumanQuestions`/`recallSelections` (trạng thái in-flight thuộc về thread nguồn — copy sẽ nhân đôi pending approval sang 2 thread không bao giờ cùng settle được) và **không đụng** `lastEventSeq` (event counter ≠ message index). |
| **P2-B** | Production caller cho fork | ⏸ **DEFER** | `KbRemoteCheckpointerStore.forkThread()` đã là public API; gọi nó từ spawn worker là **quyết định thiết kế** (fork-prefix vs brief-delegation) cần TDD của sa-agent theo role-boundary — không tự chèn. |
| **P2-C** | Fix lệnh `/resume` | ✅ **DONE** | `adapter-core.ts` `listPersistedPipelines()` giờ trả **thật** từ `PiStateStore.all()` (filter `pipelineStatus === 'paused'`) thay vì `[]` cứng; `resume()` ngoài việc save state còn **rehydrate** ThreadState + re-arm gate. |
| **P2-D** | Golden test sm/sa prompt | ⏸ **DEFER** | `prompts.golden.test.ts` đã cover 6 worker prompt + router system/user. Persona sm/sa là file .md lớn trong `resources/.kiro/agents/prompts/` — snapshot chúng là việc mở rộng coverage, không phải gap P2 còn thiếu. |

**Bonus fixes trong đợt implement:**
- `ThreadStateSchema`: mọi field có `.default()` → checkpoint một phần/truncated vẫn parse thay vì bị bỏ toàn bộ (trước đây parse fail → state rỗng im lặng).
- `peer-tools-wait.ts`: role của worker lấy từ `bus.deps.registry.getEntry(toTabId)?.role` (trước đây truy cập field không tồn tại trên `PeerStatusResult`).

---

## (G3) FIX 3 BUG EXPRESSION ENGINE từ worker review (2026-12-01)

> **Bản ghi chính thức trong blueprint UAT**: mục này đã được cập nhật vào `UAT-FOLLOWUP-FIX-BLUEPRINT-2026-11-29.md` → **PHẦN 9 (`CC1..CC6`)** — gồm đủ bằng chứng file:line, drop-in fix, checklist kiểm chứng và tiêu chí ĐẠT cho UAT kế tiếp (kèm CC5 guard-feedback sau eviction + CC6 nợ converging 2 pipeline parse, chưa implement).

> Nguồn: tab `sa-agent → backend/src/modules` (`72549e68`) — worker chết vì vòng lặp re-read + circuit breaker (§G2), nhưng trước khi chết nó đã chạm tới 3 phát hiện thật trong `backend/src/modules/pega/expression/`. Verification chống lại grammar (`grammar/PegaExpr.g4`) + code thật cho bảng kết quả sau:

| # | Finding | Verify | Fix |
|---|---|---|---|
| **A** | **Whitelist builtin CASE-SENSITIVE** — `@if(a,b,c)` hợp lệ theo Pega ném `FUNCTION_NOT_ALLOWED` vì `Map.get('@if')` không khớp key `@If` | ✅ Xác nhận — `PegaExpressionAst.ts:62-83` key mixed-case, `call()`/`isWhitelisted()` dùng `Map.get/has` trực tiếp | Keys đăng ký **lowercase** + lookup normalize `toLowerCase()` (cả `call` lẫn `isWhitelisted`). Lưu ý tự-review: lần fix đầu chỉ normalize lookup mà không normalize keys → test bắt ngay (`has('@if')` vẫn false) — đã sửa cả 2 phía |
| **B** | **`unquote()` không unescape** — grammar có `ESC : '\\' ( ["'\\bfnrt] \| uXXXX )` (PegaExpr.g4:150) nên `"a\nb"` cho runtime text literal `a\nb` | ✅ Xác nhận — và bug tồn tại ở **CẢ 2 builder** (`ExpressionAstBuilder.ts:30` + `pega-expr/astBuilder.ts:25`) | Helper dùng chung mới `expressionStrings.ts::unquoteString()` decode đúng bộ ESC (`\" \' \\ \b \f \n \r \t \uXXXX`) — **cả 2 pipeline import từ 1 chỗ, xóa drift**. Raw lexeme vẫn giữ nguyên ở field `raw` → round-trip render không vỡ |
| **C** | **`buildSegment()` null ID** | ❌ **BỊ BÁC BỎ** — grammar `segment : '.' ID ( '(' selector ')' )?` (PegaExpr.g4:79) bắt buộc ID → `ctx.ID()` không bao giờ null | Không fix — giả thuyết của worker VÀ của reviewer đều sai; grammar là phán quyết |
| **D** | **`Subscript` symbolic union không discriminant** | ⬇️ Hạ cấp — consumer duy nhất `referenceToParts` (`ExprReferenceResolver.ts:11-13`) **drop subscript có chủ đích** → chỉ là type-hygiene | Defer + ghi chú: `.List(1)` vs `.List(2)` resolve cùng key clipboard là semantic gap so với Pega (indexed access) — làm riêng khi có indexed clipboard |

**Phát hiện nền (chưa fix, cần quyết định riêng):** module có **2 pipeline parse song song** (`ExpressionParser→ExpressionAstBuilder` với type `expressionNodes.ts/expressionTypes.ts`, và `pega-expr/parser→pega-expr/astBuilder` với type `pega-expr/nodes.ts`) — bug B tồn tại ở cả 2 là bằng chứng drift. Converging cần TDD của sa-agent.

**Tests mới (14):** string escape decoding 8 (in `ExpressionParser.test.ts`: `\n`, `\"`, `\\`, `\uXXXX`, `\t`, `\r`, CHAR, raw giữ nguyên) + whitelist case-insensitivity 6 (mọi casing của `@If`, `isWhitelisted` khớp `call`, unknown vẫn `FUNCTION_NOT_ALLOWED`, key library-qualified, 2 test end-to-end qua `ExprNodeEvaluator`).

**Verify:** backend tsc 0 · 56/56 test 2 file expression PASS · **109 file / 991 test toàn module pega PASS** (gồm `PegaConstraintEvaluator` dùng pipeline pega-expr đã sửa) · full backend suite chạy nền.

---

## (G) Khuyến nghị cập nhật (bản gốc trước khi implement — giữ để đối chiếu)

> Nguyên tắc giữ nguyên: tái sử dụng cơ chế sẵn có, ≤200 dòng/file, ≤20 dòng/hàm. Các đề xuất **bị loại vì đã implement**: P0-2 (khung), P1-1, P1-2 (khung), P2-1, P2-2. Các đề xuất **bị loại vì trùng lặp**: P0-3 như bản gốc (sẽ đè lên `/api/engine/runs` đã có) — thay bằng việc **bind** route mới vào persistence có sẵn.

### P0 (2 mục, theo thứ tự ROI)

| # | Việc | File | Nội dung |
|---|---|---|---|
| **P0-A** | **Wire producer cho `ThreadState`** — biến P0-1 từ dead code thành feature | `ToolApprovalGate.ts` (đã có sẵn `pendingSnapshot()`/`restorePending()` nhưng không ai gọi), `ToolApprovalGate` ↔ `pi-workflow.ts`, `recall-cache.ts` | Tại mỗi approval request/resolve → `foldThreadState(prev, {type:'approval_requested'|'approval_resolved'})`; tại `peer_wait`/worker settle → `worker_waiting`/`worker_resolved`; tại LLM recall select → `recall_selected`. Checkpoint đã sẵn sàng nhận (`PipelineStateSchema.threadState`) — chỉ thiếu **người ghi**. Restore: gọi `restorePending(snapshot)` sau `loadPersistedState()`. |
| **P0-B** | **Biến `/api/agent-runs` thành thật hoặc xoá đi** | `HttpRouteRegistrar-routes.ts:109-110`, `agent-run-trigger.ts`, `agent-run-events.ts` | Bind `createRun` → `AgentPersistenceService.createRun` (đã có sẵn, `agent-persistence.ts:57-68`) thay vì `randomUUID()`; bind `onEvent` → path resume run (`loadRunState` + `resumeEngineRunForThread`). Nếu chưa bind được thì **đưa route ra ngoài** — trả về `runId` giả cho caller bên ngoài là một bug chủ động. Đồng thời thêm auth cho non-JWT caller (shared secret/hook token) vì CI/PR-bot không có JWT. |

### P1

| # | Việc | Ghi chú |
|---|---|---|
| **P1-A** | **Ẩn error đã resolve khỏi context** — nửa còn thiếu của P1-2 | Consumer: `transcript-compaction/turn-pruner.ts` đọc `ledger.active()`; unit lỗi đã `resolved` được drop, giữ 1 dòng ledger |
| **P1-B** | Hoàn thiện `ask_human`: event `human_input_requested` vào thread (qua P0-A) + `origin:'human'` trong `bus.send` + **unit test** | Hiện chỉ có notification, không có vòng đời |
| **P1-C** | **Unit test cho 6 module mới** không có test: `thread-state` (fold + parse fallback), `error-ledger` (count/resolve/escalate/reset), `agent-run-trigger` (idempotency, INVALID_ARGS, 400 body), `agent-run-events`, `tool-output-schemas` (SCHEMA_INVALID, error pass-through), `ask-human-tool` | Đây là lý do D1–D9 không bị bắt bởi suite trước review |
| **P1-D** | Mở rộng `TOOL_OUTPUT_SCHEMAS` sang các core tool còn lại + advertise `outputSchema` trong MCP definition | Registry hiện 1 tool |

### P2

| # | Việc | Ghi chú |
|---|---|---|
| **P2-A** | Fix semantics `thread-fork`: `lastEventSeq` = event count (không phải message count); **không copy** `pendingApprovals`/`waitingWorkers` sang fork | Fork giữa chừng approval hiện nhân đôi trạng thái |
| **P2-B** | Thêm production caller cho `forkThread` (spawn worker từ prefix) | Hiện chỉ có test gọi |
| **P2-C** | Fix hoặc xoá lệnh `/resume` legacy | `adapter-core.ts:231` `listPersistedPipelines()` trả `[]` → lệnh luôn báo "không có pipeline paused" dù có |
| **P2-D** | Golden test cho prompt của `sm-agent`/`sa-agent` (hiện chỉ cover worker + router) | Bổ trợ `prompts.golden.test.ts` |

---

## (H) Caveats

1. **Working tree không ổn định trong lúc review** — một tiến trình song song đã tạo/sửa 7 file 12-factor trong khoảng 19:59–20:36. Mọi số dòng trong report này là snapshot tại thời điểm đọc; các file có thể đã đổi.
2. **Backend full suite và extension full suite không chạy đồng thời với nhau** — chạy nối tiếp trong nền; số liệu là của từng lần chạy riêng.
3. **F6 còn 1 mỏ chứng cứ chưa đào sâu**: `extension/src/chat-panel/*` được 2 audit đọc nhưng vẫn có thể còn resume path khác chưa được liệt kê.
4. Không sửa bất kỳ file nào của tiến trình song song (trừ `tools.unit.test.ts` để khớp expected-list mà `bridge-wiring-session.test.ts` đã expect trước đó, và 2 entry vào `READ_ONLY_PEER_TOOLS` — cả hai đều là bổ sung cộng hưởng, không xung đột).

## (I) Tham chiếu

- Mapping report đang bị review: `documents/SA4E-445/12-FACTORS-MAPPING.md`
- Nguồn 12-factor: `humanlayer/12-factor-agents` (đọc 2026-11-29)
- File 12-factor được review: `extension/src/pi-workflow/session-host/{thread-state,error-ledger,thread-fork}.ts`, `extension/src/pi-workflow/peer/ask-human-tool.ts`, `backend/src/engine/tools/tool-output-schemas.ts`, `backend/src/engine/api/{agent-run-trigger,agent-run-events}.ts`, `extension/src/pi-workflow/peer/__tests__/prompts.golden.test.ts`
- File được sửa trong đợt review này: `backend/src/config/CoreTools.ts`, `backend/src/engine/query/{query-search,query-layer}.ts`, `backend/src/engine/tools/module-context-tool.ts`, `extension/src/pi-workflow/peer/approval-read-only-tools.ts`, `extension/src/pi-workflow/session-host/turn-tool-digest.ts`, `extension/src/pi-agent/extensions/tool-definitions.ts`, `extension/src/pi-agent/tool-loadout.ts`, `extension/src/__tests__/peer/tools.unit.test.ts`, `extension/src/pi-agent/__tests__/context-governance-escalation.integration.test.ts` + 2 file test mới
