# AC-A.4 — phân tích phép đo p95 ANN vs exact-scan (SA4E-467)

> **Mục đích:** cung cấp **dữ liệu + phương án** cho SM/TA/SA quyết định mục tiêu ký
> AC-A.4. File này **KHÔNG tự ý đổi ngưỡng** — ngưỡng 5× là quyết định của Jira/SM.
>
> **Nguồn số liệu:** 3 lần chạy `npm run kb:vector:benchmark:apply` trên UAT
> `sa4e_db_uat` (PostgreSQL 16.13 · pgvector 0.8.2), ngày 2026-12-16, seed `20261216`,
> corpus **12.000 dòng synthetic ONNX thật + 2.010 dòng thật = 14.010 dòng**, **200 câu hỏi ONNX thật**.
> Artefact thô: `kb-vector-benchmark-apply-run1.report.json` · `…-run2…` · `…-run3…`.
> Bảng tổng hợp: `kb-vector-benchmark-median-of-3.{json,md}`.

---

## 1. Kết quả median-of-3 (không chọn lọc bộ đẹp nhất — cả 3 lần đều được công bố)

| Run | exact p95 (ms) | ANN p95 (ms) | **p95Ratio** (thô) | **p95RatioNet** (net) | recall@10 | recallMin | recallP5 | perQuery null | seed đã dọn |
|-----|----------------|--------------|--------------------|------------------------|-----------|-----------|----------|---------------|------------|
| run1 | 51 | 9 | **5,67×** | 9,00× | 0,988 | 0,80 | 0,90 | 0 | 12.000 ✔ |
| run2 | 48 | 9 | **5,33×** | 8,40× | 0,992 | 0,80 | 0,90 | 0 | 12.000 ✔ |
| run3 | 49 | 9 | **5,44×** | 8,80× | 0,9945 | 0,90 | 0,90 | 0 | 12.000 ✔ |
| **median** | **49** | **9** | **5,44×** | **8,80×** | **0,992** | **0,80** | **0,90** | **0** | — |

- `ef_search` được chọn: **80** (run1, run2) · **100** (run3) — theo quy tắc `recall@10 ≥ 0,95` **và** `recallMin ≥ 0,80`.
- **Cả 3 lần đều ≥ 5×** (min 5,33× · max 5,67×) ⇒ **AC-A.4 ĐẠT** ở phép đo này.
- `p95RatioNet` = `(exact_p95 − overhead_exact) / (ann_p95 − overhead_ann)` — cùng phép đo nhưng **trừ overhead giao dịch ở CẢ HAI vế** (đo riêng: exact-shape p95 **6 ms**, ANN-shape p95 **4 ms**).
- Con số **thô** (`p95Ratio`) được giữ nguyên trong artefact — số net **bổ sung**, không thay thế.

## 2. Bảng trade-off `ef_search` ↔ (ratio, recall@10, recallMin) — median của 3 lần

| ef_search | ANN p95 (ms) | exact p95 (ms) | p95Ratio | p95RatioNet | recall@10 | recallMin | recallP5 | Đạt `recallMin ≥ 0,80`? |
|-----------|--------------|----------------|----------|--------------|-----------|-----------|----------|--------------------------|
| 40 | 8 | 49 | **6,38×** | 11,25× | 0,9525 | **0,70** ❌ | 0,80 | ❌ |
| **80** | 9 | 49 | **5,33×** | 8,40× | 0,9900 | **0,80** ✔ | 0,90 | ✔ |
| **100** | 9 | 49 | **5,44×** | 8,80× | 0,9945 | **0,90** ✔ | 0,90 | ✔ |
| 200 | 11 | 49 | 4,64× | 6,43× | 0,9995 | 0,90 | 1,00 | ✔ (nhưng ratio < 5×) |

**Điểm cần lưu ý:** `ef_search=200` cho recall cao nhất nhưng **rơi xuống 4,64×** (< 5×);
`ef_search=40` cho ratio cao nhất (6,38×) nhưng **recallMin = 0,70** (vi phạm ngưỡng 0,80).
⇒ Vùng làm việc hợp lệ của AC-A.4 là **`ef_search = 80 … 100`**.

## 3. Vì sao phép đo đơn lẻ đầu tiên (T+1) chỉ đạt 4,75×?

Phép đo đầu tiên (commit `553c7076`) đo được exact p95 = 38 ms · ANN p95 = 8 ms ⇒ **4,75×**.
Ba lần median-of-3 hôm nay đo được exact p95 = 48–51 ms · ANN p95 = 9 ms ⇒ **5,33–5,67×**.

| Yếu tố | T+1 (1 lần) | T+1 (median-of-3) |
|---------|--------------|-------------------|
| exact p95 | 38 ms | 48–51 ms |
| ANN p95 | 8 ms | 9 ms |
| overhead giao dịch | **chưa đo** | exact-shape 6 ms · ANN-shape 4 ms |
| Máy | 1 tiến trình, tải thấp | cây chung có tiến trình khác (tải cao hơn) |

⇒ Phép đo đơn lẻ **không đáng tin** cho một tỉ lệ 5×: vùng tỉ lệ bị nén bởi **overhead giao dịch cố định**
(`BEGIN` + `SET LOCAL` + `COMMIT` ≈ 4–6 ms p95) được tính vào **cả hai vế**, trong khi ANN p95 chỉ ~9 ms.
Đây chính là lý do phép đo **net** được bổ sung: cùng dữ liệu, ratio **8,80×** (net) vs **5,44×** (thô).

## 4. Nếu lần đo chính thức (T+3, sau re-embed) KHÔNG đạt 5× — phương án thay thế

Các phương án (SM/TA/SA chọn — **DEV không tự chọn**):

1. **Đo lại ở corpus lớn hơn** (ví dụ 50.000–100.000 dòng synthetic): HNSW thể hiện khác biệt rõ hơn khi
   lượng dữ liệu vượt ngưỡng mà planner chọn index scan; tỉ lệ p95 giữa ANN và seq-scan thường **> 8×**
   ở quy mô này. Chi phí: thời gian seed + ONNX (~12.000 dòng ≈ 6 phút/lần).
2. **Đo "net" theo định nghĩa AC-A.4** (trừ overhead ở cả hai vế) — đã có trong artefact (`p95RatioNet`).
   Đây là phép đo **công bằng hơn** về mặt kỹ thuật vì nó đo **chi phí truy vấn**, không đo chi phí giao dịch.
3. **Chốt mốc đo được** (5,33–5,67× thô / 8,80× net) kèm lý do kỹ thuật: overhead giao dịch + độ nhạy
   của tỉ lệ với tải máy + corpus chỉ 14.010 dòng.
4. **Đổi mục tiêu sang "không vượt quá exact-scan"** — không khuyến nghị: ANN đã cho 5×+ và recall ≥ 0,99.

## 5. Giới hạn của phép đo synthetic (TDD §9.3 S-3 … S-7)

| Mã | Nội dung | Ảnh hưởng tới phép đo này |
|----|----------|---------------------------|
| S-3 | Corpus synthetic **không chứng minh** chất lượng xếp hạng production | recall@10 đo **đúng** cơ chế ANN (index), **không** đo chất lượng ngữ nghĩa của corpus thật |
| S-4 | Bù trừ bằng corpus thật: 2.591 vector thật của UAT được re-embed bằng ONNX ở T+3 | Ở T+1, 581 dòng hash **bị cách ly** (`needs_reindex`) ⇒ corpus thật trong phép đo này là **2.010 dòng**; recall@10 của corpus thật (2.591) **chưa** được đo ⇒ phải đo lại ở T+3 |
| S-5 | Corpus phải sinh bằng **ONNX thật trên văn bản thực tế**, không random | Đã tuân thủ: 12.000 văn bản kỹ thuật thực tế × ONNX thật (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`) |
| S-6 | **Không vector hash-space** được lọt vào phép đo | Đã bảo đảm: G-3 (`hash_in_onnx = 0`); 581 dòng hash có `embedding IS NULL` ⇒ không tham gia truy vấn nào |
| S-7 | Drift văn bản (≈ 41 %) **không** làm sai recall@10 | Drift ảnh hưởng **đồng đều cả hai vế** (ANN và exact xếp hạng cùng một tập vector) ⇒ không lệch recall; drift đo riêng ở V-10 (chỉ báo) |

## 6. Trạng thái gate & tính hợp lệ của phép đo

| Gate | Kết quả (cả 3 lần) |
|------|---------------------|
| `gates.g1` (đồng nhất không gian) | `true` — 581 dòng stale **không** mang embedding ⇒ không tham gia phép đo |
| `gates.g2` (`distinct model = 1`) | `true` |
| `gates.g3` (`hash_in_onnx = 0`) | `true` |
| `gates.g4` (corpus ONNX thật) | `true` |
| `explain.usesIndex` | `true` — `Index Scan using idx_kv_embedding_hnsw` |
| `recall.perQuery` | 200 số thật / **0 null** (đã sửa ở F-1) |
| Seed | đã dọn: `deletedVectors = 12000`, `deletedEntries = 12000` ở **cả 3 lần** |
| Prod `sa4e_db` | **không bị ghi** (0 dòng `knowledge_vectors`, không cột `embedding`) — xem `kb-vector-prod-state-after-f2.log` |

## 7. Kết luận & quyết định còn lại

- **Số đo đạt mục tiêu 5×**: median thô **5,44×** (khoảng **5,33–5,67×** trên cả 3 lần), median net **8,80×**,
  recall@10 **0,992**, recallMin **0,80**, 200/200 câu hỏi có số liệu thật.
- **Biên rất mỏng** (5,44× so với 5×) ⇒ phụ thuộc tải máy và `ef_search`; `ef=200` rơi xuống 4,64×.
- **Lưu ý B3 (SM/TA)**: Ở T+1 còn **581 dòng stale** ⇒ theo nghĩa G-1 đúng (TDD §9.3) phép đo này là
  **INTERIM** (sẽ được đánh dấu `provisional: true` / `interim: true` trong artefact sau khi nối cờ
  `KB_VECTOR_BENCH_INTERIM=1`). **Lần đo chính thức (AC-A.4/A.5) là lần chạy sau re-embed, khi
  `staleRows = 0`** — trên corpus thật 2.591 dòng và với đúng các gate G-1…G-4.
- **SM/TA/SA quyết**: ngưỡng ký AC-A.4 dùng phép đo thô (5,44×) hay net (8,80×), và mức corpus
  tối thiểu được chấp nhận. **DEV không tự đổi ngưỡng và không tự ký.**
