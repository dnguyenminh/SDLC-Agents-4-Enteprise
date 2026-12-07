# SA4E-445 — Port TokenEconomizer (Microsoft Research + UC Berkeley) sang TypeScript/NodeJS

> **Trạng thái:** Implement xong (B0–B3), chờ build VSIX + UAT.
> **Nguồn ý tưởng:** `microsoft/TokenEconomizer` (MIT) — clone tại `%TEMP%\opencode\TokenEconomizer`.
> **Nguyên tắc:** port **ý tưởng**, không port code. Không dùng Python.

---

## 1. Bối cảnh — vì sao cần

Phiên UAT thật ngày 2026-11-26 (`UAT-SESSION-2026-11-26-ANALYSIS.md`) để lộ 3 mẫu lãng phí tiền:

| Số liệu | Giá trị |
|---|---|
| Tab / message / tool call | 15 / 1.521 / **929** |
| Tool fail | **72** |
| WORKER_TIMEOUT | **3** |
| `peer_spawn_*` chặn | **17 lần / 8.653,6 s ≈ 144 phút** (max 1 lần ≈ 20,25 phút) |
| Turn chạy tiếp sau timeout | T4: **47 tool call** sau khi đã timeout; T10: **84 tool call** |

Ba mẫu lãng phí tương ứng đúng với 3 cơ chế của TokenEconomizer:

1. **Không đo tiền** → không biết cơ chế nào đáng giá; mọi claim "tiết kiệm" là khẳng định, không phải số.
2. **Vòng lặp không bị chặn** → worker đã timeout vẫn tiếp tục 47–84 tool call; chi phí là của turn đã bị giết.
3. **Tool schema bị trả phí vô ích** → tool definition được gửi lại **mọi request** dù repository không bao giờ gọi tới.
4. **Agent đỏ lại đúng một lỗi môi trường** mỗi session → thời gian + token bị đốt vì khám phá lại từ đầu.

---

## 2. Quyết định kiến trúc — port, KHÔNG cài plugin

**Không cài nguyên plugin TokenEconomizer vào extension.** Lý do (đã kiểm tra trực tiếp source của TE):

| Vấn đề | Bằng chứng |
|---|---|
| Dispatcher là Python | `plugin/pi/tokeneconomizer.ts` spawn `python te_bootstrap.py` **mỗi tool call**, timeout 60 s. Phiên UAT có **929 tool call** → 929 lần spawn Python. |
| Session-log model không khớp | TE đọc transcript Pi CLI theo model **session-log của 1 peer**; extension này là **multi-peer/multi-tab** (15 tab). |
| Chi phí proposer/judge không được tính | TE tính overhead vào bill (`ledger.py` `OVERHEAD_KEYS`); bên ta một extension không thể tự thu tiền — nên **B0 phải tồn tại trước** để overhead của judge/redirect cũng được ghi vào cùng sổ. |

Vì vậy ta **port toàn bộ ý tưởng** sang TypeScript, chạy **in-process** trong extension, với 2 điều chỉnh bắt buộc:

- **Fail-open tuyệt đối**: mọi cơ chế bỏ qua lỗi, không được làm hỏng một turn.
- **Chi phí cơ chế phải nằm trong cùng sổ với chi phí công việc** — nếu không, "tiết kiệm" là ảo.

Thứ tự triển khai: **B0 cost ledger (đo trước) → B1 loop judge → B2 tool prune theo evidence → B3 micro-skills/manual.**

---

## 3. Bản đồ 3 cơ chế TokenEconomizer → TypeScript

| Cơ chế TE | Nguồn Python | Nơi cài trong extension | Seam Pi API | Ghi chú thích nghi |
|---|---|---|---|---|
| **Cost ledger** | `tokeneconomizer/pricing.py`, `ledger.py` | `economizer/pricing.ts`, `ledger.ts`, `ledger-store.ts`, `usage-capture.ts`, `cost-ledger-extension.ts` | `message_end` | TE **hard-fail** khi model không có giá → bản port **mềm**: `live model.cost` > `MODEL_WEIGHTS` > family default > neutral fallback, và ghi lại nguồn giá dùng. |
| **Loop judge (loopguard)** | `loopguard/state.py`, `rules.py`, `envelope.py`, `judge.py` | `economizer/spiral-state.ts`, `loop-rules.ts`, `envelope.ts`, `judge.ts`, `judge-runner.ts`, `loop-judge-extension.ts` | `tool_result` + `agent_start` + `agent_end` | Đơn vị của TE là **turn**; bản port dùng **tool call đã hoàn tất** (budget 25 call/turn) và scale ngưỡng cho vừa trong budget. **Không bao giờ dừng turn** — tệ nhất chỉ redirect. |
| **Tool prune (toolprune)** | `toolprune/stage.py`, `tools.py` | `economizer/tool-evidence.ts`, `tool-evidence-extension.ts` + `session-host/loadout.ts` | `tool_result` + `message_end` + `agent_end` | Bổ sung **scope theo ROLE**: tool BA không dùng không được prune cho DEV. |
| **Micro-skills / manual** | `microskills/observe.py`, `envfacts.py`, `lifecycle.py` | `economizer/observe.ts`, `env-facts.ts`, `manual-lifecycle.ts`, `manual-store.ts`, `manual-extension.ts` | `tool_result` + `before_agent_start` | Học **không tốn LLM** — chỉ đọc output của lệnh shell đã chạy. |

### 3.1 B0 — Cost ledger

**Định nghĩa chi phí (giữ nguyên tinh thần TE):**

```
task_cost(t) = effective_exec(t) + overhead(t)
```

`effective_tokens` quy đổi usage thô thành **tương đương token input tươi** theo tỉ lệ giá thật, vì trong agent loop phần lớn context là **cache re-read** bị provider tính giá rẻ hơn nhiều:

```
effective = input·w_in + cacheRead·w_cacheRead + cacheWrite·w_cacheWrite + output·w_out
```

- `w_in = 1` (base), `w_cacheRead` ≈ 0.1 (Anthropic) / 0.5 (OpenAI), `w_out` ≈ 5–8.
- Nguồn giá theo thứ tự: `live model.cost` → bảng tĩnh `MODEL_WEIGHTS` → family default → neutral fallback.

**Seam = `message_end`, KHÔNG phải `context`.** Lý do (đã xác minh trong source của chính repo này):

- `context` fires **trước mỗi request** → cùng một assistant message bị thấy nhiều lần → **đếm trùng**.
- `session-eviction-hook.ts:87-96` **zero usage** của message bị clone → **mất chi phí**.
- `message_end` fires **một lần cho mỗi provider call** và mang đúng `usage` của provider → chuẩn.

**Lưu trữ:** `.pi/economizer/cost-ledger.jsonl` (append-only, một dòng = một model call) + `cost-summary.json` (ghi atomic: temp file + rename). Không ghi được thì **chỉ log cảnh báo**, không throw.

### 3.2 B1 — Loop judge

Cascade 3 tầng, rẻ trước đắt sau:

1. **TẦNG 0 — miễn phí** (`gateForJudge`): chạy mọi tool call. Mở cổng khi `turns ≥ gateMinTurns` **và** (lỗi lặp lại ≥ 1 **hoặc** `errorOutputs ≥ gateErrorOutputs`).
2. **TẦNG 1 — judge có trả phí** (`llmStuckJudge`): chỉ gọi khi cổng mở, **tối đa 1 lần/turn**, trên digest **rò rỉ an toàn** (chỉ tên lệnh, pattern tìm kiếm, **basename** file đã sửa, **chữ ký** lỗi — không có nội dung file, không có mô tả task). Verdict JSON `{stuck, confidence, reason}`; `stuck=null` = mơ hồ → **tha turn**.
3. **BACKSTOP cứng** (`backstopTurns`): judge **không** có quyền bác; nó là điều kiện *và* với `isStuck`.

**Quy tắc "stuck" nghiêm** (`isStuck`): `churn` **AND** `errors` **AND** `stagnation` — cần cả ba để một task khó nhưng vẫn tiến triển không bị nhận nhầm.

**Redirect** (`nudgeText` / `llmNudgeWriter`): phản chiếu lại **chính hành động của agent**, đề xuất **giả thuyết khác hẳn**, và **không bao giờ** bảo agent dừng. Gửi bằng `pi.sendMessage(..., { deliverAs: 'steer' })` → agent đọc ngay trong turn hiện tại.

**Envelope theo repository** (`envelope.ts`): `margin × p90` của số tool call của các session **đã resolve** — dùng **percentile p90 chứ không phải max**, để một session resolve rất dài không vô hiệu hoá guard cho mọi session ngắn hơn. Chỉ có tác dụng khi đủ `envelopeMinSamples` mẫu.

**Ngưỡng (scale theo budget 25 tool call/turn):**

| Knob | Default | Aggressive | Conservative |
|---|---|---|---|
| `gateMinTurns` | 10 | 7 | 16 |
| `minTurns` | 12 | 9 | 18 |
| `editChurn` | 4 | 3 | 5 |
| `distinctEditFiles` | 3 | 3 | 3 |
| `errorOutputs` | 5 | 4 | 7 |
| `stagnation` | 0.20 | 0.12 | 0.30 |
| `judgeConfidence` | 0.70 | 0.55 | 0.85 |
| `backstopMult` | 2.5 | 1.8 | 3.5 |
| `envelopeMargin` | 1.25 | 1.0 | 1.5 |

### 3.3 B2 — Tool prune theo evidence

Định nghĩa schema của agent được **gửi lại và bị tính phí mọi request**, dù repo có bao giờ gọi tới hay không. Quy tắc bằng chứng (port từ `config.py` của TE):

- Tool được đề xuất bỏ khi: **không dùng** qua `evidence = 10` **prompt** trên **≥ 2 session**, **HOẶC** không dùng qua `sessions = 5` session liên tiếp.
- Tool **được bảo vệ** (không bao giờ bỏ): `CORE_FILE_TOOLS` + `DISCOVERY_TOOLS` + `CORE_ENGINE_TOOLS` + `SMALL_TIER_CODE_INTEL_TOOLS` (lấy từ `pi-agent/tool-loadout.ts`) — và **mọi tool từng được gọi 1 lần**.
- Bằng chứng **tích luỹ cả khi đang tắt prune** → bật sau vẫn có dữ liệu.

**Mở rộng so với TE: scope theo ROLE.** TE chạy 1 agent/repository; bản port chạy 9 role (BA/TA/SA/DEV/QA/Security/DevOps/UI/SM) trên cùng repo. Nếu BA không bao giờ gọi `jira_create` nhưng DEV gọi mỗi ngày → **không được prune cho DEV**. Vì vậy state lưu theo `roles: { ROLE: counters }`.

**Cơ chế:** extension chỉ **đo** (`tool_result` → tool nào được gọi; `message_end` → số prompt; `agent_end` → chốt streak); việc **bỏ** xảy ra ở `session-host/loadout.ts` khi dựng loadout cho session kế tiếp.

### 3.4 B3 — Micro-skills / manual

Học **miễn phí** từ dữ liệu đã có: mọi lệnh shell đã chạy được phân loại theo **intent** (chạy test / chạy interpreter / build-check / package tool / fetch / probe VCS) và **form** (cách viết lệnh), kèm **error class** đọc từ output.

**5 họ fact:**

| Family | Điều kiện | Claim sinh ra |
|---|---|---|
| `form_repair` | form A của intent lỗi hạ tầng, form B chạy được | "`A` fails here with <error>; `B` works." |
| `boundary` | mọi fetch tới host đều lỗi mạng | "Outbound connections to <hosts> are refused here." |
| `empty_probe` | probe loại đó luôn trả về rỗng | "checkout này không có remote/branch/tag ngoài HEAD." |
| `env_value` | code đòi biến môi trường, run có set biến đó chạy được | "Code cần `<VAR>=<value>` ở đây." |
| `absent_tool` | tool không cài, không có cách nào chạy được | "`<tool> …` fails here with command not found." |

**Vòng đời** (`manual-lifecycle.ts`, port `lifecycle.py`): `CANDIDATE → ACTIVE → RETIRED`.

- `K_PROMOTE = 3` lần xác nhận để lên ACTIVE. Với fact **drift** (gắn với code), 3 lần xác nhận phải là **3 file khác nhau** — cùng một file thì đó là trùng hợp của một task, không phải bằng chứng repository-wide.
- `GAMMA = 0.8` (suy hao theo độ cũ), `LAMBDA = 5` (trọng số phủ định — **bất đối xứng, nghiêng về retire**), `SCORE_FLOOR = 0`.
- **High-stakes** (ví dụ tool vắng mặt): **một** phủ định sạch là **RETIRED ngay**, kể cả khi đang ở CANDIDATE (port `envfacts.py::fold`).
- **Firing gate**: chỉ inject khi `fireDen ≥ FIRE_MIN_N = 4` **và** `firingRate ≥ FIRE_GATE = 0.40` — tức là lãng phí mà fact này ngăn **thực sự xảy ra** ở ít nhất 40% số task đã chạm tới nó.

**Lint:** claim nào đọc như lời dặn "hoàn thành / kiểm chứng" (`skip`, `do not`, `done`, `verify`, …) bị **từ chối** — manual chỉ được *phát biểu sự thật về môi trường*, không được *ra lệnh*.

**Inject:** prompt section `sdlc_manual` qua `before_agent_start`, **đặt trên MỌI prompt** (Pi diff section giữa các run — prompt bỏ section sẽ bị ghi nhận là REMOVED). Giới hạn: **≤ 4 fact**, **≤ 150 token**. Session được resume sẽ đọc lại section mang theo từ branch (`carriedSection`).

---

## 4. Bố cục file

```
extension/src/pi-workflow/economizer/
├── models.ts                 # model dữ liệu thuần (không hành vi)
├── pricing.ts                # cache-aware effective tokens + nguồn giá
├── ledger.ts                 # CostLedger — 1 định nghĩa chi phí cho mọi cơ chế
├── ledger-store.ts           # JSONL append + summary atomic
├── usage-capture.ts          # trích usage của provider
├── cost-ledger-extension.ts  # hook message_end
├── spiral-state.ts           # fold tín hiệu loop (churn/errors/stagnation)
├── loop-rules.ts             # gate miễn phí, heuristic, backstop, redirect
├── loop-guard.ts             # trạng thái 1 turn + budget 1 judge / 1 redirect
├── envelope.ts               # envelope p90 theo repo + ngưỡng học được
├── judge.ts                  # prompt judge/redirect-writer + parse JSON
├── judge-runner.ts           # adapter pi-ai streamSimple (side-call)
├── loop-judge-extension.ts   # hook tool_result → redirect steer
├── tool-evidence.ts          # bằng chứng dùng/không dùng (scope theo role)
├── tool-evidence-extension.ts# hook đo bằng chứng
├── observe-vocabulary.ts     # từ vựng intent + bảng error class
├── observe.ts                # phân loại lệnh: intent / form / error class
├── env-facts.ts              # 5 họ fact: đề xuất + claim
├── env-facts-verdict.ts      # verdict của 1 session về 1 fact đã có
├── manual-lifecycle.ts       # CANDIDATE → ACTIVE → RETIRED
├── manual-store.ts           # kho fact + lint + render cap
└── manual-extension.ts       # inject section `sdlc_manual` + fold cuối session
```

> Tách file theo chuẩn repo (≤ 200 dòng/file, ≤ 20 dòng/hàm, model tách riêng):
> `observe-vocabulary` (dữ liệu từ vựng) tách khỏi `observe` (hành vi phân loại),
> `env-facts-verdict` (đánh giá) tách khỏi `env-facts` (đề xuất),
> `loop-guard` (trạng thái) tách khỏi `loop-judge-extension` (hook Pi).

**Wiring:**

| File | Thay đổi |
|---|---|
| `session-host/host-resources.ts` | `buildEconomizerExtensions()` đăng ký **4** hidden extension; thêm tham số `judgeModels` / `judgeModel`. |
| `session-host/create-host.ts` | Truyền `modelRuntime` / `model` của session → judge chạy trên **đúng provider + credential + bảng giá** của session đó. |
| `session-host/loadout.ts` | Lọc `mcpPool` theo `ToolEvidenceStore.exclusions()` (B2). |

**Pi API dùng (đã đối chiếu `node_modules/@earendil-works/pi-coding-agent@1.5.0`):**

- `pi.on('message_end' | 'tool_result' | 'agent_start' | 'agent_end' | 'session_shutdown' | 'before_agent_start')`
- `pi.sendMessage(msg, { deliverAs: 'steer' })` — `types.d.ts:1281`
- `pi.getActiveTools()` — `types.d.ts:1305`
- `event.systemPromptOptions.sections` — `types.d.ts:739` (`BuildSystemPromptOptions.sections?: Record<string,string>`)
- `models.streamSimple(model, ctx, opts)` — `pi-ai/dist/types.d.ts:204`

---

## 5. Rủi ro & giới hạn đã biết

| Rủi ro | Giảm thiểu đã làm | Phần còn lại |
|---|---|---|
| Judge gọi lỗi → hỏng turn | `safeJudgeRunner` nuốt lỗi; `assessAbort` bọc try/catch; verdict lỗi → `stuck=null` → tha turn | Chưa có số liệu UAT về tần suất judge fail trên provider thật |
| Judge tốn tiền hơn cả loop nó chặn | Tối đa **1 lần/turn**, chỉ khi cổng miễn phí mở; overhead **ghi vào cùng ledger** | Chưa có A/B số đo trên repo thật |
| Prune nhầm tool cần thiết | Protected set + "từng dùng 1 lần = vĩnh viễn bảo vệ" + scope theo role | Chưa có số liệu "tool bị prune rồi mới phát sinh nhu cầu" |
| Manual inject fact sai | Lint + firing gate + hard-kill high-stakes + fact phải confirm 3 lần | Chưa có số liệu "fact sai gây hại" |
| Ledger không đủ độ chính xác | Ưu tiên `live model.cost`; gateway của repo báo cost = 0 → rơi về bảng tĩnh theo family | Gateway báo 0 giá ⇒ `usd` luôn 0 ⇒ chỉ so được bằng **effective token**, không bằng USD thật |
| `context` event bị đếm trùng/mất dữ liệu | Đã chuyển sang `message_end` | — |

**Hệ thống file trạng thái** (dưới workspace root):

```
.pi/economizer/cost-ledger.jsonl    # từng model call
.pi/economizer/cost-summary.json    # tổng (atomic)
.pi/economizer/envelope.json        # số tool call của session đã resolve
.pi/economizer/tool-evidence.json   # bằng chứng tool theo role
.pi/economizer/manual.json          # fact đã học + vòng đời
```

---

## 6. Bằng chứng kiểm chứng

| Hạng mục | Lệnh | Kết quả |
|---|---|---|
| Type-check | `npx tsc -p extension/tsconfig.json --noEmit` | **exit 0**, 0 error |
| Unit test cơ chế | `npx vitest run src/pi-workflow/economizer` | **12 file / 109 test PASS / 0 fail** |
| Regression toàn extension | `npx vitest run src` | xem `STATUS.json` → `token_economizer_port.verification` |
| Chuẩn kích thước file | đếm dòng `extension/src/pi-workflow/economizer/**/*.ts` | **0 file > 200 dòng** |
| Chuẩn kích thước hàm | đếm thân hàm (brace tracking) | **0 hàm > 20 dòng** (source, không tính khối `describe` của test) |
| Build | `npm run package:prod` | **exit 0** → `extension/sdlc-agents-4-enterprise-1.55.21.vsix` (690 file, 9,32 MB) |
| Cài | `kiro --install-extension ... --force` | **"successfully installed"**, exit 0 |
| Bundle markers | đọc `~/.kiro/extensions/dnguyenminh.sdlc-agents-4-enterprise-1.55.21/out/extension.js` (21.871.465 ký tự) | **21/21 FOUND** (4 tên extension, `sdlc_manual`, 5 tên file state, 4 mã cảnh báo, `effectiveOverride`, `deliverAs`, `Do NOT stop`, `MATERIALLY DIFFERENT hypothesis`, `tool evidence pruning`) |

12 file test mới: `pricing`, `ledger`, `cost-ledger-extension`, `spiral-state`, `loop-rules`, `judge`, `loop-judge-extension`, `tool-evidence`, `tool-evidence-extension`, `observe`, `manual`, `manual-extension`.

> **Lưu ý về version:** giữ nguyên `1.55.21` — đúng version đang cài và đã UAT trong phiên 2026-11-26; build lại cùng version + `--force` là cách triển khai của phiên này (VSIX là artifact gitignored, không đụng WIP `package.json`).

---

## 7. Lộ trình còn lại

1. ~~**Build + cài VSIX**~~ → **xong** (xem §6).
2. **UAT thật** — 3 kịch bản:
   - *Vòng lặp*: worker sửa cùng 1 file + chạy lại test fail → phải nhận **1 redirect** (không bị dừng).
   - *Tool prune*: chạy ≥ 2 session không dùng `jira_create` ở role DEV → session thứ 3 loadout **không còn** `jira_create`; nhưng role BA vẫn còn.
   - *Manual*: 4 session cùng fail `pytest` (module missing) rồi `python -m pytest` chạy được → session 5 system prompt phải có section `sdlc_manual`.
3. **Đo tiết kiệm** bằng ledger: `effectiveTokens` + `overheadEffectiveTokens` của session có cơ chế vs. session không có.

---

## 8. Nguồn

- Repo ý tưởng: `microsoft/TokenEconomizer` (MIT, Microsoft Research + UC Berkeley). Công bố: −18,4…−30,9% cost trên SWE-Bench (rẻ hơn 30/30 ô), −16…21% Web-Bench, −6…20% security audits.
- Bằng chứng UAT nội bộ: `documents/SA4E-445/UAT-SESSION-2026-11-26-ANALYSIS.md`.
