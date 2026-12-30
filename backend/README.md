# Code Intelligence Backend

<p align="center">
  <strong>Standalone MCP HTTP server — the brain behind Kiro SDLC Agents extension.</strong><br>
  Code intelligence, Knowledge Base, orchestration, and 60+ MCP tools.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-1.56.2-blue?style=for-the-badge" alt="Version">
  <img src="https://img.shields.io/badge/tools-66+-teal?style=for-the-badge" alt="Tools">
  <img src="https://img.shields.io/badge/node-%3E%3D18-green?style=for-the-badge" alt="Node">
</p>

---

## What Is This?

This is the **backend server** that powers the [Kiro SDLC Agents extension](../kiro-sdlc-agents/). The extension is a thin client — all heavy lifting (KB storage, code indexing, embeddings, tool execution) happens here.

**You must run this server before using the extension.**

---

## Quick Start

```bash
# 1. Install dependencies
npm ci

# 2. Build
npm run build

# 3. Start server
npm start
```

Server starts at **http://localhost:48721**. Verify it's running:

```bash
curl http://localhost:48721/health
# → {"status":"healthy","version":"1.53.0","uptime":5,"tools_loaded":52}
```

### Development Mode (auto-reload)

```bash
npm run dev
```

---

## Configuration

All configuration via environment variables. Every variable is optional with sensible defaults:

| Variable | Default | Description |
|----------|---------|-------------|
| `CODE_INTEL_PORT` | `48721` | HTTP server port |
| `CODE_INTEL_HOST` | `0.0.0.0` | Bind address (default all interfaces) |
| `CODE_INTEL_DATA_DIR` | `.code-intel` | Data directory for DB and models |
| `KB_CRAG_ENABLED` | `true` | Corrective RAG (evaluate, rewrite, fallback chain); hot-reloadable in Admin Configuration → `kbRag` |
| `KB_SELF_RAG_ENABLED` | `true` | Self-RAG pre-retrieval necessity gate; hot-reloadable in Admin Configuration → `kbRag` |
| `KB_SELF_LEARNING_ENABLED` | `true` | Auto-score cited entries and queue promotion candidates; hot-reloadable in Admin Configuration → `kbRag` |
| `CODE_INTEL_DB` | `index.db` | SQLite database filename |
| `CODE_INTEL_ONNX_MODEL` | `models/model.onnx` | ONNX embedding model path |
| `CODE_INTEL_ORCHESTRATION` | `orchestration.json` | Child MCP servers config |
| `CODE_INTEL_LOG_LEVEL` | `info` | Log level: debug, info, warn, error |

Example with custom port:

```bash
CODE_INTEL_PORT=9000 npm start
```

---

## Connecting the Extension

After starting the server:

1. Open Kiro/VS Code with the extension installed
2. Command Palette → "Kiro SDLC: Settings"
3. Go to "Server Settings" tab
4. Set Backend URL to `http://localhost:48721`
5. Click "Test Connection" — should show ✅ Connected

The extension's default URL is already `http://localhost:48721`, so if you run with defaults it connects automatically.

---

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/health` | GET | Server health + uptime + tool count |
| `/mcp/tools/list` | GET | List all registered MCP tools with schemas |
| `/mcp/tools/call` | POST | Execute an MCP tool |
| `/api/dashboard` | GET | KB dashboard data (health score, metrics) |
| `/api/graph` | GET | Knowledge graph nodes and edges |
| `/api/tags` | GET | Tag taxonomy and entry counts |
| `/api/quality` | GET | Quality score distribution |
| `/api/analytics` | GET | Search analytics and trends |
| `/api/index/source` | POST | Upload source files for indexing |
| `/api/index/document` | POST | Upload document for KB ingestion |

### Tool Call Example

```bash
curl -X POST http://localhost:48721/mcp/tools/call \
  -H "Content-Type: application/json" \
  -d '{"tool_name": "mem_search", "arguments": {"query": "authentication flow"}}'
```

---

## Modules & Tools

| Module | Tool Count | Key Tools |
|--------|-----------|-----------|
| **Memory** | 17 | `mem_search`, `mem_ingest`, `mem_ingest_file`, `mem_graph`, `mem_consolidate`, `mem_promote` |
| **Masking** | 3 | Read-time PII/credential/business logic redaction with role-based access control |
| **Code Intel** | 15 | `code_search`, `code_symbols`, `code_callers`, `code_impact`, `code_dependencies` |
| **Orchestration** | 6 | `find_tools`, `execute_dynamic_tool`, `orchestration_status`, `toggle_tool` |
| **Analytics** | 5 | `complexity_analysis`, `find_hot_paths`, `find_duplicates`, `find_dead_code` |
| **KB Graph** | 5 | `mem_map`, `mem_discover`, `git_search`, `git_index` |
| **Web** | 6 | `fetch_url`, `web_search`, `git_clone_browse`, `download_file`, `api_call`, `read_webpage` |
| **Utility** | 4 | `stream_write_file`, `drawio_auto_layout`, `drawio_export_png`, `agent_log` |

---

## Architecture

```
backend/
├── src/
│   ├── index.ts                  # Entry point — init modules, start server
│   ├── config/BackendConfig.ts   # Env-based configuration (zod validated)
│   ├── server/
│   │   ├── HttpServer.ts         # Hono HTTP server setup
│   │   ├── routes/               # Health, tools, API endpoints
│   │   └── middleware/           # Localhost-only, request-logger, error-handler
│   ├── modules/
│   │   ├── ModuleRegistry.ts     # Module lifecycle manager
│   │   ├── memory/               # SQLite + ONNX embeddings, mem_* tools
│   │   │   └── masking/         # KSA-296: Sensitive data masking middleware
│   │   ├── code-intel/           # AST indexing, search, symbols
│   │   ├── web/                   # KSA-297: Internet/network tools (fetch, search, browse, download, API, render)
│   │   ├── orchestration/        # Child MCP server management
│   │   ├── analytics/            # Quality scoring, metrics
│   │   ├── kb-graph/             # Knowledge graph operations
│   │   └── utility/              # Misc utility tools
│   ├── engine/                   # Indexing engine (file scanner, parsers)
│   ├── tool-router/              # Route tool calls to correct module
│   ├── viewer/                   # Admin portal web UI
│   └── types/                    # Shared type definitions
├── dist/                         # Compiled output (npm run build)
├── package.json
├── tsconfig.json
└── vitest.config.ts
```

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Runtime | Node.js >= 18 |
| HTTP Framework | Hono (lightweight, TypeScript-first) |
| Database | @sqlite.org/sqlite-wasm (FTS5 full-text search) |
| Embeddings | onnxruntime-node + paraphrase-multilingual-MiniLM-L12-v2 |
| AST Parsing | web-tree-sitter (multi-language) |
| File Watching | chokidar |
| Validation | Zod |
| Logging | Pino (structured JSON) |
| Testing | Vitest + Playwright (E2E) |

---

## Security

- Binds to `0.0.0.0` by default — restrict via middleware or firewall for production
- Localhost-only middleware rejects non-local requests
- No authentication required (local tool, same machine)
- Process isolation from IDE (separate PID/memory)
- **KB Sensitive Data Masking** (KSA-296): Read-time redaction of PII, credentials, and business-sensitive content based on requester role. Credentials always masked (fail-closed), PII masked for non-admin (fail-open). Audit trail for all masking events.

---

## Testing

```bash
npm test                  # All tests (once)
npm run test:unit         # Unit tests only
npm run test:integration  # Integration tests
npm run test:e2e-api      # E2E API tests
npm run test:e2e-ui       # E2E UI tests (Playwright)
```

---

## Troubleshooting

### Port already in use

```bash
# Find what's using port 48721
netstat -ano | findstr :48721
# Kill it
taskkill /PID <pid> /F
# Or use a different port
CODE_INTEL_PORT=9000 npm start
```

### Database locked

Only one server instance should access the database at a time. If you see "database is locked" errors, make sure no other backend process is running.

### ONNX model not found

The embedding model is expected at `.code-intel/models/model.onnx`. Download it:
- Command Palette → "Kiro SDLC: Download Embedding Model"
- Or manually place an ONNX model at the configured path

---

## Related

- [Extension](../kiro-sdlc-agents/) — The IDE extension that connects to this server
- [Orchestration Config](../.code-intel/orchestration.json) — Child MCP server inventory
- [Root README](../README.md) — Full platform overview

---

## Changelog

| Version | Date | Ticket | Changes |
|---------|------|--------|---------|
| 1.56.2 | 2026-12-31 | SA4E-489 / CI | **Admin, MCP, NVIDIA Provider & CI Hardening** (`356e7bbe`, `70813d75`, `0e348327`, `aa91c8c5`): **(1) Migrations Console** — guarded `VectorDrainExecutor` (`v467-vector-drain`), `BacklogExecutor` (`b468-backlog-drain`, `verify` + `stateFingerprint`), and `vector-state.ts` (`v467-vector-migrate`) against missing prerequisite columns/tables (`not-applied` instead of `LEDGER_UNREADABLE`); clamped `VectorExecutor.rollbackApply` `changes >= 0`; added `vector-drain-status.test.ts` (3/3). **(2) MCP Servers** — added `McpSecretPreserve.ts` (+4 tests) restoring masked `***` secrets on `PUT` for `env`/`headers`/`args`/`url` across admin & config routes; fixed `Args` editing (`argsText` on Add/Edit), explicit `null` clearing on `stdio` ↔ `httpStream`/`sse` switch, `restartMcpServer` using `row.name`, and `reconnectAfterUpdate` checking `full.disabled`. **(3) NVIDIA NIM & LLM Config** — added `nvidia` provider (`https://integrate.api.nvidia.com/v1`) in `types.ts`, `LLMService.ts`, `config-llm.ts`, `enrichment.ts`, and Admin Portal UI; added `resolveLlmApiKey()` for `/llm/models` and `/llm/test`; guarded `JSON.parse` on upstream errors; stripped trailing `/` (`config-llm.ts`, `OpenAIAdapter`, `OllamaAdapter`); masked secrets on config reset routes; clamped `/api/admin/audit` pagination; validated merged DB `baseUrl` in `llm-config.ts`; unified `PROVIDER_DEFAULTS`, sequential `switchLlmProvider()`, and `NaN` blur guard. **(4) CI & Supply-Chain** — aligned backend/integration/E2E suites with `SA4E-487/488/489`, allowlisted 11 new upstream `tar` `7.5.x` GHSAs in `scripts/audit-gate.mjs` → **CI 7/7 PASS (`52833481397`)**, **Docker multi-arch PASS (`52796168277`)**. |
| 1.56.0 | 2026-12-27 | SA4E-459 / SA4E-479 / SA4E-481 / SA4E-483 / SA4E-335 | **Major v1.56.0 — 2 Epics + Docker Release Readiness** (branch `SA4E-445`, version unchanged): **(1) Epic `SA4E-459` KB RAG Pipeline (`460–481`)** — `knowledge_chunk` store w/ page metadata (`SA4E-460`), **Hybrid Search default ON** + legacy-DB lexical degrade (`SA4E-461`), `mem_generate` grounded citation contract + output guard (`SA4E-462`), overlapping masking leak fix (`SA4E-463`), vector store migration/drain/rollback + VI/cross-language citations `0/6 → 6/6` (`SA4E-467`/`468`), CRAG query rewrite & self-learning (`SA4E-470`/`474`), PG parity (`SA4E-473`/`478`), branch/worktree `ref_name` isolation + canonical `m010` preservation (`SA4E-481`), Admin Migrations Console w/ 12 RBAC endpoints + live `pg_dump -Fc` streaming + SHA-256 backup/retention + CLI dedupe `+387 / -2,729` lines (`SA4E-479`). **(2) Ingestion & Embeddings** — `inline-image-extract.ts` (base64 → VLM/OCR), `ke_tsvector_update()` cap protecting `tsvector`, `POST /api/embeddings/embed` reusing `EmbeddingService`, idempotent `ensureActionPatternSeeds()` boot migration (6 bilingual EN/VI patterns). **(3) Epic `SA4E-411` / `SA4E-483` Backend Tool Policy (`PASS` — 12/12 `FIXED`)** — `mcp_tool_policies` (`visibility`, `outputMasking`, `requireApproval`) enforced across discovery/call/`execute_dynamic_tool`, Admin Portal inline policy table, persistent `DatabaseAdapter` + `getOwningServer` wiring (`NEW-483-01`/`02`), `MCP_ACCESS`-first (`SEC-483-10`), distinct reason codes + structured `logger.warn` (`324/324` tests PASS). **(4) Production Docker Image & CI Hardening (`SA4E-335`)** — `backend/Dockerfile` bundles **`drawio` Desktop CLI `24.7.8` + `xvfb-run`** (`ENABLE_DRAWIO=true`), **`markitdown-mcp`**, and **`markdown-exporter-mcp-local`** (`python:3.12-slim-bookworm` matching Bookworm `glibc 2.36` ABI + import smoke checks), `ENV SDLC_MCP_ALLOWED_COMMANDS`, `seedBundledMcpServers()` (verified E2E: `markitdown` 1 tool + `markdown-exporter-local` 6 tools); `.github/workflows/build-push-backend.yml` gated strictly to `main`/`master` & `v*.*.*` tags; patched `cross-spawn@7.1.1`, `http-cache-semantics@4.3.0`, Debian `login`/`passwd` → **CI run `52153805166` PASS (0 CRITICAL/HIGH)**. |
| 1.56.0 | 2026-12-12 | SA4E-445 | Real-LLM E2E Pre-UAT Gate — vòng 6 (5 trụ cột 16K) + vòng 6.1 (2 nhóm defect code thật). Nhóm A [P0]: worker `stopReason='aborted'` không còn bỏ qua `forcedTurn` (nhánh `turnOrigin==='peer'` dùng `collector.finalStepText`; `needsSynthesis` nhận `aborted`; policy giữ nguyên verify-only). Nhóm B [P1]: seam `disableThinking` — lượt recovery/report truyền `{ disableThinking: true }` làm đối số thứ 5 của `promptTurn`; `applyBatch` giữ cờ khi nối tiếp batch. Mutation proof 19/19 PROVEN (residue 0), test mới 18/18 PASS, full extension 770 file / 5.927 pass + 2 skip / 0 fail, tsc 0/0, canonical gate #27 PASS (`GATE_FAIL=0`, bundle repo == installed byte-exact), live E2E `--mode full`: r7 CODE FAIL 16/19 (chỉ do I2 — citation ngoài cửa sổ 3 dòng, KB-ID không bị đảo) và **r8 PASS 19/19** (`E2E_EXIT=0`, READY FOR USER UAT; H=38,34 ΔH=0, G1=100, G1B=PASS, G4=100, I1/I2/I3=OK, HV=0). Đo live: coverage `forcedTurn` của worker `aborted` 67% → 100%, `[INCOMPLETE SYNTHESIS]` 3 → 0, G4 73% → 100%, reasoning lượt viết báo cáo cuối 2.516 → 0 ký tự. Còn tồn đọng: G2=0, G3=25, G5=26,6, `shipReady=false` (giới hạn model 9.2B). Round633 (user review độc lập): vá 2 lỗi thật ở Phần 1 `UNSCANNED DIRS (real)` — `isCovered` hiểu scope batch (`#files=…`) + `resolveScopes` dùng `gapRoots` đúng khi `scopes` undefined; 4 test mới, mutation proof 3/3 KILLED; gate #48 FAIL (SIZE=1) → tách helper → gate #49 PASS `GATE_FAIL=0`. Version sync root/backend/extension → 1.56.0; release 2026-12-12: merge `SA4E-445` → `main`, tag `v1.56.0`, push `main` + tag; `shipReady=false` giữ nguyên (giới hạn model `qwen-text` 9.2B). |
| 1.55.22 | 2026-12-10 | SA4E-449 | Workspace Indexing fixes (3 issues): **A — sync race**: extension polls `/api/index/progress` until `idle` before `mem_sync_code` (eliminates "No code symbols found" false success); **B — per-file status**: new `index_file_status` table (PENDING → INDEXING → INDEXED/FAILED → SYNCED, UUID PK, unique constraint, 4 indexes) persisted across reloads, temp files cleaned transactionally after INDEXED; **C — 36 file failures**: structured per-file failure reporting with reasons. New endpoints `GET /api/index/file-status`, `POST /api/index/retry-failed`; structured `mem_sync_code` response `{status, symbolCount, reason}`; canonical `IndexPollTimeoutError`; snake_case DTO alignment. Split 3 files >200 lines (BR-18): FileStatusRepository/indexer-file-batch/indexing-engine → 6 modules. Supply chain: +2 tar GHSAs allowlisted (tar 8.x breaks node-gyp, SA4E-446 root cause); Dockerfile production full `apt-get upgrade` (deb12u4 clears 10 OS HIGH CVEs); `.trivyignore` format fix + tar CVE-2026-140118/140119. Tests: backend 3,910/3,910 PASS, extension 3,648/3,651 (3 pre-existing env failures). CI 15/15 GREEN. |
| 1.55.21 | 2026-12-07 | SA4E-446 | CI/Docker build fixes: removed `npm install -g npm@latest` + `npm config set allow-git` from Dockerfile + CI workflow (npm 10.x handles git deps natively; `allow-git` renamed to `allow-scripts` in npm 11+); Docker `npm ci` → `npm install` (git deps like tree-sitter-jsp unsupported by `npm ci` in non-interactive builds); `glob` override synced 14.0.4 → ^14.0.7 (EOVERRIDE conflict); `minimatch` → 11.0.9 via overrides (fixes 4 GHSA audit groups); tar kept at 7.5.23 (tar 8.x breaks node-gyp v12.4.0 for tree-sitter native bindings) + 20 tar CVEs in `.trivyignore` and 19 tar GHSAs in `scripts/audit-gate.mjs` allowlist (documented root cause + revisit trigger: when node-gyp/tree-sitter support tar 8.x → bump tar, remove allowlist entries). 8 commits on `dnguyenminh/SA4E-446`, both CI PASS. |
| 1.55.21 | 2026-11-15 | SA4E-393 | CI dependency sync (npm install `--include=optional` removal, lockfile regeneration, ESLint sync, git deps); UG Writing Standard rollout + SA4E-393 UG rewrite to end-user format v1.2 with real screenshots; SA4E-394 Multi-worktree base_dir hardening; Version sync root/backend/extension → 1.55.21 |
| 1.55.3 | 2026-10-23 | SA4E-380 | Content Proxy for child MCP tools — backend `content-proxy/` layer: convention detection + overrides, in-place schema adaptation, invocation adaptation (strict base64), transport-agnostic artifact retrieval (25 MB cap), multi-file `outputs[]`, host-path stripping; zero new tools. Extension output-proxy fail-loud. Backend content-proxy tests 21/21; live 6/6 exporters. Docs: BRD/FSD/TDD/STP/STC/SECURITY-REVIEW (F-01 binding). |
| 1.55.2 | 2026-10-23 | SA4E-369 | Fix: Pega config save reverts to default — `updatePegaConfig` uses new dotted keys (`pega.endpoint`, `pega.username`); `WORKSPACE_SCOPED_KEYS` + tests updated. |
| 1.55.1 | 2026-10-23 | SA4E-369 | Unified config reads — ALL reads via `getSetting` (zero direct `config.get`); one-time migration runner; runtime fallback removed. 3,247/3,247 pass. |
| 1.55.0 | 2026-10-23 | SA4E-369 | Config keys standardization — 42 settings dot notation, 21 keys renamed + 2 new (`pega.appName/appVersion`); auto-migration. |
| 1.54.0 | 2026-10-21 | SA4E-369/370/373/374/375 | PeerBus release (agent-to-agent messaging), 77 extension test failures fixed, ide_launch DevToolsActivePort fix, backend test alignment (SA4E-374 SRP + SA4E-375 deterministic projectId/auto-upsert), CI fully GREEN (3,330 backend + 3,224 extension tests). |
| 1.53.0 | 2026-10-15 | SA4E-360 | Version sync with extension release v1.53.0 (Multi-Resolution Context Supply P1 — skeleton + agentic loading, UAT-verified; backend runtime unchanged).
| 1.48.0 | 2026-10-10 | SA4E-341 | Version sync (E2E testing framework delivered in standalone `e2e/` package — no backend runtime changes). Also includes SA4E-335 DB-layer 6 bugfixes (memoized id-column check, literal-safe placeholder translation, identifier quoting SQLi guard, safeExec SQLSTATE filter, writable test-backend data dir), SA4E-349 auth 401 fail-loud fixes, SA4E-350 Pega '@baseclass' appliesTo passthrough fix, enrichment retry scoped via X-Project-Id + runtime settings module. |
| 1.47.1 | 2026-10-04 | — | Fix Docker CI fail (Trivy CVE-2026-103111 libpcre2-8-0 HIGH), defensive JSON parse on `/auth/refresh`, SA4E-100 Pega BELONGS_TO edges. |
| 1.47.0 | 2026-10-02 | — | New endpoint `GET /api/v1/enrichment/failures?limit=N` (clamp 1–1000, default 200) returns full FAILED enrichment task list from `pending_tasks` with resolved source, error, retry count, timestamp (`PendingTaskRepository.listFailedDetailed`). Surfaces ingest failures to the extension beyond the 10-item status tooltip. |
| 1.46.2 | 2026-09-28 | — | Version sync (no backend code changes; packaging fix lives in `extension`: missing direct `yargs` dep for vendored devtools barrel). |
| 1.46.1 | 2026-09-28 | — | Version sync patch: align `root`/`backend`/`extension` to 1.46.1; README badges + health example + changelogs updated. No runtime code changes since 1.46.0. |
| 1.46.0 | 2026-09-27 | SA4E-289/324..332 | SA4E-289 epic (Option C): LangGraph decommission + Pi SDK cutover, shared kernel `extension/src/mcp/`. SA4E-324..330 small-model wave (`LlmProvider.countTokens()`, budget gate REJECT >95%/WARN >85%, compression, routing, compaction). Security: 4 High + 17 Medium fixed, 0 Critical. 20 test.todo implemented; suites green. |
| 1.45.0 | 2026-09-26 | SA4E-232/233/234/331 | Storage migrated off better-sqlite3 to @sqlite.org/sqlite-wasm (async-first DatabaseAdapter; dead admin Express portal, MemoryDb, DiskBackedSet, native-binding resolver removed; taskWorker concurrency 8→64). Wasm migration root-cause fixes: SqliteWasmAdapter shares one live DB per resolved file path (refcounted — sibling adapters no longer diverge), BigInt lastInsertRowid → Number (mem_ingest crash), graph-analysis stack fully async, HttpServer.start awaits schema bootstrap. ANTLR Pega expression parser (SA4E-233, ISNULL operator). SA4E-331 cross-project memory isolation + PROJECT scope dispatcher. Extension: PegaStreamIngester auth header, NativeAddonManager removed. better-sqlite3 remnants purged. Unit 3079 ✓ · e2e 173/173 ✓. |
| 1.44.0 | 2026-09-23 | SA4E-320/323 | Extension-side release: opt-in HTTPS bypass for remote backend (workspace-scoped `allowInsecureRemote`, runtime apply without reload, restrictedConfigurations + trust gate, Pega endpoint HTTPS enforcement); per-workspace isolation of Pega/Atlassian settings with keychain namespacing + one-time migration. No backend runtime code changes — version aligned. |
| 1.43.0 | 2026-09-22 | SA4E-262 | Multi-provider SSO unified on `sso_providers` (Entra/Google/GitHub, Strategy pattern). Entra email verification via Microsoft `xms_edov` claim (Entra omits standard `email_verified`); loopback SSO sessions no longer User-Agent-bound so extension `/api/admin/auth/me` works; JIT provisioning rejections return `403 provisioning_rejected` with a clear reason. |
| 1.42.2 | 2026-09-11 | SA4E-257 | Wire DB-backed MCP server config to McpClientManager: McpServerConfigRepository loads `mcp_servers` table, initializeAll reads enabled servers from DB, real-time hooks auto connect/reconnect/disconnect on CRUD, transport normalization `streamable-http → httpStream`, mock logs removed. Regression tests pass. |
| 1.42.1 | 2026-09-10 | SA4E-258 | Tenant scope stamping for tool execution: `/api/tools/execute` + `/api/code/search` stamp trusted scope onto tool args via canonical `__projectId`/`__userId` (not only `_projectContext`), fixing code-intel tools (fail-closed on missing `__projectId`) that returned "No results found". Covers MCP call path (mcpServer) + KB API route. Graph migrator idempotency, query-layer scope resolution, indexing-engine fixes. KB Graph: FileContainsSymbolStrategy dir-based match for LWC/Aura components (LWC_COMPONENT no longer isolated). Regression tests added (tools-execute-scope, orchestration dynamic IT, mcpServer calltool IT). |
| 1.42.0 | 2026-09-08 | SA4E-301 | Multi-language tree-sitter parsers (C/C++/C#/PHP/Ruby/Scala/Swift/Kotlin) via shared GenericTreeSitterParser + regex fallback; symbol-kind fixes (struct/enum naming, method promotion, variable/property/constant separation, dedupe). Salesforce indexing (Apex/LWC/Aura/Visualforce/meta) with grammars copied to dist. KB Graph edges rebuilt from `relationships` (MembershipEdgeStrategy CONTAINS + FileContainsSymbolStrategy + inherits/implements resolve-by-name); auto-heal backfill (ensure-sa4e-301), unused edge tables dropped (303), unique index (302). Enrichment dedup (single CodeEnrichmentTaskCreator + PENDING guard, orphan task cleanup 300). Continuous budget-driven KB Graph LOD renderer. Node.js 22 LTS. |
| 1.38.0 | 2026-08-25 | SA4E-214 | Extension-driven schema creation for Pega rule types. Dual-strategy harness analysis (HarnessParser + LlmSectionExtractor fallback for stream-rendered harnesses), new `/api/v1/pega/schema/{analyze,store,find,update}` endpoints, schema-guided code enrichment. Fixed: TaskWorker delegates CODE_ENRICHMENT to CodeEnrichmentHandler (Pega flow summary/pseudo_code), enrichment percent Math.floor, admin static vendor asset MIME type. Backend 2634 tests ✓. |
| 1.37.2 | 2026-08-24 | — | Proxy bug fix: global-fetch-patch defensive fallback for curl/powershell mode, cookie jar persistence, followRedirects, workspace-scoped config, PowerShell CLM compat, pwsh binary. SA4E-204/205/206 parallel orchestration docs. |
| 1.37.0 | 2026-08-24 | SA4E-193 | Config Commands — 4 slash commands (/create-new-agent, hook, steering, skill) with ValidationGate schema enforcement (closes GAP-01, fixes D-1..D-7), offline-safe template fallback. Consolidated release carrying SA4E-190 content. Ext tests 1621 ✓ · Backend 2621 ✓ |
| 1.35.0 | 2026-08-23 | SA4E-190 | SDLC Pipeline Autonomy L3 Reset & Rebuild. New backend module `backend/src/sa4e-190/` with PipelineController, StatusManager, repository, unit/integration/e2e tests. Merge origin/main into dnguyenminh/SA4E-190, lint fixes applied. Tests PASS. |
| 1.33.1 | 2026-08-23 | SA4E-189 | Extension hot-reload for .code-intel agentics — no backend changes. ChatStateManager watches agents/steering/hooks/skills with 300ms debounce, recursive patterns. Unit+e2e tests added. |
| 1.32.0 | 2026-08-19 | SA4E-184/186 | Web search native in extension (DuckDuckGo Lite, no SearXNG). Agent runtime routing with dynamic slash menu. WebModule removed from backend. |
| 1.31.0 | 2026-08-19 | SA4E-196 | Fix GraphSyncService drops Pega symbols on re-index. readTopSymbols() now includes pega_* kinds via LIKE pattern. |
| 1.30.1 | 2026-08-19 | SA4E-175/176/178/179 | Bug fixes: KB offline resilience, auth gate signaling, orphan task cleanup, CODE_ENRICHMENT rename. |
| 1.26.0 | 2026-08-14 | SA4E-155 | On-demand KB entry enrichment: priority queue (HIGH/NORMAL column), configurable polling timeout (15s default), 3-tier fallback, COALESCE first-write-wins, ConfigService (Admin UI > ENV > Default), PendingTaskRepository priority-aware claimBatch(). |
| 1.19.1 | 2026-07-31 | SA4E-81 | Version alignment with extension release. No backend code changes in this release. |
| 1.18.0 | 2026-07-31 | SA4E-79 | Client-Side LLM Knowledge Enrichment hardening: `handleIngestFile`/`handleIngest` always mark `pending` + enqueue TAG_ENRICHMENT (NEW-01/NEW-06/NEW-10), TaskWorker tags/structured_map conditional updates as race guards (NEW-03), USER-scoped entries enrichable without projectId (NEW-07), pending section LIMIT 3→10 (NEW-09). FTS fix: `knowledge_fts` auto-rebuild at startup when empty — restores `mem_search` for pre-existing entries. |
| 1.17.0 | 2026-07-30 | SA4E-77 | Pega Knowledge Graph: categorized node types (PROCESS, DECISION, DATA_MODEL, UI, etc.), config-driven mapping (`pega-categories.json`), Pega-mode color switching in graph legend. Code/KB split uses entry_id prefix. Dashboard includes Pega rules in codeSymbols. isPega flag in /positions API. |
| 1.16.0 | 2026-07-25 | — | Memory Evolution Levels L4-L6 (Collective Graph, Skill/Procedural Memory, Reflective Consolidation) implemented with real backend services and graph algorithms. Admin configuration checks resilience for Zen Upstream, TaskWorker endpoints, user management, and dynamic Admin Web UI. |
| 1.15.0 | 2026-07-24 | SA4E-49/50/51 | PostgreSQL adapter with async DatabaseAdapter. KB tag scope fix (USER→PROJECT, now 4k+ tags visible). JWT auth, RBAC tools, config tracking. DI Container, ModuleFactory, EventBus. Agent sync to kiro/claude-code/codex-openai/github-copilot. |
| 1.14.0 | 2026-07-19 | SA4E-48 | Extension `WrapperServer` MCP Streamable HTTP compliance: `initialize` handshake, `ping`, `notifications/initialized`, `GET /mcp` SSE — fixes VS Code `-32601` stop/restart loop + OpenCode SSE `endpoint` event fix |
| 1.13.0 | 2026-07-19 | — | Presentation servers (FastAPI + Next.js), Electron desktop app, architecture diagrams, utility scripts |
| 1.12.0 | 2026-07-19 | — | Version bump + README sync across all packages |
| 1.11.0 | 2026-07-18 | SA4E-42/47 | DatabaseAdapter refactoring (engine, memory, graph, indexer) + LLM Context Chain for document indexing (analyzer, prompts, TaskWorker, structured_map, full content extraction). 66 files, 570 tests pass. |
| 1.10.1 | 2026-07-16 | — | Bump version + update README |
| 1.9.0 | 2026-07-15 | — | Agent Sync to All Platforms — 9 agent prompts synced to 5 conversion targets + root `.claude/` and `.opencode/` folders |
| 1.8.1 | 2026-07-15 | SA4E-38 | Smart KB Ingest: `mem_smart_ingest` + `mem_smart_ingest_cleanup` tools using local Ollama LLM for semantic evaluation before KB ingestion. ClassifyService + SmartIngestHandler. |
| 1.8.0 | 2026-07-15 | SA4E-36 | Multi-tenant RBAC: Project isolation via X-Project-Id header, per-user KB scoping, access group permissions, impersonation. |
| 1.7.0 | 2026-07-15 | SA4E-37 | Health Check & Auto-Reconnect: HealthMonitor (parallel pings), ReconnectManager (exponential backoff + jitter), ConnectionStateTracker (state machine + events), TransportFactory. McpClientManager refactored as Facade. 54 unit tests. |
| 1.6.0 | 2026-07-15 | SA4E-34 | Multi-database Support: DatabaseAdapter strategy pattern, PostgresAdapter, MysqlAdapter, MigrationService, Admin UI database tab |
| 1.5.0 | 2026-07-13 | SA4E-125 | Pipeline Refactoring v2-v6: index-based routing, PipelineDefinition in state, sandboxed hot-swap, resolvePhaseIndex() realignment, orphan detection, skip/cancel decisions, 3-layer skip fix, Ghost Context Barrier. LangGraph restructured into core/pipeline/agents/engine/subgraphs/workflow/helpers/hooks/vscode. 13 architecture diagrams. |
| 1.1.0 | 2026-07-03 | KSA-297 | WebModule — 6 internet/network tools: fetch_url, web_search, git_clone_browse, download_file, api_call, read_webpage. SSRF guard, rate limiter, content truncation. |
| 1.0.1 | 2026-07-02 | KSA-296 | Sensitive Data Masking — PII/credential/business logic redaction middleware |
| 1.0.0 | 2026-06-15 | — | Initial release — Code Intelligence, Memory, Orchestration |

---

## License

MIT

