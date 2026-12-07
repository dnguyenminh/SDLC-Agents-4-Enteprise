/**
 * SA4E-445 AA2 — the VERIFIER SPEC builder (capped + cleaned findings).
 *
 * Extracted from delegation-specs.ts to keep that file ≤200 lines.
 */
import type { WorkerSpec } from './delegation-types.js';

/** SA4E-445 AA2: the max chars of the findings embedded in a verifier brief. */
export const MAX_VERIFIER_INPUT_CHARS = 4000;

/** The lines that carry a CITATION (the verifier needs them, the prose does not). */
const CITATION_LINE_RE = /(?:^|[^\w])[\w./-]+\.[a-z]{1,5}:\d+|\bF-\d{2}\b|\bFINDINGS:/i;

/** A `file:line` citation anywhere in the text (a backtick/quote may precede it). */
const FILE_LINE_RE = /(?:^|[^\w])[\w./-]+\.[a-z]{1,5}:\d+/i;

/** True when the text cites at least one `file:line` (a verifiable claim). */
export function hasFileLineCitation(text: string): boolean {
  return FILE_LINE_RE.test(text ?? '');
}

/** The raw `think` block of an unstructured reply (never fed to a verifier). */
const THINK_BLOCK_RE = /<think>[\s\S]*?<\/think>/gi;

/** The Temp-KB cross-validation tail of a reply (noise for the verifier). */
const TEMP_KB_TAIL_RE = /\[TEMP-KB CROSS-VALIDATION:[\s\S]*$/i;

/** The citation lines of a reply (the verifier only needs the cited facts). */
function citationLines(findings: string): string[] {
  return findings
    .split('\n')
    .map((l) => l.replace(THINK_BLOCK_RE, '').trim())
    .filter((l) => l.length > 0 && CITATION_LINE_RE.test(l));
}

/**
 * SA4E-445 AA2 — the findings text a verifier receives (capped + cleaned).
 *
 * LIVE EVIDENCE: the Round-2 verifier briefs were 16.8–19.4 KB — they blew
 * the bus limit (PEER_010) and the verifier died at 0 ms. The verifier only
 * needs the CITED lines; the prose, the raw `think` and the Temp-KB tail
 * are noise that ate the whole window.
 */
export function capVerifierFindings(findings: string, maxChars = MAX_VERIFIER_INPUT_CHARS): string {
  const raw = (findings ?? '').replace(THINK_BLOCK_RE, '').replace(TEMP_KB_TAIL_RE, '').trim();
  if (raw.length <= maxChars) return raw;
  const cited = citationLines(raw);
  const joined = cited.join('\n');
  if (joined.length > 0 && joined.length <= maxChars) return joined;
  if (joined.length > maxChars) return joined.slice(0, maxChars);
  return raw.slice(0, maxChars);
}

/**
 * The verifier BRIEF (the task text).
 *
 * SA4E-445 vá 4 (P0, mục 2b): the sentinel must match the verdict — a
 * verifier that refutes EVERY finding but ends with `FINDINGS: 1` was
 * published as `VERIFIED (confirmed by verifier)` (LIVE EVIDENCE, session
 * `979fa5f4`, tab `4eaa896a`, kb `#653432`).
 */
function verifierTask(input: string): string {
  return (
    `VERIFY these findings against the REAL source — do not trust them blindly:\n\n${input}\n\n` +
    `For EACH finding: read the cited lines with read_code_block (locate with code_search if the line moved) and return ` +
    `[CONFIRMED] (symptom really exists — quote the evidence line), ` +
    `[REFUTED] (wrong/stale/invented — say why) or [CORRECTED] (real but details wrong — give the right file:line). ` +
    `Return the verified list. Your FIRST action must be a tool call. ` +
    `End with "FINDINGS: <n>" where <n> counts ONLY the findings you CONFIRMED ` +
    `(if you refuted every finding, end with "FINDINGS: 0").`
  );
}

/** Verifier spec: a FRESH agent re-checks the findings against real source. */
export function buildVerifierSpec(spec: WorkerSpec, findings: string): WorkerSpec {
  const input = capVerifierFindings(findings);
  return {
    role: spec.role,
    title: `${spec.title} (verify)`,
    verifier: true,
    // SA4E-445 fix #7: the verifier owns a DISTINCT scope key — it verifies
    // the cited lines, it does not re-review the scope. The reviewer of the
    // same scope is already terminal when a verifier is spawned.
    ...(spec.scope ? { scope: `${spec.scope} (verify)` } : {}),
    attempt: 1,
    task: verifierTask(input),
  };
}