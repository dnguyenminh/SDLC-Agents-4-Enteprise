# SA4E-445 — Runtime Defect Diagnosis: Phiên 16K Local LLM (qwen-text) thất bại — không xuất báo cáo cuối

| | |
|---|---|
| **Ticket** | SA4E-445 — 16K Local LLM Resilience |
| **Loại phân tích** | ROOT-CAUSE DIAGNOSIS (READ-ONLY — không sửa code) |
| **Bằng chứng runtime** | `chat-sm-agent-phoi-hop-team-20261120-041131.md` (146 messages, 115 tool calls, model qwen-text 16K, autopilot) |
| **Ngày** | 2026-11-20 |
| **Đối chiếu** | `documents/SA4E-445/REVIEW-CORE-RESILIENCE.md` (static review 9/10 ✅, 1/10 ⚠️ Partial) |
| **Phương pháp** | Đọc log thất bại → trace code thật từng cơ chế (file:line) → đối chiếu claim trong static review → xác định coverage gap giữa tests và runtime |

---

## 1. Tóm tắt điều hành

Phiên `/sm-agent phối hợp team review project` (model qwen-text 16K) chạy 14 phút (03:54:21 → 04:08:32), thực hiện **115 tool calls**, đọc được dữ liệu giá trị (tsc-errors.txt với 33 TS errors, kết quả vitest 868 pass), nhưng **kết thúc đột ngột không có báo cáo cuối cùng** cho user. Chat dừng ngay tại tool result thứ 3 của `circuit-breaker` (04:08:32) — không có notice recovery, không có fallback markdown, không có thông báo lỗi.

**Kết luận chính:** Static review của SA4E-445 xác nhận "code tồn tại, 122/122 tests pass" là đúng ở mức unit — nhưng **3 trong 4 cơ chế resilience then chốt đều có defect chỉ bộc lộ ở runtime thật**, và cả 3 đều bị **mock assumption trong tests che khuất**:

1. **Evidence Store ghi và đọc bằng 2 khóa khác nhau** → mọi bằng chứng ghi lúc checkpoint đều chảy vào store mà không reader nào truy vấn → Final Synthesis nhận "0 bằng chứng".
2. **Cổng recovery của stream-loop bị bypass bởi heuristic kiểm tra text** (`startsWith('⚠️')`) → lượt synthesis bị trip #3 giết chết → loop return `done` im lặng → không báo cáo, không fallback, không lỗi.
3. **Không có cơ chế hard-stop** sau lệnh "STOP exploring and immediately synthesize" — ngược lại, prompt tiếp theo ra lệnh ngược lại ("Do NOT stop or terminate the analysis yet") và guard mới được tạo lại từ đầu (25 tool calls + token estimate reset) mỗi prompt.

---

## 2. Bảng tổng kết S1–S4

| # | Triệu chứng | Root Cause (file:line) | Severity |
|---|-------------|------------------------|----------|
| **S1** | Evidence store RỖNG lúc synthesis dù 115 tool calls đã khám phá (đã có 33 TS errors, vitest results trong context) | **(a) Key mismatch ghi/đọc:** ghi qua `resolveSessionId(session)` → pi `session.sessionId` (`turn-executor.ts:169-173`, `dynamic-tool-budget.ts:149-161`); đọc qua `tabId` (`adapter-session-turns.ts:279` → `batch-continuation-bridge.ts:71,90`, `session-turn-stream-loop.ts:74`, `interrupted-turn-summary.ts:72,124`, `session-eviction-hook.ts:102`). **(b) Write path duy nhất chỉ ghi stub trip-message** (`dynamic-tool-budget.ts:128-147` — call site production duy nhất của `addEvidence`), không bao giờ capture tool results. **(c) Silent skip** khi `!sessionId \|\| !meta` (`dynamic-tool-budget.ts:133`) | **Critical** |
| **S2** | Final Synthesis Pass không chạy / output không đến user; chat kết thúc đột ngột sau trip #3 | **Bypass recovery qua heuristic text:** `session-turn-stream-loop.ts:254` — điều kiện thoát `(!sawToken \|\| res.text.startsWith('⚠️'))` sai khi model đã stream prose trước abort: `handlePromptAbort` **append** ⚠️ SAU prose (`turn-executor.ts:120`) → `startsWith('⚠️')` = false → loop return `kind:'done'` tại dòng 261-270, **bỏ qua** `maybeRecoverInterruptedTurn` (dòng 273) và `emitExhaustedNotice` (dòng 287). Ngoài ra `attemptInterruptedTurnSummary` await promptTurn **không có timeout** (`interrupted-turn-summary.ts:149`) | **Critical** |
| **S3** | Agent bỏ qua lệnh "STOP exploring and immediately synthesize" trong trip message, tiếp tục gọi tool | **Không có enforcement, và prompt tiếp theo ra lệnh NGƯỢC lại:** `buildBatchContinuationPrompt` dòng 91 (`stream-loop-continuation.ts:91`): *"Do NOT stop or terminate the analysis yet. Proceed to continue scanning…"* đè trực tiếp lên trip message; guard được **tạo mới mỗi promptSession** (`turn-executor.ts:170` trong `promptSession`) → budget 25 calls + token estimate **reset** ở mỗi batch/synthesis turn; trip message chỉ là text trong tool result — không có flag session-level chặn tool call sau trip | **High** |
| **S4** | Token budget đốt lãng phí bởi 43 lần sandbox_exec thất bại lặp lại (32 lần "Sandbox execution denied", 12 MODULE_NOT_FOUND), agent không học từ lỗi | **Repetition detection không phủ tool-call pattern:** (a) `AssistantRepetitionMonitor` chỉ giám sát **text** stream (`session-turn-stream-loop.ts:114-115,130-135,149-159`); (b) guard phát hiện failing call chỉ khi **đúng `(toolName, args)` giống hệt 3 lần** (`repetitive-tool-call-detector.ts:37-41`, `repetitive-tool-call-guard.ts:108-114`) — agent mỗi lần dùng executable/args khác nhau; (c) sandbox_exec không nằm trong `SEARCH_TOOLS` (`repetitive-tool-call-detector.ts:9`); (d) **denied results không được đánh dấu isError** → `handleEnd` rẽ nhánh else **reset** bộ đếm fail (`repetitive-tool-call-guard.ts:129-130`) | **High** |

---

## 3. Timeline sự cố (từ log thật)

| Thời điểm | Log line | Sự kiện |
|-----------|----------|---------|
| 03:54:21 | 8 | User: `/sm-agent phối hợp team review project để tìm lỗi nhé` |
| 03:54:49 → 03:55:25 | 756, 788, 1259, 1298, 1332, 1388 | Chuỗi sandbox_exec thất bại: `npm` ENOENT → `npx` EXECUTABLE_NOT_ALLOWED → `tsc` EXECUTABLE_NOT_ALLOWED → `node …vitest` MODULE_NOT_FOUND ×2 — **không cơ chế nào can thiệp** (S4) |
| 03:55 → 04:02 | — | ~20 tool calls khác; agent chuyển sang static review + code-intel tools; đọc được `tsc-errors.txt` (33 TS errors), vitest results |
| **04:02:09** | 7575 | **Trip #1** — `circuit-breaker` TOOL_BUDGET_REACHED (25 calls). Guard ghi checkpoint evidence vào store khóa **pi-sessionId** (S1-a) |
| 04:02:09 | 7595 | Notice "📦 Batch exploration checkpoint" → batch continuation prompt phát ra với **evidence summary RỖNG** (đọc store khóa **tabId**) nhưng lại **khẳng định bằng chứng đã được lưu** (`stream-loop-continuation.ts:89`) (S1, S3) |
| 04:02:19 → 04:08:03 | — | Batch 2/5: ~85 tool calls nữa (tổng ~110). Agent tự phát hiện file probe viết bằng `write` "biến mất" (eviction confusion) |
| **04:08:03** | 11432 | **Trip #2** — `circuit-breaker` TOKEN_HEADROOM_REACHED (70% usable, theo **estimate**) trên tool `read`. → Synthesis được schedule (`tryAdvanceBatchOrSynthesis` nhánh 2) |
| 04:08:03 | 11452 | Notice "📋 Synthesizing final report from accumulated evidence…" |
| 04:08:03 | 11461 | Model (trong synthesis turn): *"The evidence store is empty — no errors or violations recorded. But I need to be honest and complete. Let me finish the actual investigation."* — **model nhìn thấy 0 bằng chứng → tự ý tiếp tục điều tra** (S1, S3) |
| 04:08:09 → 04:08:32 | 11510–12271 | Synthesis turn: ~10 tool calls nữa (read ENOENT, ls ×3, read llm-secret-keys.ts, read backend-url.ts, grep ×2 với kết quả lớn) — **guard mới cho phép thêm 25 calls** (S3) |
| **04:08:32** | 12275 | **Trip #3** — `circuit-breaker` TOKEN_HEADROOM_REACHED trên tool `grep` → `session.abort()` |
| 04:08:32 | 12289 (EOF) | **KẾT THÚC ĐỘT NGỘT.** Không có "Lượt thực thi đạt giới hạn…" (recovery notice), không có fallback "Báo cáo tổng kết quá trình thực thi", không có chat:error. User không nhận được báo cáo (S2) |

Xác minh phủ định: grep toàn bộ log cho `tóm tắt|Lượt thực thi|Báo cáo tổng kết` → **0 kết quả** sau trip #3 → flow recovery không bao giờ được thực thi (không phải bị timeout giữa chừng sau khi notice đã phát).

---

## 4. Trace chi tiết từng flow

### 4.1 S1 — Evidence Store: ghi vào hư không (Critical)

**Kiến trúc thiết kế (theo claim mục 6):** tool results/findings tích lũy vào `SessionEvidenceStore` (RAM + đĩa `.pi/sessions/{sessionId}/evidence-store.json`), exempt khỏi eviction, và được bơm vào Final Synthesis prompt để model xuất báo cáo "trung thực 100%".

**Trace write path (lúc guard trip):**

1. Guard trip TOOL_BUDGET/TOKEN_HEADROOM → `trip()` tại `repetitive-tool-call-guard.ts:66-81` → `recordBatchCheckpointEvidence(options?.sessionId, options?.workspaceRoot, { tripMessage, totalCalls, usedTokens })`.
2. `options.sessionId` đến từ `promptSession` (`turn-executor.ts:169-170`): `const sessionId = resolveSessionId(session, getFile);`
3. `resolveSessionId` (`dynamic-tool-budget.ts:149-161`): ưu tiên `session.id` → `session.sessionId` → fallback basename của session file. **AgentSession thật của pi-coding-agent expose `get sessionId(): string`** (`node_modules/@earendil-works/pi-coding-agent/dist/core/agent-session.d.ts:478`) → trả về **pi session UUID**.
4. `recordBatchCheckpointEvidence` (`dynamic-tool-budget.ts:128-147`): `getOrCreateEvidenceStore(pi-sessionId, workspaceRoot).addEvidence(...)` → store instance khóa `pi-sessionId`, đĩa `.pi/sessions/{pi-sessionId}/evidence-store.json`.

**Trace read path (lúc batch continuation / synthesis / recovery):**

- Adapter truyền `sessionId: tabId` vào stream loop (`adapter-session-turns.ts:279`) — `tabId` là **UUID của webview tab** (log: `8a31fe75-886a-479a-92c4-702af3c9c802`), hoàn toàn khác pi session id.
- Mọi reader dùng khóa tabId:
  - `checkBatchBudgetOrHeadroomTrip` — `session-turn-stream-loop.ts:72-89`
  - `prepareNextBatchPrompt` — `batch-continuation-bridge.ts:71`
  - `prepareFinalSynthesisPrompt` — `batch-continuation-bridge.ts:90`
  - `hasSubstantiveTurnWork` — `interrupted-turn-summary.ts:53`
  - `buildInterruptedSummaryPrompt` / fallback — `interrupted-turn-summary.ts:72,124`
  - Eviction exemption — `host-resources.ts:102` (`sessionId: p.opts.tabId`)
- `getOrCreateEvidenceStore` (`session-evidence-store.ts:109-117`) tạo **store instance riêng cho mỗi key** (in-memory Map + file đĩa riêng) → store chứa checkpoint record (khóa pi-sessionId) **không bao giờ** được bất kỳ reader nào (khóa tabId) nhìn thấy.

**Defect (b) — write path hẹp (xác nhận D-3 của static review, và nghiêm trọng hơn):** grep toàn `extension/src` cho `addEvidence`: **production chỉ có 1 call site** — `dynamic-tool-budget.ts:138`. Không có auto-capture tool results ở bất kỳ đâu:

- 33 TS errors trong `tsc-errors.txt` đã được model đọc → **không bao giờ** vào store.
- Kết quả vitest 868 pass → không vào store.
- Ngay cả checkpoint record cũng chỉ là **stub**: category `architectural_violation`, title "Batch Checkpoint: …", snippet `toolCalls=N, usedTokens=N` — không chứa phát hiện thật nào.

**Defect (c) — silent skip:** `dynamic-tool-budget.ts:133`: `if (!sessionId || !meta) return;` + `catch { /* best-effort */ }` (dòng 144-146) — nếu `resolveSessionId` trả undefined (session mock/mockless), việc ghi bị bỏ qua **không log, không cảnh báo**.

**Hệ quả quan sát được trong log:** synthesis prompt chứa literal `Dưới đây là toàn bộ 0 bằng chứng… Không có lỗi hoặc bằng chứng vi phạm nào được ghi nhận.` (`final-synthesis-reviewer.ts:9-10, 29`) → model nhìn thấy mâu thuẫn "bạn vừa làm 115 tool calls" vs "0 bằng chứng" → mất tin cậy vào cơ chế → tự quyết định điều tra lại (chân đỡ cho S3).

**Lưu ý thêm:** `buildBatchContinuationPrompt` (`stream-loop-continuation.ts:89`) **khẳng định sai** với model: *"Evidence and findings from the previous batch have been saved to the Session Evidence Store"* — trong khi `summaryPart` rỗng (evidenceCount=0). Model tại log line 7604 đã tin lời này ("The system says 'Batch 2 of 5' and there's accumulated evidence") rồi sau đó phát hiện store trống → mâu thuẫn kép.

---

### 4.2 S2 — Recovery bị bypass, turn kết thúc im lặng (Critical)

**Flow thiết kế (theo claim mục 10):** trip → `tryAdvanceBatchOrSynthesis` → Final Synthesis Pass → nếu vẫn lỗi → `maybeRecoverInterruptedTurn` → `attemptInterruptedTurnSummary` → fallback markdown → "user luôn nhận báo cáo".

**Trace thực tế trip #3 (trong synthesis turn, `hasSynthesized = true`):**

1. Guard trip TOKEN_HEADROOM trên `grep` → `notifyRepetitiveTrip` (synthetic tool event — chính là entry cuối trong log) → `session.abort()` (`repetitive-tool-call-guard.ts:80`).
2. `session.prompt()` reject AbortError → `promptSession` catch → `handlePromptAbort` (`turn-executor.ts:113-132`): `repetitiveGuard.isBatchBudgetReached()` = true → **append** `⚠️ TOKEN_HEADROOM_REACHED…` vào `collector.text` (dòng 120) + `stopReason = 'batch-budget-reached'` (dòng 121) → resolve bình thường.
   - **Điểm mấu chốt:** `collector.text` lúc này = `"<prose model đã stream>\n\n⚠️ TOKEN_HEADROOM_REACHED…"` — trong synthesis turn, model đã stream prose *"The evidence store is empty. Let me finish the investigation…"* (log 11472) nên text **không bắt đầu bằng ⚠️**.
3. Stream loop (`session-turn-stream-loop.ts`), iteration synthesis:
   - `tryAdvanceBatchOrSynthesis` (dòng 235): nhánh 1 cần `!isHeadroom` — false; nhánh 2 cần `!hasSynthesized` — `hasSynthesized` đã `true` → **null**.
   - Dòng 253-254: `stopReason === 'batch-budget-reached'` ✓ NHƯNG `(!sawToken || res.text.startsWith('⚠️'))` → `sawToken = true` (prose đã stream) **và** `startsWith('⚠️') = false` (prose đứng trước) → **điều kiện FALSE → không `break`**.
   - Dòng 261-270: **`return { kind: 'done', res, … }`** — thoát vòng loop bằng lối ra "hoàn thành bình thường".
4. **Hệ quả:** `maybeRecoverInterruptedTurn` (dòng 273-285) và `emitExhaustedNotice` (dòng 287) **không bao giờ được thực thi** — chúng chỉ chạy sau lối ra `break`.
5. Caller `trySessionTurn` (`adapter-session-turns.ts:299-327`): `outcome.kind === 'done'` → `finalText = "<prose>\n\n⚠️ TOKEN_HEADROOM_REACHED…"` → `sawToken = true` nên không re-emit → `emitComplete` → push vào history → **turn kết thúc "thành công" với đoạn prose dở dang + cảnh báo**. User không nhận được báo cáo, không nhận được lỗi, không nhận được fallback.

**Tại sao trip #2 lại hoạt động còn trip #3 thì không?** Ở trip #2 (batch-2 turn), `hasSynthesized` còn `false` → nhánh 2 của `tryAdvanceBatchOrSynthesis` kích hoạt **chỉ dựa vào `stopReason`** (`batch-continuation-bridge.ts:29` — `isBatchBudgetReachedResult` check `stopReason` trước, không cần text) → synthesis được schedule. Còn trip #3 rơi vào iteration đã `hasSynthesized=true` → cả 2 nhánh đều chết → rơi xuống heuristic text defective ở dòng 254.

**Defect phụ (bom hẹn giờ):** `attemptInterruptedTurnSummary` (`interrupted-turn-summary.ts:148-159`) await `input.promptTurn(...)` **không bọc `createTimeoutRace`** — khác với loop chính (dòng 166). Nếu recovery từng chạy và provider cục bộ treo, turn sẽ treo vĩnh viễn. Trong sự cố này recovery không chạy nên chưa bộc lộ, nhưng đây là lỗ hổng cùng cụm.

**Defect phụ 2:** ngay cả khi recovery chạy được, `buildInterruptedFallbackMarkdown(records.length=0, …)` sẽ xuất báo cáo stub "Số bằng chứng ghi nhận trong Evidence Store: 0" — vô giá trị vì S1. **Sửa dòng 254 một mình là không đủ.**

---

### 4.3 S3 — "STOP and synthesize" bị countermand, budget reset mỗi prompt (High)

**Không có hard enforcement:**

- Trip message (`dynamic-tool-budget.ts:16-20`) chỉ là **text trong tool result** — LLM hoàn toàn có thể bỏ qua (và đã bỏ qua).
- Sau `trip()`, guard chỉ (a) set flag nội bộ, (b) emit synthetic tool event, (c) gọi `session.abort()` (`repetitive-tool-call-guard.ts:66-81`). Flag này **sống và chết trong closure của một promptSession** — không có state session-level nào được truyền sang prompt kế tiếp.

**Countermand instruction (xung đột mệnh lệnh):**

- Trip message: *"STOP exploring and immediately synthesize your final findings…"* (`dynamic-tool-budget.ts:17,20`).
- Prompt kế tiếp (batch continuation) do chính hệ thống tạo: *"Do NOT stop or terminate the analysis yet. Proceed to continue scanning the REMAINING unscanned areas…"* (`stream-loop-continuation.ts:91`).
- Model nhỏ 16K ưu tiên instruction **mới nhất và dài nhất** → tiếp tục khám phá. Đây không phải model "bất tuân" — đó là **xung đột chỉ thị do design tạo ra**.

**Budget reset mỗi prompt (nhân đôi/ngân sách):**

- `promptSession` tạo **guard mới cho mỗi prompt** (`turn-executor.ts:170` gọi `createRepetitiveToolCallGuard` trong thân hàm, mỗi lần gọi promptSession).
- Mỗi guard mới: `totalToolCallsInTurn = 0`, `maxCalls = 25` (16K), `usedTokens = approxHistoryTokens` ( underestimate — chỉ cộng `turnText + replyText` prose, `turn-executor.ts:29-31`, **không gồm** system prompt, tool schemas, thinking tokens, tool-call/results overhead).
- Thực tế trong sự cố: batch 1 (25 calls) → batch 2 (~85 calls, trip bởi headroom estimate) → **synthesis turn được cấp thêm ~25 calls nữa** (~10 đã dùng trước khi trip #3) → tổng 115+ calls dù trip message đã ra lệnh dừng từ call thứ 25.
- Token accounting của guard chỉ đếm: args (`observeStart:139`), result (`observeEnd:152`), text delta (`observeTextDelta:158-164`). **Thinking delta không được đếm** — với model reasoning như qwen (thinking blocks rất lớn trong log), phần context này "vô hình" với headroom guard.

---

### 4.4 S4 — Repetition detection không thấy doom-loop của tool calls (High)

**Số liệu từ log:** 43 calls `sandbox_exec`, trong đó 32 lần trả "Sandbox execution denied" (HTTP 403 EXECUTABLE_NOT_ALLOWED / HTTP 500 ENOENT / …) và 12 lần MODULE_NOT_FOUND — cùng một pattern thất bại lặp lại suốt 14 phút, không cơ chế nào can thiệp.

**Trace từng lớp phát hiện lặp:**

1. **AssistantRepetitionMonitor (Gap #2)** — chỉ `push(token)` cho **thinking/answer text stream** (`session-turn-stream-loop.ts:130-135,149-159`). Không nhìn thấy tool-call patterns. Static review mục 2 claim "✅ Implemented" đúng — nhưng phạm vi chỉ là text repetition.
2. **RepetitiveToolCallGuard — failing call:** `handleFailingCall` (`repetitive-tool-call-guard.ts:108-114`) đếm theo `callKey = toolName:::serializeArgs(args)` (`repetitive-tool-call-detector.ts:37-41`) — **exact match**. Agent mỗi lần dùng executable khác (`npm`, `npx`, `tsc`, `node` với args khác nhau, cwd khác nhau) → mỗi key xuất hiện ≤2 lần → không bao giờ đạt ngưỡng 3.
3. **isError classification:** các kết quả "Sandbox execution denied (HTTP 403/500)" đi vào event stream **không mang isError** (log hiển thị "sandbox_exec — completed") → `handleEnd` rẽ nhánh **else** tại `repetitive-tool-call-guard.ts:130`: `lastFailedKey = null; consecutive = 0;` — tức là **mỗi denied result còn chủ động RESET bộ đếm failure**. Ngay cả khi agent lặp đúng args, hệ thống cũng khó trip.
4. **Empty-search monitor:** `SEARCH_TOOLS = {'find','grep','ls'}` (`repetitive-tool-call-detector.ts:9`) — `sandbox_exec` không thuộc tập này → `checkEmptySearches` bỏ qua.
5. **Ping-pong cycle:** yêu cầu chuỗi callKey lặp chu kỳ chính xác (`repetitive-tool-call-detector.ts:71-82`) — args biến đổi mỗi lần → không match.

**Kết luận:** hệ thống có 4 lớp chống lặp (text monitor, failing-call guard, empty-search, ping-pong) nhưng **không lớp nào giám sát "cùng một tool thất bại lặp lại với args khác nhau"** — pattern phổ biến nhất của agent nhỏ. ~35 tool calls (≈30% budget 115 calls) bị đốt vào doom-loop này, gián tiếp đẩy turn đến trip #2/#3 sớm hơn và làm nghèo context hữu ích.

---

## 5. Fix plan đề xuất (chưa implement)

### S1 — Evidence Store (Critical)

| # | Fix | File đích |
|---|-----|-----------|
| S1-F1 | **Thống nhất một khóa evidence end-to-end**: adapter (chủ sở hữu `tabId`) truyền `sessionId` trực tiếp vào `createSessionPromptTurn` → `promptSession` → `createRepetitiveToolCallGuard`, thay vì `resolveSessionId(session)` suy diễn từ AgentSession. Hoặc: chọn pi-sessionId làm khóa chuẩn và đổi TẤT CẢ reader sang khóa đó — quyết định một lần, một khóa duy nhất | `turn-executor.ts:169-173`, `dynamic-tool-budget.ts:149-161`, `adapter-session-turns.ts:279`, `host-resources.ts:102` |
| S1-F2 | **Auto-capture evidence tại `tool_execution_end`**: hook phân loại result (compiler error patterns, test failure, denied/ENOENT, exitCode≠0) → `addEvidence` với `toolCallId` + `filePath` + snippet giới hạn (vd ≤300 chars). Lớn hơn D-3 của static review: cần capture, không chỉ checkpoint stub | hook mới trong turn guards / `pi-event-mapper`, ghi qua `session-evidence-store.ts` |
| S1-F3 | Checkpoint phải dump **digest của batch** (danh sách tool calls + kết quả chính), không chỉ trip message | `dynamic-tool-budget.ts:128-147` |
| S1-F4 | Bỏ silent skip: khi `!sessionId` hoặc `addEvidence` ném lỗi → `logger.warn` + telemetry | `dynamic-tool-budget.ts:133,144-146` |
| S1-F5 | Bỏ/kẹp lời khẳng định sai "Evidence … have been saved" khi store trống; thay bằng trạng thái thật (ví dụ "0 bằng chứng đã ghi — hãy ghi evidence bằng …") | `stream-loop-continuation.ts:89` |

### S2 — Recovery bypass (Critical)

| # | Fix | File đích |
|---|-----|-----------|
| S2-F1 | **Thay heuristic text bằng flag có cấu trúc**: `SessionTurnResult` thêm field `tripMessage?: string` do `handlePromptAbort` set trực tiếp; điều kiện thoát dòng 254 dùng `stopReason`/`tripMessage` (batch-budget-reached hoặc circuit-breaker → **luôn break**), xóa hoàn toàn `res.text.startsWith('⚠️')` | `session-turn-stream-loop.ts:253-259`, `turn-executor.ts:113-132` |
| S2-F2 | **Không bao giờ thoát tripped turn bằng `done` im lặng**: khi `hasSynthesized=true` và turn kết thúc bằng trip/abort → bắt buộc đi qua `maybeRecoverInterruptedTurn` (fallback markdown ít nhất), hoặc re-run synthesis với prompt rút gọn | `session-turn-stream-loop.ts:261-287` |
| S2-F3 | Bọc `promptTurn` trong `attemptInterruptedTurnSummary` bằng `createTimeoutRace` (dùng `input.timeoutMs`) | `interrupted-turn-summary.ts:149` |
| S2-F4 | Fallback markdown phải hữu ích khi store trống: liệt kê tóm tắt tool activity (đếm theo tool, các result lớn cuối) thay vì "0 bằng chứng" | `interrupted-turn-summary.ts:88-109` |

### S3 — Enforcement & instruction consistency (High)

| # | Fix | File đích |
|---|-----|-----------|
| S3-F1 | **Session-level phase flag** (`must-synthesize`) sống qua các continuation prompt trong stream loop: khi flag bật, mọi exploration tool call trong prompt sau đó bị chặn ở lớp guard/tool-result (trả về synthetic error "SYNTHESIS REQUIRED") hoặc chuyển ngay sang redirect prompt 1 lần rồi hard-stop | `session-turn-stream-loop.ts`, `turn-executor.ts`, guard |
| S3-F2 | Loại bỏ xung đột chỉ thị: batch continuation prompt phải **thừa nhận trip message** và giới hạn số batch còn lại; với trip TOKEN_HEADROOM (batch cuối) không được ra lệnh "Do NOT stop" | `stream-loop-continuation.ts:77-94` |
| S3-F3 | **Carry-over budget xuyên prompt**: tổng tool calls của cả turn (đã có `totalToolCalls` ở stream loop dòng 105) phải được truyền vào guard mới làm `initialCalls`, và ceiling tổng được enforce; token estimate khởi đầu phải gồm usage thật của session (đọc từ `assistant.usage` của transcript, không chỉ prose) | `turn-executor.ts:28-32,170`, guard options |

### S4 — Tool-call repetition monitor (High)

| # | Fix | File đích |
|---|-----|-----------|
| S4-F1 | Theo dõi failure **theo tool name** bất kể args: N lần fail/denied liên tiếp của cùng tool (vd `sandbox_exec` ≥3) → trip với guidance "switch strategy" | `repetitive-tool-call-guard.ts:108-131`, `repetitive-tool-call-detector.ts` |
| S4-F2 | Classify "Sandbox execution denied (HTTP …)" / "spawn … ENOENT" là **failing result** (pattern matching trên result text) thay vì success | detector + event mapping |
| S4-F3 | Bổ sung `sandbox_exec` (và các execution tools) vào tập được giám sát empty/failed-result | `repetitive-tool-call-detector.ts:9` |
| S4-F4 | Đếm thinking tokens vào `usedTokens` của guard (thinking_delta) để headroom phản ánh context thật | `repetitive-tool-call-guard.ts:158-164` |

---

## 6. Đối chiếu claim SA4E-445 (static review) vs runtime thực

| Claim (REVIEW-CORE-RESILIENCE.md) | Verdict static | Bằng chứng runtime | Đánh giá lại |
|---|---|---|---|
| **Mục 6 — Evidence Map-Reduce**: "Phục vụ Final Synthesis — có: `prepareFinalSynthesisPrompt()` đọc toàn bộ evidence store" | ⚠️ Partial (D-2, D-3) | Synthesis prompt chứa literal "0 bằng chứng" (log 11461) — store đọc qua `tabId`, ghi qua pi-sessionId; write path duy nhất chỉ ghi stub. **Review đã thấy D-3 (write hẹp) nhưng KHÔNG thấy key mismatch — nguyên nhân khiến ngay cả checkpoint stub cũng vô hình** | **Claim chưa phủ case thực tế.** Cơ chế "phục vụ Final Synthesis" **không hoạt động ở runtime** dù mọi unit test xanh |
| **Mục 10 — Graceful Abort & Auto-Recovery**: "user luôn nhận báo cáo"; test `session-turn-stream-loop.test.ts:474` | ✅ Implemented | Chat kết thúc đột ngột, không báo cáo/fallback/error (log kết thúc tại 12289). Recovery bị bypass bởi heuristic `startsWith('⚠️')` khi model stream prose trước abort | **Claim SAI cho case "trip trong synthesis turn với prose đã stream"** — đúng là case xảy ra trong sự cố |
| **Mục 8 — Dual-Trigger Dynamic Threshold** | ✅ Implemented | Cơ chế trip hoạt động (3 lần trip), nhưng: (a) token accounting là estimate lệch (không đếm thinking, không có baseline session); (b) guard reset mỗi prompt → tổng budget thực tế ≈ 25+25+25… không giới hạn ở "25/turn" như claim | Cơ chế có, **ngữ nghĩa "budget per turn" không đúng ở chuỗi continuation** |
| **Mục 2 — Gap #2 Repetition Monitor** | ✅ Implemented | Monitor chỉ phủ text; 43 sandbox_exec failures (32 denied, 12 MODULE_NOT_FOUND) không bị phát hiện | Claim đúng trong phạm vi hẹp; **không phủ tool-call pattern** — pattern phổ biến nhất của model nhỏ |

### 6.1 Coverage gap giữa tests và runtime (tại sao 122/122 pass nhưng runtime vỡ)

| # | Gap | Test hiện tại | Runtime thật |
|---|-----|---------------|--------------|
| TG-1 | **Key mismatch không được test**: mock session đặt `id: sessionId` đúng bằng khóa reader | `turn-executor-batch-checkpoint.test.ts:30` (`return { id: sessionId, … }`) + đọc store cùng khóa (dòng 71) — PASS | Real `AgentSession.sessionId` (pi UUID, `agent-session.d.ts:478`) ≠ `tabId` (webview UUID) → ghi 1 store, đọc 1 store khác |
| TG-2 | **Textless-abort assumption**: test abort khi chưa stream token nào | `session-turn-stream-loop.test.ts:489-494` — throw AbortError ngay, không gọi `onToken` | Model stream prose trước abort → `sawToken=true` + text không bắt đầu ⚠️ → lối ra `done` (dòng 261) bypass recovery |
| TG-3 | **Marker-as-full-text assumption**: mock trả text chứa marker là TOÀN BỘ text | `session-turn-stream-loop.test.ts:200-262`, `batch-continuation-bridge.test.ts` | `handlePromptAbort` **append** ⚠️ vào CUỐI prose (`turn-executor.ts:120`) → `startsWith('⚠️')` false |
| TG-4 | **Pre-seeded evidence**: test tự bơm evidence vào store cùng khóa trước khi chạy | `session-turn-stream-loop.test.ts:480-485`, `528-536` | Production không có gì tự bơm (S1) — store rỗng tại mọi reader |
| TG-5 | **In-memory store, không workspaceRoot**: disk persistence không được test trong loop path | các test gọi `getOrCreateEvidenceStore(sessionId)` không truyền workspaceRoot → `storagePath` undefined | Production luôn có workspaceRoot → file đĩa per-key; purge/GC tương tác khác |
| TG-6 | **Không có test "trip trong synthesis turn"** (hasSynthesized=true rồi trip lần nữa) | không tồn tại | Đây chính là killer path của sự cố |
| TG-7 | **Không có test cross-turn budget accumulation** (fresh guard mỗi prompt) | không tồn tại | 25+25+25… calls xuyên batch/synthesis |
| TG-8 | **Không có test tool-category repetition** (cùng tool fail với args khác nhau) | guard tests chỉ lặp **đúng args** (`turn-guards.test.ts`) | 43 sandbox_exec failures không bị phát hiện |
| TG-9 | **Không có integration test với model local 16K thật** cho chuỗi >100 tool calls | toàn bộ 122 tests là unit/mock | Toàn bộ resilience stack chưa từng chạy qua một hội thoại thật dài |

**Kết luận coverage:** static review đúng ở mức "code tồn tại + wiring tĩnh + unit test xanh", nhưng 3 defect Crital/High (S1-a key mismatch, S2 heuristic bypass, S3 budget reset) đều nằm ở **điểm nối giữa các tầng** mà mọi test mock hóa — chính là dạng missing integration coverage. Khuyến nghị: bổ sung (1) integration test chạy real `createHost` + real `AgentSession` (mock provider) với tabId ≠ pi-sessionId, (2) test end-to-end "N trips → user PHẢI nhận được text không rỗng và không phải stub", (3) test trip-during-synthesis với prose đã stream, (4) test tool-category repetition với sandbox_exec-like tool.

---

## 7. Phụ lục — Bằng chứng log (chat-sm-agent-phoi-hop-team-20261120-041131.md)

| Line | Nội dung |
|------|----------|
| 5 | "Messages: 146 (115 tool calls)" |
| 7575–7589 | Trip #1: `circuit-breaker` TOOL_BUDGET_REACHED (04:02:09) |
| 7595 | "_(📦 Batch exploration checkpoint — saving evidence & continuing next batch…)_" |
| 7604 | Model thinking: "The system says 'Batch 2 of 5' and there's accumulated evidence…" |
| 11432–11446 | Trip #2: `circuit-breaker` TOKEN_HEADROOM_REACHED, toolName `read` (04:08:03) |
| 11452 | "_(📋 Synthesizing final report from accumulated evidence…)_" |
| 11461 | Model thinking: "The evidence store is empty — no errors or violations recorded. …Let me finish the actual investigation." |
| 11510–12271 | Synthesis turn tiếp tục ~10 tool calls (read/ls/grep, kết quả lớn) |
| 12275–12289 | Trip #3: `circuit-breaker` TOKEN_HEADROOM_REACHED, toolName `grep` (04:08:32) → **EOF, không có gì sau đó** |

Số liệu đếm từ log: `sandbox_exec` ×43; "Sandbox execution denied" ×32; "MODULE_NOT_FOUND" ×12; grep `tóm tắt|Lượt thực thi|Báo cáo tổng kết` sau trip #3 → 0 kết quả.

---

*Biên soạn bởi dev-agent (root-cause diagnosis, READ-ONLY). Không thay đổi code trong phạm vi phân tích này.*
