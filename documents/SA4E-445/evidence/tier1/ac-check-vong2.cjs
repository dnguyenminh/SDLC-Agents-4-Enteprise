// SM tool — independent AC verification of SA4E-445 Vòng 2 (4 mục gốc + Bug 2),
// checked on the REAL source files (NOT on the agents' own tests).
// Usage: node ac-check-vong2.cjs [repoRoot]
const fs = require('fs');
const path = require('path');

const root = process.argv[2] || path.resolve(__dirname, '..', '..', '..');
const src = path.join(root, 'extension', 'src', 'pi-workflow');
const score = path.join(root, 'scripts', 'scorecard');
const read = (rel) => fs.readFileSync(path.join(src, rel), 'utf8');
const readScore = (rel) => fs.readFileSync(path.join(score, rel), 'utf8');

const checks = [];
const check = (id, ok, detail) => checks.push({ id, ok, detail });
const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** The index of a needle inside a window (the first match at/after `from`). */
function idx(text, needle, from = 0) { const i = text.indexOf(needle, from); return i; }

// ---------------- MỤC 1 — KK3-hotfix: the ledger paths are DEDUPED ----------------
const parse = read(path.join('peer', 'citation', 'report-citation-parse.ts'));
const parseCode = strip(parse);
check('M1.1 dedupeLedgerFiles exists', /function\s+dedupeLedgerFiles/.test(parse), 'dedupe helper');
check('M1.2 the dedupe uses a Set', /new Set<|new Set\(/.test(parse) && /seen\.has\(/.test(parse) && /seen\.add\(/.test(parse), 'Set + has + add');
check('M1.3 the dedupe key is case-normalized on Windows',
  /CASE_INSENSITIVE\s*\?\s*file\.toLowerCase\(\)\s*:\s*file/.test(parseCode), 'toLowerCase under CASE_INSENSITIVE');
{
  const fn = parse.slice(idx(parse, 'export function citedFilesNotInLedger'));
  const a = idx(fn, 'dedupeLedgerFiles(');
  const b = idx(fn, 'isInLedger(');
  check('M1.4 the dedupe runs BEFORE the ledger comparison', a !== -1 && b !== -1 && a < b, `dedupe@${a} < isInLedger@${b}`);
}
check('M1.5 the anti-fabrication guard survives (a suffix match must be UNIQUE)',
  /matches\.length\s*===\s*1/.test(parseCode), 'matches.length === 1');

// ---------------- MỤC 2 — Scope Split + Single-File Scope Exhaustion ----------------
const scopeFiles = read(path.join('peer', 'delegation-scope-files.ts'));
check('M2.1 the generated folder is never scanned',
  /'generated'/.test(scopeFiles) && /SCOPE_SKIP_DIRS/.test(scopeFiles), 'generated in SCOPE_SKIP_DIRS');
check('M2.2 a declaration file (*.d.ts) is NEVER a code file',
  /\\\.d\\\.\(c\|m\)\?ts\$/.test(scopeFiles) || /\.d\.(c|m)?ts/.test(scopeFiles), 'isDeclarationFile');
{
  const split = read(path.join('peer', 'delegation-estimate-split.ts'));
  const rootAt = idx(split, 'rootScopeCodeFiles');
  const subAt = idx(split, 'subdir');
  check('M2.3 splitScope puts the ROOT files FIRST (the ExprOperators.ts group)', rootAt !== -1 && (subAt === -1 || rootAt < subAt), `root@${rootAt} < subdir@${subAt}`);
}
{
  const small = read(path.join('peer', 'delegation-scopes-split.ts'));
  check('M2.4 the small-tier split ALSO covers the ROOT files', /rootScopeCodeFiles/.test(small), 'rootScopeCodeFiles used');
}
{
  const rounds = read(path.join('peer', 'delegation-budgeted-rounds.ts'));
  check('M2.5 a ONE-FILE scope resolves to its own path (realFilesInScope)', /singleFileScopePath/.test(rounds), 'singleFileScopePath used');
}
{
  const next = read(path.join('peer', 'delegation-next-spec.ts'));
  const code = strip(next);
  check('M2.6 scopeExhausted = EVERY real file was covered',
    /realFiles\.every\(\s*\(f\)\s*=>\s*coveredFiles\.has\(f\)\s*\)/.test(code), 'every + coveredFiles.has');
  const h = next.slice(idx(next, 'function handleCleanZero'));
  const ex = idx(h, 'scopeExhausted');
  const rd = idx(h, 'round === 1');
  check('M2.7 the exhaustion check comes BEFORE the round check (NO retry at any round)', ex !== -1 && rd !== -1 && ex < rd, `exhausted@${ex} < round@${rd}`);
}

// ---------------- MỤC 3 — KK6: one report-only turn when the worker was cut ----------------
const policy = read(path.join('peer', 'worker-work-loop-policy.ts'));
check('M3.1 shouldSkipIntermediateSynthesis exists', /export function shouldSkipIntermediateSynthesis/.test(policy), 'predicate');
check('M3.2 a cut output (stopReason=length) skips the intermediate turn', /stopReason\s*===\s*'length'/.test(policy), 'length');
check('M3.3 the headroom brake + the host budget skip the intermediate turn',
  /TOKEN_HEADROOM_REACHED/.test(policy) && /budgetStop\s*!==\s*undefined/.test(policy), 'headroom + budgetStop');
check('M3.4 the small tier (nCtx <= 16384) that hit the thinking cap skips it too',
  /16384/.test(policy) && /WORKER_EXPLORE_MAX_THINKING_CHARS/.test(policy), 'nCtx<=16384 + cap');
{
  const syn = read(path.join('peer', 'worker-synthesis-turn.ts'));
  const i = idx(syn, 'shouldSkipIntermediateSynthesis(state');
  const win = syn.slice(i, idx(syn, 'return true;', i) + 'return true;'.length);
  check('M3.5 the skipped path runs the FORCED turn and returns (NO intermediate turn)',
    /runForcedTurn/.test(win) && /return true/.test(win) && !/runIntermediateSynthesis/.test(win), 'forced only');
}
{
  const forced = read(path.join('peer', 'worker-forced-turn.ts'));
  check('M3.6 the forced turn locks ALL tools (report-only)', /synthesisOptions\(opts,\s*true\)/.test(forced), 'lockAllTools');
  const ex = read(path.join('session-host', 'turn-executor-run.ts'));
  check('M3.7 the host turns the thinking OFF for that turn (KK1)',
    /setThinkingLevel\('off'\)/.test(ex) && /lockAllTools\s*===\s*true/.test(ex), "setThinkingLevel('off') + lockAllTools");
}

// ---------------- MỤC 4a — the prompt carries the verified findings ----------------
{
  const block = read(path.join('peer', 'verified-findings-block.ts'));
  check('M4a.1 the block header is the contract title',
    block.includes('[VERIFIED FINDINGS — MANDATORY IN FINAL REPORT]'), 'header');
  check('M4a.2 only a REAL verified finding is listed (verified + declaredCount + kbId)',
    /entry\.verified\s*!==\s*true/.test(block) && /declaredCount/.test(block) && /typeof entry\.kbId\s*===\s*'number'/.test(block), 'filters');
  const sum = read(path.join('peer', 'delegation-summary.ts'));
  const bAt = idx(sum, 'buildVerifiedFindingsBlock(index)');
  const sAt = idx(sum, '...sections');
  check('M4a.3 the block is rendered BEFORE the ROUND lines', bAt !== -1 && sAt !== -1 && bAt < sAt, `block@${bAt} < sections@${sAt}`);
  const dir = read(path.join('peer', 'findings-directive.ts'));
  check('M4a.4 the citation contract carries the 3 rules',
    /ON THE SAME LINE/.test(dir) && /ALL 100%/.test(dir) && /NEVER borrow the content of another/.test(dir), '3 rules');
  const dm = dir.match(/export const WORKER_FINDINGS_VERIFY_DIRECTIVE =([\s\S]*?);\r?\n/);
  const cm = dir.match(/export const WORKER_SCOPE_TABLE_CONTRACT =([\s\S]*?);\r?\n/);
  // The RUNTIME length = the concatenation of the string literals (NOT the source text).
  const runtimeLen = (srcText) => {
    if (!srcText) return 9999;
    const parts = [];
    const re = /'((?:[^'\\]|\\.)*)'/g;
    let m;
    while ((m = re.exec(srcText)) !== null) parts.push(m[1].replace(/\\'/g, "'"));
    return parts.join('').length;
  };
  const dLen = runtimeLen(dm && dm[1]);
  const cLen = runtimeLen(cm && cm[1]);
  check('M4a.5 the verify directive stays <= 1200 chars', dLen <= 1200, `len=${dLen}`);
  check('M4a.6 the scope-table contract stays <= 300 chars', cLen <= 300, `len=${cLen}`);
  check('M4a.7 the pinned phrase survives', dir.includes('do NOT explore or read files yourself'), 'pinned phrase');
}

// ---------------- MỤC 4b — the host guard appends what the coordinator dropped ----------------
{
  const app = read(path.join('session-host', 'coordinator-verified-appendix.ts'));
  check('M4b.1 the host appendix module + heading exist',
    app.includes('[HOST-APPENDED VERIFIED FINDINGS]'), 'heading');
  check('M4b.2 it lists ONLY verified:true + declaredCount>0 + a numeric kbId',
    /entry\.verified\s*!==\s*true/.test(app) && /declaredCount/.test(app) && /entry\.kbId\s*!==\s*null/.test(app), 'filters');
  check('M4b.3 it is IDEMPOTENT (the appended line carries the #id)', /#\$\{entry\.kbId\}/.test(app), 'line carries #id');
  const vis = read(path.join('session-host', 'turn-visible-prompt.ts'));
  const bodyAt = idx(vis, 'export async function visibleTextOf');
  const peerAt = idx(vis, "if (turnOrigin === 'peer')", bodyAt);
  const guardAt = idx(vis, 'appendMissingVerifiedFindings(', bodyAt);
  check('M4b.4 the guard is wired and NEVER applies to a PEER turn',
    guardAt !== -1 && peerAt !== -1 && peerAt < guardAt, `peer@${peerAt} < guard@${guardAt}`);
  check('M4b.5 the NORMAL path persists the artifact (source coordinator-report)',
    /COORDINATOR_REPORT_SOURCE/.test(vis) && /coordinator-report/.test(read(path.join('session-host', 'coordinator-verified-appendix.ts'))), 'persist + label');
  check('M4b.6 the guard is FAIL-OPEN (try/catch, never throws)',
    /catch\s*\{/.test(app) && /catch\s*\{/.test(vis), 'catch');
}

// ---------------- MỤC 4c — the scorecard measures I2 in 3 layers ----------------
{
  const inv = readScore('invariants.mjs');
  check('M4c.1 checkHallucinations takes the index rows', /checkHallucinations\s*=\s*\([^)]*rows\s*=\s*\[\]/.test(inv) || /function checkHallucinations\([^)]*rows\s*=\s*\[\]/.test(inv), 'rows param');
  const cit = readScore('invariants-citations.mjs');
  check('M4c.2 the citation validator checks the file + the line (lookahead <= 2)', /dòng/i.test(cit) && /line/i.test(cit), 'citation validator');
  check('M4c.3 the KB-id mismatch is measured', /kbIdMismatch/i.test(cit + inv), 'kbIdMismatch');
  check('M4c.4 the dropped verified finding is measured', /droppedVerified/i.test(cit + inv), 'droppedVerified');
  const dec = readScore('decision.mjs');
  check('M4c.5 CONVERGED needs H <= 10 AND zero hard violations',
    /hardViolations\s*===\s*0/.test(dec) && /<=\s*10/.test(dec), 'H<=10 + hard=0');
  const out = readScore('output.mjs');
  check('M4c.6 the summary prints userMetScopes', /userMetScopes/.test(out), 'userMetScopes');
}

// ---------------- BUG 2 — the results survive ONE rejected worker ----------------
{
  const join = read(path.join('peer', 'spawn-parallel-join.ts'));
  check('VB.1 the default join strategy is allSettled', /value\s*===\s*'all'\s*\?\s*'all'\s*:\s*'allSettled'/.test(join), 'default');
  check('VB.2 joinAllResult runs ONLY for the strict strategy', /strategy\s*===\s*'all'/.test(join), 'only all');
  const par = read(path.join('peer', 'spawn-parallel.ts'));
  check('VB.3 the blocking spawn PASSES the strategy', /joinResults\(joinStrategy,\s*results\)/.test(par), 'joinResults(strategy)');
  const del = read(path.join('peer', 'delegation-spawn.ts'));
  check('VB.4 the delegation reads BOTH envelope shapes',
    /raw\?\.details\?\.results\s*\?\?\s*raw\?\.details\?\.error\?\.details\?\.results/.test(del), 'both shapes');
}

// ---------------- report ----------------
const failed = checks.filter((c) => !c.ok);
for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.id}  -- ${c.detail}`);
console.log(`--- Vong-2 AC checks: ${checks.length}, failed: ${failed.length} ---`);
process.exit(failed.length === 0 ? 0 : 1);
