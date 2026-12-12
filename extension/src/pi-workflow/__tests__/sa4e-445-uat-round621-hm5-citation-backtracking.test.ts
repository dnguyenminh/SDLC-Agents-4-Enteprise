/**
 * SA4E-445 Vòng 6.2.1 (HM5) — the citation regexes must NOT backtrack.
 *
 * THE DEFECT IT FIXES (measured): the citation regexes of the compaction
 * (the FOLD text + the HEURISTIC) were
 *
 *   /([\w.@/\\-]+\.[A-Za-z][\w]*|…)/
 *
 * The path class CONTAINS `.` ⇒ the UNBOUNDED `+` swallows the dots and then
 * backtracks character by character at EVERY start position ⇒ O(n²) on a text
 * that holds no dot at all. Measured on a 40.000-char reply without a dot:
 *
 *   worker-compaction-fold-text.ts  : 1.665,8 ms → 37,3 ms  (44,7× faster)
 *   worker-compaction-heuristic.ts   : 1.850,4 ms → 44,1 ms  (42,0× faster)
 *
 * These regexes sit on the HOT PATH of the compaction (the model reply of the
 * fold + the thinking of the worker) ⇒ the O(n²) scan was the real cause of a
 * fold that took ~3,5 s (and it fed the digest timeout of HM4).
 *
 * THE RULES THIS SUITE PINS
 *   HM5-1 — the STRUCTURE: the path part of BOTH regexes is BOUNDED
 *           (`{1,260}`) ⇒ no unbounded `+` right before the `\.` (the
 *           decisive assertion — it does NOT depend on the load of the
 *           machine, it goes RED as soon as the bound is removed);
 *   HM5-2 — the BEHAVIOUR: scanning a 40.000-char text without a dot stays
 *           under 500 ms (the OLD regex needs ~1,7 s ⇒ RED).
 *
 * WHY THE REGEXES ARE READ FROM THE SOURCE (and not exported): the task is a
 * REGRESSION guard on the SHAPE of the pattern; exporting a new public API
 * only to observe it would change the production surface for the sake of a
 * test (the source of the two files IS the artifact under test).
 *
 * WHY THE TIME BUDGET IS WIDE ON PURPOSE: this suite guards the ABSENCE of
 * the O(n²) REGRESSION — it does NOT measure the performance of the product.
 * The budget (500 ms) is ~12,5× the measured cost of the fixed scan, so the
 * assertion stays green under the parallel vitest runs (23 workers).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { enforceGrounding } from '../peer/worker-compaction-fold-text.js';
import { heuristicSummary } from '../peer/worker-compaction-heuristic.js';

/** The folder of the production files (the workspace-relative root). */
const PEER = join(__dirname, '..', 'peer');
/** The bound that keeps the path part of the citation finite. */
const MAX_PATH_CHARS = 260;
/** The wide budget of the behaviour assertion (an anti-regression guard). */
const SCAN_BUDGET_MS = 500;

/** The source of ONE production file (the artifact under test). */
function sourceOf(file: string): string {
  return readFileSync(join(PEER, file), 'utf8');
}

/** The line that declares the given regex constant. */
function regexLine(source: string, name: string): string {
  const line = source.split(/\r?\n/).find((l) => l.includes(`const ${name} =`));
  expect(line, `${name} must be declared in the source`).toBeDefined();
  return line ?? '';
}

/**
 * True when the path part of the regex is BOUNDED (a `{n,m}` quantifier).
 *
 * The check is STRUCTURAL: the character class that carries the path must be
 * followed by a bounded quantifier ⇒ an unbounded `+` (the O(n²) shape) is
 * rejected. It does NOT depend on the speed of the machine.
 */
function hasBoundedPathPart(line: string): boolean {
  const quantified = /\[\\w[^\]]*\]\{(\d+),(\d+)\}/.exec(line);
  if (!quantified) return false;
  return Number(quantified[1]) === 1 && Number(quantified[2]) === MAX_PATH_CHARS;
}

/** True when an UNBOUNDED `+` sits right before the `\.` of the extension. */
function hasUnboundedPathPart(line: string): boolean {
  return /\]\+\\\./.test(line);
}

/** A text of `size` chars that holds NO dot (the worst case of the scan). */
function dotlessText(size: number): string {
  return 'x'.repeat(size);
}

/** The milliseconds ONE scan took (the clock of the process). */
function scanMs(scan: () => void): number {
  const started = process.hrtime.bigint();
  scan();
  return Number(process.hrtime.bigint() - started) / 1_000_000;
}

describe('SA4E-445 vòng 6.2.1 (HM5) — the citation regexes do NOT backtrack', () => {
  it('(HM5-1) the path part of BOTH citation regexes is BOUNDED (no O(n²))', () => {
    const foldLine = regexLine(sourceOf('worker-compaction-fold-text.ts'), 'CITATION_RE');
    const heuristicLine = regexLine(sourceOf('worker-compaction-heuristic.ts'), 'CITATION_TEST_RE');
    expect(hasBoundedPathPart(foldLine), `fold-text CITATION_RE is not bounded: ${foldLine}`).toBe(true);
    expect(hasBoundedPathPart(heuristicLine), `heuristic CITATION_TEST_RE is not bounded: ${heuristicLine}`).toBe(true);
    // The decisive shape: an unbounded `+` right before the `\.` is the O(n²).
    expect(hasUnboundedPathPart(foldLine), `fold-text CITATION_RE has an unbounded path part: ${foldLine}`).toBe(false);
    expect(hasUnboundedPathPart(heuristicLine), `heuristic CITATION_TEST_RE has an unbounded path part: ${heuristicLine}`).toBe(false);
  });

  it('(HM5-2) scanning a 40.000-char text WITHOUT a dot stays under 500 ms', () => {
    const text = dotlessText(40_000);
    const foldMs = scanMs(() => enforceGrounding(text, []));
    const heuristicMs = scanMs(() => heuristicSummary(text));
    // The budget is WIDE on purpose: this guards the ABSENCE of the O(n²)
    // regression (the OLD regex needs ~1,7 s ⇒ RED), it is NOT a measurement
    // of the performance of the product.
    expect(foldMs, `the grounding scan took ${foldMs.toFixed(1)} ms (the O(n²) regression?)`).toBeLessThan(SCAN_BUDGET_MS);
    expect(heuristicMs, `the heuristic scan took ${heuristicMs.toFixed(1)} ms (the O(n²) regression?)`).toBeLessThan(SCAN_BUDGET_MS);
  });

  it('(HM5-3) the bounded regexes STILL detect the real citations', () => {
    const folded = [
      '- src/a.ts:12 the null deref is real',
      '- backend/src/agent/negotiation/negotiation-constants.ts:99 invented',
    ].join('\n');
    const grounded = enforceGrounding(folded, ['src/a.ts']);
    expect(grounded).toContain('src/a.ts:12');
    expect(grounded).toContain('negotiation-constants.ts:99');
    const heuristic = heuristicSummary('the worker found a null deref in src/a.ts:12 on boot, the guard is missing.');
    expect(heuristic.context).toContain('src/a.ts:12');
  });
});
