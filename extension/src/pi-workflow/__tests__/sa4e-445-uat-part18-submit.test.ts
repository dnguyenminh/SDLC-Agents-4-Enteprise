/**
 * SA4E-445 PHẦN 18 (lane 0A-b) — the `submit_finding` SOURCE-CHECK suite.
 *
 * Every test FAILS on the pre-fix code — they pin the BEHAVIOUR:
 *   JJ23 — the quote is ANCHORED AT BOTH ENDS of the cited range (±2 lines):
 *          a quote whose FIRST line sits 3+ lines below `start_line`, whose
 *          LAST line ends 3+ lines before `end_line`, or that sits 12 lines
 *          away (the UAT false positive) is REJECTED. The acceptance hint no
 *          longer says "Continue" (the model read it as "keep calling tools"
 *          and died of the doom-loop guard);
 *   N1  — the TypeBox tool schema (what the MODEL sees) declares the SAME
 *         size limits as the Zod validator: 400 / 500 / 500 chars.
 */
import { describe, it, expect } from 'vitest';
import { checkQuotedCode } from '../peer/submit-finding-source-checks.js';
import { buildSubmitFindingTool, verifyFindingAgainstSource } from '../peer/submit-finding-tool.js';
import {
  StructuredFindingInputSchema,
  STRUCTURED_FINDING_MAX_QUOTED_CODE_CHARS,
  STRUCTURED_FINDING_MAX_SYMPTOM_CHARS,
  STRUCTURED_FINDING_MAX_ROOT_CAUSE_CHARS,
  type StructuredFindingInput,
} from '../peer/models/structured-finding.js';
import { makeWorkspace, writeWorkspaceFile } from './helpers/sa4e-445-z-fixtures.js';
import type { SubmitFindingOptions } from '../peer/submit-finding-tool.js';

/** 30 DISTINCT code lines — every quote offset is unambiguous. */
const SOURCE = Array.from({ length: 30 }, (_, i) => `export const step${i + 1} = (input: string) => input.trim();`).join('\n');

/** The fixture file inside the assigned scope. */
const FILE = 'src/report/steps.ts';

/** Write the fixture source and return its lines (1 line = 1 array slot). */
function sourceLines(ws: string): string[] {
  writeWorkspaceFile(ws, FILE, SOURCE);
  return SOURCE.split('\n');
}

/** The host-side provenance of ONE worker over the fixture workspace. */
function toolOpts(ws: string): SubmitFindingOptions {
  return { workspaceRoot: ws, parentTabId: 'p1', workerTabId: 'w1', role: 'qa-agent', assignedScope: 'src', round: 1 };
}

/** A valid finding input (the quote covers lines 5–7 by default). */
function baseInput(over: Partial<StructuredFindingInput> = {}): StructuredFindingInput {
  const line = (n: number) => `export const step${n} = (input: string) => input.trim();`;
  return {
    file_path: FILE, start_line: 5, end_line: 7,
    quoted_code: [5, 6, 7].map(line).join('\n'),
    severity: 'LOW',
    symptom: 'the reported defect is observable in the cited lines',
    root_cause: 'the cited implementation causes the reported behaviour',
    ...over,
  };
}

/** The JSON text of a tool result (the payload the model reads). */
function textOf(result: { content?: Array<{ type?: string; text?: string }> }): string {
  return (result.content ?? []).map((b) => b.text ?? '').join('\n');
}

// ── JJ23 — the quote is anchored at BOTH ends of the cited range ─────────────

describe('SA4E-445 PHẦN 18 (JJ23) — the quote is locked at BOTH ends (±2 lines)', () => {
  it('rejects a quote whose FIRST line is 3+ lines below start_line', () => {
    const lines = sourceLines(makeWorkspace('sa4e-445-p18-sub-'));
    // Cite 5–6 but quote line 8 (INSIDE the ±2 window, 3 lines below start).
    const input = baseInput({ start_line: 5, end_line: 6, quoted_code: lines[7]! });
    const reason = checkQuotedCode(lines, input);
    expect(reason).toContain('quoted_code starts at line 8');
    expect(reason).toContain('start_line is 5');
  });

  it('rejects a quote whose LAST line ends 3+ lines before end_line', () => {
    const lines = sourceLines(makeWorkspace('sa4e-445-p18-sub-'));
    // Cite 10–14 but the quote stops at line 11 (3+ lines before end_line).
    const input = baseInput({ start_line: 10, end_line: 14, quoted_code: `${lines[9]!}\n${lines[10]!}` });
    const reason = checkQuotedCode(lines, input);
    expect(reason).toContain('quoted_code ends at line 11');
    expect(reason).toContain('end_line is 14');
  });

  it('rejects the UAT quote 12 lines away from the cited range', () => {
    const lines = sourceLines(makeWorkspace('sa4e-445-p18-sub-'));
    const input = baseInput({ start_line: 6, end_line: 8, quoted_code: `${lines[17]!}\n${lines[18]!}\n${lines[19]!}` });
    expect(checkQuotedCode(lines, input)).toMatch(/REJECTED/);
  });

  it('accepts a quote anchored within ±2 lines at BOTH ends', () => {
    const lines = sourceLines(makeWorkspace('sa4e-445-p18-sub-'));
    // start_line + 2 is the tolerance edge — still anchored.
    const input = baseInput({ start_line: 5, end_line: 6, quoted_code: lines[6]! });
    expect(checkQuotedCode(lines, input)).toBeUndefined();
  });
});

// ── JJ23 — the acceptance hint (the doom-loop trigger) ───────────────────────

describe('SA4E-445 PHẦN 18 (JJ23) — the acceptance hint', () => {
  it('an ACCEPTED finding is told to write the final summary, never "Continue"', async () => {
    const ws = makeWorkspace('sa4e-445-p18-hint-');
    writeWorkspaceFile(ws, FILE, SOURCE);
    const tool = buildSubmitFindingTool(toolOpts(ws));
    const res = await tool.execute('c1', baseInput());
    const payload = JSON.parse(textOf(res)) as { status?: string; hint?: string };
    expect(payload.status).toBe('ACCEPTED');
    expect(payload.hint).not.toMatch(/continue/i);
    expect(payload.hint).toMatch(/final summary/i);
  });
});

// ── N1 — the tool schema shows the SAME limits as the Zod validator ─────────

describe('SA4E-445 PHẦN 18 (N1) — the tool schema limits match the Zod validator', () => {
  it('the TypeBox maxLength equals the Zod validator constants', () => {
    const tool = buildSubmitFindingTool(toolOpts(makeWorkspace('sa4e-445-p18-n1-')));
    const props = (tool.parameters as unknown as { properties: Record<string, { maxLength?: number }> }).properties;
    expect(props.quoted_code!.maxLength).toBe(STRUCTURED_FINDING_MAX_QUOTED_CODE_CHARS);
    expect(props.symptom!.maxLength).toBe(STRUCTURED_FINDING_MAX_SYMPTOM_CHARS);
    expect(props.root_cause!.maxLength).toBe(STRUCTURED_FINDING_MAX_ROOT_CAUSE_CHARS);
    expect(props.symptom!.maxLength).toBe(500);
    expect(props.root_cause!.maxLength).toBe(500);
  });

  it('the Zod validator enforces the same numbers (limit accepted, limit+1 rejected)', () => {
    const at = baseInput({ quoted_code: 'a'.repeat(STRUCTURED_FINDING_MAX_QUOTED_CODE_CHARS) });
    const over = baseInput({ quoted_code: 'a'.repeat(STRUCTURED_FINDING_MAX_QUOTED_CODE_CHARS + 1) });
    expect(StructuredFindingInputSchema.safeParse(at).success).toBe(true);
    expect(StructuredFindingInputSchema.safeParse(over).success).toBe(false);
  });

  it('a too-long quote is rejected with the ACTIONABLE limit (raw Zod text never leaks)', () => {
    const over = STRUCTURED_FINDING_MAX_QUOTED_CODE_CHARS + 1;
    const out = verifyFindingAgainstSource(toolOpts(makeWorkspace('sa4e-445-p18-n1b-')), baseInput({ quoted_code: 'a'.repeat(over) }));
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.reason).toContain(`≤ ${STRUCTURED_FINDING_MAX_QUOTED_CODE_CHARS} characters`);
    expect(out.reason).toContain(`(got ${over})`);
    expect(out.reason).not.toContain('Too big');
  });
});
