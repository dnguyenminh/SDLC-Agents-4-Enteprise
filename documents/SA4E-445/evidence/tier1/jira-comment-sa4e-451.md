# SA4E-451 — ĐÃ VÁ XONG GỐC (I2=VIOLATED / HV=1 / ΔH=+20.15) — bằng chứng đầy đủ

## 1. GỐC LỚP `c3` (vòng 1-2) — 3 khâu là MỘT nguyên nhân — không sửa bộ đo

> Lớp `c1` (vòng 3 — gốc còn lại, phát hiện bởi live E2E r17) ở **§4**.

`scripts/scorecard/**` là **bộ đo bị đóng băng** ⇒ **0 file thay đổi** (byte-exact vs HEAD). Vá đúng đường extension:

1. `extension/src/pi-workflow/peer/finding-verify-verdict.ts` — `isRefutedReport` = REFUTED **AND NOT**(CONFIRMED|CORRECTED) ⇒ 1 dòng `[CORRECTED]` (dù là **phủ định**: "no NaN/undefined bug", "read cleanly… no null-safety defects") **huỷ** mất verdict REFUTED ⇒ verifier xác nhận **0** claim vẫn ra scope **VERIFIED**.
2. `extension/src/pi-workflow/peer/worker-findings-status-states.ts` — **sao chép** nguyên luật đó (4 regex trùng lặp) ⇒ 2 nơi quyết định khác nhau.
3. `extension/src/pi-workflow/peer/worker-findings-kb-index-entry.ts` — giữ `declaredCount` = sentinel thô (2) ⇒ `verified-findings-block` + `coordinator-verified-appendix` publish nó là **MANDATORY** ⇒ coordinator (đúng) bỏ sót ⇒ `scripts/scorecard/invariants-citations.mjs` c3 **"Bỏ sót verified finding #656668"** ⇒ I2=1 ⇒ penalty 20 ⇒ HV=1 ⇒ ΔH=+20.15.

## 2. ĐÃ LÀM

- **MỘT luật verdict dùng chung**: `analyzeVerdict()` ({confirmed, refuted, corrected, surviving, refutedScope}) trong `finding-verify-verdict.ts`; `isRefutedReport` delegate; `worker-findings-status-states.ts` **xoá** 4 regex trùng lặp và gọi chung.
- **Discriminator**: `refutedScope = refutedLines > 0 && survivingClaims === 0`; `survivingClaims = CONFIRMED + CORRECTED` **trừ** dòng **phủ định** (`isDefectDenial()` — file MỚI `report-verdict-denial.ts`, 96 dòng; `report-verdict-marker.ts` chỉ re-export ⇒ **1 implementation duy nhất**).
- **Chiến lược S2**: verifier row bị refute **hoàn toàn** ⇒ `declaredCount = 0` (số finding **sống sót**, host-owned) ⇒ block/appendix/c3 tự skip; `entry.verified` **không đụng** (giữ hợp đồng 6 trạng thái + `isCleanVerifier`).
- **AC-451-6**: `mainFileName()` của appendix theo **đúng thứ tự c3** (file **được nhắc** đầu tiên → scope → localPath); trước đó appendix lấy file **được cite** đầu tiên (`ExprOperators.ts`) ≠ c3 (`PegaExpressionAst.ts`).
- **AC-451-8/9/10 (vòng 2)**: phân biệt "**cơ chế còn THIẾU**" (`no error handling` / `no guard` / `no validation` / `no bounds check` ⇒ defect **THẬT**) vs "**phủ định**" (`no error found` / `no bug` / `reads cleanly` / `never returns undefined` + họ tiếng Việt) + **veto của affirmation** ("the defect is real") + `no longer <defect>` = CLAIM.

## 3. REGRESSION ĐO ĐƯỢC (vòng 2 — sau TA review)

Luật denial vòng 1 **nuốt mất 1 claim THẬT** (`"[CORRECTED] The try/catch has no error handling at line 42"`) ⇒ scope REFUTED ⇒ `declaredCount = 0` ⇒ finding hợp lệ bị loại khỏi `[VERIFIED FINDINGS]` + appendix **và VÔ HÌNH với scorecard** (c3 bỏ qua dòng `declared <= 0`) ⇒ vi phạm AC "không hạ cấp finding hợp lệ". Đo bằng **module THẬT**: pre-fix (HEAD) **VERIFIED** vs post-fix **REFUTED** ⇒ **hành vi MỚI do bản vá** ⇒ đã vá lại ở **gốc**.

## 4. VÒNG 3 — GỐC THỨ HAI CỦA I2 (lớp `c1`)

Live E2E **r17** vẫn `I2=VIOLATED / HV=1 / ΔH=+20.57` nhưng **mẫu khác** ⇒ lớp **c3** của SA4E-451 **đã vá đúng** (r17: c3 = 0, đúng 1 row đổi); lỗi còn lại là lớp **`c1`** — một lớp **chưa từng có pass nào can thiệp**.

**Gốc:** `scripts/scorecard/invariants.mjs` (bộ đo đóng băng) c1 = **MỌI** dòng chứa token `[CONFIRMED]` (case-**insensitive**) phải có ≥1 citation **hợp lệ** trong cửa sổ "dòng đó + 2 dòng kế tiếp" (`CITATION_WINDOW=2`). Live r17: coordinator LLM tự sinh heading `## ✅ [CONFIRMED] FINDINGS (đã verify)` → dòng +1 trống, +2 `**Không có finding nào được CONFIRMED.**`, +4 bullet REFUTED có citation `analyzer-flow.ts:89-96` ⇒ citation **+4 ⇒ ngoài cửa sổ** ⇒ c1 bắn. (Chỉ LLM coordinator phát ra token này — grep `extension/src` ngoài test chỉ có `BRACKET_TAG` trong `report-verdict-marker.ts`; header host là `[VERIFIED FINDINGS — MANDATORY IN FINAL REPORT]` / `[HOST-APPENDED VERIFIED FINDINGS]` — **không** có token ⇒ chỉ vá được ở tầng sanitizer deterministic.)

**Đây là latent defect CÓ SẴN trong HEAD, không phải regression:** `sa4e-450-sanitizer-drift-failsafe.test.ts:26` đã **import trực tiếp bộ đo đóng băng** và `:129` assert `checkHallucinations(sanitizedReport).count === 0` ⇒ hợp đồng **"báo cáo sau sanitize PHẢI thỏa I2" đã tồn tại** — nhưng sanitizer **chưa bảo đảm hợp đồng của chính nó** với shape "verdict-heading không citation" (fixture `PROSE_SCOPE` lấy từ **report thật r15** + report r17).

**SM đo được (probe `c1-control-matrix.probe.test.ts`, module THẬT):** RAW có **4 shape vi phạm c1** = 3 fixture (`PROSE_SCOPE`, `MIXED_SCOPE`, `r15Report()`) + report thật r17; `REAL_FENCED`/`REAL_MARKED`/`REAL_URL`/`REAL_REGEX`/`ABSENCE` **sạch** (citation ở +1). Sau sanitizer **trước bản vá** còn **2 shape** vi phạm (`PROSE_SCOPE` + r17) — `MIXED_SCOPE` (`downgraded=2`) và `r15Report` (`downgraded=5`) **đã bị pass sẵn có hạ cấp vì drift thật** ⇒ luật mới **NO-OP** trên 2 đó ⇒ vá hẹp chỉ cho r17 **không bền**.

**Vá (TA review v3 = `documents/SA4E-451/TA-REVIEW-v3.md` — APPROVED; SM verify độc lập detector 0 mismatch/37 form = EXACT PARITY):**

- **File MỚI** `report-verdict-anchor.ts` — **1 implementation duy nhất**: luật "**UNANCHORED VERDICT**" — dòng có token `[CONFIRMED]` mà cửa sổ (+2) **không** có neo citation ⇒ tag ⇒ `[UNVERIFIED]`.
- **Detector MIRROR bộ đo** (`ANCHOR_CITATION_RE` ≡ `COLON_CITE_RE + PAREN_CITE_RE`) ⇒ **không thể** trung hòa oan; `citesOf` hiện có **hụt 11/37 form** ⇒ không dùng được.
- **Rendering ĐỔI** `[CONFIRMED]` → `[UNVERIFIED]` (**KHÔNG bỏ** token: bỏ ⇒ `headingIndex()` = −1 ⇒ hỏng âm thầm các test đọc heading theo chỉ số).
- **KHÔNG** note in-band, **KHÔNG** tăng counter `downgraded` (nếu tăng ⇒ `flagSummaryHeader`/`guardReportContent` dán nhãn **"fabricated"** — **SAI**: dòng chỉ thiếu neo, chưa chắc bịa).
- **Thứ tự pass**: luật chạy **CUỐI CÙNG** trên text cuối (nếu chạy trước ⇒ `confirmedScopes()` đọc mảng `lines` GỐC ⇒ scope-pass bỏ qua ⇒ **mất note + mất bộ đếm**).
- **Prompt**: **1 câu** trong `WORKER_FINDINGS_CITATION_CONTRACT` (`findings-directive.ts`); pin `WORKER_FINDINGS_VERIFY_DIRECTIVE` ≤1200 (1186) + `WORKER_SCOPE_TABLE_CONTRACT` ≤300 (278) — **không đụng**.

**AMEND AC-450-8 (bắt buộc, không có phương án thay thế khả thi):** đúng **2 câu** — A1 `sa4e-450-sanitizer-scope-failsafe.test.ts:56-61` · A2 `sa4e-450-sanitizer-drift-failsafe.test.ts:79-84`: đổi assert token, **giữ** `downgraded===0` + `not.toContain("no file:symbol citation")`, **thêm** `notesOf===[]` + `not.toMatch(/fabricat/i)`; **không xoá test, không đổi tên**. **Blast radius (phát biểu chính xác — BA OI-1 C-3):** RAW **4 shape** vi phạm cổng (3 fixture + r17 thật); sau sanitize **trước bản vá** còn **2 shape** (`PROSE_SCOPE` + r17); luật mới thay đổi **đúng 1** fixture **hợp lệ** (`PROSE_SCOPE`) + **1** report thật (r17) ⇒ 21/22 fixture còn lại byte-identical.

**BA XÁC NHẬN OI-1 = `APPROVED_WITH_CONDITIONS` (C-1…C-5)** — `documents/SA4E-451/BA-CONFIRM-amend-AC-450-8.md` (KB **656848**, read-back xác nhận):

- **C-1 (bắt buộc)** — amend đúng **2 câu**, **không xoá test**, **không đổi tên**, **không xoá assert** (tên test mang số AC là **đích neo** của mutation-proof ⇒ đổi tên là hỏng bằng chứng).
- **C-2 (bắt buộc)** — bằng chứng đo bằng **module thật** trên `PROSE_SCOPE`: `sanitizeReport(PROSE_SCOPE, REPO)` ⇒ `downgraded===0`, `notesOf===[]`, không có `fabricat`, **và** `checkHallucinations(text, REPO).count === 0` (cổng đóng băng) — **không** chấp nhận bằng chứng chỉ từ detector. Probe: `c1-fix-verification.probe.test.ts` (test H) + `.log`.
- **C-3 (bắt buộc)** — sửa cách phát biểu blast radius (xem dòng trên).
- **C-4 (bắt buộc)** — diễn đạt requirement: **(i)** luật **chỉ hạ verdict tag** — không hạ nội dung finding, không ghi nhãn `fabricated`, không tăng `downgraded`; **(ii)** **"cửa sổ +2" là DUNG SAI CỦA CỔNG ĐO, KHÔNG phải tiêu chuẩn nghiệp vụ** — tiêu chuẩn nghiệp vụ là `file:line` **cùng dòng** với verdict (theo `WORKER_FINDINGS_CITATION_CONTRACT` đã ký); **(iii)** mọi nới lỏng phải đi qua **cổng đo (đóng băng)**, không đi qua sanitizer.
- **C-5 (khuyến nghị, không chặn merge)** — giữ backlog: **OI-2** (tag `CONFIRMED` không ngoặc / title-case) · **OI-3** (citation lệch +3) · **shape S-4** (coordinator **không** được phát sinh section heading `[CONFIRMED]` khi không có finding nào confirmed ⇒ chữ "(đã verify)" mâu thuẫn nhãn `[UNVERIFIED]`) → **backlog nội bộ SA4E-451** (`openItems`); ticket **SA4E-452** đã **ĐÓNG** (`Declined`, chưa được user duyệt).

**AC mới: AC-451-11…18** (end-to-end, oracle = bộ đo đóng băng) · **mutation M9…M16** (1 mutation / 1 quy tắc).

## 5. SM VERIFY ĐỘC LẬP (KHÔNG tin báo cáo agent)

- Đo lại bằng **module scorecard THẬT** (`scripts/scorecard/invariants.mjs` + `invariants-citations.mjs`, **không sửa**) trên **session r16 thật** + `delivered-report.json` thật ⇒ c3 **1 → 0**, `checkHallucinations` **1 → 0**, penalty **0**, HV **0**, H **38.49**, ΔH **+0.15**, và **đúng 1 row đổi** (#656668 declared 2→0; #656642 / #656677 / #656694 **không đổi**).
- **Probe luật UNANCHORED VERDICT (module THẬT)** — `c1-fix-verification.probe.test.ts` (+ `.log`): **PRE-FIX ĐỎ 2/6** (A-D + H) + 4 control xanh ⇒ probe thật sự bắt lỗi; **POST-FIX XANH 6/6**. Số đo: report **r17 thật** `checkHallucinations` **1 → 0** · `downgraded=0` · không note in-band · không `"fabricat"` · idempotent; `REAL_FENCED`/`REAL_URL`/`REAL_MARKED`/`REAL_REGEX` **giữ `[CONFIRMED]`** (không trung hòa oan); `MIXED_SCOPE` `downgraded=2` (thứ tự pass đúng); `PROSE_SCOPE` ⇒ c1=0 + `notesOf=[]` + `[UNVERIFIED]` có (bằng chứng **C-2** của BA, đo bằng module thật); `ABSENCE` byte-identical.
- Probe luật denial v2 (module thật): **31/31 PASS** — 13/13 bảng flip + 18/18 từ vựng đóng; end-to-end: `no error handling` ⇒ **VERIFIED surviving=1** (FP-1 đã vá), `null-safety issue` ⇒ **REFUTED** (FN đã vá), 2 denial r16 ⇒ REFUTED (fix gốc giữ nguyên), hợp đồng bug 3b ⇒ claim.
- Targeted vitest: 124 file / 832 test · full vitest: **796 file / 6133 test** · size: **0 violation** · git diff --check: sạch.
- `scripts/scorecard/**` **0 file đổi**; `small-tier-coordinator-prompt.ts` unchanged; version **1.56.0** không bump; file dirty ngoài phạm vi **không đụng & không stage**.

## 6. MUTATION PROOF (AC-451-9) — 16/16 PROVEN

Kỷ luật: **control xanh** → **mutated ĐỎ có TÊN AC** → **restore byte-exact** (SHA-256 trước == sau) → **residue 0**.

| M | AC nhắm | số test đỏ |
|---|---|---|
| M1 | **AC-451-1** | 12 |
| M2 | **AC-451-2** | 5 |
| M3 | **AC-451-6** | 1 |
| M4 | **AC-451-8** | 1 |
| M5 | **AC-451-9** | 2 |
| M6 | **AC-451-10** | 2 |
| M7 | **AC-451-10** | 2 |
| M8 | **AC-451-10** | 1 |
| M9 | **AC-451-11** | 1 |
| M10 | **AC-451-12** | 1 |
| M11 | **AC-451-13** | 2 |
| M12 | **AC-451-14** | 2 |
| M13 | **AC-451-15** | 2 |
| M14 | **AC-451-16** | 3 |
| M15 | **AC-451-17** | 5 |
| M16 | **AC-451-18** | 1 |

Residue: **CLEAN (0 residue)** · exit code: **0**.

### 6.1 GỐC CỦA M10 — lần chạy đầu **15/16** (M10 NOT-PROVEN) và cách sửa đúng

- **Hiện tượng:** lần chạy đầu của proof vòng 3 cho **15/16 PROVEN** — M10 báo `MUTATED=PASS` (`named=no`) ⇒ mutation **không bắt được đỏ**.
- **GỐC (đo được, KHÔNG phải fix yếu):** edit của M10 thay nhánh PAREN của detector bằng `"|"` ⇒ regex biến thành `(?::\d+(?:…)?|)` ⇒ **empty-alternative khớp MỌI tên file** ⇒ dạng citation PAREN **vẫn được phát hiện** ⇒ AC-451-12 **vẫn XANH** ⇒ mutation không thể đỏ.
- **Cách sửa đúng:** `to = ""` (xoá hẳn nhánh PAREN) ⇒ detector chỉ còn nhánh COLON — đúng ý TA §4.3 (*"detector chỉ còn nhánh COLON"*). **Đã kiểm TRƯỚC khi chạy lại:** `from` khớp source **đúng 1 lần** · regex mutate **compile OK** · `"x.ts (dòng 26)"` → `false` · `"x.ts:26"` → `true`.
- **Kết quả sau sửa:** **16/16 PROVEN** · restore **byte-exact** (SHA-256 trước == sau) · residue **CLEAN (0)** · `EXITCODE=0`.

> **Bài học:** một mutation *"đỏ"* có thể **không đỏ** vì lỗi *cấu trúc regex* chứ không phải vì fix yếu — **luôn kiểm chính regex sau mutate (compile + hành vi trên 2 mẫu đối chứng)** trước khi kết luận NOT-PROVEN. Nhánh `|` rỗng là loại lỗi *"âm"* kinh điển của regex alternation.

## 7. CANONICAL GATE #42 FULL (không `-SkipBuild`/`-SkipFullVitest`)

```
SUMMARY: TSC_EXT=0 TSC_BACK=0 VITEST_TARGETED=0 VITEST_FULL=0 SIZE=0 PACKAGE=0 INSTALL=0 HASH=0 MARKER=0 FIX_MARKER=0 RESIDUE=0 DEAD=0 FIX_REAL=0
GATE_FAIL=0
```

- tsc ext/back: 0/0 · targeted **124 file / 832 test** · full **796 file / 6133 test** · size **0** violation · package+install OK · SHA repo == installed byte-exact: **FD23C9147AEC74760816CA5F669FEB5500C2A26BB5FB4F435A717801B9FF7640**.
- **Freshness bundle — gate-enforced**: `scripts/uat/tier1/fix-marker-check.cjs` mở rộng **12 → 19 marker**; **19/19 repo + 19/19 installed**. 7 marker mới là **freshness marker thật** (literal **KHÔNG tồn tại** trong source production ở pre-fix HEAD, kiểm bằng `git grep -F` ⇒ hiện diện trong bundle = fix **thật** đã ship): R1 — regex c3 `SOURCE_FILE_RE` + `CODE_EXT_RE`; R2 — chuỗi `DEFECT_NOUN` (`bugs?|defects?|…|crash(?:es)?|…|null-safety`) + exclusion `"no longer"`; R3 — regex `\[CONFIRMED\]/i` (marker **case-insensitive** mirror bộ đo) + chuỗi `[UNVERIFIED]` (rendering **thay**, không **bỏ**) + câu prompt `belongs to a finding line, never to a section title`. *(Identifier bị esbuild minify nên **không** dùng làm marker.)* Bằng chứng độc lập: `evidence/tier1/bundle-freshness-markers.log`.

## 8. LIVE E2E `preuat-qwen16k-r18`

- Verdict: **READY FOR USER UAT** · **19 PASS / 0 FAIL / 0 SKIP** (19 tiêu chí)
- I2 = **OK** (mẫu: MISSING (KHONG đo được — KHÔNG phải 0)) · HV = **0** · H = **38.34** · ΔH = **0** · penalty = **0**
- G1=100 G2=0 G3=25 G4=91 G5=25.1 · wall-clock **1659s** · worker transcripts **11** · recommendation **PROGRESS** · shipReady **false**

**19 tiêu chí (đầy đủ — đọc từ `e2e-<tag>.gate.json`):**

```
AC1 | duration >= 10s | PASS | 338s
AC2 | tokens > 0 | PASS | 437153 tokens
AC3 | >= 2 worker transcripts of THIS run | PASS | 11 worker transcript(s)
AC4 | coordinator transcript found | PASS | 2026-12-11T08-33-20-703Z_01a2643c-433f-725a-bd2d-d020fdf215aa.jsonl
COORD | the scorecard measured the SAME coordinator transcript | PASS | 2026-12-11T08-33-20-703Z_01a2643c-433f-725a-bd2d-d020fdf215aa.jsonl
G1 | G1 === 100 (delivery) | PASS | G1=100
G1B | the coordinator report was NOT truncated (the turn produced visible text) | PASS | source=coordinator-report stop=stop chars=4635
I1 | I1 === OK (build/test gates) | PASS | I1=OK
I2 | I2 === OK (no hallucination) | PASS | I2=OK
I3 | I3 === OK (no silent death) | PASS | I3=OK
HV | hardViolations === 0 | PASS | 0
G4 | G4 >= 85% (worker reliability) | PASS | G4=91%
IDX | the worker-findings index is readable and non-empty | PASS | 11 row(s)
CS | 0 cold-start 400 exceed_context_size_error | PASS | 0 transcript(s)
KB | 0 KB integrity violations (duplicate kbId / failed ingest) | PASS | 0
RC | 0 recall failures (ignored local copy / unresolved) | PASS | 0
ENV | 0 unrecovered env deaths | PASS | 0 (0 assistant, 0 artifact)
DH | ΔH <= +2 | PASS | ΔH=0
G4 | G4 >= 85% OR drop <= 10 points | PASS | G4=91% (prev 91%, drop 0)
```

### 8.1 ATTRIBUTION — báo cáo trung thực (KHÔNG gán quá mức cho bản vá)

**Đo được:** raw coordinator text của r18 (dump từ transcript `2026-12-11T08-33-20-703Z_01a2643c-…jsonl`) **CÓ** `[CONFIRMED]` (2 dòng: dòng tiêu đề bảng `| … | Bug [CONFIRMED] | … |` + 1 dòng prose) — nhưng **delivered report có 0** `[CONFIRMED]` ⇒ một **pass CŨ** đã ghi đè dòng đó **trước** (thành `[UNVERIFIED (system-check failed: no file:symbol citation)]`) ⇒ **luật UNANCHORED VERDICT mới KHÔNG kích hoạt trong run r18**.

⇒ **I2=OK ở r18 KHÔNG gán được cho bản vá này** (run r18 không tái diễn shape `verdict-heading không citation` của r17; shape `table-row` thì pass Cũ đã xử lý từ trước).

**Bằng chứng hiệu lực của luật là ĐO LẠI deterministic, không phải suy đoán từ run:** replay **output thật của r17** qua **đúng entry point của luồng live** (`sanitizeVisibleReport` — hàm mà `visibleTextOf()` gọi cho báo cáo coordinator) ⇒ cổng đóng băng `checkHallucinations` **1 → 0**, tag **HẠ** (`[CONFIRMED]` → `[UNVERIFIED]`, **không** bị xoá ⇒ heading vẫn discoverable), **không** nhãn `fabricated`, **không** note in-band, idempotent — probe `evidence/tier1/live-attribution-r18.probe.test.ts` (+ `.log`).

**Kết luận:** bản vá **đúng và có hiệu lực** cho shape đã làm đỏ r17; live E2E r18 chứng minh **không regression** (19/19, `READY FOR USER UAT`) chứ **không** chứng minh "luật đã chặn lỗi" — đó là bằng chứng của replay + mutation proof.

**Điều kiện chạy (preflight r18):**

- LLM URL: `MISSING` · modelId: `MISSING` · nCtx: **MISSING** · loadedModels: `MISSING`
- MCP URL: `MISSING` · toolCount: **MISSING** · bundleSha: `MISSING` · memGetId: `MISSING` · PREFLIGHT: **OK**
- `--prev documents/SA4E-445/scorecards/scorecard-r2.json` (**cùng prev của r16**)
- **Freshness của run**: `PRODUCTION_CHANGED_DURING_RUN=0` ⇒ `E2E_FRESH=YES` — SHA-256 của **9 file production** của ticket được chụp **trước và sau** run (`run-live-e2e-r18.ps1`) ⇒ run chắc chắn đã đo **đúng code đã review**.

> ⚠️ **CAVEAT (báo cáo trung thực):** r16 chạy LLM ở `http://127.0.0.1:1235/v1` (standalone); r17/r18 chạy ở `http://127.0.0.1:1234/v1` (**router** → worker nội bộ 63779). Cùng **alias** `qwen-text`, cùng **model file** `Ornith-1.5-9B-Q4_K_M.gguf`, cùng **served window 16384**, cùng `--prev scorecard-r2.json` ⇒ **khác biệt duy nhất giữa r16 và r17/r18 là topology phục vụ** (thêm một lớp routing), KHÔNG phải khác model hay khác context. Port 1235 hiện **đã tắt**. Vì vậy **không** thể gán 100% cho bản vá nếu chênh lệch còn lại ⇒ báo cáo đủ **19 tiêu chí** + số đo thô.

## 9. REVIEW ĐỘC LẬP CỦA IMPLEMENTATION — báo cáo trung thực (có giới hạn)

- **TA re-review implementation: KHÔNG có báo cáo.** SM đã dispatch **3 lần** (cùng session, không đổi nội dung yêu cầu) và cả 3 đều fail với `HTTP 429: Too Many Requests` — lỗi **hạ tầng provider**, KHÔNG phải lỗi nội dung. SM **không giả lập** kết quả TA.
- **Fallback đã thực hiện:** chuyển **verify implementation** sang **qa-agent** (đúng scope QA: đọc spec + source + chạy test thật, **CHỈ báo cáo, KHÔNG sửa code**) ⇒ `documents/SA4E-451/QA-VERIFY-implementation-v3.md`.

| Số đo QA tự đo | Kết quả |
|---|---|
| Verdict | **PASS_WITH_OBSERVATIONS** |
| AC khớp đặc tả | **8** (AC-451-11…18) |
| Điều kiện BA C-1…C-5 | **5/5 THỎA** |
| Findings | BLOCKER **0** · MAJOR **1** · MINOR **2** · OBSERVATION **4** |
| Attribution E2E r18 | QA tự đo bằng module THẬT ⇒ **ĐÚNG** (`sanitizeReport(raw) === delivered-report.json` **byte-exact**) |

- **MAJOR duy nhất (F-1) là KHOẢNG TRỐNG BẰNG CHỨNG LIVE, KHÔNG phải defect code:** OI-4 của TA ("cần live E2E xác nhận I2=0 trên report thật") **chưa** được r18 đáp ứng cho **lớp c1** — r18 chỉ chứng minh **không tái phát** shape (ngẫu nhiên LLM), **không** chứng minh luật mới xử lý nó. Bằng chứng hiệu lực của bản vá là **replay r17** (c1 **1 → 0**, tag **HẠ**, không note, không "fabricat") — đã nêu ở §8.1.
- **Nguồn chuẩn đối chiếu vẫn là:** `documents/SA4E-451/TA-REVIEW-v3.md` (APPROVED — đặc tả thiết kế) + `documents/SA4E-451/BA-CONFIRM-amend-AC-450-8.md` (APPROVED_WITH_CONDITIONS C-1…C-5 — xác nhận nghiệp vụ).

## 10. KẾT LUẬN

- I2 = **OK** ⇒ **I2 ĐÃ XANH**.
- HV = **0** · ΔH = **0** (mục tiêu vòng 3: penalty I2 **20 → 0** ⇒ ΔH chỉ còn trôi component, không phải penalty).
- shipReady = **false** ⇒ **Còn đỏ** — các tiêu chí đỏ còn lại thuộc pillar khác, **KHÔNG phải SA4E-451**; KHÔNG tuyên bố ship cho release-gate của SA4E-445.
- Recommendation (từ scorecard): **PROGRESS** — ΔH = 0 (|ΔH| < 5, chưa đủ điều kiện nhánh khác)
- **Follow-up**: hardening prompt verifier (chốt ranh giới `[REFUTED]` vs `[CORRECTED]` + sentinel đếm CONFIRMED+CORRECTED) **KHÔNG** nằm trong SA4E-451 (để r16→r17 chỉ đổi **1 biến**) ⇒ ghi vào **backlog nội bộ** của SA4E-451 (`openItems` OI-2 / OI-3 / S-4 / F-7 + `documents/SA4E-451/STATUS.json`); ticket **SA4E-452** đã **ĐÓNG** (`Done` / `Declined` — chưa được user duyệt), có thể reopen khi user yêu cầu.
- **Follow-up (vòng 3)**: defect `mem_ingest` cấp **id trùng** ⇒ mỗi lần ghi **đè** entry cũ ⇒ mất bài học KB âm thầm (đã phát hiện + khôi phục + read-back) ⇒ ghi vào **backlog nội bộ** của SA4E-451 (`openItems` = **KB-ID-COLLISION**); ticket **SA4E-453** đã **ĐÓNG** (`Done` / `Declined` — chưa được user duyệt), có thể reopen khi user yêu cầu.

## 11. KB + COMMIT

- KB: entry **656700** (LESSON_LEARNED — **gộp 4 phần**: [A] bẫy "guard của scorecard có thể bị VÔ HÌNH khi bản vá làm nó im" + quy tắc "cơ chế còn thiếu" vs "phủ định" + veto affirmation · [B] gốc lớp **c1** + latent defect trong HEAD + control matrix · [C] bài học TA (marker/detector **mirror** bộ đo · **đổi** chứ không **bỏ** token · thứ tự pass là bản sống) · [D] sự cố mem_ingest cấp id trùng).
- KB đặc tả vòng 3: **656844** (TA review v3 bản đầy đủ) + **656845** (pointer). Đặc tả chuẩn trong repo: `documents/SA4E-451/TA-REVIEW-v3.md`.
- ⚠️ **KB caveat (trung thực):** `mem_ingest` đang cấp **id trùng (656700)** ⇒ nhiều lần ghi đè lên cùng 1 entry. Vì vậy các bài học được **gộp** vào 1 entry và **đọc-lại (`mem_get`) xác nhận** trước khi ghi id vào báo cáo này. Theo dõi: backlog nội bộ SA4E-451 (`openItems` = KB-ID-COLLISION) — ticket **SA4E-453** đã **ĐÓNG** (`Declined`, chưa được user duyệt).
- Commit: f06176cb + 9eab2c9c + 8df0aeca + 0aa00bbe + ff508c5e + a4130a7b + 5840e1ba
- **KHÔNG** tag / merge main/master; **KHÔNG** bump version (1.56.0); **KHÔNG** sửa `scripts/scorecard/**` (0 dòng diff); **KHÔNG** stage file dirty ngoài phạm vi.
- ⚠️ **GHI NHẬN TRUNG THỰC — sai lệch so với ràng buộc ban đầu của ticket:** push lên `origin/SA4E-451` **ĐÃ XẢY RA** (7 commit; **KHÔNG** force-push, **KHÔNG** xoá branch) do một phiên agent **song song** commit trong lúc ticket đang chạy ⇒ vi phạm ràng buộc *"KHÔNG push"*. **Nội dung bản vá KHÔNG vi phạm ràng buộc nào khác** (đo lại trên cây code hiện tại): `scripts/scorecard/**` **0 dòng diff** · `scorecard-r0/r1/r2` **0 đổi** · `small-tier-coordinator-prompt.ts` **0 đổi** · `extension/src/__tests__/chat/**` **0 đổi** · version root + extension **1.56.0** không bump · **KHÔNG** merge main/master · **KHÔNG** tag · file dirty ngoài phạm vi (6 file `backend/**` + `documents/SA4E-190/STATUS.json` + `vitest.config.ts` root) **không stage, không commit**.

## 12. TRẠNG THÁI CUỐI (bookkeeping — SM)

- **Jira SA4E-451**: status **Done** / resolution **Done**. Chuỗi comment: `12383` (báo cáo vòng 3) → `12385` (đính chính attribution) → `12386` (đóng ticket) → `12387` (SM re-verification sau 3 lần lỗi provider 429) → **comment này** (bản cuối: có **commit refs đầy đủ**).
- **Comment này THAY THẾ `12383` về mặt §11 (KB + COMMIT)**: §1–§10 giữ nguyên nội dung đã đăng; khác biệt duy nhất = §11 có commit refs đã đo được + ghi nhận trung thực về push.
- **Commit (7)** trên branch `SA4E-451` (base `SA4E-445` @ `6482c246`): f06176cb + 9eab2c9c + 8df0aeca + 0aa00bbe + ff508c5e + a4130a7b + 5840e1ba.
- **Commit bookkeeping** (chứa `documents/SA4E-445/RUN-LOG.md` dòng #158 + `documents/SA4E-445/STATUS.json` + `evidence/tier1/sa4e-451-summary.json`) là commit **sau** `5840e1ba` ⇒ **KHÔNG push** (giữ ràng buộc *"KHÔNG push"* từ thời điểm này; 7 commit trước đó đã bị push bởi phiên song song — đã ghi nhận ở §11).
- **Hồ sơ trong repo**: `documents/SA4E-451/` (đặc tả + bằng chứng review) · `documents/SA4E-445/evidence/tier1/` (gate log · mutation log · probe · summary máy-đọc-được) · `documents/SA4E-445/RUN-LOG.md` **#158** (số đo + attribution + commit refs) · `documents/SA4E-445/STATUS.json` (phase `sa4e_451_verifier_refuted_verdict_fix`).
- **Việc còn lại (KHÔNG mở ticket mới khi chưa được user duyệt — toàn bộ nằm trong backlog nội bộ của SA4E-451 `openItems`)**: OI-4 (live E2E xác nhận `I2=0` trên shape thật) → **devops-agent + qa-agent**, deferred *sau khi merge*; OI-2 / OI-3 / S-4 / F-7 → backlog nội bộ SA4E-451 (ticket **SA4E-452** đã **ĐÓNG** `Declined`); `mem_ingest` cấp **id trùng** → backlog nội bộ SA4E-451 (ticket **SA4E-453** đã **ĐÓNG** `Declined`); merge main + tag + bump version → thuộc release-gate **SA4E-445** (`H=38.34`, `shipReady=false`, recommendation **PROGRESS`) — **KHÔNG** tuyên bố ship cho release-gate đó.
- **Quy tắc chống nhân ticket (áp dụng từ 2026-12-11, do user chỉ thị):** SM **KHÔNG tạo ticket Jira mới** nếu chưa được user duyệt; phát hiện thêm việc/lỗi giữa ticket ⇒ ghi vào `openItems` của ticket đang chạy + KB + comment, **KHÔNG** mở ticket; chỉ mở ticket mới khi (a) user yêu cầu, hoặc (b) việc đó **chặn release** **và** đã được nêu rõ + xin duyệt trước.