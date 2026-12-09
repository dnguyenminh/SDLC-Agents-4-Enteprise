/**
 * SA4E-445 Vòng 6.2.2 (HM6) — the PROMPT of the 7-section digest.
 *
 * THE DEFECT (requirement A): the digest prompt asked for EXACTLY TWO
 * sections (`DECISIONS:` + `IMPORTANT CONTEXT:`) while the block it feeds
 * has SEVEN. The model could not fill the five sections the block shows
 * (Objective / Requirements / Work State / Next Move / Relevant Files) ⇒
 * they stayed empty (one-line templates) and the block lost its depth.
 *
 * THE FIX: the prompt now speaks the SAME language as the block — the frame
 * comes from the ONE shared source (`shared/compaction-sections.ts`), so the
 * digest and the block can never drift apart.
 *
 * THE INPUT grew too (requirement C): the failed tool calls and the evidence
 * gaps of the ledger are facts the next turn must not lose.
 *
 * (The two prompt rules `DECISIONS_RULE` + `CONTEXT_RULES` are kept
 * VERBATIM — they are the anti-fabrication rules of the two sections that
 * carry the conclusions.)
 */
import { compactionSectionSkeleton } from '../../shared/compaction-sections.js';
import { SUMMARY_CONTEXT_HEADER, SUMMARY_DECISIONS_HEADER } from './models/compaction-summary.js';

/** The rule of the DECISIONS section (the grounded citations only). */
const DECISIONS_RULE = '- one conclusion per line: what the agent decided, found or concluded (cite file:line when the reasoning names one; ONLY include file:line that exists in the verified reads list, or lines starting with "DECISION:"; ALL OTHER hypotheses go to "Open questions — NOT verified")';

/** The rules of the IMPORTANT CONTEXT section + the global format rules. */
const CONTEXT_RULES = [
  '- one fact per line: a fact, a constraint or a risk the next turn must not lose',
  'Rules: no preamble, no closing remarks, no code blocks, one line per item, at most 8 lines per section.',
];

/** The maximum number of chars of the failed tool calls in the prompt. */
const MAX_ERRORS_CHARS = 400;

/** The input of the digest prompt. */
export interface DigestSectionInput {
  /** The reasoning of the worker (what is about to be evicted). */
  thinking: string;
  /** The task of the worker (so the digest keeps the objective). */
  task?: string;
  /** The files the worker really read. */
  files?: readonly string[];
  /** The number of tool calls the worker made. */
  toolCalls?: number;
  /** The failed tool calls of the ledger (requirement C). */
  toolErrors?: readonly string[];
  /** The reads that found nothing (the evidence gaps). */
  evidenceGaps?: readonly string[];
}

/** The text of a list (capped — the prompt stays small). */
function listText(items: readonly string[] | undefined, max: number): string {
  const text = (items ?? []).map((i) => i.trim()).filter(Boolean).join('; ');
  return text.length > max ? text.slice(0, max) : (text || '(none)');
}

/** The INPUT half of the digest prompt (the facts of the session). */
function inputLines(input: DigestSectionInput): string[] {
  const files = (input.files ?? []).slice(0, 12).join(', ') || '(none)';
  return [
    'You are compacting the working memory of a code-review agent that is about to run out of context.',
    'Everything below is the agent\'s own reasoning. Extract what must NOT be lost.',
    '',
    `TASK: ${(input.task ?? '(unknown)').slice(0, 400)}`,
    `FILES READ: ${files}`,
    `TOOL CALLS: ${input.toolCalls ?? 0}`,
    `FAILED TOOL CALLS: ${listText(input.toolErrors, MAX_ERRORS_CHARS)}`,
    `EVIDENCE GAPS: ${listText(input.evidenceGaps, MAX_ERRORS_CHARS)}`,
    '',
    'REASONING:',
    input.thinking || '(no reasoning captured)',
  ];
}

/** The OUTPUT half of the digest prompt (the shared frame + the rules). */
function outputLines(): string[] {
  return [
    'Reply with EXACTLY these 7 sections and nothing else:',
    ...compactionSectionSkeleton(),
    '',
    '- every placeholder line (the ones in parentheses) must be REPLACED by a real item or dropped',
    '- the Objective / Requirements / Work State / Next Move / Relevant Files sections carry at most 3 lines each; the Decisions and Important Context sections follow the rules below',
    `- the flat legacy headers "${SUMMARY_DECISIONS_HEADER}" and "${SUMMARY_CONTEXT_HEADER}" are accepted as aliases of "## Decisions" and "## Important Context" — prefer the markdown headers above`,
    DECISIONS_RULE,
    ...CONTEXT_RULES,
  ];
}

/**
 * The prompt that asks the model for the SEVEN sections of the digest.
 *
 * @param input - The facts of the session (the reasoning + the failures).
 * @returns The prompt (the frame of the block + the rules).
 */
export function buildDigestSectionPrompt(input: DigestSectionInput): string {
  return [...inputLines(input), '', ...outputLines()].join('\n');
}
