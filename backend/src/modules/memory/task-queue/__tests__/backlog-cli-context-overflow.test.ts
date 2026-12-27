/**
 * SA4E-468 — the fix batch after the UAT pilot: R1 — the
 * `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW` knob.
 *
 * The defect the SM measured: the re-queue hard-coded
 * `allowContextOverflow: mode === 'APPLY'` ⇒ an APPLY ALWAYS re-queued the
 * `context_overflow` rows, even though the RUNNING backend still used the old
 * estimator (/4) — the same failures would have been reproduced.
 *
 * The knob is DEFAULT OFF: only `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW=1` opens
 * the gate, and the operator's acknowledgement is explicit in the header.
 *
 * PURE contract — no I/O, no DB.
 */
import { describe, it, expect } from 'vitest';
import {
  BACKLOG_ENV_VARS,
  CONTEXT_OVERFLOW_ENABLED_WARNING,
  CONTEXT_OVERFLOW_SKIPPED_REASON,
  REQUIRED_TOKEN_ESTIMATOR_VERSION,
  backlogAllowContextOverflow,
  buildBacklogHeader,
} from '../backlog-cli-contract.js';
import { TOKEN_ESTIMATOR_VERSION } from '../../../../engine/enrichment/token-estimator.js';

describe('R1 — the context_overflow knob is OFF by default', () => {
  it('is OFF when the env var is absent', () => {
    expect(backlogAllowContextOverflow({})).toBe(false);
  });

  it('is ON only for the exact value "1"', () => {
    expect(backlogAllowContextOverflow({ KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW: '1' })).toBe(true);
  });

  it('stays OFF for every other value (0 / true / yes / empty / spaces)', () => {
    for (const value of ['0', 'true', 'yes', 'on', '', '   ']) {
      expect(backlogAllowContextOverflow({ KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW: value })).toBe(false);
    }
  });

  it('appears in the self-proving header (the transcript proves the mode)', () => {
    const header = buildBacklogHeader(['--apply'], { KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW: '1' }, 'APPLY');
    expect(header).toContain('KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW=1');
    expect(header).toContain('mode: APPLY');
  });

  it('is part of the env contract (the header lists it even when unset)', () => {
    expect(BACKLOG_ENV_VARS).toContain('KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW');
    const header = buildBacklogHeader([], {}, 'PLAN');
    expect(header).toContain('KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW=-');
  });
});

describe('R1 — the overflow-fix marker is pinned', () => {
  it('matches the estimator of this build', () => {
    expect(TOKEN_ESTIMATOR_VERSION).toBe(REQUIRED_TOKEN_ESTIMATOR_VERSION);
  });

  it('explains WHY the rows are skipped and what the knob requires', () => {
    expect(CONTEXT_OVERFLOW_SKIPPED_REASON).toContain('KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW=1');
    expect(CONTEXT_OVERFLOW_SKIPPED_REASON).toContain('estimator');
    expect(CONTEXT_OVERFLOW_ENABLED_WARNING).toContain('RUNNING backend');
    expect(CONTEXT_OVERFLOW_ENABLED_WARNING).toContain(REQUIRED_TOKEN_ESTIMATOR_VERSION);
  });
});
