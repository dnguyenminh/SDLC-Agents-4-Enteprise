/**
 * SA4E-445 Contract B — DENIAL MESSAGE INVARIANT.
 *
 * EVERY denial/block path must satisfy BOTH rules:
 *   1. the tool result carries `isError: true` at the TOP level (or is a
 *      `{block:true, reason}` hook verdict — the SDK wraps those into an
 *      isError result — whose reason still follows rule 2);
 *   2. the message has the 3 parts: WHAT was blocked ('tool'), WHY
 *      (mode/policy/allowlist/scope), and a NEXT-STEP boundary.
 *
 * A silent denial (no isError) or a dead-end denial (no next step) is a
 * regression — the model either ignores the block or burns turns guessing.
 *
 * PRODUCER REGISTRY (the audit surface — a NEW denial path MUST be added
 * here): bridge chaining / chained-target / validation / approval / mcp-error,
 * read-only gate verdict, coordinator closed-gate, synthesis tool-lock,
 * OUT_OF_SCOPE, BATCH_SCOPE_LIMIT, ENOENT guards (ALREADY_MISSING + ls-force),
 * sandbox violations, staged-patch refusals.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createExecuteHandler } from '../bridge-execute-handler.js';
import {
  coordinatorGateToolCallOutcome, createCoordinatorGateState,
} from '../../../pi-workflow/session-host/coordinator-tool-gate.js';
import { readOnlyGateVerdict, KNOWN_MUTATING_TOOLS } from '../../../pi-workflow/session-host/tool-capability-registry.js';
import { outOfScopeReason } from '../../../pi-workflow/session-host/scope-decision.js';
import { toolLockCallOutcome, createToolLockState } from '../../../pi-workflow/session-host/session-tool-lock.js';
import { BatchScopeGuard } from '../../../pi-workflow/session-host/scope-batch-guard.js';
import { EnoentFeedback } from '../../../pi-workflow/session-host/tool-feedback-enoent.js';
import { isWellFormedDenial } from '../../../pi-workflow/session-host/denial-message.js';
import { McpBridge } from '../../../mcp/mcp-bridge';

// The RESULTS layer (sandbox violations, staged-patch refusals, the builder +
// source scan) lives in `denial-message-invariant-results.test.ts` (split out —
// the 200-line file gate).

/** The 3-part contract: message must name the tool, the reason, and a next step. */
function assertContractB(msg: string, toolName: string): void {
  expect(msg, 'WHAT: names the blocked tool').toContain(`'${toolName}'`);
  expect(/Why:|accessMode|policy|allowlist|scope|consent|schema|error/i.test(msg), 'WHY present').toBe(true);
  expect(/Next:|Allowed targets|ONLY|retry|ask the user/i.test(msg), 'NEXT-STEP boundary present').toBe(true);
  expect(msg.trim().length, 'non-empty').toBeGreaterThan(40);
}

/** A hook verdict (`{block:true, reason}`) — the SDK wraps it into isError. */
function assertHookDenial(reason: string | undefined): void {
  expect(reason, 'reason present').toBeTruthy();
  expect(isWellFormedDenial(reason), 'next-step guidance').toBe(true);
}

describe('Contract B — bridge-execute-handler denials carry isError + 3 parts', () => {
  const bridge = { callTool: async () => 'ok' } as unknown as McpBridge;

  function runHandler(toolName: string, params: Record<string, unknown>, options?: Parameters<typeof createExecuteHandler>[3]) {
    const handler = createExecuteHandler(bridge, toolName, { type: 'object' }, options);
    return handler('call-1', params) as Promise<Record<string, unknown>>;
  }

  it('chaining denied: isError + 3 parts', async () => {
    const res = await runHandler('find_tools', { query: 'x' });
    expect(res.isError).toBe(true);
    assertContractB((res.content as Array<{ text: string }>)[0].text, 'find_tools');
  });

  it('chained target not allowlisted: isError + 3 parts', async () => {
    const res = await runHandler('execute_dynamic_tool',
      { toolName: 'code_intel_code_search', arguments: {} }, { allowDynamicChaining: true });
    expect(res.isError).toBe(true);
    assertContractB((res.content as Array<{ text: string }>)[0].text, 'code_intel_code_search');
  });

  it('validation failure: isError + 3 parts', async () => {
    const schema = { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] };
    const handler = createExecuteHandler(bridge, 'mem_search', schema);
    const res = await handler('call-1', {}) as Record<string, unknown>; // missing required `query`
    expect(res.isError).toBe(true);
    assertContractB((res.content as Array<{ text: string }>)[0].text, 'mem_search');
  });

  it('approval denied: isError + 3 parts', async () => {
    const res = await runHandler('mem_ingest', { content: 'x' }, { approvalHook: async () => false });
    expect(res.isError).toBe(true);
    assertContractB((res.content as Array<{ text: string }>)[0].text, 'mem_ingest');
  });

  it('mcp error: isError + 3 parts', async () => {
    const failing = { callTool: async () => { throw new Error('boom'); } } as unknown as McpBridge;
    const handler = createExecuteHandler(failing, 'mem_search', { type: 'object' });
    const res = await handler('call-1', { query: 'x' }) as Record<string, unknown>;
    expect(res.isError).toBe(true);
    assertContractB((res.content as Array<{ text: string }>)[0].text, 'mem_search');
  });
});

describe('Contract B — read-only + coordinator-gate denials carry the 3 parts', () => {
  it('every KNOWN mutating tool gets a 3-part read-only verdict', () => {
    for (const tool of [...KNOWN_MUTATING_TOOLS]) {
      const verdict = readOnlyGateVerdict(tool);
      expect(verdict, tool).toBeDefined();
      assertContractB(verdict!, tool);
    }
  });

  it('coordinatorGateToolCallOutcome (read-only) blocks with a well-formed reason', () => {
    const state = { ...createCoordinatorGateState(['write']), readOnly: true };
    const out = coordinatorGateToolCallOutcome(state, 'write');
    expect(out?.block).toBe(true);
    assertContractB(out!.reason, 'write');
  });

  it('coordinatorGateToolCallOutcome (closed gate) keeps the prefix + next step', () => {
    const state = createCoordinatorGateState(['read']);
    state.closed = true;
    const out = coordinatorGateToolCallOutcome(state, 'read');
    expect(out?.block).toBe(true);
    expect(out!.reason).toContain('Coordinator gate closed');
    expect(isWellFormedDenial(out!.reason)).toBe(true);
  });
});

describe('Contract B — scope / batch / enoent / lock hook denials', () => {
  it('outOfScopeReason names scope, target and the valid boundary', () => {
    const reason = outOfScopeReason('src/api', '../secrets.txt');
    expect(reason).toContain('OUT_OF_SCOPE');
    expect(reason).toContain('src/api/');
    expect(reason).toContain('../secrets.txt');
    expect(reason).toContain('ONLY'); // next-step boundary
    expect(isWellFormedDenial(reason)).toBe(true);
  });

  it('BATCH_SCOPE_LIMIT blocks the 3rd outside-batch read with a well-formed reason', () => {
    const guard = new BatchScopeGuard('c:/ws', 'src#files=a.ts,b.ts');
    guard.onToolCall('read', { path: 'src/x.ts' }); // dep 1 — allowed
    guard.onToolCall('read', { path: 'src/y.ts' }); // dep 2 — allowed
    const blocked = guard.onToolCall('read', { path: 'src/z.ts' }); // 3rd — blocked
    expect(blocked?.block).toBe(true);
    expect(blocked?.reason).toContain('BATCH_SCOPE_LIMIT');
    assertHookDenial(blocked?.reason);
  });

  it('ALREADY_MISSING + ls-force blocks are well-formed (markers preserved)', () => {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'enoent-inv-'));
    try {
      const fb = new EnoentFeedback(ws);
      const miss = (file: string) => ({
        toolCallId: `c-${file}`, toolName: 'read', input: { path: file },
        content: [{ type: 'text' as const, text: 'ENOENT: no such file' }], isError: true,
      });
      // Two misses in the same dir → the 3rd read there is ls-forced.
      fb.afterRead(miss('src/one.ts') as never);
      fb.afterRead(miss('src/two.ts') as never);
      const lsForce = fb.guardRead({ toolCallId: 'c3', toolName: 'read', input: { path: 'src/three.ts' } } as never);
      expect(lsForce?.reason).toContain('ENOENT');
      expect(lsForce?.reason).toContain('Run ls on');
      assertHookDenial(lsForce?.reason);
      // The missed file itself → ALREADY_MISSING on a re-read.
      const already = fb.guardRead({ toolCallId: 'c4', toolName: 'read', input: { path: 'src/one.ts' } } as never);
      expect(already?.reason).toContain('ALREADY_MISSING');
      expect(already?.reason).toContain('FILE_NOT_FOUND');
      assertHookDenial(already?.reason);
    } finally { fs.rmSync(ws, { recursive: true, force: true }); }
  });

  it('synthesis tool-lock denial is well-formed', () => {
    const state = createToolLockState(['read', 'submit_finding']);
    state.locked = true;
    const out = toolLockCallOutcome(state, 'read');
    expect(out?.block).toBe(true);
    assertHookDenial(out?.reason);
    expect(out!.reason).toContain("'read'");
  });
});


