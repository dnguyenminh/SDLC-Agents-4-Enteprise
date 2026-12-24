# RUN-LOG — SA4E-469 (KB Reranker) — Wave 3, Epic SA4E-459

> Nhật ký tiến trình của story `SA4E-469` — [P1] KB Reranker: Cross-Encoder MiniLM (RRF top-50 → top-10) + Offline Eval Harness — trong epic `SA4E-459` (KB RAG Pipeline).
> **Bối cảnh D44 (User, 2026-12-18):** đơn vị hồ sơ = 1 WAVE; Wave 3 = `SA4E-469` + `SA4E-470` + `SA4E-471` (chạy song song). Bộ hồ sơ tại `documents/SA4E-469/` là phần `SA4E-469` theo dispatch của SM ngày 2026-12-22; việc tổ chức bộ hồ sơ chung cho các artefact Wave 3 còn lại thuộc quyết định của SM (BRD §6.3 Q5).
> **Ràng buộc:** version `1.56.0` giữ nguyên · prod `sa4e_db` **ZERO-WRITE về dữ liệu vector/KB** tới khi User duyệt Deploy cuối · test/verify trên `sa4e_db_uat` + test stack · tests **OFFLINE** (cross-encoder model phải cache sẵn — K3/AC-C.8) · commit **pathspec tường minh** · D41: không hạ assertion để làm xanh metric.

---

## 1. Ticket snapshot (2026-12-22)

| Field | Value |
|---|---|
| Jira | `SA4E-469` (issue id `14357`) — **To Do**, Priority **High**, type Story |
| Parent epic | `SA4E-459` (id `14347`) — In Progress |
| Reporter / creator | Duc Nguyen Minh (dnguyenminh@gmail.com) |
| Assignee | *chưa gán* (SM gán khi mở Wave 3) |
| Labels / component | `backend`, `cross-encoder`, `evaluation`, `kb`, `p1`, `rag`, `reranker` / `backend` |
| Comments / attachments | 0 / 0 · issue links: 0 |
| AC | **AC-C.1 … AC-C.8** (8 AC — trích nguyên văn vào BRD §4.1) |
| Hard dependency | `SA4E-461` — Wave 2 hybrid RRF path (**READY_FOR_DEPLOY** tại thời điểm viết BRD) |
| Evidence target | `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/` (Jira DoD) |

---

## 2. Nhật ký

| # | Timestamp (UTC+7) | Agent | Phase | Action | Result |
|---|---|---|---|---|---|
| 1 | 2026-12-22 05:50 | BA | Phase 1 — BRD | Nhận dispatch từ SM: tạo BRD cho `SA4E-469` theo chuẩn D44 (6 mục: Executive Summary / Business Objectives / Scope & Constraints / AC / Stakeholders / Risks & Mitigations). Đọc bối cảnh: Epic BRD `documents/SA4E-459/BRD.md` (story 7 = reranker, Wave 3), `IMPLEMENTATION_PLAN.md` §3.5.5 (scope + AC rút gọn + files dự kiến), precedent BRD Wave 0' (`SA4E-467/BRD.md`) + Wave 1 (`SA4E-460/BRD.md` — quy ước trích AC nguyên văn). | ✅ Bối cảnh đủ |
| 2 | 2026-12-22 05:51 | BA | Phase 1 — BRD | Fetch Jira verbatim qua MCP `jira_get_issue("SA4E-469")`: Tóm tắt + Vấn đề (4 anchor file:line) + 6 scope + **8 AC nguyên văn** + 3 out-of-scope + dependency `SA4E-461` + DoD 4 mục. Đối chiếu trạng thái phụ thuộc `SA4E-461`: STATUS.json = **READY_FOR_DEPLOY** (DEV xong + QA Round A PASS + du tài liệu APPROVED) — wave map thực tế: Wave 2 đã có hybrid pipeline thật. | ✅ Nguồn yêu cầu verbatim |
| 3 | 2026-12-22 05:52 | BA | Phase 1 — BRD | Verify hiện trạng code (không tin tài liệu cũ): (a) `retrieval-types.ts:124-142` — `RRF_K=60`, `fuseRankedList` chỉ hợp nhất thứ hạng; (b) `CompositeScorer.ts` — heuristic temporal×confidence×superseded×outcome×predictive, **không phải reranker**; (c) `modules/memory/engine/hybrid/` tồn tại thật (`HybridSearchService` + `RrfFusionStage` + 3 legs + `DegradeHandler` + `ContextPackager`) — **hook point = sau `RrfFusionStage.fuse()`**; (d) `OnnxEmbeddingBackend.ts:56-91` — loader pattern cache-first để tái dùng; (e) grep `rerank\|cross-encoder` trong `backend/src` → **0 implementation**. Ghi nhận lệch: `IMPLEMENTATION_PLAN` §3.5.5 đề xuất `modules/memory/search/reranker.ts` nhưng đường hybrid thật nằm ở `modules/memory/engine/hybrid/` → để mở câu hỏi Q6 cho SA/TDD. | ✅ Current-state evidence vào BRD §3.6 |
| 4 | 2026-12-22 05:53 | BA | Phase 1 — BRD | Tạo diagram `diagrams/reranker-business-flow.drawio` (2 lane: ONLINE search path với nhánh fallback + OFFLINE eval harness; 30 cells / 13 edges). Validate XML: 0 self-closing edge, 0 dangling ref, 0 duplicate id. Export PNG qua draw.io CLI → `reranker-business-flow.png` (203.202 B, magic `89 50 4E 47`). | ✅ Diagram PASS, embed trong BRD §1 |
| 5 | 2026-12-22 05:55 | BA | Phase 1 — BRD | Soạn `documents/SA4E-469/BRD.md` v1.0 (339 dòng / 33.882 B) qua `stream_write_file` (3 lần append): front matter (Document Information / Author Tracking / Revision History / Sign-Off) + **6 mục D44 theo dispatch SM** + Appendix A (glossary + references). Nội dung: 9 objectives O1–O9 · 3 user stories US-W3-01..03 · 8 metrics M1–M8 · in/out scope (X1–X9) · constraints K1–K8 · **10 business rules BR-W3-01..10** · dependencies + entry conditions · **8 AC nguyên văn vi + diễn giải en** · ma trận traceability 8 dòng (reserved test ID `T-AC-C.1..8` + evidence path) · DoD + measurement protocol · 9 stakeholders · 8 risks R-W3-01..08 + 6 assumptions + **6 open questions cho SM (Q1/Q2 blocking)** · glossary + references. | ✅ BRD v1.0 DRAFT |
| 6 | 2026-12-22 05:56 | BA | Phase 1 — BRD | Self-check BRD: headings đủ 6 mục + front matter + appendix · **0 placeholder** (TODO/TBD/XXX/`{...}`) · 1 image reference (`diagrams/reranker-business-flow.png`) · 8 AC × 2 bảng (§4.1 verbatim + §4.2 matrix) · 10 BR rules. Tạo `STATUS.json` (JSON parse OK — 13 deliverables tracked) + `RUN-LOG.md` này. | ✅ Bộ file BRD stage 1 đủ |
| 7 | 2026-12-22 05:57 | BA | Phase 1 — BRD | KB sync: ingest BRD vào Knowledge Base qua `mem_ingest_file` (1 entry, type REQUIREMENT, tags `brd,SA4E-469,SA4E-459,wave-3,reranker,kb-rag-pipeline`); ingest diagram XML qua `mem_ingest` → KB entry **id=660455** (type CONTEXT, scope PROJECT). | ✅ KB ingested (BRD + diagram) |
| 8 | 2026-12-22 05:58 | BA | Phase 1 — BRD | DOCX export: `embed_image` (nhúng 1 ảnh diagram vào `BRD-embedded.md`) → `export_docx` → **`documents/SA4E-469/BRD-v1.0-SA4E-469.docx`** (438.210 B); file temp `BRD-embedded.md` đã xoá sau export. Jira attach để lại cho SM ở bước packaging. | ✅ DOCX sẵn sàng cho SM attach |

---

## 3. Những gì CHƯA làm (thuộc SM / phase sau)

| Việc | Owner | Ghi chú |
|---|---|---|
| Verify BRD v1.0 (machine-check: 8/8 AC, 10 rule, ma trận 8 dòng, 0 placeholder) | SM | theo precedent `sm-verify-brd-wave1` |
| **Q1** — chốt số p95 latency threshold (AC-C.4) | SM + QA | **BLOCKING** trước DEV |
| **Q2** — duyệt cross-encoder model (id + quantization + cache location, phải offline được — K3) | SA đề xuất → SM duyệt | **BLOCKING** trước DEV |
| Q3/Q4/Q6 — window top-50, composition với composite score (BR-W2-05), file placement | SA (TDD) | không blocking BRD |
| **Q5** — tổ chức bộ hồ sơ Wave 3 theo D44 (1 bộ chung 469+470+471 vs per-story) | SM | ảnh hưởng packaging, không ảnh hưởng nội dung BRD |
| Mở Wave 3 (Jira transition + assign) + dispatch TA/SA/QA/Security/DevOps | SM | Wave 2 đang READY_FOR_DEPLOY |
| DOCX export + Jira attach | SM (bước packaging) | BRD chưa export — chờ SM (theo flow Wave 1: export làm lúc close-out) |
| Commit các file `documents/SA4E-469/` | SM | BA không tự commit theo dispatch này; files hiện untracked |

---

## 4. Bước kế

1. **SM verify BRD** `documents/SA4E-469/BRD.md` v1.0 + trả lời Q1/Q2 (2 câu blocking).
2. SM chốt **Q5** (bộ hồ sơ Wave 3) → dispatch **TA FSD** (harness design + interface contract) và **SA TDD** (hook seam tại `engine/hybrid/`, model, cache, file placement theo Q6).
3. Sau FSD/TDD: **DEV** implement (offline-first, fallback BR-W3-03, log hygiene BR-W3-06) + evidence `phase-1-reranker/`; **QA** dùng reserved test ID `T-AC-C.1..8`; **Security** review log/cache + isolation non-regression.
4. Gate wave: 8/8 AC ký + `npm run build` + `npm run test:unit` + `npm run lint:lines` xanh + bộ hồ sơ D44 đủ → Wave 3 Done (theo D44, kèm `SA4E-470` + `SA4E-471`).

---

*RUN-LOG — SA4E-469 — tạo 2026-12-22 bởi BA Agent (Phase 1 — BRD).*

## SM Close-out Run — 2026-12-23

| Date | Agent | Action | Files |
|------|-------|--------|-------|
| 2026-12-23 | SM | Reconciled STATUS.json (stale PENDING/NOT APPLICABLE → DONE, UG.md v1.0 exists) | STATUS.json |
| 2026-12-23 | SM | Exported DOCX FSD/RTM v1.0; attached 7 DOCX + STC xlsx + 9 drawio lên Jira | Jira |
| 2026-12-23 | SM | Jira transition To Do → Done (41) + close-out comment | Jira |


## 2026-12-24 — SA4E-459 Wave D (documents + evidence + Jira attach)

| # | Timestamp | Agent | Phase | Action | Result |
|---|---|---|---|---|---|
| D-1 | 2026-12-24 23:59 | dev-agent | 5.5 / 6 | Docs as-built addendum (BRD/FSD/TDD/STP/STC/RTM/TEST-REPORT/DPG), UG end-user format, tests 4 files / 30 passed / 0 failed / 0 skipped, 11 Jira attachments, KB ingest | ✅ 8/8 PASS |
