// SA4E-445 — Ma trận scenario của scorecard tool (Vòng-0) — bằng chứng tái lập được.
//
//   node scripts/uat/tier1/golden-compare.cjs                     # chạy ma trận 13 scenario
//   node scripts/uat/tier1/golden-compare.cjs --write-fixtures    # sinh lại expected (có chủ đích)
//   node scripts/uat/tier1/golden-compare.cjs --write-golden      # sinh lại golden fixture
//   node scripts/uat/tier1/golden-compare.cjs --fixtures <dir>    # trỏ fixture khác (vd bản sao tạm)
//
// Kỳ vọng nằm trong fixtures/expected/<id>.json (workspace ⇒ KHÔNG phụ thuộc temp).
// Ma trận chạy trên FIXTURE session trong workspace (`fixtures/session/**`) qua
// cờ `--repo-root` ⇒ 0 phụ thuộc session sống của repo.
const fs = require('node:fs');
const path = require('node:path');
const { FIXTURES_DIR, EXPECTED_DIR, GOLDEN_FIXTURE_FILE } = require('./repo-paths.cjs');
const { SCENARIOS } = require('./scenario-matrix.cjs');
const { runMatrix } = require('./scenario-runner.cjs');
const { printTable, printProblems, printGolden, printSummary } = require('./scenario-report.cjs');

/** Parse args của runner. */
function parseArgs(argv) {
  const o = { fixturesDir: FIXTURES_DIR, writeFixtures: false, writeGolden: false, goldenFile: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--fixtures') o.fixturesDir = path.resolve(argv[++i]);
    else if (argv[i] === '--golden') o.goldenFile = path.resolve(argv[++i]);
    else if (argv[i] === '--write-fixtures' || argv[i] === '--update') o.writeFixtures = true;
    else if (argv[i] === '--write-golden') o.writeGolden = true;
    else { console.error(`ERROR: unknown argument: ${argv[i]}`); process.exit(2); }
  }
  o.expectedDir = path.join(o.fixturesDir, 'expected');
  o.goldenFile = o.goldenFile || path.join(o.fixturesDir, path.basename(GOLDEN_FIXTURE_FILE));
  return o;
}

const opts = parseArgs(process.argv.slice(2));
const goldenBytes = fs.existsSync(opts.goldenFile) ? fs.statSync(opts.goldenFile).size : 0;
const result = runMatrix(SCENARIOS, opts);
printTable(result.rows);
printProblems(result.rows);
printGolden(result.rows, goldenBytes);
printSummary(result);
if (opts.writeFixtures) console.log('fixtures updated — review diff');
if (opts.writeGolden) console.log(`golden updated: ${opts.goldenFile}`);
process.exit(result.failed === 0 ? 0 : 1);
