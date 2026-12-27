/**
 * Loop rules (SA4E-445 B1).
 *
 * Port of TokenEconomizer `tokeneconomizer/loopguard/rules.py`: when a
 * trajectory counts as stuck, and what to do about it. Three tiers, cheapest
 * first:
 *
 *   * `gateForJudge` — FREE, every tool call: is the recent trace worth a paid
 *     look at all?
 *   * a paid JUDGE    — optional; decides stuck-versus-productive when the gate
 *     is open.
 *   * `isStuck`       — the strict heuristic decision used when no judge is wired.
 *
 * `assessAbort` runs the cascade against a per-repository envelope with a hard
 * backstop the judge cannot veto. `nudgeText` is the redirect the guard sends
 * first: it mirrors only the agent's OWN actions back at it, carries no outside
 * knowledge, and NEVER tells it to stop.
 *
 * Adaptation to this codebase: TokenEconomizer's unit is an agent "turn"; ours is
 * a COMPLETED TOOL CALL, and our per-turn tool budget is 25 calls. The
 * thresholds are therefore scaled so the guard fires INSIDE that budget instead
 * of after it — the SA4E-445 UAT showed a worker still making 47 tool calls
 * after it should have been redirected.
 */
import type { SpiralState } from './spiral-state.js';

/** The detector thresholds. */
export interface LoopThresholds {
  minTurns: number;
  editChurn: number;
  distinctEditFiles: number;
  errorOutputs: number;
  stagnation: number;
  envelopeMargin: number;
  envelopePct: number;
  envelopeMinSamples: number;
  judgeConfidence: number;
  backstopMult: number;
  /** Free-gate knobs. */
  gateMinTurns: number;
  gateErrorOutputs: number;
  /** Learned hard backstop (tool calls), when the envelope supplied one. */
  backstopTurns?: number;
  /** Whether an over-envelope trajectory may open the gate by itself. */
  gateOverEnvelope?: boolean;
  /** Redirect an ambiguous trajectory past the envelope instead of sparing it. */
  nudgeOnAmbiguous?: boolean;
}

/** The base thresholds (the `default` level). */
export const DEFAULT_THRESHOLDS: LoopThresholds = {
  minTurns: 12,
  editChurn: 4,
  distinctEditFiles: 3,
  errorOutputs: 5,
  stagnation: 0.2,
  envelopeMargin: 1.25,
  envelopePct: 90,
  envelopeMinSamples: 5,
  judgeConfidence: 0.7,
  backstopMult: 2.5,
  gateMinTurns: 10,
  gateErrorOutputs: 4,
  gateOverEnvelope: false,
};

/** The aggressiveness presets. `default` is the base verbatim. */
export const SPIRAL_LEVELS: Readonly<Record<string, Partial<LoopThresholds>>> = {
  conservative: {
    judgeConfidence: 0.85, envelopeMargin: 1.5, backstopMult: 3.5, stagnation: 0.3,
    gateMinTurns: 16, minTurns: 18, editChurn: 5, errorOutputs: 7, envelopeMinSamples: 7,
  },
  default: {},
  aggressive: {
    judgeConfidence: 0.55, envelopeMargin: 1, backstopMult: 1.8, stagnation: 0.12,
    gateMinTurns: 7, minTurns: 9, editChurn: 3, errorOutputs: 4, envelopeMinSamples: 3,
    nudgeOnAmbiguous: true,
  },
};

/** The threshold set for an aggressiveness level (unknown level → the base). */
export function scaledThresholds(level = 'default'): LoopThresholds {
  return { ...DEFAULT_THRESHOLDS, ...(SPIRAL_LEVELS[level] ?? SPIRAL_LEVELS.default) };
}

/**
 * TIER-0 (free, every tool call): the cheap rule-based trigger deciding whether
 * the recent trace is worth ELEVATING to the paid judge. Permissive — it only
 * needs a sign of POSSIBLE trouble after the loop has had time to form.
 */
export function gateForJudge(state: SpiralState, thr: LoopThresholds = DEFAULT_THRESHOLDS): boolean {
  if (state.turns < thr.gateMinTurns) return false;
  return state.repeatedFailSigs >= 1 || state.errorOutputs >= thr.gateErrorOutputs;
}

/**
 * The strict heuristic "this looks like an unproductive loop" classifier — the
 * DECISION used when no judge is wired. Churn/scatter AND sustained errors AND
 * repeated identical failures: the last term is what separates a doomed spiral
 * from a productive hard grind.
 */
export function isStuck(state: SpiralState, thr: LoopThresholds = DEFAULT_THRESHOLDS): boolean {
  if (state.turns < thr.minTurns) return false;
  const churny = state.editChurn >= thr.editChurn || state.distinctEditFiles >= thr.distinctEditFiles;
  const noisy = state.errorOutputs >= thr.errorOutputs;
  const repeating = state.stagnation >= thr.stagnation;
  return churny && noisy && repeating;
}

/** The outcome of the two-tier cascade. */
export interface AbortAssessment {
  abort: boolean;
  reason: string;
}

/**
 * Decide whether to abort, TRACE-FIRST, as an explicit TWO-TIER cascade.
 *
 * TIER 0 — free gate. TIER 1 — paid judge (only when the gate is open).
 * FALLBACK — no judge: the strict heuristic plus the per-repo envelope.
 */
export async function assessAbort(
  state: SpiralState,
  envelope?: number,
  judge?: (digest: string) => Promise<{ stuck: boolean | null; confidence: number; reason: string } | undefined>,
  thr: LoopThresholds = DEFAULT_THRESHOLDS,
): Promise<AbortAssessment> {
  const backstop = thr.backstopTurns ?? (envelope !== undefined ? envelope * thr.backstopMult : undefined);
  if (backstop !== undefined && state.turns >= backstop && isStuck(state, thr)) {
    return { abort: true, reason: `backstop:${state.turns}>=${Math.round(backstop)} stagnation=${state.stagnation.toFixed(2)}` };
  }
  if (judge) return assessWithJudge(state, envelope, judge, thr);
  if (!isStuck(state, thr)) return { abort: false, reason: 'not-stuck' };
  if (envelope !== undefined && state.turns >= envelope) {
    return { abort: true, reason: `envelope:${state.turns}>=${Math.round(envelope)}` };
  }
  return { abort: false, reason: 'stuck-but-within-envelope' };
}

/** TIER 1: the paid judge, behind the free gate. */
async function assessWithJudge(
  state: SpiralState,
  envelope: number | undefined,
  judge: (digest: string) => Promise<{ stuck: boolean | null; confidence: number; reason: string } | undefined>,
  thr: LoopThresholds,
): Promise<AbortAssessment> {
  const overEnvelope = envelope !== undefined && state.turns >= envelope && thr.gateOverEnvelope !== false;
  if (!gateForJudge(state, thr) && !overEnvelope) return { abort: false, reason: 'gate-closed' };
  let verdict: { stuck: boolean | null; confidence: number; reason: string } | undefined;
  try {
    verdict = await judge(state.recentDigest(24, envelope));
  } catch {
    verdict = undefined;
  }
  if (!verdict) return { abort: false, reason: 'judge-throttled' };
  const confidence = verdict.confidence || 0;
  if (verdict.stuck && confidence >= thr.judgeConfidence) {
    return { abort: true, reason: `judge-stuck@${confidence.toFixed(2)}:${verdict.reason.slice(0, 60)}` };
  }
  if (verdict.stuck === false) return { abort: false, reason: 'judge-productive' };
  if (thr.nudgeOnAmbiguous && overEnvelope) return { abort: false, reason: 'judge-ambiguous-redirected' };
  return { abort: false, reason: 'judge-ambiguous-spared' };
}

/**
 * The redirect: mirror the agent's OWN repeated actions back at it. Contains
 * nothing but a summary of what it already did — leakage-safe by construction —
 * and framed to REDIRECT effort, never to stop it.
 *
 * SA4E-445 fix #2: includes repeated tool call signatures (e.g., denied
 * sandbox_exec python -c calls) to redirect the model to use cached results.
 */
export function nudgeText(state: SpiralState): string {
  let busiest = 'one file';
  let best = 0;
  for (const [file, count] of state.editCounts) {
    if (count > best) { best = count; busiest = file; }
  }
  const edits = [...state.editCounts.values()].reduce((sum, n) => sum + n, 0);
  // SA4E-445 fix #2: find the most repeated tool call signature
  let topSig = '';
  let topCount = 0;
  for (const [sig, count] of state.repeatedToolCallSigs) {
    if (count > topCount) { topCount = count; topSig = sig; }
  }
  const repeatInfo = topCount > 1
    ? ` The same tool call (\`${topSig}\`) was repeated ${topCount} time(s).`
    : '';
  return (
    `Process check (automated): so far you've made ${edits} edits across ` +
    `${state.distinctEditFiles} file(s) (most to \`${busiest}\`) and run ` +
    `${state.testRuns} verification(s), and the same failure has recurred ` +
    `${state.repeatedFailSigs} time(s) without the tests going green.${repeatInfo} This ` +
    'looks like a repetitive loop. Do NOT stop — instead step back and try a ' +
    'MATERIALLY DIFFERENT hypothesis: re-read the failing test\'s expectation, ' +
    'consider a different file or root cause than the ones you\'ve been editing, ' +
    'and verify the new hypothesis directly before editing again.'
  );
}
