/**
 * SA4E-454 dot 8.5 Muc 6 — the SUBSECTION anchor of a bullet verdict (split
 * out of report-sanitize.ts — one concern per file).
 *
 * LIVE EVIDENCE (`dfbfb54d`, F-01): `### 🔴 Lỗi #1` carried
 * `- **File:** extension/src/ai-context-commands.ts:50-52` and the
 * `- **Source:** [#658939] (… CONFIRMED)` marker 5 lines below — the block
 * scan FROM the marker killed the host-verified finding. The fix: a marker
 * BULLET inside a `###` subsection whose `- **File:** path:line` verifies on
 * disk (file exists, line in range) is re-checked over the WHOLE subsection
 * and anchored inline instead of downgraded. SA4E-450 untouched: a fabricated
 * file / an unverifiable line / a subsection with no citation downgrades 100%.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { blockFailure } from './report-block-verdict.js';
import { isUnanchoredVerdict } from './report-verdict-anchor.js';

/** The start of the ENCLOSING `###` subsection of a bullet marker line. */
export function subsectionStartOf(lines: readonly string[], i: number): number {
  for (let j = i - 1; j >= 0; j--) {
    if (/^#{1,6}\s/.test(lines[j]!)) return j;
  }
  return i;
}

/**
 * The `- **File:** \`path:line\`` citation ABOVE the marker INSIDE the same
 * subsection, VERIFIED ON DISK (file exists, line in range). Undefined when
 * there is none / the line is out of range / the file is unreadable.
 */
export function verifiedFileLineAbove(
  lines: readonly string[], sub: number, i: number, root: string,
): string | undefined {
  for (let j = i - 1; j > sub; j--) {
    const m = /\*\*File:\*\*\s*`?([^`\n]+?)`?\s*$/.exec(lines[j] ?? '');
    if (!m) continue;
    const raw = m[1]!.trim();
    const range = /([A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+):(\d+)(?:-(\d+))?/.exec(raw);
    if (!range) continue;
    try {
      const abs = path.resolve(root, range[1]!);
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
      const total = fs.readFileSync(abs, 'utf8').split('\n').length;
      const start = Number(range[2]!);
      const end = Number(range[3] ?? range[2]!);
      if (start >= 1 && start <= total && end >= 1 && end <= total) return raw;
    } catch { /* unreadable ⇒ not a verified citation */ }
  }
  return undefined;
}

/**
 * TRUE when the marker bullet is RESCUED by its subsection: the `- **File:**`
 * citation verifies on disk AND the whole subsection passes `blockFailure` —
 * the marker line is anchored INLINE (out mutated) and the caller must SKIP
 * the downgrade.
 */
export function trySubsectionRescue(
  lines: readonly string[], out: string[], i: number, end: number, root: string,
): boolean {
  if (!/^\s*(?:[-*•]|\d+[.)])/.test(lines[i]!.trim())) return false;
  const sub = subsectionStartOf(lines, i);
  if (sub >= i) return false;
  const cite = verifiedFileLineAbove(lines, sub, i, root);
  if (!cite) return false;
  if (blockFailure(lines.slice(sub, end).join('\n'), root)) return false;
  if (isUnanchoredVerdict(out, i)) out[i] = `${out[i]} (\`${cite}\`)`;
  return true;
}