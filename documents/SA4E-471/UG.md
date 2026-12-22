# User Guide — KB Doc-Graph (Backfill · Edge Lifecycle · Multi-hop)

> **Dành cho:** DevOps, SM Agent và developer vận hành Knowledge Base của extension **SDLC Agents 4 Enterprise**
> **Phiên bản:** 1.56.0 · **Ticket:** SA4E-471 · **Epic:** SA4E-459 (KB RAG Pipeline, Wave 3)
> **Evidence:** các ví dụ đầu ra (JSON/log) dưới đây lấy theo hợp đồng TDD §5.1/§5.5. `[EVIDENCE REQUIRED]` đánh dấu chỗ cần chụp transcript thật từ bản build đã triển khai (xem §5).

KB Doc-Graph "sống lại" đồ thị mức tài liệu của Knowledge Base: tự tạo **cạnh (edge)** giữa các entry khi ingest, **làm mới cạnh** khi entry được sửa, **gỡ cạnh** khi entry bị xóa, cho phép **backfill** toàn bộ kho entry cũ theo lô an toàn, và **mở rộng truy vấn nhiều bước (multi-hop)** để trả lời câu hỏi kiểu *"những tài liệu nào liên quan tới quyết định Y?"*.

---

## 1. Tổng quan tính năng

| # | Khối tính năng | Làm gì | Bạn được gì |
|---|----------------|--------|-------------|
| 1 | **Backfill cạnh** | Quét toàn bộ `knowledge_entries` (~34.5k entry) theo lô 1.000 entry, dùng 4 chiến lược có sẵn (TicketRef, FilePathRef, ClassNameRef, BelongsTo) để tạo cạnh trong `knowledge_graph_edges` | Đồ thị KB có dữ liệu thật: "tài liệu nào nhắc ticket X / file Y" tra được ngay |
| 2 | **Edge Lifecycle Sync** | Ingest → tạo cạnh; **sửa entry → tự làm mới cạnh** (xóa cũ, trích mới, transactional — rollback nếu lỗi); xóa entry → gỡ hết cạnh nơi entry là nguồn *hoặc* đích | Không còn cạnh mồ côi (orphan); đồ thị luôn khớp nội dung hiện tại |
| 3 | **Multi-hop Expansion** | Truy hồi KB mở rộng theo đồ thị tới `maxDepth` (mặc định 2, trần 3) với `nodeCap` (mặc định 100) — thay cho 1-hop cứng trước đây | Kết quả truy vấn phủ cả entry "bậc 2": cùng ticket, cùng tài liệu, cùng chủ đề |

**Bộ relation chuẩn (canonical):** `DISCUSSES` (0.5) · `REFERENCES` (0.6) · `BELONGS_TO` (0.6) · `SUPERSEDES` (0.8) · `SAME_TICKET` / `SAME_DOCUMENT` (0.7, suy ra lúc truy vấn) · `SAME_TOPIC` (0.5, suy ra lúc truy vấn) · `RELATES_TO` (0.5, fallback). Không còn mọi cạnh bị gộp chung thành `reference`.

**Nguyên tắc an toàn:**

- **PLAN → SM gate → APPLY:** mọi lệnh ghi dữ liệu đều chạy dry-run trước, SM duyệt rồi mới apply (giống hợp đồng `kb-vector`).
- **Idempotent:** unique index `UNIQUE(source_id, target_id, relation)` (migration v11, tự chạy lúc boot) + `INSERT OR IGNORE` / `ON CONFLICT DO NOTHING` — chạy backfill lần 2 tạo **0 cạnh mới**.
- **Zero-write Production:** prod `sa4e_db` vẫn read-only; APPLY chỉ chạy trên UAT/`sa4e-test` (và prod chỉ sau khi user duyệt + backup xác nhận).

---

## 2. Cách dùng — Backfill PLAN/APPLY

### 2.1 Điều kiện trước khi chạy

| # | Điều kiện | Cách kiểm tra |
|---|-----------|---------------|
| 1 | Migration v11 đã chạy (unique index + cột chunk) | Boot server tự chạy; PLAN mode sẽ fail-fast nếu thiếu index |
| 2 | DB đích reachable | `curl -f http://localhost:3000/health` → `200 OK` |
| 3 | Backup mới trước APPLY | `npm run db:backup` (pg_dump + sqlite, giữ 7 bản trong `backend/backups/`) |
| 4 | Quyền `GRAPH_MAINTAIN` (khi gọi Admin API) | Token của DevOps/admin |

### 2.2 CLI — `kb-graph:backfill`

Cú pháp:

```bash
npx tsx cli.ts kb-graph:backfill [options]

Options:
  --mode <PLAN|APPLY>       Chế độ chạy (mặc định PLAN — chỉ đọc, không ghi)
  --project-filter <str>    Chỉ xử lý entry của project (vd: SA4E)
  --page-size <int>         Kích thước lô 100–5000 (mặc định 1000)
  --offset <int>            Chạy tiếp từ vị trí bị ngắt (mặc định 0)
  --edge-cap <int>          Số cạnh tối đa / entry (mặc định 50)
```

**Bước 1 — Chạy dry-run (PLAN):**

```bash
npx tsx cli.ts kb-graph:backfill --mode=PLAN --project-filter=SA4E
```

Kết quả mong đợi — báo cáo ước lượng, **không ghi DB**:

```json
{
  "job_id": "bf-20261222-1030-a1b2",
  "status": "PENDING",
  "plan": {
    "estimated_entries": 34564,
    "estimated_edges_by_strategy": { "TicketRef": 12000, "FilePathRef": 9000, "ClassNameRef": 6000, "BelongsTo": 4000 },
    "estimated_batches": 35,
    "estimated_duration_ms": 900000
  }
}
```

**Bước 2 — Xin SM duyệt PLAN → APPLY** (gate bắt buộc theo quy trình).

**Bước 3 — Chạy thật (APPLY) trên UAT:**

```bash
npx tsx cli.ts kb-graph:backfill --mode=APPLY --project-filter=SA4E --page-size=500
```

Kết quả mong đợi — job chạy nền, có `job_id` để theo dõi:

```json
{
  "job_id": "bf-20261222-1045-c3d4",
  "status": "RUNNING",
  "progress": { "current_batch": 12, "total_batches": 70, "entries_processed": 6000, "edges_created": 21800 }
}
```

Báo cáo cuối khi xong (cũng là log kiểm toán):

```json
{
  "total_entries_processed": 34564,
  "total_edges_created": 121340,
  "edges_by_strategy": { "TicketRef": 41000, "FilePathRef": 38200, "ClassNameRef": 25140, "BelongsTo": 17000 },
  "duration_ms": 1450000,
  "batches_completed": 70,
  "errors": []
}
```

**Bước 4 — Kiểm chứng idempotent:** chạy lại APPLY → `total_edges_created: 0`.

**Bật APPLY qua biến môi trường (tuỳ chọn):** `KB_GRAPH_MODE=apply npx tsx cli.ts kb-graph:backfill --project-filter=SA4E`. Nếu flag và env **mâu thuẫn** nhau → CLI từ chối chạy (báo lỗi, không đoán ý).

> `[EVIDENCE REQUIRED: transcript CLI thật (PLAN + APPLY + lần 2 idempotent) từ bản build SA4E-471 trên UAT — chụp sau khi deploy]`

### 2.3 Admin API — Backfill nền

Khi không tiện dùng CLI, gọi API (yêu cầu quyền `GRAPH_MAINTAIN`):

```bash
# Tạo job backfill
curl -X POST http://localhost:3000/api/admin/kb/graph/backfill \
  -H "Content-Type: application/json" \
  -d '{"mode": "APPLY", "project_filter": "SA4E", "page_size": 1000}'

# Xem tiến độ / kết quả
curl http://localhost:3000/api/admin/kb/graph/backfill/<job_id>
```

Trả về của endpoint trạng thái:

```json
{
  "job_id": "bf-20261222-1045-c3d4",
  "status": "COMPLETED",
  "result": {
    "total_entries_processed": 34564,
    "total_edges_created": 121340,
    "edges_by_strategy": { "TicketRef": 41000, "FilePathRef": 38200, "ClassNameRef": 25140, "BelongsTo": 17000 },
    "duration_ms": 1450000,
    "batches_completed": 70,
    "errors": []
  }
}
```

`status` nhận giá trị: `PENDING` → `RUNNING` → `COMPLETED` | `FAILED`. Tại một thời điểm chỉ **một** job APPLY được chạy; job thứ hai sẽ bị từ chối với thông báo rõ ràng.

> `[EVIDENCE REQUIRED: request/response thật của POST backfill + GET job status trên bản build chạy]`

### 2.4 Lifecycle tự động — bạn không phải làm gì

| Khi bạn… | Hệ thống tự… | Ghi chú |
|----------|--------------|---------|
| Ingest entry mới (`mem_ingest`) | Trích và chèn cạnh theo 4 chiến lược | Best-effort, ingest không bao giờ fail vì cạnh |
| Sửa entry (upsert / `updateTags` / admin edit) | **Làm mới cạnh**: xóa cạnh cũ của entry → trích lại từ nội dung mới → chèn, trong **một transaction** | Lỗi cạnh → rollback cả update, không để trạng thái lửng |
| Xóa entry | Gỡ mọi cạnh nơi entry là nguồn hoặc đích | Không sinh cạnh mồ côi |
| Tạo supersession | Ghi cạnh `SUPERSEDES`, lifecycle áp dụng như thường | |

Mỗi biến động được ghi vào `memory_audit` (`EDGE_INGEST` / `EDGE_UPDATE` / `EDGE_DELETE`) — tra cứu khi cần kiểm toán.

### 2.5 Multi-hop — cấu hình truy hồi

Multi-hop dùng mặc định hợp lý, chỉ cần chỉnh khi muốn:

| Tham số | Mặc định | Trần/sàn | Ý nghĩa |
|---------|----------|----------|---------|
| `KB_GRAPH_MAX_DEPTH` | 2 | tối đa 3 | Số bước mở rộng từ entry gốc (depth > 3 bị kẹp về 3 + warning) |
| `KB_GRAPH_NODE_CAP` | 100 | tối thiểu 10 | Giới hạn số node thăm để khống chế chi phí |
| `KB_GRAPH_MULTIHOP_ENABLED` | `true` | — | Tắt nhanh nếu latency tăng (`false`) |
| `KB_GRAPH_EDGE_CAP` | 50 | — | Số cạnh tối đa mỗi entry |

Kết quả mở rộng trả về cho truy hồi (SA4E-461 tiêu thụ):

```json
{
  "expanded_entry_ids": [105, 110, 207],
  "depth_reached": 2,
  "nodes_visited": 47,
  "branches_cut": 0,
  "warnings": []
}
```

Khi `branches_cut > 0` → log warning `"Node cap reached at depth X, Y branches cut"`: kết quả có thể thiếu, cân nhắc tăng `nodeCap` hoặc giảm `maxDepth`.

---

## 3. Key Elements

**3a. Biến môi trường (`backend/.env`):**

| Biến | Mặc định | Dùng để |
|------|----------|---------|
| `KB_GRAPH_MODE` | `plan` | Bật APPLY qua env thay cho flag `--mode` (mâu thuẫn → từ chối) |
| `KB_GRAPH_TARGET_DB` | `sa4e_db_uat` | DB đích cho backfill |
| `KB_GRAPH_ALLOW_WRITE` | `0` | Chốt chặn ghi; `1` mới cho APPLY ghi |
| `KB_GRAPH_ALLOW_PROD` | `0` | Chỉ bật khi được user duyệt ghi prod |
| `KB_GRAPH_BACKUP_VERIFIED` | `0` | Phải `1` (đã backup) trước APPLY prod |
| `KB_GRAPH_EDGE_CAP` | `50` | Giới hạn cạnh/entry, chống nổ đồ thị |
| `KB_GRAPH_MAX_DEPTH` / `KB_GRAPH_NODE_CAP` | `2` / `100` | Tham số multi-hop (mục 2.5) |

**3b. Tham số lệnh/API backfill:**

| Tham số | Bắt buộc | Giới hạn | Ý nghĩa |
|---------|----------|----------|---------|
| `mode` | ✅ | `PLAN` \| `APPLY` | PLAN = dry-run chỉ đọc; APPLY = ghi dữ liệu |
| `project_filter` | ❌ | ký tự + gạch ngang, ≤ 50 | Giới hạn theo project (vd `SA4E`) |
| `page_size` | ❌ | 100–5000 (mặc định 1000) | Kích thước lô, tránh khóa bảng |
| `offset` | ❌ | ≥ 0 | Resume khi backfill bị ngắt giữa chừng |
| `edge_cap` (CLI) | ❌ | mặc định 50 | Cạnh tối đa mỗi entry |

**3c. Đầu ra cần theo dõi khi vận hành:**

| Chỉ số | Nguồn | Ngưỡng chú ý |
|--------|-------|--------------|
| `kb_graph_backfill_duration_ms` | CLI/API job | > 30 phút |
| `kb_graph_edges_created_total` | Backfill/Lifecycle log | Rớt đột ngột về 0 |
| `kb_graph_multihop_latency_ms` | Truy hồi | p95 > 100 ms |
| `kb_graph_multihop_branches_cut` | Truy hồi | > 0 (warning) |
| Cạnh mồ côi (orphan scan hàng ngày) | DB | > 0 (critical) |

---

## 4. Xử lý sự cố

| # | Hiện tượng / thông báo | Nguyên nhân | Cách xử lý |
|---|------------------------|-------------|-----------|
| 1 | `"Unique index on (source_id, target_id, relation) required. Run migration first."` — PLAN fail ngay | Migration v11 chưa chạy trên DB đích | Khởi động lại server (v11 là registered migration, tự chạy lúc boot); kiểm tra `schema_migrations` có version 11 rồi chạy lại |
| 2 | `"A backfill job is already running. Wait for completion or cancel."` | Đang có một job APPLY khác | Tra `GET .../backfill/<job_id>` của job đang chạy, đợi xong hoặc hủy; không chạy song song |
| 3 | `"Database connection failed. Check DB status and retry."` | DB đích xuống / connection pool cạn | Kiểm tra `docker compose ps` / `GET /health`, khởi động DB rồi chạy lại (không ghi nửa vời — fail fast) |
| 4 | `"Batch insert timed out. Retrying... (attempt N/3)"` | DB khóa / chậm | Hệ thống tự retry 3 lần với backoff; nếu vẫn fail, giảm `--page-size` (vd 500) và resume bằng `--offset` |
| 5 | `"Entry updated but edge refresh failed. Edges may be stale."` | Lỗi khi làm mới cạnh trong transaction | Update đã bị rollback — sửa nguyên nhân (DB lock/đĩa đầy) rồi thực hiện lại thao tác sửa entry |
| 6 | `"Graph expansion hit node cap. Results may be incomplete."` | Multi-hop chạm `nodeCap` | Tăng `KB_GRAPH_NODE_CAP` (≤ 1000) hoặc giảm `KB_GRAPH_MAX_DEPTH` |
| 7 | `"Chunk-level edges require SA4E-460. Entry-level edges only."` (info) | SA4E-460 chưa hoàn thành | Bình thường — cạnh vẫn tạo ở mức entry với `chunk_id = NULL`; chạy `kb-graph:backfill-chunks` sau khi SA4E-460 xong |
| 8 | Chạy APPLY lần 2 mà báo cáo `edges_created: 0` | **Không phải lỗi** — hành vi idempotent đúng thiết kế | Xác nhận đồ thị đã đầy đủ; dùng truy vấn đếm nhóm để soi trùng lặp nếu cần |
| 9 | Backfill treo lâu không tiến triển | DB lock hoặc batch chờ | Kiểm tra DB lock, hủy job, resume bằng `--offset` = số entry đã xử lý |
| 10 | APPLY bị từ chối dù đã `--mode=APPLY` | Thiếu chốt chặn: `KB_GRAPH_ALLOW_WRITE=0`, hoặc flag/env mâu thuẫn, hoặc chưa backup (`KB_GRAPH_BACKUP_VERIFIED=0`) với prod | Bật đúng biến môi trường theo bảng §3a; với prod cần user duyệt + backup xác nhận |

**Log xem ở đâu:** pino JSON ra stdout của server/CLI — lọc theo `name` (`kb-graph-backfill`, `kb-multi-hop`, `edge lifecycle`) hoặc theo `entryId`/`job_id`. Audit trail chi tiết nằm trong bảng `memory_audit` (giữ 1 năm cho biến động dữ liệu, 90 ngày cho query multi-hop).

**FAQ:**

- **Q: Backfill có làm chậm server đang chạy không?** A: Không — chạy theo lô ≤ 1.000 entry, commit từng lô; có thể giới hạn `--project-filter` và chạy giờ thấp điểm. Toàn bộ job ≥ 30 phút là dấu hiệu bất thường (mục 3c).
- **Q: Tôi sửa nội dung entry xong có phải chạy lại backfill không?** A: Không — lifecycle tự làm mới cạnh của entry đó ngay trong transaction cập nhật.
- **Q: Muốn tìm "cùng ticket" mà trong DB không thấy cạnh `SAME_TICKET`?** A: Đúng thiết kế — `SAME_TICKET/SAME_DOCUMENT/SAME_TOPIC` là cạnh **suy ra lúc truy vấn**, không lưu vật lý trong bảng edges.

---

## 5. Evidence từ bản build chạy thật

Đây là tài liệu API/CLI — evidence bắt buộc là **transcript lệnh/request thật**. Feature SA4E-471 chưa được triển khai trên instance đang chạy trong workspace tại thời điểm viết guide (chưa thấy CLI `kb-graph:backfill`/module multi-hop trong `backend/src/modules/memory`), nên các mục sau cần bổ sung sau khi deploy:

- `[EVIDENCE REQUIRED: terminal transcript]` `kb-graph:backfill --mode=PLAN` + `--mode=APPLY` + chạy lần 2 (idempotent) → lưu `documents/SA4E-471/diagrams/cli-backfill-plan.png`, `cli-backfill-apply.png`
- `[EVIDENCE REQUIRED: HTTP transcript]` `POST /api/admin/kb/graph/backfill` + `GET .../backfill/:jobId` → lưu `api-backfill-request.png`, `api-backfill-status.png`
- `[EVIDENCE REQUIRED: log excerpt]` log per-strategy một batch + audit `memory_audit` → lưu `log-backfill-batch.png`

**Related documents:** BRD `documents/SA4E-471/BRD.md` · FSD `documents/SA4E-471/FSD.md` · TDD `documents/SA4E-471/TDD.md` (§5.1 Admin API, §5.5 CLI, §8 Operations)

---

*End of UG — SA4E-471 v1.0, generated by DEV Agent on 2026-12-22. Dựa trên TDD v1.0 + FSD v1.0 (Wave 3, D44).*
