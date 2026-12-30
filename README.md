# SDLC Agents for Enterprise

Multi-agent SDLC pipeline - 9 AI agents automate your software development workflow.
BA -> SA -> DEV -> QA -> DevOps, orchestrated by Scrum Master.

## Quick Start

### 1. Start Backend
Published on npm — no source download needed:
```bash
npx sdlc-agent-4-enterprise-server
# Server at http://localhost:48721
# Custom port: npx sdlc-agent-4-enterprise-server --port 9000
```

### 2. Install Extension
```bash
cd extension
npm ci && npm run esbuild && npx vsce package --no-dependencies
kiro --install-extension sdlc-agents-4-enterprise-1.56.2.vsix
```

### 3. Use
```
@sm-agent KSA-14              -> Full SDLC pipeline
@sm-agent KSA-14 status      -> Check progress
```

## What's New in 1.56.2 (2026-12-31)

- **Admin Migrations Console guards** — `VectorDrainExecutor` (`v467-vector-drain`), `BacklogExecutor` (`b468-backlog-drain`, incl. `stateFingerprint`), and `vector-state.ts` (`v467-vector-migrate`) now probe `information_schema` before querying so bare/partial schemas report `not-applied` instead of `LEDGER_UNREADABLE`; `rollbackApply` clamps `changes` with `Math.max(0, ...)`.
- **MCP Servers Edit / Add & secret preservation** — fixed `Args` input (`argsText` in both Add & Edit forms, persisting empty `[]`/`{}`), fixed `stdio` ↔ `httpStream`/`sse` transport type switches (`command: null`/`url: null`), added `McpSecretPreserve` so `PUT` never overwrites masked `***` credentials on both `/api/admin/mcp/servers/:id` and `/api/mcp-servers/:name`, fixed `restartMcpServer` key lookup (`row.name`), and checked `full.disabled` on `reconnectAfterUpdate`.
- **NVIDIA NIM LLM provider (`nvidia`)** — added `nvidia` (`https://integrate.api.nvidia.com/v1`) across `LLMProvider`, `LLMService`, `config-llm.ts`, `enrichment.ts`, and Admin Portal UI (`Configuration → LLM`), with static NIM model presets and live `/models` refresh.
- **LLM Configuration & Admin security hardening** — `config-llm.ts` now resolves the real saved API key via `resolveLlmApiKey()` for `/llm/models` and `/llm/test` (never returning it to the client), guards `JSON.parse` on upstream errors, and strips trailing `/` (also in `OpenAIAdapter`/`OllamaAdapter`); masked secrets on `/api/admin/config/*/reset` responses; clamped `/api/admin/audit` pagination; validated merged DB `baseUrl` in `llm-config.ts`; eliminated provider-switch `PATCH` race and `NaN` blur errors in Admin UI.
- **Harness fixes (`SA4E-489`)** — improved `sm-agent` delegation & `ba`/`ta` specs, fixed peer reuse deadlock, refined `find_tools` discovery ranking (synonyms + read-intent boost), clearer RBAC denial errors, episodic fallback & doc evidence filtering (`f855ab63`).
- **CI & Supply-Chain green (7/7 + Docker)** — aligned backend/extension/integration/E2E test fixtures with `SA4E-487/488/489`, dropped synonym token `'ticket'` from stopword test, and allowlisted 11 new upstream `tar` `7.5.x` GHSAs in `scripts/audit-gate.mjs` (`CI — Build & Test` `52833481397` 7/7 PASS, multi-arch backend Docker `52796168277` PASS).

## What's New in 1.56.1 (SA4E-488, SA4E-489)

- **Declarative Agent Spec & Agentic Loop (`Goal -> Act -> Check -> Adjust -> Stop`)** — frontmatter fields (`tools`, `delegation`, `accessMode`, `doneCriteria`, `checks`, `stopRules`, `maxLoopAdjustRetries`) are enforced end-to-end across all 9 default agents with zero hardcoded role logic.
- **Agentic RAG defaults ON (hot-reloadable)** — `KB_CRAG_ENABLED`, `KB_SELF_RAG_ENABLED`, and `KB_SELF_LEARNING_ENABLED` default to `true` in `kbRag` and remain editable on the Backend Configuration page (`env > admin DB > default`).
- **CRAG / evidence verification fixes** — eliminated Adjust amplification loops on zero-hit/out-of-scope retrieval, tracked `+TIME` from turn start (`before_agent_start`/`agent_start`), and narrowed source counting to real non-empty evidence (`file:`, `id:entry_id`, `cmd:`).
- **Three-tier Agent Memory (`short · long · episodic`)** — added local append-only episodic event store (`.code-intel/sessions/<tabId>/episodic-events.jsonl`) and recall formatting alongside Short-Term Context Window and Long-Term Vector DB.
- **Sidebar Chat `Loop / Plan` UI** — streams live `chat:loopState` telemetry (`PLAN` checklist, `ENOUGH?` meter, `+TIME`, source/event counts) synced per tab across tab switches.
- **`.code-intel/` runtime migration & Vietnamese router fix** — moved runtime state (`sessions`, `cache`, `jobs`, `economizer`) from `.pi/` to `.code-intel/`, kept steering docs tool-agnostic, and fixed Vietnamese coordination domain routing.

## Agent Pipeline

| Phase | Agent | Output |
|-------|-------|--------|
| 1. Requirements | BA | BRD.md |
| 2. Specification | BA + TA | FSD.md |
| 3. Design | SA | TDD.md |
| 4. Test Planning | QA | STP.md, STC.md |
| 5. Implementation | DEV | Source code |
| 5.5. User Guide | DEV + BA + QA | UG.md |
| 6. Testing | QA | Test results |
| 7. Deployment | DevOps | DPG.md, RLN.md |

## Key Features

- 9 SDLC Agents - Full pipeline from requirements to deployment
- Multi-IDE Support - Inject agents into Kiro, VSCode/Copilot, Claude Code, or Codex/OpenAI
- Knowledge Base - SQLite + ONNX embeddings, 30+ memory tools
- Multi-database Support - SQLite (default), PostgreSQL, MySQL with admin migration tool
- Sensitive Data Masking - Read-time PII/credential/business logic redaction
- Internet Tools - fetch_url, web_search, git_browse, download_file, api_call, read_webpage
- Code Intelligence - AST parsing, call graph, impact analysis
- Admin Portal - Web UI for KB management
- LangGraph Chat - Built-in chat with hooks, steering rules, agent workflows

## Structure

```
backend/    <- Backend server (start first)
extension/  <- Kiro/VS Code extension
```

## License

MIT

---

## Changelog

### v1.56.2 (2026-12-31)
- **Admin Migrations Console (`0e348327`)** — guarded `VectorDrainExecutor`, `BacklogExecutor` (`verify` + `stateFingerprint`), and `vector-state.ts` against missing prerequisite columns/tables (`not-applied` instead of `LEDGER_UNREADABLE`); clamped `VectorExecutor.rollbackApply` `changes` to `>= 0`.
- **MCP Servers CRUD & Secret Preservation (`0e348327`)** — added `McpSecretPreserve.ts` (+4 regression tests) to restore masked `***` values on `PUT` for `env`, `headers`, `args`, and `url` (only when URL target matches); fixed `Args` editing (`argsText` in Add & Edit forms), explicit `null` clearing on `stdio` ↔ `httpStream`/`sse` switch, `restartMcpServer` using `row.name`, and `reconnectAfterUpdate` checking `full.disabled`.
- **NVIDIA NIM Provider & LLM Config (`0e348327`)** — added `nvidia` OpenAI-compatible provider (`https://integrate.api.nvidia.com/v1`), fixed `resolveLlmApiKey()` for `/llm/models` and `/llm/test`, guarded `JSON.parse` on upstream errors, stripped trailing `/` in `config-llm.ts`/`OpenAIAdapter`/`OllamaAdapter`, masked secrets on config reset routes, clamped `/api/admin/audit` pagination, validated merged DB `baseUrl` in `llm-config.ts`, unified `PROVIDER_DEFAULTS`, sequential `switchLlmProvider()`, and guarded `NaN` on numeric blur.
- **Harness Fixes — `SA4E-489` (`f855ab63`)** — updated `sm-agent`/`ba-agent`/`ta-agent` delegation instructions, fixed peer reuse deadlock (`peer-tools-wait.ts`, `spawn-single-setup.ts`, `dispatch-failure.ts`), added discovery synonyms & read-intent ranking boost, improved RBAC denial errors, episodic fallback, and doc evidence filtering.
- **CI & Supply-Chain (`356e7bbe`, `70813d75`, `aa91c8c5`)** — aligned backend, extension, integration, and E2E API test suites with `SA4E-487/488/489`, updated stopword test query (`ticket` → `document`), and allowlisted 11 newly published `tar` `7.5.x` advisories in `scripts/audit-gate.mjs`. Verified: `CI — Build & Test` (`52833481397`) **7/7 PASS**, Docker image (`52796168277`) **PASS**.

### v1.56.0 (2026-12-12)
**SA4E-445 — Real-LLM E2E Pre-UAT Gate: vòng 6 (5 trụ cột 16K) + vòng 6.1 (2 nhóm defect code thật)**
- 🧠 **Pillar 1 — Worker CHAT eviction budget tách khỏi mem_search threshold** — `chatEvictionBudgetTokens` tier-aware (`max(MIN_CHAT_BUDGET_TOKENS, min(opts.historyBudgetTokens, 8500))` tại tier 16K), không còn dùng chung ngưỡng 5.500 token với `mem_search`.
- 🛡️ **Pillar 2 — Không hard-abort ở lần đọc covered/subset đầu tiên** — bộ đếm per-session `MAX_COVERED_READS=3` + hook `clearCoveredReads` khi purge; read trùng không còn kết thúc phiên sớm.
- ✂️ **Pillar 3 — Coordinator static prompt ≤ 3.000 ký tự ở tier 16K** — prompt mới `peer/small-tier-coordinator-prompt.ts` (preamble 318 ký tự, prompt 1.251 ký tự) + cap `project_context` (`session-host/small-tier-coordinator-context.ts`); cờ `phaseScoped` để ticket path giữ FULL prompt, chat path 16K dùng slim prompt. Đo thật trên repo thật: **2.791 ký tự** (baseline 26.778 → −89,6%).
- 🧩 **Pillar 4 — Worker prompt + 1-shot Format Repair** — worker bắt buộc nêu "accepted finding IDs", cấm phát ra `<tool_call>`/XML; sau forced turn chạy ≤1 lần repair với `lockAllTools:true`, `disableThinking:true`.
- 🚑 **Pillar 5 — 3 lỗi P0** — `reportChannelText` lấy `finalStepText` khi `toolCalls.length>0` (không fallback về text trước tool), coordinator `disableThinking:true` ngay từ thinking-cap #1 trong `loopContinuationOpts`, `saveLedger` dùng tên tmp unique + ≤5 sync retry EPERM/EBUSY/EACCES + fallback `writeFileSync` + cleanup trong `finally`.
- 🧪 **Mutation proof 15/15 PROVEN** (residue CLEAN) — `documents/SA4E-445/evidence/tier1/mutation-proof-preuat-vong6-pillars.log`.
- 🚦 **Canonical gate #25 PASS** (`GATE_FAIL=0`) — targeted 107 file / 706 test, full vitest 768 file / 5.909 pass + 2 skip / 0 fail, size gate 244 file / 0 vi phạm, VSIX đóng gói + cài đặt OK, bundle SHA-256 `C7576E349B13318A4E1D52623D3AAE96E470C71F34A67B31AA3CC26E1441F225` (22.122.077 bytes) — repo == installed byte-exact. Log: `documents/SA4E-445/evidence/tier1/canonical-gate-run25.log`.
- 🧬 **Live E2E `--mode full` PASS (tag `preuat-qwen16k-r4`)** — `E2E_EXIT=0`, 19/19 tiêu chí gate PASS, H=38,51 (ΔH=+0,17), G1=100, G1B=PASS, G4=89, I1/I2/I3=OK, 988 s / 423.736 token. Log: `documents/SA4E-445/evidence/tier1/live-e2e-full-preuat-qwen16k-r4.log`.
- ⚠️ **Còn tồn đọng ở vòng 6 (model 9.2B, không nới tiêu chí)** — G2=0, G3=25, G5=22,5, G4=89% (<90%), 1× `[INCOMPLETE SYNTHESIS]`, `workingNaturalFinish` 0/9, `shipReady=false`. Cần model mạnh hơn `qwen-text` 9.2B mới đạt được thanh đích.
- 🛠️ **Vòng 6.1 — Nhóm A [P0]: worker `aborted` không còn bỏ qua `forcedTurn`** — `session-host/turn-visible-prompt.ts` dùng `collector.finalStepText` (text **sau** tool-call cuối) thay cho `collector.text` (lời dẫn trước tool-call) trong nhánh `turnOrigin==='peer'` (mocks không có `finalStepText` ⇒ giữ hành vi cũ); `peer/worker-work-loop-run.ts` coi `stopReason==='aborted'` là **cần synthesis**; `peer/worker-work-loop-policy.ts` **không sửa** (verify-only) ⇒ worker bị cắt đi thẳng `runForcedTurn` (`lockAllTools` + reasoning OFF).
- 💡 **Vòng 6.1 — Nhóm B [P1]: seam `disableThinking`** — `pi-workflow-adapter/interrupted-turn-summary.ts` truyền `{ disableThinking: true }` làm **đối số thứ 5** của `promptTurn` ở lượt recovery/report (không khoá tool); `pi-workflow-adapter/stream-loop-continuation.ts` giữ cờ khi `applyBatch` nối tiếp batch. Turn 1 (chưa cap trip) **không** tắt thinking.
- 🧪 **Mutation proof 4/4 PROVEN + test mới 18/18 PASS** — revert từng fix ⇒ test tương ứng đỏ (A1⇒3, A2⇒3, B1⇒2, B2⇒1), restore **byte-exact**, residue **0**; round6 + round61 = 14 file / 95 test PASS; full extension 770 file / 5.927 pass + 2 skip / 0 fail; tsc ext/back 0/0. Log: `documents/SA4E-445/evidence/tier1/mutation-proof-preuat-vong61.log`.
- 🚦 **Canonical gate #27 PASS** (`GATE_FAIL=0`, full — không `-SkipBuild`/`-SkipFullVitest`) — targeted 109 file / 724 test, full vitest 770 file / 5.927 pass + 2 skip / 0 fail, size gate 247 file / 0 vi phạm, VSIX đóng gói + cài đặt OK, markers 17/17 + 12/12, residue 0, dead export 0 + fix-real 53/53; bundle SHA-256 `E1C05D3A02F5549E6702F27D6F21DF7EC8C26AFB6422CBBB5799E10D479D0999` (21.979.817 bytes) — repo == installed byte-exact. Log: `documents/SA4E-445/evidence/tier1/canonical-gate-run27.log`.
- 🧬 **Live E2E `--mode full`** — r7 (`preuat-qwen16k-r7`) CODE FAIL 16/19: **chỉ** do I2 (citation nằm ngoài cửa sổ 3 dòng của bộ đo; **KB-ID không bị đảo**) — r8 (`preuat-qwen16k-r8`) **PASS 19/19**, `E2E_EXIT=0`, verdict READY FOR USER UAT (H=38,34 ΔH=0, G1=100, G1B=PASS, G4=100, I1/I2/I3=OK, HV=0).
- 📈 **Hiệu quả vòng 6.1 đo trên live** — coverage `forcedTurn` của worker `aborted` = **100%** (r6 = 67%), `[INCOMPLETE SYNTHESIS]` = **0** (r6 = 3), XML repair 1/1 rescued (r6 = 1/0), G4 **73% → 100%**, reasoning ở lượt viết báo cáo cuối = **0 ký tự** (`thinkingLevel=off`; r4 = 2.516), coordinator static prompt **2.785** (không siết).
- ⚠️ **Còn tồn đọng sau vòng 6.1 (model 9.2B, không nới tiêu chí)** — G2=0 (target 85), G3=25 (target 75), G5=26,6 (target 30), `shipReady=false` vì H=38,34 (H **không** phải tiêu chí hard-gate). Cần model mạnh hơn `qwen-text` 9.2B mới đạt được thanh đích.
- 🔖 **Version Sync** — root / `backend` / `extension` → `1.56.0` (3 manifest + 3 lockfile + README). **Release 1.56.0 (2026-12-12)** — merge `SA4E-445` → `main`, tag `v1.56.0`, push `main` + tag. ⚠️ `shipReady=false` vẫn giữ nguyên (giới hạn model `qwen-text` 9.2B — không nới tiêu chí nào).
- 🔀 **Merge `origin/main` (SA4E-446 security pins)** — `minimatch` → `11.0.9` (root + backend overrides), `glob` → `^14.0.7`, `tar` allowlist (`.trivyignore` + `scripts/audit-gate.mjs`), `allowScripts` block, CI workflow (`npm install` thay `npm ci`, bỏ `npm upgrade`/`allow-git`); extension giữ `pi-coding-agent` 1.5.0 + `pi-mcp` 0.99.1 (đồng bộ family 0.99.1, khớp build đã verify của SA4E-445) và giữ `@huggingface/tokenizers` (cần cho `tiktoken-counter.ts`).
- 🧹 **Vệ sinh artifact release (đóng finding SA4E-356 SD-01 — info-disclosure)** — VSIX `1.55.25` **ship 23 file `.txt` scratch** (kể cả `pega-network-dump.txt` chứa internal Pega URL). Root cause: `.gitignore` không áp dụng cho file **đã track** và vsce đóng gói theo **filesystem** (không theo git index). Fix 3 tầng: `git rm --cached` 22 file scratch (18 ở `extension/` + 4 ở `backend/`, file **vẫn còn trên đĩa**) · rule `.gitignore` hẹp `extension/*.txt` + `backend/*.txt` + `scripts/diag-*.js` (neo gốc repo ⇒ **fixture hợp lệ** `backend/src/**` và `backend/tests/testdata/**` không bị đụng) · `extension/.vscodeignore` liệt kê pattern **tường minh** (KHÔNG blanket `*.txt` vì vsce tự sinh `LICENSE.txt`) + `backend/.dockerignore` `vitest-*.txt`. Verify `vsce ls`: **677 file, 0 scratch `.txt`**.
- 📦 **Artifacts (release `1.56.0`)** — VSIX `extension/sdlc-agents-4-enterprise-1.56.0.vsix` (**9,801,203** bytes, SHA256 `0ccf8ab876477162aa5d66b39dc1cbd8adacbe9e379c0f736e2159eaf48adb84`, 677 file) + bundle `out/extension.js` SHA-256 `E1C05D3A02F5549E6702F27D6F21DF7EC8C26AFB6422CBBB5799E10D479D0999` (21.979.817 bytes) — repo == installed **byte-exact**.
- 🚦 **Canonical gate #28 PASS** (`GATE_FAIL=0`, full — không `-SkipBuild`/`-SkipFullVitest`) — targeted 109 file / 724 test, full vitest 770 file / 5.927 pass + 2 skip / 0 fail, size gate 247 file / 0 vi phạm, VSIX `1.56.0` đóng gói + `kiro --install-extension --force` OK, markers 17/17 + 12/12, residue 0, dead export 0 + fix-real 53/53. Log: `documents/SA4E-445/evidence/tier1/canonical-gate-run28.log`.
- 🧬 **Live E2E `--mode full` PASS trên CHÍNH bundle `1.56.0`** (tag `preuat-qwen16k-r9`) — `E2E_EXIT=0`, **19/19** tiêu chí gate PASS, verdict READY FOR USER UAT (H=38,63 ΔH=+0,29, G1=100, G1B=PASS chars=2846, G4=89, G5=31,1, I1/I2/I3=OK, HV=0, CS/KB/RC/ENV=0), 201 s / 316.115 token. Log: `documents/SA4E-445/evidence/tier1/live-e2e-full-preuat-qwen16k-r9.log`.
- 📈 **Hiệu quả vòng 6.1 đo trên bundle release (r9)** — coverage `forcedTurn` của worker `aborted` = **100%** (6/6, **0** vi phạm), `[INCOMPLETE SYNTHESIS]` = **0**, guardAbort = 0, EPERM = 0, coordinator static **2.785** (không siết), reasoning **4.002** ký tự (toàn bộ ở lượt turn 0 `aborted`/`medium`), lượt viết báo cáo cuối = **0 ký tự** (`thinkingLevel=off`).
- ⚠️ **Còn tồn đọng (model `qwen-text` 9.2B — KHÔNG nới tiêu chí nào)** — G2=**0** (target 85), G3=**25** (target 75), G5=31,1 (target 30), G4=**89%** (target 90 — 1/9 worker dính nhãn ngược "FINDINGS: 0 bị gắn UNVERIFIED"), `shipReady=false` vì H=38,63 (H **không** phải tiêu chí hard-gate). Cần model mạnh hơn 9.2B mới đạt được thanh đích.
- 🧠 **Vòng 6.2 — HM0 [P0]: tắt reasoning cho call compaction** — `LlmOptions.disableThinking` → `applyDisableThinking` chỉ gắng `chat_template_kwargs.enable_thinking=false` cho host **LOCAL** (`isLocalLlmBase`: loopback + RFC1918 IPv4 + `*.local` + host không dấu `.`) ⇒ cloud có baseUrl riêng (Groq/DeepSeek/OpenRouter) **không** nhận field lạ; `postChatCompletion` retry **1 lần** bỏ field khi 4xx **{400,404,422}** (401/429 **không** retry). Đo live trên `qwen-text` (prompt digest thật): thinking ON **29.936 ms** (reasoningLen=3.846) vs OFF **6.386 ms** (reasoningLen=0, finish=stop) vs đường production **3.015 ms**; **không** cờ + `max_tokens=600` ⇒ **content rỗng** (`finish=length`) ⇒ bắt buộc plumb, nếu không fold/digest sẽ rơi về heuristic ⇒ mất đúng thứ cần giữ.
- 🚑 **Vòng 6.2 — HM1 [P0]: compaction + digest luôn tới lượt forced** — predicate trip **một** (`isCompactionTripFor`): headroom **hoặc** lượt bị cắt (`aborted`/`length`) **có** thinking ⇒ reason `TOKEN_HEADROOM_REACHED` / `THINKING_BUDGET_COMPACT`; `publishTripCompaction` chặn trùng (`compactedTrip >= trips`) ⇒ **1 cặp start/end mỗi trip**; `worker-forced-turn.ts` gọi `maybeCompactForHeadroom` **trước** `host.promptTurn`. Đo live: **digest inject 0/9 worker (r9) → 10/12 worker (r11)** ⇒ trước đây **không worker nào** nhận digest (đây chính là P0 của vòng 6.2).
- ♻️ **Vòng 6.2 — HM2: Rolling Fold Thinking Compaction** — budget theo context window thật (`safeInputTokens = floor(nCtx×0,92) − 500 − 2400`, `chunkTokenLimit = max(1024, floor(min(nCtx×0,60, safe×0,80)))`, 3,5 char/token ⇒ 16.384 token ⇒ 12.173 / 9.738 / 34.083 char) + `splitAtLastCompleteSentence` (head không rỗng) + **4 rào chắn**: overflow-safe budget · `maxPasses = max(4, ceil(total/chunk)+2)` + deadline 10 s + timeout 5 s/call ⇒ **không lặp vô hạn** · ratio guard `estimateTokens(compacted) >= estimateTokens(head)×0,75` ⇒ reject ⇒ heuristic ⇒ **luôn ngắn lại** · anti-duplication giữ nguyên văn `file:line`/symbol/`DECISION:` của FILES READ, cái khác ⇒ `Open questions — NOT verified`; fast path theo **token** ⇒ 0 fold + 1 LLM call.
- 🧼 **Vòng 6.2 — HM3 [P0]: sanitizer chặn citation basename trần + KB `#id` bịa** — `report-missing-bare-files.ts` + `report-unknown-kb-ids.ts` (đối chiếu `readWorkerFindingsIndex`) + `sanitizeVisibleReport(text, root?, sessionId?)` truyền `sessionId` ⇒ `addSystemChecks()` hết dead-code; basename trần chỉ **gắn nhãn + downgrade** (SOFT) ⇒ **không** xoá dòng `SCOPE CLEAN` hữu ích; path đầy đủ thiếu giữ hành vi cũ `[SYSTEM-CHECK REMOVED]`. Đo live: nền UAT `2a47cfaf` **3 LEAK** ⇒ sau fix **3/3 được gắn `[SYSTEM-CHECK UNVERIFIED]`** (`[CONFIRMED]` giữ nguyên); r11 **0 LEAK** (11 KB-id thật, 0 false positive).
- 🧪 **Mutation proof 58/58 PROVEN** (residue CLEAN, restore byte-exact) — 4 bộ: HM1+HM2 15/15 · HM3 3/3 · bộ đo 17/17 · TA fix F1–F10 23/23; targeted 29 file / 198 test PASS; size-scan 283 file (đúng danh sách touched của gate) + 13 file `.mjs` vòng 6.2 ⇒ **0 vi phạm**; scorecard r0/r1/r2 **byte-exact**.
- 🚦 **Canonical gate #29 PASS** (`GATE_FAIL=0`, full — không `-SkipBuild`/`-SkipFullVitest`) — targeted **117 file / 781 test PASS**, full vitest **780 file / 6.001 pass + 2 skip / 0 fail**, size gate **283 file / 0**, VSIX `1.56.0` (677 file) đóng gói + `kiro --install-extension --force` OK, markers 17/17 + 12/12, residue 0, dead export 0 + fix-real 53/53; bundle SHA-256 `19F393E50B4FCC205AB8F6BBEB653399EBEEE4FEC62B073DE830FD91B54148B2` (21.989.670 bytes) — repo == installed byte-exact. Log: `documents/SA4E-445/evidence/tier1/canonical-gate-run29.log`. *Attempt 1 FAIL ở bước 3 do **harness** (`npx` qua `cmd.exe` giới hạn 8.191 ký tự vs lệnh targeted 8.323) ⇒ fix đúng gốc `node <vitest.mjs>`; log attempt 1 giữ nguyên làm bằng chứng.*
- 🧬 **Live E2E `--mode full` PASS** (tag `preuat-qwen16k-r11`, `--timeout-min 50` — tham số CLI có sẵn của runner) — `E2E_EXIT=0`, **19/19** tiêu chí gate PASS, verdict READY FOR USER UAT; **H=6,66** (ΔH=**−31,68**; r9 = 38,63), **G2=100** (r9: 0), **G3=50** (r9: 25), **G4=100%** (r9: 89%), **G5=28,6** (r9: 31,1), G1=100, G1B=PASS, I1/I2/I3=OK, HV=0, CS/KB/RC/ENV=0, penalty=0, recommendation **CONVERGED** (r9: PROGRESS), 1.398 s / 369.975 token / 12 worker.
- ⚠️ **Còn tồn đọng vòng 6.2 (KHÔNG nới tiêu chí, KHÔNG sửa benchmark)** — `shipReady=false` vì luật benchmark yêu cầu **cả** run hiện tại **và** baseline `--prev` (`scorecard-r2.json`) đều `CONVERGED` (baseline = PROGRESS) ⇒ **giữ nguyên benchmark** · G3=**50** (2/4 golden scope; `expression` + `semantic` mất ở host check — giới hạn model 9.2B) · digest LLM call timeout 20 s ở **7/10 worker** (server local `--parallel 4` bão hòa ⇒ fail-open heuristic; **BLOCK compaction vẫn tới model** 10/12) · runtime **không** ghi event `context-compaction` vào transcript ⇒ tỷ lệ 1:1 đo theo **BLOCK proxy** (10/10 OK), theo event = 0% (r9/r10/r11 đều vậy) · run r10 (timeout 1.800 s) giữ nguyên làm bằng chứng root cause (không phải hồi quy logic).
- 🐛 **Round633 — vá 2 lỗi thật ở Phần 1 (`UNSCANNED DIRS (real)`) do user review độc lập bắt** —
  - `peer/delegation-unscanned-dirs.ts`: `isCovered` hiểu scope **batch** (`<dir>#files=a.ts,b.ts`) — batch chỉ quét vài *file* trong base dir nên base dir **KHÔNG** được coi là đã quét hết (`coversCandidate` dùng `parseBatchScope`; batch chỉ khớp `rel === dir || isInside(dir, rel)` ⇒ thư mục con chưa quét vẫn là gap thật);
  - `peer/auto-delegate.ts` (`resolveScopes`): `gapRoots = scopes?.length ? [...scopes] : findCodeRoots(workspaceRoot)` — trước đó `scopes` rỗng/undefined ⇒ `unscannedDirs` **luôn `[]`** (gap giả rỗng ⇒ coordinator không biết phần CHƯA quét);
  - Test mới **4 case** (assert trên output quan sát được, không assert source string) + mutation proof **3/3 KILLED** (restore byte-exact SHA-256, 0 residue).
  - Canonical gate **#48 FAIL** `GATE_FAIL=1` (CHỈ `SIZE=1`: `resolveScopes` thân 25 dòng > 20 logical SLOC) → tách helper đúng gốc `gapRootsOf` + `planScopes` (thân 17 dòng, hành vi giống hệt) → **gate #49 PASS** `GATE_FAIL=0`.

#### Post-1.56.0 Release Readiness Updates (2026-12-27 — 2 Major Epics + Docker Release)

> **v1.56.0 consolidates 2 major epics on branch `SA4E-445` (726+ commits):**
> 1. **Epic `SA4E-459` — KB RAG Pipeline (Backend + Admin Migrations Console)**
> 2. **Epic `SA4E-411` / `SA4E-445` — ChatBox Supporting Small LLMs from 16K+ (`16K / 32K` Tiers)**

##### Epic 1 — KB RAG Pipeline (`SA4E-459` family: `460–481`)
- 🧩 **Chunk Store & Hybrid Search (`SA4E-460`, `SA4E-461`)** — `knowledge_chunk` with page metadata from converter markers, PG/SQLite isolation, **Hybrid Search default ON** (lexical + vector) with legacy-DB lexical degrade and `HYBRID_CHUNK_SCHEMA_MISSING` guard.
- 🧠 **Grounded Generation, CRAG & Cross-Language Citations (`SA4E-462`, `SA4E-463`, `SA4E-467`, `SA4E-468`, `SA4E-470`, `SA4E-474`)** — `mem_generate` read-only bridge with strict citation contract & output guard against translated leaks; overlapping masking leak fix (`SA4E-463`); vector store migration/drain/rollback; **Vietnamese/cross-language citation rate `0/6 → 6/6`** (real LM Studio evidence); CRAG query rewrite & self-learning evidence.
- 🌿 **Branch/Worktree RAG Isolation (`SA4E-481`)** — isolates code & doc indexing by `ref_name`, supports `WORKSPACE` scope promote/demote, preserves canonical `m010` checksum via `ensureRefIsolationSchema`.
- 🛠️ **Admin Migrations Console (`SA4E-479`)** — 12 RBAC-protected `/api/admin/migrations` endpoints (JWT, origin, rate-limit, audit-chain verify), live `pg_dump -Fc` progress/bytes/elapsed streaming, SHA-256 backup hash & retention policy, opt-in `AUTO_MIGRATE_DDL`, PG parity (`SA4E-473`/`478`), and CLI script deduplication (`backend/scripts/*`: `+387 / -2,729` lines sharing console helpers).
- 🖼️ **Safe Large-Doc Ingestion** — `inline-image-extract.ts` (strips inline base64 images → VLM/OCR), PostgreSQL `ke_tsvector_update()` cap protecting `tsvector` while keeping full content & split chunks intact, `POST /api/embeddings/embed` reusing `EmbeddingService`, and idempotent `ensureActionPatternSeeds()` boot migration (6 bilingual EN/VI patterns).

##### Epic 2 — ChatBox Support for LLMs from 16K+ (`SA4E-411`, `SA4E-445`, `SA4E-482`, `SA4E-483`)
- ⚙️ **16K–32K Deterministic Harness (Rounds 6 / 6.1 / 6.2 / 633)** — tier-aware `chatEvictionBudgetTokens`, slim small-tier coordinator prompt (`2,785` chars, `−89.6%`), `aborted → forcedTurn` synthesis (`100%` coverage), `disableThinking` seam for recovery/report & compaction calls, Rolling Fold Thinking Compaction, bare-file/KB-ID citation sanitizer, and `UNSCANNED DIRS (real)` batch-scope handling.
- 🧭 **32K Parametric Budget & Semantic Domain Routing** — 100% parametric budget/guards (`parametric-budget.ts`, `parametric-guards.ts`), async `LESSON_LEARNED` pre-warm (`kb-lesson-prewarm.ts`), semantic domain routing (`tool-domain-registry.ts`, `semantic-domain-scorer.ts` — zero brittle sentence regexes), and KB-first rules synced across all agent/steering/plugin locations. Live `qwen-text` 32K compactions dropped **`7 (756s) → 0 (0s)`**.
- 🚦 **Chat Steer & Queue (`SA4E-482`)** — live turn steering (`turn-steer-buffer.ts`) and queued follow-up turns (`turn-queue-manager.ts`, `chat-queue.js`, `chat-turn-steer.js`) with UI/integration tests.
- 🔐 **SA4E-483 — Centralized Backend Tool Policy & 12/12 Security Fixes (`PASS`)** — persistent `mcp_tool_policies` (`visibility`, `outputMasking`, `requireApproval`), Admin Portal inline policy table, full **Tools & Approvals** catalog (**101+ tools** with Bearer auth, `Dispatcher` badge, `params:` line, inline `Ask/Allow/Deny` scope selector, fail-closed `sdlcAgents.sandbox.deniedKeys`), `SEC-483-03` runtime override wired in `sandbox-approval-broker.ts`, `NEW-483-01`/`NEW-483-02`/`SEC-483-10` closed, distinct reason codes + structured `logger.warn` in `ToolPolicyEnforcer.ts`, **11/11** `.drawio` diagrams exported to `.png`, and local sensitive-data & PII guardrail (`local-tool-guardrail.ts`).
- 📚 **Shared Index Command & Self-Learning Repo Boundary** — `kb_batch_index` SHA-256 `jobKey` dedupe + `ALREADY_RUNNING`/`PAUSED_EXISTING` directives + friendly grouped error UI & `Cancel` on paused jobs; `sdlcAgents.indexWorkspace` reuses `kb_batch_index` (`ownerTabId: 'command:indexWorkspace'`) streaming live progress to OutputChannel (`15/15` Vitest PASS); `audit_loc` (`187` lines, `11/11` Vitest PASS) classifies `[active]` / `[vendored]` / `[test]` via `.gitattributes`, universal test conventions, and relative git churn ratio, persisted to KB (`repo-boundary`).

##### Production Docker Image & CI Hardening (`SA4E-335` — CI `52153805166` GREEN, 0 CRITICAL/HIGH)
- 🐳 **Bundled Tools & Auto-Seed** — `backend/Dockerfile` ships **`drawio` Desktop CLI `24.7.8` + `xvfb-run`** (`ENABLE_DRAWIO=true` by default), **`markitdown-mcp`**, and **`markdown-exporter-mcp-local`** (pinned to `python:3.12-slim-bookworm` matching Debian Bookworm `glibc 2.36` ABI + import smoke checks), `ENV SDLC_MCP_ALLOWED_COMMANDS`, and idempotent `seedBundledMcpServers()` (`ensureSa4e215Tables()`) so fresh containers auto-start both MCP servers (`markitdown`: 1 tool, `markdown-exporter-local`: 6 tools).
- 🔒 **Security & Repo Hygiene** — fixed 6 Trivy CVEs (`cross-spawn@7.1.1` in global npm CLI & app `deps`, `http-cache-semantics@4.3.0`, Debian `login`/`passwd`), locked Docker Hub login/push in `.github/workflows/build-push-backend.yml` strictly to `main`/`master` & `v*.*.*` tags, removed accidentally committed `SA4E-406/.code-intel/models-cache/` from history, and ignored `**/.code-intel/models-cache/`, `.code-intel/peer-worker-debug.log`, `.pi/economizer/`.
- 📦 **Synced Bundle (`1.56.0`, no bump/tag yet)** — `extension/out/extension.js` SHA-256 `4FC8713DF00D9A39DEFC8DB7FAC199B622852866080BE564BA0F321879645339` (synced identically to `.antigravity-ide`, `.kiro`, and `.antigravity`). See [RELEASE_NOTE.md](RELEASE_NOTE.md).
### v1.55.22 (2026-12-10)
**SA4E-449 — Workspace Indexing: sync race fix + per-file status + 36 file failure diagnosis**
- 🐛 **Fix sync race condition** — Extension now polls `/api/index/progress` until `status: "idle"` before calling `mem_sync_code`, eliminating "No code symbols found" false success
- 🗃️ **Per-file persistent status** — New `index_file_status` table tracks PENDING → INDEXING → INDEXED/FAILED → SYNCED with UUID PK, unique constraint, and 4 indexes; survives extension reload
- 🧹 **Temp file cleanup** — Transactional deletion when file reaches INDEXED status; temp directory no longer grows unbounded
- 🔄 **Structured sync-code response** — Returns `{status: 'indexing'|'completed'|'error', symbolCount, reason?}` instead of misleading string
- 🔁 **Retry API** — `POST /api/index/retry-failed` resets FAILED files (attempts < 5) to PENDING
- 🔧 **New API endpoints** — `GET /api/index/file-status` (query per-file status), `POST /api/index/retry-failed`
- 🔒 **Security hardening** — Canonical `IndexPollTimeoutError` in shared module, snake_case DTO alignment, 17 security findings reviewed (5 P1 addressed)
- ✅ **Full test suite** — 7,172/7,183 PASS (99.85%); 8 pre-existing failures unrelated to this change
- 🔖 **Version sync** — root/`backend`/`extension` → `1.55.22`

### v1.55.21 (2026-11-19)
**SA4E-411 — Code Agent 16K Deterministic Code Intelligence + SDLC CHAT OpenCode TUI Dialog & Context Popover**
- 🧹 **Artifact Cleanup & Single VSIX Retention** — Dọn dẹp dứt điểm 43+ file VSIX cũ trong `extension/`, duy trì phiên bản `1.55.21` đồng bộ cho toàn bộ hệ thống monorepo và gói cài đặt VSIX.
- 🧠 **Code Agent 16K Architecture (SA4E-412..429)** — Trọn bộ 18 child stories: SQLite per-workspace embedded index.db (WAL mode), V6 dual-dialect additive migration (29 tables), 10-stage dependency-before-semantic indexing pipeline, snapshot-scoped retrieval, PageRank repo map (~1,500 tokens), 4 Core Tools (`search_symbols`, `get_file_skeleton`, `read_code_block`, `query_call_graph`) với session pinning, structured scratchpad + S_evict eviction, runtime token budget với real tokenizer, staged patch protocol (Stage → Approve → Apply), SSE durable event log (Last-Event-ID replay), API pin guard, state recovery (`summarizeForResume`).
- 💬 **SDLC CHAT OpenCode TUI Interface** — Cải tiến toàn diện UX trên Kiro:
  - Sidebar cố định bên phải (`#oc-sidebar`, width 200px) chứa token metrics và danh sách MCP Server trong layout flex-row.
  - OpenCode TUI MCP Server modal dialog chuẩn terminal: nền tối, monospace, search filter realtime, active row màu cam hổ phách (`#f59e0b`) với chữ đen đậm cho server đã kết nối (`code-intel` & `Connected ✓`), phím tắt `Esc` đóng modal, `Space` toggle disconnect.
  - Context Details popover 4 dòng tối giản căn đều (Model Window, System Baseline, Session Turns, Remaining Budget), loại bỏ hoàn toàn thanh progress bar và văn bản dư thừa.
  - Baseline MCP tool tokens tính toán tức thời (~1,850 tok / ~11% trên cửa sổ 16K).
- 🧪 **UAT & Test Gates Verification** — 27/27 Live E2E IT PASS, 12/12 Live Kiro Commands PASS, 4/4 Live Hard-16K Turns PASS với 0 context overflow (max 11,664 tok << 16,384), 65 files · 378 PASS / 0 FAIL trên 3 root gates (`test:ac`, `test:token`, `test:regression`) và Live PG 16.13 IT.
- 📦 **Artifacts** — VSIX `extension/sdlc-agents-4-enterprise-1.55.21.vsix` (`9,665,351` bytes, SHA256 `f2c79711b40d3fff36ab4c28391823a0cca6fa79592746721926195797b1221d`).
- 🔖 **Version Sync** — root / `backend` / `extension` → `1.55.21`.
- 🔧 **CI & Docs stabilization + SA4E-393 UG Writing Standard** — Loại bỏ `--include=optional` khỏi npm install, tái tạo `package-lock.json` cho root/backend, chuẩn hóa UG Writing Standard rollout với ảnh chụp màn hình thực tế trên môi trường live, hỗ trợ multi-worktree base_dir (SA4E-394).
  - 🔧 **CI dependency sync** — remove `--include=optional` from npm install, regenerate `package-lock.json` for root/backend, remove per-workspace lockfile conflicts, upgrade npm, ESLint 10 ↔ 9.39.5 sync, allow git deps
  - 📚 **UG Writing Standard rollout** — agents retrained for end-user User Guides; BA/QA steering updated with `ug-review`; template `documents/templates/UG-TEMPLATE.md` updated with Prerequisites, flexible Key Elements, User Actions before screenshots
  - 📄 **SA4E-393 UG rewrite** — User Guide rewritten to end-user format v1.2 with real screenshots from running build 1.55.19 captured via `orca computer`; entry point, Command Palette, gate result evidence added
  - 🌳 **SA4E-394 Multi-worktree base_dir support** — path resolver hardening, workspace allowlist, traversal prevention
  - 🔧 **SA4E-446 CI/Docker build fixes** — removed `npm install -g npm@latest` + `npm config set allow-git` (npm 10.x handles git deps natively; `allow-git` was renamed in npm 11+); Docker uses `npm install` instead of `npm ci` (git deps unsupported in non-interactive builds); `glob` override synced 14.0.4 → ^14.0.7 (EOVERRIDE); `minimatch` → 11.0.9 via overrides (4 GHSA audit groups); tar kept at 7.5.23 (tar 8.x breaks node-gyp v12.4.0 for tree-sitter native bindings) + 20 tar CVEs in `.trivyignore` and 19 tar GHSAs in `scripts/audit-gate.mjs` allowlist (documented root cause; revisit when node-gyp/tree-sitter support tar 8.x)
  - 🔖 **Version sync** — root/`backend`/`extension` → `1.55.21`

### v1.55.19 (2026-11-13)
**SA4E-393 — Agent-invocable design gate + worktree auto-trust**
- 🎨 **Design gate MCP tools** — `design_gate_run` / `design_gate_list_rules` (30 rules) callable via `execute_dynamic_tool`; agents MUST self-check design artifacts (`ui-design-gate` rule) before reporting done
- 🐛 **Design gate fixes** — `vscode is not defined` (bare identifier), `fileCount` always 0, cache false-PASS in `both` mode, `PATH_NOT_FOUND` with relative path, no absolute path in errors/logs; workspace root now required (no `process.cwd()` fallback creating stray `.code-intel/`)
- 🌳 **Worktree auto-trust** (extension) — a `base_dir` that is a verified git worktree of the open/allowlisted repo is accepted without `MCP_WORKSPACE_ROOTS` registration (back-link check; submodule, bare, spoofed `.git`, symlink/junction rejected). Disable: setting `sdlcAgents.workspace.worktreeAutoTrust` or env `MCP_WORKTREE_AUTOTRUST=0`
- 🔐 **Entra SSO config** — restore https-only, optional `ENTRA_AUTHORITY`/`ENTRA_ISSUER`/`ENTRA_JWKS_URI` (regression `df1a4f12`: `.default('')` returned `'` under zod v4 and skipped the https check)
- 🧪 **Tests** — `live-content-proxy` moved to the e2e suite (`npm run test:e2e`); unit suites: extension 3566 pass, backend 3676 pass, 0 failures
- 🔖 **Version sync** — root/`backend`/`extension` → `1.55.19`
### v1.55.18 (2026-11-08)

**SA4E-406 — drawio_auto_layout: Detector Precision + Verify Loop + ELK Compound + Extension Migration**

- 🎯 **Detector precision** — calibrated thresholds: node overlaps (OVERLAP_EPS=0.05), proximity (MIN_GAP=40px), container escape (CONTAINMENT_TOL=5px), diagonal edges (20px), edge crossings (3 types)
- 🔄 **Verify loop** — fix → re-parse → re-detect cycle; `remaining_issues` returned in all fix responses
- 🏗️ **ELK compound layout** — hierarchical container support; 4 algorithms: `layered`/`force`/`mrtree`/`radial`; strategy selection (ports-only → local repair → full ELK)
- 🌉 **Extension migration** — `drawio_auto_layout` + `drawio_export_png` available via MCP bridge (`execute_dynamic_tool`)
- 🔐 **Multi-worktree path resolution** (SA4E-394) — `base_dir`/`workspace_root` support, path traversal prevention (CWE-22)
- ⚙️ **Configurable limits** — `SA4E_ELK_MAX_NODES=500`, `SA4E_ELK_TIMEOUT_MS=10000`, `SA4E_ELK_SPACING_MAX=500`
- ✅ **Tests**: 148 drawio tests PASS (80 unit + 4 golden + 3 integration + 2 E2E + 34 UAT automation), CI 7/7 jobs green
- 🔖 **Version sync** — root/`backend`/`extension` → `1.55.18`

### v1.55.16 (2026-11-04)

**SA4E-407 — SDLC Chat panel: OpenCode renderer, multimodal images, peer collaboration, model & export fixes**

- 🎨 **OpenCode-style flat renderer** — rewrote the chat message renderer (user / thinking / tool / answer blocks); fixed stream routing (host now stamps the real active-tab id so assistant responses render), thinking whitespace/markdown/duplication, click-to-expand tool results, right sidebar (Context tokens + MCP list)
- 🧠 **Model selection** — per-tab model memory; fixed the model-picker click; fixed the false "Finishing previous message" notice; "auto" is offered only when the LLM server advertises it (`Auto (server-routed)` label + tooltip), stale "auto" coerced to a real model; new tab inherits the current tab's model
- 🔌 **MCP live tools** — the agent now receives the server's live `tools/list` instead of a frozen static catalog
- 🤝 **Peer collaboration** — tabs register as peers on open/restore/create; general capability advertisement (`capabilities` tags + `advertise` blurb per agent file surfaced in `peer_list`); receiving tab shows inbound/reply blocks
- 🖼️ **Multimodal images** — compact attachment chip + in-bubble thumbnail; images reach the model via `prompt({images})` (disabled the bundler-incompatible resize worker that dropped them); non-vision tab auto-delegates image reading to a vision peer; image recall across history & reload (persisted state sanitized)
- 📤 **Export conversation** — fixed export (DataCloneError, then `S is not defined`); images embedded inline as base64 in Markdown/JSON
- 🔖 **Version sync** — root/`backend`/`extension` → `1.55.16`

### v1.55.14 (2026-11-02)

**KSA-298 — Restore markitdown + markdown-exporter MCP child servers in backend image**

- 🐳 **Docker regression fix** — v1.55.13 switched the backend image to `node:22-alpine` and dropped the Python runtime + both `/opt` venvs, so the orchestration layer could no longer spawn the `markitdown-mcp` and `markdown-exporter-mcp-local` stdio child servers (ENOENT) — losing DOCX export + document conversion
- 🔧 **Base back to `node:22-slim` (glibc)** — required because native node modules (`bcrypt`, `sqlite3`) need a matching libc across build/runtime, and `markitdown[all]` pulls `onnxruntime`/`magika` which ship manylinux wheels only (no musllinux)
- 📦 **New `mcp-python` stage** — builds both venvs with `uv` (Python 3.12) and copies them + the uv-managed interpreter into `production`; child servers spawn via bare command name
- 🪶 **Still lighter than v1.55.12 (5.09GB)** — drops the 1.14GB `chown -R` layer and the 135MB baked models-cache
- 🛡️ **Trivy SEC-04 gate** — force-upgrade `pillow` 12.1.1 → 13.0.0 in the markdown-exporter venv (40 HIGH/CRITICAL CVEs); strip bundled `pip` from the uv CPython to remove vendored `msgpack` 1.1.2 (5 HIGH CVEs); result 45 → 0 CRITICAL/HIGH
- 🔖 **Version sync** — root/`backend`/`extension` → `1.55.14`

### v1.55.13 (2026-11-02)

**SA4E-387 — Enrichment with Dynamic Context Budget & Runtime Model Swap**

- 🧠 **Runtime model swap** — `LLMService.resolveActive()` / `setActiveModel()`; per-call model override on `complete()`; `POST /api/v1/model/swap` endpoint
- 📊 **Dynamic context budget** — `BudgetGuard` computes per-call `inputBudget` (context window − reserved output − overhead), replacing the static `PROMPT_TOKEN_CAP`; prompt builder accepts the budget at build time
- 🔎 **Context-window discovery** — per-provider probing (Ollama `/api/show`, LM Studio `/api/v0/models`, vLLM `/v1/models`) with 5-min TTL cache + invalidation; `LLM_CONTEXT_WINDOW__<model>` env override; Ollama `num_ctx` passthrough
- 🗺️ **Real map-reduce** — `ReductionPipeline` chunked-reduce for oversized bodies; full body text now read across all chunks (`chunk_index`)
- 🔌 **Enrichment API** — `POST /api/v1/enrich`, `GET /api/v1/enrich/status`; module registered with lifecycle-ready boot + lazy capability wiring via the new `LLM_SERVICE_READY` event (no more `/health` 503 in headless environments)
- 🩹 **CI green again** — extension profile API rebuilt to the STC contract (`profileId` rows, `readProfileApiKey`, `getModelsForActiveProfile`); webview tests moved to jsdom; multi-stage Dockerfile restored (build/test/production) with base-image npm/undici supply-chain patch (Trivy gate green); 4 files split under the 200-line gate (`mcp-endpoint.ts`, `window-providers.ts`, `task-worker-delegates.ts`, `llm-config.ts`)
- 🧪 **Verified** — backend 3369 unit + 180 E2E green; extension compile + full vitest suite green; all 7 CI jobs + Docker/Trivy success
- 🔖 **Version sync** — root/`backend`/`extension` → `1.55.13`

### v1.55.12 (2026-11-01)

**SA4E-389/SA4E-390 close-out**

- 📚 **Docs close-out** — STATUS.json CI-green evidence + lesson-learned recorded for the LLM profile management tickets (profile CRUD, test connection, grouped model picker)

### v1.55.13 (2026-11-01)

**SA4E-394 — Multi-Worktree base_dir Support for All file_path Tools**

- 🆕 **SA4E-394 (Task)** — Per-call `base_dir` (alias `workspace_root`) parameter on all 8 MCP tools that accept `file_path`: `mem_ingest_file`, `embed_image`, `drawio_export_png`, `drawio_auto_layout`, `jira_attach_file`, `confluence_add_attachment`, `sandbox_run`, `stream_write_file`
- 📦 **New shared resolver** `backend/src/shared/multi-worktree-path-resolver.ts` + `workspace-allowlist.ts` + `path-resolution-types.ts` (single source of truth, ≤200 lines/file)
- ⚙️ **Allowlist config**: `MCP_WORKSPACE_ROOTS` env var (semicolon-Windows/colon-POSIX) → `MCP_WORKSPACE_ROOTS_FILE` config file; precedence: env → file → legacy single-root; restart required (no hot-reload)
- 🔒 **Containment never widened**: strict AFTER-resolution check blocks `../` traversal even inside allowlist; threat model T1–T10 covered
- ↩️ **Backward compatible**: omitting `base_dir` → legacy pinned root behavior byte-identical; all 71 test cases (TC-1..TC-71) PASS, RTM 52/52 = 100%
- 📚 **Docs updated**: BRD.md (14/14), FSD.md v1.1 (11/11 + 6 diagrams), TDD.md v1.0 (11/11 + 8 diagrams), STP.md (14/14), STC.md (71 TC), DPG.md (10/10), UG.md (9/9); 5 CSV test-data fixtures; 28 draw.io + 28 PNG diagrams
- ✅ **BA↔SA feedback loop**: 5 DISCREPANCY resolved (1 High + 4 Low) via FSD v1.1 sync
- ✅ **QA review gate**: 8/8 checks PASS on STP/STC (AC1-AC5, BR-01..BR-23, T1-T10, per-tool args)
- 📦 **Branch**: `dnguyenminh/SA4E-394` with all TDD implementation, unit tests, and build artifacts

### v1.55.11 (2026-10-31)

- 🎨 **OpenCode-style flat renderer** — rewrote the chat message renderer (user / thinking / tool / answer blocks); fixed stream routing (host now stamps the real active-tab id so assistant responses render), thinking whitespace/markdown/duplication, click-to-expand tool results, right sidebar (Context tokens + MCP list)
- 🧠 **Model selection** — per-tab model memory; fixed the model-picker click; fixed the false "Finishing previous message" notice; "auto" is offered only when the LLM server advertises it (`Auto (server-routed)` label + tooltip), stale "auto" coerced to a real model; new tab inherits the current tab's model
- 🔌 **MCP live tools** — the agent now receives the server's live `tools/list` instead of a frozen static catalog
- 🤝 **Peer collaboration** — tabs register as peers on open/restore/create; general capability advertisement (`capabilities` tags + `advertise` blurb per agent file surfaced in `peer_list`); receiving tab shows inbound/reply blocks
- 🖼️ **Multimodal images** — compact attachment chip + in-bubble thumbnail; images reach the model via `prompt({images})` (disabled the bundler-incompatible resize worker that dropped them); non-vision tab auto-delegates image reading to a vision peer; image recall across history & reload (persisted state sanitized)
- 📤 **Export conversation** — fixed export (DataCloneError, then `S is not defined`); images embedded inline as base64 in Markdown/JSON
- 🔖 **Version sync** — root/`backend`/`extension` → `1.55.16`

### v1.55.14 (2026-11-02)

**KSA-298 — Restore markitdown + markdown-exporter MCP child servers in backend image**

- 🐳 **Docker regression fix** — v1.55.13 switched the backend image to `node:22-alpine` and dropped the Python runtime + both `/opt` venvs, so the orchestration layer could no longer spawn the `markitdown-mcp` and `markdown-exporter-mcp-local` stdio child servers (ENOENT) — losing DOCX export + document conversion
- 🔧 **Base back to `node:22-slim` (glibc)** — required because native node modules (`bcrypt`, `sqlite3`) need a matching libc across build/runtime, and `markitdown[all]` pulls `onnxruntime`/`magika` which ship manylinux wheels only (no musllinux)
- 📦 **New `mcp-python` stage** — builds both venvs with `uv` (Python 3.12) and copies them + the uv-managed interpreter into `production`; child servers spawn via bare command name
- 🪶 **Still lighter than v1.55.12 (5.09GB)** — drops the 1.14GB `chown -R` layer and the 135MB baked models-cache
- 🛡️ **Trivy SEC-04 gate** — force-upgrade `pillow` 12.1.1 → 13.0.0 in the markdown-exporter venv (40 HIGH/CRITICAL CVEs); strip bundled `pip` from the uv CPython to remove vendored `msgpack` 1.1.2 (5 HIGH CVEs); result 45 → 0 CRITICAL/HIGH
- 🔖 **Version sync** — root/`backend`/`extension` → `1.55.14`

### v1.55.13 (2026-11-02)

**SA4E-387 — Enrichment with Dynamic Context Budget & Runtime Model Swap**

- 🧠 **Runtime model swap** — `LLMService.resolveActive()` / `setActiveModel()`; per-call model override on `complete()`; `POST /api/v1/model/swap` endpoint
- 📊 **Dynamic context budget** — `BudgetGuard` computes per-call `inputBudget` (context window − reserved output − overhead), replacing the static `PROMPT_TOKEN_CAP`; prompt builder accepts the budget at build time
- 🔎 **Context-window discovery** — per-provider probing (Ollama `/api/show`, LM Studio `/api/v0/models`, vLLM `/v1/models`) with 5-min TTL cache + invalidation; `LLM_CONTEXT_WINDOW__<model>` env override; Ollama `num_ctx` passthrough
- 🗺️ **Real map-reduce** — `ReductionPipeline` chunked-reduce for oversized bodies; full body text now read across all chunks (`chunk_index`)
- 🔌 **Enrichment API** — `POST /api/v1/enrich`, `GET /api/v1/enrich/status`; module registered with lifecycle-ready boot + lazy capability wiring via the new `LLM_SERVICE_READY` event (no more `/health` 503 in headless environments)
- 🩹 **CI green again** — extension profile API rebuilt to the STC contract (`profileId` rows, `readProfileApiKey`, `getModelsForActiveProfile`); webview tests moved to jsdom; multi-stage Dockerfile restored (build/test/production) with base-image npm/undici supply-chain patch (Trivy gate green); 4 files split under the 200-line gate (`mcp-endpoint.ts`, `window-providers.ts`, `task-worker-delegates.ts`, `llm-config.ts`)
- 🧪 **Verified** — backend 3369 unit + 180 E2E green; extension compile + full vitest suite green; all 7 CI jobs + Docker/Trivy success
- 🔖 **Version sync** — root/`backend`/`extension` → `1.55.13`

### v1.55.12 (2026-11-01)

**SA4E-389/SA4E-390 close-out**

- 📚 **Docs close-out** — STATUS.json CI-green evidence + lesson-learned recorded for the LLM profile management tickets (profile CRUD, test connection, grouped model picker)

### v1.55.11 (2026-10-29)

**Pega ingest resilience — UND_ERR_SOCKET / backend-URL hardening**

- 🩹 **Socket close mid-body** — a response whose body read throws after headers (UND_ERR_SOCKET "other side closed") or arrives truncated/empty is now re-tagged transient and **retried**, instead of being skipped as a permanent parse error
- ⏱️ **Explicit fetch timeout** — per-rule ingest uses `AbortSignal.timeout(30s)`; a hung backend becomes a retryable `TimeoutError` instead of blocking a pipeline consumer forever
- 🔧 **Empty/malformed backend URL guard** — `sdlcAgents.backend.url` set to `""` no longer produces a host-less URL; `PegaHttpCore.getBackendUrl()` falls back to the default and ingest fails fast with a clear, non-retryable config message
- 🔎 **Diagnosable logs** — ingest crash log now shows the FULL target URL (host:port), and each run logs its `🎯 Ingest target`, so a socket failure is traceable to the exact backend
- 🧱 **Refactor** — per-rule ingest extracted to `single-rule.ts` (files back under the 200-line standard); +7 resilience unit tests
- 🔖 **Version sync** — root/`backend`/`extension` → `1.55.11`

### v1.55.10 (2026-10-29)

**CI supply-chain hardening + single-workflow consolidation**

- 🔒 **Dependency CVEs fixed** — `undici` lifted to patched lines across the whole tree (6.29.1 / 7.30.1 / 8.12.3), `zod` 4.x → 4.6.7, `body-parser` → 2.4.0; backend image `undici` 6.28.1 → 6.29.1 (Trivy gate green)
- 🩹 **Vendor-patch extended** — `scripts/patch-vendored-deps.mjs` now swaps every vulnerable nested `undici` (overrides are ignored for pi-coding-agent's shrinkwrapped subtree)
- 🛡️ **audit-gate** — `scripts/audit-gate.mjs` fails on High/Critical except one documented, un-fixable upstream advisory (zod `<4.6.6` via puppeteer-core/chromium-bidi); still blocks any NEW finding
- 🧹 **Single CI workflow** — folded 8 per-ticket `ci-sa4e-*.yml` into one `ci.yml` (lint + typecheck + tests + supply-chain audit + secret/line-count gates) and removed them
- 🐛 **Lint fixes** — quote `tab:updated`/`tab:switch` handler keys; remove dead `TAB_UPDATED` message type
- 🔖 **Version sync** — root/`backend`/`extension` → `1.55.10`

### v1.55.8 (2026-10-27)

**Dependency security pins**

- 🔒 **Security overrides** — pin transitive deps via root `overrides`: `body-parser` → `2.4.0`, `undici` → `6.29.1` (alongside existing `esbuild` `0.28.2`)
- 🔖 **Version sync** — root/`backend`/`extension` → `1.55.8`

### v1.55.9 (2026-10-28)

**SA4E-386 — Node.js security upgrade to 22.23.4**

- 🔒 **Node.js 22.23.4 pin** — 4-layer enforcement: `.nvmrc` 8B, `engines` root+backend+lockfile, `Dockerfile ARG NODE_VERSION + NODE_BASE_DIGEST`, 27 workflow literals
- � CR-01 **Scope amendment** — delete `build-native.yml`; ONNX workflow preserved; update `auto-release.yml` + `scheduled-prebuild-scan.yml`
- 📄 **SDLC docs** — BRD v1.0 (English per template), FSD v1.3, TDD v1.1 (AD-11, all discrepancies closed), TEST-REPORT.md, UG.md with §7 Manual Test Procedure
- 🔖 **Version sync** — root/`backend`/`extension` → `1.55.9`

### v1.55.7 (2026-10-26)

**SA4E-385 — PeerBus inter-tab agent guidance (guidance-only) + loop/cancel fix**

- 🧩 **Agent guidance (9 personas)** — `.code-intel/agents/*.md` extended IN-PLACE (append-only, `SA4E-385:PEERBUS-GUIDANCE:BEGIN/END` markers): 5-step PeerBus recipe (peer_list → persona select → busy/idle → peer_send → response routing), per-persona collaboration recipes, corrected PEER_001–010 error mapping + next actions, untrusted-content safety rules. Mirror `extension/resources/.code-intel/agents/` synced — guidance ships with the VSIX. No runtime code changes; tests 3,272/3,272 PASS
- 📄 **SDLC docs** — BRD, FSD v1.2 (DISC-01 corrected), TDD v1.1 (extend-in-place annotation), STP/STC (44 TC), UG + 13 draw.io diagrams (13 PNG). Commits 52e5484 + 8da4b40
- 🔧 **Loop/cancel fix** — fix infinite chat loop & Cancel abort wiring; add TruncationGuard (aa8c2b9)
- 📚 **SA4E-384** — 52 deferred test case summaries authored (3a2f68f)
- 🔖 **Version sync** — root/`backend`/`extension` → `1.55.7`

### v1.55.6 (2026-10-25)

**SA4E-381-chat-ux — chat transcript redesign (retroactive entry: file versions were not bumped in that release)**

- 🎨 **Thinking 3 states + work-trace container** — per-turn grouping Q → Work trace → A; turn metrics (duration/tools/tokens/thinking); chevron + 28px header; follow-only-at-bottom thinking scroll
- 🔀 **Cross-tab stream bleed fix (Issue 1)** — `originTabId` stamped by host on 5 protocol types; per-tab cycle machinery (`chat-cycle.js`, `chat-tabs.js`); persist-always / render-when-active gate; `chat-tabroute.js` single routing choke point
- 🧹 **Dead-file trap fixed** — `webview-assets/chat/index.html` removed; `ChatHtmlBuilder.SCRIPTS` is the single source of truth (KB #870)

### v1.55.5 (2026-10-24)

**SA4E-369 UAT fix layer 3 — peer dispatch mang theo provider context (hết PEER_003 first-contact)**

- 🧩 **Root cause** — `sessionRequest` xây host options CHỈ từ registry identity (SEC-08), thiếu `baseUrl`/`apiKey`/`mcpBridge`. Peer turn gửi tới tab CHƯA có host → không tạo được host: keyless → thiếu gateway baseUrl → model resolution fail; cloud → thiếu key → "Provider is not configured". Bắt sống live 23:08 ngày 23/10: `peer_send` → PEER_003 "session turn failed" sau 278ms
- 🔧 **Fix** — gateway seam (`session-gateway.ts`) chụp provider fields từ SessionHostOptions của lần tạo host ĐẦU TIÊN (first-winner, I-1) và inject vào mọi request — host do peer tạo giờ **giống hệt** host do user tạo; identity fields (tab/role/workspaceRoot) vẫn từ registry
- 🧪 **Tests** — +4 case gateway-context (inject/stomp-guard/empty-override/reset); full suite **3,259/3,259 PASS**, tsc 0
- 🔧 **UX (from manual UAT feedback)** — Sending-tab peer visibility: `peer_*` tool calls render with a distinct **⇄ PEER** category; a running `peer_send` shows a pulsing "Peer agent in tab …\<id> is working…" hint that settles to "✓ Peer agent replied" / "✗ Peer task failed" (stays visible after auto-collapse). UG §5.4.1 + UI-SPEC §4
- 📩 **AC4 receiving-tab visibility (round-3 UAT: "tab nhận không có gì cả")** — `peer:inbound` was emitted with a UI payload but had NO subscriber: badge + `[Peer inbound]` prefix + reply row were never implemented. NEW `peer-inbound-bridge.ts` forwards bus events to the webview; NEW `chat-peer-ui.js` renders the tab-pill badge (clears on focus), the tinted prefix row with task preview, and the auto-run turn's reply (or curated failure) — persisted in the transcript. Tests +5 (receiving-visibility). Docs: UAT-RESULTS round-3
- 🔖 **Version sync** — root/`backend`/`extension` → `1.55.5`

### v1.55.4 (2026-10-23)

**SA4E-369 UAT fix — peer tools với local provider (2-layer root cause, no workaround)**

- 🛣️ **Layer 1 — tháo stale gate "local → legacy ALWAYS" (SA4E-334)** — provider keyless (`lmstudio`/`ollama`/`onnx`) giờ đi **session path** qua shared keyless gateway (`createGatewayProvider` + `/v1/models` thật + `LOCAL_KEYLESS_PLACEHOLDER` auth); legacy path giữ làm fail-safe (session fail → fallback + endpoint checklist). `readProviderTurnConfig()` = single source of truth cho provider config (dot key + flat fallback) ở CẢ HAI turn path + `selectAgent` (trước đây thiếu `baseUrl`)
- 🔧 **Layer 2 — peer tools vào session tool ALLOWLIST** — SDK pi-coding-agent lọc customTools qua `isAllowedTool`; `peer_list`/`peer_send`/`peer_status` được wire vào customTools nhưng KHÔNG có trong allowlist → bị loại khỏi tool pool của model ở **mọi tab** (103 test peer không bắt được vì assert pre-filter). Giờ là core loadout names như `read_method`
- 🧪 **Tests** — +15 test mới (keyless model-resolution 7, lmstudio peer-session acceptance 3, routing 3, routing-contract 2); full suite **3,255/3,255 PASS**, tsc 0
- 🔖 **Version sync** — root/`backend`/`extension` `package.json` → `1.55.4`

### v1.55.3 (2026-10-23)

**SA4E-380 — Content Proxy for child MCP tools (export DOCX/XLSX/PPTX/PDF/HTML/JSON qua extension wrapper, không thêm tool mới)**

- 🔁 **Backend content-proxy layer** (`backend/src/modules/orchestration/content-proxy/`) — capability detection theo convention (`export_*`/`render_*`/`generate_*` hoặc description "to <format>") + escape hatch `CONTENT_PROXY_OVERRIDES`; schema adaptation in-place (`content_base64`, `x-content-param`, `x-output-base64`, `required: []`) — **zero new tools** trong `tools/list`, discovery vẫn qua `find_tools`
- 📦 **Wrapper-mode contract: bytes hoặc lỗi rõ ràng, không bao giờ bare path** — invocation adaptation (strict UTF-8 base64 decode → content arg, strip wrapper-only args); artifact retrieval transport-agnostic (inline payload → MCP `resource`/`resources/read` → http(s) URL → `data:` URI → local path) với cap 25 MB mọi đường; multi-file trả `outputs[]`; host paths bị strip toàn bộ
- 🖥️ **Extension output-proxy fail-loud** — ghi `output_base64`/`outputs[]` vào workspace (path resolver + symlink guard I-7), verify written count; `PROXY_WRITE_FAILED` (zero / X-Y partial) và extension-side `ARTIFACT_FETCH_FAILED` thay cho silent corruption
- 🧪 **Tests** — backend content-proxy 21/21 pass (unit + remote transport + client-manager); extension suite 3,255 pass / 6 skipped; live E2E 6/6 exporters (xlsx 4,849 B với `xl/workbook.xml`, docx 14,599 B, pptx 29,296 B, pdf 1,967 B `%PDF`, html, json); live DOCX 184,761 B markdown + ảnh nhúng → 265,062 B DOCX OOXML hợp lệ
- 📚 **Docs SA4E-380** — BRD (7 stories, future-proofing + cleanup in-scope), FSD (TA-enriched), TDD (as-built + §9 design cleanup OI-14/OI-15 + F-01 binding), STP/STC (95 cases), SECURITY-REVIEW (APPROVED WITH FINDINGS; F-01 High: local-read cần confinement `ARTIFACT_OUTPUT_ROOTS` trước khi ship delete-after-inline)
- 🧾 **Docs backfill** — SA4E-370 (full SDLC set), SA4E-371 (DEPLOY-REPORT, UG), SA4E-372 (TEST-REPORT, diagrams), `documents/KB/`; `.code-intel`/`.kiro` skills/steering sync
- 🔖 **Version sync** — root/`backend`/`extension` `package.json` → `1.55.3`; tag `v1.55.3`

### v1.55.2 (2026-10-23)

**Fix: Pega config save reverts to default** — `updatePegaConfig` dùng new dotted keys (`pega.endpoint`, `pega.username`) thay vì old flat keys (`pegaEndpoint`, `pegaUsername`); cập nhật `WORKSPACE_SCOPED_KEYS` + tests

### v1.55.1 (2026-10-23)

**Unified config reads** — ALL reads qua `getSetting` (zero direct `config.get`); one-time migration runner lúc activation (copy old→new + popup); runtime fallback removed — `getSetting` chỉ đọc new dotted keys; 10 test files updated. 3,247/3,247 pass, tsc 0

### v1.55.0 (2026-10-23)

**Config keys standardization** — ALL 42 settings dùng dot notation nhất quán (`sdlcAgents.<group>.<name>`); 21 keys renamed (`pegaEndpoint`→`pega.endpoint`, `mcpServerPort`→`mcp.serverPort`, `llmProvider`→`llm.provider`, …) + 2 new keys (`pega.appName`, `pega.appVersion`); 29 production files updated. Breaking change cho user dùng old flat keys — auto-migration

### v1.54.0 (2026-10-21)

**SA4E-369/370/373/374/375 — PeerBus release + CI green + test alignment**

- 📡 **PeerBus: Intra-instance agent-to-agent messaging** (SA4E-369) — `peer_send`/`peer_list`/`peer_status` tools, Option A fail-closed approval (30s auto-deny), rate limiting (10/60s, queue cap 20, ping-pong cap 5 turns, 16k chars), anti-injection (envelope markers, PEER_010_FORGERY, 2nd-order reply wrapping), lifecycle cleanup (I-8 tab close, BR-9 user activity reset), PEN-6a curateReason SECRET_PATTERNS fix. 103 tests + 18 pentest probes, security review PASS, pentest 5/6 SAFE, UAT PASS (14/15), deploy review GO
- 🤖 **Custom Agents test alignment** (SA4E-370 scope) — Fixed 77 extension test failures: D1 per-tab session keys (12 test files updated with tabId), mock path fixes (per-tab-session, dir-watchers, selectAgent), real-fs test rewrites (fs-helpers, selectAgent), production TabBar.svelte CSS typo fix. Full suite: 3,224/3,224 PASS
- 🔧 **ide_launch fix** (SA4E-373) — DevToolsActivePort timeout resolved, realpath canonicalization + sandbox prefix for userDataDir, --remote-debugging-address=127.0.0.1, ideBinaryPath whitelist
- 🧹 **CI fully GREEN** — Backend 3,330/3,330 pass, Extension 3,224/3,224 pass, TypeScript compile 0 errors, contract tests pass, not-found-hint Linux path fix, extractMissingPath Unix support
- 🔖 **Version sync** — root `package.json`, `backend/package.json`, `extension/package.json` aligned to `1.54.0`; tag `v1.54.0`

### v1.53.12 (2026-10-20)

**SA4E-374 — Fix SRP violation: Pega workspace indexing không qua extension**

- 🧹 **Backend indexer no longer scans Pega rules** — removed `.pega` from `DEFAULT_EXTENSIONS` (`backend/src/config/schema.ts`), `UNIFIED_EXTENSIONS` (`backend/src/config/unified-extensions.ts`) and `EXTENSION_LANGUAGE_MAP` (`backend/src/engine/indexer/file-scanner/languages.ts`); `detectLanguage` now returns `null` for `.pega`
- 🚫 **Exclude Pega artifacts from source scan** — added `rules/` and `.pega-cache/` to `DEFAULT_EXCLUDE` and `FALLBACK_EXCLUDES` (`backend/src/engine/indexer/project-type/resolver.ts`); Pega ingestion goes extension → backend Pega API (`/api/v1/pega/*`), file scanner keeps indexing real source only (SRP)
- ✅ **Tests** — file-scanner / resolver / salesforce-extensions 19/19 PASS; STP/STC 31/31 PASS (TEST-REPORT v1)
- 🧾 **Docs** — BRD/FSD/TDD/STP/STC/TEST-REPORT/UG/DPG/RLN v1 attached to Jira SA4E-374
- 🔖 **Version sync** — root `package.json`, `backend/package.json`, `extension/package.json` aligned to `1.53.12`; tag `v1.53.12`

### v1.53.10 (2026-10-18)

**SA4E-372 — Chat blocks: tách block theo vòng loop (thinking ↔ tool-call), collapse semantics đúng, persist/restore per-workspace đầy đủ**

- 🔄 **Per-cycle blocks (R1)**: mỗi model response trong turn = 1 nhóm riêng — block Thinking + bubble answer text + nhóm tool-call của cycle đó; hết fuse cả turn vào 1 bubble/1 container (turn 103 calls cũ chỉ hiện 1 thinking + 1 bubble)
- 🎛 **Collapse semantics (R2)**: block đang update không tự collapse; tool expand default lúc gọi; tự collapse chỉ khi mọi tool terminal; user expand tay → sticky, không bao giờ auto-collapse nữa (flag data-user-managed, sống qua replay)
- 💾 **Persist per workspace (R3)**: entries per-cycle được lưu theo thứ tự thời gian vào tab.messages → workspaceState("chatPanel.state"); replay tái tạo đúng cấu trúc N nhóm; restore nền mà vẫn tương thích data cũ (1 entry/turn)
- 🧪 Engine không đổi (đã stream `thinking`/`token`/`toolCall` đủ chi tiết); renderer-side cycle machinery (chat-cycle.js + chat-blocks.css mới; chat.css không phình to)

### v1.53.9 (2026-10-18)

**SA4E-368/369 UAT follow-up — UAT 17/10: context window bị resolve nhầm 8192 (thật: 131.072) → tool pool bị cắt còn 12 tool + turn REJECT "mất tool"**

- 🔬 **Reproduce trong code (manual test CDP trên Kiro thật)**: `openai-provider.ts` khởi tạo `contextWindowTokens = 8192` placeholder cho local server; `getDetectedContextWindowHelper` cache luôn placeholder này vào `state.detectedWindow` **trước khi** async probe (fetch `/v1/models`, timeout 5s, parser `meta.n_ctx`) kịp chạy → budget co còn 5.536 → lean tool loadout cắt toolset + turn-start REJECT (5572 > 5536)
- 🛠 **F1 — probe không cache placeholder**: `getDetectedContextWindowHelper` chỉ được đọc/cache `provider.getContextWindow()` khi probe thật đã chạy (`probeDone === true`); trước đó trả undefined cho resolver chain xử lý
- 🛠 **F2 — hết placeholder 8192**: local server khởi tạo `contextWindowTokens = 0` (0 = chưa detect; registry → default 8192 của resolver chain đảm nhiệm fallback); cloud giữ 128.000
- 🛠 **F3 — probe tự hồi phục**: probe fail (vd. model đang JIT-load, `meta: null` như 23:20:50 tối qua) → **không khóa** `probeDone`, retry tối đa 3 turn; + fallback parse `--ctx-size` từ `status.args` của gateway LM Studio khi `meta.n_ctx` thiếu (model đang load vẫn đọc được ctx từ launch args)
- 🧪 Tests mới: model-detect (meta.n_ctx / context_length precedence / args-fallback / non-fatal), probe (placeholder-not-cached / probeDone gate / retry≤3 / no-detect-fn lock); full suite + tsc + eslint + smoke xanh; vsix 1.53.9 install Kiro

### v1.53.8 (2026-10-17)

**UAT 17/10 (run 20:19) — "bây giờ không chạy được luôn": model "trả bài" nguyên văn ghi chú nén context, turn kết thúc tức thì với 0 tool call**

- 🔬 **Reproduce 100% trên llama-server thật**: khi ghi chú nén (tombstone) là **message `assistant` đứng CUỐI transcript** (nhánh fallback khi mọi tool-unit đều rời đi), llama-server "continue" message assistant cuối → trả lại **nguyên văn tombstone** làm câu trả lời (finish=stop, 0 tool call, 0,1–0,6s — khớp chính xác 5 lần fail 20:19–20:37: byte-identical, 0 tool call). Ở giữa transcript (role assistant) model còn tuyên bố *"[context window full]"* và bỏ cuộc; còn message `system` giữa transcript làm llama-server `--jinja` trả **500 "System message must be at the beginning"**
- 🛠 **Fix gốc — tombstone thành message `user`, luôn đứng TRƯỚC câu hỏi user**: `buildTombstoneMessage` đổi `role: 'assistant'` → `role: 'user'`; `tombstoneUnitIndex` không còn fallback "sau pinned user" (nhánh cuối bảng) mà chèn **trước** message user mới nhất — bất biến mới: **note nén không bao giờ là message cuối cùng** (wire luôn kết thúc bằng câu hỏi thật). Chọn role user vì probe trên model thật: note user → model trả lời bình thường; note system → 500; note assistant → echo/đầu hàng
- 🧪 Tests: cập nhật 8 assertion tombstone + thêm test "note is never the LAST message" (pinned query đóng transcript) — `transcript-compaction` 37/37, pi-workflow 53 files / 486 tests PASS; full suite + tsc + eslint + smoke:bundle xanh

### v1.53.7 (2026-10-17)

**UAT 17/10 (run 19:12) follow-up — 3 lỗi lộ ra sau khi fix overflow: model đoán path rồi bỏ dở, steer bị hiểu thành lệnh dừng turn, và degeneration 71KB/11 phút**

- 🎯 **Not-found hint có "Did you mean"**: model đoán `handlers/backend-settings-handler.test.ts` sai 5 lần liên tiếp vì file thật nằm trong `handlers/__tests__/` (nó vừa `ls` ra tên đúng). Giờ lỗi not-found kèm gợi ý path gần đúng (exact trong parent → cùng tên sâu 1 cấp → fuzzy typo), và `ls` trên file giải thích rõ "dùng read" — module mới `path-suggestion.ts` + `not-found-hint.ts` (tách khỏi `workspace-info-tool.ts` theo chuẩn 200 dòng), prompt cũng dạy "list PARENT folder, copy exact names"
- 🧭 **Steer ≠ dừng turn**: sau khi loop-guard steer ("STOP retrying"), model viết *"I need to stop… provide a comprehensive summary without further retries"* và kết thúc review khi mới đọc 20/2.342 file. Mọi steer text (steer/failure/text/reread) giờ có câu **"This steer corrects ONE stuck call only — it is NOT a signal to end the turn"**; steer cho `ls` nêu đúng nguyên nhân "off by ONE level (__tests__/) / use read for files"
- 🛑 **Stream repetition breaker**: model lặp `PlanCanvasPanel.test.ts, plan-canvas-renderer.test.ts,` ~500 lần trong 1 đoạn văn (~71KB, 11 phút) — block-scan cũ không thấy vì đoạn văn không có dòng trống. Module mới `assistant-repetition-monitor.ts` soi delta stream trong cửa sổ 20KB: probe 64 ký tự lặp ≥ 20 lần (non-overlapping) → trip guard, abort turn + báo stop note, thay vì đợi hết 11 phút
- 🧪 Tests: +3 test files mới (18 tests) + test steer/tripNow; full suite 312 files / 3.046 tests PASS, tsc + eslint + smoke:bundle xanh

### v1.53.6 (2026-10-17)

**SA4E-369 follow-up — Fix gốc lỗi "vượt context" (raw 400) khi chat review toàn bộ workspace + export hết bị cắt**

- 🛡 **Context budget gate hết under-count (root cause của raw 400 69.352 tokens)**: gate đo request bằng heuristic `chars/4`, nhưng nội dung code/path/JSON thực tế tokenize ~3,3 chars/token (đo bằng `/tokenize` của chính llama-server) → request "tưởng fit" 57,8k trong usable 58.293 (n_ctx 65.536) nhưng thực tế **69.352 tokens** → provider trả 400 thô. Thêm `estimateWireTokens` (chars/3, conservative) vào `prompt-compressor.ts`; chuyển 3 module provider-facing sang dùng nó: `legacy-turn-governance.ts` (turn-start + history compaction), `intra-turn-budget-gate.ts` (mỗi request trong turn), `transcript-compaction.ts` (unit + tombstone) — gate giờ over-count thay vì under-count, tự compact trước khi chạm trần thật
- 🔌 **Gateway model registry dùng context window THẬT**: `pi-gateway-provider.ts` hardcode `contextWindow: 128000` cho mọi model gateway → gate tưởng llama-server 65.536 có 128k headroom. Giờ `fetchGatewayModels` đọc `context_length` (vLLM/OpenRouter) / `meta.n_ctx` (llama-server) và truyền vào registry; 128.000 chỉ còn là fallback khi gateway không báo metadata
- 📄 **Export chat giữ nguyên văn kết quả tool**: cap `MAX_TOOL_RESULT_CHARS` 16.000 → 100.000 — bản export UAT trước bị cắt 48.783 chars (≈14,7k tokens) của tool results, chính là bằng chứng của lỗi overflow; export giờ đúng nghĩa "transcript chính xác" để đưa AI ngoài phân tích
- 🧪 Tests: cập nhật 5 test files sang wire heuristic + 3 test mới (estimator, gateway đọc context từ metadata, registry giữ context thật); full suite 309 files / 3.025 tests PASS, tsc + eslint + smoke:bundle xanh

### v1.53.5 (2026-10-17)

**SA4E-369 — SDLC CHAT: export hội thoại cho phân tích lỗi bằng AI**

- 📤 **Export conversation + copy từng câu**: nút **⤓** trên toolbar chat → xuất toàn bộ hội thoại của tab ra **Markdown** hoặc **JSON** qua save dialog (`chat-{tab}-{timestamp}.md|json`) — gồm mọi message (user/assistant/error + timestamp), **đầy đủ tool call** (args/result/error/duration/status), thinking block; hover từng bubble/tool call → nút **⧉** copy nhanh dạng Markdown. Mục đích: đưa transcript chính xác cho AI ngoài phân tích lỗi chat (vd. loop SA4E-368)
- 🧱 Tách module theo chuẩn 200 lines/file: `conversation-exporter.ts` (normalize) + `conversation-export-render.ts` (markdown/JSON) + `conversation-export-io.ts` (save/clipboard); webview `export-ui.js` + `export.css` (không nhồi thêm chat.js/chat.css legacy)
- 🧪 Khôi phục 2 test block SA4E-368 bị rớt khỏi commit `50bd75c` (K2 errorMessage suppression + compaction tombstone) — giữ pi-workflow suite xanh

### v1.53.4 (2026-10-17)

**SA4E-363 — Patch release (WrapperServer body cap thực sự vào main)**

- 🛡 **WrapperServer body cap 1MB → 64MB + HTTP 413 sạch** — fix gốc nằm trên branch SA4E-363 nhưng **chưa từng vào ancestry main**: các release v1.53.2/v1.53.3 đều build từ source thiếu nó (chỉ bản build từ working-tree bẩn có). Cherry-pick `5194d8d` → main (`8fca2df`): `DEFAULT_MAX_BODY_SIZE` 64MB, setting mới `sdlcAgents.mcpMaxBodyBytes` (min 1MB), `BodyTooLargeError` + `Connection: close` + Content-Length pre-check trả JSON-RPC 413 đúng protocol. 53 wrapper tests PASS
- 📚 Docs về main: `documents/SA4E-365/` (59 files — pipeline thinking-forward) + SA4E-362 UAT closeout STATUS + `documents/SA4E-363/IMPLEMENTATION-NOTES.md` + `documents/SA4E-364/UAT-REPORT` vào đúng thư mục ticket
- 🔧 `.gitignore` `.pi/sessions/` (SDK persists reasoning transcripts — F-2, cherry-pick từ SA4E-365)

### v1.53.3 (2026-10-17)

**SA4E-367 + SA4E-362 — Merge release (chatbox gated tools + Pega ingest auth)**

- 🔐 **SA4E-367**: chatbox MCP bridge hoàn thiện — `buildMcpBridgeAgentTools` export + gated `find_tools`/`execute_dynamic_tool` pair (first-class cho LLM, giữ SEC-324-03 gating), live IDE verification PASS
- 🔑 **SA4E-362 (Pega ingest auth)**: refresh-on-401 giữa job dài — `IngestAuthProvider` + fetchWithAuthRetry + typed `IngestAuthError` + PegaBfsPipeline stop-hook (auth-dead graceful stop); +5 test suites (ingest-auth, crawl-plan-auth, auth-dead, schema-auth, auth-retry)
- 🔁 **Khôi phục nội dung bị merge bỏ sót**: thinking UI trong chat.js/chat.css + `documents/SA4E-364/` (13 items) + SA4E-364-FINDINGS.md — full suite 306 files / 2,967 tests PASS sau khôi phục
- 🧠 Thinking (reasoning) block: xác minh live trên Kiro IDE thật (llama-server `--reasoning-format deepseek`)

### v1.53.2 (2026-10-16)

**SA4E-364 — Patch release (SDLC CHAT: MCP tools wired + thinking display)**

- 🔌 **Wire MCP bridge tools into SDLC CHAT** (SA4E-364): `mem_search` / `mem_ingest` / `code_search` / `jira_get_issue` (SA4E-316 bridge — dead code since creation) giờ nằm trong tool pool của **cả hai** đường chat (legacy + session), kèm allowlist/approval/audit SEC-324-03; `execute_dynamic_tool` deny-by-default; fail-safe khi MCP server stopped. UAT API-level 4/4 PASS (tool call 84ms, graceful -32603/31ms khi down, recovery in-place 166ms)
- 🧠 **Thinking (reasoning) block trong SDLC CHAT**: pi-ai `thinking_delta` → engine `'thinking'` chunk → `THINKING_START/TOKEN/END` protocol → collapsible block UI (tự thu gọn khi answer bắt đầu, click header để xem lại). Hoạt động với llama-server `--reasoning-format deepseek` + mọi gateway trả thinking content
- 🛡 **WrapperServer body cap 1MB → 64MB + HTTP 413 sạch** (SA4E-363): body lớn không còn bị connection reset, trả JSON-RPC 413 đúng protocol
- 📋 Backend `CODE_INTEL_DATA_DIR` env hỗ trợ tách data dir khi chạy backend từ worktree khác
- 🧪 2,936 extension tests (thêm 8 thinking-display tests + 2 bridge-wiring suites 23 TCs); docs đầy đủ trong `documents/SA4E-364/` (BRD/FSD/TDD/STP/STC + 7 diagrams)

### v1.53.1 (2026-10-15)

**SA4E-360 — Patch release (CI security gates)**

- 🔒 Trivy image scan: 16 HIGH → **0** (pillow 12.3.0, setuptools 84.0.0 incl. vendored jaraco.context/wheel trong backend image)
- 🔒 npm audit runtime deps: 3 HIGH → **0** (pi-web-access 0.41.0 — MCP SDK fix; brace-expansion 5.0.12 qua postinstall patch)
- 🧪 Platform-agnostic tests: path-resolver, read-method-tool UT-24, code-extract BV vectors — xanh trên ubuntu + windows runners
- 📦 4/4 CI workflows green; tag v1.53.1, Publish (Extension + Backend) success

### v1.53.0 (2026-10-15)

- **SA4E-360: Multi-Resolution Context Supply P1 — Code Skeletonization + Agentic Context Loading (UAT PASSED 2026-10-15)** — the Pi harness now injects a token-budgeted code skeleton (signatures + structural outline) instead of whole files, with agentic on-demand detail loading via new `read_method` tool; backed by 2 new loopback-backend MCP tools (`code_symbol_locate` SQL-over-symbols, `code_extract_signatures` backend-side extraction with regex fallback) and a 2-level functional map (C-360-M1/M2). Fallback ladder (index missing/stale/bridge absent/budget pressure → pre-360 behavior, `PI_SKELETON_FALLBACK`/`PI_SKELETON_INDEX_STALE` telemetry) keeps turns completing; `PI_GATE_DECISION` enriched with skeleton audit fields (OI-5); secret redaction SEC-360-01..07 (redactSecretLike + secret-file exclusion) keeps credentials out of prompts. New module `extension/src/pi-workflow/skeleton/` (8 modules). UAT (CDP round 3, SDLC Chat panel): SIT-01/02/04/07 PASS — 6-turn journey 0 exceed, compaction 47k–56k ≤ usable 58,293; SIT-08 PASS with exception (Finding E: 2 files 211/229 lines, recorded); SIT-03/05/06 not run (harness-specific). Full suite at impl: ext 298 files / 2,896 tests + backend 330 / 3,461 + E2E-API real-server 180 — 0 fail; Phase-7 pre-tag re-run 298/2,899 green; pentest 120 attempts 0 Crit/High/Med (SECURE-WITH-NOTES); security fixes F-1/F-2/F-3 + dedicated regression tests verified. Known limitations: skeleton active on session path only (legacy chat path → SA4E-361), E2E-API-04 Postgres parity leg pending, rate-limit `/mcp` in security backlog, turn duration up to 421 s on 9B local models with large prompts. Full docs in `documents/SA4E-360/` (BRD/FSD/TDD/STP/STC/TEST-REPORT/DPG/RLN + 10 diagrams).

### v1.52.0 (2026-10-13)

- **SA4E-355: Context Budget Governance for Pi Harness** — 3-gate enforcement (turn-start gate + per-request intra-turn gate in Agent `streamFn` + REJECT claim `PI_CONTEXT_BUDGET_EXCEEDED`), auto-split (auto-chunk + incremental steering + lean tool loadout), and user-message pin in transcript compaction. Context Budget Resolver resolves real model n_ctx via 3-level fallback chain (provider `meta.n_ctx` → ModelRegistry → default 8192), 8% safety margin, 70/30 static/history split, model tiering (small/medium/large). UAT PASSED 2026-10-13 after bug-fix chain #1–#3 (legacy-path governance, intra-turn streamFn gate, user-message pin — journey 400→500→pass). Full suite 285 files / 2,748 tests green; governance regression 148/148. Known pending: E2E-UI wdio STC-500/501/703 (needs display env). Full docs in `documents/SA4E-355/` (BRD/FSD/TDD/STP/STC/TEST-REPORT/DPG/RLN + diagrams).
- **SA4E-356: Fix MCP tools path resolution (UAT PASSED 2026-10-14)** — relative `file_path` now resolves against the primary workspace folder (was: Kiro install dir CWD → ENOENT); shared `PathResolver` across 8 tools (workspace-root resolve, absolute passthrough, `../` escape blocked, Windows case-insensitive fold fixing false rejects on `C:\` paths, `PATH_NO_WORKSPACE` fail-loud when no workspace, payload limits 10MB/25MB, symlink realpath-parent guard); self-correcting errors print resolved path + hint. UAT PASS after REG-1/REG-2 replay; 2,660 tests green; coverage 100%; pentest 92 attempts 0 bypass. Follow-ups: PT-01 (Low), SA-07 transitive audit. Full docs in `documents/SA4E-356/`.
- **SA4E-358: CORS Origin/Host gate for loopback MCP wrapper (UAT PASSED 2026-10-14)** — closes SA-01 (cross-origin readback): removed unconditional `ACAO: *`; new pure `OriginGate` (7 phases) gates every route — web origins denied 403 with zero CORS headers, `vscode-webview://*` + localhost echoed RAW, Host validated on every request incl. no-Origin (DNS-rebinding defense), duplicate/malformed headers fail-closed, `Vary: Origin`; binding 127.0.0.1 asserted. Zero regression stdio/native (2,808 tests green, coverage 100%); pentest 53 attempts 0 bypass; live-verified on dev host (N-QA2 15/15). Public-marketplace publish gated on SD-01/02/03/09 (see DPG). Full docs in `documents/SA4E-358/`.

### v1.48.0 (2026-10-10)

- **SA4E-341: E2E testing framework** — New standalone `e2e/` package: WebdriverIO + wdio-vscode-service + Serenity/JS (Cucumber + Screenplay Pattern) for VSCode-based IDEs. 4 BDD Gherkin features (launch, open-editor, extension-command, chat-webview), Screenplay tasks/questions/interactions, 33 unit tests (all green), Serenity BDD HTML report + failure screenshots (Photographer), CI headless workflow (`.github/workflows/e2e-tests.yml`, xvfb-run on ubuntu-latest). Spike verified: Kiro 1.2.37 = GO (Chromium 152, chromedriver 152 manual via Chrome-for-Testing); 1006 flakiness on CI tracked in follow-up SA4E-351. Full docs in `documents/SA4E-341/` (BRD/FSD/TDD/STP/STC/UG/DPG/RLN/TEST-REPORT + 10 diagrams).
- **SA4E-349: Fix 3 bugs hiding auth 401 failures** — auth-aware Test Connection, hierarchy resolver fail-loud (no PegaApp fallback), fetchContext error reporting, discovery removes HRAppsV2 hardcode.
- **SA4E-350: Fix Pega rules/query strips '@baseclass' appliesTo** — passthrough verbatim + empty compat retry; handle-row follow-up fetches full rule via pzInsKey (6 unit tests + runtime verify 3/3).
- **SA4E-335: Fix 6 DB-layer bugs from review** — memoized id-column check (no tx poisoning), literal-safe placeholder translation, identifier quoting (SQLi guard), safeExec SQLSTATE filter, writable test-backend data dir, knexfile comment sync.
- **Enrichment: scope retry via X-Project-Id** — cap prompt tokens, skip binary Pega assets, register Pega project by app name; `fetchPegaContext` no longer overwrites held project id; runtime settings module added.

### v1.47.1 (2026-10-04)

- **Fix: Docker CI build fail** — Trivy scan detected `CVE-2026-103111` (HIGH) in `libpcre2-8-0 10.42-1+deb12u1`. Added `apt-get upgrade libpcre2-8-0` in production stage; package now at `10.42-1+deb12u2`. CI pipeline passes.
- **Fix: defensive JSON parse on `/auth/refresh`** — Malformed JSON body now returns clean 400 instead of unhandled throw.
- **SA4E-100: Pega BELONGS_TO edges** — New `PegaMembershipEdgeStrategy` extracts BELONGS_TO edges for Pega rules; `GraphSyncService.syncPegaClasses()` creates CLASS nodes as edge targets.

### v1.47.0 (2026-10-02)

- **KB ingest status visibility** — The "KB: Ready" status bar item is now clickable while idle (runs `sdlcAgents.showIndexStatus`), reporting index/parse progress plus LLM enrichment status in the Output channel. New backend endpoint `GET /api/v1/enrichment/failures?limit=N` (clamped 1–1000, default 200) returns the full list of FAILED enrichment tasks from `pending_tasks` — resolved source, error, retry count, timestamp — so users can see exactly which rules/symbols failed and why, instead of only the latest 10 in the status tooltip.
- **Fix: username not showing after login** — Race condition in `AuthManager.ts`: `transitionTo("AUTHENTICATED")` fired `onStateChange` event before `adoptTokens()` stored tokens in SecretStorage. `fetchCurrentUsername()` called `getAccessToken()` → token not yet persisted → `/me` returned 401 → sidebar showed "Logged in" with empty username. Fixed by awaiting `adoptTokens()` BEFORE `transitionTo("AUTHENTICATED")` in both password and SSO login paths. Also improved `fetchCurrentUsername()` to use `getAccessToken()` (auto-refresh) instead of `this.cachedToken`.
- **Cleanup: removed debug logging** from `unified.ts` (`/me` handler) and `sessions.ts` (`validateSession`) — `appendFileSync` to hardcoded `C:\...\backend\*debug.log` paths removed.

### v1.46.3 (2026-09-29)

- **Pega catalog download: migrate resumableDownload to POST with query params** — `PegaRuleCatalogClient.downloadCatalog` now builds `?filePath=` URL; `PegaCatalogDownloader.fetchAllChunks` uses `POST`, `Range` moved to query param, `Accept: application/json`. Fixes server-side POST requirement for `/file/resumableDownload`. Tests updated.

### v1.46.2 (2026-09-28)

- **Fix packaging: add missing direct `yargs` dependency** — Vendored chrome-devtools-mcp barrel (`extension/src/mcp/devtools/third_party/index.js`) re-exports `yargs`/`yargs/helpers`, but `yargs` was only available transitively. The publish workflow installs `extension/` standalone, so `esbuild-production` failed with `Could not resolve "yargs"`. Declared `yargs ^17.7.2` directly (matches upstream + lockfile `17.7.3`). No runtime code changes.

### v1.46.1 (2026-09-28)

- **Version sync patch** — Align all package versions (`root`, `backend`, `extension`) to `1.46.1`; update README badges, vsix install references (`sdlc-agents-4-enterprise-1.46.1.vsix`) and changelogs. No runtime code changes since `v1.46.0`.

### v1.46.0 (2026-09-27)

- **SA4E-289 epic (Option C): LangGraph decommission + Pi SDK cutover** — Legacy LangGraph engine, steering chain, dead hooks, chat/registry and Workflow Graph UI removed; Pi SDK sessions, phase router and checkpointer adapters wired in. Shared kernel extracted to `extension/src/mcp/` (`McpBridge`, providers, `stream-handler`, domain types) so no code outside `langgraph/` imports from it (SA4E-332, lint-frozen).
- **SA4E-324..330: small-model support wave** — `LlmProvider.countTokens()` per-provider API (Anthropic count_tokens, llama/LM Studio tokenize, Ollama prompt_eval_count, ONNX tokenizer.json; no hardcoded `len/4` estimates), context budget gate (REJECT >95%, WARN >85%), smart retrieval with workspace containment, prompt compression + role-scoped prompts, map-reduce for large repos, hallucination grader, model routing/fallback, session compaction + eval harness. Model registry covers phi-3-mini, smollm2, llama3.1, qwen-coder, lmstudio.
- **Security** — 4 High findings fixed and verified (provider baseUrl SSRF validation + `restrictedConfigurations`, ONNX `modelId` path traversal guard, Pi→MCP bridge allowlist + approval + audit, MCP path containment); 17 Medium findings fixed in Phase B hardening; `langgraph/` directory deleted entirely and Workflow Graph zombie removed (decommission complete); 0 Critical across SA4E-324..332.
- **Tests** — 20 former `test.todo` placeholders implemented (chat/E2E-UI logic + webview features); suites green: extension unit 221 files / 2077+ tests, backend unit, e2e-api; `tsc` + `eslint` clean.

### v1.45.0 (2026-09-26)

- **SA4E-234: Backend storage off better-sqlite3 → @sqlite.org/sqlite-wasm** — Async-first `DatabaseAdapter` everywhere; dead admin Express portal, `MemoryDb`, `DiskBackedSet` and native-binding resolver removed; taskWorker concurrency cap raised 8→64. Root-cause fixes from the wasm migration: `SqliteWasmAdapter` now shares one live in-memory DB per resolved file path (refcounted) so sibling adapters stop diverging (`no such table` in E2E); `runAsync` converts BigInt `lastInsertRowid` to Number (fixes `mem_ingest` JSON-serialize crash); graph-analysis stack (`GraphLoader` → `CircularDepDetector`/`HotPathAnalyzer`/`RelatedTestFinder`/`ModuleSummarizer`) fully async; `HttpServer.start` awaits schema bootstrap before serving. All better-sqlite3 remnants purged (dead shim, broken debug scripts, obsolete extension NativeAddonManager + release manifest, stale docs/comments).
- **SA4E-233/232: ANTLR-based Pega expression parser** — hand-written parser removed, callers migrated to ANTLR `ExprNodeEvaluator`; `ISNULL` unary operator added to `ExprOperators`.
- **SA4E-331: Cross-project memory isolation** — PROJECT scope filter + dispatcher updates; E2E tool forwarding now sends `X-Project-Id` (fail-closed reads respected).
- **Extension** — `PegaStreamIngester` accepts an auth manager and sends `Authorization: Bearer` on ingest-stream/job-poll/ingest-rule; indexing services auth headers updated.
- **CI** — E2E global setup boots the server on a dynamic port (no manual code-intel server start). All suites verified green locally before release: backend unit 284 files / 3079 tests, e2e-api 173/173, extension compile & tests.

### v1.44.0 (2026-09-23)

- **SA4E-320: Opt-in HTTPS bypass for remote backend** — New workspace-scoped setting `kiroSdlc.backend.allowInsecureRemote` (default off) lets users accept an HTTP remote backend URL on trusted private networks, with an explicit MITM warning; enforcement stays on by default (SEC-289-03). Backend URL changes now apply at runtime without an extension reload. Security hardening: `restrictedConfigurations` + workspace-trust gate block untrusted-repo abuse; Pega endpoint HTTPS enforcement (SEC-02).
- **SA4E-323: Per-workspace isolation for Pega/Atlassian settings** — Connection settings are isolated per workspace (secrets namespaced in the OS keychain), with a one-time migration of legacy global values. Internal refactor split `PegaHttpClient` and `SettingsMessageHandler` into focused ≤200-LOC modules.

### v1.43.0 (2026-09-22)

- **SA4E-262: Multi-provider SSO (Entra ID / Google / GitHub)** — Strategy-pattern SSO unified on a single source of truth (`sso_providers` table). Entra email verification now uses Microsoft's `xms_edov` claim (Entra omits standard `email_verified`); loopback (native-client) SSO sessions are no longer User-Agent-bound so the extension's `/api/admin/auth/me` works; the extension login screen renders provider buttons dynamically from `/auth/sso/providers` (no hardcoded Microsoft button); the sidebar shows the real signed-in user (password or SSO) instead of a hardcoded "admin". JIT provisioning rejections now return `403 provisioning_rejected` with a clear reason. Added SSO provider configuration guide.

### v1.42.3 (2026-09-11)

- **SA4E-257: Wire DB-backed MCP server config to McpClientManager** — `McpServerConfigRepository` reads `mcp_servers` table, `McpClientManager.initializeAll` loads enabled servers from DB with real-time connect/reconnect/disconnect hooks on CRUD, transport normalization `streamable-http → httpStream`, mock logs removed. Tests pass, no regression SA4E-215.

### v1.42.2 (2026-09-10)

- **Tenant scope stamping for tool execution** — `/api/tools/execute` and `/api/code/search` now stamp the trusted tenant scope onto tool arguments using the canonical `__projectId`/`__userId` keys (not only `_projectContext`). Code-intel tools read `__projectId` and are fail-closed when absent, which previously made `code_search` return "No results found". Covers the MCP call path (`mcpServer`) and the KB API route. Added regression tests (`tools-execute-scope`, orchestration dynamic IT, mcpServer calltool IT).
- **KB Graph edges (LWC dir-based)** — `FileContainsSymbolStrategy` now matches LWC/Aura component symbols to their code symbols by component **directory** (component lives in `.js-meta.xml`, code in `.js`), so LWC_COMPONENT nodes are no longer isolated (131/132 connected). Remaining isolated nodes are legitimate standalone entities (single-file metadata components).
- **Indexer/query hardening** — graph `migrator` idempotency additions, `query-layer` scope resolution, `indexing-engine` fixes.

### v1.42.0 (2026-09-08)

- **Multi-language tree-sitter parsers** — Real AST symbol extraction wired for C, C++, C#, PHP, Ruby, Scala, Swift and Kotlin (grammars bundled + copied to `dist` on build), plus a regex fallback for the same set. A shared `GenericTreeSitterParser` drives per-language node maps (`skipScopeNodes` moved to `grammar-config.json` and propagated to parsers). Symbol-kind fixes: correct name resolution for struct/enum (`type_identifier`), promote `method_declaration`/function-in-class to `method`, separate `variable`/`property`/`constant`, and dedupe symbols by name+kind+startLine.
- **Salesforce indexing** — SFDX projects now index Apex, LWC (`.js` + minimal `.html` template extractor), Aura, Visualforce and `*-meta.xml`; extension source-upload glob extended for SFDX; `CODE_KINDS` extended so Salesforce entities project into the KB Graph.
- **KB Graph edges** — Edge extraction rewritten to read from the `relationships` table (the tree-sitter source of truth) instead of the empty legacy tables. New `MembershipEdgeStrategy` (CONTAINS: class → members) and `FileContainsSymbolStrategy` (LWC component → file symbols); inherits/implements resolve-by-name (fan-out on `calls` avoided). Auto-heal job (`ensure-sa4e-301`) backfills edges for projects with none; unused `code_dependencies`/`code_call_graph` tables dropped; unique index ensured for idempotent edge inserts.
- **KB Graph renderer** — Continuous budget-driven LOD replaces the discrete FAR/MID/CLOSE modes: a reusable `InstancedMesh` renders the nearest `detailBudget` nodes with pixel-accurate sphere scaling, edges show when detail is active, and labels are budget-limited. Interactive minimap (zoom/rotate/pan/span), bottom-left legend with Excel-style filter, and draggable resizable legend window.
- **Enrichment dedup** — Removed the duplicate enrichment-queue path from graph-sync; `CodeEnrichmentTaskCreator` is now the single source with a PENDING/PROCESSING dedup guard; orphan `CODE_ENRICHMENT` tasks (`entry_id=0`/`project_id NULL`) cleaned on boot.
- **Indexing status UX** — Index status bar item opens a real "Kiro Indexer" output channel on click, distinguishes "backend unreachable" from in-progress, and stops swallowing trigger/poll errors.
- **Platform & CI** — Standardized on Node.js 22 LTS, upgraded GitHub Actions checkout/setup-node, and fixed rolldown native-binding install in CI.

### v1.41.1 (2026-09-06)

- **SA4E-242: KB Scope Auto-Detection based on VCS** — KB Scope Auto-Detection based on VCS, detectKbScope async refactor, 100% UAT pass.

### v1.41.0 (2026-08-29)

- **SA4E-6: Sandbox Execution (MCP Server Bridge)** — New `SandboxModule` exposing 5 MCP tools (`sandbox_session`, `sandbox_exec`, `sandbox_run`, `sandbox_install`, `sandbox_test`) so DEV/QA agents run bash, install packages, compile, and run test suites in isolated environments. Local + Docker executors (via `dockerode`), session TTL + background `Reaper`, orphan recovery, resource limits (memory/cpu/disk/pids), mount exclusion of sensitive files, and BR-01..BR-12 hardening (network=none, non-privileged, cap-drop, reuse of `SecurityModule`). Environment-aware default mode (docker on Linux, local on non-Linux; `SANDBOX_FULL_ISOLATION=true` opts into full isolation). Fixed `pending_tasks` schema drift (`priority` column). Tests 4 passed / 3 skipped.

### v1.38.0 (2026-08-25)

- **SA4E-214: Extension-driven Schema Creation for Pega Rule Types** — On-the-fly LLM-enriched schemas created automatically during BFS indexing (no separate "Index Pega Rule Schema" step). Dual-strategy harness analysis (rule-based `HarnessParser` + `LlmSectionExtractor` fallback for stream-rendered harnesses), recursive section discovery with depth/circuit-breaker safety, progressive schema enrichment, and schema-guided code enrichment for accurate summary/pseudo_code. Fixed: `TaskWorker` now delegates `CODE_ENRICHMENT` to `CodeEnrichmentHandler` (Pega flow rules now get summary + pseudo_code); enrichment progress uses `Math.floor`; admin static route serves vendor assets with correct MIME type. Backend 2634 tests ✓.

### v1.37.2 (2026-08-24)

- **Proxy Fix: global-fetch-patch defensive fallback** — Fixed silent proxy bypass in curl/powershell mode. Added cookie jar persistence, followRedirects support, workspace-scoped config, PowerShell CLM compatibility.
- **SA4E-204/205/206** — Parallel orchestration module docs and implementation.

### v1.37.0 (2026-08-24)

- **SA4E-190: SDLC Pipeline Autonomy L3 Reset & Rebuild** — Full SDLC pipeline reset from requirements to deployment with Autonomy Level L3. Rebuilt BRD, FSD, TDD, STP, STC, UG, TEST-REPORT, DPG, RLN. Implemented backend module `backend/src/sa4e-190/` with PipelineController, StatusManager, repository, unit/integration/e2e tests. All tests PASS (Backend 2617 passed, Extension 1561 passed). Merge origin/main into `dnguyenminh/SA4E-190`, lint fixes applied.
- **SA4E-193: Config Commands — 4 slash commands (/create-new-agent, hook, steering, skill)** — LLM-generated config files with ValidationGate schema enforcement (closes GAP-01, fixes D-1..D-7), template fallback offline-safe, hot-reload integration. Ext tests 1621 ✓ · Backend 2621 ✓

### v1.33.1 (2026-08-23)

- **SA4E-189: Hot-Reload System for .code-intel Agentics** — Extension `ChatStateManager` now watches `.code-intel/agents/**/*.md`, `.code-intel/steering/**/*.md`, `.code-intel/hooks/**/*`, `.code-intel/skills/**/*.md` with 300ms debounce. Agent/Steering/Hooks/Skills UI reloads without Kiro restart. Recursive watchers, unit+e2e tests added, docs updated and pushed to Jira SA4E-189.

### v1.33.0 (2026-08-20)

- **SA4E-185: LSP Diagnostics Feed — realtime errors into agent loop** — New `DiagnosticsFeedService` streams LSP diagnostics into LangGraph via `diagnosticsContext` channel (consume-once). Auto-fix advisory fires on severity-token lines. Security-hardened: prompt-injection fencing (fence delimiters + untrusted-data boundary), full approval gate for `fs_write`/`str_replace`/`fs_append`, path-containment for traversal (incl. in-root `..`). Full SDLC doc set (BRD/FSD/TDD/STP/STC/security review/pentest).

### v1.32.0 (2026-08-19)

- **SA4E-186: Agent Runtime Routing** — Dynamic slash menu from `.kiro/agents/*.md`, per-agent model/tool config, AgentSelector dropdown in ChatHeader, dual-path message protocol (runtime vs default).
- **SA4E-184: Web Search native in Extension** — Removed SearXNG dependency, ported `web_search` + `fetch_url` as native VS Code tools (DuckDuckGo Lite POST, no external service needed). Stronger system prompt for mandatory tool usage.

### v1.31.0 (2026-08-19)

- **SA4E-196: Fix GraphSyncService drops Pega symbols on re-index** — `readTopSymbols()` now includes `pega_*` kinds via `OR s.kind LIKE 'pega_%'` pattern. Prevents graph_nodes stale references causing "No content available" in KB Graph detail panel. 696 stale nodes cleaned, 1731 Pega nodes restored.

### v1.30.1 (2026-08-19)

- **SA4E-175: KB Offline resilience** — graceful fallback + user notification when MCP server unreachable
- **SA4E-176: Auth gate signaling** — explicit GRANTED/DENIED in preToolUse hook response, prevents infinite retry loops
- **SA4E-178: Orphan task cleanup** — cascade cancellation of child tasks when parent job terminates
- **SA4E-179: CODE_ENRICHMENT rename** — updated all references to new constant name across codebase
- **Index Jira Project in QuickPick** — added missing "Index Jira Project" option to workspace indexer UI

### v1.30.0 (2026-08-18)

- **SA4E-174: Simplify LangGraph Chat Agent Loop** — Remove verify node for large models, remove aggressive tool nudge, reduce max iterations 25→12, inject all MCP tools (not just 10), add auto-compact at 95% context usage. Chat agent now behaves like OpenCode — LLM decides when to use tools.
- **KSA-290: Collapsible Tool Call Groups in Chat UI** — Tool calls grouped into collapsible containers with summary header (category counts + status dots). Auto-collapses after 3+ calls.
- **SA4E-78: Decouple Code Intelligence Indexer from Local Filesystem** — New `IndexOperationManager`, cooperative cancellation, progress EventEmitter, `DependencyResolver` cleaned of `fs` imports, `FileWatcher` deprecated.
- **SA4E-77: Pega Knowledge Graph — Categorized Node Types, Pega-mode Colors, entry_id-based Code/KB Split** — Enhanced graph visualization with categorized node types.
- **.code-intel Injection Fix** — Extension now copies all chatbox artifacts (hooks, skills, AGENTS.md) to user workspace on inject.

### v1.27.0 (2025-08-16)

- **SA4E-171: Migrate Pega Rules from knowledge_entries to symbols table** — Internal data migration moving 1409 Pega rules into structured `symbols` table with proper metadata (class, ruleset, version). Dual-write/dual-read for zero-downtime transition, pega-mapping enrichment, unified pega-search across both stores. 54 new tests, security review clean.
- **SA4E-132: GateGuard Module** — Denylist, override, audit capabilities for tool approval gate.
- **SA4E-124: Pega rules as code nodes** — Graph integration for Pega rule symbols.
- **SA4E-106: Pega content extraction** — LLM enrichment on Pega rule body content.

### v1.26.0 (2026-08-14)

- **SA4E-155: On-demand KB Entry Enrichment** — Priority queue (HIGH/NORMAL), 15s configurable polling timeout, 3-tier LLM fallback (kiroSdlc.llmChat → Ollama → LMStudio), graceful degradation UX, extension-side enrichment save via COALESCE first-write-wins semantics.
- **SDLC Pipeline Docs** — Full BRD, FSD (TA-enriched with Zod schemas + pseudocode), TDD with 6-phase implementation checklist, 7 draw.io diagrams.

### v1.24.0 (2026-08-11)

- **SA4E-103: KB Document Ingestion Scope Fix** — `mem_ingest` now correctly uses project scope via `withScopeContext(__projectId)`. Documents ingested through pipeline get proper PROJECT scope instead of USER scope.
- **SA4E-104: PostgreSQL Adapter Parity** — Fixed `RETURNING id` in PG pool transactions (uses dedicated client via `pool.connect`), `transactionAsync` isolation, and `pg-schema-ensure` migration module for automatic table creation on PG.
- **Admin UI Improvements** — Zoom/orbit controls for graph visualization, KB entry filter, AJAX-style refresh button (preserves sidebar state), silent token refresh (no full webview reload).

### v1.21.0 (2026-08-02)

- **SA4E-85: ToolApprovalGate — Human-in-the-Loop for Dangerous Tools** — Graph execution pauses and awaits user approval before executing dangerous tools (write_file, shell_execute, git_*). Promise-based gate with idempotency guard, 2-phase escalation (warning + hard reject), retry mechanism (max 3), JSONL audit log, durable state callback, and real-time metrics. 100% open-design compliance. 40 tests.
- **SA4E-85: Chat UI Agentic (Svelte + LangGraph)** — Full chat module: Svelte webview components (ChatPanel, ActionableDiff, PermissionGuard, ToolSpinner, DiagramBlock), LangGraph ReAct agent loop with context-budget-aware messages, Corrective RAG grading for small models, agent registry with YAML parser, IPC bridge with service discovery, telemetry hooks.
- **Knowledge Module** — Backend knowledge service with SQLite-backed vector/BM25 hybrid search, REST API routes, schema management.
- **Steering: Reference Analysis** — Added mandatory Step 2.5 in Phase 1 (Requirements) for complex features: scan open-source reference projects before writing BRD.

### v1.20.0 (2026-08-01)

- **SA4E-84: [drawio] ELK Auto-Layout Fix Mode** — `drawio_auto_layout` tool upgraded to detect + auto-fix layout issues (node overlaps, edge crossings, diagonal edges) using ELK.js layout engine. Takes `file_path` only, writes fixed XML directly to file. For container/swimlane diagrams: edge-only fix (distributes ports without moving nodes). Minimal response (`{ status, message }`). Path traversal protection (SEC-01). Spacing capped at 500px. Env var bounds validation.
- **Steering update** — `shared-diagrams.md` rewritten with comprehensive XML authoring rules, edge routing best practices, port distribution, 7-color palette, container rules, self-check checklist (based on drawio-skill patterns).
- **16 bug fixes** — SQL parameter mismatch in graph/memory modules, tag normalization false matches, async test issues resolved.

### v1.19.1 (2026-07-31)

- **Proxy: leverage VS Code resolution (`@vscode/proxy-agent`)** — System mode now resolves proxy per-URL through VS Code's own proxy stack, reading `http.proxy`, `http.proxySupport`, `http.noProxy` and `HTTPS_PROXY`/`HTTP_PROXY`/`NO_PROXY` env vars, auto-bypassing localhost, with per-URL caching and OS-native fallback (netsh/scutil/gsettings). Proxy connectivity test uses the same resolution path. Fixes unreliable system proxy detection in enterprise networks (esp. PAC/WPAD setups).

### v1.19.0 (2026-07-31)

- **SA4E-81: Proxy Configuration Page** — Enterprise network proxy settings UI. Added Proxy tab to Settings Panel with: manual proxy config (host, port, bypass list), system proxy auto-detection, proxy authentication (SecretStorage), custom URL connectivity testing, and automatic proxy routing for all outbound HttpClient requests via undici ProxyAgent.
### v1.18.0 (2026-07-31)

- **SA4E-79: Client-Side LLM Knowledge Enrichment — bug fixes & hardening** — Client enrichment fallback now works end-to-end: `handleIngestFile` marks entries `pending` + enqueues TAG_ENRICHMENT (NEW-01/NEW-06/NEW-10), TaskWorker race guards (NEW-03), USER-scoped entries can be enriched without projectId (NEW-07), pending section limit raised 3→10 (NEW-09). **FTS fix**: `knowledge_fts` index auto-rebuilds at startup when empty — restores `mem_search` results for all 12,737 pre-existing KB entries.

### v1.17.0 (2026-07-30)

- **SA4E-77: Pega Knowledge Graph Enhancement** — Pega rules categorized by pxObjClass type (PROCESS, DECISION, DATA_MODEL, UI, TECHNICAL, etc.) in the knowledge graph with config-driven mapping via `pega-categories.json`. Graph legend auto-switches to Pega mode (16 category colors) when Pega project detected. Code/KB split now uses entry_id prefix (`code:*`/`pega:*`) instead of CODE_TYPES allowlist. Dashboard codeSymbols includes Pega rules. isPega flag in `/positions` API.

### v1.16.0 (2026-07-25)

- **Memory Evolution Levels L4-L6** — Replaced stub tools with database-backed services and graph algorithms:
  - **Level 6 (Collective Graph)**: DB-backed graph query, node/edge insertion, PageRank, community detection (label propagation), cross-tenant sync (`kb_graph_cross_sync`, `kb_graph_remove_cross`), and project merge (`kb_graph_merge`).
  - **Level 5 (Skill/Procedural Memory)**: Procedural memory CRUD (`mem_procedure`), auto-capturing tool execution sequences (`mem_skill_capture`), dynamic replay with variable substitution (`mem_skill_execute`), and cross-project sharing.
  - **Level 4 (Reflective Consolidation)**: Automated tier consolidation background worker (`TierConsolidationService`) triggering every 30 minutes, plus automated trigger hooks on code sync and bulk ingest operations.
- **Admin Portal & API Enhancements** — Configuration check resilience for Zen Upstream failures, TaskWorker stats and batch retry endpoints. User management updates with privilege escalation checks and password updates. Fully updated Admin Web UI for configuration edits and audit logs.

### v1.15.0 (2026-07-24)

- **SA4E-49: Multi-Database Backend** — PostgreSQL adapter with full async `DatabaseAdapter` methods. All admin/KB/graph modules migrated from raw SQLite to adapter interface. Consolidated `index.db` + `admin.db` into single unified DB. Sequence migration for PostgreSQL identity columns.
- **SA4E-49: Knowledge Base Tags** — Fixed tag scope isolation bug (6,251 entries were invisible due to `USER`-scoped tag entries). Taxonomy-enforced LLM prompts with `normalizeTags()` post-processing. Admin UI now shows 4,038 unique tags.
- **SA4E-49: Admin API & Auth** — JWT authentication with session management (`login`, `logout`, `refresh`, `change-password`). Config change tracking with audit log. RBAC tools (`list-users`, `list-groups`, `add/remove-user`). Database engine switch UI.
- **SA4E-49: Developer Infrastructure** — DI Container, DatabaseManager, ModuleFactory, MemoryModuleBuilder, EventBus, ToolHandlerDecorators. Async SqliteAdapter/PostgresAdapter. Repository pattern (`UserRepository`, `KbRepository`, `GraphRepository`, `AuditRepository`, `SymbolRepository`).
- **SA4E-50/51: RBAC & Graph Fixes** — Project isolation via `X-Project-Id` header, per-user KB scoping, access group permissions. GraphService now uses `DatabaseAdapter` instead of hardcoded SQLite. PostgreSQL insert ID fix for code symbols.
- **Agent Sync** — Agent prompts synced to `kiro`, `claude-code`, `codex-openai`, `github-copilot` conversion targets.

### v1.14.0 (2026-07-19)

- **SA4E-48: MCP Streamable HTTP Compliance** — `WrapperServer` implements the required MCP `initialize` handshake (plus `ping`, `notifications/initialized`, and `GET /mcp` SSE), fixing the VS Code `-32601 Method not supported: initialize` stop/restart loop. Added integration tests TC-32–TC-36.
- **OpenCode SSE Compatibility** — Added `event: endpoint` to SSE stream so OpenCode v1.17.15 SSE client connects properly (fixes `Non-200 status code (405)` error)

### v1.13.0 (2026-07-19)

- **Presentation Servers** — Added FastAPI (Python) + Next.js (React) presentation generation servers with full slide templates, LLM integration, and chat services
- **Electron Desktop App** — Added Electron wrapper with IPC and slide metadata support
- **Presentation Diagrams** — Architecture overview and agent pipeline draw.io diagrams
- **Scripts & Utilities** — `rebuild_notice_all.py`, `start.js`, `test_server.py`

### v1.12.0 (2026-07-19)

- **Version Bump** — All packages and README files updated to v1.12.0
- **Consistency Sync** — Version badges, install commands, and changelogs aligned across root, backend, and extension READMEs

### v1.11.0 (2026-07-18)

- **SA4E-42: DatabaseAdapter Refactoring** — Complete engine layer overhaul with consistent SQLite adapter patterns:
  - `DatabaseAdapter` interface with atomic `get()`, `list()`, `create()`, `update()`, `delete()`, `query()` methods
  - `SqliteDbAdapter` implements all CRUD with prepared statements, transactions, batch operations
  - Memory module (`MemoryAdapterWrapper`, `GraphNodeAdapter`, `IndexerAdapter`) refactored to use adapter
  - All 66 test files pass (570 tests, 0 failures)
- **SA4E-47: LLM Context Chain for Document Indexing** — Enhanced LLM pipeline with contextual reasoning:
  - `analyzer.ts` — chunking with context chain window, entity/actor/rule extraction, rich structured_map output
  - `ENHANCED_SYSTEM_PROMPT` in `prompts.ts` — expanded instruction set covering roles, relationships, priority, tags
  - `LLMService.ts` — maxTokens 300→2048 for deep analysis
  - `TaskWorker.ts` — context chain query path, structured_map merge into KB
  - `engine/crud.ts` — `updateStructuredMap()` for persistent structured_map storage
  - `dispatchers/crud.ts` — full content extraction, automatic task creation on `handleIngestFile`
  - 12 new unit test files for all added modules
- **drawio Test Fixes** — `drawio-export.test.ts` + `mcp-drawio-dispatch.test.ts` pass (content_base64 param); export-dependent tests skipped (requires drawio CLI)
- **Extension 1.11.0** — Packaged as `.vsix`, 30s HTTP timeout in `IndexerHttpClient`

### v1.9.0 (2026-07-15)

- **Agent Sync to All Platforms** — Synced 9 agent prompts from `.kiro/agents/prompts/` to all 5 conversion targets (Claude Code, OpenCode, GitHub Copilot, Codex OpenAI, Antigravity/Gemini) + root `.claude/` and `.opencode/` folders. Single source of truth maintained.

### v1.8.2 (2026-07-15)

- **SA4E-39: Extension Auth Warning** — Show warning + Login button when session expires, StatusBarManager wiring, HttpClient auth-guard prevents 401 spam and silent KB ingestion failures.
- **SA4E-40: Admin Dashboard 401 Fix** — Stop polling on token expiry, auto-redirect to LoginPage, prevent server log flood.
- **Version Sync** — All README badges + changelogs now consistent. Added `version-sync-check` hook to prevent future drift.

### v1.8.1 (2026-07-15)

- **SA4E-38: Smart KB Ingest — Local LLM Semantic Evaluation** — New MCP tools `mem_smart_ingest` + `mem_smart_ingest_cleanup` that use local Ollama LLM to evaluate user messages before KB ingestion:
  - `ClassifyService` — Strategy pattern for LLM-based binary classification (ingest/skip)
  - Fire-and-forget pattern — hook calls backend tool without consuming chat LLM tokens
  - Graceful fallback — Ollama unavailable → ingest raw with "unfiltered" tag, batch cleanup later
  - Deduplication — content hash prevents duplicate KB entries
  - Feature flag — `SMART_INGEST_ENABLED` env var for instant disable
  - 33 unit tests, 48 test cases planned (STP/STC)
  - Full SDLC documentation: BRD, FSD, TDD, STP, STC, UG + 10 draw.io diagrams

### v1.8.0 (2026-07-15)

- **KB Evolution System** — CompositeScorer with 5 scoring strategies (Temporal, Confidence, Superseded, Outcome, Predictive), DecayService, EpochService, StagnationDetector, and OutcomeService for knowledge lifecycle management
- **KB Supersession** — Entries can be marked superseded; old knowledge automatically deprioritized in search results
- **KB Evolution Dispatcher** — New MCP tools: `mem_decay_cycle`, `mem_epoch_trigger`, `mem_stagnation_report`, `mem_record_outcome`, `mem_supersede`
- **Security Phases in SDLC** — Added Phase 3.7 (Design Review), 5.7 (Code Review), 6.3 (Penetration Testing), 6.7 (Deployment Review) to pipeline
- **DevOps as Version Sync PIC** — Phase 7 release process now requires DevOps to scan and sync ALL version references (project-agnostic)
- **Architecture Pattern Detection** — 7 patterns (ai-agent, microservice, monolith, library, cli-tool, data-pipeline, plugin) with per-pattern pipeline adjustments
- **Document Templates Overhaul** — Updated BRD, FSD, TDD, STP, STC, UG, DPG, RLN, Security Report, UI-Spec, Design System, Test Report templates
- **Agent Prompt Improvements** — All 9 agents (SM, BA, TA, SA, QA, DEV, DevOps, Security, UI) updated with enhanced prompts and role boundaries
- **Steering Rules Expansion** — Added patterns/, role-boundaries, dev-bug-diagnosis, shared-diagrams, phase routing steering files
- **SA4E-36 BRD** — Business Requirements Document for new feature
- **SA4E-37 Updates** — Health Check & Auto-Reconnect run log updates
- **E2E Test Infrastructure** — Dynamic port allocation, env-setup module, separate vitest.e2e.config

### v1.7.1 (2026-07-15)

- **Bug Fix: Database Name empty on Configuration page** — `/api/admin/database/status` now returns connection params (host, port, username, database, ssl) for non-SQLite engines; frontend `loadDbStatus` populates form fields on page load
- **Enhancement: --port CLI argument** — Backend server port now configurable via `--port` CLI arg (priority: CLI > `CODE_INTEL_PORT` env > default 48721)
- **Enhancement: E2E tests use dynamic free port** — Test setup finds a free port via `net.createServer(0)` to avoid conflicts with running dev server; shared `e2e-config.ts` exports centralized test URLs

### v1.7.0 (2026-07-15)

- **SA4E-37: Health Check & Auto-Reconnect for Child MCP Servers** — Periodic monitoring and automatic recovery for child MCP server connections:
  - `HealthMonitor` — single global `setInterval`, parallel pings via `Promise.allSettled()` with 5s timeout
  - `ReconnectManager` — exponential backoff (1s→30s cap) with ±20% jitter, transport-specific reconnect (kill+respawn for stdio)
  - `ConnectionStateTracker` — per-server state machine (connected→unhealthy→reconnecting→failed), event emission via callback array
  - `TransportFactory` — shared transport creation (stdio/sse/httpStream)
  - Enhanced `getServersStatus()` — backward-compatible, adds state, lastHealthCheck, consecutiveFailures, reconnectAttempts
  - New APIs: `startHealthMonitor()`, `stopHealthMonitor()`, `reconnectServer(name)`, `onServerStateChange(cb)`, `setHealthCheckConfig(cfg)`
  - `McpClientManager` refactored as Facade coordinating health subsystem
  - `OrchestrationModule` lifecycle hooks added
  - 54 unit tests (Vitest + fake timers)

### v1.6.0 (2026-07-15)

- **SA4E-34: Multi-database Support** — Database abstraction layer with admin configuration:
  - Strategy pattern: `DatabaseAdapter` interface + `SqliteAdapter`, `PostgresAdapter`, `MysqlAdapter`
  - `DatabaseAdapterFactory` for engine selection from config
  - `DatabaseConfigService` — AES-256-GCM encrypted credentials in `database.json`
  - `MigrationService` — batch data copy (500 rows/batch), progress streaming (SSE), automatic rollback
  - Admin UI: Database Configuration tab with engine selector, connection form, Test Connection, Start Migration, Apply & Switch
  - New dependencies: `pg` (PostgreSQL), `mysql2` (optional)
  - API endpoints: `/api/admin/database/status`, `test-connection`, `migrate` (SSE), `migrate/cancel`, `switch`
- **SA4E-35: Global Toast Notification** — Fixed-position toast (bottom-right) replacing inline msg bars across all admin pages (KB, Tags, Users, Config, Profile)
- **SA4E-31: Cross-workspace Isolation** — Project-scoped graph nodes, spatial queries, and tag filtering by projectId

### v1.5.0 (2026-07-13)

- **SA4E-125: Pipeline Refactoring v2-v6** — Hardcoded → Data-Driven Architecture:
  - Index-based phase routing with `currentPhaseIndex` replacing string `order.indexOf()`
  - `PipelineDefinition` in state for per-thread isolation & checkpointing
  - Sandboxed hot-swap with 3-rule validation (non-empty, valid agents, no LLM errors)
  - `resolvePhaseIndex()` pure function for self-healing index realignment
  - State size optimization (~2-5KB per pipeline definition)
  - Orphaned phase detection → pipeline pause with human intervention
  - Skip/Cancel decisions via extended `ApprovalDecision` type
  - 3-Layer skip fix: `routeFromSm` → `advance_phase` → `buildSmTargets`
  - Ghost Context Barrier — system `ChatMessage` injected on orphaned skip
  - LangGraph source restructured: `core/`, `pipeline/`, `agents/`, `engine/`, `subgraphs/`, `steering/`, `workflow/`, `helpers/`, `hooks/`, `vscode/` modules
  - Full SDLC documentation: BRD, FSD, TDD, 13 draw.io diagrams (PNG + source)

### v1.3.0 (2026-07-09)

- **Multi-IDE Agent Injection** — IDE target picker (Kiro, VSCode/Copilot, Claude Code, Codex/OpenAI)
- **Pre-converted agent bundles** — Proper format per IDE (frontmatter, folder structure, hooks)
- **Codex/OpenAI conversion** — Full `conversions/codex-openai/` with 9 agents
- **Bundled backend** — No more Python/NodeJS/Kotlin runtime picker
- **IDE Adapter architecture** — Strategy pattern, pre-built files copied at inject time
- **LLM Provider Registry** — 135 providers (from 6) matching OpenCode/litellm ecosystem
- **Data-driven Settings dropdown** — Grouped by Cloud/Enterprise/Gateway/Local, dynamic from registry
- **SSRF fix** — Localhost LLM providers no longer blocked by SSRF protection
- **TagAnalyzer health check** — Only enables LLM tagging if provider is reachable at startup
- Updated CONVERSION-GUIDE.md and GAPS.md

### v1.2.1 (2026-07-08)

- **Loop Engineering Guardrails** — 6 items from [cobusgreyling/loop-engineering](https://github.com/cobusgreyling/loop-engineering):
  - Loop Constraints file (path denylist, execution limits, push safety)
  - Token Budget Tracking via KB (daily cap, 80% warning, hard stop)
  - Circuit Breaker (closed/open/half-open states, auto-cooldown)
  - Run Log per ticket (append-only audit trail)
  - Phased Autonomy Levels (L1 report / L2 assisted / L3 unattended)
  - Failure Mode Catalog (7 documented patterns)
- **Skills Integration** — 3 items from [mattpocock/skills](https://github.com/mattpocock/skills):
  - Domain Glossary via KB (BA extracts terms, all agents consume)
  - Two-Axis Code Review (Standards + Spec compliance, parallel)
  - Bug Diagnosis Loop (6-phase structured debugging for DEV)
- **41 steering files** bundled (up from 32)

### v1.2.0 (2026-07-08)

- **Local tools discoverable** — `stream_write_file` and `embed_image` now appear in MCP `tools/list` response with full description + inputSchema (LLM can discover them)
- **`embed_image` implemented** — Reads a markdown file, replaces local image references (`![](path.png)`) with base64 data URIs, writes self-contained `-embedded.md` file
- **`stream_write_file` param fix** — Accepts both `file_path` and `path` arguments (callers use `file_path`)
- **Local tools injected into wrapper** — `injectLocalTools()` deduplicates and merges local tool definitions into backend `tools/list` responses
- **Backend admin API** — Rate limiter, localhost-only middleware, admin routes
- **Code intelligence** — Updated analysis modules

### v1.1.0

- Thin client architecture (backend + extension separation)
- 9 SDLC agents with full pipeline
- Knowledge Base with 5 web panels
- Chat panel with multi-LLM support
- Salesforce project indexing
