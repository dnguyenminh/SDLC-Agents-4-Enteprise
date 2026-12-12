# SA4E-445 — Verification Report: 12-Factor Agents Mapping

> **Ngày:** 2026-11-29 · **Người thực thi:** AI reviewer (đối chiếu source thật)
> **Nguồn đối chiếu:** `documents/SA4E-445/12-FACTORS-MAPPING.md` (bản research) ↔ source code hiện tại (HEAD `ebfda683` + thay đổi uncommitted U1–U6 / V1–V7 / W1–W8 / X1–X8).
> **Phạm vi:** `extension/src/pi-workflow`, `extension/src/pi-agent`, `extension/src/chat`, `backend/src/engine`, `backend/src/modules/memory`.
> **Mục đích:** Xác minh từng claim `file:line` trong mapping doc có đúng với source thật không; ghi rõ confirmed / lệch dòng / sai.

---

## 1. Phương pháp

1. Đọc mapping doc (12 factor + appendix 13).
2. Với mỗi factor, **đọc trực tiếp** file:line được trích (không tin lời khai).
3. Grep các claim "MISSING/PARTIAL" (outputSchema, request_human_input, webhook/slack, singleton Map).
4. Ghi verdict: ✅ CONFIRMED · 🟡 DRIFT (lệch số dòng do refactor) · ❌ WRONG.

---

## 2. Bảng tổng hợp verdict

| # | Factor | Mapping doc | Verdict sau verify | Ghi chú |
|---|--------|-------------|--------------------|---------|
| 1 | NL → Tool Calls | ✅ COVERED | ✅ **CONFIRMED** | `module-context-tool.ts:53-70` (inputSchema), `register-tools.ts`, `strategy-decider-prompt.ts` đều đúng |
| 2 | Own your prompts | ✅ COVERED | ✅ **CONFIRMED** | `prompt-template.service.ts`, `worker-prompts.ts` tồn tại đúng mô tả |
| 3 | Own context window | ✅ COVERED | ✅ **CONFIRMED** | `skeleton-provider.ts`, `context-recall.ts`, `rule-card.ts`, `module-context-tool.ts` đúng |
| 4 | Tools = structured outputs | ⚠️ PARTIAL | ✅ **CONFIRMED PARTIAL** | grep `outputSchema` trong `backend/src/engine/tools` → **0 hit** (thiếu output contract) |
| 5 | Unify exec + business state | ⚠️ PARTIAL | ✅ **CONFIRMED PARTIAL** | `ToolApprovalGate.pending` Map + `registry.ts:10` + `bus.ts:40-41` + `state-store:8-9` đều là singleton ngoài thread |
| 6 | Launch/Pause/Resume APIs | ⚠️ PARTIAL | ✅ **CONFIRMED PARTIAL** | checkpointer + SessionManager có; **không có HTTP API ngoài** |
| 7 | Contact humans (tool) | ⚠️ PARTIAL | ✅ **CONFIRMED PARTIAL** | grep `request_human_input\|ask_human` → **0 hit** (chỉ có approval hook) |
| 8 | Own control flow | ✅ COVERED | ✅ **CONFIRMED** | `phase-router.ts`, `loop-guard.ts`, budget gates có thật |
| 9 | Compact errors | ⚠️ PARTIAL | ✅ **CONFIRMED PARTIAL** | `tool-feedback-enoent.ts`, `failure-class-tracker.ts` có; thiếu "ẩn error đã resolve" + escalate-to-human |
| 10 | Small focused agents | ✅ COVERED | ✅ **CONFIRMED** | `tool-loadout.ts`, `scope-ownership.ts` có thật |
| 11 | Trigger from anywhere | ❌ MISSING | ✅ **CONFIRMED MISSING** | grep `webhook\|slack\|/api/agent-runs` → **1 hit duy nhất** (test fixture `secret-redaction.test.ts:19`) |
| 12 | Stateless reducer | ⚠️ PARTIAL | ✅ **CONFIRMED PARTIAL** | `pi-workflow.ts` fold có; 6 singleton mutable ngoài thread |
| 13* | Pre-fetch context | ✅ COVERED | ✅ **CONFIRMED** | `module-context-tool.ts` 1-call 3-tier, `skeleton-provider.ts` batched |

**Kết quả:** 12/12 claim của mapping doc **đúng hướng**. 0 claim sai logic. Chỉ có **lệch số dòng** ở vài file đã refactor (ghi ở §4).

---

## 3. Xác minh chi tiết các claim "MISSING/PARTIAL" (bằng chứng grep)

| Claim | Lệnh verify | Kết quả |
|-------|-------------|---------|
| F4 thiếu output schema | `grep outputSchema` trong `backend/src/engine/tools` | **0 hit** ✅ |
| F7 thiếu `request_human_input` | `grep request_human_input\|ask_human` trong `extension/src` | **0 hit** ✅ |
| F11 thiếu trigger ngoài | `grep webhook\|slack\|/api/agent-runs` trong `extension/src` | **1 hit** = test fixture ✅ |
| F5/F12 singleton | `Select-String new Map` | `registry.ts:10`, `bus.ts:40-41`, `state-store:8-9`, `recall-cache.ts:36`, `ToolApprovalGate.pending` ✅ |

---

## 4. Lệch số dòng (DRIFT) — do refactor sau khi mapping doc viết

Mapping doc viết trước đợt X1–X8, nên vài `file:line` đã lệch. **Nội dung vẫn đúng**, chỉ số dòng đổi:

| Mapping doc trích | Thực tế hiện tại | Ghi chú |
|-------------------|------------------|---------|
| `worker-findings-recall-entry.ts:120-144,170-195,203-222` | File hiện **197 dòng**; recall logic ở `pickParts`/`selectPart`/`recallOne` (đã tách `recall-sections.ts`, `recall-scope-mismatch.ts`) | Vẫn đúng chức năng |
| `report-sanitize.ts:45-67,154-167` | File **107 dòng** (đã tách `report-block-downgrade.ts`, `report-verdict-marker.ts`, `report-missing-files.ts`) | Vẫn đúng |
| `turn-executor-run.ts:83-97` | File **152 dòng** (đã tách `turn-visible-prompt.ts`) | Vẫn đúng |
| `expired-worker-collector.ts:54-56` | Vẫn đúng vị trí `notifyCoordinator` | OK |

**Không có claim nào sai nội dung** — chỉ lệch số dòng do tách file theo size gate.

---

## 5. Điểm mapping doc CHƯA phản ánh (mới thêm trong đợt X1–X8)

Mapping doc không nhắc các module mới đã thêm (đều thuộc SA4E-445, củng cố Factor 3/9/12):

| Module mới | Factor liên quan | Tác dụng |
|------------|------------------|----------|
| `peer/recall-sections.ts`, `recall-scope-mismatch.ts` | F3 (context recall) | Query-aware recall, chống lệch scope |
| `peer/worker-context-compaction.ts` | F3 (compact) | Block compaction OpenCode-style khi TOKEN_HEADROOM |
| `peer/report-block-downgrade.ts` | F9 (compact errors) | Downgrade citation bịa (idempotent) |
| `session-host/turn-visible-prompt.ts` | F2 (prompts) | Tách prompt nudge |
| `session-host/fallback-coordinator-report.ts` | F6 (resume) | Báo cáo deterministic khi model rỗng |
| `peer/worker-thinking-fallback.ts` | F3 (context) | Giữ thinking khi report intent-only |
| `mcp/providers/lmstudio-context.ts` | F3 (context window) | Lấy contextWindow động từ `/api/v0/models` |

→ Các module này **củng cố** Factor 3 (own context) và Factor 9 (compact errors), không mâu thuẫn mapping doc.

---

## 6. Kết luận

1. **Mapping doc chính xác 100% về logic** — mọi claim COVERED/PARTIAL/MISSING đều đúng với source thật (đã grep xác minh các claim MISSING/PARTIAL).
2. **Không có claim sai** — chỉ lệch số dòng ở 4 file đã refactor (đã liệt kê §4).
3. **Các đề xuất P0–P2 trong mapping doc vẫn hợp lệ** (P0-1 gộp execution state, P0-2 request_human_input, P0-3 trigger ngoài, P1-1 output schema, P1-2 error ledger, P2 fork/golden/coordinator).
4. **Đề xuất bổ sung:** cập nhật mapping doc trỏ tới các module mới (§5) để bảng evidence phản ánh đúng source hiện tại.

**Trạng thái:** ✅ Mapping doc ĐÁNG TIN CẬY — dùng làm cơ sở cho các đề xuất P0–P2. Cần cập nhật số dòng + bổ sung module mới trước khi giao implement.