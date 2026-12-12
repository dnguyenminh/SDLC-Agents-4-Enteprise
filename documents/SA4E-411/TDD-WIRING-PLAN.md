# SA4E-411 — End-to-End Wiring Plan (5 Gaps)

| Field | Value |
|---|---|
| **Epic** | `SA4E-411` (16K Code Agent Architecture) |
| **Author** | SA Agent |
| **Status** | Ready for Implementation |
| **Scope** | Wire 5 runtime gaps from TA Audit `d24392db` (Producer → Storage → Consumer, ZERO stubs/mocks) |
| **Constraints** | Files ≤ 200 lines, functions ≤ 20 lines, SOLID, legacy F2/F4/SDLC Chat non-breaking |

---

## 1. End-to-End Architecture (5 Gaps Wired)

```text
[Workspace Files / Git]
        │
        ▼ (Gap #1: IndexingEngine.runFullIndex → SnapshotIndexBridge)
[SnapshotIndexPipeline (Stages A..J)]
  A:Repo/Git → B:source_file_revision → C:code_module → D:code_symbol
  → E:dependency_resolution_snapshot (per-lang) → F:symbol_relationship (per-lang)
  → G:reconcile → H:ensureSnapshotChunks + embedSnapshotChunks (EmbeddingService)
  → I:validate → J:atomic BUILDING→READY + repository_ref_index_state
        │
        ├───────────────────────────────────────────────────────────┐
        ▼ (Gap #2: createHost → EngineSessionClient)                ▼ (Gap #1/3: RepoMap + 4 Core Tools)
[POST /api/engine/sessions] ──► chat_session (pinned snapshot)     [POST /api/engine/repo-map]
[POST /api/engine/runs]     ──► agent_run + agent_event (run_seq)  [MCP: search_symbols | get_file_skeleton |
[GET  /api/engine/runs/:id/resume] ◄── loadRunState/summarize           read_code_block | query_call_graph | get_repo_map]
        │                                                           ▲ (Real async EmbeddingService query embedder)
        ▼ (Gap #3: SessionHost + ToolLoadout + Bridge Auto-Pin)     │
[Extension SessionHost (create-host.ts)] ───────────────────────────┘
  • Injects Dynamic RepoMap (≤1,500 tok) into BudgetGate + agentsFilesOverride
  • Allows 4 Core Tools + get_repo_map in ROLE_TOOL_PREFIXES & TOOL_ALLOWLIST
  • Auto-injects pinned { session_id, index_snapshot_id } in bridge-execute-handler
        │
        ▼ (Gap #4: Intra-Turn Gate + Turn Loop)
[governIntraTurnRequest → scratchpad-eviction.ts]
  • Parses <scratchpad> → extracts referencedEvidenceIds() (exempt) + inUse code (exempt)
  • At >75% historyBudget → batchEvict (S = Age*200 + Tok - Ref*1000) → [evicted tool_call_id=...]
        │
        ▼ (Gap #5: Safe Write Path + Sandbox + Durable SSE)
[POST /api/engine/runs/:id/patches/stage]   ──► change_set + staged_patch + approval_request
                                                + SseEventTransport.publish(APPROVAL_REQUESTED)
[POST /api/engine/approvals/:id/decision]   ──► APPROVED | REJECTED + agent_event
[POST /api/engine/runs/:id/patches/:cs/apply] ► PatchProtocol (atomic tmp+rename) + PATCH_APPLIED
[POST /api/engine/sandbox/exec]             ──► buildArgVector + validateContainerLimits + execFile(shell:false)
        │
        ▼ (Durable SSE Stream + Last-Event-ID Reconnect)
[GET /api/engine/runs/:runId/events] ──► EngineSseClient ──► Chat / PlanCanvas live events
```

---

## 2. Detailed Wiring Design (Gap #1 → Gap #5)

### Gap #1 — Index → Snapshot + AST Chunk/Embed + RepoMap + Real Query Embedder (`SA4E-413/414/415/418/419`)

**Root cause in current codebase:**
1. `IndexingEngine.runFullIndex` (`backend/src/engine/indexer/indexer-run-full.ts`) only writes legacy tables (`files`, `modules`, `symbols`, `graph_edges`).
2. `EmbeddingService.getInstance().generateEmbeddingDetailed(text)` (`backend/src/engine/parsers/embedding/EmbeddingService.ts`) is **async**, while `CoreAgentTools`, `SearchDeps`, and `embedSnapshotChunks` currently require sync `(text: string) => Buffer`, forcing `unavailableQueryEmbedder` to throw.
3. `RepositoryMapService` (`backend/src/engine/map/repo-map-service.ts`) has no HTTP route or MCP handler.

**Files to Create / Edit:**

| File | Action | Est. Lines | Responsibility |
|---|---|---|---|
| `backend/src/engine/chunking/async-embedder.ts` | Create | ~75 | `createEngineEmbedder()` wrapping `EmbeddingService.getInstance()` → `Promise<Buffer>` (Float32 LE, 384 dims) + `resolveEmbedModelConfig()` matching active backend (`onnx` vs `hash`). |
| `backend/src/engine/chunking/embedding-pipeline.ts` | Edit | ~180 | Widen `embedFn` param to `(text: string) => Buffer \| Promise<Buffer>`; loop `await` before `checkSize()`. |
| `backend/src/engine/agent-tools/symbol-search.ts` & `core-tools.ts` | Edit | ~100 / ~150 | Widen `embedFn` to `(text: string) => Buffer \| Promise<Buffer>` (`await deps.embedFn(query)` in `vectorIds()`). Sync tests stay 100% compatible. |
| `backend/src/engine/pipeline/snapshot-stages-core.ts` | Create | ~175 | Stages A–D + bootstrap: `ensureGitRevision()` (real `git rev-parse HEAD` / parents / refs via `execFileSync` with deterministic `workspace:<sha256>` fallback if non-git), Stage B (`files` → `source_file_revision`), Stage C (`modules` → `code_module`), Stage D (`symbols` → `code_symbol` + `symbol_occurrence(DEF)`). |
| `backend/src/engine/pipeline/snapshot-stages-graph.ts` | Create | ~175 | Stages E–J: Stage E per-lang manifest probe (`package.json`, `pom.xml`, `build.gradle`, `pyproject.toml`, `go.mod`, `Cargo.toml` → `dependency_resolution_snapshot`), Stage F per-lang (`graph_edges` → `symbol_relationship` + `relationship_evidence`), Stage G reconcile, Stage H (`ensureSnapshotChunks` + `embedSnapshotChunks` with `createEngineEmbedder()`), Stage I validate counts, Stage J hook (upsert `repository_ref_index_state` incrementing `generation`). |
| `backend/src/engine/pipeline/snapshot-index-bridge.ts` | Create | ~110 | `buildSnapshotFromIndex(db, opts: { projectId, workspace, displayName? })`: creates `PENDING` snapshot, detects languages from `source_file_revision`, executes `new SnapshotIndexPipeline(db, handlers, target, languages).run()`, returns `{ snapshotId, status, repositoryId, commitId }`. |
| `backend/src/engine/indexer/indexer-run-full.ts` | Edit | ~90 | After `runResolvePhases(projectId)` (non-fatal `try/catch` with `logger.warn`), invoke `buildSnapshotFromIndex(ctx.adapter, { projectId, workspace, displayName })`. |
| `backend/src/modules/code-intel/CodeIntelModule.ts` | Edit | ~160 | Replace `unavailableQueryEmbedder` with `createEngineEmbedder().embedFn` + `resolveEmbedModelConfig()`. Register `get_repo_map` via `CORE_AGENT_TOOL_DEFINITIONS` / `createCoreAgentToolHandlers`. |
| `backend/src/engine/agent-tools/mcp-tool-definitions.ts` & `mcp-tool-handlers.ts` | Edit | ~70 / ~145 | Add `get_repo_map` (required: `session_id`, `index_snapshot_id`; optional: `query`, `token_budget`, `symbols_per_file`) delegating to `RepositoryMapService.generate()`. |
| `backend/src/server/routes/engine-routes.ts` | Edit | ~185 | Replace `unavailableQueryEmbedder` default with `createEngineEmbedder().embedFn`; add `POST /repo-map` behind `pinGuard` calling `new RepositoryMapService(db).generate(pinned.indexSnapshotId, opts)`. |

**Key Contracts & Guards:**
- **Graceful Degradation:** If `EmbeddingService` ONNX load fails, `EmbeddingService` degrades to `HashEmbeddingBackend` (384 dims) and logs once; if `embedFn` throws at query time, `vectorIds()` in `symbol-search.ts` degrades cleanly to BM25 lexical-only.
- **Snapshot Immutability:** If an identical `(repository_id, commit_id, config_fingerprint, code_model_version)` snapshot is already `READY`, `buildSnapshotFromIndex` returns it idempotently without mutating it.
- **Legacy Non-Breaking:** `buildSnapshotFromIndex` is wrapped in non-fatal `try/catch` inside `runFullIndex` so F2 legacy indexing never regresses.

---

### Gap #2 — Chat Session → Agent Persistence & State Recovery (`SA4E-416/423/426`)

**Root cause:** `AgentPersistenceService` (`backend/src/engine/agent/agent-persistence.ts`) and `loadRunState` / `summarizeRunState` (`backend/src/engine/agent/agent-state-recovery.ts`) have 0 production callers; `chat_session` and `agent_run` are never created at runtime.

**Critical Implementation Note:** Every mutation on `AgentPersistenceService` (`createRun`, `finishRun`, `savePlan`, `setPlanStatus`, `addStep`, `setStepStatus`, `requestApproval`, `decideApproval`, `transition`) **already writes to `agent_event` inside the same transaction** via `this.events.append(...)`. Do NOT double-append via `SseEventTransport.publish()` on those methods; instead, share `SseEventTransport` for replay/retention and call `publish()` only for events not emitted by `AgentPersistenceService` (e.g., Gap #5 patch events).

**Files to Create / Edit:**

| File | Action | Est. Lines | Responsibility |
|---|---|---|---|
| `backend/src/server/routes/engine-agent-routes.ts` | Create | ~190 | Hono sub-router mounted at `/api/engine` (already behind `jwtAuthStrict` in `HttpRouteRegistrar.ts:172`). Extracts `projectId` from `c.get('projectContext')`, delegates to `AgentPersistenceService` & `agent-state-recovery`. |
| `backend/src/server/routes/engine-routes.ts` | Edit | (+10) | Mount `app.route('/', createEngineAgentRoutes(resolveDb, logger))`. |
| `extension/src/pi-agent/engine-session-client.ts` | Create | ~140 | HTTP client (`createEngineSession()`, `createEngineRun()`, `resumeEngineRun()`, `fetchRepoMap()`) using `IServerManager.port` + `IAuthManager.getAccessToken()` with 3s abort timeout. Fail-open (`returns undefined`) on offline/404. |
| `extension/src/pi-workflow/session-host/types.ts` | Edit | ~150 | Add `EngineSessionPin` (`{ sessionId, repositoryId, commitId, indexSnapshotId, runId }`), optional `authManager?: IAuthManager`, `serverManager?: IServerManager` on `SessionHostOptions`, and `getEnginePin?(): EngineSessionPin \| undefined` on `SessionHost`. |
| `extension/src/pi-workflow/session-host/create-host.ts` | Edit | (+15) | Resolve `enginePin` via `engine-context.ts` helper on session creation (fail-open) and expose `getEnginePin` on returned `SessionHost`. |
| `extension/src/pi-workflow/pi-workflow-adapter/adapter-core.ts` | Edit | (+6) | Pass `serverManager: opts.mcpManager` (and `authManager` when available) into `SessionHostOptions`. |

**HTTP Route Contracts (`/api/engine/*`, all require `jwtAuthStrict` + `projectContext.projectId`):**
- `POST /api/engine/sessions`: body `{ index_snapshot_id?, repository_id?, ref_name?, model_config? }`. If `index_snapshot_id` omitted, resolves active `READY` snapshot via `repository_ref_index_state` (or latest `READY` `code_index_snapshot` for `project_id`); calls `AgentPersistenceService.createSession(...)`. Returns `201 { data: { session_id, repository_id, commit_id, index_snapshot_id } }`; `404 NO_READY_SNAPSHOT` if workspace not yet indexed.
- `POST /api/engine/runs`: body `{ session_id }` → validates session belongs to `projectId` → `createRun(session_id, projectId)` → `201 { data: { run_id, session_id, status: 'RUNNING' } }`.
- `POST /api/engine/runs/:runId/finish`: body `{ status: 'COMPLETED'|'FAILED'|'CANCELLED', reason? }` → `finishRun(...)` → `200`.
- `GET /api/engine/runs/:runId/resume`: verifies `agent_run.project_id = projectId` → `loadRunState(db, runId)` + `summarizeRunState(state)` → `200 { data: { summary, state } }`; `404 RUN_NOT_FOUND` if missing/foreign.
- `POST /api/engine/runs/:runId/plans`: `{ objective, acceptance_criteria?, version? }` → `savePlan(...)` → `201 { data: { plan_id } }`.
- `PATCH /api/engine/runs/:runId/plans/:planId`: `{ status: 'APPROVED'|'EXECUTING'|'DONE'|'REJECTED' }` → `setPlanStatus(...)` → `200`.
- `POST /api/engine/runs/:runId/steps`: `{ plan_id?, step_index, dependency_ids?, input_ref?, output_ref? }` → `addStep(...)` → `201 { data: { step_id } }`.
- `PATCH /api/engine/runs/:runId/steps/:stepId`: `{ status: 'RUNNING'|'DONE'|'FAILED'|'SKIPPED' }` → `setStepStatus(...)` → `200`.
- `POST /api/engine/runs/:runId/approvals`: `{ action, scope, changeset_id?, requested_user? }` → `requestApproval(...)` → `201 { data: { approval_id } }`.
- `POST /api/engine/approvals/:approvalId/decision`: `{ run_id, decision: 'APPROVED'|'REJECTED', decided_by? }` → `decideApproval(...)` → `200` (`409 APPROVAL_ALREADY_DECIDED` on replay).

---

### Gap #3 — Extension Tool Loadout + 4 Core Tools + RepoMap Prompt Injection (`SA4E-418/420/426`)

**Root cause:** `ROLE_TOOL_PREFIXES` (`extension/src/pi-agent/tool-loadout.ts:27-36`) filters out `search_symbols`, `get_file_skeleton`, `read_code_block`, `query_call_graph`, `get_repo_map`; `TOOL_ALLOWLIST` (`tool-definitions.ts:142`) omits them; `bridge-execute-handler.ts` does not inject pinned `session_id` / `index_snapshot_id`; `create-host.ts` does not fetch/inject `/api/engine/repo-map`.

**Files to Create / Edit:**

| File | Action | Est. Lines | Responsibility |
|---|---|---|---|
| `extension/src/pi-agent/tool-loadout.ts` | Edit | ~180 | Export `CORE_ENGINE_TOOLS = ['search_symbols', 'get_file_skeleton', 'read_code_block', 'query_call_graph', 'get_repo_map']`. Add these names/prefixes to `ROLE_TOOL_PREFIXES` for `DEV`, `SA`, `TA` (new role key), `QA`, `BA`, `Security`, `DevOps` (SM already `['*']`), and to `PHASE_PREFERRED_PREFIXES` for `design`, `implementation`, `testing` so cap-trimming drops them LAST. |
| `extension/src/pi-agent/extensions/tool-definitions.ts` | Edit | ~165 | Add all 5 `CORE_ENGINE_TOOLS` to `TOOL_ALLOWLIST` so `validateChainedTarget` permits them. |
| `extension/src/pi-agent/extensions/mcp-bridge-extension.ts` & `bridge-execute-handler.ts` | Edit | ~200 / ~145 | Add optional `getEnginePin?: () => { sessionId: string; indexSnapshotId: string } \| undefined` on `BridgeOptions` / `BridgeToolOptions`. In `createExecuteHandler`, BEFORE `validateParams()`, if `CORE_ENGINE_TOOLS.includes(toolName)` and `getEnginePin()` is defined: auto-fill missing `session_id`/`index_snapshot_id` AND reject mismatched `index_snapshot_id` with `SNAPSHOT_MISMATCH` (prevents drift). |
| `extension/src/pi-workflow/session-host/engine-context.ts` | Create | ~125 | `initEngineContext(opts, budget)`: creates pinned session + run via `EngineSessionClient` (fail-open), fetches `POST /api/engine/repo-map` capped at `Math.min(1500, Math.floor(budget.staticBudget * 0.25))`, returns `{ pin, repoMapEntry, scratchpadHint }`. |
| `extension/src/pi-workflow/session-host/loadout.ts` | Edit | ~120 | Pass `getEnginePin` option to `buildMcpBridgeAgentToolsLive` / `buildMcpBridgeAgentTools`. |
| `extension/src/pi-workflow/session-host/create-host.ts` | Edit | (+15) | Call `initEngineContext(opts, budget)` BEFORE `runSessionBudgetGate`; append `repoMapEntry` into `gateFiles` AND `agentsFilesOverride` (preserves INV-2: measured == injected byte-identical). |

**Fail-Open Guard:** When `enginePin` is undefined (backend offline or no `READY` snapshot), `repoMapEntry` is omitted and legacy skeleton/tools operate identically.

---

### Gap #4 — Chat Turn Loop → Scratchpad Format & Evidence-Exempt Eviction (`SA4E-421`)

**Root cause:** `backend/src/engine/scratchpad/` (`scratchpad.ts`, `eviction.ts`) has 0 callers; extension's `governIntraTurnRequest` (`extension/src/pi-workflow/intra-turn-budget-gate.ts`) only runs FIFO `compactTranscriptToFit` after hitting 100% of `usable` tokens.

**Files to Create / Edit:**

| File | Action | Est. Lines | Responsibility |
|---|---|---|---|
| `extension/src/pi-workflow/transcript-compaction/scratchpad-eviction.ts` | Create | ~170 | Extension-local pure module matching `backend/src/engine/scratchpad/` 1:1 (`parseScratchpad`, `assertScratchpadBeforeToolCall`, `referencedEvidenceIds`, `evictionScore`, `batchEvict` with `S_evict = Age*200 + Tokens - Referenced*1000`, threshold `0.75`, target `0.70`, tombstone `[evicted tool_call_id=<id>]`). |
| `extension/src/pi-workflow/transcript-compaction/evidence-compactor.ts` | Create | ~120 | Adapter over pi-ai `Message[]`: extracts `referencedEvidenceIds` from latest assistant `<scratchpad>`, parses `evidence:<id>` / `chunk:<id>` / `[RESULT_ID: ...]` from `toolResult` messages, marks newest `read_code_block`/`read` result `inUse: true`, runs `batchEvict`, replaces evicted `toolResult` text in-place preserving `toolCallId` pairing. |
| `extension/src/pi-workflow/intra-turn-budget-gate.ts` | Edit | ~165 | In `governIntraTurnRequest`: compute `historyBudget = Math.max(0, usable - fixed)`. When `historyTokens > historyBudget * 0.75`, run `evictToolResultsByScore(input.messages, historyBudget)` FIRST (proactive batch eviction at 75%). Only if `totalTokens > usable` afterwards, fall back to existing `compactTranscriptToFit`. |
| `extension/src/pi-workflow/session-host/engine-context.ts` | Edit | (+15) | Provide compact 6-line `<scratchpad>` system-prompt hint (`Goal / DeadEnds / Facts (evidence:<id>) / Plan`) appended via `appendSystemPrompt` when `enginePin` is active (measured inside `workspacePrompt` by `runSessionBudgetGate`). |
| `extension/src/pi-workflow/session-host/turn-executor.ts` | Edit | (+12) | Observe assistant messages preceding tool calls: log `PI_SCRATCHPAD_MISSING` debug/warn telemetry when `assertScratchpadBeforeToolCall` fails (non-blocking by default so non-16K models don't crash; strict mode toggleable via `opts.strictScratchpad`). |

**Backward Compatibility:** Existing `compactTranscriptToFit` signature and unit tests (`transcript-compaction-pinned-user.test.ts`, SA4E-368 tombstone tests) remain untouched; proactive score-based eviction only triggers when `toolResult` messages exist and history exceeds 75% of `historyBudget`.

---

### Gap #5 — Safe Write Path (Staged Patch + Sandbox) & Durable SSE Producer/Consumer (`SA4E-417/424/425`)

**Root cause:** `StagedPatchWorkflow`, `PatchProtocol`, `buildArgVector`/`validateContainerLimits`/`isRegistryAllowed`, and `SseEventTransport.publish()` have 0 prod callers; extension has no SSE consumer for `GET /api/engine/runs/:runId/events`.

**Files to Create / Edit:**

| File | Action | Est. Lines | Responsibility |
|---|---|---|---|
| `backend/src/engine/security/fs-patch-io.ts` | Create | ~110 | Real `createFsPatchIo(workspaceId, workspaceRoot): PatchIo`: `resolveWorkspacePath` containment, `sha256Hex`, unified-diff hunk applier (`applyDiff`), atomic write (`writeFile(tmp)` → `rename(tmp, abs)`). |
| `backend/src/server/routes/engine-patch-routes.ts` | Create | ~195 | Hono sub-router mounted at `/api/engine` (under `jwtAuthStrict`): staged patch stage/apply/discard + `/sandbox/exec`. Publishes durable SSE events via `SseEventTransport.publish()`. |
| `backend/src/server/routes/engine-routes.ts` | Edit | (+10) | Mount `app.route('/', createEnginePatchRoutes(resolveDb, deps, logger))`. |
| `extension/src/pi-agent/engine-sse-client.ts` | Create | ~130 | `EngineSseClient`: `fetch()` streaming subscriber to `GET /api/engine/runs/:runId/events` with `Authorization` + `Last-Event-ID`, frame parser (`id/event/data`), exponential backoff reconnect, automatic `GET /api/engine/runs/:runId/resume` resync on HTTP `409`/`410` (`SSE_GAP`), dispatches events to `onEvent`. |
| `extension/src/pi-agent/engine-patch-bridge.ts` | Create | ~115 | `stageAndApplyPatch(client, runId, patch, approvalGate)`: calls `POST /patches/stage` → prompts user via `ToolApprovalGate` → posts `POST /approvals/:id/decision` → calls `POST /patches/:cs/apply` (or `/discard` on reject). |
| `extension/src/pi-workflow/session-host/create-host.ts` | Edit | (+12) | When `enginePin?.runId` is created, start `EngineSseClient` (forwarding run/approval/patch events to optional `opts.onEngineEvent`) and stop it in `SessionHost.dispose()`. |

**HTTP Route Contracts (`/api/engine/*`, all behind `jwtAuthStrict`):**
- `POST /api/engine/runs/:runId/patches/stage`: body `{ base_commit_id, workspace_id, base_revision, file_path, original_content_hash, diff, expected_new_hash }` → validates run ownership → `StagedPatchWorkflow.stage(...)` → if `record.valid`, calls `sse.publish(runId, projectId, 'APPROVAL_REQUESTED', { changeSetId, approvalId, filePath })` → `201` (valid) or `422` (rejected at stage, audit row persisted, working tree unchanged).
- `POST /api/engine/runs/:runId/patches/:changeSetId/apply`: body `{ approval_id }` → `StagedPatchWorkflow.applyAfterApproval(changeSetId, approval_id, projectId)` → on `applied: true`, calls `sse.publish(runId, projectId, 'PATCH_APPLIED', { changeSetId, newHash })` → `200`; on `NOT_APPROVED`/`APPROVAL_MISMATCH` → `403`; on `STALE_BASE`/`ALREADY_APPLIED`/`DISCARDED` → `409`; on `PATCH_TAMPERED`/path errors → `400`.
- `POST /api/engine/runs/:runId/patches/:changeSetId/discard`: body `{ reason }` → `StagedPatchWorkflow.discard(...)` → `sse.publish(runId, projectId, 'PATCH_DISCARDED', { changeSetId, reason })` → `200`.
- `POST /api/engine/sandbox/exec`: body `{ executable, args, path_like_from?, limits?, network_policy?, registry_host?, run_id?, change_set_id?, timeout_ms? }` → validates via `buildArgVector(...)` + `validateContainerLimits(...)` + optional `isRegistryAllowed(...)` (fail-closed `403 SandboxViolationError`) → runs `execFile(vec.executable, vec.args, { cwd: workspace, shell: false, timeout })` → persists `execution_run` when `run_id` given → `200 { data: { exitCode, stdout, stderr, executionRunId? } }`.

---

## 3. Sequential Implementation Waves (for `dev-agent`)

Each wave is independently shippable, keeps every file ≤ 200 lines, and must pass its gate before starting the next:

| Wave | Gap | Deliverables | Verification Gate (Must Be Green) |
|---|---|---|---|
| **Wave 1** | **Gap #1** | `async-embedder.ts`, `snapshot-stages-core.ts`, `snapshot-stages-graph.ts`, `snapshot-index-bridge.ts`, `indexer-run-full.ts`, `CodeIntelModule.ts`, `engine-routes.ts` (`/repo-map`), `mcp-tool-definitions/handlers.ts` (`get_repo_map`). | Unit + IT: `runFullIndex()` on a temp git repo populates `code_index_snapshot(READY)`, `code_symbol`, `symbol_relationship`, `code_chunk`, `embedding_set`, `code_embedding`, `repository_ref_index_state`; `POST /api/engine/repo-map` & hybrid `search_symbols` (real vector + BM25) return hits. Existing F2 tests green. |
| **Wave 2** | **Gap #2** | `engine-agent-routes.ts`, `engine-session-client.ts`, `create-host.ts` / `types.ts` / `adapter-core.ts` session+run pinning. | IT: `POST /sessions` → `POST /runs` → `POST /plans` → `POST /steps` → `GET /runs/:id/resume` returns exact `ResumeSummary` across fresh `AgentPersistenceService` instance; `createHost` stores `enginePin` (and fails open when backend offline). |
| **Wave 3** | **Gap #3** | `tool-loadout.ts`, `tool-definitions.ts`, `bridge-execute-handler.ts` auto-pin, `engine-context.ts`, `create-host.ts` RepoMap injection. | Unit + IT: DEV/SA/TA/QA/BA/Security loadouts include 4 core tools + `get_repo_map`; bridge auto-injects `{ session_id, index_snapshot_id }` & blocks snapshot drift; RepoMap DSL (≤1,500 tok) measured identically in `runSessionBudgetGate` & `agentsFilesOverride`. |
| **Wave 4** | **Gap #4** | `scratchpad-eviction.ts`, `evidence-compactor.ts`, `intra-turn-budget-gate.ts`, `turn-executor.ts`, scratchpad prompt hint. | Unit + IT: >75% history triggers `batchEvict` using `S_evict`; `<scratchpad>`-referenced `evidence:<id>` and `inUse` code survive; evicted tool results become `[evicted tool_call_id=...]` preserving `toolCallId` pairing; existing compaction tests green. |
| **Wave 5** | **Gap #5** | `fs-patch-io.ts`, `engine-patch-routes.ts`, `engine-sse-client.ts`, `engine-patch-bridge.ts`, `create-host.ts` SSE lifecycle. | IT: stage → working tree hash unchanged → apply before approval = `403 NOT_APPROVED` → approve → apply = `200` atomic write → stale-base = `409 STALE_BASE`; `/sandbox/exec` blocks `bash`/`node -e`/metachars (`403`) & runs `node --version` (`200`); `EngineSseClient` reconnects with `Last-Event-ID` with 0 missed/duplicate events. |

---

## 4. Real End-to-End UAT Scenario (ZERO Raw SQL Seeding — for `qa-agent`)

**Precondition:** Live backend server running on configured port with real SQLite/PostgreSQL DB and JWT auth; clean workspace git repository with ≥ 3 TypeScript files having cross-file calls (`a.ts` → `b.ts` → `c.ts`). **Zero `INSERT` SQL statements allowed in the test harness.**

1. **Index & Snapshot Publish (Gap #1):** Trigger real indexing (`POST /api/index/source` or `IndexingEngine.runFullIndex`). Assert `code_index_snapshot.status = 'READY'`, `repository_ref_index_state` points to it, `code_chunk` > 0, `embedding_set` & `code_embedding` > 0.
2. **Session Pin & RepoMap (Gap #2 + #3):** Open SDLC Chat / call `POST /api/engine/sessions` (no `index_snapshot_id` supplied → auto-resolves active `READY` snapshot) + `POST /api/engine/runs`. Call `POST /api/engine/repo-map` with `{ session_id, index_snapshot_id, query }` → verify ranked DSL ≤ 1,500 tokens containing `a.ts`/`b.ts`.
3. **4 Core Tools + Real Hybrid Search (Gap #1 + #3):** Invoke via MCP bridge (omitting pin fields to verify auto-injection) AND via `/api/engine/{search,skeleton,read-block,call-graph}`:
   - `search_symbols` returns RRF-fused results (verify logs show NO `QUERY_EMBEDDER_UNAVAILABLE` warning).
   - `get_file_skeleton`, `read_code_block` (≤120 lines; >120 returns `400 LINE_RANGE_EXCEEDED`), `query_call_graph` (`CALLEES`/`CALLERS`) return real symbols/edges from step 1.
   - Verify snapshot pin isolation: make a new commit + re-index (creates Snapshot #2 `READY`); old session MUST still query Snapshot #1 and reject Snapshot #2 with `400 SNAPSHOT_MISMATCH`.
4. **Scratchpad & Evidence-Exempt Eviction (Gap #4):** Run multi-turn tool loop exceeding 75% `historyBudget` where `<scratchpad>` references `evidence:<chunkId_from_step3>`. Verify older unreferenced tool results are replaced with `[evicted tool_call_id=...]` while the referenced evidence and latest `read_code_block` remain intact.
5. **Safe Write Path, Sandbox & Durable SSE Recovery (Gap #5 + #2):**
   - Connect `EngineSseClient` to `GET /api/engine/runs/:runId/events`.
   - Call `POST /api/engine/runs/:runId/patches/stage` with valid unified diff → assert HTTP `201`, file on disk **byte-identical** (SHA-256 unchanged), SSE delivers `APPROVAL_REQUESTED` with `id: N`.
   - Attempt `POST /patches/:changeSetId/apply` before approval → assert `403 NOT_APPROVED`.
   - Disconnect SSE at cursor `N`; call `POST /approvals/:approvalId/decision` (`APPROVED`) + `POST /patches/:changeSetId/apply` → assert `200`, file atomically updated on disk matching `expectedNewHash`.
   - Reconnect `EngineSseClient` with `Last-Event-ID: N` → assert exact replay of `APPROVAL_DECIDED` + `PATCH_APPLIED` (0 gaps, 0 duplicates).
   - Call `POST /api/engine/sandbox/exec` with `executable: "bash"` → `403 EXECUTABLE_NOT_ALLOWED`; with `executable: "node", args: ["--version"]` → `200` exitCode `0`.
   - Call `GET /api/engine/runs/:runId/resume` (simulating restart) → assert full `ResumeSummary` + contiguous event log recovered from DB.
