/**
 * SA4E-454 — Bounded Routing Debate spec.
 *
 * The debate must fire ONLY on an EXPLICIT low confidence (a legacy reply or a
 * model that omits the field must never be forced into a 2nd LLM call), its
 * consensus must be sanitised through the SAME parseDecision pipeline as the
 * initial reply (balanced nested-JSON extraction, junk roles dropped, scopes
 * capped at 4, empty delegate downgraded to direct, lesson shape validated),
 * and abort must fail-open without throwing.
 */
import { describe, it, expect, vi } from 'vitest';
import { runRoutingDebate } from '../routing-debate.js';
import { decideStrategy } from '../strategy-decider.js';
import { DIRECT_HIGH, LOW_ORIGINAL, fakeProvider } from './routing-self-learning.helpers.js';

describe('SA4E-454 bounded routing debate', () => {
  it('confidence high or omitted → NO debate (exactly 1 provider.chat)', async () => {
    const omitted = JSON.stringify({
      strategy: 'delegate', reason: 'r', scopes: ['backend/src'], roles: ['dev-agent'],
    });
    for (const reply of [DIRECT_HIGH, omitted]) {
      const provider = fakeProvider([reply]);
      await decideStrategy(provider, 'task', 'backend/');
      expect(provider.chat).toHaveBeenCalledTimes(1);
    }
  });

  it('confidence low → debate runs; nested lesson parsed; junk roles / >4 scopes sanitised', async () => {
    const consensusLesson = {
      situation: 's', wrongApproach: 'w', betterApproach: 'b', evidence: 'e', confidence: 'medium',
    };
    const consensus = JSON.stringify({
      strategy: 'delegate',
      reason: 'verified',
      scopes: ['a', 'b', 'c', 'd', 'e'],
      mode: 'blocking',
      roles: ['dev-agent', 'hacker-agent'],
      confidence: 'high',
      lesson: consensusLesson,
    });

    const debated = await runRoutingDebate(fakeProvider([consensus]), LOW_ORIGINAL, 'task', 'backend/');

    expect(debated.strategy).toBe('delegate');
    expect(debated.roles).toEqual(['dev-agent']); // junk role dropped
    expect(debated.scopes).toEqual(['a', 'b', 'c', 'd']); // capped at 4
    expect(debated.lesson).toEqual(consensusLesson); // nested object survived intact
  });

  it('delegate consensus without roles/scopes downgrades to direct (same rules)', async () => {
    const consensus = '{"strategy":"delegate","reason":"r","scopes":["backend/src"],"roles":[],"confidence":"high"}';

    const debated = await runRoutingDebate(fakeProvider([consensus]), LOW_ORIGINAL, 'task', 'backend/');

    expect(debated.strategy).toBe('direct');
    expect(debated.reason).toBe('delegate without scopes/roles');
  });

  it('unparseable consensus → original decision (fail-open)', async () => {
    const debated = await runRoutingDebate(fakeProvider(['delegate is clearly better']), LOW_ORIGINAL, 'task', 'x');
    expect(debated).toEqual(LOW_ORIGINAL);
  });

  it('pre-aborted signal → returns original immediately (0 chat calls)', async () => {
    const controller = new AbortController();
    controller.abort();
    const provider = fakeProvider([DIRECT_HIGH]);

    const debated = await runRoutingDebate(provider, LOW_ORIGINAL, 'task', 'x', { signal: controller.signal });

    expect(debated).toEqual(LOW_ORIGINAL);
    expect(provider.chat).not.toHaveBeenCalled();
  });

  it('abort mid-debate → fail-open original, no throw', async () => {
    const provider = {
      ...fakeProvider([DIRECT_HIGH]),
      chat: vi.fn(async () => { throw new Error('The operation was aborted'); }),
    };

    const debated = await runRoutingDebate(provider, LOW_ORIGINAL, 'task', 'x');

    expect(debated).toEqual(LOW_ORIGINAL);
  });
});
