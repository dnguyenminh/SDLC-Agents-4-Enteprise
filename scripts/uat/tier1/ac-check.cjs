// SM tool: independent AC verification of the Vong-1 P0 items, checked on the
// REAL source files (not on the agents' own tests).
// Usage: node scripts/uat/tier1/ac-check.cjs [repoRoot]
// Mặc định repoRoot resolve từ vị trí script ⇒ chạy được từ mọi cwd.
const fs = require('fs');
const path = require('path');
const { REPO_ROOT } = require('./repo-paths.cjs');

const root = process.argv[2] || REPO_ROOT;
const src = path.join(root, 'extension', 'src', 'pi-workflow');
const read = (rel) => fs.readFileSync(path.join(src, rel), 'utf8');

const checks = [];
const check = (id, ok, detail) => checks.push({ id, ok, detail });

// ---------- KK2: coordinator must NOT abort silently at the thinking cap ----------
const shouldCont = read(path.join('pi-workflow-adapter', 'stream-loop-should-continue.ts'));
const stripComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const contCode = stripComments(shouldCont);
const contLines = contCode.split(/\r?\n/);
const bugIdx = contLines.findIndex((l) => /continuesLeft\s*>\s*1/.test(l));
check('KK2.1 no reversed `continuesLeft > 1` guard (code, comments ignored)', bugIdx === -1,
  bugIdx === -1 ? 'guard absent' : `FOUND at line ${bugIdx + 1}: ${contLines[bugIdx].trim()}`);
// The coordinator-at-cap branch is ANCHORED on `ctx.abortOnCap = false` (the
// unique marker of the fixed branch) so the window cannot swallow the
// trip-#1 branch (which legitimately decrements `state.continuesLeft--`).
const coordBranch = (() => {
  const lines = contCode.split(/\r?\n/);
  const i = lines.findIndex((l) => /ctx\.abortOnCap\s*=\s*false/.test(l));
  if (i === -1) return '';
  return lines.slice(Math.max(0, i - 12), i + 12).join('\n');
})();
check('KK2.2 coordinator-at-cap sets ctx.abortOnCap = false', /ctx\.abortOnCap\s*=\s*false/.test(coordBranch), 'ctx.abortOnCap=false in branch');
check('KK2.3 coordinator-at-cap sets signal.abortOnCap = false', /signal\.abortOnCap\s*=\s*false/.test(coordBranch), 'signal.abortOnCap=false in branch');
check('KK2.4 coordinator-at-cap sets state.continuesLeft = 0 (not --)',
  /state\.continuesLeft\s*=\s*0\b/.test(coordBranch) && !/state\.continuesLeft\s*--/.test(coordBranch),
  'continuesLeft = 0');
check('KK2.5 coordinator-at-cap returns allow: true', /allow:\s*true/.test(coordBranch), 'allow:true');
check('KK2.6 the no-continuations guard refuses (not aborts) the next trip',
  /continuesLeft\s*<=\s*0/.test(contCode), 'noContinuesLeft guard');

// ---------- KK1: forced report-only turn disables thinking, restores in finally ----------
const turnExec = read(path.join('session-host', 'turn-executor-run.ts'));
const synthTurn = read(path.join('peer', 'worker-synthesis-turn.ts'));
const hostSurface = read(path.join('session-host', 'create-host-surface.ts'));
const allKk1 = turnExec + synthTurn + hostSurface;
const kk1Code = stripComments(allKk1);
check('KK1.1 setThinkingLevel(... "off") present', /setThinkingLevel\?\.\(\s*['"]off['"]\s*\)/.test(kk1Code) || /setThinkingLevel\(\s*['"]off['"]\s*\)/.test(kk1Code), 'setThinkingLevel off');
check('KK1.2 restore in finally (try/finally around the forced turn)',
  /finally\s*\{/.test(kk1Code) && /setThinkingLevel/.test(kk1Code), 'finally + setThinkingLevel');
const hasFinallyRestore = /finally\s*\{[\s\S]{0,400}?restore/i.test(kk1Code);
check('KK1.3 the finally block restores the thinking level', hasFinallyRestore, 'finally restores');
check('KK1.4 fail-open: setThinkingLevel guarded by try/catch or optional-call',
  /setThinkingLevel\?\./.test(kk1Code) || /try\s*\{[\s\S]{0,200}?setThinkingLevel/.test(kk1Code), 'fail-open guard');
const charsAll = (() => {
  const files = ['session-host/turn-executor-run.ts', 'peer/worker-synthesis-turn.ts', 'session-host/create-host-surface.ts'];
  const vals = [];
  for (const f of files) {
    const t = read(f);
    const m = t.match(/WORKER_SYNTHESIS_THINKING_CHARS\s*=\s*(\d+)/);
    if (m) vals.push([f, Number(m[1])]);
  }
  return vals;
})();
check('KK1.5 WORKER_SYNTHESIS_THINKING_CHARS raised to 3600',
  charsAll.length > 0 && charsAll.every(([, v]) => v === 3600),
  JSON.stringify(charsAll));
check('KK1.6 the thinking-level seam has ONE implementation (no dead copy on the host surface)',
  !/setThinkingLevel/.test(hostSurface) && /setThinkingLevel/.test(turnExec),
  'seam only in turn-executor-run.ts');
check('KK1.7 the restore falls back to DEFAULT_THINKING_LEVEL when the getter is missing',
  /DEFAULT_THINKING_LEVEL/.test(turnExec), 'DEFAULT_THINKING_LEVEL imported');

// ---------- KK3: citation parsing / ledger annotation ----------
const parse = read(path.join('peer', 'citation', 'report-citation-parse.ts'));
const ledger = read(path.join('peer', 'citation', 'report-citation-ledger.ts'));
const normLine = (parse.match(/export const normalizeCitedFile[\s\S]{0,400}/) || [''])[0];
// The TYPO was the literal source text `:\\s*\d+$` (double backslash => it
// matched a LITERAL "\s" instead of whitespace). The fix is `:\s*\d+(?:-\d+)?$`.
const kk3Typo = normLine.includes('\\\\s');            // literal chars: \ \ s
const kk3Fix = normLine.includes('\\s*\\d+(?:-\\d+)?$'); // literal chars: \s*\d+(?:-\d+)?$
check('KK3.1 the `\\s` typo is gone and the fixed regex is used', !kk3Typo && kk3Fix,
  `typo=${kk3Typo} fix=${kk3Fix}`);
check('KK3.2 normalizeCitedFile strips `:line` and `:line-line`', /:\s*\\d\+\(\?:-\\d\+\)\?\$/.test(normLine) || /\\d\+\(\?:-\\d\+\)\?\$/.test(normLine), normLine.split('\n').pop());
check('KK3.3 suffix/basename ledger matching present', /suffix/i.test(parse) && /basename|endsWith/.test(parse), 'suffix match');
check('KK3.4 label attached AFTER the `file:line` token', /lines\s*\?\?\s*['"`]\$\{NOTE\}/.test(ledger) || /path\}\$\{lines/.test(ledger) || /\$\{lines[^}]*\}\$\{NOTE\}/.test(ledger), 'NOTE after token');

// ---------- KK4: findings index marker + incomplete synthesis ----------
const idxEntry = read(path.join('peer', 'worker-findings-kb-index-entry.ts'));
const verifyRun = read(path.join('peer', 'finding-verify-run.ts'));
const nextSpec = read(path.join('peer', 'delegation-next-spec.ts'));
check('KK4.1 index marker comes from formatCheck(verify)', /formatCheck\(verify\)/.test(idxEntry), 'formatCheck used');
const peerDir = path.join(src, 'peer');
const legacy = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== '__tests__') walk(p); } else if (e.name.endsWith('.ts')) { if (fs.readFileSync(p, 'utf8').includes('findings not validated against workspace')) legacy.push(path.relative(src, p)); } } };
walk(peerDir);
check('KK4.2 legacy generic UNVERIFIED marker removed from peer/*.ts', legacy.length === 0, legacy.join(', ') || 'none');
check('KK4.3 NO-FINDINGS marker exists in formatCheck', /NO-FINDINGS/.test(verifyRun), 'NO-FINDINGS');
check('KK4.4 INCOMPLETE SYNTHESIS never verified', /INCOMPLETE SYNTHESIS/i.test(verifyRun) && /isUnstructuredFallback/.test(verifyRun), 'unstructured fallback');
check('KK4.5 nextSpecFor never spawns Verifier for INCOMPLETE SYNTHESIS',
  /INCOMPLETE_SYNTHESIS_PREFIX/.test(nextSpec), 'isVerifiableReply guard');

// ---------- KK11: test portability (blueprint L5831-L5841) ----------
// AC: `/tmp` -> `os.tmpdir()` (+ `if (ws)` guard in afterEach) in c-ingest/c-recall;
// `performance.now()` with a sane threshold (e.g. < 250ms) in fix-f + c-ingest.
const kk11Files = [
  '__tests__/sa4e-445-uat-part18-c-ingest.test.ts',
  '__tests__/sa4e-445-uat-part18-c-recall.test.ts',
  '__tests__/sa4e-445-uat-part18-fix-f-findings-ingest.test.ts',
];
for (const f of kk11Files) {
  const name = f.split('/').pop();
  const t = read(f);
  check(`KK11 ${name}: no hard-coded '/tmp'`, !/['"]\/tmp['"]/.test(t), 'no /tmp literal');
  check(`KK11 ${name}: uses os.tmpdir()`, /os\.tmpdir\(\)|tmpdir\(\)/.test(t), 'os.tmpdir');
  const th = [...t.matchAll(/toBeLessThan\((\d+(?:\.\d+)?)\)/g)].map((m) => Number(m[1]));
  const badTh = th.filter((v) => v < 250);
  check(`KK11 ${name}: timing threshold >= 250ms (found ${JSON.stringify(th)})`, badTh.length === 0, 'thresholds sane');
  const usesPerf = /performance\.now\(\)/.test(t);
  const hasTiming = th.length > 0;
  check(`KK11 ${name}: performance.now() used${hasTiming ? ' (has timing assertion)' : ' (no timing assertion)'}`, !hasTiming || usesPerf, 'performance.now');
}
const cIngest = read('__tests__/sa4e-445-uat-part18-c-ingest.test.ts');
const cRecall = read('__tests__/sa4e-445-uat-part18-c-recall.test.ts');
check('KK11 c-ingest: afterEach guards the ws handle', /if\s*\(\s*ws\s*\)/.test(cIngest), 'if (ws) guard');
check('KK11 c-recall: afterEach guards the ws handle', /if\s*\(\s*ws\s*\)/.test(cRecall), 'if (ws) guard');

// ---------- KK2 regression: the BB3 test must be re-baselined to the 3-turn contract ----------
const bb3 = read('__tests__/sa4e-445-uat-bb3-bb4.test.ts');
check('KK2.7 BB3 test expects 3 prompt turns (2 caps + 1 final report turn)', /toBe\(3\)/.test(bb3), 'counter.n === 3');
check('KK2.8 BB3 test still asserts the real report + done outcome',
  /toContain\(['"]Báo cáo điều phối['"]\)/.test(bb3) && /kind\)\.toBe\(['"]done['"]\)/.test(bb3), 'report + done kept');

// ---------- report ----------
let fail = 0;
for (const c of checks) {
  if (!c.ok) fail++;
  console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.id}  -- ${c.detail}`);
}
console.log(`--- AC checks: ${checks.length}, failed: ${fail} ---`);
process.exit(fail === 0 ? 0 : 1);
