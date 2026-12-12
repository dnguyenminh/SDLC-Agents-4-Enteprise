# 12-Factor Agents — Mapping sang SDLC-Agents-4-Enterprise (SA4E-445)

> **Nguồn:** [humanlayer/12-factor-agents](https://github.com/humanlayer/12-factor-agents) — `content/factor-01..12` + `content/appendix-13-pre-fetch.md` (đọc qua `raw.githubusercontent.com`, 2026-11-29).
> **Phạm vi đọc:** `extension/src/pi-workflow`, `extension/src/pi-agent`, `extension/src/chat`, `backend/src/engine`, `backend/src/modules/memory`.
> **Mục đích:** research + gap analysis. **Không sửa code, không sửa file nguồn.**
> **Bối cảnh liên quan:** SA4E-445 v2.11 đã implement module-scoped KB retrieval (`get_module_context`) + rule-card standard + single-session context recall (worker findings → KB → LLM recall; compacted history → KB → recall).

---

## (a) Bảng tổng quan

| # | Factor | Trạng thái | Bằng chứng chính (file:line) |
|---|--------|-----------|-------------------------------|
| 1 | Natural Language → Tool Calls | ✅ ALREADY COVERED | `extension/src/pi-workflow/peer/strategy-decider-prompt.ts:30` · `backend/src/engine/tools/register-tools.ts:73-79` · `backend/src/engine/tools/module-context-tool.ts:57-67` · `extension/src/pi-workflow/peer/peer-tools-wait.ts:25` |
| 2 | Own your prompts | ✅ ALREADY COVERED | `extension/src/pi-agent/prompt-template.service.ts:37-100` · `extension/src/pi-workflow/peer/worker-prompts.ts:21-55` · `extension/src/pi-workflow/peer/strategy-decider-prompt.ts:22-41` · `extension/src/pi-workflow/session-host/engine-context.ts:25-32` |
| 3 | Own your context window | ✅ ALREADY COVERED | `extension/src/pi-workflow/skeleton/skeleton-provider.ts:64-75,102-124` · `extension/src/chat/compact/context-recall.ts:60-133` · `backend/src/engine/tools/module-context-tool.ts:103-120` · `backend/src/modules/memory/rule-card.ts:24-42` |
| 4 | Tools are just structured outputs | ⚠️ PARTIAL | Input schema có: `backend/src/engine/tools/module-context-tool.ts:50-67`, `backend/src/modules/memory/tool-definitions.ts:8`. **Thiếu output schema/validation** |
| 5 | Unify execution state & business state | ⚠️ PARTIAL | Business state unified: `extension/src/pi-workflow/pi-workflow.ts:139-152`, `extension/src/pi-workflow/state-adapter.ts:11-44`. **Execution state nằm ngoài thread**: `extension/src/chat/engine/ToolApprovalGate.ts:28`, `extension/src/pi-workflow/session-host/registry.ts:10` |
| 6 | Launch/Pause/Resume with simple APIs | ⚠️ PARTIAL | `extension/src/pi-workflow/checkpointer-adapter.ts:14-25`, `extension/src/pi-workflow/remote-checkpointer-store.ts:74-121`, `extension/src/chat/engine/SessionManager.ts:45-92`, `extension/src/pi-workflow/peer/peer-tools-wait.ts:47-62`. **Thiếu API launch/resume từ ngoài** |
| 7 | Contact humans with tool calls | ⚠️ PARTIAL | Gate + fail-closed peer approval có: `extension/src/chat/engine/ToolApprovalGate.ts:27-104`, `extension/src/pi-workflow/approval-adapter.ts:19-31`, `extension/src/pi-workflow/peer/approval-handler.ts:2-13`. **Thiếu tool `request_human_input` do model tự gọi** |
| 8 | Own your control flow | ✅ ALREADY COVERED | `extension/src/pi-workflow/phase-router.ts:40-87` · `extension/src/pi-workflow/economizer/loop-guard.ts:30-98` · `extension/src/pi-agent/session-budget-gate.ts:62-83` · `extension/src/pi-workflow/session-host/failure-class-tracker.ts:47-73` |
| 9 | Compact Errors into Context Window | ⚠️ PARTIAL | `extension/src/pi-workflow/session-host/tool-feedback-extension.ts:61-80` · `extension/src/pi-workflow/session-host/failure-class-tracker.ts:30-38` · `extension/src/pi-workflow/utils/classify-llm-error.ts:66-79`. **Thiếu: giấu error đã resolve + escalate-to-human sau N lỗi** |
| 10 | Small, Focused Agents | ✅ ALREADY COVERED | `extension/src/pi-agent/tool-loadout.ts:50-73,125-165` · `extension/src/pi-workflow/peer/role-profiles.ts` · `extension/src/pi-workflow/peer/strategy-decider-prompt.ts:26-30` · `extension/src/pi-workflow/session-host/worker-watchdog.ts` |
| 11 | Trigger from anywhere, meet users where they are | ❌ MISSING (ngoài-phạm vi-trigger) | Trigger nội bộ có: `extension/src/chat/slash-commands/registerCommands.ts:24-131`, `extension/src/pi-workflow/peer/bus.ts:68-70`. **Không có HTTP/webhook/cron/Slack entry point** (grep `webhook|slack|/api/agent` trong `extension/src` → chỉ 1 test fixture token) |
| 12 | Make your agent a stateless reducer | ⚠️ PARTIAL | Fold có: `extension/src/pi-workflow/pi-workflow.ts:139-152`, `extension/src/pi-workflow/state-adapter.ts:11-44`. **Nhiều singleton mutable ngoài thread**: `session-host/registry.ts:10`, `pi-workflow-state-store.ts:8-9`, `peer/bus.ts:40-41`, `chat/engine/ToolApprovalGate.ts:28`, `peer/recall-cache.ts` |
| 13* | *(Appendix)* Pre-fetch all context you might need | ✅ ALREADY COVERED | `backend/src/engine/tools/module-context-tool.ts:2-14,103-120` (1 call → locate+graph+cards) · `extension/src/pi-workflow/skeleton/skeleton-provider.ts:102-124` (ONE batched corpus query) · `extension/src/pi-workflow/session-host/engine-context.ts:69-89` (repo-map prefetch) |

**Tổng:** ✅ 6 · ⚠️ 5 · ❌ 1 (trên 12 factor chính; factor 13 appendix là bonus và đã cover mạnh).

---

## (b) Chi tiết từng factor

### Factor 1 — Natural Language to Tool Calls ✅

**Nguyên tắc:** Chuyển câu tự nhiên thành *structured tool call* (JSON payload có schema) để code deterministic thực thi. LLM quyết định *cái gì*, code quyết định *làm thế nào*.

**Ví dụ (nguồn):** `"can you create a payment link for $750 to Terri..."` → `{"function":{"name":"create_payment_link","parameters":{...}}}` → `stripe.paymentlinks.create(...)`.

**Đối chiếu codebase:**
- Router small-model trả **JSON thuần** + switch deterministic: `extension/src/pi-workflow/peer/strategy-decider-prompt.ts:30` (`"Return JSON ONLY: {"strategy":"direct"|"delegate",...}"`), phần quyết định ở `extension/src/pi-workflow/peer/strategy-decider.ts`.
- Toàn bộ tool code-intel khai báo `inputSchema` JSON Schema: `backend/src/engine/tools/register-tools.ts:73-79`; tool mới `backend/src/engine/tools/module-context-tool.ts:50-67` (`MODULE_CONTEXT_TOOL_DEFINITION`).
- Peer tools dùng TypeBox schema: `extension/src/pi-workflow/peer/peer-tools-wait.ts:25` (`Type.Object({ taskId: Type.String(...) })`), `extension/src/pi-workflow/peer/worker-findings-tool-params.ts`.
- Chuẩn hoá mọi tool call về `{id,name,arguments}` trước khi execute: `extension/src/pi-workflow/utils/tool-normalizer.ts`, `extension/src/pi-workflow/types/executor.types.ts`.
- Worker report dùng protocol line thay vì prose tự do: `extension/src/pi-workflow/peer/worker-report-protocol.ts`.

**Kết luận:** ✅ Đã cover đầy đủ. Không cần hành động.

---

### Factor 2 — Own your prompts ✅

**Nguyên tắc:** Không giao prompt engineering cho framework. Prompt là **first-class code**: kiểm thử được, iterate được, minh bạch.

**Ví dụ (nguồn):** `function DetermineNextStep(thread: string) -> DoneForNow | ListGitTags | ...` với prompt inline + role system/user tường minh.

**Đối chiếu codebase:**
- Service prompt template tự viết, không qua framework: `extension/src/pi-agent/prompt-template.service.ts:37-100` (discover → load → chọn variant theo model tier), kèm guard bảo mật (`prompt-template-scan.ts`: size cap, symlink containment — `prompt-template.service.ts:49-67`).
- Prompt worker nằm **một chỗ, một contract**: `extension/src/pi-workflow/peer/worker-prompts.ts:21-55` (có ghi chú nguyên nhân: *"the round spec said 'use code_search', the brief footer said 'use ls', and the worker followed the footer"*).
- Prompt router small-context tự build: `extension/src/pi-workflow/peer/strategy-decider-prompt.ts:22-41`.
- Prompt format tự định nghĩa (`<scratchpad>` 6 dòng) + virtual context file (`engine://repo-map.md`, `engine://scratchpad-format.md`): `extension/src/pi-workflow/session-host/engine-context.ts:19-32,69-89`.
- Prompt turn được compose trong code: `extension/src/pi-workflow/session-host/turn-visible-prompt.ts:51-54`.
- Có test cho prompt *mechanics*: `extension/src/pi-agent/__tests__/prompt-template.service.test.ts`, `prompt-template-tiers.test.ts`, `prompt-template-security.test.ts`.

**Kết luận:** ✅ Đã cover. *(Ghi chú nhỏ — không tính là gap: `extension/src/pi-agent/__tests__/eval-harness.test.ts:40-114` đo faithfulness/task-success/token-saving nhưng chưa có golden-file cho **nội dung** prompt; đề xuất nhỏ ở P2.)*

---

### Factor 3 — Own your context window ✅

**Nguyên tắc:** Context window là giao diện chính với LLM. Tự quyết định *đưa gì vào* context (prompt, RAG, history, tool calls, memory, error) và *định dạng thế nào* để tối ưu token + attention.

**Ví dụ (nguồn):** XML-style `<list_git_tags>…</list_git_tags_result>` thay vì chuỗi message chuẩn; lỗi được giấu khỏi context sau khi đã resolve.

**Đối chiếu codebase — đây là factor mạnh nhất của repo:**
- **Skeleton** (context dạng code-outline, budget-aware): `extension/src/pi-workflow/skeleton/skeleton-provider.ts:64-75` (`getSections`), `:102-124` (ONE batched corpus query + global-budget render + fallback ladder), `skeleton-renderer.ts`, `skeleton-truncator.ts`.
- **Progressive disclosure / context-retrieval**: `extension/src/pi-agent/context-retrieval/progressive-disclosure.ts`, `summary-tree.ts`, `ranker.ts`, `symbol-outline-extractor.ts`.
- **3-tier pipeline locate → skeleton+graph+cards → drill-down**: `backend/src/engine/tools/module-context-tool.ts:2-14` (mô tả), `:103-120` (thực thi Tier 1/2 + budget trim), Tier 3 cố ý **không** prefetch (`:10`).
- **Module-scoped KB retrieval**: `backend/src/modules/memory/rule-card.ts:24-42` (validate `module:`/`severity:`), `backend/src/modules/memory/engine/search-filter-sql.ts:34-67` (prefix-match 6 clause), `backend/src/modules/memory/search-filters.ts:36-37`, `backend/src/modules/memory/tool-definitions.ts:8` (`mem_search.module`).
- **KB → LLM recall (worker findings)**: ingest `extension/src/pi-workflow/peer/worker-findings-kb-ingest.ts:95-116,174-187`; recall `extension/src/pi-workflow/peer/worker-findings-recall-entry.ts:120-144` (LLM-select trong char budget), `:170-195`, `:203-222`.
- **KB → LLM recall (compacted history)**: `extension/src/chat/compact/context-recall.ts:60-87` (ingest), `:95-133` (recall + gap tracking), index file `extension/src/pi-workflow/session-host/context-history-index.ts:14-26,60-69`.
- **Compaction / eviction**: `extension/src/pi-agent/session-compactor.ts:23-28` (ngưỡng 0.95/0.85/0.70), `extension/src/pi-workflow/transcript-compaction/tombstone.ts:115-141`, `scratchpad-eviction.ts`, `thinking-compactor.ts`, `turn-pruner.ts`.
- **Budget gate trước khi gọi LLM**: `extension/src/pi-agent/session-budget-gate.ts:62-83` + `budget-gate.ts` (ladder compress → drop steering → min loadout, REJECT chặn provider call).
- **Context pipeline pluggable (own pipeline, không mặc định framework)**: `extension/src/pi-workflow/pi-context-pipeline.ts:83-107`.

**Kết luận:** ✅ Đã cover mạnh. Phần còn thiếu nhỏ về "ẩn error đã resolve" được xử lý ở **Factor 9** (⚠️) và đề xuất P1-5.

---

### Factor 4 — Tools are just structured outputs ⚠️

**Nguyên tắc:** Tool = structured output của LLM kích hoạt code deterministic. Ranh giới rõ: LLM chọn *intent*, code chọn *cách thực hiện*. Tool không cần phức tạp.

**Ví dụ (nguồn):** `class CreateIssue { intent: "create_issue"; issue: Issue }` → LLM xuất JSON → switch statement.

**Đối chiếu codebase:**
- ✅ **Input side đã chuẩn:** `backend/src/engine/tools/module-context-tool.ts:50-67` (inputSchema + required), `backend/src/engine/tools/register-tools.ts:73-79`, `backend/src/modules/memory/tool-definitions.ts:8`, `extension/src/pi-workflow/peer/peer-tools-wait.ts:25` (TypeBox), `extension/src/pi-workflow/peer/worker-findings-tool-params.ts` (zod).
- ✅ **Deterministic dispatch:** `backend/src/engine/tools/register-tools.ts:162` (`get_module_context: (a, ctx) => p(handleGetModuleContext(...))`), `extension/src/pi-workflow/pi-workflow.ts:110-121` (executor chỉ nhận `tools` + `systemPrompt`).
- ✅ **Output chuẩn hoá về text/JSON:** `backend/src/engine/tools/module-context-tool.ts:122` (`JSON.stringify(result, null, 2)`), `extension/src/pi-workflow/session-host/engine-safe-tools.ts:81` (`{ content:[{type:'text',text}], details:{isError:true} }`).
- ⚠️ **Thiếu output contract:** không có schema khai báo cho *output*; `ModuleContextResult` chỉ là TS interface (`module-context-tool.ts:34-47`) — không validate runtime. Tool result trả về model là text tự do ở nhiều nơi (`extension/src/pi-workflow/peer/peer-tools-wait.ts:56` → `textResult(...)`).

**Thiếu gì:** Không có `outputSchema` + validation cho tool quan trọng ⇒ model parse JSON tự do, lỗi shape không bị chặn sớm. (`extension/src/pi-workflow/peer/finding-verify.ts` chỉ verify *citation*, không verify shape.)

---

### Factor 5 — Unify execution state & business state ⚠️

**Nguyên tắc:** Execution state (current step, waiting status, retry count) và business state (messages, tool calls, results) nên là **một** nguồn sự thật. Mọi execution state nên suy ra được từ context window.

**Ví dụ (nguồn):** thread = list of events; current step/waiting status chỉ là metadata suy ra từ thread.

**Đối chiếu codebase:**
- ✅ **Business state đã unified & serializable:** `extension/src/pi-workflow/types/pi-workflow-state.ts` (`PipelineState` / `PiInternalState`), mapping thuần `extension/src/pi-workflow/state-adapter.ts:11-44`, fold 1 state duy nhất `extension/src/pi-workflow/pi-workflow.ts:139-152` (`chatHistory` + `toolCallCount` + `errors` + `pipelineStatus`), lưu 1 nơi `extension/src/pi-workflow/checkpointer-adapter.ts:21-25` → `extension/src/pi-workflow/remote-checkpointer-store.ts:93-121`.
- ✅ **Debug/observability:** thread → checkpoint JSON đọc lại được (`remote-checkpointer-store.ts:81-86`).
- ⚠️ **Execution state nằm NGOÀI thread, trong process memory:**
  - Approval đang chờ: `extension/src/chat/engine/ToolApprovalGate.ts:28` (`private readonly pending = new Map<string, PendingApproval>()`) — không có trong `PipelineState`.
  - Session host cache (đang chạy turn): `extension/src/pi-workflow/session-host/registry.ts:10` (`const hosts = new Map(...)`).
  - Peer bus queue + busy tabs: `extension/src/pi-workflow/peer/bus.ts:40-41`.
  - Run registry của agent: `extension/src/pi-workflow/peer/agent-runs-registry.ts`.
  - Approval pending cho peer: `extension/src/pi-workflow/peer/approval-gate-pending.ts`.

**Thiếu gì:** Khi extension reload / IDE crash, thread được hydrate lại từ KB nhưng **không biết mình đang chờ approval nào, đang chờ worker nào, đã recall những gì** ⇒ resume không tái tạo được đúng trạng thái trước.

---

### Factor 6 — Launch/Pause/Resume with simple APIs ⚠️

**Nguyên tắc:** Agent là program ⇒ phải launch/query/resume/stop bằng API đơn giản. Long-running operation phải pause được. **External trigger (webhook) phải resume được agent mà không cần deep integration.**

**Ví dụ (nguồn):** `POST /webhook` → load thread by id → push `response_from_human` → `determine_next_step(thread_to_prompt(thread))`.

**Đối chiếu codebase:**
- ✅ **Pause trong turn:** `extension/src/pi-workflow/peer/peer-tools-wait.ts:47-62` (block bounded bởi worker watchdog; trả "still running" để model kết thúc turn), `extension/src/pi-workflow/phase-router.ts:65-71` (abort/reject → `pipelineStatus: 'HALTED'`).
- ✅ **Resume qua checkpoint:** `extension/src/pi-workflow/checkpointer-adapter.ts:14-25`, `extension/src/pi-workflow/remote-checkpointer-store.ts:74-91`, `extension/src/pi-workflow/pi-workflow.ts:173-175` (`loadPersistedState`).
- ✅ **Resolve session không cần state cục bộ (multi-IDE):** `extension/src/chat/engine/SessionManager.ts:45-92` (list active thread từ backend KB → reuse hoặc create).
- ✅ **Stop/abort:** `extension/src/pi-workflow/session-host/session-abort.ts:15-27`, `extension/src/pi-workflow/session-host/registry.ts:68-79`.
- ⚠️ **Thiếu API bên ngoài:** mọi launch/resume đều là **in-process** trong extension host. `extension/src/chat/ipc/IpcBridge.ts:35-80` là *client* WebSocket đi ra (Kiro/AntiGravity), không phải server nhận lệnh. Không có `POST /api/agent-runs` để trigger/resume từ ngoài.

---

### Factor 7 — Contact humans with tool calls ⚠️

**Nguyên tắc:** LLM nên luôn có thể **chủ động** hỏi người bằng một tool call có cấu trúc (`request_human_input` với `question/context/options`), thay vì bị kẹt trong lựa chọn token đầu tiên. Tool cho phép outer-loop (Agent→Human), multi-human, Agent→Agent, durable.

**Ví dụ (nguồn):** `class RequestHumanInput { intent:"request_human_input"; question; context; options: Options }` → `thread.events.append({type:'human_input_requested'})` → `save_state(thread)` → `notify_human(...)` → return (đợi webhook).

**Đối chiếu codebase:**
- ✅ **Approval = tool call có cấu trúc:** `extension/src/chat/engine/ToolApprovalGate.ts:27-104` (deferred Promise theo `toolCallId`, idempotent `:57-68`, timeout auto-reject, retry ≤3 `:92-104`, metrics + `ApprovalEventLog`), `extension/src/pi-workflow/approval-adapter.ts:19-31,46-92` (replay-safe single-use), wiring **pre-execution** `extension/src/pi-workflow/pi-workflow.ts:37-39` + chú thích `:123-128` (fix blocker "stops mid-way").
- ✅ **Fail-closed cho peer turn:** `extension/src/pi-workflow/peer/approval-handler.ts:2-13`, `extension/src/pi-workflow/peer/approval-read-only-tools.ts`, `extension/src/pi-workflow/peer/approval-waiting-listener.ts`.
- ✅ **Agent→Agent dùng chung tool-call path:** `extension/src/pi-workflow/peer/bus.ts:68-70` (`origin: 'agent' | 'user'`), `extension/src/pi-workflow/peer/tools.ts:38-55`.
- ⚠️ **Thiếu `request_human_input` do model tự gọi:** approval là **host-injected hook** trước tool nguy hiểm — model **không** chủ động hỏi "tôi nên làm gì tiếp?" với `{question, context, options}`. Không có `human_response` event trong thread; không có multi-human coordination.

---

### Factor 8 — Own your control flow ✅

**Nguyên tắc:** Tự xây control structure: break loop khi cần human, summarization/cache tool result, LLM-as-judge, compaction, logging/tracing/metrics, rate limit, durable sleep/wait.

**Ví dụ (nguồn):** `handle_next_step` với 3 nhánh: `request_clarification` (break + webhook), `fetch_open_issues` (continue), `create_issue` (break + approval).

**Đối chiếu codebase:**
- ✅ **Phase machine deterministic:** `extension/src/pi-workflow/phase-router.ts:40-87` (transition table + `IntentSchema`).
- ✅ **LLM-as-judge + loop/spiral guard:** `extension/src/pi-workflow/economizer/loop-guard.ts:30-98` (judge 1 lần/turn, redirect 1 lần/turn — hai invariant được encode trong code), `loop-judge-extension.ts`, `judge-runner.ts`, `spiral-state.ts`, `envelope.ts`.
- ✅ **Manual takeover:** `extension/src/pi-workflow/economizer/manual-controller.ts`, `manual-lifecycle.ts`, `manual-extension.ts`.
- ✅ **Budget-driven steering:** `extension/src/pi-workflow/turn-budget/TurnBudgetGuard.ts`, `extension/src/pi-workflow/turn-budget/steer-corrections.ts`, `extension/src/pi-workflow/peer/worker-work-loop-policy.ts`, `worker-work-loop-budget.ts`.
- ✅ **Circuit breaker:** `extension/src/pi-workflow/session-host/failure-class-tracker.ts:47-73`, `repetitive-tool-call-guard.ts`, `assistant-repetition-monitor.ts`.
- ✅ **Escalation ladder trước LLM call:** `extension/src/pi-agent/session-budget-gate.ts:62-83` + `budget-gate.ts`.
- ✅ **Coordinator tool gate khi chờ con:** `extension/src/pi-workflow/session-host/coordinator-tool-gate.ts:86-100` (đóng tool set khi chờ worker).

**Kết luận:** ✅ Đã cover. Không cần hành động.

---

### Factor 9 — Compact Errors into Context Window ⚠️

**Nguyên tắc:** Tool fail ⇒ đưa error message vào context để LLM tự sửa (self-healing). Nên có error counter (≈3 lần) rồi escalate / restructure context. Lỗi đã resolve nên bị **ẩn** khỏi context.

**Ví dụ (nguồn):** `except Exception as e: thread["events"].append({type:'error', data:format_error(e)})` + `consecutive_errors` → ≥3 thì break/escalate.

**Đối chiếu codebase:**
- ✅ **Error được đưa lại context dưới dạng actionable:** `extension/src/pi-workflow/session-host/tool-feedback-extension.ts:61-80` — `read`/`read_code_block` ENOENT được thay bằng **listing thật** của thư mục, chặn lần đoán thứ 3, dedupe read lặp; `tool-feedback-enoent.ts`, `enoent-directory-tracker.ts`.
- ✅ **Phân loại lỗi:** `extension/src/pi-workflow/session-host/failure-class-tracker.ts:30-38` (`ENOENT|PERMISSION|BLOCKED_LS_FIRST|INVALID_ARGS|TIMEOUT|OTHER`), `extension/src/pi-workflow/peer/failure-category.ts` + `failure-category-retry.ts` + `failure-category-summary.ts`.
- ✅ **Phân biệt lỗi hệ thống vs thiếu finding:** `extension/src/pi-workflow/peer/worker-findings-recall-entry.ts:96-104`, `extension/src/pi-workflow/chat/compact/context-recall.ts:119` (gap "system issue, not a missing finding").
- ✅ **LLM/gateway error classification:** `extension/src/pi-workflow/utils/classify-llm-error.ts:66-79` (retryable vs deterministic ⇒ model fallback đúng).
- ⚠️ **Thiếu 2 điều:**
  1. **Không có "ẩn error đã resolve"** khỏi context window. `extension/src/pi-workflow/transcript-compaction/tombstone.ts:115-141` chỉ ghi nhớ *tool activity bị drop*, không gỡ các lần lỗi đã hết.
  2. **Không có error counter dẫn tới escalate-to-human.** Breaker ở `failure-class-tracker.ts:64-65` chỉ sinh *corrective message* (`REPETITIVE_TOOL_FAILURE_CLASS…`, `:18-20`), không chuyển quyền quyết định cho người.

---

### Factor 10 — Small, Focused Agents ✅

**Nguyên tắc:** Agent nhỏ, tập trung, 3–10 (tối đa ~20) bước. Context nhỏ ⇒ LLM đừng lạc. Agent là building block trong hệ thống chủ yếu deterministic.

**Ví dụ (nguồn):** `dev-agent` review riêng `backend/src`, `qa-agent` review riêng `extension/`.

**Đối chiếu codebase:**
- ✅ **Role → tool group:** `extension/src/pi-agent/tool-loadout.ts:50-62` (`ROLE_TOOL_PREFIXES`: BA/SA/TA/DEV/DevOps/QA/UI/Security), `:65-73` (`PHASE_PREFERRED_PREFIXES`), `:125-165` (build + trim theo schema-token cap).
- ✅ **Role profile + affinity:** `extension/src/pi-workflow/peer/role-profiles.ts`, `role-guidance.ts`, `role-affinity.ts`, `responsibility-matcher.ts`, `extension/src/pi-agent/role-scope.ts`, `scoped-steering.ts`.
- ✅ **Scope ownership (không chồng lấn):** `extension/src/pi-workflow/peer/scope-ownership.ts`, `delegation-scopes.ts`, `spawn-guard.ts`, `extension/src/pi-workflow/session-host/worker-context-preflight.ts` (chặn đọc ngoài scope: `extension/src/pi-workflow/session-host/tool-feedback-extension.ts:50-59`).
- ✅ **Router chỉ delegate khi task lớn & scope cụ thể:** `extension/src/pi-workflow/peer/strategy-decider-prompt.ts:26-30` ("1-4 concrete directories", "1-4 agent roles").
- ✅ **Vòng đời worker có giới hạn:** `extension/src/pi-workflow/session-host/worker-watchdog.ts` + `worker-watchdog-budget.ts`, `extension/src/pi-workflow/peer/worker-work-loop-budget.ts`, `delegation-budget.ts`.
- ✅ **Small tier (<=16K) loadout tối giản:** `extension/src/pi-agent/tool-loadout.ts:31-41` (`SMALL_TIER_CODE_INTEL_TOOLS`).

**Kết luận:** ✅ Đã cover.

---

### Factor 11 — Trigger from anywhere, meet users where they are ❌

**Nguyên tắc:** Cho phép trigger agent từ Slack/email/SMS/webhook/cron; agent trả lời qua cùng kênh. Đây là nền tảng cho **outer-loop agents** (trigger bởi event không phải người) và cho phép tool rủi ro cao khi đã có nhiều human sẵn sàng duyệt.

**Ví dụ (nguồn):** cron/outage bắn event → agent chạy 5–90 phút → tới điểm quyết định thì gọi human qua Slack/email để xin approval.

**Đối chiếu codebase:**
- ✅ **Trigger nội bộ (in-app):** `extension/src/chat/slash-commands/registerCommands.ts:24-131` (7 command: `/agents /compact /diff /models /new /review /undo`), ticket key + phase intent trigger pipeline (`extension/src/pi-workflow/phase-router.ts`).
- ✅ **Agent→Agent trigger:** `extension/src/pi-workflow/peer/bus.ts:68-70` (`peer_send` với `origin:'agent'|'user'`), `extension/src/pi-workflow/peer/spawn-async.ts`, `delegation-background.ts` (worker nền).
- ✅ **Kết nối ra ngoài (client):** `extension/src/chat/ipc/IpcBridge.ts:35-80` (WebSocket JSON-RPC 2.0 tới Kiro + AntiGravity, chỉ localhost).
- ❌ **Thiếu hoàn toàn trigger bên ngoài:** grep `webhook|slack|/api/agent|triggerAgent` trong `extension/src` → **1 kết quả duy nhất** là token test fixture (`extension/src/pi-workflow/skeleton/__tests__/secret-redaction.test.ts:19`). Không có:
  - HTTP endpoint nhận lệnh start/resume run;
  - webhook/event bridge (CI failure, PR comment, Jira update, cron);
  - kênh trả lời ra ngoài (email/Slack/SMS).
- Hệ quả: Factor 6 ("external trigger resume agent") và benefit "outer-loop agent" của Factor 11 **không thực hiện được** ⇒ mọi SDLC run vẫn phải có người ngồi trước VS Code.

---

### Factor 12 — Make your agent a stateless reducer ⚠️

**Nguyên tắc:** Agent = `(state, event) → state`. Toàn bộ state nằm trong context/thread; agent không giữ mutable state riêng. Lợi ích: serialize, debug, resume từ bất kỳ điểm nào, **fork thread** (copy một phần thread sang state/context id mới).

**Ví dụ (nguồn):** hình minh hoạ "agent foldl" — mỗi event là một fold step trên state.

**Đối chiếu codebase:**
- ✅ **Có hình dạng reducer:** `extension/src/pi-workflow/pi-workflow.ts:139-152` — input event (`inputMessage`) + state hiện tại → `nextState` (chatHistory mới, toolCallCount cộng dồn, errors append, pipelineStatus), rồi serialize ra checkpoint (`checkpointer-adapter.ts:21-25`).
- ✅ **State resolution stateless:** `extension/src/chat/engine/SessionManager.ts:79-92` (resolve thread từ backend KB mỗi lần), `extension/src/pi-workflow/state-adapter.ts:11-44` (mapping thuần, không side-effect).
- ✅ **Persistence đúng chỗ:** `extension/src/pi-workflow/remote-checkpointer-store.ts:93-121` (best-effort, fail-open — không giết turn).
- ⚠️ **Vi phạm purity ở nhiều singleton in-memory:**
  | Singleton | Vị trí | Vì sao phá stateless |
  |---|---|---|
  | Session host cache | `extension/src/pi-workflow/session-host/registry.ts:10` | Turn đang chạy chỉ tồn tại trong RAM |
  | Pipeline state store | `extension/src/pi-workflow/pi-workflow-state-store.ts:8-9` | `states`/`histories` Map theo tab |
  | Peer bus queues | `extension/src/pi-workflow/peer/bus.ts:40-41` | `inboundQueues`, `busyTabs` |
  | Approval pending | `extension/src/chat/engine/ToolApprovalGate.ts:28` | Không nằm trong thread |
  | Run registry | `extension/src/pi-workflow/peer/agent-runs-registry.ts` | Trạng thái agent run |
  | Recall cache | `extension/src/pi-workflow/peer/recall-cache.ts` | Cache chọn lọc của LLM (quyết định "chọn gì" không replay được) |
- ⚠️ **Thiếu fork:** không có API copy một phần thread sang thread/context id mới. `extension/src/pi-workflow/peer/spawn-async-worker.ts` spawn worker với **brief delegation**, không phải fork prefix của thread cha.

---

### Factor 13 (Appendix) — Pre-fetch all the context you might need ✅

**Nguyên tắc:** Nếu biết chắc model sẽ gọi tool X, cứ gọi **deterministic** trước và đưa kết quả vào context — đừng tốn token vòng lặp bảo model tự fetch.

**Đối chiếu codebase:**
- ✅ `backend/src/engine/tools/module-context-tool.ts:2-14` + `:103-120`: **1 call** trả Tier 1 (locate) + Tier 2 (graph + KB cards), trim theo token budget; Tier 3 drill-down để model tự quyết (`:10` — *no prefetch*).
- ✅ `extension/src/pi-workflow/skeleton/skeleton-provider.ts:102-124`: **ONE batched corpus query** cho toàn bộ skeleton.
- ✅ `extension/src/pi-workflow/session-host/engine-context.ts:69-89`: prefetch RepoMap DSL cho pinned snapshot (budget ≤25% static).
- ✅ `extension/src/pi-agent/tool-loadout.ts:125-165`: budget-aware tool schema prefetch.

**Kết luận:** ✅ Đây chính là điểm mạnh của SA4E-445 v2.11.

---

## (c) Đề xuất implement theo ưu tiên

> Chuẩn repo áp dụng: file ≤200 dòng, hàm ≤20 dòng. Ưu tiên **tái sử dụng** cơ chế sẵn có (KB port, peer-tool pool, checkpointer) thay vì tạo wrapper mới.

### P0

#### P0-1 — Gộp execution state vào thread (F5 + F12) ⭐
*Gap:* approval pending, worker đang chờ, recall selection không nằm trong thread ⇒ resume không tái tạo được trạng thái.

| File | Thay đổi |
|---|---|
| **Mới** `extension/src/pi-workflow/session-host/thread-state.ts` (~120 dòng) | Zod schema `ThreadState`: `{ pendingApprovals: [{toolUseId, toolName, question, options, requestedAt}], waitingWorkers: [{taskId, role, scope, round}], recallSelections: {kbId→key}, lastEventSeq }` + `foldThreadState(prev, event)` thuần |
| `extension/src/pi-workflow/remote-checkpointer-store.ts:9-20` | Mở rộng `PipelineStateSchema` với các field mới (hiện `passthrough()` nên vẫn tương thích) |
| `extension/src/pi-workflow/pi-workflow.ts:139-152` | Ghi `nextState.threadState` (đã fold) vào checkpoint cùng lúc với `chatHistory` |
| `extension/src/chat/engine/ToolApprovalGate.ts:28` | Expose `pendingSnapshot()` (đã có type `PendingSnapshot` trong `ApprovalGateTypes.ts`) và `restorePending(snapshot)`; adapter persist/rehydrate theo threadId |
| `extension/src/pi-workflow/peer/recall-cache.ts` | Chuyển cache chọn lọc từ Map in-process vào `threadState.recallSelections` (giữ cache cũ làm L2) |

**Lý do P0:** là nền cho cả F12 (fork), F6 (resume đúng), và F7 (parked human question) — cả 3 đều cần state nằm trong thread.

#### P0-2 — Tool `request_human_input` do model tự gọi (F7)
*Gap:* model không chủ động hỏi người được; chỉ có approval hook của host.

| File | Thay đổi |
|---|---|
| **Mới** `extension/src/pi-workflow/peer/ask-human-tool.ts` (~120 dòng) | TypeBox schema `{ question: string, context: string, options: { urgency:'low'|'medium'|'high', format:'free_text'|'yes_no'|'multiple_choice', choices: string[] }, ticketKey?: string }`; `execute` ghi event `human_input_requested` vào thread (P0-1) rồi park turn |
| `extension/src/pi-workflow/peer/tools.ts:38-55` | Đăng ký `ask_human` vào `buildPeerTools` (dùng chung pool, không tạo pool mới) |
| `extension/src/pi-workflow/peer/bus.ts:68-70` | Cho phép reply với `origin:'human'` → sinh event `human_response` trong thread |
| `extension/src/chat/engine/ToolApprovalGate.ts` | Tái sử dụng `pending` map để webview render UI hỏi/duyệt thống nhất |
| `extension/src/pi-workflow/peer/worker-prompts.ts:21-55` | Thêm contract: *"khi cần quyết định, gọi ask_human đúng 1 lần; không đoán"* |

**Lý do P0:** mở khóa "outer-loop agent" và tool rủi ro cao (Factor 11 benefit "high-stakes tools") — cũng là tiền đề cho P0-3.

#### P0-3 — Trigger/resume từ bên ngoài (F11 ❌ → ⚠️/✅)
*Gap:* không có entry point ngoài VS Code.

| File | Thay đổi |
|---|---|
| **Mới** `backend/src/engine/api/agent-run-trigger.ts` (~150 dòng) | Route `POST /api/agent-runs` nhận `{ ticketKey, message, channel, sessionId }`; idempotent theo `(ticketKey, sessionId)`; ghi vào run registry |
| **Mới** `backend/src/engine/api/agent-run-events.ts` (~120 dòng) | Route `POST /api/agent-runs/:id/events` đẩy sự kiện ngoài (CI fail, PR comment, câu trả lời người) vào run đang pause → resume |
| `extension/src/pi-agent/engine-run-client.ts` | Thêm `startRun()` / `pushEvent()` để extension nhận trigger ngoài |
| `extension/src/pi-workflow/peer/bus.ts` | Định tuyến inbound event thành peer event cho tab tương ứng |

**Lý do P0:** là factor duy nhất ❌; mở đường cho SM autonomy L3 (unattended run). *Lưu ý role-boundary:* backend thuộc scope SA/DEV — report này chỉ đề xuất, cần TDD của `sa-agent` trước khi implement.

### P1

#### P1-1 — Khai báo & validate output schema cho tool quan trọng (F4)

| File | Thay đổi |
|---|---|
| **Mới** `backend/src/engine/tools/tool-output-schemas.ts` (~100 dòng) | Zod schema cho top-N code-intel tools + helper `validateToolOutput(name, value)` |
| `backend/src/engine/tools/module-context-tool.ts:34-47,122` | Xuất `ModuleContextResultSchema`, validate trước `JSON.stringify` |
| `backend/src/engine/tools/register-tools.ts:162` | Bọc handler bằng validation wrapper, trả `{error:{code:'SCHEMA_INVALID',...}}` thay vì JSON hỏng |
| `extension/src/pi-workflow/utils/tool-normalizer.ts` | Chuẩn hoá `{content, details, schemaVersion}` để model thấy block typed |

#### P1-2 — Error ledger: giấu error đã resolve + escalate-to-human (F9)

| File | Thay đổi |
|---|---|
| **Mới** `extension/src/pi-workflow/session-host/error-ledger.ts` (~120 dòng) | Fold mỗi tool fail thành `{tool, class, count, message, firstSeen, resolved}`; `resolve(class)` khi call sau thành công |
| `extension/src/pi-workflow/session-host/failure-class-tracker.ts:54-66` | Feed ledger song song breaker; khi `count >= 3` ⇒ **gọi `ask_human`** (P0-2) thay vì chỉ nudge |
| `extension/src/pi-workflow/transcript-compaction/turn-pruner.ts` | Drop các unit lỗi đã resolve khỏi context, giữ 1 dòng ledger |
| `extension/src/pi-workflow/peer/worker-prompts.ts` | Contract: *"sau 3 lỗi giống nhau, gọi ask_human, đừng lặp lại"* |

### P2

#### P2-1 — Fork thread (F12)

| File | Thay đổi |
|---|---|
| **Mới** `extension/src/pi-workflow/session-host/thread-fork.ts` (~100 dòng) | `forkThread(threadId, uptoSeq)` → `{ newThreadId, prefix }` (copy subset event vào state/context id mới) |
| `extension/src/pi-workflow/remote-checkpointer-store.ts:93-121` | Lưu checkpoint cho thread id mới |
| `extension/src/pi-workflow/peer/spawn-async-worker.ts` | Cho phép worker bắt đầu từ fork prefix thay vì brief thuần |

#### P2-2 — Golden test cho nội dung prompt (F2 hardening)

| File | Thay đổi |
|---|---|
| **Mới** `extension/src/pi-workflow/peer/__tests__/prompts.golden.test.ts` | Snapshot nội dung prompt worker/router/compaction; fail khi prompt đổi mà chưa cập nhật golden (bổ trợ `extension/src/pi-agent/__tests__/eval-harness.test.ts:40-114`) |
| `extension/src/pi-workflow/peer/worker-prompts.ts:21-55` | Export hằng prompt để golden test import (không đổi nội dung runtime) |

#### P2-3 — Thu hẹp trách nhiệm coordinator khi đang delegate (F10 hardening)

| File | Thay đổi |
|---|---|
| `extension/src/pi-workflow/session-host/coordinator-tool-gate.ts:86-100` | Khi đang chờ worker, đóng luôn các tool evidence-heavy (không chỉ tool bị chặn) để coordinator không tự điều tra trùng scope |
| `extension/src/pi-agent/tool-loadout.ts:50-62` | Hạ cấp `get_module_context`/`read_code_block` cho SM trong phase review (coordinator không cần drill-down khi worker đã lo) |

---

## Ghi chú & ranh giới

- **Không đề xuất** thêm framework agent mới: repo đã tự sở hữu prompt, context, control flow, tool schema — đúng tinh thần 12-factor. Các đề xuất trên đều **mở rộng cơ chế sẵn có**.
- **Không tạo KB write path mới**: mọi ingest mới phải đi qua `extension/src/pi-workflow/peer/worker-findings-kb-port.ts` (single source of truth) — đã dùng cho cả worker findings lẫn compacted history.
- **Rule-card standard** (`backend/src/modules/memory/rule-card.ts:24-42`) nên được mở rộng cho `severity:` khi sinh card tự động từ error ledger (P1-2) — nếu không, module-scoped retrieval sẽ không thấy pattern lỗi đã resolve.
- **Factor 13 (appendix)** không phải factor chính nhưng repo đã cover rất tốt — có thể dùng làm "template" khi implement P0-3 (pre-fetch run trigger thay vì chờ model hỏi).
- **Ngoài phạm vi đọc đã yêu cầu** (có ảnh hưởng nhưng không đọc): `extension/src/chat-panel/*` (nơi `resumeEngineRunForThread` và `resume` command thực sự nằm), `extension/src/knowledge-client.ts`, `backend/src/index.ts` (Hono app). Các kết luận về F6/F11 chỉ dựa trên phần trong phạm vi — cần đối chiếu thêm trước khi lập kế hoạch implement.

## Tài liệu tham khảo

- Nguồn gốc: `humanlayer/12-factor-agents` — `content/factor-01-natural-language-to-tool-calls.md` … `content/factor-12-stateless-reducer.md`, `content/appendix-13-pre-fetch.md` (đọc 2026-11-29 qua `raw.githubusercontent.com`).
- Nội bộ: `documents/SA4E-445/RULE-CARD-TEMPLATE.md`, `documents/SA4E-445/MODULE-SCOPED-KNOWLEDGE-PLAN.md`, `documents/SA4E-445/DELEGATION-ARCHITECTURE.md`.
- Quy ước repo: `AGENTS.md` (≤200 dòng/file, ≤20 dòng/hàm, KB-first, no-workaround), `.opencode/rules/sdlc/`.
