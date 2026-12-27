/**
 * SA4E-454 dot 8.7 Muc 2 — PRODUCTION-READINESS SMOKE TEST, part 2 (flows 3+4).
 *
 * Flow 3: 3 parallel `read_code_block` blocked by the REAL coordinator gate in
 *   ONE assistant turn ⇒ the REAL `RepetitiveToolCallGuard` does NOT trip
 *   (one failure counted); the final report then runs through the REAL
 *   `sanitizeReport`: the English meta-preamble is cut, the denial
 *   `chưa đưa vào [CONFIRMED]` is kept, the refuted `#kbId` is labelled
 *   `[SYSTEM-CHECK: REFUTED by verifier]`, and the inflated severity is
 *   labelled on the VERBATIM `dfbfb54d` block.
 * Flow 4: the REAL tool-feedback extension with a batch `#files=` scope —
 *   batch files + 2 dependencies pass, the 3rd distinct file is blocked.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createCoordinatorGateState, coordinatorGateToolCallOutcome } from '../session-host/coordinator-tool-gate.js';
import { createRepetitiveToolCallGuard } from '../session-host/repetitive-tool-call-guard.js';
import { createToolFeedbackExtension } from '../session-host/tool-feedback-extension.js';
import { sanitizeReport } from '../peer/report-sanitize.js';
import { appendVerifiedFinding } from '../peer/verified-findings-store.js';
import { appendWorkerFindingsIndex } from '../session-host/worker-findings-index.js';
import { COORDINATOR_ALLOW_TOOLS } from '../peer/constants.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import type { VerifiedFindingRecord } from '../peer/models/structured-finding.js';

const workspaces: string[] = [];
beforeEach(() => { /* per-test workspace */ });
afterEach(() => { for (const w of workspaces.splice(0)) fs.rmSync(w, { recursive: true, force: true }); });

/** The VERBATIM `dfbfb54d` report (meta-preamble + denial + refuted id + inflated severity). */
const REPORT = [
  'I have enough verified data now. Let me compose the final consolidated report in Vietnamese.',
  '',
  '# 📋 BÁO CÁO TỔNG HỢP',
  '',
  '- Chưa xác thực → chưa đưa vào [CONFIRMED].',
  '',
  '### 🔴 Lỗi #1 (HIGH — crash runtime)',
  '- **File:** `extension/src/ai-context-commands.ts:50-52`',
  '- **Severity:** HIGH',
  '- **Source:** [#658913] (verify, QUOTE-MATCHED → CONFIRMED)',
].join('\n');

/** Seed the REFUTED scope family (Round-1 Doer + Round-2 clean Verifier). */
function seedRefutedFamily(sessionId: string, ws: string): void {
  const now = new Date().toISOString();
  const row = (over: Partial<WorkerFindingIndexEntry>): WorkerFindingIndexEntry => ({
    sessionId, role: 'dev-agent', scope: 'scopeB', round: 1, kbId: 658913,
    chars: 40, declaredCount: 2, workerTabId: 'w-b', verifier: false, createdAt: now,
    verified: true, verifiedCount: 0, ...over,
  } as never as WorkerFindingIndexEntry);
  appendWorkerFindingsIndex(sessionId, ws, row({}) as never as WorkerFindingIndexEntry);
  appendWorkerFindingsIndex(sessionId, ws, row({
    scope: 'scopeB (verify)', kbId: 658935, workerTabId: 'v-b', verifier: true, declaredCount: 0,
  }) as never as WorkerFindingIndexEntry);
}

/** A workspace with the cited file + the verified-LOW record + the REFUTED family. */
function fidelityWorkspace(): { ws: string; sessionId: string } {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'd87-fid-'));
  workspaces.push(ws);
  const cited = path.join(ws, 'extension', 'src', 'ai-context-commands.ts');
  fs.mkdirSync(path.dirname(cited), { recursive: true });
  fs.writeFileSync(cited, Array.from({ length: 60 }, (_, i) => `const l${i + 1} = ${i + 1};`).join('\n'));
  const sessionId = `d87-fid-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  appendVerifiedFinding(sessionId, ws, {
    file_path: 'extension/src/ai-context-commands.ts', start_line: 50, end_line: 52,
    quoted_code: 'const offset = compute();', severity: 'LOW',
    symptom: 'highlight jumps lines', root_cause: 'offset read before clamp',
    id: 'F-01', workerTabId: 'w1', role: 'dev-agent', scope: 'extension/src', round: 1,
    verifiedAt: new Date().toISOString(),
  } as never as VerifiedFindingRecord);
  seedRefutedFamily(sessionId, ws);
  return { ws, sessionId };
}

/** The 3 parallel gate denials of ONE assistant turn through a REAL guard. */
function parallelGateDenials(): { outcome: { block: boolean; reason: string } | undefined; guard: ReturnType<typeof createRepetitiveToolCallGuard> } {
  const gateState = createCoordinatorGateState([...COORDINATOR_ALLOW_TOOLS]);
  gateState.closed = true;
  const outcome = coordinatorGateToolCallOutcome(gateState, 'read_code_block');
  const guard = createRepetitiveToolCallGuard({}, {}, { usableTokens: 28146, initialTokens: 20200 });
  guard.observe({ type: 'message_end', message: { role: 'assistant', usage: { input: 20000, output: 200 } } });
  for (let i = 0; i < 3; i++) {
    guard.observe({
      type: 'tool_execution_end', toolCallId: `c${i}`, toolName: 'read_code_block',
      args: { file_path: `f${i}.ts`, start_line: 1, end_line: 50 }, result: outcome?.reason,
    });
  }
  return { outcome, guard };
}

describe('Flow 3 — parallel gate denials + sanitizer fidelity (REAL gate + REAL sanitizer)', () => {
  it('3 parallel denials in one turn: guard survives; the report is sanitized faithfully', () => {
    const { outcome, guard } = parallelGateDenials();
    expect(outcome?.block).toBe(true);
    expect(outcome?.reason).toContain('Coordinator gate closed');
    expect(guard.isTripped()).toBe(false); // one failure counted, not three

    const { ws, sessionId } = fidelityWorkspace();
    const r = sanitizeReport(REPORT, ws, sessionId);
    expect(r.text).not.toContain('I have enough verified data'); // meta-preamble cut
    expect(r.text).toContain('chưa đưa vào [CONFIRMED]'); // the denial is kept
    expect(r.text).toContain('[SYSTEM-CHECK: REFUTED by verifier]'); // refuted #658913
    expect(r.text).toContain('[SYSTEM-CHECK: verified severity is LOW, not HIGH]'); // severity
  });
});

describe('Flow 4 — batch `#files=` lock (REAL tool-feedback extension)', () => {
  /** A workspace with the batch shape + the tool-feedback hooks of the batch scope. */
  function batchHooks(): { read: (file: string) => unknown } {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'd87-batch-'));
    workspaces.push(ws);
    for (const f of ['backend/src/index.ts', 'backend/src/types.ts', 'backend/src/config/index.ts', 'backend/src/config/schema.ts', 'backend/src/server/HttpServer.ts']) {
      const abs = path.join(ws, f);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, 'export const x = 1;\n');
    }
    const h: Record<string, (e: never) => unknown> = {};
    createToolFeedbackExtension({
      workspaceRoot: ws,
      assignedScope: 'backend/src#files=backend/src/index.ts,backend/src/types.ts',
    }).factory({ on: (ev: string, fn: (e: never) => unknown) => { h[ev] = fn; } } as never);
    h.agent_start({} as never);
    return { read: (file: string) => h.tool_call({ toolName: 'read', toolCallId: `c-${file}`, input: { path: file } }) };
  }

  it('batch files + 2 dependencies pass; the 3rd distinct file is blocked', () => {
    const { read } = batchHooks();
    expect(read('backend/src/index.ts')).toBeUndefined(); // batch
    expect(read('backend/src/types.ts')).toBeUndefined(); // batch
    expect(read('backend/src/config/index.ts')).toBeUndefined(); // dependency #1
    expect(read('backend/src/config/schema.ts')).toBeUndefined(); // dependency #2
    const blocked = read('backend/src/server/HttpServer.ts') as { block: boolean; reason: string };
    expect(blocked?.block).toBe(true);
    expect(blocked?.reason).toContain('BATCH_SCOPE_LIMIT');
  });
});
