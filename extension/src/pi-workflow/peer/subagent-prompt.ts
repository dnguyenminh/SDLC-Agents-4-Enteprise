/**
 * SA4E-445 — Subagent task-brief generator (LLM).
 *
 * When the coordinator spawns a sub-agent (peer_spawn_tab / peer_spawn_parallel),
 * the raw `task` is transformed by an LLM into a STRUCTURED BRIEF so the
 * sub-agent gets a clear, self-contained prompt:
 *
 *   ## Objective
 *   ## Context
 *   ## Requirements
 *   ## Expected Output
 *
 * Fail-open: no LLM / LLM error → the raw task is used unchanged.
 */
import { logger } from '../../logger.js';
import { WORKER_EXECUTE_NOW, WORKER_REPORT_FORMAT } from './worker-tool-guidance.js';

/** Minimal LLM surface (structurally matches mcp/llm-provider LlmProvider.chat). */
export interface BriefLlm {
  chat(
    messages: Array<{ role: string; content: string }>,
    options?: { maxTokens?: number; signal?: AbortSignal; disableThinking?: boolean }
  ): Promise<string>;
}

export interface SubagentBriefInput {
  role: string;
  task: string;
  /** Optional coordinator context (what's been done / focus). */
  context?: string;
}

const MAX_BRIEF_TOKENS = 700;
const BRIEF_TIMEOUT_MS = 15_000;

/**
 * SA4E-445: fixed execution directive appended to EVERY subagent brief.
 * Small (16K) models frequently answer a descriptive brief with an intent
 * statement ("I'll start by exploring…") and stop without calling a tool.
 * This imperative footer forces the first action to be a tool call.
 */
const EXECUTION_DIRECTIVE = `\n\n---\n${WORKER_EXECUTE_NOW} ${WORKER_REPORT_FORMAT}`;

/**
 * SA4E-445 Z1 — the marker that says "the tool order is ALREADY in the task".
 *
 * The delegation spec builder (`delegation-specs.ts`) puts the tool guidance
 * AND the report format into the worker task; appending the directive again
 * duplicated 549 + 510 = 1.059 chars on EVERY worker prompt (measured on the
 * real transcript `14-00-31-412`).
 */
const TOOL_ORDER_MARKER = 'MANDATORY TOOL ORDER';

/** The directive to append — empty when the task already carries the guidance. */
function executionDirective(task: string): string {
  return task.includes(TOOL_ORDER_MARKER) ? '' : EXECUTION_DIRECTIVE;
}

/** The fixed markdown skeleton of the structured brief. */
const BRIEF_SECTIONS: readonly string[] = [
  'You are a task-brief generator for a sub-agent.',
  'Transform the RAW TASK into a STRUCTURED BRIEF using EXACTLY these markdown sections:',
  '',
  '## Objective',
  '- (what the sub-agent must achieve, one or two sentences)',
  '## Context',
  '- (relevant background the sub-agent needs)',
  '## Requirements',
  '- (constraints: must / never / only / expected approach)',
  '- Preserve the EXACT directory scope from the RAW TASK verbatim (e.g. if the RAW TASK says "backend/src/", NEVER substitute a sibling folder such as "backend/servers/fastapi/").',
  '## Expected Output',
  '- (what the sub-agent should return)',
];

/** Builds the LLM prompt that transforms a raw task into a structured brief. */
export function buildSubagentBriefPrompt(input: SubagentBriefInput): string {
  return [
    ...BRIEF_SECTIONS,
    '',
    `SUB-AGENT ROLE: ${input.role}`,
    `RAW TASK: ${input.task}`,
    ...(input.context ? [`COORDINATOR CONTEXT: ${input.context}`] : []),
    '',
    'Keep the brief concise (<= 200 words). Output ONLY the markdown brief — no preamble.',
    'Write the brief in ENGLISH: the sub-agent report is an internal protocol artifact, the coordinator localises it for the user.',
  ].join('\n');
}

/**
 * SA4E-445 — generate a structured brief for a sub-agent. Fail-open: returns
 * the raw task when no LLM is wired or the call fails/times out.
 */
export async function generateSubagentBrief(
  llm: BriefLlm | undefined,
  input: SubagentBriefInput
): Promise<string> {
  if (!llm || !input.task || input.task.trim().length === 0) return input.task + executionDirective(input.task);
  try {
    const out = await llm.chat([{ role: 'user', content: buildSubagentBriefPrompt(input) }], {
      maxTokens: MAX_BRIEF_TOKENS,
      signal: AbortSignal.timeout(BRIEF_TIMEOUT_MS),
    });
    const trimmed = (out ?? '').trim();
    return (trimmed.length > 0 ? trimmed : input.task) + executionDirective(input.task);
  } catch (err) {
    logger.warn('PI_SUBAGENT_BRIEF_FAILED', { role: input.role, error: (err as Error).message });
    return input.task + executionDirective(input.task);
  }
}