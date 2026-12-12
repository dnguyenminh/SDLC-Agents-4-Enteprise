# QA VERIFY IMPLEMENTATION v3 — SA4E-451

> **Agent:** QA Agent · **Vai trò:** VERIFY ĐỘC LẬP (đọc spec + source + chạy thật + đo) — **KHÔNG** sửa code/test/tài liệu khác.
> **Ngày:** 2026-12-11 · **Bộ đo:** `scripts/scorecard/**` là bộ đo **ĐÓNG BĂNG** — chỉ ĐỌC, 0 sửa (kiểm bằng `git diff`, xem §5).
> **Lý do giao:** TA re-review implementation 3 lần đều fail với `HTTP 429` (lỗi hạ tầng provider, **KHÔNG** phải lỗi nội dung) ⇒ SM chuyển verify implementation sang QA.

---

## §0 VERDICT

| Mục | Kết luận |
|---|---|
| **Verdict** | **PASS_WITH_OBSERVATIONS** |
| **Lý do (1 dòng)** | Implementation khớp **100%** đặc tả (8/8 AC xanh khi chạy thật · mutation **16/16 PROVEN** · canonical gate **GATE_FAIL=0** · ràng buộc đóng băng nguyên vẹn) — **nhưng** live E2E r18 **KHÔNG kích hoạt** luật mới (đo được) ⇒ **không** thể dùng r18 làm bằng chứng đóng góp của bản vá. |
| BLOCKER | **0** |
| MAJOR | **1** (attribution bằng chứng live, **không phải** defect code — xem F-1) |
| MINOR | **2** (F-2, F-3) |
| OBSERVATION | **4** (F-4…F-7) |
| Kết luận hành động | **Cho phép merge** (code đúng & đã chứng minh bằng module thật + mutation proof + replay r17). **Bắt buộc** sửa phát biểu attribution của r18 (F-1) trước khi SM ghi vào Jira/release-gate. |

---

## §1 SCOPE + ARTIFACT ĐÃ ĐỌC

### 1.1 Đặc tả (nguồn chuẩn)

| Artifact | Vai trò |
|---|---|
| `documents/SA4E-451/TA-REVIEW-v3.md` (995 dòng, §0–§9) | Đặc tả thiết kế **APPROVED** — AC-451-11…18, mutation M9…M16, bảng control 22 fixture, 2 điều kiện C1/C2, checklist §6.5 |
| `documents/SA4E-451/BA-CONFIRM-amend-AC-450-8.md` (600 dòng) | Xác nhận nghiệp vụ OI-1 — **APPROVED_WITH_CONDITIONS**, điều kiện **C-1…C-5**, bảng shape S-1…S-4, phép đo §11 |

### 1.2 Code thật (đọc, không sửa)

| File | Dòng | Nội dung đối chiếu |
|---|---|---|
| `extension/src/pi-workflow/peer/report-verdict-anchor.ts` | 64 | **MỚI** — luật UNANCHORED VERDICT (spec §2.2 hợp đồng nguồn) |
| `extension/src/pi-workflow/peer/report-sanitize.ts` | 125 | Call site pass mới (chạy CUỐI CÙNG) |
| `extension/src/pi-workflow/peer/findings-directive.ts` | 157 | +1 câu `WORKER_FINDINGS_CITATION_CONTRACT` |
| `extension/src/pi-workflow/peer/report-verdict-denial.ts` | 96 | Luật DEFECT-DENIAL (vòng 1-2) |
| `extension/src/pi-workflow/peer/finding-verify-verdict.ts` | 107 | Shared verdict rule (vòng 1-2) |
| `extension/src/pi-workflow/peer/worker-findings-kb-index-entry.ts` | 187 | Declared-count của verifier row (vòng 1-2) |
| `extension/src/pi-workflow/session-host/coordinator-verified-appendix.ts` | 172 | Appendix theo ngữ nghĩa c3 (vòng 1-2) |
| `extension/src/pi-workflow/__tests__/sa4e-451-unanchored-verdict.test.ts` | 146 | **MỚI** — AC-451-11…17 |
| `extension/src/pi-workflow/__tests__/sa4e-450-sanitizer-scope-failsafe.test.ts` | 110 | **A1** (amend) |
| `extension/src/pi-workflow/__tests__/sa4e-450-sanitizer-drift-failsafe.test.ts` | 200 | **A2** (amend) |
| `extension/src/pi-workflow/__tests__/sa4e-445-uat-part19-replay-4a-prompt-summary-index.test.ts` | 165 | Carrier **AC-451-18** |
| `extension/src/pi-workflow/__tests__/helpers/sa4e-451-r17-fixture.ts` | 89 | Fixture pin shape r17 (22 form citation) |

### 1.3 Bộ đo đóng băng (CHỈ ĐỌC)

`scripts/scorecard/invariants.mjs` (117) · `scripts/scorecard/invariants-citations.mjs` (180) — cột mốc đối chiếu cho AC-451-11/12/16.

### 1.4 Artifact bằng chứng

`mutation-proof-sa4e-451.log` · `canonical-gate-run42.log` · `live-attribution-r18.probe.test.ts` + `.log` · `live-e2e-r18-driver.log` · `c1-fix-verification.probe.test.ts` + `.log` · `e2e-preuat-qwen16k-r18.gate.json` · `e2e-preuat-qwen16k-r18.json` · `jira-comment-sa4e-451.cjs` · transcript `2026-12-11T08-33-20-703Z_01a2643c-433f-725a-bd2d-d020fdf215aa.jsonl` · `.pi/sessions/c4f3fee6-…/raw-coordinator.txt` + `delivered-report.json`.

> **Probe của QA (read-only, nằm NGOÀI repo):** `C:\Users\ASUS\AppData\Local\Temp\opencode\qa-451-attribution\` — 2 file probe + 1 vitest config. **Không** thêm file nào vào working tree; **không** đụng `scripts/scorecard/**`.

---

## §2 ĐỐI CHIẾU AC-451-11 … AC-451-18 (spec ↔ code)

> Mọi "đo" trong cột **Implementation** là **kết quả chạy thật** của QA (xem §3), không phải lời khai của DEV/TA.

| AC | Spec (TA-REVIEW-v3) | Implementation (file:line) | Đo được | Verdict |
|---|---|---|---|---|
| **AC-451-11** | §2.1 + §3.1: dòng có `[CONFIRMED]` (case-**insensitive**) **không có neo** trong cửa sổ `i..i+2` ⇒ **mọi** occurrence trên dòng → `[UNVERIFIED]`; nội dung **không** bị xoá | `report-verdict-anchor.ts:23` `ANCHORED_VERDICT_TAG = /\[CONFIRMED\]/i` · `:26` biến thể `/gi` (thay **mọi** occurrence) · `:36` `ANCHOR_WINDOW = 2` · `:42-45` `windowHasNoAnchor` · `:48-51` `isUnanchoredVerdict` · `:54-56` `demoteUnanchoredVerdict` · `:59-64` `demoteUnanchoredVerdicts` | Test `(AC-451-11)` **PASS** (`sa4e-451-unanchored-verdict.test.ts:74-87`): `not.toContain('[CONFIRMED]')` + `toContain('[UNVERIFIED]')` + `downgraded===0` + `notesOf===[]` + `not /fabricat/i` + `toContain('#656769')` (nội dung **giữ**). Biến thể **lowercase** `[confirmed]` **cũng** bị hạ (dòng 83-86) ⇒ facet F-A đóng. | ✅ **KHỚP** |
| **AC-451-12** | §2.3: detector phải **mirror EXACT** `COLON_CITE_RE + PAREN_CITE_RE` của bộ đo đóng băng (`invariants-citations.mjs:11,14`) — **SUPERSET thật**, không dùng `citesOf` | `report-verdict-anchor.ts:32-33` `ANCHOR_CITATION_RE` = alternation **giống hệt** 2 nhánh COLON + PAREN (cùng char-class, cùng `~?`, cùng dấu `–—`) · `scripts/scorecard/invariants-citations.mjs:11,14` đối chiếu từng ký tự | **Probe QA đo:** 38 form (31 dương + 7 âm) ⇒ **mismatches = 0** ⇒ **EXACT PARITY**. Test `(AC-451-12)` **PASS** (dòng 89-100): PAREN anchor giữ `[CONFIRMED]` + `checkHallucinations(...).count===0`; **22/22** form citation giữ tag. | ✅ **KHỚP** |
| **AC-451-13** | §3.3: **mọi control xanh byte-identical** + pass **idempotent** | `report-verdict-anchor.ts:59-64` `split('\n')` / `join('\n')` (**KHÔNG** `/\r?\n/` ⇒ giữ CRLF) · `report-sanitize.ts:117-121` không đụng `lines` gốc | Test `(AC-451-13)` **PASS** (dòng 102-118): **21** control xanh trong `GREEN_CONTROLS` (dòng 49-71) — `downgraded` khớp giá trị đo của spec §5.1, **không** có `[UNVERIFIED]` do luật mới, và `downgraded===0 ⇒ byte-identical`; idempotent `sanitizeReport(once)===once`. Khớp đúng bảng spec §5.1 (22 fixture, **đúng 1** PROSE_SCOPE bị đụng ⇒ 21 còn lại byte-identical). | ✅ **KHỚP** |
| **AC-451-14** | §2.4: tag bị **HẠ**, **KHÔNG** bị **XOÁ** (xoá ⇒ `headingIndex()=-1` ⇒ mất heading) | `report-verdict-anchor.ts:39` `ANCHORED_VERDICT_REPLACEMENT = '[UNVERIFIED]'` (**thay**, không xoá) · `:54-56` `replace(…_G, replacement)` | Test `(AC-451-14)` **PASS** (dòng 120-126): `headingIndex(r.text) >= 0`; dòng heading chứa `[UNVERIFIED]` **và** `FINDINGS` (nội dung heading giữ). **Probe SM** `c1-fix-verification.log:9-10`: r17 thật c1 `1 → 0`, `[UNVERIFIED]=1`, `note=false`, `fabricat=false`. | ✅ **KHỚP** |
| **AC-451-15** | §2.5: pass mới chạy **CUỐI CÙNG**, trên **text cuối** — **KHÔNG** pre-empt các pass downgrade | `report-sanitize.ts:121` `return { text: demoteUnanchoredVerdicts(finalizeText(body, downgraded, workspaceRoot, sessionId)), downgraded };` — `demoteUnanchoredVerdicts` là **lớp ngoài cùng** ⇒ chạy SAU `runDowngradePasses` (dòng 119), SAU `flagSummaryHeader` (dòng 120) và SAU `finalizeText`→`addSystemChecks` (dòng 110) | Test `(AC-451-15)` **PASS** (dòng 128-132): MIXED_SCOPE `downgraded===2` + **note còn** (`PEGA_SIM:84-87`). **Mutation M13** (chạy trước) ⇒ đỏ có tên AC-451-15 ⇒ thứ tự được **ghim**, không chỉ "rule có chạy". | ✅ **KHỚP** |
| **AC-451-16** | §3.6: cổng đóng băng `checkHallucinations` **sạch** trên report **đã sanitize** (oracle = module thật) | `sa4e-451-unanchored-verdict.test.ts:134-137` gọi `checkHallucinations` import trực tiếp từ `scripts/scorecard/invariants.mjs` (dòng 23) — **đọc**, không sửa | Test `(AC-451-16)` **PASS**: `checkHallucinations(sanitizeReport(R17_REPORT).text).count===0` **và** `…(PROSE_SCOPE).count===0`. Hợp đồng đã ký `drift-failsafe.test.ts:132` (I2=0 sau sanitize) **vẫn xanh** ⇒ không bị nới. | ✅ **KHỚP** |
| **AC-451-17** | §3.7: **KHÔNG** tăng `downgraded`, **KHÔNG** ghi nhãn `"fabricated"`, **KHÔNG** note in-band | `report-verdict-anchor.ts` **không** import / **không** gọi `runDowngradePasses` ⇒ bộ đếm **không** đổi · `report-sanitize.ts:121` trả `downgraded` **nguyên bản** (không `+1`) · không gọi `flagSummaryHeader` / `guardReportContent` | Test `(AC-451-17)` **PASS** (dòng 139-145): `downgraded===0` · `notesOf===[]` · `not.toContain('[SYSTEM-CHECK:')` · `not /fabricat/i`. **Mutation M15** (`downgraded+1`) ⇒ đỏ ⇒ bộ đếm **được ghim**. | ✅ **KHỚP** |
| **AC-451-18** | §3.8 + §7: prompt contract **cấm verdict tag trên section title**; budget pins `VERIFY_DIRECTIVE ≤ 1200`, `SCOPE_TABLE_CONTRACT ≤ 300` **giữ nguyên** | `findings-directive.ts:115` `+ '[CONFIRMED] belongs to a finding line, never to a section title; '` — **đúng 1 câu**, trong **đúng hằng** `WORKER_FINDINGS_CITATION_CONTRACT` (dòng 113-118) · `WORKER_FINDINGS_VERIFY_DIRECTIVE` (dòng 39-49) **không** đụng · `WORKER_SCOPE_TABLE_CONTRACT` (dòng 82-85) **không** đụng | Carrier `(AC-451-18)` **PASS** (`sa4e-445-uat-part19-replay-4a-prompt-summary-index.test.ts:140-150`). **Probe QA đo:** VERIFY = **1186** (headroom 14) · SCOPE_TABLE = **278** (headroom 22) · CITATION_CONTRACT = **450**; câu mới **không** nằm trong 2 directive khác; **4/4** phrase pin cũ còn nguyên. | ✅ **KHỚP** (xem F-2 về *vị trí* câu) |

**Tổng: 8/8 AC khớp đặc tả.** Không có AC nào thiếu, không có AC nào có hành vi lệch.

---

## §3 BẰNG CHỨNG CHẠY THẬT (số đo)

### 3.1 Targeted vitest — **QA tự chạy** (không dựa vào lời khai ai)

```text
cd extension; npx vitest run \
  src/pi-workflow/__tests__/sa4e-451-unanchored-verdict.test.ts \
  src/pi-workflow/__tests__/sa4e-450-sanitizer-scope-failsafe.test.ts \
  src/pi-workflow/__tests__/sa4e-450-sanitizer-drift-failsafe.test.ts \
  src/pi-workflow/__tests__/sa4e-445-uat-part19-replay-4a-prompt-summary-index.test.ts

 RUN  v4.1.12  C:/projects/kiro/SDLC-Agents-4-Enterprise/extension
 Test Files  4 passed (4)
      Tests  45 passed (45)
   Duration  11.47s
EXITCODE=0
```

| File test | Số test | Pass | Fail |
|---|---|---|---|
| `sa4e-451-unanchored-verdict.test.ts` (AC-451-11…17) | 7 | **7** | 0 |
| `sa4e-450-sanitizer-scope-failsafe.test.ts` (A1) | 8 | **8** | 0 |
| `sa4e-450-sanitizer-drift-failsafe.test.ts` (A2) | 16 | **16** | 0 |
| `sa4e-445-uat-part19-replay-4a-prompt-summary-index.test.ts` (carrier AC-451-18) | 14 | **14** | 0 |
| **TỔNG** | **45** | **45** | **0** |

> Đối chiếu chéo: đếm `it(` trong 4 file = 7 + 8 + 16 + 14 = **45** ⇒ khớp đúng số vitest báo.
> Log gốc: `C:\Users\ASUS\AppData\Local\Temp\opencode\qa-451-vitest-verbose.log`.
> *(Ghi chú phương pháp: một lần chạy đầu đã fail vì khởi chạy từ **repo root** ⇒ dùng `vitest.config.ts` root ⇒ "4 file failed / no tests". Đã chạy lại đúng `cd extension` ⇒ xanh. Số liệu trên là lần chạy ĐÚNG CWD.)*

### 3.2 Probe QA tự viết (read-only, NGOÀI repo) — 3 phép đo

| Probe | Phép đo | Kết quả |
|---|---|---|
| **P1 — attribution r18** (xem §6) | raw vs `demoteUnanchoredVerdicts(raw)` vs `sanitizeReport(raw)` vs `delivered-report.json` | raw `[CONFIRMED]`=2 · c1=2 → **luật MỚI đơn lẻ** sẽ hạ **2 dòng** ⇒ `[UNVERIFIED]`=2 · **nhưng** pipeline đầy đủ cho `downgraded=2`, `[UNVERIFIED]` thuần = **0**, render cũ = **2** ⇒ `sanitizeReport(raw) === delivered` **byte-exact** |
| **P2 — detector parity** (AC-451-12) | `extractCitations` (bộ đo đóng băng) vs `ANCHOR_CITATION_RE`, 38 form (31 dương + 7 âm) | **mismatches = 0** ⇒ **EXACT PARITY**; `ANCHORED_VERDICT_TAG=/\[CONFIRMED\]/i` flags=`i` · `ANCHOR_WINDOW=2` · `REPLACEMENT=[UNVERIFIED]` |
| **P3 — budget** (AC-451-18) | độ dài 3 hằng + 4 phrase pin | VERIFY=**1186** (≤1200, headroom 14) · SCOPE_TABLE=**278** (≤300, headroom 22) · CITATION_CONTRACT=**450** · **4/4** phrase pin cũ OK |

### 3.3 Mutation proof — `documents/SA4E-445/evidence/tier1/mutation-proof-sa4e-451.log`

| Tiêu chí kỷ luật (spec §4.0) | Yêu cầu | Đo được trong log | Kết quả |
|---|---|---|---|
| Số mutation | 16 (M1…M16) | `--- mutations: 16` (dòng 10) | ✅ |
| **PROVEN** | 16/16 | `16/16 PROVEN` (dòng 120) | ✅ |
| CONTROL xanh | mỗi M: CONTROL(unmutated)=PASS | **16/16** M đều `CONTROL(unmutated)=PASS | targets=6 | tests=48 | failed=0 | exit=0` | ✅ |
| MUTATED **ĐỎ** | mỗi M: MUTATED=FAIL(expected) | **16/16** M đều `MUTATED=FAIL(expected) … exit=1` | ✅ |
| **ĐỎ CÓ TÊN AC** | tên test đỏ chứa số AC | **16/16** M đều `named=yes` + `failedTests=…(AC-451-NN)…` | ✅ |
| Ánh xạ AC-451-11…18 | 1 mutation / 1 AC | M9→AC-451-11 · M10→AC-451-12 · M11→AC-451-13 · M12→AC-451-14 · M13→AC-451-15 · M14→AC-451-16 · M15→AC-451-17 · **M16→AC-451-18** | ✅ **8/8 AC được ghim** |
| **RESTORED byte-exact** | SHA-256 trước == sau | **16/16** M đều `RESTORED=byte-exact` với `before=… == after=…` | ✅ |
| **Residue = 0** | bảng SHA cuối | `--- residue verify: CLEAN (0 residue) ---` (dòng 143) | ✅ |
| **EXITCODE** | 0 | `EXITCODE=0` (dòng 144) | ✅ |

### 3.4 Canonical gate — `documents/SA4E-445/evidence/tier1/canonical-gate-run42.log`

| Gate | Kết quả | Dòng log |
|---|---|---|
| tsc extension | `TSC_EXTENSION_EXIT=0` | 5 |
| tsc backend | `TSC_BACKEND_EXIT=0` | 8 |
| targeted vitest (124 file) | `124 passed (124)` · `832 passed (832)` · `VITEST_TARGETED_EXIT=0` | 25-30 |
| **full vitest** | `796 passed (796)` · `6133 passed | 2 skipped (6135)` · `VITEST_FULL_EXIT=0` | 46-51 |
| **size-scan** | `--- total files: 368, violations: 0 ---` · `SIZE_SCAN_VIOLATIONS=0`; `report-verdict-anchor.ts: 65 lines | long fns: none` | 294, 423-424 |
| package + install | `PACKAGE_EXIT=0` (vsix `1.56.0`) · `INSTALL_EXIT=0` | 438-446 |
| **bundle SHA repo == installed** | `FD23C914…7640 == FD23C914…7640`, size 22011506 == 22011506, `RESULT: MATCH (byte-exact)` | 452-457 |
| fix-marker | `installed: 19/19 markers found` · `repo=19/19 installed=19/19` | 463-465 |
| mutation residue | `count: 0` · `RESIDUE_EXIT=0` | 466-468 |
| dead export | `count: 0` · `DEAD_EXPORT_EXIT=0` | 471-477 |
| fix-real wiring | `items=53 fully-wired=53 with-dead=0` · `FIX_REAL_EXIT=0` | 476-477 |
| **TỔNG** | `SUMMARY: TSC_EXT=0 TSC_BACK=0 VITEST_TARGETED=0 VITEST_FULL=0 SIZE=0 PACKAGE=0 INSTALL=0 HASH=0 MARKER=0 FIX_MARKER=0 RESIDUE=0 DEAD=0 FIX_REAL=0` | 479 |
| **GATE_FAIL** | **0** | 494 |

### 3.5 Bằng chứng live-path (module thật) trên report r17 THẬT

`c1-fix-verification.probe.log` (probe của SM, chạy module thật):

```text
A-D: r17 THẬT   c1 BEFORE=1 ["CONFIRMED mà không có trích dẫn file:line"] → c1 AFTER=0
               downgraded=0 · note in-band=false · fabricated=false
E  : idempotent=true · downgraded 1=0 2=0
F  : REAL_FENCED/REAL_URL/REAL_MARKED/REAL_REGEX đều giữ [CONFIRMED] · downgraded=0 · c1=0
G  : MIXED_SCOPE downgraded=2 · c1=0   (thứ tự pass còn đúng)
H  : PROSE_SCOPE c1=0 · downgraded=0 · UNVERIFIED=true · notesOf=[] · fabricated=false   ← bằng chứng C-2 của BA
I  : ABSENCE byte-identical=true · downgraded=0
Test Files 1 passed (1) · Tests 6 passed (6)
```

> ⇒ Bản vá **có** tác dụng trên **shape lỗi thật** (r17). Điều này khác với run r18 — xem §6.

---

## §4 ĐỐI CHIẾU BA C-1 … C-5

| # | Điều kiện BA (loại) | Yêu cầu | Bằng chứng đo được | Verdict |
|---|---|---|---|---|
| **C-1** | Bắt buộc | Amend **đúng 2 câu**; **KHÔNG** xoá test; **KHÔNG** đổi tên test; **KHÔNG** xoá assert nào; giữ `downgraded===0` + `not.toContain('no file:symbol citation')`; **thêm** `notesOf===[]` + `not.toMatch(/fabricat/i)` | `git diff` **A1** (`sa4e-450-sanitizer-scope-failsafe.test.ts:56-64`): hunk **+3/-1**, tên test **`(AC-450-8) the CONTROL: a heading WITHOUT a citation + pure prose never fails`** **KHÔNG đổi**; giữ `downgraded===0` (dòng 58) + `not.toContain('no file:symbol citation')` (61); thêm `toContain('[UNVERIFIED]')` (60) + `notesOf===[]` (62) + `not /fabricat/i` (63). **A2** (`drift-failsafe.test.ts:79-87`): hunk **+3/-1**, tên `**(AC-450-3) pure prose under a confirmed heading is never failed`** **KHÔNG đổi**; giữ `downgraded===0` (81) + `not.toContain('no file:symbol citation')` (82); thêm `not.toContain('[CONFIRMED]')` (83) + `toContain('[UNVERIFIED]')` (84) + `notesOf===[]` (85) + `not /fabricat/i` (86). **0 test bị xoá** (diff chỉ có 2 hunk thêm assert, không có hunk xoá `it(`). `notesOf` **đã** import sẵn ở cả 2 file ⇒ không thêm import. Cả 2 câu **PASS** khi chạy. | ✅ **THỎA** |
| **C-2** | Bắt buộc | Bằng chứng **đo bằng module THẬT** cho `PROSE_SCOPE`: `downgraded===0`, `notesOf(text)===[]`, **không** `fabricat`, **và** `checkHallucinations(text,REPO).count===0` (cổng đóng băng) — **không** chấp nhận bằng chứng chỉ từ detector | **3 nguồn, đều là module thật**: (1) probe SM `c1-fix-verification.log:25-27` → `PROSE_SCOPE: c1=0 · downgraded=0 · UNVERIFIED=true · notesOf=[] · fabricated=false`; (2) test AC-451-16 (`sa4e-451-unanchored-verdict.test.ts:136`) gọi `checkHallucinations` **import trực tiếp** từ `scripts/scorecard/invariants.mjs` ⇒ **PASS**; (3) A1/A2 assert `downgraded===0` + `notesOf===[]` + `not /fabricat/i` ⇒ **PASS**. Bộ đo **không** bị sửa (`git diff -- scripts/scorecard/` = 0). | ✅ **THỎA** |
| **C-3** | Bắt buộc | Sửa cách phát biểu blast radius: **3 fixture vi phạm cổng**, 2 đã bị pass sẵn hạ cấp, **đúng 1** là báo cáo hợp lệ bị luật mới thay đổi | `documents/SA4E-445/evidence/tier1/jira-comment-sa4e-451.cjs` (script comment Jira của SM) phát biểu **đúng**: *"RAW 4 shape vi phạm cổng (3 fixture + r17 thật); sau sanitize trước bản vá còn 2 shape (PROSE_SCOPE + r17); luật mới thay đổi **đúng 1** fixture hợp lệ (PROSE_SCOPE) + **1** report thật (r17) ⇒ 21/22 fixture còn lại byte-identical"*. Không còn phát biểu sai "đúng 1 fixture vi phạm cổng". | ✅ **THỎA** |
| **C-4** | Bắt buộc | Ghi rõ trong AC-451-18 / FSD: (i) luật **chỉ hạ verdict tag**, không hạ nội dung finding, không ghi nhãn `fabricated`, không tăng `downgraded`; (ii) **"cửa sổ +2" là DUNG SAI CỦA CỔNG ĐO, không phải tiêu chuẩn nghiệp vụ** — tiêu chuẩn là `file:line` **cùng dòng**; (iii) mọi nới lỏng phải đi qua cổng đo đóng băng | (i) đã ghi ở comment Jira (mục C-4) **và** ghim bằng code: `report-verdict-anchor.ts:11-14` (doc-comment "never deleted, never labelled fabricated and never counted as a downgrade") + assert AC-451-11/17. (ii) đã ghi ở comment Jira (mục C-4) **và** ở `findings-directive.ts:114-115` (contract "ON THE SAME LINE" + "never to a section title"). (iii) `scripts/scorecard/**` **byte-identical** (§5) ⇒ không có nới lỏng nào đi qua sanitizer. **Lưu ý:** không có FSD cho SA4E-451 (BA caveat §2.3 / §10.1) ⇒ nơi ghi nhận là **comment Jira + doc-comment production + TA §8.7**, đủ để đáp ứng ý nghĩa điều kiện. | ✅ **THỎA** |
| **C-5** | Khuyến nghị (không chặn merge) | Giữ backlog có owner cho **OI-2** (tag không ngoặc/title-case) · **OI-3** (citation lệch +3) · **mục mới** (coordinator **không** được phát sinh section heading `[CONFIRMED]` khi không có finding nào confirmed — shape S-4) | `jira-comment-sa4e-451.cjs` ghi rõ **C-5** với **owner = ticket SA4E-452** cho cả 3 mục (OI-2 · OI-3 · **shape S-4**). TA-REVIEW-v3 §6.4 có OI-1…OI-4 kèm owner + ngày. | ✅ **THỎA** |

**Tổng: 5/5 điều kiện BA được thỏa.** Không có điều kiện nào bị vi phạm.

---

## §5 KIỂM RÀNG BUỘC ĐÓNG BĂNG (lệnh git diff đã chạy + kết quả)

### 5.1 Bảng ràng buộc

| # | Ràng buộc | Lệnh đã chạy | Kết quả | Verdict |
|---|---|---|---|---|
| 1 | `scripts/scorecard/**` **KHÔNG đổi** (bộ đo đóng băng) | `git diff --stat -- scripts/scorecard/` + `git diff -- scripts/scorecard/ | Measure-Object -Line` | **0 dòng** (output rỗng) ⇒ **byte-identical** | ✅ |
| 2 | `scripts/scorecard/invariants.mjs` **KHÔNG đổi** | như #1 | không có diff nào trong `scripts/scorecard/` | ✅ |
| 3 | `small-tier-coordinator-prompt.ts` **KHÔNG đổi** | `git diff --stat -- extension/src/pi-workflow/peer/small-tier-coordinator-prompt.ts` | **rỗng** ⇒ 0 đổi | ✅ |
| 4 | `extension/src/__tests__/chat/**` **KHÔNG đổi** | `git diff --stat -- extension/src/__tests__/chat/` | **rỗng** ⇒ 0 đổi | ✅ |
| 5 | Version **KHÔNG bump** | `git diff -- package.json extension/package.json` → rỗng; đọc trực tiếp: root = **1.56.0**, extension = **1.56.0** | Không diff, đúng **1.56.0** | ✅ |
| 6 | File **≤ 200 dòng** | đếm `Get-Content … .Count` + size-scan gate | `report-verdict-anchor.ts` **64** · `report-sanitize.ts` **125** · `findings-directive.ts` **157** · `report-verdict-denial.ts` **96** · `finding-verify-verdict.ts` **107** · `worker-findings-kb-index-entry.ts` **187** · `coordinator-verified-appendix.ts` **172** · test mới **146** · fixture **89** ⇒ **tất cả ≤ 200**; size-scan: `violations: 0` | ✅ |
| 7 | Hàm **≤ 20 SLOC** | size-scan (gate run42) | `report-verdict-anchor.ts: 65 lines | long fns: none`; tất cả file scope: `long fns: none` ⇒ 0 hàm vượt ngưỡng | ✅ |
| 8 | **KHÔNG nới** `I2` / `G1B` / `G4 ≥ 85%` / cấm `[INCOMPLETE SYNTHESIS]` | `git diff` #1 (bộ đo đóng băng nguyên vẹn) + r18 gate | Bộ đo **0 đổi** ⇒ không thể nới. r18: **I2=OK**, **G1B pass** (`chars=4635`, không truncate), **G4=91% (≥85%)**, `[INCOMPLETE SYNTHESIS]` chỉ là nhãn ở tầng worker (`worker-findings-kb-index-entry.ts:41,58-63`) — **không** đụng | ✅ |
| 9 | `package.json` / version không bump | #5 | ✅ |
| 10 | **KHÔNG** đụng `documents/SA4E-190/**`, `vitest.config.ts` root, `backend/**` | `git status --porcelain` | `documents/SA4E-190/STATUS.json`, `vitest.config.ts`, `backend/**` **đều dirty TRƯỚC** khi QA vào việc ⇒ **dirty sẵn, không do SA4E-451**. QA **không** chạm (xem F-6) | ✅ *(ngoài phạm vi ticket)* |

### 5.2 Call site — đúng **2 dòng** như spec §2.7

```diff
--- a/extension/src/pi-workflow/peer/report-sanitize.ts
+++ b/extension/src/pi-workflow/peer/report-sanitize.ts
@@ import @@
 import { blockFailure } from './report-block-verdict.js';
+import { demoteUnanchoredVerdicts } from './report-verdict-anchor.js';        // ← dòng 49
@@ sanitizeReport @@
-  return { text: finalizeText(body, downgraded, workspaceRoot, sessionId), downgraded };
+  return { text: demoteUnanchoredVerdicts(finalizeText(body, downgraded, workspaceRoot, sessionId)), downgraded };   // ← dòng 121
```

⇒ **+1 import, +1 call** — khớp **đúng** spec §2.7 (không thêm, không bớt).

### 5.3 Prompt — đúng **1 câu**

```diff
--- a/extension/src/pi-workflow/peer/findings-directive.ts
+++ b/extension/src/pi-workflow/peer/findings-directive.ts
   '[CITATION CONTRACT] every [CONFIRMED] line carries path/to/file.ts:line ON THE SAME LINE (never on the next one); '
+  + '[CONFIRMED] belongs to a finding line, never to a section title; '      // ← dòng 115
```

⇒ **đúng 1 câu, đúng 1 hằng** — nhưng **vị trí** lệch spec (xem **F-2**).

---

## §6 ATTRIBUTION E2E r18 — KẾT LUẬN **ĐÚNG**

### 6.1 Claim cần kiểm chứng

> *"raw coordinator text r18 **CÓ** `[CONFIRMED]` (2 dòng) còn delivered report có **0** ⇒ một **pass CŨ** đã ghi đè trước ⇒ **luật mới KHÔNG kích hoạt trong run r18** ⇒ `I2=OK` **KHÔNG gán được** cho bản vá này."*

### 6.2 Bằng chứng đọc trực tiếp (artifact thật)

**Transcript** `.pi/sessions/2026-12-11T08-33-20-703Z_01a2643c-433f-725a-bd2d-d020fdf215aa.jsonl` (33.505 bytes, 10 dòng):

- `L8` = message `role: assistant` ⇒ **text báo cáo gốc của coordinator** (11 occurrence `[CONFIRMED]` toàn transcript, trong đó **2** nằm trong báo cáo gốc).
- Artifact `.pi/sessions/c4f3fee6-aea9-44b3-aa0b-60ec04b58c9b/`:
  - `raw-coordinator.txt` (90 dòng, 4.635 ký tự) — **CÓ `[CONFIRMED]` ở 2 dòng**:
    - `L2`: *"Một dòng code chỉ được đánh **[CONFIRMED]** khi worker trả về kết quả với `verified: true`…"* (prose)
    - `L53`: `| Scope | Worker đã chạy | Bug [CONFIRMED] | GAP (chưa xác nhận) | … |` (table header)
  - `delivered-report.json` → `report` = **4.731 ký tự** — `[CONFIRMED]` = **0**, `[UNVERIFIED]` thuần = **0**, **bare "CONFIRMED"** = **0**, và **2** occurrence của render **CŨ**:
    `UNVERIFIED (system-check failed: no file:symbol citation)`
  - Scorecard `e2e-preuat-qwen16k-r18.json` → `I3.detail = { finalReportChars: 4731, delivered: true, deliveredReportUsed: true }` ⇒ **cổng đo đọc ĐÚNG delivered report** (4.731) ⇒ `I2=OK` (`count: 0`) đo trên text **đã sanitize**.

### 6.3 Phép đo độc lập của QA (module THẬT, probe temp)

```text
=== QA-451 ATTRIBUTION MEASUREMENT (r18) ===
raw      : bytes=4635 [CONFIRMED]=2 c1=2
newRuleONLY (demoteUnanchoredVerdicts on RAW): changedLines=2 [UNVERIFIED]=2 [CONFIRMED]=0
fullPipeline(sanitizeReport on RAW): downgraded=2 [CONFIRMED]=0 plain[UNVERIFIED]=0 OLD_RENDER=2 c1=0
delivered: bytes=4731 [CONFIRMED]=0 plain[UNVERIFIED]=0 OLD_RENDER=2 c1=0
fullPipeline === delivered (byte-exact): true
```

**Chuỗi suy luận (không suy đoán, đều là số đo):**

1. Raw r18 **có 2** `[CONFIRMED]` ⇒ **luật MỚI, nếu chạy trên raw, SẼ hạ cả 2 dòng** (`changedLines=2`, `[UNVERIFIED]`=2) ⇒ luật **đúng** và **có** tác dụng trên shape này.
2. Nhưng trong **pipeline đầy đủ**, output là `downgraded=2`, `plain[UNVERIFIED]` = **0**, và render **CŨ** `UNVERIFIED (system-check failed: no file:symbol citation)` = **2**.
   ⇒ **Một pass CŨ đã tiêu thụ cả 2 token `[CONFIRMED]` TRƯỚC** khi luật mới chạy (pass đó là `report-block-verdict.ts:78` → lý do `'no file:symbol citation'`, đi qua `downgradeBlock`/`downgradeAncestors` của SA4E-450).
3. Vì call site chạy **CUỐI CÙNG** (`report-sanitize.ts:121`), khi `demoteUnanchoredVerdicts` chạy thì text **đã không còn** token `[CONFIRMED]` nào ⇒ **luật mới là NO-OP trong run r18** (0 `[UNVERIFIED]` thuần do luật mới sinh ra).
4. `sanitizeReport(raw) === delivered-report.json` **byte-exact (true)** ⇒ **chứng minh** delivered report là output của code hiện tại, và bản vá **không** đóng góp gì cho I2 của r18.
5. `c1(raw) = 2` ⇒ raw r18 **CÓ** 2 vi phạm c1; chúng được sửa bởi pass **CŨ** (không phải luật mới) ⇒ `I2=OK` của r18 là do **pass có sẵn từ SA4E-450**, **không** phải do SA4E-451.

### 6.4 KẾT LUẬN

> ## ✅ **ĐÚNG** — claim được xác nhận 100% bằng module thật + artifact thật.
>
> * **Luật mới KHÔNG kích hoạt trong run r18** (đo: `plain[UNVERIFIED]=0`, render cũ = 2, `sanitizeReport(raw)===delivered` byte-exact).
> * `I2=OK / HV=0 / ΔH=0` của r18 **KHÔNG gán được** cho bản vá này.
> * **Bằng chứng live HỢP LỆ cho bản vá** là **replay r17** (đã có, `c1-fix-verification.log`: r17 raw c1 **1 → 0**, `[UNVERIFIED]`=1, không note, không "fabricat") — và probe live-path `live-attribution-r18.probe.log:8-10` xác nhận đi qua **đúng entry point** `sanitizeVisibleReport`.
> * ⇒ **OI-4 của TA ("cần live E2E xác nhận I2=0 trên report thật")** chưa được r18 đáp ứng cho **lớp c1**; r18 chỉ chứng minh **không tái phát** shape (ngẫu nhiên LLM), **không** chứng minh luật mới xử lý nó.
> * ⚠️ **Lưu ý phụ (quan sát thêm):** pass CŨ đã **cáo buộc oan** 2 dòng r18 — một dòng **prose** và một **table header** — bằng nhãn `system-check failed: no file:symbol citation`, dù chúng **không** nêu claim nào. Điều này trái với nguyên tắc "không cáo buộc oan report hợp lệ" của BA (§3.3 Tầng 1) nhưng thuộc pass **có sẵn** của SA4E-450, **ngoài phạm vi** SA4E-451 ⇒ đã đưa vào backlog (F-7).

---

## §7 FINDINGS

> **Bảng tóm tắt 7 finding:** 0 BLOCKER · 1 MAJOR (F-1) · 2 MINOR (F-2, F-3) · 4 OBSERVATION (F-4…F-7) — khớp §0.

| ID | Severity | Mô tả | Bằng chứng (file:line / số đo) | AC liên quan | Hành động |
|---|---|---|---|---|---|
| **F-1** | **MAJOR** (bằng chứng/attribution — **không phải** defect code) | Live E2E r18 **KHÔNG** kích hoạt luật mới ⇒ **không** thể dùng r18 làm bằng chứng đóng góp của bản vá | `extension/src/pi-workflow/peer/report-sanitize.ts:121` (call site CUỐI CÙNG) · `extension/src/pi-workflow/peer/report-block-verdict.ts:78` (pass CŨ tiêu thụ token trước) · artifact `.pi/sessions/c4f3fee6-…/raw-coordinator.txt:2,53` vs `delivered-report.json` — đo: raw `[CONFIRMED]`=2, c1=2 → `sanitizeReport(raw)` cho `downgraded=2`, `plain[UNVERIFIED]`=0, OLD_RENDER=2 ⇒ `sanitizeReport(raw) === delivered` **byte-exact = true** ⇒ luật mới **NO-OP** trong r18 | **AC-451-11 / 16 / 18** (đều **đạt** trong test + probe) — nhưng **chưa** được chứng minh bằng **live run**; liên quan **TA OI-4** | **SM — sửa phát biểu attribution**: **không** gán `I2=OK` của r18 cho bản vá này (do pass có sẵn xử lý, shape không tái phát). Bằng chứng live **hiệu lực** là **replay report r17 thật** (c1 `1 → 0`). Hoặc chạy 1 live run mới **có sinh** shape `[CONFIRMED]` trên section title |
| **F-2** | **MINOR** (hình thức) | Vị trí câu prompt lệch spec (spec TA §7.1 yêu cầu *"đặt ở cuối"*) — **không** ảnh hưởng chức năng | `extension/src/pi-workflow/peer/findings-directive.ts:115` — câu mới nằm ở **vị trí 2/5** (ngay sau clause `ON THE SAME LINE`) thay vì cuối; đo: **4/4 phrase pin** cũ còn nguyên (`toContain`, không phụ thuộc vị trí) · `WORKER_FINDINGS_CITATION_CONTRACT` **không** có pin length · VERIFY=**1186** & SCOPE_TABLE=**278** **không đổi** ⇒ **0 rủi ro cổng**, 0 rủi ro nghiệp vụ | **AC-451-18** | **Đã xử lý trong SA4E-451** — **không** cần sửa code; ghi nhận trong hồ sơ review (cố ý đặt câu **cạnh** clause `ON THE SAME LINE` — cùng một luật nghiệp vụ), hoặc SM xác nhận lại với TA nếu cần đúng hình thức |
| **F-3** | **MINOR** (độ chính xác đặt tên) | Tên test AC-451-13 **hơi** over-claim so với thân test | `extension/src/pi-workflow/__tests__/sa4e-451-unanchored-verdict.test.ts:102` (tên) vs `:112-113` (assert thực) — chỉ assert byte-identical **khi `downgraded === 0`**; các control có `downgraded>0` (MIXED_SCOPE=2, r15Report=5, HEADING_WRONG_RANGE=2, HEADING_MISSING_FILE=2, SUBJECT_SOURCE_MIRROR=2, ESCAPE_CLAIM=2, ALL_REFERENCE=2) **không** byte-identical vì pass có sẵn đã sửa (đúng như BA §6.2 đã cảnh báo) | **AC-451-13** | **Đã xử lý trong SA4E-451** — **không** cần sửa (thân test **đúng và mạnh hơn** spec §3.3; mutation M11/M13 vẫn ghim đúng). Có thể đổi **tên** thành *"every green control keeps its counter and the clean ones stay byte-identical"* nếu SM muốn 100% đúng ngữ nghĩa |
| **F-4** | **OBSERVATION** | 2 file production **ngoài danh sách 8 file** của TA §6.1 đã bị đụng (nhưng thuộc SA4E-451 **vòng 1-2**) | `extension/src/pi-workflow/peer/report-verdict-marker.ts:84` (`export * from './report-verdict-denial.js'` — giữ 2 import path cũ) · `extension/src/pi-workflow/peer/worker-findings-status-states.ts:88` (`return isRefutedReport(body)` — bỏ bản copy thứ 2 của luật verdict) — `git diff`: **chỉ refactor về ONE implementation**; gate run42: **dead-export = 0**, **fix-real = 53/53 fully-wired** ⇒ **không** export mồ côi | **AC-451-1…10** (vòng 1-2) — ngoài AC-451-11…18 | **Đã xử lý trong SA4E-451** — ghi nhận: danh sách 8 file của TA §6.1 là **phạm vi vòng 3**; SM nên **cập nhật inventory** để phản ánh toàn bộ diff của ticket |
| **F-5** | **OBSERVATION** | Một **script đo** (bundle freshness) ngoài `scripts/scorecard/**` đã bị sửa — diff **thuần thêm**, **không** làm yếu bộ đo | `scripts/uat/tier1/fix-marker-check.cjs:38-59` (+4 marker literal: `\[CONFIRMED\]/i`, `[UNVERIFIED]`, `belongs to a finding line, never to a section title`, + 2 regex c3) — `git diff -- scripts/scorecard/` = **0 dòng**; gate run42: fix-marker **19/19** repo + **19/19** installed ⇒ marker mới **thật** (literal không có ở pre-fix HEAD ⇒ hiện diện trong bundle = fix thật đã ship) | **AC-451-11 / 18** (freshness marker của R3) | **Đã xử lý trong SA4E-451** — **chấp nhận** (cơ chế freshness của release-gate **cần** marker mới); ghi nhận để review sau không nghi ngờ "sửa bộ đo" |
| **F-6** | **OBSERVATION** (ngoài phạm vi ticket) | Working tree **dirty sẵn**, không liên quan SA4E-451 (QA **không** chạm) | `backend/src/modules/orchestration/McpClientManager*.ts` (3) · `backend/tests/e2e/setup/global-setup.ts` · `backend/tests/vitest.setup.ts` · `vitest.config.ts` (root, +1 `setupFiles`) · `documents/SA4E-190/STATUS.json` · `extension/resources/.sdlc-checksums.json` — `git status --porcelain`: **đã dirty trước** khi QA vào việc (luồng backend, không liên quan sanitizer/prompt của SA4E-451); QA **không** sửa / stage / commit / stash / reset / checkout / restore | — (ngoài phạm vi SA4E-451) | **Ngoài phạm vi SA4E-451** — SM quyết định tách riêng khi đóng gói release; **không** gán cho SA4E-451 |
| **F-7** | **OBSERVATION** (ngoài phạm vi vòng 3) | Pass CŨ **cáo buộc oan** 2 dòng r18 (1 prose + 1 table header) | `extension/src/pi-workflow/peer/report-block-verdict.ts:78` (`if (verdict.checks === 0 && hasClaim(block)) return { reason: 'no file:symbol citation' }`) → render `UNVERIFIED (system-check failed: no file:symbol citation)` — r18 raw `L2` (prose) + `L53` (table header) **không** nêu claim nào vẫn bị gắn nhãn, trái nguyên tắc *"không cáo buộc oan report hợp lệ"* (BA §3.3 Tầng 1); luật mới **không** ghi note ⇒ không góp phần | Liên quan **AC-451-17** (tinh thần "không dán nhãn oan") nhưng **không** phải hành vi của luật mới | **Đưa vào backlog SA4E-452** (C-5 của BA, đã có owner) — ngoài phạm vi SA4E-451, **không** sửa |

> Mỗi finding có **severity · file:line · evidence · AC liên quan** (chi tiết bên dưới).

### F-1 — MAJOR — Live E2E r18 **KHÔNG** kích hoạt luật mới ⇒ không thể dùng r18 làm bằng chứng đóng góp

| | |
|---|---|
| **Severity** | **MAJOR** (bằng chứng/attribution — **KHÔNG phải** defect code) |
| **file:line** | `extension/src/pi-workflow/peer/report-sanitize.ts:121` (call site CUỐI CÙNG) · `extension/src/pi-workflow/peer/report-block-verdict.ts:78` (pass CŨ tiêu thụ token trước) · artifact `.pi/sessions/c4f3fee6-…/raw-coordinator.txt:2,53` vs `delivered-report.json` |
| **Evidence** | `raw: [CONFIRMED]=2, c1=2` → `sanitizeReport(raw): downgraded=2, plain[UNVERIFIED]=0, OLD_RENDER=2, c1=0` → `sanitizeReport(raw) === delivered` **byte-exact = true**. Luật mới **NO-OP** trong r18. |
| **AC liên quan** | **AC-451-11/16/18** (đều **đạt** trong test/probe) — nhưng **chưa** được chứng minh bằng **live run**; liên quan **TA OI-4** |
| **Hệ quả** | Phát biểu "SA4E-451 làm I2=OK cho r18" là **không được chứng minh**. Bằng chứng live hợp lệ hiện có là **replay r17** (`c1-fix-verification.log`, r17 raw c1 **1→0**). |
| **Hành động (SM)** | Sửa phát biểu attribution trong comment Jira / release-note: *"I2=OK của r18 do **không tái phát** shape (pass cũ xử lý), **không** phải do luật SA4E-451; bằng chứng live của bản vá là replay report r17 thật (c1 1→0)"*. Hoặc chạy 1 live run mới có **sinh** shape `[CONFIRMED]` trên section title. |

### F-2 — MINOR — Vị trí câu prompt lệch spec (không ảnh hưởng chức năng)

| | |
|---|---|
| **Severity** | **MINOR** (hình thức) |
| **file:line** | `extension/src/pi-workflow/peer/findings-directive.ts:115` |
| **Evidence** | Spec TA §7.1 yêu cầu *"Thêm 1 câu (**đặt ở cuối**)"* với diff mẫu nối câu mới **sau** `'NEVER borrow the content of another #ID from memory.'`. Implementation chèn câu mới ở **vị trí thứ 2/5** (ngay sau clause `ON THE SAME LINE`). Đo: **4/4 phrase pin** cũ còn nguyên (`toContain`, không phụ thuộc vị trí) · `WORKER_FINDINGS_CITATION_CONTRACT` **không có pin length** · VERIFY=1186 & SCOPE_TABLE=278 **không đổi** ⇒ **0 rủi ro cổng**, 0 rủi ro nghiệp vụ. |
| **AC liên quan** | **AC-451-18** |
| **Hành động** | **Không cần sửa code.** Ghi nhận trong hồ sơ review: implementation cố ý đặt câu **cạnh** clause `ON THE SAME LINE` (cùng một luật nghiệp vụ) — chấp nhận được, hoặc SM xác nhận lại với TA nếu cần đúng hình thức. |

### F-3 — MINOR — Tên test AC-451-13 **hơi** over-claim so với thân test

| | |
|---|---|
| **Severity** | **MINOR** (độ chính xác đặt tên) |
| **file:line** | `extension/src/pi-workflow/__tests__/sa4e-451-unanchored-verdict.test.ts:102` (tên) vs `:112-113` (assert thực) |
| **Evidence** | Tên: *"every green control is byte-identical"*. Thân test chỉ assert byte-identical **khi `downgraded === 0`** (dòng 113) — các control có `downgraded>0` (MIXED_SCOPE=2, r15Report=5, HEADING_WRONG_RANGE=2, HEADING_MISSING_FILE=2, SUBJECT_SOURCE_MIRROR=2, ESCAPE_CLAIM=2, ALL_REFERENCE=2) **KHÔNG** byte-identical với input vì các pass có sẵn đã sửa chúng (đúng như BA §6.2 đã cảnh báo: *"21/22 còn lại byte-identical"* nói về nhóm fixture sạch). |
| **AC liên quan** | **AC-451-13** |
| **Hành động** | **Không cần sửa** — thân test **đúng và mạnh hơn** spec §3.3. Chỉ nên sửa **tên** thành *"every green control keeps its counter and the clean ones stay byte-identical"* nếu SM muốn 100% đúng ngữ nghĩa. **Mutation M11/M13 vẫn ghim đúng** (đỏ có tên AC). |

### F-4 — OBSERVATION — 2 file production **ngoài danh sách 8 file** của TA §6.1 đã bị đụng (nhưng thuộc SA4E-451 vòng 1-2)

| | |
|---|---|
| **Severity** | **OBSERVATION** |
| **file:line** | `extension/src/pi-workflow/peer/report-verdict-marker.ts:84` (`export * from './report-verdict-denial.js'` — giữ 2 import path cũ) · `extension/src/pi-workflow/peer/worker-findings-status-states.ts:88` (`return isRefutedReport(body)` — bỏ bản copy thứ 2 của luật verdict) |
| **Evidence** | `git diff` cho thấy 2 file này **chỉ refactor về ONE implementation** (đúng nguyên tắc "1 rule = 1 implementation" của ticket), **không** liên quan luật UNANCHORED VERDICT của vòng 3. Gate run42: **dead-export = 0**, **fix-real = 53/53 fully-wired** ⇒ **không** để lại export mồ côi. |
| **AC liên quan** | AC-451-1…10 (vòng 1-2) — ngoài AC-451-11…18 |
| **Hành động** | Ghi nhận trong hồ sơ: danh sách 8 file của TA §6.1 là **phạm vi vòng 3**; 2 file này thuộc **vòng 1-2** của cùng ticket. SM nên cập nhật inventory để phản ánh toàn bộ diff của ticket. |

### F-5 — OBSERVATION — Một **script đo** (bundle freshness) ngoài `scripts/scorecard/**` đã bị sửa (thuần **thêm**, không làm yếu)

| | |
|---|---|
| **Severity** | **OBSERVATION** |
| **file:line** | `scripts/uat/tier1/fix-marker-check.cjs:38-59` (4 marker literal mới: `\[CONFIRMED\]/i`, `[UNVERIFIED]`, `belongs to a finding line, never to a section title`, + 2 regex c3) |
| **Evidence** | `git diff` cho thấy diff **thuần thêm** vào mảng `markers` — **không** xoá/nới marker nào ⇒ **không** làm yếu bộ đo. `scripts/scorecard/**` (bộ đo đóng băng thật) **0 đổi**. Gate run42: fix-marker **19/19** repo + **19/19** installed ⇒ marker mới **thật** (literal không tồn tại ở pre-fix HEAD ⇒ hiện diện trong bundle = fix thật đã ship). |
| **AC liên quan** | AC-451-11/18 (freshness marker của R3) |
| **Hành động** | Chấp nhận (cơ chế freshness của release-gate **cần** marker mới). Ghi nhận để review sau không nghi ngờ "sửa bộ đo". |

### F-6 — OBSERVATION — Working tree **dirty sẵn**, không liên quan SA4E-451 (QA **không** chạm)

| | |
|---|---|
| **Severity** | **OBSERVATION** (ngoài phạm vi ticket) |
| **file:line** | `backend/src/modules/orchestration/McpClientManager*.ts` (3) · `backend/tests/e2e/setup/global-setup.ts` · `backend/tests/vitest.setup.ts` · `vitest.config.ts` (root, +1 `setupFiles`) · `documents/SA4E-190/STATUS.json` · `extension/resources/.sdlc-checksums.json` |
| **Evidence** | `git status --porcelain` tại thời điểm QA vào việc: các file này **đã dirty** trước khi QA chạy (đối chiếu: `vitest.config.ts` root + `backend/tests/vitest.setup.ts` là của luồng backend, **không** liên quan sanitizer/prompt của SA4E-451). QA **không** sửa, **không** stage, **không** commit, **không** stash/reset/checkout/restore. |
| **AC liên quan** | — |
| **Hành động** | SM quyết định tách riêng khi đóng gói release; **không** gán cho SA4E-451. |

### F-7 — OBSERVATION — Pass CŨ **cáo buộc oan** 2 dòng r18 (prose + table header)

| | |
|---|---|
| **Severity** | **OBSERVATION** (ngoài phạm vi vòng 3 — đã có backlog **SA4E-452**) |
| **file:line** | `extension/src/pi-workflow/peer/report-block-verdict.ts:78` (`if (verdict.checks === 0 && hasClaim(block)) return { reason: 'no file:symbol citation' }`) → render `UNVERIFIED (system-check failed: no file:symbol citation)` |
| **Evidence** | r18 raw `L2` (prose: *"Một dòng code chỉ được đánh **[CONFIRMED]** khi…"*) và `L53` (table header) — **không** nêu claim nào — vẫn bị gắn nhãn `system-check failed: no file:symbol citation`. Điều này trái với nguyên tắc *"không cáo buộc oan report hợp lệ"* (BA §3.3 Tầng 1). |
| **AC liên quan** | Liên quan **AC-451-17** (tinh thần "không dán nhãn oan") nhưng **không** phải hành vi của luật mới; luật mới **không** ghi note ⇒ không góp phần vào nhãn này. |
| **Hành động** | Đã có owner (ticket **SA4E-452**, C-5 của BA). Ngoài phạm vi SA4E-451 — **không** sửa. |

---

## §8 KẾT LUẬN + ĐIỀU KIỆN

### 8.1 Kết luận

> ## **PASS_WITH_OBSERVATIONS**
>
> **Implementation của SA4E-451 vòng 3 (luật UNANCHORED VERDICT) KHỚP 100% đặc tả thiết kế TA-REVIEW-v3**, được chứng minh bằng **module thật** chứ không bằng lời khai:
>
> * **8/8 AC-451-11…18** khớp spec, và **8/8 test đã chạy thật** → **45/45 PASS** (4 file, EXITCODE=0).
> * **Mutation proof: 16/16 PROVEN** — control xanh, mutated đỏ **có tên AC**, **restore byte-exact**, **residue CLEAN**, **EXITCODE=0**; **8 AC** của vòng 3 được **ghim** bởi M9…M16.
> * **Canonical gate run42: `GATE_FAIL=0`** — tsc 0/0, full vitest 796 file / 6.135 test, size-scan 0 violation, bundle SHA repo == installed byte-exact, fix-marker 19/19, residue/dead/fix-real = 0.
> * **Bộ đo đóng băng `scripts/scorecard/**` byte-identical**; `small-tier-coordinator-prompt.ts`, `extension/src/__tests__/chat/**`, version **1.56.0** đều **không đổi**; mọi file ≤ 200 dòng, mọi hàm ≤ 20 SLOC; **không nới** `I2`/`G1B`/`G4 ≥ 85%`/`[INCOMPLETE SYNTHESIS]`.
> * **5/5 điều kiện BA C-1…C-5 thỏa**.
> * **0 BLOCKER · 0 MAJOR về code** (MAJOR duy nhất = F-1, là **khoảng trống bằng chứng live**, không phải defect).
> * ⚠️ **Khoảng trống bằng chứng live của OI-4 cho lớp c1**: live E2E r18 **KHÔNG** kích hoạt luật mới (đo độc lập: luật mới **NO-OP**, `sanitizeReport(raw) === delivered` **byte-exact**) ⇒ **OI-4 chưa** được đáp ứng cho lớp c1; bằng chứng **hiệu lực** hiện có là **replay report r17 thật** (c1 `1 → 0`, `[UNVERIFIED]`=1, không note, không "fabricat") — xem F-1.

### 8.2 Điều kiện (để SM đóng gate)

| # | Điều kiện | Loại | Owner |
|---|---|---|---|
| **1** | **Sửa phát biểu attribution** của live E2E r18: **không** gán `I2=OK` cho bản vá này. Phát biểu đúng: *"r18: shape vi phạm **không tái phát** ⇒ `I2=OK` do **pass có sẵn** xử lý, **không** phải do luật SA4E-451; bằng chứng live của bản vá là **replay report r17 thật** (c1 `1 → 0`, `[UNVERIFIED]`=1, không note, không 'fabricat')"*. (F-1) | **BẮT BUỘC** (ghi nhận, **không** cần sửa code) | SM |
| **2** | Nếu SM muốn có **live E2E** chứng minh luật mới (đóng OI-4 của TA): phải chạy 1 live run **có sinh** shape `[CONFIRMED]` trên section title — r18 **không** đủ. | Khuyến nghị | SM / DevOps |
| **3** | Ghi nhận **F-2** (vị trí câu prompt) và **F-3** (tên test AC-451-13) vào hồ sơ review; **không** cần sửa code (0 ảnh hưởng cổng). | Thông tin | SM |
| **4** | Cập nhật inventory của ticket cho khớp diff thật (2 file vòng 1-2 ngoài danh sách 8 file của §6.1) — F-4. | Thông tin | SM |
| **5** | **KHÔNG** bump version, **KHÔNG** stage/commit khi chưa xử lý điều kiện 1. | **BẮT BUỘC** | SM |

### 8.3 Phạm vi QA (không vượt)

QA **chỉ** đọc + chạy test/probe read-only + viết **1 file duy nhất** này. **KHÔNG** sửa production code · **KHÔNG** sửa test · **KHÔNG** sửa tài liệu khác · **KHÔNG** ghi `STATUS.json` / `RUN-LOG.md` / Jira / scorecards (thuộc SM) · **KHÔNG** `git add`/`commit`/`stash`/`reset`/`checkout`/`restore` · **KHÔNG** đụng `documents/SA4E-190/**`, `vitest.config.ts` root, `backend/**` · **KHÔNG** chạy Live E2E (đã có r18).

---

*QA Agent — verify độc lập, 2026-12-11. Mọi phép đo trong báo cáo này là kết quả chạy thật của QA (targeted vitest + 2 probe read-only trong thư mục temp + đọc log/artifact), không phải lời khai của bên thứ ba.*
