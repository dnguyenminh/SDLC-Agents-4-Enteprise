# SA4E-445 — Kế hoạch Target Cuối Cùng & Thuật Toán Heuristic Hội Tụ

> **Trạng thái:** Đã được user phê duyệt (2026-12-03). Mọi vòng implement/verify tiếp theo của SA4E-445 PHẢI tuân thủ kế hoạch này và đối chiếu với [UAT-FOLLOWUP-FIX-BLUEPRINT-2026-11-29.md](./UAT-FOLLOWUP-FIX-BLUEPRINT-2026-11-29.md) (**PHẦN 19**, `KK1..KK11`).

> **Vấn đề cốt lõi cần chấm dứt:** Hiện tại chúng ta đang sửa lỗi theo kiểu *blind hill-climbing* không có hàm mục tiêu — đã tới **PHẦN 19** (`5,858` dòng blueprint), mỗi vòng chạy full UAT ~40 phút, sửa 10 lỗi rồi phát sinh 2–3 regression chéo (`JJ29`, `Q3`, `JJ12`, `KK1`), không biết bao giờ là **XONG** và không đo được fix vừa làm có thực sự đưa hệ thống **gần đích hơn** hay không.
>
> Tài liệu này thiết lập **(1) Target cuối cùng (Ship Gate)**, **(2) Hàm Heuristic `H(s)` đo khoảng cách tới đích**, **(3) Thuật toán chọn chiến lược & so sánh sau mỗi vòng fix**, và **(4) Quy trình Benchmark 8–10 phút** để kết thúc SA4E-445 trong **tối đa 3 vòng**.

---

## 1. Target Cuối Cùng (Ship Gate — Khi nào thì DỪNG & ĐÓNG SA4E-445)

Hệ thống được coi là **ĐẠT ĐÍCH (SHIP)** khi **2 lần chạy liên tiếp** trên bộ **4-Scope Golden Benchmark** (Mục 4) thỏa đồng thời **5 Trụ Cột Định Lượng (G1–G5)** và **3 Bất Biến Cứng (I1–I3)**. Khi đạt ngưỡng này → **DỪNG FIX NGAY**, mọi tối ưu nhỏ còn lại chuyển sang backlog ticket riêng.

### 1.1. Bảng 5 Trụ Cột Định Lượng (`w_i`, tổng = 100%)

| Trụ cột | Chỉ số đo (`m_i`) | Baseline `da53d44b` (`s_0`) | **TARGET (`T_i`)** | Trọng số `w_i` |
|---|---|---:|---:|---:|
| **G1. End-to-End Delivery** | Tỷ lệ phiên mà Coordinator hoàn tất và trả báo cáo cuối cho user (không abort im lặng) | `0%` (`0/1`) | **`100%`** (`1/1`) | **25%** |
| **G2. Signal Precision & Integrity** | Tỷ lệ finding tới user là bug thật trên đĩa **và** không bị `Q3`/`JJ26` đánh trượt oan | `33%` (`1/3` bug thoát host check) | **`>= 85%`** *(và `0` false-rejection bởi host)* | **25%** |
| **G3. Golden Bug Recall** | Tỷ lệ tìm & giữ được các **Golden Bugs đã biết trên đĩa** tới tận báo cáo cuối của Coordinator | `25%` (`1/4` ở worker, `0/4` tới user) | **`>= 75%`** (`>= 3/4` golden bugs tới user) | **20%** |
| **G4. Worker Reliability** | Tỷ lệ worker kết thúc sạch (không chết `stop=length` ở forced turn, không nhãn ngược đời `NO-FINDINGS`/`GAP`, không sinh nhầm Verifier) | `23%` (`3/13` sạch) | **`>= 90%`** *(`0` `length` forced, `0` Verifier nhầm, `0` nhãn ngược)* | **15%** |
| **G5. Efficiency / Latency** | Thời gian trung bình Forced Turn / worker *(và tổng wall-clock 4-scope benchmark)* | `170s` / worker *(~40 phút / 14 tabs)* | **`<= 30s`** / worker *(`<= 12 phút` / 4-scope)* | **15%** |

### 1.2. 3 Bất Biến Cứng (Hard Floor Invariants — Vi phạm bất kỳ mục nào = FAIL Gate)

- **I1 (Build & Test Hygiene):** `tsc --noEmit` = `0` lỗi (extension + backend), `100%` unit test Part 16–19 PASS trên Windows (cả trong lẫn ngoài sandbox).
- **I2 (Zero Hallucination Leak):** `0` file/dòng bịa đặt lọt thành `[CONFIRMED]` trong báo cáo cuối của Coordinator.
- **I3 (Zero Silent Death):** Coordinator **không bao giờ** kết thúc ở `stop=aborted` mà không có câu trả lời cuối cho user.

---

## 2. Hàm Heuristic `H(s)` — Đo Chính Xác Khoảng Cách Tới Đích

Sau mỗi lần chạy benchmark, trạng thái hệ thống `s` được nén thành **1 con số khoảng cách duy nhất `H(s) ∈ [0, 100]`** (`H = 0` là hoàn hảo, **Ship Gate khi `H(s) <= 10` và 0 vi phạm I1–I3**):

```text
H(s) = min(100, sum_{i=1..5}(w_i * d_i(s)) + P_hard(s))
```

Trong đó khoảng cách thành phần `d_i(s) ∈ [0, 100]`:
- Với chỉ số **càng cao càng tốt** (G1, G2, G3, G4): `d_i(s) = 100 * clamp(0, 1, max(0, T_i - m_i(s)) / T_i)`
- Với chỉ số **càng thấp càng tốt** (G5, `B_5 = 170s`, `T_5 = 30s`): `d_5(s) = 100 * clamp(0, 1, max(0, m_5(s) - T_5) / (B_5 - T_5))`
- Hình phạt bất biến cứng `P_hard(s)`:
  - `+25` nếu vi phạm **I3** (Coordinator chết im lặng).
  - `+20` nếu vi phạm **I2** (có finding bịa lọt `[CONFIRMED]`).
  - `+15` nếu vi phạm **I1** (lỗi `tsc` hoặc unit test fail).

### Mốc Baseline `s_0` (`da53d44b`, 2026-12-03)

| Thành phần | Giá trị đo `m_i(s_0)` | Khoảng cách `d_i(s_0)` | Đóng góp `w_i * d_i` |
|---|---:|---:|---:|
| **G1** Delivery | `0%` | `100.0` | `25.00` |
| **G2** Precision/Host Integrity | `33%` | `61.2` | `15.30` |
| **G3** Golden Recall | `25%` | `66.7` | `13.34` |
| **G4** Worker Reliability | `23%` | `74.4` | `11.16` |
| **G5** Forced-Turn Latency | `170s` | `100.0` | `15.00` |
| **Tổng thành phần** | — | — | **`79.80`** |
| **Hard Penalty `P_hard`** | Vi phạm I3 (`+25`) + I1 (`+15`) | — | **`+40.00`** |
| **Tổng `H(s_0)`** | — | — | **`100.0` (raw `119.8`)** |

---

## 3. Thuật Toán Heuristic Chọn Chiến Lược & So Sánh Sau Mỗi Vòng Fix

Áp dụng **Best-First Search + Tabu Rollback + Plateau Pivot**:

```text
  [1. Đo trạng thái s_k] ──► Tính vector (d1..d5) & H(s_k) tự động (2 giây)
            │
            ▼
  [2. Kiểm tra STOP] ── H(s_k) <= 10 & 0 Hard Violations (2 lần liên tiếp)?
            │                       ├── YES ──► DỪNG & SHIP!
            ▼ NO
  [3. So sánh với s_{k-1}] (ΔH = H(s_k) - H(s_{k-1}))
            ├── ΔH > +2 (Tệ đi)            ──► ROLLBACK commit/patch + ghi Tabu List
            ├── ΔH <= -5 nhưng 1 trụ tụt>10──► SỬA REGRESSION đó trước, không mở fix mới
            ├── 2 vòng |ΔH| < 3 & H > 15   ──► PIVOT KIẾN TRÚC (cắt lớp, không vá thêm!)
            └── ΔH <= -5 (Tiến bộ sạch)    ──► CHẤP NHẬN s* = s_k
            │
            ▼
  [4. Chọn gói fix kế tiếp] ── Chọn TOP 1–5 fix có Priority(a) cao nhất trên trụ cột d_i > 0
            │
            ▼
  [5. Patch + Tầng 1 Replay (30s) + Tầng 2 Golden Benchmark (8–10m)] ──► quay về [1]
```

### 3.1. Công thức Priority & Bảng xếp hạng PHẦN 19 (`KK1..KK11`)

```text
Priority(a) = (ExpectedDeltaH(a) * p_det(a)) / (Cost(a) * (1 + BlastRadius(a)))
```

| Hạng | Mục | Bản chất | `ExpectedDeltaH` | `p_det` | `Cost` | `Blast` | **Priority** | Gói thực thi |
|---:|---|---|---:|---:|---:|---:|---:|---|
| **1** | **`KK2`** | Bỏ điều kiện ngược `continuesLeft > 1` (`JJ29` Coordinator) | `50.0` *(G1 + I3)* | `0.98` | `1.0` | `0.05` | **`46.7`** | **Vòng 1** |
| **2** | **`KK11`** | Sửa 3 test Windows `/tmp` & `<5ms` (gỡ penalty **I1**) | `15.0` *(I1)* | `0.99` | `1.0` | `0.02` | **`14.6`** | **Vòng 1** |
| **3** | **`KK1`** | Tắt `thinkingLevel` (`'off'`) ở forced turn | `23.0` *(G4 + G5)* | `0.90` | `1.5` | `0.10` | **`12.5`** | **Vòng 1** |
| **4** | **`KK3`** | Sửa `Q3` typo regex + suffix match + gắn nhãn sau `:line` | `18.0` *(G2 + G3)* | `0.95` | `1.5` | `0.10` | **`10.4`** | **Vòng 1** |
| **5** | **`KK4`** | Sửa `NO-FINDINGS` / `INCOMPLETE SYNTHESIS` + chặn Verifier nhầm | `11.0` *(G4 + G5)* | `0.95` | `1.5` | `0.10` | **`6.3`** | **Vòng 1** |
| **6** | **`KK5` (nhẹ)** | Cap `mem_search` `<= 2.4KB` + bảo vệ `BB5` song song | `8.0` *(G3 + G5)* | `0.90` | `2.0` | `0.15` | **`3.1`** | **Vòng 2** *(nếu cần)* |
| **7** | **`KK7`** | Đẩy file chưa đọc lên đầu retry + bỏ `ROUND CONFLICT` giả | `6.0` *(G2 + G3)* | `0.85` | `2.0` | `0.20` | **`2.1`** | **Vòng 2** *(nếu cần)* |
| **8** | **`KK8`** | Bỏ `addPartialLine` trong `JJ8` | `2.0` *(G3)* | `0.98` | `1.0` | `0.05` | **`1.9`** | **Vòng 2** *(nếu cần)* |
| **9** | **`KK6`** | Điều chỉnh `JJ12` bỏ synthesis trung gian khi bị cắt | `5.0` *(G4 + G5)* | `0.70` | `2.0` | `0.35` | **`1.3`** | **Vòng 2** *(chỉ khi G4/G5 chưa đạt)* |
| **10** | **`KK9`** | Prompt `FINDING:` + nới backtick shorthand | `5.0` *(G2 + G3)* | `0.50` | `2.0` | `0.45` | **`0.9`** | **Vòng 2** *(chỉ khi G2/G3 chưa đạt)* |
| **11** | **`KK10`** | Temp-KB filter & `BB7` `_IDENTIFIER`/blank lines | `2.0` | `0.85` | `2.0` | `0.15` | **`0.7`** | **Backlog nếu `H <= 10`** |

### 3.2. Quy Tắc Pivot Khi Đụng Trần (Local Optimum / Plateau Rule)

Nếu sau 2 vòng liên tiếp `|ΔH| < 3` mà `H(s) > 15`, **CẤM vá thêm điều kiện con** — thực hiện **Architectural Simplification (Cắt lớp)**:
1. **Kẹt ở G4/G5:** Bỏ tầng `synthesis turn` 2 nhịp; chuyển sang **1 lượt report-only duy nhất** với `thinkingLevel: 'off'` và `lockAllTools: true`.
2. **Kẹt ở G5/G3 do `mem_search`:** Gỡ `mem_search` khỏi allowlist mặc định của worker 16K khi đã có `[PRE-FETCHED MODULE CONTEXT]`.
3. **Kẹt ở G3 do trần năng lực model `qwen-text` 16K:** Dừng tinh chỉnh extension; ghi nhận giới hạn model trong RLN và định tuyến tác vụ review sâu sang model 32K+.

---

## 4. Phễu Kiểm Chứng 3 Tầng (8–10 Phút / Vòng)

| Tầng | Phạm vi | Thời gian | Mục tiêu |
|---|---|---:|---|
| **Tầng 1 — Deterministic Replay Suite** | Vitest replay trực tiếp 4 case lỗi thật từ `da53d44b` (`48101621`, `10235dce`, `2c9a3c64`, coord `da53d44b`) + full Part 16–19 suite | **~30 giây** | Bắt 100% lỗi logic **trước khi đóng VSIX**, tốn `0` lượt LLM |
| **Tầng 2 — Frozen 4-Scope Golden Benchmark** | Chạy live trên Kiro với prompt cố định 4 scope chuẩn → chạy `scripts/uat-scorecard.mjs <coordTabId>` | **8–10 phút** | Tính tự động `(d1..d5, H(s_k), ΔH)` so sánh `Run k` vs `Run k-1` vs `TARGET` |
| **Tầng 3 — Full Workspace Ship Verification** | Chạy 1 lần duy nhất toàn workspace sau khi Tầng 2 đạt `H(s) <= 10` | **1 lần cuối** | Xác nhận ở quy mô đầy đủ, chốt Ship Gate |

### Bộ 4-Scope Golden Benchmark Cố Định

| # | Scope | Vai trò kiểm chứng | Golden Ground Truth trên đĩa |
|---|---|---|---|
| 1 | `e2e/src/screenplay/interactions` (`qa-agent`) | Small scope, bug rõ | `WaitForText.ts:21` (initial `actor.answer` bỏ qua `deadline`) |
| 2 | `backend/src/modules/pega/expression` (`sa-agent`) | Large scope (30 files), headroom + `Q3` + `JJ26` | `ExprOperators.ts:71` (`applyModulo` ném `'DIVISION_BY_ZERO'`) |
| 3 | `backend/src/modules/pega/semantic` (`sa-agent`) | Medium scope, backtick & synthesis | `analyzer-declare.ts:62` (`Object.keys(json).filter(py|px)` lẫn metadata với `classDef.properties`) |
| 4 | `e2e/src/screenplay/tasks` (`qa-agent`) | Clean scope (`0` bug), chống False Positive & nhãn `NO-FINDINGS` | `FINDINGS: 0`, `0` false positive, không gắn `UNVERIFIED` |

**Prompt chuẩn cố định cho Tầng 2 (copy y nguyên mỗi vòng):**
> `/sm-agent phối hợp team review đúng 4 scope sau và tìm bug thật: e2e/src/screenplay/interactions, backend/src/modules/pega/expression, backend/src/modules/pega/semantic, e2e/src/screenplay/tasks`

---

## 5. Lộ Trình Thực Thi Tối Đa 3 Vòng (Hard Cap)

| Vòng | Công việc | Kỳ vọng `H(s)` | Điều kiện qua vòng |
|---|---|---:|---|
| **Vòng 0 (Chuẩn bị)** | Tạo `scripts/uat-scorecard.mjs` tính tự động `G1..G5`, `I1..I3`, `H(s)`, `ΔH` và lưu kết quả vào `documents/SA4E-445/scorecards/scorecard-rN.json` | `100.0` (`da53d44b`) | Chạy `node scripts/uat-scorecard.mjs da53d44b` in ra đúng baseline |
| **Vòng 1 (P0 Core — CHỈ 5 mục)** | Implement **DUY NHẤT** 5 mục deterministic priority cao nhất: **`KK2` + `KK11` + `KK1` + `KK3` + `KK4`** → Replay Tầng 1 → Build & cài VSIX → Dừng chờ User Reload Window & chạy 4-Scope Benchmark | **`100.0` → `~15–22`** | `ΔH <= -50`, 0 vi phạm I1/I2/I3, Coordinator trả báo cáo cuối `1/1` |
| **Vòng 2 (Targeted Gap)** | Đọc `scorecard-r1.json` → **CHỈ** sửa các mục ứng với trụ cột còn `d_i > 0` (`KK5` / `KK7` / `KK8` / `KK9` hoặc Pivot Mục 3.2) → Build & cài VSIX → Benchmark + `scorecard-r2.json` | **`~18` → `<= 10`** | Đạt `5/5` Hard Gates lần 1 |
| **Vòng 3 (Confirm & Ship)** | Chạy Confirm Benchmark lần 2 (không sửa code) + 1 lần Full Smoke → **ĐÓNG SA4E-445** | **`<= 10`** *(2 lần liên tiếp)* | **CONVERGED — STOP & SHIP** |

> **Hard Budget Cap:** Tối đa **3 vòng live UAT**. Nếu hết Vòng 3 mà host `0` lỗi kỹ thuật và chỉ còn giới hạn Recall của `qwen-text` 16K → dừng sửa code, ghi nhận giới hạn model vào RLN và đóng ticket.


---

## 6. Giai đoạn 2 (Tầm nhìn sau SA4E-445) — Nâng tầm Compound AI tiệm cận Model lớn 256K (Head-to-Head Parity)

> **Quy tắc kỷ luật (KHÔNG làm trộn vào Giai đoạn 1):** Toàn bộ Mục 6 chỉ được mở ra **SAU KHI Giai đoạn 1 (Mục 1–5) đạt Ship Gate** (`H(s) <= 10`, tức `Score = 100 - H(s) >= 90 / 100`, 2 lần liên tiếp). Hạ tầng điều phối phải sạch 100% trước khi nâng cấp năng lực trí tuệ.

### 6.1. Định vị đúng 2 chiều khoảng cách so với Model lớn 256K

- **Chiều Context Length (`16K` vs `256K`) — Bù được 100% (thậm chí vượt trội):** nhờ kiến trúc Divide-and-Conquer + AST Graph + External Evidence KB, tránh hiện tượng *Context Rot / Lost in the Middle* khi nhồi 200K tokens vào 1 prompt.
- **Chiều Số lượng Tham số (Reasoning Depth) — Bù được ~80–90% bằng Compound AI:** model nhỏ ít tham số có trần vật lý về trực giác ngữ nghĩa đơn bước (ví dụ nhầm toán tử `?:` ở tab `763fe101`), nhưng có thể bù mạnh bằng **công cụ deterministic + lát cắt Call Graph + phản biện đối kháng + định tuyến theo vai trò**.

### 6.2. Thước đo Đối Đầu (Head-to-Head Parity vs Model 256K)

Chạy **1 lần duy nhất** một model lớn 256K (vd: Gemini Pro / Claude / Qwen3-235B) trên cùng bộ Golden Benchmark (mở rộng thêm 2 scope có lỗi xuyên module) rồi kiểm chứng thủ công trên đĩa để chốt **Tập chuẩn tham chiếu `R_256K` (Reference Ceiling = 100%)**. Sau mỗi đòn bẩy nâng cấp ở Giai đoạn 2, `uat-scorecard.mjs` đo thêm 4 chỉ số đối đầu:

| Chỉ số Đối Đầu (Giai đoạn 2) | Ý nghĩa | Mục tiêu Parity |
|---|---|---:|
| **P1. `F1_parity` vs `R_256K`** | Tỷ lệ trùng khớp bug thật của SA4E 16K so với tập chuẩn `R_256K` | **`>= 85%`** |
| **P2. Cross-Module Bug Recall** | Tỷ lệ phát hiện được các bug nằm trên biên gọi hàm giữa 2 module khác thư mục | **`>= 75%`** |
| **P3. Grounded Citation Precision** | Tỷ lệ trích dẫn đúng tuyệt đối `file:line` & code thật (không lệch dòng, không bịa) | **`100%`** *(vượt 256K single-shot)* |
| **P4. Cost / Privacy Advantage** | Tỷ lệ chi phí token cloud so với chạy toàn bộ bằng model 256K | **`0%` (100% local)** hoặc **`<= 5%` (hybrid)** |

### 6.3. 4 Đòn Bẩy Compound AI (xếp theo thứ tự Heuristic Priority)

| Thứ tự | Mã | Đòn bẩy kiến trúc | Cơ chế bù cho 256K / Tham số lớn | Tài nguyên có sẵn trong repo |
|---:|---|---|---|---|
| **1** | **`L1`** | **Cross-Module Call-Graph Slicing** *(thay thế 256K context)* | Khi worker đọc hàm `A` hoặc nhận pre-fetch scope, tự động gọi `query_call_graph` đính kèm **20–40 dòng định nghĩa của callee `B` & caller `C` ở module khác** (tổng vẫn `<= 6K` tokens) ⇒ worker 16K thấy lỗi xuyên thư mục như có context 256K. | `code-intel` **đã có sẵn** `query_call_graph` & `get_curated_context` |
| **2** | **`L2`** | **Deterministic Static / AST Pre-Scanner** *(thay thế trí nhớ tham số)* | Trước khi spawn worker, chạy bộ quét tĩnh không LLM (`tsc`, ESLint, AST anti-pattern / circular-dep / error-code mismatch rules) trong **2–5 giây (0% ảo giác)** → trao danh sách **Suspect Hotspots** cho worker 16K tập trung đọc đúng 30 dòng quanh điểm nghi vấn thay vì đọc mò. | `backend/src/engine/` (AST/graph) + `tsc` + ESLint có sẵn |
| **3** | **`L3`** | **Adversarial Verifier + Executable Check** *(chặn false positive kiểu `?:`)* | Round-2 Verifier đổi vai sang **phản biện đối kháng**: bắt buộc tìm cách *bác bỏ* finding bằng ngữ nghĩa ngôn ngữ (JS/TS/SQL) và (nếu có thể) chạy lệnh kiểm chứng nhanh trong sandbox → loại sạch các kết luận sai ngữ nghĩa của model nhỏ. | `delegation-specs.ts` (`buildVerifierSpec`) + `sandbox_exec` |
| **4** | **`L4`** | **Role-Based Dual-Model Routing** *(tùy chọn theo hạ tầng)* | Tách cấu hình model theo vai trò: **Worker Map/Scan = 16K local (\$0, 90% khối lượng)**; **Verifier / Coordinator chốt phán quyết = model mạnh hơn** (model 32B+ quantized local on-premise hoặc cloud model cho ~3K tokens top candidates) ⇒ giảm 95% chi phí, chất lượng tiệm cận ~95% model 256K. | `session-configurator.ts` / `fallback-handler.ts` (multi-model per role) |

### 6.4. Lộ trình tổng thể 2 Giai đoạn

```text
[GIAI ĐOẠN 1: SA4E-445 (Vòng 0 → 3)]
  Làm sạch 100% hạ tầng 16K (KK1..KK11)
  Target: Score >= 90/100 (H(s) <= 10), 5/5 Hard Gates PASS, 0 Hard Violations
        │
        ▼  (Đóng SA4E-445, phát hành VSIX ổn định)
[GIAI ĐOẠN 2: Ticket mới — Compound AI Parity vs 256K]
  Đo mốc chuẩn R_256K 1 lần → triển khai tuần tự L1 → L2 → L3 → L4
  (mỗi đòn bẩy đo lại F1_parity bằng uat-scorecard.mjs, giữ/rollback theo luật Mục 3)
  Target: F1_parity >= 85% vs model lớn 256K, 100% Citation Precision, chi phí 0–5%
```
