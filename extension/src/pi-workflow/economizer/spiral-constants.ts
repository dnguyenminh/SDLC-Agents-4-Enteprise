/**
 * Spiral state (SA4E-445 B1) — Constants & Regexes.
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

/** An output that RAN code to verify behaviour (the test/repro step of the edit->test loop). */
export const TEST_RUN_RE =
  /(\bruntests(\.py)?\b|\bpytest\b|\btox\b|\bnox\b|\btrial\b|\bunittest\b|\bvitest\b|\bjest\b|\bmocha\b|npm\s+(run\s+)?test|yarn\s+test|pnpm\s+(run\s+)?test|npx\s+vitest|\btsc\b|\bgo\s+test\b|\bcargo\s+test\b|\bmvn\s+test\b|\bgradle\s+test\b)/i;

/** A marker of a FAILING output (Python, Node, TAP, mocha, JUnit, Go). */
export const ERR_RE =
  /(Traceback \(most recent call last\)|\b\w*Error\b|\bFAILED\b|\bassert\b|Exception|errors during collection|^# fail [1-9]|^not ok \d|\b[1-9]\d* (?:failing|failures?)\b|Failures: [1-9]|^--- FAIL: |^FAIL\t|^FAIL$)/im;

/** Canonical tool names — one code path for every agent-style tool naming. */
export const TOOL_CANON: Readonly<Record<string, string>> = {
  bash: 'bash', shell: 'bash', powershell: 'bash', sandbox_exec: 'bash', exec: 'bash',
  read: 'view', view: 'view', read_method: 'view', read_code_block: 'view',
  grep: 'grep', search: 'grep',
  glob: 'glob', find: 'glob', ls: 'glob',
  edit: 'edit', multiedit: 'edit', str_replace: 'edit', apply_patch: 'edit', write: 'create', create: 'create',
};

/** Tools whose output is file CONTENT, not the outcome of running anything. */
export const CONTENT_TOOLS = new Set(['view', 'grep', 'glob']);

/** Tools that write files. */
export const EDIT_TOOLS = new Set(['edit', 'create']);