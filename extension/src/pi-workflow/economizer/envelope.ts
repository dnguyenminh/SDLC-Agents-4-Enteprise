/**
 * Per-repository envelope (SA4E-445 B1).
 *
 * Port of TokenEconomizer `tokeneconomizer/loopguard/envelope.py`: the
 * per-repo resolved-turn envelope AND the runtime-learned detection thresholds.
 *
 * The envelope is `margin × p90` of the tool-call counts of RESOLVED sessions
 * seen so far. A PERCENTILE, not the max: one very long successful session
 * would otherwise set a max-based envelope far out and disable the guard for
 * every shorter spiral below it. It stays undefined until enough resolved
 * samples exist, so the guard never fires on a repository it knows little about.
 *
 * The learned thresholds scale the turn-scale gates DOWN to the learned
 * distribution while keeping the base signal gates as a FLOOR — the learned
 * dict is never more trigger-happy than the hand-tuned one.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { logger } from '../../logger.js';
import { DEFAULT_THRESHOLDS, scaledThresholds, type LoopThresholds } from './loop-rules.js';

/** Linear-interpolated p-th percentile of `xs` (0 <= p <= 100). */
export function percentile(xs: readonly number[], p: number): number | undefined {
  if (!xs.length) return undefined;
  const sorted = [...xs].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const i = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(i);
  const frac = i - lo;
  if (lo + 1 >= sorted.length) return sorted[sorted.length - 1];
  return sorted[lo] + frac * (sorted[lo + 1] - sorted[lo]);
}

/** Options of the envelope tracker. */
export interface EnvelopeOptions {
  level?: string;
  /** Maximum samples kept (oldest dropped). */
  maxSamples?: number;
}

/**
 * The learned envelope of one repository.
 *
 * Only RESOLVED sessions feed the baseline, so a session's own outcome can
 * only gate FUTURE sessions, never itself.
 */
export class EnvelopeTracker {
  private readonly base: LoopThresholds;
  private readonly margin: number;
  private readonly pct: number;
  private readonly minSamples: number;
  private readonly maxSamples: number;
  private resolvedTurns: number[] = [];

  constructor(options: EnvelopeOptions = {}) {
    this.base = scaledThresholds(options.level ?? 'default');
    this.margin = this.base.envelopeMargin;
    this.pct = this.base.envelopePct;
    this.minSamples = this.base.envelopeMinSamples;
    this.maxSamples = options.maxSamples ?? 50;
  }

  /** Records one finished session. Only resolved ones feed the baseline. */
  update(turns: number, resolved: boolean): void {
    if (!resolved || !(turns > 0)) return;
    this.resolvedTurns.push(turns);
    if (this.resolvedTurns.length > this.maxSamples) this.resolvedTurns.shift();
  }

  /** The learned envelope in tool calls, or undefined while the tracker is cold. */
  get envelope(): number | undefined {
    if (this.resolvedTurns.length < this.minSamples) return undefined;
    const p = percentile(this.resolvedTurns, this.pct);
    return p === undefined ? undefined : p * this.margin;
  }

  /** The threshold set to hand to the guard for this repository. */
  thresholds(maxTurns?: number): LoopThresholds {
    const thr: LoopThresholds = { ...this.base };
    const env = this.envelope;
    if (env !== undefined) {
      let backstop = env * thr.backstopMult;
      if (maxTurns && maxTurns > 0) backstop = Math.min(backstop, 0.9 * maxTurns);
      thr.backstopTurns = backstop;
    }
    if (this.resolvedTurns.length < this.minSamples) return thr;
    const p90 = percentile(this.resolvedTurns, 90) ?? 0;
    thr.gateMinTurns = this.clamp(0.6 * p90, 6, this.base.gateMinTurns);
    thr.minTurns = this.clamp(0.6 * p90, 8, this.base.minTurns);
    return thr;
  }

  /** Clamps a learned turn-scale gate between a floor and the base ceiling. */
  private clamp(value: number, lo: number, hi: number): number {
    return Math.round(Math.max(lo, Math.min(hi, value)));
  }

  /** The learned samples (for persistence). */
  toJSON(): { resolvedTurns: number[] } {
    return { resolvedTurns: [...this.resolvedTurns] };
  }

  /** Restores learned samples from persisted state. */
  restore(state: { resolvedTurns?: number[] } | undefined): void {
    const turns = state?.resolvedTurns;
    if (!Array.isArray(turns)) return;
    this.resolvedTurns = turns.filter((n) => typeof n === 'number' && n > 0).slice(-this.maxSamples);
  }
}

/** Absolute path of the persisted envelope for a workspace. */
export function envelopePath(workspaceRoot: string): string {
  return path.join(workspaceRoot, '.code-intel', 'economizer', 'envelope.json');
}

/** Reads the persisted envelope, or undefined when none exists. */
export function readEnvelope(workspaceRoot: string): { resolvedTurns: number[] } | undefined {
  try {
    const file = envelopePath(workspaceRoot);
    if (!fs.existsSync(file)) return undefined;
    return JSON.parse(fs.readFileSync(file, 'utf8')) as { resolvedTurns: number[] };
  } catch {
    return undefined;
  }
}

/** Persists the learned envelope (best effort — never breaks a turn). */
export function writeEnvelope(workspaceRoot: string, tracker: EnvelopeTracker): void {
  const file = envelopePath(workspaceRoot);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(tracker.toJSON(), null, 2), 'utf8');
  } catch (err) {
    logger.warn('ECONOMIZER_ENVELOPE_WRITE_FAILED', { error: err instanceof Error ? err.message : String(err) });
  }
}

/** Builds a tracker restored from the persisted state of a workspace. */
export function loadEnvelopeTracker(workspaceRoot: string, options: EnvelopeOptions = {}): EnvelopeTracker {
  const tracker = new EnvelopeTracker(options);
  tracker.restore(readEnvelope(workspaceRoot));
  return tracker;
}

export { DEFAULT_THRESHOLDS };
