# SA4E-476 — live transcript (`mem_ingest_file` + `base_dir` = repo root)

> URL resolve runtime, KHÔNG hardcode: extension host = `.code-intel/settings.json` -> `mcpUrl`;
> backend = `--port` của process backend đang chạy (đọc từ command line của process).
> Repo root dùng làm `base_dir`: `C:\projects\kiro\SDLC-Agents-4-Enterprise`
> Ngày: 2026-12-16 02:26:21 +07:00

## 1) Extension host (code-intel MCP do extension khởi động)

```text
mcpUrl (from .code-intel/settings.json) = http://127.0.0.1:9183/mcp
extension host pid (settings.json)        = 56276

--- initialize ---
{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2024-11-05","capabilities":{"tools":{"listChanged":false}},"serverInfo":{"name":"sdlc-agents-4-enterprise","version":"1.11.0"}}}

--- tools/call mem_ingest_file { file_path = "documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md", base_dir = "<repo root>" } ---
{"jsonrpc":"2.0","id":2,"result":{"isError":true,"content":[{"type":"text","text":"PATH_REJECTED_OUTSIDE_ALLOWLIST: Workspace root 'C:\\projects\\kiro\\SDLC-Agents-4-Enterprise' is not registered in the allowlist. Configure MCP_WORKSPACE_ROOTS to include this path."}]}}
```

> **Kết quả: extension host TỪ CHỐI** `base_dir` = repo root ⇒ extension host đang phục vụ code CŨ (pre-SA4E-476).
> Xem mục 4 (giới hạn của bằng chứng live) để biết vì sao không reload được và bằng chứng thay thế.

## 2) Backend code-intel MCP (SA4E-475 — repo root đã là required root ở backend)

```text
backend port (from running process cmdline) = 48721
backend mcpUrl                           = http://127.0.0.1:48721/mcp

--- initialize ---
{"result":{"protocolVersion":"2024-11-05","capabilities":{"tools":{}},"serverInfo":{"name":"kiro-backend-mcp","version":"1.0.0"}},"jsonrpc":"2.0","id":1}

--- tools/call mem_ingest_file { file_path = "documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md", base_dir = "<repo root>" } ---
{"result":{"content":[{"type":"text","text":"{\"status\":\"ingested\",\"entries\":1,\"file\":\"C:\\\\projects\\\\kiro\\\\SDLC-Agents-4-Enterprise\\\\documents\\\\KB-RAG-PIPELINE\\\\IMPLEMENTATION_PLAN.md\"}"}],"isError":false},"jsonrpc":"2.0","id":2}
```

> **Kết quả: backend ĐÃ ingest được** ⇒ nửa backend (SA4E-475) đã live;
> phần còn lại đúng là nửa extension (SA4E-476) mà extension host chưa nạp lại.

## 3) Cùng lệnh qua tool code-intel của phiên làm việc (native MCP tool)

```text
tools["code-intel"].mem_ingest_file({
  file_path: "documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md",
  base_dir: "C:\\projects\\kiro\\SDLC-Agents-4-Enterprise",
  type: "CONTEXT",
})
→ Error: PATH_REJECTED_OUTSIDE_ALLOWLIST: Workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise' is not registered in the allowlist. Configure MCP_WORKSPACE_ROOTS to include this path.
```

> Tool native đi qua **đúng** extension host (`.code-intel/settings.json` → `mcpUrl` 9183) ⇒ cùng kết luận với mục 1.

## 4) Giới hạn của bằng chứng live — và bằng chứng thay thế

**Vì sao live chưa xanh:** extension host (PID 56276, `serverInfo.name = sdlc-agents-4-enterprise`) nạp code
khi khởi động window; fix SA4E-476 nằm trong `extension/src/services/allowlist-mirror.ts` nên **phải reload
window** mới nạp được. `npm run compile` trong `extension/` đã build lại `extension/out/**` (gitignored) nhưng
process extension host cũ vẫn giữ module đã require trong RAM.

**Vì sao KHÔNG reload:** window Antigravity IDE đang chạy phiên agent khác (`agy.exe --hub`) trong cùng working
tree; reload window gián đoạn phiên đó. Theo policy "evidence phải đến từ build thật" + "không phá phiên khác",
agent này **dừng ở bằng chứng unit/integration** và ghi rõ giới hạn thay vì tuyên bố live pass.

**Bằng chứng thay thế (đã chạy thật, xanh):**

| Mức | Bằng chứng | Kết quả |
|---|---|---|
| Unit | `extension/src/services/__tests__/allowlist-mirror.workspace-folders.test.ts` — AC-1..AC-5 | 12/12 PASS |
| Integration (đúng đường code của lỗi live) | `Base64ProxyService.proxyInput("mem_ingest_file", { file_path, base_dir })` → `resolveWorkspacePath` → allowlist mirror | PASS — `content_base64` được nạp, `file_path` resolve về `<open folder>/doc.md` |
| Regression | 4 file AC-6 (`backend-local-tools.base-dir`, `base-dir-resolution.worktree`, `backend-local-tools.worktree`, `worktree-trust/worktree-units`) | 4 file / 41 test PASS |
| Full suite | `npm run test` (extension) | xanh (xem `extension-mirror-fix.md` §3) |
| Build / lint | `npm run compile` / `npm run lint` (extension) | exit 0 / 0 error |

**Cách đóng live gap (1 thao tác, của người vận hành):** trong Antigravity IDE chạy
`Developer: Reload Window` (hoặc restart IDE) ⇒ extension host nạp `extension/out/**` mới ⇒ gọi lại
`mem_ingest_file` với `base_dir` = repo root phải trả `{"status":"ingested","entries":1,...}` như mục 2.
