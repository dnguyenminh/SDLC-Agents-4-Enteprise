/**
 * SA4E-445 Z3 — the TOOL SCHEMA of `submit_finding` (the part the MODEL sees).
 *
 * (Split out of submit-finding-tool.ts — the file reached the 200-line budget
 * once the `JJ23` anchor lock and the `N1` schema limits were added. This is a
 * pure refactor: the behaviour is unchanged, `submit-finding-tool.ts` re-exports
 * `buildSubmitFindingTool` so every existing import keeps working.)
 *
 * `N1`: the TypeBox schema declares the SAME size limits as the Zod validator
 * (`models/structured-finding.ts`) — the drift let the model submit a 512-char
 * quote and be rejected for a limit it could not know.
 */
import { Type, type TSchema } from 'typebox';
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core';
import {
  STRUCTURED_FINDING_MAX_QUOTED_CODE_CHARS,
  STRUCTURED_FINDING_MAX_ROOT_CAUSE_CHARS,
  STRUCTURED_FINDING_MAX_SYMPTOM_CHARS,
} from './models/structured-finding.js';
import { SUBMIT_FINDING_TOOL_NAME, type SubmitFindingOptions, type FindingAcceptance } from './submit-finding-tool.js';
import { verifyFindingAgainstSource } from './submit-finding-verify.js';

/** The error result of a rejected finding. */
function rejectionResult(reason: string): AgentToolResult<unknown> {
  return { isError: true, content: [{ type: 'text' as const, text: reason }] } as unknown as AgentToolResult<unknown>;
}

/** The success result of an accepted finding. */
function acceptanceResult(outcome: FindingAcceptance): AgentToolResult<unknown> {
  const payload = {
    status: 'ACCEPTED',
    findingId: outcome.record.id,
    totalAccepted: outcome.totalAccepted,
    // SA4E-445 PHẦN 18 (`JJ23`): the old hint said "Continue or write brief
    // final summary" — the model read "Continue" as "keep calling tools" and
    // died of the doom-loop guard in the forced turn.
    hint: 'Quote matched on disk. Submit the next defect (if any) or write your brief final summary now.',
  };
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload) }],
    details: payload,
  } as unknown as AgentToolResult<unknown>;
}

/** The execute of the tool: verify against the REAL source, then report. */
function executeSubmitFinding(
  opts: SubmitFindingOptions,
): (toolCallId: string, params: unknown) => Promise<AgentToolResult<unknown>> {
  return async (_toolCallId: string, params: unknown): Promise<AgentToolResult<unknown>> => {
    const outcome = verifyFindingAgainstSource(opts, params);
    return outcome.ok ? acceptanceResult(outcome) : rejectionResult(outcome.reason);
  };
}

/** The `quoted_code` field (`N1` — the model sees the SAME 400-char limit). */
function quotedCodeField(): TSchema {
  return Type.String({
    minLength: 4,
    maxLength: STRUCTURED_FINDING_MAX_QUOTED_CODE_CHARS,
    description: `The exact code at those lines (copied from read_code_block) — max ${STRUCTURED_FINDING_MAX_QUOTED_CODE_CHARS} chars; quote only the 3–6 lines that matter`,
  });
}

/** A size-capped prose field (`N1` — symptom / root_cause share the limit). */
function cappedTextField(max: number, description: string): TSchema {
  return Type.String({ minLength: 10, maxLength: max, description });
}

/** The full parameter schema of `submit_finding` (TypeBox, `N1`-aligned). */
function submitFindingParameters(): TSchema {
  return Type.Object({
    file_path: Type.String({ minLength: 1, description: 'Workspace-relative file path' }),
    start_line: Type.Number({ description: '1-based start line (inclusive)' }),
    end_line: Type.Number({ description: '1-based end line (inclusive)' }),
    quoted_code: quotedCodeField(),
    symbol: Type.Optional(Type.String({ description: 'The symbol (function/class) at those lines' })),
    severity: Type.Union([
      Type.Literal('CRITICAL'), Type.Literal('HIGH'), Type.Literal('MEDIUM'), Type.Literal('LOW'),
    ]),
    symptom: cappedTextField(
      STRUCTURED_FINDING_MAX_SYMPTOM_CHARS,
      `What the defect does (the observable symptom) — max ${STRUCTURED_FINDING_MAX_SYMPTOM_CHARS} chars`,
    ),
    root_cause: cappedTextField(
      STRUCTURED_FINDING_MAX_ROOT_CAUSE_CHARS,
      `Why it happens (the root cause) — max ${STRUCTURED_FINDING_MAX_ROOT_CAUSE_CHARS} chars`,
    ),
  });
}

/** Build the `submit_finding` tool of ONE worker (host-owned provenance). */
export function buildSubmitFindingTool(opts: SubmitFindingOptions): AgentTool {
  return {
    name: SUBMIT_FINDING_TOOL_NAME,
    label: 'Submit finding',
    description:
      'Report ONE verified defect. The host checks the file, the line range and the quoted code against the real source on disk — an invalid citation is rejected immediately.',
    parameters: submitFindingParameters(),
    execute: executeSubmitFinding(opts),
  } as unknown as AgentTool;
}
