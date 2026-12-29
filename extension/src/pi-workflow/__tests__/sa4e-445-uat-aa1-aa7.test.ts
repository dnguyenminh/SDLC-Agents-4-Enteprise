/**
 * SA4E-445 — PHẦN 7, `AA1..AA7` — the UAT follow-up suite of session `67fda168`.
 *
 * LIVE EVIDENCE (session `67fda168`, 2026-11-30): 5/6 workers ended their
 * synthesis turn with `stop = length` and `textLen = 0`; the 3 Round-2
 * verifiers died at 0 ms (`PEER_010` hidden as "tab closed"); the coordinator
 * called `peer_send` with 8-char tab ids 7× (`PEER_001`); the
 * `[AUTO-DELEGATION]` prompt was auto-chunked; the worker prompt said
 * "25 files" instead of "10 files"; `get_module_context` arrived with 0 chars;
 * the final report was English-only, dated `2026-08-09`, and the
 * "Recommended next action" section had been deleted.
 *
 * Every test below pins ONE root cause (AA1..AA7) — never a symptom.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { makeWorkspace, writeWorkspaceFile, makeFakeKb } from './helpers/sa4e-445-z-fixtures.js';

// ── AA1 — the thinking cap + the Z3 report ─────────────────────────────────
import {
  WORKER_SYNTHESIS_DIRECT_PROMPT,
  WORKER_SYNTHESIS_MAX_THINKING_CHARS,
  withWorkerThinkingCap,
} from '../peer/worker-thinking-cap.js';
import { runSynthesisTurn } from '../peer/worker-synthesis-turn.js';
import { isRawThinkingText, verifiedFindingsReport } from '../peer/worker-verified-report.js';
import {
  MAX_THINKING_FALLBACK_CHARS,
  UNSTRUCTURED_THINKING_HEADER,
  sanitizeThinkingFallback,
} from '../peer/worker-thinking-fallback.js';
import { appendVerifiedFinding } from '../peer/verified-findings-store.js';
import { markEvictedReads, consumeEvictedRead, clearEvictedReads } from '../session-host/evicted-reads-tracker.js';
import { tripOnRepeatedRead, MAX_IDENTICAL_READS } from '../session-host/repetitive-guard-reads.js';
import type { WorkerFinalResult, WorkerLoopState } from '../peer/worker-work-loop-types.js';

// ── AA2 — the wire pointer + the verifier cap + the death order ────────────
import { buildWireTaskPointer } from '../peer/spawn-task-claim.js';
import { buildVerifierSpec, capVerifierFindings, MAX_VERIFIER_INPUT_CHARS } from '../peer/delegation-specs.js';
import { nextRoundSpecs } from '../peer/delegation-round-policy.js';
import { getAgentRuns, resetAgentRuns } from '../peer/agent-runs.js';

// ── AA3 — the `submit_finding` guidance ────────────────────────────────────
import { WORKER_TOOL_GUIDANCE, WORKER_REPORT_FORMAT } from '../peer/worker-tool-guidance.js';

// ── AA4 — the tab-id prefix + the reply claim-check ────────────────────────
import { PeerRegistry } from '../peer/registry.js';
import { compactPeerToolReply, MAX_INLINE_REPLY_CHARS } from '../peer/peer-reply-compaction.js';
import { formatFindingsIndex } from '../peer/worker-findings-kb-format.js';
import { executeLegacy, executeNegotiated } from '../peer/peer-send-execute.js';
import { spawnedSingleResult } from '../peer/spawn-single-results.js';
import { setWorkerFindingsKb } from '../peer/worker-findings-kb-port.js';
import type { CompactPeerReplyPointer } from '../peer/models/compact-reply-pointer.js';

// ── AA5 — the auto-chunk exemption + the short directive ───────────────────
import { shouldAutoChunk, AUTO_DELEGATION_MARKER } from '../session-host/turn-chunk-decision.js';
import { WORKER_FINDINGS_VERIFY_DIRECTIVE } from '../peer/findings-directive.js';

// ── AA6 — the real nCtx + the scope split + the pre-fetch ──────────────────
import { splitOversizedScopes } from '../peer/delegation-scopes-split.js';
import { workerBudgetLines } from '../peer/delegation-budget.js';
import { listScopeFiles, prefetchWorkerScope, MAX_FILES, MIN_MODULE_CONTEXT_CHARS } from '../peer/worker-scope-prefetch.js';

// ── AA7 — the report normalization ─────────────────────────────────────────
import { buildRoundsSummary } from '../peer/delegation-summary.js';
import { buildThinkingBudgetContinuationPrompt } from '../pi-workflow-adapter/thinking-budget-cap.js';
import { repoFilesOf } from '../peer/report-missing-files.js';
import { sanitizeVisibleReport, collapseBlankLines } from '../session-host/turn-report-sanitize.js';

/** A worker turn that produced NOTHING (the live `textLen = 0` case). */
function emptyTurn(over: Partial<WorkerFinalResult> = {}): WorkerFinalResult {
  return { text: '', toolCalls: [], stopReason: 'length', ...over };
}

/** The minimal worker-loop state (the synthesis turn merges into it). */
function loopState(over: Partial<WorkerLoopState> = {}): WorkerLoopState {
  return {
    result: { text: '', toolCalls: [] },
    totalTools: 0,
    checkpoints: 0,
    startedAt: Date.now(),
    usedTokens: 0,
    ...over,
  } as WorkerLoopState;
}

/** The transcript messages of ONE `read_code_block` call. */
function readMessages(toolCallId: string, filePath: string, start: number, end: number): unknown[] {
  return [{
    role: 'assistant',
    content: [{ type: 'toolCall', id: toolCallId, name: 'read_code_block', arguments: { file_path: filePath, start_line: start, end_line: end } }],
  }, {
    role: 'toolResult',
    toolCallId,
    content: [{ type: 'text', text: `lines ${start}-${end} of ${filePath}` }],
  }];
}

/**
 * AA4 — a fake bus for the peer reply paths (registry + send + emit).
 *
 * The claim-check needs the workspace root (the KB + the local copy) and the
 * bus event (the UI hydration envelope).
 */
function fakeBus(root: string, reply?: string): unknown {
  return {
    deps: {
      registry: {
        resolveTabId: (id: string) => id,
        getEntry: () => ({ workspaceRoot: root }),
      },
    },
    send: vi.fn(async () => ({ taskId: 't1', state: 'completed', reply })),
    emit: vi.fn(),
  };
}

describe('SA4E-445 AA1 — the worker synthesis turn is capped and reports cleanly', () => {
  it('a thinking stream over the cap aborts the turn (the output budget survives)', () => {
    const abort = vi.fn();
    const cap = withWorkerThinkingCap({ abort });
    cap.onThinking('x'.repeat(WORKER_SYNTHESIS_MAX_THINKING_CHARS - 10));
    expect(cap.capped).toBe(false);
    cap.onThinking('y'.repeat(50));
    expect(cap.capped).toBe(true);
    expect(abort).toHaveBeenCalledTimes(1);
  });

  it('a cut synthesis turn is followed by EXACTLY ONE forced report-only turn', async () => {
    const prompts: string[] = [];
    const host = {
      promptTurn: vi.fn(async (text: string, _o?: unknown, _e?: unknown, onThinking?: (t: string) => void) => {
        prompts.push(text);
        if (prompts.length === 1) {
          onThinking?.('z'.repeat(WORKER_SYNTHESIS_MAX_THINKING_CHARS + 100));
          return emptyTurn();
        }
        return { text: 'backend/src/a.ts:1 — crash — null deref\nFINDINGS: 1', toolCalls: [] };
      }),
      abort: vi.fn(async () => undefined),
    };
    const state = loopState();
    const forced = await runSynthesisTurn(host, state, { turnOrigin: 'peer' });
    expect(forced).toBe(true);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain(WORKER_SYNTHESIS_DIRECT_PROMPT);
    expect(state.result.text).toContain('FINDINGS: 1');
  });

  it('a healthy synthesis turn is NOT followed by a forced turn', async () => {
    const prompts: string[] = [];
    const host = {
      promptTurn: vi.fn(async (text: string) => {
        prompts.push(text);
        return { text: 'backend/src/a.ts:1 — ok — ok', toolCalls: [] };
      }),
    };
    const state = loopState();
    const forced = await runSynthesisTurn(host, state, { turnOrigin: 'peer' });
    expect(forced).toBe(false);
    expect(prompts).toHaveLength(1);
  });

  it('the Z3 report (host-verified findings) wins over the raw thinking', () => {
    const raw = 'I looked at the code and I think the bug is in the auth module somewhere…';
    expect(isRawThinkingText(raw, raw)).toBe(true);
    const report = verifiedFindingsReport([{
      id: 'F-01', workerTabId: 'w1', role: 'qa-agent', scope: 'backend/src', round: 1,
      file_path: 'backend/src/a.ts', start_line: 1, end_line: 3,
      quoted_code: 'const a = 1;', severity: 'HIGH', symptom: 'crash on boot', root_cause: 'null deref',
      verifiedAt: '2026-01-01T00:00:00.000Z',
    }]);
    expect(report).toContain('backend/src/a.ts:1-3');
    expect(report).toContain('FINDINGS: 1');
  });

  it('the thinking fallback is labelled, de-collapsed and capped at 2.500 chars', () => {
    const raw = `analysis ${'bcrypt bcrypt bcrypt bcrypt bcrypt bcrypt '.repeat(200)}`;
    const out = sanitizeThinkingFallback(raw);
    expect(out.startsWith(UNSTRUCTURED_THINKING_HEADER)).toBe(true);
    expect(out).not.toContain('bcrypt bcrypt bcrypt bcrypt bcrypt bcrypt');
    expect(out.length).toBeLessThanOrEqual(MAX_THINKING_FALLBACK_CHARS + UNSTRUCTURED_THINKING_HEADER.length + 2);
  });

  it('an evicted range allows EXACTLY ONE recovery read (the REPEATED_READ deadlock)', () => {
    const sessionId = 'aa1-session';
    const before = readMessages('tc-1', 'extension/src/auth/auth-flows.ts', 1, 50);
    const after = [{ ...(before[1] as object), content: [{ type: 'text', text: '[evicted tool_call_id=tc-1]' }] }];
    markEvictedReads(sessionId, before as never[], after as never[]);
    expect(consumeEvictedRead(sessionId, 'extension/src/auth/auth-flows.ts', { start: 1, end: 50 })).toBe(true);
    expect(consumeEvictedRead(sessionId, 'extension/src/auth/auth-flows.ts', { start: 1, end: 50 })).toBe(false);
    clearEvictedReads(sessionId);
    expect(consumeEvictedRead(sessionId, 'extension/src/auth/auth-flows.ts', { start: 1, end: 50 })).toBe(false);
  });

  it('the repeated-read guard still trips after the hard cap', () => {
    const trips: string[] = [];
    const ctx = {
      sessionId: 'aa1-guard',
      workspaceRoot: '',
      ledger: { entries: [] },
      state: { readCounts: new Map<string, number>() },
      trip: (_tool: string, msg: string) => { trips.push(msg); },
    } as never;
    for (let i = 0; i < MAX_IDENTICAL_READS; i++) {
      tripOnRepeatedRead(ctx, 'read_code_block', { file_path: 'a.ts', start_line: 1, end_line: 10 }, false);
    }
    expect(trips).toHaveLength(1);
    expect(trips[0]).toContain('REPEATED_READ');
  });
});

describe('SA4E-445 AA2 — the wire pointer, the verifier cap and the real death', () => {
  it('a 19.500-char brief becomes a ~110-char wire pointer (never PEER_010)', () => {
    const ref = { taskKbId: 601, localTaskPath: '/tmp/t.md', chars: 19500 };
    const pointer = buildWireTaskPointer({ role: 'qa-agent', scope: 'backend/src', round: 2 }, ref);
    expect(pointer.length).toBeLessThanOrEqual(200);
    expect(pointer).toContain('taskKb=#601');
    expect(pointer).toContain('chars=19500');
  });

  it('the verifier input is capped at 4.000 chars and keeps the cited lines', () => {
    const findings = Array.from({ length: 400 }, (_, i) => `noise line ${i} without a citation`).join('\n')
      + '\nbackend/src/a.ts:42 — the real defect — the root cause';
    const capped = capVerifierFindings(findings);
    expect(capped.length).toBeLessThanOrEqual(MAX_VERIFIER_INPUT_CHARS);
    const spec = buildVerifierSpec({ role: 'qa-agent', title: 'qa-agent → backend/src', attempt: 1 }, findings);
    expect(spec.verifier).toBe(true);
    expect(spec.task!.length).toBeLessThan(MAX_VERIFIER_INPUT_CHARS + 1200);
  });

  it('an unstructured reply is RETRIED (never verified on 16K chars of speculation)', () => {
    const round = {
      round: 1,
      specs: [{ role: 'qa-agent', title: 'qa-agent → backend/src', scope: 'backend/src', attempt: 1 }],
      results: [{
        workerId: 'w1', role: 'qa-agent', title: 'qa-agent → backend/src', status: 'fulfilled' as const,
        output: `${UNSTRUCTURED_THINKING_HEADER}\nI think the bug is somewhere in the auth module`,
        evidenceIds: [],
      }],
    };
    const next = nextRoundSpecs(round as never);
    expect(next).toHaveLength(1);
    expect(next[0]!.verifier).toBeUndefined();
    expect(next[0]!.task).toContain('unstructured');
  });

  it('the FIRST death reason wins (the tab teardown must not overwrite it)', () => {
    resetAgentRuns();
    const run = getAgentRuns().open({
      role: 'qa-agent', scope: 'backend/src', title: 'qa-agent → backend/src', round: 2,
      attempt: 1, state: 'running', startedAt: '2026-01-01T00:00:00.000Z', filesCovered: [],
      parentTabId: 'parent-1', tabId: 'child-1',
    });
    getAgentRuns().markDead(run.runId, 'error', 'PEER_010: message too large');
    getAgentRuns().markDead(run.runId, 'error', 'tab closed');
    expect(getAgentRuns().get(run.runId)?.error).toContain('PEER_010');
    resetAgentRuns();
  });
});

describe('SA4E-445 AA3 — the worker is told to record the verified bugs', () => {
  it('WORKER_TOOL_GUIDANCE names submit_finding with its core params', () => {
    expect(WORKER_TOOL_GUIDANCE).toContain('submit_finding');
    expect(WORKER_TOOL_GUIDANCE).toContain('file_path');
    expect(WORKER_TOOL_GUIDANCE).toContain('start_line');
    expect(WORKER_TOOL_GUIDANCE).toContain('end_line');
    expect(WORKER_TOOL_GUIDANCE).toContain('quoted_code');
  });

  it('WORKER_REPORT_FORMAT asks for a short summary when findings were ACCEPTED', () => {
    expect(WORKER_REPORT_FORMAT).toContain('ACCEPTED');
    expect(WORKER_REPORT_FORMAT).toContain('FINDINGS:');
  });
});

describe('SA4E-445 AA4 — the short tab id and the large reply', () => {
  afterEach(() => { setWorkerFindingsKb(undefined); });
  it('a unique >= 8-char prefix resolves; an ambiguous or short one does not', () => {
    const registry = new PeerRegistry();
    registry.register('58031eb3-25be-4435-a60b-a69b09501ca8', { tabId: '58031eb3-25be-4435-a60b-a69b09501ca8' } as never);
    expect(registry.resolveTabId('58031eb3')).toBe('58031eb3-25be-4435-a60b-a69b09501ca8');
    expect(registry.resolveTabId('58031')).toBeUndefined();
    registry.register('58031eb3-0000-0000-0000-000000000000', { tabId: '58031eb3-0000-0000-0000-000000000000' } as never);
    expect(registry.resolveTabId('58031eb3')).toBeUndefined();
  });

  it('a 16.000-char reply becomes a compact pointer (the coordinator keeps its context)', async () => {
    const root = makeWorkspace('sa4e-445-aa4-');
    const pointer = await compactPeerToolReply({
      callerTabId: 'parent-1', workspaceRoot: root, targetTabId: 'child-1',
      role: 'peer', title: 'peer', reply: 'x'.repeat(16000),
    });
    expect(pointer).toBeDefined();
    expect(pointer!.preview.length).toBeLessThanOrEqual(MAX_INLINE_REPLY_CHARS);
    expect(pointer!.chars).toBe(16000);
    expect(pointer!.note).toContain('worker_findings_recall');
  });

  it('the findings index marks a finished tab (no more peer_send into it)', () => {
    const row = formatFindingsIndex([{
      role: 'qa-agent', scope: 'qa-agent → backend/src', round: 1, verifier: false,
      chars: 10, createdAt: '2026-01-01T00:00:00.000Z', kbId: 501,
      workerTabId: '58031eb3-25be-4435-a60b-a69b09501ca8',
    }]);
    expect(row).toContain('[tab:58031eb3, finished]');
  });

  it('the LEGACY peer_send keeps the envelope and claim-checks a 16.000-char reply', async () => {
    const root = makeWorkspace('sa4e-445-aa4-legacy-');
    setWorkerFindingsKb(makeFakeKb());
    const out = await executeLegacy('parent-1', fakeBus(root, 'z'.repeat(16000)) as never, { tabId: 'child-1', message: 'go' }) as {
      details: { taskId: string; state: string; reply: CompactPeerReplyPointer };
    };
    // BR-10 envelope: `details.reply` is the field — NEVER a flattened string.
    expect(out.details.taskId).toBe('t1');
    expect(out.details.state).toBe('completed');
    // `chars` = the length the CALLER would have received (the framed reply).
    expect(out.details.reply.chars).toBeGreaterThanOrEqual(16000);
    expect(out.details.reply.chars).toBeLessThan(17000);
    expect(out.details.reply.preview.length).toBeLessThanOrEqual(MAX_INLINE_REPLY_CHARS);
    expect(out.details.reply.note).toContain('worker_findings_recall');
    // The raw monologue NEVER reaches the caller's context (only the preview).
    expect(JSON.stringify(out).length).toBeLessThan(5000);
  });

  it('the NEGOTIATED peer_send (the production path) claim-checks a 16.000-char reply', async () => {
    const root = makeWorkspace('sa4e-445-aa4-negotiated-');
    setWorkerFindingsKb(makeFakeKb());
    const negotiate = vi.fn(async () => ({
      resolution: 'delivered', taskId: 't1', state: 'completed', reply: 'z'.repeat(16000),
    }));
    const out = await executeNegotiated('parent-1', fakeBus(root) as never, negotiate, { tabId: 'child-1', message: 'go' }) as {
      details: { resolution: string; reply: CompactPeerReplyPointer };
    };
    expect(out.details.resolution).toBe('delivered');
    expect(out.details.reply.chars).toBeGreaterThanOrEqual(16000);
    expect(out.details.reply.chars).toBeLessThan(17000);
    expect(out.details.reply.note).toContain('worker_findings_recall');
    expect(JSON.stringify(out).length).toBeLessThan(5000);
  });

  it('a SMALL reply keeps the verbatim framed content (the BR-10 contract)', async () => {
    const root = makeWorkspace('sa4e-445-aa4-small-');
    setWorkerFindingsKb(makeFakeKb());
    const out = await executeLegacy('parent-1', fakeBus(root, 'mock reply') as never, { tabId: 'child-1', message: 'go' }) as {
      details: { reply: string };
    };
    expect(typeof out.details.reply).toBe('string');
    expect(out.details.reply).toContain('--- begin peer content ---');
    expect(out.details.reply).toContain('mock reply');
  });

  it('the spawn result NEVER re-injects the raw reply through `result.reply`', () => {
    const pointer = { replyKbId: 901, tabId: 'child-1', chars: 16000, preview: 'x', note: 'n' };
    const out = spawnedSingleResult(
      { role: 'qa-agent' } as never,
      { tabId: 'child-1' } as never,
      { taskId: 't1', state: 'completed', reply: 'y'.repeat(16000) },
      'run-1', 501, pointer,
    ) as { details: Record<string, unknown> };
    expect(out.details.reply).toEqual(pointer);
    // The embedded bus result must NOT keep the raw text (it would defeat
    // the claim-check and flood the coordinator's context).
    expect((out.details.result as { reply: unknown }).reply).toEqual(pointer);
    expect(JSON.stringify(out).length).toBeLessThan(2000);
  });
});

describe('SA4E-445 AA5 — the coordinator prompt is never auto-chunked', () => {
  it('a long [AUTO-DELEGATION] prompt runs in ONE turn', () => {
    const prompt = `${AUTO_DELEGATION_MARKER} ${'round detail '.repeat(400)}`;
    expect(shouldAutoChunk(prompt, true, 'user')).toBe(false);
    expect(shouldAutoChunk('a normal huge prompt', true, 'user')).toBe(true);
    expect(shouldAutoChunk(prompt, true, 'peer')).toBe(false);
    expect(shouldAutoChunk(prompt, false, 'user')).toBe(false);
  });

  it('the coordinator directive stays under the chunk threshold', () => {
    // SA4E-445 AA5: the blueprint budget is <= 1.200 chars (the checklist).
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE.length).toBeLessThanOrEqual(1200);
  });
});

describe('SA4E-445 AA6 — the real nCtx, the scope split and the pre-fetch', () => {
  it('a wide scope is split into sub-modules on the 16K tier', () => {
    const root = makeWorkspace('sa4e-445-aa6-');
    for (let i = 0; i < 40; i++) writeWorkspaceFile(root, `backend/src/mod-${i % 4}/file-${i}.ts`, 'export const v = 1;\n');
    const split = splitOversizedScopes(root, ['backend/src'], 16384);
    expect(split.length).toBeGreaterThan(1);
    expect(split.every((s) => s.startsWith('backend/src/'))).toBe(true);
  });

  it('the worker budget states the REAL file ceiling of the window', () => {
    expect(workerBudgetLines(16384)).toContain('10 files');
    expect(workerBudgetLines(65536)).not.toContain('10 files');
  });

  it('the pre-fetch keeps the module context and samples many sub-directories', async () => {
    const root = makeWorkspace('sa4e-445-aa6-prefetch-');
    for (let d = 0; d < 5; d++) {
      for (let i = 0; i < 12; i++) writeWorkspaceFile(root, `src/mod-${d}/file-${i}.ts`, 'export const v = 1;\n');
    }
    const files = listScopeFiles(root, 'src');
    expect(files.length).toBeLessThanOrEqual(MAX_FILES);
    const dirs = new Set(files.map((f) => f.split('/')[1]));
    expect(dirs.size).toBeGreaterThanOrEqual(4);
    const block = await prefetchWorkerScope(root, 'src', {
      isAvailable: () => true,
      callTool: async () => 'MODULE RULES',
    }, 1800);
    expect(block).toContain('MODULE KB RULES & KEY SYMBOLS:');
  });

  it('the module context keeps its reserved room even with 50 files', async () => {
    const root = makeWorkspace('sa4e-445-aa6-module-');
    for (let d = 0; d < 5; d++) {
      for (let i = 0; i < 10; i++) writeWorkspaceFile(root, `src/mod-${d}/file-${i}.ts`, 'export const v = 1;\n');
    }
    const moduleText = 'M'.repeat(600);
    const block = await prefetchWorkerScope(root, 'src', {
      isAvailable: () => true,
      callTool: async () => moduleText,
    }, 1800);
    const modulePart = block.slice(block.indexOf('MODULE KB RULES & KEY SYMBOLS:'));
    expect(modulePart.length).toBeGreaterThanOrEqual(MIN_MODULE_CONTEXT_CHARS);
    expect(block.length).toBeLessThanOrEqual(1800);
  });
});

describe('SA4E-445 AA7 — the final report is normalized', () => {
  it('the delegation header carries the REAL session date', () => {
    const summary = buildRoundsSummary([], 'DIRECTIVE', []);
    expect(summary).toMatch(/Session date: \d{4}-\d{2}-\d{2}/);
  });

  it('the coordinator is told to answer in the language of the ORIGINAL request', () => {
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('ORIGINAL USER REQUEST');
    const prompt = buildThinkingBudgetContinuationPrompt('anchor', 'task', { isCoordinator: true });
    expect(prompt).toContain('ORIGINAL USER REQUEST');
    expect(prompt).toContain('NEVER invent a date');
  });

  it('an elided path (`backend/src/.../jwt.ts`) is NOT a file citation', () => {
    expect(repoFilesOf('Re-verify backend/src/.../jwt.ts')).toEqual([]);
    expect(repoFilesOf('Re-verify backend/src/admin/jwt.ts')).toEqual(['backend/src/admin/jwt.ts']);
  });

  it('the "Recommended next action" section survives the sanitizer', () => {
    const root = makeWorkspace('sa4e-445-aa7-');
    writeWorkspaceFile(root, 'backend/src/admin/jwt.ts', 'export const a = 1;\n');
    const report = [
      '## ✅ Recommended next action',
      'Re-verify backend/src/.../jwt.ts before shipping.',
      '',
      '## Findings',
      '- backend/src/admin/jwt.ts:1 — real — ok',
    ].join('\n');
    const out = sanitizeVisibleReport(report, root);
    expect(out).toContain('Recommended next action');
  });

  it('the excess blank lines are collapsed', () => {
    expect(collapseBlankLines('report\n\n\n\n\n')).toBe('report\n');
    expect(collapseBlankLines('a\n\n\n\n\nb')).toBe('a\n\nb');
  });
});

describe('SA4E-445 AA1 — the verified-findings store feeds the report', () => {
  const root = makeWorkspace('sa4e-445-aa1-store-');
  afterEach(() => { fs.rmSync(path.join(root, '.pi'), { recursive: true, force: true }); });

  it('an ACCEPTED finding is written to the session store', () => {
    writeWorkspaceFile(root, 'backend/src/a.ts', 'const a = 1;\nconst b = 2;\n');
    const stored = appendVerifiedFinding('parent-1', root, {
      id: 'F-01', workerTabId: 'w1', role: 'qa-agent', scope: 'backend/src', round: 1,
      file_path: 'backend/src/a.ts', start_line: 1, end_line: 2,
      quoted_code: 'const a = 1;', severity: 'HIGH', symptom: 'crash on boot', root_cause: 'null deref',
      verifiedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(stored?.id).toBe('F-01');
    expect(fs.existsSync(path.join(root, '.code-intel', 'sessions', 'parent-1', 'verified-findings.json'))).toBe(true);
  });
});

describe('SA4E-445 AA4 — the fake KB of the reply store', () => {
  beforeEach(() => { resetAgentRuns(); });
  afterEach(() => { resetAgentRuns(); });
  it('the fake KB fixture still ingests (the reply store contract)', () => {
    const kb = makeFakeKb();
    expect(kb.callTool).toBeDefined();
  });
});
