/**
 * SA4E-445 regression tests — items 1/4/5 + S3/S4.
 *
 * Covers the context-engineering optimizations and the two remaining runtime
 * defects from the production 16K failure:
 *  - item 1: persona body extraction (spawned/retried agents keep their prompt)
 *  - item 4: headless-worker evidence merged into the coordinator before purge
 *  - item 5: successful tool output harvested into the evidence store
 *  - S3: per-turn guard reuse (tokens accumulate across batch prompts) + hard
 *    stop in the final synthesis prompt
 *  - S4: per-tool failure loop (denied results count even without isError)
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { extractPersonaBody, parsePersonaFromContent } from '../../peer/tab-tools';
import {
  mergeEvidenceInto, getOrCreateEvidenceStore, clearAllEvidenceStores,
} from '../session-evidence-store';
import {
  ToolActivityDigest, summarizeToolFinding, categorizeToolFinding,
} from '../turn-tool-digest';
import { createRepetitiveToolCallGuard, isDeniedToolResult } from '../repetitive-tool-call-guard';
import { buildFinalSynthesisPrompt } from '../final-synthesis-reviewer';
import { TOOL_BUDGET_REACHED_MESSAGE, TOKEN_HEADROOM_REACHED_MESSAGE } from '../dynamic-tool-budget';

const denied = (text: string) => ({ content: [{ type: 'text' as const, text }] });

describe('SA4E-445 item 1 — persona body extraction', () => {
  const FILE = [
    '---',
    'name: Dev Agent',
    'role: DEV',
    'model: qwen-text',
    'capabilities: [code, tests]',
    '---',
    '',
    '# Dev Agent Persona',
    'You are the senior developer. Follow TDD and never work around failures.',
  ].join('\n');

  it('extracts the markdown body after the YAML frontmatter', () => {
    const body = extractPersonaBody(FILE);
    expect(body.startsWith('# Dev Agent Persona')).toBe(true);
    expect(body).toContain('Follow TDD');
    expect(body).not.toContain('name: Dev Agent');
  });

  it('parsePersonaFromContent carries the persona body alongside the frontmatter', () => {
    const parsed = parsePersonaFromContent('dev-agent', FILE);
    expect(parsed.role).toBe('DEV');
    expect(parsed.model).toBe('qwen-text');
    expect(parsed.capabilities).toEqual(['code', 'tests']);
    expect(parsed.personaBody).toContain('senior developer');
  });

  it('legacy content without frontmatter keeps the whole text as persona', () => {
    expect(extractPersonaBody('Just a plain agent body.')).toBe('Just a plain agent body.');
  });
});

describe('SA4E-445 item 4 — merge worker evidence into the coordinator', () => {
  let ws: string;
  beforeEach(() => {
    ws = fs.mkdtempSync(path.join(os.tmpdir(), 'evidence-merge-'));
    clearAllEvidenceStores();
  });
  afterEach(() => {
    clearAllEvidenceStores();
    try { fs.rmSync(ws, { recursive: true, force: true }); } catch {}
  });

  it('copies worker records into the caller store, re-keyed', () => {
    const worker = getOrCreateEvidenceStore('worker-tab', ws);
    worker.addEvidence({ category: 'compiler_error', title: 'TS1', description: 'bad type' });

    const merged = mergeEvidenceInto('coordinator-tab', 'worker-tab', ws);
    expect(merged).toHaveLength(1);

    const coordinator = getOrCreateEvidenceStore('coordinator-tab', ws).getEvidence();
    expect(coordinator).toHaveLength(1);
    expect(coordinator[0].title).toBe('TS1');
    expect(coordinator[0].sessionId).toBe('coordinator-tab');
    expect(coordinator[0].id).toContain('worker-tab');
  });

  it('is a no-op for empty / identical sessions', () => {
    expect(mergeEvidenceInto('a', 'b', ws)).toEqual([]);
    expect(mergeEvidenceInto('same', 'same', ws)).toEqual([]);
  });
});

describe('SA4E-445 item 5 — successful tool output harvesting', () => {
  let ws: string;
  beforeEach(() => {
    ws = fs.mkdtempSync(path.join(os.tmpdir(), 'harvest-'));
    clearAllEvidenceStores();
  });
  afterEach(() => {
    clearAllEvidenceStores();
    try { fs.rmSync(ws, { recursive: true, force: true }); } catch {}
  });

  it('summarizes and categorizes a successful compiler-style result', () => {
    const summary = summarizeToolFinding('TS2304: Cannot find name Foo\nTS2345: Argument mismatch');
    expect(summary).toContain('TS2304');
    expect(summary.length).toBeLessThanOrEqual(250);
    expect(categorizeToolFinding(summary)).toBe('compiler_error');
  });

  it('writes a harvested record straight into the evidence store', () => {
    const digest = new ToolActivityDigest('tab-1', ws);
    digest.observeEnd({
      type: 'tool_execution_end', toolCallId: 'c1', toolName: 'get_curated_context',
      result: 'symbol: SessionEvidenceStore (class) — stores findings',
    });
    const records = getOrCreateEvidenceStore('tab-1', ws).getEvidence();
    expect(records).toHaveLength(1);
    expect(records[0].title).toBe('Finding: get_curated_context');
    expect(records[0].description).toContain('SessionEvidenceStore');
  });

  it('does not harvest non-key tools or errored results', () => {
    const digest = new ToolActivityDigest('tab-2', ws);
    // 'write' is NOT in HARVEST_TOOLS — should never be harvested
    digest.observeEnd({ type: 'tool_execution_end', toolCallId: 'c1', toolName: 'write', result: 'done' });
    // 'code_search' WITH isError → harvested as failure → NOT harvested (isToolFailureResult filters it)
    digest.observeEnd({ type: 'tool_execution_end', toolCallId: 'c2', toolName: 'code_search', isError: true, result: 'boom' });
    expect(getOrCreateEvidenceStore('tab-2', ws).getEvidence()).toHaveLength(0);
  });

  // SA4E-445 item 5 fix (runtime 08:48): the MCP bridge returns tool errors as
  // CONTENT text with NO isError flag. Those must NOT be harvested as findings.
  it('does NOT harvest a tool-error result that lacks isError (LINE_RANGE / sandbox / symlink)', () => {
    const digest = new ToolActivityDigest('tab-3', ws);
    digest.observeEnd({
      type: 'tool_execution_end', toolCallId: 'c1', toolName: 'read_code_block',
      result: 'Error invoking read_code_block: Tool failed: [{"type":"text","text":"Error: LINE_RANGE_EXCEEDED: 121 > 120 lines/turn"}]',
    });
    digest.observeEnd({
      type: 'tool_execution_end', toolCallId: 'c2', toolName: 'sandbox_exec',
      result: 'Sandbox execution denied (HTTP 403): EXECUTABLE_NOT_ALLOWED EXECUTABLE_NOT_ALLOWED: npx',
    });
    expect(getOrCreateEvidenceStore('tab-3', ws).getEvidence()).toHaveLength(0);
    const snap = digest.snapshot();
    expect(snap.entries.find((e) => e.toolName === 'read_code_block')?.errors).toBe(1);
    expect(snap.failures.some((f) => f.toolName === 'read_code_block')).toBe(true);
    expect(snap.failures.some((f) => f.toolName === 'sandbox_exec')).toBe(true);
  });

  it('categorizeToolFinding is conservative (plain "error" text is NOT compiler_error)', () => {
    expect(categorizeToolFinding('src/a.ts: error handling improved')).toBe('ast_symbol');
    expect(categorizeToolFinding('TS2304: Cannot find name Foo')).toBe('compiler_error');
    expect(categorizeToolFinding('3 failing tests')).toBe('test_failure');
  });
});

describe('SA4E-445 S3 — per-turn guard reuse + hard stop', () => {
  it('tool budget message no longer contradicts batch continuation', () => {
    expect(TOOL_BUDGET_REACHED_MESSAGE).not.toContain('STOP exploring');
    expect(TOOL_BUDGET_REACHED_MESSAGE).toContain('TOOL_BUDGET_REACHED');
  });

  it('token headroom message stays a hard stop', () => {
    expect(TOKEN_HEADROOM_REACHED_MESSAGE).toContain('STOP exploring');
    expect(TOKEN_HEADROOM_REACHED_MESSAGE).toContain('do NOT call any more tools');
  });

  it('final synthesis prompt forbids further tool calls', () => {
    const prompt = buildFinalSynthesisPrompt([]);
    expect(prompt).toContain('HARD STOP');
    expect(prompt).toContain('KHÔNG được gọi thêm bất kỳ tool nào');
  });

  it('beginBatch resets the call counter but KEEPS cumulative tokens', () => {
    const guard = createRepetitiveToolCallGuard({}, {}, { usableTokens: 2000, tokenHeadroomRatio: 0.5, enforceTurnBudgets: true });
    const bigResult = 'x'.repeat(1600); // ≈400 tokens
    guard.observe({ type: 'tool_execution_end', toolCallId: 'a', toolName: 'run_build', result: bigResult });
    expect(guard.isTripped()).toBe(false);
    guard.beginBatch!();
    guard.observe({ type: 'tool_execution_end', toolCallId: 'b', toolName: 'run_build', result: bigResult });
    guard.observe({ type: 'tool_execution_end', toolCallId: 'c', toolName: 'run_build', result: bigResult });
    // 3 × 400 = 1200 tokens ≥ 50% of 2000 → trips on the 3rd batch prompt.
    expect(guard.isTripped()).toBe(true);
  });
});

describe('SA4E-445 S4 — per-tool failure loop', () => {
  it('detects denied results that carry no isError flag, but never flags multi-line source files containing "Forbidden" or "denied"', () => {
    expect(isDeniedToolResult(denied('EXECUTABLE_NOT_ALLOWED: node is blocked'))).toBe(true);
    expect(isDeniedToolResult(denied('SYMLINK_ESCAPE_FORBIDDEN'))).toBe(true);
    expect(isDeniedToolResult(denied('ok'))).toBe(false);
    // Regression (dev-agent → extension/src): reading sso-callback.ts or auth-flows.ts
    // which contain `res.end("Forbidden")` and `access_denied` must NOT be treated as a denied tool call.
    const ssoSource = 'export function rejectUntrustedRemote() {\n  res.writeHead(403);\n  res.end("Forbidden");\n  return true;\n}';
    expect(isDeniedToolResult(denied(ssoSource))).toBe(false);
    expect(isDeniedToolResult(denied(JSON.stringify({ status: 'ok', filePath: 'sso-callback.ts', content: ssoSource })))).toBe(false);
  });

  it('trips after 3 failing sandbox_exec calls with DIFFERENT args', () => {
    const guard = createRepetitiveToolCallGuard({}, {}, {});
    for (let i = 1; i <= 3; i++) {
      guard.observe({
        type: 'tool_execution_end', toolCallId: `c${i}`, toolName: 'sandbox_exec',
        args: { cmd: `npm test --filter ${i}` },
        result: denied('EXECUTABLE_NOT_ALLOWED'),
      });
    }
    expect(guard.isTripped()).toBe(true);
    expect(guard.getTripMessage()).toContain('REPETITIVE_TOOL_FAILURE');
  });

  it('does not trip after only 2 failures', () => {
    const guard = createRepetitiveToolCallGuard({}, {}, {});
    for (let i = 1; i <= 2; i++) {
      guard.observe({
        type: 'tool_execution_end', toolCallId: `c${i}`, toolName: 'sandbox_exec',
        args: { cmd: `npm test ${i}` }, result: denied('FORBIDDEN'),
      });
    }
    expect(guard.isTripped()).toBe(false);
  });

  it('exempts exploration reads from the per-tool failure loop', () => {
    const guard = createRepetitiveToolCallGuard({}, {}, {});
    for (let i = 1; i <= 5; i++) {
      guard.observe({
        type: 'tool_execution_end', toolCallId: `c${i}`, toolName: 'read',
        args: { path: `src/missing-${i}.ts` }, result: 'ENOENT: no such file',
      });
    }
    expect(guard.isTripped()).toBe(false);
  });
});
