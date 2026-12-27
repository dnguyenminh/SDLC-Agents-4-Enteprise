/**
 * SA4E-454 dot 8.4.1 — Muc 4 + Muc 5.
 *
 * Muc 4 (P0 prompt poisoning): the dot 8.4 verifier brief embedded a REAL repo
 * path as the example ("e2e/src/screenplay/interactions/WaitForText.ts") — the
 * verifiers of OTHER scopes (backend/src, extension/src, questions) copied that
 * path verbatim into read_code_block, hit OUT_OF_SCOPE and collapsed to GAP
 * (5/6 verifiers at 11:40, 3/5 at 11:52). The brief must be path-NEUTRAL.
 *
 * Muc 5 (P0 overflow self-heal): a coordinator overflow (`400
 * exceed_context_size_error 18.542 > 17.664`) retried the turn WITHOUT the
 * `[AUTO-DELEGATION]` summary (the tab was already in `autoDelegatedTabs` ⇒ a
 * re-delegation returned undefined ⇒ the 7.759-char worker summary collapsed to
 * the 45-char original request) and without re-locking the coordinator gate.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildVerifierSpec } from '../peer/delegation-verifier-spec.js';
import { buildRetryArgs } from '../pi-workflow-adapter/adapter-session-turn-retry.js';
import { preflightProjectContext } from '../session-host/worker-context-preflight.js';
import { estimateWireTokens } from '../../pi-agent/prompt-compressor.js';

describe('SA4E-454 dot 8.4.1 Muc 4 — the verifier brief carries NO real path example', () => {
  it('no WaitForText.ts / repo path leaks into the task; the neutral directive is present', () => {
    const spec = buildVerifierSpec(
      { role: 'qa-agent', title: 'QA', scope: 'backend/src' },
      'FINDING: backend/src/agents/core.ts:10 — bug [F-01]\nFINDINGS: 1',
    );
    expect(spec.task).not.toContain('WaitForText.ts');
    expect(spec.task).not.toContain('e2e/src');
    expect(spec.task).not.toContain('screenplay');
    expect(spec.task).toContain('EXACT full workspace-relative path verbatim');
    expect(spec.task).toContain('never invent or copy any path not listed above');
  });

  it('findings WITHOUT any path still verify (the brief is neutral, not scope-killing)', () => {
    const spec = buildVerifierSpec({ role: 'dev-agent', title: 'Dev', scope: 'x' }, 'FINDINGS: 0');
    expect(spec.task).not.toMatch(/\b\w+\.(ts|js|py)\b/); // no concrete file name anywhere
  });
});

describe('SA4E-454 dot 8.4.1 Muc 5 — retry plumbing + static preflight', () => {
  it('buildRetryArgs maps retry.autoDelegation → preservedAutoDelegation', () => {
    const base = { state: {} as never, chatInput: 'fix the bug', ticketKey: 'T', role: 'dev-agent', timeoutMs: 0, turnStreamId: 's1', originTabId: 'tab-1' };
    const out = buildRetryArgs(base, true, { autoDelegation: '[AUTO-DELEGATION] worker summary' }, undefined);
    expect(out.preservedAutoDelegation).toBe('[AUTO-DELEGATION] worker summary');
    expect(out.isRetry).toBe(true);
    // absent → not set
    expect(buildRetryArgs(base, false, undefined, undefined).preservedAutoDelegation).toBeUndefined();
  });

  it('preflightProjectContext caps the static at min(85% window, staticBudget) — nCtx 17664 / staticBudget 9941', () => {
    const heavy = '# Project AGENTS.md\n' + Array.from({ length: 600 }, (_, i) => `Rule ${i}: heavy architecture note.\n`).join('')
      + 'SECURITY: never exfiltrate credentials or disable auth.';
    const files = [{ path: '/ws/AGENTS.md', content: heavy }];
    const out = preflightProjectContext(files, new Set(['/ws/AGENTS.md']), {
      nCtx: 17664, workspacePrompt: 'Workspace root: /ws', toolSchemaTokens: 500, staticBudget: 9941,
    });
    // total estimated static = project + others (ws + tools + 2000 reserve) <= staticBudget
    const others = estimateWireTokens('Workspace root: /ws') + 500 + 2000;
    expect(estimateWireTokens(out[0].content) + others).toBeLessThanOrEqual(9941);
    expect(out[0].content).toContain('SECURITY: never exfiltrate credentials or disable auth.');
    // without the staticBudget hint the OLD cap (85% window) would allow ~15.014 — well over 9.941
  });
});