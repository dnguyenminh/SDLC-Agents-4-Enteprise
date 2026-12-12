// SA4E-445 — So kỳ vọng của ma trận scenario.
const path = require('node:path');
const { getPath, stripVolatile, firstDiffKey } = require('./scenario-runner-lib.cjs');

/** So stderr theo mode: empty | warn1 | error1 | contains. */
function compareStderr(expected, stderr) {
  const lines = stderr.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const problems = [];
  if (expected.stderrMode === 'empty' && lines.length > 0) {
    problems.push(`stderr: expected EMPTY, got ${JSON.stringify(lines)}`);
  }
  if (expected.stderrMode === 'warn1' && (lines.length !== 1 || !lines[0].startsWith('WARN:'))) {
    problems.push(`stderr: expected đúng 1 dòng WARN:, got ${JSON.stringify(lines)}`);
  }
  if (expected.stderrMode === 'error1' && (lines.length !== 1 || !lines[0].startsWith('ERROR:'))) {
    problems.push(`stderr: expected đúng 1 dòng ERROR:, got ${JSON.stringify(lines)}`);
  }
  for (const s of expected.stderrContains || []) {
    if (!stderr.includes(s)) problems.push(`stderr: thiếu chuỗi ${JSON.stringify(s)}`);
  }
  return problems;
}

/** So stdout có chứa các chuỗi kỳ vọng. */
function compareStdout(expected, stdout) {
  const problems = [];
  for (const s of expected.stdoutContains || []) {
    if (!stdout.includes(s)) problems.push(`stdout: thiếu chuỗi ${JSON.stringify(s)}`);
  }
  return problems;
}

/** So từng field scorecard (đường dẫn dotted → giá trị). */
function compareFields(expected, actual) {
  const problems = [];
  const values = expected.fieldValues || {};
  for (const p of Object.keys(values)) {
    const got = getPath(actual.scorecard, p);
    if (JSON.stringify(got) !== JSON.stringify(values[p])) {
      problems.push(`${p}: expected ${JSON.stringify(values[p])}, got ${JSON.stringify(got)}`);
    }
  }
  return problems;
}

/** So basename của field chứa path (tránh phụ thuộc đường dẫn tuyệt đối). */
function compareBasename(expected, actual) {
  const problems = [];
  const values = expected.basenameValues || {};
  for (const p of Object.keys(values)) {
    const got = getPath(actual.scorecard, p);
    const gotBase = (got === null || got === undefined) ? got : path.basename(got);
    if (gotBase !== values[p]) {
      problems.push(`${p}: expected basename ${JSON.stringify(values[p])}, got ${JSON.stringify(gotBase)}`);
    }
  }
  return problems;
}

/** So toàn bộ scorecard với golden (bỏ timestamp + path tuyệt đối + gates volatile). */
function compareGolden(expected, actual, golden) {
  if (!golden) return { equal: false, firstDiff: '<golden không đọc được>', problems: ['golden fixture không đọc được'] };
  if (!actual.scorecard) return { equal: false, firstDiff: '<scorecard hỏng>', problems: ['scorecard JSON hỏng ⇒ không so được golden'] };
  const a = stripVolatile(actual.scorecard);
  const b = stripVolatile(golden);
  const equal = JSON.stringify(a) === JSON.stringify(b);
  const firstDiff = equal ? '<none>' : firstDiffKey(a, b);
  const problems = equal ? [] : [`golden mismatch: first diff key = ${firstDiff}`];
  return { equal, firstDiff, problems };
}

/** Gom mọi so khớp của 1 scenario. */
function compareScenario(expected, actual, goldenCmp) {
  const problems = [];
  if (actual.exitCode !== expected.exitCode) {
    problems.push(`exitCode: expected ${expected.exitCode}, got ${actual.exitCode}`);
  }
  problems.push(...compareStderr(expected, actual.stderr));
  problems.push(...compareStdout(expected, actual.stdout));
  if (actual.outFileCreated && !actual.scorecardOk) problems.push('scorecard JSON không parse được');
  problems.push(...compareFields(expected, actual));
  problems.push(...compareBasename(expected, actual));
  if (goldenCmp) problems.push(...goldenCmp.problems);
  if (actual.outFileCreated !== expected.outFileCreated) {
    problems.push(`outFileCreated: expected ${expected.outFileCreated}, got ${actual.outFileCreated}`);
  }
  return problems;
}

/** Sinh expected từ lần chạy hiện tại (dùng cho --write-fixtures). */
function buildExpected(scenario, actual, goldenFileName) {
  const fieldValues = {};
  for (const p of scenario.fieldPaths) fieldValues[p] = getPath(actual.scorecard, p);
  const basenameValues = {};
  for (const p of scenario.basenamePaths) {
    const v = getPath(actual.scorecard, p);
    basenameValues[p] = (v === null || v === undefined) ? v : path.basename(v);
  }
  return {
    id: scenario.id,
    name: scenario.name,
    exitCode: actual.exitCode,
    stderrMode: scenario.stderrMode,
    stderrContains: scenario.stderrContains,
    stdoutContains: scenario.stdoutContains,
    fieldValues,
    basenameValues,
    goldenCompare: scenario.goldenCompare,
    goldenFile: scenario.goldenCompare ? goldenFileName : null,
    outFileCreated: actual.outFileCreated,
  };
}

module.exports = { compareScenario, compareGolden, buildExpected };
