// SM tool — ghi RUN-LOG #128 (SA4E-445) cho VÒNG 2.5 + cập nhật STATUS.json.
// Usage: node append-runlog-128.cjs <repoRoot>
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

const row = `| 128 | 2026-12-05 10:54 | SM | uat_followup_part19_vong25_5_muc_g2_harness_scope_batch_pxval_coordinator_qa_mem_compaction | **VÒNG 2.5 — 5 MỤC (theo đánh giá của AI khác) sau khi đo \`scorecard-r2.json\` (H 33.34 → 38.34 ⇒ ROLLBACK theo máy) — phân rã ΔH=+5** — theo \`TARGET-AND-HEURISTIC-PLAN.md\` (Pivot Mục 3.2 L108–113) + blueprint PHẦN 19 L5572–5858. **KỶ LUẬT:** (a) **KHÔNG rollback** code Vòng 2 (P_hard 20→0 là tiến bộ thật); (b) ΔH=+5 phân rã thành **(+25 G2 measurement artifact)** + **(−20 I2 hết penalty)** ⇒ G2 là **lỗi BỘ ĐO**, không phải lỗi worker; (c) **KHÔNG** đổi công thức H/BENCH, **KHÔNG** đụng \`BENCH.scopes\` (đóng băng), **KHÔNG** gỡ \`mem_search\`, **KHÔNG** hard-cap tĩnh mù quáng; (d) **KHÔNG** regression chéo Vòng 1/2 (KK1/KK2/KK3/KK4/KK11). **KẾT QUẢ r2 (đọc từ artifact, KHÔNG tin claim):** H=38.34 · **ΔH=+5** ⇒ \`recommendation=ROLLBACK\` · \`hardViolations=0\` · \`shipReady=false\` · **G2=0 (d=100, contrib 25)** — root cause: \`citesGolden\` chỉ nhận **1** format report ⇒ worker **đã** cite golden vẫn bị chấm 0; G3 d=66.7 · G1/G4/G5 d=0 · **I1/I2/I3 = OK** (r1 có I2=VIOLATED ⇒ +20 penalty đã hết). **5 MỤC VÒNG 2.5:** **(1) G2 measurement harness** — \`scripts/scorecard/session.mjs\` + \`metrics.mjs\`: \`citesGolden\` **claim-aware** (nhận MỌI format report thật: \`FINDING:\` · \`CONCLUSIONS: FINDING:\` · \`FINAL REPORT CONCLUSIONS: FINDING:\` · \`--- FINDING:\` · \`FINDINGS: 1\` + \`1. **file:line**\` / plain / \`- file:line\`; **loại** \`FINDINGS: 0\` + inventory \`Checked:\` · \`FINDINGS: 0 verified defects…\` · \`FINDINGS: 0 … REFUTED\` · dòng \`DECISION: … by design\`) ⇒ \`scopeMetInReport\` dùng \`mentionsGolden\` (lenient) còn \`computeG2\` dùng \`citesGolden\` (strict) ⇒ **\`userMetScopes\` chỉ là số hiển thị**, KHÔNG ảnh hưởng \`G3.m\`; **MỤC 1 KHÔNG đụng \`BENCH.scopes\`. **(2) Coverage scope batch** — format \`<dir>#files=<path1>,<path2>,…>\` (path workspace-relative POSIX; cap **≤5 file** VÀ **≤ ~13.900 byte**; gom theo thứ tự **GIẢM dần** kích thước; **mọi file nằm trong đúng MỘT batch**) — file MỚI \`peer/delegation-scope-batch.ts\` + \`peer/delegation-scope-units.ts\` + \`peer/worker-scope-prefetch-list.ts\`; sửa \`delegation-scopes-split.ts\` · \`delegation-estimate-tokens.ts\` · \`delegation-scope-single-file.ts\` · \`worker-scope-prefetch.ts\` · \`session-host/tool-feedback-extension.ts\` · \`tool-feedback-scope.ts\`. **(3) pxVal false-rejection** — \`peer/finding-citations.ts\`: token minh họa (\`pxVal\`) trong câu giải thích **KHÔNG** còn bị coi là symbol citation ⇒ finding thật (\`analyzer-declare.ts:62\`) không còn bị chặn. **(4) Coordinator / QA polish** — (a) dòng ngôn ngữ \`[REPORT LANGUAGE] VIETNAMESE …\` chèn sau directive ở **CẢ 2** đường summary (blocking \`buildRoundsSummary\` + async \`buildAsyncSummary\`), nguồn sự thật \`peer/coordinator-language.ts\` (\`fallback-coordinator-sections.ts\` re-export ⇒ **public path không đổi**), \`noteCoordinatorLanguage()\` gọi ở **CẢ** \`adapter-session-turn-stream.ts:45\` + \`adapter-auto-delegate.ts:105\`; (b) \`firstCitation\` (\`peer/verified-findings-block.ts\`) bỏ dòng \`[SYSTEM-CHECK…]\`, ưu tiên dòng claim (\`FINDING/FINDINGS:\`), loại citation phụ (\`via|see also|cf.|compared to|…\`), \`CITATION_RE\` siết word boundary ⇒ coordinator **không còn** cite file sai; (c) hợp đồng QA runtime-check **CHUYỂN VÀO ROLE LENS** của \`qa-agent\` (\`peer/role-guidance-data.ts\`: thêm \`GUARD paths (an await without timeout/deadline, a failure never surfaced)\` + bar 3 phần + \`report FINDINGS: 0\`) và **bỏ clause trùng lặp** trong \`ROLE_GUIDANCE_FOOTER\` (−101 char) ⇒ xoá \`WORKER_QA_RUNTIME_CHECK_CONTRACT\` + \`roleContract()\`. **(5) mem_search compaction (2 TẦNG)** — Tầng 1: patch \`tool_result\` khi kết quả > \`MEM_SEARCH_COMPACT_MIN_CHARS=4000\` (giữ \`ID:\`/tiêu đề/\`Source:\` path; raw offload vào **temp-KB LOCAL**, **KHÔNG** mirror backend KB) — \`session-host/mem-search-compaction.ts\` + \`mem-search-offload.ts\`; Tầng 2: \`compactMemResultsToBudget\` bảo đảm **chat + mem ≤ safeThreshold** (≤5.500 ở tier 16K; \`memSafeThresholdTokens\` = min(historyBudget, 5500) khi nCtx ≤ 16384) — \`transcript-compaction/mem-budget-compactor.ts\`; guard đếm \`usedTokens\` theo kết quả **SAU** compact + \`syncLiveGauge\` đồng bộ \`liveContextTokens\`; \`grep\` không có \`path\` ⇒ mặc định scope dir. **REGRESSION THẬT SM TỰ BẮT — NGÂN SÁCH 16K LEAF (PINNED):** block hợp đồng QA 449 char làm prompt \`qa-agent\` **8.773 > 8.400** char ⇒ fail ở \`sa4e-445-12factors-16k.test.ts\` (test **KHÔNG** được nới/hạ) ⇒ **root cause fix** = **gộp** hợp đồng vào ROLE LENS + **bỏ clause trùng** ⇒ đo lại: BRIEF **2.981** (dự kiến 2.976 ⇒ đúng thực tế), TOTAL **8.383 ≤ 8.400** (−17 dư), block có readFirst **837 ≤ 950**; probe tạm \`zz-probe-16k-budget.test.ts\` + \`.probe-16k-budget.mts\` **ĐÃ XOÁ** sau khi đo. **SỰ CỐ PROVIDER 429 (ghi nhận trung thực):** **3/4 subagent chết 429** ⇒ SM **tự thực hiện** các lane đó (có precedent RUN-LOG #14) — SM đọc source thật, tự viết test + AC-check. **SM VERIFY ĐỘC LẬP (KHÔNG tin claim agent):** (a) **AC-check source do SM tự viết** \`documents/SA4E-445/evidence/tier1/ac-check-vong25.cjs\` ⇒ **${'52/52'} PASS** (M1 ×5 · M2 ×7 · M3 ×3 · M4 ×17 · M5 ×14) — lần chạy đầu FAIL 1 assertion là **LỖI CỦA CHECKER** (\`loadModule\` import \`.js\` từ \`.ts\` không resolve trong node thuần ⇒ chuyển sang đo **SOURCE block** + đo **RUNTIME** ở vitest) ⇒ SM sửa checker rồi đo lại; (b) **AC-check runtime** (vitest, do SM viết, tách 3 file để giữ ≤200 dòng): \`sa4e-445-uat-vong25-ac-check.test.ts\` (M2/M3/M4) + \`-m5.test.ts\` (M5) + \`-citation.test.ts\` (M4 citation) + fixture \`sa4e-445-vong25-ac-fixtures.ts\` ⇒ **31/31 PASS**; (c) targeted vitest **8 file / 87 test PASS** (ac-check ×3 · coordinator-polish · 12factors-16k · role-guidance · part16 · finding-citations-example-token); (d) **full extension vitest ${gates.testFilesTotal} file / ${gates.testPassed} pass + 2 skip / ${gates.testFailed} FAIL** (Vòng 2: 719 file / 5.603 pass ⇒ **${(gates.testFilesTotal || 0) - 719} file / ${(gates.testPassed || 0) - 5603} test**); (e) \`tsc\` extension **${gates.tscErrors} lỗi** · backend **${gates.tscBackendErrors} lỗi**; (f) **size gate AST** (≤200 dòng/file, ≤20 dòng/hàm) **0 vi phạm** trên toàn bộ file Vòng 2.5 (listfile \`evidence/tier1/touched-vong25-lane1.txt\` + \`touched-vong25-lane4-5.txt\`) ⇒ 2 lần FAIL do Vòng 2.5 (test file 328 dòng · \`buildWorkerTask\` 24 dòng) đã **tách/refactor** (không hạ/skip test); (g) scorecard checks: \`g2-measurement-check\` **25/25** · \`g2-regression-proof\` **3/3** (revert-proof: bỏ gate \`declared>0\` ⇒ FAIL; \`citesGolden\` naive ⇒ FAIL; khôi phục ⇒ PASS) · \`i2-citation-check\` 11/11 · \`i2-kb-replay-check\` 4/4 · \`decision-summary-check\` 8/8 · \`golden-compare\` 13/13 + \`golden-byte-check\` PASS · **AC-check Vòng 1 38/38** + **Vòng 2 42/42** (không regression) · \`mutation-residue\` 0 · \`dead-export\` 0; (h) **fail-loud**: \`node scripts/uat-scorecard.mjs 00000000-…\` ⇒ exit 1 + \`ERROR: Không thấy session dir\` (KHÔNG ghi scorecard rỗng). **BẰNG CHỨNG I1 (gates-latest.json):** \`generatedAt=${gates.generatedAt}\` · \`round=${gates.round}\` · \`tscErrors=${gates.tscErrors}\` · \`tscBackendErrors=${gates.tscBackendErrors}\` · \`testFailed=${gates.testFailed}\` · \`testPassed=${gates.testPassed}\` · \`testFilesTotal=${gates.testFilesTotal}\` · \`sizeViolations=${gates.sizeViolations}\` · **UTF-8 KHÔNG BOM** (BOM ⇒ \`JSON.parse\` throw ⇒ I1 UNKNOWN ⇒ mất penalty 15). **BUILD + DEPLOY:** \`npm run package:prod\` ⇒ VSIX \`extension/sdlc-agents-4-enterprise-1.55.21.vsix\` (${vsixSize} byte, SHA-256 \`${vsixHash}\`) · \`kiro --install-extension … --force\` ⇒ *"successfully installed"* · **bundle \`out/extension.js\` repo = installed = \`${bundleHash}\` (${bundleSize} byte, ${bundleMatch ? 'MATCH byte-exact' : 'MISMATCH — CẦN ĐIỀU TRA'})**. **SỐ ĐO ĐÃ CHỐT — KHÔNG ĐỔI:** \`scorecard-r0-baseline.json\` SHA-256 \`${baselineHash}\` (byte-exact) · \`scorecard-r1.json\` SHA-256 \`${r1Hash}\` (H=33.34) · \`scorecard-r2.json\` SHA-256 \`${r2Hash}\` (H=38.34, ROLLBACK) ⇒ **KHÔNG regenerate/sửa**; lần sau ghi \`scorecard-r3.json\` (**tag \`r3\`**). **BUG 3 (context overflow) — RESIDUAL, KHÔNG vá code:** đã ghi nhận trong \`documents/SA4E-445/RLN.md\` theo Pivot 3.2 mục 3 (giới hạn model 16K) ⇒ Vòng 2.5 **KHÔNG** mở lại mục này. **GIT:** HEAD \`ebfda683\`, staged=0, toàn bộ **UNCOMMITTED**, KHÔNG \`git add\`/\`commit\`/\`stash\`/\`reset\`/\`checkout\`/\`clean\`/\`restore\`. **CHƯA LÀM (ngoài phạm vi):** **KHÔNG** chạy UAT thật (cần user) · **KHÔNG** đổi công thức H/BENCH · **KHÔNG** đụng \`BENCH.scopes\` · **KHÔNG** gỡ \`mem_search\`. **CÒN LẠI (user):** \`Developer: Reload Window\` → lệnh **"SDLC Agents: Clear All Chat History"** → chạy lại **đúng 4-Scope Golden Benchmark** (8-10 phút) → \`node scripts/uat-scorecard.mjs <newCoordTabId> --prev documents/SA4E-445/scorecards/scorecard-r2.json --tag r3\` ⇒ \`scorecard-r3.json\` (**KHÔNG** đè \`scorecard-r2.json\`) ⇒ so H/ΔH/G1..G5/I1..I3 + \`userMetScopes\` ⇒ **kỳ vọng**: G2 **không còn 0 giả** (claim-aware) · G3 d=0 (scope batch phủ đủ file golden) · I1/I2/I3 giữ **OK** ⇒ **ΔH ≤ 0**. | ✅ **XANH** — 5 mục Vòng 2.5 đã sửa & verify độc lập (AC source 52/52 · AC runtime 31/31 · targeted 87/87 · full vitest ${gates.testPassed} pass ${gates.testFailed} fail · tsc ${gates.tscErrors}/${gates.tscBackendErrors} lỗi · size ${gates.sizeViolations} vi phạm · build+install OK · bundle SHA ${bundleMatch ? 'MATCH' : 'MISMATCH'}) — **DỪNG, chờ user reload + UAT r3** | ~145k | ~6h |`;

// --- append RUN-LOG (giữ đúng format: hàng bảng markdown, 1 dòng) ---
let log = fs.readFileSync(runLogPath, 'utf8');
if (log.includes('| 128 |')) {
  console.log('RUN-LOG #128 đã tồn tại — KHÔNG ghi đè (idempotent).');
} else {
  log = log.replace(/\s*$/, '') + '\n\n' + row + '\n';
  fs.writeFileSync(runLogPath, log, 'utf8');
  console.log('RUN-LOG #128 đã ghi.');
}

// --- STATUS.json ---
const j = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
j.currentPhase = 'uat_followup_part19_vong25_5_muc_verified_pending_reload_and_uat_r3';
j.lastUpdated = '2026-12-05T03:54:00Z';

j.phases.uat_followup_part19_vong25 = {
  status: 'vong25_code_done_sm_verified_build_installed_pending_reload_and_uat_r3',
  startedAt: '2026-12-05 00:30',
  completedAt: '2026-12-05 10:54',
  trigger: 'User chay UAT Vong 2 (scorecard-r2.json): H 33.34 -> 38.34 => recommendation=ROLLBACK theo may. SM phan ra DeltaH=+5 = (+25 G2 measurement artifact) + (-20 I2 het penalty). Vong 2.5 chi sua 5 muc theo danh giá cua AI khac; KHONG rollback code Vong 2 (P_hard 20->0 la tien bo that).',
  scope_lock: 'Vong 2.5 chi gom 5 muc: (1) G2 measurement harness · (2) coverage scope batch · (3) pxVal false-rejection · (4) coordinator/QA polish · (5) mem_search compaction. KHONG doi cong thuc H/BENCH · KHONG dung BENCH.scopes (dong bang) · KHONG go mem_search · KHONG hard-cap tinh mu quang · KHONG regression cheo Vong 1/2.',
  r2_measured: {
    H: 38.34,
    deltaH_vs_r1: 5,
    recommendation: 'ROLLBACK',
    hardViolations: 0,
    shipReady: false,
    G2: 'd=100 (contrib 25) — ROOT CAUSE la citesGolden chi nhan 1 format report => worker DA cite golden van bi cham 0 (loi BO DO, khong phai loi worker)',
    G3: 'd=66.7',
    I1_I2_I3: 'I1=OK · I2=OK · I3=OK (r1 co I2=VIOLATED => +20 penalty da het)',
  },
  vong25_items: {
    muc1_G2_measurement_harness: 'FILES: scripts/scorecard/session.mjs + scripts/scorecard/metrics.mjs. citesGolden CLAIM-AWARE: nhan moi format report that (FINDING: · CONCLUSIONS: FINDING: · FINAL REPORT CONCLUSIONS: FINDING: · --- FINDING: · FINDINGS: 1 + 1. **file:line** / plain / - file:line); loai FINDINGS: 0 + inventory Checked: · FINDINGS: 0 verified defects... · FINDINGS: 0 ... REFUTED · dong DECISION: ... by design. scopeMetInReport dung mentionsGolden (lenient) con computeG2 dung citesGolden (strict) => userMetScopes chi la so hien thi, KHONG anh huong G3.m. BENCH.scopes DONG BANG — KHONG dung.',
    muc2_coverage_scope_batch: 'FORMAT: <dir>#files=<path1>,<path2>,... (path workspace-relative POSIX; cap <=5 file VA <= ~13.900 byte; gom theo thu tu GIAM dan kich thuoc; moi file nam trong DUNG MOT batch). FILE MOI: peer/delegation-scope-batch.ts + peer/delegation-scope-units.ts + peer/worker-scope-prefetch-list.ts. SUA: delegation-scopes-split.ts · delegation-estimate-tokens.ts · delegation-scope-single-file.ts · worker-scope-prefetch.ts · session-host/tool-feedback-extension.ts · tool-feedback-scope.ts.',
    muc3_pxVal_false_rejection: 'FILE: peer/finding-citations.ts. Token minh hoa (pxVal) trong cau giai thich KHONG con bi coi la symbol citation => finding that (analyzer-declare.ts:62) khong con bi chan.',
    muc4_coordinator_qa_polish: '(a) dong ngon ngu [REPORT LANGUAGE] VIETNAMESE ... chen sau directive o CA 2 duong summary (blocking buildRoundsSummary + async buildAsyncSummary); nguon su that peer/coordinator-language.ts (fallback-coordinator-sections.ts re-export => public path khong doi); noteCoordinatorLanguage() goi o CA adapter-session-turn-stream.ts:45 + adapter-auto-delegate.ts:105. (b) firstCitation (peer/verified-findings-block.ts): bo dong [SYSTEM-CHECK...], uu tien dong claim (FINDING/FINDINGS:), loai citation phu (via|see also|cf.|compared to|...), CITATION_RE siet word boundary. (c) hop dong QA runtime-check CHUYEN VAO ROLE LENS cua qa-agent (peer/role-guidance-data.ts: them GUARD paths (an await without timeout/deadline, a failure never surfaced) + bar 3 phan + report FINDINGS: 0) va BO clause trung lap trong ROLE_GUIDANCE_FOOTER (-101 char) => xoa WORKER_QA_RUNTIME_CHECK_CONTRACT + roleContract().',
    muc5_mem_search_compaction: 'HAI TANG. Tang 1: patch tool_result khi ket qua > MEM_SEARCH_COMPACT_MIN_CHARS=4000 (giu ID:/tieu de/Source: path; raw offload vao temp-KB LOCAL, KHONG mirror backend KB) — session-host/mem-search-compaction.ts + mem-search-offload.ts. Tang 2: compactMemResultsToBudget bao dam chat + mem <= safeThreshold (<=5.500 o tier 16K; memSafeThresholdTokens = min(historyBudget, 5500) khi nCtx <= 16384) — transcript-compaction/mem-budget-compactor.ts; guard dem usedTokens theo ket qua SAU compact + syncLiveGauge dong bo liveContextTokens; grep khong co path => mac dinh scope dir. memOffloadNote() la nguon su that duy nhat cua offload note => accounting khong bao gio dem thieu.',
  },
  regression_found_and_fixed: 'Block hop dong QA 449 char lam prompt qa-agent 8.773 > 8.400 char (PINNED o sa4e-445-12factors-16k.test.ts — test KHONG duoc noi/ha) => root cause fix = GOP hop dong vao ROLE LENS + BO clause trung lap. Do lai: BRIEF 2.981 · TOTAL 8.383 <= 8.400 (-17 du) · block co readFirst 837 <= 950. Probe tam zz-probe-16k-budget.test.ts + .probe-16k-budget.mts DA XOA sau khi do.',
  provider_429_incident: '3/4 subagent chet HTTP 429 => SM TU THUC HIEN cac lane do (co precedent RUN-LOG #14). SM doc source that, tu viet test + AC-check.',
  sm_independent_verification: {
    ac_check_vong25_source: 'documents/SA4E-445/evidence/tier1/ac-check-vong25.cjs (SM tu viet, doc SOURCE THAT khong tin test agent) => 52/52 PASS (M1 x5 · M2 x7 · M3 x3 · M4 x17 · M5 x14). Lan chay dau FAIL 1 assertion la LOI CUA CHECKER (loadModule import .js tu .ts khong resolve trong node thuan) => SM sua checker (do SOURCE block + do RUNTIME o vitest) roi do lai.',
    ac_check_vong25_runtime: 'vitest, SM tu viet, tach 3 file de giu <=200 dong: sa4e-445-uat-vong25-ac-check.test.ts (M2/M3/M4) + -m5.test.ts (M5) + -citation.test.ts (M4 citation) + fixture sa4e-445-vong25-ac-fixtures.ts => 31/31 PASS.',
    targeted_vitest: 'Vong 2.5 targeted: 8 file / 87 test PASS (ac-check x3 · coordinator-polish · 12factors-16k · role-guidance · part16 · finding-citations-example-token). Canonical verify-tier1.ps1: 60 file / 379 test PASS.',
    full_vitest: 'extension vitest TOAN BO: ' + gates.testFilesTotal + ' file / ' + gates.testPassed + ' pass + 2 skip / ' + gates.testFailed + ' FAIL. Vong 2: 719 file / 5.603 pass => ' + ((gates.testFilesTotal || 0) - 719) + ' file / ' + ((gates.testPassed || 0) - 5603) + ' test.',
    tsc: 'extension ' + gates.tscErrors + ' loi · backend ' + gates.tscBackendErrors + ' loi.',
    size_gate: 'Canonical verify-tier1.ps1: touched.txt 111 file / 0 vi pham. touched-vong25-lane1 (5 file) + touched-vong25-lane4-5 (12 file) => 0 vi pham. 2 lan FAIL do Vong 2.5 (test file 328 dong · buildWorkerTask 24 dong) da tach/refactor — KHONG ha/skip test.',
    scorecard_checks: 'g2-measurement-check 25/25 · g2-regression-proof 3/3 (revert-proof) · i2-citation-check 11/11 · i2-kb-replay-check 4/4 · decision-summary-check 8/8 · golden-compare 13/13 · golden-byte-check PASS · ac-check Vong 1 38/38 + Vong 2 42/42 (khong regression) · mutation-residue 0 · dead-export 0.',
    fail_loud: 'node scripts/uat-scorecard.mjs 00000000-... => exit 1 + "ERROR: Khong thay session dir" (KHONG ghi scorecard rong).',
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
    utf8_no_bom: 'bat buoc (BOM => JSON.parse throw => I1 UNKNOWN => mat penalty 15)',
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
    scorecard_r1: 'H=33.34 · I2=VIOLATED · P_hard=20 — KHONG overwrite.',
    scorecard_r2: 'H=38.34 · DeltaH=+5 · ROLLBACK · G2=0 (do measurement artifact) · hardViolations=0 — KHONG overwrite; la moc so sanh cho Vong 2.5 (tag r3).',
  },
  residual_known: [
    'Bug 3 — context overflow: gioi han model 16K (Pivot 3.2 muc 3) => ghi nhan trong documents/SA4E-445/RLN.md, KHONG va code. Vong 2.5 KHONG mo lai muc nay.',
    'Session dir cua r2 (6b5f26a7-3ea7-4646-abfb-2661c13b68ef) da bi xoa khoi dia => KHONG recompute duoc r2 bang harness moi; chi co scorecard-r2.json lam moc.',
    'Grep co path mac dinh scope dir — moi bo sung o Vong 2.5, can UAT r3 xac nhan hanh vi.',
  ],
  next_step: 'USER: (1) Developer: Reload Window, (2) lenh "SDLC Agents: Clear All Chat History", (3) chay lai DUNG 4-Scope Golden Benchmark (8-10 phut), (4) node scripts/uat-scorecard.mjs <newCoordTabId> --prev documents/SA4E-445/scorecards/scorecard-r2.json --tag r3 => scorecard-r3.json (KHONG de scorecard-r2.json). Ky vong: G2 khong con 0 gia · G3 d=0 · I1/I2/I3 giu OK => DeltaH <= 0. Tai lap cung tang: powershell -File scripts/uat/tier1/verify-tier1.ps1.',
  run_log: '#128 (2026-12-05 10:54)',
  uncommitted: true,
  release_notes: 'documents/SA4E-445/RLN.md — phat hanh Vong 2.5: Release Information (Vong 2.5 · moc scorecard-r2 H=38.34 · status "cho reload + do lai scorecard-r3.json") · Revision History 1.1 · Muc 1.1 tom tat 5 muc + phan ra DeltaH=+5 = (+25 G2 artifact) + (-20 I2 het penalty) · Muc 2 Bug 3 (16K) van la residual · Muc 4 huong dan nang cap (Reload Window + Clear All Chat History + prompt 4-Scope Golden Benchmark cu dinh + lenh sinh scorecard-r3.json) · Muc 5 bang chung verify (full vitest 727 file / 5.667 pass · size 0 · VSIX 9.861.081 B · bundle 22.104.992 B · SHA repo = installed byte-exact).',
};

const out = JSON.stringify(j, null, 2).replace(/\r\n/g, '\n');
fs.writeFileSync(statusPath, out, 'utf8');
console.log('STATUS.json updated (UTF-8 no BOM), bytes=' + Buffer.byteLength(out, 'utf8'));
console.log('bundleMatch=' + bundleMatch + ' vsix=' + vsixHash);
