/**
 * Spiral state (SA4E-445 B1).
 *
 * Port of TokenEconomizer `tokeneconomizer/loopguard/state.py`: the compact,
 * incremental fold of one trajectory's failure-loop signals. It keeps only
 * counts and a short, leakage-safe action log — edits per file, files edited,
 * error outputs, verification runs, and how often a failure repeats one seen
 * before (`stagnation`, the signal that separates a loop from a hard but
 * productive grind).
 *
 * Nothing here ever stores file CONTENT: only basenames, commands, search
 * patterns and error SIGNATURES, so the digest can safely be shown to a judge
 * model without leaking the task.
 */
import { createHash } from 'node:crypto';
import type { SpiralSnapshot } from './models.js';

/** An output that RAN code to verify behaviour (the test/repro step of the edit->test loop). */
export const TEST_RUN_RE =
  /(\bruntests(\.py)?\b|\bpytest\b|\btox\b|\bnox\b|\btrial\b|\bunittest\b|\bvitest\b|\bjest\b|\bmocha\b|npm\s+(run\s+)?test|yarn\s+test|pnpm\s+(run\s+)?test|npx\s+vitest|\btsc\b|\bgo\s+test\b|\bcargo\s+test\b|\bmvn\s+test\b|\bgradle\s+test\b)/i;

/** A marker of a FAILING output (Python, Node, TAP, mocha, JUnit, Go). */
export const ERR_RE =
  /(Traceback \(most recent call last\)|\b\w*Error\b|\bFAILED\b|\bassert\b|Exception|errors during collection|^# fail [1-9]|^not ok \d|\b[1-9]\d* (?:failing|failures?)\b|Failures: [1-9]|^--- FAIL: |^FAIL\t|^FAIL$)/im;

/** Canonical tool names — one code path for every agent-style tool naming. */
const TOOL_CANON: Readonly<Record<string, string>> = {
  bash: 'bash', shell: 'bash', powershell: 'bash', sandbox_exec: 'bash', exec: 'bash',
  read: 'view', view: 'view', read_method: 'view', read_code_block: 'view',
  grep: 'grep', search: 'grep',
  glob: 'glob', find: 'glob', ls: 'glob',
  edit: 'edit', multiedit: 'edit', str_replace: 'edit', apply_patch: 'edit', write: 'create', create: 'create',
};

/** Tools whose output is file CONTENT, not the outcome of running anything. */
const CONTENT_TOOLS = new Set(['view', 'grep', 'glob']);

/** Tools that write files. */
const EDIT_TOOLS = new Set(['edit', 'create']);

/** Normalizes an agent-specific tool name to its canonical name. */
export function canonTool(name: string | undefined): string {
  const raw = (name || '').trim().toLowerCase();
  return TOOL_CANON[raw] ?? raw ?? '?';
}

/** The last component of a path in either separator. */
export function basename(p: string | undefined): string {
  if (!p) return '';
  return p.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() ?? '';
}

/** A normalized signature of a failing output — a hash, never the content. */
export function failureSig(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const line = text.split(/\r?\n/).find((l) => ERR_RE.test(l));
  if (line === undefined) return undefined;
  const norm = line.replace(/0x[0-9a-f]+|\d+|\/\S+/gi, '').trim();
  if (!norm) return undefined;
  return createHash('md5').update(norm).digest('hex').slice(0, 10);
}

/** One completed tool call, as the fold sees it. */
export interface ToolCallObservation {
  toolName: string;
  input?: Record<string, unknown>;
  resultText?: string;
  /** What the agent reported: true = failed, false = succeeded, undefined = unknown. */
  failed?: boolean;
  /** SA4E-445 fix #2: the canonicalized args for tracking repeated call signatures. */
  canonicalArgs?: string;
}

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
