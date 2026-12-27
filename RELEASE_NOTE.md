# Release v1.56.0 — Release Readiness Notes (Updated 2026-12-27)

## Summary
Cumulative release notes for **`v1.56.0`** (working tree on branch `SA4E-445` — **no version bump, no git tag, no merge/push performed**). Covers:
1. **SA4E-483** — Centralized Backend Tool Policy, Output Masking, full **Tools & Approvals** catalog, and local sensitive-data/PII guardrail (**12/12 security findings `FIXED`**).
2. **KB Ingestion & Shared Indexing Pipeline** — inline base64 image extraction, PostgreSQL `tsvector` safety cap, deduplicated `kb_batch_index` jobs, and shared `sdlcAgents.indexWorkspace` command streaming to OutputChannel.
3. **32K Small-Model Harness Refactor** — 100% parametric budget & guards, semantic domain routing (zero brittle regexes), backend multilingual embedding endpoint + boot migration, and KB-first self-learning rules.
4. **Self-Learning Repo Boundary (`audit_loc`)** — project-agnostic `[active]` / `[vendored]` / `[test]` classification via `.gitattributes`, universal test conventions, and relative git churn, shared across the team via KB.

---

## Changes Included

### 🔐 SA4E-483 — Centralized Backend Tool Policy & Security Hardening
- **Backend Tool Policy Core (`backend/src/server/tool-policy/`)** — `visibility` (`visible`/`hidden`), `outputMasking` (`none`/`pii-secrets`/`strict`), and `requireApproval` (`default`/`always`) persisted in `mcp_tool_policies` via idempotent `CREATE TABLE IF NOT EXISTS` DDL bootstrap (zero canonical migration edits).
- **12/12 Security Findings `FIXED`** (`documents/SA4E-483/SECURITY-DEPLOY-REVIEW.md` → **`PASS`**):
  - `NEW-483-01` (High): Persistent `DatabaseAdapter` wired upfront in `HttpRouteRegistrar-routes.ts` + singleton upgrade.
  - `NEW-483-02` (Medium): Lazy `getOwningServer` callback wired into `createToolsRoute()`.
  - `SEC-483-03` (High): Runtime approval override enforced via `setToolPolicyOverrideChecker()` in `sandbox-approval-broker.ts` and `installRuntimeToolPolicyOverride()` in `tool-approvals-panel.ts` / `workspace-commands.ts`.
  - `SEC-483-10` (Low): `MCP_ACCESS` permission check runs before `404 TOOL_NOT_FOUND` / `503 MODULE_NOT_READY`.
  - Distinct safe reason codes (`POLICY_ERROR`, `POLICY_HIDDEN`, `RBAC_ERROR`, `RBAC_NO_MCP_ACCESS`, `RBAC_TOOL_DENIED`) + structured `logger.warn` in `ToolPolicyEnforcer.ts`.
- **Full `Tools & Approvals` Catalog** (`extension/src/sidebar/`): authenticates to backend with `Authorization: Bearer <token>`, merges local + built-in + live MCP tools (**101+ tools**), displays `Dispatcher` badge + `params:` line, inline `Ask / Allow (WS) / Allow (Global) / Deny (WS) / Deny (Global)` selector, and fail-closed `sdlcAgents.sandbox.deniedKeys`.
- **Local Sensitive-Data & PII Guardrail** (`extension/src/pi-workflow/session-host/local-tool-guardrail.ts`): hard-blocks `.env*` (allows `.env.example`/`.sample`/`.template`/`.dist`), `*.pem`, `*.key`, `id_rsa*`, `.npmrc`, `credentials*.json`; masks API keys/tokens AND PII (email, Luhn credit cards, phone, labeled CCCD/CMND/SSN).
- **Draw.io Diagrams:** **11/11** `.drawio` diagrams in `documents/SA4E-483/diagrams/` exported to `.png`.

### 📚 KB Ingestion & Shared Command Refactor
- **Inline Base64 Image Extraction** (`backend/src/modules/memory/dispatchers/inline-image-extract.ts` wired into `ingest-file-pipeline.ts`): strips inline `data:image/...;base64,...` from markdown/HTML and routes to `readMultimodal()` (VLM/OCR) or compact placeholder.
- **PostgreSQL `tsvector` Protection** (`backend/src/database/migration/fts-recreation.ts`): caps `to_tsvector()` input in `ke_tsvector_update()` (`200000` chars content / `20000` summary/tags) while keeping full `NEW.content` and split-only `knowledge_chunk` intact.
- **Deduplicated `kb_batch_index`** (`kb-batch-index-tool.ts`, `kb-doc-index-job.ts`): SHA-256 12-hex `jobKey` (`kb-index-<jobKey>`), `ALREADY_RUNNING` / `PAUSED_EXISTING` STOP directives, `normalizeExtensions()`, dynamic `tool_name`/`toolName` schema lookup, and friendly grouped error reporting + `Cancel` button on paused jobs in `chat-jobs-ui.js`.
- **Shared `sdlcAgents.indexWorkspace` Command** (`extension/src/services/IndexingService/document-job-bridge.ts`, `core.ts`): reuses the exact `kb_batch_index` durable job pipeline with `ownerTabId: 'command:indexWorkspace'` (no uninvited in-chat banner) while streaming progress every 25 items / errors / completion to the **Indexing OutputChannel** and keeping Pause/Resume/Cancel in **Sidebar → Jobs**.

### 🧠 32K Small-Model Harness Refactor & Multilingual Embeddings
- **Parametric Budget & Guards** (`parametric-budget.ts`, `parametric-guards.ts`, `kb-lesson-prewarm.ts`, `turn-truncated-empty-recovery.ts`, `deep-compaction-core.ts`, `result-repeat-dedupe.ts`, `loadout-bridge-tools.ts`): cut live `qwen-text` 32K compactions from `7 (756s)` → **`0 (0s)`** and wall time from `1,274s` → **`209s`**.
- **Semantic Domain Routing** (`tool-domain-registry.ts`, `semantic-domain-scorer.ts`, `intent-loadout-router.ts`): replaced brittle sentence regexes with Unicode-folded char n-gram (2–5) TF-IDF/L2 cosine scoring + optional async embedding hook.
- **Backend Embedding Endpoint & Boot Migration** (`POST /api/embeddings/embed` reusing `EmbeddingService.getInstance()`, `extension/src/pi-agent/backend-embed-client.ts`, idempotent `ensureActionPatternSeeds()` seeding 6 bilingual EN/VI `ACTION_PATTERN` entries at startup in `memory-db-bootstrap.ts`).
- **KB-First Self-Learning Rule** synced across `.opencode/rules/sdlc/`, `.kiro/steering/`, `.code-intel/agents/*.md`, `conversions/*`, and Antigravity plugin agent/skill files.

### 🧭 Self-Learning Repo Boundary (`audit_loc`)
- **Project-Agnostic Detector** (`extension/src/pi-workflow/session-host/repo-boundary-detector.ts`, `185` lines): classifies files into `[active]`, `[vendored]`, and `[test]` using universal test conventions, `.gitattributes` (`linguist-vendored`/`linguist-generated`), and **relative git churn ratio** (`commits / maxCommits <= 0.05` and `files / commits >= 10`). Zero hardcoded folder names.
- **Team-Shared KB Persistence** (`extension/src/pi-workflow/session-host/repo-boundary-kb.ts`): persists `repo-boundary,auto-detected` via existing `mem_search`/`mem_ingest` bridge tools; never overwrites `confirmed` team overrides.
- **Live Verified** on `qwen-text` 32K (`2026-12-27T16-38-52-412Z`): automatically flagged `VENDORED_PREFIXES: backend/servers` and produced the exact top-10 active production source files with zero vendored/test noise.

---

## Verification & Bundle Artifacts
- **Extension `tsc --noEmit`:** 0 errors
- **Extension targeted Vitest:**
  - `durable-job-runner.test.ts` + `kb-batch-index-tool.test.ts`: **15/15 PASS**
  - `audit-loc-tool.test.ts` + `repo-boundary.test.ts`: **11/11 PASS**
  - `local-tool-guardrail.test.ts` + `sandbox-approval-broker.test.ts`: **PASS** (23/23 ext suite)
- **Backend targeted Vitest:** 53 files, **324/324 PASS** (`ToolPolicyEnforcer`), embedding & action-pattern seed tests **5/5 PASS**, `tsc --noEmit`: 0 errors.
- **Current synced bundle (`extension/out/extension.js`):** SHA-256 `4FC8713DF00D9A39DEFC8DB7FAC199B622852866080BE564BA0F321879645339` (synced identically across `.antigravity-ide`, `.kiro`, and `.antigravity`).
- **Docker `production` image (`backend/Dockerfile`):** includes `markitdown-mcp`, `markdown-exporter-mcp-local` (pinned to `python:3.12-slim-bookworm` matching Debian Bookworm `glibc 2.36` ABI + build-time import smoke tests), and `drawio` Desktop CLI `v24.7.8` + `xvfb` (`ENABLE_DRAWIO=true` by default). Boot migration `seedBundledMcpServers()` (`ensureSa4e215Tables()`) idempotently registers both bare-command stdio servers when present on `PATH`, without overwriting existing custom rows.

## Pre-Release Checklist (Pending User Action)
- [ ] Restart backend (`http://127.0.0.1:48721`) to load `POST /api/embeddings/embed`, `ensureActionPatternSeeds()`, `inline-image-extract.ts`, `ke_tsvector_update()` cap, and `ToolPolicyEnforcer` reason codes.
- [ ] Reload IDE (`Developer: Reload Window`) and capture final UAT screenshots for `documents/SA4E-483/UG.md`.
- [ ] Review & commit working tree changes cleanly with explicit pathspecs before merging / tagging.
- [x] Trim `extension/src/pi-workflow/session-host/audit-loc-tool.ts` down to `187` lines (`<= 200`).
