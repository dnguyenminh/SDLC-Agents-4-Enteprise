# RUN-LOG — Wave 0' (`SA4E-467` + `SA4E-468`)

> **Đơn vị hồ sơ = 1 WAVE** (D44, User 2026-12-18). Mục tiêu: đủ BRD + FSD + TDD + STP + STC + TEST-REPORT + (UG nếu UI) + DPG + RLN + SECURITY-REVIEW + STATUS.json + RUN-LOG.md, kèm ma trận traceability **AC → doc → test → evidence**.
> **Owner:** SM (Scrum Master). Sub-agent: BA · TA · QA · DevOps · Security · DEV. Prod `sa4e_db` = **ZERO-WRITE về dữ liệu vector/KB** tới khi User duyệt Deploy cuối `1.56.0`.

| # | Mốc | Nội dung |
|---|---|---|
| 1 | 2026-12-16 ~15:40 | **Audit #1/#2 (SM)** — phát hiện `knowledge_vectors` rỗng (2.591 vector legacy nằm ở `knowledge_entries.vector`), bảng thiếu 4 cột, và **≥2 công thức embed lịch sử** ⇒ `content_hash` = sha256 của **text hiện tại** (khoá re-index), **không** phải bằng chứng provenance. Quyết định SM: **không** re-embed 2.010 trong 467 (ngoài scope) ⇒ tách metric `legacy_text_drift_rate`. |
| 2 | 2026-12-16 | **DEV batch 1–5** (`553c7076`…`3f9733e6`) — pgvector + HNSW, provenance, CLI safe-by-default 3 điều kiện, verify V-1…V-10, rollback drill có scope, route stats/health. |
| 3 | 2026-12-17 | **SA TDD 467 v3.2/v3.3** (`abbe65f6`, `940dc61d`) — §4.3 DDL, §4.8.3.1 V-11 `population` là **số dòng**, §12.5 chuỗi T+3, §16 gate no-silent-skip (28 file/256/0 skipped). **SA TDD 468 v1.3/v1.4** (`4be4ea2d`, `5e5024a4`) — §19 bảng trạng thái AC-B (AC-B.10/B.11 → *Shipped*). |
| 4 | 2026-12-17 | **DEV 468 lát C** (`c4c8dbe3`, `bace2b23`, `6c8a98e4`, `644ac945`) — backlog drain: backoff, dead-letter, re-queue, `kb:backlog` CLI, migration 009 + backfill `content_hash`. |
| 5 | 2026-12-18 00:15 | **T+3-0…T+3-4b PASS trên UAT** — corpus 2.835 (2.010 `legacy_bytea_converted` + 581 `onnx_reembed` + 244 `live_onnx`), stale 0, `pending_tasks` 3.416 COMPLETED / 0 PENDING. Backup UAT tươi `sa4e_db_uat_2026-12-18-01-23-35.dump` (3.331.930.865 B · 698 TOC). |
| 6 | 2026-12-18 00:30 | **C-1 — SM BÁC khuyến nghị sửa test của QA** (lỗi ở **producer**, không phải test) ⇒ DEV sửa root cause `159a1f66`: `population` → **NUMBER** + additive `populationFilter`; reader normalise 2 shape; `driftOption()` robust ⇒ API contract `population: number \| null` giữ cho **mọi vintage artefact**; integration test `sa4e-467-kb-vector.it.test.ts` **KHÔNG** bị sửa. Gate 7/7 GREEN (254/254/0/0 · 5/5 IT · 320 test · build 0 · lint 0 error). |
| 7 | 2026-12-18 01:05 | **C-2 — chuỗi OFFICIAL OFF-0…OFF-6 chạy lại** trên UAT sau backup tươi ⇒ OFF-1 corpus **14.835**, `ratio_net` **9,98** / `ratio_server` **19,14**, `recall@10` **0,988**, `usesIndex=true`, `failed=[]`, `notMeasured=[]`, V-6′ PASS, OFF-4 cleanup về 2.835 (không dùng `kb:vector:rollback:apply`), OFF-6 **14/14** ⇒ artefact canonical phát hành lại, commit **`ac3b0db8`**. |
| 8 | 2026-12-18 02:05 | **D45 (User duyệt) — DOCX exporter** — root cause 3 tầng: allowlist (`uvx` đã được phép) → args (`uvx` không có `run`) → dependency (ghim `mcp==1.27.0`). Ghi **1 row** prod + **1 row** UAT + file config ⇒ exporter **connected / 6 tools**, `export_docx` chạy được (DOCX 46.006 B, magic PK). ⚠️ deviation args đã báo User. |
| 9 | 2026-12-18 07:30 | **D46 — refresh code-index (User duyệt)** — 7 path của `159a1f66` **đã fresh**: 4 file `.ts` SHA-256 index khớp **4/4** + `symbols` khớp dòng code mới; 3 file `.mjs` ngoài phạm vi file-type của indexer. ⚠️ **backlog kẹt** (indexer full reindex không tiến) ⇒ **B-12**. |
| 10 | 2026-12-18 07:45 | **QA re-verify hẹp → verdict APPROVED** (commit **`747c3222`**) — C-1 ✅ · C-2 ✅ (`sm-verify-c2.cjs` ALL CHECKS PASSED exit 0) · C-3 ✅; **24 AC** ký; AC-B **chỉ ở mức cơ chế** (0 LLM call; 14.886 `context_overflow` **chưa** re-queue); chưa ký: AC-B.9, nửa HTTP AC-B.12, AC-A.1.8 (→ Wave 1). |
| 11 | 2026-12-18 08:20 | **O-1 — SM tự phát hiện** — prod `sa4e_db` **đã bị ghi schema** bởi 468: `pending_tasks` 20 cột + 3 index migration 009 + **69.400** dòng `content_hash` non-empty, do **startup-ensure** (`memory-db-bootstrap.ts:16`) tự apply lúc boot (không phải lệnh deploy đã duyệt). Additive + idempotent ⇒ không mất dữ liệu. ⇒ mọi khẳng định "prod ZERO-WRITE" được **định tính** thành *"zero-write về dữ liệu vector/KB"* (`knowledge_vectors` 0 dòng / 6 cột legacy / 0 HNSW ⇒ **467 zero-write vẫn đúng**) ⇒ DevOps khai báo trong DPG/RLN + Go-Live. |
| 12 | 2026-12-18 08:35 | **Retro-fit D44 đang chạy (1 agent/lô)** — BA BRD (epic 459 + Wave 0) · DevOps amend DPG/RLN (O-1) ⇒ tiếp: TA FSD → QA STP/STC/RTM/CSV → Security SECURITY-REVIEW + ASSESSMENT ⇒ đủ bộ hồ sơ ⇒ chuyển `467`/`468` sang **Done** (Jira) ⇒ mở **Wave 1** (`460`+`463`). |

| 13 | 2026-12-18 08:50 | **UG-1 — SM tự phát hiện (evidence freshness)** — `UG.md` §5.1 nhúng response API của build **trước C-1** (`measuredAt 2026-12-16T15:12:10.820Z`): `totalRows 2591` / `withEmbedding 2010` / `staleNeedsReindex 581` / `byModel` còn `sin-hash-fallback 581` / `reembedded 0`, và **không** có `populationRows` + `populationFilter`. Build hiện tại (C-1 `159a1f66`, producer `kb-vector-drift-artefact.ts:84-85` trả `population` = NUMBER + `populationFilter`) trả **thêm** 2 field này, và UAT sau T+3/C-2 đang ở corpus **2.835** / stale **0** / toàn `onnx` ⇒ `UG` §5 **stale so với feature**. Theo `ug-evidence` (evidence phải từ bản chạy thật có feature) ⇒ **DEV phải re-capture API evidence trên build hiện tại + cập nhật UG §5** (SM **không** tự sửa UG — ngoài phạm vi SM). Ghi chú: `evidence/kb-vector-api-evidence.json` trong working tree là capture **2026-12-18T00:23:25Z** có `populationRows`/`populationFilter` nhưng **chưa commit** (dirty của session khác) ⇒ **không** tự commit, DEV/QA phải xác minh rồi mới phát hành. |

| 14 | 2026-12-18 09:05 | **SM re-verify invariant prod (read-only)** — `knowledge_vectors` **0 dòng / 6 cột legacy** · **0 index HNSW** trên prod ⇒ 467 **chưa** migrate prod ✔ · bảng `knowledge_*` prod vẫn đúng 3 bảng (`knowledge_entries`, `knowledge_graph_edges`, `knowledge_vectors`) ⇒ **chưa** có bảng chunk của 460 ✔ · `knowledge_entries` **35.138** dòng / **2.591** vector legacy (tăng +3 so với mốc 08:20 do **session khác** ingest ⇒ phạm vi "zero-write" phải hiểu là *của wave này*, không phải toàn hệ thống) · `pending_tasks` **109.060** dòng, **69.400** dòng `content_hash` non-empty ⇒ O-1 **ổn định**, không backfill lại |

## Trạng thái hiện tại

| Hạng mục | Trạng thái |
|---|---|
| TDD 467 / 468 | ✅ v3.3 (`940dc61d`) / v1.4 (`5e5024a4`) |
| TEST-REPORT | ✅ **APPROVED** (`747c3222`) — 24 AC |
| UG 467 | ✅ (deliverable CLI + API ⇒ transcript thật + request/response thật, không mockup) |
| DPG / RLN | ✅ (`69711731` + `89dae3c9`) — đang amend O-1 |
| BRD / FSD / STP / STC / RTM / SECURITY-REVIEW | 🔄 BRD (đang chạ) · FSD/STP/STC/RTM/SECURITY (chờ) |
| Prod | 🔒 `sa4e_db` — zero-write **về dữ liệu vector/KB**; O-1 đã khai báo, chưa deploy |
| Version | `1.56.0` — giữ nguyên; không push/tag/merge/publish VSIX |
