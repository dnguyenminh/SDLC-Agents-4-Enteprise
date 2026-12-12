// SA4E-445 — Regression checks for the G2 measurement artifact.
// Run: node scripts/uat/tier1/g2-measurement-check.cjs
//
// WHY THIS FILE EXISTS: the G2 metric was polluted by a FALSE POSITIVE — the
// scope `interactions` was counted as "claimed" because the report of a worker
// that found NOTHING (`FINDINGS: 0`) listed the files it had CHECKED:
//   `- WaitForText.ts:13-32 — ...`   (the range covers the golden line 21)
// The harness must distinguish a CLAIM ("this file has a defect at line N")
// from an INSPECTION note ("I read this file, it is fine").
//
// THE REGRESSION GUARDS BELOW ARE REAL REPORT TEXTS captured from the live UAT
// (documents/SA4E-445/evidence/tier1/bug-probe/p19-bug-probe2.out.txt) — the
// harness must recognise every REAL claim format and reject every REAL
// no-defect format. A harness that only accepts ONE format is a broken metric.
//
// VÒNG 2.5 — thêm nhóm ADVERSARIAL: các ca mà bản NAIVE (`indexOf(base)` +
// so `start`) SAI ⇒ chứng minh state-machine đã được NỐI thật, không phải
// dead code. Ground truth nằm ở `g2-measurement-fixtures.cjs`.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const F = require('./g2-measurement-fixtures.cjs');

const SCORECARD_DIR = path.resolve(__dirname, '..', '..', 'scorecard');

async function loadModule(name) {
  return import(pathToFileURL(path.join(SCORECARD_DIR, name)).href);
}

function check(results, name, ok, detail) {
  results.push({ name, ok, detail: detail || '' });
}

function makeRow(declared, findingText, verified) {
  return {
    scopeId: 'interactions', declared, findingText, tab8: 'test0000',
    entry: { verified, error: null },
  };
}

function runCitationChecks(citesGolden, results) {
  const zero = citesGolden(F.ZERO_FINDINGS_REPORT, F.GOLDEN_FILE, F.GOLDEN_LINE);
  check(results, 'A narrative FINDINGS: 0 report is not a golden-bug claim', zero === false, `actual=${zero}`);
  for (const [name, text, file, line] of F.REAL_CLAIMS) {
    const actual = citesGolden(text, file, line);
    check(results, `REAL CLAIM detected — ${name}`, actual === true, `actual=${actual}`);
  }
  for (const [name, text, file, line] of F.REAL_NO_CLAIMS) {
    const actual = citesGolden(text, file, line);
    check(results, `REAL NO-CLAIM rejected — ${name}`, actual === false, `actual=${actual}`);
  }
  const typo = citesGolden('FINDINGS: 1\n- WaitForTextX.ts:21 — missing assertion', F.GOLDEN_FILE, F.GOLDEN_LINE);
  check(results, 'B1 a near-miss basename is not a citation', typo === false, `actual=${typo}`);
  const bak = citesGolden('FINDINGS: 1\n- WaitForText.ts.bak:21 — missing assertion', F.GOLDEN_FILE, F.GOLDEN_LINE);
  check(results, 'B2 a backup file is not a citation', bak === false, `actual=${bak}`);
  const outside = citesGolden('FINDINGS: 1\n- WaitForText.ts:30 — missing assertion', F.GOLDEN_FILE, F.GOLDEN_LINE);
  check(results, 'B3 a citation outside the golden line is not a claim', outside === false, `actual=${outside}`);
}

function runAdversarialChecks(citesGolden, results) {
  for (const [name, text, file, line, expected] of F.ADVERSARIAL) {
    const actual = citesGolden(text, file, line);
    check(results, `ADVERSARIAL — ${name}`, actual === expected, `actual=${actual} expected=${expected}`);
  }
}

function runDeclaredChecks(declaredFindings, results) {
  const mid = declaredFindings({}, 'CONCLUSIONS: FINDING: a.ts:1 — bug');
  check(results, 'H1 a mid-line FINDING: marker counts as a declared finding', mid === 1, `actual=${mid}`);
  const zero = declaredFindings({}, 'FINDINGS: 0\n- a.ts:1 — inspected');
  check(results, 'H2 FINDINGS: 0 stays zero', zero === 0, `actual=${zero}`);
  const many = declaredFindings({}, 'FINDINGS: 3 (a.ts:1 swallow reply)');
  check(results, 'H3 the FINDINGS: N sentinel wins', many === 3, `actual=${many}`);
  const host = declaredFindings({ declaredCount: 0 }, 'FINDING: a.ts:1 — bug');
  check(results, 'H4 the host declaredCount wins over the text', host === 0, `actual=${host}`);
}

function runMetricChecks(computeG2, results) {
  const claim = 'FINDINGS: 1\n- WaitForText.ts:21 — missing assertion';
  const zero = computeG2([makeRow(0, claim, true)]);
  check(results, 'C1 declared=0 does not count as a claimed scope', zero.claimedScopes === 0, `actual=${zero.claimedScopes}`);
  check(results, 'C2 declared=0 keeps G2 at zero', zero.m === 0, `actual=${zero.m}`);
  const narrative = computeG2([makeRow(0, F.ZERO_FINDINGS_REPORT, true)]);
  check(results, 'C3 no-defect report never covers the golden bug', narrative.claimedScopes === 0 && narrative.m === 0, JSON.stringify(narrative));
  const inventory = computeG2([makeRow(0, 'FINDINGS: 0\n- WaitForText.ts:21 — đã đọc', true)]);
  check(results, 'C4 inventory on the exact golden line is not a claim', inventory.claimedScopes === 0, JSON.stringify(inventory));
  const verified = computeG2([makeRow(1, claim, true)]);
  check(results, 'D1 verified true claim counts the scope', verified.claimedScopes === 1 && verified.survivedScopes === 1, JSON.stringify(verified));
  check(results, 'D2 verified true claim has no false rejection and G2=100', verified.falseRejections === 0 && verified.m === 100, JSON.stringify(verified));
  const rejected = computeG2([makeRow(1, claim, false)]);
  check(results, 'E1 verified false claim is claimed but rejected', rejected.claimedScopes === 1 && rejected.survivedScopes === 0, JSON.stringify(rejected));
  check(results, 'E2 verified false claim records one false rejection', rejected.falseRejections === 1, JSON.stringify(rejected));
}

function runBenchmarkChecks(BENCH, results) {
  const expected = [
    ['interactions', 'bug', 'e2e/src/screenplay/interactions/WaitForText.ts', 21],
    ['expression', 'bug', 'backend/src/modules/pega/expression/ExprOperators.ts', 71],
    ['semantic', 'bug', 'backend/src/modules/pega/semantic/analyzer-declare.ts', 62],
    ['tasks', 'clean', undefined, undefined],
  ];
  const actual = BENCH.scopes.map((s) => [s.id, s.expect.type, s.expect.file, s.expect.line]);
  check(results, 'F frozen benchmark still has the expected four scopes', JSON.stringify(actual) === JSON.stringify(expected), JSON.stringify(actual));
}

function runSizeChecks(results) {
  const files = fs.readdirSync(SCORECARD_DIR).filter((name) => name.endsWith('.mjs'));
  const oversized = files.map((name) => {
    const lines = fs.readFileSync(path.join(SCORECARD_DIR, name), 'utf8').split(/\r?\n/).length;
    return lines > 200 ? `${name}=${lines}` : null;
  }).filter(Boolean);
  check(results, 'G every scripts/scorecard/*.mjs file is at most 200 lines', oversized.length === 0, oversized.join(', '));
}

function report(results) {
  let failed = 0;
  for (const result of results) {
    if (!result.ok) failed++;
    console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${result.name}${result.ok ? '' : `  ← ${result.detail}`}`);
  }
  console.log(`--- g2 measurement checks: ${results.length - failed}/${results.length} PASS ---`);
  return failed === 0 ? 0 : 1;
}

async function main() {
  const { citesGolden } = await loadModule('session.mjs');
  const { declaredFindings } = await loadModule('session.mjs');
  const { computeG2 } = await loadModule('metrics.mjs');
  const { BENCH } = await loadModule('benchmark.mjs');
  const results = [];
  runCitationChecks(citesGolden, results);
  runAdversarialChecks(citesGolden, results);
  runDeclaredChecks(declaredFindings, results);
  runMetricChecks(computeG2, results);
  runBenchmarkChecks(BENCH, results);
  runSizeChecks(results);
  return report(results);
}

main().then((code) => process.exit(code)).catch((error) => {
  console.error(`ERROR: ${error && error.stack ? error.stack : error}`);
  process.exit(2);
});
