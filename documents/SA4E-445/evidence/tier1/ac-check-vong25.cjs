// SA4E-445 Vòng 2.5 — AC-check PHẦN SOURCE (SM tự viết, đọc SOURCE THẬT).
// Chạy: node documents/SA4E-445/evidence/tier1/ac-check-vong25.cjs
// Phần RUNTIME (module thật) nằm ở extension/src/pi-workflow/__tests__/sa4e-445-uat-vong25-ac-check.test.ts
// (cần alias `vscode` của vitest ⇒ không import được bằng node thuần).
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const F = require('../../../../scripts/uat/tier1/g2-measurement-fixtures.cjs');
const { checkM4Coordinator, checkM4Qa, checkM4DirectiveBound, checkM5, checkM6 } = require('./ac-check-vong25-lens-mem.cjs');

const REPO = path.resolve(__dirname, '..', '..', '..', '..');
const EXT = path.join(REPO, 'extension', 'src', 'pi-workflow');
const SCORECARD = path.join(REPO, 'scripts', 'scorecard');
const GOLD = F.GOLDEN_FILE;
const ZERO_REPORT = F.ZERO_FINDINGS_REPORT;
const REAL_CLAIM = F.REAL_CLAIMS[0][1];

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
}
function read(p) { return fs.readFileSync(p, 'utf8'); }
function has(p, needle, name) {
  const src = read(p);
  check(name, src.includes(needle), needle);
}
function lacks(p, needle, name) {
  const src = read(p);
  check(name, !src.includes(needle), `FOUND unexpected: ${needle}`);
}
async function loadModule(dir, name) {
  return import(pathToFileURL(path.join(dir, name)).href);
}

// ───────────────────────────────────────────────────────────── M1 — G2 harness
function checkM1Citation(citesGolden, mentionsGolden) {
  // Contract (không phụ thuộc layout file): public path `session.mjs` vẫn export 2 hàm.
  check('M1.1 citesGolden is exported from the public path session.mjs', typeof citesGolden === 'function', typeof citesGolden);
  check('M1.2 mentionsGolden is exported from the public path session.mjs', typeof mentionsGolden === 'function', typeof mentionsGolden);
  check('M1.3 a FINDINGS:0 inspection list is NOT a golden claim', citesGolden(ZERO_REPORT, GOLD, 21) === false, citesGolden(ZERO_REPORT, GOLD, 21));
  check('M1.4 a real FINDING: claim IS detected', citesGolden(REAL_CLAIM, GOLD, 21) === true, citesGolden(REAL_CLAIM, GOLD, 21));
  check('M1.5 mentionsGolden accepts a mention without a claim', mentionsGolden(ZERO_REPORT, GOLD, 21) === true, mentionsGolden(ZERO_REPORT, GOLD, 21));
}

function checkM1Adversarial(citesGolden) {
  // VÒNG 2.5 lần 2 — chống "state-machine viết ra nhưng KHÔNG nối" (dead code):
  // bản naive coi inventory ghi đúng dòng 21 là claim ⇒ tái phát đúng bug đo của r2.
  const exactLine = 'FINDINGS: 0\n- WaitForText.ts:21 — đã đọc, không thấy lỗi';
  check('M1.12 an inventory on the exact golden line is NOT a claim', citesGolden(exactLine, GOLD, 21) === false, citesGolden(exactLine, GOLD, 21));
  const rangeClaim = 'FINDINGS: 1\n- WaitForText.ts:13-32 — timeout không bao giờ được giới hạn';
  check('M1.13 a positive report citing a range over the golden line IS a claim', citesGolden(rangeClaim, GOLD, 21) === true, citesGolden(rangeClaim, GOLD, 21));
}

function checkM1Metric(computeG2, scopeMetInReport) {
  const row = (declared, text, verified) => ({ scopeId: 'interactions', declared, findingText: text, tab8: 'test0000', entry: { verified, error: null } });
  const g0 = computeG2([row(0, REAL_CLAIM, true)]);
  check('M1.6 declared=0 never counts as a claimed scope', g0.claimedScopes === 0 && g0.m === 0, JSON.stringify(g0));
  const g1 = computeG2([row(1, REAL_CLAIM, true)]);
  check('M1.7 a verified claim counts the scope', g1.claimedScopes === 1 && g1.survivedScopes === 1 && g1.m === 100, JSON.stringify(g1));
  const g2 = computeG2([row(1, REAL_CLAIM, false)]);
  check('M1.8 an unverified claim is a false rejection', g2.claimedScopes === 1 && g2.survivedScopes === 0 && g2.falseRejections === 1, JSON.stringify(g2));
  const scope = { id: 'interactions', path: 'e2e/src/screenplay/interactions', expect: { type: 'bug', file: GOLD, line: 21 } };
  check('M1.9 scopeMetInReport accepts a mere mention', scopeMetInReport(scope, ZERO_REPORT) === true, scopeMetInReport(scope, ZERO_REPORT));
}

async function checkM1Frozen() {
  const { BENCH } = await loadModule(SCORECARD, 'benchmark.mjs');
  const shape = JSON.stringify(BENCH.scopes.map((s) => [s.id, s.expect.type, s.expect.file, s.expect.line]));
  const expected = JSON.stringify([
    ['interactions', 'bug', GOLD, 21],
    ['expression', 'bug', 'backend/src/modules/pega/expression/ExprOperators.ts', 71],
    ['semantic', 'bug', 'backend/src/modules/pega/semantic/analyzer-declare.ts', 62],
    ['tasks', 'clean', undefined, undefined],
  ]);
  check('M1.10 BENCH.scopes is unchanged (frozen)', shape === expected, shape);
  check('M1.11 the scorecard module set is inside the size gate', fs.readdirSync(SCORECARD).filter((f) => f.endsWith('.mjs')).every((f) => read(path.join(SCORECARD, f)).split(/\r?\n/).length <= 200), '');
}

async function checkM1() {
  const { citesGolden, mentionsGolden } = await loadModule(SCORECARD, 'session.mjs');
  checkM1Citation(citesGolden, mentionsGolden);
  checkM1Adversarial(citesGolden);
  const { computeG2, scopeMetInReport } = await loadModule(SCORECARD, 'metrics.mjs');
  checkM1Metric(computeG2, scopeMetInReport);
  await checkM1Frozen();
}

// ─────────────────────────────────────────────────── M2 — Coverage Scope Batch
async function checkM2() {
  const batch = path.join(EXT, 'peer', 'delegation-scope-batch.ts');
  const units = path.join(EXT, 'peer', 'delegation-scope-units.ts');
  const split = path.join(EXT, 'peer', 'delegation-scopes-split.ts');
  const prefetch = path.join(EXT, 'peer', 'worker-scope-prefetch-list.ts');
  has(batch, 'export const BATCH_SUFFIX_RE', 'M2.1 the batch scope suffix is defined');
  has(batch, 'export const MAX_BATCH_FILES = 5', 'M2.2 the batch file cap is 5');
  has(batch, 'export function groupFilesIntoBatches', 'M2.3 the batch grouper is exported');
  has(units, 'export function groupScopeUnits', 'M2.4 the unit grouper is exported');
  has(units, 'export function collectBalanced', 'M2.5 the balanced collector is exported');
  has(split, 'groupScopeUnits', 'M2.6 splitScopesBalanced uses the unit grouper');
  has(prefetch, 'batchScopeFiles', 'M2.7 the pre-fetch honours the batch file list');
}

// ─────────────────────────────────────────────── M3 — pxVal false-rejection
// (vá 4: `EXAMPLE_INTRO_RE` + `isExampleToken` moved to the ONE-CONCERN
//  module `finding-citations-example.ts` — `finding-citations.ts` imports it.)
async function checkM3() {
  const cit = path.join(EXT, 'peer', 'finding-citations.ts');
  const example = path.join(EXT, 'peer', 'finding-citations-example.ts');
  has(example, 'EXAMPLE_INTRO_RE', 'M3.1 the example-intro detector exists');
  has(example, 'isExampleToken', 'M3.2 the example-token predicate exists');
  has(cit, 'export function extractCitations', 'M3.3 extractCitations is exported');
  has(cit, "from './finding-citations-example.js'", 'M3.4 the citation parser uses the example module');
}

// ────────────────────────────────────── M4 — Coordinator / QA polish (tách file riêng)
async function checkM4() {
  checkM4Coordinator(has);
  checkM4Qa(has, lacks);
  checkM4DirectiveBound(read, check);
}

async function main() {
  await checkM1();
  await checkM2();
  await checkM3();
  await checkM4();
  checkM5(has, lacks);
  checkM6(has, read, check);
  let failed = 0;
  for (const r of results) {
    if (!r.ok) failed++;
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : `  ← ${r.detail}`}`);
  }
  console.log(`--- vong25 AC-check (source): ${results.length - failed}/${results.length} PASS ---`);
  return failed === 0 ? 0 : 1;
}

main().then((c) => process.exit(c)).catch((e) => {
  console.error(`ERROR: ${e && e.stack ? e.stack : e}`);
  process.exit(2);
});
