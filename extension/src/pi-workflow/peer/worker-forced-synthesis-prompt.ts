/**
 * SA4E-445 fix #6: protocol-specific forced synthesis prompts.
 *
 * Different task types (audit/measurement/synthesis) need different report protocols:
 * - audit: requires FINDINGS: <n> sentinel, file:line — symptom — root cause format
 * - measurement: FINDINGS sentinel OPTIONAL, returns measured data/JSON
 * - synthesis: FINDINGS sentinel OPTIONAL, returns synthesis/summary
 */
import type { VerifiedFindingRecord } from './models/structured-finding.js';
import type { WorkerTurnResult, WorkerLoopSessionContext } from './worker-work-loop-types.js';

/** The head of every forced synthesis turn (tools disabled, report-only). */
const FORCED_SYNTHESIS_HEAD =
  'STOP internal monologue NOW. Tools are DISABLED — do NOT plan any further reads. ';
/** The raw tool-call XML rescue clause (Vòng 6 trụ cột 4) — present in EVERY protocol. */
const NEVER_EMIT_XML = 'NEVER emit <tool_call> or XML tags — output plain markdown text ONLY.';

/**
 * Build the protocol-specific instruction for forced synthesis based on task type.
 */
export function buildForcedSynthesisProtocol(taskType: 'audit' | 'measurement' | 'synthesis'): string {
  switch (taskType) {
    case 'audit':
      return 'Output ONLY the final report in 15 lines max: each verified bug as "file:line — symptom — root cause" ' +
        '(or list your accepted finding IDs). If you have NO accepted finding or cannot see exact lines, ' +
        'output "FINDINGS: 0" and list only files from FILES YOU READ. Never invent a citation or call placeholder tools. ' +
        'No speculation, no code reconstruction from memory. End with "FINDINGS: <n>". ' +
        'NEVER emit <tool_call> or XML tags — output plain markdown text ONLY.';
    case 'measurement':
      return 'RETURN the measured data/JSON as your final output. The "FINDINGS: <number>" sentinel is OPTIONAL for measurement tasks — include it only if you also performed an audit within the same task.';
    case 'synthesis':
      return 'RETURN the synthesis/summary as your final output. The "FINDINGS: <number>" sentinel is OPTIONAL for synthesis tasks — include it only if you also performed an audit within the same task.';
    default:
      return 'Output ONLY the final report in 15 lines max: each verified bug as "file:line — symptom — root cause" ' +
        '(or list your accepted finding IDs). If you have NO accepted finding or cannot see exact lines, ' +
        'output "FINDINGS: 0" and list only files from FILES YOU READ. Never invent a citation or call placeholder tools. ' +
        'No speculation, no code reconstruction from memory. End with "FINDINGS: <n>". ' +
        'NEVER emit <tool_call> or XML tags — output plain markdown text ONLY.';
  }
}

/**
 * Build the complete forced synthesis prompt for a given task type.
 */
export function buildForcedSynthesisPrompt(
  taskType: 'audit' | 'measurement' | 'synthesis',
  ids: string,
  scope: string,
  evidence: string,
): string {
  // The protocol-specific report format (audit keeps the legacy phrases verbatim).
  const protocol = buildForcedSynthesisProtocol(taskType);
  const xmlClause = protocol.includes(NEVER_EMIT_XML) ? '' : ` ${NEVER_EMIT_XML}`;
  const baseDirective = FORCED_SYNTHESIS_HEAD + protocol + xmlClause + (ids ? ' ' + ids : '');
  return [baseDirective, scope, evidence].filter((s) => s.length > 0).join('\n');
}

/**
 * SA4E-445 BB1 — the context of the forced synthesis prompt.
 *
 * The forced turn used to carry 252 chars of directive only: the worker's
 * context was compressed to `in = 79 tok`, it forgot its scope and invented
 * `kiro/src/api/.../server.ts`. The scope + the files it really read travel
 * with the prompt, so the report can only cite real paths.
 */
export interface ForcedSynthesisContext {
  /** The narrow scope of the worker (e.g. `backend/src/modules/memory/task-queue`). */
  scope?: string;
  /** The files the worker really read (they EXIST on disk). */
  verifiedFiles?: readonly string[];
  /** The ACCEPTED host-verified findings of the worker session (Z3). */
  acceptedFindings?: readonly VerifiedFindingRecord[];
  /** Actual tool trace and session Temp-KB used by the shared digest builder. */
  result?: WorkerTurnResult;
  sessionCtx?: WorkerLoopSessionContext;
  /** Task type for protocol-specific report format (audit/measurement/synthesis). */
  taskType?: 'audit' | 'measurement' | 'synthesis';
}