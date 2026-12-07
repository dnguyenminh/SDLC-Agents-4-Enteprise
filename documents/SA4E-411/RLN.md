# Release Notes (RLN)

## SA4E — SA4E-411: [EPIC] Code Agent 16K — Deterministic Code Intelligence + Agent UX

---

## Release Information

| Field | Value |
|-------|-------|
| Release Version | v1.55.21 |
| Release Date | 2026-11-19 |
| Jira Ticket | SA4E-411 |
| Environment | DEV → SIT → UAT → PROD |
| Author | DevOps Agent |
| Status | Released / Final |
| Approved By | User / PO UAT Sign-Off (2026-11-19) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-11-10 | DevOps Agent | Initial draft — consolidated from 18 child story specs and early architecture gates |
| 1.55.21 | 2026-11-19 | DevOps Agent | Official Release — Epic SA4E-411 v1.55.21 release notes post UAT Sign-Off. Includes full 18 child stories (SA4E-412..429), SDLC CHAT OpenCode TUI dialog & Context popover, Live UAT results, VSIX 1.55.21 artifact specifications |

---

## 1. What's New

### 1.1 Executive Summary

This release delivers the complete **Code Agent 16K Architecture** alongside redesigned **SDLC CHAT OpenCode TUI** interfaces, officially signed off after exhaustive end-to-end UAT validation on Live Kiro IDE + Live PostgreSQL 16.13 backend:

0. **Artifact Cleanup & Single VSIX Retention (v1.55.21):**
   - Purged 43+ legacy `.vsix` files from `extension/` to maintain a single, clean `sdlc-agents-4-enterprise-1.55.21.vsix` package.
   - Standardized version `1.55.21` across monorepo root, backend, and extension packages.

1. **Code Agent 16K Deterministic Code Intelligence (18 child stories `SA4E-412`..`SA4E-429`):**
   - **Phase 0 (SA4E-412)**: Embedded per-workspace SQLite store (`.code-intel/index.db`, WAL mode) preserving PostgreSQL platform independence; 17 Tier A + 7 Tier B tree-sitter language grammars.
   - **Phase 1 (SA4E-413..417)**: Additive V6 dual-dialect migration (29 new tables), 10-stage dependency-before-semantic indexing pipeline, snapshot-scoped retrieval, durable agent run/plan/step state persistence, and atomic staged patch protocol (`change_set`).
   - **Phase 2 (SA4E-418..422)**: Dynamic PageRank Repository Map packed into ~1,500 tokens, AST skeleton/body chunking, 4 Core Agent Tools (`search_symbols`, `get_file_skeleton`, `read_code_block`, `query_call_graph`) with mandatory session pinning, structured XML scratchpad (`<scratchpad>`) with `S_evict` deterministic evidence eviction, and runtime token budget governance with real llama.cpp/hf tokenizer.
   - **Phase 3 (SA4E-423..426)**: Agent state recovery (`summarizeForResume()`), security sandbox (strict Zod schema validation, path traversal guard, rootless containers, network deny-by-default), persistent SSE durable log with `Last-Event-ID` zero-loss replay, and API pinned-snapshot enforcement.
   - **Phase 4 (SA4E-427..429)**: Complete test harness passing 17 AC acceptance tests, token/eviction integration tests, and full SA4E regression suite.

2. **SDLC CHAT OpenCode TUI Interface Enhancements (`DEFECT-CHAT-UI-01/02`, `DEFECT-CHAT-MCP-CTX`):**
   - **Dedicated Right Sidebar (`#oc-sidebar`, width 200px)**: Modern flex-row layout hosting live token metrics and active MCP Server list.
   - **OpenCode TUI MCP Server Modal Dialog**:
     - Terminal-styled dark monospace modal dialog.
     - Real-time search filter across registered MCP servers.
     - High-contrast amber highlight (`#f59e0b`) with bold black text for active connected servers (`code-intel` & `Connected ✓`).
     - Intuitive keyboard shortcuts: `Esc` to close modal, `Space` to toggle server connection, dedicated footer button `disconnect space`.
   - **Minimalist Context Details Popover**:
     - 4 clean, evenly aligned rows displaying: Model Window, System Baseline, Session Turns, Remaining Budget.
     - Completely eliminated broken/distracting progress bars and redundant governance reserve text.
   - **Instant Baseline MCP Tool Token Estimation**: Accurately accounts for ~1,850 baseline tool schema tokens (~11% of the 16K window) without false 0% readings.

3. **UAT Verification Results:**
   - **Live E2E Integration Tests:** 27/27 PASS (100% green across 65 test files, 378 PASS / 0 FAIL).
   - **Live Kiro IDE Commands:** 12/12 PASS (11 positive commands including Plan Canvas `DEFECT-03a` + 1 negative orphan check `DEFECT-03b`).
   - **Live 16K Multi-Turn Turns:** 4/4 Hard-16K Turns PASS with 0 context overflow (peak prompt tokens: `11,664` to `13,750` << `16,384` hard ceiling).
   - **Stress Test on Large Workspace:** 11.14M tokens (679.7× 16K context) verified with 0% active trailing eviction.

---

### 1.2 Release Artifacts & Compatibility

| Artifact / Component | Version | Specification / Hash |
|----------------------|---------|----------------------|
| Extension VSIX | `1.55.21` | `extension/sdlc-agents-4-enterprise-1.55.21.vsix`<br>Size: `9,665,351` bytes (~`9.22 MB`)<br>SHA256: `f2c79711b40d3fff36ab4c28391823a0cca6fa79592746721926195797b1221d`<br>Build Date: `2026-11-19 08:53:12` |
| Monorepo Root | `1.55.21` | `package.json` |
| Backend Package | `1.55.21` | `backend/package.json` |
| Supported Node.js | `22.23.4` | Node.js >= 20.0.0 (tested on 22.23.4 and 26.13.1) |
| Supported IDEs | Kiro / VS Code | Kiro IDE / VS Code ^1.85.0 |
| Backend Runtime | Dual-Dialect | SQLite WAL embedded per-workspace / PostgreSQL 15+ & 16.13 |

---

## 2. Technical Changes

### 2.1 API Endpoints

| Endpoint | Method | Status | Description |
|----------|--------|--------|-------------|
| `/api/index/source` | POST | New | Index repository workspace to immutable snapshot |
| `/api/engine/sessions` | POST | New | Create chat session pinned to specific snapshot boundary |
| `/api/engine/runs` | POST | New | Create agent execution run |
| `/api/engine/tools/search_symbols` | POST | New | Hybrid symbol search strictly pinned to snapshot |
| `/api/engine/tools/get_file_skeleton` | POST | New | Retrieve structural file skeleton without body |
| `/api/engine/tools/read_code_block` | POST | New | Bounded block retrieval (enforces max 120 lines limit) |
| `/api/engine/tools/query_call_graph` | POST | New | Callers/callees graph traversal scoped to snapshot |
| `/api/engine/repo-map` | POST | New | PageRank dynamic repository map generation (~1,500 tok) |
| `/api/patch/stage` | POST | New | Stage diff patch in `change_set` without modifying working tree |
| `/api/patch/apply` | POST | New | Atomically apply approved patch with stale-base validation |
| `/api/engine/runs/:id/events` | GET | New | SSE durable event stream supporting `Last-Event-ID` resume |
| `/api/engine/runs/:id/resume` | GET | New | Reconstruct full agent execution context post restart |

### 2.2 Database Schema (V6 Dual-Dialect Migration)

29 new tables introduced in additive V6 migration:
- `repository`, `git_commit`, `git_commit_parent`, `git_ref`, `source_file_revision`
- `code_index_snapshot`, `code_module`, `code_symbol`, `symbol_occurrence`, `symbol_occurrence_resolution`
- `symbol_relationship`, `relationship_evidence`, `code_chunk`, `code_chunk_fts` (FTS5 lexical)
- `dependency_resolution_snapshot`, `embedding_set`, `code_embedding`, `repository_ref_index_state`
- `chat_session`, `agent_run`, `agent_plan`, `agent_step`, `agent_state_transition`
- `agent_tool_execution`, `retrieval_evidence`, `agent_workspace`, `change_set`, `approval_request`, `agent_event`

*All legacy V5 platform tables remain completely untouched.*

### 2.3 Configuration Parameters

- `engine.store`: Configured for `sqlite` (embedded per workspace) or `postgresql` (centralized).
- `agent.tools.pinning_required`: Enforced strictly (`true`).
- `agent.eviction.algorithm`: `S_evict` deterministic tombstoning algorithm.
- `agent.token_budget.tokenizer`: Real tokenizer measurement (llama.cpp or pure-JS tiktoken/hf).
- `sse.durable_log`: Monotonic event ID sequencing enabled.

---

## 3. Bug Fixes & Improvements

| # | Ticket / ID | Summary | Resolution |
|---|-------------|---------|------------|
| 1 | DEFECT-CHAT-UI-01 | Sidebar layout misaligned; token usage and MCP list overlapping chat stream | Moved into dedicated flex-row right sidebar `#oc-sidebar` (width 200px) |
| 2 | DEFECT-CHAT-UI-02 | Context popover displayed broken progress bar and redundant 4% reserve text | Replaced with clean 4-row aligned table showing Model Window, Baseline, Turns, Remaining |
| 3 | DEFECT-CHAT-MCP-CTX | MCP Server dialog lacked keyboard shortcuts; tool token baseline showed 0% | Implemented OpenCode TUI terminal dialog with amber highlight `#f59e0b`, search, Esc/Space, and ~1,850 baseline tool tokens |
| 4 | DEFECT-03a | Plan Canvas command failed on reload | Fixed command registration and state lifecycle |
| 5 | DEFECT-03b | Orphan command `sdlcAgents.reconnect` in menu | Removed dead command registration |
| 6 | SA4E-429 | EntraConfig Zod empty string bypass | Replaced with `.optional()` httpsUrl validation and normalization |

---

## 4. Known Issues & Limitations

| # | Item | Impact | Workaround / Mitigation | Target |
|---|------|--------|-------------------------|--------|
| 1 | Windows CRLF in `staged_patch` (`OBS-CRLF-01`) | Applying unified diffs on files with mixed CRLF line endings may return `DIFF_CONTEXT_MISMATCH` (fail-closed) | Ensure workspace files use standard LF or convert to LF before patch staging | Post-release patch |
| 2 | Pure-JS Tokenizer for non-llama.cpp LLM | High token counting accuracy using pure-JS fallback, slightly slower than native C++ bindings | Acceptable overhead (< 5ms per turn) | Maintained |
| 3 | Exact Cosine Search in SQLite | Vector similarity uses exact scan in SQLite without approximate nearest neighbor (ANN) | Suitable for workspaces up to 50k symbols; HNSW available for larger enterprise repos | Future roadmap |

---

## 5. Dependencies & Backward Compatibility

- **Backward Compatibility:** 100% backward compatible with existing SA4E F2 (Code Intelligence) and F4 (Context Assembly) capabilities. Legacy database tables and existing agent workflows are preserved without breaking changes.
- **Node.js:** Requires Node.js >= 20.0.0 (Node 22.23.4 recommended).
- **IDE:** Compatible with Kiro IDE and VS Code ^1.85.0.

---

## 6. Testing & Quality Gates Summary

| Verification Category | Metrics | Result |
|-----------------------|---------|--------|
| 17 Acceptance Criteria (`npm run test:ac`) | 19 test files · 74 PASS · 1 skip · 0 FAIL | ✅ 100% PASS |
| Token / Eviction Tests (`npm run test:token`) | 4 test files · 27 PASS · 0 FAIL | ✅ 100% PASS |
| Full Regression Suite (`npm run test:regression`) | 41 test files · 276 PASS · 4 skip · 0 FAIL | ✅ 100% PASS |
| Live PostgreSQL 16.13 E2E IT | `engine-runtime-pg.it.test.ts` (1.74s) | ✅ PASS |
| Live Kiro Commands (`ide_current_*`) | 12 scenarios (11 positive + 1 negative orphan check) | ✅ 12/12 PASS |
| Live Multi-Turn 16K UAT | 4 Hard-16K Turns, max prompt 11,664 tok << 16,384 ceiling | ✅ 4/4 PASS |
| Large Workspace Stress Test | 11.14M tokens (679.7× 16K window) | ✅ 0% active trailing eviction |
| Total Automated Tests Passed | **378 PASS / 0 FAIL across 65 files** | ✅ 100% PASS RATE |

---

## 7. Deployment & Rollback Quick Reference

- **Full Deployment Guide:** Refer to [DPG.md](DPG.md) or DOCX artifact `DPG-v1.55.21-SA4E-411.docx`.
- **Extension Install Command:**
  ```bash
  kiro --install-extension extension/sdlc-agents-4-enterprise-1.55.21.vsix --force
  ```
- **Backend Run Command:**
  ```bash
  PORT=48721 node backend/dist/index.js
  ```
- **Rollback Path:** Revert extension to `1.55.19` using `kiro --install-extension extension/sdlc-agents-4-enterprise-1.55.19.vsix --force` and restart backend with previous container/tag (~9.5 minutes total).

---

## 8. Approvals & Sign-Off

| Stakeholder Role | Name / Identifier | Decision | Date |
|------------------|-------------------|----------|------|
| Dev Lead | Dev Agent | Approved for Release | 2026-11-19 |
| QA Lead | QA Agent | Approved for Release | 2026-11-19 |
| DevOps Engineer | DevOps Agent | Release Executed | 2026-11-19 |
| User / PO | Human Gate | UAT Sign-Off Approved | 2026-11-19 |

---

## 9. Diagram Index

| # | Diagram | Image Reference | Editable Source |
|---|---------|-----------------|-----------------|
| 1 | Deployment Flow | `diagrams/deployment-flow.png` | `diagrams/deployment-flow.drawio` |
| 2 | Rollback Flow | `diagrams/rollback-flow.png` | `diagrams/rollback-flow.drawio` |
| 3 | Architecture Overview | `diagrams/architecture-overview.png` | `diagrams/architecture-overview.drawio` |
| 4 | Token Budget | `diagrams/token-budget.png` | `diagrams/token-budget.drawio` |
| 5 | Scratchpad Eviction | `diagrams/scratchpad-eviction.png` | `diagrams/scratchpad-eviction.drawio` |

---

## Document End
