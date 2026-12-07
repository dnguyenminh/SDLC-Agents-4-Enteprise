/**
 * SA4E-445 v2.6 — coordinator summary for divide-and-conquer rounds.
 * Carries round status + the findings INDEX (KB ids) only; the findings text
 * stays in the KB and is recalled on demand (worker_findings_recall).
 *
 * SA4E-445 PHẦN 16 (`II3`/`II4`): the per-worker status lines moved to
 * delegation-worker-lines.ts (this file was at 188 lines) and now carry the
 * machine-readable scope status (VERIFIED / UNVERIFIED / NO FINDINGS / GAP).
 */
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import { workerLine } from './delegation-worker-lines.js';
import { buildVerifiedFindingsBlock } from './verified-findings-block.js';
import { WORKER_FINDINGS_CITATION_CONTRACT, WORKER_SCOPE_TABLE_CONTRACT } from './findings-directive.js';
import type { DelegationPlanItem } from './delegation-scopes.js';
import type { DelegationRound } from './delegation-rounds.js';

/**
 * SA4E-445 AA7 — the header of the consolidated summary.
 *
 * The header carries the REAL session date — the coordinator invented a date
 * (`2026-08-09 16:45 GMT+8`) because none was given.
 *
 * SA4E-445 Vòng 2.5: the language line sits RIGHT AFTER the directive — the
 * 16K model ignored rule (7) of the directive and wrote an English report for
 * a Vietnamese request (UAT r2), so the language is now a LOUD dedicated line.
 */
function summaryHeader(rounds: DelegationRound[], directive: string, languageLine?: string): string {
  const totalRuns = rounds.reduce((n, r) => n + r.specs.length, 0);
  const sessionDate = new Date().toISOString().slice(0, 10);
  return (
    `[AUTO-DELEGATION] Divide-and-conquer: ${rounds.length} round(s), ${totalRuns} worker run(s).\n` +
    `Session date: ${sessionDate}\n\n` +
    directive +
    (languageLine ? `\n\n${languageLine}` : '')
  );
}

/**
 * SA4E-445 v2.6 — consolidated summary = round status + findings INDEX only.
 * The findings text stays in the KB; the coordinator recalls what it needs.
 *
 * SA4E-445 PHẦN 16 (`II3`/`II4`): the SCOPE TABLE contract sits between the
 * directive and the data — the coordinator COPIES the scope rows instead of
 * re-deriving them from the prose.
 *
 * SA4E-445 Vòng 2 (P0): the CITATION contract sits next to it — the
 * `[CONFIRMED]` line carries its `file:line` ON THE SAME LINE and NO
 * `verified:true` entry of the index is dropped.
 *
 * SA4E-445 Vòng 2 (P0, mục 4a): the `[VERIFIED FINDINGS — MANDATORY IN
 * FINAL REPORT]` block sits RIGHT BEFORE the ROUND lines — the coordinator
 * reads the verified findings BEFORE it reads the scope table (UAT `6b8fcb54`:
 * the coordinator dropped the verified entry `#653237` and reported
 * `userMetScopes = 0/4`).
 */
export function buildRoundsSummary(
  rounds: DelegationRound[],
  directive: string,
  index: readonly WorkerFindingIndexEntry[] = [],
  languageLine?: string,
): string {
  const sections = rounds.map((r) => [
    `## ROUND ${r.round} — ${r.specs.length} worker(s)`,
    ...r.specs.map((spec, i) => workerLine(spec, r.round, r.results[i], index)),
  ].join('\n'));
  const verified = buildVerifiedFindingsBlock(index);
  const parts = [summaryHeader(rounds, directive, languageLine), WORKER_SCOPE_TABLE_CONTRACT, WORKER_FINDINGS_CITATION_CONTRACT];
  if (verified) parts.push(verified);
  return [...parts, ...sections].join('\n\n');
}

function buildSequenceBlock(plan: readonly DelegationPlanItem[]): string[] {
  const roles = plan.map((p) => `${p.role}(${p.scope})`).join(', ');
  return [
    '  [SEQUENCE — Context Compaction & Temp KB Validation]',
    '  Coordinator ──(1. spawn & scope brief)──────────► Workers: ' + clip(roles, 36),
    '  Workers     ──(2. raw thinking + stale tools)───► Temp KB (offload low-priority context)',
    '  Compactor   ──(3. key-points digest)────────────► Workers (keep main context lean)',
    '  Workers     ──(4. cross-validate findings)──────► Temp KB (reconcile before final report)',
    '  Workers     ──(5. verified findings + KB idx)───► Coordinator (Main Context validation)',
  ];
}

/** The ASCII box of the parallel workers (one row per role→scope). */
function buildParallelBox(plan: readonly DelegationPlanItem[]): string[] {
  const lines = [
    '  [SONG SONG — spawn cùng lúc]',
    '  ┌──────────────────────────────────────────────┐',
  ];
  for (const p of plan) {
    const row = `${p.role} → ${p.scope}`;
    lines.push(`  │ ${row.padEnd(44).slice(0, 44)} │`);
  }
  lines.push('  └──────────────────────────────────────────────┘');
  return lines;
}

/** The flow between the parallel phase and the synthesis phase. */
function buildFlowLines(): string[] {
  return [
    '                    │ (compact context → Temp KB)',
    '                    │ (chờ TẤT CẢ worker xong)',
    '                    ▼',
  ];
}

/** The ASCII box of the sequential synthesis phase. */
function buildSynthesisBox(): string[] {
  return [
    '  [TUẦN TỰ — sau khi có kết quả]',
    '  ┌──────────────────────────────────────────────┐',
    '  │ Cross-validate Temp KB & Synthesize findings │',
    '  └──────────────────────────────────────────────┘',
  ];
}

/**
 * SA4E-445 — render the delegation plan as an ASCII activity + sequence diagram
 * (parallel workers → temp KB compaction → cross-validation → sequential synthesis)
 * + a role→scope list, so the parent (and user) see the plan BEFORE results arrive.
 */
export function buildPlanSummary(
  plan: readonly DelegationPlanItem[],
  task: string,
  opts: { compact?: boolean } = {},
): string {
  if (opts.compact) return buildCompactPlan(plan);
  const lines: string[] = ['[AUTO-DELEGATION] PLAN FIRST — activity:', '```'];
  lines.push(`  Task: ${clip(task, 50)}`);
  lines.push('');
  lines.push(...buildParallelBox(plan));
  lines.push(...buildFlowLines());
  lines.push(...buildSynthesisBox());
  lines.push('');
  lines.push(...buildSequenceBlock(plan));
  lines.push('```');
  lines.push('Plan (task → agent):');
  for (const p of plan) lines.push(`- ${p.role} → ${p.scope}`);
  return lines.join('\n');
}

/** B4: role -> scope list only (the user already saw the full ASCII diagram; saves prompt tokens). */
function buildCompactPlan(plan: readonly DelegationPlanItem[]): string {
  return ['[AUTO-DELEGATION] Plan (already shown to the user):', ...plan.map((p) => `- ${p.role} → ${p.scope}`)].join('\n');
}

/** Shorten text to fit an ASCII box label. */
function clip(s: string, n = 40): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}
