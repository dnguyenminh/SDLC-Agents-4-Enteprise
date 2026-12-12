/**
 * B1 — workers always carry their (compressed) persona and the 16K budget stays safe.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const briefLlm = vi.hoisted(() => ({ value: undefined as undefined | { chat: ReturnType<typeof vi.fn> } }));
vi.mock('../peer-approval.js', () => ({ resolveBriefLlm: () => briefLlm.value }));

import { resolvePersonaForTier, workerPersonaTargetTokens } from '../persona-tier.js';
import { compressPersona, estimatePersonaTokens, stripPersonaBoilerplate } from '../persona-compressor.js';
import { resolveContextBudget } from '../../../pi-agent/context-budget-resolver.js';
import { buildWorkspaceSystemPrompt } from '../../pi-coding-tools.js';
import { getSessionToolLoadout, tokensOfNames } from '../loadout.js';
import type { SessionHostOptions } from '../types.js';

const AGENTS_DIR = path.resolve(__dirname, '../../../../resources/.code-intel/agents');
const ROLES = ['ba', 'ta', 'sa', 'dev', 'qa', 'security', 'devops', 'ui'].map((r) => `${r}-agent`);

function readPersona(role: string): string {
  const raw = fs.readFileSync(path.join(AGENTS_DIR, `${role}.md`), 'utf8');
  return raw.replace(/^---[\s\S]*?---\s*/, '').trim();
}

function workerOpts(persona: string): SessionHostOptions {
  return { personaBody: persona, isPeerWorker: true, activeAgentId: 'x', workspaceRoot: '.' } as unknown as SessionHostOptions;
}

describe('workerPersonaTargetTokens', () => {
  it('scales with the context window', () => {
    expect(workerPersonaTargetTokens(16384)).toBe(1200);
    expect(workerPersonaTargetTokens(12000)).toBe(800);
    expect(workerPersonaTargetTokens(8960)).toBe(450);
  });
});

describe('stripPersonaBoilerplate', () => {
  it.each(ROLES)('%s: removes UG-evidence and PeerBus blocks', (role) => {
    const stripped = stripPersonaBoilerplate(readPersona(role));
    expect(stripped).not.toContain('PEERBUS-GUIDANCE');
    expect(stripped).not.toContain('UG-EVIDENCE-POLICY');
    expect(stripped.length).toBeGreaterThan(100);
  });
});

describe('resolvePersonaForTier — workers always get a persona', () => {
  it.each(ROLES)('%s fits the 16K worker target (was dropped entirely before)', async (role) => {
    briefLlm.value = undefined; // truncation fallback only
    const out = await resolvePersonaForTier(workerOpts(readPersona(role)), 16384);
    expect(out).toBeTruthy();
    expect(estimatePersonaTokens(out!)).toBeLessThanOrEqual(workerPersonaTargetTokens(16384) + 40);
  });

  it('keeps the role identity text for a small persona (no LLM call)', async () => {
    const llm = { chat: vi.fn() };
    briefLlm.value = llm;
    const out = await resolvePersonaForTier(workerOpts(readPersona('sa-agent')), 16384);
    expect(out).toContain('Solution Architect');
    expect(llm.chat).not.toHaveBeenCalled();
  });

  it('large-context workers keep the full persona', async () => {
    const persona = readPersona('security-agent');
    expect(await resolvePersonaForTier(workerOpts(persona), 200_000)).toBe(persona);
  });

  it('coordinator (non-worker) behavior is unchanged: small persona untouched', async () => {
    const opts = { personaBody: 'You are SM.', activeAgentId: 'sm' } as unknown as SessionHostOptions;
    expect(await resolvePersonaForTier(opts, 16384)).toBe('You are SM.');
  });
});

describe('16K worker budget with the persona always sent', () => {
  it.each(ROLES)('%s: persona + workspace prompt + tool schemas <= staticBudget', async (role) => {
    briefLlm.value = undefined;
    const budget = resolveContextBudget({ modelId: 'qwen', nCtxDetected: 16384 });
    const persona = await resolvePersonaForTier(workerOpts(readPersona(role)), 16384);
    const tools = getSessionToolLoadout('.', { isPeerWorker: true, readOnly: true, isSmallTier: true });
    const total =
      estimatePersonaTokens(persona!) +
      estimatePersonaTokens(buildWorkspaceSystemPrompt('c:/ws')) +
      tokensOfNames(tools);
    expect(total).toBeLessThanOrEqual(budget.staticBudget);
  });
});

describe('compressPersona — concurrent callers share one LLM call', () => {
  it('4 concurrent workers of the same role trigger ONE compression', async () => {
    const llm = { chat: vi.fn(async () => 'ROLE: reviewer.') };
    const persona = 'w'.repeat(40_000);
    const outs = await Promise.all([1, 2, 3, 4].map(() => compressPersona(persona, 1234, llm as never)));
    expect(llm.chat).toHaveBeenCalledTimes(1);
    expect(new Set(outs).size).toBe(1);
  });
});
