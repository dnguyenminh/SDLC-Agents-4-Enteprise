/**
 * SA4E-445 fix #4 — SHA-256 cached LLM digest for agent personas — Core logic.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { debugLog } from '../../debug-logger.js';
import { loadCache, saveCache, getCachedDigest } from './agent-persona-digest-cache.js';
import {
  computeSha256,
  DIGEST_SCHEMA_VERSION,
  type AgentPersonaDigest,
} from './agent-persona-digest-types.js';
import {
  deriveBudgetSnapshot,
  resolveBudgetPolicy,
  type BudgetPolicy,
} from '../../pi-agent/parametric-budget.js';
import { stripPeerbusGuidance, extractHardConstraints, buildDigestPrompt, callLlmForDigest } from './agent-persona-digest-llm.js';
import { formatAgentCatalog, loadAgentCatalog } from './agent-catalog.js';

/** Build deterministic routing catalog from real Kiro frontmatter (Single Source of Truth). */
function appendCoordinatorCatalog(role: string, workspaceRoot: string, entry: AgentPersonaDigest): AgentPersonaDigest {
  if (role !== 'sm-agent') return entry;
  const catalogBlock = formatAgentCatalog(loadAgentCatalog(workspaceRoot), 1200).trim();
  if (!catalogBlock || entry.digest.includes('## Available Agents (frontmatter)')) return entry;
  return {
    ...entry,
    digest: `${entry.digest.trim()}\n\n## Available Agents (frontmatter)\n${catalogBlock}\n`,
  };
}

/** Parametric character ceiling for a persona digest body. */
export function resolveDigestMaxChars(opts?: { nCtx?: number; maxTokens?: number; cEff?: number; policy?: Partial<BudgetPolicy> }): number {
  const policy = resolveBudgetPolicy(opts?.policy);
  const snap = deriveBudgetSnapshot({
    nCtx: opts?.nCtx ?? policy.statusFallbackNCtx,
    maxTokens: opts?.maxTokens,
    cEff: opts?.cEff,
    policy,
  });
  return Math.max(0, Math.floor(snap.cEff * policy.digestBudgetRatio * snap.usable));
}

/** Append curated hard constraints and cap the combined body parametrically. */
function buildBoundedPersonaBody(entry: AgentPersonaDigest, opts?: { nCtx?: number; maxTokens?: number; cEff?: number; policy?: Partial<BudgetPolicy> }): string {
  const maxChars = resolveDigestMaxChars(opts);
  const base = entry.digest.trim();
  const uniqueConstraints = [...new Set(entry.hardConstraints.map((c) => c.trim()).filter(Boolean))];
  const constraintsBlock = uniqueConstraints.length > 0 && !base.includes('## Hard Constraints')
    ? `\n\n## Hard Constraints\n${uniqueConstraints.map((c) => (c.startsWith('-') ? c : `- ${c}`)).join('\n')}`
    : '';
  const combined = `${base}${constraintsBlock}`;
  if (maxChars <= 0 || combined.length <= maxChars) return combined;
  return `${combined.slice(0, maxChars).trimEnd()}…`;
}

/** Generate and cache digest for an agent role. */
export async function ensureAgentPersonaDigest(
  role: string,
  workspaceRoot: string,
  provider?: (prompt: string, signal?: AbortSignal) => Promise<string>,
  budgetOpts?: { nCtx?: number; maxTokens?: number; cEff?: number; policy?: Partial<BudgetPolicy> },
): Promise<AgentPersonaDigest | null> {
  const candidates = [
    path.join(workspaceRoot, '.code-intel', 'agents', `${role}.md`),
    path.join(workspaceRoot, '.kiro', 'agents', `${role}.md`),
    path.join(workspaceRoot, '.agents', 'agents', role, 'agent.md'),
  ];
  let filePath: string | undefined;
  let fileContent: string | undefined;
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      filePath = c;
      fileContent = fs.readFileSync(c, 'utf8');
      break;
    }
  }
  if (!filePath || !fileContent) return null;

  const stripped = stripPeerbusGuidance(fileContent);
  const prompt = buildDigestPrompt(role, stripped);
  const promptHash = computeSha256(prompt);

  const cached = getCachedDigest(workspaceRoot, role, fileContent, { promptHash, sourcePath: filePath });
  if (cached) return appendCoordinatorCatalog(role, workspaceRoot, cached);

  const digest = await callLlmForDigest(prompt, provider);
  const hardConstraints = extractHardConstraints(fileContent);
  const rawDigest = digest ?? stripped;
  const maxChars = resolveDigestMaxChars(budgetOpts);
  const boundedDigest = maxChars > 0 && rawDigest.length > maxChars
    ? `${rawDigest.slice(0, maxChars).trimEnd()}…`
    : rawDigest;

  const entry: AgentPersonaDigest = {
    schemaVersion: DIGEST_SCHEMA_VERSION,
    sha256: computeSha256(fileContent),
    promptHash,
    sourcePath: filePath,
    sourceBytes: Buffer.byteLength(fileContent, 'utf8'),
    digest: boundedDigest,
    hardConstraints,
    updatedAt: new Date().toISOString(),
  };

  const cache = loadCache(workspaceRoot);
  cache[role] = entry;
  saveCache(workspaceRoot, cache);

  return appendCoordinatorCatalog(role, workspaceRoot, entry);
}

/** Get digest for a role (sync, cache-only — returns null on miss). */
export function getAgentPersonaDigestSync(workspaceRoot: string, role: string): AgentPersonaDigest | null {
  const candidates = [
    path.join(workspaceRoot, '.code-intel', 'agents', `${role}.md`),
    path.join(workspaceRoot, '.kiro', 'agents', `${role}.md`),
    path.join(workspaceRoot, '.agents', 'agents', role, 'agent.md'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      const content = fs.readFileSync(c, 'utf8');
      const cached = getCachedDigest(workspaceRoot, role, content);
      return cached ? appendCoordinatorCatalog(role, workspaceRoot, cached) : null;
    }
  }
  return null;
}

/** Resolve agent persona with digest priority (async, warms cache). */
export async function resolveAgentPersonaWithDigest(
  role: string,
  workspaceRoot: string,
  provider?: (prompt: string, signal?: AbortSignal) => Promise<string>,
  budgetOpts?: { nCtx?: number; maxTokens?: number; cEff?: number; policy?: Partial<BudgetPolicy> },
): Promise<import('./agent-persona.js').AgentPersonaInfo> {
  const fallback: import('./agent-persona.js').AgentPersonaInfo = { id: role, name: role, role, capabilities: [role.replace(/-agent$/, '')] };

  if (!workspaceRoot) return fallback;

  try {
    const digest = await ensureAgentPersonaDigest(role, workspaceRoot, provider, budgetOpts);
    if (digest) {
      const candidates = [
        path.join(workspaceRoot, '.code-intel', 'agents', `${role}.md`),
        path.join(workspaceRoot, '.kiro', 'agents', `${role}.md`),
        path.join(workspaceRoot, '.agents', 'agents', role, 'agent.md'),
      ];
      for (const c of candidates) {
        if (fs.existsSync(c)) {
          const content = fs.readFileSync(c, 'utf8');
          const { parsePersonaFromContent } = await import('./agent-persona.js');
          const base = parsePersonaFromContent(role, content);
          return {
            ...base,
            personaBody: buildBoundedPersonaBody(digest, budgetOpts),
          };
        }
      }
    }
  } catch (err) {
    debugLog(`[agent-persona-digest] resolveAgentPersonaWithDigest failed for ${role}: ${err instanceof Error ? err.message : String(err)}`);
  }

  const { resolveAgentPersona } = await import('./agent-persona.js');
  return resolveAgentPersona(role, workspaceRoot);
}