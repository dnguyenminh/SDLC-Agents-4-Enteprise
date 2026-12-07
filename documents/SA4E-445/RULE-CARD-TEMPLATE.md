# Rule Card / ADR — Template & Standard (SA4E-445 v2.11)

> **Mục tiêu:** Chuẩn metadata để KB (mem_ingest) hỗ trợ **module-scoped retrieval**
> — LLM nhỏ chạm module `backend/src/admin` tự query được 2-3 rule cards liên quan
> thay vì query tự do top-N BM25.
>
> **Fail-open:** thiếu metadata → ingest vẫn thành công nhưng log warning.
> **Không block** ingest (agent tự học dần).

## Khi nào dùng Rule Card

Ingest như `DECISION` (hoặc `CONTEXT` với tag `card:*`) khi:
- Quyết định kiến trúc (ADR) ảnh hưởng 1+ module
- Quy ước đặt tên / xử lý lỗi / cấu hình bảo mật cho 1 module
- "Bẫy" (gotcha) đã gặp — lỗi dây chuyền, pattern sai đã sửa
- Hợp đồng dữ liệu / luồng nghiệp vụ giữa các module

## Schema bắt buộc (encoded trong `tags`)

| Field | Tag | Ví dụ | Bắt buộc |
|---|---|---|---|
| Module | `module:<path>` | `module:backend/src/admin` | ✅ (DECISION / card:*) |
| Severity | `severity:<level>` | `severity:high` | ✅ (DECISION / card:*) |
| Card type | `card:<type>` | `card:adr` / `card:rule` / `card:gotcha` / `card:convention` | ⚠️ khuyến nghị |
| Domain | `domain:<domain>` | `domain:auth` | tùy chọn |
| Date | `date:YYYY-MM-DD` | `date:2026-11-29` | tùy chọn |

**Severity levels:** `critical`, `high`, `medium`, `low` — dùng cho thứ tự
trích xuất trong `get_module_context` (critical trước, low sau).

## Module path — quy tắc normalize

- lowercase, backslash → `/`, trim trailing `/`
- `backend\src\admin/` → `backend/src/admin`
- **Prefix match:** query `backend` khớp `backend/src/admin`, `backend/src/engine`, ...

## Ví dụ mem_ingest chuẩn

```
mem_ingest(
  content: "## ADR-042 — Admin auth uses server-side token, not localStorage\n\nDecision: replace getAdminToken() localStorage trust with JWT issued by /api/admin/auth/login. Rationale: localStorage is XSS-readable; JWT in httpOnly cookie + short expiry is safer.\n\nImpact: server/index.ts:192-196, all admin routes now require valid JWT (fail-closed 401).",
  summary: "ADR-042: admin auth via server-issued JWT (replaces localStorage token)",
  type: "DECISION",
  source: "adr/ADR-042",
  tags: "module:backend/src/admin, domain:auth, severity:critical, card:adr, date:2026-11-29",
  scope: "PROJECT",
)
```

## Ví dụ Gotcha card

```
mem_ingest(
  content: "## Gotcha — sandbox_exec cwd doubling on Windows\n\nRunning `npx tsc --noEmit backend/` with cwd=backend/ produces TS6231 (path doubled: backend/backend/). The sandbox cwd is ALREADY the workspace-relative dir; never prefix path args with it.\n\nFix: resolveSandboxCwd now statSyncs + returns CWD_NOT_FOUND for missing paths; executeSandboxCall appends a [hint] on non-zero exit.",
  summary: "Gotcha: sandbox_exec cwd doubling (never prefix path args with cwd)",
  type: "CONTEXT",
  source: "gotcha/sandbox-cwd",
  tags: "module:extension/src/pi-workflow/sandbox, domain:build, severity:medium, card:gotcha, date:2026-11-22",
  scope: "PROJECT",
)
```

## Checklist trước ingest (agent self-check)

- [ ] `module:<path>` có mặt? (DECISION / card:* bắt buộc)
- [ ] `severity:<level>` có mặt? (DECISION / card:* bắt buộc)
- [ ] Module path đã normalize (lowercase, `/`, không trailing `/`)?
- [ ] Content tự đủ nghĩa (không cần đọc file khác để hiểu)?
- [ ] Citation `file:line` thật (đã đọc verify, không bịa)?

## Kết nối với get_module_context

```
get_module_context(module="backend/src/admin")
  → Tier 1: code_search("backend/src/admin") → top symbols
  → Tier 2: code_traverse(symbol, depth=2) + KB cards (severity-ordered)
  → model tự quyết Tier 3: read_code_block khi cần body
```

Card có `module:backend/src/admin` sẽ được `get_module_context(module="backend/src/admin")`
trích về (prefix match: `backend` cũng khớp).
