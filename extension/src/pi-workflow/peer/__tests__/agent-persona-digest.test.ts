/**
 * SA4E-445 fix #4 — tests for agent persona SHA-256 cached LLM digest.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ensureAgentPersonaDigest, getAgentPersonaDigestSync, resolveAgentPersonaWithDigest } from '../agent-persona-digest.js';
import { resolveAgentPersona } from '../agent-persona.js';

let tmpDir: string;
beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-digest-test-'));
  // Create .code-intel/agents dir
  fs.mkdirSync(path.join(tmpDir, '.code-intel', 'agents'), { recursive: true });
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('agent-persona-digest', () => {
  it('cache miss → calls LLM once, caches result, returns digest', async () => {
    const agentFile = path.join(tmpDir, '.code-intel', 'agents', 'dev-agent.md');
    fs.writeFileSync(agentFile, `---\nname: dev-agent\nrole: implementation\ncapabilities: [coding, bugfix]\nadvertise: "Writes and fixes code."\n---\n\nBody content.\n`);

    const provider = vi.fn(async () => '## Identity\nDev agent\n## Scope\nCode\n## Outputs\nCode\n## Cannot Do\nNo docs');

    const digest = await ensureAgentPersonaDigest('dev-agent', tmpDir, provider);
    expect(digest).not.toBeNull();
    expect(digest!.digest).toContain('## Identity');
    expect(provider).toHaveBeenCalledTimes(1);

    // Second call should hit cache (no LLM call)
    const digest2 = await ensureAgentPersonaDigest('dev-agent', tmpDir, provider);
    expect(digest2).toEqual(digest);
    expect(provider).toHaveBeenCalledTimes(1); // still 1
  });

  it('cache hit (same sha256) → returns cached digest, no LLM call', async () => {
    const agentFile = path.join(tmpDir, '.code-intel', 'agents', 'qa-agent.md');
    fs.writeFileSync(agentFile, `---\nname: qa-agent\nrole: testing\ncapabilities: [test]\nadvertise: "Creates and runs test plans."\n---\n\nQA body.\n`);

    const provider = vi.fn(async () => '## Identity\nQA agent');

    // First call populates cache
    await ensureAgentPersonaDigest('qa-agent', tmpDir, provider);
    expect(provider).toHaveBeenCalledTimes(1);

    // Second call with same file content hits cache
    const digest = await ensureAgentPersonaDigest('qa-agent', tmpDir, provider);
    expect(digest).not.toBeNull();
    expect(provider).toHaveBeenCalledTimes(1); // still 1
  });

  it('cache miss after file change (different sha256) → calls LLM again', async () => {
    const agentFile = path.join(tmpDir, '.code-intel', 'agents', 'sa-agent.md');
    fs.writeFileSync(agentFile, `---\nname: sa-agent\nrole: design\ncapabilities: [arch]\nadvertise: "Designs system architecture."\n---\n\nSA body v1.\n`);

    const provider = vi.fn(async () => '## Identity\nSA v1');

    // First call
    await ensureAgentPersonaDigest('sa-agent', tmpDir, provider);
    expect(provider).toHaveBeenCalledTimes(1);

    // Modify file
    fs.writeFileSync(agentFile, `---\nname: sa-agent\nrole: design\ncapabilities: [arch]\nadvertise: "Designs system architecture."\n---\n\nSA body v2.\n`);

    // Second call should call LLM again
    await ensureAgentPersonaDigest('sa-agent', tmpDir, provider);
    expect(provider).toHaveBeenCalledTimes(2);
  });

  it('LLM error → fail-open returns stripped content as digest', async () => {
    const agentFile = path.join(tmpDir, '.code-intel', 'agents', 'ui-agent.md');
    fs.writeFileSync(agentFile, `---\nname: ui-agent\nrole: ui\ncapabilities: [design]\nadvertise: "Designs user interfaces."\n---\n\nUI body.\n`);

    const provider = vi.fn(async () => { throw new Error('LLM timeout'); });

    const digest = await ensureAgentPersonaDigest('ui-agent', tmpDir, provider);
    expect(digest).not.toBeNull();
    expect(digest!.digest).toContain('UI body'); // stripped content
    expect(digest!.hardConstraints.length).toBeGreaterThanOrEqual(0);
  });

  it('extracts hard constraints (MUST, NEVER, ⛔, MANDATORY)', async () => {
    const agentFile = path.join(tmpDir, '.code-intel', 'agents', 'security-agent.md');
    const content = `---\nname: security-agent\nrole: security\ncapabilities: [sec]\nadvertise: "Reviews security."\n---\n\nMUST verify auth\nNEVER skip validation\n⛔ Do not expose secrets\nMANDATORY encryption\nNormal line\n`;
    fs.writeFileSync(agentFile, content);

    const provider = vi.fn(async () => '## Identity\nSecurity agent');

    const digest = await ensureAgentPersonaDigest('security-agent', tmpDir, provider);
    expect(digest).not.toBeNull();
    expect(digest!.hardConstraints).toContain('MUST verify auth');
    expect(digest!.hardConstraints).toContain('NEVER skip validation');
    expect(digest!.hardConstraints).toContain('⛔ Do not expose secrets');
    expect(digest!.hardConstraints).toContain('MANDATORY encryption');
    expect(digest!.hardConstraints).not.toContain('Normal line');
  });

  it('strips PEERBUS-GUIDANCE block before LLM call', async () => {
    const agentFile = path.join(tmpDir, '.code-intel', 'agents', 'ba-agent.md');
    const content = `---\nname: ba-agent\nrole: requirements\ncapabilities: [req]\nadvertise: "Writes business requirements."\n---\n\nBA body.\n\n<!-- SA4E-385:PEERBUS-GUIDANCE:BEGIN -->\nPeerbus guidance here\n<!-- SA4E-385:PEERBUS-GUIDANCE:END -->\n\nMore body.\n`;
    fs.writeFileSync(agentFile, content);

    const capturedPrompt: string[] = [];
    const provider = vi.fn(async (prompt: string) => {
      capturedPrompt.push(prompt);
      return '## Identity\nBA agent';
    });

    await ensureAgentPersonaDigest('ba-agent', tmpDir, provider);
    expect(provider).toHaveBeenCalledTimes(1);
    const prompt = capturedPrompt[0];
    expect(prompt).not.toContain('Peerbus guidance here');
    expect(prompt).toContain('BA body');
    expect(prompt).toContain('More body');
  });

  it('getAgentPersonaDigestSync returns cached digest or null', async () => {
    const agentFile = path.join(tmpDir, '.code-intel', 'agents', 'devops-agent.md');
    fs.writeFileSync(agentFile, `---\nname: devops-agent\nrole: deploy\ncapabilities: [ci]\nadvertise: "Manages deployment pipeline."\n---\n\nDevOps body.\n`);

    const provider = vi.fn(async () => '## Identity\nDevOps agent');

    // Before cache: null
    expect(getAgentPersonaDigestSync(tmpDir, 'devops-agent')).toBeNull();

    // Populate cache
    await ensureAgentPersonaDigest('devops-agent', tmpDir, provider);

    // After cache: returns digest
    const digest = getAgentPersonaDigestSync(tmpDir, 'devops-agent');
    expect(digest).not.toBeNull();
    expect(digest!.digest).toContain('## Identity');
  });

  it('resolveAgentPersonaWithDigest returns persona with digest as personaBody', async () => {
    const agentFile = path.join(tmpDir, '.code-intel', 'agents', 'ta-agent.md');
    fs.writeFileSync(agentFile, `---\nname: ta-agent\nrole: specification\ncapabilities: [tech]\nadvertise: "Enriches FSD with technical depth."\n---\n\nTA body.\n`);

    const provider = vi.fn(async () => '## Identity\nTA agent\n## Scope\nTechnical review\n## Outputs\nFSD enrichment\n## Cannot Do\nNo code');

    const persona = await resolveAgentPersonaWithDigest('ta-agent', tmpDir, provider);
    expect(persona).not.toBeNull();
    expect(persona.id).toBe('ta-agent');
    expect(persona.personaBody).toContain('## Identity');
    expect(persona.personaBody).toContain('TA agent');
  });

  it('resolveAgentPersonaWithDigest fail-open to sync resolution on error', async () => {
    const agentFile = path.join(tmpDir, '.code-intel', 'agents', 'sm-agent.md');
    fs.writeFileSync(agentFile, `---\nname: sm-agent\nrole: coordination\ncapabilities: [orchestration]\nadvertise: "Coordinates pipeline."\n---\n\nSM body.\n`);

    const provider = vi.fn(async () => { throw new Error('Provider down'); });

    const persona = await resolveAgentPersonaWithDigest('sm-agent', tmpDir, provider);
    expect(persona).not.toBeNull();
    expect(persona.id).toBe('sm-agent');
    expect(persona.personaBody).toContain('SM body'); // falls back to raw body
  });

  it('appends deterministic frontmatter agent catalog for sm-agent (never dropped by LLM digest)', async () => {
    fs.writeFileSync(
      path.join(tmpDir, '.code-intel', 'agents', 'sm-agent.md'),
      `---\nname: sm-agent\nlabel: Scrum Master\nphase: coordination\ncapabilities: [orchestration]\nadvertise: "Coordinates agents."\n---\n\nSM body.\n`,
    );
    fs.writeFileSync(
      path.join(tmpDir, '.code-intel', 'agents', 'dev-agent.md'),
      `---\nname: dev-agent\nlabel: Developer\nphase: implementation\ncapabilities: [coding, refactor]\nadvertise: "Writes and fixes code."\n---\n\nDEV body.\n`,
    );
    const provider = vi.fn(async () => '## Identity\nCoordinator');
    const digest = await ensureAgentPersonaDigest('sm-agent', tmpDir, provider);
    expect(digest).not.toBeNull();
    expect(digest!.digest).toContain('## Available Agents (frontmatter)');
    expect(digest!.digest).toContain('dev-agent');
    expect(digest!.digest).toContain('Writes and fixes code.');
  });
});