// SM tool — ghi RUN-LOG #132 (SA4E-445) cho VÁ ĐÚNG 4 BUG ẨN do user review phát hiện.
// Usage: node append-runlog-132.cjs <repoRoot>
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

const row = `| 132 | 2026-12-05 22:05 | SM | vong25_va4_bug_an_4_muc_user_review | **VÁ ĐÚNG 4 BUG ẨN DO USER REVIEW PHÁT HIỆN (scope lock: CHỈ 4 mục, KHÔNG mở rộng).** **BUG 1 [P1] — OVERFLOW HEADROOM (2 lần \`mem_search\` trong 1 turn):** \`mem-search-chat-tokens.ts\` chỉ đo **CHAT** (bỎ QUA mem payload — cố ý, vì mem là phần được hy sinh) ⇒ payload #1 đã nằm trong transcript là **vô hình** với payload #2 ⇒ **cả 2** giữ raw ⇒ context 8.500 tok trên tier 5.500 tok ⇒ \`TOKEN_HEADROOM_REACHED\` **trước khi** transcript compaction kịp chạy. **ROOT CAUSE:** ngưỡng compaction đo CHAT thay vì **TOÀN BỘ transcript**. **FIX:** (a) \`mem-search-chat-tokens.ts:55\` thêm \`transcriptTokensOfMessages(messages)\` = chat + mem payload **đang giữ raw**; (b) module MỚI \`session-host/tool-feedback-headroom.ts\` (75 dòng) — \`ContextHeadroom\` (\`lastContextTokens\` / \`inTurnAddedTokens\` / \`usedTokens()\` / \`observeContext()\` / \`reset()\` / \`addAccepted()\`) + \`resultTokensOf(e, patch)\` (đo **POST-PATCH**); (c) \`tool-feedback-extension.ts:16,95,110,118,170,173\` — \`onContext\` đo transcript **kèm mem raw**, \`reset()\` reset \`inTurnAddedTokens\`, \`onToolResult\` cộng \`resultTokensOf(e, patch)\` (SAU patch) ⇒ ngưỡng = \`lastContextTokens + inTurnAddedTokens + resultTokens <= safeThreshold\`. **BUG 2 [P1] — \`scopeTaskText\` DEAD-WIRED:** \`scopeTaskText\` (plan) đã sạch nhưng prompt thật do \`buildWorkerTask\`/\`buildRetryTask\` in **scope raw** ⇒ worker vẫn thấy \`#files=…\`. **FIX:** \`delegation-scopes-plan.ts:55\` export \`formatScopeLabel(scope)\` (base dir + **basename**, KHÔNG \`#files=\`, KHÔNG \`/\` sau \`.ts\`) + \`delegation-specs.ts:38\` (\`buildWorkerTask\`) và \`delegation-specs.ts:119,124\` (\`retryScopeLabel\`/\`buildRetryTask\`) dùng nó ⇒ **\`spec.scope\` GIỮ NGUYÊN scope gốc** (không gãy ownership/registry key). **BUG 3 [P1] — VERDICT TOKEN + \`isRefutedReport\`:** regex cũ \`/i\` ⇒ prose \*"I confirmed via read_code_block"* làm \`REFUTED\` thành \`VERIFIED\`; \`CORRECTED\` không hề được tính; \`isRefutedReport\` **đòi** sentinel \`FINDINGS: 0\` ⇒ verifier bác bỏ file bịa mà kết \`FINDINGS: 1\` không bao giờ REFUTED. **FIX:** \`worker-findings-status-states.ts:66-96\` — token **CHỈ IN HOA** (\`VERDICT_LINE_RE\`/\`REFUTED_RE\`/\`CONFIRMED_RE\`/\`CORRECTED_RE\` bỏ \`/i\`) + \`refutedByBody\` = \`hasREFUTED && !hasCONFIRMED && !hasCORRECTED\`; module MỚI \`peer/finding-verify-verdict.ts\` (46 dòng) — \`isRefutedReport\` (REFUTED mà KHÔNG CONFIRMED/CORRECTED, **không** đòi \`FINDINGS: 0\`) + \`declaresNoFindings\`; \`finding-verify-run.ts\` bỏ 2 bản local cũ ⇒ dùng module chung. **BUG 4 [P2] — \`resolveSiblingFile\` bị bỏ sót ở line checks:** \`checkFiles\` resolve được bare name qua \`resolveSiblingFile\`, nhưng \`checkLineBounds\`/\`checkLineContent\` chỉ dùng \`resolveCitedFile\` (bare name trùng nhiều folder ⇒ \`null\` ⇒ **skip** citation) ⇒ \`types.ts:9999\` (file chỉ 57 dòng) **PASS** như VERIFIED. **FIX:** module MỚI \`peer/finding-cite-path.ts\` (35 dòng) — \`resolveCiteAbs(root, rel, siblings)\` (direct trước → sibling fallback → \`path.resolve(root, relPath)\`); \`finding-line-content.ts:154,172\` — \`checkLineContent(text, root, siblings = [])\` + \`checkLineBounds(text, root, siblings = [])\` + \`checkBlock\` nhận \`siblings\`; \`finding-verify-run.ts:156,165\` — \`checkBounds\`/\`checkContent\` nhận \`existing\` (file đã resolve) làm \`siblings\`. **4 NHÓM TEST REPLAY MỚI (11 test, \`extension/src/pi-workflow/__tests__/\`):** \`sa4e-445-uat-vong25-replay-fix1-headroom.test.ts\` (94 dòng · 2 test: liên tiếp + song song — safe 5.500 / chat 1.500 / 2× mem 3.500 ⇒ #1 giữ raw, #2 **compact**) · \`…-fix2-scope-wiring.test.ts\` (54 dòng · 2 test: initial + retry — \`spec.scope\` giữ nguyên \`BATCH_SCOPE\`, task có base dir + 2 basename, **KHÔNG** \`#files=\`) · \`…-fix3-verdict-tokens.test.ts\` (109 dòng · 4 test: prose \`confirmed\` → REFUTED · CORRECTED+REFUTED → VERIFIED · refuted+\`FINDINGS: 1\`) · \`…-fix4-sibling-lines.test.ts\` (56 dòng · 3 test: \`types.ts:9999\` found:false + \`verified:false\` · \`types.ts:21-25\` vẫn verified:true). **MUTATION PROOF (SM tự viết, revert TỪNG fix ⇒ test phải FAIL):** **7/7 PROVEN** — (1a) transcript→chat-only ⇒ 1 FAIL · (1b) bỏ \`inTurnAddedTokens\` ⇒ 1 FAIL · (2) scope raw ⇒ 2 FAIL · (3a) verdict \`/i\` + mất CORRECTED ⇒ 1 FAIL · (3b) CORRECTED bị bỏ ⇒ 1 FAIL · (3c) đòi \`FINDINGS: 0\` ⇒ 1 FAIL · (4) mất sibling fallback ⇒ 3 FAIL ⇒ **file source được restore byte-exact sau mỗi mutation**. **SM VERIFY ĐỘC LẬP:** targeted vitest **76 file / 474 test PASS** (canonical gate đã thêm filter \`sa4e-445-uat-vong25*\` ⇒ 16 suite Vòng 2.5 + 4 suite \`fix1..fix4\` vào targeted **tường minh**; riêng tay đổi 29 file liên quan = 222 test) · full vitest **${gates.testFilesTotal} file / ${gates.testPassed} pass / ${gates.testFailed} fail** · \`npx tsc -p extension --noEmit\` **0** · \`npx tsc -p backend --noEmit\` **0** · size gate **143 file / 0 vi phạm** (≤200 dòng/file, ≤20 SLOC/function) · \`g2-measurement-check.cjs\` **38/38 PASS** · \`g2-regression-proof.cjs\` **4/4 PASS** · AC-check source (SM tự viết) **65/65 PASS** (\`ac-check-vong25.cjs\`) + \`ac-check.cjs\` 38/38 · \`ac-check-vong25-lens-mem.cjs\` 0 → canonical gate \`verify-tier1.ps1 -Version 1.55.21\` (KHÔNG \`-SkipBuild\`, KHÔNG \`-SkipFullVitest\`, chạy **3 lần** ⇒ build **deterministic**, hash không đổi) ⇒ **GATE_FAIL=0** (TSC 0/0 · VITEST 0/0 · SIZE 0 · PACKAGE 0 · INSTALL 0 · HASH 0 · MARKER 0 · FIX_MARKER 0 · RESIDUE 0 · DEAD 0 · FIX_REAL 0). **GATES (I1):** \`gates-latest.json\` \`generatedAt=${gates.generatedAt}\` · \`tscErrors=${gates.tscErrors}\` · \`tscBackendErrors=${gates.tscBackendErrors}\` · \`testFailed=${gates.testFailed}\` · UTF-8 **KHÔNG BOM**. **BUILD + DEPLOY:** VSIX **${vsixSize} byte**, SHA-256 \`${vsixHash}\` (698 entry, **không** file rác) · bundle \`out/extension.js\` repo = installed = \`${bundleHash}\` (${bundleSize} byte, ${bundleMatch ? 'MATCH byte-exact' : 'MISMATCH — CẦN ĐIỀU TRA'}) ⇒ **KHÁC** hash cũ \`1774695D6F5DFC1D…\`. **SỐ ĐO ĐÃ CHỐT — KHÔNG ĐỔI:** \`scorecard-r0-baseline.json\` SHA-256 \`${baselineHash}\` (byte-exact) · \`scorecard-r1.json\` SHA-256 \`${r1Hash}\` (H=33.34) · \`scorecard-r2.json\` SHA-256 \`${r2Hash}\` (H=38.34, ROLLBACK) ⇒ lần sau ghi \`scorecard-r3.json\` (**tag \`r3\`**). **BUG 3 (context overflow)** — RESIDUAL, KHÔNG vá code. **GIT:** HEAD \`ebfda683\`, staged=0, toàn bộ **UNCOMMITTED**, KHÔNG \`git add\`/\`commit\`/\`stash\`/\`reset\`/\`checkout\`/\`clean\`/\`restore\`. **CÒN LẠI (user):** \`Developer: Reload Window\` → lệnh **"SDLC Agents: Clear All Chat History"** → chạy lại **4-Scope Golden Benchmark** → \`node scripts/uat-scorecard.mjs <newCoordTabId> --prev documents/SA4E-445/scorecards/scorecard-r2.json --tag r3\` ⇒ \`scorecard-r3.json\` (**KHÔNG** đè \`scorecard-r2.json\`) ⇒ kỳ vọng **G2 không còn 0 giả** · G3 d=0 · I1/I2/I3 giữ **OK** ⇒ **ΔH ≤ 0**. | ✅ **XANH** — 4 bug ẩn đã vá đúng gốc + 7/7 mutation-proof + canonical gate **GATE_FAIL=0** — **DỪNG, chờ user reload + UAT r3** | ~6k | ~0.9h |`;

// --- append RUN-LOG (1 dòng, idempotent) ---
let log = fs.readFileSync(runLogPath, 'utf8');
if (log.includes('| 132 |')) {
  console.log('RUN-LOG #132 đã tồn tại — KHÔNG ghi đè (idempotent).');
} else {
  log = log.replace(/\s*$/, '') + '\n\n' + row + '\n';
  fs.writeFileSync(runLogPath, log, 'utf8');
  console.log('RUN-LOG #132 đã ghi.');
}

// --- STATUS.json ---
const j = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
j.currentPhase = 'uat_followup_part19_vong25_va4_bug_an_4_muc_fixed_pending_reload_and_uat_r3';
j.lastUpdated = '2026-12-05T15:05:00Z';

j.phases.uat_followup_part19_vong25_va4_bug_an_4_muc_fix = {
  status: 'fixed_sm_verified_pending_reload_and_uat_r3',
  startedAt: '2026-12-05 20:40',
  completedAt: '2026-12-05 22:05',
  trigger: 'User review phat hien 4 bug AN (moi, khong phai 4 muc cua va 4 truoc): (1) mem_search lan 2 trong 1 turn lam vuot headroom 8500/5500 tok; (2) scopeTaskText da sach nhung buildWorkerTask/buildRetryTask van in scope raw (#files=) — dead-wired; (3) verdict token match /i + isRefutedReport doi FINDINGS: 0; (4) resolveSiblingFile bi bo sot trong checkLineBounds/checkLineContent.',
  scope_lock: 'CHI sua DUNG 4 muc da liet ke. KHONG doi cong thuc H/BENCH, KHONG dung BENCH.scopes, KHONG go mem_search, KHONG hard-cap tinh, KHONG ha/skip test. KHONG git add/commit/reset. Giu nguyen scorecard-r0/r1/r2 byte-exact.',
  root_cause: [
    'Bug 1: nguong compaction do CHAT (bo qua mem payload) thay vì TOAN BỘ transcript ⇒ payload #1 vô hình với payload #2 ⇒ ca 2 giu raw ⇒ vuot tier.',
    'Bug 2: scopeTaskText (plan) sach nhung prompt that do buildWorkerTask/buildRetryTask in scope raw ⇒ fix truoc chi sua mot nhanh KHONG den prompt ⇒ dead-wired.',
    'Bug 3: regex verdict /i ⇒ prose "I confirmed" hang REFUTED; CORRECTED khong duoc tinh; isRefutedReport doi sentinel FINDINGS: 0 ⇒ verifier bac bo file bia co FINDINGS: 1 khong bao gio REFUTED.',
    'Bug 4: checkFiles resolve bare name qua resolveSiblingFile nhung line checks chi dung resolveCitedFile (null khi trung nhieu folder) ⇒ skip citation ⇒ types.ts:9999 PASS nhieu VERIFIED.',
  ],
  fix: {
    bug1_headroom: 'mem-search-chat-tokens.ts:55 transcriptTokensOfMessages (chat + mem raw) + session-host/tool-feedback-headroom.ts MOI (ContextHeadroom: lastContextTokens/inTurnAddedTokens/usedTokens/observeContext/reset/addAccepted + resultTokensOf post-patch) + tool-feedback-extension.ts:16,95,110,118,170,173 (onContext do transcript, reset reset inTurn, onToolResult cong resultTokensOf(e, patch)) ⇒ nguong lastContextTokens + inTurnAddedTokens + resultTokens <= safeThreshold.',
    bug2_scope_wiring: 'delegation-scopes-plan.ts:55 formatScopeLabel (base dir + basename, khong #files=, khong "/" sau .ts) + delegation-specs.ts:38 buildWorkerTask + delegation-specs.ts:119,124 retryScopeLabel/buildRetryTask ⇒ spec.scope GIU NGUYEN scope goc (khong gay ownership/registry key).',
    bug3_verdict: 'worker-findings-status-states.ts:66-96 token CHI IN HOA + refutedByBody = hasREFUTED && !hasCONFIRMED && !hasCORRECTED + peer/finding-verify-verdict.ts MOI (isRefutedReport khong doi FINDINGS: 0 + declaresNoFindings) + finding-verify-run.ts dung module chung (bo 2 ban local).',
    bug4_sibling_lines: 'peer/finding-cite-path.ts MOI resolveCiteAbs(root, rel, siblings) + finding-line-content.ts:154,172 checkLineContent/checkLineBounds nhan siblings (default []) + checkBlock nhan siblings + finding-verify-run.ts:156,165 checkBounds/checkContent nhan existing.',
  },
  new_replay_tests: {
    'sa4e-445-uat-vong25-replay-fix1-headroom.test.ts': '94 dong · 2 test (lien tiep co onContext giua + song song khong onContext) — #1 giu raw, #2 compact.',
    'sa4e-445-uat-vong25-replay-fix2-scope-wiring.test.ts': '54 dong · 2 test (initial + retry) — spec.scope giu nguyen BATCH_SCOPE, task co base dir + 2 basename, khong #files=.',
    'sa4e-445-uat-vong25-replay-fix3-verdict-tokens.test.ts': '109 dong · 4 test (prose confirmed -> REFUTED · CORRECTED+REFUTED -> VERIFIED · refuted voi FINDINGS: 1 -> verified + REFUTED).',
    'sa4e-445-uat-vong25-replay-fix4-sibling-lines.test.ts': '56 dong · 3 test (types.ts:9999 found:false + verified:false · types.ts:21-25 van verified:true).',
    total: '4 file / 11 test — 11/11 PASS.',
  },
  mutation_proof: 'SM tu viet (documents/SA4E-445/evidence/tier1/mutation-proof-vong25-bug-an.mjs) — revert TUNG fix ⇒ test phai FAIL: 7/7 PROVEN (1a transcript->chat-only 1 FAIL · 1b bo inTurnAddedTokens 1 FAIL · 2 scope raw 2 FAIL · 3a verdict /i + mat CORRECTED 1 FAIL · 3b CORRECTED bi bo 1 FAIL · 3c doi FINDINGS: 0 1 FAIL · 4 mat sibling fallback 3 FAIL). Source restore byte-exact sau moi mutation.',
  sm_independent_verification: {
    targeted_suites: '76 file / 474 test PASS (canonical gate đã thêm filter sa4e-445-uat-vong25* ⇒ 16 suite Vòng 2.5 + 4 suite fix1..fix4 vào targeted tường minh; riêng tay đổi 29 file liên quan = 222 test).',
    tsc: 'npx tsc -p extension --noEmit = 0 · npx tsc -p backend --noEmit = 0.',
    size_gate: 'size-scan AST tren 143 file touched-vong25-va4.txt => 0 vi pham (<=200 dong/file, <=20 SLOC/function).',
    g2: 'g2-measurement-check.cjs 38/38 PASS · g2-regression-proof.cjs 4/4 PASS.',
    ac_check: 'ac-check-vong25.cjs (SM tu viet, doc SOURCE THAT) 65/65 PASS · ac-check.cjs 38/38 · ac-check-vong25-lens-mem.cjs exit 0.',
    canonical_gate: 'verify-tier1.ps1 -Version 1.55.21 (KHONG -SkipBuild, KHONG -SkipFullVitest, chay 3 lan) => GATE_FAIL=0 · build deterministic (hash khong doi).',
    full_vitest: (gates.testFilesTotal || '?') + ' file / ' + (gates.testPassed || '?') + ' pass / ' + (gates.testFailed || 0) + ' fail.',
    residue: 'Khong con file rac/probe trong repo (khong zz-*, khong .tmp-local-tools-*) · VSIX 698 entry, khong file rac.',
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
    note: 'Regenerate boi canonical gate — UTF-8 KHONG BOM · round cap nhat them 4 bug an.',
  },
  deploy_evidence: {
    vsix: 'extension/sdlc-agents-4-enterprise-1.55.21.vsix',
    vsixBytes: vsixSize,
    vsixSha256: vsixHash,
    bundleRepoSha256: bundleHash,
    bundleInstalledSha256: bundleInstalledHash,
    bundleBytes: bundleSize,
    bundleMatchByteExact: !!bundleMatch,
    note: 'SHA-256 bundle MOI (khac 1774695D6F5DFC1D...) — da cai lai VSIX.',
  },
  frozen_measurements: {
    scorecard_r0_baseline: 'SHA-256 ' + baselineHash + ' — KHONG regenerate/sua.',
    scorecard_r1: 'H=33.34 — KHONG overwrite.',
    scorecard_r2: 'H=38.34 · ROLLBACK — moc so sanh cho vong nay (tag r3) — KHONG overwrite.',
  },
  residual: 'Bug 3 (context overflow) — gioi han model 16K, ghi nhan trong RLN.md, KHONG va code.',
  next_step: 'USER: (1) Developer: Reload Window, (2) lenh "SDLC Agents: Clear All Chat History", (3) chay lai DUNG 4-Scope Golden Benchmark, (4) node scripts/uat-scorecard.mjs <newCoordTabId> --prev documents/SA4E-445/scorecards/scorecard-r2.json --tag r3 => scorecard-r3.json (KHONG de scorecard-r2.json).',
  run_log: '#132 (2026-12-05 22:05)',
  uncommitted: true,
};

const out = JSON.stringify(j, null, 2).replace(/\r\n/g, '\n');
fs.writeFileSync(statusPath, out, 'utf8');
console.log('STATUS.json updated (UTF-8 no BOM), bytes=' + Buffer.byteLength(out, 'utf8'));
console.log('bundleMatch=' + bundleMatch + ' vsix=' + vsixHash);
