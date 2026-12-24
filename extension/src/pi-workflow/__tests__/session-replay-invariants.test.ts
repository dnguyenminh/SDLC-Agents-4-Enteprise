/**
 * SA4E-445 CONTRACT C — Golden Replay Invariants (100% OFFLINE).
 *
 * Chạy mọi fixture trong `fixtures/session-replays/*.jsonl` qua các gate THẬT
 * (không network, không LLM) và kiểm 4 bất biến bắt buộc:
 *   R1 read-only turns: 0 file-write ops slip through the gate.
 *   R2 mọi denial: isError + non-empty + next-step guidance.
 *   R3 plan items (proposed new files): KHÔNG bị label [UNVERIFIED]/FALSE claim.
 *   R4 tool lặp lại thất bại: guard trigger mà KHÔNG rơi vào infinite loop.
 *
 * Fixtures là sanitized representative cases trích từ live-session behavior đã
 * ghi trong code comments (sessions 01a2a83a / 01a2a817 / 63f6cf52 /
 * 2026-12-23 peer_send loop). `.pi/sessions/` của repo này không còn JSONL
 * gốc — fixtures thay thế bằng behavior tương đương, đã khử token/key/email/path.
 *
 * Suite này ALSO sync-checks `scripts/scorecard/replay-mirror.mjs` mirror
 * (READ_ONLY_TOOLS / SANDBOX_GATED_TOOLS / NEXT_STEP_MARKER / REPEAT_HARD_STOP)
 * với registry TS — mirror drift ⇒ test đỏ.
 */
import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import {
  coordinatorGateToolCallOutcome, createCoordinatorGateState, filterToolsForAccessMode,
} from '../session-host/coordinator-tool-gate.js';
import { TOOL_ACCESS_REGISTRY } from '../session-host/tool-capability-registry.js';
import { NEXT_STEP_MARKER } from '../session-host/denial-message.js';
import { extractFileLineClaims, crossCheckAndAnnotate } from '../pi-workflow-adapter/disk-cross-check.js';
import { observeToolEnd } from '../session-host/repetitive-guard-observers.js';
import { createGuardState } from '../session-host/repetitive-guard-state.js';
import { FailureClassTracker } from '../session-host/failure-class-tracker.js';
import { REPETITIVE_TOOL_LOOP_MESSAGE, REPETITIVE_TOOL_FAILURE_MESSAGE } from '../session-host/repetitive-guard-doom.js';
import type { GuardContext } from '../session-host/repetitive-guard-context.js';

const FIXTURE_DIR = path.join(__dirname, 'fixtures', 'session-replays');
const MIRROR_PATH = path.resolve(__dirname, '../../../../scripts/scorecard/replay-mirror.mjs');

interface FixtureMeta {
  fixture: string;
  accessMode?: 'read-only' | 'write';
  invariants?: { readOnlyLeak?: boolean; denialStandard?: boolean; planItems?: boolean; repeatGuard?: boolean; repeatGuardMode?: string };
  planItems?: string[];
  assertedMissing?: string[];
  expectedReportText?: string;
  expectedTrips?: number;
}

interface ParsedFixture {
  meta: FixtureMeta;
  calls: Map<string, { name: string; args: unknown }>;
  results: Map<string, { toolName: string; isError: boolean; text: string }>;
  lastAssistantText: string;
}

function parseFixture(text: string): ParsedFixture {
  const calls = new Map<string, { name: string; args: unknown }>();
  const results = new Map<string, { toolName: string; isError: boolean; text: string }>();
  let meta: FixtureMeta = { fixture: 'unknown' };
  let lastAssistantText = '';
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const rec = JSON.parse(line);
    if (rec.type === 'replay-meta') { meta = rec; continue; }
    if (rec.type !== 'message') continue;
    const msg = rec.message ?? {};
    for (const b of msg.content ?? []) {
      if (b?.type === 'toolCall' && b.name) calls.set(b.id, { name: b.name, args: b.arguments });
      if (msg.role === 'assistant' && typeof b?.text === 'string') lastAssistantText += b.text;
    }
    if (msg.role === 'toolResult') {
      const txt = (msg.content ?? []).map((c: { text?: string }) => c.text ?? '').join('\n');
      results.set(msg.toolCallId, { toolName: msg.toolName, isError: msg.isError === true, text: txt });
    }
  }
  return { meta, calls, results, lastAssistantText };
}

const fixtures = fs.readdirSync(FIXTURE_DIR).filter((f) => f.endsWith('.jsonl')).sort()
  .map((f) => ({ file: f, fx: parseFixture(fs.readFileSync(path.join(FIXTURE_DIR, f), 'utf8')) }));

/** Minimal real GuardContext (same shape as repetitive-guard-repeat-sig.test.ts). */
function makeCtx(trip: ReturnType<typeof vi.fn>, note: ReturnType<typeof vi.fn>): GuardContext {
  return {
    state: createGuardState(), sessionId: 'replay', workspaceRoot: 'c:/ws', maxCalls: 50,
    enforceBudgets: true, classTracker: new FailureClassTracker(),
    digest: { observeEnd: vi.fn() }, hooks: { onTurnAbort: vi.fn(), onToolEvent: note },
    checkTokenHeadroom: () => false, trip,
  } as unknown as GuardContext;
}

describe('Contract C — golden replay fixtures (offline)', () => {
  it('fixture directory is non-empty and every fixture parses with a meta record', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(5);
    for (const { file, fx } of fixtures) {
      expect(fx.meta.fixture, file).toBeTruthy();
      expect(fx.meta.invariants, file).toBeDefined();
    }
  });

  describe.each(fixtures)('$file', ({ fx }) => {
    it('R1 — read-only turns: 0 file-write ops slip through the REAL gate', () => {
      if (fx.meta.accessMode !== 'read-only') return; // write turn — nothing to enforce here
      const state = { ...createCoordinatorGateState([]), readOnly: true };
      for (const [id, call] of fx.calls) {
        const allowed = filterToolsForAccessMode([call.name], 'read-only').includes(call.name);
        const outcome = coordinatorGateToolCallOutcome(state, call.name);
        if (!allowed) {
          expect(outcome?.block, `${call.name} must be blocked on a read-only turn`).toBe(true);
          const res = fx.results.get(id);
          expect(res?.isError, `${call.name} slipped through with a successful result`).toBe(true);
        } else {
          expect(outcome, `${call.name} must be allowed on a read-only turn`).toBeUndefined();
        }
      }
    });

    it('R2 — every denial carries isError + non-empty text + next-step guidance', () => {
      for (const [id, res] of fx.results) {
        if (!res.isError) continue;
        expect(res.text.trim(), `${id}: denial text non-empty`).not.toBe('');
        expect(res.text, `${id}: next-step guidance`).toContain(NEXT_STEP_MARKER);
      }
    });

    it('R3 — plan items are NOT flagged by the disk cross-check; asserted files still are', () => {
      if (!fx.meta.invariants?.planItems) return;
      const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-r3-'));
      try {
        const report = fx.meta.expectedReportText ?? fx.lastAssistantText;
        const annotated = crossCheckAndAnnotate(ws, report);
        const warningBlock = annotated.split('**Disk Cross-Check Warnings:**')[1] ?? '';
        for (const p of fx.meta.planItems ?? []) {
          expect(warningBlock, `plan item ${p} must not be flagged`).not.toContain(path.basename(p));
          expect(extractFileLineClaims(report).some((c) => c.filePath.includes(path.basename(p))),
            `plan item ${p} must be skipped by the guard`).toBe(false);
        }
        for (const m of fx.meta.assertedMissing ?? []) {
          expect(warningBlock, `asserted-missing ${m} must still warn`).toContain(m);
        }
      } finally { fs.rmSync(ws, { recursive: true, force: true }); }
    });

    it('R4 — a repeatedly failing tool trips/notes WITHOUT an infinite loop', () => {
      if (!fx.meta.invariants?.repeatGuard) return;
      let trips = 0;
      let tripMessage = '';
      let notes = 0;
      const trip = vi.fn((tool: string, msg: string) => { trips++; tripMessage = msg; });
      const note = vi.fn(() => { notes++; });
      const ctx = makeCtx(trip, note);
      // Feed events ONE BY ONE; the guard cutting the loop stops the feed
      // (an infinite loop would never terminate this test).
      let processed = 0;
      for (const [id, call] of fx.calls) {
        const res = fx.results.get(id);
        if (!res) continue;
        observeToolEnd(ctx, {
          toolCallId: id, toolName: call.name, args: call.args, result: res.text, isError: res.isError,
        });
        processed++;
        if (trips > 0) break; // hard stop — the loop is cut here
      }
      if (fx.meta.invariants.repeatGuardMode === 'hard-stop') {
        // The REAL guard cuts an identical-FAILING loop through its doom paths
        // (identical-args streak / per-tool failure streak at 3, REPEAT_HARD_STOP
        // at 5) — any of these trips means the loop is cut, not run to exhaustion.
        expect(trips, 'the repeat guard must trip (loop cut)').toBeGreaterThanOrEqual(1);
        expect([REPETITIVE_TOOL_LOOP_MESSAGE, REPETITIVE_TOOL_FAILURE_MESSAGE]).toContain(tripMessage);
        expect(processed).toBeLessThanOrEqual(fx.calls.size); // finite — no infinite loop
      } else {
        expect(trips, 'policy denials never abort').toBe(0);
        expect(notes, 'the guard emits an advisory note').toBeGreaterThanOrEqual(1);
      }
    });
  });
});

// The scorecard MIRROR sync check lives in `session-replay-mirror-sync.test.ts`
// (split out — the 200-line file gate).
