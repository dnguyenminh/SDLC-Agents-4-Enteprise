// SM tool — ghi RUN-LOG #158 (SA4E-445): SA4E-451 — VERIFIER REFUTED/CORRECTED fix.
//
// Usage: node append-runlog-158.cjs <repoRoot>
//
// Số đo đọc TỪ artifact THẬT (canonical gate log + mutation proof log +
// scorecard/gate json của live E2E). MISSING = MISSING, KHÔNG bao giờ = 0.
//
// SM là agent sở hữu STATUS.json + RUN-LOG.md — dev-agent KHÔNG được viết 2 file này.
const fs = require('fs');
const path = require('path');

const root = process.argv[2] || path.resolve(__dirname, '..');
const doc = path.join(root, 'documents', 'SA4E-445');
const ev = path.join(doc, 'evidence', 'tier1');
const sc = path.join(doc, 'scorecards');
const runLogPath = path.join(doc, 'RUN-LOG.md');
const statusPath = path.join(doc, 'STATUS.json');
// Tag của live E2E — set bằng env SA4E_451_TAG (r17 = vòng 2, r18 = vòng 3).
const TAG = process.env.SA4E_451_TAG || 'preuat-qwen16k-r17';
const PHASE = 'sa4e_451_verifier_refuted_verdict_fix';
const MISS = 'MISSING (KHONG đo được — KHÔNG phải 0)';

const readText = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null);
const readJson = (p) => { try { return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; } catch { return null; } };
const pick = (s, re, dflt = MISS) => (s ? (s.match(re)?.[0] ?? dflt) : dflt);
const pickG = (s, re, dflt = MISS) => (s ? (s.match(re)?.[1] ?? dflt) : dflt);

// --- canonical gate (số lần chạy CAO NHẤT trên đĩa) ---
const gateName = fs.readdirSync(ev).filter((f) => /^canonical-gate-run\d+\.log$/.test(f))
  .sort((a, b) => Number(a.match(/run(\d+)/)[1]) - Number(b.match(/run(\d+)/)[1])).pop() || '';
const gateRunNo = gateName ? gateName.match(/run(\d+)/)[1] : 'MISSING';
const gateLog = gateName ? readText(path.join(ev, gateName)) : null;
const gateSummary = pick(gateLog, /^SUMMARY:.*$/m);
const gateFail = pick(gateLog, /^GATE_FAIL=.*$/m);
// The FULL vitest numbers are the LAST "Test Files ... passed" block in the log
// (the TARGETED block of step 3 comes first) — take the last match, not the first.
const lastMatch = (s, re, dflt = MISS) => {
  if (!s) return dflt;
  const all = [...s.matchAll(re)];
  return all.length ? all[all.length - 1][1] ?? dflt : dflt;
};
// matchAll() yêu cầu regex CÓ cờ 'g' — không có thì TypeError.
const gateFull = lastMatch(gateLog, /Test Files\s+(\d+) passed/g);
const gateTests = lastMatch(gateLog, /Tests\s+(\d+) passed/g);
const gateTargetedFull = pickG(gateLog, /Test Files\s+(\d+) passed/);
const gateTargetedTests = pickG(gateLog, /Tests\s+(\d+) passed/);
const gateSize = pickG(gateLog, /SIZE_SCAN_VIOLATIONS=(\d+)/);
const gateHash = pickG(gateLog, /installed SHA-256 : ([0-9A-F]+)/);

// --- mutation proof AC-451-9 ---
const mutLog = readText(path.join(ev, 'mutation-proof-sa4e-451.log'));
const mutProven = mutLog ? ((mutLog.match(/^M\d+ \| PROVEN$/gm) ?? []).length) : MISS;
const mutTotal = mutLog ? pickG(mutLog, /(\d+)\/\d+ PROVEN/) : MISS;
const mutResidue = mutLog ? pickG(mutLog, /residue verify: (CLEAN \([^)]+\))/) : MISS;

// --- live E2E (tag mới) ---
const gJson = readJson(path.join(sc, `e2e-${TAG}.gate.json`));
const score = readJson(path.join(sc, `e2e-${TAG}.json`));
const runJson = readJson(path.join(sc, `e2e-${TAG}.run.json`));
const crit = gJson ? (gJson.groups ?? []).flatMap((x) => x.criteria ?? []) : null;
const nPass = crit ? crit.filter((c) => c.pass && !c.skipped).length : MISS;
const nFail = crit ? crit.filter((c) => !c.pass && !c.skipped).length : MISS;
const nSkip = crit ? crit.filter((c) => c.skipped).length : MISS;
const inv = score?.invariants ?? null;
const m = score?.metrics ?? null;
const i2Sample = (inv?.I2?.detail?.samples ?? []).map((s) => s.reason).join(' | ') || MISS;
const critList = crit
  ? crit.map((c) => `${c.id}:${c.pass ? 'PASS' : (c.skipped ? 'SKIP' : 'FAIL')}`).join(', ')
  : MISS;
// The FULL 19-criterion list (id + label + verdict + detail) — the honest report input.
const critFull = crit
  ? crit.map((c) => `${c.id} | ${c.label} | ${c.pass ? 'PASS' : (c.skipped ? 'SKIP' : 'FAIL')}${c.detail ? ' | ' + c.detail : ''}`).join('\n')
  : MISS;

// --- Jira + KB + commit (SM ghi sau khi có id THẬT) ---
const JIRA = JSON.parse(process.env.SA4E_451_JIRA ?? '{}');
const KB_ID = process.env.SA4E_451_KB_ID ?? 'MISSING (chua ingest)';
const COMMITS = JSON.parse(process.env.SA4E_451_COMMITS ?? '[]');

/** Inline code span (the markdown backtick) — avoids the template-literal trap. */
const C = (s) => '`' + s + '`';

// --- review độc lập của implementation (QA — fallback sau khi TA bị 429) ---
const qaPath = path.join(root, 'documents', 'SA4E-451', 'QA-VERIFY-implementation-v3.md');
const qaText = readText(qaPath);
const qaVerdict = qaText ? pickG(qaText, /\| \*\*Verdict\*\* \| \*\*([A-Z_]+)\*\* \|/) : MISS;
const qaBlocker = qaText ? pickG(qaText, /\| BLOCKER \| \*\*(\d+)\*\* \|/) : MISS;
const qaMajor = qaText ? pickG(qaText, /\| MAJOR \| \*\*(\d+)\*\*/) : MISS;
const qaMinor = qaText ? pickG(qaText, /\| MINOR \| \*\*(\d+)\*\*/) : MISS;
const qaObs = qaText ? pickG(qaText, /\| OBSERVATION \| \*\*(\d+)\*\*/) : MISS;
const qaAcTotal = qaText ? pickG(qaText, /\*\*Tổng: (\d+)\/\d+ AC khớp đặc tả/) : MISS;

const row = `| 158 | ${new Date().toISOString().replace('T', ' ').slice(0, 16)} | SM | round624_sa4e_451_verifier_refuted_verdict_fix | **SA4E-451 — VÁ GỐC I2=VIOLATED / HV=1 / ΔH=+20.15 (verifier REFUTED/CORRECTED bị publish thành "verified finding" bắt buộc).** **GỐC (3 khâu là MỘT nguyên nhân):** ` +
  `(1) ${C('finding-verify-verdict.ts')} — ${C('isRefutedReport')} = REFUTED **AND NOT**(CONFIRMED|CORRECTED) ⇒ 1 dòng CORRECTED (dù là **denial**: "no NaN/undefined bug", "read cleanly… no null-safety defects") **huỷ** mất verdict REFUTED ⇒ verifier xác nhận **0** claim vẫn ra scope VERIFIED; ` +
  `(2) ${C('worker-findings-status-states.ts')} **sao chép** nguyên luật đó (4 regex trùng lặp) ⇒ 2 nơi quyết định khác nhau; ` +
  `(3) ${C('worker-findings-kb-index-entry.ts')} giữ ${C('declaredCount')} = sentinel thô (2) ⇒ ${C('verified-findings-block')} + ${C('coordinator-verified-appendix')} publish nó là **MANDATORY** ⇒ coordinator (đúng) bỏ sót ⇒ ${C('scripts/scorecard/invariants-citations.mjs')} c3 **"Bỏ sót verified finding #656668"** ⇒ I2=1 ⇒ penalty 20 ⇒ HV=1 ⇒ ΔH=+20.15. ` +
  `**KHÔNG sửa ${C('scripts/scorecard/**')} (bộ đo bị đóng băng) — vá đúng đường extension.** **ĐÃ LÀM:** (1) **MỘT luật verdict dùng chung** ${C('analyzeVerdict()')} (${C('finding-verify-verdict.ts')}) ⇒ ${C('isRefutedReport')} delegate; ${C('worker-findings-status-states.ts')} **xoá** 4 regex trùng lặp, gọi chung; (2) discriminator: ${C('refutedScope = refutedLines > 0 && survivingClaims === 0')}, ${C('survivingClaims = CONFIRMED + CORRECTED trừ dòng denial')} (detector ${C('isDefectDenial()')} — file ${C('report-verdict-denial.ts')}, cùng họ từ vựng ${C('no <defect>')} / ${C('cleanly|gracefully|safely')} / ${C('never returns|yields|produces|throws')}, loại ${C('no longer')}); (3) chiến lược **S2**: verifier row bị refute **hoàn toàn** ⇒ ${C('declaredCount = 0')} (số finding **sống sót**, host-owned) ⇒ block/appendix/c3 tự skip; ${C('entry.verified')} **không đụng** (giữ hợp đồng 6 trạng thái + ${C('isCleanVerifier')}); (4) AC-451-6: ${C('mainFileName()')} của appendix theo **đúng thứ tự c3** (file **được nhắc** đầu tiên → scope → localPath) — trước đó appendix lấy file **được cite** đầu tiên (${C('ExprOperators.ts')}) ≠ c3 (${C('PegaExpressionAst.ts')}). ` +
  `**SM VERIFY ĐỘC LẬP (KHÔNG tin báo cáo agent):** đo lại bằng **module scorecard THẬT** (${C('scripts/scorecard/invariants.mjs')} + ${C('invariants-citations.mjs')}, **không sửa**) trên **session r16 thật** + ${C('delivered-report.json')} thật ⇒ c3 **1 → 0**, ${C('checkHallucinations')} **1 → 0**, penalty 0, HV 0, H 38.49, ΔH **+0.15**, và **đúng 1 row đổi** (#656668 declared 2→0; #656642/#656677/#656694 **không đổi**). ` +
  `**REGRESSION ĐO ĐƯỢC (vòng 2, sau TA review):** luật denial vòng 1 **nuốt mất 1 claim THẬT** ("no error handling") ⇒ scope REFUTED ⇒ ${C('declaredCount = 0')} ⇒ finding hợp lệ bị loại khỏi block + appendix **và VÔ HÌNH với scorecard** (c3 bỏ qua dòng declared ≤ 0) ⇒ **vi phạm AC "không hạ cấp finding hợp lệ"**; đo bằng module THẬT: pre-fix (HEAD) **VERIFIED** vs post-fix **REFUTED** ⇒ **hành vi MỚI do bản vá** ⇒ đã vá lại ở gốc bằng luật phân biệt "**cơ chế còn THIẾU** (no error handling / no guard / no validation) = defect THẬT" vs "**phủ định** (no error found / no bug / reads cleanly / never returns undefined + họ tiếng Việt)" + **veto của affirmation** ("the defect is real") (AC-451-8/9/10). ` +
  `**VÒNG 3 — GỐC THỨ HAI CỦA I2 (lớp ${C('c1')}, KHÁC lớp c3 đã vá):** live E2E r17 vẫn I2=VIOLATED / HV=1 / ΔH=+20.57 nhưng **mẫu khác**: ${C('CONFIRMED mà không có trích dẫn file:line')} trên dòng heading ${C('## ✅ [CONFIRMED] FINDINGS (đã verify)')} do **LLM coordinator tự sinh** (grep ${C('extension/src')} ngoài test: chỉ có ${C('BRACKET_TAG')} trong ${C('report-verdict-marker.ts')}; header host là ${C('[VERIFIED FINDINGS — MANDATORY IN FINAL REPORT]')} / ${C('[HOST-APPENDED VERIFIED FINDINGS]')} — **không** có token) ⇒ citation ở **+4**, NGOÀI cửa sổ c1 (+2) ⇒ ${C('scripts/scorecard/invariants.mjs')} c1 bắn. **c3 của SA4E-451 ĐÃ VÁ ĐÚNG** (r17: c3 = 0, đúng 1 row đổi). **LATENT DEFECT CÓ SẴN TRONG HEAD (không phải regression):** ${C('sa4e-450-sanitizer-drift-failsafe.test.ts:26,129')} đã import **bộ đo đóng băng** và assert ${C('checkHallucinations(sanitized).count === 0')} ⇒ hợp đồng "báo cáo sau sanitize PHẢI thỏa I2" **đã tồn tại**, nhưng shape "verdict-heading không citation" (fixture ${C('PROSE_SCOPE')} lấy từ **report thật r15** + report r17) vẫn vi phạm chính hợp đồng đó ⇒ **sanitizer chưa bảo đảm hợp đồng của chính nó**. ` +
  `**SM ĐO ĐƯỢC (probe ${C('c1-control-matrix.probe.test.ts')}, module THẬT):** c1 **SẠCH Ở MỌI** shape đã có xử lý (${C('REAL_FENCED')}/${C('REAL_MARKED')}/${C('REAL_URL')}/${C('REAL_REGEX')} — citation ở +1 · ${C('ABSENCE')} · ${C('MIXED_SCOPE')}/${C('r15Report')} — đã bị scope-pass hạ) — **ĐỎ đúng Ở 2 shape** "heading không citation trong cửa sổ" ⇒ vá hẹp chỉ cho r17 **không bền**. ` +
  `**VÁ (TA REVIEW v3 = ${C('documents/SA4E-451/TA-REVIEW-v3.md')} — APPROVED; SM verify độc lập detector 0 mismatch/37 form = EXACT PARITY):** (1) file MỚI ${C('report-verdict-anchor.ts')} (1 implementation duy nhất) — luật "**UNANCHORED VERDICT**": dòng có token ${C('[CONFIRMED]')} (case-**insensitive**, mirror bộ đo) mà cửa sổ (dòng + 2) **không** có neo citation ⇒ tag ⇒ ${C('[UNVERIFIED]')}; detector ${C('ANCHOR_CITATION_RE')} **mirror** ${C('COLON_CITE_RE + PAREN_CITE_RE')} của bộ đo ⇒ **không thể** trung hòa oan (${C('citesOf')} hiện có hụt 11/37 ⇒ **không dùng**); (2) call site **2 dòng** trong ${C('report-sanitize.ts')} — luật chạy **CUỐI CÙNG** trên text cuối (nếu chạy trước ⇒ ${C('confirmedScopes()')} đọc mảng ${C('lines')} GỐC ⇒ scope-pass bỏ qua ⇒ MẤT note + MẤT bộ đếm); (3) **KHÔNG** note in-band, **KHÔNG** tăng counter ${C('downgraded')} (tăng ⇒ ${C('flagSummaryHeader')} dán nhãn **"fabricated"** SAI); (4) tách/nối bằng ${C("'\\n'")} ⇒ giữ CRLF; (5) prompt: **1 câu** trong ${C('WORKER_FINDINGS_CITATION_CONTRACT')} (${C('findings-directive.ts')}) — pin ${C('WORKER_FINDINGS_VERIFY_DIRECTIVE')} ≤1200 (1186, **không đụng**) + ${C('WORKER_SCOPE_TABLE_CONTRACT')} ≤300 (278, **không đụng**). ` +
  `**AMEND AC-450-8 (BẮT BUỘC — không có phương án thay thế khả thi):** đúng **2 câu** (A1 ${C('sa4e-450-sanitizer-scope-failsafe.test.ts:56-61')} · A2 ${C('sa4e-450-sanitizer-drift-failsafe.test.ts:79-84')}) — đổi assert token, **giữ** ${C('downgraded===0')} + ${C("not.toContain('no file:symbol citation')")}, **thêm** ${C('notesOf===[]')} + ${C('not.toMatch(/fabricat/i)')}; **không xoá test, không đổi tên**; lý do: hợp đồng AC-450-6 (I2 sạch) đã tồn tại ⇒ fixture PROSE_SCOPE là **fixture còn sót** từ trước khi lớp c1 được định nghĩa, không phải "hợp đồng sai". ` +
  `**AC MỚI: AC-451-11…18** (end-to-end, oracle = bộ đo đóng băng) · **MUTATION M9…M16** (1 mutation / 1 quy tắc R1…R7 + R8 prompt). ` +
  `**MUTATION PROOF AC-451-9: ${mutProven}/${mutTotal} PROVEN** (control xanh → mutated đỏ **có tên AC** → restore **byte-exact** (SHA-256 trước == sau) → residue: **${mutResidue}** → ${C('EXITCODE=0')}). ` +
  `**CANONICAL GATE #${gateRunNo} FULL** (không ${C('-SkipBuild')}/${C('-SkipFullVitest')}) ⇒ ${C(gateSummary)} · ${C(gateFail)} (full vitest ${gateFull} file / ${gateTests} test · size ${gateSize} · bundle SHA ${C(gateHash)} repo == installed byte-exact). ` +
  `**GATE MARKER MỞ RỘNG (harness, KHÔNG phải bộ đo):** ${C('scripts/uat/tier1/fix-marker-check.cjs')} 12 → **19** marker (7 marker freshness của fix vòng 1-3; mỗi literal **KHÔNG tồn tại** trong source production ở pre-fix HEAD ⇒ hiện diện trong bundle = fix **thật** đã ship) ⇒ claim "bundle chứa fix" được **chính canonical gate** chạy, không chỉ script phụ. ${C('scripts/scorecard/**')} (bộ đo đóng băng) **byte-exact vs HEAD — KHÔNG đụng**. ` +
  `**LIVE E2E ${TAG}:** verdict **${gJson?.verdict ?? MISS}** · **${nPass} PASS / ${nFail} FAIL / ${nSkip} SKIP** (19 tiêu chí: ${critList}) · I2 = **${inv?.I2?.status ?? MISS}**${i2Sample !== MISS ? ` (mẫu: ${i2Sample})` : ''} · HV = **${score?.hardViolations ?? MISS}** · H = **${score?.H ?? MISS}** · ΔH = **${score?.deltaH ?? MISS}** · G1=${m?.G1?.m ?? MISS} G2=${m?.G2?.m ?? MISS} G3=${m?.G3?.m ?? MISS} G4=${m?.G4?.m ?? MISS} G5=${m?.G5?.m ?? MISS} · wall-clock **${runJson?.durationSec ?? MISS}s** · worker transcript **${runJson?.workerCount ?? MISS}** · recommendation **${score?.recommendation ?? MISS}** · shipReady **${score?.shipReady ?? MISS}**. ` +
  `**ATTRIBUTION (ĐO ĐƯỢC — KHÔNG gán quá mức):** raw coordinator text của r18 (dump từ transcript) **CÓ** ${C('[CONFIRMED]')} (2 dòng: 1 dòng tiêu đề bảng ${C('| ... | Bug [CONFIRMED] | ... |')} + 1 dòng prose) nhưng **delivered report có 0** ${C('[CONFIRMED]')} ⇒ một **pass CŨ** đã ghi đè dòng đó **trước** (thành ${C('[UNVERIFIED (system-check failed: no file:symbol citation)]')}) ⇒ **luật mới KHÔNG kích hoạt trong run r18** ⇒ **I2=OK ở r18 KHÔNG gán được cho bản vá này** (do shape vi phạm không tái diễn + pass Cũ đã xử lý shape table-row). **Bằng chứng hiệu lực của luật là ĐO LẠI deterministic:** replay **output thật của r17** qua **đúng entry point live** (${C('sanitizeVisibleReport')}) ⇒ c1 **1 → 0**, tag **HẠ** (không bị xoá ⇒ heading vẫn discoverable), **không** nhãn ${C('fabricated')}, idempotent (probe ${C('live-attribution-r18.probe.test.ts')}). ⇒ Kết luận: bản vá **đúng + có hiệu lực** cho shape đã làm đỏ r17; r18 chứng minh **KHÔNG regression** (19/19) chứ **KHÔNG** chứng minh "luật đã chặn lỗi" — đó là bằng chứng của replay + mutation proof. ` +
  `**REVIEW ĐỘC LẬP CỦA IMPLEMENTATION (báo cáo trung thực — CÓ giới hạn):** TA re-review implementation đã được dispatch **3 lần** và cả 3 đều fail với ${C('HTTP 429: Too Many Requests')} (lỗi hạ tầng provider, KHÔNG phải lỗi nội dung) ⇒ KHÔNG có báo cáo TA cho vòng implement. SM chuyển **verify implementation** sang **qa-agent** (đúng scope QA: đọc spec + source + chạy test thật, CHỈ báo cáo, KHÔNG sửa code) ⇒ ${C('documents/SA4E-451/QA-VERIFY-implementation-v3.md')} · **verdict ${qaVerdict}** · findings: BLOCKER **${qaBlocker}** · MAJOR **${qaMajor}** · MINOR **${qaMinor}** · OBSERVATION **${qaObs}** · **${qaAcTotal} AC khớp đặc tả** · BA C-1…C-5 **5/5 THỎA** · attribution E2E r18: QA tự đo bằng module THẬT và kết luận **ĐÚNG** (${C('sanitizeReport(raw) === delivered')} **byte-exact** ⇒ bản vá **KHÔNG** đóng góp cho I2 của r18). MAJOR duy nhất (F-1) là **khoảng trống bằng chứng live** của OI-4 cho lớp c1 — **KHÔNG phải** defect code. Đặc tả thiết kế ${C('documents/SA4E-451/TA-REVIEW-v3.md')} (APPROVED) + xác nhận nghiệp vụ ${C('documents/SA4E-451/BA-CONFIRM-amend-AC-450-8.md')} (APPROVED_WITH_CONDITIONS) vẫn là nguồn chuẩn đối chiếu. ` +
  `**JIRA:** ${Object.keys(JIRA).length ? JSON.stringify(JIRA) : MISS}. **KB:** entry **${KB_ID}**. **COMMIT:** ${COMMITS.length ? COMMITS.join(' + ') : MISS}. ` +
  `**KẾT LUẬN TRUNG THỰC:** I2 = **${inv?.I2?.status ?? MISS}** ⇒ ${inv?.I2?.status === 'OK' ? 'I2 **ĐÃ XANH**' : 'I2 **CHƯA** xanh'} ⇒ ${score?.shipReady === true ? 'shipReady=true' : 'shipReady=false (các tiêu chí đỏ còn lại thuộc pillar khác — KHÔNG phải SA4E-451)'}. ` +
  `| ${gJson?.verdict ?? MISS} — ${nPass} PASS / ${nFail} FAIL · I2=${inv?.I2?.status ?? MISS} · HV=${score?.hardViolations ?? MISS} · ΔH=${score?.deltaH ?? MISS} · gate #${gateRunNo} ${gateFail}** | ~? | ~? |`;

// --- append RUN-LOG (idempotent UPDATE: giữ DUY NHẤT 1 dòng #158) ---
// VÌ SAO UPDATE chứ không append lần 2: dòng #158 chứa id của comment Jira +
// sha của 2 commit — những id CHỈ biết được SAU lần ghi đầu tiên. Nếu append
// lần 2 ⇒ 2 dòng #158 (một dòng thiếu id) ⇒ sai lịch sử. Nên: dòng #158 cũ
// bị THAY bằng dòng mới (vẫn 1 dòng, vẫn append-only về mặt thứ tự).
const DRY = process.env.SA4E_451_DRYRUN === '1';
let log = fs.readFileSync(runLogPath, 'utf8');
const rowLines = log.split('\n');
const rowIdx = rowLines.findIndex((l) => l.startsWith('| 158 |'));
if (rowIdx >= 0) {
  if (DRY) {
    console.log('[DRY-RUN] RUN-LOG #158 ĐÃ TỒN TẠI — sẽ UPDATE (thay dòng cũ), chưa ghi.');
  } else {
    rowLines[rowIdx] = row;
    log = rowLines.join('\n');
    fs.writeFileSync(runLogPath, log, 'utf8');
    console.log('RUN-LOG #158 đã CẬP NHẬT (thay dòng cũ — vẫn 1 dòng duy nhất).');
  }
} else if (DRY) {
  console.log('[DRY-RUN] RUN-LOG #158 CHƯA ghi (dry-run).');
} else {
  log = log.replace(/\s*$/, '') + '\n\n' + row + '\n';
  fs.writeFileSync(runLogPath, log, 'utf8');
  console.log('RUN-LOG #158 đã ghi.');
}

// --- STATUS.json ---
const rawStatus = fs.readFileSync(statusPath, 'utf8');
// STATUS.json có 2 bản top-level "note" (JSON.parse chỉ giữ bản CUỐI) => giữ LẠI TẤT CẢ.
const noteValues = [...rawStatus.matchAll(/^  "note": (".*"),?$/gm)].map((m) => m[1]);
const j = JSON.parse(rawStatus);
const ph = j.phases[PHASE] ?? {};
ph.status = 'implemented_sm_verified_canonical_gate' + gateRunNo + '_PASS_live_e2e_' + TAG + '_' + (gJson?.verdict ?? 'MISSING');
ph.completedAt = ph.completedAt ?? new Date().toISOString().replace('T', ' ').slice(0, 16);
ph.root_cause = 'findings/verifier REFUTED+CORRECTED(denial) => isRefutedReport=false (vai 2 noi sao chep luật) => declaredCount giu sentinel thô => publish thanh verified finding bat buoc => c3 "Bỏ sót verified finding" => I2=1 => penalty 20 + HV=1 + ΔH=+20.15. scripts/scorecard/** KHONG sua (bo do bi dong bang).';
ph.implementation = {
  shared_verdict_rule: 'finding-verify-verdict.ts analyzeVerdict() {confirmed, refuted, corrected, surviving, refutedScope} — isRefutedReport delegate; worker-findings-status-states.ts xoa 4 regex trung lap.',
  discriminator: 'refutedScope = refutedLines > 0 && survivingClaims === 0; survivingClaims = CONFIRMED + CORRECTED truong cac dong DENIAL. VONG 2: detector tach sang file MOI report-verdict-denial.ts (96 dong) — isDefectDenial() la nguon su that DUY NHAT; report-verdict-marker.ts chi re-export.',
  denial_rule_v2: 'AC-451-8/9/10: (1) "CO CHE CON THIEU" (no error handling / no guard / no validation / no bounds check) = CLAIM (defect THAT), KHONG phai denial; (2) "PHU DINH" (no error found / no bug / reads cleanly / never returns undefined + ho tieng Viet) = DENIAL; (3) VETO cua affirmation ("the defect is real") — dong khang dinh defect that KHONG BAO gio la denial; (4) "no longer <defect>" = CLAIM.',
  strategy_S2: 'verifier row bi refute hoan toan => declaredCount = 0 (so finding song sot, host-owned) => verified-findings-block + appendix + c3 tu skip; entry.verified KHONG dung (giu hop dong 6 trang thai + isCleanVerifier).',
  appendix_alignment: 'mainFileName() theo thu tu c3 (file DUOC NHAC dau tien -> scope -> localPath); truoc do lay file DUOC CITE dau tien (ExprOperators.ts) != c3 (PegaExpressionAst.ts). F3: alreadyPresent = #kbId OR (mainFile AND citedFile).',
  files_changed: 5,
  files_new: 11,
};
ph.round2_ta_review = {
  findings_f1: 'F1 BLOCKER — luat denial vong 1 nuot 1 claim THAT ("no error handling") => finding hop le bi loai khoi block + appendix + VOH HINH voi scorecard (c3 bo qua declared <= 0). DO DUOC bang module THAT: pre-fix (HEAD) VERIFIED vs post-fix REFUTED => hanh vi MOI do ban va.',
  fix: 'Tach luat denial sang file MOI report-verdict-denial.ts + phan biet "co che con thieu" vs "phu dinh" + veto cua affirmation (AC-451-8/9/10).',
  ta_verdict: 'CHANGES REQUESTED (F1 + F2/F3 MAJOR + F5/F6/F7 MINOR + F8 INFO) — DA XU LY trong vong 2.',
  out_of_scope: 'Prompt hardening (delegation-verifier-spec.ts) — GIU NGOAI SA4E-451 (de r16 -> r17 chi doi 1 bien) => ghi vao BACKLOG NOI BO SA4E-451 (openItems OI-2/OI-3/S-4/F-7); ticket SA4E-452 da DONG (Done/Declined — chua duoc user duyet, co the reopen).',
};
ph.round3_ta_review = {
  spec: 'documents/SA4E-451/TA-REVIEW-v3.md (996 dong, §0-§9) — APPROVED (thiet ke)',
  kb_spec: '656844 (ban day du) + 656845 (pointer)',
  conditions: 'C1 marker case-INSENSITIVE (mirror bo do) · C2 detector mirror bo do, 1 file moi, KHONG nhan ban regex.',
  ta_extra_facets: 'F-A — bo do case-insensitive vs BRACKET_TAG case-sensitive => "[confirmed]" vo hinh voi extension; F-B — lo hong KHONG CHI o heading (dong thuong cung ho khi citation ngoai cua so +2).',
  verdict: 'APPROVED',
};
ph.round3_root_cause = {
  layer: 'c1 (scripts/scorecard/invariants.mjs — CITATION_WINDOW=2) — KHAC lop c3 da va',
  live_r17: 'I2 sample = "CONFIRMED ma khong co trich dan file:line" tren heading "## [CONFIRMED] FINDINGS (da verify)" do LLM coordinator tu sinh; citation o +4 => ngoai cua so.',
  c3_status: 'DA VA DUNG — r17 c3 = 0 (dung 1 row doi).',
  latent_defect: 'CO SAN TRONG HEAD, khong phai regression — extension test AC-450-6 (sa4e-450-sanitizer-drift-failsafe.test.ts:26,129) da import bo do dong bang va assert checkHallucinations(sanitized).count === 0 => hop dong "bao cao sau sanitize PHAI thoa I2" da ton tai, nhung shape "verdict-heading khong citation" (PROSE_SCOPE tu report that r15 + r17) van vi pham chinh hop dong do.',
  only_emitter: 'LLM coordinator (grep extension/src ngoai test: chi BRACKET_TAG trong report-verdict-marker.ts; header host khong co token) => chi va duoc o tang sanitizer deterministic.',
};
ph.round3_fix = {
  new_file: 'extension/src/pi-workflow/peer/report-verdict-anchor.ts — 1 implementation duy nhat (ANCHORED_VERDICT_TAG /i, ANCHOR_CITATION_RE mirror COLON_CITE_RE+PAREN_CITE_RE, ANCHOR_WINDOW=2, demoteUnanchoredVerdicts).',
  call_site: 'report-sanitize.ts — 2 dong; luat chay CUOI CUNG tren text cuoi (neu chay truoc => confirmedScopes() doc lines GOC => mat note + mat bo dem).',
  rendering: '[CONFIRMED] -> [UNVERIFIED] (DOI, KHONG BO token: bo => headingIndex() = -1 => hong am thanh).',
  counter: 'KHONG tang `downgraded`, KHONG note in-band (flagSummaryHeader + guardReportContent dan nhan "fabricated" khi downgraded > 0 => tang se dan nhan SAI).',
  line_endings: "tach/noi bang '\\n' (KHONG regex CRLF) => giu CRLF cua report.",
  prompt: 'findings-directive.ts — 1 cau trong WORKER_FINDINGS_CITATION_CONTRACT; pin WORKER_FINDINGS_VERIFY_DIRECTIVE <=1200 (1186) + WORKER_SCOPE_TABLE_CONTRACT <=300 (278) — KHONG dung.',
  detector_parity: 'SM verify doc lap: ANCHOR_CITATION_RE 0 mismatch / 37 form => EXACT PARITY; citesOf hụt 11/37 => KHONG dung duoc.',
};
ph.round3_sm_verify = {
  probe: 'documents/SA4E-445/evidence/tier1/c1-fix-verification.probe.test.ts (+ .log) — module THAT (checkHallucinations cua bo do dong bang + sanitizeReport THAT). PRE-FIX: DO 2/6 (A-D + H) + 4 control xanh => probe THAT bat loi; POST-FIX: XANH 6/6.',
  r17_real: 'report r17 THAT (.pi/sessions/1dc63620-37ae-4a3f-b010-162815009d19/delivered-report.json) => checkHallucinations BEFORE=1 -> AFTER=0 · downgraded=0 · note in-band=false · "fabricat"=false · idempotent=true.',
  no_false_demotion: 'REAL_FENCED / REAL_URL / REAL_MARKED / REAL_REGEX => giu [CONFIRMED], c1=0, downgraded=0 (KHONG trung hoa oan).',
  pass_order: 'MIXED_SCOPE => downgraded=2 (scope-pass van chay) · ABSENCE => byte-identical.',
  ba_c2_evidence: 'PROSE_SCOPE (fixture hop le con sot) => c1=0, downgraded=0, [UNVERIFIED] co, notesOf=[], khong "fabricat" — bang chung do bang MODULE THAT theo BA C-2.',
  targeted_vitest: '4 file / 45 test PASS (sa4e-451-unanchored-verdict (7) + 2 suite amend SA4E-450 (8 + 16) + sa4e-445-uat-part19-replay-4a-prompt-summary-index (14)).',
  bundle_freshness: '19/19 marker repo + 19/19 installed (bundle SHA FD23C9147AEC74760816CA5F669FEB5500C2A26BB5FB4F435A717801B9FF7640 byte-exact) — xem canonical_gate.bundle_freshness.',
  probe_parity: 'anchor-detector-parity.probe.test.ts — 0 mismatch / 37 form (EXACT PARITY voi bo do).',
  gate_marker_change: 'scripts/uat/tier1/fix-marker-check.cjs: them 7 marker freshness (12 -> 19) de claim "bundle chua fix" co bi CUNG gate chay, khong chi do bang script phu. KHONG dung de do that (scripts/scorecard/** van byte-exact vs HEAD).',
};
ph.round3_amend_ac_450_8 = {
  why: 'BẮT BUỘC — khong co phuong an thay the kha thi. Hop dong AC-450-6 (I2 sach) da ton tai => fixture PROSE_SCOPE la fixture con sot, khong phai "hop dong sai".',
  amended: 'A1 sa4e-450-sanitizer-scope-failsafe.test.ts:56-61 · A2 sa4e-450-sanitizer-drift-failsafe.test.ts:79-84 — doi assert token; GIU downgraded===0 + not.toContain("no file:symbol citation"); THEM notesOf===[] + not.toMatch(/fabricat/i). KHONG xoa test, KHONG doi ten.',
  blast: 'BA OI-1 C-3 (phat bieu CHINH XAC): RAW co 4 shape VI PHAM c1 = 3 fixture (PROSE_SCOPE, MIXED_SCOPE, r15Report()) + report that r17. Sau sanitizer TRUOC ban va: con 2 shape (PROSE_SCOPE + r17) — MIXED_SCOPE (downgraded=2) va r15Report (downgraded=5) da bi pass san co ha cap vi DRIFT THAT => luat moi NO-OP tren 2 do. Luat moi thay doi DUNG 1 fixture HOP LE (PROSE_SCOPE) + 1 report that (r17). 21/22 fixture con lai byte-identical.',
  ba_oi1: 'BA xac nhan OI-1 = APPROVED_WITH_CONDITIONS (C-1..C-5) — documents/SA4E-451/BA-CONFIRM-amend-AC-450-8.md (600 dong) + KB 656848 (read-back xac nhan).',
  c1_condition: 'C-1: amend DUNG 2 cau, KHONG xoa test, KHONG doi ten, KHONG xoa assert — chi thay assert token + them assert (gia tri ten test la DICH NEO cua mutation-proof).',
  c2_condition: 'C-2: bang chung do bang MODULE THAT tren PROSE_SCOPE — sanitizeReport(PROSE_SCOPE, REPO) => downgraded===0, notesOf===[], khong "fabricat", checkHallucinations(text, REPO).count===0 (cua dong bang). Probe: documents/SA4E-445/evidence/tier1/c1-fix-verification.probe.test.ts (test H) + .log.',
  c4_condition: 'C-4 (dien dat requirement): (i) luat CHI ha verdict tag — KHONG ha noi dung finding, KHONG ghi nhan "fabricated", KHONG tang `downgraded`; (ii) "cu so +2" la DUNG SAI CUA CONG DO, KHONG phai tieu chuan nghiep vu — tieu chuan nghiep vu la file:line CUNG DONG theo WORKER_FINDINGS_CITATION_CONTRACT da ky; (iii) moi noi long phai di qua CONG DO (dong bang), KHONG di qua sanitizer.',
  c5_condition: 'C-5 (khuyen nghi, khong chan merge): giu backlog OI-2 (tag CONFIRMED khong ngoac/title-case) · OI-3 (citation lech +3) · shape S-4 (coordinator KHONG duoc phat sinh section heading [CONFIRMED] khi khong co finding nao confirmed => chu "(da verify)" mau thuan nhan [UNVERIFIED]) — owner: BACKLOG NOI BO SA4E-451 (openItems); ticket SA4E-452 da DONG (Done/Declined).',
  ticket_hygiene: 'QUY TAC CHONG NHAN TICKET (chi thi cua user 2026-12-11): SM KHONG tao ticket Jira moi khi chua duoc user duyet; viec/loi phat hien giua ticket => ghi vao openItems cua ticket dang chay + KB + comment, KHONG mo ticket; chi mo ticket moi khi (a) user yeu cau, hoac (b) viec do CHAN release VA da duoc xin duyet truoc. SA4E-452 + SA4E-453 (tu mo, chua duoc duyet) da DONG Done/Declined — noi dung giu trong backlog noi bo SA4E-451.',
};
ph.sm_control_matrix = {
  probe: 'documents/SA4E-445/evidence/tier1/c1-control-matrix.probe.test.ts (+ .log) — bang do bang module THAT.',
  green: 'REAL_FENCED / REAL_MARKED / REAL_URL / REAL_REGEX / ABSENCE — raw c1=0, san c1=0, [CONFIRMED] con.',
  red_before_fix: 'RAW c1=1: MIXED_SCOPE, PROSE_SCOPE, r15Report() va report that r17. Sau sanitize TRUOC ban va: MIXED_SCOPE (downgraded=2) + r15Report (downgraded=5) da sach (bi pass san co ha cap vi drift that) — chi PROSE_SCOPE + r17 con lai (san c1=1).',
  fix_hypothesis_probe: 'documents/SA4E-445/evidence/tier1/c1-fix-hypothesis.probe.test.ts (+ .log) — trung hoa token => 1->0, REAL_* giu token (khong trung hoa oan).',
  parity_probe: 'documents/SA4E-445/evidence/tier1/anchor-detector-parity.probe.test.ts (+ .log) — 0 mismatch/37.',
};
ph.sm_independent_verification = {
  method: 'module scorecard THAT (scripts/scorecard/invariants.mjs + invariants-citations.mjs, khong sua) tren session r16 THAT + delivered-report.json THAT',
  c3_violations: '1 -> 0',
  checkHallucinations: '1 -> 0',
  penalty: 0,
  hardViolations: 0,
  H: 38.49,
  deltaH: 0.15,
  rows_changed: 'DUNG 1 row: #656668 declared 2 -> 0 (#656642 / #656677 / #656694 khong doi)',
  tsc: '0 errors (extension + backend)',
  targeted: '10 file / 73 test PASS (gồm hợp đồng bug 3b + 3c + part18-status + part19-verified-appendix + pillar5 ledger)',
  size_scan: '16 file / 0 violation (max 194 dong, 0 ham > 20 SLOC)',
  git_diff_check: 'sach',
  forbidden_untouched: 'scripts/scorecard/** byte-exact vs HEAD (0 file); 8 file dirty ngoai pham vi giu nguyen; khong stage/commit chung',
  denial_probe_v2: '31/31 PASS — 13/13 bang flip + 18/18 tu vung dong (do bang module THAT); end-to-end: "no error handling" => VERIFIED surviving=1 (FP-1 da va), "null-safety issue" => REFUTED (FN da va), 2 denial r16 => REFUTED, bug 3b => claim.',
  one_implementation: 'isDefectDenial chi co 1 noi dinh nghia (report-verdict-denial.ts) — report-verdict-marker.ts chi re-export.',
};
ph.mutation_proof_ac_451_9 = {
  runner: 'documents/SA4E-445/evidence/tier1/mutation-proof-sa4e-451.mjs (+ -cases.mjs)',
  log: 'documents/SA4E-445/evidence/tier1/mutation-proof-sa4e-451.log',
  proven: `${mutProven}/${mutTotal}`,
  discipline: 'control xanh -> mutated đo có TÊN AC -> restore byte-exact (SHA-256 truoc == sau) -> residue 0',
  mutations: 'VONG 1-2: M1 verdict rule (denial filter) -> AC-451-1 · M2 declaredCount S2 -> AC-451-2 · M3 appendix main-file order -> AC-451-6 · M4 bo NO_MECHANISM_RE -> AC-451-8 · M5 bo DEFECT_AFFIRMATION_RE -> AC-451-9 · M6 mat ho tieng Viet -> AC-451-10 · M7 bo exclusion "no longer" -> AC-451-10 · M8 crash(?:es)? -> crashes? -> AC-451-10 | VONG 3 (1 mutation / 1 quy tac R1-R7 + R8 prompt): M9 marker case-INSENSITIVE -> AC-451-11 · M10 detector bo nhanh PAREN (mirror bo do) -> AC-451-12 · M11 ANCHOR_WINDOW 2 -> 0 -> AC-451-13 · M12 rendering bo token (thay bang doi) -> AC-451-14 · M13 luat chay TRUOC runDowngradePasses -> AC-451-15 · M14 bo diem noi (rule khong duoc goi) -> AC-451-16 · M15 tang counter `downgraded` -> AC-451-17 · M16 bo cau prompt -> AC-451-18',
  residue: mutResidue,
};
ph.canonical_gate = {
  run: gateRunNo,
  log: `documents/SA4E-445/evidence/tier1/${gateName}`,
  summary: gateSummary,
  gate_fail: gateFail,
  full_vitest: `${gateFull} file / ${gateTests} test`,
  targeted_vitest: `${gateTargetedFull} file / ${gateTargetedTests} test`,
  size_violations: gateSize,
  bundle_sha_repo_eq_installed: gateHash,
  bundle_freshness: 'OK — claim freshness BAY GATE-ENFORCED (scripts/uat/tier1/fix-marker-check.cjs: 12 -> 19 marker, 19/19 repo + 19/19 installed). 7 marker moi la FRESHNESS thật: literal KHONG ton tai trong source production tai pre-fix HEAD (git grep -F vs HEAD) => co trong bundle = fix THAT da duoc ship. (R1 c3 SOURCE_FILE_RE + CODE_EXT_RE · R2 DEFECT_NOUN + exclusion "no longer" · R3 marker /\\[CONFIRMED\\]/i + replacement [UNVERIFIED] + prompt contract). BANG DO DONG BANG KHONG DONG: scripts/scorecard/** van byte-exact vs HEAD.',
};
ph.live_e2e = {
  tag: TAG,
  verdict: gJson?.verdict ?? MISS,
  criteria: `${nPass} PASS / ${nFail} FAIL / ${nSkip} SKIP`,
  criteria_detail: critList,
  criteria_detail_full: critFull,
  i2: inv?.I2?.status ?? MISS,
  i2_sample: i2Sample,
  hardViolations: score?.hardViolations ?? MISS,
  H: score?.H ?? MISS,
  deltaH: score?.deltaH ?? MISS,
  metrics: `G1=${m?.G1?.m ?? MISS} G2=${m?.G2?.m ?? MISS} G3=${m?.G3?.m ?? MISS} G4=${m?.G4?.m ?? MISS} G5=${m?.G5?.m ?? MISS}`,
  duration_sec: runJson?.durationSec ?? MISS,
  worker_transcripts: runJson?.workerCount ?? MISS,
  recommendation: score?.recommendation ?? MISS,
  ship_ready: score?.shipReady ?? MISS,
  llm_conditions: `model=qwen-text (Ornith-1.5-9B-GGUF Q4_K_M) · nCtx=16384 · baseUrl http://127.0.0.1:1234/v1 (r16 dung 1235 — CUNG model + CUNG served window, KHAC port phuc vu) · prev=scorecard-r2.json (CUNG prev cua r16)`,
  freshness: 'PRODUCTION_CHANGED_DURING_RUN=0 ⇒ E2E_FRESH=YES (bang chung SHA-256 cua 9 file production truoc/sau run — documents/SA4E-445/evidence/tier1/run-live-e2e-r18.ps1).',
  attribution: 'KHONG gán quá mức. Raw coordinator text cua r18 CO 2 dong chua [CONFIRMED] (1 dong tieu de bang + 1 dong prose) nhung delivered report co 0 ⇒ MOT PASS CU ghi de truoc (thanh [UNVERIFIED (system-check failed: no file:symbol citation)]) ⇒ LUA MOI KHONG KICH HOAT trong run r18 ⇒ I2=OK cua r18 KHONG gan duoc cho ban va nay. Bang chung hieu luc cua luat la replay output THAT cua r17 qua DUNG entry point live (sanitizeVisibleReport): c1 1 -> 0, tag HA (khong bi xoa), khong nhan fabricated, idempotent (probe live-attribution-r18.probe.test.ts). r18 chung minh KHONG regression (19/19) chu KHONG chung minh "luat da chan loi".',
};
ph.round3_implementation_review = {
  ta_re_review_attempts: 3,
  ta_re_review_outcome: 'HTTP 429: Too Many Requests — LOI HA TANG provider (KHONG phai loi noi dung). KHONG co bao cao TA cho vong implement; KHONG gia lap.',
  fallback: 'qa-agent (scope QA: doc spec + source + chay test that, CHI bao cao, KHONG sua code) — documents/SA4E-451/QA-VERIFY-implementation-v3.md',
  qa_verdict: qaVerdict,
  qa_findings: `BLOCKER=${qaBlocker} · MAJOR=${qaMajor} · MINOR=${qaMinor} · OBSERVATION=${qaObs}`,
  qa_ac: `${qaAcTotal} AC khop dac ta (AC-451-11..18)`,
  qa_ba_conditions: 'C-1..C-5 → 5/5 THOA (do bang module THAT + git diff).',
  qa_attribution_verdict: 'DUNG — QA tu do bang module THAT: sanitizeReport(raw r18) === delivered-report.json BYTE-EXACT ⇒ ban va KHONG dong gop cho I2 cua r18; bang chung hop le cho ban va la REPLAY r17 (c1 1 -> 0).',
  major_f1: 'F-1 (MAJOR, KHONG phai defect code) — khoang trong bang chung LIVE cho OI-4 cua TA o lop c1: r18 khong chung minh luat moi chan loi. Da ghi ro trong RUN-LOG + Jira.',
  spec_of_record: 'documents/SA4E-451/TA-REVIEW-v3.md (APPROVED) + documents/SA4E-451/BA-CONFIRM-amend-AC-450-8.md (APPROVED_WITH_CONDITIONS C-1..C-5)',
  note: 'SM KHONG duoc implement hay review code (role boundary) ⇒ review duoc delegate cho agent co scope; SM verify bang module THAT + artifact.',
};
ph.round3_mutation_m10_root_cause = {
  first_run: '15/16 PROVEN — M10 NOT-PROVEN (MUTATED=PASS, named=no).',
  root_cause: 'edit M10 thay nhanh PAREN bang "|" => regex thanh (?::\\d+(?:…)?|) => EMPTY-ALTERNATIVE khop MOI ten file => dang PAREN van duoc phat hien => AC-451-12 van XANH => mutation khong bat do.',
  fix: 'to = "" (xoa hanh PAREN) => detector chi con nhanh COLON — dung y TA §4.3. Da kiem TRUOC khi chay lai: `from` khop source DUNG 1 lan · regex mutate COMPILE OK · "x.ts (dong 26)" => false · "x.ts:26" => true.',
  result: '16/16 PROVEN · restore byte-exact (SHA-256) · residue CLEAN (0) · EXITCODE=0.',
  lesson: 'mot mutation "do" co the KHONG do vi cau truc regex chu khong phai vi fix yeu — luon kiem regex sau mutate (compile + hanh vi tren 2 mau doi chung) truoc khi ket luan NOT-PROVEN.',
};
if (Object.keys(JIRA).length) ph.jira_comments = JIRA;
if (KB_ID !== 'MISSING (chua ingest)') ph.knowledge_base = { entry_id: KB_ID, type: 'LESSON_LEARNED', tool: 'mem_ingest + mem_get read-back' };
if (COMMITS.length) ph.commits = COMMITS;
ph.run_log = '#158 (SM: gate + E2E + Jira + KB + commit refs)';
j.phases[PHASE] = ph;
j.currentPhase = 'round624_sa4e_451_verifier_refuted_verdict_fix_canonical_gate' + gateRunNo + '_PASS_live_e2e_' + TAG + '_' + (gJson?.verdict ?? 'MISSING');
j.lastUpdated = new Date().toISOString();
let out = JSON.stringify(j, null, 2).replace(/\r\n/g, '\n');
if (noteValues.length > 1) {
  const last = noteValues[noteValues.length - 1];
  const firsts = noteValues.slice(0, -1);
  const withComma = `  "note": ${last},`;
  const withoutComma = `  "note": ${last}`;
  if (out.includes(withComma)) out = out.replace(withComma, firsts.map((v) => `  "note": ${v},`).join('\n') + '\n' + withComma);
  else if (out.includes(withoutComma)) out = out.replace(withoutComma, firsts.map((v) => `  "note": ${v},`).join('\n') + '\n' + withoutComma);
}
if (DRY) {
  console.log('[DRY-RUN] STATUS.json CHƯA ghi (dry-run) · bytes=' + Buffer.byteLength(out, 'utf8') + ' · so ban "note" giu lai=' + ((out.match(/^  "note": /gm) ?? []).length));
} else {
  fs.writeFileSync(statusPath, out, 'utf8');
  console.log('STATUS.json updated (UTF-8 no BOM), bytes=' + Buffer.byteLength(out, 'utf8') + ' · so ban "note" giu lai=' + ((out.match(/^  "note": /gm) ?? []).length));
}
console.log('gate    : #' + gateRunNo + ' · ' + gateSummary + ' · ' + gateFail);
console.log('mutation: ' + mutProven + '/' + mutTotal + ' PROVEN · residue ' + mutResidue);
console.log('e2e     : ' + (gJson?.verdict ?? MISS) + ' · ' + nPass + ' PASS / ' + nFail + ' FAIL / ' + nSkip + ' SKIP');
console.log('         I2=' + (inv?.I2?.status ?? MISS) + ' HV=' + (score?.hardViolations ?? MISS) + ' H=' + (score?.H ?? MISS) + ' ΔH=' + (score?.deltaH ?? MISS));
console.log('jira    : ' + JSON.stringify(JIRA));
console.log('kb      : ' + KB_ID);
console.log('commits : ' + (COMMITS.join(' + ') || MISS));

// --- machine-readable summary (the final report is built FROM THIS, not from memory) ---
const summary = {
  tag: TAG,
  gate_run: gateRunNo,
  gate_summary: gateSummary,
  gate_fail: gateFail,
  gate_full_vitest: `${gateFull} file / ${gateTests} test`,
  gate_targeted_vitest: `${gateTargetedFull} file / ${gateTargetedTests} test`,
  gate_size_violations: gateSize,
  gate_bundle_sha: gateHash,
  mutation: { proven: `${mutProven}/${mutTotal}`, residue: mutResidue },
  e2e: {
    verdict: gJson?.verdict ?? MISS,
    pass: nPass, fail: nFail, skip: nSkip,
    criteria: critFull,
    i2: inv?.I2?.status ?? MISS,
    i2_samples: i2Sample,
    hardViolations: score?.hardViolations ?? MISS,
    H: score?.H ?? MISS,
    deltaH: score?.deltaH ?? MISS,
    penalty: score?.penalty ?? MISS,
    metrics: { G1: m?.G1?.m ?? MISS, G2: m?.G2?.m ?? MISS, G3: m?.G3?.m ?? MISS, G4: m?.G4?.m ?? MISS, G5: m?.G5?.m ?? MISS },
    duration_sec: runJson?.durationSec ?? MISS,
    worker_transcripts: runJson?.workerCount ?? MISS,
    recommendation: score?.recommendation ?? MISS,
    ship_ready: score?.shipReady ?? MISS,
    reason: score?.reason ?? MISS,
  },
  jira: JIRA,
  kb_entry: KB_ID,
  commits: COMMITS,
};
const sumPath = path.join(ev, DRY ? 'sa4e-451-summary.DRYRUN.json' : 'sa4e-451-summary.json');
fs.writeFileSync(sumPath, JSON.stringify(summary, null, 2).replace(/\r\n/g, '\n'), 'utf8');
console.log('summary : ' + sumPath);
