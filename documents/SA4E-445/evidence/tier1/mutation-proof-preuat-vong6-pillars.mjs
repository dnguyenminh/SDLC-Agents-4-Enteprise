// SA4E-445 — VÒNG 6 — MUTATION PROOF của 5 TRỤ CỘT đã CHỐT (1, 2, 3, 4, 5).
//
// MỤC ĐÍCH (bằng CHỨNG CỨ, không bằng lý thuyết): mỗi trụ cột được revert TẠM
// ⇒ regression test của nó phải ĐỎ. Một test XANH khi fix bị revert là một
// test RỖNG (false pass) ⇒ trụ cột CHƯA được chứng minh.
//
// 5 TRỤ CỘT / 15 MUTATION:
//   1. TRỤ CỘT 1 — ngân sách eviction CHAT tách khỏi ngưỡng mem_search:
//      M1a STEP 2 dùng lại `safe`; M1b cap tier 16K 8.500 → 5.500;
//   2. TRỤ CỘT 2 — covered (subset) re-read KHÔNG giết worker:
//      M2a `MAX_COVERED_READS` 3 → 1; M2b bộ đếm session-scoped luôn trả 1;
//   3. TRỤ CỘT 3 — prompt SLIM của coordinator 16K (preamble + 5 invariants):
//      M3a mất slim prompt ở `create-host-context.ts`; M3b mất custom preamble
//      ở `host-resources.ts`; M3c prompt phình > 1.800 chars (mất size guard);
//      M3d mất cap `project_context`; M3e guard key `phase` (no-op live path);
//   4. TRỤ CỘT 4 — cứu report raw `<tool_call>`:
//      M4a xoá câu "NEVER emit <tool_call>…"; M4b bỏ lời gọi `runFormatRepair`;
//   5. TRỤ CỘT 5 — 3 lỗi P0 (+ bản vá WP5):
//      M5a P0-1 nhánh tool-call của report channel; M5b P0-2 reasoning OFF từ cap #1;
//      M5c P0-3 rename retry của evidence ledger; M5d banner đồng bộ 2 kênh.
//
// AN TOÀN: file gốc được đọc + băm SHA-256; anchor phải khớp ĐÚNG 1 lần (0 hoặc
// >1 ⇒ `SKIP` + fail-loud, KHÔNG tính PROVEN); file được restore BYTE-EXACT trong
// `finally`; bảng verify cuối in SHA trước/sau của MỌI file đã mutate.
// THỦ VỆ CHỐNG "XANH GIẢ": một suite KHÔNG TỒN TẠI ⇒ `SKIP` (KHÔNG tính PROVEN) —
// nếu không, vitest exit≠0 vì "no test files" sẽ bị nhầm là bằng chứng đỏ.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..', '..', '..');
const EXT = join(REPO, 'extension');
const LOG = join(HERE, 'mutation-proof-preuat-vong6-pillars.log');

/** The SHA-256 before the FIRST mutation of each file (the residue proof). */
const BEFORE = new Map();

/** Print a line to the console AND to the log file. */
function emit(line) {
  console.log(line);
  appendFileSync(LOG, `${line}\n`, 'utf8');
}

/** The SHA-256 of a file (the byte-exact proof of the restore). */
function sha(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex').toUpperCase();
}

/** Run vitest for the given suites; returns the exit code + the output. */
function vitest(relTests) {
  const bin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const r = spawnSync(bin, ['vitest', 'run', '--config', 'vitest.config.ts', ...relTests], {
    cwd: EXT, encoding: 'utf8', shell: true, timeout: 600000,
  });
  return {
    code: r.status ?? -1,
    out: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? `ERR:${r.error.message}` : ''}`,
  };
}

/** Apply the pairs; null when an anchor is NOT unique (fail-loud). */
function applyPairs(original, pairs, label) {
  let mutated = original;
  for (const [from, to] of pairs) {
    const hits = mutated.split(from).length - 1;
    if (hits !== 1) {
      emit(`SKIP ${label}: anchor found ${hits}x (expected 1): ${from.slice(0, 60)}`);
      return null;
    }
    mutated = mutated.replace(from, to);
  }
  return mutated;
}

/** Apply a mutation, run the test, restore the original (byte-exact). */
function mutate(label, file, pairs, relTest) {
  const missing = relTest.filter((f) => !existsSync(join(EXT, f)));
  if (missing.length > 0) {
    emit(`SKIP ${label}: test file missing (${missing.join(', ')}) — a missing suite is NOT a red proof`);
    return false;
  }
  const abs = join(REPO, file);
  const original = readFileSync(abs, 'utf8');
  const before = sha(abs);
  if (!BEFORE.has(file)) BEFORE.set(file, before);
  const mutated = applyPairs(original, pairs, label);
  if (mutated === null) return false;
  writeFileSync(abs, mutated, 'utf8');
  let r;
  try { r = vitest(relTest); } finally { writeFileSync(abs, original, 'utf8'); }
  const failed = r.code !== 0;
  const summary = (r.out.match(/Tests\s+.*/) || [''])[0].trim().replace(/\s+/g, ' ');
  const after = sha(abs);
  emit(`${failed ? 'PROVEN' : 'NOT-PROVEN'} | ${label} | exit=${r.code} | ${summary} | restored=${before === after}`);
  return failed && before === after;
}

/** Print the residue table (the SHA before == the SHA after). */
function verifyResidue() {
  let ok = true;
  for (const [file, before] of BEFORE) {
    const after = sha(join(REPO, file));
    const good = before === after;
    if (!good) ok = false;
    emit(`${good ? 'OK  ' : 'FAIL'} | ${file} | before=${before} | after=${after}`);
  }
  return ok;
}

/** The test path of a suite (relative to extension/). */
const t = (name) => `src/pi-workflow/__tests__/${name}`;

/** The regression suites of the round-6 pillars. */
const T1 = [t('sa4e-445-uat-round6-pillar1-chat-budget.test.ts')];
const T2 = [t('sa4e-445-uat-round6-pillar2-covered-read.test.ts'), t('sa4e-445-uat-round6-pillar2-covered-read-a2.test.ts')];
const T3A = [t('sa4e-445-uat-round6-pillar3-coordinator-prompt.test.ts')];
const T3B = [t('sa4e-445-uat-round6-pillar3-coordinator-prompt-a2.test.ts')];
const T3C = [t('sa4e-445-uat-round6-pillar3-coordinator-prompt-a3.test.ts')];
const T3D = [t('sa4e-445-uat-round6-pillar3-coordinator-prompt-a4.test.ts')];
const T3 = [...T3A, ...T3B];
const T4 = [t('sa4e-445-uat-round6-pillar4-format-repair.test.ts')];
const T5A = [t('sa4e-445-uat-round6-pillar5-report-ledger.test.ts'), t('sa4e-445-uat-round6-pillar5-report-ledger-a3.test.ts')];
const T5B = [t('sa4e-445-uat-round6-pillar5-report-ledger.test.ts')];
const T5C = [t('sa4e-445-uat-round6-pillar5-report-ledger-a.test.ts')];
const T5D = [t('sa4e-445-uat-round6-pillar5-report-ledger-a3.test.ts'), t('turn-guards.test.ts'), t('turn-pump-post-trip.test.ts')];

/** The 13 mutations (label | file | pairs | the suites that must go RED). */
const MUTATIONS = [
  ['M1a chat budget: STEP 2 uses the mem threshold (`safe`) again',
    'extension/src/pi-workflow/session-host/session-eviction-budget.ts',
    [[`  const eviction = performEviction(messages, opts, chatEvictionBudgetTokens(opts), memToolCallIds(messages));`,
      `  const eviction = performEviction(messages, opts, safe, memToolCallIds(messages));`]], T1],
  ['M1b chat budget: the 16K chat cap is 5.500 again (not 8.500)',
    'extension/src/pi-workflow/session-host/session-eviction-budget.ts',
    [[`export const WORKER_16K_CHAT_BUDGET_CAP = 8500;`, `export const WORKER_16K_CHAT_BUDGET_CAP = 5500;`]], T1],
  ['M2a covered read: the 1st covered re-read trips the guard again',
    'extension/src/pi-workflow/session-host/repetitive-guard-reads.ts',
    [[`export const MAX_COVERED_READS = 3;`, `export const MAX_COVERED_READS = 1;`]], T2],
  ['M2b covered read: the session-scoped counter never grows (always 1)',
    'extension/src/pi-workflow/session-host/repetitive-guard-covered-tracker.ts',
    [[`  const seen = (counts.get(key) ?? 0) + 1;`, `  const seen = 1;`]], T2],
  ['M3a slim prompt: the 16K coordinator gets the FULL workspace prompt again',
    'extension/src/pi-workflow/session-host/create-host-context.ts',
    [[`      ? buildSmallTierCoordinatorPrompt(opts.workspaceRoot, opts.role)`,
      `      ? resolveWorkspacePrompt({ ...opts, personaBody: tierPersona })`]], T3],
  ['M3b preamble: the 16K coordinator has NO custom preamble again',
    'extension/src/pi-workflow/session-host/host-resources.ts',
    [[`  if (isSmallTierCoordinator(p.opts, p.tierSmall)) return COORDINATOR_16K_PREAMBLE;`,
      `  if (isSmallTierCoordinator(p.opts, p.tierSmall)) return undefined;`]], T3B],
  ['M3c slim prompt: the prompt bloats over 1.800 chars (the size guard)',
    'extension/src/pi-workflow/peer/small-tier-coordinator-prompt.ts',
    [[`    '[KB ON-DEMAND] Do NOT carry manuals in memory. When the user asks for a Jira transition, a DOCX/Draw.io attachment, a release checklist or a document phase (BRD / FSD / TDD / STP / TEST-REPORT / UG / DPG), call mem_search to load the matching checklist FIRST, then follow it.',`,
      `    '[KB ON-DEMAND] Do NOT carry manuals in memory. When the user asks for a Jira transition, a DOCX/Draw.io attachment, a release checklist or a document phase (BRD / FSD / TDD / STP / TEST-REPORT / UG / DPG), call mem_search to load the matching checklist FIRST, then follow it.' + ' ' + 'X'.repeat(2000),`]], T3A],
  ['M3d project_context: the 16K coordinator does NOT cap its project_context again',
    'extension/src/pi-workflow/session-host/host-resources.ts',
    [[`  const coordinatorCapped = applyCoordinatorProjectContextCap(capped, p);`,
      `  const coordinatorCapped = capped;`]], T3C],
  ['M3e guard: the slim prompt keys on `phase` again (the live-path NO-OP bug)',
    'extension/src/pi-workflow/peer/small-tier-coordinator-prompt.ts',
    [[`  if (ctx.phaseScoped === true) return false;`, `  if (ctx.phase) return false;`]], T3D],
  ['M4a forced prompt: the "NEVER emit <tool_call>" clause is gone',
    'extension/src/pi-workflow/peer/worker-thinking-cap.ts',
    [[`  'NEVER emit <tool_call> or XML tags — output plain markdown text ONLY.';`,
      `  'Output the final report as plain text.';`]], T4],
  ['M4b forced turn: the ONE-SHOT format-repair turn never runs',
    'extension/src/pi-workflow/peer/worker-forced-turn.ts',
    [[`  await runFormatRepair(host, state, opts, onToolEvent, sessionCtx);`, `  await Promise.resolve();`]], T4],
  ['M5a P0-1 report channel: the pre-tool narration is the report again',
    'extension/src/pi-workflow/session-host/coordinator-report-channel.ts',
    [[`  if ((calls?.length ?? 0) > 0) {`, `  if (false && (calls?.length ?? 0) > 0) {`]], T5A],
  ['M5b P0-2 coordinator: the reasoning stays ON after the thinking cap #1',
    'extension/src/pi-workflow/pi-workflow-adapter/stream-loop-continuation.ts',
    [[`  if (signal.abortOnCap === false || signal.loopReason === 'thinking_budget_exceeded') {`,
      `  if (signal.abortOnCap === false) {`]], T5B],
  ['M5c P0-3 ledger: the rename is not retried on a Windows file lock',
    'extension/src/pi-workflow/peer/evidence-ledger.ts',
    [[`    renameWithRetry(tmp, target, payload);`, `    fs.renameSync(tmp, target);`]], T5C],
  ['M5d WP5 banner: the trip banner is not synced to the post-tool channel',
    'extension/src/pi-workflow/session-host/turn-pump-session.ts',
    [[`  collector.finalStepText = (collector.finalStepText ?? '') + (collector.finalStepText ? '\\n\\n' : '') + banner;`, ``]], T5D],
];

writeFileSync(LOG, '', 'utf8');
emit(`=== SA4E-445 round-6 mutation proof (pillars 1, 2, 3, 4, 5) — ${MUTATIONS.length} mutations ===`);
const results = MUTATIONS.map(([label, file, pairs, tests]) => mutate(label, file, pairs, tests));
const proven = results.filter(Boolean).length;
const clean = verifyResidue();
emit(`--- residue verify: ${clean ? 'CLEAN (0 residue)' : 'FAILED (residue left)'} ---`);
emit(`--- round-6 mutation proof (pillars 1,2,3,4,5): ${proven}/${results.length} PROVEN ---`);
process.exit(proven === results.length && clean ? 0 : 1);
