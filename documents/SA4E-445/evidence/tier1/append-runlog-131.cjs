// SM tool — ghi RUN-LOG #131 (SA4E-445) cho fix RÒ RÁC TEST FIXTURE (follow-up P2 #3).
// Usage: node append-runlog-131.cjs <repoRoot>
// Đọc số đo THẬT từ: scorecards/gates-latest.json, VSIX, bundle repo + bundle đã cài.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = process.argv[2] || path.resolve(__dirname, '..');
const doc = path.join(root, 'documents', 'SA4E-445');
const runLogPath = path.join(doc, 'RUN-LOG.md');
const statusPath = path.join(doc, 'STATUS.json');
const gatesPath = path.join(doc, 'scorecards', 'gates-latest.json');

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

const baselineHash = sha256(path.join(doc, 'scorecards', 'scorecard-r0-baseline.json'));
const r1Hash = sha256(path.join(doc, 'scorecards', 'scorecard-r1.json'));
const r2Hash = sha256(path.join(doc, 'scorecards', 'scorecard-r2.json'));

const row = `| 131 | 2026-12-05 19:35 | SM | vong25_va4_followup_fix_test_fixture_leak_into_repo | **FOLLOW-UP P2 #3 — RÒ RÁC TEST FIXTURE VÀO REPO (root cause, KHÔNG hạ/skip test).** **HIỆN TƯỢNG:** 3 file rác đã xoá ở vá 4 (\`.tmp-local-tools/sq1-normal.md\`, \`.tmp-local-tools/sq1-links/inner.md\`, \`sa4e-356-sq1-outside/secret.md\`) **TÁI XUẤT HIỆN** trong \`extension/src/__tests__/\` ngay sau lần chạy full vitest của canonical gate (18:18-18:19) ⇒ rò vào repo **và** vào VSIX đã đóng gói. **ROOT CAUSE (3 tầng, không phải "xoá file cho có"):** (a) fixture \`TMP_DIR\` nằm **TRONG source tree** (\`__dirname/.tmp-local-tools\`) ⇒ mọi lần chạy test lại ghi fixture vào \`src/\`; (b) \`backend-local-tools.symlink.test.ts\` **return sớm** khi symlink/junction không tạo được ⇒ bỏ qua cleanup ⇒ \`sa4e-356-sq1-outside/secret.md\` nằm **ngay ngoài** temp root nhưng **trong repo**; (c) \`provider.test.ts\` + \`envelopes.test.ts\` **không có** \`afterAll\` cleanup ⇒ \`parity.txt\` / \`int2*\` / \`sec01*\` / \`it09*\` lọt. **FIX ĐÚNG GỐC:** \`backend-local-tools.fixtures.ts\` — \`TMP_DIR\` **chuyển RA khỏi \`src/\`** sang \`extension/.tmp-local-tools-<pid>\` (per-pid ⇒ không đụng nhau khi vitest chạy song song) + 2 helper \`ensureTmpDir()\`/\`cleanTmpDir()\`; **LƯU Ý KỸ THUẬT (sửa lần 2 sau khi lần 1 FAIL):** thử \`os.tmpdir()\` trước ⇒ **3 test FAIL** vì \`PathResolver\` chỉ resolve path **TRONG workspace** ⇒ phải giữ temp root **trong workspace** nhưng **ngoài \`src/\`**. \`symlink.test.ts\`: thư mục "outside" chuyển sang \`os.tmpdir()\` (mkdtemp) + dọn trong \`finally\` + helper \`expectSymlinkBehaviour()\` (tách \`it\` ≤20 SLOC) + \`afterAll\` cleanup; \`provider.test.ts\`: thêm \`afterAll\` cleanup; \`envelopes.test.ts\`: cleanup ở **cấp FILE** (không phải \`describe\`) vì file có **2 describe** và suite thứ 2 tạo lại temp root ⇒ cleanup cấp \`describe\` chạy quá sớm ⇒ rò; \`.gitignore\`: thêm \`extension/.tmp-local-tools-*/\`. **SIZE GATE (2 vi phạm mới do chính file test đã đụng):** \`symlink.test.ts\` 122 dòng + \`it\` 26 dòng · \`envelopes.test.ts\` 198 dòng + \`it\` 28 dòng ⇒ **tách helper** (\`expectSymlinkBehaviour\`) + **tách test** T-SEC01 sang file mới \`backend-local-tools.containment.test.ts\` (**assertion giữ nguyên**, chỉ đổi chỗ) ⇒ size-scan **41 file / 0 vi phạm**. **SM VERIFY ĐỘC LẬP:** 6 suite liên quan **44/44 PASS** + **residue rỗng** (cả \`extension/\` lẫn \`extension/src/__tests__/\`) + \`npx tsc -p extension --noEmit\` **0** + canonical gate \`verify-tier1.ps1 -Version 1.55.21\` (KHÔNG \`-SkipBuild\`, KHÔNG \`-SkipFullVitest\`) ⇒ **GATE_FAIL=0** · full vitest **${gates.testFilesTotal} file / ${gates.testPassed} pass / ${gates.testFailed} fail** · \`sizeViolations=${gates.sizeViolations}\`. **GATES (I1):** \`generatedAt=${gates.generatedAt}\` · \`tscErrors=${gates.tscErrors}\` · \`tscBackendErrors=${gates.tscBackendErrors}\` · \`testFailed=${gates.testFailed}\` · UTF-8 **KHÔNG BOM**. **BUILD + DEPLOY:** VSIX **${vsixSize} byte**, SHA-256 \`${vsixHash}\` · bundle \`out/extension.js\` repo = installed = \`${bundleHash}\` (${bundleSize} byte, ${bundleMatch ? 'MATCH byte-exact' : 'MISMATCH — CẦN ĐIỀU TRA'}). **SỐ ĐO ĐÃ CHỐT — KHÔNG ĐỔI:** \`scorecard-r0-baseline.json\` SHA-256 \`${baselineHash}\` (byte-exact) · \`scorecard-r1.json\` SHA-256 \`${r1Hash}\` (H=33.34) · \`scorecard-r2.json\` SHA-256 \`${r2Hash}\` (H=38.34, ROLLBACK) ⇒ lần sau ghi \`scorecard-r3.json\` (**tag \`r3\`**). **BUG 3 (context overflow)** — RESIDUAL, KHÔNG vá code. **GIT:** HEAD \`ebfda683\`, staged=0, toàn bộ **UNCOMMITTED**, KHÔNG \`git add\`/\`commit\`/\`stash\`/\`reset\`/\`checkout\`/\`clean\`/\`restore\`. **CÒN LẠI (user):** \`Developer: Reload Window\` → lệnh **"SDLC Agents: Clear All Chat History"** → chạy lại **4-Scope Golden Benchmark** → \`node scripts/uat-scorecard.mjs <newCoordTabId> --prev documents/SA4E-445/scorecards/scorecard-r2.json --tag r3\` ⇒ \`scorecard-r3.json\` (**KHÔNG** đè \`scorecard-r2.json\`) ⇒ kỳ vọng **G2 không còn 0 giả** · G3 d=0 · I1/I2/I3 giữ **OK** ⇒ **ΔH ≤ 0**. | ✅ **XANH** — rò rác fixture đã sửa đúng gốc (temp root ra khỏi source tree + cleanup đủ + size gate 0) & canonical gate **GATE_FAIL=0** — **DỪNG, chờ user reload + UAT r3** | ~6k | ~0.5h |`;

// --- append RUN-LOG (1 dòng, idempotent) ---
let log = fs.readFileSync(runLogPath, 'utf8');
if (log.includes('| 131 |')) {
  console.log('RUN-LOG #131 đã tồn tại — KHÔNG ghi đè (idempotent).');
} else {
  log = log.replace(/\s*$/, '') + '\n\n' + row + '\n';
  fs.writeFileSync(runLogPath, log, 'utf8');
  console.log('RUN-LOG #131 đã ghi.');
}

// --- STATUS.json ---
const j = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
j.currentPhase = 'uat_followup_part19_vong25_va4_test_fixture_leak_fixed_pending_reload_and_uat_r3';
j.lastUpdated = '2026-12-05T11:35:00Z';

j.phases.uat_followup_part19_vong25_va4_test_fixture_leak_fix = {
  status: 'fixed_sm_verified_pending_reload_and_uat_r3',
  startedAt: '2026-12-05 18:45',
  completedAt: '2026-12-05 19:35',
  trigger: '3 file rac fixture test (.tmp-local-tools/sq1-normal.md · .tmp-local-tools/sq1-links/inner.md · sa4e-356-sq1-outside/secret.md) TAI XUAT HIEN trong extension/src/__tests__/ sau full vitest cua canonical gate — da xoa o va 4 nhung bi test tao lai => ro vao repo + VSIX.',
  scope_lock: 'CHI sua test fixture + cleanup + size gate. KHONG doi cong thuc H/BENCH, KHONG dung BENCH.scopes, KHONG go mem_search, KHONG hard-cap tinh, KHONG ha/skip test (assertion T-SEC01 chuyen file, GIU NGUYEN noi dung). KHONG git add/commit/reset. Giu nguyen scorecard-r0/r1/r2 byte-exact.',
  root_cause: [
    'TMP_DIR nam TRONG source tree (__dirname/.tmp-local-tools) => moi lan chay test lai ghi fixture vao src/.',
    'symlink.test.ts return som khi symlink/junction khong tao duoc => bo qua cleanup => file "outside" (secret.md) nam trong repo.',
    'provider.test.ts + envelopes.test.ts khong co afterAll cleanup => parity.txt / int2* / sec01* / it09* lot.',
  ],
  fix: {
    tmp_dir_location: 'backend-local-tools.fixtures.ts: TMP_DIR chuyen RA khoi src/ sang extension/.tmp-local-tools-<pid> + helper ensureTmpDir()/cleanTmpDir().',
    workspace_constraint: 'Lan 1 thu os.tmpdir() => 3 test FAIL vi PathResolver chi resolve path TRONG workspace => phai giu temp root trong workspace nhung ngoai src/.',
    symlink_suite: 'symlink.test.ts: thu muc "outside" -> os.tmpdir() (mkdtemp) + don trong finally + tach helper expectSymlinkBehaviour() (it <= 20 SLOC) + afterAll cleanup.',
    provider_suite: 'provider.test.ts: them afterAll cleanup.',
    envelopes_suite: 'envelopes.test.ts: cleanup o CAP FILE (khong phai describe) vi file co 2 describe va suite thu 2 tao lai temp root => cleanup cap describe chay qua som => ro.',
    gitignore: '.gitignore: them extension/.tmp-local-tools-*/.',
    size_gate: 'Tach helper (expectSymlinkBehaviour) + tach test T-SEC01 sang backend-local-tools.containment.test.ts (assertion giu nguyen) => size-scan 41 file / 0 vi pham.',
  },
  sm_independent_verification: {
    targeted_suites: '6 suite lien quan (backend-local-tools .test/.symlink/.provider/.base64-proxy/.envelopes/.containment) = 44/44 PASS; residue rong o extension/ va extension/src/__tests__/.',
    tsc: 'npx tsc -p extension --noEmit = 0.',
    canonical_gate: 'verify-tier1.ps1 -Version 1.55.21 (KHONG -SkipBuild, KHONG -SkipFullVitest) => GATE_FAIL=0.',
    full_vitest: (gates.testFilesTotal || '?') + ' file / ' + (gates.testPassed || '?') + ' pass / ' + (gates.testFailed || 0) + ' fail.',
    size_gate: 'size-scan AST tren 41 file touched-vong25-va4.txt => 0 vi pham.',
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
    note: 'Regenerate boi canonical gate — UTF-8 KHONG BOM.',
  },
  deploy_evidence: {
    vsix: 'extension/sdlc-agents-4-enterprise-1.55.21.vsix',
    vsixBytes: vsixSize,
    vsixSha256: vsixHash,
    bundleRepoSha256: bundleHash,
    bundleInstalledSha256: bundleInstalledHash,
    bundleBytes: bundleSize,
    bundleMatchByteExact: !!bundleMatch,
  },
  frozen_measurements: {
    scorecard_r0_baseline: 'SHA-256 ' + baselineHash + ' — KHONG regenerate/sua.',
    scorecard_r1: 'H=33.34 — KHONG overwrite.',
    scorecard_r2: 'H=38.34 · ROLLBACK — moc so sanh cho vong nay (tag r3) — KHONG overwrite.',
  },
  residual: 'Bug 3 (context overflow) — gioi han model 16K, ghi nhan trong RLN.md, KHONG va code.',
  next_step: 'USER: (1) Developer: Reload Window, (2) lenh "SDLC Agents: Clear All Chat History", (3) chay lai DUNG 4-Scope Golden Benchmark, (4) node scripts/uat-scorecard.mjs <newCoordTabId> --prev documents/SA4E-445/scorecards/scorecard-r2.json --tag r3 => scorecard-r3.json (KHONG de scorecard-r2.json).',
  run_log: '#131 (2026-12-05 19:35)',
  uncommitted: true,
};

const out = JSON.stringify(j, null, 2).replace(/\r\n/g, '\n');
fs.writeFileSync(statusPath, out, 'utf8');
console.log('STATUS.json updated (UTF-8 no BOM), bytes=' + Buffer.byteLength(out, 'utf8'));
console.log('bundleMatch=' + bundleMatch + ' vsix=' + vsixHash);
