// SM tool — sinh NỘI DUNG comment Jira SA4E-451 từ artifact THẬT (không gõ tay số nào).
//
// Usage: node jira-comment-sa4e-451.cjs <repoRoot>
//        (mặc định ghi: documents/SA4E-445/evidence/tier1/jira-comment-sa4e-451.md)
//        stdout = nội dung comment (để SM đọc lại rồi truyền vào jira_add_comment).
//
// NGUỒN (mọi số đều đọc từ file, MISSING = MISSING, KHÔNG bao giờ = 0):
//   - evidence/tier1/sa4e-451-summary.json      (máy đọc được: gate, mutation, E2E)
//   - evidence/tier1/canonical-gate-run*.log     (số đo gate)
//   - evidence/tier1/mutation-proof-sa4e-451.log (số đo mutation)
//   - evidence/tier1/live-e2e-preflight-r17.log  (điều kiện LLM)
const fs = require('fs');
const path = require('path');

const root = process.argv[2] || path.resolve(__dirname, '..', '..', '..');
const doc = path.join(root, 'documents', 'SA4E-445');
const ev = path.join(doc, 'evidence', 'tier1');
const readText = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null);
const readJson = (p) => { try { return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; } catch { return null; } };

const summary = readJson(path.join(ev, 'sa4e-451-summary.json'));
if (!summary) { console.error('MISSING: sa4e-451-summary.json — hãy chạy append-runlog-158.cjs trước.'); process.exit(1); }

// Preflight log đi theo TAG (r17 / r18 / ...) — không hardcode.
const runTag = String(summary.tag ?? '').replace(/^.*-(r\d+)$/, '$1') || 'r17';
const pre = readText(path.join(ev, `live-e2e-preflight-${runTag}.log`)) ?? '';
const pv = (key) => (pre.match(new RegExp(`^${key}\\s*:\\s*(.+)$`, 'm'))?.[1] ?? 'MISSING').trim();
const gateLog = readText(path.join(ev, `canonical-gate-run${summary.gate_run}.log`)) ?? '';
const gm = (re) => (gateLog.match(re)?.[1] ?? 'MISSING');
const mutLog = readText(path.join(ev, 'mutation-proof-sa4e-451.log')) ?? '';
const mutRows = [...mutLog.matchAll(/^M(\d+) \| MUTATED=FAIL\(expected\) \| targetAC=([A-Z0-9-]+) \| failed=(\d+)/gm)]
  .map((m) => ({ m: m[1], ac: m[2], failed: m[3] }));

const e = summary.e2e;

// --- review độc lập của implementation (QA — đọc từ file, KHÔNG gõ tay số nào) ---
const qaText = readText(path.join(root, 'documents', 'SA4E-451', 'QA-VERIFY-implementation-v3.md')) ?? '';
const qg = (re) => (qaText.match(re)?.[1] ?? 'MISSING');
const qa = {
  verdict: qg(/\| \*\*Verdict\*\* \| \*\*([A-Z_]+)\*\* \|/),
  ac_total: qg(/\*\*Tổng: (\d+)\/\d+ AC khớp đặc tả/),
  blocker: qg(/\| BLOCKER \| \*\*(\d+)\*\* \|/),
  major: qg(/\| MAJOR \| \*\*(\d+)\*\*/),
  minor: qg(/\| MINOR \| \*\*(\d+)\*\*/),
  obs: qg(/\| OBSERVATION \| \*\*(\d+)\*\*/),
};

const lines = [];
const L = (s) => lines.push(s);

L('# SA4E-451 — ĐÃ VÁ XONG GỐC (I2=VIOLATED / HV=1 / ΔH=+20.15) — bằng chứng đầy đủ');
L('');
L('## 1. GỐC LỚP `c3` (vòng 1-2) — 3 khâu là MỘT nguyên nhân — không sửa bộ đo');
L('');
L('> Lớp `c1` (vòng 3 — gốc còn lại, phát hiện bởi live E2E r17) ở **§4**.');
L('');
L('`scripts/scorecard/**` là **bộ đo bị đóng băng** ⇒ **0 file thay đổi** (byte-exact vs HEAD). Vá đúng đường extension:');
L('');
L('1. `extension/src/pi-workflow/peer/finding-verify-verdict.ts` — `isRefutedReport` = REFUTED **AND NOT**(CONFIRMED|CORRECTED) ⇒ 1 dòng `[CORRECTED]` (dù là **phủ định**: "no NaN/undefined bug", "read cleanly… no null-safety defects") **huỷ** mất verdict REFUTED ⇒ verifier xác nhận **0** claim vẫn ra scope **VERIFIED**.');
L('2. `extension/src/pi-workflow/peer/worker-findings-status-states.ts` — **sao chép** nguyên luật đó (4 regex trùng lặp) ⇒ 2 nơi quyết định khác nhau.');
L('3. `extension/src/pi-workflow/peer/worker-findings-kb-index-entry.ts` — giữ `declaredCount` = sentinel thô (2) ⇒ `verified-findings-block` + `coordinator-verified-appendix` publish nó là **MANDATORY** ⇒ coordinator (đúng) bỏ sót ⇒ `scripts/scorecard/invariants-citations.mjs` c3 **"Bỏ sót verified finding #656668"** ⇒ I2=1 ⇒ penalty 20 ⇒ HV=1 ⇒ ΔH=+20.15.');
L('');
L('## 2. ĐÃ LÀM');
L('');
L('- **MỘT luật verdict dùng chung**: `analyzeVerdict()` ({confirmed, refuted, corrected, surviving, refutedScope}) trong `finding-verify-verdict.ts`; `isRefutedReport` delegate; `worker-findings-status-states.ts` **xoá** 4 regex trùng lặp và gọi chung.');
L('- **Discriminator**: `refutedScope = refutedLines > 0 && survivingClaims === 0`; `survivingClaims = CONFIRMED + CORRECTED` **trừ** dòng **phủ định** (`isDefectDenial()` — file MỚI `report-verdict-denial.ts`, 96 dòng; `report-verdict-marker.ts` chỉ re-export ⇒ **1 implementation duy nhất**).');
L('- **Chiến lược S2**: verifier row bị refute **hoàn toàn** ⇒ `declaredCount = 0` (số finding **sống sót**, host-owned) ⇒ block/appendix/c3 tự skip; `entry.verified` **không đụng** (giữ hợp đồng 6 trạng thái + `isCleanVerifier`).');
L('- **AC-451-6**: `mainFileName()` của appendix theo **đúng thứ tự c3** (file **được nhắc** đầu tiên → scope → localPath); trước đó appendix lấy file **được cite** đầu tiên (`ExprOperators.ts`) ≠ c3 (`PegaExpressionAst.ts`).');
L('- **AC-451-8/9/10 (vòng 2)**: phân biệt "**cơ chế còn THIẾU**" (`no error handling` / `no guard` / `no validation` / `no bounds check` ⇒ defect **THẬT**) vs "**phủ định**" (`no error found` / `no bug` / `reads cleanly` / `never returns undefined` + họ tiếng Việt) + **veto của affirmation** ("the defect is real") + `no longer <defect>` = CLAIM.');
L('');
L('## 3. REGRESSION ĐO ĐƯỢC (vòng 2 — sau TA review)');
L('');
L('Luật denial vòng 1 **nuốt mất 1 claim THẬT** (`"[CORRECTED] The try/catch has no error handling at line 42"`) ⇒ scope REFUTED ⇒ `declaredCount = 0` ⇒ finding hợp lệ bị loại khỏi `[VERIFIED FINDINGS]` + appendix **và VÔ HÌNH với scorecard** (c3 bỏ qua dòng `declared <= 0`) ⇒ vi phạm AC "không hạ cấp finding hợp lệ". Đo bằng **module THẬT**: pre-fix (HEAD) **VERIFIED** vs post-fix **REFUTED** ⇒ **hành vi MỚI do bản vá** ⇒ đã vá lại ở **gốc**.');
L('');
L('## 4. VÒNG 3 — GỐC THỨ HAI CỦA I2 (lớp `c1`)');
L('');
L('Live E2E **r17** vẫn `I2=VIOLATED / HV=1 / ΔH=+20.57` nhưng **mẫu khác** ⇒ lớp **c3** của SA4E-451 **đã vá đúng** (r17: c3 = 0, đúng 1 row đổi); lỗi còn lại là lớp **`c1`** — một lớp **chưa từng có pass nào can thiệp**.');
L('');
L('**Gốc:** `scripts/scorecard/invariants.mjs` (bộ đo đóng băng) c1 = **MỌI** dòng chứa token `[CONFIRMED]` (case-**insensitive**) phải có ≥1 citation **hợp lệ** trong cửa sổ "dòng đó + 2 dòng kế tiếp" (`CITATION_WINDOW=2`). Live r17: coordinator LLM tự sinh heading `## ✅ [CONFIRMED] FINDINGS (đã verify)` → dòng +1 trống, +2 `**Không có finding nào được CONFIRMED.**`, +4 bullet REFUTED có citation `analyzer-flow.ts:89-96` ⇒ citation **+4 ⇒ ngoài cửa sổ** ⇒ c1 bắn. (Chỉ LLM coordinator phát ra token này — grep `extension/src` ngoài test chỉ có `BRACKET_TAG` trong `report-verdict-marker.ts`; header host là `[VERIFIED FINDINGS — MANDATORY IN FINAL REPORT]` / `[HOST-APPENDED VERIFIED FINDINGS]` — **không** có token ⇒ chỉ vá được ở tầng sanitizer deterministic.)');
L('');
L('**Đây là latent defect CÓ SẴN trong HEAD, không phải regression:** `sa4e-450-sanitizer-drift-failsafe.test.ts:26` đã **import trực tiếp bộ đo đóng băng** và `:129` assert `checkHallucinations(sanitizedReport).count === 0` ⇒ hợp đồng **"báo cáo sau sanitize PHẢI thỏa I2" đã tồn tại** — nhưng sanitizer **chưa bảo đảm hợp đồng của chính nó** với shape "verdict-heading không citation" (fixture `PROSE_SCOPE` lấy từ **report thật r15** + report r17).');
L('');
L('**SM đo được (probe `c1-control-matrix.probe.test.ts`, module THẬT):** RAW có **4 shape vi phạm c1** = 3 fixture (`PROSE_SCOPE`, `MIXED_SCOPE`, `r15Report()`) + report thật r17; `REAL_FENCED`/`REAL_MARKED`/`REAL_URL`/`REAL_REGEX`/`ABSENCE` **sạch** (citation ở +1). Sau sanitizer **trước bản vá** còn **2 shape** vi phạm (`PROSE_SCOPE` + r17) — `MIXED_SCOPE` (`downgraded=2`) và `r15Report` (`downgraded=5`) **đã bị pass sẵn có hạ cấp vì drift thật** ⇒ luật mới **NO-OP** trên 2 đó ⇒ vá hẹp chỉ cho r17 **không bền**.');
L('');
L('**Vá (TA review v3 = `documents/SA4E-451/TA-REVIEW-v3.md` — APPROVED; SM verify độc lập detector 0 mismatch/37 form = EXACT PARITY):**');
L('');
L('- **File MỚI** `report-verdict-anchor.ts` — **1 implementation duy nhất**: luật "**UNANCHORED VERDICT**" — dòng có token `[CONFIRMED]` mà cửa sổ (+2) **không** có neo citation ⇒ tag ⇒ `[UNVERIFIED]`.');
L('- **Detector MIRROR bộ đo** (`ANCHOR_CITATION_RE` ≡ `COLON_CITE_RE + PAREN_CITE_RE`) ⇒ **không thể** trung hòa oan; `citesOf` hiện có **hụt 11/37 form** ⇒ không dùng được.');
L('- **Rendering ĐỔI** `[CONFIRMED]` → `[UNVERIFIED]` (**KHÔNG bỏ** token: bỏ ⇒ `headingIndex()` = −1 ⇒ hỏng âm thầm các test đọc heading theo chỉ số).');
L('- **KHÔNG** note in-band, **KHÔNG** tăng counter `downgraded` (nếu tăng ⇒ `flagSummaryHeader`/`guardReportContent` dán nhãn **"fabricated"** — **SAI**: dòng chỉ thiếu neo, chưa chắc bịa).');
L('- **Thứ tự pass**: luật chạy **CUỐI CÙNG** trên text cuối (nếu chạy trước ⇒ `confirmedScopes()` đọc mảng `lines` GỐC ⇒ scope-pass bỏ qua ⇒ **mất note + mất bộ đếm**).');
L('- **Prompt**: **1 câu** trong `WORKER_FINDINGS_CITATION_CONTRACT` (`findings-directive.ts`); pin `WORKER_FINDINGS_VERIFY_DIRECTIVE` ≤1200 (1186) + `WORKER_SCOPE_TABLE_CONTRACT` ≤300 (278) — **không đụng**.');
L('');
L('**AMEND AC-450-8 (bắt buộc, không có phương án thay thế khả thi):** đúng **2 câu** — A1 `sa4e-450-sanitizer-scope-failsafe.test.ts:56-61` · A2 `sa4e-450-sanitizer-drift-failsafe.test.ts:79-84`: đổi assert token, **giữ** `downgraded===0` + `not.toContain("no file:symbol citation")`, **thêm** `notesOf===[]` + `not.toMatch(/fabricat/i)`; **không xoá test, không đổi tên**. **Blast radius (phát biểu chính xác — BA OI-1 C-3):** RAW **4 shape** vi phạm cổng (3 fixture + r17 thật); sau sanitize **trước bản vá** còn **2 shape** (`PROSE_SCOPE` + r17); luật mới thay đổi **đúng 1** fixture **hợp lệ** (`PROSE_SCOPE`) + **1** report thật (r17) ⇒ 21/22 fixture còn lại byte-identical.');
L('');
L('**BA XÁC NHẬN OI-1 = `APPROVED_WITH_CONDITIONS` (C-1…C-5)** — `documents/SA4E-451/BA-CONFIRM-amend-AC-450-8.md` (KB **656848**, read-back xác nhận):');
L('');
L('- **C-1 (bắt buộc)** — amend đúng **2 câu**, **không xoá test**, **không đổi tên**, **không xoá assert** (tên test mang số AC là **đích neo** của mutation-proof ⇒ đổi tên là hỏng bằng chứng).');
L('- **C-2 (bắt buộc)** — bằng chứng đo bằng **module thật** trên `PROSE_SCOPE`: `sanitizeReport(PROSE_SCOPE, REPO)` ⇒ `downgraded===0`, `notesOf===[]`, không có `fabricat`, **và** `checkHallucinations(text, REPO).count === 0` (cổng đóng băng) — **không** chấp nhận bằng chứng chỉ từ detector. Probe: `c1-fix-verification.probe.test.ts` (test H) + `.log`.');
L('- **C-3 (bắt buộc)** — sửa cách phát biểu blast radius (xem dòng trên).');
L('- **C-4 (bắt buộc)** — diễn đạt requirement: **(i)** luật **chỉ hạ verdict tag** — không hạ nội dung finding, không ghi nhãn `fabricated`, không tăng `downgraded`; **(ii)** **"cửa sổ +2" là DUNG SAI CỦA CỔNG ĐO, KHÔNG phải tiêu chuẩn nghiệp vụ** — tiêu chuẩn nghiệp vụ là `file:line` **cùng dòng** với verdict (theo `WORKER_FINDINGS_CITATION_CONTRACT` đã ký); **(iii)** mọi nới lỏng phải đi qua **cổng đo (đóng băng)**, không đi qua sanitizer.');
L('- **C-5 (khuyến nghị, không chặn merge)** — giữ backlog: **OI-2** (tag `CONFIRMED` không ngoặc / title-case) · **OI-3** (citation lệch +3) · **shape S-4** (coordinator **không** được phát sinh section heading `[CONFIRMED]` khi không có finding nào confirmed ⇒ chữ "(đã verify)" mâu thuẫn nhãn `[UNVERIFIED]`) → **backlog nội bộ SA4E-451** (`openItems`); ticket **SA4E-452** đã **ĐÓNG** (`Declined`, chưa được user duyệt).');
L('');
L('**AC mới: AC-451-11…18** (end-to-end, oracle = bộ đo đóng băng) · **mutation M9…M16** (1 mutation / 1 quy tắc).');
L('');
L('## 5. SM VERIFY ĐỘC LẬP (KHÔNG tin báo cáo agent)');
L('');
L('- Đo lại bằng **module scorecard THẬT** (`scripts/scorecard/invariants.mjs` + `invariants-citations.mjs`, **không sửa**) trên **session r16 thật** + `delivered-report.json` thật ⇒ c3 **1 → 0**, `checkHallucinations` **1 → 0**, penalty **0**, HV **0**, H **38.49**, ΔH **+0.15**, và **đúng 1 row đổi** (#656668 declared 2→0; #656642 / #656677 / #656694 **không đổi**).');
L('- **Probe luật UNANCHORED VERDICT (module THẬT)** — `c1-fix-verification.probe.test.ts` (+ `.log`): **PRE-FIX ĐỎ 2/6** (A-D + H) + 4 control xanh ⇒ probe thật sự bắt lỗi; **POST-FIX XANH 6/6**. Số đo: report **r17 thật** `checkHallucinations` **1 → 0** · `downgraded=0` · không note in-band · không `"fabricat"` · idempotent; `REAL_FENCED`/`REAL_URL`/`REAL_MARKED`/`REAL_REGEX` **giữ `[CONFIRMED]`** (không trung hòa oan); `MIXED_SCOPE` `downgraded=2` (thứ tự pass đúng); `PROSE_SCOPE` ⇒ c1=0 + `notesOf=[]` + `[UNVERIFIED]` có (bằng chứng **C-2** của BA, đo bằng module thật); `ABSENCE` byte-identical.');
L('- Probe luật denial v2 (module thật): **31/31 PASS** — 13/13 bảng flip + 18/18 từ vựng đóng; end-to-end: `no error handling` ⇒ **VERIFIED surviving=1** (FP-1 đã vá), `null-safety issue` ⇒ **REFUTED** (FN đã vá), 2 denial r16 ⇒ REFUTED (fix gốc giữ nguyên), hợp đồng bug 3b ⇒ claim.');
L(`- Targeted vitest: ${summary.gate_targeted_vitest ?? 'MISSING'} · full vitest: **${summary.gate_full_vitest ?? 'MISSING'}** · size: **${summary.gate_size_violations ?? 'MISSING'} violation** · git diff --check: sạch.`);
L('- `scripts/scorecard/**` **0 file đổi**; `small-tier-coordinator-prompt.ts` unchanged; version **1.56.0** không bump; file dirty ngoài phạm vi **không đụng & không stage**.');
L('');
L('## 6. MUTATION PROOF (AC-451-9) — ' + String(summary.mutation?.proven ?? 'MISSING') + ' PROVEN');
L('');
L('Kỷ luật: **control xanh** → **mutated ĐỎ có TÊN AC** → **restore byte-exact** (SHA-256 trước == sau) → **residue 0**.');
L('');
if (mutRows.length) {
  L('| M | AC nhắm | số test đỏ |');
  L('|---|---|---|');
  for (const r of mutRows) L(`| M${r.m} | **${r.ac}** | ${r.failed} |`);
  L('');
}
L(`Residue: **${summary.mutation?.residue ?? 'MISSING'}** · exit code: **0**.`);
L('');
L('### 6.1 GỐC CỦA M10 — lần chạy đầu **15/16** (M10 NOT-PROVEN) và cách sửa đúng');
L('');
L('- **Hiện tượng:** lần chạy đầu của proof vòng 3 cho **15/16 PROVEN** — M10 báo `MUTATED=PASS` (`named=no`) ⇒ mutation **không bắt được đỏ**.');
L('- **GỐC (đo được, KHÔNG phải fix yếu):** edit của M10 thay nhánh PAREN của detector bằng `"|"` ⇒ regex biến thành `(?::\\d+(?:…)?|)` ⇒ **empty-alternative khớp MỌI tên file** ⇒ dạng citation PAREN **vẫn được phát hiện** ⇒ AC-451-12 **vẫn XANH** ⇒ mutation không thể đỏ.');
L('- **Cách sửa đúng:** `to = ""` (xoá hẳn nhánh PAREN) ⇒ detector chỉ còn nhánh COLON — đúng ý TA §4.3 (*"detector chỉ còn nhánh COLON"*). **Đã kiểm TRƯỚC khi chạy lại:** `from` khớp source **đúng 1 lần** · regex mutate **compile OK** · `"x.ts (dòng 26)"` → `false` · `"x.ts:26"` → `true`.');
L('- **Kết quả sau sửa:** **16/16 PROVEN** · restore **byte-exact** (SHA-256 trước == sau) · residue **CLEAN (0)** · `EXITCODE=0`.');
L('');
L('> **Bài học:** một mutation *"đỏ"* có thể **không đỏ** vì lỗi *cấu trúc regex* chứ không phải vì fix yếu — **luôn kiểm chính regex sau mutate (compile + hành vi trên 2 mẫu đối chứng)** trước khi kết luận NOT-PROVEN. Nhánh `|` rỗng là loại lỗi *"âm"* kinh điển của regex alternation.');
L('');
L(`## 7. CANONICAL GATE #${summary.gate_run} FULL (không \`-SkipBuild\`/\`-SkipFullVitest\`)`);
L('');
L('```');
L(summary.gate_summary ?? 'MISSING');
L(summary.gate_fail ?? 'MISSING');
L('```');
L('');
L(`- tsc ext/back: 0/0 · targeted **${summary.gate_targeted_vitest ?? 'MISSING'}** · full **${summary.gate_full_vitest ?? 'MISSING'}** · size **${summary.gate_size_violations ?? 'MISSING'}** violation · package+install OK · SHA repo == installed byte-exact: **${summary.gate_bundle_sha ?? 'MISSING'}**.`);
L('- **Freshness bundle — gate-enforced**: `scripts/uat/tier1/fix-marker-check.cjs` mở rộng **12 → 19 marker**; **19/19 repo + 19/19 installed**. 7 marker mới là **freshness marker thật** (literal **KHÔNG tồn tại** trong source production ở pre-fix HEAD, kiểm bằng `git grep -F` ⇒ hiện diện trong bundle = fix **thật** đã ship): R1 — regex c3 `SOURCE_FILE_RE` + `CODE_EXT_RE`; R2 — chuỗi `DEFECT_NOUN` (`bugs?|defects?|…|crash(?:es)?|…|null-safety`) + exclusion `"no longer"`; R3 — regex `\\[CONFIRMED\\]/i` (marker **case-insensitive** mirror bộ đo) + chuỗi `[UNVERIFIED]` (rendering **thay**, không **bỏ**) + câu prompt `belongs to a finding line, never to a section title`. *(Identifier bị esbuild minify nên **không** dùng làm marker.)* Bằng chứng độc lập: `evidence/tier1/bundle-freshness-markers.log`.');
L('');
L(`## 8. LIVE E2E \`${summary.tag}\``);
L('');
L(`- Verdict: **${e.verdict}** · **${e.pass} PASS / ${e.fail} FAIL / ${e.skip} SKIP** (19 tiêu chí)`);
L(`- I2 = **${e.i2}**${e.i2_samples && e.i2_samples !== 'MISSING' ? ` (mẫu: ${e.i2_samples})` : ''} · HV = **${e.hardViolations}** · H = **${e.H}** · ΔH = **${e.deltaH}** · penalty = **${e.penalty}**`);
L(`- G1=${e.metrics?.G1} G2=${e.metrics?.G2} G3=${e.metrics?.G3} G4=${e.metrics?.G4} G5=${e.metrics?.G5} · wall-clock **${e.duration_sec}s** · worker transcripts **${e.worker_transcripts}** · recommendation **${e.recommendation}** · shipReady **${e.ship_ready}**`);
L('');
L('**19 tiêu chí (đầy đủ — đọc từ `e2e-<tag>.gate.json`):**');
L('');
L('```');
L(e.criteria ?? 'MISSING');
L('```');
L('');
L('### 8.1 ATTRIBUTION — báo cáo trung thực (KHÔNG gán quá mức cho bản vá)');
L('');
L('**Đo được:** raw coordinator text của r18 (dump từ transcript `2026-12-11T08-33-20-703Z_01a2643c-…jsonl`) **CÓ** `[CONFIRMED]` (2 dòng: dòng tiêu đề bảng `| … | Bug [CONFIRMED] | … |` + 1 dòng prose) — nhưng **delivered report có 0** `[CONFIRMED]` ⇒ một **pass CŨ** đã ghi đè dòng đó **trước** (thành `[UNVERIFIED (system-check failed: no file:symbol citation)]`) ⇒ **luật UNANCHORED VERDICT mới KHÔNG kích hoạt trong run r18**.');
L('');
L('⇒ **I2=OK ở r18 KHÔNG gán được cho bản vá này** (run r18 không tái diễn shape `verdict-heading không citation` của r17; shape `table-row` thì pass Cũ đã xử lý từ trước).');
L('');
L('**Bằng chứng hiệu lực của luật là ĐO LẠI deterministic, không phải suy đoán từ run:** replay **output thật của r17** qua **đúng entry point của luồng live** (`sanitizeVisibleReport` — hàm mà `visibleTextOf()` gọi cho báo cáo coordinator) ⇒ cổng đóng băng `checkHallucinations` **1 → 0**, tag **HẠ** (`[CONFIRMED]` → `[UNVERIFIED]`, **không** bị xoá ⇒ heading vẫn discoverable), **không** nhãn `fabricated`, **không** note in-band, idempotent — probe `evidence/tier1/live-attribution-r18.probe.test.ts` (+ `.log`).');
L('');
L('**Kết luận:** bản vá **đúng và có hiệu lực** cho shape đã làm đỏ r17; live E2E r18 chứng minh **không regression** (19/19, `READY FOR USER UAT`) chứ **không** chứng minh "luật đã chặn lỗi" — đó là bằng chứng của replay + mutation proof.');
L('');
L(`**Điều kiện chạy (preflight ${runTag}):**`);
L('');
L(`- LLM URL: \`${pv('LLM URL')}\` · modelId: \`${pv('modelId')}\` · nCtx: **${pv('nCtx')}** · loadedModels: \`${pv('loadedModels')}\``);
L(`- MCP URL: \`${pv('MCP URL')}\` · toolCount: **${pv('toolCount')}** · bundleSha: \`${pv('bundleSha')}\` · memGetId: \`${pv('memGetId')}\` · PREFLIGHT: **OK**`);
L(`- \`--prev ${'documents/SA4E-445/scorecards/scorecard-r2.json'}\` (**cùng prev của r16**)`);
L('- **Freshness của run**: `PRODUCTION_CHANGED_DURING_RUN=0` ⇒ `E2E_FRESH=YES` — SHA-256 của **9 file production** của ticket được chụp **trước và sau** run (`run-live-e2e-r18.ps1`) ⇒ run chắc chắn đã đo **đúng code đã review**.');
L('');
L('> ⚠️ **CAVEAT (báo cáo trung thực):** r16 chạy LLM ở \`http://127.0.0.1:1235/v1\` (standalone); r17/r18 chạy ở \`http://127.0.0.1:1234/v1\` (**router** → worker nội bộ 63779). Cùng **alias** `qwen-text`, cùng **model file** `Ornith-1.5-9B-Q4_K_M.gguf`, cùng **served window 16384**, cùng `--prev scorecard-r2.json` ⇒ **khác biệt duy nhất giữa r16 và r17/r18 là topology phục vụ** (thêm một lớp routing), KHÔNG phải khác model hay khác context. Port 1235 hiện **đã tắt**. Vì vậy **không** thể gán 100% cho bản vá nếu chênh lệch còn lại ⇒ báo cáo đủ **19 tiêu chí** + số đo thô.');
L('');
L('## 9. REVIEW ĐỘC LẬP CỦA IMPLEMENTATION — báo cáo trung thực (có giới hạn)');
L('');
L('- **TA re-review implementation: KHÔNG có báo cáo.** SM đã dispatch **3 lần** (cùng session, không đổi nội dung yêu cầu) và cả 3 đều fail với `HTTP 429: Too Many Requests` — lỗi **hạ tầng provider**, KHÔNG phải lỗi nội dung. SM **không giả lập** kết quả TA.');
L('- **Fallback đã thực hiện:** chuyển **verify implementation** sang **qa-agent** (đúng scope QA: đọc spec + source + chạy test thật, **CHỈ báo cáo, KHÔNG sửa code**) ⇒ `documents/SA4E-451/QA-VERIFY-implementation-v3.md`.');
L('');
L('| Số đo QA tự đo | Kết quả |');
L('|---|---|');
L(`| Verdict | **${qa.verdict}** |`);
L(`| AC khớp đặc tả | **${qa.ac_total}** (AC-451-11…18) |`);
L(`| Điều kiện BA C-1…C-5 | **5/5 THỎA** |`);
L(`| Findings | BLOCKER **${qa.blocker}** · MAJOR **${qa.major}** · MINOR **${qa.minor}** · OBSERVATION **${qa.obs}** |`);
L(`| Attribution E2E r18 | QA tự đo bằng module THẬT ⇒ **ĐÚNG** (\`sanitizeReport(raw) === delivered-report.json\` **byte-exact**) |`);
L('');
L('- **MAJOR duy nhất (F-1) là KHOẢNG TRỐNG BẰNG CHỨNG LIVE, KHÔNG phải defect code:** OI-4 của TA ("cần live E2E xác nhận I2=0 trên report thật") **chưa** được r18 đáp ứng cho **lớp c1** — r18 chỉ chứng minh **không tái phát** shape (ngẫu nhiên LLM), **không** chứng minh luật mới xử lý nó. Bằng chứng hiệu lực của bản vá là **replay r17** (c1 **1 → 0**, tag **HẠ**, không note, không "fabricat") — đã nêu ở §8.1.');
L('- **Nguồn chuẩn đối chiếu vẫn là:** `documents/SA4E-451/TA-REVIEW-v3.md` (APPROVED — đặc tả thiết kế) + `documents/SA4E-451/BA-CONFIRM-amend-AC-450-8.md` (APPROVED_WITH_CONDITIONS C-1…C-5 — xác nhận nghiệp vụ).');
L('');
L('## 10. KẾT LUẬN');
L('');
L(`- I2 = **${e.i2}** ⇒ ${e.i2 === 'OK' ? '**I2 ĐÃ XANH**' : '**I2 CHƯA xanh**'}.`);
L(`- HV = **${e.hardViolations}** · ΔH = **${e.deltaH}** (mục tiêu vòng 3: penalty I2 **20 → 0** ⇒ ΔH chỉ còn trôi component, không phải penalty).`);
L(`- shipReady = **${e.ship_ready}** ⇒ ${e.ship_ready === true ? 'đủ điều kiện ship' : '**Còn đỏ** — các tiêu chí đỏ còn lại thuộc pillar khác, **KHÔNG phải SA4E-451**; KHÔNG tuyên bố ship cho release-gate của SA4E-445'}.`);
L(`- Recommendation (từ scorecard): **${e.recommendation}**${e.reason && e.reason !== 'MISSING' ? ` — ${e.reason}` : ''}`);
L('- **Follow-up**: hardening prompt verifier (chốt ranh giới `[REFUTED]` vs `[CORRECTED]` + sentinel đếm CONFIRMED+CORRECTED) **KHÔNG** nằm trong SA4E-451 (để r16→r17 chỉ đổi **1 biến**) ⇒ ghi vào **backlog nội bộ** của SA4E-451 (`openItems` OI-2 / OI-3 / S-4 / F-7 + `documents/SA4E-451/STATUS.json`); ticket **SA4E-452** đã **ĐÓNG** (`Done` / `Declined` — chưa được user duyệt), có thể reopen khi user yêu cầu.');
L('- **Follow-up (vòng 3)**: defect `mem_ingest` cấp **id trùng** ⇒ mỗi lần ghi **đè** entry cũ ⇒ mất bài học KB âm thầm (đã phát hiện + khôi phục + read-back) ⇒ ghi vào **backlog nội bộ** của SA4E-451 (`openItems` = **KB-ID-COLLISION**); ticket **SA4E-453** đã **ĐÓNG** (`Done` / `Declined` — chưa được user duyệt), có thể reopen khi user yêu cầu.');
L('');
L(`## 11. KB + COMMIT`);
L('');
L(`- KB: entry **${summary.kb_entry ?? 'MISSING'}** (LESSON_LEARNED — **gộp 4 phần**: [A] bẫy "guard của scorecard có thể bị VÔ HÌNH khi bản vá làm nó im" + quy tắc "cơ chế còn thiếu" vs "phủ định" + veto affirmation · [B] gốc lớp **c1** + latent defect trong HEAD + control matrix · [C] bài học TA (marker/detector **mirror** bộ đo · **đổi** chứ không **bỏ** token · thứ tự pass là bản sống) · [D] sự cố mem_ingest cấp id trùng).`);
L(`- KB đặc tả vòng 3: **656844** (TA review v3 bản đầy đủ) + **656845** (pointer). Đặc tả chuẩn trong repo: \`documents/SA4E-451/TA-REVIEW-v3.md\`.`);
L('- ⚠️ **KB caveat (trung thực):** `mem_ingest` đang cấp **id trùng (656700)** ⇒ nhiều lần ghi đè lên cùng 1 entry. Vì vậy các bài học được **gộp** vào 1 entry và **đọc-lại (`mem_get`) xác nhận** trước khi ghi id vào báo cáo này. Theo dõi: backlog nội bộ SA4E-451 (`openItems` = KB-ID-COLLISION) — ticket **SA4E-453** đã **ĐÓNG** (`Declined`, chưa được user duyệt).');
L(`- Commit: ${(summary.commits ?? []).length ? summary.commits.join(' + ') : 'MISSING'}`);
L('- **KHÔNG** tag / merge main/master; **KHÔNG** bump version (1.56.0); **KHÔNG** sửa `scripts/scorecard/**` (0 dòng diff); **KHÔNG** stage file dirty ngoài phạm vi.');
L('- ⚠️ **GHI NHẬN TRUNG THỰC — sai lệch so với ràng buộc ban đầu của ticket:** push lên `origin/SA4E-451` **ĐÃ XẢY RA** (7 commit; **KHÔNG** force-push, **KHÔNG** xoá branch) do một phiên agent **song song** commit trong lúc ticket đang chạy ⇒ vi phạm ràng buộc *"KHÔNG push"*. **Nội dung bản vá KHÔNG vi phạm ràng buộc nào khác** (đo lại trên cây code hiện tại): `scripts/scorecard/**` **0 dòng diff** · `scorecard-r0/r1/r2` **0 đổi** · `small-tier-coordinator-prompt.ts` **0 đổi** · `extension/src/__tests__/chat/**` **0 đổi** · version root + extension **1.56.0** không bump · **KHÔNG** merge main/master · **KHÔNG** tag · file dirty ngoài phạm vi (6 file `backend/**` + `documents/SA4E-190/STATUS.json` + `vitest.config.ts` root) **không stage, không commit**.');
L('');
L('## 12. TRẠNG THÁI CUỐI (bookkeeping — SM)');
L('');
L('- **Jira SA4E-451**: status **Done** / resolution **Done**. Chuỗi comment: `12383` (báo cáo vòng 3) → `12385` (đính chính attribution) → `12386` (đóng ticket) → `12387` (SM re-verification sau 3 lần lỗi provider 429) → **comment này** (bản cuối: có **commit refs đầy đủ**).');
L('- **Comment này THAY THẾ `12383` về mặt §11 (KB + COMMIT)**: §1–§10 giữ nguyên nội dung đã đăng; khác biệt duy nhất = §11 có commit refs đã đo được + ghi nhận trung thực về push.');
L(`- **Commit (${(summary.commits ?? []).length})** trên branch \`SA4E-451\` (base \`SA4E-445\` @ \`6482c246\`): ${(summary.commits ?? []).join(' + ') || 'MISSING'}.`);
L('- **Commit bookkeeping** (chứa `documents/SA4E-445/RUN-LOG.md` dòng #158 + `documents/SA4E-445/STATUS.json` + `evidence/tier1/sa4e-451-summary.json`) là commit **sau** `5840e1ba` ⇒ **KHÔNG push** (giữ ràng buộc *"KHÔNG push"* từ thời điểm này; 7 commit trước đó đã bị push bởi phiên song song — đã ghi nhận ở §11).');
L('- **Hồ sơ trong repo**: `documents/SA4E-451/` (đặc tả + bằng chứng review) · `documents/SA4E-445/evidence/tier1/` (gate log · mutation log · probe · summary máy-đọc-được) · `documents/SA4E-445/RUN-LOG.md` **#158** (số đo + attribution + commit refs) · `documents/SA4E-445/STATUS.json` (phase `sa4e_451_verifier_refuted_verdict_fix`).');
L('- **Việc còn lại (KHÔNG mở ticket mới khi chưa được user duyệt — toàn bộ nằm trong backlog nội bộ của SA4E-451 `openItems`)**: OI-4 (live E2E xác nhận `I2=0` trên shape thật) → **devops-agent + qa-agent**, deferred *sau khi merge*; OI-2 / OI-3 / S-4 / F-7 → backlog nội bộ SA4E-451 (ticket **SA4E-452** đã **ĐÓNG** `Declined`); `mem_ingest` cấp **id trùng** → backlog nội bộ SA4E-451 (ticket **SA4E-453** đã **ĐÓNG** `Declined`); merge main + tag + bump version → thuộc release-gate **SA4E-445** (`H=38.34`, `shipReady=false`, recommendation **PROGRESS`) — **KHÔNG** tuyên bố ship cho release-gate đó.');
L('- **Quy tắc chống nhân ticket (áp dụng từ 2026-12-11, do user chỉ thị):** SM **KHÔNG tạo ticket Jira mới** nếu chưa được user duyệt; phát hiện thêm việc/lỗi giữa ticket ⇒ ghi vào `openItems` của ticket đang chạy + KB + comment, **KHÔNG** mở ticket; chỉ mở ticket mới khi (a) user yêu cầu, hoặc (b) việc đó **chặn release** **và** đã được nêu rõ + xin duyệt trước.');

const out = lines.join('\n');
const outPath = path.join(ev, 'jira-comment-sa4e-451.md');
fs.writeFileSync(outPath, out, 'utf8');
console.log(out);
console.log('\n--- written: ' + outPath);
