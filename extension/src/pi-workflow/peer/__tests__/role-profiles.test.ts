/**
 * Group C — responsibility profiles from the real agent files (design-c §6.1, §16 role-profiles).
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { parsePersonaFromContent } from '../agent-persona.js';
import { AgentFileFrontmatterSchema } from '../models/responsibility-profile.js';
import { RoleKeywordsSchema, ROLE_KEYWORDS } from '../models/role-keywords.js';
import { matchTaskToProfile } from '../responsibility-matcher.js';
import { __resetNegotiationStateForTests } from '../negotiation-testing.js';
import { loadResponsibilityProfile, normalizeRole, parseResponsibilityProfile, profileKey } from '../role-profiles.js';

const RES_ROOT = path.resolve(__dirname, '../../../../resources');
const ROLES = ['ba', 'ta', 'sa', 'qa', 'dev', 'devops', 'security', 'ui', 'sm'].map((r) => `${r}-agent`);

beforeEach(() => __resetNegotiationStateForTests());

describe('real agent files', () => {
  it.each(ROLES)('%s parses and validates', (role) => {
    const p = loadResponsibilityProfile(RES_ROOT, role);
    expect(p.source).toBe('file');
    expect(p.does.length).toBeGreaterThan(0);
    expect(p.summary.length).toBeLessThanOrEqual(240);
    const fm = parsePersonaFromContent(role, fs.readFileSync(path.join(RES_ROOT, '.code-intel/agents', `${role}.md`), 'utf8'));
    expect(AgentFileFrontmatterSchema.safeParse(fm).success).toBe(true);
  });

  it('label/outputDoc exist for six files and not for security, sm, ui', () => {
    const fm = (r: string) => parsePersonaFromContent(r, fs.readFileSync(path.join(RES_ROOT, '.code-intel/agents', `${r}.md`), 'utf8'));
    for (const r of ['ba-agent', 'ta-agent', 'sa-agent', 'qa-agent', 'dev-agent', 'devops-agent']) {
      expect(fm(r).label).toBeTruthy();
      expect(fm(r).outputDoc).toBeTruthy();
    }
    for (const r of ['security-agent', 'sm-agent', 'ui-agent']) {
      expect(fm(r).label).toBeUndefined();
      expect(fm(r).outputDoc).toBeUndefined();
    }
  });

  it('snake_case output docs add no noise; BRD.md adds brd', () => {
    const dev = loadResponsibilityProfile(RES_ROOT, 'dev-agent');
    const qa = loadResponsibilityProfile(RES_ROOT, 'qa-agent');
    expect(dev.doesTokens.some((t) => t.length === 1 && t[0] === 'source')).toBe(false);
    expect(qa.doesTokens.some((t) => t.length === 1 && t[0] === 'plan')).toBe(false);
    expect(loadResponsibilityProfile(RES_ROOT, 'ba-agent').doesTokens).toContainEqual(['brd']);
    expect(matchTaskToProfile('make a plan', qa, { lenient: false }).verdict).not.toBe('in_scope');
  });

  it('sm-agent cannot execute and rejects "run the full test suite" from its real file', () => {
    const sm = loadResponsibilityProfile(RES_ROOT, 'sm-agent');
    expect(sm.cannotExecute).toBe(true);
    expect(matchTaskToProfile('run the full test suite', sm, { lenient: false }).verdict).toBe('out_of_scope');
  });
});

describe('fallback and cache', () => {
  it('missing file gives a fallback profile and never throws', () => {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-'));
    const p = loadResponsibilityProfile(ws, 'qa-agent');
    expect(p.source).toBe('fallback');
    expect(p.cannotExecute).toBe(false);
    fs.rmSync(ws, { recursive: true, force: true });
  });

  it('unusable content never throws; an invalid frontmatter shape is rejected by the schema', () => {
    expect(() => parseResponsibilityProfile('qa-agent', '')).not.toThrow();
    expect(parseResponsibilityProfile('qa-agent', '---\nname: x\n---\n')?.role).toBe('qa-agent');
    expect(AgentFileFrontmatterSchema.safeParse({ name: '', role: 'x', capabilities: [] }).success).toBe(false);
  });

  it('caches by mtime and rebuilds on change', () => {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-'));
    const dir = path.join(ws, '.code-intel', 'agents');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'qa-agent.md');
    fs.writeFileSync(file, '---\nname: qa-agent\nrole: qa\ncapabilities: [alpha]\n---\nbody');
    const first = loadResponsibilityProfile(ws, 'qa-agent');
    expect(loadResponsibilityProfile(ws, 'qa-agent')).toBe(first);
    fs.writeFileSync(file, '---\nname: qa-agent\nrole: qa\ncapabilities: [beta]\n---\nbody');
    fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
    expect(loadResponsibilityProfile(ws, 'qa-agent').does).toContain('beta');
    fs.rmSync(ws, { recursive: true, force: true });
  });
});

describe('profileKey', () => {
  it('prefers activeAgentId and accepts sm / sm-agent', () => {
    expect(profileKey({ activeAgentId: 'sm-agent', role: '' })).toBe('sm-agent');
    expect(profileKey({ activeAgentId: '', role: 'sm' })).toBe('sm-agent');
    expect(normalizeRole('QA')).toBe('qa-agent');
    expect(profileKey({ activeAgentId: '', role: '' })).toBe('');
  });
});

describe('ROLE_KEYWORDS', () => {
  it('all 9 entries pass the schema; only sm-agent cannot execute; cannotExecute defaults to false', () => {
    expect(Object.keys(ROLE_KEYWORDS)).toHaveLength(9);
    for (const kw of Object.values(ROLE_KEYWORDS)) expect(RoleKeywordsSchema.safeParse(kw).success).toBe(true);
    expect(Object.entries(ROLE_KEYWORDS).filter(([, v]) => v.cannotExecute).map(([k]) => k)).toEqual(['sm-agent']);
    expect(RoleKeywordsSchema.parse({ scopeHints: [], avoidScopeHints: [], does: ['x'], doesNot: [] }).cannotExecute).toBe(false);
  });
});
