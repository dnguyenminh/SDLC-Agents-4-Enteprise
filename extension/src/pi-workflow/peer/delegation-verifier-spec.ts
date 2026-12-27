/**
 * SA4E-445 AA2 — the VERIFIER SPEC builder (capped + cleaned findings).
 *
 * Extracted from delegation-specs.ts to keep that file ≤200 lines.
 */
import { PROTOCOL_LINES_HEADER } from './worker-report-protocol-lines.js';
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
 *
 * SA4E-445 r23 — THE CITED LINES ARE ALWAYS THE BRIEF.
 * LIVE EVIDENCE (r23, tabs `0371e03a` / `1a3227ee`): the verifier read SIX
 * WHOLE files (582 lines ≈ 8K tokens) on top of a 4.2 KB brief ⇒ the 16K
 * worker crossed the 70 % headroom brake ⇒ the SDK aborted the turn
 * ("Operation aborted", `stopReason = error`) ⇒ the report was LOST ⇒ the
 * host shipped `[INCOMPLETE SYNTHESIS …]` ⇒ the row was DIRTY in G4.
 * The prose of the reviewer's report is what pushed it there — the verifier
 * only ever needs the lines that carry a citation.
 */
export function capVerifierFindings(findings: string, maxChars = MAX_VERIFIER_INPUT_CHARS): string {
  const raw = (findings ?? '').replace(THINK_BLOCK_RE, '').replace(TEMP_KB_TAIL_RE, '').trim();
  const cited = citationLines(raw);
  const joined = cited.join('\n');
  if (joined.length > 0) return joined.slice(0, maxChars);
  return raw.slice(0, maxChars);
}

/**
 * The verifier BRIEF (the task text).
 *
 * SA4E-445 vá 4 (P0, mục 2b): the sentinel must match the verdict — a
 * verifier that refutes EVERY finding but ends with `FINDINGS: 1` was
 * published as `VERIFIED (confirmed by verifier)` (LIVE EVIDENCE, session
 * `979fa5f4`, tab `4eaa896a`, kb `#653432`).
 *
 * SA4E-445 r23 — THE BRIEF BOUNDS BOTH THE READS AND THE OUTPUT.
 * LIVE EVIDENCE (r23, tab `47386fe1`): the verifier read whole files and
 * then wrote a 12.997-char analysis in ONE turn ⇒ `stop = length` ⇒ the
 * scorecard flagged the row "forced turn chết stop=length" (G4 = 69 %).
 * The budget of a 16K model is spent by the OUTPUT, so the brief must say
 * how long the answer may be — the report protocol alone ("one line per
 * finding") was ignored by the model.
 */
function verifierTask(input: string): string {
  return (
    `VERIFY these findings against the REAL source — do not trust them blindly:\n\n${input}\n\n` +
    `READ ONLY the cited lines: for EACH finding call read_code_block on the cited file with a range of <=10 lines around the cited line. ` +
    `ALWAYS pass the EXACT full workspace-relative path verbatim as written in the findings above ` +
    `(never strip directory prefixes to a bare filename, and never invent or copy any path not listed above). ` +
    `Do NOT read whole files, do NOT read any other file, do NOT use code_search unless the cited line moved. ` +
    `For EACH finding: return [CONFIRMED] (symptom really exists - quote the evidence line), ` +
    `[REFUTED] (wrong/stale/invented - say why) or [CORRECTED] (real but details wrong - give the right file:line). ` +
    `Your FIRST action must be a tool call. ` +
    `Your report MUST be at most 10 lines: ONE line per finding, no preamble, no re-analysis, no restating the code. ` +
    `End with "FINDINGS: <n>" where <n> counts ONLY the findings you CONFIRMED ` +
    `(if you refuted every finding, end with "FINDINGS: 0").`
  );
}

/**
 * SA4E-454 dot 8.4 — split the `[HOST-VERIFIED FINDINGS …]` block (full
 * workspace-relative `file_path:start-end` lines, appended by the report
 * protocol) out of the worker report so the brief can lead with it.
 */
function splitHostVerified(findings: string): { rest: string; block?: string } {
  const text = findings ?? '';
  const idx = text.indexOf(PROTOCOL_LINES_HEADER);
  if (idx < 0) return { rest: text };
  return { rest: text.slice(0, idx).trim(), block: text.slice(idx).trim() };
}

/** Verifier spec: a FRESH agent re-checks the findings against real source. */
export function buildVerifierSpec(spec: WorkerSpec, findings: string): WorkerSpec {
  // SA4E-454 dot 8.4: the HOST-VERIFIED full-path block goes FIRST — the Doer's
  // prose cites bare filenames and the verifier must not depend on them
  // (dogfood 2026-12-16: read_code_block("WaitForText.ts") → OUT_OF_SCOPE).
  const { rest, block } = splitHostVerified(findings);
  const cited = capVerifierFindings(rest);
  const input = block ? `${block}\n\n${cited}` : cited;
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