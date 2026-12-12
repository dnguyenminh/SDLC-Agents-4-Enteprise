# UAT BASELINE — SDLC Chat multi-agent review (run 2026-11-28)

> **Ticket:** SA4E-445 · **Run:** `/sm-agent  phối hợp team review workspace này và tìm bug cho tôi`
> **Cửa sổ đo:** 2026-11-28 **06:30:41Z → 08:01:15Z** (13:30:41 → 15:01:15 giờ VN) · **cutoff telemetry: 08:01:15Z** (run đã chết, idle 45′ khi đo)
> **Bundle đang chạy:** `~/.kiro/extensions/dnguyenminh.sdlc-agents-4-enterprise-1.55.21/out/extension.js` (21.926.349 B, SHA-256 `87EB99627E41B4D79BAEE1E10DA30F57D443B39BF52E7B15471E7B480F0805B1` — **byte-identical** với bản build local ⇒ fix #7–#9 **đã** nằm trong bản chạy)
> **Nguồn sự thật:** `chat-state.json` (globalStorage) + transcript `.pi/sessions/*.jsonl` + log `3-SDLC Agents Debug.log` + `.code-intel/peer-worker-debug.log`
> **Công cụ đo:** `uat-analyzer.mjs`, `uat-worker-ledger.mjs`, `uat-finding-quality.mjs`, `uat-adjusted-fail.mjs` (script tạm, `C:\Users\ASUS\AppData\Local\Temp\opencode\`)
> **Baseline so sánh:** cùng file `chat-state.json`, cùng câu lệnh, phiên **2026-11-27 02:59:03Z → 07:41:47Z** (pre-fix, 11 tab) — đo lại từ đầu, **không** lấy lại từ báo cáo cũ.

---

## 1. Verdict (ngắn)

| Hạng mục | Kết luận |
|---|---|
| **Hiệu năng điều phối** | ✅ **Cải thiện rõ**: tool call −77,6 %, thời gian tool −85,5 %, wall-clock −68 %, `CIRCUIT_BREAKER` 101 → 2, `CONTEXT_OVERFLOW` 42 → 6, `peer_wait` 1.140 s → 0,011 s. |
| **Chất lượng finding** | ✅ **Cải thiện rõ**: citation OK-ratio **77,5 % → 93,2 %** (+15,7 pp), `FILE_MISSING` 346 → 15, `WEAK_LINE` 312 → 10, `LINE_OUT_OF_RANGE` 26 → 0. |
| **Số finding bàn giao cho user** | ❌ **0 ở cả hai lần** (27/11: 3 assistant msg cuối = *"Cancelled by user"*; 28/11: assistant msg cuối = *"Let me wait for the remaining workers."*). Run 28/11 **có** finding thật (KB `#642058`, 5.461 ký tự) nhưng **coordinator chết trước khi dùng**. |
| **Lớp lỗi còn sống** | 🔴 **10 lỗi chưa đóng**, tất cả thuộc **tầng worker execution** (tool/agent), **không** thuộc tầng điều phối đã sửa ở #1–#9: **S1 → S3 → S2 → S4** (tab security) + **L1 → L2/L3 → L4 → L5 → L6** (tab dev). Chi tiết §6. |
| **Hồi quy mới** | ⚠️ `peer_spawn_parallel` **blocking 1.616,7 s** (1 lần) — dài hơn baseline 27/11 (max 615,0 s) và dài hơn cả ngân sách 20′ của coordinator ⇒ chính là đường dẫn để coordinator chết với `PEER_007` + `PEER_003`. |

> **Kết luận một câu:** đợt fix #1–#9 **đã cải thiện đo được** về hiệu năng và chất lượng trích dẫn, nhưng **vẫn chưa đóng được vòng lặp cuối cùng** — *worker sinh finding → coordinator phải giao lại được cho user*; lần này vẫn **0 finding tới user**, và nguyên nhân **không nằm ở coordinator** mà ở **chunking của worker (S1)**, **guard lỗi (S3)** và **việc spawn blocking (peer_spawn 1.616 s)**.

---

## 2. Bảng so sánh tổng (đo từ `chat-state.json`)

| Chỉ số | Pre-fix **27/11** | Post-fix **28/11** | Δ |
|---|---:|---:|---|
| Tab (1 coordinator + worker) | **11** | **9** | −2 |
| Message | **3.511** | **813** | **−76,8 %** |
| Tool call | **2.125** | **477** | **−77,6 %** |
| Tool fail — **telemetry** (`status=failed\|error`) | **150** | **36** | −76,0 % |
| Tool fail — **hiệu chỉnh** (+ error-envelope ghi `completed`) | **266** | **67** | −74,8 % |
| Tổng thời gian tool | **16.428,4 s** | **2.374,9 s** | **−85,5 %** |
| Tool call đơn lẻ lâu nhất | **9.973.780 ms** (≈166′) | **1.616.694 ms** (≈27′) | −83,8 % |
| Wall-clock toàn run | **16.964 s** (4 h 43′) | **5.433 s** (1 h 30′) | −68,0 % |
| `CIRCUIT_BREAKER` | **101** | **2** | **−98,0 %** |
| `WORKER_TIMEOUT` | 2 | 1 | −50 % |
| `WORKER_CANCELLED` | 3 | **0** | −100 % |
| `CONTEXT_OVERFLOW` | **42** | **6** | −85,7 % |
| `LATE_RESULT` | 9 | 2 | −77,8 % |
| `STILL_RUNNING` | 5 | **7** | +40 % ⚠️ |
| `BUDGET_EXHAUSTED` (marker) | 0 | **8** | ⚠️ mới xuất hiện |
| `DEATH` (marker) | 0 | **9** | ⚠️ mới xuất hiện |
| `peer_spawn_*` — số lần | 4 | **1** | −75 % |
| `peer_spawn_*` — tổng thời gian chặn | **773,4 s** (max 615,0 s) | **1.616,7 s** (max 1.616,7 s) | ⚠️ **+109 %** |
| `worker_findings_recall` | **25** lần / **671,8 s** (max 78,6 s) | **11** lần / **159,0 s** (max 20,7 s) | −56 % / −76 % |
| `peer_wait` | 1 lần / **1.140,0 s** | 3 lần / **0,011 s** | −99,99 % |
| `peer_agents` (gọi để hỏi trạng thái) | **0** | **5** | +5 (telemetry mới) |
| Worker quan sát được qua ledger | n/a (chưa có `peer_agents`) | **8** | — |
| Nhóm scope trùng | 0 | **1 nhóm × 5 worker** (scope **rỗng**) | ⚠️ |
| Worker có `filesCovered > 0` | n/a | **2 / 8** (mỗi worker 6 file) | ⚠️ xem L3 |
| Trích dẫn `file:line` — tổng | 3.035 | 370 | |
| **Citation OK-ratio** | **77,5 %** | **93,2 %** | **+15,7 pp** |
| Số khối `FINDINGS:` | 52 | 22 | |
| **Finding cuối cùng tới user** | ❌ **0** | ❌ **0** | ❌ |

**Tham chiếu (không đo lại, lấy từ `UAT-SESSION-2026-11-26-ANALYSIS.md`):** 26/11 — 15 tab · 1.521 msg · 929 tool call · 72 tool fail · 7 circuit-breaker · 3 `WORKER_TIMEOUT` · `peer_spawn_*` 17 lần / 8.653,6 s ≈ 144′ · `worker_findings_recall` 17 lần / 532,9 s.

---

## 3. Chi tiết từng tab — run 28/11

| tab | vai trò | msg | tool call | fail (telemetry) | fail (hiệu chỉnh) | span | tổng dur tool | markers |
|---|---|---:|---:|---:|---:|---:|---:|---|
| `511de182` | coordinator `/sm-agent` | 103 | 36 | 0 | 0 | 5.433 s | 2.112.700 ms | `BUDGET_EXHAUSTED` ×8 |
| `a4efe66c` | security-agent → `backend/src` | 94 | 59 | 3 | **11** | 1.324 s | 34.498 ms | `BUDGET_EXHAUSTED` ×2, `CIRCUIT_BREAKER` ×1 |
| `c84a5eb6` | qa-agent → `e2e/src` | 5 | 0 | 0 | 0 | 47 s | 0 ms | `CONTEXT_OVERFLOW` (chết lúc spawn) |
| `5f55b5aa` | dev-agent → `extension/src` | 46 | 30 | 2 | **9** | 1.320 s | 8.887 ms | `CIRCUIT_BREAKER` ×1 |
| `7e95c6ff` | qa-agent (wave 2) | 26 | 15 | 1 | 1 | 371 s | 59.606 ms | — |
| `73309d23` | qa-agent (wave 2) | 132 | 81 | 1 | **7** | 1.321 s | 71.065 ms | `BUDGET_EXHAUSTED` |
| `dcdb6caf` | qa-agent (wave 2) | 190 | 126 | 20 | **22** | 1.322 s | 29.055 ms | — |
| `bc4c4dcf` | qa-agent (wave 2) | 60 | 35 | 3 | 3 | 665 s | 15.036 ms | — |
| `f5bca46c` | qa-agent (wave 2) | 157 | 95 | 6 | **14** | 1.090 s | 44.004 ms | — |

**Công cụ theo tên (28/11):** `read_code_block` 168 · `ls` 108 · `grep` 55 · `read` 42 · `find` 26 · `mem_search` 16 · `code_search` 15 · `worker_findings_recall` 11 · `get_workspace_info` 10 · `peer_agents` 5 · `circuit-breaker` 5 · `get_curated_context` 5 · `sandbox_exec` 4 · `peer_wait` 3 · `peer_spawn_parallel` 1 · `peer_status` 1 · `peer_list` 1 · `peer_send` 1.
**Tool fail theo tên (telemetry):** `ls` 15 · `read` 10 · `grep` 6 · `circuit-breaker` 5.

---

## 4. Tool fail thật vs telemetry (đính chính metric)

Bộ đo ban đầu chỉ tính `toolData.status ∈ {failed, error}`. Đo lại bằng `uat-adjusted-fail.mjs` (quét **body** kết quả tool tìm envelope lỗi `{"status":"error","code":…}` mà telemetry vẫn ghi `completed`):

| Cửa sổ | fail theo telemetry | lỗi bị ghi nhầm là `completed` | **fail thật** | Ảnh hưởng |
|---|---:|---:|---:|---|
| 27/11 (pre-fix) | 150 | **116** (`read_code_block` 114, `read` 2 — toàn bộ `FILE_NOT_FOUND`) | **266** | metric “tool fail” **thiếu 43,6 %** |
| 28/11 (post-fix) | 36 | **31** (toàn bộ `read_code_block`: `FILE_NOT_FOUND` 30, `PATH_OUTSIDE_WORKSPACE` 1) | **67** | metric “tool fail” **thiếu 46,3 %** |

⇒ **Mọi con số “tool fail” trong báo cáo cũ là số thấp**; bảng §2 đã dùng **cả hai** cách đo.
⇒ **Không phải hồi quy của fix #1–#9**: lỗi này có ngay ở baseline 27/11 (116 lần) và **còn tồn tại** ở 28/11 (31 lần) ⇒ là **lỗi chưa đóng** (xem **S3**).

---

## 5. Worker ledger + chất lượng finding (28/11)

### 5.1 Ledger 8 worker (`peer_agents` 5 lần)

| vai trò | tab | scope | state (lần quan sát cuối) | deathKind | `filesCovered` | dur quan sát | startedAt |
|---|---|---|---|---|---:|---:|---|
| dev-agent | `5f55b5aa` | `extension/src` | **running / alive=true** (sai) | — | **0** | 3.183 s | 06:32:06,431Z |
| security-agent | `a4efe66c` | `backend/src` | **running / alive=true** (sai) | — | **0** | 3.230 s | 06:31:19,544Z |
| qa-agent | `c84a5eb6` | `e2e/src` | dead | `context-overflow` | 0 | 47 s | 06:31:19,547Z |
| qa-agent | `73309d23` | *(rỗng)* | dead | `rejected` (`GOVERNANCE_BUDGET`) | 0 | 1.336 s | 06:57:38,410Z |
| qa-agent | `7e95c6ff` | *(rỗng)* | finished | — | **6** | 387 s | 06:57:38,406Z |
| qa-agent | `bc4c4dcf` | *(rỗng)* | finished | — | **6** | 680 s | 07:07:53,426Z |
| qa-agent | `dcdb6caf` | *(rỗng)* | **running / alive=true** | — | **0** | 1.264 s | 07:04:05,062Z |
| qa-agent | `f5bca46c` | *(rỗng)* | **running / alive=true** | — | **0** | 649 s | 07:14:20,082Z |

* **Scope trùng:** 1 nhóm × **5** worker `qa-agent` với **scope rỗng** ⇒ coordinator không phân biệt được vùng làm việc (wave-2).
* **`filesCovered` = 0 ở 6/8 worker**, kể cả 2 worker **đang sống** và 2 worker **đã finished** ⇒ metric này chỉ được ghi ở đường settle.
* **State “running/alive=true” cho worker đã chết 18–21′** ⇒ coordinator tin state sai (xem L2).

### 5.2 Chất lượng trích dẫn

| Cửa sổ | tổng trích dẫn | `OK` | `WEAK_LINE` | `FILE_MISSING` | `LINE_OUT_OF_RANGE` | **OK-ratio** |
|---|---:|---:|---:|---:|---:|---:|
| 27/11 | 3.035 | 2.351 | 312 | 346 | 26 | **77,5 %** |
| 28/11 | 370 | **345** | **10** | **15** | **0** | **93,2 %** |

⇒ Chất lượng trích dẫn **tăng mạnh**; 15 `FILE_MISSING` còn lại đến từ việc worker cite file đoán sai (cùng họ S3/L1).

### 5.3 Finding có thật nhưng **không** tới user

* `.code-intel/peer-worker-debug.log` **07:32:45,272Z** — `role=qa-agent textLen=5461 toolCalls=61 stop=stop` ⇒ report đã lưu thành KB entry **`#642058`**.
* Nội dung `#642058` (đọc lại từ KB) khớp **từng dòng** với prompt tổng hợp của worker wave-2 (transcript `.pi/sessions/2026-11-28T07-14-35-200Z_01a22101-7c3d-74f5-bb5e-4233fa1a7aca.jsonl`, msg 07:30:26.977Z — mở đầu “I have sufficient ground evidence. Writing the report.”) ⇒ report **đã được viết đúng**, chỉ bị đóng gói qua lượp tổng hợp của S1.
* Coordinator `511de182`: `msg[99]` `peer-inbound` *"↓ Task from qa-agent"* → `msg[100]` `peer-task` *"[Worker finished after the blocking wait expired] - #642058 — qa-agent — round 1 findings, 5461 chars"* → `msg[101]` `peer-reply` **`PEER_007`** (`GOVERNANCE_BUDGET` / `WORKER_BUDGET_EXCEEDED`) → `msg[102]` `peer-reply` **`PEER_003`** (`WORKER_TIMEOUT`, watchdog 1.200 s).
* ⇒ **Finding tồn tại, coordinator đã nhận, nhưng bị giết trước bước tổng hợp** ⇒ user nhận **0 finding**. Đây là lỗi **thuộc tầng điều phối**, nhưng không phải do 9 fix vừa rồi: nguyên nhân là **spawn blocking 1.616,7 s** + **ngân sách 20′ của coordinator** đã cạn khi nó chờ.

---

## 6. Lỗi còn sống (10 lỗi, đã đo được)

> Nguồn: transcript `.pi/sessions/*.jsonl` + `chat-state.json` + `3-SDLC Agents Debug.log`.
> Mọi `file:line` dưới đây đã **đối chiếu lại với source hiện tại** trước khi ghi.

### 6.1 Tab `a4efe66c` — security-agent → `backend/src` (94 msg, 59 tool call, **0 finding**)

#### S1 🔴 CRITICAL — lượt báo cáo của worker bị **THAY** bằng prompt tổng hợp chung
* **Bằng chứng:** transcript `.pi/sessions/2026-11-28T06-31-49-908Z_01a220da-5794-74f5-bb5e-4227b66fd04a.jsonl`
  * `msg[93]` assistant **06:52:09,921Z** (turn kết thúc)
  * `msg[94]` **USER 06:52:09,944Z** = `"Synthesize the following parts into a coherent final answer:\n" + 18.086 ký tự narration của chính worker`
  * `msg[95]` assistant **06:53:23,151Z** = câu trả lời lạc đề → bị giết → `PEER_007 WORKER_BUDGET_EXCEEDED`
* **Root cause:** literal `"Synthesize the following parts into a coherent final answer:"` tồn tại **đúng 1 chỗ** trong toàn repo: `extension/src/pi-workflow/session-host/turn-executor.ts:120` (hàm `runChunkedTurn`); cũng có trong **bundle đang chạy** (`out/extension.js`), **không** có trong `node_modules` / pi-SDK.
* **Hệ quả đo được (4 ca đã đọc transcript, không suy diễn):**
  1. Lượt quyết định của worker **luôn bị thay** bởi prompt tổng hợp chung ⇒ hợp đồng `WORKER_REPORT_PROTOCOL` (`FINDINGS: <n>`, `file:line — symptom — root cause`) **không còn** trong prompt.
     * **Report bị MẤT** khi narration chỉ chứa bước khám phá: security-agent 28/11 (msg[94] chỉ có “Let me explore…”) và dev-agent 28/11 (msg ở 06:54:06.776Z chỉ có bước khám phá + cảnh báo `REPETITIVE_TOOL_LOOP`) ⇒ **2 worker = 0 finding**.
     * **Report SỐNG SÓT** khi narration đã chứa sẵn báo cáo: wave-2 qa-agent — transcript `.pi/sessions/2026-11-28T07-14-35-200Z_01a22101-7c3d-74f5-bb5e-4233fa1a7aca.jsonl` msg 07:30:26.977Z, prompt tổng hợp **mang nguyên report** (“I have sufficient ground evidence. Writing the report.” + report Atlassian/RedHat) ⇒ kết quả đó được lưu thành KB `#642058` (5.461 chars). ⇒ S1 **không phải** nguyên nhân trực tiếp khiến wave-2 mất finding; nguyên nhân trực tiếp là **coordinator chết** (C1/C2).
  2. `runChunkedTurn` trả `{ text: final, toolCalls: [] }` (`turn-executor.ts:122`) ⇒ **mất danh sách tool call** ⇒ giải thích `filesCovered = 0` (L3) và “0 finding”.
  3. Đường chunk **không kiểm tra abort/budget giữa các chunk** ⇒ sau khi worker bị giết (06:54:06) model vẫn chạy tới ~07:03 (330 message transcript) ⇒ đốt token cho task đã chết.
* **PRE-EXISTING:** cùng prompt ở baseline 27/11 — `.pi/sessions/2026-11-27T03-10-54-871Z_01a21afc-0997-7452-a482-c28a0e73c364.jsonl` (06:36:26,625Z, security) và `2026-11-27T03-30-54-751Z_01a21b0e-589f-7452-a482-c2908507d816.jsonl` (07:26:13,561Z, qa) ⇒ **sống sót qua cả 9 vòng fix**. (Tổng cộng 4 ca đọc được trong transcript: 2 ca 27/11 + security + dev 28/11 + wave-2 qa 28/11.)
* **Mục mở:** điều kiện chunk chính xác **chưa tái hiện được** từ static analysis (prompt gửi đi 3.495 ký tự ≈ 874 token < ngưỡng small-tier 1.024; tier runtime có thể ≠ tier trong log) ⇒ cần **instrumentation/reproduction** để đóng.
* **Đề xuất fix (root cause):** (1) worker **không được chunk** — `shouldAutoChunk`/`prepareTurnPrompt` bỏ qua `turnOrigin === 'peer'`; **hoặc** prompt cuối phải mang `WORKER_REPORT_PROTOCOL` + tool trace; (2) `runChunkedTurn` phải **trả toolCalls tích lũy**; (3) phải **dừng** khi turn bị abort / vượt budget giữa các chunk.

#### S2 🔴 — `grep` trượt scope + đào archive nhiễu (~9k token nhiễu)
* 2 lượt `grep` **không có tham số `path`** (06:48:26,177Z và 06:48:46,254Z) ⇒ 15.961 + 20.322 ký tự kết quả; hit đầu là `.pi/sessions-backup-20261125-010209/*.jsonl` và `temp-kb-compaction.json`. Tổng output `grep` của tab = **107.392 ký tự**.
* Lượt `grep` **đầu tiên** (06:34:53) **có** `path: backend/src` ⇒ trượt dần khi context đầy.
* **Root cause:** `extension/src/pi-workflow/pi-coding-tools.ts:129` — `m.createGrepTool(workspaceRoot)` chỉ được bọc `withNotFoundHint`, **không có** scope filter / ignore list. Scope chỉ tồn tại dưới dạng **chỉ dẫn trong prompt** (“YOUR NARROW SCOPE: backend/src”).
* **Hệ quả:** nhiễu này **nuôi** S1 (đúng nội dung grep tìm được là thứ prompt tổng hợp replay lại).
* Liên quan: `code_search` cũng không lọc scope (L6).

#### S3 🔴 — đoán sai path 8 lần **và lỗi bị ghi thành công**
* Tab có **59 tool call**; `status=failed` chỉ **3**; thêm **8** kết quả mang envelope `{"status":"error","code":"FILE_NOT_FOUND"}` nhưng telemetry ghi `status=completed` ⇒ **lỗi thật = 11**, telemetry = 3 ⇒ **metric tool fail thiếu 46 %** (đo ở §4).
* **Root cause 1:** guard “chặn lần đoán thứ 3” chỉ phủ `read` — `extension/src/pi-workflow/session-host/tool-feedback-extension.ts:41` (`return e.toolName === 'read' ? this.enoent.guardRead(e) : undefined;`) ⇒ `read_code_block` không có bảo vệ tương đương.
* **Root cause 2 (mới):** `read_code_block` trả error envelope nhưng **không set `isError`**; guard tính `const failed = isError || isDeniedToolResult(e.result);` (`repetitive-tool-call-guard.ts:207`) và `isDeniedToolResult` (`repetitive-tool-call-detector.ts:45-53`) **bail-out khi text > 320 ký tự hoặc có newline** (`detector.ts:51`) ⇒ lỗi dài **không** bị coi là lỗi ⇒ tracker lớp lỗi A3 **reset streak ENOENT** thay vì đếm.
* **Helper đúng đã có sẵn:** `isToolFailureResult` (`detector.ts:79-89`, hiểu `{"status":"error"`) nhưng **chỉ** được dùng ở bộ thu thập bằng chứng (`turn-tool-digest.ts:137`).
* `read_code_block` còn nằm trong `FAILURE_LOOP_EXEMPT_TOOLS` (`detector.ts:96-98`).
* **Đề xuất fix:** dùng `isToolFailureResult` trong guard; bỏ `read_code_block` khỏi exempt list; mở rộng guard ENOENT sang `read_code_block`; và `read_code_block` phải **ghi status failed** khi trả error envelope.

#### S4 🟠 — persona bị cắt cụt **82 %**
* Log `3-SDLC Agents Debug.log`: **06:32:19,907** `[persona-compressor] LLM compression failed, truncating: The operation was aborted due to timeout` → **06:32:19,908** `worker persona for security-agent: 27240 → 4913 chars (target=1200t, nCtx=16384)`.
* **Root cause:** `extension/src/pi-workflow/session-host/persona-compressor.ts:63-97` — nén bằng LLM với `AbortSignal.timeout(30_000)` (dòng 81); khi lỗi ⇒ `truncate()` (dòng 33-37) **chỉ giữ đầu** + marker. Mất **22.327 / 27.240 ký tự (82 %)**.
* **Mất:** workflow Step-2…Step-9 (AuthZ, Injection, API security, Data protection, Headers, Hono-specific, MCP protocol, Report generation, Self-Check) + 10 quy tắc chất lượng báo cáo (vd: đánh dấu finding không chắc chắn là “Potential”, “không chạy lệnh phá huỷ”, “báo cáo giới hạn scope trung thực”) + khối `UG-EVIDENCE-POLICY`.
* **Hệ quả:** worker chỉ còn workflow Step-0/1 ⇒ **drift sang quét toàn repo** (khớp với S2).
* **Đề xuất fix:** nén theo **section** (giữ MUST/NEVER + các Step), hoặc **retry 1 lần** trước khi rơi về cắt đầu; tăng timeout.

### 6.2 Tab `5f55b5aa` — dev-agent → `extension/src` (46 msg, 30 tool call, **0 finding**)

#### L1 🔴 — guard “đoán sai 3 lần” không phủ `read_code_block` ⇒ **0 finding**
* `msg 37,38,39` đoán sai path → `msg 41,42` lặp lại → **06:36:02,987** `circuit-breaker` **FAILED** với `REPETITIVE_TOOL_LOOP` ⇒ worker kết thúc **0 finding**.
* **Root cause:** `tool-feedback-extension.ts:41` chỉ áp guard ENOENT cho `read`; `tool-feedback-enoent.ts:35-45` giữ bộ đếm đoán sai; schema `read_code_block` **đã có sẵn** (`session-host/models/tool-feedback.ts:25` — `ReadCodeBlockInputSchema`) ⇒ chỉ thiếu nối vào extension.

#### L2 🔴 — registry báo worker **đã chết** là `alive=true` trong **18′**
* `peer_agents` **06:42:27,682** ⇒ `dev-agent running alive=true dur=621s filesCovered=0`; **06:49:27,076** ⇒ vẫn `running alive=true dur=1041s`; chỉ **06:54:06** mới `WORKER_BUDGET_EXCEEDED`.
* **Root cause:** `markDead` chỉ được gọi ở **đường settle** (`peer/agent-run-claim.ts:79`, `peer/spawn-parallel-worker.ts:72,122`); một turn bị **abort** không settle ⇒ state treo ⇒ coordinator **tin state sai** (thinking msg 8).

#### L3 🟠 — `filesCovered` **luôn 0** khi worker còn sống
* `recordWorkerFiles` chỉ được gọi ở các đường settle (`peer/delegation-settle.ts:51`, `peer/expired-worker-collector.ts:59,71`, `peer/spawn-async-finalize.ts:78,88`, `peer/spawn-parallel-worker.ts:71,85`) ⇒ worker đang chạy không bao giờ báo file đã đọc.
* Đo được ở 28/11: **6/8 worker có `filesCovered = 0`**, kể cả 2 worker **đã finished**.
* **Liên quan S1(2):** `runChunkedTurn` trả `toolCalls: []` ⇒ kể cả khi có settle thì danh sách tool call cũng rỗng.

#### L4 🔴 — worker chết vì `CONTEXT_OVERFLOW` **ngay lúc spawn**
* Log: `staticBudget=40771` (coordinator) → `Auto-compacted and retried turn with nCtx = 16384`; security-agent `runtimeStatic=20603 … persona=27240ch | skeleton=10367, wsPrompt=7428` → `learned real nCtx=16384 … self-heal … rebuild+retry once` → `runtimeStatic=1815` (sống); **nhưng** qa-agent `runtimeStatic=16368 … persona=10032ch | skeleton=10367, wsPrompt=3126` ⇒ **chết 06:32:06**, **không** self-heal (`CONTEXT_OVERFLOW — exceed_context_size_error: 23729 > 16384`).
* **Root cause:** `peer/session-gateway.ts:98` + `session-host/create-host.ts:144-151` — `workerLean` chỉ bật khi `budget.nCtx <= 16384`; `session-host/persona-tier.ts:52-53` cắt persona theo tier ⇒ qa-agent rơi vào khoảng **16.368 token** (vượt `nCtx` thật 16.384 sau phần prompt) ⇒ không đủ headroom để self-heal.

#### L5 🟠 — ngân sách 20′ **wall-clock** giết worker đang làm việc
* security-agent spawn **06:31:19**, tool cuối **06:48:46**, chết **06:53:23** ⇒ **22′** ⇒ `peer/worker-watchdog.ts:17-21` + `peer/worker-watchdog-race.ts:71`.
* ⇒ watchdog **không quan sát tiến triển** (tool event), chỉ đếm wall-clock từ lúc spawn ⇒ giết cả worker đang làm việc tốt.

#### L6 🟡 (phụ) — `code_search` không lọc scope
* Worker phạm vi `extension/src` vẫn nhận kết quả từ `backend/tests/e2e/…`, `backend/src/modules/pega/…`, `backend/servers/fastapi/…` (msg 8, 10, 11, 28) ⇒ cùng root cause với S2 (`pi-coding-tools.ts:129`), chỉ khác tool.

### 6.3 Lỗi tầng điều phối còn lại (ngoài 9 fix đã làm)

| # | Lỗi | Bằng chứng | Root cause / hướng fix |
|---|---|---|---|
| **C1** | `peer_spawn_parallel` **chặn 1.616,7 s** (1 lần) — dài hơn baseline và dài hơn ngân sách 20′ của coordinator | `uat-metrics-post-fix-2811.json` → `peerSpawnDurationMs = 1.616.694` | Spawn blocking phải **trả `status: running` + taskId** ngay (non-blocking) để coordinator không giữ ngân sách trong lúc chờ |
| **C2** | Coordinator chết với `PEER_007` + `PEER_003` **trong khi đang cầm finding thật** (`#642058`) | `511de182` msg[100]→msg[102] | Khi có finding được giao (dù muộn), coordinator **phải phát báo cáo tạm** trước khi chết; watchdog coordinator phải **idle-based** (heartbeat tool/thinking) |
| **C3** | `STILL_RUNNING` 5 → 7 và `BUDGET_EXHAUSTED` 0 → 8 | marker count 27/11 vs 28/11 | Marker “đang chạy” giờ ghi **nhiều hơn** ⇒ phải phân biệt “đang chạy thật” vs “state treo” (L2) |
| **C4** | 5 worker wave-2 có **scope rỗng** ⇒ 1 nhóm scope trùng | ledger `duplicateScopes` | Mọi worker phải **ghi scope**; coordinator phải từ chối spawn trùng scope |
| **C5** | User **không** nhận báo cáo ở cả 2 lần (27/11 & 28/11) | last assistant msg 27/11 = “Cancelled by user” ×3; 28/11 = “Let me wait for the remaining workers.” | Cần **đường thoát an toàn**: khi budget sắp hết, coordinator phải giao báo cáo **partial** (kể cả chỉ 1 finding) thay vì để chết im lặng |

---

## 7. Ưu tiên fix đề xuất (theo thứ tự)

| # | Lỗi | Vì sao ưu tiên | Mức |
|---|---|---|---|
| 1 | **S1** — cấm chunk cho worker (`turnOrigin === 'peer'`), trả `toolCalls`, dừng khi abort | **Chặn 0 finding của wave-1** (2/3 worker) và giải thích L3; prompt tổng hợp làm hỏng hợp đồng báo cáo | 🔴 P0 |
| 2 | **S3 + L1** — dùng `isToolFailureResult` trong guard, bỏ `read_code_block` khỏi exempt, mở rộng guard ENOENT, ghi status failed | Sửa **31 lỗi bị ghi sai** ở 28/11 + chặn vòng lặp đoán path (L1 ⇒ 0 finding của dev-agent) | 🔴 P0 |
| 3 | **C1 + C2** — spawn non-blocking + coordinator phải phát báo cáo partial trước khi chết | **Nguyên nhân trực tiếp khiến user không nhận được finding** (wave-2 `#642058`) | 🔴 P0 |
| 4 | **S2 + L6** — enforce scope + ignore list cho `grep`/`code_search` | Giảm nhiễu 107 ký tự, ngắt vòng tự nuôi S1, giảm context overflow | 🟠 P1 |
| 5 | **S4** — nén persona theo section + retry | Khôi phục 82 % phương pháp bảo mật cho security-agent | 🟠 P1 |
| 6 | **L2 + L3** — `markDead` khi abort + `recordWorkerFiles` theo thời gian thực | Coordinator không còn tin state sai; `filesCovered` hữu ích | 🟠 P1 |
| 7 | **L4** — `workerLean` theo **runtime nCtx thật** (không chỉ `budget.nCtx`) | Chặn `CONTEXT_OVERFLOW` lúc spawn (đã 42 → 6, còn 6) | 🟠 P1 |
| 8 | **L5** — watchdog **idle-based** | Không giết worker đang làm việc tốt | 🟡 P2 |
| 9 | **C4** — bắt buộc ghi scope khi spawn | Chặn scope trùng/nhóm rỗng | 🟡 P2 |

**Yêu cầu vận hành:** lần đo này **KHÔNG** cần rebuild VSIX (chỉ đo telemetry; bundle đã cài **đã** chứa fix #7–#9 và byte-identical với bản build local).
Sau khi sửa các lỗi S/L/C ở trên thì **phải** build + install lại VSIX (`npm run package:prod` → `kiro --install-extension ... --force`) rồi **`Developer: Reload Window`** (để chắc chắn extension nạp code mới) và **UAT lại bằng đúng câu lệnh này**, tối thiểu **2 lần** để so baseline (một lần có thể rơi vào warm-up của LM Studio).

---

## 8. Cách tái lập đo lại

```powershell
$CS = "C:\Users\ASUS\AppData\Roaming\Kiro\User\globalStorage\dnguyenminh.sdlc-agents-4-enterprise\chat-state.json"
cd C:\Users\ASUS\AppData\Local\Temp\opencode

# baseline pre-fix (27/11) — cùng file, cửa sổ khác
node uat-analyzer.mjs $CS --label=pre-fix-2711  --since=2026-11-27T00:00:00.000Z --until=2026-11-28T00:00:00.000Z
node uat-worker-ledger.mjs $CS 2026-11-27T00:00:00.000Z 2026-11-28T00:00:00.000Z
node uat-finding-quality.mjs $CS 2026-11-27T00:00:00.000Z 2026-11-28T00:00:00.000Z
node uat-adjusted-fail.mjs $CS 2026-11-27T00:00:00.000Z 2026-11-28T00:00:00.000Z

# run post-fix (28/11)
node uat-analyzer.mjs $CS --label=post-fix-2811 --since=2026-11-28T06:30:00.000Z --until=2026-11-28T08:30:00.000Z
node uat-worker-ledger.mjs $CS 2026-11-28T06:30:00.000Z 2026-11-28T08:30:00.000Z
node uat-finding-quality.mjs $CS 2026-11-28T06:30:00.000Z 2026-11-28T08:30:00.000Z
node uat-adjusted-fail.mjs $CS 2026-11-28T06:30:00.000Z 2026-11-28T08:30:00.000Z
```

**Quy ước đo (để lần sau tái lập được):**
* Cửa sổ = **từ mốc đầu tiên tới mốc cuối cùng** của lần chạy, tính trên **tất cả tab** (coordinator + worker).
* `tool fail` luôn báo **2 số**: *telemetry* và *hiệu chỉnh* (envelope lỗi bị ghi `completed`).
* Marker đếm trên **toàn bộ text** của message (kể cả `thinking`, `peer-reply`).
* `filesCovered` / `state` / `deathKind` lấy từ **ledger `peer_agents`** (không suy đoán từ log).

---

## 9. Phụ lục — bằng chứng gốc

| Loại | Đường dẫn |
|---|---|
| Telemetry (tất cả tab, 20 tab, 9.904.524 B) | `C:\Users\ASUS\AppData\Roaming\Kiro\User\globalStorage\dnguyenminh.sdlc-agents-4-enterprise\chat-state.json` |
| Transcript security-agent 28/11 (S1, S3) | `.pi/sessions/2026-11-28T06-31-49-908Z_01a220da-5794-74f5-bb5e-4227b66fd04a.jsonl` |
| Transcript dev-agent 28/11 (S1 ở 06:54:06) | `.pi/sessions/2026-11-28T06-32-06-494Z_01a220da-985e-74f5-bb5e-4228fdc9bf1d.jsonl` |
| Transcript chứng minh S1 **pre-existing** (27/11) | `.pi/sessions/2026-11-27T03-10-54-871Z_01a21afc-0997-7452-a482-c28a0e73c364.jsonl` · `2026-11-27T03-30-54-751Z_01a21b0e-589f-7452-a482-c2908507d816.jsonl` |
| Log budget/persona/nCtx/self-heal (L4, S4) | `C:\Users\ASUS\AppData\Roaming\Kiro\logs\20261126T211133\window1\exthost\output_logging_20261128T132438\3-SDLC Agents Debug.log` |
| Log worker hoàn tất wave-2 (KB #642058) | `.code-intel/peer-worker-debug.log` (07:32:45,272Z) |
| Bundle đang chạy (đã chứa fix #7–#9) | `C:\Users\ASUS\.kiro\extensions\dnguyenminh.sdlc-agents-4-enterprise-1.55.21\out\extension.js` |
| Số liệu 26/11 (tham chiếu, không đo lại) | `documents/SA4E-445/UAT-SESSION-2026-11-26-ANALYSIS.md` |

> **Lưu ý về phạm vi:** báo cáo này **đo lại** số liệu từ hệ thống thật; mọi kết luận nguyên nhân đều có `file:line` đã đối chiếu lại với source hiện tại. Những gì **chưa** tái hiện được (điều kiện chunk của S1) được ghi rõ là **MỤC MỞ**, không suy diễn.
