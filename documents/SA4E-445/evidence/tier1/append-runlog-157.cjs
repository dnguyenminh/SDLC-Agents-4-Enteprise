// SM tool — ghi RUN-LOG #157 (SA4E-445): BOOKKEEPING CUOI cho SA4E-450.
// Usage: node append-runlog-157.cjs <repoRoot>
// Số đo đọc TỪ artifact thật. MISSING = MISSING, KHÔNG bao giờ = 0.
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
const pick = (s, re, dflt = MISS) => (s ? (s.match(re)?.[0] ?? dflt) : dflt);
const pickG = (s, re, dflt = MISS) => (s ? (s.match(re)?.[1] ?? dflt) : dflt);

const gateName = fs.readdirSync(ev).filter((f) => /^canonical-gate-run\d+\.log$/.test(f))
  .sort((a, b) => Number(a.match(/run(\d+)/)[1]) - Number(b.match(/run(\d+)/)[1])).pop() || '';
const gateRunNo = gateName ? gateName.match(/run(\d+)/)[1] : 'MISSING';
const gateLog = gateName ? readText(path.join(ev, gateName)) : null;
const gateSummary = pick(gateLog, /^SUMMARY:.*$/m);
const gateFail = pick(gateLog, /^GATE_FAIL=.*$/m);

const mutLog = readText(path.join(ev, 'mutation-proof-sa4e-450.log'));
const mutProven = mutLog ? ((mutLog.match(/^M\d+ \| PROVEN$/gm) ?? []).length) : MISS;

const abLog = readText(path.join(ev, 'sa4e-450-ab-head-vs-patched-r15-r16.log'));
const abM = abLog ? abLog.match(/r15: HEAD I2=(\d+) \(downgraded=(\d+)\)\s+->\s+BAN VA I2=(\d+) \(downgraded=(\d+)\)/) : null;
const abB = abLog ? (abLog.split(/########## B\)/)[1] ?? '') : '';
const abR16Same = pickG(abB, /HEAD vs PATCH byte-identical \? (\w+)/);
const abR16Pea = pickG(abB, /r16: "PegaExpressionAst" co trong report THO \(truoc sanitize\) \? (\w+)/);

const gJson = readJson(path.join(sc, `e2e-${TAG}.gate.json`));
const score = readJson(path.join(sc, `e2e-${TAG}.json`));
const crit = gJson ? (gJson.groups ?? []).flatMap((x) => x.criteria ?? []) : null;
const nPass = crit ? crit.filter((c) => c.pass && !c.skipped).length : MISS;
const nFail = crit ? crit.filter((c) => !c.pass && !c.skipped).length : MISS;
const nSkip = crit ? crit.filter((c) => c.skipped).length : MISS;
const inv = score?.invariants ?? null;
const m = score?.metrics ?? null;
const i2Sample = (inv?.I2?.detail?.samples ?? []).map((s) => s.reason).join(' | ') || MISS;

// Commit + Jira comment ids + KB id (ghi ro, doc lai de audit).
const COMMITS = [
  '1b1537e2 — code+test SA4E-450 (49 file) · commit boi session agent SONG SONG · SM verify: 0/13 file cam, 0/8 file WIP, version 1.56.0, khong tag',
  '256ef5d8 — SM: dong goi + prerequisite fix SA4E-372 (race + size chuan) + canonical-gate-run38.log + A/B evidence + RUN-LOG #156 (13 file)',
];
const JIRA = {
  'SA4E-451': { id: '12378', role: 'bang chung bo sung do lap cho bug follow-up (A/B + loai tru regression 2 phep do + root cause doc code)' },
  'SA4E-450': { id: '12379', role: 'ket qua + bang chung cuoi (gate + mutation + A/B + E2E trung thuc + rui ro SA4E-451)' },
  'SA4E-445': { id: '12380', role: 'release-gate 1.56.0 VAN DO do SA4E-451 — chua tuyen bo ship' },
};
const KB_ID = '656699';

const row = `| 157 | ${new Date().toISOString().replace('T', ' ').slice(0, 16)} | SM | round623_sa4e_450_sanitizer_drift_failsafe_closeout | **SA4E-450 — BOOKKEEPING CUOI (Jira comments + KB + commit refs).** **(1) BÁO CÁO JIRA (3 comment, so do doc tu artifact, KHONG gõ tay số nào):** \`SA4E-451\` → comment id **${JIRA['SA4E-451'].id}** (${JIRA['SA4E-451'].role}); \`SA4E-450\` → comment id **${JIRA['SA4E-450'].id}** (${JIRA['SA4E-450'].role}); \`SA4E-445\` → comment id **${JIRA['SA4E-445'].id}** (${JIRA['SA4E-445'].role}). SM đọc lại 3 issue để xác nhận comment **thực sự** nằm trên ticket (số comment: 451 = 1 · 450 = 3 · 445 = 10; comment mới nhất = id tương ứng, author = SM, có marker \`byte-identical\`/\`SA4E-451\`/\`CODE FAIL\` đúng nội dung). **(2) KB INGEST:** \`mem_ingest\` → entry id **${KB_ID}** (type LESSON_LEARNED, scope PROJECT, tier EPISODIC) + \`mem_get\` read-back **${KB_ID}** xác nhận nội dung có đủ: A/B (HEAD \`I2=${abM?.[1] ?? MISS}, downgraded=${abM?.[2] ?? MISS}\` → BẢN VÁ \`I2=${abM?.[3] ?? MISS}, downgraded=${abM?.[4] ?? MISS}\`), mẫu I2 c3 + root cause \`finding-verify-run.ts:107\`/\`finding-verify-verdict.ts:31-34\`, 9 bài học reusable (gồm **A/B là chuẩn thực dụng** cho bài sanitizer drift + **loại trừ regression 2 phép đo** + **actor song song trong repo**). **(3) COMMIT:** \`1b1537e2\` (code+test, do session agent song song) + \`256ef5d8\` (SM đóng gói: prerequisite fix SA4E-372 + \`canonical-gate-run38.log\` + A/B evidence + RUN-LOG #156) — **KHÔNG** rewrite history. **(4) KẾT LUẬN TRUNG THỰC:** SA4E-450 **ĐẠT MỤC TIÊU** — A/B trên chính artifact r15 (I2 ${abM?.[1] ?? MISS} → ${abM?.[3] ?? MISS}) + Canonical Gate #${gateRunNo} FULL (\`${gateSummary}\` · \`${gateFail}\`) + mutation proof **${mutProven} PROVEN** + 24/24 test; **NHƯNG release-gate 1.56.0 của SA4E-445 VẪN ĐỎ** — E2E \`${TAG}\` verdict **${gJson?.verdict ?? MISS}** (${nPass} PASS / ${nFail} FAIL / ${nSkip} SKIP), I2 = **${inv?.I2?.status ?? MISS}** (mẫu: ${i2Sample}) thuộc lớp **c3** ⇒ **SA4E-451**, **KHÔNG** do SA4E-450 (loại trừ: A/B report THÔ r16 byte-identical = **${abR16Same}** + \`PegaExpressionAst\` trong report THÔ = **${abR16Pea}** ⇒ sanitizer không xoá nội dung). ⇒ **KHÔNG** được tuyên bố ship cho tới khi SA4E-451 xong + E2E chạy lại. | 🟡 **${gJson?.verdict ?? MISS}** — ${nPass} PASS / ${nFail} FAIL · I2=${inv?.I2?.status ?? MISS} (c3 → SA4E-451) · HV=${score?.hardViolations ?? MISS} · ΔH=${score?.deltaH ?? MISS} · gate #${gateRunNo} ${gateFail}** | ~? | ~? |`;

// --- append RUN-LOG (idempotent) ---
let log = fs.readFileSync(runLogPath, 'utf8');
if (log.includes('| 157 |')) {
  console.log('RUN-LOG #157 đã tồn tại — KHÔNG ghi đè (idempotent).');
} else {
  log = log.replace(/\s*$/, '') + '\n\n' + row + '\n';
  fs.writeFileSync(runLogPath, log, 'utf8');
  console.log('RUN-LOG #157 đã ghi.');
}

// --- STATUS.json ---
const rawStatus = fs.readFileSync(statusPath, 'utf8');
// STATUS.json có 2 bản top-level "note" (JSON.parse chỉ giữ bản CUỐI) => giữ LẠI TẤT CẢ.
const noteValues = [...rawStatus.matchAll(/^  "note": (".*"),?$/gm)].map((m) => m[1]);
const j = JSON.parse(rawStatus);
const ph = j.phases.sa4e_450_sanitizer_drift_failsafe ?? {};
ph.status = 'implemented_sm_verified_canonical_gate' + gateRunNo + '_PASS_live_e2e_' + TAG + '_CODE_FAIL_due_to_SA4E-451';
ph.completedAt = ph.completedAt ?? new Date().toISOString().replace('T', ' ').slice(0, 16);
ph.commits = COMMITS;
ph.jira_comments = JIRA;
ph.knowledge_base = {
  entry_id: KB_ID,
  tool: 'mem_ingest + mem_get read-back',
  type: 'LESSON_LEARNED',
  scope: 'PROJECT',
  content: 'A/B (HEAD vs ban va tren artifact r15), mau I2 lop c3 + root cause finding-verify-run.ts:107 / finding-verify-verdict.ts:31-34, 9 bai hoc reusable (A/B la chuan thuc dung; loai tru regression 2 phep do; actor song song trong repo; race test async; size gate quet theo mtime; fail o HEAD = pre-existing; evidence tu tai tao; phan biet ticket vs pre-existing; "verified" = citation resolve duoc).',
};
ph.run_log = '#155 (session agent song song) + #156 (SM: dong goi + A/B + sua khoang trong commit) + #157 (SM: bookkeeping cuoi — Jira comments + KB + commit refs)';
ph.release_gate_1_56_0 = {
  verdict: gJson?.verdict ?? MISS,
  criteria: `${nPass} PASS / ${nFail} FAIL / ${nSkip} SKIP`,
  i2: inv?.I2?.status ?? MISS,
  i2_sample: i2Sample,
  hardViolations: score?.hardViolations ?? MISS,
  H: score?.H ?? MISS,
  deltaH: score?.deltaH ?? MISS,
  recommendation: score?.recommendation ?? MISS,
  metrics: `G1=${m?.G1?.m ?? MISS} G2=${m?.G2?.m ?? MISS} G3=${m?.G3?.m ?? MISS} G4=${m?.G4?.m ?? MISS} G5=${m?.G5?.m ?? MISS}`,
  blocker: 'SA4E-451',
  ship_ready: false,
  note: 'SA4E-450 dat muc tieu (A/B tren artifact r15 + Canonical Gate #' + gateRunNo + ' FULL + mutation ' + mutProven + ' PROVEN) NHUNG release-gate 1.56.0 VAN DO do lop loi c3 (SA4E-451). KHONG tuyen bo ship.',
};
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
console.log('commits : ' + JSON.stringify(ph.commits));
console.log('jira    : ' + JSON.stringify(JIRA));
console.log('kb      : ' + KB_ID);
console.log('gate    : ' + gateSummary + ' · ' + gateFail);
console.log('A/B r15 : HEAD I2=' + (abM?.[1] ?? MISS) + ', downgraded=' + (abM?.[2] ?? MISS) + ' -> BAN VA I2=' + (abM?.[3] ?? MISS) + ', downgraded=' + (abM?.[4] ?? MISS));
console.log('e2e     : ' + (gJson?.verdict ?? MISS) + ' · ' + nPass + ' PASS / ' + nFail + ' FAIL / ' + nSkip + ' SKIP');
