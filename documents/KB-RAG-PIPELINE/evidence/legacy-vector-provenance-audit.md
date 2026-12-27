# Audit: provenance của 2.591 vector legacy (`knowledge_entries.vector`)

**Ngày:** 2026-12-16 ~13:40 · **Người thực hiện:** SM (kiểm chứng độc lập) · **Phạm vi:** xác minh kết luận §4.6 của TDD `SA4E-467` (`documents/SA4E-467/TDD.md:552-616`)
**Kết quả:** ❌ **Kết luận của SA SAI** — TDD phải sửa trước khi DEV implement.

---

## 1. Kết luận của SA cần kiểm chứng

> `SA4E-467/TDD.md:559` — *"Component sign, 400-row sample → **400/400 mixed-sign** (178-208 negative components per vector) → ONNX signature. The hash backend produces no negative component. **0/400 matched the hash signature.**"*
>
> `SA4E-467/TDD.md:591` — *"**Measured outcome for the current prod data:** 2.591 / 2.591 → `migratable` (confidence `measured`). **0 skipped.** This is the direct falsification of the plan's 'backend là hash-fallback ⇒ skip theo AC-A.7'."*

**Vấn đề:** kết luận "2.591/2.591" được **suy ra từ mẫu 400 dòng**, trong khi tập dữ liệu có **2.591** dòng. SM kiểm chứng trên **toàn bộ** 2.591 dòng.

---

## 2. Phương pháp (read-only trên `sa4e_db_uat`, không ghi DB)

3 script đặt **ngoài repo** (`C:\Users\ASUS\AppData\Local\Temp\opencode\`):

| Script | Việc |
|---|---|
| `legacy-vector-provenance-check.cjs` | dims / byteLen / L2 norm / min-max-mean-std / số giá trị 0 / non-finite cho **toàn bộ** 2.591 |
| `legacy-vector-anisotropy-check.cjs` | đếm dòng có ≥1 component âm; norm của vector trung bình corpus; cosine trung bình giữa các cặp (mẫu) |
| `legacy-vector-group-stats.cjs` | tách 2 nhóm theo chính discriminator của SA, thống kê riêng từng nhóm |
| `legacy-vector-hash-reproduce.cjs` | thử **tái tạo bit-exact** vector đã lưu bằng thuật toán `HashEmbeddingBackend` |

---

## 3. Kết quả

### 3.1 Toàn bộ 2.591 dòng

| Chỉ số | Giá trị |
|---|---|
| Số dòng | 2.591 |
| Số chiều | **384 / 384 dòng** (đồng nhất) |
| Độ dài byte | **1536 / 1531 dòng** (đồng nhất) |
| L2 norm | min 0.9999995 · max 1.0000005 · avg 1.0 |
| min / max component | -0.238251 / 0.231546 |
| Giá trị đúng bằng 0 | **0** |
| Giá trị non-finite | **0** |

### 3.2 Tách theo discriminator của SA (có component âm ⇒ ONNX)

| Chỉ số | **Nhóm ONNX** | **Nhóm hash** | Lý thuyết (hash chuẩn hoá) |
|---|---|---|---|
| Số dòng | **2.010** | **581** (22,4%) | — |
| Có component âm | 2.010 | **0** | hash: `x - Math.floor(x)` ∈ [0,1) ⇒ **không** có âm (`HashEmbeddingBackend.ts:22-25`) |
| L2 norm | 0.9999995 – 1.0000005 | **đúng 1.0000000** | hash chuẩn hoá trong float64 ⇒ ra đúng 1 |
| min / max component | -0.23825 / 0.23155 | **0 / 0.09586** | max ≈ 0,096 |
| mean component | 0.00005 | **0.04412** | **0.0442** ✔ khớp |
| std component | 0.05103 | 0.02565 | ≈ 0,0128–0,026 ✔ |
| **cosine trung bình giữa các cặp (mẫu)** | **0.5129** | **0.7498** | **E[cos] = 0,75 cho hai vector sin-hash độc lập** ✔ khớp chính xác |
| Norm vector trung bình corpus | — | — | corpus-mean norm = **0.5566** (ngưỡng ngẫu nhiên 1/√N = 0.0196 ⇒ **có hướng ngữ nghĩa dùng chung**) |

### 3.3 Thử tái tạo bit-exact bằng thuật toán hash

Với 5 dòng nhóm hash, tái tạo bằng `HashEmbeddingBackend` (công thức y hệt `HashEmbeddingBackend.ts:15-34`) cho các công thức text khác nhau:

| Dòng | `summary + ' ' + content` | `content` only | `summary` only |
|---|---|---|---|
| 614575 | cosine 0.7309 | 0.7443 | 0.7415 |
| 610596 | 0.7669 | 0.7463 | 0.7672 |
| 617560 | 0.7505 | 0.7509 | 0.7474 |
| 616039 | 0.7174 | 0.7583 | 0.7474 |
| 610674 | 0.7498 | 0.7254 | 0.7547 |

**Không** tái tạo được bit-exact (maxAbsDiff ≈ 0,08) ⇒ text đã băm lúc ingest **khác** text hiện tại trong DB (nội dung file đã đổi, hoặc recipe khác). **NHƯNG** cosine giữa vector tái tạo và vector lưu là **0,72–0,77 ≈ đúng E[cos] = 0,75** giữa hai vector hash **độc lập** ⇒ xác nhận chúng **cùng không gian hash**, khác không gian ONNX (nhóm ONNX: 0,5129).

---

## 4. Kết luận

| Nhóm | Số dòng | Không gian vector | Hành động migrate |
|---|---|---|---|
| **ONNX** (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`, 384-dim, L2) | **2.010** | không gian ngữ nghĩa | **migrate** vào cột `vector(384)`, `backend_kind='onnx'`, `needs_reindex=false` |
| **hash** (`sin-hash-fallback`) | **581** | không gian giả (pseudo), **KHÔNG so sánh được** với ONNX | `backend_kind='hash'`, `needs_reindex=true`, **loại khỏi kết quả ANN**; phải **re-embed bằng ONNX** mới dùng được |

⇒ **Kết luận "2.591/2.591 migratable, 0 skipped" SAI** (suy ra từ mẫu 400 dòng không đại diện — mẫu rơi toàn vào nhóm ONNX).
⇒ **Tác hại nếu implement nguyên TDD:** 581 vector hash sẽ bị ghi vào cùng không gian ONNX mà vẫn bị gắn `backend_kind='onnx'` ⇒ **đầu độc ANN index** ⇒ recall@10/p95 đo ra vô nghĩa, vi phạm AC-A.7 (vector sai model phải bị skip kèm log).
⇒ **Điểm tốt:** *hàm verdict* trong TDD §4.6.2 (kiểm tra `hasNegativeComponent` ⇒ skip) là **đúng** ⇒ nếu DEV implement đúng hàm này thì 581 dòng sẽ bị skip tự động. Sai chỗ là **kết luận đo** và **kỳ vọng AC-A.1**.

---

## 5. Ảnh hưởng lên AC (cần sửa TDD)

| AC | Vấn đề | Yêu cầu sửa |
|---|---|---|
| **AC-A.1** | *"Sau migrate, `knowledge_vectors` có ít nhất 2.591 dòng hợp lệ"* | Phải phân biệt: **2.591 dòng có provenance đầy đủ** (model + dimensions + content_hash + backend_kind + needs_reindex) trong đó **2.010 searchable** (ONNX) và **581 `needs_reindex=true`** (hash, bị loại khỏi ANN). Để đạt "2.591 dòng **hợp lệ & searchable**" cần **một pass re-embed ONNX cho 581 dòng**. |
| **AC-A.2** | *"drain 244 task VECTOR_EMBEDDING"* | ⚠️ 581 dòng hash có task `VECTOR_EMBEDDING` **COMPLETED** (2.591 completed = đúng số vector) ⇒ **drain 244 KHÔNG phủ 581** ⇒ cần đường `mark-stale → re-enqueue` riêng cho 581 (TDD đã có `--mark-stale`; phải nêu rõ phạm vi). |
| **AC-A.7** | "vector sai model bị skip kèm log" | Phải nêu rõ: 581 dòng là **skip có chủ đích** (không phải lỗi) + cần cơ chế **re-embed** để chúng trở lại hợp lệ. |
| **AC-A.5** (recall@10) | đo trên corpus ANN | corpus ANN phải **chỉ gồm 2.010 ONNX** (hoặc 2.591 sau re-embed) — nếu lẫn hash thì số đo vô nghĩa. |

---

## 6. Việc cần làm (SA)

1. Sửa **§4.6.1**: bảng "đo" phải nêu **toàn bộ 2.591 dòng**: 2.010 ONNX / 581 hash (22,4%), kèm bằng chứng trong tài liệu này (đường dẫn + số liệu).
2. Sửa **§4.6.2 / kết luận**: bỏ "2.591/2.591 → 0 skipped"; thay bằng "2.010 migratable (ONNX) + 581 skip (hash signature, cần re-embed)".
3. Sửa **AC Traceability §15** cho AC-A.1 / A.2 / A.5 / A.7 theo mục 5.
4. Bổ sung **đường re-embed cho 581 dòng**: sau migrate, chạy `--mark-stale` (hoặc tương đương) để gắn `needs_reindex=true` + `backend_kind='hash'`, **re-enqueue** `VECTOR_EMBEDDING` cho các entry đó, rồi drain lại để có 2.591 dòng **cùng một không gian ONNX**. Nêu rõ: re-embed dùng ONNX **thật** (không giả lập), thứ tự chạy trên UAT trước, và chi phí (581 lần inference).
5. Cập nhật **§9.3 benchmark**: corpus ANN phải đồng nhất không gian; nêu rõ corpus nào dùng cho p95/recall (2.010 thật + seed synthetic ONNX, **không** dùng vector hash).

---

## 7. Bằng chứng gốc (SM)

- Script (ngoài repo): `C:\Users\ASUS\AppData\Local\Temp\opencode\legacy-vector-provenance-check.cjs`, `legacy-vector-anisotropy-check.cjs`, `legacy-vector-group-stats.cjs`, `legacy-vector-hash-reproduce.cjs`
- Đọc trên `sa4e_db_uat` (read-only `SELECT`), `pg` driver ở `node_modules/pg` (root).
- TDD liên quan: `documents/SA4E-467/TDD.md` §4.6 (dòng 552–616), §15 (1825–1849).
- **Không** ghi DB. **Không** bump version. **Không** push/tag/merge/publish.
