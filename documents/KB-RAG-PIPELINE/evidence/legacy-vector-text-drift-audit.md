# Audit #2: **text drift** + **lịch sử công thức embed** trong 2.010 vector ONNX

**Ngày:** 2026-12-16 ~15:40 · **Người thực hiện:** SM (kiểm chứng độc lập) · **Phạm vi:** xác minh tính **đúng đắn** của phần "2.010 hợp lệ" trong TDD `SA4E-467` sau khi SA đã sửa provenance (§4.6).
**Kết quả:** ⚠️ **Tách không gian vector ĐÚNG (xác nhận bằng test độc lập)** — nhưng phát hiện **2 vấn đề mới** cần TDD đính chính:
**(1) ~41 % dòng ONNX đã drift khỏi text hiện tại** · **(2) tồn tại ≥ 2 công thức embed lịch sử** ⇒ ý nghĩa của `content_hash` trong TDD §4.6.3 phải được định nghĩa lại.

> **Không chặn implement.** Tách 2.010 / 581 vẫn đúng tuyệt đối (xác nhận bằng test thứ 2 độc lập với text). Đây là **đính chính độ chính xác của provenance + một metric mới**, không phải lỗi kiến trúc.

---

## 1. Bối cảnh

Audit #1 (`legacy-vector-provenance-audit.md`) phát hiện SA suy ra "2.591/2.591 migratable" từ **mẫu 400 dòng** ⇒ thực tế **2.010 ONNX + 581 `sin-hash-fallback`**. SA đã sửa TDD (commit `3589cb2a`) và SM đã **chốt Q-6**: AC-A.1 = "2.591 dòng có provenance đầy đủ", AC-A.1b = "2.591 searchable sau pass re-embed ONNX".

Câu hỏi audit #2: **2.010 dòng "ONNX" có thực sự là vector ONNX của model hiện tại, và còn mô tả đúng nội dung hiện tại không?**

---

## 2. Phương pháp (read-only trên `sa4e_db_uat`, không ghi DB)

3 script đặt **ngoài repo** (`C:\Users\ASUS\AppData\Local\Temp\opencode\`):

| Script | Việc |
|---|---|
| `reembed-feasibility-check.mjs` | nạp ONNX backend thật (từ `backend/dist` — **đúng code production**), đo latency, so cosine fresh-vs-stored |
| `vector-space-vs-text-drift-check.mjs` | **Test 1**: kiểm tra thành viên không gian **không dùng text** · **Test 2**: đo drift |
| `vector-drift-recipe-split.mjs` | đo drift + phân định công thức trên **mẫu 150 dòng phân tầng theo id** |
| `borderline-onnx-rows.mjs` | soi 5 dòng ONNX "biên" gần nhóm hash nhất |

**ONNX thật, không giả lập**: `@huggingface/transformers` + `onnxruntime-node` (ở `node_modules` root) · model `Xenova/paraphrase-multilingual-MiniLM-L12-v2` · `dtype=q8`, `device=cpu` · cache `backend/.code-intel/models-cache/Xenova/paraphrase-multilingual-MiniLM-L12-v2/onnx/model_quantized.onnx` (**118.308.126 byte**) · `mean pooling + L2 normalize` — **đúng** `OnnxEmbeddingBackend.ts:56-58`.

---

## 3. Kết quả 1 — **Test không phụ thuộc text: tách không gian XÁC NHẬN (không chồng lấn)**

**Phương pháp:** dựng vector trung bình của 2.010 dòng ONNX ⇒ đo `cosine(row, mean_onnx)` cho **toàn bộ 2.591 dòng**. Vector ONNX thật có **hướng ngữ nghĩa chung** ⇒ cosine dương rõ; vector hash **trực giao** với hướng đó ⇒ cosine ≈ 0. **Test này không dùng text ⇒ không bị ảnh hưởng bởi drift.**

| Chỉ số | **Nhóm ONNX (2.010)** | **Nhóm hash (581)** |
|---|---|---|
| mean | **0,6712** | **0,0035** |
| p05 | 0,3470 | −0,0375 |
| p50 | 0,7518 | 0,0047 |
| p95 | 0,8521 | 0,0371 |
| min | **0,1395** | −0,0657 |
| max | 0,9260 | **0,0918** |
| Bucket `< 0,20` | **5** | **581 (100 %)** |
| Bucket `≥ 0,60` | 1.323 | 0 |

⇒ **khoảng cách không chồng lấn**: `min(ONNX) = 0,1395 > max(hash) = 0,0918` ⇒ **gap 0,0477**, 2 phân lớp **hoàn toàn tách biệt**.

**⇒ Kết luận #1 của audit (2.010 / 581) được XÁC NHẬN bằng phương pháp thứ 2 độc lập.** Hàm verdict §4.6.2 (discriminator `hasNegativeComponent`) của SA là **đúng**.

**5 dòng biên** (`cos < 0,20`): `601109` (411 ký tự, báo cáo security), `102366` (`"test"`/`"test"`, 8 ký tự), `588564`, `588565`, `594816` — đều là **vector ONNX thật** (mixed-sign, L2 = 1) chỉ là **text rất ngắn / nội dung đặc thù** ⇒ embedding có ít khối lượng theo hướng ngữ nghĩa chung. **KHÔNG được skip** (skip chúng sẽ mất 5 dòng hợp lệ mà không có lý do kỹ thuật).

---

## 4. Kết quả 2 — 🚨 **TEXT DRIFT**: ~41 % dòng ONNX không còn mô tả text hiện tại

**Mẫu:** 150 dòng ONNX, chọn **phân tầng theo id** (deterministic, `floor(i * 2010 / 150)`) — đại diện toàn bộ dải id, không còn lỗi "mẫu 400 rơi toàn vào một nhóm".

**Recipe A** = công thức production hiện tại: `` `${summary} ${content}`.slice(0, 4000) `` (`crud-ingest.ts:87`)

| Chỉ số (cosine fresh-ONNX vs vector đã lưu) | **Recipe A** | Recipe B (`content` only) | Recipe D (`content` không cắt) |
|---|---|---|---|
| mean | **0,8561** | 0,8646 | 0,8646 (= B) |
| p10 | 0,5006 | 0,4285 | — |
| p50 | **0,9912** | 0,9550 | — |
| p90 | 0,9991 | 0,9858 | — |
| min | 0,0658 | 0,0842 | — |
| max | 1,0000 | 0,9963 | — |
| **≥ 0,95 (còn "tươi")** | **88/150 = 58,7 %** | 90/150 = 60,0 % | — |
| **< 0,95 (đã drift)** | **62/150 = 41,3 %** | 60/150 = 40,0 % | — |
| trong đó `< 0,50` | 15/150 = 10,0 % | 19/150 | — |
| `0,50–0,80` | 25/150 | 7/150 | — |
| `0,80–0,95` | 22/150 | 34/150 | — |

⇒ **58,7 %** dòng ONNX vẫn khớp ≥ 0,95 với text hiện tại; **41,3 %** đã **drift** (vector mô tả **phiên bản cũ** của nội dung — file nguồn đã bị sửa sau ngày ingest, khoảng cách 2026-08-15 → 2026-12-16 ≈ 4 tháng).

**Recipe D = Recipe B** ⇒ việc cắt 4.000 ký tự **không có tác dụng** (tokenizer cắt ở 512 token ⇒ `summary+content` và `content` dài hơn đều bị cắt như nhau). Điều này **xác nhận** phần "4.000-char slice vs full text không phân biệt được" trong TDD §4.6.1.

---

## 5. Kết quả 3 — 🚨 **Tồn tại ≥ 2 công thức embed lịch sử**

Phân định công thức trên mẫu 150 dòng (A thắng nếu `cosA ≥ 0,95`; B thắng nếu `cosB ≥ 0,95` mà `cosA < 0,95`; tie nếu `|cosA − cosB| < 0,02`; không khớp nếu cả hai `< 0,95` và lệch nhau):

| Kết quả | Số dòng | Tỉ lệ | Ý nghĩa |
|---|---|---|---|
| **Recipe A** thắng (`summary + ' ' + content`) | 88 | **58,7 %** | đúng công thức production hiện tại |
| **Recipe B** thắng (`content` only) | 21 | **14,0 %** | ⇒ **tồn tại công thức lịch sử thứ 2** |
| Tie (A ≈ B) | 6 | 4,0 % | text ngắn ⇒ 2 công thức gần như tương đương |
| **Không khớp công thức nào** | 35 | **23,3 %** | text đã đổi nhiều kể từ lúc ingest (hoặc công thức thứ 3) |

**Ví dụ rõ ràng** (A thấp, B cao ⇒ từng được embed bằng `content` only):

| id | source | cosA | cosB |
|---|---|---|---|
| 592716 | `documents/SA4E-14/STP.md` | 0,514 | **0,971** |
| 599487 | `documents/SA4E-77/STP.md` | 0,673 | **0,988** |
| 594739 | `documents/SA4E-30/RUN-LOG.md` | 0,700 | **0,985** |
| 592044→`594854` | `documents/SA4E-34/BRD.md` | 0,820 | **0,981** |
| 596710 | `documents/SA4E-47/BRD.md` | 0,834 | **0,984** |
| 591186 | `documents/SA4E-110/SECURITY-REVIEW.md` | 0,783 | **0,952** |
| 539703 | `pega-schema/Rule-Application` | 0,878 | **0,954** |

**⇒ `content_hash` theo TDD §4.6.3 Branch A (sha256 của `` `${summary} ${content}`.slice(0,4000) ``) KHÔNG phải hash của text đã sinh ra vector** — với ít nhất 14 % dòng, text đã sinh vector là `content` only; với 23,3 % dòng, text đã sinh vector **không còn là text hiện tại**.

---

## 6. Kết quả 4 — **F-1 (ONNX không khả dụng) ĐÃ ĐƯỢC LOẠI BỎ** + latency thật

| Hạng mục | Giá trị đo được |
|---|---|
| ONNX backend nạp được? | ✅ **CÓ** — cache-first, **không cần network** |
| Model trong cache | `model_quantized.onnx` **118.308.126 byte** + `tokenizer.json` 17.082.913 byte |
| Cold load (nạp model + embed đầu tiên) | **1.569 ms** / **1.824 ms** (2 lần đo) |
| Warm latency | **35,6 ms/embed** (mẫu 150) · **42,2 ms/embed** (mẫu 26) · **57,9 ms/embed** (mẫu 30, text dài hơn) |
| **Dự đoán cho 581 dòng (tuần tự, CPU)** | **≈ 21 – 34 s** (ước lượng của SA trong TDD §4.6.5 là "30 – 90 s" ⇒ **nằm trong khoảng, hơi lạc quan**) |
| Model id | `Xenova/paraphrase-multilingual-MiniLM-L12-v2`, `dtype=q8`, `device=cpu` — **khớp** `cfg.embeddingModelId` |
| Kiểm tra F-1 | **KHÔNG kích hoạt** — model nạp được ⇒ pass re-embed chạy được |

---

## 7. Ảnh hưởng lên TDD `SA4E-467` (cần SA sửa)

| # | Vị trí | Vấn đề | Yêu cầu sửa |
|---|---|---|---|
| **S-1** | §4.6.1 kết luận | *"2.010 rows … produced from `summary + ' ' + content`"* — **chỉ đúng với 58,7 %**; 14 % dùng `content` only; 23,3 % không khớp công thức nào | Sửa thành: *"2.010 rows là vector ONNX **đúng model** (xác nhận bằng test không phụ thuộc text: cosine tới hướng trung bình ONNX min 0,1395 > max nhóm hash 0,0918, **không chồng lấn**). Công thức text đã dùng lúc ingest **không thống nhất**: đo trên mẫu 150 dòng → recipe A 58,7 %, recipe B (`content` only) 14,0 %, không khớp 23,3 %."* |
| **S-2** | §4.6.3 Branch A (`content_hash`) | `content_hash` = sha256 của **text hiện tại** (recipe A) — nhưng đây **KHÔNG** phải hash của text đã sinh ra vector | Định nghĩa lại **ngữ nghĩa**: `content_hash` = **khoá re-index / dedupe của text hiện tại** (identity key), **KHÔNG** phải bằng chứng vector↔text tương ứng. Thêm câu cảnh báo cho DEV: đừng dùng `content_hash` làm bằng chứng provenance của vector. |
| **S-3** | §4.6.4 (re-index policy) | Chưa có hàng nào cho **drift** (đúng không gian, sai text) | Thêm hàng: *"dòng đúng không gian nhưng text đã drift ⇒ `needs_reindex` vẫn `false` (đúng không gian ⇒ **an toàn cho ANN**), nhưng được đếm ở metric `legacy_text_drift`; tái tạo vector là việc của pass re-embed riêng, không thuộc AC-A.1"* |
| **S-4** | §10.2 (metrics) / §6.1 | Chưa có metric đo drift | Thêm metric **`legacy_text_drift_rate`** (hoặc `drifted_text_vectors`) = tỉ lệ dòng đã migrate mà `cosine(vector_đã_lưu, re-embed_recipe_A) < 0,95`. **Đo được trên TOÀN BỘ 2.010 dòng** (chi phí ≈ 2.010 × 40 ms ≈ **80 s** — rẻ, không cần lấy mẫu ⇒ báo cáo **số chính xác**, không phải ước lượng trên mẫu). Gate: **KHÔNG** chặn AC-A.4/A.5 (xem S-5). |
| **S-5** | §9.3 (benchmark) | Chưa nói rõ drift có làm hỏng phép đo recall@10 không | Nêu rõ: **recall@10 so ANN với exact-scan trên CÙNG corpus** ⇒ drift ảnh hưởng **cả hai** vế như nhau ⇒ **không làm sai phép đo**. Drift ảnh hưởng **chất lượng ngữ nghĩa từng dòng**, không ảnh hưởng **tính đúng của ANN**. ⇒ G-1…G-4 (đồng nhất **không gian**) là đủ; **không** thêm gate về drift. |
| **S-6** | §15 AC-A.1 | *"carrying the model, the dimensions and a content hash"* — chưa nói `content_hash` là hash của **text hiện tại** | Thêm 1 câu: *"`content_hash` = sha256 của **text hiện tại** của entry (recipe A) — là khoá re-index/dedupe, không phải bằng chứng rằng vector được sinh từ đúng text đó (lịch sử ingest dùng ≥ 2 công thức và 41,3 % dòng đã drift)"* |
| **S-7** | §4.6.5 (pass re-embed 581) | Chưa nói rõ **công thức** của pass re-embed | Chốt: pass re-embed dùng **recipe A** (`` `${summary} ${content}`.slice(0,4000) ``) — đúng công thức `crud-ingest.ts:87` mà path sản xuất hiện tại dùng ⇒ corpus sau pass **đồng nhất công thức** cho phần được re-embed. Ghi rõ: sau pass, corpus có **2 công thức lịch sử** cùng tồn tại (mọi vector đều cùng **model/không gian**, khác nhau ở **text nguồn**) — điều này **không** làm hỏng ANN. |
| **S-8** | §14.3 / §15 (AC mới) | Chưa có tiêu chí cho drift | Thêm **AC-A.1c (theo đề xuất của SA)**: *"`legacy_text_drift_rate` được **đo và báo cáo** trên toàn bộ 2.010 dòng đã migrate (ngưỡng đề xuất: **≤ 50 %**, giá trị đo được hiện tại **≈ 41 %**) + danh sách metric trong `/kb/vector/stats`"* — **tiêu chí BÁO CÁO, KHÔNG chặn** (drift là hệ quả lịch sử 4 tháng, không phải lỗi migration). |

### Quyết định của SM (để SA viết vào TDD)

1. **Tách 2.010 / 581 giữ nguyên** — đã xác nhận bằng 2 phương pháp độc lập.
2. **Hàm verdict §4.6.2 giữ nguyên** — **KHÔNG** thêm điều kiện "cosine-to-mean ≥ X" vào verdict (5 dòng biên hợp lệ sẽ bị skip oan). Test không phụ thuộc text chỉ dùng để **kiểm chứng** kết luận, **không** trở thành tiêu chí runtime.
3. **`content_hash` = khoá re-index/dedupe của text hiện tại** — định nghĩa lại ngữ nghĩa, không thêm cột mới.
4. **Drift = metric được đo & báo cáo, KHÔNG phải gate chặn** (không chặn AC-A.1/A.4/A.5) — vì ANN cần đồng nhất **không gian** (đã đạt), không cần đồng nhất **text**.
5. **KHÔNG re-embed 2.010 trong ticket 467** — nó là **thay đổi ngữ nghĩa** của corpus, không phải "migration"; đề xuất mở ticket re-index riêng. (Chi phí nếu làm: 2.010 × 40 ms ≈ **80 s** — rẻ, nhưng **ngoài scope AC-A.1** và làm thay đổi nội dung index.)
6. **Pass re-embed 581 dùng recipe A** — chốt trong §4.6.5.
7. **F-1 đã loại bỏ** — ONNX nạp được từ cache cục bộ, **không cần network**; latency thật 35,6–57,9 ms/embed ⇒ 581 dòng ≈ 21–34 s. Cập nhật U-15 (ước lượng của SA) bằng **số đo của SM**.

---

## 8. Bằng chứng gốc (SM)

- Script (ngoài repo): `reembed-feasibility-check.mjs` · `vector-space-vs-text-drift-check.mjs` · `vector-drift-recipe-split.mjs` · `borderline-onnx-rows.mjs`
- Đọc trên `sa4e_db_uat` (**chỉ `SELECT`**) · driver `pg` ở `node_modules` root
- ONNX: `backend/dist/engine/parsers/embedding/OnnxEmbeddingBackend.js` (bản **compiled** của production) + cache `backend/.code-intel/models-cache/`
- TDD liên quan: `documents/SA4E-467/TDD.md` §4.6.1 (dòng 561–600) · §4.6.3 (639–673) · §4.6.4 (675–684) · §4.6.5 (686–741) · §9.3 (1540–1575) · §10.2 · §12.5 (1823–1846) · §15 (2051–2071)
- **Không** ghi DB. **Không** bump version. **Không** push/tag/merge/publish. **Không** đụng WIP phiên khác.
