/**
 * The learned manual (SA4E-445 B3).
 *
 * Port of TokenEconomizer `tokeneconomizer/microskills/envfacts.py` + the
 * shared lifecycle: the per-repository store of learned environment facts and
 * the block that renders them into the system prompt.
 *
 * The block is capped at MAX_FACTS and MAX_TOKENS, and a lint refuses any fact
 * that reads as completion or verification advice — the manual may only state
 * facts about the ENVIRONMENT, never tell the agent what to do.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { logger } from '../../logger.js';
import { claimOf, proposeFacts, verdictFor, type SessionEvidence } from './env-facts.js';
import { FactLifecycle } from './manual-lifecycle.js';
import type { EnvFactRecord, FactLifecycleState, FactVerdict } from './models.js';

/** The cap on the number of facts in the rendered block. */
export const MAX_FACTS = 4;
/** The cap on the rendered block, in tokens (~4 characters each). */
export const MAX_TOKENS = 150;
/** The header of the rendered block. */
export const MANUAL_HEADER = '# environment facts learned from earlier sessions in this repository';

/** Words that would turn a fact into completion or verification advice. */
const LINT_RE = /\b(skip|no need|don'?t|do not|stop|done|completed?|finish(?:ed)?|verify|verification)\b/i;

/** One stored fact. */
interface StoredFact {
  family: string;
  params: Record<string, unknown>;
  life: FactLifecycle;
}

/** The persisted manual state. */
export interface ManualState {
  facts: EnvFactRecord[];
}

/** Absolute path of the persisted manual. */
export function manualPath(workspaceRoot: string): string {
  return path.join(workspaceRoot, '.code-intel', 'economizer', 'manual.json');
}

/** Whether a claim is admissible into the manual. */
export function lintOk(text: string): boolean {
  return Boolean(text) && !LINT_RE.test(text);
}

/** The learned manual of one repository. */
export class ManualStore {
  private readonly facts = new Map<string, StoredFact>();

  constructor(private readonly workspaceRoot: string) {
    this.restore();
  }

  /** Builds a store for a workspace, restoring the persisted facts. */
  static load(workspaceRoot: string): ManualStore {
    return new ManualStore(workspaceRoot);
  }

  /** Folds one session's evidence into the manual. */
  fold(evidence: SessionEvidence, now: number): void {
    this.foldVerdicts(evidence, now);
    this.propose(evidence, now);
    this.persist();
  }

  /** Applies this session's verdicts to the facts that already exist. */
  private foldVerdicts(evidence: SessionEvidence, now: number): void {
    for (const fact of this.facts.values()) {
      const verdict = verdictFor(fact.family, fact.params, evidence);
      const fired = this.firedFor(fact, evidence);
      fact.life.update(now, verdict, fired, this.exercisedFor(fact, evidence), evidence.editedFiles);
    }
  }

  /**
   * Proposes new facts from this session's evidence.
   *
   * A fact proposed BY this session is folded with this session's verdict as
   * well: the session that discovered the fact already is evidence for it, so
   * it counts towards the promotion and the firing gate from the start.
   */
  private propose(evidence: SessionEvidence, now: number): void {
    for (const proposal of proposeFacts(evidence)) {
      if (this.facts.has(proposal.id)) continue;
      const claim = claimOf(proposal.family, proposal.params);
      if (!lintOk(claim)) continue;
      const life = new FactLifecycle(proposal.id, proposal.high, false);
      const fact: StoredFact = { family: proposal.family, params: proposal.params, life };
      this.facts.set(proposal.id, fact);
      const verdict = verdictFor(fact.family, fact.params, evidence);
      life.update(now, verdict, verdict === 'confirm', verdict !== null, evidence.editedFiles);
    }
  }

  /** Whether the waste this fact prevents occurred in this session. */
  private firedFor(fact: StoredFact, evidence: SessionEvidence): boolean {
    const verdict = verdictFor(fact.family, fact.params, evidence);
    return verdict === 'confirm';
  }

  /** Whether this session exercised the fact at all. */
  private exercisedFor(fact: StoredFact, evidence: SessionEvidence): boolean {
    const verdict = verdictFor(fact.family, fact.params, evidence);
    return verdict !== null;
  }

  /** The facts that may be injected right now. */
  injectable(): string[] {
    const claims: string[] = [];
    for (const fact of this.facts.values()) {
      if (!fact.life.injectable()) continue;
      const claim = claimOf(fact.family, fact.params);
      if (!lintOk(claim)) continue;
      claims.push(claim);
    }
    return claims.slice(0, MAX_FACTS);
  }

  /** The rendered manual block, or an empty string when there is nothing to say. */
  render(): string {
    const claims = this.injectable();
    if (!claims.length) return '';
    const lines = [MANUAL_HEADER, ...claims.map((c) => `- ${c}`)];
    let text = lines.join('\n');
    if (Math.ceil(text.length / 4) > MAX_TOKENS) {
      const kept: string[] = [MANUAL_HEADER];
      for (const claim of claims) {
        const next = [...kept, `- ${claim}`].join('\n');
        if (Math.ceil(next.length / 4) > MAX_TOKENS) break;
        kept.push(`- ${claim}`);
      }
      text = kept.join('\n');
    }
    return text;
  }

  /** The persisted state (for tests and diagnostics). */
  toJSON(): ManualState {
    const facts: EnvFactRecord[] = [];
    for (const [id, fact] of this.facts) {
      facts.push({ id, family: fact.family, params: fact.params, lifecycle: fact.life.toJSON() });
    }
    return { facts };
  }

  /** Restores the persisted facts. */
  private restore(): void {
    try {
      const file = manualPath(this.workspaceRoot);
      if (!fs.existsSync(file)) return;
      const state = JSON.parse(fs.readFileSync(file, 'utf8')) as ManualState;
      for (const record of state.facts ?? []) {
        this.facts.set(record.id, {
          family: record.family,
          params: record.params ?? {},
          life: FactLifecycle.restore(record.lifecycle as FactLifecycleState),
        });
      }
    } catch (err) {
      logger.warn('ECONOMIZER_MANUAL_READ_FAILED', { error: err instanceof Error ? err.message : String(err) });
    }
  }

  /** Persists the manual (best effort — never breaks a turn). */
  private persist(): void {
    const file = manualPath(this.workspaceRoot);
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(this.toJSON(), null, 2), 'utf8');
    } catch (err) {
      logger.warn('ECONOMIZER_MANUAL_WRITE_FAILED', { error: err instanceof Error ? err.message : String(err) });
    }
  }
}

export type { FactVerdict };
