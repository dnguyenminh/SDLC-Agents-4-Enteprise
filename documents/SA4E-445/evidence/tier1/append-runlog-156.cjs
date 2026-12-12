// SM tool — ghi RUN-LOG #156 (SA4E-445) cho SA4E-450: ĐÓNG GÓI + BỔ SUNG BẰNG CHỨNG A/B
// + SỬA KHOẢNG TRỐNG COMMIT (không rewrite history).
// Usage: node append-runlog-156.cjs <repoRoot>
// Số đo đọc TỪ artifact thật trong repo. MISSING = MISSING, KHÔNG bao giờ = 0.
const fs = require('fs');
const path = require('path');

const root = process.argv[2] || path.resolve(__dirname, '..');
const doc = path.join(root, 'documents', 'SA4E-445');
const ev = path.join(doc, 'evidence', 'tier1');
const sc = path.join(doc, 'scorecards');
const runLogPath = path.join(doc, 'RUN-LOG.md');
const statusPath = path.join(doc, 'STATUS.json');
const TAG = 'preuat-qwen16k-r16';
const MISS = 'MISSING (KHONG đo được — KHÔNG phải 0)';

const readText = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null);
const readJson = (p) => { try { return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; } catch { return null; } };
// pick: tra TOAN BO match (regex co capture group hay khong deu dung).
const pick = (s, re, dflt = MISS) => (s ? (s.match(re)?.[0] ?? dflt) : dflt);
// pickG: tra NHOM CAPTURE 1 (gia tri trong ngoac).
const pickG = (s, re, dflt = MISS) => (s ? (s.match(re)?.[1] ?? dflt) : dflt);

// --- gate log: ban MOI NHAT theo so run (khong hardcode) ---
const gateName = fs.readdirSync(ev).filter((f) => /^canonical-gate-run\d+\.log$/.test(f))
  .sort((a, b) => Number(a.match(/run(\d+)/)[1]) - Number(b.match(/run(\d+)/)[1])).pop() || '';
const gateRunNo = gateName ? gateName.match(/run(\d+)/)[1] : 'MISSING';
const gateLog = gateName ? readText(path.join(ev, gateName)) : null;
const gateSummary = pick(gateLog, /^SUMMARY:.*$/m);
const gateFail = pick(gateLog, /^GATE_FAIL=.*$/m);
const gateSize = pick(gateLog, /^SIZE_SCAN_VIOLATIONS=.*$/m);
const gateFull = gateLog ? (gateLog.match(/Test Files\s+\d+ passed \(\d+\)/g)?.slice(-1)[0] ?? MISS) : MISS;

// --- mutation proof ---
const mutLog = readText(path.join(ev, 'mutation-proof-sa4e-450.log'));
const mutProven = mutLog ? ((mutLog.match(/^M\d+ \| PROVEN$/gm) ?? []).length) : MISS;

// --- A/B evidence (HEAD chua va vs ban va) ---
const abLog = readText(path.join(ev, 'sa4e-450-ab-head-vs-patched-r15-r16.log'));
// A) r15 (artifact bi VI PHAM) — lay theo capture group de khong lan "15" tu nhan "r15:".
const abM = abLog ? abLog.match(/r15: HEAD I2=(\d+) \(downgraded=(\d+)\)\s+->\s+BAN VA I2=(\d+) \(downgraded=(\d+)\)/) : null;
const abR15Head = abM ? `I2=${abM[1]}, downgraded=${abM[2]}` : MISS;
const abR15Patch = abM ? `I2=${abM[3]}, downgraded=${abM[4]}` : MISS;
// B) r16 — chi doc trong PHAN B cua log (sau dai phan cach "B) REPORT THO r16") de khong lan gia tri cua r15.
const abB = abLog ? (abLog.split(/########## B\)/)[1] ?? '') : '';
const abR16Same = pickG(abB, /HEAD vs PATCH byte-identical \? (\w+)/);
const abR16Pea = pickG(abB, /r16: "PegaExpressionAst" co trong report THO \(truoc sanitize\) \? (\w+)/);
const abR15Sha = pickG(abLog, /input chars = \d+ · lines = \d+ · sha256 = ([0-9a-f]+)/);
const abR15NoDelete = pickG(abLog, /r15: noi dung bi XOA \? (\w+)/);

// --- e2e artifacts ---
const gJson = readJson(path.join(sc, `e2e-${TAG}.gate.json`));
const score = readJson(path.join(sc, `e2e-${TAG}.json`));
const entry = readJson(path.join(sc, `e2e-${TAG}.entry.json`));
const comp = readJson(path.join(ev, `round62-compaction-measurement-${TAG}.json`));
const gates = readJson(path.join(sc, 'gates-latest.json'));

const crit = gJson ? (gJson.groups ?? []).flatMap((x) => x.criteria ?? []) : null;
const nPass = crit ? crit.filter((c) => c.pass && !c.skipped).length : MISS;
const nFail = crit ? crit.filter((c) => !c.pass && !c.skipped).length : MISS;
const nSkip = crit ? crit.filter((c) => c.skipped).length : MISS;
const inv = score?.invariants ?? null;
const m = score?.metrics ?? null;
const t = comp?.totals ?? null;
const wall = entry?.startedAt && entry?.finishedAt
  ? `${((new Date(entry.finishedAt) - new Date(entry.startedAt)) / 1000).toFixed(0)} s` : MISS;
const i2Sample = (inv?.I2?.detail?.samples ?? []).map((s) => s.reason).join(' | ') || MISS;

const row = `| 156 | ${new Date().toISOString().replace('T', ' ').slice(0, 16)} | SM | round623_sa4e_450_sanitizer_drift_failsafe_close | **SA4E-450 — ĐÓNG GÓI + BỔ SUNG BẰNG CHỨNG A/B + SỬA KHOẢNG TRỐNG COMMIT (SM độc lập; KHÔNG rewrite history, KHÔNG sửa bộ đo để cho xanh).** **(0) BỐI CẢNH:** khi SM vào bước đóng gói, HEAD đã dịch \`62e25079\` → \`1b1537e2\` (commit lúc 23:31 do một session agent SONG SONG, 49 file: code SA4E-450 + test + evidence r16). SM verify commit đó: **0/13 file cấm**, **0/8 file WIP SA4E-190**, version **1.56.0**, không tag, branch \`SA4E-445\` ⇒ ràng buộc OK; nhưng **THIẾU 3 phần cốt lõi** mà SM đóng trong commit bổ sung này. **(1) KHOẢNG TRỐNG ĐÃ SỬA:** (a) **prerequisite fix SA4E-372 CHƯA ĐƯỢC COMMIT** (\`extension/src/__tests__/chat/persist-restore-contract.test.ts\` + helper mới \`persist-restore-fixtures.ts\`) ⇒ cây đã commit vẫn có **race** (test fail tất định: \`saveChatState()\` trả \`Promise<void>\` mà test không \`await\` ⇒ \`JSON.parse\` đọc file rỗng) **và** nợ size **218 dòng / 3 hàm > 20 SLOC** ⇒ SM commit 2 file này **kèm \`canonical-gate-run38.log\`** (lần gate PASS chạy ĐÚNG trên cây có 2 file đó); (b) **A/B evidence** (chưa có trong repo) ⇒ commit; (c) \`.code-intel/notes/SA4E-450-implementation-summary.md\` ⇒ commit; (d) 4 file evidence gate còn dirty (\`full-vitest.log\`, \`targeted-vitest.log\`, \`touched.txt\`, \`gates-latest.json\`) + \`extension/resources/.sdlc-checksums.json\` (chỉ đổi timestamp) ⇒ commit theo convention repo. **(2) CẢNH BÁO BẰNG CHỨNG — \`canonical-gate-run37.log\` ĐÃ BỊ GHI ĐÈ:** lần gate #37 của SM **FAIL** vì \`SIZE_SCAN_VIOLATIONS=1\` — vi phạm \`extension/src/__tests__/chat/persist-restore-contract.test.ts: 218 lines | long fns: @126 (27), @156 (32), @191 (24)\` (nợ cũ từ 2026-11-07, bị **lộ** vì bản vá chạm file ⇒ mtime ≥ cutoff của size gate). File đó sau đó bị **ghi đè lúc 21:10 bằng một lần chạy gate KHÁC trên cây ĐÃ vá** (nội dung hiện tại: \`SIZE_SCAN_VIOLATIONS=0\`, \`GATE_FAIL=0\`, \`persist-restore-contract.test.ts: 196 lines\`) ⇒ **bằng chứng lịch sử của lần #37 FAIL không còn trên đĩa** ⇒ SM ghi lại tại đây và commit **\`canonical-gate-run38.log\`** (lần gate PASS chính thức của cây cuối: \`${gateSummary}\` · \`${gateFail}\` · \`${gateSize}\` · \`${gateFull}\`) làm bằng chứng thay thế; SM **không** rewrite history và **không** restore file đã bị actor khác ghi đè. **(3) A/B EVIDENCE QUYẾT ĐỊNH (HEAD \`62e25079\` CHƯA VÁ vs BẢN VÁ, trên CHÍNH artifact r15 bị vi phạm — SHA \`${abR15Sha}\`):** HEAD ⇒ **${abR15Head}** (giữ nguyên \`### ✅ [CONFIRMED] BUG ĐÃ XÁC THỰC\`) · BẢN VÁ ⇒ **${abR15Patch}** (hạ cấp heading + dán **4** nhãn \`[SYSTEM-CHECK UNVERIFIED — quoted code … does not exist anywhere in this file]\`), **không xoá nội dung** (${abR15NoDelete}) ⇒ **bằng chứng trực tiếp rằng chính bản vá này làm đổi kết quả gate** (không chỉ "đoán" từ mô tả). **(4) LIVE E2E \`${TAG}\` — KẾT QUẢ TRUNG THỰC:** verdict **${gJson?.verdict ?? MISS}** · **${nPass} PASS / ${nFail} FAIL / ${nSkip} SKIP** · I2 = **${inv?.I2?.status ?? MISS}** (mẫu: ${i2Sample}) · HV = **${score?.hardViolations ?? MISS}** · H = **${score?.H ?? MISS}** · ΔH = **${score?.deltaH ?? MISS}** · G1 = ${m?.G1?.m ?? MISS} · G4 = ${m?.G4?.m ?? MISS} % · wall-clock **${wall}** · worker transcript ${score?.session?.workerTranscripts ?? MISS} · token ${gJson?.tokens ?? MISS} · recommendation \`${score?.recommendation ?? MISS}\`. **Mẫu I2 r16 thuộc LỚP KHÁC (c3 \`droppedVerified\`), KHÔNG phải lớp (c1) mà SA4E-450 vá:** SM **loại trừ** do bản vá này bằng 2 phép đo: (i) A/B trên report THÔ r16 ⇒ HEAD và BẢN VÁ cho output **byte-identical** (${abR16Same}) ⇒ shape r16 vốn đã đủ để lọc (r16 **không** tái lập shape lỗi của r15); (ii) report THÔ r16 **không có** \`PegaExpressionAst\` (${abR16Pea}) ⇒ sanitizer **không xoá** nội dung nào ⇒ mẫu c3 **không** do SA4E-450. **(5) NGUYÊN NHÂN GỐC mẫu c3 (SM đọc code xác minh, không suy đoán):** \`finding-verify-run.ts:107\` ⇒ \`verified = !noFindings && computeVerified(checks, existing, isRefutedReport(cleanText))\` ⇒ \`verified\` chỉ nghĩa là *"citation resolve được"*, **KHÔNG** phải *"claim đúng"*; \`finding-verify-verdict.ts:31-34\` ⇒ \`isRefutedReport\` = có \`REFUTED\` **VÀ không** có \`CONFIRMED|CORRECTED\` ⇒ body \`REFUTED×3 + CORRECTED×2\` (CONFIRMED×0) **không** bị coi là refuted ⇒ \`verified=true\` dù **0 bug** được xác nhận ⇒ 3 consumer coi \`entry.verified===true\` là *"bug bắt buộc phải có trong báo cáo"*. \`git diff HEAD\` cho 7 file liên quan = **RỖNG** ⇒ **PRE-EXISTING**. Đã tách ticket **SA4E-451** (High) — **không** gộp vào SA4E-450, **không** sửa \`scripts/scorecard/**\` để cho xanh. **(6) ĐO TẦNG-2:** \`digestLlmSucceeded\` = ${t?.digestLlmSucceeded ?? MISS} · \`digestFallbackCount\` = ${t?.digestFallbackCount ?? MISS} · \`digestLlmSucceeded/trips\` = ${t?.digestLlmSucceededOverTrips ?? MISS} · \`digestInjected\` = ${t?.digestInjected ?? MISS}/${t?.trips ?? MISS} · \`compactionFoldFailed\` = ${t?.compactionFoldFailed ?? MISS} · \`metricsComplete\` = ${t?.metricsComplete ?? MISS} · counter thiếu: ${(t?.digestCountersMissingWorkers ?? []).join(', ') || '(none)'} — **KHÔNG** coi là 0. **(7) KẾT LUẬN TRUNG THỰC:** SA4E-450 **ĐẠT MỤC TIÊU** (vá đúng lớp lỗi r15 — A/B + gate #${gateRunNo} + mutation proof **${mutProven} PROVEN** + 24/24 test) nhưng **release-gate 1.56.0 của SA4E-445 VẪN ĐỎ** vì **SA4E-451** (nguyên nhân gốc khác, PRE-EXISTING) ⇒ **không** được tuyên bố ship cho tới khi SA4E-451 xong + E2E chạy lại. **Ràng buộc:** 13 file cấm CLEAN · 8 file WIP \`SA4E-190\` không stage · version **1.56.0** · **KHÔNG** push/tag/merge · staging **pathspec tường minh** (KHÔNG \`git add -A\`). | 🟡 **${gJson?.verdict ?? MISS}** — ${nPass} PASS / ${nFail} FAIL · I2=${inv?.I2?.status ?? MISS} (lớp c3 → SA4E-451) · HV=${score?.hardViolations ?? MISS} · ΔH=${score?.deltaH ?? MISS} · gate #${gateRunNo} ${gateFail}** | ~? | ~? |`;

// --- append RUN-LOG (idempotent) ---
let log = fs.readFileSync(runLogPath, 'utf8');
if (log.includes('| 156 |')) {
  console.log('RUN-LOG #156 đã tồn tại — KHÔNG ghi đè (idempotent).');
} else {
  log = log.replace(/\s*$/, '') + '\n\n' + row + '\n';
  fs.writeFileSync(runLogPath, log, 'utf8');
  console.log('RUN-LOG #156 đã ghi.');
}

// --- STATUS.json ---
const rawStatus = fs.readFileSync(statusPath, 'utf8');
// STATUS.json có 2 bản top-level "note" (JSON.parse chỉ giữ bản CUỐI) => giữ LẠI TẤT CẢ.
const noteValues = [...rawStatus.matchAll(/^  "note": (".*"),?$/gm)].map((m) => m[1]);
const j = JSON.parse(rawStatus);
j.currentPhase = 'round623_sa4e_450_sanitizer_drift_failsafe_closed_gate' + gateRunNo + '_PASS_live_e2e_' + TAG + '_CODE_FAIL_blocked_by_SA4E-451';
j.lastUpdated = new Date().toISOString();
const ph = j.phases.sa4e_450_sanitizer_drift_failsafe ?? {};
ph.status = 'implemented_sm_verified_canonical_gate' + gateRunNo + '_PASS_live_e2e_' + TAG + '_CODE_FAIL_due_to_SA4E-451';
ph.completedAt = ph.completedAt ?? new Date().toISOString().replace('T', ' ').slice(0, 16);
ph.canonical_gate = Object.assign({}, ph.canonical_gate, {
  run37_overwritten_warning: 'Gate #37 cua SM FAIL (SIZE_SCAN_VIOLATIONS=1 — persist-restore-contract.test.ts 218 dong / 3 ham >20 SLOC, no cu bi lo khi file bi cham). File canonical-gate-run37.log sau do bi ghi de luc 21:10 bang mot lan chay gate KHAC tren cay DA va (SIZE=0, GATE_FAIL=0) => bang chung lich su cua #37 FAIL khong con tren dia. SM ghi lai tai RUN-LOG #156 + commit canonical-gate-run38.log lam bang chung thay the. KHONG rewrite history.',
  run: gateRunNo + ' — ' + gateSummary + ' · ' + gateFail + ' · ' + gateSize + ' · ' + gateFull,
  log: 'documents/SA4E-445/evidence/tier1/' + gateName,
});
ph.ab_evidence_head_vs_patched = {
  method: 'worktree detach sach tai HEAD 62e25079 (0 file thay doi) + junction node_modules; chay sanitizeReport cua HEAD va cua ban va tren CUNG artifact; do bang checkHallucinations() that.',
  r15_canonical: 'HEAD ' + abR15Head + ' -> BAN VA ' + abR15Patch + ' · noi dung bi xoa? ' + abR15NoDelete + ' · sha256(24)=' + abR15Sha,
  r16_raw: 'HEAD vs BAN VA byte-identical? ' + abR16Same + ' (shape r16 da du de loc; r16 khong tai lap shape loi cua r15) · "PegaExpressionAst" trong report tho = ' + abR16Pea,
  log: 'documents/SA4E-445/evidence/tier1/sa4e-450-ab-head-vs-patched-r15-r16.log',
};
ph.prerequisite_fix_sa4e_372 = Object.assign({}, ph.prerequisite_fix_sa4e_372, {
  committed: 'Co — commit bo sung (commit 1b1537e2 KHONG chua 2 file nay; SM commit them kem canonical-gate-run38.log).',
});
ph.remaining_blocker = {
  ticket: 'SA4E-451',
  priority: 'High',
  why: 'Mau I2 con lai o r16 thuoc lop kiem (c3) — KHONG phai lop loi SA4E-450 sua (c1). SM loai tru bang 2 phep do: A/B byte-identical tren report tho r16 + report tho r16 khong co "PegaExpressionAst" (sanitizer khong xoa gi).',
  root_cause_measured: 'finding-verify-run.ts:107 — verified = !noFindings && computeVerified(checks, existing, isRefutedReport(cleanText)) => "verified" = citation resolve duoc, KHONG phai "claim dung"; finding-verify-verdict.ts:31-34 — isRefutedReport = co REFUTED VA khong co CONFIRMED|CORRECTED => body REFUTED+CORRECTED (CONFIRMED=0) van verified=true => 3 consumer coi entry.verified===true la "bug bat buoc phai co trong bao cao".',
  pre_existing: 'git diff HEAD cho 7 file lien quan = RONG (byte-exact voi HEAD) => PRE-EXISTING, khong do SA4E-450.',
  measurement_note: 'mainFileOf() (invariants-citations.mjs:102-110) lay file token DAU TIEN trong toan text worker => "PegaExpressionAst.ts" tu prose "Files I ACTUALLY READ this session: ..." (file chi duoc DOC, khong phai muc tieu finding) => heuristic phu "da co trong bao cao chua" lech giua appendix (ExprOperators.ts) va c3 (PegaExpressionAst.ts).',
};
ph.run_log = '#155 (session song song) + #156 (SM: dong goi + A/B + sua khoang trong commit)';
ph.commits = ['1b1537e2 — session agent song song (49 file: code + test + evidence r16) · SM verify constraint OK'];
j.phases.sa4e_450_sanitizer_drift_failsafe = ph;
let out = JSON.stringify(j, null, 2).replace(/\r\n/g, '\n');
if (noteValues.length > 1) {
  const last = noteValues[noteValues.length - 1];
  const firsts = noteValues.slice(0, -1);
  const withComma = `  "note": ${last},`;
  const withoutComma = `  "note": ${last}`;
  if (out.includes(withComma)) out = out.replace(withComma, firsts.map((v) => `  "note": ${v},`).join('\n') + '\n' + withComma);
  else if (out.includes(withoutComma)) out = out.replace(withoutComma, firsts.map((v) => `  "note": ${v},`).join('\n') + '\n' + withoutComma);
}
fs.writeFileSync(statusPath, out, 'utf8');
console.log('STATUS.json updated (UTF-8 no BOM), bytes=' + Buffer.byteLength(out, 'utf8') + ' · so ban "note" giu lai=' + ((out.match(/^  "note": /gm) ?? []).length));
console.log('gate  : ' + gateSummary + ' · ' + gateFail + ' · ' + gateSize);
console.log('A/B r15: HEAD ' + abR15Head + ' -> BAN VA ' + abR15Patch);
console.log('A/B r16: byte-identical=' + abR16Same + ' · PegaExpressionAst trong report tho=' + abR16Pea);
console.log('e2e   : ' + (gJson?.verdict ?? MISS) + ' · ' + nPass + ' PASS / ' + nFail + ' FAIL / ' + nSkip + ' SKIP');
console.log('mau I2: ' + i2Sample);
console.log('digest: ' + (t?.digestLlmSucceeded ?? MISS) + '/' + (t?.digestFallbackCount ?? MISS) + ' ratio=' + (t?.digestLlmSucceededOverTrips ?? MISS));
