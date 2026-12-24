# RUN-LOG — SA4E-470 (CRAG tổng quát cho KB)

Epic: SA4E-459 — KB RAG Pipeline · Wave 3 (song song SA4E-469 + SA4E-471) · Coordinator: SM

---

## 2026-12-22 — BA: khởi tạo hồ sơ SA4E-470 (BRD v1.0 Draft)

| Hạng mục | Nội dung |
|---|---|
| **Nhiệm vụ** | SM dispatch: tạo BRD.md + STATUS.json + RUN-LOG.md cho SA4E-470 theo cấu trúc D44 trong brief (§1 Executive Summary, §2 Business Objectives, §3 Scope & Constraints, §4 AC, §5 Stakeholders, §6 Risks & Mitigations) |
| **Nguồn dữ liệu** | (1) SM brief (ticket key, title, priority High, status To Do, epic SA4E-459); (2) `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` §3.5.2 row 4 + §3.5.6 (scope 6 mục + AC-D.1…D.9 nguyên văn + file list) + §3.5.11 (đồ phụ thuộc) + §4 (wave order); (3) Epic BRD `documents/SA4E-459/BRD.md` STORY 8 + §8.1; (4) **xác thực code đã ship** (Appendix B BRD): `dispatchers/search.ts:55,149`, `dispatchers/graph-fallback.ts:18-25,85-128`, `engine/hybrid/HybridSearchService.ts:41-73`, `engine/hybrid/hybrid-config.ts:17`, `evolution/CompositeScorer.ts:25-50`; (5) `documents/SA4E-461/STATUS.json` (trạng thái dependency Wave 2) |
| **⚠️ Jira MCP không khả dụng** | Phiên BA này không có connector Jira (orchestration chỉ có markdown-exporter-local + markitdown; `jira.conf` chỉ chứa project prefix). Nội dung ticket lấy theo SM brief + nguồn repo. **SM cần reconcile với Jira description gốc trước khi ký** (mã độc hại MISATTRIBUTION-W2-01 của Wave 2 là bài học bắt buộc) |
| **✅ BRD v1.0** | `documents/SA4E-470/BRD.md` — 6 mục theo brief + front matter (Document Information / Author Tracking / Revision History / Sign-Off) + Appendix A (ma trận traceability 9 AC + reserved test ID T-ACD.x + evidence path) + Appendix B (9 code anchor hiện trạng + note N-1) + Appendix C (related tickets) + Appendix D (glossary) + Appendix E (reference docs). 6 objectives O1–O6, 7 metrics M-470.1…7, 11 constraints K1–K11, 4 entry conditions E1–E4, 8 risks R-470.1…8 |
| **✅ Diagrams (draw.io only — không Mermaid theo AGENTS.md rule 3)** | `diagrams/crag-use-case.drawio/.png` (2 actor, 6 use case, boundary swimlane) + `diagrams/crag-business-flow.drawio/.png` (3 lane: Caller / mem_search dispatcher / CRAG components; 14 edge). XML validate: well-formed, 0 self-closing edge; PNG export qua draw.io CLI, magic `89 50 4E 47` cả 2 file |
| **Phát hiện N-1 (đưa vào BRD)** | `IMPLEMENTATION_PLAN.md` §3.5.6 liệt kê file modify `backend/src/modules/memory/search/hybrid-search.ts` — **không tồn tại**; Wave 2 đã ship hybrid engine tại `backend/src/modules/memory/engine/hybrid/` (`HybridSearchService.ts`, gate H6 `isHybridSearchEnabled()`). BRD không truyền bá đường dẫn cũ (constraint K10) — SA re-anchor trong TDD |
| **Phát hiện hiện trạng (before baseline)** | Fallback chỉ chạy khi ĐỦ 3 điều kiện: 0 hit + không filter + query khớp PEGA_PATTERNS (`search.ts:55`); empty result trả chuỗi trần `No knowledge found for "<query>"` (`search.ts:149`) — không lý do, không nguồn đã thử. Không evaluator, không rewrite, không fallback chain. Đây là baseline "before" cho AC-D.2 |
| **Dependency status** | SA4E-461 (Wave 2): docs APPROVED (BRD v2.0 / FSD v2.1 / TDD v2.3), TEST-REPORT Round A PASS, nhưng hybrid path còn **dark** (H6), Lot 2 đang chạy, C4 + C8 OPEN ⇒ entry condition E1: SM chốt môi trường đo trước khi chạy evidence AC-D.2/AC-D.9 |
| **Ranh giới file Wave 3 (K8)** | SA4E-470 sở hữu `retrieval-evaluator.ts` / `query-rewriter.ts` / `fallback-chain.ts`; overlap `dispatchers/graph-fallback.ts` (với SA4E-471: multi-hop depth) + `dispatchers/search.ts` (với SA4E-469/471) ⇒ SM phân owner theo lot, điều phối qua RUN-LOG, commit pathspec tường minh |
| **📄 artefact tạo mới** | `documents/SA4E-470/BRD.md` · `documents/SA4E-470/STATUS.json` · `documents/SA4E-470/RUN-LOG.md` · `documents/SA4E-470/diagrams/crag-use-case.drawio` + `.png` · `documents/SA4E-470/diagrams/crag-business-flow.drawio` + `.png` (7 file) |
| **Chưa làm (ngoài phạm vi BA)** | Commit (working tree đang có thay đổi của session khác — chờ SM verify rồi commit pathspec) · DOCX export + Jira attach/transition (SM) · FSD (TA) · TDD (SA) |
| **Bước kế** | (1) SM review BRD v1.0 + reconcile Jira; (2) SM quyết bộ hồ sơ Wave 3 theo D44 (1 bộ chung 469+470+471 vs per-story như SA4E-461); (3) TA FSD sau khi BRD duyệt; (4) SA TDD (kèm re-anchor N-1 + output contract K11); (5) DEV trên UAT theo K1–K11; (6) QA harness AC-D.2/D.9 (≥30 câu paraphrase tiếng Việt + ground truth trong repo) |

## SM Close-out Run — 2026-12-23

| Date | Agent | Action | Files |
|------|-------|--------|-------|
| 2026-12-23 | SM | Reconciled STATUS.json (stale NOT STARTED → DONE); DISCREPANCY documented (TDD re-anchor K10, OI-470.5 deferred) | STATUS.json |
| 2026-12-23 | SM | Exported DOCX BRD/FSD/STP/STC/RTM/UG v1.0; attached 7 DOCX + TDD docx + 12 drawio lên Jira | Jira |
| 2026-12-23 | SM | Jira transition To Do → Done (41) + close-out comment | Jira |


## 2026-12-24 — SA4E-459 Wave D (documents + evidence + Jira attach)

| # | Timestamp | Agent | Phase | Action | Result |
|---|---|---|---|---|---|
| D-1 | 2026-12-24 23:59 | dev-agent | 5.5 / 6 | Docs as-built addendum (BRD/FSD/TDD/STP/STC/RTM/TEST-REPORT/DPG), UG end-user format, tests 4 files / 24 passed / 0 failed / 0 skipped, 11 Jira attachments, KB ingest | ✅ 9/9 PASS |
