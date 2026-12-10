## Implementation Summary — SA4E-450 vòng 2 (the fail-closed fallback, M15)

> Ghi chú thủ công của index (Step 8.5 fallback): `code_index_status(reindex: true)`
> bị chặn bởi guard per-project của tiến trình MCP lâu đời (`indexing.has(projectId)`),
> và `POST /api/index/file-events` cần một admin session còn hiệu lực (mọi session
> trong DB đã hết hạn) ⇒ indexer KHÔNG chạy được ⇒ ghi chú này là kênh thay thế
> cho các agent khác. Đo được: `files.last_indexed` max = 2026-12-10 07:14:08Z
> (trước các sửa của vòng 2) ⇒ index Còn cũ.

### Vấn đề (đo được, không phải giả định)
Một block CÓ anchor (code trong fence) nhưng MỌI citation đều là REFERENCE
(`Ghi chú:`) ⇒ không citation nào sở hữu anchor ⇒ `checkCite()` rơi vào
`unbacked()` ⇒ `isClaim(rel) = false` ⇒ check bị **bỏ qua trong im lặng** ⇒
quote bịa vẫn ship với `[CONFIRMED]`.

Probe của SM (R1, cây trước khi sửa):
`checks = []`, `downgraded = 0`, `notes = 0`, `headingKeptConfirmed = true`.

### Quy tắc (S6 — fail-closed)
Block CÓ anchor nhưng KHÔNG có mark `kind === 'claim'` ⇒ **mọi** citation của
block trở thành claim ⇒ không ai sở hữu anchor trong im lặng.
Block CÓ ít nhất 1 claim ⇒ hành vi cũ giữ nguyên (REFERENCE không sở hữu
anchor, không bao giờ bị đổ lỗi).

### Files
- MỚI `extension/src/pi-workflow/peer/finding-claim-fallback.ts` (32 dòng) —
  `effectiveClaimMarks(marks)`.
- SỬA `extension/src/pi-workflow/peer/finding-line-content.ts` (169 → 176 dòng) —
  `checkBlock()` dùng `effectiveClaimMarks(citeMarksOf(block))`.
  `ownerOf()` / `isClaim()` / `unbacked()` KHÔNG đổi; API công khai của
  `checkLineContent()` KHÔNG đổi; `finding-cite-claims.ts` KHÔNG đụng.
- MỚI `extension/src/pi-workflow/__tests__/helpers/sa4e-450-report-helpers.ts`
  (21 dòng) — một định nghĩa duy nhất cho `NOTE` / `headingIndex()` / `notesOf()`.
- SỬA fixture + suite: `+ALL_REFERENCE`, `+NOTE_REAL_QUOTE`, `+CLAIM_AND_NOTE`;
  `+AC-450-7e`, `+AC-450-7f`, `+AC-450-7g`.

### Đo được (vòng 2)
- Suite SA4E-450: 13 → **16 test, 16/16 xanh**.
- `tsc -p ./ --noEmit` (extension): exit 0.
- size-scan: 12 file, 0 vi phạm (file lớn nhất 197 dòng; không hàm nào > 20 SLOC).
- Mutation proof: **15/15 PROVEN** (M1..M15), mọi mutation restore byte-exact
  (SHA-256 trước == sau), residue CLEAN, EXITCODE=0. M15 ⇒ fail đúng
  `(AC-450-7e)`.
- Probe R1..R4 sau khi sửa: R1 ⇒ 2 check FAIL, `downgraded = 2`, `notes = 1`,
  heading mất `[CONFIRMED]`, nhãn nằm trên DÒNG CITATION (L1), không nằm trên
  dòng fence; R2 ⇒ không đổi; R3 ⇒ không đổi; R4 ⇒ `checks = []`,
  `downgraded = 0`, heading giữ `[CONFIRMED]` (fail-safe giữ nguyên).
- Corpus r15 THẬT: `checkLineContent` = 4 check / 4 FAIL, `downgraded = 5`,
  `notes = 4`, heading `[UNVERIFIED (system-check failed: …)]`, idempotent
  (`downgraded2 = 0`, text giống hệt).

Bằng chứng đầy đủ: `documents/SA4E-445/evidence/tier1/mutation-proof-sa4e-450.log`.
Tóm tắt cho KB: entry id 656530 (vòng 2), id 656529 (vòng 1).

---

## Implementation Summary — SA4E-450 vòng 3 (sửa F1–F6 của TA)

> Vòng này KHÔNG đổi tiêu chí/scorecard, KHÔNG nới I2/G1B/G4, KHÔNG sửa
> coordinator prompt đã đóng băng. Mọi finding hợp lệ KHÔNG bị hạ cấp; mọi
> quote bịa KHÔNG ship `[CONFIRMED]`.

### F1 — heading có citation riêng phải được kiểm như claim của chính nó
- MỚI `extension/src/pi-workflow/peer/report-heading-claim.ts` —
  `headingClaimFailure()`: heading có citation ⇒ phải là claim HỢP LỆ của
  chính nó (drift / missing / sai dòng ⇒ hạ cấp heading + dán nhãn heading).
  Heading KHÔNG có citation ⇒ không phải claim. File KHÔNG tồn tại ⇒ bỏ qua
  (pass missing-file sở hữu verdict đó).
- `hasClaim` (scope claim) CHỈ đếm trên BODY ⇒ prose thuần dưới một heading
  đã confirm KHÔNG bao giờ fail.
- Test: `AC-450-8` (heading + file thật + sai range ⇒ heading bị hạ cấp;
  heading thiếu file ⇒ control fail; heading không citation + prose thuần ⇒
  không fail) — `sa4e-450-sanitizer-scope-failsafe.test.ts`.

### F2 — blank line KHÔNG được cắt vùng fence; fence chưa đóng ở EOF là evidence
- MỚI `extension/src/pi-workflow/peer/source-matcher-fences.ts` —
  `fenceRegions()` (fence chưa đóng ở EOF ⇒ vẫn là vùng evidence),
  `fencedLineIndexes()`.
- MỚI `extension/src/pi-workflow/peer/finding-block-split.ts` —
  `splitBlocks()` chỉ cắt ở blank line NGOÀI fence.
- Test: `AC-450-1b` (F-01 shape + blank line trong fence ⇒ drift-fail; biến thể
  fence chưa đóng; control fence không blank ⇒ vẫn đúng).

### F3 — unbacked-claim KHÔNG được đổ lỗi cho finding thật
- Hai thay đổi gốc:
  1. **Sở hữu evidence** — `holderOf()` trong `finding-line-content.ts`: anchor
     thuộc về claim mà FILE CỦA CLAIM ĐÓ thực sự chứa nó; proximity chỉ còn là
     fallback (quote không có ở đâu cả ⇒ đổ lỗi claim gần nhất).
  2. **Quy tắc SUBJECT** — MỚI `finding-claim-subject.ts`:
     `isSubjectClaim()` (prose của block tự gọi tên file ngoài citation) +
     `evidenceBacked()`. Chỉ blame unbacked khi claim là SUBJECT hoặc khi
     KHÔNG claim nào backup evidence tại range được trích dẫn (fail-closed).
- MỚI `finding-claim-unbacked.ts` + `finding-line-content-types.ts` (tách
  module để giữ ≤200 dòng / ≤20 SLOC mà không đổi API công khai).
- Test: `AC-450-7h` (biến thể prose + `**Source:**` ⇒ xanh, `downgraded = 0`,
  KHÔNG ghi nhãn; ESCAPE_CLAIM mirror vẫn đỏ).

### F4 — probe `--ctx-size` parse ĐÚNG như extension
- MỚI `scripts/uat/live-e2e-ctx-size.mjs` — `parseCtxSizeArg()` +
  `contextWindowOf()` (parseInt, giá trị hợp lệ ĐẦU TIÊN thắng; cờ phải
  đúng tên; `meta.n_ctx` vẫn thắng `context_length`); `live-e2e-probe.mjs`
  re-export ⇒ không hardcode 16384.
- Test: `AC-11` (3 case: `['--ctx-size','--foo','--ctx-size=131072']` ⇒ 131072,
  `['--ctx-size=65536abc']` ⇒ 65536, `['--ctx-size-foo=99']` ⇒ undefined).

### F5 — dọn dead export
- `labelOf` (finding-cite-claims.ts) và `UNBACKED_REASON`
  (finding-claim-ownership.ts) KHÔNG còn export (giữ private).

### F6 — `headingIndex()` tính trên text ĐÃ sanitize
- `sa4e-450-report-helpers.ts`: helper khớp verdict heading TRƯỚC hoặc SAU
  downgrade (`VERDICT_HEADING_RE`); 4 call site dùng `headingIndex(r.text)`.

### Đo được (vòng 3)
- Suite SA4E-450: 3 file / **35 test, 35/35 xanh** (16 drift + 8 scope + 11 probe).
- Regression sanitizer: 92 file / **721 test, 721/721 xanh**.
- `tsc -p ./ --noEmit` (extension): exit 0.
- size-scan: **35 file, 0 vi phạm** (file lớn nhất 197 dòng; không hàm nào > 20 SLOC).
- Mutation proof: **21/21 PROVEN** (M1..M21 — thêm M16=F1, M17/M18=F2,
  M19/M20=F3, M21=F4), mọi mutation restore byte-exact (SHA-256 trước == sau),
  mỗi mutation fail đúng tên AC, residue **CLEAN (0)**, EXITCODE=0.
  Bằng chứng: `documents/SA4E-445/evidence/tier1/mutation-proof-sa4e-450.log`.
- `git diff --check`: sạch. Không commit / push / tag.
- Preflight live (LLM): nCtx=16384, modelId=qwen-text, loadedModels=qwen-text
  (không `--check-vsix`, không E2E).
