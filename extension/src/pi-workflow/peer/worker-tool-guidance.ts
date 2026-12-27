/**
 * SA4E-445 v2.7 — ONE tool-usage guidance shared by every worker prompt
 * (brief footer, peer envelope, round specs, verifier, continuations).
 *
 * UAT (tab f2308633): the round spec said "use code_search + read_code_block,
 * NOT find/ls/read" while the brief footer and envelope said "FIRST action
 * MUST be ls/read/grep" — workers followed the latter, read whole files and
 * never used the code-intel / memory tools. A single source removes the conflict.
 *
 * SA4E-445 fix #6 — this file also owns the INTERNAL-layer language contract
 * (the worker reports in English) and the report PROTOCOL (the trailing
 * "FINDINGS: <n>" line). Both are appended to EVERY worker prompt through
 * WORKER_REPORT_FORMAT, so a worker can never be spawned without them.
 */
import { WORKER_INTERNAL_LANGUAGE, buildWorkerReportProtocol } from './worker-report-protocol.js';

/** How to locate and read code (code-intel + memory first, file tools last). */
export const WORKER_TOOL_GUIDANCE =
  'MANDATORY TOOL ORDER: (0) If a [PRE-FETCHED MODULE CONTEXT] block is present, start from its REAL FILES list — do NOT call ls to rediscover those paths; ' +
  '(1) Check prior knowledge first with mem_search, and locate code with code_search (symbols → file:line) or get_curated_context (code + KB in one call); ' +
  // SA4E-445 BB5: the live run read 3–4 blocks per turn (3.500–4.500 tok) and
  // hit the 70% brake BEFORE it could record a finding (submit_finding 0/175).
  '(2) Read 1–2 targeted ranges per turn (<= 80 lines each), analyze them, and call submit_finding IMMEDIATELY on any real defect BEFORE reading more files ' +
  '(batching 4 large reads at once triggers context eviction before you can submit); ' +
  '(2b) RECORD VERIFIED BUGS IMMEDIATELY: as soon as you spot a real defect in lines you JUST read with read_code_block ' +
  '(BEFORE moving to other files or hitting eviction), call submit_finding({ file_path, start_line, end_line, quoted_code, ' +
  'symbol, severity, symptom, root_cause }). The host checks your quote against disk in <5ms; if REJECTED, fix and re-submit. ' +
  '(3) Use ls only to list a directory inside your scope and grep for an exact text match; never guess file paths. code_search finds declared symbols only; for usages or text use grep.';

/** Imperative first-action directive (small models otherwise stop at intent). */
export const WORKER_EXECUTE_NOW =
  'EXECUTE NOW — do NOT reply with a plan or intent. Your FIRST action MUST be a tool call. ' +
  WORKER_TOOL_GUIDANCE;

/** How a worker reports (no count cap — report everything you verified).
 *
 * SA4E-445 (live r20) — THE REPORT FORMAT IS THE PROTOCOL FORMAT:
 *   the old text asked for `"file:line — symptom — root cause"` while the
 *   conclusion directive + the qa ROLE LENS asked for
 *   `"FINDING: <file>:<line>"` ⇒ the worker followed the REPORT format, wrote
 *   `**F-01** — path:21 — symptom — root cause` and the host's conclusion
 *   parser found NOTHING (the report carried no protocol line) ⇒ the golden
 *   claim was invisible to the coordinator AND to the scorecard
 *   (`claimedScopes: 0`). ONE format now: the report line IS the protocol
 *   line — `FINDING: <file>:<line> — symptom — root cause`.
 */
export const WORKER_REPORT_FORMAT =
  WORKER_INTERNAL_LANGUAGE +
  'Report every concrete finding as ONE line "FINDING: <file>:<line> — symptom — root cause". Every finding MUST cite a file ' +
  'you ACTUALLY read with a tool this session; mark anything you could not read as "unverified". ' +
  'If you find nothing, say so explicitly and list what you checked. ' +
  'If a finding was ACCEPTED by submit_finding, keep its findingId on the same line ("FINDING: <file>:<line> [F-04]"). ' +
  buildWorkerReportProtocol('audit');
