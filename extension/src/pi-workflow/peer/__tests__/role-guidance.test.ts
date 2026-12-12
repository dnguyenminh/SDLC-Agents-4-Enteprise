/** B2 — role-specialised worker guidance. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildRoleGuidanceBlock, getRoleGuidance } from '../role-guidance';
import { ROLE_GUIDANCE } from '../role-guidance-data';
import { RoleGuidanceSchema } from '../models/role-guidance';
import { buildInitialSpecs, buildRetrySpec } from '../delegation-rounds';
import { WORKER_TOOL_GUIDANCE } from '../worker-tool-guidance';

const ROLES = ['ba-agent', 'ta-agent', 'sa-agent', 'dev-agent', 'qa-agent', 'security-agent', 'devops-agent', 'ui-agent'];
const AGENTS_DIR = path.resolve(__dirname, '../../../../resources/.code-intel/agents');

describe('role guidance', () => {
  it.each(ROLES)('%s has a valid, bounded block', (role) => {
    expect(RoleGuidanceSchema.safeParse(ROLE_GUIDANCE[role]).success).toBe(true);
    const block = buildRoleGuidanceBlock(role);
    expect(block).toContain(`ROLE LENS (${role})`);
    expect(block).toMatch(/Find:.*Read first:.*A finding is valid only if/);
    expect(block.length).toBeLessThanOrEqual(950);
    expect(block).toContain('ONE short sentence');
  });

  it.each(ROLES)('%s persona file exists (guidance is grounded in it)', (role) => {
    expect(fs.existsSync(path.join(AGENTS_DIR, `${role}.md`))).toBe(true);
  });

  it('sa-agent is architecture/design review, not test review', () => {
    const block = buildRoleGuidanceBlock('sa-agent');
    expect(block).toMatch(/architecture|design/i);
    expect(block).toContain('Do NOT review tests or e2e');
  });

  it('role-specific content differs (no single shared guidance)', () => {
    expect(buildRoleGuidanceBlock('qa-agent')).toMatch(/coverage/i);
    expect(buildRoleGuidanceBlock('qa-agent')).toMatch(/spec/i);
    expect(buildRoleGuidanceBlock('security-agent')).toMatch(/OWASP/);
    expect(buildRoleGuidanceBlock('security-agent')).toMatch(/auth/i);
    expect(buildRoleGuidanceBlock('devops-agent')).toMatch(/Docker|CI\/CD/);
    expect(buildRoleGuidanceBlock('ui-agent')).toMatch(/UI\/UX|accessibility/);
    expect(buildRoleGuidanceBlock('ta-agent')).toMatch(/API|contract/);
    expect(buildRoleGuidanceBlock('ba-agent')).toMatch(/requirement/i);
    expect(buildRoleGuidanceBlock('dev-agent')).toMatch(/bug/i);
  });

  it('unknown role falls back to the generic (bug review) lens', () => {
    expect(getRoleGuidance('weird-agent').find).toBe(ROLE_GUIDANCE['dev-agent']!.find);
    expect(buildRoleGuidanceBlock('weird-agent')).toContain('ROLE LENS (weird-agent)');
  });
});

describe('buildInitialSpecs uses the role lens', () => {
  it('each spec carries its own role block, tool guidance exactly once, no repo-specific path claim', () => {
    const specs = buildInitialSpecs('review it', ['security-agent', 'qa-agent'], ['backend/src/auth', 'e2e/src']);
    const sec = specs.find((s) => s.role === 'security-agent')!;
    const qa = specs.find((s) => s.role === 'qa-agent')!;
    expect(sec.task).toContain('ROLE LENS (security-agent)');
    expect(qa.task).toContain('ROLE LENS (qa-agent)');
    expect(sec.task).not.toContain('ROLE LENS (qa-agent)');
    expect(sec.task.split(WORKER_TOOL_GUIDANCE).length - 1).toBe(1);
    expect(sec.task).not.toContain('NO top-level src');
  });

  it('retry spec does not re-append the tool guidance', () => {
    const [spec] = buildInitialSpecs('t', ['dev-agent'], ['lib']);
    const retry = buildRetrySpec(spec!, 'boom');
    expect(retry.task.split(WORKER_TOOL_GUIDANCE).length - 1).toBe(1);
    expect(retry.task).toContain('PREVIOUS ATTEMPT FAILED: boom');
  });
});
