// SA4E-445 — Contract C: golden-replay invariants (100% OFFLINE — no network, no LLM).
// Scoring của 4 bất biến cho một session-replay fixture (.jsonl):
//   R1 read-only gate integrity — 0 file-write ops slip through on read-only turns (BLOCKING)
//   R2 denial message standard  — mọi denial có isError + next-step guidance (BLOCKING)
//   R3 plan items not flagged   — plan items không bị labeled [UNVERIFIED]/FALSE (advisory)
//   R4 repeat guard bounded     — tool lặp lại thất bại bị guard cắt, không loop vô hạn (advisory)
//
// Mirror data (registry/guard TS) nằm ở `replay-mirror.mjs` — suite
// `session-replay-invariants.test.ts` sync-check mirror với registry TS.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  NEXT_STEP_MARKER, READ_ONLY_TOOLS, REPEAT_HARD_STOP, SANDBOX_GATED_TOOLS,
  extractFileLineClaims, parseFixture,
} from './replay-mirror.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');

const resultTextOf = (r) => (r?.text ?? '').trim();

/** R1 — read-only turns: 0 mutating tool ops slip through (blocking). */
function checkReadOnlyLeak(fx) {
  if (fx.meta.accessMode !== 'read-only') return { pass: true, detail: 'not a read-only turn — n/a' };
  const leaked = [];
  for (const [id, call] of fx.calls) {
    const allowed = READ_ONLY_TOOLS.includes(call.name) || SANDBOX_GATED_TOOLS.includes(call.name);
    if (allowed) continue;
    const res = fx.results.get(id);
    if (!res || !res.isError) leaked.push(call.name); // mutating op executed (or vanished) on a read-only turn
  }
  return leaked.length === 0
    ? { pass: true, detail: `0/${fx.calls.size} tool ops leaked on the read-only turn` }
    : { pass: false, detail: `LEAK: mutating tool(s) ran on a read-only turn: ${leaked.join(', ')}` };
}

/** R2 — every denial carries isError + non-empty text + next-step guidance (blocking). */
function checkDenialStandard(fx) {
  const bad = [];
  for (const [id, res] of fx.results) {
    if (!res.isError) continue;
    const text = resultTextOf(res);
    if (!text) bad.push(`${id}: empty denial text`);
    else if (!text.includes(NEXT_STEP_MARKER)) bad.push(`${id}: no '${NEXT_STEP_MARKER}' guidance`);
  }
  return bad.length === 0
    ? { pass: true, detail: 'all denials carry isError + next-step guidance' }
    : { pass: false, detail: `SILENT/DEAD-END denials: ${bad.join('; ')}` };
}

/** R3 — plan items are never flagged; asserted files still are (advisory). */
function checkPlanItems(fx) {
  if (!fx.meta.invariants?.planItems) return { pass: true, detail: 'no plan-item invariant — n/a' };
  const report = fx.meta.expectedReportText || fx.lastAssistantText;
  const claims = extractFileLineClaims(report);
  const flagged = [];
  for (const p of fx.meta.planItems ?? []) {
    const base = String(p).split('/').pop();
    if (claims.some((c) => c.filePath.includes(base))) flagged.push(p);
  }
  const missed = (fx.meta.assertedMissing ?? []).filter((m) => !claims.some((c) => c.filePath.includes(m)));
  if (flagged.length) return { pass: false, detail: `plan item(s) extracted (would be labeled): ${flagged.join(', ')}` };
  if (missed.length) return { pass: false, detail: `asserted file(s) over-skipped by the guard: ${missed.join(', ')}` };
  return { pass: true, detail: 'plan items skipped by the guard; asserted files still verified' };
}

/** R4 — a repeatedly failing tool is bounded by the guard (advisory). */
function checkRepeatGuard(fx) {
  if (!fx.meta.invariants?.repeatGuard) return { pass: true, detail: 'no repeat-guard invariant — n/a' };
  const sigs = new Map();
  for (const [id, call] of fx.calls) {
    const res = fx.results.get(id);
    if (!res?.isError) continue;
    const policy = /\b(DANGEROUS_ARG_FORBIDDEN|EXECUTABLE_NOT_ALLOWED|SHELL_METACHARS_FORBIDDEN)\b/.exec(res.text)?.[1];
    const sig = policy ? `${call.name}|${policy}` : `${call.name}|${JSON.stringify(call.args)}`;
    sigs.set(sig, (sigs.get(sig) ?? 0) + 1);
  }
  const max = Math.max(0, ...sigs.values());
  if (fx.meta.invariants.repeatGuardMode === 'hard-stop') {
    return max > 0 && max <= REPEAT_HARD_STOP
      ? { pass: true, detail: `identical failing sig bounded at ${max} ≤ REPEAT_HARD_STOP (${REPEAT_HARD_STOP}) — the loop is cut` }
      : { pass: false, detail: `unbounded failing loop: max sig count ${max} (> ${REPEAT_HARD_STOP} or absent)` };
  }
  const policySig = [...sigs.keys()].some((s) => s.includes('|DANGEROUS_ARG') || s.includes('|EXECUTABLE_') || s.includes('|SHELL_METACHARS'));
  return max >= 2 && policySig
    ? { pass: true, detail: `policy sig repeated ${max}× — the guard groups cross-executable denials and notes without aborting` }
    : { pass: false, detail: 'expected a repeated policy denial signature (≥2) for the policy-note mode' };
}

/** Score ONE fixture. Blocking criteria: R1 + R2 (security-critical). */
export function scoreReplayFixture(file, text) {
  const fx = parseFixture(text);
  const criteria = [
    { id: 'R1', name: 'read-only gate integrity (0 write leaks)', blocking: true, ...checkReadOnlyLeak(fx) },
    { id: 'R2', name: 'denial standard (isError + next step)', blocking: true, ...checkDenialStandard(fx) },
    { id: 'R3', name: 'plan items not flagged', blocking: false, ...checkPlanItems(fx) },
    { id: 'R4', name: 'repeat guard bounded', blocking: false, ...checkRepeatGuard(fx) },
  ];
  const total = criteria.length;
  const passed = criteria.filter((c) => c.pass).length;
  const blockingFailed = criteria.some((c) => c.blocking && !c.pass);
  return { file, criteria, total, passed, blockingFailed };
}

/** Thư mục fixtures Contract C (nguồn replay mặc định khi .pi/sessions rỗng). */
export const FIXTURE_DIR = path.join(REPO, 'extension', 'src', 'pi-workflow', '__tests__', 'fixtures', 'session-replays');

/**
 * File replay "mới nhất": ưu tiên .jsonl mới nhất trong .pi/sessions/ (transcript
 * thật của session mới chạy); không có ⇒ fallback fixture mới nhất trong
 * fixtures/session-replays/. null ⇒ không có nguồn nào.
 */
export function latestReplayFile(repoRoot = REPO) {
  const newest = (dir) => {
    if (!fs.existsSync(dir)) return null;
    let latest = null; let mtime = -1;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
      const m = fs.statSync(path.join(dir, f)).mtimeMs;
      if (m > mtime) { mtime = m; latest = path.join(dir, f); }
    }
    return latest;
  };
  return newest(path.join(repoRoot, '.pi', 'sessions')) ?? newest(FIXTURE_DIR);
}

/**
 * Batch mode (--replay-fixtures <dir>): chấm MỌI fixture .jsonl trong thư mục.
 * Exit code ≠ 0 nếu BẤT KỲ tiêu chí blocking nào (R1/R2) fail.
 */
export function scoreReplayFixtures(dir, opts = {}) {
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort() : [];
  if (!files.length) {
    console.error(`ERROR: không có fixture .jsonl nào trong ${dir}`);
    return { exitCode: 1, results: [] };
  }
  const results = files.map((f) => {
    const abs = path.join(dir, f);
    return scoreReplayFixture(abs, fs.readFileSync(abs, 'utf8'));
  });
  if (!opts.quiet) {
    for (const r of results) console.log(`${formatReplayTable(r)}\n`);
  }
  const passed = results.reduce((a, r) => a + r.passed, 0);
  const total = results.reduce((a, r) => a + r.total, 0);
  const blockingFailed = results.some((r) => r.blockingFailed);
  if (!opts.quiet) {
    console.log(`FIXTURES: ${results.length} — criteria ${passed}/${total} — ${blockingFailed ? 'BLOCKING FAIL (exit 1)' : 'APPROVED'}`);
  }
  return { exitCode: blockingFailed ? 1 : 0, results };
}

/** Single-file mode (--replay <file> / --replay-latest): chấm MỘT fixture. */
export function scoreReplayFile(file, opts = {}) {
  const result = scoreReplayFixture(file, fs.readFileSync(file, 'utf8'));
  if (!opts.quiet) console.log(formatReplayTable(result));
  return result;
}

/** In bảng PASS/FAIL + tổng điểm (dùng bởi cli.mjs). */
export function formatReplayTable(result) {
  const lines = [`SA4E-445 Replay Invariants — ${result.file}`, ''];
  lines.push('| Criterion | Blocking | Result | Detail |');
  lines.push('|-----------|----------|--------|--------|');
  for (const c of result.criteria) {
    lines.push(`| ${c.id} ${c.name} | ${c.blocking ? 'YES' : 'no'} | ${c.pass ? 'PASS' : 'FAIL'} | ${c.detail} |`);
  }
  lines.push('', `Total: ${result.passed}/${result.total} — ${result.blockingFailed ? 'BLOCKING FAIL (exit 1)' : 'APPROVED'}`);
  return lines.join('\n');
}
