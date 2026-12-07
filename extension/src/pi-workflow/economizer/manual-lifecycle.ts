/**
 * Fact lifecycle (SA4E-445 B3).
 *
 * Port of TokenEconomizer `tokeneconomizer/microskills/lifecycle.py`: the
 * lifecycle every learned fact goes through, whoever proposed it.
 *
 * A fact is a CANDIDATE until it is confirmed on K_PROMOTE tasks — tasks that
 * edited DIFFERENT files for a fact about the code (stable across the
 * repository's history, not one task's coincidence); any K_PROMOTE tasks for a
 * fact about the ENVIRONMENT, which does not change with the files a task
 * edits (`drift = false`). It is then ACTIVE until a recency-weighted score,
 * with contradictions weighted LAMBDA times a confirmation, falls below the
 * floor — or at once, for a high-stakes fact, on one clean contradiction.
 *
 * An ACTIVE fact is injected only while it clears the FIRING GATE: the waste it
 * prevents occurred (or, once injected, kept being prevented) on at least
 * FIRE_GATE of the tasks that exercised it.
 */
import type { FactLifecycleState, FactVerdict } from './models.js';

/** Confirmations needed to promote a candidate to active. */
export const K_PROMOTE = 3;
/** Recency decay per task-ago. */
export const GAMMA = 0.8;
/** Contradiction weight (asymmetry: fail toward retirement). */
export const LAMBDA = 5;
/** An active fact is retired when its recency score falls below this floor. */
export const SCORE_FLOOR = 0;
/** A high-stakes fact is retired by ONE clean contradiction. */
export const HARD_KILL = true;
/** Inject only if the firing rate on this repository is at least this. */
export const FIRE_GATE = 0.4;
/** ...measured over at least this many exercised tasks. */
export const FIRE_MIN_N = 4;

/** The lifecycle of one fact. */
export class FactLifecycle {
  state: FactLifecycleState['state'] = 'CANDIDATE';
  confirms: Array<{ task: number; files: string[] }> = [];
  contradicts: number[] = [];
  fireNum = 0;
  fireDen = 0;
  promotedAt: number | null = null;
  retiredAt: number | null = null;

  constructor(
    readonly key: string,
    readonly high: boolean,
    readonly drift = true,
  ) {}

  /** How many DRIFTED confirmations the fact has (distinct edited files). */
  driftedConfirms(): number {
    if (!this.drift) return this.confirms.length;
    const kept: Array<{ task: number; files: string[] }> = [];
    for (const entry of this.confirms) {
      const files = new Set(entry.files);
      const overlaps = kept.some((k) => [...files].some((f) => k.files.includes(f)));
      if (!overlaps) kept.push(entry);
    }
    return kept.length;
  }

  /** The recency-weighted score: confirmations minus weighted contradictions. */
  score(now: number): number {
    const confirms = this.confirms.reduce((sum, c) => sum + GAMMA ** (now - c.task), 0);
    const contradictions = this.contradicts.reduce((sum, c) => sum + GAMMA ** (now - c), 0);
    return confirms - LAMBDA * contradictions;
  }

  /** The share of exercised tasks where the waste actually occurred. */
  firingRate(): number {
    return this.fireDen ? this.fireNum / this.fireDen : 0;
  }

  /** Whether the fact may be injected into the manual. */
  injectable(): boolean {
    return this.state === 'ACTIVE' && this.fireDen >= FIRE_MIN_N && this.firingRate() >= FIRE_GATE;
  }

  /** Folds one session's verdict into the lifecycle. */
  update(now: number, verdict: FactVerdict, fired: boolean, exercised: boolean, files: string[]): void {
    if (exercised) {
      this.fireDen += 1;
      if (fired) this.fireNum += 1;
    }
    if (verdict === 'confirm') this.confirms.push({ task: now, files: [...files].sort() });
    if (verdict === 'contradict') this.contradicts.push(now);
    this.applyState(now, verdict);
    this.retireHighCandidate(now, verdict);
  }

  /**
   * A high-stakes CANDIDATE that is contradicted retires at once.
   *
   * The shared state machine only hard-kills an ACTIVE fact, but a
   * high-stakes fact (an image whose history continues past HEAD, a tool that
   * is simply absent) does not become clean by being probed again — so a
   * contradiction retires the candidate too.
   */
  private retireHighCandidate(now: number, verdict: FactVerdict): void {
    if (verdict !== 'contradict' || !this.high) return;
    if (this.state !== 'CANDIDATE') return;
    this.state = 'RETIRED';
    this.retiredAt = now;
  }

  /** Applies the promotion / retirement rules after a verdict. */
  private applyState(now: number, verdict: FactVerdict): void {
    if (this.state === 'CANDIDATE') {
      if (this.driftedConfirms() >= K_PROMOTE) {
        this.state = 'ACTIVE';
        this.promotedAt = now;
      }
      return;
    }
    if (this.state !== 'ACTIVE') return;
    const hard = this.high && verdict === 'contradict' && HARD_KILL;
    if (hard || this.score(now) < SCORE_FLOOR) {
      this.state = 'RETIRED';
      this.retiredAt = now;
    }
  }

  /** The persisted state. */
  toJSON(): FactLifecycleState {
    return {
      key: this.key,
      high: this.high,
      drift: this.drift,
      state: this.state,
      confirms: this.confirms,
      contradicts: this.contradicts,
      fireNum: this.fireNum,
      fireDen: this.fireDen,
      promotedAt: this.promotedAt,
      retiredAt: this.retiredAt,
    };
  }

  /** Restores a lifecycle from its persisted state. */
  static restore(state: FactLifecycleState): FactLifecycle {
    const life = new FactLifecycle(state.key, state.high, state.drift);
    life.state = state.state;
    life.confirms = state.confirms ?? [];
    life.contradicts = state.contradicts ?? [];
    life.fireNum = state.fireNum ?? 0;
    life.fireDen = state.fireDen ?? 0;
    life.promotedAt = state.promotedAt ?? null;
    life.retiredAt = state.retiredAt ?? null;
    return life;
  }
}
