/**
 * SA4E-488 — Verifies declarative agent definitions (`.code-intel/agents/*.md`)
 * drive tool loadout, delegation boundaries, and compact (<=32K) prompt digests
 * without hardcoded role names (`SM`/`BA`/`DEV`).
 */
import { describe, expect, it } from 'vitest';
import {
  buildDeclarativePromptDigest,
  buildLoopContractSection,
  evaluateLoopCompletion,
  filterLoadoutByDeclaredTools,
  parseAgentMarkdown,
} from '../../../pi-agent/declarative-agent-spec.js';
import { resolvePromptParts } from '../create-host-context.js';
import { buildSessionLoadout } from '../loadout.js';

const CUSTOM_TRIAGE_AGENT_MD = `---
name: custom-triage-lead
tools: ["read", "peer", "@mcp"]
capabilities: [triage, routing, synthesis]
advertise: "Custom Triage Lead — routes incoming incidents to specialists."
delegation: true
accessMode: read-only
---

# Custom Triage Lead
You NEVER modify production source files directly.
You MUST delegate deep investigation to specialist peers before synthesizing.
Optional background paragraph that is dropped from compact digests.
`;

const CUSTOM_NO_DELEGATE_MD = `---
name: solo-doc-writer
tools: ["read", "write"]
delegation: false
---

# Solo Doc Writer
Writes concise technical notes only.
`;

describe('SA4E-488 — declarative agent spec & role-agnostic harness', () => {
  it('parses frontmatter fields from custom user-authored agent markdown', () => {
    const spec = parseAgentMarkdown(CUSTOM_TRIAGE_AGENT_MD);
    expect(spec.name).toBe('custom-triage-lead');
    expect(spec.tools).toEqual(['read', 'peer', '@mcp']);
    expect(spec.capabilities).toEqual(['triage', 'routing', 'synthesis']);
    expect(spec.delegation).toBe(true);
    expect(spec.accessMode).toBe('read-only');
  });

  it('filters tool loadout purely from declared tools + delegation flag', () => {
    const pool = ['read', 'ls', 'grep', 'write', 'edit', 'powershell', 'sandbox_exec', 'peer_spawn_tab', 'peer_list', 'find_tools', 'execute_dynamic_tool', 'jira_get_issue'];

    const triage = filterLoadoutByDeclaredTools(pool, ['read', 'peer', '@mcp'], true);
    expect(triage).toContain('read');
    expect(triage).toContain('ls');
    expect(triage).toContain('peer_spawn_tab');
    expect(triage).toContain('find_tools');
    expect(triage).toContain('jira_get_issue');
    expect(triage).not.toContain('write');
    expect(triage).not.toContain('edit');
    expect(triage).not.toContain('powershell');
    expect(triage).not.toContain('sandbox_exec');

    const solo = filterLoadoutByDeclaredTools(pool, ['read', 'write'], false);
    expect(solo).toEqual(['read', 'ls', 'grep', 'write', 'edit']);
  });

  it('digests the user agent persona on <=32K instead of substituting hardcoded BA/TA/SA/QA/DEV text', () => {
    const digest = buildDeclarativePromptDigest(CUSTOM_TRIAGE_AGENT_MD, { workspaceRoot: 'c:/ws' });
    expect(digest).toContain('custom-triage-lead');
    expect(digest).toContain('Custom Triage Lead');
    expect(digest).toContain('NEVER modify production source files');
    expect(digest).toContain('MUST delegate deep investigation');
    expect(digest).not.toContain('BA/TA/SA/QA/DEV/DevOps/UI/Security');
    expect(digest.length).toBeLessThanOrEqual(1800);
  });

  it.each([16_384, 32_768, 65_536])('honors custom agent persona and declared tools at nCtx=%i', async (nCtx) => {
    const { workspacePrompt } = await resolvePromptParts(
      { workspaceRoot: 'c:/ws', providerId: 'p', personaBody: CUSTOM_TRIAGE_AGENT_MD, nCtxDetected: nCtx },
      { contextWindow: nCtx },
    );
    expect(workspacePrompt).toContain('custom-triage-lead');
    expect(workspacePrompt).not.toContain('BA/TA/SA/QA/DEV/DevOps/UI/Security');

    const budget = { nCtx, staticBudget: Math.floor(nCtx * 0.5), historyBudget: Math.floor(nCtx * 0.25), reserveOutput: 2048, safetyMargin: 1024 } as never;
    const solo = await buildSessionLoadout(budget, {
      workspaceRoot: 'c:/ws', providerId: 'p', personaBody: CUSTOM_NO_DELEGATE_MD,
    });
    expect(solo.baseTools).toContain('read');
    expect(solo.baseTools).toContain('write');
    expect(solo.baseTools).not.toContain('sandbox_exec');
    expect(solo.baseTools).not.toContain('powershell');
    expect(solo.loadout.loadout.some((t) => t.startsWith('peer_'))).toBe(false);
  });

  it('parses declarative loop contract (Goal/Check/Stop) and blocks done until real checks pass', () => {
    const md = `---
name: release-verifier
tools: ["read", "shell"]
doneCriteria: ["typecheck clean", "unit tests green"]
checks: ["tsc --noEmit", "vitest run"]
stopRules: ["all checks pass", "ask user on blocker"]
---
# Release Verifier
Verifies releases using real commands only.
`;
    const spec = parseAgentMarkdown(md);
    expect(spec.doneCriteria).toEqual(['typecheck clean', 'unit tests green']);
    expect(spec.checks).toEqual(['tsc --noEmit', 'vitest run']);
    expect(spec.stopRules).toEqual(['all checks pass', 'ask user on blocker']);

    const contract = buildLoopContractSection(spec).join('\n');
    expect(contract).toContain('[LOOP CONTRACT]');
    expect(contract).toContain('* Goal: typecheck clean; unit tests green');
    expect(contract).toContain('* Check: tsc --noEmit; vitest run');
    expect(contract).toContain('* Stop: all checks pass; ask user on blocker');

    const digest = buildDeclarativePromptDigest(md, { workspaceRoot: 'c:/ws' });
    expect(digest).toContain('[LOOP CONTRACT]');
    expect(digest.length).toBeLessThanOrEqual(1800);

    expect(evaluateLoopCompletion(spec.checks!, ['tsc --noEmit'])).toEqual({
      done: false,
      missing: ['vitest run'],
    });
    expect(evaluateLoopCompletion(spec.checks!, ['tsc --noEmit', 'VITEST RUN'])).toEqual({
      done: true,
      missing: [],
    });
  });

  it('keeps peer_* delegation tools for the real sm-agent.md frontmatter', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const smMd = fs.readFileSync(path.resolve(__dirname, '../../../../../.code-intel/agents/sm-agent.md'), 'utf8');
    const spec = parseAgentMarkdown(smMd);
    expect(spec.delegation).toBe(true);
    expect(spec.tools).toContain('peer');
    const filtered = filterLoadoutByDeclaredTools(
      ['read', 'write', 'sandbox_exec', 'find_tools', 'execute_dynamic_tool', 'peer_spawn_tab', 'peer_spawn_parallel', 'peer_wait', 'peer_list'],
      spec.tools,
      spec.delegation,
    );
    expect(filtered).toEqual(expect.arrayContaining(['peer_spawn_tab', 'peer_spawn_parallel', 'peer_wait', 'peer_list']));
  });
});
