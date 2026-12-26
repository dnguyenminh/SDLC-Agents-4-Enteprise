/**
 * SA4E-445 — Trajectory Replay & Eval Gate runner.
 *
 * Loads a sanitized `.jsonl` failure fixture (one event per line:
 * `{ type, toolName, input, content, isError, meta }`) and feeds every event
 * through the REAL guard/validator that shipped for that bug class:
 *
 *   scope             → withinScope (win32 case-insensitivity + `//` collapse)
 *   readonly-gate     → readOnlyGateVerdict (peer_* allowed, mutating blocked)
 *   dynamic-tool      → createExecuteHandler (approvalHook routing, fail-closed)
 *   result-repeat     → ResultRepeatDedupe ([IDENTICAL RESULT] notice)
 *   sandbox-syntax    → SandboxSyntaxGuard ([SANDBOX_NOTE] from hit #2)
 *   sandbox-violation → runSandboxLocal (policy stderr carries the code once)
 *
 * No network, no real process spawn (policy violations return before spawn).
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { withinScope } from '../../session-host/scope-decision.js';
import { readOnlyGateVerdict } from '../../session-host/tool-capability-registry.js';
import { ResultRepeatDedupe } from '../../session-host/result-repeat-dedupe.js';
import { SandboxSyntaxGuard } from '../../session-host/sandbox-syntax-guard.js';
import { createExecuteHandler } from '../../../pi-agent/extensions/mcp-bridge-extension.js';
import { runSandboxLocal } from '../../sandbox/client-sandbox-execution.js';
import type { McpBridge } from '../../../mcp/mcp-bridge.js';
import type { FeedbackResultEvent } from '../../session-host/models/tool-feedback.js';

export interface TrajectoryEvent {
  type: string;
  toolName: string;
  input: Record<string, unknown>;
  content?: string;
  isError?: boolean;
  meta?: Record<string, unknown>;
}

export interface InvariantResult {
  eventIndex: number;
  type: string;
  passed: boolean;
  skipped: boolean;
  reason: string;
}

export interface ReplaySummary {
  fixture: string;
  results: InvariantResult[];
  passed: number;
  failed: number;
  skipped: number;
}

interface ReplayCtx { dedupe: ResultRepeatDedupe; syntaxGuard: SandboxSyntaxGuard }

/** Parses a JSONL fixture — every non-empty line is one event. */
export function loadTrajectoryFixture(filePath: string): TrajectoryEvent[] {
  return fs.readFileSync(filePath, 'utf-8').split(/\r?\n/).filter((l) => l.trim().length > 0)
    .map((line, i) => {
      const p = JSON.parse(line) as Partial<TrajectoryEvent>;
      if (typeof p.type !== 'string' || typeof p.toolName !== 'string') {
        throw new Error(`fixture line ${i + 1} of ${filePath}: missing 'type' or 'toolName'`);
      }
      return { type: p.type, toolName: p.toolName, input: p.input ?? {}, content: p.content, isError: p.isError, meta: p.meta };
    });
}

function ok(i: number, ev: TrajectoryEvent, reason: string): InvariantResult {
  return { eventIndex: i, type: ev.type, passed: true, skipped: false, reason };
}
function fail(i: number, ev: TrajectoryEvent, reason: string): InvariantResult {
  return { eventIndex: i, type: ev.type, passed: false, skipped: false, reason };
}
function skipIfOtherPlatform(ev: TrajectoryEvent, i: number): InvariantResult | undefined {
  const platform = ev.meta?.platform;
  if (typeof platform === 'string' && platform !== process.platform) {
    return { eventIndex: i, type: ev.type, passed: true, skipped: true, reason: `platform '${platform}' != '${process.platform}'` };
  }
  return undefined;
}

/** Pads a seed to the dedupe threshold — deterministic, identical seeds stay identical. */
function paddedContent(ev: TrajectoryEvent): string {
  const seed = ev.content ?? '';
  const target = typeof ev.meta?.padTo === 'number' ? ev.meta.padTo : 600;
  return seed.length >= target ? seed : seed + 'x'.repeat(target - seed.length);
}

function resultEvent(ev: TrajectoryEvent, i: number): FeedbackResultEvent {
  return {
    toolName: ev.toolName, toolCallId: `call-${i}`, input: ev.input,
    content: [{ type: 'text', text: paddedContent(ev) }], isError: ev.isError === true,
  };
}

function checkScope(ev: TrajectoryEvent, i: number): InvariantResult {
  const scope = String(ev.meta?.scope ?? '');
  const target = String(ev.input.path ?? ev.input.file_path ?? '');
  const actual = withinScope(scope, target);
  const expected = ev.meta?.expect === 'in-scope';
  return actual === expected
    ? ok(i, ev, `withinScope ok (${actual})`)
    : fail(i, ev, `withinScope('${scope}', '${target}') = ${actual}, expected ${expected}`);
}

function checkReadOnlyGate(ev: TrajectoryEvent, i: number): InvariantResult {
  const verdict = readOnlyGateVerdict(ev.toolName);
  const blocked = verdict !== undefined;
  const expected = ev.meta?.expect === 'block';
  if (blocked !== expected) return fail(i, ev, `readOnlyGateVerdict('${ev.toolName}') blocked=${blocked}, expected ${expected}`);
  if (blocked && !verdict.includes(ev.toolName)) return fail(i, ev, `denial does not name '${ev.toolName}'`);
  return ok(i, ev, `read-only gate ok (blocked=${blocked})`);
}

async function checkDynamicTool(ev: TrajectoryEvent, i: number): Promise<InvariantResult> {
  const hookMode = String(ev.meta?.hook ?? 'none');
  let hookCalls = 0;
  const approvalHook = hookMode === 'approve'
    ? async () => { hookCalls++; return true; }
    : hookMode === 'deny' ? async () => { hookCalls++; return false; } : undefined;
  const bridge = { callTool: async () => 'ok' } as unknown as McpBridge;
  const handler = createExecuteHandler(bridge, 'execute_dynamic_tool', { type: 'object' },
    { allowDynamicChaining: true, approvalHook });
  const res = await handler(`call-${i}`, ev.input) as { isError?: boolean; details?: Record<string, unknown> };
  const expect = String(ev.meta?.expect ?? '');
  const success = res.isError !== true && res.details?.success === true;
  const code = res.details?.error;
  if (expect === 'auto-run') return success && hookCalls === 0 ? ok(i, ev, 'read-only target ran without prompting') : fail(i, ev, `expected auto-run, got success=${success} hookCalls=${hookCalls}`);
  if (expect === 'approved-run') return success && hookCalls === 1 ? ok(i, ev, 'approved target ran') : fail(i, ev, `expected approved-run, got success=${success} hookCalls=${hookCalls}`);
  if (expect === 'approval-denied') return res.isError === true && code === 'approval_denied' ? ok(i, ev, 'failed closed (approval_denied)') : fail(i, ev, `expected approval_denied, got ${String(code)}`);
  if (expect === 'chaining-denied') return res.isError === true && code === 'chaining_denied' && hookCalls === 0 ? ok(i, ev, 'failed closed (chaining_denied)') : fail(i, ev, `expected chaining_denied, got ${String(code)}`);
  return fail(i, ev, `unknown expect '${expect}'`);
}

function checkResultRepeat(ev: TrajectoryEvent, i: number, ctx: ReplayCtx): InvariantResult {
  const patch = ctx.dedupe.handle(resultEvent(ev, i), undefined);
  const text = patch?.content.map((c) => c.text).join('\n') ?? '';
  const deduped = text.includes('[IDENTICAL RESULT]');
  const expected = ev.meta?.expect === 'deduped';
  return deduped === expected
    ? ok(i, ev, `result-repeat ok (deduped=${deduped})`)
    : fail(i, ev, `expected deduped=${expected}, got deduped=${deduped}`);
}

function checkSandboxSyntax(ev: TrajectoryEvent, i: number, ctx: ReplayCtx): InvariantResult {
  const patch = ctx.syntaxGuard.handle(resultEvent(ev, i), undefined);
  const text = patch?.content.map((c) => c.text).join('\n') ?? ev.content ?? '';
  const noted = text.includes('[SANDBOX_NOTE]');
  const expected = ev.meta?.expect === 'noted';
  return noted === expected
    ? ok(i, ev, `sandbox-syntax ok (noted=${noted})`)
    : fail(i, ev, `expected noted=${expected}, got noted=${noted}`);
}

async function checkSandboxViolation(ev: TrajectoryEvent, i: number): Promise<InvariantResult> {
  const res = await runSandboxLocal(String(ev.input.executable), (ev.input.args ?? []) as string[], os.tmpdir(), 1000);
  const rule = String(ev.meta?.rule ?? '');
  if (res.isPolicyError !== true) return fail(i, ev, `expected isPolicyError for rule '${rule}'`);
  if (!res.stderr.startsWith(`${rule}:`)) return fail(i, ev, `stderr does not start with '${rule}:'`);
  if (res.stderr.includes(`${rule}: ${rule}:`)) return fail(i, ev, `stderr DOUBLES the rule prefix: ${res.stderr}`);
  return ok(i, ev, `policy stderr carries '${rule}' exactly once`);
}

/** Replays one fixture through the live guards — fresh per-fixture guard state. */
export async function replayTrajectory(filePath: string): Promise<ReplaySummary> {
  const events = loadTrajectoryFixture(filePath);
  const ctx: ReplayCtx = { dedupe: new ResultRepeatDedupe(), syntaxGuard: new SandboxSyntaxGuard() };
  const results: InvariantResult[] = [];
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const skipped = skipIfOtherPlatform(ev, i);
    if (skipped) { results.push(skipped); continue; }
    switch (ev.type) {
      case 'scope': results.push(checkScope(ev, i)); break;
      case 'readonly-gate': results.push(checkReadOnlyGate(ev, i)); break;
      case 'dynamic-tool': results.push(await checkDynamicTool(ev, i)); break;
      case 'result-repeat': results.push(checkResultRepeat(ev, i, ctx)); break;
      case 'sandbox-syntax': results.push(checkSandboxSyntax(ev, i, ctx)); break;
      case 'sandbox-violation': results.push(await checkSandboxViolation(ev, i)); break;
      default: results.push(fail(i, ev, `unknown event type '${ev.type}'`));
    }
  }
  return {
    fixture: path.basename(filePath), results,
    passed: results.filter((r) => r.passed && !r.skipped).length,
    failed: results.filter((r) => !r.passed && !r.skipped).length,
    skipped: results.filter((r) => r.skipped).length,
  };
}
