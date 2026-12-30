<p align="center">
  <img src="resources/icon.png" alt="SDLC Agents 4 Enterprise" width="128" height="128">
</p>

<h1 align="center">SDLC Agents 4 Enterprise</h1>

<p align="center">
  <strong>Your entire software team — in one extension.</strong><br>
  9 AI agents. Full SDLC pipeline. Knowledge Base UI. Thin client for Code Intelligence backend.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-1.56.2-blue?style=for-the-badge" alt="Version">
  <img src="https://img.shields.io/badge/license-MIT-green?style=for-the-badge" alt="License">
  <img src="https://img.shields.io/badge/agents-9-purple?style=for-the-badge" alt="Agents">
  <img src="https://img.shields.io/badge/KB_Panels-5-orange?style=for-the-badge" alt="KB Panels">
</p>

---

## Prerequisites: Backend Server Required

This extension is a **thin client** — it requires the **Code Intelligence Backend** server running on your machine.

### Setup Steps

1. **Start the backend server** — published on [npm](https://www.npmjs.com/package/sdlc-agent-4-enterprise-server), no source download needed:

```bash
# Run directly with npx (recommended)
npx sdlc-agent-4-enterprise-server

# Or install globally, then run
npm install -g sdlc-agent-4-enterprise-server
sdlc-agent-4-enterprise-server

# Server runs at http://localhost:48721
# Custom port: sdlc-agent-4-enterprise-server --port 9000
```

2. **Install this extension** (`.vsix` file):

```bash
# Build the extension
cd extension
npm ci
npm run esbuild
npx vsce package --no-dependencies

# Install into Kiro
kiro --install-extension sdlc-agents-4-enterprise-1.56.2.vsix

# Or VS Code
code --install-extension sdlc-agents-4-enterprise-1.56.2.vsix
```

3. **Verify connection**: Command Palette → "SDLC Agents: Settings" → Server Settings → Test Connection

> Without the backend server, agent tools, KB panels, and indexing features will not work.

---

## Quick Start

```
1. Ensure backend is running (http://localhost:48721/health → "healthy")
2. Open Command Palette: Ctrl+Shift+P → "SDLC Agents: Inject All Agents"
3. Select target IDE (Kiro, VSCode/Copilot, Claude Code, or Codex/OpenAI)
4. Check sidebar: SDLC AGENTS 4 ENTERPRISE → should show server connected
5. Give a Jira ticket to SM: @sm-agent KSA-14
```

---

## Features

### 9 SDLC Agents

| Agent | Role | What They Do |
|-------|------|-------------|
| SM | Scrum Master | Orchestrates pipeline, manages Jira, enforces quality gates |
| BA | Business Analyst | BRD, FSD, user stories, acceptance criteria |
| TA | Technical Analyst | API contracts, pseudocode, technical enrichment |
| SA | Solution Architect | TDD, architecture decisions, diagrams |
| QA | Quality Assurance | Test plans (STP), test cases (STC), test execution |
| DEV | Developer | Code implementation, user guides |
| DevOps | Deployment | Deployment guides, CI/CD, release notes |
| UI | UI Designer | Wireframes, design specs |
| Security | Security Review | Threat modeling, vulnerability assessment |

### Usage

```
@sm-agent KSA-14              → Full pipeline (SM orchestrates everything)
@ba-agent KSA-14              → Just create BRD + FSD
@sa-agent KSA-14              → Just create TDD
@dev-agent KSA-14             → Implement code from TDD
@qa-agent KSA-14              → Create test plan + cases
```

---

### Knowledge Base UI (5 Panels)

| Panel | Description |
|-------|-------------|
| Dashboard | Health score, metrics, trends, recommendations |
| Graph | 3D force-directed knowledge graph |
| Tags | Tag taxonomy, browse entries by tag |
| Quality | Score distribution, confidence stats |
| Analytics | Search trends, popular queries, knowledge gaps |

Open from sidebar → "Knowledge Base" section, or Command Palette → "KB".

---

### Chat Panel

Built-in chat interface with LLM integration. Supports 135+ providers:

| Category | Examples |
|----------|----------|
| Cloud | Anthropic, OpenAI, Google/Gemini, DeepSeek, Mistral, xAI/Grok, Groq, Together, Fireworks, Cerebras, Cohere, Perplexity... |
| Enterprise | Azure OpenAI, AWS Bedrock, Databricks, SAP AI Core, Snowflake Cortex |
| Gateways | OpenRouter (200+ models), Cloudflare AI, Vercel AI, Kiro Gateway |
| Local | Ollama, LM Studio, llama.cpp, vLLM, ONNX Runtime |

**Shell Execution**: Chat agent can run terminal commands (`npm test`, `git status`, etc.) via `execute_shell` tool. Commands show in "Agent Shell" terminal tab. User approval required for safety — with "Allow all pattern" option to auto-approve recurring commands.

Configure: Command Palette → "SDLC Agents: Settings" → LLM Provider tab.

---

### Code Intelligence

| Feature | Command |
|---------|---------|
| Symbol Search | `SDLC Agents: Symbol Search` |
| Impact Analysis | `SDLC Agents: Impact Analysis` |
| Security Panel | `SDLC Agents: Security Panel` |
| AI Context | `SDLC Agents: Get AI Context for Symbol` |
| Salesforce Index | `SDLC Agents: Index Salesforce Project` |

---

## Commands

| Command | Description |
|---------|-------------|
| `SDLC Agents: Inject All Agents` | Install agents, steering, hooks, templates |
| `SDLC Agents: Inject (Select Components)` | Pick specific components to inject |
| `SDLC Agents: Update Agents` | Update to latest bundled version |
| `SDLC Agents: Show Status` | Check all components + server status |
| `SDLC Agents: Settings` | Open settings panel (LLM + Server) |
| `SDLC Agents: Reconnect to Backend` | Reconnect if connection dropped |
| `SDLC Agents: Disconnect` | Disconnect from backend |
| `SDLC Agents: Index Salesforce Project` | Index SFDX project metadata |
| `SDLC Agents: Symbol Search` | Search symbols across codebase |
| `SDLC Agents: Impact Analysis` | Blast radius for a symbol |
| `SDLC Agents: Open KB in Browser` | Open web dashboard in browser |

---

## Settings

Configure in IDE settings (`Ctrl+,` → search "kiroSdlc") or via Settings panel:

| Setting | Default | Description |
|---------|---------|-------------|
| `kiroSdlc.backend.url` | `http://127.0.0.1:48721` | Backend server URL |
| `kiroSdlc.llmProvider` | `anthropic` | Active LLM provider |
| `kiroSdlc.llmModel` | (auto) | Override model for selected provider |
| `kiroSdlc.enableMcpServer` | `true` | Enable local MCP wrapper on startup |
| `kiroSdlc.mcpServerPort` | `9181` | Local MCP wrapper port |

---

## Architecture (v2.0)

```
┌─────────────────────────────────────────────────┐
│  Extension (thin client)                         │
│  ┌──────────────┐  ┌─────────────────────────┐  │
│  │ Commands     │  │ Webview Panels           │  │
│  │ Chat Panel   │  │ (Graph, Dashboard, etc.) │  │
│  │ Tree View    │  │ Settings, Login          │  │
│  └──────┬───────┘  └──────────┬──────────────┘  │
│         │     HTTP :48721     │                  │
└─────────┼─────────────────────┼──────────────────┘
          │                     │
┌─────────▼─────────────────────▼──────────────────┐
│  Backend Server (separate process)                │
│  - 60+ MCP Tools                                 │
│  - SQLite + ONNX embeddings                      │
│  - Code indexing + AST parsing                   │
│  - Child MCP orchestration                       │
│  - Web admin portal                              │
└───────────────────────────────────────────────────┘
```

**Key difference from v1.x**: The extension no longer bundles its own MCP server. It connects to the standalone backend process via HTTP.

---

## Troubleshooting

### "Test Connection" loading forever

- Ensure backend is running: `curl http://localhost:48721/health`
- Check the URL in Settings matches the actual server address

### Extension shows "disconnected"

- Backend server may have crashed — restart it: `npx sdlc-agent-4-enterprise-server`
- Or reconnect: Command Palette → "SDLC Agents: Reconnect to Backend"

### Panels show blank/empty

- Panels require backend connection
- Verify backend health, then close and reopen the panel

### Agent tools timeout

- Backend must be running and healthy
- Check backend logs for errors: look at the terminal where `sdlc-agent-4-enterprise-server` is running

---

## Salesforce Support

The extension can index SFDX projects:

1. Command Palette → "SDLC Agents: Index Salesforce Project"
2. Extension detects `sfdx-project.json` in workspace
3. Counts and indexes: Apex classes, Triggers, Flows, Custom Objects, LWC components
4. All SF symbols become searchable via code intelligence tools

---

## License

MIT

---

## Changelog

### v1.56.2 (2026-12-31)
- **Harness Fixes — `SA4E-489` (`f855ab63`)** — updated `sm-agent`/`ba-agent`/`ta-agent` delegation specs (and synced `extension/resources/.sdlc-checksums.json`), fixed peer reuse deadlock (`peer-tools-wait.ts`, `spawn-single-setup.ts`, `dispatch-failure.ts`), added discovery synonyms & read-intent boost in `local-discovery-tools.ts`, improved RBAC denial errors (`bridge-denials.ts`), episodic fallback, and doc evidence filtering (`declarative-loop-extension.ts`, `turn-tool-digest.ts`, `adapter-session-turn-host.ts`).
- **Backend / Admin Companion (`0e348327`)** — Admin Migrations Console guards, MCP Edit/Add `argsText` + type-switch + `***` secret preservation, **NVIDIA NIM (`nvidia`)** LLM provider, LLM config API key resolution & security hardening.
- **CI Alignment (`356e7bbe`, `aa91c8c5`)** — aligned 22 extension test suites with `SA4E-487/488/489`, dropped `'ticket'` synonym token from stopword test in `local-discovery-tools.test.ts` → **CI — Build & Test 7/7 PASS (`52833481397`)**.

### v1.56.0 (2026-12-12)
**SA4E-445 — Real-LLM E2E Pre-UAT Gate: vòng 6 (5 trụ cột 16K) + vòng 6.1 (2 nhóm defect code thật)**
- 🧠 **Worker CHAT eviction budget tách khỏi mem_search threshold** — `chatEvictionBudgetTokens` tier-aware (16K), không dùng chung ngưỡng 5.500 token với `mem_search`.
- 🛡️ **Không hard-abort ở lần đọc covered/subset đầu tiên** — bộ đếm per-session `MAX_COVERED_READS=3` + hook `clearCoveredReads` khi purge.
- ✂️ **Coordinator static prompt ≤ 3.000 ký tự ở tier 16K** — prompt mới `peer/small-tier-coordinator-prompt.ts` + cap `project_context`; đo thật trên repo thật: **2.785 ký tự**.
- 🧩 **Worker prompt + 1-shot Format Repair** — worker bắt buộc nêu "accepted finding IDs", cấm phát ra `<tool_call>`/XML; sau forced turn chạy ≤1 lần repair với `lockAllTools:true`, `disableThinking:true`.
- 🚑 **3 lỗi P0 vòng 6** — `reportChannelText` lấy `finalStepText` khi `toolCalls.length>0`; coordinator `disableThinking:true` ngay từ thinking-cap #1 trong `loopContinuationOpts`; `saveLedger` dùng tên tmp unique + ≤5 sync retry EPERM/EBUSY/EACCES + fallback `writeFileSync` + cleanup trong `finally`.
- 🛠️ **Vòng 6.1 — Nhóm A [P0]: worker `aborted` không còn bỏ qua `forcedTurn`** — `session-host/turn-visible-prompt.ts` dùng `collector.finalStepText` (text sau tool-call cuối) thay cho `collector.text` (lời dẫn trước tool-call) trong nhánh `turnOrigin==='peer'`; `peer/worker-work-loop-run.ts` coi `stopReason==='aborted'` là cần synthesis; `peer/worker-work-loop-policy.ts` không sửa (verify-only) ⇒ worker bị cắt đi thẳng `runForcedTurn`.
- 💡 **Vòng 6.1 — Nhóm B [P1]: seam `disableThinking`** — `pi-workflow-adapter/interrupted-turn-summary.ts` truyền `{ disableThinking: true }` làm đối số thứ 5 của `promptTurn` ở lượt recovery/report; `pi-workflow-adapter/stream-loop-continuation.ts` giữ cờ khi `applyBatch` nối tiếp batch.
- 🧪 **Mutation proof 19/19 PROVEN** (vòng 6: 15/15 · vòng 6.1: 4/4; residue CLEAN) + test mới 18/18 PASS; full extension 770 file / 5.927 pass + 2 skip / 0 fail; tsc ext/back 0/0.
- 🚦 **Canonical gate #27 PASS** (`GATE_FAIL=0`) — size gate 247 file / 0 vi phạm, VSIX đóng gói + cài đặt OK, markers 17/17 + 12/12, dead export 0 + fix-real 53/53; bundle repo == installed byte-exact.
- 🧬 **Live E2E `--mode full`** — r7 CODE FAIL 16/19 (chỉ do I2 — citation ngoài cửa sổ 3 dòng, KB-ID không bị đảo) · **r8 PASS 19/19** (`E2E_EXIT=0`, READY FOR USER UAT; H=38,34 ΔH=0, G1=100, G1B=PASS, G4=100, I1/I2/I3=OK, HV=0).
- 📈 **Hiệu quả vòng 6.1 đo trên live** — coverage `forcedTurn` của worker `aborted` 67% → **100%**, `[INCOMPLETE SYNTHESIS]` 3 → **0**, G4 73% → **100%**, reasoning ở lượt viết báo cáo cuối 2.516 → **0** ký tự.
- ⚠️ **Còn tồn đọng (model `qwen-text` 9.2B, không nới tiêu chí)** — G2=0, G3=25, G5=26,6, `shipReady=false` (H=38,34 không phải tiêu chí hard-gate). Cần model mạnh hơn để đạt thanh đích.
- 🐛 **Round633 — vá 2 lỗi thật ở Phần 1 (`UNSCANNED DIRS (real)`) do user review độc lập bắt** —
  - `peer/delegation-unscanned-dirs.ts`: `isCovered` hiểu scope **batch** (`<dir>#files=a.ts,b.ts`) — batch chỉ quét vài *file* trong base dir nên base dir **KHÔNG** được coi là đã quét hết (`coversCandidate` dùng `parseBatchScope`; batch chỉ khớp `rel === dir || isInside(dir, rel)` ⇒ thư mục con chưa quét vẫn là gap thật);
  - `peer/auto-delegate.ts` (`resolveScopes`): `gapRoots = scopes?.length ? [...scopes] : findCodeRoots(workspaceRoot)` — trước đó `scopes` rỗng/undefined ⇒ `unscannedDirs` **luôn `[]`** (gap giả rỗng ⇒ coordinator không biết phần CHƯA quét);
  - Test mới **4 case** (assert trên output quan sát được, không assert source string) + mutation proof **3/3 KILLED** (restore byte-exact SHA-256, 0 residue).
  - Canonical gate **#48 FAIL** `GATE_FAIL=1` (CHỈ `SIZE=1`: `resolveScopes` thân 25 dòng > 20 logical SLOC) → tách helper đúng gốc `gapRootsOf` + `planScopes` (thân 17 dòng, hành vi giống hệt) → **gate #49 PASS** `GATE_FAIL=0`.
- 🔖 **Version Sync** — root / `backend` / `extension` → `1.56.0` (3 manifest + 3 lockfile + README). **Release 1.56.0 (2026-12-12)** — merge `SA4E-445` → `main`, tag `v1.56.0`, push `main` + tag. ⚠️ `shipReady=false` giữ nguyên (giới hạn model `qwen-text` 9.2B).

#### Post-1.56.0 Release Readiness Updates (2026-12-27 — 2 Major Epics: ChatBox 16K+ & RAG Integration)
- 🚦 **Chat Steer & Queue (`SA4E-482`)** — live turn steering (`turn-steer-buffer.ts`) and queued follow-up turns (`turn-queue-manager.ts`, `chat-queue.js`, `chat-turn-steer.js`) with UI/integration tests.
- 🔗 **RAG Pipeline Client Integration (`SA4E-459` / `SA4E-462` / `SA4E-470` / `SA4E-481`)** — read-only `mem_generate` bridge with 16K-safe token budgeting, cross-language citation verification (`VI/cross-language 0/6 → 6/6`), CRAG query rewrite integration, and branch/worktree-isolated (`ref_name`) indexing.
- 🔐 **SA4E-483 — Full `Tools & Approvals` Catalog & Runtime Override** — Bearer-authenticated live backend catalog (**101+ tools**), `Dispatcher` badge + `params:` line, inline `Ask / Allow (WS) / Allow (Global) / Deny (WS) / Deny (Global)` scope selector, fail-closed `sdlcAgents.sandbox.deniedKeys`, runtime `SEC-483-03` override via `setToolPolicyOverrideChecker()` / `installRuntimeToolPolicyOverride()`, and built-in local tool coverage.
- 🛡️ **Local Sensitive-Data & PII Guardrail** — `local-tool-guardrail.ts` hard-blocks `.env*` (allows `.env.example`/`.sample`/`.template`/`.dist`), `*.pem`, `*.key`, `id_rsa*`, `.npmrc`, `credentials*.json`, and masks secrets + PII (email, Luhn credit card, phone, labeled CCCD/CMND/SSN).
- 📚 **Shared `sdlcAgents.indexWorkspace` & Deduplicated `kb_batch_index`** — `document-job-bridge.ts` reuses `kb_batch_index` (`ownerTabId: 'command:indexWorkspace'`, no uninvited in-chat banner) while streaming progress every 25 items / errors / finish to the **Indexing OutputChannel**; SHA-256 `jobKey` dedupe + `ALREADY_RUNNING`/`PAUSED_EXISTING` directives, dynamic `tool_name`/`toolName` lookup, friendly grouped errors + `Cancel` button on paused jobs in `chat-jobs-ui.js` (`15/15` Vitest PASS).
- 🧠 **32K Small-Model Harness & Semantic Domain Routing** — 100% parametric budget/guards (`parametric-budget.ts`, `parametric-guards.ts`), async `LESSON_LEARNED` pre-warm (`kb-lesson-prewarm.ts`), 1-shot `disableThinking` truncated-empty recovery, semantic domain routing (`tool-domain-registry.ts`, `semantic-domain-scorer.ts` — zero brittle sentence regexes), and `backend-embed-client.ts` reusing `POST /api/embeddings/embed`. Live `qwen-text` 32K compactions dropped `7 (756s)` → **`0 (0s)`**.
- 🧭 **Self-Learning Repo Boundary (`audit_loc`)** — project-agnostic `[active]` / `[vendored]` / `[test]` classification via universal test conventions, `.gitattributes` (`linguist-vendored`/`linguist-generated`), and relative git churn ratio, persisted via `mem_search`/`mem_ingest` (`repo-boundary`) for team-wide reuse (`audit-loc-tool.ts` = `187` lines, `11/11` Vitest PASS).
- 📦 **Synced Bundle (`1.56.0`, no bump/tag yet)** — `extension/out/extension.js` SHA-256 `4FC8713DF00D9A39DEFC8DB7FAC199B622852866080BE564BA0F321879645339` (synced to `.antigravity-ide`, `.kiro`, `.antigravity`).
### v1.55.22 (2026-12-10)
**SA4E-449 — Workspace Indexing: sync race fix + per-file status + 36 file failures**
- 🐛 **Sync race fix** — IndexingService polls `/api/index/progress` until `status: "idle"` before calling `mem_sync_code`; no more "No code symbols found" false success
- 🗃️ **Per-file status** — `GET /api/index/file-status` + `POST /api/index/retry-failed`; files tracked PENDING → INDEXING → INDEXED/FAILED → SYNCED, persisted across reloads
- 🧹 **Temp file cleanup** — indexed temp files deleted transactionally; directory no longer grows unbounded
- 📊 **Accurate reporting** — structured sync response `{status, symbolCount, reason}`; FAILED files shown with reasons instead of bare "Failed: 36"
- 🔒 **Security hardening** — canonical `IndexPollTimeoutError` shared module (fixes `instanceof` mismatch), snake_case DTO alignment
- 🔖 Version sync root/backend/extension → 1.55.22

### v1.55.21 (2026-11-15)
**CI & Docs stabilization + SA4E-393 UG Writing Standard**
- 🔧 CI dependency sync: npm install `--include=optional` removal, lockfile regeneration, ESLint 10 ↔ 9.39.5 sync, git deps allowed
- 📚 UG Writing Standard rollout: BA/QA steering `ug-review`, template update with Prerequisites and flexible Key Elements
- 📄 SA4E-393 UG rewrite to end-user format v1.2 with real screenshots from build 1.55.19
- 🌳 SA4E-394 Multi-worktree base_dir support hardening
- 🔧 SA4E-446 CI/Docker build fixes: removed `npm install -g npm@latest` + `npm config set allow-git` from CI (npm 10.x handles git deps natively); Docker `npm ci` → `npm install` (git deps unsupported in non-interactive builds); `glob` override synced 14.0.4 → ^14.0.7 (EOVERRIDE); `minimatch` → 11.0.9 via overrides (4 GHSA audit groups); tar kept at 7.5.23 (tar 8.x breaks node-gyp for tree-sitter native bindings) with 20 tar CVEs allowlisted in `.trivyignore` + 19 tar GHSAs in `scripts/audit-gate.mjs` (revisit when node-gyp/tree-sitter support tar 8.x)
- 🔖 Version sync root/backend/extension → 1.55.21

### v1.55.11 (2026-10-29)

- **Pega ingest resilience** — a response whose body read throws mid-stream (UND_ERR_SOCKET "other side closed") or arrives truncated/empty is re-tagged transient and **retried**; per-rule ingest gets an explicit `AbortSignal.timeout(30s)` so a hung backend becomes a retryable timeout.
- **Backend URL guard** — `sdlcAgents.backend.url` set to `""` no longer yields a host-less URL; `PegaHttpCore.getBackendUrl()` falls back to default and ingest fails fast with a clear config message. Crash logs now show the full target URL. Per-rule ingest extracted to `single-rule.ts` (≤200-line standard) + 7 resilience tests. Version sync root/`backend`/`extension` → `1.55.11`.

### v1.55.10 (2026-10-29)

- **CI supply-chain hardening** — `undici` lifted to patched lines tree-wide (6.29.1 / 7.30.1 / 8.12.3), `zod` 4.x → 4.6.7, `body-parser` → 2.4.0 via extended vendor-patch (`scripts/patch-vendored-deps.mjs`) + `audit-gate` with a documented allowlist for the un-fixable zod advisory.
- **Single CI workflow** — 8 per-ticket `ci-sa4e-*.yml` folded into one `ci.yml` (lint + typecheck + tests + supply-chain audit + secret/line-count gates).
- **Lint fixes** — quote `tab:updated`/`tab:switch` handler keys; remove dead `TAB_UPDATED` message type. Version sync root/`backend`/`extension` → `1.55.10`.

### v1.55.8 (2026-10-27)

- **Dependency security pins** — root `overrides` now pin `body-parser` → `2.4.0` and `undici` → `6.29.1` (alongside `esbuild` `0.28.2`) to address transitive-dependency advisories. Version sync root/`backend`/`extension` → `1.55.8`.

### v1.55.7 (2026-10-26)

- **SA4E-385: PeerBus inter-tab agent guidance (guidance-only)** — all 9 persona agent files (`.code-intel/agents/*.md`) extended in-place with PeerBus operating guidance: 5-step recipe, per-persona collaboration recipes, corrected PEER_001–010 error table + next actions, untrusted-content safety rules. Mirror `extension/resources/.code-intel/agents/` synced — guidance ships with the VSIX. No runtime code changes; 3,272/3,272 tests PASS
- **Loop/cancel fix** — fix infinite chat loop & Cancel abort wiring; add TruncationGuard
- **Docs** — SA4E-385 full SDLC set (BRD, FSD v1.2, TDD v1.1, STP, STC, UG + 13 diagrams); SA4E-384: 52 deferred test case summaries

### v1.55.6 (2026-10-25)

- **SA4E-381-chat-ux: chat transcript redesign** — thinking block 3 states, per-turn work-trace container (Q → Work trace → A), turn metrics, `originTabId` stamping fixes cross-tab stream bleed (mid-stream tab switch keeps responses in the originating tab). Retroactive entry — this release shipped as VSIX 1.55.6 but package.json was not bumped at the time.

### v1.55.5 (2026-10-24)

- **SA4E-369 UAT fix layer 3: peer dispatch carries the provider context (PEER_003 on first-contact)** — the dispatch `sessionRequest` built host options from the registry identity ONLY (SEC-08) — no `baseUrl`/`apiKey`/`mcpBridge`. A peer turn to a tab with NO cached host could not create one: keyless → no gateway baseUrl → model resolution failed; cloud → no key → "Provider is not configured" (observed live 2026-10-23 23:08: `peer_send` → PEER_003 "session turn failed" in 278ms). Fix: the gateway seam captures the FIRST host creation's `SessionHostOptions` provider fields (first-winner, I-1) and injects them into every request — peer-created hosts are now byte-identical to user-path hosts. Identity fields stay registry-sourced. Tests: 3,259/3,259 PASS, tsc 0
- **SA4E-369 UAT UX (sending-tab peer visibility)** — `peer_*` tool calls render with a distinct **⇄ PEER** category; a running `peer_send` shows a pulsing "Peer agent in tab …\<id> is working…" hint under the block header that settles to "✓ Peer agent replied" / "✗ Peer task failed" (visible even after auto-collapse). UG §5.4.1 + UI-SPEC §4
- **SA4E-369 AC4 receiving-tab visibility** — badge on the receiving tab pill (increments per inbound task, clears on focus), tinted `[Peer inbound] from …\<id>` prefix row with task preview, and the auto-run turn's reply (or curated failure) appended to the receiving tab's transcript — persisted (replay/export safe). NEW `peer-inbound-bridge.ts` (bus→webview) + `chat-peer-ui.js`; `peer:inbound` gains `preview`, dispatch emits `peer:turn-settled`. Tests +5 (receiving-visibility). Verified live: blocking peer_send completed end-to-end on real Kiro (lmstudio/qwen-text, 19s round trip)

### v1.55.4 (2026-10-23)

- **SA4E-369 UAT fix: peer tools reachable in EVERY tab (2-layer root cause)** — Layer 1: removed the stale SA4E-334 "local → legacy ALWAYS" gate; keyless providers (lmstudio/ollama/onnx) now take the session path via the shared keyless gateway (real /v1/models + `LOCAL_KEYLESS_PLACEHOLDER` auth), with the legacy path kept as fail-safe (session failure → legacy fallback owns the endpoint checklist). Layer 2: `peer_list`/`peer_send`/`peer_status` joined the session tool ALLOWLIST — the pi-coding-agent SDK filters customTools through `isAllowedTool`, so the wired-but-unlisted tools never reached the model's tool pool in ANY tab. Unified provider config reads (`readProviderTurnConfig`: dot keys + flat fallback). Tests: 3,255/3,255 PASS, tsc 0

### v1.55.3 (2026-10-23)

- **SA4E-380: Content Proxy for child MCP tools** — backend content-proxy layer (`content-proxy/`): convention detection + escape hatch, in-place schema adaptation (`content_base64`/`x-content-param`/`x-output-base64`), invocation adaptation (strict UTF-8 base64, strip wrapper-only args), transport-agnostic artifact retrieval (inline → MCP resource → http(s) → data URI → local, 25 MB cap), multi-file `outputs[]`, host-path stripping. Zero new tools. Extension output-proxy fail-loud (`PROXY_WRITE_FAILED` zero/X-Y, extension-side `ARTIFACT_FETCH_FAILED`). Tests: backend content-proxy 21/21, extension 3,255/6 skipped, live 6/6 exporters. Docs: BRD/FSD/TDD/STP/STC/SECURITY-REVIEW (F-01 High: local-read confinement binding cho cleanup OI-14/OI-15)

### v1.54.0 (2026-10-21)

- **SA4E-369: PeerBus — Intra-instance agent-to-agent messaging** — peer_send/peer_list/peer_status tools, Option A fail-closed ToolApprovalGate (30s auto-deny), rate limiting (10/60s, queue 20, ping-pong 5, 16k chars), anti-injection (PEER_010_FORGERY, marker forgery detection, 2nd-order reply wrapping), lifecycle cleanup (I-8, BR-9), PEN-6a SECRET_PATTERNS. 103 tests + 18 pentest probes, security PASS, UAT PASS
- **SA4E-370: 77 test failures fixed** — D1 per-tab session keys, mock paths, real-fs rewrites, TabBar.svelte CSS fix. 3,224/3,224 PASS
- **SA4E-373: ide_launch fix** — DevToolsActivePort timeout, realpath canonicalization, sandbox prefix
- **CI fully GREEN** — 3,330 backend + 3,224 extension tests, 0 TS errors, contract tests pass

### v1.48.0 (2026-10-10)

- **SA4E-341: E2E testing framework** — New standalone `e2e/` package: WebdriverIO + wdio-vscode-service + Serenity/JS (Cucumber + Screenplay Pattern). 4 BDD Gherkin features, Screenplay pattern (tasks/questions/interactions), 33 unit tests green, Serenity BDD HTML report + failure screenshots, CI headless workflow. Kiro fork spike: GO (Chromium 152, chromedriver manual). Follow-up SA4E-351: 1006 socket flakiness on CI.
- **SA4E-349: Fix 3 bugs hiding auth 401 failures** — auth-aware Test Connection, hierarchy resolver fail-loud, fetchContext error reporting, discovery removes HRAppsV2 hardcode.
- **SA4E-350: Fix Pega rules/query strips '@baseclass' appliesTo** — passthrough verbatim + empty compat retry; handle-row follow-up fetch via pzInsKey.

### v1.47.1 (2026-10-04)

- **Fix Docker CI build fail** — Trivy CVE-2026-103111 (libpcre2-8-0 HIGH), defensive JSON parse on `/auth/refresh`, SA4E-100 Pega BELONGS_TO edges.

### v1.47.0 (2026-10-02)

- **KB ingest status visibility** — "KB: Ready" status bar is now clickable while idle (`sdlcAgents.showIndexStatus`), printing index/parse progress + LLM enrichment status to the Output channel. When failures exist, the command fetches the full failed-task list via the new backend endpoint `GET /api/v1/enrichment/failures` (resolved source, error, retry count, timestamp) rather than only the 10 shown in the status tooltip. New command `sdlcAgents.showIndexStatus` ("SDLC Agents: Show KB Ingest Status").

### v1.46.2 (2026-09-28)

- **Fix packaging: add missing direct `yargs` dependency** — Vendored chrome-devtools-mcp barrel (`src/mcp/devtools/third_party/index.js`) re-exports `yargs`/`yargs/helpers`, but `yargs` was only available transitively. The publish workflow installs `extension/` standalone, so `esbuild-production` failed with `Could not resolve "yargs"`. Declared `yargs ^17.7.2` directly (matches upstream + lockfile `17.7.3`). No runtime code changes.

### v1.46.1 (2026-09-28)

- **Version sync patch** — Align `root`/`backend`/`extension` to `1.46.1`; update badges, vsix install references (`sdlc-agents-4-enterprise-1.46.1.vsix`) and changelogs. No runtime code changes since `v1.46.0`.

### v1.46.0 (2026-09-27)

- **SA4E-289 epic (Option C): LangGraph decommission + Pi SDK cutover** — Legacy LangGraph engine, steering chain, dead hooks, chat/registry and Workflow Graph UI removed; Pi SDK sessions, phase router and checkpointer adapters wired in. Shared kernel extracted to `extension/src/mcp/` (lint-frozen, SA4E-332).
- **SA4E-324..330: small-model support wave** — `LlmProvider.countTokens()` per-provider API, context budget gate (REJECT >95%, WARN >85%), prompt compression, model routing/fallback, session compaction + eval harness.
- **Security** — 4 High + 17 Medium findings fixed; 0 Critical across SA4E-324..332.
- **Tests** — 20 former `test.todo` placeholders implemented; suites green.

### v1.45.0 (2026-09-26)

- **Backend storage off better-sqlite3 → @sqlite.org/sqlite-wasm** — Async-first `DatabaseAdapter`; dead admin portal and native-binding resolver removed.
- **PegaStreamIngester authentication** — Sends `Authorization: Bearer` on ingest-stream/job-poll/ingest-rule requests.
- **NativeAddonManager removed** — No longer needed without better-sqlite3 native binaries.

### v1.44.0 (2026-09-23)

- **SA4E-320: Opt-in HTTPS bypass for remote backend** — New workspace-scoped setting `kiroSdlc.backend.allowInsecureRemote` (default off) lets users accept an HTTP remote backend URL on trusted private networks, with an explicit MITM warning; HTTPS enforcement stays on by default (SEC-289-03). Backend URL changes now apply at runtime without an extension reload (AuthManager, KnowledgeClient, and the backend client re-point + reconnect on config change). Security hardening: `restrictedConfigurations` + workspace-trust gate prevent untrusted-repo abuse; Pega endpoint HTTPS enforcement (SEC-02).
- **SA4E-323: Per-workspace isolation for Pega/Atlassian settings** — Pega/Atlassian connection settings are isolated per workspace (secrets namespaced in the OS keychain), with a one-time migration of legacy global values. Internal refactor split `PegaHttpClient` and `SettingsMessageHandler` into focused ≤200-LOC modules.

### v1.43.0 (2026-09-22)

- **SA4E-262: Multi-provider SSO login (Entra ID / Google / GitHub)** — The login screen now renders SSO buttons dynamically from the backend's enabled providers (`/auth/sso/providers`) instead of a hardcoded "Sign in with Microsoft"; brand labels for known providers. The sidebar shows the real signed-in user (fetched via `/api/admin/auth/me`) for both password and SSO logins, not a hardcoded "admin". Friendly error surfacing for SSO provisioning rejections.

### v1.42.2 (2026-09-11)

- **SA4E-257: Wire DB-backed MCP server config to McpClientManager** — Backend release sync. McpServerConfigRepository reads `mcp_servers` table, real-time CRUD hooks enable auto connect/reconnect/disconnect, transport normalization `streamable-http → httpStream`, mock logs removed. Version aligned.

### v1.42.0 (2026-09-08)

- **Salesforce & multi-language indexing** — SFDX source upload glob extended (Apex/LWC/Aura/Visualforce/meta); continuous budget-driven KB Graph LOD renderer with interactive minimap, filterable legend, and edge display when detail is active.
- **Indexing status UX** — Index status bar opens the "Kiro Indexer" output channel on click and surfaces backend-unreachable vs in-progress instead of swallowing errors.
- **Platform** — Standardized on Node.js 22 LTS.

### v1.41.1 (2026-09-06)

- **SA4E-242: KB Scope Auto-Detection based on VCS** — KB Scope Auto-Detection based on VCS, detectKbScope async refactor, 100% UAT pass.

### v1.38.0 (2026-08-25)

- **SA4E-214: Extension-driven Schema Creation for Pega Rule Types** — On-the-fly LLM-enriched schemas during BFS indexing (removed separate "Index Pega Rule Schema" command). Dual-strategy harness analysis (rule-based + LLM fallback), recursive section discovery, progressive schema enrichment, schema-guided code enrichment. Fixed TaskWorker delegation, enrichment percent rounding, admin static MIME types, LLM timeout configurable (120s default).

### v1.37.2 (2026-08-25)

- **SA4E-188: Skill Auto-Invoke** — intent detection scores skill descriptions against the prompt and auto-injects the best-matching `SKILL.md` into context (no `/skill:` needed). Skipped for ticket/agent/direct commands.
- **Proxy Fix: global-fetch-patch defensive fallback** — Fixed silent proxy bypass when `CurlHttpAdapter.isCurlMode()` threw during factory lookup. Added `getActiveProxyMode()` defensive check so curl/powershell mode requests never fall through to direct fetch.
- **Proxy: Cookie jar persistence** — CurlHttpAdapter and PowerShellHttpAdapter now persist cookies at `{workspace}/.code-intel/curl-cookies.txt` / `pwsh-session.xml` for session reuse across subprocess calls.
- **Proxy: followRedirects** — `executeCurl()` in global-fetch-patch now respects `redirect: "manual"` from callers; defaults to follow (matching native fetch behavior).
- **Proxy: Workspace-scoped config** — ProxyConfigService saves mode/host/port/bypass at Workspace level (each project gets its own proxy config).
- **PowerShell CLM compatibility** — Removed `$ProgressPreference` and `SecurityProtocol` assignments (incompatible with Constrained Language Mode). Prefer `pwsh` (PS7) over `powershell.exe` on Windows.
- **Test Pega Connection** — Simplified to network reachability check only (no auth attempt).
- **SA4E-204/205/206 docs** — Pipeline documents for parallel orchestration module.

### v1.37.0 (2026-08-24)

- **SA4E-193: Config Commands — 4 slash commands (/create-new-agent, /create-new-hook, /create-new-steering, /create-new-skill)** — LLM-generated config files written to `.code-intel/` with ValidationGate schema enforcement before write (closes GAP-01, fixes D-1..D-7), offline-safe template fallback, editor auto-open, hot-reload integration. Ext tests 1621 ✓ · Backend 2621 ✓
- Consolidated release — carries SA4E-190 content (see v1.35.0 below)

### v1.35.0 (2026-08-23)

- **SA4E-189: Hot-Reload for .code-intel Agentics** — `ChatStateManager` now watches `.code-intel/agents/**/*.md`, `.code-intel/steering/**/*.md`, `.code-intel/hooks/**/*`, `.code-intel/skills/**/*.md` with 300ms debounce. UI reloads agents/steering/hooks/skills without Kiro restart. Recursive watchers, unit+e2e tests added.
- **SA4E-190: SDLC Pipeline Autonomy L3 Reset & Rebuild** — Full SDLC pipeline reset with Autonomy Level L3. Documentation and backend module updated. Merge origin/main into dnguyenminh/SA4E-190. Tests PASS (Extension 1561 passed). README changelog updated.

### v1.35.0-pre (2026-08-23)

- **SA4E-189: Hot-Reload for .code-intel Agentics** — `ChatStateManager` now watches `.code-intel/agents/**/*.md`, `.code-intel/steering/**/*.md`, `.code-intel/hooks/**/*`, `.code-intel/skills/**/*.md` with 300ms debounce. UI reloads agents/steering/hooks/skills without Kiro restart. Recursive watchers, unit+e2e tests added.
- **SA4E-188: Skills in Slash Menu** — Skills from `.code-intel/skills/*/SKILL.md` show as a dedicated **Skills** section (🧩) in the "/" menu, separate from Agents and Steering
- **SA4E-188: Skill Invocation + Context Injection** — `/<skillId>` (or `/skill:<skillId>`) loads `SKILL.md` into the LLM context; the `/...` token is stripped from the prompt
- **SA4E-188: Real-time Skill Loading** — watches `.code-intel/skills`, re-sends on change, initial broadcast on webview `ready`
- **SA4E-188: `.kiro/` → `.code-intel/`** — updated skills/agents/steering paths in chat menu, context picker, workflow parser/executor
- **Fixed** — skills no longer merged into Agents list; skill content now delivered to LLM context

### v1.33.0 (2026-08-20)

- **SA4E-197: Shell Execution + Pattern Auto-Approve**
  - `execute_shell` tool — chat agent runs terminal commands (npm, git, java, etc.)
  - Pattern-based auto-approve: "Allow all `npm *`" → future npm commands auto-execute
  - Inline approval UI: Allow / Allow All / Deny buttons in tool card
  - Hybrid terminal: commands visible in "Agent Shell" terminal tab + output captured for LLM
- **Agent Loop Fix** — Removed unreliable `verify_response` for small models (< 32k context)
- **Resume Button** — No longer hangs; dialog only shows for paused SDLC pipelines
- **UI Fixes** — Tool section no longer clips; model name truncated with hover tooltip; timeline order corrected; input history persists across reloads

### v1.32.0 (2026-08-19)

- **SA4E-186: Agent Runtime Routing** — Dynamic slash menu from `.kiro/agents/*.md`, per-agent model/tool config, AgentSelector dropdown in ChatHeader.
- **SA4E-184: Web Search native in Extension** — `web_search` + `fetch_url` as native VS Code tools (DuckDuckGo Lite, no SearXNG needed).

### v1.31.0 (2026-08-19)

- **SA4E-196: Fix GraphSyncService drops Pega symbols on re-index** — `readTopSymbols()` now includes `pega_*` kinds. Prevents stale graph_nodes causing "No content available" in detail panel.

### v1.30.1 (2026-08-19)

- **SA4E-175: KB Offline resilience** — graceful fallback when MCP server unreachable
- **SA4E-176: Auth gate signaling** — explicit GRANTED/DENIED in hook response
- **SA4E-178: Orphan task cleanup** — cascade cancellation of child tasks
- **SA4E-179: CODE_ENRICHMENT rename** — all references updated
- **Index Jira Project in QuickPick** — added missing option to indexer UI

### v1.26.0 (2026-08-14)

- **SA4E-155: On-demand KB Entry Enrichment** — 3-tier LLM fallback chain (kiroSdlc.llmChat → Ollama → LMStudio), EnrichmentFallback class, local LLM probe with configurable timeout, graceful degradation UX toast.

### v1.21.0 (2026-08-02)

- **SA4E-85: ToolApprovalGate — Human-in-the-Loop for Dangerous Tools** — Graph execution pauses and awaits user approval before executing dangerous tools (write_file, shell_execute, git_*). Promise-based gate with idempotency guard, 2-phase escalation, retry mechanism, JSONL audit log, metrics. 100% open-design compliance. 40 tests.
- **SA4E-85: Chat UI Agentic (Svelte + LangGraph)** — Full chat module with Svelte webview, LangGraph ReAct agent loop, context-budget-aware messages, Corrective RAG, agent registry, IPC bridge, telemetry hooks.
- **Knowledge Module** — Backend knowledge service with hybrid search, REST API.

### v1.20.0 (2026-08-01)

- **SA4E-84: [drawio] ELK Auto-Layout Fix Mode** — `drawio_auto_layout` tool upgraded to detect + auto-fix layout issues (node overlaps, edge crossings, diagonal edges) using ELK.js layout engine. Takes `file_path` only, writes fixed XML directly to file. For container/swimlane diagrams: edge-only fix (distributes ports without moving nodes). Minimal response (`{ status, message }`). Path traversal protection (SEC-01). Spacing capped at 500px. Env var bounds validation.
- **Steering update** — `shared-diagrams.md` rewritten with comprehensive XML authoring rules, edge routing best practices, port distribution, 7-color palette, container rules, self-check checklist.
- **16 bug fixes** — SQL parameter mismatch in graph/memory modules, tag normalization false matches, async test issues resolved.

### v1.19.1 (2026-07-31)

- **Proxy: leverage VS Code resolution (`@vscode/proxy-agent`)** — System mode now resolves proxy per-URL through VS Code's own proxy stack, reading `http.proxy`, `http.proxySupport`, `http.noProxy` and `HTTPS_PROXY`/`HTTP_PROXY`/`NO_PROXY` env vars, auto-bypassing localhost, with per-URL caching and OS-native fallback (netsh/scutil/gsettings). Proxy connectivity test uses the same resolution path. Fixes unreliable system proxy detection in enterprise networks (esp. PAC/WPAD setups).

### v1.19.0 (2026-07-31)

- **SA4E-81: Proxy Configuration Page** — Enterprise network proxy settings UI. Added Proxy tab to Settings Panel with: manual proxy config (host, port, bypass list), system proxy auto-detection, proxy authentication (SecretStorage), custom URL connectivity testing, and automatic proxy routing for all outbound HttpClient requests via undici ProxyAgent.
### v1.18.0 (2026-07-31)

- **SA4E-79: Client-Side LLM Knowledge Enrichment — bug fixes & hardening** — Client enrichment fallback now works end-to-end: `handleIngestFile` marks entries `pending` + enqueues TAG_ENRICHMENT (NEW-01/NEW-06/NEW-10), TaskWorker race guards (NEW-03), USER-scoped entries can be enriched without projectId (NEW-07), pending section limit raised 3→10 (NEW-09). **FTS fix**: `knowledge_fts` index auto-rebuilds at startup when empty — restores `mem_search` results for all 12,737 pre-existing KB entries.

### v1.17.0 (2026-07-30)

- **SA4E-77: Pega Knowledge Graph Enhancement** — Pega rules categorized by pxObjClass type (PROCESS, DECISION, DATA_MODEL, UI, TECHNICAL, etc.) with config-driven mapping (`pega-categories.json`). Graph legend auto-switches to Pega mode with 16 category colors. Code/KB split uses entry_id prefix (`code:*`/`pega:*`). Dashboard codeSymbols includes Pega rules.

### v1.26.0 (2026-07-25)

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

- **SA4E-48: MCP Streamable HTTP Compliance** — `WrapperServer` now implements the required MCP handshake so VS Code can connect without the stop/restart loop:
  - `initialize` — negotiates `protocolVersion` (2024-11-05 → 2025-06-18), returns `capabilities.tools` and `serverInfo`
  - `notifications/initialized` — acknowledged (202, no response)
  - `ping` — returns empty result
  - `GET /mcp` — opens SSE stream (`text/event-stream`) per Streamable HTTP spec
   - Added 5 integration tests (TC-32–TC-36) covering the handshake and SSE channel
  - **OpenCode SSE Compatibility** — Added `event: endpoint` to SSE stream so OpenCode v1.17.15 SSE client connects properly (fixes `Non-200 status code (405)` error)

### v1.13.0 (2026-07-19)

- **Presentation Servers** — Added FastAPI (Python) + Next.js (React) presentation generation servers
- **Electron Desktop App** — Desktop wrapper with IPC and slide metadata
- **Architecture Diagrams** — Agent pipeline and architecture overview draw.io diagrams

### v1.12.0 (2026-07-19)

- **Version Bump** — All packages and README files updated to v1.12.0
- **Consistency Sync** — Version badges, install commands, and changelogs aligned across root, backend, and extension READMEs

### v1.11.0 (2026-07-18)

- **SA4E-42: DatabaseAdapter Refactoring** — Engine layer overhaul with `DatabaseAdapter` interface + `SqliteDbAdapter` implementation. Memory, graph, indexer modules refactored. 66 test files pass.
- **SA4E-47: LLM Context Chain** — Enhanced document indexing with context chain window, entity/actor/rule extraction, structured_map storage, full content extraction on ingest. 12 new test files.
- **drawio Test Fixes** — Export tests pass with `content_base64` param; export-dependent tests skipped (requires drawio CLI).
- **IndexerHttpClient** — 30s HTTP timeout for extension KB operations.

### v1.8.1 (2026-07-15)

- **SA4E-38: Smart KB Ingest** — New `mem_smart_ingest` + `mem_smart_ingest_cleanup` MCP tools for semantic evaluation before KB ingestion using local Ollama LLM.

### v1.8.0 (2026-07-15)

- **SA4E-36: Multi-tenant RBAC** — Project isolation, per-user KB scoping, access group permissions, impersonation support in Admin Portal.

### v1.7.0 (2026-07-15)

- **SA4E-37: Health Check & Auto-Reconnect** — Backend child MCP server connections now auto-recover from silent disconnections with exponential backoff. No extension changes required — backend handles transparently.

### v1.5.0 (2026-07-13)

- **SA4E-125: Pipeline Refactoring v2-v6** — Hardcoded → Data-Driven Architecture:
  - Index-based phase routing (`currentPhaseIndex` replaces `order.indexOf()`)
  - Per-thread `PipelineDefinition` isolation with checkpoint/resume
  - Sandboxed hot-swap with 3-rule validation
  - `resolvePhaseIndex()` — pure function for self-healing index realignment
  - State size optimized to ~2-5KB per pipeline definition
  - Orphaned phase detection → pipeline pauses for human intervention
  - Skip/Cancel decisions via extended `ApprovalDecision` type
  - 3-Layer skip fix preventing infinite loops
  - Ghost Context Barrier — system `ChatMessage` injected on orphaned skip
  - LangGraph source restructured into `core/`, `pipeline/`, `agents/`, `engine/`, `subgraphs/`, `workflow/`, `helpers/`, `hooks/`, `vscode/` modules
  - 13 architecture diagrams (draw.io + PNG export)
  - Full SDLC docs: BRD, FSD, TDD, STP, STC, UG, DPG

### v1.3.0 (2026-07-09)

- **Multi-IDE Agent Injection** — "Inject All Agents" now shows IDE target picker:
  - Kiro (default): `.kiro/agents/`, `.kiro/steering/`, `.kiro/hooks/`
  - VSCode / GitHub Copilot: `.github/agents/`, `.github/copilot-instructions.md`
  - Claude Code: `.claude/agents/`, `.claude/rules/`, `CLAUDE.md`
  - Codex (OpenAI): `AGENTS.md`, `agents/` subdirectory
- **Pre-converted agent bundles** — Each IDE gets properly formatted files (correct frontmatter, folder structure, hooks format)
- **Codex/OpenAI conversion** — New `conversions/codex-openai/` with all 9 agents + subdirectory AGENTS.md
- **Runtime picker removed** — No longer asks to choose Python/NodeJS/Kotlin (bundled backend handles everything)
- **IDE Adapter architecture** — Strategy pattern with `PreConvertedAdapter` (copies pre-built files, no runtime conversion)
- **LLM Provider Registry** — 135 providers (from 6), data-driven `provider-registry.ts`, matching OpenCode/litellm ecosystem
- **Settings dropdown dynamic** — Provider picker generated from registry, grouped by Cloud/Enterprise/Gateway/Local
- **SSRF fix** — Localhost LLM providers (LM Studio, Ollama, vLLM, llama.cpp) no longer blocked by SSRF check
- **TagAnalyzer health check** — Backend checks if LLM provider is reachable before enabling; silent fallback to keyword tagging
- Updated CONVERSION-GUIDE.md and GAPS.md with Codex column

### v1.2.1 (2026-07-08)

- **Loop Engineering Guardrails** — Inspired by [loop-engineering](https://github.com/cobusgreyling/loop-engineering):
  - Loop Constraints (path denylist, execution limits, push/merge safety)
  - Token Budget Tracking via KB (daily cap, 80% warning, 100% hard stop)
  - Circuit Breaker (closed/open/half-open, 30min cooldown, user override)
  - Run Log per ticket (append-only with tokens column)
  - Phased Autonomy (L1 report-only / L2 assisted / L3 unattended)
  - Failure Mode Catalog (7 patterns: infinite loop, verifier theater, token burn, etc.)
- **Engineering Skills** — Inspired by [mattpocock/skills](https://github.com/mattpocock/skills):
  - Domain Glossary via KB (BA extracts terms in Phase 1, all agents consume)
  - Two-Axis Code Review (Standards + Spec axes run parallel before QA)
  - DEV Bug Diagnosis Loop (6-phase: feedback loop → reproduce → hypothesise → instrument → fix → cleanup)
- **41 steering files** bundled (up from 32)
- Install instructions updated for v1.2.1

### v1.2.0 (2026-07-08)

- **Local tools discoverable in MCP** — `stream_write_file` and `embed_image` now appear in `tools/list` with description + inputSchema
- **`embed_image` fully implemented** — Processes markdown files: replaces local PNG/JPG image refs with base64 data URIs, outputs self-contained `-embedded.md`
- **`stream_write_file` param fix** — Now accepts both `file_path` (preferred) and `path` arguments
- **`injectLocalTools()` in wrapper** — Local tool definitions merged into backend `tools/list` responses (deduplicated)
- Install instructions updated for v1.2.0

### v1.1.0

- Thin client architecture (extension → backend HTTP)
- 9 SDLC agents with Scrum Master orchestration
- Knowledge Base UI (5 panels)
- Chat panel with multi-LLM support
- Code intelligence (Symbol Search, Impact Analysis)
- Salesforce project indexing

