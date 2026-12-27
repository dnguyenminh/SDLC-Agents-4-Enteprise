// SA4E-454 Đợt 2 (Milestone 1) — MUTATION PROOF (the runner).
//
// WHAT IS PROVED (8 mutations, one per production rule of the Đợt 1+2 fixes):
//   M1  shouldAskStrategy >16384 intent gate (reverted ⇒ always ask above 16K)
//   M2  scopeSplitThresholdForWindow 32K tier (35 ⇒ 30)
//   M3  mem-budget-compactor HARD drop pass removed (back to the sliding share)
//   M4  evidence-compactor tier hysteresis >16K (0.8/0.5 ⇒ always small tier)
//   M5  synthesis tool_call repeat guard >2 (terminate disabled)
//   M6  429 cooldown same-model retries (MAX_429_RETRIES 2 ⇒ 0)
//   M7  chat-pipeline terminal engine events no longer clear the spinner
//   M8  skeleton hard cap ≥65537 tier reverted 48_000 CHARS ⇒ 192_000 (review P0 #1:
//       spec RFC dòng 80/141 đơn vị là CHARS, không phải tokens)
//
// THE DISCIPLINE (the template mutation-proof-sa4e-451.mjs):
//   1. the CONTROL (unmutated) run MUST be green — otherwise NOT credited;
//   2. the MUTATED run MUST go red AND the failure MUST name the target AC;
//   3. the file is restored BYTE-EXACT (SHA-256 before == after);
//   4. the residue table at the end MUST be CLEAN (0 residue).
//
// THE RUNS: `node node_modules/vitest/vitest.mjs` (NOT `npx`), cwd = `extension/`,
// `--retry=0` (a warm-cache retry would MASK a failure), the target files only.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..', '..');
const EXT = join(REPO, 'extension');
const ENTRY = join(REPO, 'node_modules', 'vitest', 'vitest.mjs');
const LOG = join(HERE, 'mutation-proof-m1.log');
const TMP = join(tmpdir(), 'sa4e-454-m1-mutation');

const MUTATIONS = [
  {
    id: 'M1',
    what: 'shouldAskStrategy: the >16384 intent gate reverted (always ask above the small tier)',
    ac: 'ABOVE the cliff',
    file: 'extension/src/pi-workflow/peer/strategy-decider.ts',
    targets: ['src/pi-workflow/peer/__tests__/strategy-decider-harness-modes.test.ts'],
    edits: [
      ["  return needsDelegationCheck(opts.task ?? '');", "  return true; // MUTANT: >16K gate reverted"],
    ],
  },
  {
    id: 'M2',
    what: 'scopeSplitThresholdForWindow: the 32K tier value 35 reverted to 30',
    ac: '32768 ⇒ 32K tier',
    file: 'extension/src/pi-workflow/session-host/window-scaling-policy.ts',
    targets: ['src/pi-workflow/session-host/__tests__/window-scaling-policy.test.ts'],
    edits: [
      ['  if (n <= TIER_32K) return 35;', '  if (n <= TIER_32K) return 30; // MUTANT: 32K tier = 16K value'],
    ],
  },
  {
    id: 'M3',
    what: 'mem-budget-compactor: the SHAPE pass reverted to a sliding share (maxChars = 0 — entries lose ID/title/path)',
    ac: 'ONLY the mem is compacted',
    file: 'extension/src/pi-workflow/transcript-compaction/mem-budget-compactor.ts',
    targets: [
      'src/pi-workflow/__tests__/sa4e-445-uat-vong25-ac-check-m5.test.ts',
      'src/pi-workflow/__tests__/sa4e-445-uat-vong25-replay-mem-budget-order.test.ts',
    ],
    edits: [
      [
        '    maxChars: raw.length, offloadNote: noteOf(raw, toolCallId, opts),',
        '    maxChars: 0, offloadNote: noteOf(raw, toolCallId, opts), // MUTANT: sliding share to zero',
      ],
    ],
  },
  {
    id: 'M4',
    what: 'evidence-compactor: the >16K hysteresis (0.8/0.5) reverted to the small tier for every window',
    ac: '75%..80% band',
    file: 'extension/src/pi-workflow/transcript-compaction/evidence-compactor.ts',
    targets: ['src/pi-workflow/__tests__/sa4e-454-1d2-evidence-tier-failsafe.test.ts'],
    edits: [
      [
        "  const small = typeof nCtx !== 'number' || !Number.isFinite(nCtx) || nCtx <= 16384;",
        '  const small = true; // MUTANT: every window uses the small-tier hysteresis',
      ],
    ],
  },
  {
    id: 'M5',
    what: 'session-tool-lock: the >2 consecutive-blocks terminate guard disabled (>99)',
    ac: 'Hard Guardrail #1',
    file: 'extension/src/pi-workflow/session-host/session-tool-lock.ts',
    targets: ['src/pi-workflow/session-host/__tests__/sa4e-454-1bd-highwindow-lock.test.ts'],
    edits: [
      [
        '  const terminate = state.consecutiveBlocks > MAX_CONSECUTIVE_LOCKED_CALLS;',
        '  const terminate = state.consecutiveBlocks > 99; // MUTANT: terminate guard disabled',
      ],
    ],
  },
  {
    id: 'M6',
    what: 'adapter-session-429: MAX_429_RETRIES 2 ⇒ 0 (no same-model 429 cooldown retry)',
    ac: 'emits the retry event, waits 30s, retries',
    file: 'extension/src/pi-workflow/pi-workflow-adapter/adapter-session-429.ts',
    targets: ['src/pi-workflow/pi-workflow-adapter/__tests__/sa4e-454-1d2-429-handler.test.ts'],
    edits: [
      ['export const MAX_429_RETRIES = 2;', 'export const MAX_429_RETRIES = 0; // MUTANT: no 429 retry'],
    ],
  },
  {
    id: 'M7',
    what: 'chat-pipeline: a terminal engine event keeps the spinner stuck (setWorking(true))',
    ac: 'setWorking(false), never re-activates',
    file: 'extension/webview-assets/chat/chat-pipeline.js',
    targets: ['src/chat-panel/__tests__/sa4e-454-1d3-terminal-retry.test.ts'],
    edits: [
      [
        '    if (msg.event && TERMINAL_ENGINE_EVENTS[msg.event]) { S.setWorking(false); return; }',
        '    if (msg.event && TERMINAL_ENGINE_EVENTS[msg.event]) { S.setWorking(true); return; } // MUTANT: spinner stuck',
      ],
    ],
  },
  {
    id: 'M8',
    what: 'skeleton-hard-cap: the ≥65537 tier reverted 48_000 chars ⇒ 192_000 (spec: CHARS, not tokens)',
    ac: '48_000 chars',
    file: 'extension/src/pi-workflow/skeleton/skeleton-hard-cap.ts',
    targets: ['src/pi-workflow/skeleton/__tests__/skeleton-hard-cap.test.ts'],
    edits: [
      [
        '{ maxNCtx: Number.MAX_SAFE_INTEGER, chars: 48_000 },',
        '{ maxNCtx: Number.MAX_SAFE_INTEGER, chars: 192_000 }, // MUTANT: 48K chars reverted to 192K',
      ],
    ],
  },
];

// Optional single-mutation run: `node mutation-proof-m1.mjs M3`.
const ONLY = process.argv[2] ?? null;
const RUNS = ONLY ? MUTATIONS.filter((m) => m.id === ONLY) : MUTATIONS;
const TICKET_SOURCES = [...new Set(RUNS.map((m) => m.file))];

/** The SHA-256 of a file (the byte-exact proof of the restore). */
export function sha(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex').toUpperCase();
}

/** Apply the edits of a mutation; null when an anchor is NOT unique (fail-loud). */
export function applyMutation(original, edits) {
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  let out = original;
  for (const [from0, to0] of edits) {
    const from = from0.replace(/\n/g, eol);
    const to = to0.replace(/\n/g, eol);
    if (out.split(from).length - 1 !== 1) return null;
    out = out.replace(from, to);
  }
  return out;
}

/** The target files' outcome in the JSON report (one entry per vitest project). */
export function parseTarget(jsonPath, targets) {
  let report = {};
  try { report = JSON.parse(readFileSync(jsonPath, 'utf8')); } catch { report = {}; }
  const entries = (report.testResults ?? [])
    .filter((t) => targets.some((rel) => String(t.name).replace(/\\/g, '/').endsWith(rel)));
  const assertions = entries.flatMap((t) => t.assertionResults ?? []);
  const failed = assertions.filter((a) => a.status === 'failed');
  return { entries: entries.length, total: assertions.length, failed: failed.length, names: failed.map((a) => a.title) };
}

/** Run the target suites (the real vitest binary, cwd = extension). */
export function runTarget(jsonPath, targets) {
  const args = ['run', '--retry=0', '--reporter=default', '--reporter=json', `--outputFile=${jsonPath}`, ...targets];
  const r = spawnSync(process.execPath, [ENTRY, ...args], {
    cwd: EXT, encoding: 'utf8', shell: false, timeout: 900000, maxBuffer: 64 * 1024 * 1024,
  });
  return { code: r.status ?? -1, ...parseTarget(jsonPath, targets) };
}

/** Prepare ONE mutation (the file + the original bytes + the mutated text). */
export function prepare(m) {
  const file = join(REPO, m.file);
  const original = readFileSync(file, 'utf8');
  const mutated = applyMutation(original, m.edits);
  if (mutated === null) return null;
  return { file, original, mutated, before: sha(file) };
}

/** The CONTROL run (the unmutated suite MUST be green). */
export function controlRun(m, emit) {
  const control = runTarget(join(TMP, `${m.id}-control.json`), m.targets);
  const ok = control.entries > 0 && control.failed === 0;
  emit(`${m.id} | CONTROL(unmutated)=${ok ? 'PASS' : 'FAIL'} | tests=${control.total} | failed=${control.failed} | exit=${control.code}`);
  return ok;
}

/** The MUTATED run (the suite MUST go red AND name the target AC). */
export function mutatedRun(m, prep, emit) {
  writeFileSync(prep.file, prep.mutated, 'utf8');
  let after;
  try { after = runTarget(join(TMP, `${m.id}-mutated.json`), m.targets); }
  finally { writeFileSync(prep.file, prep.original, 'utf8'); }
  const named = after.names.some((n) => n.includes(m.ac));
  const clean = sha(prep.file) === prep.before;
  emit(`${m.id} | MUTATED=${after.failed > 0 ? 'KILLED(expected)' : 'SURVIVED(NOT-PROVEN)'} | targetAC=${m.ac} | failed=${after.failed} | named=${named ? 'yes' : 'no'} | failedTests=${after.names.join(' ; ') || 'none'} | exit=${after.code}`);
  emit(`${m.id} | RESTORED=${clean ? 'byte-exact' : 'BROKEN'} | ${m.file} | before=${prep.before} | after=${sha(prep.file)}`);
  return { detected: after.failed > 0 && named, clean };
}

/** Run ONE mutation (control → mutate → mutated → restore). */
export function runOne(m, emit) {
  const prep = prepare(m);
  if (!prep) {
    emit(`${m.id} | SKIP: an anchor matched 0 or >1 times — a non-unique anchor is NOT a proof`);
    return false;
  }
  const controlOk = controlRun(m, emit);
  const after = mutatedRun(m, prep, emit);
  return controlOk && after.detected && after.clean;
}

/** The header of the proof log (the run conditions). */
export function emitHeader(emit) {
  emit(`=== SA4E-454 Đợt 2 (Milestone 1) mutation proof — ${RUNS.length} mutation(s) ===`);
  for (const m of RUNS) {
    emit(`--- ${m.id}: ${m.what} | targets: ${m.targets.join(', ')} | AC="${m.ac}" ---`);
  }
  emit('--- the runs: node node_modules/vitest/vitest.mjs run --retry=0 (cwd=extension) ---');
  emit('--- the verdict is TARGET-SCOPED: the failed test must NAME the target AC ---');
  emit('--- source SHA-256 (before): ---');
  for (const f of TICKET_SOURCES) emit(`--- source SHA-256 (before): ${f}=${sha(join(REPO, f))} ---`);
}

/** Run the whole proof; returns the exit code (0 = PROVEN + CLEAN). */
function main() {
  const emit = (line) => { console.log(line); appendFileSync(LOG, `${line}\n`, 'utf8'); };
  writeFileSync(LOG, '', 'utf8');
  mkdirSync(TMP, { recursive: true });
  emitHeader(emit);
  const before = new Map(TICKET_SOURCES.map((f) => [f, sha(join(REPO, f))]));
  let proven = 0;
  for (const m of RUNS) {
    emit(`--- ${m.id} | ${m.what} | targetAC=${m.ac} ---`);
    if (runOne(m, emit)) { proven += 1; emit(`${m.id} | PROVEN (KILLED)`); }
    else emit(`${m.id} | NOT-PROVEN`);
  }
  const clean = TICKET_SOURCES.every((f) => sha(join(REPO, f)) === before.get(f));
  emit(`${proven}/${RUNS.length} KILLED`);
  emit('--- residue verify (every mutated source) ---');
  for (const f of TICKET_SOURCES) emit(`--- residue: ${f}=${sha(join(REPO, f))} ---`);
  emit(`--- residue verify: ${clean ? 'CLEAN (0 residue)' : 'FAILED (residue left)'} ---`);
  emit(`EXITCODE=${proven === RUNS.length && clean ? 0 : 1}`);
  return proven === RUNS.length && clean ? 0 : 1;
}

process.exit(main());
