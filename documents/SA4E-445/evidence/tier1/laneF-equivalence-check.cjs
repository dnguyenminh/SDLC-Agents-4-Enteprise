// SM tool — kiểm chứng ĐỘC LẬP (STATIC) output của `coordinatorLines` sau refactor Lane F (SA4E-445 Vòng 2).
//
// VÌ SAO static: module `thinking-budget-cap.ts` kéo theo `batch-continuation-bridge` → `vscode`
// ⇒ không import được ngoài VS Code host. Vì vậy ta so trực tiếp MẢNG GỐC (viết TAY từ
// bản source TRƯỚC refactor — nguồn: bản đã đọc trước khi agent sửa) với mảng mới trong source.
//
// Bổ sung: các test runtime sẵn có (`sa4e-445-uat-aa1-aa7.test.ts` + `sa4e-445-uat-followup-d.test.ts`)
// cover hàm này và đã chạy PASS trong full vitest 719 file / 5.603 test.
//
// Chạy: node documents/SA4E-445/evidence/tier1/laneF-equivalence-check.cjs
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const SRC = path.join(ROOT, 'extension', 'src', 'pi-workflow', 'pi-workflow-adapter', 'thinking-budget-cap.ts');
const DIRECTIVE = path.join(ROOT, 'extension', 'src', 'pi-workflow', 'peer', 'findings-directive.ts');

const src = fs.readFileSync(SRC, 'utf8');
const dirSrc = fs.readFileSync(DIRECTIVE, 'utf8');

let failed = 0;
function check(name, ok, detail = '') {
  if (ok) console.log('PASS ' + name);
  else { failed++; console.log('FAIL ' + name + (detail ? ' -- ' + detail : '')); }
}

// --- 0) Lấy giá trị runtime của 2 hằng được import ---
function literalOf(source, name) {
  const m = source.match(new RegExp('export const ' + name + '\\s*=\\s*([\\s\\S]*?);\\r?\\n'));
  if (!m) return null;
  const parts = [];
  const re = /'((?:[^'\\]|\\.)*)'/g;
  let x;
  while ((x = re.exec(m[1])) !== null) parts.push(x[1].replace(/\\'/g, "'"));
  return parts.join('');
}
const strictGrounding = literalOf(src, 'STRICT_GROUNDING_RULE');
const citationContract = literalOf(dirSrc, 'WORKER_FINDINGS_CITATION_CONTRACT');
check('AC-F0a STRICT_GROUNDING_RULE đọc được từ source', !!strictGrounding);
check('AC-F0b WORKER_FINDINGS_CITATION_CONTRACT đọc được từ source', !!citationContract);

// --- 1) Mảng GỐC (viết tay từ bản TRƯỚC refactor) ---
const ORIGINAL = [
  'STOP prolonged internal monologue immediately. Do NOT summarize or repeat the reasoning.',
  strictGrounding,
  'Write your FINAL consolidated report NOW using ONLY the worker findings you already recalled via worker_findings_recall.',
  'Write the FINAL report in the EXACT language of the ORIGINAL USER REQUEST (e.g. Vietnamese if the request is Vietnamese); use the Session date from the header and NEVER invent a date.',
  citationContract,
  'Do NOT call peer_send, execute_dynamic_tool, grep, ls, find, read, or read_code_block — your role is to SYNTHESIZE, not explore.',
];

// --- 2) Mảng MỚI trong source ---
const block = src.match(/const COORDINATOR_BASE_LINES:\s*string\[\]\s*=\s*\[([\s\S]*?)\n\];/);
check('AC-F1a tìm thấy COORDINATOR_BASE_LINES trong source', !!block);
const entries = [];
if (block) {
  const re = /'((?:[^'\\]|\\.)*)'|\b(STRICT_GROUNDING_RULE|WORKER_FINDINGS_CITATION_CONTRACT)\b/g;
  let m;
  while ((m = re.exec(block[1])) !== null) {
    if (m[1] !== undefined) entries.push(m[1].replace(/\\'/g, "'"));
    else if (m[2] === 'STRICT_GROUNDING_RULE') entries.push(strictGrounding);
    else entries.push(citationContract);
  }
}
check('AC-F1b mảng mới có ĐÚNG 6 phần tử', entries.length === 6, 'len=' + entries.length);
for (let i = 0; i < Math.min(entries.length, ORIGINAL.length); i++) {
  check('AC-F1c[' + i + '] phần tử ' + i + ' GIỐNG HỆT bản gốc', entries[i] === ORIGINAL[i],
    entries[i] === ORIGINAL[i] ? '' : '\nORIG: ' + JSON.stringify(ORIGINAL[i]) + '\nNEW : ' + JSON.stringify(entries[i]));
}

// --- 3) 2 dòng tuỳ chọn: thứ tự + văn bản + điều kiện ---
const grounded = src.match(/function appendGroundedLines\([\s\S]*?\n\}/);
check('AC-F2a có hàm appendGroundedLines', !!grounded);
if (grounded) {
  const g = grounded[0];
  const iExhausted = g.indexOf('The recall budget is EXHAUSTED');
  const iGrounded = g.indexOf('VERIFIED FINDINGS you may use');
  check('AC-F2b thứ tự: recallExhausted TRƯỚC groundedFindings', iExhausted !== -1 && iGrounded !== -1 && iExhausted < iGrounded,
    'exhausted@' + iExhausted + ' grounded@' + iGrounded);
  check('AC-F2c điều kiện recallExhausted giữ nguyên', /if \(ctx\.recallExhausted\)/.test(g));
  check('AC-F2d điều kiện groundedFindings giữ nguyên (+ slice 4000)',
    /if \(ctx\.groundedFindings\?\.trim\(\)\)/.test(g) && /ctx\.groundedFindings\.slice\(0, 4000\)/.test(g));
  check('AC-F2e văn bản 2 dòng tuỳ chọn GIỐNG bản gốc',
    g.includes('The recall budget is EXHAUSTED — do NOT recall again; report INSUFFICIENT VERIFIED DATA for any scope you have no verified finding for.')
    && g.includes('VERIFIED FINDINGS you may use (from the session index):\\n${ctx.groundedFindings.slice(0, 4000)}'));
}

// --- 4) coordinatorLines COPY mảng (không mutate state dùng chung) ---
const coord = src.match(/function coordinatorLines\([\s\S]*?\n\}/);
check('AC-F3a có hàm coordinatorLines', !!coord);
if (coord) {
  check('AC-F3b coordinatorLines COPY mảng (`[...`) thay vì mutate', /\[\.\.\.COORDINATOR_BASE_LINES\]/.test(coord[0]), coord[0]);
  check('AC-F3c gọi appendGroundedLines(lines, ctx) đúng thứ tự', /appendGroundedLines\(lines, ctx\)/.test(coord[0]));
}

// --- 5) Nhánh NON-coordinator giữ nguyên 2 dòng gốc ---
// (Chuỗi thứ 2 dùng DẤU NHÁY KÉP vì chứa dấu nháy đơn bên trong — regex phải bám
// theo đúng dạng nguồn, nếu không match thì KHÔNG được kết luận code sai.)
const nonCoord = src.match(/:\s*\['STOP prolonged internal monologue immediately[\s\S]*?read_code_block'\)\.\"\]/);
check('AC-F4a nhánh non-coordinator còn nguyên', !!nonCoord);
if (nonCoord) {
  check('AC-F4b nhánh non-coordinator đúng 2 dòng gốc',
    nonCoord[0].includes('STOP prolonged internal monologue immediately. Do NOT summarize or repeat the reasoning.')
    && nonCoord[0].includes("Proceed directly by providing your final answer/report, or taking the next concrete diagnostic action on REAL source code via tools ('code_search', 'get_repo_map', 'read_code_block')."));
}

// --- 6) KHÔNG đổi phần còn lại của file (buildThinkingBudgetContinuationPrompt) ---
const builder = src.match(/export function buildThinkingBudgetContinuationPrompt\([\s\S]*?\n\}/);
check('AC-F5a có buildThinkingBudgetContinuationPrompt', !!builder);
if (builder) {
  check('AC-F5b phần HEAD của prompt giữ nguyên',
    builder[0].includes('[SYSTEM NOTE] Your previous turn exceeded the safe thinking token budget on small context window (<= 16K).')
    && builder[0].includes('To preserve output headroom and avoid token exhaustion, prolonged thinking was interrupted. Last coherent reasoning:'));
  check('AC-F5c chọn nhánh coordinator theo ctx.isCoordinator === true', /ctx\?\.isCoordinator === true/.test(builder[0]));
  check('AC-F5d taskAnchorLine đứng trước (anchorLine ? [...])', /anchorLine \? \[anchorLine, '', \.\.\.lines\] : lines/.test(builder[0]));
}

console.log('--- Lane F static equivalence: ' + (failed === 0 ? 'ALL PASS' : failed + ' FAILED') + ' ---');
process.exit(failed === 0 ? 0 : 1);
