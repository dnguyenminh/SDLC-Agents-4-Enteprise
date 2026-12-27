# RUN-LOG — SA4E-462

**Ticket:** SA4E-462 — [Phase 3] Generation Service: Prompt + Enough-Context Loop + Citations
**Jira:** SA4E-462 (id 14350) · Epic: SA4E-459 · Wave: 4
**Dependencies:** SA4E-461 (Wave 2, upstream) · SA4E-463 (Wave 1, upstream)

---

## Milestones

| # | Date | Agent | Action | Output | Status |
|---|------|-------|--------|--------|--------|
| 1 | 2026-12-22 | ba-agent | Tạo BRD cho SA4E-462 (business flow, use cases, NFRs) | `BRD.md` + diagrams `business-flow`, `use-case` (drawio + PNG) | ✅ Done |
| 2 | 2026-12-22 | ta-agent | Tạo FSD cho SA4E-462 (use cases chi tiết, API contracts, data specs, open issues OI-01..OI-07) | `FSD.md` v1.0 + 5 drawio diagrams (`business-flow`, `use-case`, `system-context`, `data-flow`, `sequence-query`) | ✅ Done |
| 3 | 2026-12-22 | SM | Export FSD sang DOCX | `FSD-v1.0-SA4E-462.docx` | ✅ Done |
| 4 | 2026-12-22 | SM | Tạo `STATUS.json` + `RUN-LOG.md` (khởi tạo trạng thái pipeline) | `STATUS.json`, `RUN-LOG.md` | ✅ Done |
| 5 | 2026-12-23 | dev-agent | Created UG.md v1.0 (pre-implementation draft, `[EVIDENCE REQUIRED]` markers thay vì runtime evidence — feature chưa implement). Nội dung: Overview, How-to-use `/api/v1/generate` (curl + response mẫu), Key Elements tables (request/response/citation/refusal), Troubleshooting 7 error codes, FAQ, evidence checklist. Schema theo TDD v1.0 §3.7/§5.1/§7.1. Đã ingest vào KB (type=PROCEDURE) | `UG.md` (254 dòng) | ✅ Done |
| 6 | 2026-12-23 | qa-agent | Created STP diagrams test-coverage + test-execution-flow (drawio+png), fixed STP image refs. XML validated (root mxGraphModel, 0 self-closing edge, 0 nested mxCell, 0 comment, raw `&` = 0); PNG magic bytes 89 50 4E 47 verified (coverage 344,320 B · exec-flow 490,532 B). Image refs tại STP §2.7 + §3.3 giờ resolve OK. Ingest 2 drawio vào KB (type=ARCHITECTURE) | `diagrams/test-coverage.{drawio,png}`, `diagrams/test-execution-flow.{drawio,png}` | ✅ Done |

## Pending

| # | Phase | Agent | Deliverable | Prerequisites |
|---|-------|-------|-------------|---------------|
| P1 | Phase 3 — Design | sa-agent | `TDD.md` (+ diagrams: architecture, component, class) | FSD ✅ · PHẢI resolve OI-01..OI-07 |
| P2 | Phase 4 — Test Planning | qa-agent | `STP.md`, `STC.md`, RTM (+ diagrams: test-coverage, test-execution-flow) | BRD ✅ + FSD ✅ + TDD ⏳ |
| P3 | Phase 5.5 — User Guide | dev-agent | `UG.md` | Code + BRD + FSD + TDD |

---

## ⚠️ Diagrams — Discrepancy Flag (2026-12-22)

- **Báo cáo từ session cha:** 4/5 PNG exported, 1 failed (`sequence-query`).
- **Kết quả disk scan (SM verify):** chỉ thấy **2/5 PNG** trên disk (`business-flow.png`, `use-case.png`).
- **PNG bị thiếu nhưng FSD.md Diagram Index đang tham chiếu:**
  1. `diagrams/system-context.png` — drawio có, PNG không có
  2. `diagrams/data-flow.png` — drawio có, PNG không có
  3. `diagrams/sequence-query.png` — export failed (drawio có)
- **Action required:** Re-export 3 PNG thiếu (drawio → PNG) trước/khi Phase 3, đảm bảo FSD.md không có broken image references. Sau re-export, cập nhật `STATUS.json` → `diagrams.inventory`.

## Open Issues Tracking (từ FSD.md — phải resolve trước/khi TDD)

| ID | Issue | Owner | Due At | Status |
|----|-------|-------|--------|--------|
| OI-01 | Generator boundary: extension agent vs standalone service | SA Agent | Before TDD complete (Entry E3) | 🔴 Open |
| OI-02 | Scaffold path: implement (A) vs remove (B) cho `/api/rag/*` | SA Agent | At TDD | 🔴 Open |
| OI-03 | Citations schema extension cho chunk_id/page_heading | SA Agent | At TDD (migration plan) | 🔴 Open |
| OI-04 | LLM provider on UAT cho e2e tests | Platform Team | At TDD (Entry E4) | 🔴 Open |
| OI-05 | Sample question set cho verification | QA Agent + SM | Test Planning (Entry E6) | 🔴 Open |
| OI-06 | Loop config defaults (max_rounds=3, token_budget=4000) — confirm | Platform Team | At TDD | 🔴 Open |
| OI-07 | Async generation cần không? (job table + status route) | SA Agent | At TDD | 🔴 Open |

---

## Notes

- FSD footer: *"Next: TDD by SA Agent (must resolve OI-01 through OI-07)."*
- Jira status chưa được verify trong session này — cần re-check khi resume (SM Step 0).
- Attach status của `FSD-v1.0-SA4E-462.docx` lên Jira: cần verify (file DOCX đã tồn tại trên disk).

## SM Close-out Run — 2026-12-23

| Date | Agent | Action | Files |
|------|-------|--------|-------|
| 2026-12-23 | SM | Exported 3 missing FSD PNGs (system-context, data-flow, sequence-query) via draw.io CLI | diagrams/*.png (3) |
| 2026-12-23 | SM | Exported DOCX: BRD/TDD/STC/RTM/UG v1.0 (+ FSD trước đó); sanitized stray --- YAML for pandoc | *.docx (5 mới) |
| 2026-12-23 | SM | Attached 6 DOCX + 9 drawio lên Jira SA4E-462 (UG/STP attach sau khi qa-agent xong) | Jira |
| 2026-12-23 | SM | Reconciled STATUS.json: design/test_planning/user_guide → done (disk-verified); diagrams inventory 9/9 | STATUS.json |

## SM Packaging Completion — 2026-12-23

| Date | Agent | Action | Files |
|------|-------|--------|-------|
| 2026-12-23 | qa-agent | Created STP diagrams test-coverage (82 cells) + test-execution-flow (38 cells) drawio+png; STP image refs fixed; KB ingested ×2 | diagrams/test-coverage.*, diagrams/test-execution-flow.* |
| 2026-12-23 | SM | Exported STP-v1.0-SA4E-462.docx (sanitize YAML + embed 2 images); attached STP + 2 drawio lên Jira; transition To Do → In Progress (docs complete, DEV next) | STP docx, Jira |


## 2026-12-24 — SA4E-459 Wave D (documents + evidence + Jira attach)

| # | Timestamp | Agent | Phase | Action | Result |
|---|---|---|---|---|---|
| D-1 | 2026-12-24 23:59 | dev-agent | 5.5 / 6 | Docs as-built addendum (BRD/FSD/TDD/STP/STC/RTM/TEST-REPORT/DPG), UG end-user format, tests 9 files / 89 passed / 0 failed / 0 skipped, 19 Jira attachments, KB ingest | ✅ 8 PASS, 1 PARTIAL (AC3.9 cần LLM thật) |
| D-2 | 2026-12-25 00:20 | dev-agent | 5.5 | Gate-D fix: UG viết lại theo chuẩn end-user (v2.1) với transcript thật từ instance thử riêng (401/400/403, từ chối ALL_ROUNDS_FAILED khi không có LLM); bỏ các tuyên bố "chưa implement"; UG-v2.1 DOCX đính kèm Jira, ingest KB | ✅ AC3.9 vẫn PARTIAL (cần LLM thật) |
