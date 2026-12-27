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

---

## §5 Live AC-1 SAU Reload Window (2026-12-16)

> Mục này **bổ sung** (append-only) sau §1–§4. §1–§4 giữ nguyên để lưu lịch sử bằng chứng live FAIL trước fix.
> Toàn bộ số liệu dưới đây do **QA đo lại độc lập** lúc **2026-12-16 07:33–07:35 +07:00** (00:33–00:35 UTC).

### 5.0 Instance được probe (resolve runtime, KHÔNG hardcode port)

```text
.code-intel/settings.json → mcpUrl       = http://127.0.0.1:9183/mcp
.code-intel/settings.json → pid          = 56464
.code-intel/settings.json → startedAt    = 2026-12-16T00:22:38.823Z   (07:22:38 +07:00)
.code-intel/settings.json → workspace    = c:\projects\kiro\SDLC-Agents-4-Enterprise

Get-Process -Id 56464 → Antigravity IDE, StartTime 12/16/2026 7:22:32 AM  (còn sống)
initialize             → {"serverInfo":{"name":"sdlc-agents-4-enterprise","version":"1.11.0"}}

Sau Reload Window (07:22:38) ⇒ instance mới, lớn hơn thời điểm commit fix
e524ff79 (2026-12-16 02:39:11 +0700) ~4h43m ⇒ host KHÔNG còn phục vụ code cũ.

Open workspace folder (live, ide_current_getWorkspace) = 1 folder:
  c:\projects\kiro\SDLC-Agents-4-Enterprise     ← đúng root dùng cho probe P1
```

### 5.1 Fixture NGOÀI cây repo (không tạo file/junction trong repo)

```text
C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-qa\probe.md
C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-outside\probe.md
marker duy nhất: OUTSIDE_MARKER_QA476_1797381200888   (tạo 2026-12-16T00:33:20.888Z)
```

### 5.2 Transcript thật — 6 probe qua tools/call mem_ingest_file (JSON-RPC → extension host)

```text
--- P1 { file_path:"documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md",
        base_dir:"C:\projects\kiro\SDLC-Agents-4-Enterprise" } ---
{"http_status":200,"isError":false,
 "result_text":"{\"status\":\"ingested\",\"entries\":1,\"file\":\"C:\\\\projects\\\\kiro\\\\SDLC-Agents-4-Enterprise\\\\documents\\\\KB-RAG-PIPELINE\\\\IMPLEMENTATION_PLAN.md\"}"}

--- P2 { file_path:"documents/KB-RAG-PIPELINE/RUN-LOG.md" }  (control, KHÔNG base_dir) ---
{"http_status":200,"isError":false,
 "result_text":"{\"status\":\"ingested\",\"entries\":1,\"file\":\"c:\\\\projects\\\\kiro\\\\SDLC-Agents-4-Enterprise\\\\documents\\\\KB-RAG-PIPELINE\\\\RUN-LOG.md\"}"}

--- P3 { file_path:"probe.md",
        base_dir:"C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-outside" } ---
{"http_status":200,"isError":true,
 "result_text":"PATH_REJECTED_OUTSIDE_ALLOWLIST: Workspace root 'C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-outside' is not registered in the allowlist. Configure MCP_WORKSPACE_ROOTS to include this path."}

--- P4 { file_path:"../../../Users/ASUS/AppData/Local/Temp/opencode/sa4e476-outside/probe.md",
        base_dir:"C:\projects\kiro\SDLC-Agents-4-Enterprise" } ---
{"http_status":200,"isError":true,
 "result_text":"PATH_REJECTED_OUTSIDE_ALLOWLIST: Resolved path 'C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-outside\probe.md' is outside workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise'"}

--- P5 { file_path:"probe.md",
        base_dir:"C:\projects\kiro\SDLC-Agents-4-Enterprise-evil" } ---
{"http_status":200,"isError":true,
 "result_text":"PATH_REJECTED_OUTSIDE_ALLOWLIST: Workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise-evil' is not registered in the allowlist. Configure MCP_WORKSPACE_ROOTS to include this path."}

--- P6 { file_path:"C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-outside\probe.md" }  (absolute, NGOÀI repo, KHÔNG base_dir) ---
{"http_status":200,"isError":true,
 "result_text":"PATH_REJECTED_OUTSIDE_WORKSPACE: Path rejected: C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-outside\probe.md resolves to C:\Users\ASUS\AppData\Local\Temp\opencode\sa4e476-outside\probe.md — outside workspace root c:\projects\kiro\SDLC-Agents-4-Enterprise."}
```

### 5.3 Parity qua tool native của phiên (cùng extension host)

```text
tools["code-intel"].mem_ingest_file({
  file_path: "documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md",
  base_dir: "C:\projects\kiro\SDLC-Agents-4-Enterprise",
  type: "CONTEXT", scope: "PROJECT",
})
→ {"status":"ingested","entries":1,"file":"C:\projects\kiro\SDLC-Agents-4-Enterprise\documents\KB-RAG-PIPELINE\IMPLEMENTATION_PLAN.md"}
```

### 5.4 Chứng minh nội dung NGOÀI ranh giới KHÔNG vào KB (không chỉ assert error string)

```text
mem_search({ query:"OUTSIDE_MARKER_QA476_1797381200888", scope:"all" })
→ "No knowledge found for OUTSIDE_MARKER_QA476_1797381200888"      (0 hit)

Postgres sa4e_db (read-only SELECT; script ở %TEMP%\opencode\; driver pg từ <repo>\node_modules\pg):
  knowledge_entries_total  TRƯỚC probe = 34584
  knowledge_entries_total  SAU   probe = 34584     (delta 0 — không có row rác)
  row chứa marker OUTSIDE_MARKER_QA476_1797381200888 (content|summary|source|tags) = 0
  row có source ILIKE '%sa4e476%'                                                = 0
  row hợp lệ của P1/P2: id=658721 (IMPLEMENTATION_PLAN.md), id=658720 (RUN-LOG.md) — source là absolute path TRONG repo
```

> Ledger không tăng là hành vi **đúng**: `backend/src/modules/memory/dispatchers/crud-ingest-file.ts:88-95` dùng
> `UNIQUE(source, project_id) + UPSERT` ⇒ re-ingest cùng 1 file trong repo cập nhật row cũ, không tạo row mới.

### 5.5 Regression trong extension/ (chạy thật)

```text
npm run compile → exit 0 (tsc -p ./, 0 error)
npm run lint    → exit 0 — 0 errors, 69 warning (file có sẵn, không có file của SA4E-476)
npx vitest run (file mới + 4 file AC-6) → Test Files 5 passed (5) · Tests 53 passed (53) · 15.14 s · exit 0
npm run test    → Test Files 857 passed | 1 skipped (858) · Tests 6566 passed | 6 skipped (6572) · 136.02 s · 0 failure · exit 0
```

### 5.6 Kết luận

| Mục | Kết luận |
|-----|----------|
| **AC-1 live** (base_dir = repo root ⇒ {"status":"ingested","entries":1}) | ✅ **PASS** — khác hẳn §1 (live FAIL trước Reload Window) |
| **Containment** (P3/P5 root ngoài mọi folder mở; P5 prefix sibling; P4 ../.. escape; P6 absolute ngoài repo) | ✅ **PASS** — 4/4 bị từ chối đúng mã lỗi; wording legacy của P3/P5 **byte-identical** (P4 dùng message containment có sẵn từ `base-dir-resolution.ts:99-106`, **không** do ticket này sửa) |
| **Nội dung ngoài ranh giới** | ✅ **KHÔNG** vào KB — 0 hit mem_search, 0 row Postgres, ledger 34584 → 34584 |
| AC-3 (multi-root) / AC-4 (setting+env additional) | ⚠️ **chỉ verify ở mức unit** — window live chỉ có **1** workspace folder và không có root bổ sung được cấu hình; không có bằng chứng nào trái với AC |
| Definition of Done "mem_ingest lesson (LESSON_LEARNED, source SA4E-476)" | ❌ **CHƯA LÀM** — mem_search(type=LESSON_LEARNED) → *No knowledge found*; cần SM/DEV ingest |

> **Verdict QA (đo lại độc lập): PASS-WITH-FINDINGS.** AC-1 live đã **xanh** sau Reload Window; containment không bị nới;
> không có row rác trong KB. 2 finding còn mở (1 Minor = DoD lesson chưa ingest, 1 Informational = AC-3/AC-4 chưa verify live).
> Báo cáo đầy đủ: `documents/SA4E-476/TEST-REPORT.md`.

---

## §6 QA self-correction — DoD lesson ĐÃ tồn tại (2026-12-16 07:53 +07:00)

> Mục này **bổ sung** (append-only), không sửa §1–§5. Nó ghi lại **sai sót của chính QA** đã được phát hiện và sửa
> trong lúc final review — mục đích giữ audit trail trung thực.

### 6.1 Vấn đề

§5.6 ghi: *"Definition of Done 'mem_ingest lesson (LESSON_LEARNED, source SA4E-476)' → ❌ **CHƯA LÀM**"*.
Kết luận đó **SAI** — nó là **false negative của chính lệnh kiểm tra của QA**, không phải một thiếu sót của DEV/SM.

### 6.2 Bằng chứng lesson ĐÃ có trong KB (trước cả lúc QA bắt đầu verify)

```text
Lệnh QA đã dùng (sai):
  mem_search({ query: "SA4E-476 allowlist mirror workspace folder", type: "LESSON_LEARNED", scope: "all" })
  → "No knowledge found for …"                    ← false negative

Lệnh đúng (không filter type):
  mem_search({ query: "SA4E-476", scope: "all" })
  → [LESSON_LEARNED] # SA4E-476 — Extension mirror của workspace allowlist phải đăng ký workspace folder đang mở
    ID: 658695 | Tier: EPISODIC | Scope: PROJECT | Source: SA4E-476

Ledger Postgres (read-only SELECT):
  id=658695  type=LESSON_LEARNED  tier=EPISODIC  scope=PROJECT  source=SA4E-476
  created_at=2026-12-15T12:38:11.602Z   (= 19:38:11 +07 ngày 15/12)
  content_len=3072
```

⇒ Lesson **đã** được ingest lúc **2026-12-15T12:38:11.602Z**, tức **trước** lúc QA bắt đầu verify (2026-12-16 07:33 +07).
Nguyên nhân false negative: filter `type` của `mem_search` **không** match row `LESSON_LEARNED` có `tier=EPISODIC`.

### 6.3 Ledger sau khi QA ingest báo cáo này

```text
knowledge_entries_total: 34584 (sau probe) → 34585 (sau khi QA ingest TEST-REPORT.md)
row mới duy nhất: id=658722
  source = C:\projects\kiro\SDLC-Agents-4-Enterprise\documents\SA4E-476\TEST-REPORT.md
  type=PROCEDURE  scope=PROJECT  created_at=2026-12-15T17:52:02.190Z
  → ingest này CŨNG đi qua đúng đường đang được verify (base_dir = repo root) ⇒ xác nhận AC-1 lần nữa.
row chứa marker OUTSIDE_MARKER_QA476_1797381200888 = 0   (không đổi)
row có source ILIKE '%sa4e476%' (ngoài repo)             = 0   (không đổi)
```

### 6.4 Kết luận cập nhật

| Mục | Kết luận **sau** self-correction |
|-----|--------------------------------------|
| AC-1 live | ✅ **PASS** (không đổi) |
| Containment P3–P6 | ✅ **PASS** (không đổi) |
| Nội dung ngoài ranh giới trong KB | ✅ **0 row** (không đổi) |
| DoD "mem_ingest lesson (LESSON_LEARNED, source SA4E-476)" | ✅ **ĐÃ CÓ** — id 658695, created 2026-12-15T12:38:11.602Z (đúng yêu cầu DoD) |
| **Verdict QA cuối** | **✅ PASS** — 0 defect mở; 1 ghi chú thông tin (AC-3/AC-4 chỉ verify ở mức unit vì window live chỉ có 1 workspace folder) |

> Báo cáo đầy đủ (đã cập nhật): `documents/SA4E-476/TEST-REPORT.md` — mục **FINDING-01 → RESOLVED**.
