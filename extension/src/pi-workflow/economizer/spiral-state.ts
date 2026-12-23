/**
 * Spiral state (SA4E-445 B1) — the SpiralState class.
 *
 * The incremental fold of one trajectory's spiral signals.
 * Cheap enough to update on every completed tool call, so it can run live.
 */
import type { SpiralSnapshot } from './models.js';
import { TEST_RUN_RE, ERR_RE, TOOL_CANON, CONTENT_TOOLS, EDIT_TOOLS } from './spiral-constants.js';
import { canonTool, basename, failureSig, ToolCallObservation } from './spiral-helpers.js';
import { createHash } from 'node:crypto';

/**
 * The incremental fold of one trajectory's spiral signals.
 * Cheap enough to update on every completed tool call, so it can run live.
 */
export class SpiralState {
  turns = 0;
  readonly editCounts = new Map<string, number>();
  readonly editOrder: string[] = [];
  errorOutputs = 0;
  testRuns = 0;
  readonly failSigs = new Map<string, number>();
  repeatedFailSigs = 0;
  /** Leakage-safe rolling log of recent actions (process only, never content). */
  readonly recent: string[] = [];
  /** SA4E-445 fix #2: how often each CANONICALIZED tool call signature was seen. */
  readonly repeatedToolCallSigs = new Map<string, number>();

  /** The busiest edited file so far. */
  get editChurn(): number {
    let max = 0;
    for (const count of this.editCounts.values()) max = Math.max(max, count);
    return max;
  }

  /** How many distinct files were edited. */
  get distinctEditFiles(): number {
    return this.editCounts.size;
  }

  /** Fraction of failing outputs that repeat an earlier identical failure. */
  get stagnation(): number {
    let total = 0;
    for (const count of this.failSigs.values()) total += count;
    return total ? this.repeatedFailSigs / total : 0;
  }

  /** Folds one completed tool call into the state. */
  update(call: ToolCallObservation): void {
    this.turns += 1;
    const tool = canonTool(call.toolName);
    this.countEdits(tool, call.input);
    this.countCommand(tool, call.input);
    const action = this.describeAction(tool, call.input);
    const fail = this.countFailure(tool, call);
    const tag = fail ? `  [err#${fail}]` : '';
    this.recent.push(`${String(this.turns).padStart(3, ' ')}: ${action}${tag}`);
    if (this.recent.length > 40) this.recent.shift();
    // SA4E-445 fix #2: track repeated tool call signatures (canonicalized tool+args)
    if (call.canonicalArgs) {
      const count = (this.repeatedToolCallSigs.get(call.canonicalArgs) ?? 0) + 1;
      this.repeatedToolCallSigs.set(call.canonicalArgs, count);
    }
  }

  /** Counts an edit per edited file. */
  private countEdits(tool: string, input: Record<string, unknown> | undefined): void {
    if (!EDIT_TOOLS.has(tool)) return;
    for (const p of this.editPaths(input)) {
      this.editOrder.push(p);
      this.editCounts.set(p, (this.editCounts.get(p) ?? 0) + 1);
    }
  }

  /** The file basenames an edit touched. */
  private editPaths(input: Record<string, unknown> | undefined): string[] {
    const raw = input ?? {};
    const many = Array.isArray(raw.paths) ? raw.paths : [];
    const one = raw.path ?? raw.filePath ?? raw.file_path ?? raw.relative_path;
    const list = many.length ? many : one ? [one] : [];
    const names = list.filter((p): p is string => typeof p === 'string').map(basename).filter(Boolean);
    return [...new Set(names)];
  }

  /** Builds the action label for the rolling log. */
  private describeAction(tool: string, input: Record<string, unknown> | undefined): string {
    const raw = input ?? {};
    if (tool === 'bash') {
      const cmd = typeof raw.command === 'string' ? raw.command : '';
      return cmd ? `$ ${cmd.replace(/\s+/g, ' ').trim().slice(0, 90)}` : '$';
    }
    if (tool === 'grep') return `grep ${String(raw.pattern ?? '').slice(0, 40)}`;
    if (tool === 'glob') return `glob ${String(raw.pattern ?? raw.query ?? '').slice(0, 40)}`;
    if (tool === 'view') return `view ${basename(String(raw.path ?? raw.file_path ?? ''))}`;
    const names = this.editPaths(raw);
    return names.length ? `edit ${names.join(', ')}` : tool;
  }

  /** Counts a verification run (a command that RAN code to check behaviour). */
  private countCommand(tool: string, input: Record<string, unknown> | undefined): void {
    if (tool !== 'bash') return;
    const cmd = typeof input?.command === 'string' ? input.command : '';
    if (cmd && TEST_RUN_RE.test(cmd)) this.testRuns += 1;
  }

  /** Counts an error output and its repeat signature. */
  private countFailure(tool: string, call: ToolCallObservation): string | undefined {
    const text = call.resultText;
    if (!text) return undefined;
    const canFail = CONTENT_TOOLS.has(tool) ? call.failed === true : call.failed !== false;
    if (!canFail || !ERR_RE.test(text)) return undefined;
    this.errorOutputs += 1;
    const sig = failureSig(text);
    if (!sig) return undefined;
    if (this.failSigs.has(sig)) this.repeatedFailSigs += 1;
    this.failSigs.set(sig, (this.failSigs.get(sig) ?? 0) + 1);
    return sig;
  }

  /** A compact, leakage-safe digest of the RECENT PROCESS for the judge. */
  recentDigest(n = 24, envelope?: number): string {
    const head = [
      `turns=${this.turns}`, `edit_churn=${this.editChurn}`,
      `distinct_edit_files=${this.distinctEditFiles}`, `error_outputs=${this.errorOutputs}`,
      `test_runs=${this.testRuns}`, `repeated_identical_failures=${this.repeatedFailSigs}`,
      `stagnation=${this.stagnation.toFixed(2)}`,
    ].join(' ');
    const context = envelope
      ? `\nrepo_context: tasks here usually RESOLVE within ~${Math.round(envelope)} turns; ` +
        `this trajectory is at ${this.turns} turns = ${(this.turns / envelope).toFixed(1)}x that ` +
        `typical length. Tests are still NOT green. A trajectory far past the typical resolved ` +
        `length with recurring failures is likely a dead-end loop, even if it touches many files.`
      : '';
    return `${head}${context}\nRecent actions (oldest->newest):\n${this.recent.slice(-n).join('\n')}`;
  }

  /** The numeric snapshot of the signals. */
  snapshot(): SpiralSnapshot {
    return {
      turns: this.turns,
      editChurn: this.editChurn,
      distinctEditFiles: this.distinctEditFiles,
      errorOutputs: this.errorOutputs,
      testRuns: this.testRuns,
      stagnation: Number(this.stagnation.toFixed(3)),
      repeatedFailSigs: this.repeatedFailSigs,
    };
  }
}