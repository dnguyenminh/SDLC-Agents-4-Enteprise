/**
 * SA4E-445 — delegation nudge for small-tier models.
 * Model-agnostic: short imperative at the decision point (peer_list / turn start)
 * instead of a long persona that small models ignore.
 */
import { describe, it, expect } from 'vitest';
import {
  isLargeTask, buildDelegationNudge, buildTurnStartNudge, AUTO_DELEGATION_MARKER, EMPTY_PEER_LIST_HINT,
} from '../delegation-nudge';

describe('SA4E-445 delegation nudge', () => {
  it('detects large / multi-area tasks', () => {
    expect(isLargeTask('phối hợp team review project để tìm lỗi')).toBe(true);
    expect(isLargeTask('review toàn bộ source code')).toBe(true);
    expect(isLargeTask('audit the whole backend')).toBe(true);
    expect(isLargeTask('what is 2 + 2?')).toBe(false);
    expect(isLargeTask('')).toBe(false);
  });

  it('only nudges on small tier (large models follow the persona)', () => {
    const small = buildDelegationNudge('small');
    expect(small).toBeDefined();
    expect(small).toContain('peer_spawn_parallel');
    expect(buildDelegationNudge('medium')).toBeUndefined();
    expect(buildDelegationNudge('large')).toBeUndefined();
  });

  it('suppresses the turn-start nudge when auto-delegation already ran', () => {
    const task = 'review project to find bugs';
    expect(buildTurnStartNudge(task, 'small')).toBeDefined();
    // auto-delegation summary present → no contradictory "spawn workers NOW"
    const delegated = `${task}\n\n${AUTO_DELEGATION_MARKER} 2/2 workers completed. findings...`;
    expect(buildTurnStartNudge(delegated, 'small')).toBeUndefined();
    // non-large task never nudges
    expect(buildTurnStartNudge('what is 2+2?', 'small')).toBeUndefined();
  });

  it('empty peer_list hint tells the model to SPAWN workers', () => {
    expect(EMPTY_PEER_LIST_HINT).toContain('peer_spawn_parallel');
    expect(EMPTY_PEER_LIST_HINT).toContain('Do NOT do the whole task alone');
  });
});