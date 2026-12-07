/**
 * SA4E-445 PHẦN 12 (FF8) — the DECISIONS + CONTEXT sections of the block.
 *
 * (Split out of `worker-compaction-block-sections.ts` — the file grew past
 * the 200-line standard in this phase; the section CONTENT is a concern of
 * its own.)
 *
 * THE SOURCES (the honest chain, never a fabrication):
 *   - `Decisions`  = the worker's OWN grounded conclusions (the host checks
 *                    every citation against the real source on disk), else
 *                    the digest, else `(none yet)`;
 *   - `Important Context` = the host-verified findings, else the digest.
 *
 * SA4E-445 PHẦN 12 (FF8) — THE SAME CONCLUSION TWICE:
 *   the worker often writes a conclusion in its thinking AND repeats it in
 *   the result text; the block then showed it twice and the duplicate ate
 *   the budget of a section that has only 600 chars.
 */
import { verifyConclusions } from './worker-conclusion-verify.js';
import { pathKey } from './worker-path-key.js';
import { parseConclusions } from './models/worker-conclusion.js';
import { buildDecisionsSection, buildImportantContextSection, packLines } from './worker-compaction-block-content.js';
import type { CompactionSummary } from './models/compaction-summary.js';
import type { WorkerConclusion } from './models/worker-conclusion.js';
import type { VerifiedFindingRecord } from './models/structured-finding.js';

/** The budget of the `Decisions` section (chars). */
const DECISIONS_BUDGET = 600;
/** The budget of the `Important Context` section (chars). */
const CONTEXT_BUDGET = 400;

/** The conclusions WITHOUT the duplicates (the same line in thinking + result). */
function dedupeConclusions(conclusions: readonly WorkerConclusion[]): WorkerConclusion[] {
  const seen = new Set<string>();
  const out: WorkerConclusion[] = [];
  for (const c of conclusions) {
    const key = `${c.kind}|${pathKey(c.file_path)}|${c.line}|${c.text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

/** The `Decisions` — the worker's OWN grounded conclusions, else the digest. */
export function decisionsLines(
  sessionId: string, workspaceRoot: string, resultText: string, thinking: string, summary?: CompactionSummary,
): string[] {
  const conclusions = dedupeConclusions([...parseConclusions(resultText), ...parseConclusions(thinking)]);
  if (conclusions.length) {
    const grounded = buildDecisionsSection(verifyConclusions(sessionId, workspaceRoot, conclusions));
    if (grounded !== '(none yet)') return grounded.split('\n');
  }
  const fromDigest = packLines(summary?.decisions ?? [], DECISIONS_BUDGET);
  return fromDigest.length ? fromDigest : ['(none yet)'];
}

/** The `Important Context` — the host-verified findings, else the digest context. */
export function importantContextLines(
  findings: readonly VerifiedFindingRecord[], summary?: CompactionSummary,
): string[] {
  if (findings.length) return buildImportantContextSection(findings).split('\n');
  const fromDigest = packLines(summary?.context ?? [], CONTEXT_BUDGET);
  return fromDigest.length ? fromDigest : ['(none yet)'];
}
