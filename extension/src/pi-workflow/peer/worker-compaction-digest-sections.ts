/**
 * SA4E-445 Vòng 6.2.2 (HM6) — the PROMPT of the 10-section digest (was 7).
 *
 * THE DEFECT (requirement A): the digest prompt asked for EXACTLY TWO
 * sections (`DECISIONS:` + `IMPORTANT CONTEXT:`) while the block it feeds
 * has TEN. The model could not fill the sections the block shows
 * ⇒ they stayed empty (one-line templates) and the block lost its depth.
 *
 * THE FIX: the prompt now speaks the SAME language as the block — the frame
 * comes from the ONE shared source (`shared/compaction-sections.ts`), so the
 * digest and the block can never drift apart.
 *
 * THE INPUT grew too (requirement C): the failed tool calls and the evidence
 * gaps of the ledger are facts the next turn must not lose.
 *
 * SA4E-445 fix #8: added ROLE_BOUNDARIES input to preserve hard constraints
 * from agent persona digest (CANNOT do, MUST, NEVER) across compaction cycles.
 *
 * (The two prompt rules `DECISIONS_RULE` + `CONTEXT_RULES` are kept
 * VERBATIM — they are the anti-fabrication rules of the two sections that
 * carry the conclusions.)
 */
import { compactionSectionSkeleton } from '../../shared/compaction-sections.js';
import { SUMMARY_CONTEXT_HEADER, SUMMARY_DECISIONS_HEADER } from './models/compaction-summary.js';
import { CONTEXT_TIER_16K, withinWindowTier } from '../session-host/window-scaling-policy.js';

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
  /** SA4E-454 dot 8.5 Muc 2: the window — >16384 lifts the 3-lines-per-section cap. */
  nCtx?: number;
  /** SA4E-445 fix #8: hard constraints from agent persona digest (CANNOT do, MUST, NEVER). */
  roleBoundaries?: readonly string[];
}

/** The text of a list (capped — the prompt stays small). */
function listText(items: readonly string[] | undefined, max: number): string {
  const text = (items ?? []).map((i) => i.trim()).filter(Boolean).join('; ');
  return text.length > max ? text.slice(0, max) : (text || '(none)');
}

/** The INPUT half of the digest prompt (the facts of the session). */
function inputLines(input: DigestSectionInput): string[] {
  const files = (input.files ?? []).slice(0, 24).join(', ') || '(none)';
  const roleBoundaries = (input.roleBoundaries ?? []).slice(0, 12).join('; ') || '(none)';
  return [
    'You are compacting the working memory of a code-review agent that is about to run out of context.',
    'Everything below is the agent\'s own reasoning. Extract what must NOT be lost.',
    '',
    `TASK: ${(input.task ?? '(unknown)').slice(0, 400)}`,
    `FILES READ: ${files}`,
    `TOOL CALLS: ${input.toolCalls ?? 0}`,
    `FAILED TOOL CALLS: ${listText(input.toolErrors, MAX_ERRORS_CHARS)}`,
    `EVIDENCE GAPS: ${listText(input.evidenceGaps, MAX_ERRORS_CHARS)}`,
    `ROLE BOUNDARIES (HARD CONSTRAINTS): ${roleBoundaries}`,
    '',
    'REASONING:',
    input.thinking || '(no reasoning captured)',
  ];
}

/** The per-window rules (dot 8.7.15: UNKNOWN window ⇒ fail-open to COMPLETE). */
function knownBigRules(knownBig: boolean): { depthRule: string; sectionRules: string[] } {
  const depthRule = knownBig
    ? '- the Objective / Requirements / Work State (all three subsections) / Next Move / Relevant Files sections stay COMPLETE — list EVERY unfinished check, open question, unread file and next step; the Decisions and Important Context sections follow the rules below'
    : '- the Objective / Requirements / Work State / Next Move / Relevant Files sections carry at most 3 lines each; the Decisions and Important Context sections follow the rules below';
  const sectionRules = knownBig
    ? [DECISIONS_RULE, '- at most 24 lines — keep every conclusion, drop none',
       '- one fact per line: a fact, a constraint or a risk the next turn must not lose',
       '- at most 24 lines — keep every fact, drop none',
       'Rules: no preamble, no closing remarks, no code blocks, one line per item.']
    : [DECISIONS_RULE, ...CONTEXT_RULES];
  return { depthRule, sectionRules };
}

/** The OUTPUT half of the digest prompt (the shared frame + the rules). */
function outputLines(nCtx?: number): string[] {
  // SA4E-454 dot 8.5 Muc 2: no embedded `(...)` template lines — the rule says
  // WHAT the parser drops instead of showing a template the model echoes back
  // (live `dfbfb54d`: `- (what the user ultimately wants)` shipped as content).
  // SA4E-454 dot 8.7.15 (user: "compact phải đầy đủ như OpenCode"): the
  // COMPLETE depth is the DEFAULT — an UNKNOWN window (nCtxDetected not yet
  // probed) used to collapse the digest to 3 lines/section (live: a 128K UI
  // worker filed a 0.8K digest). Only a KNOWN small window (≤16384, the leaf
  // budget) keeps the terse cap.
  // SA4E-445 fix #8: now 10 sections including Role Boundaries.
  const { depthRule, sectionRules } = knownBigRules(!withinWindowTier(nCtx, CONTEXT_TIER_16K));
  return [
    'Reply with EXACTLY these 10 sections and nothing else:',
    ...compactionSectionSkeleton(),
    '',
    '- NEVER echo a placeholder or a parenthesised template line — every line must carry a REAL fact from the reasoning above (the parser drops any bare "(...)" line except a literal "(none)")',
    depthRule,
    `- the flat legacy headers "${SUMMARY_DECISIONS_HEADER}" and "${SUMMARY_CONTEXT_HEADER}" are accepted as aliases of "## Decisions" and "## Important Context" — prefer the markdown headers above`,
    ...sectionRules,
  ];
}

/**
 * The prompt that asks the model for the SEVEN sections of the digest.
 *
 * @param input - The facts of the session (the reasoning + the failures).
 * @returns The prompt (the frame of the block + the rules).
 */
export function buildDigestSectionPrompt(input: DigestSectionInput): string {
  return [...inputLines(input), '', ...outputLines(input.nCtx)].join('\n');
}
