/**
 * SA4E-445 — PHẦN 8, `BB5..BB6` — the UAT follow-up suite of session `75098fd8`.
 *
 * LIVE EVIDENCE (session `75098fd8-9ec2-4322-b12d-04248edf3688`):
 *   BB5 the headroom brake kills the `submit_finding` in flight (the workers
 *      died at 70% headroom and 2 of them shipped the ⚠️ banner AS their report);
 *   BB6 the fallback header is deleted + `[SYSTEM-CHECK VERIFIED]` lies (the KB
 *      got `FINDINGS: 0` and a raw `<think>` tagged as VERIFIED).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { makeWorkspace } from './helpers/sa4e-445-z-fixtures.js';
import { exhaustedGuardContext } from './helpers/sa4e-445-bb-fixtures.js';
import { observeToolStart } from '../session-host/repetitive-guard-events.js';
import { stripLeadingIntentChatter } from '../peer/worker-intent-filter.js';
import { visibleTextOf } from '../session-host/turn-visible-prompt.js';
import { verifyFinding, formatCheck } from '../peer/finding-verify-run.js';

describe('SA4E-445 BB5 — the `submit_finding` in flight is NEVER killed', () => {
  it('lets `submit_finding` finish while the headroom brake still stops the other tools', () => {
    const trips: string[] = [];
    const ctx = exhaustedGuardContext(trips);
    observeToolStart(ctx as never, { toolName: 'submit_finding', toolCallId: 'c1', args: { file_path: 'a.ts' } });
    expect(trips).toHaveLength(0);
    observeToolStart(ctx as never, { toolName: 'read_code_block', toolCallId: 'c2', args: { file_path: 'a.ts' } });
    expect(trips).toHaveLength(1);
    expect(trips[0]).toContain('TOKEN_HEADROOM_REACHED');
  });
});

describe('SA4E-445 BB6 — the fallback header survives and the system check is honest', () => {
  let root: string;
  beforeEach(() => { root = makeWorkspace('sa4e-445-bb6-'); });

  it('never strips the [UNSTRUCTURED THINKING FALLBACK header', () => {
    const text = '[UNSTRUCTURED THINKING FALLBACK — worker hit output cap before writing final report; NOT verified]\nLet me reconsider...\n\nSecond para';
    const out = stripLeadingIntentChatter(text);
    expect(out).toContain('[UNSTRUCTURED THINKING FALLBACK');
  });

  it('never substitutes the raw thinking for the report of a PEER turn', async () => {
    const collector = { chunks: [], toolCalls: [], text: '', thinking: 'raw thoughts that bypass the fallback…' };
    expect(await visibleTextOf(collector as never, root, 'tab-bb6', 'peer')).toBe('');
  });

  it('rejects the unstructured fallback (it is NEVER a verified finding)', () => {
    const v = verifyFinding('[UNSTRUCTURED THINKING FALLBACK — NOT verified]\nExpressionParser.ts', root);
    expect(v.verified).toBe(false);
    expect(v.reason).toBe('unstructured-fallback');
    expect(formatCheck(v)).toContain('UNVERIFIED');
  });

  it('reports "FINDINGS: 0" as NO-FINDINGS (never as VERIFIED)', () => {
    const v = verifyFinding('Checked foo.ts.\nFINDINGS: 0', root);
    expect(v.verified).toBe(false);
    expect(v.noFindings).toBe(true);
    expect(formatCheck(v)).toContain('NO-FINDINGS');
  });
});
