---
title: "SA4E-475 — Live proof: KB file tools read repo-root documents"
type: CONTEXT
ticket: SA4E-475
source: documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/ac9-live-proof.md
---

# SA4E-475 — Live proof (mem_ingest_file reaches repo-root documents)

The KB/memory **file-access boundary** is the **repo root**
(`C:\projects\kiro\SDLC-Agents-4-Enterprise`), not the backend package dir.

Evidence transcript: `documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/`
(repro-before, unit-test output, build/lint output, this live AC-9 transcript).

MCP URL is resolved **at runtime** from `.code-intel/settings.json` → `mcpUrl`
(never hardcoded); the calls below go through that MCP server.

## Before (repro)

```
mem_ingest_file(file_path="C:\projects\kiro\SDLC-Agents-4-Enterprise\documents\KB-RAG-PIPELINE\IMPLEMENTATION_PLAN.md")
→ Error: PATH_REJECTED_OUTSIDE_ALLOWLIST: Resolved path '...' is outside workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise\backend'

mem_ingest_file(file_path="documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md", base_dir="C:\projects\kiro\SDLC-Agents-4-Enterprise")
→ Error: PATH_REJECTED_OUTSIDE_ALLOWLIST: Workspace root '...' is not registered in the allowlist. Configure MCP_WORKSPACE_ROOTS to include this path.
```

## After (live, running backend)

```
mem_ingest_file(file_path="C:\projects\kiro\SDLC-Agents-4-Enterprise\documents\KB-RAG-PIPELINE\IMPLEMENTATION_PLAN.md")
→ {"status":"ingested","entries":1,"file":"C:\\projects\\kiro\\SDLC-Agents-4-Enterprise\\documents\\KB-RAG-PIPELINE\\IMPLEMENTATION_PLAN.md"}

mem_ingest_file(file_path="documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md", base_dir="C:\projects\kiro\SDLC-Agents-4-Enterprise")
→ {"status":"ingested","entries":1,"file":"C:\\projects\\kiro\\SDLC-Agents-4-Enterprise\\documents\\KB-RAG-PIPELINE\\IMPLEMENTATION_PLAN.md"}

mem_ingest_file(file_path="documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md")   # legacy branch, relative
→ {"status":"ingested","entries":1,"file":"documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md"}

mem_ingest_file(file_path="C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e-475-outside.txt")
→ Error: PATH_REJECTED_OUTSIDE_ALLOWLIST: Resolved path '...' is outside workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise'
```

Containment is intact: files outside the repo root, `../` traversal and NUL bytes
are rejected with `PATH_REJECTED_OUTSIDE_ALLOWLIST` and zero rows written.

> ⚠️ **Đính chính (F-7, QA review):** bản proof này **không** chứng minh được rằng symlink escape bị chặn.
> Nhánh **legacy relative** (bỏ `base_dir`) lúc đó **đọc và ingest được** file ngoài ranh giới qua junction/symlink
> (AC-5 = FAIL, finding F-1). Từ bản fix **F-1/F-2** (xem `symlink-escape-fix.md`) **mọi** nhánh — legacy relative,
> legacy absolute, `base_dir` và đường đọc — đều chạy **real-path containment** ⇒ junction/symlink escape bị reject, 0 dòng.

## DB side-effect check (Postgres `sa4e_db`, read-only)

```
total knowledge_entries rows: 34567   (before the proof ingests)
rows matching source LIKE %IMPLEMENTATION_PLAN.md%:
  id=658668  source=C:\projects\kiro\SDLC-Agents-4-Enterprise\documents\KB-RAG-PIPELINE\IMPLEMENTATION_PLAN.md
  id=658669  source=documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md
total knowledge_entries rows: 34568   (after ingesting the evidence file)
  id=658670  source=…\evidence\path-boundary-fix\ac9-live-proof.md
```

⇒ KB corpus hiện có **không bị orphan** (AC-6): cùng một DB (`sa4e_db`), chỉ cộng dòng mới.

## Ghi chú: lớp extension (allowlist mirror) — base_dir

Hai lớp kiểm soát path:

| Lớp | Nhiệm vụ | Nguồn cấu hình |
|---|---|---|
| Backend (`backend/src/shared/workspace-allowlist.ts`) | allowlist **thật** của KB file tools | `MCP_WORKSPACE_ROOTS` / `MCP_WORKSPACE_ROOTS_FILE`; **repo root luôn được gộp tường minh** (SA4E-475) |
| Extension mirror (`extension/src/services/allowlist-mirror.ts`) | mirror cho tool chạy trong extension | VS Code setting `sdlcAgents.workspace.workspaceRoots` **hoặc** `MCP_WORKSPACE_ROOTS` (DPG §6.1: deploy cấu hình cả hai từ cùng giá trị) |

Qua MCP server của IDE (extension wrapper), với instance đang chạy **chưa** khai báo
`sdlcAgents.workspace.workspaceRoots` / `MCP_WORKSPACE_ROOTS`:

```
mem_ingest_file(file_path="…\IMPLEMENTATION_PLAN.md")                      → {"status":"ingested","entries":1,…}   ✅
mem_ingest_file(file_path="…\IMPLEMENTATION_PLAN.md", base_dir="<repo>")  → Error: PATH_REJECTED_OUTSIDE_ALLOWLIST:
      Workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise' is not registered in the allowlist.
      Configure MCP_WORKSPACE_ROOTS to include this path.                    ⛔ (lớp extension mirror)
mem_ingest_file(file_path="C:\Users\ASUS\AppData\Local\Temp\…\sa4e-475-outside.txt")
→ Error: PATH_REJECTED_OUTSIDE_WORKSPACE: Path rejected: … outside workspace root c:\projects\kiro\SDLC-Agents-4-Enterprise.  ⛔
```

⇒ Form `base_dir` bị chặn ở **lớp extension mirror** (config-driven), **không** phải ở backend:
gọi thẳng backend MCP (`POST http://127.0.0.1:48721/mcp`, `tools/call` → `mem_ingest_file`,
`base_dir` = repo root) trả `{"status":"ingested","entries":1,…}` ✅.

Cách cấu hình cho extension (ngoài phạm vi ticket này — chỉ cấu hình, không sửa code extension):
đặt `sdlcAgents.workspace.workspaceRoots` (VS Code) hoặc `MCP_WORKSPACE_ROOTS` (env) = repo root,
đúng như DPG §6.1 đã quy định "deployments configure both from the same values".
