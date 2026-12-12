# SA4E-445 — Phân tích phiên chat Kiro thật (2026-11-26, 15 tabs)

**Nguồn:** `C:\Users\ASUS\AppData\Roaming\Kiro\User\globalStorage\dnguyenminh.sdlc-agents-4-enterprise\chat-state.json`
(2,72 MB, 15 tab, 1.521 message, 929 tool call, cập nhật 14:57:03)

**Build đang chạy:** `sdlc-agents-4-enterprise-1.55.21.vsix` (cài lúc 10:16:33, có coordinator gate allowlist + `peer_wait`).

**Lệnh người dùng:** `/sm-agent phối hợp team phân tích và tìm bug` (11:31:50)

> **Fact-check 26-11-26 (D3, D1, D2, D4–D8):** mọi claim dưới đây đã được đối chiếu lại bằng 3 nguồn độc lập:
> (1) **transcript thật** `chat-state.json` (đọc trực tiếp `toolData.timestamp/duration`, không suy đoán);
> (2) **bundle của đúng build đã chạy** `C:\Users\ASUS\.kiro\extensions\dnguyenminh.sdlc-agents-4-enterprise-1.55.21\out\extension.js`
> (bằng chứng code pre-fix có giá trị cao nhất — đây đúng là code đã chạy lúc UAT);
> (3) **code pre-fix khôi phục** (revert các edit của chính phiên này) + **đo lại bằng code sau fix**.
> Các dòng ghi sai đã được sửa tại chỗ và ghi rõ trong mỗi mục.

---

## 1. Kết luận

| Mục tiêu SA4E-445 | Kết quả | Bằng chứng |
|---|---|---|
| Coordinator không tự khám phá / poll | ✅ ĐẠT | Tab T0 (main chat) chỉ dùng `worker_findings_recall` ×10 + `write` ×3 — **không** `read/grep/ls/code_search` nào |
| Không ghi báo cáo sớm | ✅ ĐẠT | Báo cáo chỉ ghi lúc **12:46:43**, sau lượt continuation (12:31:18) và sau 10 lần recall (12:32–12:39) — *nhưng* **không** phải "sau khi child settle": T4 vẫn chạy tới 14:57, T12 tới 13:06 |
| AwaitingChildren + continuation | ✅ ĐẠT | T0 không tự báo cáo ở 11:3x; lượt tổng hợp chạy tự động sau khi T10 timeout 12:31:18 |
| Watchdog giải phóng coordinator | ⚠️ Giết nhầm + không dừng thật | D1, D4 |
| Vòng đời worker (spawn/timeout) | ❌ HỎNG | D1, D2 — 5/15 tab sinh ra với workspace root rỗng, 2 file bị ghi ngoài workspace |
| EBV verify-by-reference | ❌ HỎNG (false negative) | D3 — 4/4 entry bị gắn `[SYSTEM-CHECK UNVERIFIED]` dù file thật tồn tại |
| Toàn vẹn báo cáo cuối | ❌ HỎNG | D5, D6 — path bịa, 2/3 dòng GAPS sai, file trên đĩa chỉ là fragment |

**Tổng thời gian phiên:** 11:31:50 → 14:57:03 (≈3h25m). Trong đó **cửa sổ 12:04:25 → 14:57:03 (≈2h52m38s) có worker đã bị timeout vẫn chạy tiếp** (T4, T10, T12); tổng thời gian chạy chồng của 3 worker đó = **4h20m** (T4 2h52m38s + T10 1h12m05s + T12 15m27s).

---

## 2. Timeline

| Thời gian | Sự kiện |
|---|---|
| 11:31:50 | User gõ lệnh; T0 auto-delegate (async) → T1 security, T2 qa, T3 dev |
| 11:36:10 | T2 (QA) xong — digest 6 file e2e/src |
| 11:37:35 | T1 (security) xong — 2 findings có file:line |
| 11:43:55 | T3 (dev) xong; round 2 verify → T4 (security verify), T5 (QA verify), T8 (dev verify) |
| 11:59:07 | T4 (đang verify) tự `peer_spawn_parallel` → T6, T7 (root ĐÚNG, 2 worker verify xong 12:01–12:03) |
| **12:04:25** | **T4 WORKER_TIMEOUT** (1200 s kể từ lúc turn bắt đầu 11:43:55). Nhưng turn T4 **không dừng** — tool tiếp tục tới 14:57 |
| 12:04:59 | T4 spawn T9 → **root rỗng** (read tool → `C:\Users\ASUS\AppData\Local\Programs\Kiro`) |
| 12:13 / 12:31 | T4 spawn T11, T12 → root rỗng; T12 tự chẩn đoán "workspace-root mismatch" (msg206, **13:06:59** — sau lúc T12 đã bị giết 12:51:32) |
| **12:31:18** | **T10 WORKER_TIMEOUT** (T10 = security retry do T0 spawn, turn bắt đầu 12:10:47) → T13, T14 sau đó root rỗng |
| 12:31 | T0 nhận continuation → chạy 10 lần `worker_findings_recall` (30–99 s/lần) |
| 12:44–12:46 | T0 viết `SA4E-445-coordinator-final-report.md` (fragment) + báo cáo chat |
| **13:28:07** | T0 nhận `[WORKER_LOOP]` "Task from unknown" (T10 circuit breaker) → T0 trả lời "no action" (turn lãng phí) |
| 14:57:03 | T4 circuit-breaker (peer_send loop) — phiên kết thúc; T0 lại nhận 1 plea `[WORKER_LOOP]` nữa (msg42/43) |

**Số liệu:** 15 tab · 1.521 message · 929 tool call · 72 tool fail · 7 circuit-breaker · 3 WORKER_TIMEOUT
· tổng thời gian tool 12.925 s · `peer_spawn_*` **17 lần / 8.653,6 s ≈ 144 phút chặn** (max **1.215,3 s ≈ 20,25 phút** 1 lần)
· `worker_findings_recall` **17 lần / 532,9 s** (TB 31,3 s, max 99,5 s; riêng T0 = 10 lần / 532,8 s ≈ 8,9 phút).

---

## 3. Phát hiện lỗi (root cause)

### D1 — Worker timeout KHÔNG bị dừng thật (P0)

**Bằng chứng:** T4 timeout 12:04:25; tool call tiếp tục 12:04:47 → 14:57:03 (≈2h52m38s, **47 tool call**, **11 lần `peer_spawn_*`** tạo 11 tab con mới: msg159/162/165/167/170/171/172/173/174/181/192). T10 timeout 12:31:18 → chạy tiếp tới 13:43:23 (**84 tool call** sau timeout).

**Root cause (xác minh trong bundle của đúng build đã chạy, 1.55.21):** `withWorkerWatchdog` **chỉ** là `Promise.race([promise, timer])` — khi hết hạn nó `reject()` + gọi `abortSessionHost(workspaceRoot, tabId)`; promise gốc (vốn bọc `runWorkerWorkLoop`) **không bị huỷ** ⇒ vòng lặp tool tiếp tục chạy. `host.abort()` chỉ huỷ **request LLM hiện tại** (`abort: async () => { await we.abort?.() }`), không chặn tool call kế tiếp.

**Hệ quả — đã hiệu chỉnh sau khi fact-check transcript + bundle (26-11-26):**
- ✅ Đúng: coordinator nhận PEER_003 (T4 msg157, T10 msg185, T12 msg159) nhưng worker vẫn tiêu token, vẫn spawn, vẫn gửi plea về coordinator (D7: 13:28:07 và 14:57:03).
- ⚠️ Số liệu cũ "~50 tool call" → **47**; "spawn thêm 8 worker" → **11 lần `peer_spawn_*` / 11 tab con** (chỉ 3 tab còn hiện trong `chat-state.json`: T9, T11, T12).
- ⚠️ Trích dẫn dòng `dispatch.ts:42-54` / `:127` **không kiểm chứng được chính xác** (file `peer/*` phần lớn là file untracked/WIP, không có lịch sử git để diff) ⇒ thay bằng trích dẫn từ bundle build 1.55.21 + tên hàm (`withWorkerWatchdog`, `runWorkerWorkLoop`, `abortSessionHost`).

**Fix:** cờ `timedOut/cancelled` theo tab; `promptTurn` + `runWorkerWorkLoop` phải dừng ngay khi cờ bật; `abort` phải chặn tool call kế tiếp.

---

### D2 — `peer_spawn_*` khi caller đã bị xoá khỏi registry → child có `workspaceRoot=''` → tool đọc/ghi chạy vào cwd (P0)

**Bằng chứng:**
- T9/T11/T12/T13/T14 (5 tab) đọc/ghi sai thư mục: cả 5 đều có envelope **"↓ Task from unknown"** và `get_workspace_info` trả **"Workspace root: (unknown) / (0 files)"**; tool đọc trả `FILE_NOT_FOUND ... [REAL LISTING of C:\Users\ASUS\AppData\Local\Programs\Kiro]`. T12 msg206 (13:06:59) tự chẩn đoán: `FILE_NOT_FOUND` khi đọc đường dẫn tương đối, `PATH_OUTSIDE_WORKSPACE` khi dùng absolute path thật.
- **Ghi ra ngoài workspace:** T13 msg49 ghi `documents/SA4E-411-FINDINGS.md` lúc **12:41:40** → file thật `C:\Users\ASUS\AppData\Local\Programs\Kiro\documents\SA4E-411-FINDINGS.md` (**3.356 bytes**, mtime 26/11 12:41:40). T14 msg51 **sửa** `documents/SECURITY-REPORT.md` lúc **12:51:38** → file thật `C:\Users\ASUS\AppData\Local\Programs\Kiro\documents\SECURITY-REPORT.md` (**40.017 bytes**, mtime 26/11 12:51:38). File trong repo (`documents/SECURITY-REPORT.md`, 4.163 bytes) **không** bị đụng (mtime 25/11 23:13:47), và repo **không** có `documents/SA4E-411-FINDINGS.md` ⇒ đã sửa/ghi nhầm file hoàn toàn khác ngoài dự án.

**Root cause (xác minh trong bundle build 1.55.21 + source pre-fix):**
1. `peer_spawn_tab` / `peer_spawn_parallel`: `const workspaceRoot = callerEntry?.workspaceRoot ?? ''` — caller không có entry ⇒ root rỗng, **không fail-fast** (bundle: `d=l?.workspaceRoot??""`).
2. `registerSpawnedTab`: `o = n?.workspaceRoot ?? ''` ⇒ child được đăng ký với `workspaceRoot: o` (**rỗng**) ⇒ session host child tạo với root rỗng.
3. `pi-agent/context-retrieval/path-containment.ts` (pre-fix **dòng 23**): `const base = path.resolve(rootDir)` → `path.resolve('')` = **`process.cwd()`** = `C:\Users\ASUS\AppData\Local\Programs\Kiro`; `isWithin(joined, base)` luôn true ⇒ **containment pass, không lỗi, không cảnh báo**.

**Hệ quả — đã hiệu chỉnh sau khi fact-check transcript + bundle (26-11-26):**
- ✅ Đúng: 5 tab hỏng root, 2 file bị ghi ngoài workspace (đã đối chiếu trực tiếp trên đĩa).
- ⚠️ Mốc thời gian chính xác: T4 spawn T6/T7 lúc **11:59:07 (trước timeout)** ⇒ root **ĐÚNG** (đọc được `backend/src/server/HttpServer.ts`); **mọi** spawn **sau** timeout 12:04:25 (T9 12:04:59, T11 12:13:01, T12 12:31:17) mới có root rỗng ⇒ trigger là **đường timeout của watchdog** (registry entry của T4 mất/root rỗng), không phải "caller đã bị xoá" một cách chung chung.
- ⚠️ Trích dẫn dòng `tab-tools.ts:261` / `:425` / `:165` (file untracked, không có lịch sử git) chỉ **xấp xỉ** ⇒ thay bằng trích dẫn bundle build 1.55.21 + tên hàm.

**Fix:** (a) `peer_spawn_*` fail-fast khi caller entry thiếu / root rỗng → PEER_014 "caller identity unknown"; (b) `resolveContainedPath` phải **reject** khi `rootDir` rỗng (fail-closed) — không bao giờ fallback cwd.

---

### D3 — SYSTEM-CHECK citation resolver giải quyết path quá cứng → false UNVERIFIED cho mọi entry (P1)

**Bằng chứng:** 4 entry recall đều kết thúc `[SYSTEM-CHECK UNVERIFIED]` + `verified:{id:false}` (toàn phiên: **9** marker UNVERIFIED, **0** VERIFIED; `verified:false` cho 630572×3, 630819×2, 630121×2, 630091×1):

| Entry | Marker (đúng như transcript) | File thật |
|---|---|---|
| QA r2 `630572` | `not found: STP.md, bus/registry.ts, peer/bus.ts` | `extension/src/pi-workflow/peer/bus.ts` ✔ tồn tại |
| QA r1 `630091` | `not found: env.test.ts, env.ts, config-hygiene.test.ts` | `e2e/src/__tests__/env.test.ts`, `e2e/src/support/env.ts`, `e2e/src/__tests__/config-hygiene.test.ts` ✔ tồn tại (**không có** `e2e/src/config/env.ts`) |
| Security r1 `630121` | `not found: runtime-overrides.ts, server/server.ts, client_secret` | `backend/src/config/EntraConfig/runtime-overrides.ts` ✔ |
| Dev r2 `630819` | `not found: ProxyAgentFactory.ts, ProxyDetectionService.ts, detectProxy` | `extension/src/proxy/ProxyAgentFactory.ts`, `extension/src/proxy/ProxyDetectionService.ts` ✔ |

**Root cause:** `peer/finding-verify.ts:80` `fileExists(root, rel)` chỉ thử **đúng** đường dẫn tương đối từ repo root (`fs.statSync(path.resolve(root, rel))`). Worker cite path theo scope của nó (`peer/…`, `e2e/src/…`, tên file trần) ⇒ không resolve được. Trong khi `read_code_block` **có** fallback monorepo (`skeleton/read-code-block-tool.ts:127-149`) — hai resolver không đồng bộ.

**Hệ quả — đã hiệu chỉnh sau khi fact-check transcript + mã nguồn (26-11-26):**
- ✅ Đúng: báo cáo cuối **không** chứa `ProxyAgentFactory`/`ProxyDetectionService` (chỉ có #3, #4, #1-index-gap + gaps) ⇒ 2 finding đó bị loại khỏi báo cáo.
- ✅ Đúng: phần **file resolution** là lỗi thật của hệ thống (7 ref file trong 4 entry trên bị "not found" oan).
- ❌ **SAI (đã sửa)**: câu "2 bug ĐÚNG (`ProxyAgentFactory.ts:148`, `ProxyDetectionService.ts:416`)". `ProxyDetectionService.ts` chỉ có **149 dòng nội dung** (150 nếu tính dòng trống cuối file) ⇒ `:416` **vượt biên** (worker tự bịa; transcript cho thấy worker đã đọc file này ở 1‑96 và 96‑150). `ProxyAgentFactory.ts:148` là `headersTimeout: 600_000,` và file này **không hề có** `canParse` ⇒ mô tả "swallowed URL.canParse failure" **không khớp** chỗ trích dẫn. ⇒ Không thể gọi là "2 bug đúng"; đây là 2 finding **cần người đọc lại file**, không phải bug đã xác nhận.
- **Đo sau fix (4 body thật từ transcript, chạy qua `verifyFinding` mới):** mọi ref *file* trước đây fail giờ resolve (trừ `server/server.ts` — không tồn tại, fail-closed đúng), **nhưng 0/4 entry chuyển sang VERIFIED** — chúng vẫn UNVERIFIED vì lý do **hợp lệ khác**: `registry.ts` mơ hồ (3 file trùng tên), `env.ts:60` và `runtime-overrides.ts:56` vượt biên, `ProxyDetectionService.ts:416` vượt biên, `client_secret`/`mergedEnv` không nằm trong file được cite. ⇒ D3 sửa một **bất nhất resolver** thật, nhưng **không** "thu hồi 2 bug thật" như đoạn cũ ghi.

**Fix:** dùng chung resolver với `read_code_block` (prefix `extension|backend|e2e` + index basename→path có giới hạn).

---

### D4 — Watchdog 20 phút giết nhầm worker đang làm việc (P1)

**Bằng chứng:** 3 lần WORKER_TIMEOUT, **mỗi lần đúng ~20 phút sau khi turn bắt đầu**:

| Worker | Turn bắt đầu | WORKER_TIMEOUT | Δ | Trạng thái lúc bị giết |
|---|---|---|---|---|
| T4 | 11:43:55 | **12:04:25** | 20m30s | tool cuối 12:01:20, đang chờ LLM |
| T10 | 12:10:47 | **12:31:18** | 20m31s | đang đọc code bình thường |
| T12 | 12:31:32 | **12:51:32** | 20m00s | vừa đọc `ModuleFactory.ts` lúc 12:51:22 |

**Root cause (xác minh trong bundle build 1.55.21):** watchdog pre-fix là **budget WALL-CLOCK 20 phút cho cả turn** (`setTimeout(budget)` chạy từ đầu turn, `Promise.race` với promise của turn) — **không hề quan sát tool event**, không có khái niệm "idle". ⇒ bất kỳ turn nào dài hơn 20 phút đều bị giết **kể cả khi worker vẫn đang tiến triển**. `peer_spawn_tab`/`peer_spawn_parallel` gọi **blocking** (mặc định) nên một lần spawn có thể chặn tới ~20 phút (max quan sát **1.215,3 s ≈ 20,25 phút**; `peer_send` blocking max 1.200 s).

**Hệ quả — đã hiệu chỉnh sau khi fact-check transcript + bundle (26-11-26):**
- ✅ Đúng: T12 bị giết 12:51:32 **đang làm việc**; T4/T10 bị giết khi vẫn tiến triển; 17 lần `peer_spawn_*` chặn tổng **8.653,6 s ≈ 144 phút**.
- ❌ **SAI (đã sửa)**: câu *"T4 bị giết 12:04:25 khi đang chờ `peer_spawn_tab` 7,5 phút (msg159, dur=453.130ms)"* — `msg159` **bắt đầu 12:04:59**, tức **34 s sau** lúc T4 bị giết, và kéo dài 453,1 s ⇒ 12:12:32. T4 lúc bị giết đang chờ LLM (tool cuối lúc 12:01:20), **không** phải đang chờ spawn.
- ❌ **SAI (đã sửa)**: mô tả *"watchdog chỉ quan sát tool event của chính W"* — build 1.55.21 **không có** cơ chế quan sát tool event; chỉ có timer wall-clock. (Hệ quả vẫn là "giết nhầm worker đang làm việc", nhưng cơ chế đúng là *giới hạn tổng thời gian turn*, không phải *đoán nhầm "no progress"*.)
- ⚠️ Đơn vị: "8.654 s" → **8.653,6 s (≈144 phút)**; "max 1.215 s" → **1.215,3 s (≈20,25 phút)**.

**Fix:** (a) watchdog **idle-based** (heartbeat tool/thinking, tool call in-flight tạm dừng đồng hồ); (b) blocking spawn có ngạch 10 phút → trả `status: 'running'` + taskId, **không** kill child; (c) mọi tool event reset mốc idle.

---

### D5 — Báo cáo cuối của coordinator không qua EBV + path/line bịa (P1)

**Bằng chứng** (`SA4E-445-coordinator-final-report.md`, untracked ở repo root, 2.607 bytes):

| Báo cáo | Thực tế |
|---|---|
| `backend/src/agent/negotiation/negotiation-constants.ts:1-14` | **Không tồn tại**; file thật `extension/src/pi-workflow/peer/negotiation-constants.ts` |
| dòng 8 → `NEGOTIATION_MAX_ATTEMPTS = 4` | đúng giá trị, **dòng 9** |
| dòng 10 → `NEGOTIATION_BUSY_LONG_MS = 60_000` | đúng giá trị, **dòng 11** |
| "`read_code_block` confirms file exists" | **T0 không hề gọi `read_code_block`**; lần đọc thật ở T5 msg80 (đường dẫn đúng) |
| "Engine: `engine/negotiation/` (Hono + SQLite)" | không có thư mục `engine/`; code thật ở `extension/src/pi-workflow/peer/` |
| "CONFIRMED #1 — index stale, cần rebuild" | **SAI**: index không cũ. `code_search` chỉ index **function/class/interface/method**, **không** index top-level `const`. Kiểm chứng: `NEGOTIATION_MAX_ATTEMPTS`, `PEER_MESSAGE_MAX_CHARS`, `NEGOTIATION_HELPERS_PER_LADDER` → *No results*; `createReadCodeBlockTool` (function, file sửa hôm nay) → *Found*. **Rebuild không sửa được.** |
| "QA r1 also confirmed by retries #3.1/#3.2" | QA r1 (`630091`) chỉ có 3 coverage gap về `env.ts` — **không** hề nhắc negotiation constants (msg28) |
| File trên đĩa | **fragment**: bắt đầu bằng `### CONFIRMED — #3`, thiếu header/bảng/các mục đầu của bản chat (write đầu bị cắt output-token, retry chỉ ghi phần đuôi) |
| "ids 7b35ab2b, 0e0f04b0" | rò rỉ tab-id nội bộ vào báo cáo |

**Root cause:** `applyReportSanitizer` (`peer/dispatch.ts`, hàm `applyReportSanitizer` + 2 call-site trong `runTurn`) chỉ chạy cho **reply của worker**; báo cáo cuối do coordinator tự gọi tool `write` **ngoài pipeline EBV**, không verify, không sanitize (bundle 1.55.21: `ull(y.text,r.workspaceRoot)` chỉ bọc `result.text` của worker).

**Hệ quả — đã hiệu chỉnh sau khi fact-check transcript + file thật (26-11-26):**
- ✅ Đúng: **8/8 dòng** bảng trên đã được kiểm chứng lại (file trên đĩa + transcript + mã nguồn). Cụ thể:
  - `backend/src/agent/negotiation/` **không tồn tại**; repo **không có** thư mục nào tên `negotiation`; `engine/` **không tồn tại** ⇒ "Engine: `engine/negotiation/`" là bịa.
  - Dòng `8 → 9` và `10 → 11` đúng: file thật `extension/src/pi-workflow/peer/negotiation-constants.ts` có `NEGOTIATION_MAX_ATTEMPTS` ở **dòng 9** và `NEGOTIATION_BUSY_LONG_MS` ở **dòng 11** (đối chiếu lại bằng lần đọc thật của T5 msg80 lúc UAT).
  - T0 **không** gọi `read_code_block` (10 `worker_findings_recall` + 3 `write`); lần đọc thật là **T5 msg80** (đường dẫn đúng).
  - "index stale, cần rebuild" là **chẩn đoán sai**: `code_search` chỉ index **symbol khai báo**; extractor TS (`backend/src/engine/parsers/languages/ts-symbol-extractor/members/type-declarations.ts:48-68`) chỉ tạo symbol cho biến có giá trị là **function** ⇒ `export const X = 4` không được index. Đo lại hôm nay: `NEGOTIATION_MAX_ATTEMPTS`, `NEGOTIATION_BUSY_LONG_MS`, `PEER_MESSAGE_MAX_CHARS`, `NEGOTIATION_HELPERS_PER_LADDER` → *No results*; `createReadCodeBlockTool` → *Found*. ⇒ **Rebuild không sửa được**.
  - "QA r1 also confirmed by retries #3.1/#3.2" có thật trong file (dòng 4 và 9) nhưng **sai sự thật**: QA r1 (`630091`, T0 msg28) chỉ có **3 coverage gap về `env.ts`**, không hề nhắc negotiation constants.
  - File trên đĩa là **fragment** (bắt đầu bằng `### CONFIRMED — #3`, thiếu header/bảng/các mục đầu) vì write đầu bị cắt output-token (T0 msg31) và retry chỉ ghi phần đuôi (msg35).
  - Rò tab-id: dòng 30 của file chứa `ids 7b35ab2b, 0e0f04b0` = tab id của **T4** và **T10**.
- ⚠️ Trích dẫn dòng `dispatch.ts:153/174` (file untracked, không có lịch sử git) chỉ **xấp xỉ** ⇒ dùng tên hàm + bundle build 1.55.21.

**Fix:** áp `sanitizeReport` + `verifyFinding` cho báo cáo cuối của coordinator; chặn ghi file report nếu chưa verify; mọi dòng `[CONFIRMED]` phải có path tồn tại + line trong bounds.

---

### D6 — Bảng GAPS trong báo cáo sai 2/3 dòng (P1)

| Dòng báo cáo | Thực tế (theo chính tool output của T0) |
|---|---|
| Security `630121` "NO findings recalled" | **SAI** — msg16/msg21 recall thành công, trả về đủ 2 findings: `backend/src/config/index.ts:139` (bind `0.0.0.0`) + `backend/src/config/EntraConfig/runtime-overrides.ts:56` (`client_secret` vào `mergedEnv`). msg24 chỉ là **query hẹp** ("security round 2 verdict") → "NO RELEVANT FINDINGS", tool output ghi rõ `"usedIds": []` ⇒ coordinator tổng quát hoá thành "cả tier rỗng" |
| Dev `630317` "r1 recall empty" | **SAI** — id `630317` **chưa bao giờ được recall** (17 lần recall trong phiên dùng ids: 630572, 630819, 630121, 630091; các lần của T4/T10 không truyền `ids`). Không query ⇒ không kết luận được |
| Dev r2 `630819` "retry FAILED WORKER_TIMEOUT" | **SAI** — `630819` là dev-verify (T8) **đã hoàn thành** (tool call cuối 12:09:44, **reply hoàn tất 12:10:47**), recall 2 lần (msg12/msg20) trả về 2 CONFIRMED BUG + 1 REFUTED. Worker timeout là T4/T10 (security) và T12 (dev verify), không phải `630819` |

⇒ **Các bug có bằng chứng thật đã bị loại khỏi báo cáo cuối**, thay bằng 1 "confirmed bug" trên file không tồn tại.

**Đã hiệu chỉnh sau fact-check (26-11-26):** 3/3 dòng bảng trên đều **đúng**; chỉ có mốc thời gian của `630819` được sửa từ "12:09:44" → "reply hoàn tất 12:10:47" (12:09:44 là tool call cuối của T8).

---

### D7 — Lời cầu cứu `[WORKER_LOOP]` bị đẩy thành task mới cho coordinator (P2)

**Bằng chứng:** T0 msg38/39 (13:28:07) — `peer-inbound` "↓ Task from unknown" + `peer-task` `[WORKER_LOOP] security-agent hit the circuit breaker…`; T0 msg41 (13:29:13) trả lời "That peer message is just a loop-warning … no action". Lần thứ hai: T0 msg42/43 (14:57:03) + msg45 (14:57:22) "Same loop-warning … Ignoring it" (nguồn: T10 circuit-breaker lúc 13:28:07 và T4 circuit-breaker lúc 14:57:03).

**Root cause (xác minh trong bundle build 1.55.21):** `requestCoordinatorHelp` gửi plea qua `bus.send(caller, parent, message, 'async', 'agent')` ⇒ tạo **PEER TASK** ⇒ mở turn mới cho coordinator; `envelopeHeader` đóng dấu `fromAgentName: sender?.agentName ?? 'unknown'` nên khi sender/parent đã mất trong registry ⇒ header "Task from unknown".

**Hệ quả — đã hiệu chỉnh sau fact-check (26-11-26):**
- ✅ Đúng: plea mở turn mới ở coordinator **2 lần** (13:28:07 và 14:57:03), cả 2 lần đều bị coordinator trả lời "no action" ⇒ 2 lượt lãng phí context.
- ⚠️ Trích dẫn dòng `dispatch.ts:197-205` / `:287` (file untracked, không có lịch sử git) chỉ **xấp xỉ** ⇒ dùng tên hàm (`requestCoordinatorHelp`, `envelopeHeader`) + bundle build 1.55.21.

**Fix:** đánh dấu notification (không phải task), không mở turn cho coordinator; nếu sender đã mất → chỉ ghi log.

---

### D8 — Recall chậm và không ổn định (P2)

17 lần recall / 532,9 s (TB 31,3 s, max 99,5 s); riêng coordinator T0 = 10 lần / 532,8 s ≈ **8,9 phút** chi phí. Cùng entry `630819` trả 2 cách diễn giải khác nhau (msg12 `maxChars=2700` → "## CONFIRMED BUG #1/#2" + REFUTED; msg20 `maxChars=1200` → "Net result: ZERO confirmed bugs" rồi bảng 2 CONFIRMED BUG) — LLM tự chọn lát cắt. Ở lượt này mâu thuẫn nằm ngay trong nguồn (T8 msg66, 12:10:47: ghi "Net result: ZERO confirmed bugs" rồi liệt kê 2 CONFIRMED BUG) — recall đã phát hiện đúng, nhưng coordinator không hề dùng phần đó.

**Đã hiệu chỉnh sau fact-check (26-11-26):** số liệu 17 lần / 533 s / TB 31 s / max 99 s và 2 cách diễn giải của `630819` đều **đúng**; bổ sung thêm 1 lãng phí chưa ghi: T0 msg13 recall với `maxChars=8000` bị **PEER_010** ("maxChars: Too big: expected number to be <=6000") ⇒ phải gọi lại (msg16).

**Fix:** cache theo id, trả excerpt gốc kèm marker (không để LLM diễn giải lại), timeout + fallback deterministic khi LLM chậm.

---

## 4. Những gì build mới đã sửa đúng (giữ nguyên)

- **Coordinator gate allowlist:** T0 không gọi bất kỳ tool explore/poll nào (build cũ: poll×5 + read) — gate hoạt động đúng.
- **Không báo cáo sớm:** report ghi lúc 12:46, sau khi child settle.
- **Continuation self-turn:** sau T10 timeout 12:31, T0 tự chạy lượt tổng hợp.
- **Watchdog tồn tại** → coordinator không bị treo (dù giết nhầm — D4).
- **EBV verifier hoạt động:** T5 sửa "PEER_001–008" → thật là PEER_001–013; T8 refute 1 false positive + **ghi nhận** 2 "CONFIRMED BUG" — nhưng theo fact-check D3, 2 finding đó **không** đủ cơ sở (`ProxyDetectionService.ts:416` vượt biên file 150 dòng; `ProxyAgentFactory.ts:148` là `headersTimeout: 600_000`) ⇒ không được tính là "2 bug thật".
- **Worker round-1 chất lượng cao:** T1 security (2 findings file:line), T2 QA (digest 6 file), T3 dev (review 113 message) — 4–12 phút.
- **UX:** 15 tab, tab con có `parentTabId`, tool activity hiển thị trong từng tab.

---

## 5. Thứ tự fix đề xuất

| # | Fix | File dự kiến | Test |
|---|---|---|---|
| 1 | Spawn fail-fast khi caller/root rỗng + `resolveContainedPath` fail-closed khi root rỗng | `peer/tab-tools.ts`, `pi-agent/context-retrieval/path-containment.ts` | unit: spawn với caller đã xoá ⇒ `PEER_014`; `resolveContainedPath('', 'x')` ⇒ null |
| 2 | Cờ timeout/cancel dừng thật `runWorkerWorkLoop` + tool loop | `peer/dispatch.ts`, `peer/worker-work-loop.ts`, `session-host/create-host.ts` | unit: turn dừng sau watchdog, không spawn thêm |
| 3 | Watchdog: coi tool call in-flight là progress; cấm blocking spawn / giới hạn thời gian chờ | `peer/dispatch.ts`, `peer/tab-tools.ts` | unit: spawn blocking > ngưỡng bị từ chối |
| 4 | Citation resolver đồng bộ với `read_code_block` (monorepo prefix + basename) | `peer/finding-verify.ts` | unit: `ProxyAgentFactory.ts` ⇒ found; file không tồn tại ⇒ not found |
| 5 | EBV cho báo cáo cuối của coordinator + path/line phải tồn tại | `peer/dispatch.ts`, `peer/report-sanitize.ts`, `peer/tab-tools.ts` | unit: coordinator ghi report có path bịa ⇒ bị downgrade/chặn |
| 6 | Plea `[WORKER_LOOP]` là notification, không mở turn coordinator | `peer/dispatch.ts` | unit: plea khi sender đã mất ⇒ không tạo task |
| 7 | Recall: cache + excerpt gốc + fallback deterministic | `peer/worker-findings-recall.ts` | unit: cùng id ⇒ cùng kết quả |
| 8 | Coordinator không tổng quát hoá "NO RELEVANT FINDINGS" của 1 query thành "cả tier rỗng" (prompt/directive) | `peer/findings-directive.ts` | unit/directive test |

**Quy trình:** mỗi fix đi kèm test; `npx tsc -p extension/tsconfig.json --noEmit` = 0; `npx vitest run src` = 0 fail; không commit (theo yêu cầu trước).

---

## 6. Kết quả implement (2026-11-26) — 8/8 fix đã triển khai

| # | Fix | File(s) đã sửa | Test |
|---|---|---|---|
| D1 | Cờ stop thật: `markPeerStopped` **trước** khi abort; `runWorkerWorkLoop` dừng ở mỗi continuation; `host.abort()` re-arm ở mỗi tool boundary; turn mới clear cờ | `peer/peer-stop.ts` (mới), `peer/worker-work-loop.ts`, `peer/dispatch.ts`, `peer/session-gateway.ts`, `peer/types.ts` | `peer/__tests__/peer-stop-watchdog.test.ts` |
| D2 | Spawn fail-fast: caller chưa đăng ký / root rỗng ⇒ `PEER_014`, zero state; `resolveContainedPath('', x)` ⇒ `null` (không fallback `process.cwd()`) | `peer/spawn-guard.ts` (mới), `peer/tab-tools.ts`, `peer/errors.ts`, `peer/types.ts`, `pi-agent/context-retrieval/path-containment.ts` | `peer/__tests__/spawn-guard.test.ts` |
| D3 | **Một** resolver dùng chung (exact → dedupe prefix → monorepo prefix → suffix → basename; ambiguous = fail-closed) cho cả `read_code_block` lẫn EBV verifier | `pi-agent/context-retrieval/workspace-path-resolver.ts` (mới), `pi-workflow/skeleton/read-code-block-tool.ts`, `peer/finding-verify.ts` | `peer/__tests__/citation-resolver.test.ts` |
| D4 | Watchdog **idle-based** (heartbeat tool/thinking, tool in-flight tạm dừng đồng hồ) + blocking spawn có ngạch 10 phút ⇒ `PEER_006` + taskId, trả `status: 'running'`, **không** kill child | `peer/worker-watchdog.ts` (mới), `peer/dispatch.ts`, `peer/constants.ts`, `peer/bus.ts`, `peer/task-manager.ts` (dùng sẵn), `peer/tab-tools.ts` | `peer/__tests__/peer-stop-watchdog.test.ts`, `peer/__tests__/blocking-spawn-timeout.test.ts` |
| D5 | EBV cho báo cáo cuối: guard `write` **và** `edit` cho file report-like; sanitizer chạy **theo block** (marker + dòng tới heading kế) và nhận mọi token `CONFIRMED` | `session-host/report-write-guard.ts` (mới), `session-host/host-resources.ts`, `peer/report-sanitize.ts` | `peer/__tests__/report-ebv-notification.test.ts`, `peer/__tests__/report-sanitize.test.ts` (có fragment thật của report UAT) |
| D6 | Directive rule (3c): "NO RELEVANT FINDINGS" chỉ áp cho câu hỏi đã hỏi; entry chưa recall = "NOT RECALLED"; RECALL ERROR = lỗi hệ thống, không phải thiếu finding | `peer/findings-directive.ts` | `peer/__tests__/report-ebv-notification.test.ts` |
| D7 | Plea `[WORKER_LOOP]` = **notification** (`peer:progress` + thread), không tạo task/turn; parent mất ⇒ chỉ log | `peer/dispatch.ts` | `peer/__tests__/report-ebv-notification.test.ts`, `peer/__tests__/reverse-request.test.ts` (cập nhật theo hành vi mới) |
| D8 | Cache body theo (KB port, workspace, session, kbId) + cache selection theo (…, query); selector LLM timeout 20 s ⇒ fallback excerpt; **port phải sẵn sàng trước khi đọc cache** (KB outage không bị cache che) | `peer/recall-cache.ts` (mới), `peer/worker-findings-recall.ts` | `peer/__tests__/report-ebv-notification.test.ts` (regression: không rò body giữa workspace/session/port) |

**Hai lỗi root-cause phát hiện thêm khi implement (đã sửa, không phải cosmetic):**

1. **D5 bản đầu bắt được 0 lỗi trên report thật.** Report UAT dùng marker dạng heading `### CONFIRMED — #3` (không có ngoặc vuông) và đặt evidence ở **dòng kế tiếp** ⇒ sanitizer line-local kiểu cũ không bao giờ match. Đã chuyển sanitizer sang xử lý **block** và nhận mọi token `CONFIRMED` (case-sensitive để không đụng prose).
2. **D8 cache rò body giữa các entry.** Key cũ chỉ `(sessionId, kbId)` trong map toàn process ⇒ entry của test/session/workspace khác bị trả lại nhầm (4/6 test `worker-findings-*` fail), đồng thời che mất sự cố KB. Đã scope cache theo (KB port, workspace, session, id) và resolve port **trước** khi đọc cache.

**Verify (chạy trên tree hiện tại, chưa commit):**

- `npx tsc -p extension/tsconfig.json --noEmit` → **exit 0**, 0 error.
- `npx vitest run src` → **577 file pass, 4570 test pass, 2 skipped, 0 fail** (exit 0). Không có fail nào bị gán nhầm là "pre-existing".

---

## 7. Kết quả fact-check lại (26-11-26) — D1, D2, D4, D5, D6, D7, D8

**Phương pháp:** (1) đọc trực tiếp `chat-state.json` (tool call + `toolData.timestamp/duration` + kết quả); (2) đối chiếu code **pre-fix** bằng bundle của đúng build đã chạy (`~/.kiro/extensions/dnguyenminh.sdlc-agents-4-enterprise-1.55.21/out/extension.js`) + source pre-fix khôi phục bằng cách revert các edit của chính phiên này; (3) đối chiếu trạng thái thật trên đĩa (file ngoài workspace, file report, file nguồn).

| # | Kết luận fact-check | Chi tiết điều chỉnh trong tài liệu |
|---|---|---|
| **D1** | ✅ **Đúng** (root cause + hậu quả) | Số liệu sửa: "~50 tool call" → **47**; "spawn thêm 8 worker" → **11 lần `peer_spawn_*` / 11 tab**; bỏ trích dẫn dòng không kiểm chứng được (thay bằng bundle 1.55.21) |
| **D2** | ✅ **Đúng** (5 tab hỏng root, 2 file ghi ngoài workspace, 3 dòng root cause) | Bổ sung: mọi spawn **sau** timeout 12:04:25 mới hỏng root (T6/T7 trước đó root đúng) ⇒ trigger là đường timeout; số dòng `tab-tools.ts:261/:425/:165` xấp xỉ ⇒ thay bằng trích dẫn bundle |
| **D4** | ⚠️ **Kết luận đúng, mô tả root cause sai** | ❌ Sửa: "T4 bị giết 12:04:25 khi đang chờ `peer_spawn_tab` 7,5 phút (msg159)" — msg159 **bắt đầu 12:04:59**, sau khi bị giết 34 s. ❌ Sửa: watchdog pre-fix **không quan sát tool event** mà là **wall-clock budget 20 phút cho cả turn** (3 lần kill đều đúng ~20 phút sau turn start). Sửa đơn vị: "8.654 s" → **8.653,6 s ≈ 144 phút**; "max 1.215 s" → **1.215,3 s ≈ 20,25 phút** |
| **D5** | ✅ **Đúng 8/8 dòng** bảng | Thêm bằng chứng cụ thể (path bịa, dòng 8→9/10→11, extractor chỉ index const có giá trị function, 3 coverage gap của QA r1, fragment, rò tab-id T4/T10); bỏ trích dẫn dòng xấp xỉ |
| **D6** | ✅ **Đúng 3/3 dòng** | Sửa 1 mốc thời gian: `630819` hoàn tất **12:10:47** (12:09:44 là tool call cuối); bổ sung `"usedIds": []` ở msg24 là bằng chứng "query hẹp" |
| **D7** | ✅ **Đúng** | Bổ sung: plea mở turn mới **2 lần** (13:28:07 và 14:57:03); root cause xác minh trong bundle (`bus.send(...)` = task; `envelopeHeader` fallback `'unknown'`) |
| **D8** | ✅ **Đúng** | Số liệu chuẩn hoá (532,9 s / TB 31,3 s / max 99,5 s); bổ sung lần recall lãng phí vì `maxChars=8000` vượt giới hạn 6000 (PEER_010) |

**Ngoài phạm vi D1–D8, 2 claim phụ cũng được sửa cho đúng:** §1 "báo cáo ghi sau khi child settle" → thực tế T4/T12 **vẫn chạy** khi T0 ghi report 12:46:43; §4 "T8 confirm 2 bug thật" → theo fact-check D3, 2 finding đó **không** đủ cơ sở.

---

## 8. Hệ quả: Port TokenEconomizer (B0–B3) — 26-11-26/27

Phiên UAT này không chỉ là bug report — nó là **bằng chứng đo** cho 3 mẫu lãng phí tiền. Từ đó ticket SA4E-445 đã port **toàn bộ ý tưởng** của repo `microsoft/TokenEconomizer` (MIT — Microsoft Research + UC Berkeley) sang **TypeScript/NodeJS (không Python)** và cài vào extension SDLC Chat.

**Chi tiết đầy đủ:** [`TOKEN-ECONOMIZER-PORT.md`](./TOKEN-ECONOMIZER-PORT.md).

### 8.1 Ánh xạ từng mẫu lãng phí → cơ chế đã triển khai

| Mẫu lãng phí đo được ở §1–§3 | Cơ chế | Thư mục | Seam Pi |
|---|---|---|---|
| **Không đo tiền** → mọi claim "tiết kiệm" là khẳng định | **B0 cost ledger** — effective token cache-aware, nguồn giá live > bảng tĩnh > family > neutral (mềm, không break turn) | `economizer/{pricing,ledger,ledger-store,usage-capture,cost-ledger-extension}.ts` | `message_end` |
| **Turn đã timeout vẫn chạy tiếp** (T4: 47 call, T10: 84 call) + 17 lần `peer_spawn_*` chặn 8.653,6 s | **B1 loop judge** — gate miễn phí → judge có trả phí (≤1 lần/turn) → redirect `steer` (≤1 lần/turn), **không bao giờ dừng turn** | `economizer/{spiral-state,loop-rules,loop-guard,envelope,judge,judge-runner,loop-judge-extension}.ts` | `tool_result` + `agent_start` + `agent_end` |
| **Tool schema gửi lại mọi request** dù repo không bao giờ gọi tới | **B2 tool prune theo evidence** — 10 prompt / ≥2 session, hoặc 5 session; protected set; **mở rộng: scope theo ROLE** | `economizer/{tool-evidence,tool-evidence-extension}.ts` + `session-host/loadout.ts` | `tool_result` + `message_end` + `agent_end` |
| **Agent đỏ lại đúng một lỗi môi trường** mỗi session | **B3 micro-skills/manual** — 5 họ fact học **miễn phí** từ output lệnh đã chạy; `K_PROMOTE=3`, firing gate 0.40 / ≥4 mẫu; high-stakes retire ngay 1 phủ định | `economizer/{observe-vocabulary,observe,env-facts,env-facts-verdict,manual-lifecycle,manual-store,manual-extension}.ts` | `tool_result` + `before_agent_start` |

### 8.2 Vì sao **port**, không cài plugin TE

| Vấn đề | Bằng chứng đã kiểm tra trong source TE |
|---|---|
| Dispatcher là Python | `plugin/pi/tokeneconomizer.ts` spawn `python te_bootstrap.py` **mỗi tool call**, timeout 60 s — phiên UAT này có **929 tool call** |
| Session-log không khớp | TE đọc transcript theo mô hình **1 peer**; extension này là **multi-peer/multi-tab** (15 tab) |
| Overhead phải vào bill | TE tính overhead vào bill (`ledger.py` `OVERHEAD_KEYS`); bên ta một extension không tự thu tiền ⇒ **B0 phải tồn tại trước** để chi phí judge/redirect ghi vào **cùng sổ** (`effectiveOverride`) |

### 8.3 Trạng thái

- **Implement:** xong B0–B3 — **22 file mới** trong `extension/src/pi-workflow/economizer/` + wiring ở `session-host/{host-resources,create-host,loadout}.ts`.
- **Verify:** `npx tsc -p extension/tsconfig.json --noEmit` → **exit 0**; `npx vitest run src/pi-workflow/economizer` → **12 file / 109 test PASS / 0 fail**; **0 file > 200 dòng** trong `economizer/`.
- **Chưa:** build VSIX + UAT thật (xem `TOKEN-ECONOMIZER-PORT.md` §7).
- **Ghi chú:** chi phí **của chính các cơ chế** (judge, redirect) được ghi vào cùng ledger — nên mọi so sánh "tiết kiệm" sau này đều là **số thật**, không phải claim.
