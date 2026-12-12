/**
 * SA4E-445 r25 (F2) — the FORMAT-REPAIR turn carries EVIDENCE.
 *
 * THE MEASURED DEFECT (the live E2E run `preuat-qwen16k-r24`, worker
 * `e698fab5`): the 70% token-headroom brake aborted the exploration turn ⇒
 * the recovery ran the FORCED turn (raw `<tool_call>` XML) ⇒ the FORMAT REPAIR
 * turn ran. That repair received ONLY the file NAMES ⇒ the model had no
 * source in its context, re-emitted the tool call and the scope was LOST
 * (`[INCOMPLETE SYNTHESIS]` + `[SYSTEM-CHECK UNVERIFIED]` ⇒ G4 dirty row).
 *
 * THE FIX (ADDITIVE — NO guard is relaxed): the repair prompt now carries
 *   1. the EVIDENCE block of the forced turn (the files the worker really
 *      read + the session Temp-KB digest), and
 *   2. the REAL source of the range the worker asked for in its raw XML
 *      (`file_path` + `start_line` + `end_line`, read from disk, bounded to
 *      ≤ 120 lines / ≤ 4.000 chars).
 *
 * The repair is STILL rejected when it is not a valid report
 * (`needsVerifiedReport`) — the evidence makes the repair POSSIBLE, it never
 * makes an invalid report VALID.
 *
 * Every proof below is REVERT-PROOF: undoing the fix fails the test.
 */
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { formatRepairPrompt, runForcedTurn } from '../peer/worker-forced-turn.js';
import { parseRawToolCallArgs } from '../peer/worker-raw-tool-call-args.js';
import { finalizeResult } from '../peer/worker-work-loop-finalize.js';
import type { PeerSessionTurnExecutor } from '../peer/types.js';
import type { SessionTurnOptions } from '../session-host/types.js';
import type { WorkerLoopState } from '../peer/worker-work-loop-types.js';
import {
  createSourceFile, makeState, makeSessionCtx, setupTestEnv, teardownTestEnv, writeLedger,
} from './helpers/sa4e-445-k1-fixtures.js';

const FILE = 'src/pi-workflow/peer/A.txt';

/** The RAW tool-call XML of the live r24 worker (it asked for lines 25-27). */
const RAW_XML = [
  '<tool_call>',
  '<function=read_code_block>',
  `<parameter=file_path>${FILE}</parameter>`,
  '<parameter=start_line>25</parameter>',
  '<parameter=end_line>27</parameter>',
  '</function>',
  '</tool_call>',
].join('\n');

/** A VALID report (the repair rescue target). */
const VALID_REPORT = 'src/pi-workflow/peer/A.txt:25 — the poll runs unbounded — null deref\nFINDINGS: 1';

/** The source of the fixture (lines 25-27 carry the decisive code). */
const BODY = [
  ...Array.from({ length: 24 }, (_, i) => `const filler${i + 1} = ${i + 1};`),
  'const answer = await actor.answer(question);',
  'const deadline = Date.now() + POLL_TIMEOUT_MS;',
  'return answer;',
].join('\n');

/** ONE recorded turn of the host. */
interface RecordedTurn { text: string; opts?: SessionTurnOptions }

/** A host whose turns reply with the given texts (in order). */
function hostOf(replies: readonly string[]): { host: PeerSessionTurnExecutor; calls: RecordedTurn[] } {
  const calls: RecordedTurn[] = [];
  const promptTurn = vi.fn(async (text: string, opts?: SessionTurnOptions) => {
    calls.push({ text, opts });
    return { text: replies[calls.length - 1] ?? '', toolCalls: [], stopReason: 'stop' };
  });
  return { host: { promptTurn } as unknown as PeerSessionTurnExecutor, calls };
}

describe('SA4E-445 r25 F2 — the raw tool-call XML args are parsed', () => {
  it('reads the file path + the line range the worker asked for', () => {
    const args = parseRawToolCallArgs(RAW_XML);
    expect(args.filePath).toBe(FILE);
    expect(args.startLine).toBe(25);
    expect(args.endLine).toBe(27);
  });

  it('has NO args when the text carries no raw tool call', () => {
    expect(parseRawToolCallArgs('FINDINGS: 0')).toEqual({});
    expect(parseRawToolCallArgs(undefined)).toEqual({});
  });
});

describe('SA4E-445 r25 F2 — the repair prompt carries the EVIDENCE + the SOURCE', () => {
  beforeEach(() => { setupTestEnv(); });
  afterEach(() => { teardownTestEnv(); });

  it('the repair prompt carries the evidence block AND the inlined source', async () => {
    createSourceFile(FILE, BODY);
    writeLedger([{ kind: 'file-read', file: FILE, lineStart: 1, lineEnd: 27, found: true }]);
    const { host, calls } = hostOf([RAW_XML, VALID_REPORT]);
    const state = makeState('');
    await runForcedTurn(host, state, { turnOrigin: 'peer' }, undefined, undefined, makeSessionCtx());
    expect(calls).toHaveLength(2);
    const prompt = calls[1]!.text;
    // (a) the tools are LOCKED + the excerpt is the source of truth.
    expect(prompt).toContain('TOOLS ARE LOCKED');
    expect(prompt).toContain('SOURCE OF TRUTH');
    // (b) the EVIDENCE block (the verified files + the session digest).
    expect(prompt).toContain('VERIFIED EVIDENCE');
    expect(prompt).toContain('VERIFIED EXISTING files you actually read');
    expect(prompt).toContain(FILE);
    // (c) the REAL source of the range the worker asked for.
    expect(prompt).toContain('SOURCE EXCERPT');
    expect(prompt).toContain('const answer = await actor.answer(question);');
    expect(prompt).toContain('const deadline = Date.now() + POLL_TIMEOUT_MS;');
  });

  it('the repair prompt is still the plain "no tool call" directive', async () => {
    createSourceFile(FILE, BODY);
    writeLedger([{ kind: 'file-read', file: FILE, lineStart: 1, lineEnd: 27, found: true }]);
    const { host, calls } = hostOf([RAW_XML, VALID_REPORT]);
    await runForcedTurn(host, makeState(''), { turnOrigin: 'peer' }, undefined, undefined, makeSessionCtx());
    const prompt = calls[1]!.text;
    expect(prompt).toContain('no <tool_call>, no XML tags, no tool calls');
    expect(calls[1]?.opts?.lockAllTools).toBe(true);
  });

  it('a repair that is STILL not a valid report is REJECTED (the gate is NOT weakened)', async () => {
    createSourceFile(FILE, BODY);
    writeLedger([{ kind: 'file-read', file: FILE, lineStart: 1, lineEnd: 27, found: true }]);
    const { host } = hostOf([RAW_XML, 'I could not write the report.']);
    const state = makeState('');
    const ctx = makeSessionCtx();
    await runForcedTurn(host, state, { turnOrigin: 'peer' }, undefined, undefined, ctx);
    // The invalid repair was NOT adopted.
    expect(state.result.text).toBe(RAW_XML);
    const result = await finalizeResult(state, host, { turnOrigin: 'peer' }, undefined, undefined, ctx);
    expect(result.text).toContain('[INCOMPLETE SYNTHESIS — worker stopped before concluding; NOT verified clean]');
  });

  it('an EMPTY repair is never a valid report', async () => {
    createSourceFile(FILE, BODY);
    writeLedger([{ kind: 'file-read', file: FILE, lineStart: 1, lineEnd: 27, found: true }]);
    const { host } = hostOf([RAW_XML, '']);
    const state = makeState('');
    const ctx = makeSessionCtx();
    await runForcedTurn(host, state, { turnOrigin: 'peer' }, undefined, undefined, ctx);
    const result = await finalizeResult(state, host, { turnOrigin: 'peer' }, undefined, undefined, ctx);
    expect(result.text).toContain('[INCOMPLETE SYNTHESIS — worker stopped before concluding; NOT verified clean]');
  });
});

describe('SA4E-445 r25 F2 — the prompt builder keeps the historical shape', () => {
  it('without evidence the prompt stays the historical THREE lines', () => {
    const prompt = formatRepairPrompt(['src/a.ts', 'src/b.ts']);
    expect(prompt.split('\n')).toHaveLength(3);
    expect(prompt).toContain('src/a.ts, src/b.ts');
    expect(prompt).toContain('FINDINGS: 0');
  });

  it('with evidence the prompt grows (the evidence is really carried)', () => {
    const prompt = formatRepairPrompt(['src/a.ts'], {
      evidence: 'VERIFIED EXISTING files you actually read:\n- read(src/a.ts)',
      excerpt: 'const answer = 1;',
    });
    expect(prompt.split('\n').length).toBeGreaterThan(3);
    expect(prompt).toContain('VERIFIED EXISTING files you actually read');
    expect(prompt).toContain('const answer = 1;');
  });
});
