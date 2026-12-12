# BA-CONFIRM — Amend AC-450-8 (OI-1) — SA4E-451

> **BA-owned.** Tài liệu này là **xác nhận nghiệp vụ** (business review) cho một AC đã ký bị amend ở vòng 3 của SA4E-451.
> BA **không** sửa code, **không** sửa test, **không** sửa `scripts/scorecard/**`, **không** bump version, **không** đụng Jira, **không** stage/commit.

## 0. Document Information

| Field | Value |
|---|---|
| Jira ticket | SA4E-451 (vá gốc `I2=VIOLATED / HV=1 / ΔH` của release-gate SA4E-445) |
| Vòng | 3 — lớp lỗi **c1** (verdict tag không có neo citation) |
| Open issue | **OI-1** (TA-REVIEW-v3.md §6.4) — "Amend AC-450-8 (A1, A2) là thay đổi một AC đã ký ⇒ cần BA xác nhận ý nghĩa gốc của *never fails*" |
| Owner | BA Agent |
| Ngày | 2026-12-11 |
| Branch | `SA4E-445` |
| **Verdict OI-1** | **APPROVED_WITH_CONDITIONS** (điều kiện C-1 … C-5, mục 7.2) |
| Bằng chứng đo độc lập | 3 phép đo READ-ONLY trên **cổng đóng băng** `scripts/scorecard/invariants.mjs` (mục 11) |

---

## 1. Phạm vi

### 1.1 Trong phạm vi (BA trả lời)

| # | Nội dung |
|---|---|
| 1 | Ý nghĩa gốc (business/requirement intent) của AC-450-8 *"a heading WITHOUT a citation + pure prose never fails"* |
| 2 | Amend A1/A2 có làm mất ý nghĩa nghiệp vụ gốc không |
| 3 | Amend có nới `I2` / `G1B` / `G4 ≥ 85%` / `[INCOMPLETE SYNTHESIS]` không |
| 4 | Blast radius nghiệp vụ (22 fixture → đúng 1) — có shape nào chưa nắm được không |
| 5 | Kết luận OI-1 |
| 6 | Use case nghiệp vụ khác mà luật mới có thể làm sai + cách diễn đạt requirement |

### 1.2 Ngoài phạm vi (không làm, không đề nghị mở rộng trong ticket này)

- Không sửa `scripts/scorecard/**` (bộ đo đóng băng), `scripts/uat/**`, `scripts/scorecard/metrics.mjs`.
- Không sửa bất kỳ file test nào — **BA chỉ phát biểu yêu cầu**, DEV mới thực thi.
- Không sửa `extension/src/pi-workflow/peer/**` (vòng 3 đang implement).
- Không viết `documents/SA4E-445/STATUS.json`, `RUN-LOG.md`, `documents/SA4E-445/scorecards/*`.
- Không đụng Jira, không stage/commit/push/tag/merge, không bump version.
- Không mở ticket mới cho OI-2/OI-3 (đã có owner + backlog của TA).

---

## 2. Nguồn đọc

### 2.1 Tài liệu

| # | Nguồn | Dùng để trả lời |
|---|---|---|
| D1 | `documents/SA4E-451/TA-REVIEW-v3.md` — §2.2 (hợp đồng nguồn luật mới), §2.3 (EXACT PARITY 0/38 form), §2.4 (chọn REPLACE), §2.6 (`downgraded` không tăng), §2.9 (amend A1/A2), §5.3 (bảng assert), §6.3 (blast radius), §6.4 (OI-1…OI-4) | Đặc tả thiết kế vòng 3 + danh sách điều kiện |
| D2 | `.code-intel/notes/SA4E-450-implementation-summary.md` (vòng 2 + vòng 3 của SA4E-450) | **Ý nghĩa gốc của AC-450-8**: "Heading KHÔNG có citation ⇒ không phải claim"; "prose thuần … KHÔNG bao giờ fail" |
| D3 | `documents/SA4E-445/evidence/tier1/i2-r17-rootcause-probe.log` + `.probe.test.ts` | Bằng chứng live r17 (`count=1`, `downgraded=0`, byte-identical) và **Q3/Q3b** — PROSE_SCOPE bị cổng bắn |
| D4 | `documents/SA4E-445/evidence/tier1/mutation-proof-sa4e-450.log` | M16 = mutation neo vào AC-450-8 (tên test phải giữ số AC) |
| D5 | `extension/src/pi-workflow/peer/findings-directive.ts:87-117` (`WORKER_FINDINGS_CITATION_CONTRACT`) | Hợp đồng nghiệp vụ **đã ký**: `file:line` phải nằm **cùng dòng** với verdict |

### 2.2 Mã nguồn / bộ đo (CHỈ ĐỌC)

| # | Nguồn | Dùng để trả lời |
|---|---|---|
| S1 | `scripts/scorecard/invariants.mjs` (c1, `CITATION_WINDOW = 2`, `citationWindow()`, `checkConfirmedLine()`) | Ngữ nghĩa chính xác của lớp c1 |
| S2 | `scripts/scorecard/invariants-citations.mjs` (`COLON_CITE_RE`, `PAREN_CITE_RE`, `validateCitation`) | "Citation hợp lệ" = có **neo** + file tồn tại + dòng trong phạm vi |
| S3 | `scripts/scorecard/metrics.mjs` (`computeG3`, `computeG4`, `[INCOMPLETE SYNTHESIS]`) | Chứng minh G4 / `[INCOMPLETE SYNTHESIS]` không đọc token verdict |
| S4 | `scripts/scorecard/claim.mjs` (`mentionsGolden`) | Chứng minh `G3.userMetScopes` không phụ thuộc token `[CONFIRMED]` |
| S5 | `scripts/uat/live-e2e-gate-criteria.mjs:46-71` (G1 / **G1B** / I1 / **I2** / I3 / HV, `g4Criterion`) | Định nghĩa tiêu chí cổng để trả lời câu 3 |
| S6 | `extension/src/pi-workflow/__tests__/sa4e-450-sanitizer-scope-failsafe.test.ts` (A1, dòng 56-61) | Assert cũ |
| S7 | `extension/src/pi-workflow/__tests__/sa4e-450-sanitizer-drift-failsafe.test.ts` (A2 dòng 79-84; **:26** import cổng; **:129** assert `checkHallucinations(...).count === 0`) | Assert cũ + **hợp đồng đã ký** |
| S8 | `extension/src/pi-workflow/__tests__/helpers/sa4e-450-real-fixtures.ts` (`PROSE_SCOPE`, `MIXED_SCOPE`, `REAL_*`, `ABSENCE`) | Fixture + doc-comment ý nghĩa gốc |
| S9 | `extension/src/pi-workflow/__tests__/helpers/sa4e-450-ta-fixtures.ts`, `sa4e-450-claim-fixtures.ts`, `sa4e-450-fixtures.ts` | Toàn bộ corpus fixture SA4E-450 (26 fixture) |
| S10 | `extension/src/pi-workflow/__tests__/helpers/sa4e-450-report-helpers.ts` (`headingIndex`, `notesOf`, `NOTE`) | Ngữ nghĩa "note in-band" mà assert mới phải chặn |
| S11 | Artifact live `.pi/sessions/1dc63620-37ae-4a3f-b010-162815009d19/delivered-report.json` (r17) | Shape thật của report r17 |

### 2.3 Nguồn **KHÔNG tồn tại** (giới hạn của việc suy luận)

> ⚠️ **Không có `BRD.md` / `FSD.md` / UC nào cho SA4E-445, SA4E-450 hay SA4E-451** trong repo (`documents/SA4E-451/` chỉ có `TA-REVIEW-v3.md`; `documents/SA4E-445/` không có `BRD.md`).
> ⇒ Vì vậy **ý nghĩa nghiệp vụ gốc** trong mục 3 được **suy luận** từ 3 nguồn thay thế có thẩm quyền cao hơn BRD (vì chúng là **hợp đồng đã ký bằng test**):
> **(i)** doc-comment của chính bộ test, **(ii)** implementation summary của SA4E-450 (ghi lại *lý do* từng quyết định), **(iii)** hợp đồng `checkHallucinations(...).count === 0` tại `drift-failsafe.test.ts:129`.
> Chuỗi suy luận được nêu đầy đủ ở mục 3 để SM kiểm chứng được.

---

## 3. Câu 1 — Ý nghĩa gốc (business/requirement intent) của AC-450-8

### 3.1 Câu hỏi gốc

> `(AC-450-8) the CONTROL: a heading WITHOUT a citation + pure prose never fails`

Hai từ then chốt: **"never fails"**. Vì toàn bộ họ test SA4E-450 dùng từ **"fail"** theo nghĩa **bị drift-check bắt lỗi**, không phải "mất token".

### 3.2 Định nghĩa "fail" trong họ test SA4E-450 (theo chính test + implementation summary)

| Dấu hiệu của "fail" | Nơi định nghĩa | Hàm vi khi xảy ra |
|---|---|---|
| Ghi nhãn in-band `[SYSTEM-CHECK UNVERIFIED — …]` | `sa4e-450-report-helpers.ts:16` (`NOTE`) | `notesOf(text)` ≠ `[]` |
| Dán nhãn "fabricated" lên report | `report-sanitize.ts:72-79` (`flagSummaryHeader`) | chuỗi `fabricat` xuất hiện |
| Tăng bộ đếm `downgraded` | `report-sanitize.ts:82-102` | `r.downgraded > 0` ⇒ report bị coi là có citation bịa |
| Ghi chú `no file:symbol citation` | drift pass của scope/claim | prose bị quy chụp là "claim không có neo" |

⇒ **"never fails" = không bao giờ bị dán nhãn bịa / không ghi note / không tăng bộ đếm `downgraded` / không quy chụp prose thành claim.**

### 3.3 Ý nghĩa gốc — 3 tầng, xếp theo thẩm quyền

**Tầng 1 — Ý nghĩa nghiệp vụ (đây là ý nghĩa GỐC):**

> *"Một báo cáo hợp lệ không bao giờ được hệ thống đoán oan là bịa."*
> Prose thuần dưới một heading không **nêu claim nào** ⇒ sanitizer **không được** quy nó thành claim, **không được** dán nhãn "fabricated", **không được** ghi note, **không được** tăng `downgraded`.

Bằng chứng trực tiếp (không phải suy diễn):

| Bằng chứng | Trích dẫn |
|---|---|
| Doc-comment đầu file test | `sa4e-450-sanitizer-scope-failsafe.test.ts:18-19` — *"**THE FAIL-SAFE (a legitimate finding is NEVER downgraded) is pinned by the controls of every test below.**"* |
| Doc-comment của fixture | `sa4e-450-real-fixtures.ts:116-120` — *"S3 — PURE PROSE under a confirmed heading. The prose states no claim of its own ⇒ it **must never be failed with "no file:symbol citation"** (a legitimate report is NEVER downgraded)."* |
| Doc-comment của suite drift | `sa4e-450-sanitizer-drift-failsafe.test.ts:13-15` — *"PURE PROSE under the heading must never be failed with 'no file:symbol citation'"* |
| Implementation summary SA4E-450 (F1) | *"hasClaim (scope claim) CHỈ đếm trên BODY ⇒ prose thuần dưới một heading đã confirm KHÔNG bao giờ fail."* |

**Tầng 2 — Hợp đồng đã ký (đã có trong repo từ SA4E-450):**

> *"Báo cáo **sau khi sanitize** phải thỏa bất biến I2 của cổng đóng băng."*

Bằng chứng: `sa4e-450-sanitizer-drift-failsafe.test.ts:26` **import trực tiếp** `checkHallucinations` từ `scripts/scorecard/invariants.mjs` (bộ đo đóng băng) và `:129`:

```ts
// the I2 invariant (no hallucinated CONFIRMED citation) is clean
expect(checkHallucinations(r.text, REPO).count).toBe(0);
```

⇒ Đây là **hợp đồng đã ký, đã được test, đã xanh** trong HEAD. Nó nói: *đầu ra của sanitizer phải sạch theo đúng bộ đo mà release-gate dùng*.

**Tầng 3 — Hệ quả cơ học (KHÔNG phải ý nghĩa gốc):**

> *"Heading không có citation ⇒ không phải claim ⇒ heading không bị đụng ⇒ heading **giữ** `[CONFIRMED]`."*

Đây là **kết quả** của luật "heading không có citation ⇒ không phải claim" (implementation summary SA4E-450 vòng 3, mục F1), **không phải** một yêu cầu nghiệp vụ độc lập. Nó là *hệ quả cơ học* của việc áp dụng luật cho **claim**, chứ không phải một AC riêng.

### 3.4 Vì sao Tầng 3 KHÔNG được coi là ý nghĩa gốc (4 lập luận độc lập)

| # | Lập luận | Bằng chứng |
|---|---|---|
| L1 | Tầng 3 **trái ngược** với chính Tầng 1: giữ `[CONFIRMED]` trên một heading không có bằng chứng **chính là** hành vi bị cổng I2 chặn (lớp c1). Một luật nghiệp vụ không thể đồng thời giữ và phá cùng một hợp đồng đã ký. | `invariants.mjs:23-37` + đo mục 11.2 (PROSE_SCOPE ⇒ `count=1`) |
| L2 | Tầng 3 **trái ngược** với Tầng 2 (hợp đồng đã ký tại `:129`). Hai hợp đồng đã ký xung đột trên **cùng một fixture** ⇒ không thể cùng đúng ⇒ cái nào không phải "hợp đồng nghiệp vụ" thì phải nhường. | `drift-failsafe.test.ts:129` vs `:83` (A2) |
| L3 | Fixture `PROSE_SCOPE` là **trích nguyên văn** từ report thật r15, và **report r15 đầy đủ** cũng bị cổng bắn (`count=1`, đo ở mục 11.2). ⇒ assert đang bảo vệ **chính** một report thật mà release-gate chặn. | `sa4e-450-real-fixtures.ts:121-125`; đo `R15_FALLBACK ⇒ count=1` |
| L4 | Tên test nói *"never fails"* — không nói *"keeps [CONFIRMED]"*. Nếu ý nghĩa gốc là "token phải sống", tên test đã sai ngay từ đầu; mà cả bộ test lại dùng "fail" với nghĩa "bị dán nhãn bịa" (xem 3.2). | So sánh với `(AC-450-8) the CONTROL: a heading whose file does NOT exist still fails` (cùng file, dòng 50-54) — ở đó "fails" = **bị hạ cấp**, và assert là `not.toContain('[CONFIRMED]')` ⇒ "fail" và "mất token" là hai thứ **khác nhau** |

### 3.5 Kết luận câu 1

> **Ý nghĩa gốc của AC-450-8 (case "heading WITHOUT a citation + pure prose") là: _"sanitizer không được tạo cáo buộc oan cho một báo cáo hợp lệ"_ — tức là prose thuần không bị **fail** (không note, không nhãn "fabricated", không tăng `downgraded`, không bị quy thành claim).**
> Việc token `[CONFIRMED]` **còn hay mất** trên heading là **hệ quả cơ học** (Tầng 3), **không phải** ý nghĩa nghiệp vụ gốc; và hệ quả đó **xung đột** với hợp đồng đã ký "báo cáo sau sanitize phải thỏa I2" (Tầng 2) cũng như với chính cổng đóng băng (Tầng 1 áp dụng).

---

## 4. Câu 2 — Amend có làm mất ý nghĩa nghiệp vụ gốc không?

### 4.1 Đối chiếu từng thành phần của ý nghĩa gốc

| Thành phần của ý nghĩa gốc | Assert cũ | Assert mới (A1/A2) | Kết luận |
|---|---|---|---|
| Prose **không** bị quy thành claim ⇒ không dán nhãn "fabricated" | `expect(r.text).not.toContain('no file:symbol citation')` | **GIỮ nguyên** | ✅ giữ |
| Report **không** bị gắn nhãn "fabricated" ở cấp header | *(không có)* | **THÊM** `expect(r.text).not.toMatch(/fabricat/i)` | ✅ **siết mạnh hơn** |
| Không ghi note in-band ⇒ không "bịa" trong chính report | *(chỉ gián tiếp qua `downgraded===0`)* | **THÊM** `expect(notesOf(r.text)).toEqual([])` | ✅ **siết mạnh hơn** |
| Không tính là downgrade (không phải finding bịa) | `expect(r.downgraded).toBe(0)` | **GIỮ nguyên** | ✅ giữ |
| Nội dung finding/prose **không** bị xoá, không bị sửa | *(gián tiếp: `downgraded===0` + không note)* | `downgraded===0` + `notesOf===[]` + `not /fabricat/i` | ✅ giữ (và rõ hơn) |
| **Verdict tag** phải **có neo** thì mới được giữ `[CONFIRMED]` | `expect(r.text).toContain('[CONFIRMED]')` (trái ý) | `not.toContain('[CONFIRMED]')` + `toContain('[UNVERIFIED]')` | ✅ **đảo chiều đúng** (đây là phần **bị loại bỏ**) |

### 4.2 Phân tích phần **bị loại bỏ** (`toContain('[CONFIRMED]')`)

- **Không mất ý nghĩa nghiệp vụ gốc** vì:
  1. Nó là **Tầng 3** (hệ quả cơ học), không phải ý nghĩa gốc (mục 3.4, L1–L4).
  2. Nó **trái ngược** với **Tầng 2** — hợp đồng đã ký tại `drift-failsafe.test.ts:129` mà chính repo đã ký từ SA4E-450.
  3. Nó **trái ngược** với **hành vi quan sát được** của bản thân sản phẩm: một report hợp lệ kiểu *"đã kiểm tra toàn bộ phạm vi, không phát hiện vấn đề nào"* mà giữ `[CONFIRMED]` **không có neo** sẽ bị cổng I2 ghi `I2=VIOLATED` ⇒ penalty ⇒ release bị chặn, mà **không có pass nào tự động sửa được** (đo: `sanitizeReport(r17)` ⇒ `downgraded=0`, output **byte-identical**).
- **Có lợi nghiệp vụ rõ ràng** khi đảo chiều: sanitizer trở thành **lớp tự động trung hòa** đúng những verdict không có bằng chứng, để report hợp lệ **đi qua được cổng** mà không bị dán nhãn oan.

### 4.3 Hệ quả nghiệp vụ trước / sau amend

| | Trước amend (HEAD) | Sau amend (vòng 3) |
|---|---|---|
| Report hợp lệ kiểu "prose-only" (r15/r17) | `[CONFIRMED]` không neo **sống** ⇒ cổng I2 **bắn** ⇒ `I2=VIOLATED`, penalty, release bị chặn ⇒ **không** có cách sửa tự động | verdict không có bằng chứng bị hạ `[UNVERIFIED]` ⇒ cổng **xanh** ⇒ report hợp lệ **đi qua** được, **không** bị dán nhãn "fabricated" |
| Finding thật (có citation) | không đổi | không đổi (đo: 12/12 shape có neo ⇒ **không** bị đụng) |
| Report bịa (r15 F-01…F-04) | bị hạ + note + `downgraded>0` | không đổi (đo: MIXED_SCOPE / r15Report — heading đã bị pass sẵn có hạ cấp vì lý do mạnh hơn ⇒ luật mới là **no-op**) |

### 4.4 Kết luận câu 2

> **KHÔNG — amend KHÔNG làm mất ý nghĩa nghiệp vụ gốc.**
> Amend **giữ trọn** phần mang ý nghĩa gốc (chống cáo buộc oan: `downgraded===0`, không `no file:symbol citation`, **+ thêm** không note in-band, không nhãn "fabricated") và **loại bỏ đúng** phần là hệ quả cơ học, vốn **xung đột** với hợp đồng đã ký "báo cáo sau sanitize phải thỏa I2" và với chính bộ đo đóng băng.
> ⇒ Amend làm **ý nghĩa gốc mạnh hơn**, không yếu hơn: trước đó "hợp lệ" bị **chặn** vì lý do hình thức; sau đó "hợp lệ" được **đi qua** và vẫn không bị cáo buộc oan.

---

## 5. Câu 3 — Amend có nới `I2` / `G1B` / `G4 ≥ 85%` / `[INCOMPLETE SYNTHESIS]` không?

### 5.1 Trả lời dứt khoát

> **KHÔNG. Amend KHÔNG nới bất kỳ tiêu chí nào trong bốn tiêu chí nêu trên.**
> Trái lại, trên **I2** thì amend làm cho **nhiều báo cáo hợp lệ hơn** đạt được `I2 = OK`, vì nó bỏ đi một assert **cản trở** sanitizer tự trung hòa đúng dòng mà cổng bắn.

### 5.2 Bằng chứng theo từng tiêu chí

| Tiêu chí | Nơi tính (đọc, không sửa) | Phụ thuộc token `[CONFIRMED]`? | Ảnh hưởng của amend |
|---|---|---|---|
| **I2** (no hallucination) | `scripts/scorecard/invariants.mjs` → `checkHallucinations()`; tiêu chí cổng `live-e2e-gate-criteria.mjs:54` (`invariants.I2.status === 'OK'`) | **Có** — nhưng theo hướng **có lợi** | Bộ đo **không bị sửa** (byte-identical). Amend chỉ đổi 2 assert test ⇒ **không** nới tiêu chí. Vòng 3 (luật mới) làm **đầu ra** của sanitizer sạch hơn ⇒ `I2` **khó đạt hơn**, không dễ hơn |
| **G1B** (report không bị truncate) | `live-e2e-gate-criteria.mjs:51` → `isTruncatedCoordinatorReport()` (`source`, `lastStop`, `lastTextChars`) | **Không** | Không liên quan ⇒ **không** nới |
| **G4 ≥ 85%** (worker reliability) | `scripts/scorecard/metrics.mjs:103-114` → `computeG4(rows)`; cổng `live-e2e-gate-criteria.mjs:68-71` | **Không** — `computeG4` chỉ đọc `rows` (`r.entry`, `r.brief`, `r.transcript`, `r.declared`) | Không liên quan ⇒ **không** nới |
| **`[INCOMPLETE SYNTHESIS]`** | `metrics.mjs:109` — nhãn trong **brief của worker entry**, kiểm tra **bên trong** `computeG4` | **Không** — là nhãn ở tầng worker, không phải verdict token của report | Không liên quan ⇒ **không** nới |

### 5.3 Các metric khác — đối chiếu bổ sung (BA tự kiểm, không chỉ dựa vào TA)

| Metric | Nguồn | Phụ thuộc report text? | Kết luận |
|---|---|---|---|
| **G3** (`m`) | `metrics.mjs:87-98` → tính từ `rows` | Không | Không ảnh hưởng |
| **G3.userMetScopes** | `metrics.mjs:98` → `scopeMetInReport()` → `mentionsGolden()` (`claim.mjs:115-122`) | **Có** — nhưng `mentionsGolden` **chỉ** dò `basename + dòng` trong report | ✅ **không** bị ảnh hưởng: luật mới **chỉ đổi 1 token ngoặc**, **không** xoá `file:line` ⇒ `mentionsGolden` vẫn `true` |
| **G1 / G2 / G5 / I1 / I3 / HV** | `cli.mjs:61-64`, `live-e2e-gate-criteria.mjs` | Không (G1/G2/G5/I3/HV tính từ rows/coordinator; I1 là gates build/test) | Không ảnh hưởng |

### 5.4 "Nới" theo nghĩa **giảm mức bảo đảm của test**

| Tiêu chí bảo đảm | Trước | Sau | Đánh giá |
|---|---|---|---|
| Chống cáo buộc oan (note / nhãn fabricated / `downgraded`) | 2 assert (`downgraded===0`, không `no file:symbol citation`) | **4 assert** (`+ notesOf===[]`, `+ not /fabricat/i`) | ✅ **mức bảo đảm TĂNG** |
| Bảo đảm "verdict tag phải có neo" | ❌ không có (trái lại còn đòi giữ token không neo) | ✅ có (`not.toContain('[CONFIRMED]')` + `toContain('[UNVERIFIED]')`) | ✅ **mức bảo đảm TĂNG** |
| Bảo đảm "báo cáo sau sanitize thỏa I2" | Có ở `:129` (chỉ trên report r15) | Có ở `:129` **+** giờ **áp dụng được** cho cả PROSE_SCOPE (vốn vi phạm) | ✅ **mức bảo đảm TĂNG** |

### 5.5 Kết luận câu 3

> **Dứt khoát: KHÔNG nới.** `I2`, `G1B`, `G4 ≥ 85%`, `[INCOMPLETE SYNTHESIS]` đều **không bị** amend đụng tới (bộ đo đóng băng không bị sửa; các metric đều không đọc token verdict). Riêng `I2`, hướng tác động là **làm dễ đạt** *đúng* — tức là một báo cáo hợp lệ không còn bị chặn release vì lý do hình thức.

---

## 6. Câu 4 — Blast radius nghiệp vụ

### 6.1 Đo độc lập của BA (read-only, trên **cổng đóng băng**)

BA đã tự dựng lại **toàn bộ corpus fixture SA4E-450 (26 fixture)** và chạy `checkHallucinations()` (module thật, `scripts/scorecard/invariants.mjs`) — **không sửa file nào trong repo** (script đo nằm ở thư mục tạm ngoài repo).

| Fixture | Có tag `[CONFIRMED]`? | `c1 count` | Dòng tag **không có neo** | Báo cáo **đã sanitize** còn tag `[CONFIRMED]` không neo? |
|---|---|---|---|---|
| **PROSE_SCOPE** | ✅ | **1** | L0 | ✅ **CÓ** ⇒ **luật mới PHẢI xử lý** |
| **MIXED_SCOPE** | ✅ | **1** | L0 | ❌ **KHÔNG** — heading đã bị pass sẵn có hạ cấp ⇒ luật mới là **no-op** |
| **R15_FALLBACK** (= `r15Report()`) | ✅ | **1** | L4 | ❌ **KHÔNG** — heading đã bị pass sẵn có hạ cấp ⇒ **no-op** |
| HEADING_MISSING_FILE | ✅ | 1 (**lý do khác**: *"file không tồn tại"*) | – (có neo) | – (đã bị pass missing-file hạ cấp) |
| HEADING_WRONG_RANGE | ✅ | 0 | – | – (đã bị pass heading-claim hạ cấp) |
| INCIDENTAL_PROSE / INCIDENTAL_SOURCE | ✅ | 0 | – | – (giữ `[CONFIRMED]`, **đúng**) |
| ESCAPE_CLAIM / REF_AFTER_CLAIM / REF_BEFORE_CLAIM / TWO_REAL_CLAIMS | ✅ | 0 | – | – |
| ALL_REFERENCE / NOTE_REAL_QUOTE / CLAIM_AND_NOTE | ✅ | 0 | – | – |
| REAL_FENCED / REAL_URL / REAL_MARKED / REAL_REGEX | ✅ | 0 | – | – |
| ABSENCE / F01 / F02 / F03 / F04 / F01_BLANK_IN_FENCE / F01_UNCLOSED_FENCE | ❌ | 0 | – | – |

**Tổng:** 19/26 fixture có tag `[CONFIRMED]`; **3** fixture **vi phạm lớp c1** của cổng; nhưng **đúng 1** report hợp lệ sau sanitize vẫn mang token `[CONFIRMED]` **không neo** ⇒ **đúng 1** fixture bị luật mới thay đổi ⇒ **đúng 1** fixture bị **amend**.

### 6.2 Đối chiếu với phát biểu của TA/SM ("22 fixture → đúng 1")

| Nhận định | Đánh giá của BA |
|---|---|
| "22 fixture → **đúng 1** (`PROSE_SCOPE`) bị đụng" | ✅ **ĐÚNG về mặt hành vi** (đo 6.1) — nhưng **cần diễn đạt lại** cho chính xác, vì nếu hiểu là "chỉ 1 fixture vi phạm cổng" thì **SAI** (thực tế **3** fixture vi phạm cổng) |
| Cách diễn đạt **đề xuất** (bắt buộc dùng trong báo cáo vòng 3 / Jira) | *"3 fixture vi phạm lớp c1 của cổng đóng băng (`PROSE_SCOPE`, `MIXED_SCOPE`, `r15Report()`); trong 3 đó, **2** đã bị các pass có sẵn hạ cấp vì **lý do mạnh hơn** (drift thật) nên luật mới là **no-op**; **đúng 1** — `PROSE_SCOPE` — là báo cáo **hợp lệ** duy nhất mà báo cáo đã sanitize vẫn mang token `[CONFIRMED]` không neo."* |
| "21/22 còn lại **byte-identical**" | ✅ Đúng **ở cấp hành vi của luật mới**. Lưu ý: `MIXED_SCOPE` và `r15Report()` **không** byte-identical với input ngay từ HEAD (đã có note + hạ cấp) ⇒ chúng **không** nằm trong nhóm "21/22 byte-identical"; nhóm này là **các fixture sạch** |

### 6.3 Kiểm kê assert (đo lại, không dựa vào TA)

| Nhóm | Số | Đo được | Ảnh hưởng |
|---|---|---|---|
| `toContain('[CONFIRMED]')` **dương** trong `extension/src` | **17** | đếm bằng regex `toContain(.{0,2}\[CONFIRMED\]` (loại `not.toContain`) | — |
| ├─ trên report **có neo** (trong cửa sổ) | 12 | `REAL_*`, `INCIDENTAL_*`, `REF_*`, `TWO_REAL_CLAIMS`, `NOTE_REAL_QUOTE`, `CLAIM_AND_NOTE`, `report-sanitize:30`, `report-ebv-notification:64` | **KHÔNG** bị đụng (đo 11.1) |
| ├─ trên report **KHÔNG có neo** | **2** | `scope-failsafe:59` (A1), `drift-failsafe:83` (A2) — cùng fixture `PROSE_SCOPE` | **AMEND** (duy nhất) |
| ├─ trên **prompt** (không đi qua sanitizer) | 1 | `coordinator-prompt:105` | **KHÔNG** bị đụng |
| └─ trên **delegation summary** (không import `sanitizeReport`) | 2 | `auto-delegate:182`, `auto-delegate-report:49` | **KHÔNG** bị đụng (đã grep: không có import `sanitizeReport`) |
| `not.toContain('[CONFIRMED]')` (âm) | **11** | — | **KHÔNG** bị ảnh hưởng (đều là "đã bị hạ cấp") |
| **Tổng occurrence token `[CONFIRMED]` trong assert** | **28** | khớp với kiểm kê của TA | — |

> 📌 **Hiệu chỉnh sổ sách nhỏ (không ảnh hưởng kết luận):** kiểm kê của TA ghi "12 anchored + 2 unanchored + 9 âm + 2 prompt + 2 delegation = 27". BA đếm lại: **12 anchored + 2 unanchored + 11 âm + 1 prompt + 2 delegation = 28**. Chênh lệch nằm ở nhóm "âm" (11, không phải 9) và "prompt" (1, không phải 2) — **kết luận thao tác là không đổi**: đúng **2** assert dương nằm trên report không có neo, và đó là A1/A2.

### 6.4 Shape nào **chưa** nắm được? (trả lời thẳng câu hỏi của SM)

**Có — 3 shape mà blast radius hiện tại CHƯA nắm được** (đều đã được đo ở mục 11.3, và **đều là rủi ro thật**, không phải giả định):

| # | Shape | Đo được | Rủi ro nghiệp vụ |
|---|---|---|---|
| S-1 | **Heading nhóm nhiều finding, citation của con bắt đầu từ dòng +3** (đúng shape `MIXED_SCOPE`) | cổng `count=1` | Heading bị trung hòa **dù các finding con đều hợp lệ** ⇒ người đọc thấy tiêu đề `[UNVERIFIED]` trong khi nội dung bên dưới là `[CONFIRMED]` |
| S-2 | **Chỉ trích dẫn đường dẫn, KHÔNG có số dòng** (`…/PegaRuleSimulator.ts`) | cổng `count=1` ("không có trích dẫn file:line") | Verdict bị trung hòa dù người viết có trích dẫn file ⇒ người đọc tưởng là "chưa kiểm chứng" trong khi có đường dẫn |
| S-3 | **Tag `CONFIRMED` KHÔNG có ngoặc** (ví dụ `### CONFIRMED — #3: …`, đúng shape `report-ebv-notification.test.ts:33`) | cổng **không** nhìn thấy ⇒ `count=0` | Hình thức tag không được cổng bắt ⇒ verdict không có ngoặc vẫn ship ⇒ lỗ hổng còn lại (**OI-2** của TA đã ghi nhận, **ngoài phạm vi** ticket này) |

**Ngoài ra, 1 shape "hiệu ứng phụ trình bày"** (không sai nghiệp vụ nhưng nên nói ra):

| # | Shape | Đo được | Rủi ro |
|---|---|---|---|
| S-4 | Heading `## ✅ [CONFIRMED] FINDINGS (đã verify)` với **nội dung rỗng** (đúng shape r17 live) | cổng `count=1` | Sau khi hạ token, heading đọc thành `## ✅ [UNVERIFIED] FINDINGS (đã verify)` — **cụm "đã verify" vẫn còn** ⇒ câu chữ của report **mâu thuẫn** với nhãn (người đọc có thể hiểu nhầm). Không do luật sanitizer gây ra, nhưng luật mới **phơi ra** mâu thuẫn đó |

---

## 7. Câu 5 — Kết luận OI-1

### 7.1 Verdict

> # ✅ APPROVED_WITH_CONDITIONS
>
> **Amend AC-450-8 (A1 + A2) được BA xác nhận về mặt nghiệp vụ.**
> Ý nghĩa gốc của *"a heading WITHOUT a citation + pure prose never fails"* là **"không được cáo buộc oan một báo cáo hợp lệ"** (không note, không nhãn "fabricated", không tăng `downgraded`, không quy prose thành claim) — **không phải** "token `[CONFIRMED]` phải sống".
> Amend **giữ trọn** phần mang ý nghĩa gốc và **siết thêm** (thêm `notesOf===[]`, `not /fabricat/i`); phần bị loại bỏ là hệ quả cơ học **xung đột** với hợp đồng đã ký tại `drift-failsafe.test.ts:129` và với cổng đóng băng.
> Amend **không nới** `I2`, `G1B`, `G4 ≥ 85%`, `[INCOMPLETE SYNTHESIS]`.

### 7.2 Điều kiện (C-1 … C-5)

| # | Loại | Điều kiện | Vì sao |
|---|---|---|---|
| **C-1** | Bắt buộc | Amend **đúng 2 câu** theo bảng mục 9. **KHÔNG** xoá test, **KHÔNG** đổi tên test, **KHÔNG** xoá assert nào — chỉ **thay** assert token và **thêm** assert. Giữ `downgraded===0` + `not.toContain('no file:symbol citation')`; thêm `notesOf===[]` + `not.toMatch(/fabricat/i)`. | Tên test mang số AC là **đích neo** của mutation-proof (M16 neo vào `(AC-450-8)` — `mutation-proof-sa4e-450.log:120-122`); đổi tên làm hỏng bằng chứng mutation. |
| **C-2** | Bắt buộc | Phải có **bằng chứng đo** bằng **module thật** cho fixture `PROSE_SCOPE`: `sanitizeReport(PROSE_SCOPE, REPO)` ⇒ `downgraded === 0`, `notesOf(text) === []`, **không** có chuỗi `fabricat`, **và** `checkHallucinations(text, REPO).count === 0` (cổng đóng băng). Không được chấp nhận bằng chứng chỉ từ regex/detector trực tiếp. | Đây là bằng chứng **trực tiếp** rằng hợp đồng "báo cáo sau sanitize phải thỏa I2" (đã ký tại `:129`) **được bảo đảm** trên chính fixture mà HEAD hiện **không** bảo đảm (đo mục 11.2: `count=1`). Không có bằng chứng này thì amend mới chỉ là "đổi assert cho xanh". |
| **C-3** | Bắt buộc | Sửa cách phát biểu blast radius trong báo cáo vòng 3 / comment Jira theo **mục 6.2** (3 fixture vi phạm cổng; 2 đã bị pass sẵn hạ cấp vì lý do mạnh hơn; **đúng 1** là báo cáo hợp lệ duy nhất). | Phát biểu "đúng 1 fixture vi phạm cổng" là **sai**; phát biểu "đúng 1 fixture bị luật mới thay đổi" là **đúng**. Sai lệch 1 này có thể làm người đọc tưởng cổng chỉ bắn 1 trường hợp ⇒ tự tạo rủi ro "chỉ sửa 1 case là đủ". |
| **C-4** | Bắt buộc | Ghi rõ trong AC-451-18 / FSD (mục 8.7): (i) luật chỉ **hạ verdict tag**, **không** hạ nội dung finding, **không** ghi nhãn "fabricated", **không** tăng `downgraded`; (ii) **"cửa sổ +2" là dung sai của cổng đo, KHÔNG phải tiêu chuẩn nghiệp vụ** — tiêu chuẩn nghiệp vụ là `file:line` **cùng dòng** với verdict (theo `WORKER_FINDINGS_CITATION_CONTRACT` đã ký, `findings-directive.ts:105,113-117`); (iii) **mọi nới lỏng phải đi qua cổng đo (đóng băng), không đi qua sanitizer**. | Nếu không, "cửa sổ +2" sẽ bị hiểu nhầm là **quy tắc định dạng report** ⇒ mọi report dùng layout khác bị trung hòa oan (shape S-1/S-2, mục 8). |
| **C-5** | Khuyến nghị (không chặn merge) | Giữ backlog cho **OI-2** (tag không ngoặc / title-case), **OI-3** (citation lệch +3) của TA, và **mục mới**: coordinator **không** được phát sinh section heading `[CONFIRMED]` khi **không có** finding nào confirmed (để chữ "(đã verify)" không mâu thuẫn với nhãn `[UNVERIFIED]` — shape S-4). | S-3/S-4 là lỗ hổng **còn lại** đã đo; không mở rộng phạm vi ticket này nhưng phải **có owner**. |

---

## 8. Câu 6 — Use case nghiệp vụ khác mà luật mới có thể làm sai + cách diễn đạt requirement

### 8.1 Nguyên tắc phân định (để đánh giá các shape)

Luật mới là **bản mirror CHÍNH XÁC** của lớp c1 của cổng (TA đo 0 mismatch / 38 form — `TA-REVIEW-v3.md` §2.3). Hệ quả nghiệp vụ:

> **Luật mới KHÔNG tạo ra tiêu chuẩn mới.** Nó chỉ **đồng bộ** sanitizer với tiêu chuẩn **đã có hiệu lực** (cổng đóng băng).
> ⇒ Mọi "trung hòa oan" mà luật mới gây ra đều là **trung hòa oan đã tồn tại** ở cổng — và vì cổng là **đóng băng** + **ngoài phạm vi** ticket này, nên **đường sửa đúng** cho tiêu chuẩn là **sửa format/prompt (contract)**, không phải **nới cổng**, cũng không phải **làm sanitizer lệch khỏi cổng**.

### 8.2 UC-1 — Heading nhóm nhiều finding, citation của con bắt đầu ở dòng +3 (shape S-1)

| | Nội dung |
|---|---|
| **Mô tả** | Report có một heading `### ✅ [CONFIRMED] BUG ĐÃ XÁC THỰC`, bên dưới là các finding hợp lệ; nhưng dòng `- **Đường dẫn:** file.ts:1-5` nằm ở **+3** ⇒ ngoài cửa sổ của cổng ⇒ cổng `count=1`. Đây **đúng** là shape `MIXED_SCOPE` (đo 11.1). |
| **Luật mới làm gì** | Hạ tag của **heading** `[CONFIRMED]` → `[UNVERIFIED]`. **Nội dung finding không đổi**, không note, không "fabricated", `downgraded` không tăng. |
| **Rủi ro nghiệp vụ** | Người đọc thấy tiêu đề `[UNVERIFIED]` trong khi các finding bên dưới vẫn `[CONFIRMED]` và hợp lệ ⇒ **mâu thuẫn trình bày**; có thể bị hiểu là "các finding này bị bác bỏ" ⇒ **giảm tin cậy vào report**. |
| **Vì sao vẫn chấp nhận được** | (a) Cổng cũng bắt đúng dòng đó ⇒ nếu sanitizer không hạ thì **release vẫn bị chặn** ⇒ không có lựa chọn nào khác ngoài việc sửa cổng (bị cấm) hoặc sửa format (contract); (b) nội dung finding **được giữ nguyên**; (c) `WORKER_FINDINGS_CITATION_CONTRACT` **đã cấm** layout này ("the `file:line` sits ON THE SAME LINE as the `[CONFIRMED]` verdict") ⇒ layout +3 là **vi phạm format đã ký**, không phải hợp lệ. |
| **Cách diễn đạt requirement (đề xuất)** | *"Một verdict tag chỉ được giữ khi nó **trực tiếp** mang (hoặc đứng ngay cạnh) một trích dẫn `file:line`/(`dòng N`) theo **CITATION CONTRACT**. Cổng đo chấp nhận một độ trễ chấp nhận **+2 dòng**; độ trễ đó là **dung sai của cổng**, không phải **tiêu chuẩn nghiệp vụ**. Nếu layout chuẩn bị vi phạm, hệ thống **phải** sửa layout (prompt) — **không được** sửa cổng và **không được** làm sanitizer khác cổng."* |

### 8.3 UC-2 — Chỉ trích dẫn đường dẫn, không có số dòng (shape S-2)

| | Nội dung |
|---|---|
| **Mô tả** | `- **Đường dẫn:** \`backend/src/modules/pega/semantic/PegaRuleSimulator.ts\`` — **không** có `:line` ⇒ không phải "citation" theo định nghĩa của cổng ⇒ `count=1` (đo 11.3 shape I). |
| **Luật mới làm gì** | Hạ tag heading. |
| **Rủi ro** | Người viết report **có** trích dẫn (file thật, tồn tại) nhưng bị trung hòa ⇒ trông như "chưa kiểm chứng" trong khi đã có đường dẫn ⇒ **mất thông tin**. |
| **Vì sao chấp nhận được** | Cổng **đòi** `file:line`; CITATION CONTRACT cũng đòi `file:line`; `file` không có `line` **không định vị được** claim ⇒ đây là **thiếu bằng chứng**, không phải bằng chứng sai. |
| **Cách diễn đạt requirement (đề xuất)** | *"Một verdict chỉ được giữ khi nó **định vị được** claim: trích dẫn phải có **số dòng** (dạng `file.ts:12`, `file.ts:12-34`, hoặc `file.ts (dòng 12)`/`(line 12)`). Một đường dẫn không kèm số dòng **không** phải bằng chứng định vị."* |

### 8.4 UC-3 — Tag `CONFIRMED` không có ngoặc (shape S-3)

| | Nội dung |
|---|---|
| **Mô tả** | `### CONFIRMED — #3: Negotiation retry cap = 4` (đúng shape thật tại `report-ebv-notification.test.ts:33`) ⇒ cổng **không** nhìn thấy (nó chỉ khớp `[CONFIRMED]`) ⇒ `count=0`; luật mới cũng không khớp ⇒ **không** bị hạ. |
| **Rủi ro** | Verdict **không có ngoặc** vẫn ship ⇒ lỗ hổng còn lại của cổng (không phải lỗi của luật mới). |
| **Vì sao chấp nhận được** | Đây là **khoảng trống đã biết** của cổng (**OI-2** của TA), **ngoài phạm vi** SA4E-451; sửa nó = sửa cổng (cấm) hoặc thêm luật sanitizer **thứ hai** (mở rộng phạm vi) ⇒ BA **không** đồng ý mở rộng trong ticket này, nhưng **phải** giữ backlog. |
| **Cách diễn đạt requirement (đề xuất)** | *"Định dạng verdict chuẩn của report là **token ngoặc** `[CONFIRMED]`. Mọi dạng khác (`CONFIRMED`, `ĐÃ XÁC THỰC`, `CÓ THẬT`) là **ngoài tiêu chuẩn cổng** ⇒ **không** được coi là đã kiểm chứng và **không** được dùng làm bằng chứng release-gate."* |

### 8.5 UC-4 — Heading `[CONFIRMED]` **rỗng** (shape S-4 — đúng shape live r17)

| | Nội dung |
|---|---|
| **Mô tả** | `## ✅ [CONFIRMED] FINDINGS (đã verify)` + `**Không có finding nào được CONFIRMED.**` (đo trên artifact thật `.pi/sessions/1dc63620…/delivered-report.json`) ⇒ cổng `count=1`. |
| **Luật mới làm gì** | Hạ token của heading ⇒ `## ✅ [UNVERIFIED] FINDINGS (đã verify)`. |
| **Rủi ro** | Cụm **"(đã verify)"** vẫn còn ⇒ **câu chữ mâu thuẫn** với nhãn ⇒ người đọc có thể hiểu nhầm là đã verify. Luật sanitizer (theo thiết kế) **không** được sửa prose ⇒ mâu thuẫn này **phải** được xử lý ở **nguồn** (coordinator prompt), không phải ở sanitizer. |
| **Vì sao chấp nhận được** | Nhãn `[UNVERIFIED]` là **đúng** (không có finding nào được xác nhận ⇒ heading đúng là chưa xác thực); và đây là **lỗi của coordinator** (sinh heading rỗng) — cùng loại với lỗi đã được contract SA4E-445 xử lý. |
| **Cách diễn đạt requirement (đề xuất)** | *"Khi **không có** finding nào được xác nhận, coordinator **không** được phát sinh heading mang verdict tag; phải phát sinh kết luận trung tính (**NO FINDINGS** / **Không có finding nào được CONFIRMED**) **không** kèm token `[CONFIRMED]`."* |

### 8.6 UC-5 — Verdict **có** neo nhưng neo **sai** (shape J) — hợp lệ, **không** đụng

| | Nội dung |
|---|---|
| **Mô tả** | Tag + citation tới file **không tồn tại** ⇒ cổng bắn bằng lý do *"file không tồn tại trên đĩa"* (không phải *"không có trích dẫn"*). Luật mới là **mirror theo sự hiện diện của neo** ⇒ **không** hạ tag ⇒ việc này **thuộc** các pass kiểm nội dung sẵn có (missing-file / range) + nhãn "fabricated" của chúng. |
| **Kết luận** | ✅ **Đúng** — luật mới **không** tranh chấp trách nhiệm với các pass nội dung. Đây là ranh giới trách nhiệm cần ghi rõ trong FSD (xem C-4-i). |

### 8.7 Bảng tổng hợp shape → hành vi mong đợi

| Shape | Cổng c1 | Luật mới | Đúng nghiệp vụ? | Ghi chú |
|---|---|---|---|---|
| Tag + neo **cùng dòng** | xanh | giữ `[CONFIRMED]` | ✅ | đúng contract |
| Tag + neo ở **+1 / +2** | xanh | giữ | ✅ | dung sai của cổng, vẫn hợp lệ |
| Tag + neo ở **+3 trở đi** | **đỏ** | **hạ tag** | ⚠️ chấp nhận có điều kiện | layout vi phạm contract (UC-1) |
| Tag + **chỉ đường dẫn** | **đỏ** | **hạ tag** | ✅ | không định vị được claim (UC-2) |
| Tag **không ngoặc** | xanh (cổng không thấy) | không đụng | ⚠️ | OI-2, ngoài phạm vi |
| Tag + neo **sai/không tồn tại** | đỏ (lý do khác) | **không** hạ | ✅ | thuộc pass nội dung (UC-5) |
| Heading `[CONFIRMED]` **rỗng** | **đỏ** | **hạ tag** | ✅ | chữ "(đã verify)" cần sửa ở prompt (UC-4) |
| Prose thuần dưới heading | **đỏ** | **hạ tag** | ✅ | **đúng 1 case amend** (A1/A2) |

---

## 9. Bảng "assert cũ → assert mới" (A1 + A2)

> Nguyên tắc áp dụng: **KHÔNG xoá test · KHÔNG đổi tên test · KHÔNG xoá assert nào** — chỉ **thay** assert về token và **thêm** assert mới.
> Lưu ý: `notesOf` **đã** được import ở cả hai file test (`sa4e-450-sanitizer-scope-failsafe.test.ts:30`, `sa4e-450-sanitizer-drift-failsafe.test.ts:35`) ⇒ **không** cần thêm import.

### 9.1 A1 — `extension/src/pi-workflow/__tests__/sa4e-450-sanitizer-scope-failsafe.test.ts`

**Assert cũ (dòng 56-61):**

```ts
  it('(AC-450-8) the CONTROL: a heading WITHOUT a citation + pure prose never fails', () => {
    const r = sanitizeReport(PROSE_SCOPE, REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).toContain('[CONFIRMED]');
    expect(r.text).not.toContain('no file:symbol citation');
  });
```

**Assert mới:**

```ts
  it('(AC-450-8) the CONTROL: a heading WITHOUT a citation + pure prose never fails', () => {
    const r = sanitizeReport(PROSE_SCOPE, REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).not.toContain('[CONFIRMED]');
    expect(r.text).toContain('[UNVERIFIED]');
    expect(r.text).not.toContain('no file:symbol citation');
    expect(notesOf(r.text)).toEqual([]);
    expect(r.text).not.toMatch(/fabricat/i);
  });
```

| # | Assert | Hành động | Vì sao (nghiệp vụ) |
|---|---|---|---|
| A1-1 | `expect(r.downgraded).toBe(0)` | **GIỮ** | Prose thuần **không** phải finding bịa ⇒ không được tính là downgrade (tầng 1, mục 3.3) |
| A1-2 | `expect(r.text).toContain('[CONFIRMED]')` | **THAY** → `not.toContain('[CONFIRMED]')` | Verdict không có bằng chứng **không** được giữ nhãn đã xác thực (đồng bộ với cổng c1) |
| A1-3 | *(mới)* `expect(r.text).toContain('[UNVERIFIED]')` | **THÊM** | Bảo đảm verdict **được hạ** (không chỉ "mất") ⇒ assert chứng minh **hành vi quan sát được** |
| A1-4 | `expect(r.text).not.toContain('no file:symbol citation')` | **GIỮ** | Prose vẫn **không** bị quy thành claim ⇒ không "bịa" |
| A1-5 | *(mới)* `expect(notesOf(r.text)).toEqual([])` | **THÊM** | Không ghi nhãn in-band ⇒ không cáo buộc oan trong chính report |
| A1-6 | *(mới)* `expect(r.text).not.toMatch(/fabricat/i)` | **THÊM** | Không được dán nhãn "fabricated" lên report hợp lệ |

### 9.2 A2 — `extension/src/pi-workflow/__tests__/sa4e-450-sanitizer-drift-failsafe.test.ts`

**Assert cũ (dòng 79-84):**

```ts
  it('(AC-450-3) pure prose under a confirmed heading is never failed', () => {
    const r = sanitizeReport(PROSE_SCOPE, REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).not.toContain('no file:symbol citation');
    expect(r.text).toContain('[CONFIRMED]');
  });
```

**Assert mới:**

```ts
  it('(AC-450-3) pure prose under a confirmed heading is never failed', () => {
    const r = sanitizeReport(PROSE_SCOPE, REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).not.toContain('no file:symbol citation');
    expect(r.text).not.toContain('[CONFIRMED]');
    expect(r.text).toContain('[UNVERIFIED]');
    expect(notesOf(r.text)).toEqual([]);
    expect(r.text).not.toMatch(/fabricat/i);
  });
```

| # | Assert | Hành động | Vì sao (nghiệp vụ) |
|---|---|---|---|
| A2-1 | `expect(r.downgraded).toBe(0)` | **GIỮ** | như A1-1 |
| A2-2 | `expect(r.text).not.toContain('no file:symbol citation')` | **GIỮ** | như A1-4 |
| A2-3 | `expect(r.text).toContain('[CONFIRMED]')` | **THAY** → `not.toContain('[CONFIRMED]')` | như A1-2 |
| A2-4 | *(mới)* `expect(r.text).toContain('[UNVERIFIED]')` | **THÊM** | như A1-3 |
| A2-5 | *(mới)* `expect(notesOf(r.text)).toEqual([])` | **THÊM** | như A1-5 |
| A2-6 | *(mới)* `expect(r.text).not.toMatch(/fabricat/i)` | **THÊM** | như A1-6 |

> 📌 **Ghi chú về nhãn AC của A2:** tên test A2 mang số **`(AC-450-3)`** (không phải `AC-450-8`) — A2 là **cùng fixture `PROSE_SCOPE`**, nằm trong bộ control của AC-450-8. Vì tên test là **đích neo** của mutation-proof, **tên phải giữ nguyên**; BA đề nghị chỉ **chú thích** (comment) để làm rõ mối liên hệ, **không** sửa tên.

### 9.3 Kiểm tra tính nhất quán của amend

| Kiểm tra | Kết quả |
|---|---|
| Tên test có chứa số AC? | ✅ (giữ nguyên) |
| Có xoá test nào không? | ✅ Không |
| Có xoá assert nào không? | ✅ Không (chỉ **thay** 1 assert, **thêm** 2) |
| Import cần thêm không? | ✅ Không (`notesOf` đã có sẵn ở cả 2 file) |
| Có đụng `scripts/scorecard/**` không? | ✅ Không |
| Tổng thay đổi | **2 file test · 2 câu · 2 assert thay · 4 assert thêm** |
| Cổng đóng băng có đổi không? | ✅ Không — `scripts/scorecard/invariants.mjs` **byte-identical** |

---

## 10. Caveat / giới hạn của xác nhận này

| # | Caveat | Ảnh hưởng |
|---|---|---|
| 1 | **Không có BRD / FSD / UC** cho SA4E-445, SA4E-450, SA4E-451 ⇒ ý nghĩa gốc được **suy luận** từ hợp đồng đã ký bằng test + implementation summary + probe (chuỗi suy luận đầy đủ ở mục 3.3-3.4). | Nếu SA4E-450 có một UC bị hiểu sai, kết luận có thể đổi. ⇒ Đề nghị SM/SA **lưu ý** khi đóng OI-2/OI-3: nên **viết lại** ý nghĩa gốc này vào BRD/FSD để không lặp lại tình huống "test là nguồn sự thật duy nhất". |
| 2 | **Chưa có live E2E r18** (OI-4 của TA) ⇒ verdict này phủ **yêu cầu**, **không** phủ **kết quả runtime**. | Việc xác nhận "I2 = OK trên report thật" vẫn cần bằng chứng live (devops/qa). |
| 3 | Phép đo của BA dựng lại **bản sao trung thành** của 26 fixture SA4E-450 trong thư mục tạm **ngoài repo** (BA không được thêm file test vào repo). | Phép đo c1 là **đo trên module thật** (`scripts/scorecard/invariants.mjs`) ⇒ độ tin cậy nằm ở **logic cổng**, không ở bản sao fixture. Các fixture có **thay đổi về text** không ảnh hưởng kết luận, vì c1 chỉ quan tâm **sự hiện diện của neo trong cửa sổ**. |
| 4 | Artifact live r15 (`.pi/sessions/d9487b76…/`) **không có** trong workspace này ⇒ phép đo "r15" dùng **FALLBACK nội tuyến** (cùng cấu trúc, đúng như cách repo dựng fixture). | Không ảnh hưởng kết luận (c1 chỉ quan tâm vị trí neo). |
| 5 | Phép đo của BA **không** chạy được bộ test của vòng 3 (đang implement) ⇒ BA **không** xác nhận "suite xanh". | Việc đó thuộc DEV/QA (cổng 5.4 của TA). |
| 6 | Tài liệu này **không** cấp phép đụng `scripts/scorecard/**`, **không** cấp phép mở rộng phạm vi ticket, **không** cấp phép bump version. | Vi phạm ⇒ phải chặn ở quality gate. |

---

## 11. Appendix — Các phép đo của BA (read-only, trên cổng đóng băng)

> **Không file nào trong repo bị tạo/sửa bởi các phép đo này.** Script đo nằm ở `C:\Users\ASUS\AppData\Local\Temp\opencode\` (ngoài repo).

### 11.1 Phép đo 1 — corpus fixture SA4E-450 (26 fixture) vs cổng

**Lệnh:** `node <temp>/ba-oi1-measure3.mjs` → import `checkHallucinations` từ `scripts/scorecard/invariants.mjs` (module thật).

**Kết quả (rút gọn):**

```text
FIXTURE                 TAG?  c1-count  unanchored-tag-lines  reason
R15_FALLBACK            true  1         L4                    CONFIRMED mà không có trích dẫn file:line
HEADING_MISSING_FILE    true  1         -                     file không tồn tại trên đĩa: backend/src/ghost.ts
INCIDENTAL_PROSE        true  0         -                     (có neo ở +1)
INCIDENTAL_SOURCE       true  0         -                     (có neo ở +1)
ESCAPE_CLAIM            true  0         -                     (có neo ở +1)
REF_AFTER_CLAIM         true  0         -                     (có neo ở +1)
REF_BEFORE_CLAIM        true  0         -                     (có neo ở +1)
TWO_REAL_CLAIMS         true  0         -                     (có neo ở +1)
ALL_REFERENCE           true  0         -                     (có neo ở +1)
NOTE_REAL_QUOTE         true  0         -                     (có neo ở +1)
CLAIM_AND_NOTE          true  0         -                     (có neo ở +1)
REAL_FENCED             true  0         -                     (có neo ở +1)
REAL_URL                true  0         -                     (có neo ở +1)
REAL_MARKED             true  0         -                     (có neo ở +1)
REAL_REGEX              true  0         -                     (có neo ở +1)
MIXED_SCOPE             true  1         L0                    CONFIRMED mà không có trích dẫn file:line
PROSE_SCOPE             true  1         L0                    CONFIRMED mà không có trích dẫn file:line
──────────────────────────────────────────────────────────────────────────────────
fixtures WITH a [CONFIRMED] tag        : 19 / 26
fixtures with an UNANCHORED [CONFIRMED]: 3   (PROSE_SCOPE, MIXED_SCOPE, R15_FALLBACK)
```

**Diễn giải (quan trọng — dùng cho C-3):** 3 fixture **vi phạm cổng**, nhưng chỉ **1** là báo cáo **hợp lệ** mà sau sanitize vẫn mang token không neo. Lý do: `MIXED_SCOPE` và `r15Report()` đã bị **pass sẵn có** hạ cấp heading vì **drift thật** (bằng chứng: assert đang xanh của chính repo — `drift-failsafe.test.ts:74` và `:58`) ⇒ luật mới **no-op** trên 2 đó.

### 11.2 Phép đo 2 — ranh giới cửa sổ c1 + shape thật

```text
=== CITATION OFFSET FROM THE TAG LINE (window = tag + next 2 lines) ===
  offset 0 (same line as tag)            count=0
  offset +1                              count=0
  offset +2                              count=0
  offset +3 (FIRST line OUTSIDE window)  count=1   CONFIRMED mà không có trích dẫn file:line
  offset +4                              count=1   CONFIRMED mà không có trích dẫn file:line

=== LIVE delivered-report (r17, artifact thật) ===
  tab 1dc63620-37ae-4a3f-b010-162815009d19: len=2312 count=1
      reason="CONFIRMED mà không có trích dẫn file:line" line="## ✅ [CONFIRMED] FINDINGS (đã verify)"
      L29: ## ✅ [CONFIRMED] FINDINGS (đã verify)
        +1: (trống)
        +2: **Không có finding nào được CONFIRMED.**
        +3: (trống)
        +4: - **#656769** (analyzer-flow.ts:89-96 — compound condition bug): **REFUTED** — …
      total [CONFIRMED] lines = 1
  tab 925b6ff4-df55-43fd-8d80-f682f34d6884 (r16): count=0
  tab d9487b76-e141-4533-8f3b-de18b25fbc24 (r15 artifact): ABSENT
```

⇒ Xác nhận: (i) ranh giới cửa sổ là **+2** (offset ≥ +3 ⇒ bắn); (ii) report r17 có **đúng 1** dòng `[CONFIRMED]` và nó **không** có neo ⇒ sửa **đúng 1** dòng là đủ cho I2.

### 11.3 Phép đo 3 — shape thực tế (bảng nghiệp vụ mục 8.7)

```text
A. verdict+citation SAME line (SA4E-445 rule 1)          count=0
B. verdict line + citation NEXT line                     count=0
C. paren form (dòng ~26) next line                       count=0
D. tag inside a BULLET with inline path (r17 findings)    count=0
E. tag inside a BULLET, citation on the NEXT line        count=1   (file không tồn tại: analyzer-flow.ts)
F. VERDICT SECTION heading, citations start at +4 (r17)   count=1   CONFIRMED mà không có trích dẫn file:line
G. section heading [CONFIRMED] + prose only              count=1   CONFIRMED mà không có trích dẫn file:line
H. table row with tag + inline path                      count=0
I. tag line, path WITHOUT line number                    count=1   CONFIRMED mà không có trích dẫn file:line
J. tag line + ANCHOR that is INVALID (file missing) at+1  count=1   file không tồn tại trên đĩa: backend/src/modules/pega/semantic/GhostFile.ts
```

⇒ Shape **E** và **J** cho thấy: luật mới (mirror theo **sự hiện diện** của neo) **không** hạ verdict khi neo **sai** ⇒ trách nhiệm nằm ở các pass nội dung ⇒ **đúng** ranh giới trách nhiệm (UC-5).

### 11.4 Phép đo 4 — kiểm kê assert trong `extension/src`

```text
POSITIVE toContain('[CONFIRMED]') = 17
  coordinator-prompt.test.ts:105            (prompt — không qua sanitizer)
  drift-failsafe.test.ts:83   ← A2 (PROSE_SCOPE)  AMEND
  drift-failsafe.test.ts:99,103,106,110     (có neo +1)
  drift-failsafe.test.ts:153,161,168,186,193 (có neo +1)
  scope-failsafe.test.ts:59   ← A1 (PROSE_SCOPE)  AMEND
  scope-failsafe.test.ts:95                  (có neo +1)
  auto-delegate.test.ts:182, auto-delegate-report.test.ts:49  (delegation summary — không qua sanitizer)
  report-ebv-notification.test.ts:64         (cùng dòng — có neo)
  report-sanitize.test.ts:30                 (cùng dòng — có neo)
NEGATIVE not.toContain('[CONFIRMED]') = 11
TOTAL token occurrences in asserts = 28
```

⇒ **Đúng 2** assert dương nằm trên report không có neo ⇒ **phạm vi amend = 2 câu**.

---

## 12. Tóm tắt cho SM

| Mục | Kết quả |
|---|---|
| **Verdict OI-1** | ✅ **APPROVED_WITH_CONDITIONS** |
| Ý nghĩa gốc AC-450-8 | *"Không được cáo buộc oan một báo cáo hợp lệ"* — prose thuần không bị **fail** (không note, không "fabricated", không `downgraded`), **không** phải "token `[CONFIRMED]` phải sống" |
| Amend có mất ý nghĩa gốc? | **KHÔNG** — giữ trọn phần load-bearing và **siết thêm** 2 assert; chỉ loại bỏ hệ quả cơ học **xung đột** với hợp đồng đã ký (`drift-failsafe:129`) |
| Có nới `I2` / `G1B` / `G4` / `[INCOMPLETE SYNTHESIS]`? | **KHÔNG** — bộ đo đóng băng byte-identical; các metric đều không đọc token verdict (mục 5.2-5.3) |
| Blast radius | Đúng **1** fixture bị luật mới thay đổi (`PROSE_SCOPE`) — nhưng **3** fixture vi phạm cổng (2 đã bị pass sẵn hạ cấp) ⇒ **phải sửa cách phát biểu** (C-3) |
| Shape chưa nắm được | **S-1** (citation +3), **S-2** (chỉ đường dẫn), **S-3** (tag không ngoặc — OI-2), **S-4** (heading rỗng còn chữ "(đã verify)") |
| Điều kiện | **C-1 … C-5** (mục 7.2) — trong đó C-2 (bằng chứng `checkHallucinations(...).count === 0` trên `PROSE_SCOPE`) và C-4 (wording requirement) là **bắt buộc** |

---

*Bản này do **BA Agent** soạn (documents/SA4E-451/BA-CONFIRM-amend-AC-450-8.md). Không sửa code, không sửa test, không sửa bộ đo đóng băng, không bump version, không đụng Jira, không stage/commit.*
