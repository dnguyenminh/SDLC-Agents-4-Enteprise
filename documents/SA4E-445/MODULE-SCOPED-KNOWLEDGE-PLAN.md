# SA4E-445 — Kế hoạch Module-Scoped Knowledge Retrieval (v2.10 → v2.11)

> **Ngày:** 2026-11-29
> **Tác giả:** dev-agent
> **Trạng thái:** IMPLEMENTED (Wave 1+2+3 code + tests) — chờ build VSIX + UAT
> **Cập nhật 2026-11-29:** Wave 1 (module filter) + Wave 2 (get_module_context) + Wave 3 (rule-card) code + tests PASS. Backend 544 file / 4345 test PASS.
> **Mục tiêu:** Thêm `module`/`domain`/`severity` metadata vào KB + tool `get_module_context` (3 tầng pipeline: locate → skeleton+graph+cards → on-demand body) + chuẩn ADR/Rule Card
> **Phạm vi:** backend (engine + memory) + extension (pi-workflow + skeleton)
> **Không làm:** không đổi schema DB chính (chỉ thêm columns nullable), không port Python, không sửa tool loadout 16K

---

## 1. Bối cảnh & Vấn đề

### 1.1 Code đã có (giữ nguyên)
| Hạng mục | File | Trạng thái |
|---|---|---|
| AST & Symbol Skeleton | `extension/src/pi-workflow/skeleton/` + `backend/src/engine/parsers/` | ✅ Có (static injection) |
| Call Graph + Traverse | `backend/src/engine/graph/` + `code_traverse` tool | ✅ Có |
| Incremental Re-index | `backend/src/engine/indexer/` + file-watcher + checksum | ✅ Có |
| Hybrid Search (code+KB+graph) | `get_curated_context` + `mem_search` (BM25+vector) | ✅ Có |
| On-demand body drill-down | `read_code_block` (client, line-range) + `read_method` | ✅ Có |
| Episodic memory (worker findings) | `worker_findings_recall` + `context_recall` (SA4E-445 v2.6–v2.10) | ✅ Có |
| KB type filtering (hidden WORKER_FINDING) | `backend/src/modules/memory/search-filters.ts` | ✅ Có |

### 1.2 Gap cần fix (P0–P2)
| # | Gap | Bằng chứng code | Tác động |
|---|---|---|---|
| **P0** | KB không có `module`/`domain`/`severity` metadata | `KnowledgeEntry` (models.ts) + `SearchFilters` (source_prefix, tags) — không field module | LLM nhỏ chạm module `backend/src/admin` không thể query "2-3 rule cards liên quan module đó" — chỉ query tự do top-N BM25 |
| **P1** | Không có pipeline orchestrator 3 tầng | 3 tools riêng (`get_curated_context`, `code_traverse`, `read_code_block`) — model phải tự gọi lần lượt, tốn 3 tool calls + 3 context fills | Model 16K tốn ~30% context chỉ để orchestrate 3 calls |
| **P2** | ADR/Rule Card không có chuẩn structured metadata | `mem_ingest` nhận content tự do — không enforce card schema | KB thành "bãi rác Markdown" như user cảnh báo |

### 1.3 Không làm (out of scope)
- ❌ Không đổi `SkeletonProvider` từ static injection sang on-demand (đó là P3, sau UAT)
- ❌ Không port TokenEconomizer (đã xong B0–B3)
- ❌ Không sửa `loadout.ts` / small-tier tool gating
- ❌ Không thay thế `get_curated_context` (giữ làm fallback khi pipeline chưa ready)

---

## 2. Kiến trúc mục tiêu (3 tầng pipeline)

```
┌─────────────────────────────────────────────────────────────────┐
│ TẦNG 1 — LOCATE (Hybrid Retrieval)                             │
│   mem_search(query, module=...)  +  code_search(query)         │
│   → top-5 symbols + top-3 KB entries (module-scoped)           │
└───────────────────────────┬─────────────────────────────────────┘
                            ▼
┌─────────────────────────────────────────────────────────────────┐
│ TẦNG 2 — SKELETON + GRAPH + CARDS                              │
│   SkeletonProvider(file) + code_traverse(symbol, depth=2)     │
│   + KB rule cards (module-scoped, severity-ordered)            │
│   → bounded context (~3K tokens)                               │
└───────────────────────────┬─────────────────────────────────────┘
                            ▼
┌─────────────────────────────────────────────────────────────────┐
│ TẦNG 3 — ON-DEMAND BODY DRILL-DOWN                            │
│   read_code_block(file, start, end)  khi model cần sửa chi tiết│
│   (mới gọi khi cần, KHÔNG prefetch)                            │
└─────────────────────────────────────────────────────────────────┘
```

**Tool mới: `get_module_context(module, symbol?, intent?, token_budget)`**
- Gọi 1 lần → trả Tier 1 + Tier 2 (bounded)
- Model tự quyết định khi nào gọi Tier 3 (`read_code_block`)

---

## 3. Schema & Data Model

### 3.1 KB metadata (cộng thêm — không đổi schema DB)

> **Quyết định:** KHÔNG tạo migration mới. Dùng `tags` (column có sẵn, comma-separated) + `source` (có sẵn) để encode module/domain/severity. Lý do: tránh schema migration cho DB đang chạy (SQLite + PG), và `tags` đã được `parseSearchFilters` hỗ trợ.

```
# Khi mem_ingest, caller trỏ:
tags: "module:backend/src/admin, domain:auth, severity:high, adr:SA4E-338"
source: "adr/SA4E-338"  (hoặc "rule-card/auth-csrf")
type: "DECISION" | "PROCEDURE" | "CONTEXT" (đã có)

# SearchFilters (mở rộng):
tags: ["module:backend/src/admin", "severity:high"]  → filter
sourcePrefix: "adr/"                                  → filter
```

### 3.2 Rule Card standard (P2)

Mỗi ADR / Rule Card ingest vào KB phải có metadata (encode qua `tags`):

| Field | Format trong `tags` | Ví dụ |
|---|---|---|
| `module` | `module:<path>` | `module:backend/src/admin` |
| `domain` | `domain:<domain>` | `domain:auth`, `domain:security` |
| `severity` | `severity:<level>` | `severity:critical`, `high`, `medium`, `low` |
| `card_type` | `card:<type>` | `card:adr`, `card:rule`, `card:gotcha`, `card:convention` |
| `date` | `date:YYYY-MM-DD` | `date:2026-11-29` |

**Enforcement:** `mem_ingest` dispatcher thêm validation — nếu `type=DECISION` hoặc tags chứa `card:` → bắt buộc có `module:` + `severity:` (nếu thiếu → warning log, không block ingest).

### 3.3 Module path normalization

```
module:backend/src/admin  →  normalize → "backend/src/admin"
module:extension/src/pi-workflow/peer → "extension/src/pi-workflow/peer"
```

- `normalizeModulePath(input)`: lowercase, replace backslash, trim trailing `/`, resolve `./`
- Match rule: KB entry module là **prefix** của query module (vd `backend/src` match `backend/src/admin`)

---

## 4. Implementation Plan (wave-by-wave)

### Wave 1 — P0: KB module-scoped retrieval (backend)

**Mục tiêu:** `mem_search` + `mem_ingest` hỗ trợ `module` filter.

| # | File | Thay đổi | Size |
|---|---|---|---|
| W1-1 | `backend/src/modules/memory/search-filters.ts` | Thêm `module?: string` vào `SearchFilters` + `SearchFilterArgsSchema` (zod) | ~15 dòng |
| W1-2 | `backend/src/modules/memory/engine/search-filter-sql.ts` | Thêm clause `tags LIKE '%module:<normalized>%'` khi `filters.module` có giá trị | ~10 dòng |
| W1-3 | `backend/src/modules/memory/tool-definitions.ts` | `mem_search` inputSchema: thêm `module?: string` (description: "Filter by module path, e.g. 'backend/src/admin'") | ~5 dòng |
| W1-4 | `backend/src/modules/memory/dispatchers/search.ts` | Pass `module` vào `parseSearchFilters` | ~3 dòng |
| W1-5 | `backend/src/modules/memory/dispatchers/crud-ingest.ts` | `mem_ingest`: validate module/severity tags khi type=DECISION (warning, không block) | ~15 dòng |
| W1-6 | `backend/src/modules/memory/__tests__/search-filters.test.ts` | Tests: module filter, prefix match, case-normalize | ~40 dòng |

**Acceptance:**
- [ ] `mem_search(query, module: "backend/src/admin")` → chỉ trả entries có tag `module:backend/src/admin` (hoặc prefix `backend/src`)
- [ ] `mem_search(query, module: "backend")` → trả cả `backend/src/admin`, `backend/src/engine`, ...
- [ ] `mem_ingest(type=DECISION, tags="module:x,severity:high")` → OK
- [ ] `mem_ingest(type=DECISION, tags="no-module")` → log warning, vẫn ingest (fail-open)

---

### Wave 2 — P1: Pipeline orchestrator tool `get_module_context`

**Mục tiêu:** 1 tool trả Tier 1 + Tier 2 bounded. Model tự quyết Tier 3.

| # | File | Thay đổi | Size |
|---|---|---|---|
| W2-1 | `backend/src/engine/tools/module-context-tool.ts` (MỚI) | `get_module_context` tool: input `{module, symbol?, intent?, token_budget?}` → compose Tier 1 (mem_search module-scoped + code_search) + Tier 2 (skeleton outline + code_traverse depth=2 + KB cards) | ~120 dòng |
| W2-2 | `backend/src/engine/tools/register-tools.ts` | Register `get_module_context` vào tool registry | ~5 dòng |
| W2-3 | `backend/src/engine/tools/__tests__/module-context-tool.test.ts` (MỚI) | Tests: module filter, bounded tokens, fallback khi KB empty, symbol resolve | ~60 dòng |
| W2-4 | `extension/src/pi-workflow/session-host/loadout.ts` | Thêm `get_module_context` vào `SMALL_TIER_CODE_INTEL_TOOLS` (protected set 16K) | ~3 dòng |
| W2-5 | `extension/src/pi-agent/prompts/DEV.md` + `SA.md` | Prompt guidelines: "Khi review/sửa module X, gọi get_module_context(module=X) thay vì tự ls+read_code_block nhiều lần" | ~10 dòng/tệp |

**Acceptance:**
- [ ] `get_module_context(module="backend/src/admin")` → trả skeleton outline (class/method signatures) + 2-3 KB rule cards (severity-ordered) + call-graph (depth=2), bounded ~3K tokens
- [ ] `get_module_context(module="backend/src/admin", symbol="UserService.list", intent="modify")` → thêm callers/callees của symbol đó
- [ ] `get_module_context` KHÔNG trả body code (chỉ signatures) — body là việc của `read_code_block` (Tier 3)
- [ ] Tool có trong loadout 16K (small-tier protected)

---

### Wave 3 — P2: ADR/Rule Card standard + ingest validation

**Mục tiêu:** KB có card schema enforced (fail-open), không "bãi rác Markdown".

| # | File | Thay đổi | Size |
|---|---|---|---|
| W3-1 | `backend/src/modules/memory/rule-card.ts` (MỚI) | `RuleCardSchema` (zod): `{module, domain?, severity, card_type, title, content, date}` + `validateRuleCard(tags, type)` → error\|null | ~40 dòng |
| W3-2 | `backend/src/modules/memory/dispatchers/crud-ingest.ts` | Gọi `validateRuleCard` khi ingest; log warning nếu thiếu field (fail-open) | ~10 dòng |
| W3-3 | `backend/src/modules/memory/__tests__/rule-card.test.ts` (MỚI) | Tests: valid card, missing module, missing severity, wrong type | ~30 dòng |
| W3-4 | `.code-intel/steering/` hoặc docs | Template Rule Card (markdown): các field bắt buộc + ví dụ | ~40 dòng |

**Acceptance:**
- [ ] Ingest card có đủ field → OK
- [ ] Ingest DECISION thiếu `module:` → log `[RuleCard] missing module tag for DECISION` (warning, không block)
- [ ] Template Rule Card có trong docs (agent copy-paste được)

---

## 5. Testing & Verification

| Bước | Lệnh | Expected |
|---|---|---|
| Typecheck backend | `npx tsc -p backend/tsconfig.json --noEmit` | 0 errors |
| Typecheck extension | `npx tsc -p extension/tsconfig.json --noEmit` | 0 errors |
| Backend tests (memory) | `npx vitest run backend/src/modules/memory` | 0 fail |
| Backend tests (engine tools) | `npx vitest run backend/src/engine/tools` | 0 fail |
| Extension tests | `npx vitest run extension/src` | 0 fail |
| Full backend | `npx vitest run backend` | 0 new fail (baseline pre-existing) |
| Full extension | `npx vitest run extension` | 0 new fail |
| Bundle markers | Verify `get_module_context` + `module:` + `RuleCardSchema` trong VSIX | True |

**Baseline:** Chạy full suite TRƯỚC khi implement (lưu `vitest-baseline-sa4e445-211.json`) → sau implement so sánh, KHÔNG được có new fail.

---

## 6. Rollout & Deploy

| Bước | Action |
|---|---|
| 1 | Implement Wave 1 (backend) → tests pass |
| 2 | Implement Wave 2 (tool + extension) → tests pass |
| 3 | Implement Wave 3 (rule card) → tests pass |
| 4 | Build backend: `npm run build` (backend/) — dev tsx watch auto-reload |
| 5 | Build VSIX: `npm run package:prod` (extension/) → `kiro --install-extension --force` |
| 6 | UAT: mở SDLC Chat, gõ task review `backend/src/admin` → verify model gọi `get_module_context` (không tự ls+read) |
| 7 | Ingest UAT + update RUN-LOG.md + STATUS.json |

---

## 7. Rủi ro & Mitigation

| Rủi ro | Xác suất | Mitigation |
|---|---|---|
| `tags LIKE '%module:x%'` chậm trên KB lớn (>10K entries) | Thấp (KB hiện ~1K entries) | Nếu slow → tạo index FTS thêm cột (migration riêng, không block) |
| `get_module_context` trả quá nhiều token → 16K overflow | Trung bình | `token_budget` param (default 3000) + hard cap 4000; skeleton truncator đã có sẵn |
| Model nhỏ không biết dùng `get_module_context` (vẫn tự ls+read) | Trung bình | Prompt guidelines (W2-5) + delegation-nudge hint "use get_module_context" |
| KB rule cards bị "bãi rác" nếu không enforce | Cao | W3 fail-open (warning) — KHÔNG block ingest; enforce ở level prompt (agent self-check) |

---

## 8. Definition of Done

- [ ] `mem_search` hỗ trợ `module` filter (W1)
- [ ] `get_module_context` tool hoạt động (W2)
- [ ] Rule Card standard + validation (W3)
- [ ] tsc 0 lỗi (extension + backend)
- [ ] 0 new test fail (full suite so với baseline)
- [ ] VSIX build + install + bundle markers verify
- [ ] UAT: task review module → model gọi `get_module_context`
- [ ] RUN-LOG.md + STATUS.json cập nhật

---

## 9. File-by-file summary

| File | Thao tác | Wave |
|---|---|---|
| `backend/src/modules/memory/search-filters.ts` | Sửa (thêm module) | 1 |
| `backend/src/modules/memory/engine/search-filter-sql.ts` | Sửa (module clause) | 1 |
| `backend/src/modules/memory/tool-definitions.ts` | Sửa (mem_search inputSchema) | 1 |
| `backend/src/modules/memory/dispatchers/search.ts` | Sửa (pass module) | 1 |
| `backend/src/modules/memory/dispatchers/crud-ingest.ts` | Sửa (validate module/severity) | 1 |
| `backend/src/modules/memory/__tests__/search-filters.test.ts` | Sửa (module tests) | 1 |
| `backend/src/engine/tools/module-context-tool.ts` | **Mới** | 2 |
| `backend/src/engine/tools/register-tools.ts` | Sửa (register tool) | 2 |
| `backend/src/engine/tools/__tests__/module-context-tool.test.ts` | **Mới** | 2 |
| `extension/src/pi-workflow/session-host/loadout.ts` | Sửa (protected set) | 2 |
| `extension/src/pi-agent/prompts/DEV.md` | Sửa (guidelines) | 2 |
| `extension/src/pi-agent/prompts/SA.md` | Sửa (guidelines) | 2 |
| `backend/src/modules/memory/rule-card.ts` | **Mới** | 3 |
| `backend/src/modules/memory/__tests__/rule-card.test.ts` | **Mới** | 3 |

**Tổng: 7 file sửa + 4 file mới, ~520 dòng code + test.**

---

## 10. Tham chiếu

- `DELEGATION-ARCHITECTURE.md` §11 (đánh giá phản biện kiến trúc)
- `TOKEN-ECONOMIZER-PORT.md` (B0–B3 đã xong)
- `UAT-SESSION-2026-11-26-ANALYSIS.md` (D1–D8 defects)
- `worker-findings-kb.ts` / `context-recall.ts` (pattern KB ingest + recall)
- `backend/src/engine/graph/` (call graph + traverse)
- `backend/src/engine/skeleton/` (skeleton provider)
