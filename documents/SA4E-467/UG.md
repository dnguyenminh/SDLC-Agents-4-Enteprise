# User Guide — KB Vector Store v2 (pgvector + HNSW)

> **Dành cho:** Operator / DBA của bộ nhớ tri thức (Knowledge Base) · **Phiên bản:** 1.56.0
> **UAT:** ✅ PASS trên `sa4e_db_uat` (PostgreSQL 16.13 · pgvector 0.8.2) · **Ticket:** SA4E-467
> **Bằng chứng:** số liệu trong tài liệu lấy từ các lần chạy thật trên UAT (transcript trong `evidence/`) — §5 (API vận hành) được **chụp lại ngày 2026-12-18 trên build hiện tại**; §3–§4 là transcript của lần chạy ngày 2026-12-16.

> ✅ **Đã kiểm lại ngày 2026-12-25 trên build hiện tại (commit code `d4ea1cef`, sau commit `54533576` ngày 2026-12-24).** Chạy lại `npm run kb:vector:verify` (chỉ đọc) trên `sa4e_db_uat`: các mục V-1b, V-1c, V-1d, V-2, V-3, V-4, V-5, V-5b, V-6', V-7, V-9, V-10 đạt; `staleNeedsReindex: 0`; pgvector `0.8.2`. Commit `54533576` đổi cách tìm kiếm nội bộ dùng chỉ mục HNSW và gộp lệnh drain về một bản `.mjs`. Các lệnh và kết quả ở §3 đến §5 không đổi với người dùng. Riêng mục V-1 báo fail, xem dòng đầu của bảng §6.

Kho tri thức đã chuyển sang tìm kiếm vector gần nhất (ANN) bằng `pgvector` + chỉ mục HNSW thay vì quét toàn bộ bảng. Tài liệu này hướng dẫn bạn **chạy lệnh vận hành**, **kiểm tra kết quả** và **xử lý khi lệnh từ chối chạy**.

> ⚠️ **Prod (`sa4e_db`) chưa được đụng tới.** Mọi lệnh ghi dữ liệu đều mặc định **PLAN** (không ghi) và chỉ ghi khi đủ **3 điều kiện** đồng thời.

---

## 1. KB Vector Store v2 là gì?

- Kho tri thức có ~2.600 mục đã có vector. Bản cũ lưu vector dạng `bytea` và mỗi lần tìm kiếm phải quét hết bảng.
- Bản mới thêm cột `embedding vector(384)` + chỉ mục HNSW: truy vấn "10 mục gần nhất" trả lời trong **~9 ms** thay vì **~49 ms** (median của 3 lần đo trên 14.010 dòng, 200 câu hỏi ⇒ **5,44×**; bỏ overhead giao dịch ở cả hai vế ⇒ **8,80×**).
- Mỗi vector còn mang **provenance** (vector gốc từ đâu, cần re-embed hay không) để không bao giờ so sánh vector của hai "không gian" khác nhau.
- Có **API vận hành** (`/api/v1/kb/vector/stats`, `/api/v1/kb/vector/health`) để theo dõi trạng thái.

---

## 2. Chuẩn bị & kiểm tra phiên bản

| Hạng mục | Yêu cầu | Kiểm tra |
|----------|----------|----------|
| PostgreSQL | ≥ 12 | `SELECT version()` |
| pgvector | ≥ 0.5.0 | `SELECT extversion FROM pg_extension WHERE extname='vector'` → UAT: `0.8.2` |
| Node.js | ≥ 20 | `node -v` |
| Model ONNX | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` trong `backend/.code-intel/models-cache` | `npm run kb:vector:verify` (bước V-6) |

```bash
cd backend
npm run kb:vector:verify        # lệnh chỉ đọc — luôn PLAN, không bao giờ ghi
```

**Kết quả mong đợi:** dòng đầu tiên của màn hình là header tự chứng minh

```
argv: [] · env: KB_VECTOR_MODE=- KB_VECTOR_TARGET_DB=- … · mode: PLAN
```

và báo `failed: []` (không có mục kiểm tra nào fail).

---

## 3. Luồng chính — nâng cấp kho vector trên UAT

### Bước 1 — Sao lưu (BẮT BUỘC trước mọi lệnh ghi)

```bash
npm run db:uat:backup
```

**User Actions:**

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Chạy `npm run db:uat:backup` | Dòng `[db:uat:backup] OK` + đường dẫn file `.dump` (lần chạy thật 2026-12-16 22:17:57 → 3.329 GB) |
| 2 | Kiểm tra file `.dump` tồn tại | File trong `backend/backups/` — **không** xoá file backup cũ |

### Bước 2 — Xem kế hoạch (không ghi)

```bash
npm run kb:vector:migrate:plan
```

**User Actions:**

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Chạy lệnh | Header `mode: PLAN` |
| 2 | Đọc `scanned` / `migrated` / `skipped` | Lần chạy thật 2026-12-16: `scanned: 2591`, `migrated: 2010`, `skipped: 581`, `mismatch: 0` |
| 3 | Đọc `skippedByReason` | `hash_backend_signature_not_comparable: 581` — 581 vector hash **không thể so sánh** với vector ONNX nên bị cách ly, không phải mất |

### Bước 3 — Áp dụng (cần đủ 3 điều kiện)

```powershell
$env:KB_VECTOR_ALLOW_WRITE='1'
$env:KB_VECTOR_BACKUP_VERIFIED='1'
npm run kb:vector:migrate:apply
```

**User Actions:**

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Đặt `KB_VECTOR_ALLOW_WRITE=1` và `KB_VECTOR_BACKUP_VERIFIED=1` trong **môi trường** (không truyền cờ dòng lệnh) | Header hiện `KB_VECTOR_ALLOW_WRITE=1 KB_VECTOR_BACKUP_VERIFIED=1` |
| 2 | Chạy `npm run kb:vector:migrate:apply` | Header `mode: APPLY`, exit code `0` |
| 3 | Đọc `checksumBefore` / `checksumAfter` | Lần chạy thật: `sha256:e3b0c442…` → `sha256:53d49c11…` (checksum đổi vì lần đầu có dữ liệu) |
| 4 | Chạy lại lệnh | Lần 2 cho **cùng** checksum ⇒ migration idempotent |

### Bước 4 — Kiểm tra kết quả

```bash
npm run kb:vector:verify
```

**User Actions:**

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Chạy `npm run kb:vector:verify` | `failed: []` |
| 2 | Đọc `vectors` | Lần chạy thật 2026-12-16 (trước re-embed): `total_rows: 2591`, `with_embedding: 2010`, `stale: 581`, `distinct_models: 1`, `hash_in_onnx: 0` — **sau** re-embed các số này đã đổi, xem §5.1 (`totalRows: 2835`, `withEmbedding: 2835`, `staleNeedsReindex: 0`) |
| 3 | Đọc mục V-6 | `min >= 0.95` — lần chạy thật với `KB_VECTOR_REEMBED_SAMPLE=20`: `0.995521` |
| 4 | Đọc mục V-7 | `index scan` — kế hoạch của PostgreSQL dùng chỉ mục HNSW, không quét tuần tự |

---

## 4. Luồng phụ — đo độ lệch văn bản & hiệu năng

### 4.1 Đo drift (chỉ báo cáo, không chặn)

```bash
$env:KB_VECTOR_DRIFT_MEASURE='1'
npm run kb:vector:verify:drift
```

**User Actions:**

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Chạy lệnh | `measured: true`, `population: 2010`, `wholePopulation: true` |
| 2 | Đọc `driftedRate` | Lần chạy thật: `0.4174` (839/2010) — **chỉ là chỉ báo**, không làm fail lệnh |
| 3 | Mở `evidence/kb-vector-drift.json` | Đây là file API `/stats` phục vụ lại |

### 4.2 Đo hiệu năng ANN

```bash
npm run kb:vector:benchmark:plan          # chỉ đọc
# (muốn đo trên corpus 12.000 dòng thật thì dùng :apply — cần 3 điều kiện, và tự dọn dữ liệu seed)
```

> ⚠️ **Cổng G-1:** phép đo recall chỉ có nghĩa khi corpus **không còn dòng cũ** (`needs_reindex = true`).
> Khi corpus còn dòng cũ, lệnh **từ chối chạy** (`KB_VECTOR_BENCH_STALE_CORPUS`, exit ≠ 0, **không ghi gì**).
> Chỉ khi cần số liệu kỹ thuật tạm thời mới bật `KB_VECTOR_BENCH_INTERIM=1` — artefact khi đó
> mang `provisional: true`, `interim: true`, `gates.g1: false`, `staleRows` và **không phải** bằng chứng AC-A.4/A.5.

**User Actions:**

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Chạy `npm run kb:vector:benchmark:plan` | `gates.passed: true`, `corpus.corpusRows: 2010` (chỉ corpus thật) — hoặc exit ≠ 0 với `KB_VECTOR_BENCH_STALE_CORPUS` nếu corpus còn dòng cũ |
| 2 | Chạy `…:benchmark:apply` | `corpus.seededRows: 12000`, `corpus.corpusRows: 14010`, `queries: 200` |
| 3 | Đọc `recall.recallAt10` | median-of-3: `0.992` tại `ef_search = 80…100` (recall thấp nhất của 1 câu: `0.80`; `recall.perQuery` = 200 số thật, không `null`) |
| 4 | Đọc `latency` | median-of-3: ANN p95 `9 ms` vs exact-scan p95 `49 ms` ⇒ `p95Ratio: 5.44`; bỏ overhead giao dịch ở cả hai vế ⇒ `p95RatioNet: 8.80` — **xem cảnh báo G-5 bên dưới** |
| 5 | Đọc `explain.ann.usesIndex` | `true` — kế hoạch `Index Scan using idx_kv_embedding_hnsw` (schema M4: `explain.ann` / `explain.exact`) |
| 6 | Đọc `cleanup` | `deletedVectors: 12000`, `deletedEntries: 12000` — dữ liệu seed đã được dọn |
| 7 | Đọc `querySets[]` | `QS-A` (synthetic held-out, **chính**) và `QS-B` (real, **chỉ để đối chiếu xếp hạng** — `notMeaningful: true` cho độ trễ) |
| 8 | Đọc `protocol` | `p1_interleaved` (exact→ANN→exact→ANN), `p2_warmupQueries: 20`, `p3_repetitions: 5`, `p4_verdictMetric: ratio_net`, `p7_exactArmForcesSeqScan`, `p8_confidenceInterval` (bootstrap 10.000 lần) |
| 9 | Đọc `bootstrap95CI` | Khoảng tin 95 % của tỉ lệ p95 (net) |
| 10 | Đọc `limits[]` | Tự khai các giới hạn của phép đo (corpus synthetic, QS-B chỉ để đối chiếu, overhead đã trừ ở cả hai vế…) |

> **Vì sao có hai tỉ lệ?** `p95Ratio` là phép đo **thô** (gồm overhead giao dịch `BEGIN`+`SET LOCAL`+`COMMIT`
> của **cả hai** vế); `p95RatioNet` là cùng phép đo nhưng **trừ overhead đã đo** ở cả hai vế.
> Chi tiết đầy đủ (median-of-3, bảng trade-off `ef_search`, giới hạn của phép đo synthetic):
> [`evidence/kb-vector-ac-a4-analysis.md`](evidence/kb-vector-ac-a4-analysis.md).

> ⚠️ **Đính chính G-5 (TDD v3.0 §0 D-4):** các con số ở bước 4 **không diễn giải được** khi corpus
> dưới ~10.000 dòng. Lý do **KHÔNG** phải "index không được dùng" — ở quy mô này **lựa chọn plan của
> PostgreSQL phụ thuộc *shape của câu hỏi***: vế ANN của benchmark chọn
> `Index Scan using idx_kv_embedding_hnsw` (server `Execution Time 0,652 ms`) trong khi EXPLAIN cùng
> shape ở `verify-vectors` chọn `Seq Scan` ⇒ **plan có thể đảo (may flip)** ở quy mô này, và **tỉ lệ
> phía client** bị *floor giao thức* + *lượng tử đồng hồ* chi phối (harness hiện dùng
> **`performance.now()`** (P-4a), **không** phải `Date.now()`). **Tỉ lệ phía server** của chính lần
> chạy đó đã là **7,93×** (`5,173 / 0,652`) ⇒ lỗi nằm ở **phép đo phía client + quy mô corpus**, KHÔNG
> phải ở HNSW. Lần đo chính thức (AC-A.4/A.5) **phải** chạy trên corpus **≥ 10.000 dòng** (chuỗi T+3).
>
> **Các capture đã commit (quan sát được, 2.010 dòng searchable):**
> [`evidence/kb-vector-verify.report.json`](evidence/kb-vector-verify.report.json) →
> `explain.plan` = `Index Scan using idx_kv_embedding_hnsw`; và
> [`evidence/kb-vector-real-shape-explain.report.json`](evidence/kb-vector-real-shape-explain.report.json) →
> `realShapeVerdict.usesIndex: true`, `annIndexNames: ["idx_kv_embedding_hnsw", …]`,
> `corpus.searchable: 2010`. ⇒ Ở quy mô này HNSW **được** dùng, nhưng lựa chọn plan **có thể đảo**
> giữa hai lần chụp ⇒ không thể coi plan là **thuộc tính của index**.

#### 4.2.1 Chụp EXPLAIN của shape THẬT (có `JOIN knowledge_entries`)

```bash
npm run kb:vector:benchmark:explain
```

Lệnh **chỉ đọc** (mode cố định `PLAN`): không seed corpus, không ghi DB. Nó chụp
`EXPLAIN (ANALYZE, BUFFERS)` của **đúng câu hỏi của runtime** (`KbVectorStore.annSearch` — có
`JOIN knowledge_entries e ON e.id = v.entry_id`) và xuất artefact
[`evidence/kb-vector-real-shape-explain.report.json`](evidence/kb-vector-real-shape-explain.report.json).

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Chạy lệnh | `realShapeVerdict.hasJoin: true` — plan của shape thật (kèm `natural`: plan tự nhiên của planner) |
| 2 | Đọc `realShapeVerdict.usesIndex` | `true` **chỉ khi plan thật sự dùng index ANN (HNSW)** `idx_kv_embedding_hnsw` (danh sách tên index: `realShapeVerdict.annIndexNames`) |
| 3 | Đọc `corpus.searchable` | Số dòng searchable của corpus hiện tại — quyết định tính **diễn giải được** của tỉ lệ |

> **G-5 — `usesIndex` nghĩa là index ANN, KHÔNG phải "bất kỳ index nào".** Câu hỏi thật có
> `JOIN knowledge_entries` ⇒ plan của nó có thể chứa `Index Scan` **btree** của phép join
> (`idx_kv_entry`) **ngay cả khi HNSW không được dùng** ⇒ một kiểm tra "có index scan nào đó"
> sẽ ký một **PASS giả**. Vì vậy `usesIndex` được tính từ **tên index trong plan**
> (`idx_kv_embedding_hnsw`), plan in kèm tên index, artefact xuất `indexNames[]`, và proxy lỏng
> được giữ riêng ở `usesAnyIndexScan` (chỉ để tham chiếu, **không bao giờ** là bằng chứng V-7).
> Ở quy mô < 10.000 dòng, lựa chọn plan còn **có thể đảo (may flip)** giữa HNSW và btree ⇒
> `corpus.searchable` quyết định tính diễn giải được của phép đo.

### 4.3 Quay lui (rollback) khi cần

```powershell
$env:KB_VECTOR_ALLOW_WRITE='1'
$env:KB_VECTOR_BACKUP_VERIFIED='1'
npm run kb:vector:rollback:apply
```

> ⚠️ **Phạm vi xoá:** rollback chỉ xoá **dòng của chính ticket này**
> (`provenance_source` ∈ `legacy_bytea_converted`, `legacy_bytea_hash_space`, `onnx_reembed`, `benchmark_seed`).
> Dòng **live** (`live_onnx`) của hệ thống đang chạy **luôn được giữ** — nếu phát hiện dòng live,
> lệnh **từ chối** (`KB_VECTOR_ROLLBACK_LIVE_ROWS_PRESENT`, exit ≠ 0, **không ghi gì**).
> Muốn vẫn quay lui phần của ticket thì đặt `KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1`.

**User Actions:**

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Chạy lệnh (sau khi backup) | Exit `0` — hoặc exit ≠ 0 kèm `KB_VECTOR_ROLLBACK_LIVE_ROWS_PRESENT` nếu còn dòng live |
| 2 | Kiểm tra bảng | `knowledge_vectors` **mất hết dòng của ticket** (cột về **6**, bỏ `embedding` + 7 cột provenance, chỉ mục HNSW bị gỡ) — **dòng live vẫn còn** |
| 3 | Đọc artefact `kb-vector-rollback-apply.report.json` | `deletedBySource` (số dòng xoá theo từng nguồn), `preservedLiveRows` (số dòng live được giữ), `refusedBecauseLiveRows` |
| 4 | Chạy lại `kb:vector:migrate:apply` | Dữ liệu quay lại đúng trạng thái trước rollback (`scanned: 2591`, `migrated: 2010`, `skipped: 581`) |

> ℹ️ Chỉ mục `idx_kv_entry_uidx` **được giữ lại** khi rollback (theo thiết khoạch) — cột `entry_id` vẫn là duy nhất.
> ℹ️ **Tiêu chí D-2 là "0 dòng CỦA TICKET"**, không phải "0 dòng tổng" — dòng live phải còn.

> 📋 **Khoan drill D-2a (chạy thật trên UAT):** transcript đầy đủ tại
> [`evidence/kb-vector-rollback-drill-d2a.log`](evidence/kb-vector-rollback-drill-d2a.log)
> và tóm tắt máy đọc được tại [`evidence/kb-vector-rollback-drill-d2a.json`](evidence/kb-vector-rollback-drill-d2a.json).
> Drill gồm 3 bước: ① chèn một dòng live giả → rollback ⇒ dòng live **còn**, dòng của ticket **mất**;
> ② rollback lần 2 ⇒ **từ chối** (exit ≠ 0, không ghi gì); ③ `migrate:apply` ⇒ **2.591 dòng** trở lại.

---

## 5. API vận hành — request/response thật

Hai endpoint dưới `/api/v1` (yêu cầu JWT + `X-Project-Id`). Dưới đây là **request/response thật** ghi lại từ UAT `sa4e_db_uat` trên **build hiện tại** (file đầy đủ: `evidence/kb-vector-api-evidence.json`, lúc 2026-12-18T07:41:44Z).

### 5.1 `GET /api/v1/kb/vector/stats` — trạng thái kho vector

**Request:**

```http
GET /api/v1/kb/vector/stats HTTP/1.1
Authorization: Bearer <JWT>
X-Project-Id: default
```

**Response (200) — rút gọn, giữ nguyên giá trị thật:**

```json
{
  "data": {
    "engine": "postgresql",
    "pgvector": { "installed": true, "extversion": "0.8.2" },
    "annIndex": {
      "type": "hnsw", "name": "idx_kv_embedding_hnsw", "present": true,
      "opclass": "vector_cosine_ops", "parameters": { "m": 16, "ef_construction": 64 }
    },
    "vectors": {
      "totalRows": 2835, "withEmbedding": 2835, "withBytea": 2835, "staleNeedsReindex": 0,
      "byModel": { "Xenova/paraphrase-multilingual-MiniLM-L12-v2": 2835 },
      "byBackendKind": { "onnx": 2835 },
      "byProvenanceSource": { "onnx_reembed": 581, "legacy_bytea_converted": 2010, "live_onnx": 244 }
    },
    "legacyPool": {
      "knowledgeEntriesWithVector": 2591, "migrated": 2010, "skipped": 581,
      "skippedByReason": { "hash_backend_signature_not_comparable": 581 }, "reembedded": 581
    },
    "distinctModels": 1,
    "hashRowsInOnnxColumn": 0,
    "legacyTextDrift": {
      "measured": true, "population": 2010, "populationRows": 2010,
      "populationFilter": "provenance_source = legacy_bytea_converted AND embedding IS NOT NULL AND needs_reindex = false",
      "populationSource": "legacy_bytea_converted", "wholePopulation": true,
      "recipe": "summary_content_4000", "threshold": 0.95,
      "drifted": 839, "driftedRate": 0.4174, "nonComparable": 0,
      "p05": 0.362802, "p50": 0.994678, "min": -0.051994, "max": 1, "mean": 0.867892,
      "percentileMethod": "PERCENTILE.INC", "reembeddedRows": 2010, "percentilesMeasured": true,
      "measuredAt": "2026-12-17T18:49:28.268Z"
    },
    "measuredAt": "2026-12-18T07:41:44.336Z"
  },
  "error": null
}
```

**Ý nghĩa các số quan trọng:** `totalRows: 2835` = tổng số dòng vector trong bảng · `withEmbedding` = số vector **đã** nằm trong không gian ONNX (được tìm kiếm được) — hiện bằng `totalRows` ⇒ **toàn bộ** corpus đã ở trong một không gian vector · `staleNeedsReindex: 0` = **không còn** dòng nào bị cách ly (581 dòng hash của lần migrate đã được re-embed bằng ONNX thật ⇒ `byProvenanceSource.onnx_reembed: 581`) · `distinctModels: 1` = toàn bộ corpus tìm kiếm được chỉ nằm trong **một** không gian vector (`byModel` chỉ có `Xenova/paraphrase-multilingual-MiniLM-L12-v2`) · `hashRowsInOnnxColumn: 0` = không có vector hash nào lẫn vào cột ONNX.

> ℹ️ **Vì sao `population` = 2.010 chứ không phải 2.835?** `legacyTextDrift` đo **độ lệch văn bản của lớp legacy** — chỉ những dòng vector do chính ticket này migrate (`provenance_source = legacy_bytea_converted`) và đã được re-embed ⇒ `populationRows: 2010` là số dòng của **tập population** đó (bằng đúng `population: 2010`), còn `populationFilter` là điều kiện lọc dùng để đo:
> `provenance_source = legacy_bytea_converted AND embedding IS NOT NULL AND needs_reindex = false`.
> Vì vậy `populationRows` **không** phải tổng số dòng của corpus (2.835) mà là **tập con** được đo drift — nhờ vậy tỉ lệ `driftedRate` so sánh được trước/sau re-embed. `wholePopulation: true` = **toàn bộ** tập population đó đã được đo, không lấy mẫu.

> ℹ️ **Hai từ vựng khác nhau — đừng đọc lẫn:**
> `legacyPool.skippedByReason` ghi **lý do bị bỏ qua** (mã của hàm phán quyết: `hash_backend_signature_not_comparable`,
> `byte_length_or_not_finite`, `l2_norm_out_of_range:<giá trị>`), còn `vectors.byProvenanceSource` ghi **vector đến từ đâu**
> (`legacy_bytea_converted`, `legacy_bytea_hash_space`, `onnx_reembed`, `benchmark_seed`, `live_onnx`).
> (Sau re-embed, `legacy_bytea_hash_space` không còn xuất hiện trong `byProvenanceSource` — 581 dòng đó nay là `onnx_reembed`.)

### 5.2 `GET /api/v1/kb/vector/health` — ANN có sẵn sàng không

**Request:**

```http
GET /api/v1/kb/vector/health HTTP/1.1
Authorization: Bearer <JWT>
X-Project-Id: default
```

**Response (200):**

```json
{
  "data": {
    "degraded_total": 0,
    "breaker": { "state": "closed", "consecutiveFailures": 0, "openedAt": null },
    "skipped": { "undecodable": 0, "dimension_mismatch": 0, "model_mismatch": 0 },
    "annAvailable": true, "mode": "ann", "probeLatencyMs": 8, "notes": []
  },
  "error": null
}
```

`mode: "ann"` = đang dùng chỉ mục HNSW. Nếu HNSW không có (ví dụ SQLite), `mode` sẽ là `"exact_scan_fallback"`.

| Trường | Ý nghĩa | Khi nào tăng |
|---------|----------|-------------|
| `degraded_total` | Số lần đọc phải **lùi về exact scan** (ANN lỗi / timeout) | ANN không ổn định |
| `breaker.state` | Trạng thái cầu dao: `closed` (bình thường) · `open` (đang cắt ANN) · `half_open` (đang thử 1 probe) | `open` ⇒ đọc chậm hơn nhưng vẫn đúng |
| `skipped.undecodable` | Số dòng `bytea` cũ **không giải mã được** (đã log kèm `entry_id`) | Dữ liệu bytea hỏng |
| `skipped.dimension_mismatch` | Số dòng ANN trả về có **số chiều ≠ 384** | Model/cột lệch |
| `skipped.model_mismatch` | Số dòng ANN trả về có **model ≠ model đang hoạt động** | Corpus lẫn 2 không gian vector |

### 5.3 Không có token → bị từ chối

**Request:** `GET /api/v1/kb/vector/stats` (không header)

**Response (401):**

```json
{ "data": null, "error": { "code": "AUTH_REQUIRED", "message": "Authentication required" } }
```

### 5.4 Key Elements (bảng trên)

| Thành phần | Vị trí trong response | Ý nghĩa |
|------------|----------------------|----------|
| `pgvector.extversion` | `data.pgvector` | Phiên bản pgvector đang chạy (cần ≥ 0.5.0) |
| `annIndex.present` | `data.annIndex` | Chỉ mục HNSW đã được tạo chưa |
| `vectors.withEmbedding` | `data.vectors` | Số vector dùng được cho tìm kiếm (hiện `2835` = toàn bộ corpus) |
| `vectors.staleNeedsReindex` | `data.vectors` | Số vector đang bị cách ly — hiện `0` (đã re-embed xong) |
| `legacyTextDrift.population` | `data.legacyTextDrift` | Số dòng của **tập population** được đo drift (`2010`) — không phải tổng corpus (`2835`) |
| `legacyTextDrift.populationRows` | `data.legacyTextDrift` | Số dòng thực sự đo được trong tập population (`2010` = `population`) |
| `legacyTextDrift.populationFilter` | `data.legacyTextDrift` | Điều kiện lọc xác định tập population đó (chỉ dòng `legacy_bytea_converted` đã re-embed) |
| `legacyTextDrift.driftedRate` | `data.legacyTextDrift` | Tỉ lệ vector không còn mô tả đúng văn bản (chỉ báo) |
| `error.code` | `error` | Mã lỗi khi request bị từ chối |

---

## 6. Xử lý sự cố

| Hiện tượng | Nguyên nhân | Cách xử lý |
|-----------|------------|------------|
| `kb:vector:verify` thoát mã 1, mục `V-1` báo `passed: false` (`expected: 2591`, `actual: 2835`), kết quả thật ngày 2026-12-25 | `V-1` so tổng số dòng với con số lúc migrate lần đầu (2591). Từ đó UAT có thêm 244 dòng live nên tổng là 2835. Các mục an toàn dữ liệu (V-1c, V-2, V-3, V-5, V-9) đều đạt | Không phải hỏng dữ liệu. Coi `failed: ["V-1"]` là chênh lệch đã biết; kiểm `staleNeedsReindex: 0` và `hashRowsInOnnxColumn: 0` qua `/api/v1/kb/vector/stats`. Đổi giá trị kỳ vọng của V-1 là quyết định của người phụ trách |
| `KB_VECTOR_WRITE_NOT_ALLOWED` (exit 2) | Chưa bật quyền ghi | `$env:KB_VECTOR_ALLOW_WRITE='1'` rồi chạy lại |
| `KB_VECTOR_BACKUP_NOT_VERIFIED` (exit 2) | Chưa xác nhận có backup | Chạy `npm run db:uat:backup` trước, rồi `$env:KB_VECTOR_BACKUP_VERIFIED='1'` |
| `KB_VECTOR_PROD_NOT_ALLOWED` (exit 2) | Đang trỏ prod mà không có `KB_VECTOR_ALLOW_PROD=1` | Trỏ `KB_VECTOR_TARGET_DB=sa4e_db_uat`; chỉ dùng prod khi có chỉ thị rõ ràng từ SM |
| `KB_VECTOR_MODE_CONFLICT` (exit 2) | Truyền `KB_VECTOR_MODE=apply` cho lệnh chỉ đọc, hoặc bật cả `MARK_STALE` lẫn `REQUEUE_STALE` | Bỏ biến môi trường gây xung đột; lệnh chỉ đọc luôn ở `PLAN` |
| `KB_VECTOR_NO_PGVECTOR` / `KB_VECTOR_PGVECTOR_TOO_OLD` (exit 2) | Thiếu extension hoặc quá cũ | Cài `pgvector ≥ 0.5.0` rồi chạy lại — lệnh đã **không ghi gì** |
| `KB_VECTOR_MIGRATION_ALREADY_RUNNING` (exit 2) | Có tiến trình khác giữ khoá | Chờ tiến trình kia xong rồi chạy lại |
| `KB_VECTOR_TARGET_NOT_ALLOWED` / `KB_VECTOR_TARGET_MISMATCH` (exit 2) | Tên DB không nằm trong danh sách cho phép, hoặc DB thật khác DB khai báo | Kiểm tra `KB_VECTOR_TARGET_DB`; server luôn đọc `current_database()` |
| `KB_VECTOR_MODEL_MISMATCH` (exit 2) | Corpus tìm kiếm được nằm ở **không gian vector khác** với model đang hoạt động | Lệnh **từ chối, không ghi gì**; log in ra model đích vs model của corpus. Re-embed lại corpus bằng model đang hoạt động rồi chạy lại |
| `KB_VECTOR_CONTENT_HASH_COLUMN_MISSING` (exit 2) | Bảng `pending_tasks` chưa có cột `content_hash` | Cần migration **009 của SA4E-468** chạy trước; lệnh từ chối trước khi ghi bất kỳ dòng nào |
| `KB_VECTOR_BENCH_STALE_CORPUS` (exit 2) | Corpus còn dòng cũ (`needs_reindex = true`) ⇒ cổng G-1 fail | Re-embed hết rồi đo lại; chỉ dùng `KB_VECTOR_BENCH_INTERIM=1` cho số liệu kỹ thuật tạm |
| `KB_VECTOR_ROLLBACK_LIVE_ROWS_PRESENT` (exit 2) | Còn dòng live (`live_onnx`) mà ticket này không sở hữu | Rollback **từ chối, không ghi gì**; đặt `KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1` để chỉ quay lui phần của ticket |
| `stats` báo `staleNeedsReindex` > 0 (hiện đang là `0`) | Dòng hash của lần migrate còn bị cách ly (`needs_reindex = true`) — chuyện này **đã xử lý xong** (581 dòng đã re-embed ⇒ `byProvenanceSource.onnx_reembed: 581`) | Nếu lại thấy dòng bị cách ly: chạy lại re-embed (`migrate:apply` + `KB_VECTOR_REQUEUE_STALE=1` rồi `drain:apply`), kiểm tra `staleNeedsReindex` về `0` |
| `health` báo `mode: "exact_scan_fallback"` | Chưa có chỉ mục HNSW (SQLite hoặc chưa migrate) | Kiểm tra `annIndex.present` trong `stats`; trên PG hãy chạy `migrate:apply` |
| `legacyTextDrift.measured: false` | Chưa chạy đo drift | `npm run kb:vector:verify:drift` |

**Log & artefact:** mọi lệnh in ra stdout + ghi artefact JSON vào `documents/SA4E-467/evidence/`
(`kb-vector-migrate-*.report.json`, `kb-vector-verify.report.json`, `kb-vector-drift.json`, `kb-vector-benchmark.json`, `kb-vector-rollback-*.report.json`).

---

## 7. FAQ

**Hỏi:** Migration có xoá dữ liệu cũ không?
**Đáp:** Không. Cột `vector` (bytea) cũ được giữ nguyên; bản mới thêm cột `embedding` song song. Rollback cũng chỉ gỡ phần thêm mới — và chỉ xoá **dòng của chính ticket này**; dòng live (`live_onnx`) của hệ thống đang chạy được giữ nguyên (lệnh **từ chối** nếu gặp dòng live, trừ khi đặt `KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1`).

**Hỏi:** Tại sao 581 mục "bị bỏ qua"?
**Đáp:** 581 vector đó do backend hash sinh ra (mọi thành phần ≥ 0, chuẩn L2 = 1) — khác không gian vector với ONNX nên **không thể so sánh**, vì vậy lần migrate đã bỏ qua chúng (`skipped: 581`, lý do `hash_backend_signature_not_comparable`). Sau đó chúng **đã** được re-embed bằng ONNX thật ⇒ `stats` hiện báo `byProvenanceSource.onnx_reembed: 581` và `staleNeedsReindex: 0` (xem §5.1).

**Hỏi:** `legacyTextDrift.driftedRate = 0.4174` có phải lỗi không?
**Đáp:** Không. Đây là **chỉ báo**: 41,74 % vector cũ không còn mô tả đúng văn bản hiện tại (vì recipe/ngữ cảnh đã đổi). Nó **không** là cổng chặn và không ảnh hưởng tính đúng đắn của ANN.

**Hỏi:** Có dùng `npm run kb:vector:migrate:apply -- --flag` không?
**Đáp:** Không bao giờ. Cờ nằm sẵn trong chuỗi script của `package.json`; quyền ghi chỉ đến từ **biến môi trường**.

**Hỏi:** Hai người chạy cùng lúc thì sao?
**Đáp:** Lệnh ghi lấy khoá tư vấn (`advisory lock`); người thứ hai nhận `KB_VECTOR_MIGRATION_ALREADY_RUNNING` và exit 2 — không ghi gì.

**Hỏ:** Tại sao `benchmark:plan` từ chối chạy khi tôi chỉ muốn xem số liệu?
**Đáp:** Vì corpus còn dòng cũ thì phép đo recall vô nghĩa (vector của dòng cũ không nằm trong không gian ONNX). Lệnh dừng trước khi ghi bất kỳ dòng nào. Nếu bạn chỉ cần số liệu kỹ thuật tạm, chạy với `KB_VECTOR_BENCH_INTERIM=1` — artefact sẽ được đánh dấu `provisional: true` và in banner **"KHÔNG PHẢI BẰNG CHỨNG AC-A.4/A.5"**.

**Hỏ:** Bao giờ chỉ mục HNSW được dựng lại?
**Đáp:** Sau khi backfill xong (`columns → backfill → build/REINDEX HNSW → ANALYZE`) — không bao giờ dựng trước khi có dữ liệu. Artefact của lần migrate ghi `annIndex.indexRebuiltAfterBackfill: true` kèm mốc thời gian.

**Hỏi:** Khi nào được chạy trên prod?
**Đáp:** Khi QA ký sign-off trên artefact UAT **và** có chỉ thị rõ ràng từ SM; khi đó cần thêm `KB_VECTOR_ALLOW_PROD=1` cùng 2 điều kiện còn lại.

---

## 8. Tài liệu liên quan

| Tài liệu | Vị trí |
|-----------|--------|
| Thiết kế kỹ thuật (TDD — nguồn sự thật) | `documents/SA4E-467/TDD.md` |
| Runbook vận hành (đầy đủ biến môi trường & mã lỗi) | `backend/scripts/kb-vector-store/README.md` |
| Bằng chứng chạy thật (transcript + artefact) | `documents/SA4E-467/evidence/` |
| Bằng chứng API request/response | `documents/SA4E-467/evidence/kb-vector-api-evidence.json` |
