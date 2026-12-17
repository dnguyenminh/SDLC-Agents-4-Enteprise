# BACKLOG-MINOR — Epic `SA4E-459` (Wave 0' → Wave 6)

> **Chính sách LEAN-SDLC (User, 2026-12-17):** **KHÔNG** mở thêm vòng TA review / R7.x / batch mới cho lỗi **MINOR**. Mọi MINOR ghi vào file này để làm **sau release `1.56.0`**.
> **Owner:** SM (Scrum Master). **Sửa code:** DEV ticket riêng sau release. **Sửa văn bản spec:** SA amend TDD.
> **Gate:** MINOR **KHÔNG** chặn AC sign-off. BLOCKER/MAJOR thì **CÓ** chặn ⇒ phải vào lượt fix duy nhất trước QA sign-off.

---

## A. `SA4E-467` — MINOR còn mở sau TA review batch 4 (VERDICT cuối `ABPROVED`, 0 BLOCKER / 2 MAJOR / 11 MINOR)

| # | Mức | `file:line` | Vấn đề | Owner | Hướng xử lý |
|---|---|---|---|---|---|
| **F-1** | MINOR | `backend/src/modules/memory/vector/provenance.ts:62` vs `backend/scripts/kb-vector-store/lib/migrate/migrate-apply.mjs:150` | **Recipe A parity**: JS `.slice(0, 4000)` đếm **UTF-16 code unit**; PG `left(...)` đếm **code point** ⇒ lệch **duy nhất** với ký tự ngoài BMP (emoji) gần offset 4000. 🔴 **ĐÃ MATERIALIZED** (T+3-4a, 17-12-2026): **1/581** task re-enqueue (task `1229399` / entry `613791` — chứa **4** emoji ngoài BMP 🔧📋🎯📝) ⇒ `payloadLen 4001` vs `currentLen 4000` ⇒ 2 hash khác ⇒ guard ST-1 bắt ⇒ ST-3 nhúng **text hiện tại** (đúng công thức runtime) ⇒ **không false green**; tần suất 0,17% | **SA** (văn bản) | Ghi vào TDD §4.6.1c RA-1…RA-5: *"parity chỉ đúng với ký tự BMP"*. **KHÔNG** hack code (RA-2 *mandate* dạng SQL). |
| **F-2** | MINOR | `backend/scripts/kb-vector-store/lib/drain/drain-lifecycle.mjs:98-99` | Nhãn provenance của case *quarantine* là `onnx_reembed`/`verified_recompute` còn TDD §11.5.1a ST-3(b) nói `live_onnx`+`measured`. 2 nhãn **đã có sẵn** trong taxonomy (`models.ts:18/:23`, `vector-writer.ts:53-56`) ⇒ **không** vi phạm ST-4 | **SA** (văn bản) | Sửa câu chữ §11.5.1a cho khớp taxonomy; **không** sửa code. |
| **F-7** | MINOR | `backend/scripts/kb-vector-store/lib/verify/verify-v6prime.mjs:117-118` | Contract §4.8.3.1 (TDD:1221-1222) ghi **hai** field tên `population` (V-6′ + V-10) ⇒ JSON không cho 2 key trùng ⇒ code đặt vế V-10 là `driftPopulation` ⇒ dữ liệu đủ nhưng **khác tên spec** | **SA** (văn bản) | Ghi TA Note vào TDD §4.8.3.1: *"vế V-10 publish dưới tên `driftPopulation`"*; tuỳ chọn thêm alias `populationV10`. |
| **F-11** | MINOR | `backend/src/modules/memory/vector/ann-index-names.ts:41-50` | Comment nói heuristic *"PUBLISHED for transparency"* nhưng **không report nào publish** giá trị heuristic ⇒ người đọc tìm trong artefact mà không thấy | **DEV** (sau release) | Publish nhãn `explainVerdict.looksLikeAnn: [...]` **hoặc** sửa comment thành *"internal only"*. Heuristic **KHÔNG** được quyết định verdict (whitelist exact vẫn là nguồn quyết định). |
| **F-12** | MINOR | `backend/src/modules/memory/vector/ann-plan-evidence.ts:85-92` + `backend/scripts/kb-vector-store/verify-vectors.mjs:167` | TDD:1159 (S-6) + TDD:2190 yêu cầu report publish path dưới tên **`v7.artifactPath`**; code publish `explainVerdict.artifactPath` ⇒ consumer viết theo spec không tìm thấy | **DEV** (sau release) | Thêm alias block `v7: { artifactPath, proofRejection, benchmarkProof, passed, actual }` (giữ `explainVerdict` cũ). |
| **F-13** | MINOR | `backend/scripts/kb-vector-store/**` + TDD G-2 | G-2 (TDD:41) liệt kê *"EXACTLY THREE write paths"* nhưng nay có **5** public write path **đều đã guard** (`migrate-backfill.mjs:37`, `vector-migration.ts:180`, `vector-store.ts:69`, `vector-writer.ts:139`, `benchmark-corpus.mjs:67`) ⇒ **văn bản spec lỗi thời** | **SA** (văn bản) | Cập nhật G-2 thành *"5 write paths, all guarded"*. **Code không cần sửa.** |

### A2. MINOR của TA 468 vòng 1 (13 mục F-m1…F-m13) — trạng thái

Đã được **SA amend TDD 468 v1.2 (`c4c8dbe3`) + v1.3 (`4be4ea2d`)** xử lý về mặt **văn bản**: align `duplicate_live` · khoá gom nhóm = canonical hash · default scope 468 = 2 type + tính lại số kỳ vọng · exit code không có `1` + map `23505` · `content_hash <> ''` · số liệu prod 2 / UAT 51 · điều kiện warn · guard vẫn cần sau R7 · `duplicate_live` vào union §4.1 + RULES · tên field theo payload thật · clamp cuối của backoff · §19 tách Shipped/Designed/NOT IMPLEMENTED · nhóm >2 = **hard stop**.

| # | Mức | Vấn đề | Owner | Trạng thái |
|---|---|---|---|---|
| **F-M1** | MINOR | TDD dùng `node scripts/...` ⇒ `ERR_MODULE_NOT_FOUND` ⇒ phải là **`tsx`** | SA | ✅ **ĐÃ ĐÓNG** trong TDD 468 v1.2 |
| **F-M2** | MINOR | §10.2 / §8.2 step 4-5 / §8.4 mô tả drain runner là **claim+process**, còn code shipped **chỉ quản lý queue** ⇒ **deviation chưa document** | **SA** | 🟢 **ĐÓNG 2026-12-18** — SA amend TDD 468 **v1.4** (commit `5e5024a4`): dòng §19 của **AC-B.7** đã ghi rõ runner *"claim+process"* là **NOT IMPLEMENTED** (và không planned) kèm bằng chứng `backend/src/modules/memory/task-queue/backlog-drain.ts:113-145` (chỉ `retryAllFailedDetailed` = re-queue + dead-letter; **không** `claimBatch`, **không** dispatch LLM) + `backlog-drain.ts:20-23` (header: *"This runner manages the QUEUE"*) + `backend/scripts/kb-backlog/drain-backlog.mjs:101,103` (chỉ gọi plan/run; `KB_BACKLOG_CONCURRENCY` chỉ **echo** trong report ⇒ REPORTED, not used). ⇒ deviation đã document ⇒ **không** còn mở |

---

## B. MINOR / kỹ thuật nợ sau release (không thuộc AC 467/468)

| # | Mức | Vị trí | Vấn đề | Owner | Ghi chú |
|---|---|---|---|---|---|
| **B-1** | MINOR | `SA4E-468` TDD §9.7 | Index `idx_ke_source_prefix` (tối ưu prefix search) **chưa tạo** ⇒ prefix query vẫn **Seq Scan**. ⛔ **KHÔNG** tạo migration mới ở batch hiện tại vì số **`010` đã reserved** cho `SA4E-460` (`010-add-knowledge-chunk.ts`) | **DEV** (ticket riêng sau 460) | Tạo ở migration `011` trở đi; đo lại p95 theo TDD §9.8 IM-2 |
| **B-2** | MINOR | `SA4E-468` TDD §9.5 | Audit payload của `SEARCH` chưa phân biệt lệnh `include_worker_findings=true` (nếu `engine.auditLog` không nhận payload ⇒ chưa đổi chữ ký để tránh mở rộng phạm vi) | **DEV** | Kiểm tra lại khi implement audit payload |
| **B-3** | MINOR | `backend/src/modules/memory/admin/db/kb-embeddings.ts:83` | **Schema-PINNED** `table_schema = 'public'` ⇒ **false-NEGATIVE** (fail-closed vẫn **đúng**, an toàn) ở schema khác; admin-only | **DEV** | Lớp lỗi **khác** schema-blind (xem D38) |
| **B-4** | MINOR | Toolchain repo | **DOCX export** không có tool: `find_tools("export docx")` ⇒ 0 `export_*`; child server `markdown-exporter-local` **invalid** vì row config `mcp_servers.command = "uv"` **không** nằm trong allowlist `['npx','uvx','node','python']` (`backend/src/modules/orchestration/McpCommandAllowlist.ts:31`) | **DevOps + User** | Phương án (b): đổi row config `command:"uvx"` + restart child server (ghi DB prod ⇒ **cần User duyệt**, ticket riêng). **KHÔNG** chặn 467/468 (TDD 467 = **0 hit** "docx"). |
| **B-5** | MINOR | `backend/src/server/routes/kb-api.ts:42-45` (HTTP `POST /api/v1/memory/search`) | Route legacy **forward raw body** vào handler `mem_search` ⇒ cờ `include_worker_findings` (MCP-only theo contract 468) **vẫn được tôn trọng nếu gửi qua HTTP body**. **KHÔNG** phải lỗ hổng: gate fail-closed vẫn bắt (bắt buộc `source_prefix` hình session ⇒ không thể broadening ngoài 1 session, vẫn trong scope project của JWT) và **không** tăng mức phơi bầy — trước 468 route đã trả `WORKER_FINDING` qua `type=WORKER_FINDING` (explicit type bỏ exclusion) | **DEV** (sau release) | Chọn: (a) whitelist field của HTTP body (bỏ field lạ) hoặc (b) document cờ trong HTTP contract. **KHÔNG** chặn AC-B (SM đã verify bằng đọc code thật) |
| **B-6** | MINOR | `documents/SA4E-468/TDD.md` §9.3 | Snippet regex trong TDD có dấu `/` **thừa** (`…{12}//i`) ⇒ **không compile**; regex canonical đã dùng trong code = `^(worker-findings\|worker-verdicts\|temp-kb)/[0-9a-f-]{8,}/` (`backend/src/modules/memory/search-filters.ts:108`) | **SA** (văn bản) | Sửa §9.3 cho khớp regex canonical (như đã dùng ở 467/468 implementation). **KHÔNG** sửa code |
| **B-7** | MINOR | UAT `sa4e_db_uat` — schema `sa4e_467_it_44520_53494` | **Fixture integration-test còn sót** trong UAT: schema chứa `knowledge_vectors` **12.000** dòng (51 MB) + `knowledge_entries` **12.000** dòng, cả hai với `source = 'documents/SA4E-467'` (tạo 2026-12-17T08:05:44Z ⇒ từ lần chạy IT của DEV batch, **không** phải seed benchmark: seed benchmark đặt `source = 'kb-vector-benchmark-<runId>'`). 🟢 **KHÔNG ảnh hưởng** số đo: `search_path = "$user", public` ⇒ mọi lệnh của T+3 (migrate/drain/benchmark/verify/cleanup) chỉ chạm `public`; corpus đo được = **14.835** (`public`) khớp artefact ⇒ **không** cleanup trong T+3-9 (ngoài charter, tránh ghi ngoài phạm vi) | **DEV** (ticket riêng sau release) | `DROP SCHEMA sa4e_467_it_44520_53494 CASCADE` trên UAT **sau khi** có backup UAT tươi + **không** đụng `public`; hoặc sửa IT fixture để tự dọn schema sau test. ⛔ **KHÔNG** `DROP SCHEMA` trước khi DEV xác nhận không test nào còn cần nó; **KHÔNG** chạy trên `sa4e_db` (prod) |
| **B-8** | MINOR | `documents/SA4E-467/TDD.md` §4.8.3.2 acceptance #1 (TDD:1373-1376) | Ghi lệnh `npm run kb:vector:check-suite` — script này **KHÔNG tồn tại** trong `backend/package.json`; lệnh thật = `node scripts/kb-vector-store/check-suite-467.mjs` (28 suites / 254 test) ⇒ văn bản spec sai tên lệnh (QA Q-D-6) | **SA** (văn bản) | Sửa wording §4.8.3.2 (và mục CLI tương ứng nếu có) cho khớp lệnh thật. **KHÔNG** sửa code. ⛔ **KHÔNG** chặn AC-A |
| **B-9** | MINOR | `backend/scripts/kb-vector-store/lib/verify/verify-embedding.mjs:68` (`verifyReembed`, 34 SLOC) + `backend/scripts/kb-vector-store/verify-vectors.mjs:89` (`runChecks`, 93 SLOC) | 2 hàm **>20 SLOC còn lại** sau batch D33 — **pre-existing**, không do D33 tạo ⇒ gate size của batch đã đạt nhưng debt còn (QA deviation D-5) | **DEV** (ticket riêng sau release) | Tách hàm (giữ public API) khi có ticket sửa chạm file ⇒ **KHÔNG** mở lượt fix riêng cho Wave 0' (D41). ⛔ **KHÔNG** chặn AC-A |
| **B-10** | MINOR | MCP instances cục bộ (port **9183** + **9185**) | **2 instance code-intel đang chạy build CŨ** ⇒ các cờ/tính năng mới (VD F-4) **không** hiện trong `tools/list` cho tới khi restart ⇒ dễ gây hiểu nhầm "feature chưa có" (QA F-4) | **DevOps + SM** | Restart đúng 1 instance (reload window / restart server) **sau** khi build mới có hiệu lực; **KHÔNG** kill instance của session khác khi chưa hỏi. ⛔ **KHÔNG** chặn AC-A/AC-B |
| **B-11** | MINOR | `backend/src/shared/__tests__/repo-map-service.test.ts` + `backend/src/shared/__tests__/per-tool-base-dir.file-tools.test.ts` | 2 file **fail ngoài diff 467/468** khi chạy full suite: `repo-map-service` (wall-clock budget 500 ms, đo 510 ms) + `per-tool-base-dir` TC-310 `drawio_export_png` (timeout 2,2 s dưới tải song song) ⇒ **cả hai PASS khi chạy riêng** ⇒ flake theo tốc độ máy, **không** phải lỗi chức năng (QA F-5/F-6) | **DEV** (ticket riêng) | Nới budget wall-clock / thêm retry trong test ⇒ theo ticket của nhánh sở hữu. ⛔ **KHÔNG** quy kết cho 467/468; **KHÔNG** chặn AC-A/AC-B |

---

## C. MINOR đã ĐÓNG trong DEV 467 batch 5 (giữ để truy vết)

| # | Vấn đề | Đóng tại |
|---|---|---|
| **F-3** | `invalid_json` không được phân loại (message thô của `JSON.parse` không match `startsWith('invalid_json')`) ⇒ class `unknown` ⇒ `retry_with_backoff` thay vì `dead_letter` | `drain-lifecycle.mjs` — prefix `'invalid_json: '` |
| **F-4** | PLAN mode không publish số task **dự đoán** sẽ chết (`deadLetterPredicted` / `deadLetterPredictedRows[]`) | `drain-report.mjs` |
| **F-5** | Im lặng về nguyên nhân khi trần BU-1 = 0 (`scope=stale` + `needs_reindex=0` ⇒ `limit=0` < `declaredLimit`) | `drain-vectors.mjs` — warning |
| **F-8** | V-10 (drift) **không** đối xứng V-6′ về NaN ⇒ 1 dòng NaN bị co "not drifted" ⇒ lệch M9 | `verify-embedding.mjs` — `driftedRate = (drifted + nonComparable)/rows.rowCount` |
| **F-9** | Dòng checklist V-6′ thiếu trạng thái "not measured" (`passed !== false` ⇒ `null` hiện thành `true`) | `verify-vectors.mjs` + `verify-checks.mjs` — tristate |
| **F-10** *(MAJOR)* | **V-7 pass mặc định** khi không có proof ≥10k ⇒ false green (pre-existing từ batch 3) | `ann-plan-evidence.ts` — `passed: null` + `notMeasured.push('V-7')` |

---

## D. Quy trình

1. Mỗi mục MINOR được chuyển thành **ticket riêng** sau release `1.56.0` (hoặc gộp vào story có sẵn của Wave 1–6 nếu trùng phạm vi).
2. **KHÔNG** mở vòng TA review mới cho MINOR.
3. Mục **B-4** cần **User duyệt** (ghi DB prod) ⇒ không tự động làm.
4. Mục **B-1** phải chờ `SA4E-460` commit migration `010` ⇒ số migration kế tiếp = `011`.
5. SM cập nhật file này khi có item mới (1 dòng/item, không luận văn).
