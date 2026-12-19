# RUN-LOG — Wave 2 (`SA4E-461`)

> Biên bản điều phối (SM) của Wave 2 trong Epic `SA4E-459` (KB RAG Pipeline).
> **D44 (User, 2026-12-18): đơn vị hồ sơ = 1 WAVE** ⇒ Wave 2 dùng bộ hồ sơ tại `documents/SA4E-461/`.
> Ràng buộc: version `1.56.0` giữ nguyên · prod `sa4e_db` ZERO-WRITE vector/KB · migrate/test/verify trên `sa4e_db_uat` · commit pathspec tường minh · 1 agent/lô (retry cùng session khi 429).

---

## 1. Wave map (đã hiệu chỉnh 2026-12-19)

| Wave | Story | Nội dung | Trạng thái |
|---|---|---|---|
| 0' | `SA4E-467` + `SA4E-468` | KB Vector Store v2 + Enrichment Drain | ✅ DONE |
| 1 | `SA4E-460` + `SA4E-463` | Chunking + vector theo chunk · Anti-Hack Hardening | ✅ DEV verified; DOCX + Jira close-out còn lại |
| **2** | **`SA4E-461`** | **KB Semantic Search: Hybrid Retrieval (BM25+vector+graph RRF) + Context Packaging + Tenant Isolation 3 legs + Tool-Description Sync** *(entry hiệu chỉnh sau incident MISATTRIBUTION-W2-01 — entry cũ "Vector read path + scope predicate" là một phần của AC2.6)* | 🔄 ĐANG CHẠY |
| 3 | `SA4E-469/470/471` | Query understanding + Doc-Graph | ⏭ chưa mở |
| 4 | `SA4E-462` | Generation + Citations | ⏭ chưa mở |
| 5 | `SA4E-472/473/474` | Multimodal + ops | ⏭ chưa mở |
| 6 | — | Full verification + Go-Live User duyệt | ⏭ |

---

## 2. Sự cố CRITICAL — MISATTRIBUTION-W2-01 (2026-12-19)

- **Phát hiện**: SM giải footnote AC1.8 (BA hỏi xác nhận verbatim Jira) bằng MCP `jira_get_issue` SA4E-461 (id 14349, 0 comments) → Jira THẬT có scope **semantic search + hybrid RRF + context packaging**, AC **AC2.1–AC2.11**. BRD v1.0–v1.2 dùng 15 AC (AC1.1–AC1.15) "predicate project_id/scope" **gán nguồn giả** "Jira §Acceptance Criteria" — AC1.x KHÔNG tồn tại trong Jira.
- **Nguyên nhân gốc**: (1) SM map C4/B-20 → SA4E-461 trong wave map mà không đọc ticket thật; (2) SM brief BA định sẵn cấu trúc 15 AC; (3) BA gán nguồn sai; (4) FSD/TDD/SECURITY kế thừa nền sai. **Trách nhiệm SM là nguyên nhân gốc chính.**
- **Quyết định User (phương án A)**: rebuild BRD từ Jira thật; predicate design fold thành sub-design AC2.6/AC2.3/AC2.8/AC2.9; C5/B-21 carry; AC1.8/web-ingest loại khỏi scope (theo dõi tại SA4E-478).
- **Hậu quả xử lý**: xem `STATUS.json.incidentLog[0].remediation`.

---

## 3. Biên bản sự kiện

| # | Thời điểm | Agent | Sự kiện |
|---|---|---|---|
| 1 | 2026-12-19 | SM | Mở Wave 2: dispatch BA/FSD/TDD/Security trên nền hiểu sai scope (AC1.x) — các artefact này nay đã stale/remediated |
| 2 | 2026-12-19 | SM | Audit template: BRD 70% conform (thiếu Process Map diagram, §1 lệch), FSD 55% (Data Model/Security sai vị trí, thiếu Integration/Error/Testing) → dispatch BA amend v1.1 + TA restructure v1.1 |
| 3 | 2026-12-19 | SM | Diagram: phát hiện FSD §4 nhúng XML drawio inline + BRD §10.3 inventory stale (1 embed vs 2 khai báo vs 4 thực tế) → export 3 PNG thật qua MCP `drawio_export_png`, sửa BRD §10.3 (v1.2: `3fbc29f1` + anchor sync `c5cbd478`) |
| 4 | 2026-12-19 | User | Báo `system-context.drawio` (Wave 1) đường đè nhau → lot fix #1 surgical 14 edge (`4d7fe42f`) → User báo VẪN重叠 → lot fix #2 re-layout (corridor 120px, row2 reorder, 21 waypoints) → **SM verify geometry script: 19 va chạm box + 10 chồng edge** → lot fix #3 đang chạy (9 edge rerouted theo toạ độ tuyệt đối, verify loop = 0) |
| 5 | 2026-12-19 | SM + User | **MISATTRIBUTION-W2-01** (mục 2) → User chốt phương án A |
| 6 | 2026-12-19 | BA | **BRD v2.0 rebuild** (`d37a791b`, 686 dòng) — 11 AC verbatim + mapping register §11.3 + honesty notes. **SM machine-audit PASS**: script so khớp 11/11 AC exact-match vs jira verbatim; 30 AC1.x occurrences đều trong audit context; 0 false claim sống; template đủ section |
| 7 | 2026-12-19 | TA | **FSD v1.1 restructure** (`53fe863c`, 913→1143 dòng) — Data Model→§4 (+ERD 401KB PNG), Security→§7, thêm §5/§9/§10, dedupe traceability, §11.5 Change Log. SM verify: commit sạch 3 file, structure đúng mapping. **Gap phát hiện**: 92 refs AC1.x / 0 refs AC2.x — scope cũ |
| 8 | 2026-12-19 | TA | **FSD v2.0 scope expansion ĐANG CHẠY** — hybrid RRF ICT (IC-41+), 3-leg isolation (S-11..S-13), packaging/degrade pseudocode, §A remap AC2.x, 2 diagram mới (hybrid-rrf-fusion-flow, context-packaging-flow), BRD anchor resync |
| 9 | 2026-12-19 | Security | **PHÁT HIỆN**: `SECURITY-REVIEW.md` + `SECURITY-ASSESSMENT.md` (SA4E-461) **UNTRACKED — chưa commit** (agent claim đã commit nhưng `git status` = ??). Nội dung theo scope cũ → cần redo sau khi FSD v2.0/TDD mới chốt. Chưa commit để tránh commit tài liệu scope sai |
| 10 | 2026-12-19 | SM | Tạo STATUS.json + RUN-LOG.md Wave 2 (file này) — ghi incident, quyết định User, trạng thái deliverables, conditions C4/C5/B-20/B-21 |

---

## 4. Hàng đợi việc SM (theo thứ tự phụ thuộc)

1. Verify diagram fix #3 (chạy lại `verify-geometry.py` độc lập — không tin self-report) → commit kết quả
2. Verify FSD v2.0 expansion (script so khớp 11 AC AC2.x verbatim + đếm ICT rows + 2 diagram PNG magic + BRD anchor scan)
3. Dispatch **SA rewrite TDD** theo FSD v2.0 (scope hybrid: query-embed guard, 3 legs, RRF, filters, packaging, degrade, tool-fix; giữ migration 020/021 + predicate DDL làm AC2.6 sub-design)
4. Dispatch **Security redo** SECURITY-REVIEW/ASSESSMENT theo scope mới (kèm commit 2 file — xử lý luôn trạng thái untracked)
5. Dispatch **QA** (STP/STC/RTM/TEST-REPORT + 5 CSV theo 11 AC2.x) + **DevOps** (DPG/RLN Wave 2) sau TDD
6. DOCX export + Jira close-out khi dossier đủ D44
7. Bridge: Wave 1 close-out (DOCX + Jira transition) — chờ User duyệt

## 5. By chứng SM đã dùng (tái lập được)

- `C:/Users/ASUS/AppData/Local/Temp/opencode/jira-SA4E-461-verbatim.md` — Jira SA4E-461 nguyên văn (fetch MCP 2026-12-19)
- `C:/Users/ASUS/AppData/Local/Temp/opencode/audit-brd-v2.py` — script audit BRD v2.0 (verbatim match + AC1.x scan + structure check)
- `C:/Users/ASUS/AppData/Local/Temp/opencode/verify-geometry.py` — script verify geometry diagram (edge-vs-box + corridor overlap)
- `C:/Users/ASUS/AppData/Local/Temp/opencode/inspect-diagram.py` — script inspect cấu trúc drawio

---

## 6. Tiến độ 2026-12-19 (diagram redesign + FSD v2.0 verify + TDD dispatch)

- **Wave 1 `system-context.drawio` REDESIGN** — User báo 12 lần "vẫn chồng/đè object". Chẩn đoán: edge-on-box đã 0 (oracle) nhưng **14 crossings + density** (20-edge/3-lane) = "lộn xộn". Redesign **layout thẳng hàng** (actors căn đúng trên stage đích, storage căn đúng dưới stage nguồn → vertical-dominant) → crossings 14→~0. Verify 2 lớp: pixel-diff oracle **0 edge-on-box** (dynamic bbox) + ASCII (vertical song song). Commit `e3ee28d4` (SHA `A5792B59`, 211812 B). User chấp nhận "tạm ổn". **Lưu ý**: đã gộp bỏ SM/Operator actors + PostgreSQL/SQLite boxes + C2-standalone (fold vào Ledger) để đạt crossings≈0 — SM offer re-add nếu User cần.
- **FSD v2.0 SM verify PASS** (`779d9fde`): 11/11 AC2.x verbatim exact-match, ICT 55 (IC-01..IC-55), TC 19, S-1..S-13, 0 CJK, 2 diagram mới (hybrid-rrf-fusion-flow 305917B + context-packaging-flow 182269B) XML valid + PNG magic OK.
- **TDD v2.0 dispatch**: SA agent đang rewrite TDD.md (84KB scope cũ predicate → hybrid RRF theo BRD/FSD v2.0). Critical path — unblock Security/QA/DevOps.
- **SECURITY untracked + scope cũ**: SECURITY-REVIEW.md + SECURITY-ASSESSMENT.md (SA4E-461) vẫn UNTRACKED, nội dung scope cũ → sẽ redo sau khi TDD chốt.
- **SM verify-tooling bugs (tự phát hiện + sửa)**: (1) `verify-geometry.py` xpath `.//mxCell[@id=...]` không đọc waypoint → 19 false-positive; (2) `diff-overlap.py` hardcode bbox cũ (1120) → false overlap trên diagram cao 840. **Bài học**: verify script PHẢI dynamic bbox + self-test trên known-clean trước khi tin.

---

## 7. Tiến độ 2026-12-19 (cont.): Security C7 + QA planning + Direction A + TDD v2.1

- **TDD v2.0 DONE** (`f99ce872`, 638 dòng) — 11/11 AC2.x traceability, migration 020 (PG+SQLite, forward-only, ledger, guards, prod zero-write), ~40 anchor code thật. SM verify.
- **FSD v2.0→v2.1 amend** (`f3072bbd`) — TA sửa 8 DISCREPANCY: DISC-H1 (knowledge_entries ĐÃ có `project_id` — `schema/tables.ts:10`; migration 020 chỉ thêm vào `knowledge_chunk_vector`); DISC-H2 (`KB_CHUNK_*` ở `migrations/chunk/cli-error-codes.ts`, KHÔNG phải `vector/`); **DISC-M4 (JWT claims thật = `sub`/`wid`/`pid` + header `X-Project-Id` — KHÔNG phải `project_id/scope/role`)**; DISC-M2 (không có admin role → BR-W2-15 NOT implement). SM verify DISC-M4 sửa thật (X-Project-Id ×35, claims sub/wid/pid). Lưu ý: alarm đầu của SM (`X-Project-Id`:0) là FALSE POSITIVE do bug PowerShell `.Matches.Count` thiếu `-AllMatches`.
- **Security redo DONE** (`b31406f6`) — 7 findings (0 BLOCKER / **2 MAJOR** / 3 MINOR / 2 LOW). **SM TỰ VERIFY 2 MAJOR = THẬT** (đọc code): SEC-461-01 (`kb-graph-handlers.ts:16` tin `args.project_id` caller-control, không bind auth context → **cross-tenant graph read LIVE** 135.125 nodes/7 projects) + SEC-461-02 (`OrchestrationModule.ts:176-181` propagateScope **inner-wins** + `tools.ts:120` stripReservedKeys chỉ top-level → scope injection cross-tenant mem_search/mem_get/mem_crud). Verdict **CONDITIONAL PASS C1–C8**. **C7 MỚI**: fix SEC-461-01/02/03 TRƯỚC hybrid surface (blocking AC2.6/C4). **AC2.6 = PARTIAL** (vector ✅/BM25 ✅/graph ❌/tool-surface ❌). C4 OPEN. C8 mới (verify prod auth posture).
- **QA planning DONE** (`bad83c10`) — STP (463) + STC (1905, **83 TC**, coverage 11/11 AC2.x) + RTM (209, 122/122 req) + 5 CSV. **TEST-REPORT DEFERRED** (Wave 2 DEV chưa implement — KHÔNG simulate). SM verify: commit sạch 8 file, STC đủ 11 AC2.x.
- **SM DECISIONS**: (1) **Direction A** — Wave 2 ABSORB security fixes (C7), KHÔNG tách remediation (ship Wave 2 vớiholes cross-tenant còn nguyên mà tuyên bố AC2.6 isolation = dishonest + rủi ro). (2) **Recall threshold APPROVE** (giải阻塞 AC2.11): recall@10 ≥ 0.80 · recall@5 ≥ 0.60 · delta vs FTS-only ≥ +0.40 · ≤4 misses.
- **SA TDD v2.1 dispatch** — C7 fix design (bind kb_graph_query project_id vào auth context; propagateScope outer-wins / deep stripReservedKeys; graph-fallback filter; AC2.6 scope 3 legs + tool surface; C7 gate; tool-surface test requirements).
- **STATUS.json** (`bf7dc739`) — 16 deliverables, conditions C4/C5/C7/C8/B-20/B-21, smDecisions (recallThreshold/directionA/testReportDeferred).
