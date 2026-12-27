/**
 * SA4E-445 — the WORKER PROMPTS (one place, one contract).
 *
 * Every continuation turn tells the worker what to do next AND what shape its
 * final report must have. Keeping the prompts in one file stops the format
 * from drifting between the continuation paths — the SA4E-445 lesson: the
 * round spec said "use code_search", the brief footer said "use ls", and the
 * worker followed the footer.
 *
 * SA4E-445 fix #6 — every "return the final report" prompt ends with the
 * INTERNAL-layer contract: ENGLISH + the `FINDINGS: <n>` protocol line. The
 * report is a protocol artifact; the coordinator localises it for the user.
 */
import { WORKER_EXECUTE_NOW, WORKER_REPORT_FORMAT } from './worker-tool-guidance.js';
import { WORKER_INTERNAL_LANGUAGE, buildWorkerReportProtocol } from './worker-report-protocol.js';
import { WORKER_CONCLUSION_DIRECTIVE, WORKER_CONCLUSION_NOTE } from './models/worker-conclusion.js';

/** The suffix every "return the final report" prompt carries. */
const FINAL_REPORT_SUFFIX = `${WORKER_INTERNAL_LANGUAGE}${buildWorkerReportProtocol('audit')}`;

/**
 * SA4E-445 PHẦN 11 (EE5) — the CONCLUSION NOTE.
 *
 * THE REACHABILITY DEFECT:
 *   the `WORKER_CONCLUSION_DIRECTIVE` was only in the headroom + synthesis
 *   prompts — the two prompts that run AFTER the brake. During the
 *   exploration the worker was never told to record a conclusion, so the
 *   PRIMARY source of the `Decisions` section (the worker's OWN grounded
 *   conclusions) could not exist at trip time: the block could only ever
 *   show the digest, i.e. the fallback.
 *
 * THE NOTE (a NOTE, not a report request):
 *   the worker keeps working — it only records one extra line per
 *   conclusion, so the host can keep the conclusion when the context is
 *   compacted. It is placed BEFORE the report format so the `FINDINGS: <n>`
 *   protocol line stays the LAST thing the model reads.
 *
 *   The note also rides in the worker TASK (`delegation-specs.ts`), so the
 *   exploration prompt carries it too.
 */

/** Continuation sent when the worker stopped at intent (0 tools, no findings). */
export const WORKER_CONTINUATION_PROMPT =
  `You have not used any tools yet. ${WORKER_EXECUTE_NOW} ${WORKER_CONCLUSION_NOTE}${WORKER_REPORT_FORMAT}`;

/** Continuation when the worker reported findings WITHOUT verifying them. */
export const WORKER_VERIFY_FINDINGS_PROMPT =
  'You reported findings without using any tools. Verify EVERY claim now: read each ' +
  'file:line you mentioned with read_code_block (locate it with code_search) against the REAL source. Correct or remove anything you cannot ' +
  'confirm, then return the verified final report — ONE line per finding: "FINDING: <file>:<line> — symptom — root cause". ' +
  'Your FIRST action must be a tool call. ' +
  FINAL_REPORT_SUFFIX;

/** Continuation when the worker stopped after only 1–2 tool calls. */
export const WORKER_MORE_EVIDENCE_PROMPT =
  'You stopped after very few tool calls — the task is not fully verified yet. Continue: ' +
  'inspect the remaining relevant code and run the checks the task asks for (code_search + ' +
  'read_code_block on the real source, do not guess). When you are done, return the COMPLETE final report as ' +
  '"FINDING: <file>:<line> — symptom — root cause" findings. ' +
  WORKER_CONCLUSION_NOTE + FINAL_REPORT_SUFFIX;

/** Continuation after a TOOL_BUDGET batch checkpoint (25 calls, new batch free). */
export const WORKER_BATCH_CONTINUE_PROMPT =
  'A fresh tool batch is now available. Continue the task with the remaining scope — keep ' +
  'using tools. Record findings in the evidence store as you go. Only when the task is ' +
  `FULLY done, return the final report as "FINDING: <file>:<line> — symptom — root cause" findings. ${WORKER_CONCLUSION_NOTE}${FINAL_REPORT_SUFFIX}`;

/**
 * SA4E-445 FIX — the TOKEN HEADROOM is a HARD STOP, not a checkpoint.
 *
 * The old text ("re-read anything you still need") is what made the live
 * worker loop: it re-read the same 4 files 7.6× until the context died. The
 * headroom trip now goes straight to the synthesis turn, so this prompt only
 * survives as the safety net of any other path that reaches it — and it must
 * NOT ask for a re-read.
 */
export const WORKER_HEADROOM_CONTINUE_PROMPT =
  'The context budget is exhausted. Do NOT call any more tools and do NOT re-read anything: ' +
  'write the final report now from the lines you already read, as "FINDING: <file>:<line> — symptom — root cause" ' +
  `findings. If you verified nothing, say so explicitly and list what you checked. ${WORKER_CONCLUSION_DIRECTIVE} ${FINAL_REPORT_SUFFIX}`;

/** Final synthesis once the round cap is reached while still tripped. */
export const WORKER_SYNTHESIS_PROMPT =
  'Write your FINAL report now. Based ONLY on what you have already read with tools, write it: up to 5 concrete findings as ' +
  `"FINDING: <file>:<line> — symptom — root cause". If you found nothing concrete, say so explicitly and ` +
  `list what you checked. Do NOT call any more tools. ${WORKER_CONCLUSION_DIRECTIVE} ${FINAL_REPORT_SUFFIX}`;

/**
 * SA4E-411 (12-Factor P2-2) — the golden-test surface.
 *
 * A single frozen record of every worker continuation prompt so the golden
 * test can assert the WHOLE contract in one place. This is an EXPORT-ONLY
 * aggregation: it references the same string constants above and never
 * changes what any runtime path sends to the worker.
 */
export const WORKER_PROMPTS = {
  continuation: WORKER_CONTINUATION_PROMPT,
  verifyFindings: WORKER_VERIFY_FINDINGS_PROMPT,
  moreEvidence: WORKER_MORE_EVIDENCE_PROMPT,
  batchContinue: WORKER_BATCH_CONTINUE_PROMPT,
  headroomContinue: WORKER_HEADROOM_CONTINUE_PROMPT,
  synthesis: WORKER_SYNTHESIS_PROMPT,
} as const;
