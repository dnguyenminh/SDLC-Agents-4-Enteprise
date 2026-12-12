/**
 * SA4E-454 M2 (bit H2) — the Direct-Mode Adversarial Checker unit suite.
 *
 * Covers: the 0 ms claim extractor (Q&A ⇒ [], claims ⇒ extracted), the
 * deterministic verdict application (CONFIRMED keeps / REFUTED downgrades /
 * CORRECTED attaches / error ⇒ fail-open marker), the turn gates (fast mode,
 * a peer turn, an auto-delegated turn) and the REAL wiring through
 * `visibleTextOf` (the checker runs BEFORE sanitizeVisibleReport).
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { extractBugFixClaims } from '../peer/direct-claim-extractor.js';
import {
  applyDirectCheckerVerdicts, buildCheckerTask, parseCheckerVerdicts, CHECKER_UNAVAILABLE_MARK,
} from '../peer/direct-turn-checker.js';
import {
  registerDirectCheckerRunner, markTurnAutoDelegated, clearTurnAutoDelegated, isTurnAutoDelegated,
} from '../peer/direct-checker-runtime.js';
import { visibleTextOf } from '../session-host/turn-visible-prompt.js';

const state = vi.hoisted(() => ({ mode: 'balanced' as 'fast' | 'balanced' | 'strict' }));

vi.mock('../../config/harness-settings.js', () => ({
  getVerificationMode: () => state.mode,
  getAutoDelegateMode: () => 'auto',
  getThinkingCapChars: () => 0,
  readHarnessSettings: () => ({ autoDelegate: 'auto', verificationMode: state.mode, thinkingCapChars: 0 }),
}));

afterEach(() => {
  registerDirectCheckerRunner(undefined);
  state.mode = 'balanced';
});

describe('SA4E-454 M2 H2 — the deterministic claim extractor', () => {
  it('ordinary Q&A / explanations extract NOTHING (0 ms happy path)', () => {
    expect(extractBugFixClaims('The Observer pattern decouples the subject from its observers.')).toEqual([]);
    expect(extractBugFixClaims('observer.ts:42 — the pattern is applied here.')).toEqual([]);
    expect(extractBugFixClaims('')).toEqual([]);
  });

  it('a bug/fix claim with a file:line citation IS extracted; a denial is NOT', () => {
    const claims = extractBugFixClaims('- src/retry.ts:88 — the loop misses the timeout guard (bug).');
    expect(claims).toHaveLength(1);
    expect(claims[0]!.citation).toBe('src/retry.ts:88');
    expect(extractBugFixClaims('src/retry.ts:88 does not exist — tôi đã kiểm tra.')).toEqual([]);
  });

  it('a [CONFIRMED] / CÓ THẬT marker IS extracted even without a citation', () => {
    const claims = extractBugFixClaims('- [CONFIRMED] the retry cap is applied twice.');
    expect(claims).toHaveLength(1);
    expect(claims[0]!.confirmed).toBe(true);
    expect(extractBugFixClaims('- Kết luận: hành vi này CÓ THẬT theo spec.')).toHaveLength(1);
  });

  it('a line that already carries a system/checker note is never re-extracted', () => {
    expect(extractBugFixClaims('- src/a.ts:12 — the bug (bug) [SYSTEM-CHECK: not read this session]')).toEqual([]);
    expect(extractBugFixClaims('- src/a.ts:12 — the bug [UNVERIFIED — CHECKER REFUTED: x]')).toEqual([]);
  });
});

describe('SA4E-454 M2 H2 — the deterministic verdict application', () => {
  it('CONFIRMED keeps the answer byte-identical; verdicts are parsed per claim', async () => {
    const answer = '- [CONFIRMED] src/a.ts:12 — the null deref (bug).';
    registerDirectCheckerRunner(async () => 'C1 VERDICT: CONFIRMED — line 12 really dereferences null');
    await expect(applyDirectCheckerVerdicts(answer, { workspaceRoot: '/ws', tabId: 't' })).resolves.toBe(answer);
    const parsed = parseCheckerVerdicts('C1 VERDICT: CONFIRMED — ok\nC2 VERDICT: REFUTED — no', 2);
    expect(parsed.get(0)?.verdict).toBe('CONFIRMED');
    expect(parsed.get(1)?.verdict).toBe('REFUTED');
    expect(parsed.get(2)).toBeUndefined();
  });

  it('CORRECTED attaches the checker correction in-band', async () => {
    const answer = '- [CONFIRMED] src/a.ts:12 — the null deref (bug).';
    registerDirectCheckerRunner(async () => 'C1 VERDICT: CORRECTED — line 12 guards null; the real defect is at line 15');
    const out = await applyDirectCheckerVerdicts(answer, { workspaceRoot: '/ws', tabId: 't' });
    expect(out).toContain('[CHECKER CORRECTION: line 12 guards null; the real defect is at line 15]');
  });

  it('a checker error / empty reply FAILS OPEN with the unavailable marker', async () => {
    const answer = '- [CONFIRMED] src/a.ts:12 — the null deref (bug).';
    registerDirectCheckerRunner(async () => { throw new Error('spawn failed'); });
    const failed = await applyDirectCheckerVerdicts(answer, { workspaceRoot: '/ws', tabId: 't' });
    expect(failed).toContain(CHECKER_UNAVAILABLE_MARK);
    expect(failed).toContain('the null deref');
    registerDirectCheckerRunner(async () => '');
    const empty = await applyDirectCheckerVerdicts(answer, { workspaceRoot: '/ws', tabId: 't' });
    expect(empty).toContain(CHECKER_UNAVAILABLE_MARK);
  });

  it('the verdict of ONE claim does not touch the other lines', async () => {
    const answer = [
      'Intro sentence.',
      '- [CONFIRMED] src/a.ts:12 — the null deref (bug).',
      '- src/b.ts:3 — another observation (wrong flag).',
    ].join('\n');
    registerDirectCheckerRunner(async () => 'C1 VERDICT: CONFIRMED — ok\nC2 VERDICT: REFUTED — the flag is correct');
    const out = await applyDirectCheckerVerdicts(answer, { workspaceRoot: '/ws', tabId: 't' });
    const lines = out.split('\n');
    expect(lines[0]).toBe('Intro sentence.');
    expect(lines[1]).toContain('[CONFIRMED]');
    expect(lines[2]).toContain('[UNVERIFIED — CHECKER REFUTED: the flag is correct]');
  });
});

describe('SA4E-454 M2 H2 — the turn gates', () => {
  const answer = '- [CONFIRMED] src/a.ts:12 — the null deref (bug).';

  it('fast mode skips the checker entirely', async () => {
    state.mode = 'fast';
    registerDirectCheckerRunner(async () => { throw new Error('must not spawn'); });
    await expect(applyDirectCheckerVerdicts(answer, { workspaceRoot: '/ws', tabId: 't' })).resolves.toBe(answer);
  });

  it('a PEER turn and a turn without a workspace are skipped', async () => {
    registerDirectCheckerRunner(async () => { throw new Error('must not spawn'); });
    await expect(applyDirectCheckerVerdicts(answer, { workspaceRoot: '/ws', tabId: 't', turnOrigin: 'peer' })).resolves.toBe(answer);
    await expect(applyDirectCheckerVerdicts(answer, { tabId: 't', turnOrigin: 'user' })).resolves.toBe(answer);
  });

  it('an auto-delegated turn is skipped (the flag is per turn)', async () => {
    registerDirectCheckerRunner(async () => { throw new Error('must not spawn'); });
    markTurnAutoDelegated('tab-delegated');
    expect(isTurnAutoDelegated('tab-delegated')).toBe(true);
    await expect(applyDirectCheckerVerdicts(answer, { workspaceRoot: '/ws', tabId: 'tab-delegated' })).resolves.toBe(answer);
    clearTurnAutoDelegated('tab-delegated');
    expect(isTurnAutoDelegated('tab-delegated')).toBe(false);
  });
});

describe('SA4E-454 M2 H2 — the REAL wiring through visibleTextOf', () => {
  it('the checker runs BEFORE sanitizeVisibleReport on a user turn', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e454-h2-wire-'));
    try {
      const collector = { chunks: [], toolCalls: [], text: '- [CONFIRMED] src/a.ts:12 — the null deref (bug).', thinking: '' };
      registerDirectCheckerRunner(async () => 'C1 VERDICT: REFUTED — line 12 is a comment');
      const out = await visibleTextOf(collector as never, dir, 'tab-wire', 'user');
      expect(out).toContain('[UNVERIFIED — CHECKER REFUTED: line 12 is a comment]');
      expect(out).not.toContain('[CONFIRMED]');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a peer turn NEVER spawns the checker (byte-identical path)', async () => {
    const collector = { chunks: [], toolCalls: [], text: '- [CONFIRMED] src/a.ts:12 — the null deref (bug).', thinking: '' };
    registerDirectCheckerRunner(async () => { throw new Error('must not spawn'); });
    const out = await visibleTextOf(collector as never, undefined, 'tab-peer', 'peer');
    expect(out).toBe('- [CONFIRMED] src/a.ts:12 — the null deref (bug).');
  });
});
