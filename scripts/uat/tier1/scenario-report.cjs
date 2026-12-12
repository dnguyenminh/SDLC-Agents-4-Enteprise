// SA4E-445 — In báo cáo ma trận scenario (bảng PASS/FAIL + tổng).
const { getPath } = require('./scenario-runner-lib.cjs');

/** Số field kỳ vọng của 1 scenario. */
function expectedFieldCount(row) {
  return Object.keys(row.expected.fieldValues || {}).length;
}

/** Số field khớp. */
function matchedFieldCount(row) {
  const values = row.expected.fieldValues || {};
  let n = 0;
  for (const p of Object.keys(values)) {
    if (JSON.stringify(getPath(row.actual.scorecard, p)) === JSON.stringify(values[p])) n++;
  }
  return n;
}

/** Mô tả ngắn trạng thái kỳ vọng / thực tế. */
function describe(row, actualSide) {
  const exp = row.expected;
  const mode = exp.stderrMode || 'n/a';
  const exit = actualSide ? row.actual.exitCode : exp.exitCode;
  const base = `exit=${exit} stderr=${mode}`;
  if (!actualSide) return `${base} fields=${expectedFieldCount(row)}`;
  return `${base} fields=${matchedFieldCount(row)}/${expectedFieldCount(row)}`;
}

/** In bảng SCENARIO | EXPECT | ACTUAL | RESULT. */
function printTable(rows) {
  console.log('--- SA4E-445 TIER-1 SCENARIO MATRIX ---');
  console.log('SCENARIO | EXPECT                       | ACTUAL                        | RESULT');
  for (const row of rows) {
    const e = describe(row, false).padEnd(30);
    const a = describe(row, true).padEnd(30);
    console.log(`${row.scenario.id.padEnd(8)} | ${e} | ${a} | ${row.ok ? 'PASS' : 'FAIL'}`);
  }
}

/** In chi tiết lỗi của các scenario FAIL. */
function printProblems(rows) {
  for (const row of rows) {
    if (row.ok) continue;
    console.log(`FAIL ${row.scenario.id} (${row.scenario.name}):`);
    for (const p of row.problems) console.log(`   - ${p}`);
  }
}

/** In dòng GOLDEN (equal + byte count trước/sau). */
function printGolden(rows, goldenBytes) {
  for (const row of rows) {
    if (!row.goldenCmp) continue;
    const g = row.goldenCmp;
    console.log(`GOLDEN ${row.scenario.id} equal=${g.equal} bytesBefore=${goldenBytes} bytesAfter=${row.actual.bytesAfter}`);
    if (!g.equal) console.log(`   first diff key: ${g.firstDiff}`);
  }
}

/** In tổng kết. */
function printSummary(result) {
  console.log(`passed=${result.passed} failed=${result.failed}`);
}

module.exports = { printTable, printProblems, printGolden, printSummary };
