/**
 * SA4E-445 item 2 — canonical role normalization (regression: exact-key
 * lookups failed OPEN for 'dev-agent' / 'qa-agent' role ids).
 */
import { describe, it, expect } from 'vitest';
import { normalizeAgentRole, isCanonicalAgentRole, CANONICAL_ROLES } from '../role-normalize';
import { RoleScopeFilter } from '../role-scope';
import { buildSessionToolLoadout, DISCOVERY_TOOLS } from '../tool-loadout';
import { resolveAgentRole, getSystemPromptForRole, DEFAULT_AGENT_PROMPT } from '../agent-configurator';

const tool = (name: string, schemaTokens = 100) => ({ name, schemaTokens });
const zero = (names: readonly string[]) => names.map((name) => ({ name, schemaTokens: 0 }));
const CORE_WITH_SHELL = ['read', 'write', 'edit', 'grep', 'find', 'ls', 'bash', 'get_workspace_info'];

describe('normalizeAgentRole', () => {
  it('maps agent ids and bare names onto canonical keys', () => {
    expect(normalizeAgentRole('dev-agent')).toBe('DEV');
    expect(normalizeAgentRole('dev')).toBe('DEV');
    expect(normalizeAgentRole('DEV')).toBe('DEV');
    expect(normalizeAgentRole('  dev_agent  ')).toBe('DEV');
    expect(normalizeAgentRole('qa-agent')).toBe('QA');
    expect(normalizeAgentRole('sa-agent')).toBe('SA');
    expect(normalizeAgentRole('ui-agent')).toBe('UI');
    expect(normalizeAgentRole('sm-agent')).toBe('SM');
    expect(normalizeAgentRole('ba-agent')).toBe('BA');
    expect(normalizeAgentRole('ta-agent')).toBe('TA');
    expect(normalizeAgentRole('devops-agent')).toBe('DevOps');
    expect(normalizeAgentRole('devops')).toBe('DevOps');
    expect(normalizeAgentRole('security-agent')).toBe('Security');
  });

  it('returns unknown/empty roles unchanged (BR-07 fail-open preserved)', () => {
    expect(normalizeAgentRole('intern-x')).toBe('intern-x');
    expect(normalizeAgentRole('')).toBe('');
    expect(normalizeAgentRole(undefined)).toBe('');
    expect(normalizeAgentRole(null)).toBe('');
  });

  it('isCanonicalAgentRole distinguishes canonical from foreign roles', () => {
    expect(isCanonicalAgentRole('dev-agent')).toBe(true);
    expect(isCanonicalAgentRole('DEV')).toBe(true);
    expect(isCanonicalAgentRole('intern-x')).toBe(false);
    expect(isCanonicalAgentRole('')).toBe(false);
  });

  it('covers every canonical role key', () => {
    for (const role of CANONICAL_ROLES) expect(normalizeAgentRole(role)).toBe(role);
  });
});

describe('role ids resolve instead of failing open', () => {
  const ALL_SKILLS = [
    { id: 'sdlc-brd-skill' },
    { id: 'sdlc-code-skill' },
    { id: 'sdlc-test-skill' },
    { id: 'sdlc-deploy-skill' },
  ];

  it('RoleScopeFilter treats dev-agent as DEV (code skill only)', () => {
    const filter = new RoleScopeFilter();
    expect(filter.isKnownRole('dev-agent')).toBe(true);
    expect(filter.filterSkills('dev-agent', ALL_SKILLS)).toEqual([{ id: 'sdlc-code-skill' }]);
  });

  it('buildSessionToolLoadout filters dev-agent like DEV (no fail-open)', () => {
    const mcpTools = [
      tool('git_diff'),
      tool('deploy_stack'),
      tool('jira_get_issue'),
      tool('docs_write_spec'),
    ];
    const loadout = buildSessionToolLoadout({
      coreTools: zero(CORE_WITH_SHELL),
      discoveryTools: zero(DISCOVERY_TOOLS),
      role: 'dev-agent',
      phase: 'implementation',
      mcpTools,
    }).loadout;
    expect(loadout).toContain('git_diff');
    expect(loadout).not.toContain('deploy_stack');
  });

  it('resolveAgentRole maps dev-agent to DEV and rejects foreign roles', () => {
    expect(resolveAgentRole('dev-agent')).toBe('DEV');
    expect(resolveAgentRole('devops-agent')).toBe('DevOps');
    expect(resolveAgentRole('intern-x')).toBeNull();
  });

  it('selectPrompt-equivalent prompt lookup resolves dev-agent to the DEV prompt', () => {
    expect(resolveAgentRole('dev-agent')).toBe('DEV');
    const devPrompt = getSystemPromptForRole('DEV');
    expect(devPrompt).not.toBe(DEFAULT_AGENT_PROMPT);
  });
});