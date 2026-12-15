# SA4E-475 — Repro BEFORE the fix (live, running backend)

Captured on the live backend (`tsx watch src/index.ts`, cwd = `<repo>/backend`)
through the code-intel MCP server (URL resolved at runtime from
`.code-intel/settings.json` → `mcpUrl`), BEFORE any source change.

## R1 — absolute repo-root path, no `base_dir` (AC-1 shape)

Request (MCP `tools/call` → `mem_ingest_file`):

```json
{
  "tool": "mem_ingest_file",
  "arguments": {
    "file_path": "C:\\projects\\kiro\\SDLC-Agents-4-Enterprise\\documents\\KB-RAG-PIPELINE\\IMPLEMENTATION_PLAN.md"
  }
}
```

Response:

```
Error: PATH_REJECTED_OUTSIDE_ALLOWLIST: Resolved path 'C:\projects\kiro\SDLC-Agents-4-Enterprise\documents\KB-RAG-PIPELINE\IMPLEMENTATION_PLAN.md' is outside workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise\backend'
```

→ the boundary was pinned to `<repo>/backend` (the `config.workspace` / cwd value).

## R2 — `base_dir` = repo root + relative `file_path` (AC-2 shape)

Request:

```json
{
  "tool": "mem_ingest_file",
  "arguments": {
    "file_path": "documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md",
    "base_dir": "C:\\projects\\kiro\\SDLC-Agents-4-Enterprise"
  }
}
```

Response:

```
Error: PATH_REJECTED_OUTSIDE_ALLOWLIST: Workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise' is not registered in the allowlist. Configure MCP_WORKSPACE_ROOTS to include this path.
```

→ the repo root was not a registered allowlist root (legacy single-root mode held
only `<repo>/backend`).

## Traced root cause (code, before the fix)

| File:line | Problem |
|---|---|
| `backend/src/config/paths.ts:20-26` | `getWorkspacePath()` → CLI `--workspace` → `CODE_INTEL_WORKSPACE` → `process.cwd()` ⇒ `<repo>/backend` when the backend runs from `backend/`. |
| `backend/src/index.ts:45` | `WorkspaceAllowlist.load(config.workspace, …)` ⇒ legacy allowlist = `[<repo>/backend]` only. |
| `backend/src/index.ts:55` | `new MultiWorktreePathResolver(allowlist, config.workspace, …)` ⇒ `legacyRoot` = `<repo>/backend`. |
| `backend/src/modules/memory/MemoryModule.ts:78-83` | dispatcher `workspace` = `config.workspace` ⇒ `pinnedRoot` in `backend/src/modules/memory/dispatchers/crud-ingest-file.ts:50-55` (`resolveLegacyRead`) = `<repo>/backend`. |
| `backend/src/config/paths.ts:40-58` | `getEngineWorkspacePath()` already resolved the **repo root** and was used by the engine (`CodeIntelModule.ts:62`, `engine-routes.ts:58,175`, `legacy-pin-guard.ts:55`). |

⇒ **two different path-security boundaries in one process**: the engine was
contained at the repo root, the KB/memory file tools at `<repo>/backend`.
