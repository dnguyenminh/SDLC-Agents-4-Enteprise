/**
 * The per-turn state of the loop guard (SA4E-445 B1).
 *
 * Owns the spiral signals of the CURRENT turn, the one-shot budget of the paid
 * judge, and the one-shot budget of the redirect. Two invariants live here so
 * they cannot be forgotten by a caller:
 *   * the judge is called at most ONCE per turn — a guard that taxes every
 *     step would cost more than the loop it prevents;
 *   * the redirect is sent at most ONCE per turn — the agent gets a fair
 *     window to recover before being redirected again.
 */
import { nudgeText, type LoopThresholds } from './loop-rules.js';
import { SpiralState } from './spiral-state.js';
import { EnvelopeTracker } from './envelope.js';
import type { JudgeRunner } from './models.js';
import { serializeArgs } from '../session-host/repetitive-tool-call-detector.js';

/** The options the guard is built with. */
export interface LoopGuardOptions {
  /** Chat tab id — the owning session identity (recorded per ledger row). */
  sessionId: string;
  /** Agent role, recorded per ledger row. */
  role?: string;
  judgeRunner?: JudgeRunner;
  nudgeRunner?: JudgeRunner;
  /** The session's tool-call cap, so the hard backstop stays reachable. */
  maxTurns?: number;
}

/** The per-turn state of the guard. */
export class LoopGuard {
  readonly state = new SpiralState();
  private judgeUsed = false;
  private redirectSent = false;

  constructor(
    private readonly opts: LoopGuardOptions,
    readonly envelope: EnvelopeTracker,
  ) {}

  /** Starts a fresh segment (a new turn gets a fair window to recover). */
  reset(): void {
    this.state.turns = 0;
    this.state.editCounts.clear();
    this.state.editOrder.length = 0;
    this.state.errorOutputs = 0;
    this.state.testRuns = 0;
    this.state.failSigs.clear();
    this.state.repeatedFailSigs = 0;
    this.state.repeatedToolCallSigs.clear();
    this.state.recent.length = 0;
    this.judgeUsed = false;
    this.redirectSent = false;
  }

  /** Folds one completed tool call into the signals. */
  observe(toolName: string, input: Record<string, unknown>, resultText: string, failed: boolean): void {
    this.state.update({ toolName, input, resultText, failed, canonicalArgs: serializeArgs(input) });
  }

  /** Whether the guard may still act in this turn. */
  get canRedirect(): boolean {
    return !this.redirectSent;
  }

  /** The learned thresholds for this repository. */
  get thresholds(): LoopThresholds {
    return this.envelope.thresholds(this.opts.maxTurns);
  }

  /** The repository envelope (tool calls) learned so far. */
  get envelopeTurns(): number | undefined {
    return this.envelope.envelope;
  }

  /** Marks the judge as used for this turn. */
  markJudgeUsed(): void {
    this.judgeUsed = true;
  }

  /** Marks a redirect as sent (at most one per turn). */
  markRedirectSent(): void {
    this.redirectSent = true;
  }

  /** Whether the judge may still be called in this turn. */
  get judgeAvailable(): boolean {
    return !this.judgeUsed && Boolean(this.opts.judgeRunner);
  }

  /** The free redirect template. */
  freeRedirect(): string {
    return nudgeText(this.state);
  }

  /** The options this guard was built with. */
  get options(): LoopGuardOptions {
    return this.opts;
  }
}
