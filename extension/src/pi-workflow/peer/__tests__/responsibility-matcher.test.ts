/**
 * Group C — responsibility matcher worked table (design-c §6.2, review 9 M4/N2).
 */
import { describe, expect, it } from 'vitest';
import { bestRoleFor, matchTaskToProfile } from '../responsibility-matcher.js';
import { buildProfile } from '../role-profiles.js';

const verdict = (task: string, role: string, lenient = false) =>
  matchTaskToProfile(task, buildProfile(role, undefined), { lenient });

describe('matchTaskToProfile worked table', () => {
  it.each([
    ['run the full test suite', 'sm-agent', 'out_of_scope'],
    ['run the full test suite', 'qa-agent', 'in_scope'],
    ['write the TDD', 'ba-agent', 'out_of_scope'],
    ['review auth for OWASP', 'security-agent', 'in_scope'],
    ['please look at this', 'ba-agent', 'unknown'],
    ['chạy bộ test', 'sm-agent', 'out_of_scope'],
    ['write the user story', 'ba-agent', 'in_scope'],
    ['use cases for login', 'ba-agent', 'in_scope'],
    ['check the tests', 'qa-agent', 'in_scope'],
    ['review how the pipeline runs', 'sm-agent', 'unknown'],
    ['review the build config', 'sm-agent', 'unknown'],
    ['please run the vitest suite', 'sm-agent', 'out_of_scope'],
  ])('%s -> %s is %s', (task, role, expected) => {
    expect(verdict(task, role).verdict).toBe(expected);
  });

  it('hard evidence wins over incidental does hits for a non-lenient receiver, lenient admits', () => {
    const t1 = 'Context: sdlc pipeline status for jira ticket.\nTask: run npm test';
    const t2 = 'write the TDD from the user stories and acceptance criteria';
    expect(verdict(t1, 'sm-agent').verdict).toBe('out_of_scope');
    expect(verdict(t1, 'sm-agent').doesHits).toBeGreaterThanOrEqual(1);
    expect(verdict(t2, 'ba-agent').verdict).toBe('out_of_scope');
    expect(verdict(t2, 'ba-agent').doesHits).toBeGreaterThanOrEqual(1);
    expect(verdict(t1, 'sm-agent', true).verdict).toBe('unknown');
    expect(verdict(t2, 'ba-agent', true).verdict).toBe('unknown');
  });

  it('a multi-word keyword counts once and needs a contiguous run', () => {
    expect(verdict('write the user story', 'ba-agent').doesHits).toBe(1);
    expect(verdict('story of the user', 'ba-agent').doesHits).toBe(0);
    expect(verdict('system of design', 'ui-agent').doesHits).toBe(0);
  });

  it('reports a closed-vocabulary reason pair from the create-verb rule', () => {
    const m = verdict('write the TDD', 'ba-agent');
    expect(m).toMatchObject({ reasonVerb: 'write', reasonObject: 'tdd' });
  });

  it('an unknown role has empty tables so everything is unknown', () => {
    expect(verdict('run the full test suite', 'mystery-agent').verdict).toBe('unknown');
  });
});

describe('bestRoleFor', () => {
  it('picks the role whose does-keywords fit and excludes given roles', () => {
    expect(bestRoleFor('run the full test suite', [])).toBe('qa-agent');
    expect(bestRoleFor('run the full test suite', ['qa-agent'])).not.toBe('qa-agent');
  });

  it('never returns sm-agent for an execution task and falls back to dev-agent', () => {
    expect(bestRoleFor('run the full test suite', [])).not.toBe('sm-agent');
    expect(bestRoleFor('zzz', [])).toBe('dev-agent');
    expect(bestRoleFor('zzz', ['dev-agent'])).toBe('qa-agent');
  });
});
