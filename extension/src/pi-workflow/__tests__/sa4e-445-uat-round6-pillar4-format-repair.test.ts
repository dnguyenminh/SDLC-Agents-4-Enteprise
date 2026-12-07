/**
 * SA4E-445 VÒNG 6 — TRỤ CỘT 4 — the raw `<tool_call>` rescue of the FORCED turn.
 *
 * LIVE EVIDENCE (E2E run `preuat-qwen16k-r3`): 5/5 workers (`682589f6`,
 * `81b91496`, `4f6cb231`, `5c1357b3`, `0fc8eadb`) ended their FORCED report
 * turn with `stop=stop, thk=0` — but the "report" was raw text:
 *
 *     <tool_call>
 *     <function=read_code_block>…</function>
 *     </tool_call>
 *
 * Raw tool-call XML carries no citation ⇒ the report is invalid ⇒ every one
 * of those workers fell back to `[INCOMPLETE SYNTHESIS]`.
 *
 * THE FIX (ADDITIVE — NO guard is relaxed):
 *   1. the forced prompt forbids the XML explicitly;
 *   2. after the FIRST forced turn, ONE format-repair turn runs (report-only,
 *      reasoning OFF, a THREE-line prompt) — but ONLY when the forced turn
 *      really shipped raw XML AND the stripped text is still NOT a report;
 *   3. an invalid repair keeps the OLD path (`[INCOMPLETE SYNTHESIS]`).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { formatRepairPrompt, runForcedTurn } from '../peer/worker-forced-turn.js';
import { WORKER_SYNTHESIS_DIRECT_PROMPT } from '../peer/worker-thinking-cap.js';
import { finalizeResult } from '../peer/worker-work-loop-finalize.js';
import type { PeerSessionTurnExecutor } from '../peer/types.js';
import type { SessionTurnOptions } from '../session-host/types.js';
import type { WorkerLoopState } from '../peer/worker-work-loop-types.js';
import {
  createSourceFile, makeState, makeSessionCtx, setupTestEnv, teardownTestEnv, writeLedger,
} from './helpers/sa4e-445-k1-fixtures.js';

/** The RAW tool-call XML of the live workers (E2E `preuat-qwen16k-r3`). */
const RAW_XML = [
  '<tool_call>',
  '<function=read_code_block>',
  '<parameter=file_path>src/pi-workflow/peer/A.txt</parameter>',
  '</function>',
  '</tool_call>',
].join('\n');

/** A VALID report (the repair rescue target). */
const VALID_REPORT = 'src/pi-workflow/peer/A.txt:12 — crash on boot — null deref\nFINDINGS: 1';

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

/** Run the forced turn on a fresh state (no session context). */
async function forcedTurn(
  host: PeerSessionTurnExecutor, state: WorkerLoopState,
): Promise<void> {
  await runForcedTurn(host, state, { turnOrigin: 'peer' }, undefined, undefined, undefined);
}

describe('SA4E-445 Vòng 6 — Trụ cột 4 (1): the forced prompt forbids the raw XML', () => {
  it('(d1) the forced prompt asks for the finding IDs (not the locked tool name)', () => {
    expect(WORKER_SYNTHESIS_DIRECT_PROMPT).toContain('(or list your accepted finding IDs)');
    expect(WORKER_SYNTHESIS_DIRECT_PROMPT).not.toContain('submit_finding IDs');
  });

  it('(d2) the forced prompt forbids the raw tool-call XML', () => {
    expect(WORKER_SYNTHESIS_DIRECT_PROMPT)
      .toContain('NEVER emit <tool_call> or XML tags — output plain markdown text ONLY.');
  });

  it('(d3) the 5 legacy phrases survive verbatim', () => {
    expect(WORKER_SYNTHESIS_DIRECT_PROMPT).toContain('Tools are DISABLED');
    expect(WORKER_SYNTHESIS_DIRECT_PROMPT).toContain('NO accepted finding');
    expect(WORKER_SYNTHESIS_DIRECT_PROMPT).toContain('FINDINGS: 0');
    expect(WORKER_SYNTHESIS_DIRECT_PROMPT).toContain('Never invent a citation');
    expect(WORKER_SYNTHESIS_DIRECT_PROMPT).toContain('FINDINGS: <n>');
  });
});

describe('SA4E-445 Vòng 6 — Trụ cột 4 (2): the ONE-SHOT format repair', () => {
  it('(a1) the raw XML report triggers EXACTLY ONE extra turn', async () => {
    const { host, calls } = hostOf([RAW_XML, VALID_REPORT]);
    await forcedTurn(host, makeState(''));
    expect(calls).toHaveLength(2);
  });

  it('(a2) the repair turn locks the tools AND turns the reasoning OFF', async () => {
    const { host, calls } = hostOf([RAW_XML, VALID_REPORT]);
    await forcedTurn(host, makeState(''));
    expect(calls[1]?.opts?.lockAllTools).toBe(true);
    expect(calls[1]?.opts?.disableThinking).toBe(true);
    expect(calls[1]?.opts?.synthesisMode).toBe(true);
  });

  it('(a3) the repair prompt is THREE lines long', async () => {
    const { host, calls } = hostOf([RAW_XML, VALID_REPORT]);
    await forcedTurn(host, makeState(''));
    expect(calls[1]?.text.split('\n')).toHaveLength(3);
  });

  it('(a4) the rescued report is the PLAIN TEXT of the repair turn', async () => {
    const { host } = hostOf([RAW_XML, VALID_REPORT]);
    const state = makeState('');
    await forcedTurn(host, state);
    expect(state.result.text).toBe(VALID_REPORT);
  });

  it('(a5) the repair prompt names ONLY the already-read files', () => {
    const prompt = formatRepairPrompt(['src/a.ts', 'src/b.ts']);
    expect(prompt.split('\n')).toHaveLength(3);
    expect(prompt).toContain('src/a.ts, src/b.ts');
    expect(prompt).toContain('FINDINGS: 0');
  });

  it('(c) a valid forced report is NOT repaired', async () => {
    const { host, calls } = hostOf([VALID_REPORT]);
    const state = makeState('');
    await forcedTurn(host, state);
    expect(calls).toHaveLength(1);
    expect(state.result.text).toBe(VALID_REPORT);
  });
});

describe('SA4E-445 Vòng 6 — Trụ cột 4 (3): the fallback is NOT weakened', () => {
  beforeEach(() => { setupTestEnv(); });
  afterEach(() => { teardownTestEnv(); });

  it('(b1) an invalid repair keeps the [INCOMPLETE SYNTHESIS] fallback', async () => {
    createSourceFile('src/pi-workflow/peer/A.txt', 'line\n'.repeat(50));
    writeLedger([{ kind: 'file-read', file: 'src/pi-workflow/peer/A.txt', lineStart: 1, lineEnd: 50, found: true }]);
    const { host, calls } = hostOf([RAW_XML, 'I could not write the report.']);
    const state = makeState('');
    const ctx = makeSessionCtx();
    await runForcedTurn(host, state, { turnOrigin: 'peer' }, undefined, undefined, ctx);
    const result = await finalizeResult(state, host, { turnOrigin: 'peer' }, undefined, undefined, ctx);
    expect(calls).toHaveLength(2);
    expect(result.text).toContain('[INCOMPLETE SYNTHESIS — worker stopped before concluding; NOT verified clean]');
  });

  it('(b2) an EMPTY repair is never a valid report', async () => {
    createSourceFile('src/pi-workflow/peer/A.txt', 'line\n'.repeat(50));
    writeLedger([{ kind: 'file-read', file: 'src/pi-workflow/peer/A.txt', lineStart: 1, lineEnd: 50, found: true }]);
    const { host } = hostOf([RAW_XML, '']);
    const state = makeState('');
    const ctx = makeSessionCtx();
    await runForcedTurn(host, state, { turnOrigin: 'peer' }, undefined, undefined, ctx);
    const result = await finalizeResult(state, host, { turnOrigin: 'peer' }, undefined, undefined, ctx);
    expect(result.text).toContain('[INCOMPLETE SYNTHESIS — worker stopped before concluding; NOT verified clean]');
  });
});
