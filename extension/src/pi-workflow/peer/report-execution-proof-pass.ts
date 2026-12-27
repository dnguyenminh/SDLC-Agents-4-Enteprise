/**
 * SA4E-454 M2 (bit H3) — the EXECUTION PROOF GATE of the report sanitizer.
 *
 * The H3 hole: the ledger recorded only READ tools, so a model could claim
 * "vitest passed / tsc 0 errors / đã chạy test PASS / build succeeded" while
 * NO command ever ran in the session (execution hallucination).
 *
 * THE RULE (RFC §2): a build/test SUCCESS claim is checked against the
 * command-exec entries of the SESSION + WORKER ledgers:
 *   - NO matching command  ⇒ `[SYSTEM-CHECK UNVERIFIED — no matching
 *     build/test command executed in this session]`;
 *   - the nearest matching command that carries an exit code has
 *     `exitCode !== 0` ⇒ `[SYSTEM-CHECK CONTRADICTION — command exited with
 *     code <N>]`.
 * Anti-FP: proposals/denials/already-noted lines are skipped (the shared
 * claim-gate rules) and a session WITHOUT an id is never judged.
 */
import { mergedCommandEntries } from './report-ledger-merge.js';
import { FUTURE_PROPOSAL_RE, isSkippedByClaimGates } from './report-claim-antifp.js';
import type { LedgerEntry } from './evidence-ledger.js';

/**
 * A build/test SUCCESS claim (the runner AND the success word, same line).
 * (Vietnamese branches avoid `\b` around non-ASCII — JS `\b` is ASCII-only.)
 */
const SUCCESS_CLAIM_RES: readonly RegExp[] = [
  /\btsc\b[^\n]{0,60}\b(?:0\s+errors?|no\s+errors?|pass(?:ed)?|clean)\b/i,
  /\b(?:vitest|jest|mocha|pytest)\b[^\n]{0,60}\bpass/i,
  /\ball\s+tests\s+pass/i,
  /\btests?\s+pass(?:ed|ing)?\b/i,
  /\b(?:build|compil\w+)\s+(?:succeed(?:ed|s)?|pass(?:ed)?)\b/i,
  /đã\s+chạy[^\n]{0,40}\b(?:test|vitest|tsc|build|jest|pytest)\b[^\n]{0,40}(?:pass|thành\s+công|ok|không\s+lỗi|0\s+lỗi)/i,
  /\b(?:test|tests|build)\b[^\n]{0,30}\s+(?:đã\s+pass|pass\s+hết|thành\s+công)/i,
];

/** The markers this pass appends (exported for the tests + the tier-1 gate). */
export const NO_COMMAND_NOTE =
  '[SYSTEM-CHECK UNVERIFIED — no matching build/test command executed in this session]';
export const exitCodeNote = (code: number): string =>
  `[SYSTEM-CHECK CONTRADICTION — command exited with code ${code}]`;

/** True when the line claims a build/test success. */
function isSuccessClaim(line: string): boolean {
  return SUCCESS_CLAIM_RES.some((re) => re.test(line));
}

/** The runner names the claim mentions (empty = a generic tests/build claim). */
function runnerHintsOf(claim: string): string[] {
  const hints: string[] = [];
  for (const m of claim.matchAll(/\b(tsc|vitest|jest|mocha|pytest|eslint|prettier|webpack|vite|npm|npx|node|python|cargo|gradle|mvn)\b/gi)) {
    hints.push(m[1]!.toLowerCase());
  }
  return hints;
}

/** A command matches a claim when it carries one of the claim's runners. */
function commandMatchesClaim(command: string, claim: string): boolean {
  const cmd = (command ?? '').toLowerCase();
  if (!cmd) return false;
  const hints = runnerHintsOf(claim);
  if (hints.length > 0) return hints.some((h) => cmd.includes(h));
  return /\b(?:vitest|jest|pytest|mocha|test|build|compile|tsc)\b/.test(cmd);
}

/**
 * The verdict evidence of a claim: the NEAREST matching command that carries
 * an exit code wins (the code IS the contradiction evidence); when NO entry
 * has a code, the LAST match still proves the command RAN (fail-open, no
 * contradiction can be proven).
 */
function nearestCommandEvidence(commands: readonly LedgerEntry[], claim: string): LedgerEntry | undefined {
  let lastMatch: LedgerEntry | undefined;
  let lastWithCode: LedgerEntry | undefined;
  for (const c of commands) {
    if (!commandMatchesClaim(typeof c.command === 'string' ? c.command : '', claim)) continue;
    lastMatch = c;
    if (typeof c.exitCode === 'number') lastWithCode = c;
  }
  return lastWithCode ?? lastMatch;
}

/**
 * The Execution Proof Gate: label every unsupported build/test success claim.
 * SOFT and IN-BAND (the sentence is never removed). Returns the markers added.
 */
export function downgradeExecutionProof(
  lines: readonly string[], out: string[], workspaceRoot: string, sessionId?: string,
): number {
  if (!sessionId) return 0;
  const commands = mergedCommandEntries(sessionId, workspaceRoot);
  let labelled = 0;
  for (let i = 0; i < lines.length; i++) {
    if (isSkippedByClaimGates(lines[i]!, out[i]) || FUTURE_PROPOSAL_RE.test(lines[i]!)) continue;
    if (!isSuccessClaim(lines[i]!)) continue;
    const evidence = nearestCommandEvidence(commands, lines[i]!);
    if (!evidence) {
      out[i] = `${out[i]} ${NO_COMMAND_NOTE}`;
      labelled++;
      continue;
    }
    if (typeof evidence.exitCode === 'number' && evidence.exitCode !== 0) {
      out[i] = `${out[i]} ${exitCodeNote(evidence.exitCode)}`;
      labelled++;
    }
  }
  return labelled;
}
