# TA REVIEW v3 — SA4E-451 — bản vá gốc còn lại của lớp I2 `c1`

> **Phạm vi:** THIẾT KẾ (review) — KHÔNG implement code. Tài liệu này là đặc tả để DEV implement.
> **Bộ đo:** `scripts/scorecard/**` là bộ đo ĐÓNG BĂNG — KHÔNG sửa, KHÔNG đụng.
> **Ngày:** 2026-12-11 · **Vòng:** 3 · **Agent:** TA

---

## 0. VERDICT

| Mục | Kết luận |
|---|---|
| **Verdict** | **APPROVED (thiết kế)** — với 2 điều kiện bắt buộc (C1, C2) + 2 câu test phải AMEND |
| Giả thuyết nguyên nhân gốc của SM | **XÁC NHẬN** — đúng, và còn **thiếu 2 facet** (F-A, F-B) mà chính bản vá nếu thiếu sẽ không bắt được lỗi |
| Luật vá | **UNANCHORED VERDICT** — trung hòa token `[CONFIRMED]` không có neo (đổi thành `[UNVERIFIED]`) |
| Detector citation | **SUPERSET thật — và đo ra EXACT PARITY** (0 mismatch / 38 form) với bộ đo đóng băng |
| Rendering | **ĐỔI** (`[CONFIRMED]` → `[UNVERIFIED]`), **KHÔNG bỏ** — đo được: bỏ ⇒ `headingIndex() = -1` (mất heading) |
| Note in-band | **KHÔNG** ghi note — dòng không bị coi là "fabricated" |
| `downgraded` | **KHÔNG tăng** — bằng chứng: `flagSummaryHeader` (report-sanitize.ts:72-79) chỉ chạy khi `downgraded > 0` và ghi nhãn **"fabricated citation(s)"** — tăng ⇒ nhãn SAI |
| Bảng control | **XANH toàn bộ** — đo được: luật mới chạm **đúng 1** fixture (PROSE_SCOPE), **21/22** fixture còn lại **byte-identical** |
| AC mới | **AC-451-11 … AC-451-18** (8 AC, tất cả end-to-end, KHÔNG gọi regex trực tiếp) |
| Mutation | **M9 … M15** (7 mutation — 1 mutation / 1 quy tắc production) |
| AC-450-8 | **BẮT BUỘC amend** (không có phương án thay thế khả thi — xem `2.9) |

### 0.1. Hai điều kiện bắt buộc (CONDITIONS) — nếu không, verdict hạ xuống CHANGES REQUESTED

| # | Điều kiện | Vì sao bắt buộc |
|---|---|---|
| **C1** | Marker của luật mới phải **case-INSENSITIVE** (`/[CONFIRMED]/i`), **KHÔNG** tái dùng `BRACKET_TAG` (= `/[CONFIRMED]/`, case-SENSITIVE) của `report-verdict-marker.ts:27` | Facet **F-A**: `### ✅ [confirmed] FINDINGS` là **vô hình** với extension nhưng **có** với bộ đo ⇒ nếu dùng marker case-sensitive, lỗi vẫn lọt |
| **C2** | Detector phải **mirror bộ đo đóng băng** (COLON + PAREN, đủ cả range), đặt trong **1 file mới** `report-verdict-anchor.ts` — **KHÔNG** tái dùng `citesOf` | `citesOf` (finding-citations.ts:150-159) **hụt 15/38 form** mà bộ đo nhận ⇒ dùng nó sẽ trung hòa oan các dòng bộ đo chấp nhận |

### 0.2. Bằng chứng đo được (không suy đoán)

Mọi con số dưới đây do **probe read-only** chạy trên **module thật** (bộ đo đóng băng `checkHallucinations` + sanitizer thật `sanitizeReport`):

| # | Phép đo | Kết quả |
|---|---|---|
| M1 | Bộ đo trên report r17 gốc | gate = **1** — `CONFIRMED mà không có trích dẫn file:line` |
| M2 | `sanitizeReport(r17)` hiện tại | gate = **1**, `downgraded = 0**, output **byte-identical** với raw ⇒ **không pass deterministic nào bắt được** |
| M3 | Luật mới trên r17 | gate **1 → 0**, `downgraded = 0` (không đổi), không note |
| M4 | Detector mới vs bộ đo (38 form citation) | **0 mismatch ⇒ EXACT PARITY** |
| M5 | `citesOf` vs bộ đo (38 form citation) | **15 mismatch ⇒ KHÔNG dùng được** |
| M6 | Bảng control (22 fixture) | Luật mới chạm **1** (PROSE_SCOPE), **21 fixture còn lại byte-identical** |
| M7 | Idempotence | hits₁ = 1, hits₂ = 0, byte-identical = **true** |
| M8 | Rendering REMOVE (giả thuyết SM) | gate = 0 **nhưng** `headingIndex() = **-1** ⇒ **mất heading** |
| M9 | Rendering REPLACE (đề xuất TA) | gate = 0 **và** `headingIndex() = **28** ⇒ heading còn tìm thấy |
| M10 | Facet F-A (`[confirmed]` lowercase) | gate = 1 (bộ đo thấy) ⇒ cần marker case-insensitive |
| M11 | Facet F-B (citation ở +3) | gate = 1 ⇒ lỗ hổng **không chỉ ở heading** |

---

## 1. NGUYÊN NHÂN GỐC — ĐÃ XÁC NHẬN

### 1.1. Chuỗi mắt xích (đọc từ code, không phải suy đoán)

Bộ đo đóng băng quét I2 như sau (`scripts/scorecard/invariants.mjs:77-89`):

```text
checkHallucinations(reportText, repoRoot, rows)
  → lines = reportText.split(/?
/)
  → for every line i: if (!/[CONFIRMED]/i.test(lines[i])) continue;   // L83 — CASE-INSENSITIVE
       checkConfirmedLine(lines, i, repoRoot, seen, violations)          // L23-37
         cites = extractCitations(citationWindow(lines, i))               // L14-16 — dòng i + 2 dòng kế tiếp
         if (!cites.length) → violation "CONFIRMED mà không có trích dẫn file:line"   // L27  ← LỚP LỖI còn lại
         else → validateCitation(cite) → violation nếu file thiếu / dòng vượt file
```

Extension hiện tại **không** có pass nào tương ứng với nhánh `!cites.length`:

| # | Mắt xích | Vị trí | Tại sao lỗi lọt |
|---|---|---|---|
| L1 | `downgradeMarkerBlocks` **bỏ qua** dòng là heading | `report-sanitize.ts:60` | `if (isVerdictHeading(lines[i]!)) continue;` — heading đương cho scope pass |
| L2 | `downgradeConfirmedScopes` xử lý heading theo **scope** (block + ancestor) | `report-confirmed-pass.ts:109-113` | không có block ⇒ không có gì để fail ⇒ heading giữ nguyên |
| L3 | `headingClaimFailure` chỉ fail heading **có citation riêng** | `report-heading-claim.ts:47-51` | heading **không** có citation riêng ⇒ trả `undefined` ⇒ heading giữ `[CONFIRMED]` |
| L4 | `confirmedScopes()` đọc mảng `lines` **GỐC** | `report-confirmed-scope.ts:75-83` | pass nào đọc `out` (text đã đổi) thì phải chạy **SAU** |

⇒ **Kết luận:** tồn tại một lớp lỗi chưa ai sở hữu — **verdict tag không có neo** (unanchored verdict).

### 1.2. Bằng chứng live (r17)

Report giao cho người dùng (artifact `.pi/sessions/1dc63620-37ae-4a3f-b010-162815009d19/delivered-report.json`), đo bằng bộ đo đóng băng:

```text
L28:
L29: ## ✅ [CONFIRMED] FINDINGS (đã verify)
L30:
L31: **Không có finding nào được CONFIRMED.**
L32:
L33: - **#656769** (analyzer-flow.ts:89-96 — compound condition bug): **REFUTED** — …
L35: Tất cả 9 KB entries còn lại đều là **NO FINDINGS** hoặc **UNVERIFIED**.
```

- Cửa sổ c1 của L29 = **L29 + L30 + L31** ⇒ **KHÔNG có anchor** ⇒ c1-a bắn.
- Citation thật nằm ở **L33 = +4** ⇒ **ngoài cửa sổ +2**.
- Đo: `gate(raw) = 1`, `gate(sanitizeReport(raw)) = 1`, `downgraded = 0`, output **byte-identical**.
- ⇒ `c3` (nguyên nhân gốc vòng trước) **đã được vá đúng** và **không** liên quan ở đây: census r17 = 10 dòng, 2 mandatory, **c3 = 0**.

### 1.3. HAI FACET BỔ SUNG (TA tự phát hiện — SM chưa nêu)

> Hai facet này **không** làm sai giả thuyết của SM; chúng làm **rõ** rằng bản vá phải rộng hơn hẹp hơn. Bản vá hẹp (chỉ heading) hoặc dùng marker của extension sẽ **không** bắt được lỗi.

#### F-A — Marker: bộ đo case-INSENSITIVE, extension case-SENSITIVE

| Nơi | Marker | `[confirmed]` (lowercase) |
|---|---|---|
| Bộ đo đóng băng | `/[CONFIRMED]/i` (`invariants.mjs:83`) | **BẮT** (bộ đo thấy) |
| Extension | `BRACKET_TAG = /[CONFIRMED]/` (`report-verdict-marker.ts:27`) — case-SENSITIVE | **KHÔNG** thấy |

Đo: `### ✅ [confirmed] FINDINGS` ⇒ gate = 1 (bộ đo thấy) ⇒ **c1 bắn** trong khi extension không hề biết dòng đó là verdict.
⇒ **Luật mới BẮT BUỘC dùng marker case-insensitive riêng.** KHÔNG tái dùng `BRACKET_TAG` (đó là điều kiện **C1**).

#### F-B — Lỗ hổng KHÔNG chỉ ở heading: dòng thường cũng hở khi citation nằm ngoài cửa sổ

`downgradeMarkerBlocks` (`report-sanitize.ts:56-69`) xử lý dòng thường, nhưng nó dựa vào `blockFailure` — tức là "block có claim không verify được", **KHÔNG** phải "dòng có tag mà không có neo".

Đo (facet F-B, dòng thường — không phải heading):
- citation ở **+3** ⇒ gate = **1** ⇒ c1 bắn, extension không bắt.
- citation ở **+1** ⇒ gate = 0 ⇒ giữ token (đúng).

⇒ **Luật mới phải áp cho MỌI dòng mang tag**, không chỉ heading. (Heading chỉ là một *shape* của lỗi, không phải toàn bộ lớp lỗi.)

### 1.4. Cái KHÔNG phải nguyên nhân gốc (đã loại trừ bằng đo)

| Giả thuyết | Kết luận | Bằng chứng |
|---|---|---|
| `c3` (dropped verified) bị tái phát | **LOẠI** | census r17: **c3 = 0**; `droppedVerifiedViolations` (invariants-citations.mjs:166-180) không phụ thuộc token `[CONFIRMED]` (chỉ dòng KB-id / basename) |
| `c2` (KB-ID content mismatch) là nguyên nhân | **LOẠI** | `c2` chỉ quét dòng có `VERDICT_RE = /[(CONFIRMED|REFUTED|CORRECTED)]/i`; r17 không có KB-id trên dòng heading |
| Việc token bị "xóa" làm giảm G2/G3/G4 | **LOẠI** | `computeG2/`computeG4` tính từ **rows** (`metrics.mjs:33,103`), **không** đọc report text; `computeG3` chỉ dùng report text cho `userMetScopes` (`mentionsGolden` — theo basename + dòng, **không** theo verdict tag) |
| G1B / `G4 ≥ 85%` / `[INCOMPLETE SYNTHESIS]` liên quan | **LOẠI** | không đọc verdict tag; **không được nới** (ràng buộc đã chốt) |

> **Ghi chú phạm vi c2 (điều kiện biên):** sau khi trung hòa, dòng đó **không còn** khớp `VERDICT_RE` ⇒ **rời khỏi tập quét của c2**. Đây là **đặc tính CÓ SẴN** của extension: `downgradeLine` (`report-verdict-marker.ts:102-109`) cũng xoá token `CONFIRMED` theo cùng cơ chế ⇒ hành vi c2 **không đổi** so với trước bản vá. Không có hành vi mới nào.

---

<!-- TA enrichment: phần 2 — đặc tả luật vá -->

---

## 2. ĐẶC TẢ LUẬT VÁ

### 2.1. LUẬT (trung hòa token — "UNANCHORED VERDICT")

> **LUẬT:** Với mỗi dòng `i` của report, nếu `i` chứa **một** verdict tag `[CONFIRMED]` (không phân biệt hoa/thường) **và** cửa sổ trích dẫn của `i` (**dòng `i` + 2 dòng kế tiếp** — đúng cửa sổ của bộ đo) **KHÔNG chứa** neo trích dẫn nào theo tập chấp nhận của bộ đo ⇒ **mọi** occurrence của tag trên dòng `i` trở thành `[UNVERIFIED]`.

| Thuộc tính | Giá trị | Lý do (đo được) |
|---|---|---|
| Marker | `/\[CONFIRMED]/i` — **case-insensitive** | điều kiện **C1** / facet **F-A** |
| Cửa sổ | dòng `i` + **2** dòng kế tiếp (`i, i+1, i+2`) | `invariants.mjs:11,14-16` — phải **bằng** bộ đo, lệch 1 dòng là sai |
| Tập neo | **mirror** `COLON_CITE_RE + `PAREN_CITE_RE` | điều kiện **C2** / M4, M5 |
| Rendering | **ĐỔI** → `[UNVERIFIED]` (mọi occurrence trên dòng) | M8, M9 |
| Note in-band | **KHÔNG** | dòng không bị coi là fabricated |
| `downgraded` | **KHÔNG tăng** | `flagSummaryHeader` (report-sanitize.ts:72-79) chỉ chạy khi `downgraded > 0` và ghi nhãn **"fabricated citation(s)"** |
| Xoá nội dung | **KHÔNG** — dòng được giữ nguyên ngoài token | fail-safe: finding thật không bị xoá |
| Phạm vi | **MỌI dòng** mang tag (không chỉ heading) | facet **F-B** |

### 2.2. File MỚI — 1 implementation duy nhất

```text
extension/src/pi-workflow/peer/report-verdict-anchor.ts      ← MỚI (1 file, 1 concern)
```

> **KHÔNG** nhân bản regex vào `finding-citations.ts`; **KHÔNG** sửa `report-verdict-marker.ts`; **KHÔNG** sửa `report-confirmed-pass.ts`.
> Tiền lệ: `report-verdict-denial.ts` (SA4E-451 vòng 1-2) — mỗi luật một file, một bộ test riêng.

**Hợp đồng nguồn (bắt buộc — mutation M9…M15 neo vào đúng các dòng này):**

```ts
/**
 * SA4E-451 — the UNANCHORED VERDICT rule.
 *
 * THE DEFECT (the live r17 report): a verdict tag [CONFIRMED] that carries NO
 * citation anchor in the gate's window (the line + the next 2 lines) is a claim
 * the report cannot back. Every deterministic pass of the sanitizer checks the
 * CONTENT of a claim (the file exists / the range holds the quote / the scope
 * verifies) — NONE of them checks the PRESENCE of the anchor ⇒ the tag survived
 * and the frozen I2 gate (c1) fired on the DELIVERED report.
 *
 * THE RULE: a verdict tag with no anchor in its window is DEMOTED to
 * [UNVERIFIED]. It is never deleted, never labelled "fabricated" and never
 * counted as a downgrade (the finding may be perfectly real — only its VERDICT
 * is unbacked).
 *
 * THE DETECTOR IS A MIRROR OF THE FROZEN GATE (scripts/scorecard/invariants.mjs):
 * the marker, the window and the anchor set are the gate's own. A mirror ⇒ the
 * rule demotes EXACTLY the lines the gate flags — never more (no false
 * demotion) and never less (the fix really works).
 */

/** The verdict tag of the FROZEN gate — CASE-INSENSITIVE (the gate uses /\[CONFIRMED\]/i). */
export const ANCHORED_VERDICT_TAG = /\[CONFIRMED\]/i;

/** The same tag for the replacement — EVERY occurrence of the line. */
export const ANCHORED_VERDICT_TAG_G = new RegExp(ANCHORED_VERDICT_TAG.source, 'gi');

/**
 * The citation anchor — an EXACT mirror of the frozen COLON_CITE_RE + PAREN_CITE_RE
 * (scripts/scorecard/invariants-citations.mjs:11,14).
 */
export const ANCHOR_CITATION_RE =
  /[A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+(?::\d+(?:[ \t]*[-–—][ \t]*\d+)?|[ \t]*[`'"]?[ \t]*\([ \t]*(?:dòng|dong|line)[ \t]*~?[ \t]*\d+(?:[ \t]*[-–—][ \t]*\d+)?[ \t]*\))/i;

/** The citation window of the gate (the line + the next 2 lines). */
export const ANCHOR_WINDOW = 2;

/** The demoted tag — the verdict is demoted, never deleted. */
export const ANCHORED_VERDICT_REPLACEMENT = '[UNVERIFIED]';

/** True when the window of the line holds NO citation anchor. */
export function windowHasNoAnchor(lines: readonly string[], index: number): boolean {
  const window = lines.slice(index, index + 1 + ANCHOR_WINDOW).join('\n');
  return !ANCHOR_CITATION_RE.test(window);
}

/** True when the line carries a verdict tag that has NO anchor in its window. */
export function isUnanchoredVerdict(lines: readonly string[], index: number): boolean {
  if (!ANCHORED_VERDICT_TAG.test(lines[index] ?? '')) return false;
  return windowHasNoAnchor(lines, index);
}

/** The demoted line — EVERY tag of the line becomes [UNVERIFIED]. */
export function demoteUnanchoredVerdict(line: string): string {
  return line.replace(ANCHORED_VERDICT_TAG_G, ANCHORED_VERDICT_REPLACEMENT);
}

/** The pass: every UNANCHORED verdict tag of the text is demoted. */
export function demoteUnanchoredVerdicts(text: string): string {
  const lines = text.split('\n');
  return lines
    .map((line, i) => (isUnanchoredVerdict(lines, i) ? demoteUnanchoredVerdict(line) : line))
    .join('\n');
}
```

**Ràng buộc bắt buộc khi implement:**

| # | Ràng buộc | Vì sao |
|---|---|---|
| 1 | Tách theo `'\n'` (KHÔNG `/\r?\n/`) và nối lại bằng `'\n'` | `report-sanitize.ts:116` dùng `split('\n')` ⇒ giữ nguyên CRLF. Dùng `/\r?\n/` sẽ **đổi line-ending của cả report** (mất CRLF) — hỏng byte ngoài ý muốn |
| 2 | File ≤ 200 dòng | chuẩn dự án |
| 3 | Mỗi hàm ≤ 20 SLOC — hàm nào dài hơn ⇒ **tách** | chuẩn dự án |
| 4 | Tên hàm `demote*` (KHÔNG `downgrade*`) | `downgrade*` là từ khoá của cơ chế **có** bộ đếm — tránh lẫn |

---

<!-- TA enrichment: `2.3-2.5 -->

### 2.3. Detector — bằng chứng SUPERSET (thực ra là EXACT PARITY)

**Phép đo** (probe read-only, 38 form citation, so sánh 3 detector trên **cùng** một chuỗi):

| Detector | Kết quả | Kết luận |
|---|---|---|
| Bộ đo đóng băng `extractCitations` (`invariants-citations.mjs:45-50`) | — | chuẩn |
| **Detector mới** (`ANCHOR_CITATION_RE`) | **0 mismatch / 38 form** | **EXACT PARITY** ⇒ SUPERSET thật (SM yêu cầu ≥ SUPERSET) |
| `citesOf` hiện có (`finding-citations.ts:150-159`) | **15 mismatch / 38 form** | **KHÔNG dùng được** |

**9 form bộ đo nhận mà `citesOf` BỎ SÓT (tiêu biểu):**

```text
src/a.ts (dòng 26)      src/a.ts (dong 26)      src/a.ts (line 26)
src/a.ts (dòng ~26)     src/a.ts (dòng 12-34)   config/app.cfg:12
build.gradle:3          app.kt:9                x.rs:4
```

⇒ Vì **EXACT PARITY**, luật mới **không thể** trung hòa một dòng mà bộ đo chấp nhận ⇒ **không có false neutralization** (fail-safe bên "finding thật").

### 2.4. Rendering — VÌ SAO ĐỔI, KHÔNG BỎ (đo trên report r17 thật)

| Phương án | gate sau | `headingIndex()` | Heading sau khi sửa | Idempotent |
|---|---|---|---|---|
| **REMOVE** (giả thuyết SM — xoá token, nén khoảng trắng) | 0 ✔ | **-1 (KHÔNG tìm thấy)** ✘ | — | ✔ |
| **REPLACE** (đề xuất TA — `[CONFIRMED]` → `[UNVERIFIED]`) | 0 ✔ | **28 (TÌM THẤY)** ✔ | `## ✅ [UNVERIFIED] FINDINGS (đã verify)` | ✔ |

**Vì sao REMOVE là sai (không chỉ "ít rủi ro" — nó SAI):**

Helper fail-safe dùng chung `headingIndex()` (`sa4e-450-report-helpers.ts:22-26`) dựa vào `VERDICT_HEADING_RE` (`L19`):

```ts
const VERDICT_HEADING_RE = /^\s*#{1,6}\s.*(?:CONFIRMED|UNVERIFIED|CÓ THẬT|ĐÃ XÁC NHẬN)/i;
```

`[UNVERIFIED]` **khớp** regex này ⇒ heading vẫn tìm thấy. Còn REMOVE thì heading thành `## ✅  FINDINGS (đã verify)` — **không** chứa marker nào ⇒ `headingIndex()` trả **-1** ⇒ mọi test fail-safe đang đọc heading bằng chỉ số sẽ đọc **dòng cuối cùng** (undefined) ⇒ hỏng âm thầm.

⇒ **Quyết định: ĐỔI (`[UNVERIFIED]`).** Không ghi note in-band ⇒ `notesOf()` không đổi; `ALREADY_NOTED_RE` (`report-block-downgrade.ts:83`) **không** khớp `[UNVERIFIED]` ⇒ không tương tác với cơ chế note.

### 2.5. Thứ tự pass — LUẬT MỚI CHẠY CUỐI CÙNG, TRÊN TEXT CUỐI

```text
sanitizeReport(text, workspaceRoot, sessionId)                      [report-sanitize.ts:114]
  ├─ lines = text.split('\n')            ← GỐC (readonly)
  ├─ out   = [...lines]
  ├─ runDowngradePasses(lines, out, ...)   ← các pass hiện có (đọc lines GỐC, ghi vào out)
  ├─ body  = flagSummaryHeader(out.join('\n'), downgraded)   (nếu downgraded > 0)
  ├─ finalizeText(body, ...)               ← addSystemChecks + flagSummaryHeader
  └─ demoteUnanchoredVerdicts(<text cuối>)  ← ★ PASS MỚI — CUỐI CÙNG, chỉ đổi text
```

**Vì sao phải cuối cùng (4 lý do, đều có bằng chứng):**

| # | Lý do | Bằng chứng |
|---|---|---|
| 1 | Các pass hiện có có thể **tự xử lý** dòng đó (ghi note + downgrade + tăng bộ đếm). Luật mới chạy trước sẽ **giật trước** ⇒ mất note và mất bộ đếm | đo: MIXED_SCOPE — nếu luật chạy trước `runDowngradePasses` thì heading bị demote ⇒ `hasVerdictMarker` = false ⇒ scope pass **bỏ qua** ⇒ không có NOTE, `downgraded = 0` (thay vì 2) ⇒ mutation **M13** đỏ |
| 2 | `confirmedScopes()` đọc mảng `lines` **GỐC** (`report-confirmed-scope.ts:75-83`) ⇒ pass mới **không** được phép ghi vào `lines` | tránh được bằng cách chạy sau |
| 3 | Text cuối là text **được giao** (artifact `delivered-report.json`) ⇒ luật phải đo trên đúng text đó | `turn-visible-prompt.ts:127` → `turn-report-sanitize.ts:34` → `sanitizeReport(...).text` → `persistDeliveredReport` |
| 4 | `addSystemChecks` (`report-sanitize-system-checks.ts:68-79`) và `flagSummaryHeader` có thể **sửa** dòng ⇒ cửa sổ phải đo trên layout cuối | chạy cuối ⇒ đúng |

---

<!-- TA enrichment: `2.6-2.9 -->

### 2.6. Bộ đếm `downgraded` — KHÔNG tăng (và vì sao điều này quan trọng)

| Cơ chế | Vị trí | Hành vi |
|---|---|---|
| `runDowngradePasses` trả về tổng số marker bị hạ | `report-sanitize.ts:82-102` | **KHÔNG** gọi từ luật mới |
| `flagSummaryHeader` | `report-sanitize.ts:72-79` | chạy **chỉ khi** `downgraded > 0` ⇒ ghi `[SYSTEM-CHECK: N fabricated citation(s)/block(s) removed or downgraded]` |
| `guardReportContent` | `report-write-guard-content.ts:53-56` | ghi note `"confirmed marker(s) were downgraded to UNVERIFIED — the cited file/line/symbol does not exist"` ⇒ **chỉ** khi `downgraded > 0` |

⇒ Nếu luật mới tăng bộ đếm, report sẽ bị dán nhãn **"fabricated"** — **SAI** (dòng đó chưa chắc là fabricated; nó chỉ là **không có neo**).
⇒ **Bắt buộc:** luật mới **không** tăng `downgraded`, **không** ghi note ⇒ cả 2 nhãn "fabricated" ở trên đều **không** kích hoạt. (Đo: PROSE_SCOPE sau luật mới: `downgraded = 0`, không có NOTE, không có chuỗi "fabricat".)

### 2.7. Điểm nối (call site) — đúng 2 dòng trong 1 file

```diff
--- a/extension/src/pi-workflow/peer/report-sanitize.ts
+++ b/extension/src/pi-workflow/peer/report-sanitize.ts
@@ import @@
 import { blockFailure } from './report-block-verdict.js';
+import { demoteUnanchoredVerdicts } from './report-verdict-anchor.js';
@@ sanitizeReport @@
   const body = downgraded > 0 ? flagSummaryHeader(out.join('\n'), downgraded) : out.join('\n');
-  return { text: finalizeText(body, downgraded, workspaceRoot, sessionId), downgraded };
+  return { text: demoteUnanchoredVerdicts(finalizeText(body, downgraded, workspaceRoot, sessionId)), downgraded };
 }
```

**KHÔNG** sửa: `report-verdict-marker.ts`, `report-confirmed-pass.ts`, `report-heading-claim.ts`, `finding-citations.ts`, `report-confirmed-scope.ts`, `scripts/scorecard/**`.

### 2.8. Đường đi end-to-end (bằng chứng luật mới **có** tới được cổng)

```text
worker/coordinator report
  → turn-visible-prompt.ts:127  sanitizeVisibleReport(raw, ...)
      → turn-report-sanitize.ts:34  sanitizeReport(text, ...).text
          → turn-visible-prompt.ts:40  persistDeliveredReport(..., guarded, ...)
              → .pi/sessions/<tab>/delivered-report.json
                  → scripts/scorecard (bộ đo đóng băng) đọc CHÍNH text này
```

⇒ Sửa `sanitizeReport` là **đủ** để I2 xanh ở cổng. **KHÔNG** cần sửa bộ đo, **KHÔNG** cần sửa `delivered-report-store.ts`.

### 2.9. AMEND AC-450-8 — BẮT BUỘC (không có phương án thay thế khả thi)

**Vì sao bắt buộc:** `sa4e-450-sanitizer-drift-failsafe.test.ts:26` **import bộ đo đóng băng** và `L129` assert `checkHallucinations(r.text, REPO).count === 0` ⇒ hợp đồng **"báo cáo sau sanitize PHẢI thỏa I2"** **đã tồn tại** trong repo từ SA4E-450. Fixture `PROSE_SCOPE` (`sa4e-450-real-fixtures.ts:121-125`) **vi phạm chính hợp đồng đó** ⇒ đây **không** phải "hợp đồng sai" mà là **fixture còn sót** từ trước khi lớp lỗi c1 được định nghĩa.

**Hai câu test phải amend (KHÔNG xoá, KHÔNG đổi tên):**

| # | File | Test name | Dòng | Sửa |
|---|---|---|---|---|
| A1 | `extension/src/pi-workflow/__tests__/sa4e-450-sanitizer-scope-failsafe.test.ts` | `(AC-450-8) the CONTROL: a heading WITHOUT a citation + pure prose never fails` | 56-61 | `expect(r.text).toContain('[CONFIRMED]')` → `expect(r.text).not.toContain('[CONFIRMED]')` + `expect(r.text).toContain('[UNVERIFIED]')` |
| A2 | `extension/src/pi-workflow/__tests__/sa4e-450-sanitizer-drift-failsafe.test.ts` | `(AC-450-3) pure prose under a confirmed heading is never failed` | 79-84 | như trên |

**Các assert PHẢI giữ nguyên (đây mới là ý nghĩa gốc của 2 câu test):**

```ts
expect(r.downgraded).toBe(0);                                  // vẫn 0 — luật mới KHÔNG tính là downgrade
expect(r.text).not.toContain('no file:symbol citation');       // prose vẫn KHÔNG bị fail
// + mới (bắt buộc):
expect(notesOf(r.text)).toEqual([]);                            // KHÔNG note in-band
expect(r.text).not.toMatch(/fabricat/i);                       // KHÔNG nhãn fabricated
```

> ⚠️ Tên test nói "**never fails**" — đó là **ý nghĩa gốc**: prose không bị **fail** (không bị dán nhãn fabricated). Việc **hạ tag** (không có neo) **KHÔNG phải** là fail ⇒ **tên test vẫn đúng**, chỉ assert về token phải cập nhật.

---

<!-- TA enrichment: `3 — AC -->

---

## 3. ACCEPTANCE CRITERIA — AC-451-11 … AC-451-18

### 3.0. Yêu cầu chung cho mọi AC mới

| # | Yêu cầu | Vì sao |
|---|---|---|
| 1 | **End-to-end**: gọi `sanitizeReport()` (hàm production thật) — **KHÔNG** gọi regex/detector trực tiếp | AC phải chứng minh **hành vi quan sát được**, không chứng minh "regex đúng" |
| 2 | Oracle của "I2 còn sạch" là **bộ đo đóng băng** `checkHallucinations` — **đọc**, không sửa | đo đúng bằng thứ đo |
| 3 | Mọi AC mới **không** được phép **xóa** hoặc **làm yếu** assert của AC cũ | không nới I2 / G1B / `G4 ≥ 85%` |
| 4 | Tên test **phải chứa số AC** (VD: `(AC-451-11) …`) | harness mutation dò tên test để chứng minh "đỏ có TÊN AC" |

**File test mới:** `extension/src/pi-workflow/__tests__/sa4e-451-unanchored-verdict.test.ts`
**File fixture mới:** `extension/src/pi-workflow/__tests__/helpers/sa4e-451-r17-fixture.ts`

> Fixture **phải được pin trong repo** (không đọc `.pi/sessions/` ở test — đó là thư mục runtime, không nằm trong git). Fixture mới chứa **đúng** shape live r17 (L28…L35).

### 3.1. AC-451-11 — Luật bắt được (end-to-end)

**Test:** `(AC-451-11) an UNANCHORED verdict tag is demoted to [UNVERIFIED]`

```ts
const r = sanitizeReport(R17_REPORT, REPO);
expect(r.text).not.toContain('[CONFIRMED]');
expect(r.text).toContain('[UNVERIFIED]');
expect(r.downgraded).toBe(0);          // bộ đếm KHÔNG đổi
expect(notesOf(r.text)).toEqual([]);   // KHÔNG note in-band
expect(r.text).not.toMatch(/fabricat/i);
expect(r.text).toContain('#656769');   // nội dung finding KHÔNG bị xoá
```

**Fixture `R17_REPORT` (pin shape live r17):**

```text
## ✅ [CONFIRMED] FINDINGS (đã verify)

**Không có finding nào được CONFIRMED.**

- **#656769** (analyzer-flow.ts:89-96 — compound condition bug): **REFUTED** — citation không khớp với code thực tế, conditions[] không tồn at file này (SYSTEM-CHECK UNVERIFIED).

Tất cả 9 KB entries còn lại đều là **NO FINDINGS** hoặc **UNVERIFIED**.
```

> Fixture này mô phỏng đúng lỗi: tag ở dòng 0, citation thật ở **+4** ⇒ ngoài cửa sổ +2.

### 3.2. AC-451-12 — Detector là SUPERSET của bộ đo (KHÔNG trung hòa oan)

**Test:** `(AC-451-12) a line the frozen gate accepts is NEVER demoted`

```ts
// 1) neo dạng PAREN — bộ đo nhận, citesOf KHÔNG nhận
const r = sanitizeReport(PAREN_ANCHOR_REPORT, REPO);
expect(r.text).toContain('[CONFIRMED]');                 // tag phải sống
expect(checkHallucinations(r.text, REPO).count).toBe(0);

// 2) bảng 22 form citation — với mỗi form, tag phải sống
for (const form of CITATION_FORMS) {
  const out = sanitizeReport(`## ✅ [CONFIRMED] FINDINGS\n- Source: ${form}\n`, REPO);
  expect(out.text).toContain('[CONFIRMED]');
}
```

`CITATION_FORMS` = 22 form lấy từ probe đo (bao gồm `(dòng 26)`, `(dong 26)`, `(line 26)`, `(dòng ~26)`, `(dòng 12-34)`, `config/app.cfg:12`, `build.gradle:3`, `app.kt:9`, `x.rs:4` …).

### 3.3. AC-451-13 — Blast radius: control xanh + idempotence

**Test:** `(AC-451-13) every green control is byte-identical and the pass is idempotent`

```ts
// 1) mọi control xanh: tag của chúng phải SỐNG và bộ đếm phải khớp giá trị đo ở `5
for (const [text, downgraded] of GREEN_CONTROLS) {
  const r = sanitizeReport(text, REPO);
  expect(r.downgraded).toBe(downgraded);
  if (/\[CONFIRMED\]/i.test(text)) expect(r.text).toContain('[CONFIRMED]');
}

// 2) idempotence
const once = sanitizeReport(R17_REPORT, REPO).text;
expect(sanitizeReport(once, REPO).text).toBe(once);
```

### 3.4. AC-451-14 — Rendering: ĐỔI, không bỏ (heading còn tìm thấy)

**Test:** `(AC-451-14) the verdict heading stays discoverable after the demotion`

```ts
const r = sanitizeReport(R17_REPORT, REPO);
const i = headingIndex(r.text);
expect(i).toBeGreaterThanOrEqual(0);              // REMOVE ⇒ -1 ⇒ test này đỏ
expect(r.text.split('\n')[i]).toContain('[UNVERIFIED]');
expect(r.text.split('\n')[i]).toContain('FINDINGS');   // nội dung heading được giữ
```

### 3.5. AC-451-15 — Thứ tự pass (luật mới KHÔNG giật trước pass hiện có)

**Test:** `(AC-451-15) the existing passes keep their behaviour (the rule never pre-empts them)`

```ts
const r = sanitizeReport(MIXED_SCOPE, REPO);
expect(r.downgraded).toBe(2);                                        // scope pass vẫn hạ
expect(notesOf(r.text).some((l) => l.includes(`${PEGA_SIM}:84-87`))).toBe(true);  // vẫn có note
```

> Nếu luật mới chạy **trước** `runDowngradePasses`: heading bị demote ⇒ `hasVerdictMarker` = false ⇒ scope pass bỏ qua ⇒ `downgraded = 0`, **không có note** ⇒ test đỏ ⇒ mutation **M13** được chứng minh.

### 3.6. AC-451-16 — Hợp đồng I2 end-to-end (bộ đo đóng băng làm oracle)

**Test:** `(AC-451-16) the frozen I2 gate is clean on the sanitized report`

```ts
expect(checkHallucinations(sanitizeReport(R17_REPORT, REPO).text, REPO).count).toBe(0);
expect(checkHallucinations(sanitizeReport(PROSE_SCOPE, REPO).text, REPO).count).toBe(0);
```

### 3.7. AC-451-17 — Bộ đếm KHÔNG đổi, KHÔNG nhãn "fabricated"

**Test:** `(AC-451-17) the demotion is NOT counted as a downgrade and writes NO label`

```ts
const r = sanitizeReport(R17_REPORT, REPO);
expect(r.downgraded).toBe(0);
expect(notesOf(r.text)).toEqual([]);            // canonical NOTE: '[SYSTEM-CHECK UNVERIFIED —'
expect(r.text).not.toContain('[SYSTEM-CHECK:');  // nhãn "fabricated citation(s)" của flagSummaryHeader
expect(r.text).not.toMatch(/fabricat/i);
```

### 3.8. AC-451-18 — Prompt: chặn shape tại nguồn + budget pins giữ nguyên

**Test:** `(AC-451-18) the citation contract forbids a verdict tag on a section title (and the budget pins hold)`

```ts
expect(WORKER_FINDINGS_CITATION_CONTRACT).toContain('[CONFIRMED] belongs to a finding line');
expect(WORKER_FINDINGS_VERIFY_DIRECTIVE.length).toBeLessThanOrEqual(1200);   // pin sẵn có — 1186
expect(WORKER_SCOPE_TABLE_CONTRACT.length).toBeLessThanOrEqual(300);         // pin sẵn có — 278
expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).not.toContain('belongs to a finding line');
expect(WORKER_SCOPE_TABLE_CONTRACT).not.toContain('belongs to a finding line');
```

### 3.9. Bảng tổng hợp AC

| AC | Nội dung | Test | Nguồn rủi ro mà AC chặn |
|---|---|---|---|
| **AC-451-11** | Luật bắt được; nội dung không bị xoá | `sa4e-451-unanchored-verdict.test.ts` | lỗi gốc không được tái phát |
| **AC-451-12** | Detector là superset của bộ đo | cùng file | trung hòa oan một finding thật |
| **AC-451-13** | Control xanh + idempotence | cùng file | hỏng hàng loạt fail-safe của SA4E-450 |
| **AC-451-14** | Rendering đổi (không bỏ) | cùng file | hỏng âm thầm các test đọc heading theo chỉ số |
| **AC-451-15** | Thứ tự pass | cùng file | mất note + mất bộ đếm của pass hiện có |
| **AC-451-16** | I2 sạch end-to-end (bộ đo làm oracle) | cùng file | "đã sửa" nhưng cổng vẫn đỏ |
| **AC-451-17** | Bộ đếm không đổi, không nhãn fabricated | cùng file | dán nhãn SAI vào report người dùng đọc |
| **AC-451-18** | Prompt + budget | `sa4e-445-uat-part19-replay-4a-prompt-summary-index.test.ts` (mở rộng) | tái phát shape tại nguồn; vỡ budget |

---

<!-- TA enrichment: `4 — mutation -->

---

## 4. MUTATION PROOF — M9 … M15 (7 mutation, 1 mutation / 1 quy tắc production)

### 4.0. Kỷ luật bắt buộc (giữ nguyên kỷ luật của harness hiện có)

| # | Kỷ luật | Nơi kiểm |
|---|---|---|
| 1 | **CONTROL** (chưa mutate) phải **XANH** — không xanh ⇒ mutation **không được tính** | `sa4e-451-mutation-proof.cjs:130-134` |
| 2 | **MUTATED** phải **ĐỎ** **và** tên test đỏ phải **chứa số AC** | `:136-138` (`named = after.names.some((n) => n.includes(m.ac))`) |
| 3 | File phải được **restore BYTE-EXACT** (SHA-256 trước == sau), restore nằm trong `finally` | `:139-143` |
| 4 | **Residue = 0** (bảng SHA cuối) | `:161-164` |
| 5 | **KHÔNG** đụng git (không checkout/reset/restore/stash) | `:15-18` |

### 4.1. Bổ sung vào `sa4e-451-mutation-cases.cjs`

```js
const TESTS = [
  'src/pi-workflow/__tests__/sa4e-451-verifier-refuted-verdict.test.ts',
  'src/pi-workflow/__tests__/sa4e-451-invariant-rows.test.ts',
  'src/pi-workflow/__tests__/sa4e-451-r16-replay.test.ts',
  'src/pi-workflow/__tests__/sa4e-451-denial-heuristic.test.ts',
  'src/pi-workflow/__tests__/sa4e-451-unanchored-verdict.test.ts',   // ← MỚI (AC-451-11..17)
];
```

> `M1…M8` (vòng 1-2) **giữ nguyên** — không sửa, không xoá.

### 4.2. Bảng mutation M9 … M15

| # | File | `from` → `to` | AC đích | Quy tắc production bị nhắm |
|---|---|---|---|---|
| **M9** | `peer/report-verdict-anchor.ts` | `export const ANCHORED_VERDICT_TAG = /\[CONFIRMED\]/i;` → `export const ANCHORED_VERDICT_TAG = /\[CONFIRMED\]/;` | **AC-451-11** | **R1** — marker case-insensitive (facet F-A) |
| **M10** | `peer/report-verdict-anchor.ts` | bỏ nhánh PAREN của `ANCHOR_CITATION_RE` (xem `4.3) | **AC-451-12** | **R2** — detector mirror bộ đo |
| **M11** | `peer/report-verdict-anchor.ts` | `export const ANCHOR_WINDOW = 2;` → `export const ANCHOR_WINDOW = 0;` | **AC-451-13** | **R3** — cửa sổ +2 |
| **M12** | `peer/report-verdict-anchor.ts` | `export const ANCHORED_VERDICT_REPLACEMENT = '[UNVERIFIED]';` → `export const ANCHORED_VERDICT_REPLACEMENT = '';` | **AC-451-14** | **R4** — rendering đổi (không bỏ) |
| **M13** | `peer/report-sanitize.ts` | `const lines = text.split('\n');` → `const lines = demoteUnanchoredVerdicts(text).split('\n');` | **AC-451-15** | **R5** — thứ tự pass (cuối cùng) |
| **M14** | `peer/report-sanitize.ts` | `return { text: demoteUnanchoredVerdicts(finalizeText(body, downgraded, workspaceRoot, sessionId)), downgraded };` → `return { text: finalizeText(body, downgraded, workspaceRoot, sessionId), downgraded };` | **AC-451-16** | **R6** — điểm nối (rule phải được gọi) |
| **M15** | `peer/report-sanitize.ts` | `…, downgraded };` → `…, downgraded: downgraded + 1 };` (cùng dòng với M14) | **AC-451-17** | **R7** — bộ đếm **không** được tăng |

### 4.3. Anchors chính xác cho M10 và M13 (phải UNIQUE trong file)

**M10** — `from` = nhánh PAREN của `ANCHOR_CITATION_RE` (đúng 1 occurrence; ký tự backtick nằm trong lớp ký tự):

```text
|[ 	]*[`'"]?[ 	]*([ 	]*(?:dòng|dong|line)[ 	]*~?[ 	]*d+(?:[ 	]*[-–—][ 	]*d+)?[ 	]*))
```

`to` = `|` ⇒ detector chỉ còn nhánh COLON.

**M13** — `from` = 3 dòng đầu của `sanitizeReport` (đúng 1 occurrence):

```text
  const lines = text.split('\n');
  const out = [...lines];
  const downgraded = runDowngradePasses(lines, out, workspaceRoot, sessionId);
```

`to` = dòng đầu thay bằng `const lines = demoteUnanchoredVerdicts(text).split('\n');` (2 dòng sau giữ nguyên).

> ⛔ **Lưu ý về `to` của M13:** mutation này làm luật chạy **trước** `runDowngradePasses`. Vì `demoteUnanchoredVerdicts` là idempotent, lời gọi ở cuối vẫn còn nhưng **không còn tác dụng** ⇒ hệ quả đo được: MIXED_SCOPE mất NOTE + `downgraded = 0` ⇒ **AC-451-15 đỏ**. Đây chính là bằng chứng AC-451-15 ghim **thứ tự**, không chỉ ghim "rule có chạy".

### 4.4. Kỳ vọng của proof (bảng phải ra)

| Mutation | CONTROL | MUTATED | Test đỏ (phải chứa AC) | Restore | Residue |
|---|---|---|---|---|---|
| M9 | PASS | FAIL | chứa **AC-451-11** | byte-exact | 0 |
| M10 | PASS | FAIL | chứa **AC-451-12** | byte-exact | 0 |
| M11 | PASS | FAIL | chứa **AC-451-13** | byte-exact | 0 |
| M12 | PASS | FAIL | chứa **AC-451-14** | byte-exact | 0 |
| M13 | PASS | FAIL | chứa **AC-451-15** | byte-exact | 0 |
| M14 | PASS | FAIL | chứa **AC-451-16** | byte-exact | 0 |
| M15 | PASS | FAIL | chứa **AC-451-17** | byte-exact | 0 |

```text
SA4E-451 — the AC-451-9 mutation proof (15 mutations)
…
15/15 PROVEN
--- residue verify: CLEAN (0 residue) ---
EXITCODE=0
```

> **MỘT mutation / MỘT quy tắc:** R1…R7 là 7 quy tắc production **độc lập**; M9…M15 mỗi cái nhắm **đúng 1** quy tắc. **KHÔNG** có mutation nào nhắm 2 quy tắc (VD: đổi cả marker **và** window trong một mutation sẽ không chứng minh được quy tắc nào).

---

<!-- TA enrichment: `5 — control matrix -->

---

## 5. BẢNG CONTROL — XANH TOÀN BỘ (đo được, không suy đoán)

### 5.1. Ma trận ở mức fixture (đo bằng module thật + bộ đo đóng băng)

Cột `gate(RAW)` = bộ đo trên fixture **chưa** qua sanitizer; `gate(SAN)` = bộ đo trên output **sau** sanitizer (trạng thái thật); `hits` = số dòng luật mới can thiệp; `down` = bộ đếm `downgraded`.

| Fixture | gate(RAW) | gate(SAN) | hits | down(SAN) | Kết luận |
|---|---|---|---|---|---|
| **PROSE_SCOPE** | **1** (`CONFIRMED mà không có trích dẫn file:line`) | **1** | **1** | 0 | ★ **RED — được vá** ⇒ gate 1 → 0 |
| MIXED_SCOPE | 1 | 0 | 0 | 2 | unchanged (đã xử lý bởi pass hiện có) |
| r15Report() | 1 | 0 | 0 | 5 | unchanged |
| REAL_FENCED | 0 | 0 | 0 | 0 | unchanged |
| REAL_MARKED | 0 | 0 | 0 | 0 | unchanged |
| REAL_URL | 0 | 0 | 0 | 0 | unchanged |
| REAL_REGEX | 0 | 0 | 0 | 0 | unchanged |
| ABSENCE | 0 | 0 | 0 | 0 | unchanged |
| INCIDENTAL_PROSE | 0 | 0 | 0 | 0 | unchanged |
| INCIDENTAL_SOURCE | 0 | 0 | 0 | 0 | unchanged |
| HEADING_WRONG_RANGE | 0 | 0 | 0 | 2 | unchanged |
| HEADING_MISSING_FILE | **1** (`file không tồn tại: backend/src/ghost.ts`) | 0 | 0 | 2 | unchanged (đã xử lý) |
| SUBJECT_SOURCE_MIRROR | 0 | 0 | 0 | 2 | unchanged |
| F01_BLANK_IN_FENCE | 0 | 0 | 0 | 0 | unchanged |
| F01_UNCLOSED_FENCE | 0 | 0 | 0 | 0 | unchanged |
| ESCAPE_CLAIM | 0 | 0 | 0 | 2 | unchanged |
| REF_AFTER_CLAIM | 0 | 0 | 0 | 0 | unchanged |
| REF_BEFORE_CLAIM | 0 | 0 | 0 | 0 | unchanged |
| TWO_REAL_CLAIMS | 0 | 0 | 0 | 0 | unchanged |
| ALL_REFERENCE | 0 | 0 | 0 | 2 | unchanged |
| NOTE_REAL_QUOTE | 0 | 0 | 0 | 0 | unchanged |
| CLAIM_AND_NOTE | 0 | 0 | 0 | 0 | unchanged |
| **TỔNG 22 fixture** | — | — | **1** | — | **21/22 fixture byte-identical** |

### 5.2. Bảng control ở mức TEST (file + test name) — tất cả **XANH**

**`extension/src/pi-workflow/__tests__/sa4e-450-sanitizer-scope-failsafe.test.ts`**

| # | Test name | Kết quả sau bản vá |
|---|---|---|
| C1 | `(AC-450-8) a heading with its own citation is verified as its own claim` | XANH (đã xanh) |
| C2 | `(AC-450-8) the CONTROL: a heading whose file does NOT exist still fails` | XANH (đã xanh) |
| C3 | `(AC-450-8) the CONTROL: a heading WITHOUT a citation + pure prose never fails` | **AMEND (A1)** |
| C4 | `(AC-450-1b) a blank line INSIDE the fence never cuts the evidence in two` | XANH (đã xanh) |
| C5 | `(AC-450-1b) an UNCLOSED fence at EOF is evidence too` | XANH (đã xanh) |
| C6 | `(AC-450-1b) the CONTROL: the same fence without a blank line` | XANH (đã xanh) |
| C7 | `(AC-450-7h) an incidental mention of a second real file never blames a REAL finding` | XANH (đã xanh) |
| C8 | `(AC-450-7h) the MIRROR of the escape stays RED (the subject must be backed)` | XANH (đã xanh) |

**`extension/src/pi-workflow/__tests__/sa4e-450-sanitizer-drift-failsafe.test.ts`**

| # | Test name | Kết quả sau bản vá |
|---|---|---|
| C9 | `(AC-450-1) the fenced code is judged alone: an inline anchor cannot cancel the drift` | XANH (đã xanh) |
| C10 | `(AC-450-2) the absence wording no longer suppresses a fenced drift` | XANH (đã xanh) |
| C11 | `(AC-450-3) every block of the confirmed scope is verified and labelled` | XANH (đã xanh) |
| C12 | `(AC-450-3) a drift in a sub-block downgrades the shared heading, never a sibling` | XANH (đã xanh) |
| C13 | `(AC-450-3) pure prose under a confirmed heading is never failed` | **AMEND (A2)** |
| C14 | `(AC-450-4) the sanitizer is idempotent (a second run changes nothing)` | XANH (đã xanh) |
| C15 | `(AC-450-5) a REAL finding is never downgraded` | XANH (đã xanh) |
| C16 | `(AC-450-6) a real citation that shares the scope is never labelled` | XANH (đã xanh) |
| C17 | `(AC-450-1) F-03 is verified too (it repeats the F-01 quote)` | XANH (đã xanh) |
| C18 | `(AC-450-7) the escape is closed: a claim that owns no anchor is never skipped in silence` | XANH (đã xanh) |
| C19 | `(AC-450-7b) a reference citation is never blamed (no false downgrade)` | XANH (đã xanh) |
| C20 | `(AC-450-7c) two claims with two real quotes are never downgraded` | XANH (đã xanh) |
| C21 | `(AC-450-7d) a reference never steals the anchor of the claim it follows` | XANH (đã xanh) |
| C22 | `(AC-450-7e) the escape is closed: a block whose citations are all notes is never skipped` | XANH (đã xanh) |
| C23 | `(AC-450-7f) a note whose file holds the real quote is never failed` | XANH (đã xanh) |
| C24 | `(AC-450-7g) a block that has a claim keeps its note unblamed` | XANH (đã xanh) |

**`extension/src/pi-workflow/peer/__tests__/report-sanitize.test.ts`**

| # | Test name | Kết quả sau bản vá |
|---|---|---|
| C25 | `downgrades [CONFIRMED] with a non-existent file citation` | XANH (có neo ⇒ luật mới **không** chạm) |
| C26 | `downgrades [CONFIRMED] citing a line beyond the file length` | XANH (có neo) |
| C27 | `keeps [CONFIRMED] whose citation verifies` | XANH (có neo) |
| C28 | `is a no-op when there is no [CONFIRMED] tag` | XANH (không có tag) |
| C29 | `D5: downgrades the REAL UAT report (heading marker + evidence on the next line)` | XANH (marker title-case, **không** phải tag ngoặc) |
| C30 | `D5: keeps a report whose citations really exist` | XANH (có neo) |

**`extension/src/pi-workflow/peer/__tests__/report-sanitize-claim.test.ts`**

| # | Test name | Kết quả sau bản vá |
|---|---|---|
| C31 | `downgrades the REAL false-positive report (title-case marker + unsupported claim)` | XANH (title-case) |
| C32 | `keeps "Confirmed as intended / not a bug" untouched (it denies a defect)` | XANH |
| C33 | `reports an injection claim with no file:line evidence as unsupported` | XANH |
| C34 | `reports a claim that cites only non-query lines as unsupported` | XANH |
| C35 | `reports a claim that cites only parameterized queries as contradicted` | XANH |
| C36 | `does not touch a block that makes no injection claim` | XANH |
| C37 | `KEEPS a true injection finding (the cited site is really injectable)` | XANH |
| C38 | `downgrades a title-case marker whose citation does not exist` | XANH (title-case ⇒ **không** phải tag ngoặc) |
| C39 | `downgrades a title-case marker that cites nothing` | XANH (title-case) |
| C40 | `keeps a title-case marker whose citation verifies` | XANH (có neo) |
| C41 | `leaves a prose mention of CONFIRMED alone` | XANH (prose, **không** có ngoặc) |

**`extension/src/pi-workflow/__tests__/sa4e-445-uat-round62-sanitizer-bare-file-kb-id.test.ts`**

| # | Test name | Kết quả sau bản vá |
|---|---|---|
| C42 | `REPLAY: the three fabricated citations of the live report are labelled` | XANH |
| C43 | `REPLAY: the REAL citations are NOT labelled and NOT changed (0 false positive)` | XANH |
| C44 | `the bare-file label NEVER deletes the line (the SCOPE CLEAN row survives)` | XANH |
| C45 | `a FULL path that does not exist keeps the OLD behaviour (the row is replaced)` | XANH |
| C46 | `sanitizeVisibleReport(text, root, sessionId) produces a [SYSTEM-CHECK: ...] label` | XANH |
| C47 | `the 2-argument call stays backward compatible (no throw)` | XANH |
| C48 | `a DENIAL line is never labelled` | XANH |
| C49 | `sanitizing twice does not duplicate the labels (idempotency)` | XANH |
| C50 | `a member access is NOT a file citation (shape.pyFlowActionName)` | XANH |

**`extension/src/pi-workflow/__tests__/sa4e-445-uat-round621-hm3-sanitizer.test.ts`**

| # | Test name | Kết quả sau bản vá |
|---|---|---|
| C51 | `(HM3-1) one line carries BOTH the file label AND the unknown KB id` | XANH |
| C52 | `(HM3-1b) the sanitizing is idempotent (the labels are never duplicated)` | XANH |
| C53 | `(HM3-2) a report WITHOUT [CONFIRMED] is still sanitized on disk` | XANH |
| C54 | `(HM3-3) backend\\src\\foo.ts:12 is NOT a bare file` | XANH |
| C55 | `(HM3-3b) a real bare citation IS still detected` | XANH |

### 5.3. HAI câu test được AMEND (duy nhất trong toàn bộ corpus)

| # | File | Test name | Dòng | Assert đổi | Assert **giữ nguyên** |
|---|---|---|---|---|---|
| **A1** | `extension/src/pi-workflow/__tests__/sa4e-450-sanitizer-scope-failsafe.test.ts` | `(AC-450-8) the CONTROL: a heading WITHOUT a citation + pure prose never fails` | 56-61 | `toContain('[CONFIRMED]')` → `not.toContain('[CONFIRMED]')` **+** `toContain('[UNVERIFIED]')` | `downgraded === 0`, `not.toContain('no file:symbol citation')`, **+** `notesOf === []`, **+** `not /fabricat/i` |
| **A2** | `extension/src/pi-workflow/__tests__/sa4e-450-sanitizer-drift-failsafe.test.ts` | `(AC-450-3) pure prose under a confirmed heading is never failed` | 79-84 | như trên | như trên |

> ⛔ **KHÔNG được** xoá test, **KHÔNG được** đổi tên test, **KHÔNG được** xoá assert nào — chỉ **thay** assert về token và **thêm** assert mới.

### 5.4. Cổng chất lượng cho DEV (bắt buộc chạy trước khi trả kết quả)

```text
1. vitest: toàn bộ extension/src/pi-workflow/__tests__/sa4e-450-*.test.ts   ⇒ XANH (trừ 2 câu đã amend)
2. vitest: peer/__tests__/report-sanitize.test.ts + report-sanitize-claim.test.ts ⇒ XANH
3. vitest: sa4e-445-uat-round62-sanitizer-bare-file-kb-id.test.ts + sa4e-445-uat-round621-hm3-sanitizer.test.ts ⇒ XANH
4. vitest: sa4e-451-unanchored-verdict.test.ts (MỚI) ⇒ XANH, 8/8 AC
5. node extension/src/pi-workflow/__tests__/helpers/sa4e-451-mutation-proof.cjs ⇒ 15/15 PROVEN, residue CLEAN, EXITCODE=0
6. toàn bộ extension suite ⇒ XANH (không regression ngoài 2 câu amend)
7. git status ⇒ CHỈ có 3 file mới + 5 file sửa (xem `6.1); KHÔNG stage/commit
```

---

<!-- TA enrichment: `6 — blast radius -->

---

## 6. BLAST RADIUS — FILE INVENTORY, RỦI RO, OPEN ISSUES

### 6.1. File được phép TẠO / SỬA (đóng băng danh sách này)

| # | Hành động | File | Ghi chú |
|---|---|---|---|
| 1 | **TẠO** | `extension/src/pi-workflow/peer/report-verdict-anchor.ts` | production — 1 luật, ~70 dòng |
| 2 | **TẠO** | `extension/src/pi-workflow/__tests__/sa4e-451-unanchored-verdict.test.ts` | test — AC-451-11…17 |
| 3 | **TẠO** | `extension/src/pi-workflow/__tests__/helpers/sa4e-451-r17-fixture.ts` | fixture pin shape live r17 |
| 4 | **SỬA** | `extension/src/pi-workflow/peer/report-sanitize.ts` | **+1 import, +1 call** (2 dòng) |
| 5 | **SỬA** | `extension/src/pi-workflow/__tests__/helpers/sa4e-451-mutation-cases.cjs` | +1 đường dẫn test, +7 mutation (M9…M15) |
| 6 | **SỬA** | `extension/src/pi-workflow/__tests__/sa4e-450-sanitizer-scope-failsafe.test.ts` | amend A1 (1 assert) |
| 7 | **SỬA** | `extension/src/pi-workflow/__tests__/sa4e-450-sanitizer-drift-failsafe.test.ts` | amend A2 (1 assert) |
| 8 | **SỬA** | `extension/src/pi-workflow/peer/findings-directive.ts` | +1 câu trong `WORKER_FINDINGS_CITATION_CONTRACT` |

### 6.2. File TUYỆT ĐỐI KHÔNG được đụng

```text
scripts/scorecard/**                                    ← bộ đo đóng băng
extension/src/pi-workflow/peer/small-tier-coordinator-prompt.ts
extension/src/__tests__/chat/**
extension/src/pi-workflow/__tests__/sa4e-445-uat-vong25-replay-fix3-verdict-tokens.test.ts
package.json / version                                   ← KHÔNG bump version
documents/SA4E-445/scorecards/*, STATUS.json, RUN-LOG.md, Jira
```

⇒ **KHÔNG** stage / commit / push / tag / merge.

### 6.3. Blast radius đo được

**a) 28 assert chứa `[CONFIRMED]` trong `extension/src` — phân loại:**

| Nhóm | Số | Điều kiện | Kết quả |
|---|---|---|---|
| Assert `toContain('[CONFIRMED]')` trên report **có neo** trong cửa sổ | 12 | neo ở dòng tag hoặc +1/+2 | **KHÔNG bị đụng** (probe: hits = 0) |
| Assert `toContain('[CONFIRMED]')` trên report **KHÔNG có neo** | **2** | PROSE_SCOPE (A1, A2) | **AMEND** (duy nhất) |
| Assert `not.toContain('[CONFIRMED]')` | 9 | — | không ảnh hưởng |
| Assert trên **prompt** (không đi qua sanitizer) | 2 | `sa4e-445-uat-round6-pillar3-coordinator-prompt.test.ts:105` | **KHÔNG** bị đụng (prompt ≠ report) |
| Assert trên **delegation summary** (không đi qua sanitizer) | 2 | `auto-delegate.test.ts:182`, `auto-delegate-report.test.ts:49` | **KHÔNG** bị đụng — `delegation-summary.ts` **không** import `sanitizeReport` (đã kiểm tra) |

**b) Ảnh hưởng lên metric (đã kiểm tra từng metric):**

| Metric | Nguồn | Ảnh hưởng? |
|---|---|---|
| **I2 / c1** | `checkHallucinations(reportText, …)` | **CÓ** — đây chính là lớp lỗi cần sửa ⇒ gate **1 → 0** |
| I2 / c2 | `kbIdMismatchViolations` | Không có hành vi mới (xem ghi chú `1.4) |
| I2 / c3 | `droppedVerifiedViolations` | **KHÔNG** — không đọc verdict tag |
| G1 | `computeG1` | **KHÔNG** |
| G2 | `computeG2(rows)` | **KHÔNG** — tính từ rows, không đọc report text |
| G3 | `computeG3(rows, reportText)` | **KHÔNG** — `m` tính từ rows; `userMetScopes` dùng `mentionsGolden` (basename + dòng) |
| G4 | `computeG4(rows)` | **KHÔNG** |
| G5 | `computeG5(rows)` | **KHÔNG** |
| I1 | gates build/test | **KHÔNG** |

⇒ **Không có metric nào bị GIẢM** ⇒ `G4 ≥ 85%`, `G1B`, `[INCOMPLETE SYNTHESIS]` **không bị nới** (đồng thời **không cần** đụng tới).

**c) Ảnh hưởng lên người dùng đọc report:**

- Report **mất** nhãn `[CONFIRMED]` ở đúng dòng không có neo ⇒ nhãn đó **không có bằng chứng** ⇒ hạ xuống `[UNVERIFIED]` là **đúng**.
- Report **giữ nguyên** mọi nội dung, **không** mất dòng nào, **không** có note mới ⇒ người dùng không bị dán nhãn "fabricated" sai.

### 6.4. OPEN ISSUES (có owner + ngày mục tiêu)

| # | Vấn đề | Owner | Ngày mục tiêu | Ghi chú |
|---|---|---|---|---|
| **OI-1** | Amend AC-450-8 (A1, A2) là **thay đổi một AC đã ký** ⇒ cần BA xác nhận ý nghĩa gốc của "never fails" | **ba-agent** | trước khi merge | Bằng chứng: `drift-failsafe.test.ts:129` đã assert I2 = 0 ⇒ hợp đồng đã tồn tại |
| **OI-2** | Cổng c1 chỉ nhìn **tag ngoặc** `[CONFIRMED]`; marker title-case / tiếng Việt **không** bị cổng nhìn thấy ⇒ không thuộc phạm vi ticket này | **ba-agent** (backlog) | 2026-12-18 | Ticket mới, **KHÔNG** mở rộng SA4E-451 |
| **OI-3** | Luật hạ tag khi neo nằm ngoài cửa sổ +2 ⇒ một finding **thật** có citation ở dòng +3 vẫn mất nhãn CONFIRMED | **sa-agent** (backlog) | 2026-12-18 | Giảm thiểu: prompt AC-451-18 (citation phải ở **cùng dòng** với tag — đúng contract đã có sẵn) |
| **OI-4** | Probe **không** thay thế được một **live E2E** ⇒ cần chạy live r18 để xác nhận `I2 = 0` trên report thật | **devops-agent** + **qa-agent** | sau khi merge | Không được coi là "đã xong" khi chỉ có probe |

### 6.5. ĐIỀU KIỆN ĐỂ IMPLEMENT (checklist cho DEV)

```text
[ ] 1. Tạo report-verdict-anchor.ts theo ĐÚNG hợp đồng nguồn ở `2.2 (không tự đổi tên hằng — mutation neo vào tên)
[ ] 2. Tách/nối bằng split('\n') / join('\n')  (KHÔNG dùng regex \r?\n — giữ CRLF)
[ ] 3. Nối vào report-sanitize.ts: import + gọi ở LỚI NHẤT của finalizeText(...)
[ ] 4. KHÔNG tăng bộ đếm downgraded; KHÔNG ghi note
[ ] 5. Tạo fixture sa4e-451-r17-fixture.ts (pin shape r17, KHÔNG đọc .pi/sessions)
[ ] 6. Tạo test sa4e-451-unanchored-verdict.test.ts với 8 AC (tên test chứa số AC)
[ ] 7. Amend A1 + A2 (đổi 1 assert, thêm assert; KHÔNG xoá, KHÔNG đổi tên)
[ ] 8. Thêm M9…M15 vào sa4e-451-mutation-cases.cjs + đường dẫn test mới vào TESTS
[ ] 9. Chạy: 2 suite SA4E-450 + 2 suite sanitizer peer + 2 suite uat + suite mới
[ ] 10. Chạy: node extension/src/pi-workflow/__tests__/helpers/sa4e-451-mutation-proof.cjs
[ ]     ⇒ 15/15 PROVEN, residue CLEAN, EXITCODE=0
[ ] 11. Chạy TOÀN BỘ extension suite ⇒ xanh (ngoài 2 câu amend)
[ ] 12. git status ⇒ đúng 3 file mới + 5 file sửa; KHÔNG stage/commit
[ ] 13. Sửa findings-directive.ts: thêm câu (chỉ 1 câu) vào WORKER_FINDINGS_CITATION_CONTRACT
[ ] 14. KHÔNG bump version; KHÔNG sửa scorecard/**; KHÔNG sửa file cấm
```

---

<!-- TA enrichment: `7 — prompt -->

---

## 7. PROMPT — CHẶN SHAPE TẠI NGUỒN + CHỨNG MINH KHÔNG PHÁ BUDGET

### 7.1. CÓ sửa `findings-directive.ts` KHÔNG? — **CÓ**, đúng 1 câu, đúng 1 hằng

```ts
// extension/src/pi-workflow/peer/findings-directive.ts (L113-117)
export const WORKER_FINDINGS_CITATION_CONTRACT =
  '[CITATION CONTRACT] every [CONFIRMED] line carries path/to/file.ts:line ON THE SAME LINE (never on the next one); '
  + 'the FINAL report contains ALL 100% verified:true entries (the [VERIFIED FINDINGS] block) — never drop one; '
  + 'when you cite [#ID], use ONLY the file/function that KB entry #ID really holds (recall / [VERIFIED FINDINGS]) — '
  + 'NEVER borrow the content of another #ID from memory.';
```

⇒ **Thêm 1 câu** (đặt ở **cuối**, để không chạm 4 phrase pin):

```ts
  + 'NEVER borrow the content of another #ID from memory. '
  + '[CONFIRMED] belongs to a finding line, never to a section title; ';
```

**Vì sao câu này đúng:** shape live r17 **ĐÚNG** là tag ngoặc nằm trên **tiêu đề section**, còn finding nằm ở dòng +4. Câu này nói thẳng điều đó ⇒ giảm xác suất tái phát ở nguồn (luật deterministic vẫn là lưới an toàn).

> ⛔ **KHÔNG** đụng `WORKER_FINDINGS_VERIFY_DIRECTIVE` (1186/1200 — chỉ còn **14** ký tự headroom) và **KHÔNG** đụng `WORKER_SCOPE_TABLE_CONTRACT` (278/300).

### 7.2. Chứng minh budget (đo được)

| Hằng / prompt | Pin | Giá trị hiện tại | Sau bản vá | Kết luận |
|---|---|---|---|---|
| `WORKER_FINDINGS_VERIFY_DIRECTIVE` | **≤ 1200** (`aa1-aa7:382`, `part16:136`, `part17:167`, `part19:119`) | 1186 | 1186 | ✔ **KHÔNG đụng** (headroom 14) |
| `WORKER_SCOPE_TABLE_CONTRACT` | **≤ 300** (`part17:163`, `part19:120,142`) | 278 | 278 | ✔ **KHÔNG đụng** (headroom 22) |
| `WORKER_FINDINGS_CITATION_CONTRACT` | **KHÔNG có pin length** | 385 | **450** | ✔ không có pin length để phá |
| — 4 **phrase pin** của nó | `toContain` (`part19:132,134,136,137`) | 4/4 | **4/4 OK** (đo) | ✔ câu mới **thêm ở cuối** ⇒ không đụng phrase nào |
| `buildThinkingBudgetContinuationPrompt` | **KHÔNG có pin length** (chỉ `toContain`) | 1511 | 1576 | ✔ an toàn |
| `buildSmallTierCoordinatorPrompt` | **≤ 1800** (`round6-pillar3:101`) | — | không đổi | ✔ file cấm sửa, **không** import citation contract (đã kiểm tra bằng grep toàn repo) |
| `prefetchWorkerScope` | **≤ 1800** (`12factors-16k:119,129`, `aa1-aa7:428`) | — | không đổi | ✔ **không** liên quan citation contract |
| `generateSubagentBrief` | **≤ 8400** (`12factors-16k:106`) | — | không đổi | ✔ **không** import `findings-directive` |

**Bảng consumer của `WORKER_FINDINGS_CITATION_CONTRACT` (đã quét toàn repo — chỉ 3 consumer):**

| Consumer | Có pin length? | Ảnh hưởng |
|---|---|---|
| `peer/delegation-summary.ts:67` | **KHÔNG** (chỉ `toContain` tại `part19:147`) | ✔ an toàn |
| `pi-workflow-adapter/thinking-budget-cap.ts:96` | **KHÔNG** (chỉ `toContain`) | ✔ an toàn |
| `peer/spawn-async-report.ts:35` | **KHÔNG** | ✔ an toàn |

⇒ **Kết luận budget:** thay đổi prompt **KHÔNG** phá pin nào. Nó **KHÔNG** đụng 2 directive đang sát pin.

---

<!-- TA enrichment: `8 — phụ lục -->

---

## 8. PHỤ LỤC

### 8.1. Đối chiếu TỪNG CÂU HỎI CÒN MỞ CỦA SM

| # | Câu hỏi của SM | Trả lời | Mục |
|---|---|---|---|
| Q1 | **Chốt luật**: trung hòa token hay phương án khác? | **Trung hòa token** — luật "UNANCHORED VERDICT": mọi `[CONFIRMED]` (case-insensitive) trên dòng **không có neo trong cửa sổ +2** ⇒ thành `[UNVERIFIED]`. Không ghi note, không tăng bộ đếm, không xoá dòng | `2.1 |
| Q2 | **Rendering**: token bị bỏ hay đổi? | **ĐỔI** (`[CONFIRMED]` → `[UNVERIFIED]`). Đo: bỏ ⇒ `headingIndex() = -1` (mất heading, hỏng âm thầm); đổi ⇒ `headingIndex() = 28` | `2.4 |
| Q3 | **Có note in-band không?** | **KHÔNG** — dòng không bị coi là fabricated | `2.6 |
| Q4 | **`downgraded` có tăng không?** | **KHÔNG** — và đây là bắt buộc: `flagSummaryHeader` (report-sanitize.ts:72-79) + `guardReportContent` (report-write-guard-content.ts:53-56) chỉ ghi nhãn **"fabricated"** khi `downgraded > 0` ⇒ tăng là dán nhãn SAI | `2.6 |
| Q5 | **Detector citation**: phải là SUPERSET của bộ đo; nêu regex cụ thể + chỗ đặt; 1 implementation | `ANCHOR_CITATION_RE` (mirror `COLON_CITE_RE + `PAREN_CITE_RE`) — đặt ở **file MỚI** `extension/src/pi-workflow/peer/report-verdict-anchor.ts` (1 implementation; **KHÔNG** nhân bản vào `finding-citations.ts`). Đo: **EXACT PARITY** (0 mismatch / 38 form) ⇒ ⊇ bộ đo; `citesOf` hụt 15/38 ⇒ không dùng được | `2.2, `2.3 |
| Q6 | **Thứ tự pass** | Luật mới **CUỐI CÙNG**, trên **text cuối** (sau `runDowngradePasses`, sau `addSystemChecks`, sau `flagSummaryHeader`) | `2.5 |
| Q7 | **Idempotence** | Đo: hits₁ = 1, hits₂ = 0, byte-identical = **true** | `3.3 (AC-451-13) |
| Q8 | **AC-451-11+**: test end-to-end, không gọi regex trực tiếp | AC-451-11 … **AC-451-18** — tất cả gọi `sanitizeReport()` (hàm production thật); oracle của I2 là **bộ đo đóng băng** | `3 |
| Q9 | **Mutation M9+**: mỗi mutation nhắm đúng 1 quy tắc production; đỏ có TÊN AC; control xanh; restore byte-exact; residue 0 | **M9…M15** (7 mutation ↔ 7 quy tắc R1…R7); giữ nguyên kỷ luật của harness (control xanh / đỏ có tên AC / restore byte-exact / residue 0) | `4 |
| Q10 | **Bảng control phải xanh (file + test name)** | 55 control (C1…C55) theo file + test name; **21/22 fixture byte-identical**; **2 câu amend** (A1, A2) là cây duy nhất đổi | `5 |
| Q11 | **Blast radius** | 8 file được phép đụng; 28 assert `[CONFIRMED]` được phân loại; **không metric nào giảm** | `6 |
| Q12 | **Prompt**: có cần sửa `findings-directive.ts` không + chứng minh không phá budget pin + kiểm tra đúng con số pin | **CÓ** — đúng **1 câu** trong `WORKER_FINDINGS_CITATION_CONTRACT` (385 → 450). Pin đã kiểm tra trong repo: VERIFY **≤1200** (đang 1186, **không đụng**), SCOPE_TABLE **≤300** (đang 278, **không đụng**), CITATION_CONTRACT **không có pin length** (chỉ 4 phrase pin, đo 4/4 OK sau khi thêm) | `7 |
| Q13 | **Verdict** | **APPROVED (thiết kế)** — với 2 điều kiện bắt buộc C1, C2 + 2 câu amend A1, A2 + OI-1 (BA xác nhận amend) | `0, `0.1 |

### 8.2. Cách tái lập mọi phép đo

```text
# probe (read-only, NGOÀI repo — không chạm working tree)
node node_modules/vitest/vitest.mjs run \
  --config "C:\Users\ASUS\AppData\Local\Temp\opencode\ta-v3-probe\probe.vitest.config.ts" \
  --reporter=verbose

# probe #3 — parity detector mới vs bộ đo đóng băng (38 form)
# probe #4 — ma trận control 22 fixture (gate trước/sau, hits, downgraded)
# probe #5 — r17 thật: REMOVE vs REPLACE (gate + headingIndex)
# probe #6 — budget prompt (3 hằng + continuation prompt + 4 phrase pin)

# bằng chứng của SM (đã đối chiếu, đồng thuận)
documents/SA4E-445/evidence/tier1/c1-control-matrix.probe.test.ts + .log
documents/SA4E-445/evidence/tier1/c1-fix-hypothesis.probe.test.ts
documents/SA4E-445/evidence/tier1/i2-r17-rootcause-probe.probe.test.ts + .log
```

**Probe của TA nằm NGOÀI repo** (thư mục temp) ⇒ **không** thêm file nào vào working tree; **không** đụng `scripts/scorecard/**`.

### 8.3. Danh mục bằng chứng đã đọc (để reviewer kiểm chéo)

| Nhóm | File / dòng |
|---|---|
| Bộ đo (đóng băng) | `scripts/scorecard/invariants.mjs:11,14-16,23-37,77-89`; `invariants-citations.mjs:11,14,32,45-50,166-180`; `metrics.mjs:33,87-114`; `claim.mjs` (không phụ thuộc verdict tag) |
| Lỗ hổng | `peer/report-sanitize.ts:56-69,72-79,82-102,114-121`; `peer/report-confirmed-pass.ts:109-113`; `peer/report-heading-claim.ts:47-51`; `peer/report-confirmed-scope.ts:75-83`; `peer/report-verdict-marker.ts:14,27,87-92,102-109` |
| Detector hiện có (không dùng) | `peer/finding-citations.ts:33-34,100,150-159` |
| Fixture / control | `__tests__/helpers/sa4e-450-{fixtures,real-fixtures,ta-fixtures,claim-fixtures,report-helpers}.ts` |
| Test contract | `__tests__/sa4e-450-sanitizer-scope-failsafe.test.ts:39-61`; `__tests__/sa4e-450-sanitizer-drift-failsafe.test.ts:26,53-130` |
| Mutation harness | `__tests__/helpers/sa4e-451-mutation-cases.cjs`; `sa4e-451-mutation-proof.cjs:130-164` |
| Prompt / budget | `peer/findings-directive.ts:39-49,82-85,113-117`; `__tests__/sa4e-445-uat-part19-replay-4a-prompt-summary-index.test.ts:119-147`; `__tests__/sa4e-445-uat-part16.test.ts:136`; `__tests__/sa4e-445-uat-part17.test.ts:163-168`; `__tests__/sa4e-445-uat-aa1-aa7.test.ts:382,428`; `__tests__/sa4e-445-12factors-16k.test.ts:106,119,129` |
| Live r17 | `.pi/sessions/1dc63620-37ae-4a3f-b010-162815009d19/delivered-report.json` (L28…L35) |

### 8.4. Lịch sử thay đổi của tài liệu này

| Vòng | Nội dung |
|---|---|
| v3 (tài liệu này) | Xác nhận nguyên nhân gốc + 2 facet (F-A, F-B); đặc tả luật UNANCHORED VERDICT; AC-451-11…18; mutation M9…M15; bảng control 55 câu; prompt + chứng minh budget |

---

## 9. KẾT LUẬN

**APPROVED (thiết kế).**

Giả thuyết nguyên nhân gốc của SM là **đúng** và đã được **đo độc lập** bằng bộ đo đóng băng trên report live r17. Bản vá được đặc tả đủ để dev implement: 1 file production mới (`report-verdict-anchor.ts`), 2 dòng nối vào `report-sanitize.ts`, 8 AC end-to-end, 7 mutation, 1 câu prompt.

Ba điểm TA **siết chặt** so với giả thuyết ban đầu của SM — mỗi điểm đều có phép đo:
1. **Marker phải case-insensitive** (facet F-A) — nếu không, `### ✅ [confirmed] FINDINGS` vẫn lọt.
2. **Detector phải mirror bộ đo** — `citesOf` hụt 15/38 form ⇒ dùng nó sẽ trung hòa oan finding thật.
3. **Rendering phải ĐỔI, không BỎ** — bỏ token làm `headingIndex() = -1` ⇒ hỏng âm thầm các test fail-safe đọc heading theo chỉ số.

Và hai câu test của SA4E-450 **phải amend** (A1, A2) — không phải để nới I2, mà vì hợp đồng **"báo cáo sau sanitize phải thỏa I2"** đã **tồn tại** từ SA4E-450 (`drift-failsafe.test.ts:129`) và fixture `PROSE_SCOPE` vi phạm chính hợp đồng đó.

