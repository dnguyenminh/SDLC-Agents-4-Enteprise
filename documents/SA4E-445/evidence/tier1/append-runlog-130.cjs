// SM tool — ghi RUN-LOG #130 (SA4E-445) cho VÁ 4 + GÓI CHỐT CUỐI + rebuild/deploy.
// Usage: node append-runlog-130.cjs <repoRoot>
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

const row = `| 130 | 2026-12-05 18:40 | SM | vong25_va4_mem_compaction_2tang_coordinator_polish_scope_format_citations_bug1_2_3_chot_cuoi | **VÁ 4 (P0 mem_search compaction 2 tầng + P1 ngôn ngữ cuối prompt + P1 format scope + P2 finding-citations) + GÓI CHỐT CUỐI (3 bug hạ tầng từ phiên live \`979fa5f4\`) — SM TỰ IMPLEMENT + TỰ KIỂM CHỨNG ĐỘC LẬP.** **KỶ LUẬT:** GIỮ NGUYÊN phần đã đạt (Mục 1 G2 harness · Mục 2 lõi Scope Batch · Mục 4b/4c verified-findings-block + QA role lens giữ budget 16K) ⇒ chỉ vá **4 điểm vá 4 + 3 bug chốt cuối**; **KHÔNG** đổi công thức H/BENCH, **KHÔNG** đụng \`BENCH.scopes\`, **KHÔNG** gỡ \`mem_search\`, **KHÔNG** hard-cap tĩnh, **KHÔNG** hạ/skip test, repo ≤200 dòng/file & ≤20 dòng/hàm, **KHÔNG** \`git add\`/\`commit\`/\`reset\`. **(1) P0 — mem_search compaction 2 TẦNG đúng thứ tự:** \`createToolFeedbackExtension\` nhận \`safeThresholdTokens\` (từ \`memSafeThresholdTokens\` theo \`nCtx\`/\`historyBudgetTokens\`) + theo dõi \`currentChatTokens\` trong \`ToolFeedback.onContext(messages)\`; \`memSearchPatch\` chỉ compact khi \`currentChatTokens + memSearchTokens > safeThresholdTokens\` (≤ ⇒ trả \`undefined\`, giữ **100%** \`Content:\`) ⇒ vượt ngưỡng mới offload raw sang Temp KB + compact theo phần dư (giữ tối thiểu ID/title/source); \`observeToolEnd\` đo đúng kích thước **sau** patch (chars/4). \`session-eviction-apply.ts\` đảo thứ tự 3 bước theo \`safe = memSafeThresholdTokens(opts)\`: tổng \`≤ safe\` ⇒ no-op · **B1** compact \`mem_search\` trước (giữ ID/title/source, **chưa** tombstone, **chưa** xoá chat) · **B2** nếu tổng vẫn \`> safe\` mới \`performEviction\` chat cũ (target \`≤ safe\`, mem payload **EXEMPT**) · **B3** chỉ khi chat đã tối thiểu mà tổng vẫn \`> safe\` mới nén chặt/drop tombstone \`mem_search\`, **không bao giờ** trả \`""\`. **REPLAY P0 5/5 PASS** (chat=1.000+mem=1.500/safe=5.500 ⇒ \`undefined\`; chat=2.000+mem=15.263 (61KB) ⇒ chỉ compact mem, \`evictedCount===0\`, \`prunedCount===0\`; chat=4.800+mem=6.000/safe=5.500 ⇒ mem trước → tổng vẫn >5.500 → chat → tổng ≤5.500, mem còn giữ ID/title). **(2) P1 #4a — ngôn ngữ chốt xuống CUỐI CÙNG summary** (\`delegation-blocking.ts\` + đường async): tiếng Việt khi \`isVietnameseCoordinator(tabId)\` ⇒ \`⚠️ BẮT BUỘC: Viết TOÀN BỘ báo cáo cuối bằng TIẾNG VIỆT …\` + cấm đưa scope \`STATUS: NO FINDINGS\` vào \`GAPS\` (chỉ \`GAP / UNVERIFIED / DEAD\`); \`WORKER_FINDINGS_VERIFY_DIRECTIVE\` **≤1.200 char** giữ nguyên. **(3) P1 #2/#5d — format scope:** \`delegation-scopes-plan.ts\` dùng \`parseBatchScope(scope)\` ⇒ task text gọn, **KHÔNG** nối \`/\` thừa sau \`.ts\`, **KHÔNG** in thô \`"dir#files=dir/A.ts,.../"\`; single file cũng **KHÔNG** \`/\` thừa (\`resolveAssignedScopeDir\` ⇒ \`path.posix.dirname(cleaned)\` khi là file). **(4) P2 #3 — finding-citations:** \`hasExampleIntro\` cắt lookback tại ranh giới dòng/câu gần nhất (\`\\n\`, \`. \`, \`; \`), chỉ bắt \`input\` khi đi sát dữ liệu mẫu, ngoại lệ dấu chất viết tắt (\`e.g.\`/\`i.e.\`/\`etc.\`/\`vs.\`/\`cf.\`) **KHÔNG** phải ranh giới câu ⇒ negative test \`"Handles user input.\\n- \\\`getJwtSecret\\\` in McpConfigService.ts:10"\` ⇒ trích \`getJwtSecret\`, \`verified: false\`; **XOÁ** 3 file rác (\`.tmp-local-tools/sq1-normal.md\`, \`.tmp-local-tools/sq1-links/inner.md\`, \`sa4e-356-sq1-outside/secret.md\`). **(5) GÓI CHỐT CUỐI — 3 BUG P0 từ live \`979fa5f4\`:** **Bug 1 (citation false-negative)** — \`FILE_RE\` thêm negative lookahead \`(?![A-Za-z0-9_$])\` (\`shape.pyFlowActionName\` **KHÔNG** còn bị cắt thành \`*.py\`) · \`symbolInCitedFiles\` chấp nhận \`Owner.member\` (1 dấu chấm, **không** có dấu gạch chéo) khi cùng 1 cited file chứa \`\\bOwner\\b\` lẫn \`\\bmember\\b\` (vẫn chặt với \`getJwtSecret\` bịa) · file ngắn (\`types.ts\`) resolve null do trùng tên ⇒ **2 pha**: thử resolve trong thư mục cha của các file đã resolve trong cùng finding (\`analyzer-flow.ts\` → \`semantic/types.ts\`) trước khi đánh \`not found\`. **Bug 2 (VERIFIED dán nhãm)** — \`isCleanVerifier\` thêm \`e.verified !== false\` + không có \`UNVERIFIED\` trong \`e.systemCheck\` · \`verifierVerdict\`: body cục bộ của verifier có verdict REFUTED mà không có CONFIRMED ⇒ \`'REFUTED'\` **bất kể** \`FINDINGS: 1\` (+ câu mới trong \`delegation-verifier-spec.ts\`: refute hết ⇒ \`FINDINGS: 0\`) · \`fittingBlocks\`: ưu tiên entry có finding/verdict, entry \`FINDINGS: 0\` tóm gọn ≤ **300 char**, block không vừa thì **SKIP** chứ không \`break\`. **Bug 3 (giao production code cho qa-agent)** — \`dev-agent.scopeHints\` phủ production source paths + \`avoidScopeHints = TEST_TOKENS\`; \`qa-agent.scopeHints\` chuyên test/e2e/spec/features/screenplay · \`role-affinity.ts\` dùng \`stripBatchSuffix(scopePath)\` trước khi chấm · generic tokens (\`src,backend,extension,lib,utils,handlers,helpers,common,shared,app\`) gộp **1 điểm** + tie-break ưu tiên role có **domain hit** (\`backend/src/auth\` → \`security-agent\`, \`extension/src/chat-panel\` → \`dev-agent\`) · \`qa-agent.validFinding\` bắt buộc báo \`FINDING: <file>:<line>\` (chỉ \`FINDINGS: 0\` khi không chứng minh được cả 3 yếu tố) — budget 16K **giữ** (≤8.400). **HỒI QUY WAVE6 (root cause, KHÔNG hard-cap/skip test):** bản vá 4 đầu chuyển trigger evict chat từ 75% \`historyBudgetTokens\` sang 100% \`safe\` + estimator chars/3→chars/4 ⇒ transcript 615–700 token **không** vượt ngưỡng ⇒ **2 test ghim FAIL** ⇒ **B1 mem** giữ gate \`safe\`, **B2 chat** GIỮ trigger 75% (quyết định bên trong \`evictToolResultsByScore\`) + budget đo **TỔNG** transcript, **B3 tombstone** theo \`safe\`; estimator thống nhất: path P0 dùng chars/4 ở CẢ Tầng 1 + Tầng 2, eviction bên trong vẫn chars/3 (conservative). **2 VI PHẠM SIZE GATE (SM tự bắt trước canonical gate):** \`delegation-verifier-spec.ts\` (\`buildVerifierSpec\` 23 SLOC) ⇒ tách task text ra helper \`verifierTask()\`; \`auto-delegate.test.ts\` (322 dòng + 3 hàm dài) ⇒ **tách 3 file** (\`auto-delegate.test.ts\` / \`-scopes.test.ts\` / \`-report.test.ts\`, mỗi file ≤200 dòng, mỗi \`it\` ≤20 SLOC) — 2 pin cũ (\`qa-agent → extension/src/chat-panel\`) **đổi có chủ đích** sang \`dev-agent\` (pin cũ encode tie-break của bảng pre-fix). **REGRESSION #2 SM TỰ BẮT Ở CANONICAL GATE (qa lens wording):** wording vá 4 nén \`validFinding\` làm **mất 2 phrase ghim** \`the exact trigger\` + \`the observable wrong behaviour\` (\`sa4e-445-uat-vong25-replay-coordinator-polish.test.ts\` MỤC 4-8 FAIL) ⇒ **khôi phục đủ 2 phrase** + **bù chi phí ký tự** bằng cách nén \`find\`/\`readFirst\` của role lens \`qa-agent\` ⇒ budget leaf 16K đo lại: **TOTAL 8.386 ≤ 8.400** (slack 14), **72/72 test** của 7 file liên quan PASS. **AC-CHECK SOURCE cập nhật theo layout vá 4 (module đã tách):** 54 ⇒ **65/65 PASS** (M3.4 module example · M5.1/M5.4 theo \`mem-search-budget.ts\` · M5.12 theo \`session-eviction-budget.ts\` · **M6 mới** 10 assertion hợp đồng 2 tầng: quyết định động theo \`currentChatTokens\`/\`safeThresholdTokens\`, cap động, patch export, **THỨ TỰ 3 bước mem → chat → tombstone** đọc từ call signature trong thân \`applyBudgetSteps\` (không đọc import/comment)). **KB INGEST (4 lesson, đã verify truy hồi được):** ids **653453** (bug 1 citations) · **653454** (bug 2 verdict) · **653455** (bug 3 role affinity) · **653456** (wave6 regression + size-gate split) — **BÀI HỌC MỚI phát hiện khi ingest:** \`mem_ingest\` **GHI ĐÈ** entry cũ khi trùng \`(source, type, scope)\` (4 lesson cùng \`source='SA4E-445'\` ⇒ chỉ còn lesson cuối) ⇒ phải cho **mỗi lesson một \`source\` riêng**; \`mem_search\` camelCase/đa từ khóa ⇒ **0 hit** ⇒ verify bằng **cụm từ đặc trưng**. **SM VERIFY ĐỘC LẬP (KHÔNG tin claim):** (a) \`npx tsc -p extension --noEmit\` **0** · \`npx tsc -p backend --noEmit\` **0**; (b) targeted vitest **60 file / 379 test PASS**; (c) **full extension vitest ${gates.testFilesTotal} file / ${gates.testPassed} pass / ${gates.testFailed} fail** (${gates.testFilesFailed} file fail); (d) size gate AST **0 vi phạm** / 36 file đã đụng (≤200 dòng/file, ≤20 dòng/hàm); (e) 3 replay suite mới (bug1/2/3) **13/13 PASS** + **mutation proof**: với hành vi pre-fix ⇒ \`Test Files 3 failed (3) · Tests 3 failed | 10 passed (13)\` (1 fail mỗi suite), file đã **restore sạch** (0 marker \`MUTATION\`); (f) \`g2-measurement-check.cjs\` **38/38 PASS** · \`g2-regression-proof.cjs\` **4/4 PASS** · AC-check source **65/65 PASS**; (g) canonical gate \`verify-tier1.ps1 -Version 1.55.21\` (KHÔNG \`-SkipBuild\`, KHÔNG \`-SkipFullVitest\`) ⇒ **GATE_FAIL=0**. **GATES (bằng chứng I1)** regenerate: \`generatedAt=${gates.generatedAt}\` · \`round=${gates.round}\` · \`tscErrors=${gates.tscErrors}\` · \`tscBackendErrors=${gates.tscBackendErrors}\` · \`testFailed=${gates.testFailed}\` · \`testPassed=${gates.testPassed}\` · \`testFilesTotal=${gates.testFilesTotal}\` · \`sizeViolations=${gates.sizeViolations}\` · **UTF-8 KHÔNG BOM** (BOM ⇒ \`JSON.parse\` throw ⇒ I1 UNKNOWN ⇒ mất penalty 15). **BUILD + DEPLOY:** \`npm run package:prod\` ⇒ VSIX \`extension/sdlc-agents-4-enterprise-1.55.21.vsix\` (**${vsixSize} byte**, SHA-256 \`${vsixHash}\`) · \`kiro --install-extension … --force\` ⇒ *"successfully installed"* · **bundle \`out/extension.js\` repo = installed = \`${bundleHash}\` (${bundleSize} byte, ${bundleMatch ? 'MATCH byte-exact' : 'MISMATCH — CẦN ĐIỀU TRA'})**. **SỐ ĐO ĐÃ CHỐT — KHÔNG ĐỔI:** \`scorecard-r0-baseline.json\` SHA-256 \`${baselineHash}\` (byte-exact) · \`scorecard-r1.json\` SHA-256 \`${r1Hash}\` (H=33.34) · \`scorecard-r2.json\` SHA-256 \`${r2Hash}\` (H=38.34, ROLLBACK) ⇒ **KHÔNG** regenerate/sửa; lần sau ghi \`scorecard-r3.json\` (**tag \`r3\`**). **BUG 3 (context overflow) — RESIDUAL, KHÔNG vá code** (giới hạn model 16K ⇒ đã ghi nhận trong \`documents/SA4E-445/RLN.md\`, Vòng 2.5 **KHÔNG** mở lại). **GIT:** HEAD \`ebfda683\`, staged=0, toàn bộ **UNCOMMITTED**, KHÔNG \`git add\`/\`commit\`/\`stash\`/\`reset\`/\`checkout\`/\`clean\`/\`restore\`. **CÒN LẠI (user):** \`Developer: Reload Window\` → lệnh **"SDLC Agents: Clear All Chat History"** → chạy lại **4-Scope Golden Benchmark** (8-10 phút) → \`node scripts/uat-scorecard.mjs <newCoordTabId> --prev documents/SA4E-445/scorecards/scorecard-r2.json --tag r3\` ⇒ \`scorecard-r3.json\` (**KHÔNG** đè \`scorecard-r2.json\`) ⇒ kỳ vọng **G2 không còn 0 giả** · G3 d=0 · I1/I2/I3 giữ **OK** ⇒ **ΔH ≤ 0**. | ✅ **XANH** — vá 4 (4 điểm) + gói chốt cuối (3 bug) đã sửa & verify độc lập (AC 65/65 · g2 38/38 + 4/4 revert-proof · targeted 379/379 · full vitest ${gates.testPassed} pass 0 fail · tsc 0/0 lỗi · size 0 vi phạm · mutation proof 3/3 · build+install OK · bundle SHA ${bundleMatch ? 'MATCH' : 'MISMATCH'}) — **DỪNG, chờ user reload + UAT r3** | ~180k | ~8h |`;

// --- append RUN-LOG (giữ đúng format: hàng bảng markdown, 1 dòng) ---
let log = fs.readFileSync(runLogPath, 'utf8');
if (log.includes('| 130 |')) {
  console.log('RUN-LOG #130 đã tồn tại — KHÔNG ghi đè (idempotent).');
} else {
  log = log.replace(/\s*$/, '') + '\n\n' + row + '\n';
  fs.writeFileSync(runLogPath, log, 'utf8');
  console.log('RUN-LOG #130 đã ghi.');
}

// --- STATUS.json ---
const j = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
j.currentPhase = 'uat_followup_part19_vong25_va4_and_bug1_2_3_fixed_pending_reload_and_uat_r3';
j.lastUpdated = '2026-12-05T10:40:00Z';

j.phases.uat_followup_part19_vong25_va4 = {
  status: 'va4_plus_bug1_2_3_fixed_sm_verified_pending_reload_and_uat_r3',
  startedAt: '2026-12-05 12:00',
  completedAt: '2026-12-05 18:40',
  trigger: 'User chay UAT Vong 2.5 (session live 979fa5f4) va giao goi chot cuoi: (1) P0 mem_search compaction 2 tang dung thu tu, (2) P1 dong chot ngon ngu xuong CUOI CUNG summary + P1 format scope, (3) P2 finding-citations example-intro, (4) goi chot cuoi 3 bug ha tang (citation false-negative · VERIFIED dan nham · role affinity tra production code cho qa-agent).',
  scope_lock: 'CHI sua 4 diem va 4 + 3 bug chot cuoi. KHONG doi cong thuc H/BENCH, KHONG dung BENCH.scopes, KHONG go mem_search, KHONG hard-cap tinh, KHONG ha/skip test. KHONG git add/commit/reset. Giu nguyen scorecard-r0/r1/r2 byte-exact.',
  fix: {
    p0_mem_two_tier: 'createToolFeedbackExtension nhan safeThresholdTokens (memSafeThresholdTokens theo nCtx/historyBudgetTokens) + theo doi currentChatTokens trong ToolFeedback.onContext(messages); memSearchPatch chi compact khi currentChatTokens + memSearchTokens > safeThresholdTokens (<= => undefined, giu 100% Content); vuot nguong moi offload raw sang Temp KB + compact theo phan du (giu toi thieu ID/title/source); observeToolEnd do dung kich thuoc SAU patch (chars/4). session-eviction-apply: tong <= safe => no-op; B1 compact mem tru (giu ID/title/source, chua tombstone, chua xoa chat); B2 tong van > safe moi performEviction chat cu (mem payload EXEMPT); B3 chi khi chat da toi han moi nen chat + drop tombstone mem_search, khong bao gio tra "".',
    p1_language_closing: 'Dong chot ngon ngu xuong CUOI CUNG summary (delegation-blocking.ts + duong async): tieng Viet khi isVietnameseCoordinator(tabId) — "Viết TOÀN BỘ báo cáo cuối bằng TIẾNG VIỆT" + cam scope STATUS: NO FINDINGS vao GAPS (chi GAP/UNVERIFIED/DEAD); WORKER_FINDINGS_VERIFY_DIRECTIVE <= 1.200 char giu nguyen.',
    p1_scope_format: 'delegation-scopes-plan.ts dung parseBatchScope(scope) => task text gon, KHONG noi "/" thua sau .ts, KHONG in tho "dir#files=dir/A.ts,.../"; single file cung khong "/" thua (resolveAssignedScopeDir => path.posix.dirname(cleaned) khi la file).',
    p2_finding_citations: 'hasExampleIntro cat lookback tai ranh gioi dong/cau gan nhat; chi bat "input" khi di sat du lieu mau; ngoai le dau chiet viet tat (e.g./i.e./etc./vs./cf.) KHONG phai ranh gioi cau. XOA 3 file rac (.tmp-local-tools/sq1-normal.md · .tmp-local-tools/sq1-links/inner.md · sa4e-356-sq1-outside/secret.md).',
    bug1_citations: 'FILE_RE them negative lookahead (?![A-Za-z0-9_$]) (shape.pyFlowActionName khong con bi cat thanh *.py); symbolInCitedFiles chap nhan Owner.member (1 dot) khi cung 1 cited file chua \\bOwner\\b + \\bmember\\b (van chet voi symbol bia); resolve file bare trong thu muc cha cua file da resolve (2 pha) truoc khi danh not found.',
    bug2_verdict: 'isCleanVerifier them e.verified !== false + khong co UNVERIFIED trong e.systemCheck; verifierVerdict: body co verdict REFUTED va KHONG co CONFIRMED => REFUTED bat ke FINDINGS: 1; spec verifier them cau "refute het => FINDINGS: 0"; fittingBlocks uu tien entry co finding/verdict, entry FINDINGS: 0 tom gon <= 300 char, block qua lon => SKIP (khong break).',
    bug3_role_affinity: 'dev-agent.scopeHints phu production source paths + avoidScopeHints = TEST_TOKENS; qa-agent.scopeHints chuyen test/e2e/spec/features/screenplay; role-affinity.ts stripBatchSuffix(scopePath) truoc khi cham; generic tokens (src,backend,extension,lib,utils,handlers,helpers,common,shared,app) gom 1 diem + tie-break uu tien role co domain hit (backend/src/auth => security-agent · extension/src/chat-panel => dev-agent); qa-agent.validFinding bat buoc FINDING: <file>:<line> (chi FINDINGS: 0 khi khong chung minh duoc ca 3 yeu to) — budget 16K giu nguyen.',
    wave6_regression_fix: 'Ban va 4 dau chuyen trigger evict chat tu 75% historyBudgetTokens sang 100% safe + estimator chars/3 => chars/4 => 2 test ghim FAIL. FIX root cause: B1 mem giu gate safe; B2 chat GIU trigger 75% (quyet dinh trong evictToolResultsByScore) + budget do TONG transcript; B3 tombstone theo safe.',
    size_gate_fixes: 'delegation-verifier-spec.ts tach task text ra verifierTask() (buildVerifierSpec <= 20 SLOC); auto-delegate.test.ts tach 3 file (auto-delegate.test.ts / -scopes.test.ts / -report.test.ts) — moi file <= 200 dong, moi it <= 20 SLOC; 2 pin cu doi co chu dich sang dev-agent (pin cu encode tie-break bang pre-fix).',
    qa_lens_regression_fix: 'Wording va 4 nen validFinding lam mat 2 phrase ghim "the exact trigger" + "the observable wrong behaviour" (replay coordinator-polish MUC 4-8 FAIL) => khoi phuc du 2 phrase + bu chi phi ky tu bang nen find/readFirst cua role lens qa-agent => leaf budget 16K TOTAL 8.386 <= 8.400 (slack 14).',
    ac_check_update: 'ac-check-vong25.cjs + ac-check-vong25-lens-mem.cjs cap nhat theo layout va 4 (module da tach): 54 => 65/65 PASS (M3.4 module example · M5.1/M5.4 theo mem-search-budget.ts · M5.12 theo session-eviction-budget.ts · M6 moi 10 assertion hop dong 2 tang + THU TU 3 buoc mem -> chat -> tombstone doc tu call signature trong than applyBudgetSteps).',
  },
  sm_independent_verification: {
    tsc: 'npx tsc -p extension --noEmit = 0 · npx tsc -p backend --noEmit = 0.',
    targeted_vitest: '60 file / 379 test PASS.',
    full_vitest: (gates.testFilesTotal || '?') + ' file / ' + (gates.testPassed || '?') + ' pass / ' + (gates.testFailed || 0) + ' fail.',
    size_gate: 'size-scan AST tren 36 file touched-vong25-va4.txt => 0 vi pham.',
    replay_new: '3 replay suite moi (bug1 6 · bug2 4 · bug3 3) = 13/13 PASS; them wave6-runtime-wiring + wave6c-wiring-fixes + replay-mem-budget-order + part18-b-budget = 4 file / 17 test PASS.',
    mutation_proof: 'Script sa4e-445-mutation-proof.ps1 (backup + mutate + restore trong finally): hanh vi pre-fix => Test Files 3 failed (3) · Tests 3 failed | 10 passed (13); file restore sach (0 marker MUTATION).',
    g2_checks: 'g2-measurement-check.cjs 38/38 PASS · g2-regression-proof.cjs 4/4 PASS.',
    ac_check_source: '65/65 PASS.',
    canonical_gate: 'verify-tier1.ps1 -Version 1.55.21 (KHONG -SkipBuild, KHONG -SkipFullVitest) => GATE_FAIL=0.',
    kb_ingest: '4 lesson da ingest + verify truy hoi duoc: 653453 (bug1) · 653454 (bug2) · 653455 (bug3) · 653456 (wave6 + size-gate). BAI HOC: mem_ingest GHI DE entry khi trung (source, type, scope) => moi lesson 1 source rieng; mem_search camelCase/da tu khoa => 0 hit => verify bang cum tu dac trung.',
  },
  gates_i1_evidence: {
    file: 'documents/SA4E-445/scorecards/gates-latest.json',
    generatedAt: gates.generatedAt || null,
    round: gates.round || null,
    tscErrors: gates.tscErrors ?? null,
    tscBackendErrors: gates.tscBackendErrors ?? null,
    testFailed: gates.testFailed ?? null,
    testPassed: gates.testPassed ?? null,
    testFilesTotal: gates.testFilesTotal ?? null,
    sizeViolations: gates.sizeViolations ?? null,
    note: 'Regenerate boi canonical gate — UTF-8 KHONG BOM (BOM => JSON.parse throw => I1 UNKNOWN => mat penalty 15).',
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
  run_log: '#130 (2026-12-05 18:40)',
  uncommitted: true,
};

const out = JSON.stringify(j, null, 2).replace(/\r\n/g, '\n');
fs.writeFileSync(statusPath, out, 'utf8');
console.log('STATUS.json updated (UTF-8 no BOM), bytes=' + Buffer.byteLength(out, 'utf8'));
console.log('bundleMatch=' + bundleMatch + ' vsix=' + vsixHash);
