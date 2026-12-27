# SDLC Harness v2 — Kiến trúc Thống nhất: Model-Agnostic Anti-Hallucination & Tối ưu Pi Harness

> **Nguồn hợp nhất:**
> 1. RFC Model-Agnostic Anti-Hallucination Harness (Doer → Checker → Deterministic Gate — NotebookLM `d32a3494-a2f5-4d01-a1b7-2dfd6d30e82d`).
> 2. Nguồn `04 — Ý tưởng Tối ưu Pi Harness: Prefix Cache, Session Tree JSONL, Hashline & Git Rewind (v2)` (`77155ecb-7a26-481b-b093-fcf1b7e21a7a`).
>
> **Nền tảng kế thừa:** Branch `SA4E-445` @ `664aafe4` (Canonical Gate FULL #49 PASS: `806` files / `6.233` pass + `4` skip / `0` fail, bundle `B8DC6356…`, fix-marker `28/28`, fix-real `57/57`, `0` size violations).  
> **Trạng thái release:** Giữ nguyên `1.56.0` chưa publish công khai; chỉ gắn nhãn Production sau khi hoàn tất Milestone 1–3 & chứng nhận đa model (`1.57.0`).

---

# PHẦN 1 — KIẾN TRÚC THỐNG NHẤT & QUY TẮC PHÂN TÁCH 2 TRỤC

## 1. Nguyên tắc bất biến: Phân tách 2 trục để KHÔNG xung đột

Để vừa **chạy tốt trên mọi model (Model-Agnostic)**, vừa **chống ảo giác ở mọi tầng**, vừa **tận dụng tối đa Prefix Cache mà không gây regression OOM trên 16K**, kiến trúc tách rạch ròi **2 trục độc lập**:

| Trục | Quy tắc cốt lõi | Hành vi theo `nCtx` |
|---|---|---|
| **Trục 1 — Chất lượng & Chống ảo giác** (`Doer → Checker → Deterministic Gate`) | **KHÔNG phân tier tắt đi.** Chạy ở **MỌI `nCtx`** (`16K / 32K / 64K / 128K+`), kích hoạt theo **ý định & rủi ro tác vụ** + setting người dùng. | `nCtx` chỉ điều chỉnh độ rộng scope worker và trần suy luận liên tục (`window-scaling-policy.ts`), **không bao giờ tắt** Auto-Delegation, Round-2 Verifier, Direct Checker, `UNSCANNED DIRS`, hay Sanitizer. |
| **Trục 2 — Bộ nhớ & Prefix Cache** (Hot Tier KV Cache ↔ Cold Tier Temp-KB/KB) | **CÓ phân tier an toàn tại `16384`** theo bằng chứng UAT `SA4E-421` & `SA4E-445` (`BB2/CC3/Vá 4`). | **`≤ 16384`:** ưu tiên tuyệt đối **không chết tràn context (OOM/400)** — giữ eviction sớm & `setActiveToolsByName`, chỉ bật tối ưu cache an toàn **A + B**.  <br>**`> 16384`:** ưu tiên **ăn Prefix Cache (`w_cacheRead ≈ 0.1`, giảm TTFT `llama-server`)** — bật đủ **A + B + C (hysteresis) + D (`tool_call` gate giữ mảng `tools` bất biến)**. |

---

## 2. Chẩn đoán tổng hợp các vấn đề trên `HEAD` (`664aafe4`)

### 2.1. Vách đá `16384` (12 file production) & Static Overhead ở `32K–65K`
- `extension/src/pi-agent/model-router.ts:8` (`SMALL_CONTEXT_WINDOW_THRESHOLD = 16384`) đang là công tắc nhị phân làm gãy hành vi khi `nCtx > 16384`:
  - **Auto-Delegation tắt hẳn:** `strategy-decider.ts:48` (`if (opts.nCtx > opts.smallTierThreshold) return false`), `adapter-auto-delegate.ts:47`.
  - **Thinking Cap tắt đột ngột:** `thinking-budget-cap.ts:37`.
  - **Scope Split không co giãn theo `derivedFileBudget(nCtx)`:** `delegation-scopes-split.ts:32,108` (dù `worker-budget.ts:87-90` đã có hàm liên tục).
  - **Medium tier `32K–65K` bị xả full overhead:** `loadout.ts:166`, `persona-tier.ts:53`, `session-eviction-budget.ts:101`, `session-eviction-apply.ts:60,70`, `session-eviction-hook.ts:32`, `small-tier-coordinator-prompt.ts:79,83`, `worker-synthesis-turn.ts:50`, `leaf-worker-peer.ts:20`, `types-tier.ts:27` nạp full persona + `AGENTS.md` + 18–25+ MCP tools ngay tại `16.385` token.

### 2.2. Ba điểm đang phá Prefix Cache (Nguồn `04` §5.1)
1. **Tầng 2 `mem_search` tính `share` trượt mỗi turn** (`extension/src/pi-workflow/transcript-compaction/mem-budget-compactor.ts:153-155`): `chatTokens` tăng mỗi turn ⇒ cùng 1 `tool_result` cũ bị cắt ngắn khác đi mỗi turn ⇒ invalidate KV/prefix cache liên hoàn.
2. **Offload Thinking & Resolved Errors chạy vô điều kiện trên mọi tier** (`extension/src/pi-workflow/session-host/session-eviction-apply.ts:91-95`, `thinking-compactor.ts`): sửa tin nhắn cũ ngay cả trên `128K/200K` khi mới dùng `< 10%` context.
3. **`sdlc_manual` cập nhật giữa phiên** (`manual-controller.ts:125-144`) & **`setActiveToolsByName` giữa phiên** (`coordinator-tool-gate.ts`, `session-tool-lock.ts`): trên `openai-completions` (`supportsMidConvoSystemMessages = false`) làm phá cache ngay từ đầu prompt.

### 2.3. Bốn lỗ hổng chống ảo giác còn hở (H1–H4)
- **H1 — Mất Checker ở `> 16K`:** vách đá `16384` tắt luôn Auto-Delegation & Round-2 Verifier.
- **H2 — Ảo giác ngữ nghĩa ở Direct Mode:** tác vụ đơn không có Checker độc lập ⇒ file/dòng có thật nhưng giải thích sai hành vi logic (như vụ Doer nhầm `definitions.push` trong `ModuleRegistry.ts:135` ở phiên UAT `d0090a5e`) vẫn lọt qua `sanitizeReport`.
- **H3 — Execution Hallucination:** `models/evidence-ledger.ts:16` chưa ghi lệnh terminal/test (`command-exec`) ⇒ model có thể bịa *"đã chạy `tsc` / `vitest` PASS 0 lỗi"* mà host không phát hiện.
- **H4 — Lazy / Partial-Read Hallucination:** model đọc `60/300` dòng nhưng khai *"đã kiểm tra toàn bộ file X, không có lỗi"*, hoặc đọc qua loa rồi báo `FINDINGS: 0` (như `WaitForText.ts:21`).

### 2.4. Sự cố `429 Too Many Requests`, Spinner kẹt & Prompt Bloat trên Cloud (Bằng chứng live `2332b64a`, `nvidia/nemotron-3-ultra-550b-a55b`)
- **Static Prompt Bloat trên `≥ 128K`:** `.pi/workspace-skeleton.md` (`skeleton-injector.ts:19`) bị nhồi không trần lên tới **`198.707` ký tự (~66K tokens)** ⇒ tổng lượt 1 lên tới **`88.765` tokens** (10 tool calls trong 40 giây đốt >1M tokens, tự chạm trần TPM/RPM `429` của NVIDIA NIM).
- **Mù sự kiện retry của Pi SDK:** Pi SDK phát `auto_retry_start` / `auto_retry_end` (`agent-session.js:3121`), nhưng `extension/src/pi-workflow/` có **0 listener** ⇒ Chatbox im lặng suốt quá trình backoff.
- **Đường Session không hồi phục `429`:** sau 3 retry mặc định của Pi SDK (`[31]..[37]`, 16s), `stream-loop-turn-errors.ts:95-109` & `adapter-session-turn-errors.ts:82-93` không xử lý `429` và không nối `fallbackModelIds` (dù `classify-llm-error.ts:43` đã phân loại `429 = retryable` cho đường legacy) ⇒ vứt bỏ toàn bộ 10 tool calls đã đọc.
- **Spinner kẹt & thiếu nút Retry trên Webview:** `chat-pipeline.js:159-160` chỉ `setWorking(false)` với `RUN_FINISHED`, còn mọi `engineEvent` khác `RUN_PINNED` (kể cả `STEP_FAILED` / `RUN_FAILED` từ `endTurn(..., 'FAILED')`) đều gọi `S.setWorking(true, ...)` làm quay spinner mãi; `renderError` (`chat-pipeline.js:124-136`) bỏ qua cờ `msg.retryable: true`.
- **Cloud concurrency không có pacing:** `spawn-concurrency.ts:15` mặc định 5 worker song song cho non-local mà chưa có stagger/adaptive throttle khi gặp `429`.

---

## 3. Bảng thiết kế cốt lõi (Một nguồn sự thật duy nhất)

### 3.1. Cấu hình người dùng (`extension/package.json` — namespace `sdlcAgents.harness.*`)

| Key | Giá trị | Default | Ý nghĩa |
|---|---|---|---|
| `sdlcAgents.harness.autoDelegate` | `"auto" \| "always" \| "off"` | `"auto"` | `auto`: bật Doer/Checker đa worker theo **ý định & kích thước task** ở **MỌI `nCtx`**; `off`: tắt auto-delegation. |
| `sdlcAgents.harness.verificationMode` | `"fast" \| "balanced" \| "strict"` | `"balanced"` | `fast`: Cửa 1 + Cửa 3; `balanced`: + Cửa 2 cho mọi Delegation & Direct Mode có claim bug/fix; `strict`: + spot-check tối đa 2 scope nhạy cảm trả `FINDINGS: 0`. |
| `sdlcAgents.harness.thinkingCapChars` | `number` (`0` = auto) | `0` | `0`: tính liên tục theo `window-scaling-policy.ts`; `> 0`: trần do user chọn. |
| `sdlcAgents.harness.leanMediumMode` | `boolean` | `true` | Ở `16K < nCtx ≤ 65K`, dùng profile `lean-12` (gọn prompt/tools) thay vì xả 25–40+ MCP tools. |
| `sdlcAgents.harness.cloudMaxConcurrency` | `number` (`1..5`) | `3` | Trần worker chạy song song trên cloud provider (tự giảm xuống `1` + stagger backoff khi phiên gặp `429`). |

### 3.2. Bảng Co giãn liên tục (`window-scaling-policy.ts` — Hợp nhất với Lean Mode `32K–65K`)

| Thông số | `nCtx ≤ 16384` (byte-exact `SA4E-445`) | `16385..32768` (Medium-Small) | `32769..65536` (Medium) | `≥ 65537` (`128K+` Large) |
|---|---|---|---|---|
| `workerMaxFiles` | `10` | `17` | `31` | `40` |
| `scopeSplitThreshold` | `30` | `35` | `60` | `80` |
| `thinkingCapChars` (khi setting = 0) | `4000` | `8000` | `14000` | `undefined` (không cắt) |
| `chatEvictionCap` | `min(hist, 8500)` | `min(hist, floor(nCtx * 0.52))` | `hist` | `hist` |
| `toolLoadoutProfile` | `compact-5` (5 core tools) | `lean-12` (khi `leanMediumMode=true`) | `lean-12` / `standard` | `full` |
| **Prefix Cache A (`sdlc_manual` freeze)** | ✅ Bật | ✅ Bật | ✅ Bật | ✅ Bật |
| **Prefix Cache B (Tầng 2 `SHAPE` / `DROPPED_MARKER` cố định)** | ✅ Bật | ✅ Bật | ✅ Bật | ✅ Bật |
| **Prefix Cache C (Hysteresis `~80% → 50%` cho Eviction/Thinking/Error)** | ❌ **Giữ cũ** (chống OOM `SA4E-421`) | ✅ Bật | ✅ Bật | ✅ Bật |
| **Prefix Cache D (Giữ mảng `tools` bất biến, chặn ở `tool_call` gate)** | ❌ **Giữ `setActiveToolsByName`** (`BB2/CC3`) | ✅ Bật (kèm guard chống lặp) | ✅ Bật | ✅ Bật |
| **UX Context Notice (Chatbox)** | 🟡 Warning Banner (Amber) | ℹ️ Info Pill nhẹ | Không hiện | Không hiện |
| **Skeleton Hard Cap (`.pi/workspace-skeleton.md`)** | Theo `staticBudget` nhỏ | `≤ 24K chars` (~6K tok) | `≤ 36K chars` (~9K tok) | `≤ 48K chars` (~12K tok — cắt 198K xuống 48K!) |

---

# PHẦN 2 — LỘ TRÌNH TRIỂN KHAI & TIÊU CHÍ NGHIỆM THU (4 MILESTONE)

## 0. Điều kiện tiên quyết & Ràng buộc cứng (PHẢI KIỂM TRƯỚC KHI CODE)

1. **Xác nhận 3 quyết định từ User trước khi sửa code (nếu user chưa chỉ định):**
   - Mặc định `sdlcAgents.harness.verificationMode`: `balanced` (khuyến nghị) hay `strict`?
   - Chiến lược nhánh: merge `SA4E-445` (`664aafe4`) vào `main` làm mốc nội bộ `1.56.0` (chưa publish công khai) trước rồi mở nhánh mới cho `1.57.0`, hay tách nhánh mới trực tiếp từ `664aafe4`?
   - Danh sách model thật user sẵn có cho **Profile B (`32K` local)** và **Profile C (`128K+` Cloud)** ở Milestone 3.
2. **Ràng buộc tuyệt đối — KHÔNG ĐƯỢC VI PHẠM:**
   - **KHÔNG** sửa / stage / commit 9 file dirty đang có trong working tree (`backend/src/modules/orchestration/*`, `backend/tests/*`, `documents/SA4E-190/STATUS.json`, `vitest.config.ts`, `.kiro/.sdlc-manifest.json`) trừ khi user yêu cầu tường minh tách riêng.
   - **KHÔNG** đụng `scripts/scorecard/**` và các frozen scorecards (`scorecard-r0-baseline.json`, `scorecard-r1.json`, `scorecard-r2.json`).
   - **KHÔNG** hạ, skip, hoặc nới assertion của `6.233` test hiện có (đặc biệt `SA4E-421` `wave6-runtime-wiring`/`wave6c-wiring-fixes`, `sa4e-445-12factors-16k.test.ts`, `sa4e-450-*`, `sa4e-451-*`, `sa4e-445-uat-7e010c33-*`).
   - **KHÔNG** hạ ngưỡng Tầng 1 `mem_search` về rule tĩnh `> 4000 chars` (giữ nguyên Tầng 1 động theo Vá 4).
   - **KHÔNG** vi phạm size gate: mọi file mới/sửa ≤ 200 dòng, mọi hàm ≤ 20 logical SLOC.
   - **KHÔNG** dùng Mermaid (chỉ Draw.io hoặc bảng Markdown / ASCII); **KHÔNG** dùng đường dẫn tuyệt đối trong UI.
   - **BẮT BUỘC chạy `design_gate_run` (MCP tool)** trước khi hoàn tất phần UX Warning Svelte UI (Rule #8 `AGENTS.md`) và đính kèm gate evidence.
   - **KHÔNG** tự push / tag / merge `main` / publish VSIX nếu chưa có lệnh duyệt rõ ràng của user.
   - Tách commit code riêng và commit bookkeeping riêng bằng pathspec tường minh (cấm `git add -A` / `git add .`).

---

## 1. Milestone 1 — Model-Agnostic Continuous Scaling + Prefix Cache (A–D) + UX Warning

### 1A. Continuous Scaling & Bỏ vách đá `16384` cho Doer → Checker
1. Khai báo 4 setting `sdlcAgents.harness.*` trong `extension/package.json` + helper đọc config fail-open ngoài VS Code host.
2. Tạo `extension/src/pi-workflow/session-host/window-scaling-policy.ts` (≤ 120 dòng) triển khai Bảng 3.2 (nguồn sự thật duy nhất — giá trị tại `≤ 16384` khớp 100% hành vi cũ).
3. Tạo `extension/src/pi-workflow/peer/delegation-intent-gate.ts` (≤ 80 dòng) + cập nhật `strategy-decider.ts` & `adapter-auto-delegate.ts`:
   - Bỏ điều kiện `nCtx > smallTierThreshold` trong `shouldAskStrategy` khi `autoDelegate !== 'off'`.
   - Với `nCtx > 16384` và `mode === 'auto'`, dùng `needsDelegationCheck(task)` (deterministic 0 ms) để chỉ gọi `decideStrategy` cho task review/audit/phối hợp đa vùng — Q&A đơn giản đi thẳng Direct Mode (0 ms overhead).
4. Nối `window-scaling-policy.ts` vào: `delegation-scopes-split.ts`, `thinking-budget-cap.ts`, `session-eviction-budget.ts`, `loadout.ts`, `persona-tier.ts`.

### 1B. Prefix Cache Protection (Phân tier an toàn A–D)
1. **A — Đóng băng `sdlc_manual` tại `session_start` (mọi tier):** sửa `manual-controller.ts:125-144` không đột biến system prompt giữa phiên; fact mới học trong `onAgentEnd()` ghi xuống đĩa cho phiên sau (hoặc sau mốc compaction lớn); giữ `carriedSection()` khi resume.
2. **B — Bỏ `share` trượt ở Tầng 2 `mem_search` (mọi tier):** sửa `mem-budget-compactor.ts:153-155` giữ nguyên Tầng 1 động, ở Tầng 2 Step 3 chuyển sang **2 trạng thái rời rạc cố định** (`SHAPE` cố định → nếu vẫn tràn thì chuyển sang `DROPPED_MARKER` cố định từ entry cũ nhất). Chỉ cập nhật phần unit test assert công thức tỷ lệ `share` cũ.
3. **C — Hysteresis High-Water Mark `~80% → 50%` (CHỈ `nCtx > 16384`):** trong `session-eviction-apply.ts:91-95` & `thinking-compactor.ts`, chỉ chạy `compactResolvedToolErrors()` / `compactHistoricalThinkingToTempKb()` / eviction khi sử dụng chạm high-water mark (~80%) và dọn về ~50% cho `nCtx > 16384`. **Ở `nCtx ≤ 16384`: giữ nguyên 100% hành vi cũ** (không phá `SA4E-421`).
4. **D — Giữ bất biến mảng `tools` qua `tool_call` gate (CHỈ `nCtx > 16384`):** trong `coordinator-tool-gate.ts` và `session-tool-lock.ts`, với `nCtx > 16384` giữ nguyên mảng `tools` và chặn cứng tại hook `tool_call` thay vì gọi `setActiveToolsByName`. **Ở `nCtx ≤ 16384`: giữ nguyên `setActiveToolsByName`** (`BB2/CC3`).
   - **⚠️ LƯU Ý KỸ THUẬT KHÓA CỨNG #1 (Chống lặp tool call ở `> 16K` synthesis):** Khi dùng `tool_call` gate thay `setActiveToolsByName` ở `> 16384` (đặc biệt model local 9B–14B chạy ở 32K), `session-tool-lock.ts` PHẢI đếm số lần model cố gọi tool bị chặn trong cùng synthesis turn: nếu vượt quá **2 lần reject liên tiếp**, host ép dừng tool loop / chuyển sang final text ngay để không lặp vô tận giống `BB2/CC3`!

### 1C. UX Warning cho Model Context nhỏ (Nguồn `04` §6)
1. Tận dụng `detectContextWindowEarly()` → `syncDetectedContextWindow()` (`extension/src/chat-panel/chat-panel-provider/context-usage.ts`): gửi kèm `sessionTier`, `contextWindow` (lấy từ `meta.n_ctx` thực tế, không hardcode), và `smallContextNotice` xuống Webview.
2. **Mức 1 (`nCtx ≤ 16384`):** Amber Warning Banner non-blocking ngay trên `InputArea` (`var(--vscode-inputValidation-warningBackground)` / `warningBorder`), có nút `Dismiss` (ẩn theo `(tabId, modelId)`), tự ẩn ngay khi đổi model `> 16384`, kèm nút nhanh *"Đổi model"* (tuỳ chọn) và tooltip chi tiết.
3. **Mức 2 (`16384 < nCtx ≤ 32768`):** Info Pill gọn cạnh Context Usage (hover giải thích Lean Mode 32K).
4. **Bắt buộc:** không vỡ sidebar hẹp `≤ 320px`, không dùng absolute path, chạy **`design_gate_run`** PASS trước khi đóng Milestone 1.

### 1D. `429 Resilience + Spinner Unstuck + Cloud Pacing + Skeleton Cap` (Fix sự cố live `2332b64a`)
1. **Chuyển tiếp `auto_retry_start` / `auto_retry_end` của Pi SDK:**
   - Trong `turn-pump-session.ts` / `pi-event-mapper.ts`: lắng nghe `event.type === 'auto_retry_start'` và `'auto_retry_end'` → phát `chat:workingStatus` (vd `"Rate limit (429) — đang chờ thử lại lần 1/3 sau 4s…"`) để Chatbox không bao giờ im lặng trông như treo trong lúc backoff.
2. **Session-Level `429` Cooldown, Resume & Fallback Model (`adapter-session-turn-errors.ts` + `stream-loop-turn-errors.ts`):**
   - Tái dùng `classify-llm-error.ts` (`isRetryableLlmError` + helper `isRateLimitError(err)` + đọc `Retry-After` nếu có).
   - Khi Pi SDK cạn 3 retry nội bộ và ném `SessionPromptError` dạng `429`:
     - Chờ cooldown dài hơn (`Retry-After` hoặc `15s → 30s`, tối đa 2 vòng session-level, **bắt buộc abortable ngay lập tức** khi user bấm Stop/Cancel!) kèm `chat:workingStatus` đếm ngược rõ ràng.
     - **Resume trực tiếp trên chính `AgentSession` đang mở** (giữ nguyên 100% lịch sử tool calls đã đọc — KHÔNG vứt bỏ công sức trước đó như hiện tại!).
     - Nếu vẫn `429` sau cooldown và user có cấu hình `fallbackModelIds` → chuyển sang fallback model tiếp theo trên cùng phiên; nếu vẫn thất bại → phát `chat:error` rõ ràng, dễ hiểu kèm `retryable: true` và **đóng sạch trạng thái working**.
3. **Chống kẹt Spinner & Nút Retry trên Webview (`extension/webview-assets/chat/chat-pipeline.js`):**
   - Sửa `handleEngineEvent` (`chat-pipeline.js:159-160`): mọi terminal/failure event (`RUN_FINISHED`, `RUN_FAILED`, `RUN_CANCELLED`, `STEP_FAILED`, `STEP_ENDED`, `ERROR`) phải gọi `S.setWorking(false); return;` — không bao giờ bật lại spinner sau khi turn đã fail!
   - Cập nhật `renderError` (`chat-pipeline.js:124-136`): khi `msg.retryable === true`, render nút **Thử lại / Continue** (dùng CSS tokens `var(--vscode-*)`, bắt buộc qua `design_gate_run`).
4. **Skeleton Cap & Cloud Rate-Limit Pacing:**
   - Trong `skeleton-provider.ts` / `window-scaling-policy.ts`: áp trần cứng cho `.pi/workspace-skeleton.md` theo Bảng 3.2 (`≤ 48K chars` / ~12K tokens ở `≥ 128K` — giảm lượt 1 của `nemotron` từ `88.7K` xuống `~20K–25K` tokens; chi tiết đã có `get_file_skeleton` & `code_search` on-demand).
   - Trong `spawn-concurrency.ts` & `spawn-parallel.ts`: đọc `sdlcAgents.harness.cloudMaxConcurrency` (default `3`, local vẫn `2`) + thêm **adaptive pacing** (khi bất kỳ worker nào dính `429`, tự hạ concurrency tạm thời xuống `1` và chèn stagger delay `2s–5s` giữa các lượt spawn kế tiếp trong cùng đợt delegation).

### Tiêu chí nghiệm thu Milestone 1
- Unit tests phủ:
  - 4 mốc scaling (`16384`, `32768`, `65536`, `131072`), `autoDelegate`, Q&A pre-filter, Skeleton Cap `≤ 48K chars`.
  - Prefix Cache A/B/C/D (kể cả guard chống lặp `tool_call` >2 lần ở 32K synthesis và contract `≤16K` không hồi quy `SA4E-421`/`SA4E-445`).
  - `429 Resilience`: forward `auto_retry_start/end` → status, session-level 429 cooldown + cancel abort ngay lập tức + resume giữ nguyên tool history + fallback model + `chat-pipeline.js` terminal failure events (`RUN_FAILED`/`STEP_FAILED`) tắt spinner + cloud adaptive pacing khi dính `429`.
  - UX Warning Banner (`≤16K`) + Info Pill (`16K–32K`) + nút Retry trên `renderError`.
- `design_gate_run` PASS cho mọi file Svelte/JS/CSS UI đã sửa.
- Mutation proof ≥ 7 mutations (revert `shouldAskStrategy` `>16384`, revert `scopeSplitThreshold` 32K, revert `mem-budget-compactor` về `share` trượt, revert hysteresis trên `>16K`, revert synthesis `tool_call` repeat guard, revert 429 session cooldown/fallback, revert `chat-pipeline.js` `STEP_FAILED`/`RUN_FAILED` `setWorking(false)` ⇒ 7/7 KILLED, restore byte-exact, 0 residue).
- `tsc` ext/back = 0, full vitest 0 fail, size gate 0 violation.

---

## 2. Milestone 2 — Anti-Hallucination Harness v2 (Bịt H2, H3, H4)

### Phạm vi triển khai
1. **Direct-Mode Adversarial Checker (Bịt H2):**
   - `extension/src/pi-workflow/peer/direct-claim-extractor.ts` (≤ 100 dòng): chỉ trích claim lỗi/fix có citation `file:line` hoặc `[CONFIRMED]`; trả `[]` cho Q&A/giải thích thông thường (0 ms overhead).
   - `extension/src/pi-workflow/peer/direct-turn-checker.ts` (≤ 150 dòng): spawn 1 Checker headless fresh-context chỉ read-only (`read_code_block`, `grep`, `ls`), KHÔNG truyền monologue Doer; áp verdict tất định (`CONFIRMED` giữ; `REFUTED` hạ cấp qua `report-block-downgrade.ts` với `[UNVERIFIED — CHECKER REFUTED: ...]`; `CORRECTED` nối đính chính; lỗi/timeout fail-open gắn `[SYSTEM-CHECK: independent checker unavailable]`).
   - Nối tại `extension/src/pi-workflow/session-host/turn-visible-prompt.ts` (khi `turnOrigin !== 'peer'`, `!autoDelegated`, `verificationMode !== 'fast'`, `claims.length > 0`, trước `sanitizeVisibleReport`).
2. **Execution Proof Gate (Bịt H3):**
   - Mở rộng `extension/src/pi-workflow/peer/models/evidence-ledger.ts`: thêm `tool` terminal (`bash` / `run_command` / `execute_command`), `kind: 'command-exec'`, `command?: string`, `exitCode?: number` (optional, backward-compatible 100%).
   - Cập nhật `extension/src/pi-workflow/session-host/evidence-ledger-observe.ts`: ghi command + exitCode thật.
   - Tạo `extension/src/pi-workflow/peer/report-execution-proof-pass.ts` (≤ 120 dòng), nối vào `runDowngradePasses` (`report-sanitize.ts`):
     - Khẳng định đã chạy build/test thành công (`tsc 0 errors`, `vitest passed`, `all tests pass`, `đã chạy test PASS`...) mà ledger phiên + worker con không có lệnh khớp ⇒ `[SYSTEM-CHECK UNVERIFIED — no matching build/test command executed in this session]`.
     - Có lệnh gần nhất nhưng `exitCode !== 0` ⇒ `[SYSTEM-CHECK CONTRADICTION — command exited with code <N>]`.
     - Anti-FP: bỏ qua câu đề xuất/tương lai (*"nên chạy"*, *"should run"*, *"to verify"*), bỏ qua `DENIAL_RE`, `ALREADY_NOTED_RE`, bỏ qua khi không có `sessionId`.
3. **Line-Coverage Gate (Bịt H4):**
   - Tạo `extension/src/pi-workflow/peer/report-coverage-proof-pass.ts` (≤ 110 dòng), nối vào `runDowngradePasses` (`report-sanitize.ts`):
     - Merge các khoảng `[lineStart, lineEnd]` theo file từ `evidence-ledger.json` (session + worker con), so với `totalLines` trên đĩa.
     - Khẳng định toàn file (*"read fully"*, *"fully reviewed"*, *"entire file"*, *"đã đọc toàn bộ"*, *"kiểm tra toàn bộ file"*) khi `covered / total < 0.80` ⇒ `[SYSTEM-CHECK PARTIAL-READ — ledger recorded M/N lines (P%)]`.
     - Anti-FP: bỏ qua citation hẹp (`file:15-25`), bỏ qua khi `≥ 80%`, idempotent 100%.
4. **Strict-Mode Spot Checker (`delegation-next-spec.ts`):**
   - Chỉ khi `verificationMode === 'strict'`: tối đa 2 scope nhạy cảm trả `FINDINGS: 0` (chứa pattern rủi ro `await|timeout|catch|auth|token|exec|sql`) được sinh 1 Checker độc lập không thấy kết luận "clean" của Doer.
5. **Freshness markers & Targeted gate:**
   - Cập nhật `scripts/uat/tier1/fix-marker-check.cjs`, `scripts/uat/tier1/fix-real-check-map.cjs`, và `scripts/uat/tier1/verify-tier1-steps.ps1` (additive).

### Tiêu chí nghiệm thu Milestone 2
- Unit + Adversarial Replay tests (replay `ModuleRegistry.ts:135` `definitions.push` bị Checker REFUTED; bịa `vitest pass` không có lệnh; `exitCode=1` contradiction; đọc `50/200` dòng nhưng khai "fully read"; idempotency 2 lần `sanitizeReport` byte-exact; `AC-450-5` 0 false downgrade trên finding thật).
- Mutation proof ≥ 4 mutations (Direct Checker REFUTED, Execution Proof no-command, Execution Proof exit≠0, Line-Coverage `< 80%` ⇒ 4/4 KILLED, restore byte-exact, 0 residue).
- **Canonical Gate FULL (`verify-tier1.ps1`, không `-SkipBuild`, không `-SkipFullVitest`):** `GATE_FAIL=0`, repo ≡ installed bundle SHA-256 byte-exact, `0` size violations, `0` residue, `0` dead exports.

---

## 3. Milestone 3 — Chứng nhận Đa Model (Live Verification Matrix cho Production `1.57.0`)

Chạy thực tế trên cùng 1 bản VSIX build từ Milestone 2 trước khi duyệt release Production:

| Profile | Cấu hình | Tiêu chí PASS bắt buộc |
|---|---|---|
| **A. Local Nhỏ** | `qwen-text` 9B @ **16K** | 0 hồi quy `SA4E-445`: 0 overflow, 0 tên bịa trong report & `GAPS`, `I2 = OK`, Doer→Checker chạy đủ, UX Warning Banner hiển thị đúng `nCtx` thực. |
| **B. Local Trung** | Local 9B–32B @ **32K** | **Hết vách đá `16384`:** Auto-Delegation + Round 2 Checker + `UNSCANNED DIRS` CÓ chạy; scope ~17 file/worker; `lean-12` hoạt động; `cacheRead / (input + cacheRead)` tăng rõ (mục tiêu ≥ 60% ở phiên >5 turns); Direct-Mode Checker chạy khi hỏi 1 file có bug; Q&A đơn giản 0 worker thừa; Info Pill 32K hiển thị đúng. |
| **C. Cloud / Strong** | Claude / Gemini / GPT @ **128K+** | Auto-Delegation + Checker mượt khi review đa module; `cacheRead` ≥ 60–80% ở >5 turns; Q&A 0 ms overhead; Execution Proof & Line-Coverage 0 false positive; Recall cao. |

---

## 4. Milestone 4 — Mở rộng Pi Harness P1/P2 (Sau khi chốt `1.57.0` — bản `1.58.0`)

### 4A (P1) — Session Tree JSONL & Resume bền vững
- Lưu mapping `tabId → sessionFile` vào workspace state; khôi phục bằng `SessionManager.open(sessionFile)` trong `create-host-context.ts` thay vì luôn `SessionManager.create(...)`.
- Expose `getTree()`, `navigateTree(targetId, { summarize: true })`, `branchWithSummary`, `appendLabelChange(entryId, label)` ra `PiWorkflowAdapter` & Webview (`/tree`, `/fork`) thay thế `thread-fork.ts` slice tuyến tính.

### 4B (P2) — Hashline Edit & Git Snapshot `/rewind`
- **Hashline Mode (inline extension ~150–200 dòng):** `read` / `read_code_block` gắn tiền tố ngắn `L<line>:<hash>| <nội dung>`; `edit` hỗ trợ `startRef`/`endRef` (`"42:a3f".."48:9c1"`), đi qua `wrapWriteToolsWithStagedPatch` (`SA4E-417`).
  - **⚠️ LƯU Ý KỸ THUẬT KHÓA CỨNG #2 (Hashline ↔ `submit_finding` & `evidence-ledger`):** Khi Hashline Mode bật, model sẽ copy cả tiền tố `L42:a3f| ` vào `quoted_code` của `submit_finding`! Do đó **BẮT BUỘC** cập nhật `source-matcher.ts`, `submit-finding-verify.ts` và `evidence-ledger-hash.ts` để **strip tiền tố `^L?\d+:[0-9a-f]{3,6}\|\s?` trên từng dòng** trước khi so khớp với file thật trên đĩa (giữ nguyên hash verify ở tầng `edit`), kèm unit + replay test khóa chặt tương tác Hashline × `submit_finding`.
- **Git Snapshot tại `turn_start` + `/rewind`:** chạy `git write-tree` trên temp index (`GIT_INDEX_FILE` — **TUYỆT ĐỐI không làm bẩn staging area hay `git stash` của user**), lưu `{ turnIndex, entryId, treeSha, timestamp }` vào JSONL bằng `sessionManager.appendCustomEntry('sa4e_git_snapshot', ...)`. Lệnh `/rewind` khôi phục đồng bộ cả cây hội thoại (`session.navigateTree`) lẫn trạng thái file (kèm xác nhận nếu có sửa tay chưa lưu).

---

## 5. Quy tắc Báo cáo & Dừng chờ duyệt

- Hoàn thành **Milestone 1** (kèm `design_gate_run` evidence + mutation proof ≥ 5) → báo cáo kết quả thật rồi chuyển **Milestone 2** → chạy **Canonical Gate FULL (`GATE_FAIL=0`)** → **DỪNG** báo cáo chi tiết để user kiểm duyệt & chạy **Milestone 3 (Chứng nhận Đa Model)** trước khi quyết định merge `main` / tag / publish Production (`1.57.0`), sau đó mới mở **Milestone 4 (`1.58.0`)**.
