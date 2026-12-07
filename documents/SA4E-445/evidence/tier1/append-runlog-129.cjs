// SM tool — ghi RUN-LOG #129 (SA4E-445) cho lần sửa ROOT CAUSE bộ đo G2 + cập nhật STATUS.json.
// Usage: node append-runlog-129.cjs <repoRoot>
// Đọc số đo THẬT từ: scorecards/gates-latest.json, VSIX, bundle repo + bundle đã cài.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = process.argv[2] || path.resolve(__dirname, '..');
const doc = path.join(root, 'documents', 'SA4E-445');
const runLogPath = path.join(doc, 'RUN-LOG.md');
const statusPath = path.join(doc, 'STATUS.json');
const gatesPath = path.join(doc, 'scorecards', 'gates-latest.json');
const scorecards = path.join(doc, 'scorecards');

const sha256 = (p) => (fs.existsSync(p) ? crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase() : null);
const gates = JSON.parse(fs.readFileSync(gatesPath, 'utf8'));
const vsix = path.join(root, 'extension', 'sdlc-agents-4-enterprise-1.55.21.vsix');
const bundleRepo = path.join(root, 'extension', 'out', 'extension.js');
const installedDir = path.join(process.env.USERPROFILE || process.env.HOME, '.kiro', 'extensions', 'dnguyenminh.sdlc-agents-4-enterprise-1.55.21');
const bundleInstalled = path.join(installedDir, 'out', 'extension.js');

const vsixHash = sha256(vsix);
const bundleHash = sha256(bundleRepo);
const bundleInstalledHash = sha256(bundleInstalled);
const vsixSize = fs.existsSync(vsix) ? fs.statSync(vsix).size : null;
const bundleSize = fs.existsSync(bundleRepo) ? fs.statSync(bundleRepo).size : null;
const bundleMatch = bundleHash && bundleHash === bundleInstalledHash;

const baselineHash = sha256(path.join(scorecards, 'scorecard-r0-baseline.json'));
const r1Hash = sha256(path.join(scorecards, 'scorecard-r1.json'));
const r2Hash = sha256(path.join(scorecards, 'scorecard-r2.json'));

const row = `| 129 | 2026-12-05 11:58 | SM | vong25_g2_harness_rootcause_fix_state_machine_not_wired | **LẦN SỬA #2 CỦA VÒNG 2.5 — ROOT CAUSE THẬT CỦA LỖI BỘ ĐO G2: \`citesGolden\` LÀ BẢN NAIVE, state-machine claim-aware đã viết nhưng là DEAD CODE (chưa được nối)** — SM tự phát hiện khi review độc lập sau canonical gate (không phải do test fail). **PHÁT HIỆN:** trong \`scripts/scorecard/session.mjs\`, \`citesGolden\` thực thi \`raw.indexOf(base)\` + so \`line >= start && line <= start\`; còn \`NARRATIVE_HEADING\` · \`CLAIM_MARKER\` · \`ZERO_COUNT_LINE\` · \`FILES_READ_LINE\` · \`NO_DEFECT_CLAIM\` · \`citationLeads\` · \`assertsFinding\` · \`citedRange\` **đã viết nhưng KHÔNG được gọi** (dead code). **HỆ QUẢ:** bản naive chỉ "đúng" với **đúng 1 text** của r2 (inventory ghi \`WaitForText.ts:13-32\` ⇒ range bao phủ dòng 21 bị bỏ sót do chỉ so \`start\`) — nếu inventory ghi **đúng dòng 21** thì \`FINDINGS: 0\` bị tính là claim ⇒ **FALSE POSITIVE tái phát đúng bug đo của r2** (G2 = 0 giả, ΔH giả). AC-check cũ **PASS** vì chỉ assert literal \`export function citesGolden\` ⇒ **AC-check không đủ**; cần assert **hành vi**. **ROOT CAUSE FIX:** (a) tách state-machine vào module MỚI \`scripts/scorecard/claim.mjs\` (128 dòng) và **NỐI THẬT** vào \`citesGolden\`: claim = marker tường minh \`FINDING:\` HOẶC dòng finding-shaped của report \`FINDINGS: N>0\`; report \`FINDINGS: 0\` ⇒ **mọi** dòng là ghi chú ⇒ không claim; vùng ghi chú (\`Checked:\`/\`What I checked\`/\`Reviewed:\`/\`Inspection\`) bị bỏ qua; marker claim mở lại vùng claim; nhãn trước citation (\`DECISION:\`/\`VERDICT:\`) + câu "no defect/by design/REFUTED" ⇒ không claim; range \`:13-32\` bao phủ dòng golden ⇒ tính là claim; (b) \`scripts/scorecard/session.mjs\` **re-export** \`citesGolden\`/\`mentionsGolden\` ⇒ **public path không đổi** (\`metrics.mjs\` không sửa); (c) \`declaredFindings\` fallback đếm **cả** marker \`FINDING:\` **giữa dòng** (\`CONCLUSIONS: FINDING: …\`) — \`entry.declaredCount\` của host vẫn là nguồn sự thật khi có; (d) **KHÔNG** đụng công thức H/BENCH/\`BENCH.scopes\` (đóng băng) ⇒ **KHÔNG** rebuild/reinstall: **0 file \`extension/src\` bị sửa sau canonical gate 11:14** ⇒ VSIX + bundle SHA **giữ nguyên**, bản đã cài vẫn đúng. **SM VERIFY ĐỘC LẬP (đọc source thật, không tin claim):** (a) \`g2-measurement-check.cjs\` **38/38 PASS** (thêm **8 adversarial** + **4 declared** + C4; ground truth tách ra \`g2-measurement-fixtures.cjs\`: inventory đúng dòng 21 · inventory range bao phủ 21 · vùng ghi chú trong report có finding · dòng \`FILES READ\` · \`DECISION + by design\` trên đúng file · \`VERDICT ALL FINDINGS REFUTED\` · dòng claim-shaped nói "no defect" · report có finding + range bao phủ 21); (b) \`g2-regression-proof.cjs\` **4/4 PASS** — **3 mutation đều phải FAIL**: bỏ gate \`declared>0\` · \`citesGolden\` naive · coi **mọi** report đều khai báo có finding ⇒ khôi phục bản gốc ⇒ PASS; (c) **\`g2-e2e-probe.cjs\` 9/9 PASS** — chạy **CLI thật** \`uat-scorecard.mjs\` trên session **tổng hợp** tái hiện r2: kịch bản A (chỉ worker \`FINDINGS: 0\`) ⇒ \`claimedScopes=0\`, \`m=0\`, \`falseRejections=0\`; kịch bản B (thêm claim thật \`ExprOperators.ts:71\` + verified) ⇒ \`claimedScopes=1\`, \`survivedScopes=1\`, \`m=100\`, \`falseRejections=0\`, I2 = OK; (d) **AC-check source 54/54 PASS** (M1.1/M1.2 đổi từ assert literal sang **contract runtime** \`typeof citesGolden === 'function'\` + **M1.12/M1.13** chống dead code; tách \`ac-check-vong25-lens-mem.cjs\` để giữ ≤200 dòng); (e) **size gate AST 0 vi phạm** trên **10 file** (size-scan listfile \`touched-vong25-lane1.txt\`: 2 hàm quá 20 dòng do Vòng 2.5 đã **tách/refactor**, KHÔNG hạ/skip test); (f) **fail-loud**: \`node scripts/uat-scorecard.mjs 00000000-…\` ⇒ exit 1 + \`ERROR: Không thấy session dir\`; (g) các check khác vẫn xanh: \`i2-citation-check\` 11/11 · \`i2-kb-replay-check\` 4/4 · \`decision-summary-check\` 8/8 · \`golden-compare\` 13/13 · \`golden-byte-check\` PASS · \`mutation-residue\` 0 · \`dead-export\` 0 · \`fix-real-check\` 53/53; (h) **full vitest + tsc + canonical gate KHÔNG cần chạy lại** (extension/src **không đổi** 1 byte) ⇒ \`gates-latest.json\` (${gates.generatedAt}) vẫn đúng: tsc ${gates.tscErrors}/${gates.tscBackendErrors} lỗi · ${gates.testFilesTotal} file / ${gates.testPassed} pass · sizeViolations ${gates.sizeViolations}. **SỐ ĐO ĐÃ CHỐT — KHÔNG ĐỔI:** \`scorecard-r0-baseline.json\` SHA-256 \`${baselineHash}\` · \`scorecard-r1.json\` SHA-256 \`${r1Hash}\` · \`scorecard-r2.json\` SHA-256 \`${r2Hash}\` (H=38.34, ROLLBACK) ⇒ **KHÔNG** regenerate/sửa; lần sau ghi \`scorecard-r3.json\` (**tag \`r3\`**). **DEPLOY (không đổi so với #128):** VSIX ${vsixSize} byte SHA-256 \`${vsixHash}\` · bundle \`out/extension.js\` ${bundleSize} byte SHA-256 \`${bundleHash}\` (${bundleMatch ? 'MATCH byte-exact với bản đã cài' : 'MISMATCH — CẦN ĐIỀU TRA'}). **BÀI HỌC (đã ingest KB):** state-machine viết ra mà **không nối** = dead code; AC-check assert **literal** sẽ PASS dù implementation sai ⇒ mọi bộ đo phải có **revert-proof** (mutation ⇒ FAIL) + **end-to-end probe** trên dữ liệu thật, và check phải assert **hành vi** chứ không assert chữ trong source. **GIT:** HEAD \`ebfda683\`, staged=0, toàn bộ **UNCOMMITTED**, KHÔNG \`git add\`/\`commit\`/\`stash\`/\`reset\`/\`checkout\`/\`clean\`/\`restore\`. **CÒN LẠI (user):** \`Developer: Reload Window\` → \`SDLC Agents: Clear All Chat History\` → chạy lại **4-Scope Golden Benchmark** → \`node scripts/uat-scorecard.mjs <newCoordTabId> --prev documents/SA4E-445/scorecards/scorecard-r2.json --tag r3\` ⇒ \`scorecard-r3.json\` (**KHÔNG** đè \`scorecard-r2.json\`) ⇒ kỳ vọng **G2 không còn 0 giả** · G3 d=0 · I1/I2/I3 giữ OK ⇒ **ΔH ≤ 0**. | ✅ **XANH** — root cause bộ đo G2 đã sửa & verify bằng 3 tầng bằng chứng (38/38 · 4/4 revert-proof · 9/9 end-to-end) · extension **không đổi** ⇒ VSIX/bundle SHA giữ nguyên — **DỪNG, chờ user reload + UAT r3** | ~48k | ~1h |`;

// --- append RUN-LOG (giữ đúng format: hàng bảng markdown, 1 dòng) ---
let log = fs.readFileSync(runLogPath, 'utf8');
if (log.includes('| 129 |')) {
  console.log('RUN-LOG #129 đã tồn tại — KHÔNG ghi đè (idempotent).');
} else {
  log = log.replace(/\s*$/, '') + '\n\n' + row + '\n';
  fs.writeFileSync(runLogPath, log, 'utf8');
  console.log('RUN-LOG #129 đã ghi.');
}

// --- STATUS.json ---
const j = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
j.currentPhase = 'uat_followup_part19_vong25_g2_harness_rootcause_fixed_pending_reload_and_uat_r3';
j.lastUpdated = '2026-12-05T04:58:00Z';

j.phases.uat_followup_part19_vong25_g2_harness_fix = {
  status: 'g2_harness_rootcause_fixed_sm_verified_pending_reload_and_uat_r3',
  startedAt: '2026-12-05 11:00',
  completedAt: '2026-12-05 11:58',
  trigger: 'SM tu phat hien khi review doc lap sau canonical gate Vong 2.5: citesGolden chay ban NAIVE; state-machine claim-aware da viet nhung la DEAD CODE (chua noi) => false positive co the tai phat dung loi do cua r2.',
  scope_lock: 'CHI sua BO DO (scripts/scorecard + scripts/uat/tier1 + evidence). KHONG dung extension/src (0 file sua sau canonical gate) => KHONG rebuild/reinstall. KHONG doi cong thuc H/BENCH/BENCH.scopes. KHONG regenerate/sua scorecard-r0/r1/r2.',
  root_cause: 'citesGolden thuc thi raw.indexOf(base) + so line >= start && line <= start. Cac helper NARRATIVE_HEADING/CLAIM_MARKER/ZERO_COUNT_LINE/FILES_READ_LINE/NO_DEFECT_CLAIM/citationLeads/assertsFinding/citedRange da viet nhung KHONG duoc goi => DEAD CODE. Ban naive chi dung voi DUNG 1 text r2 (inventory WaitForText.ts:13-32 bi bo sot do chi so start); neu inventory ghi DUNG dong 21 => FINDINGS: 0 bi tinh la claim => false positive tai phat loido cua r2.',
  fix: {
    muc1_claim_module: 'scripts/scorecard/claim.mjs (MOI, 128 dong) — state-machine claim-aware: marker tuong minh FINDING: hoac dong finding-shaped cua report FINDINGS: N>0; report FINDINGS: 0 => moi dong la ghi chu; vung ghi chu (Checked:/What I checked/Reviewed:/Inspection) bi bo qua, marker claim mo lai; nhan truoc citation (DECISION:/VERDICT:) + cau no defect/by design/REFUTED => khong claim; range :13-32 bao phu dong golden => claim.',
    muc2_public_path: 'scripts/scorecard/session.mjs re-export citesGolden/mentionsGolden tu claim.mjs => public path KHONG doi; metrics.mjs KHONG sua.',
    muc3_declared: 'declaredFindings fallback dem CA marker FINDING: giua dong (CONCLUSIONS: FINDING: ...) — entry.declaredCount cua host van la nguon su that khi co.',
    muc4_ac_check: 'documents/SA4E-445/evidence/tier1/ac-check-vong25.cjs — M1.1/M1.2 doi tu assert literal sang CONTRACT runtime (typeof citesGolden === function) + them M1.12/M1.13 chong dead code; tach ac-check-vong25-lens-mem.cjs de giu <=200 dong.',
  },
  sm_independent_verification: {
    g2_measurement_check: 'scripts/uat/tier1/g2-measurement-check.cjs => 38/38 PASS (them 8 adversarial + 4 declared + C4; ground truth tach ra g2-measurement-fixtures.cjs).',
    g2_regression_proof: 'scripts/uat/tier1/g2-regression-proof.cjs => 4/4 PASS — 3 mutation deu phai FAIL (bo gate declared>0 · citesGolden naive · moi report deu khai bao co finding) + khoi phuc ban goc PASS.',
    g2_e2e_probe: 'documents/SA4E-445/evidence/tier1/g2-e2e-probe.cjs => 9/9 PASS — CLI that uat-scorecard.mjs tren session TONG HOP tai hien r2: A (chi worker FINDINGS: 0) => claimedScopes=0/m=0/falseRejections=0; B (them claim that ExprOperators.ts:71 + verified) => claimedScopes=1/survivedScopes=1/m=100/falseRejections=0/I2 OK.',
    ac_check_source: '54/54 PASS (M1 x13 · M2 x7 · M3 x3 · M4 x17 · M5 x14).',
    size_gate: 'size-scan AST tren 10 file (scripts/scorecard + scripts/uat/tier1 + evidence) => 0 vi pham; 2 ham qua 20 dong da tach/refactor, KHONG ha/skip test.',
    fail_loud: 'node scripts/uat-scorecard.mjs 00000000-... => exit 1 + ERROR: Khong thay session dir.',
    other_checks: 'i2-citation-check 11/11 · i2-kb-replay-check 4/4 · decision-summary-check 8/8 · golden-compare 13/13 · golden-byte-check PASS · mutation-residue 0 · dead-export 0 · fix-real-check 53/53.',
    full_vitest_not_rerun: 'extension/src KHONG doi 1 byte sau canonical gate (0 file sua sau 11:14) => full vitest + tsc + canonical gate KHONG can chay lai; gates-latest.json (' + gates.generatedAt + ') van dung.',
  },
  gates_i1_evidence: {
    file: 'documents/SA4E-445/scorecards/gates-latest.json',
    generatedAt: gates.generatedAt || null,
    tscErrors: gates.tscErrors ?? null,
    tscBackendErrors: gates.tscBackendErrors ?? null,
    testFailed: gates.testFailed ?? null,
    testPassed: gates.testPassed ?? null,
    testFilesTotal: gates.testFilesTotal ?? null,
    sizeViolations: gates.sizeViolations ?? null,
    note: 'Khong regenerate — extension khong doi; bo do G2 khong phai I1 evidence.',
  },
  deploy_evidence: {
    unchanged: true,
    vsix: 'extension/sdlc-agents-4-enterprise-1.55.21.vsix',
    vsixBytes: vsixSize,
    vsixSha256: vsixHash,
    bundleRepoSha256: bundleHash,
    bundleInstalledSha256: bundleInstalledHash,
    bundleBytes: bundleSize,
    bundleMatchByteExact: !!bundleMatch,
    note: 'Khong rebuild/reinstall — thay doi chi nam trong scripts/ + documents/ (KHONG ship trong VSIX).',
  },
  frozen_measurements: {
    scorecard_r0_baseline: 'SHA-256 ' + baselineHash + ' — KHONG regenerate/sua.',
    scorecard_r1: 'H=33.34 — KHONG overwrite.',
    scorecard_r2: 'H=38.34 · ROLLBACK — moc so sanh cho Vong 2.5 (tag r3) — KHONG overwrite.',
  },
  lesson: 'State-machine viet ra ma KHONG noi = dead code. AC-check assert LITERAL (export function citesGolden) PASS du implementation sai => moi bo do phai co (1) revert-proof: mutation => FAIL, (2) end-to-end probe tren du lieu that, (3) check assert HANH VI chu khong assert chu trong source.',
  next_step: 'USER: (1) Developer: Reload Window, (2) lenh "SDLC Agents: Clear All Chat History", (3) chay lai DUNG 4-Scope Golden Benchmark, (4) node scripts/uat-scorecard.mjs <newCoordTabId> --prev documents/SA4E-445/scorecards/scorecard-r2.json --tag r3 => scorecard-r3.json (KHONG de scorecard-r2.json).',
  run_log: '#129 (2026-12-05 11:58)',
  uncommitted: true,
};

const out = JSON.stringify(j, null, 2).replace(/\r\n/g, '\n');
fs.writeFileSync(statusPath, out, 'utf8');
console.log('STATUS.json updated (UTF-8 no BOM), bytes=' + Buffer.byteLength(out, 'utf8'));
console.log('bundleMatch=' + bundleMatch + ' vsix=' + vsixHash);
