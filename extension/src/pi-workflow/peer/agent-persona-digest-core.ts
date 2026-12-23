/**
 * SA4E-445 fix #4 — SHA-256 cached LLM digest for agent personas — Core logic.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { debugLog } from '../../debug-logger.js';
import type { AgentPersonaDigest } from './agent-persona-digest-types.js';
import type { AgentPersonaInfo } from './agent-persona.js';
import { loadCache, saveCache, getCachedDigest } from './agent-persona-digest-cache.js';
import { computeSha256 } from './agent-persona-digest-types.js';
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

const __dirname = path.resolve();

/** Generate and cache digest for an agent role. */
export async function ensureAgentPersonaDigest(
  role: string,
  workspaceRoot: string,
  provider?: (prompt: string) => Promise<string>
): Promise<AgentPersonaDigest | null> {
  // Find agent file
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

  // Check cache
  const cached = getCachedDigest(workspaceRoot, role, fileContent);
  if (cached) return appendCoordinatorCatalog(role, workspaceRoot, cached);

  // Strip PEERBUS-GUIDANCE block
  const stripped = stripPeerbusGuidance(fileContent);

  // Call LLM for digest
  const prompt = buildDigestPrompt(role, stripped);
  const digest = await callLlmForDigest(prompt, provider);

  // Extract hard constraints from original (not stripped) content
  const hardConstraints = extractHardConstraints(fileContent);

  // Build entry
  const entry: AgentPersonaDigest = {
    sha256: computeSha256(fileContent),
    sourceBytes: Buffer.byteLength(fileContent, 'utf8'),
    digest: digest ?? stripped, // fail-open: use stripped content if LLM failed
    hardConstraints,
    updatedAt: new Date().toISOString(),
  };

  // Save raw digest to cache, return enriched view for coordinator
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
  provider?: (prompt: string) => Promise<string>
): Promise<import('./agent-persona.js').AgentPersonaInfo> {
  const fallback: import('./agent-persona.js').AgentPersonaInfo = { id: role, name: role, role, capabilities: [role.replace(/-agent$/, '')] };

  if (!workspaceRoot) return fallback;

  try {
    // Try to get cached digest first
    const digest = await ensureAgentPersonaDigest(role, workspaceRoot, provider);
    if (digest) {
      // Parse the original file for the base info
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
            personaBody: digest.digest, // use LLM digest as persona body
          };
        }
      }
    }
  } catch (err) {
    debugLog(`[agent-persona-digest] resolveAgentPersonaWithDigest failed for ${role}: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Fallback to original sync resolution
  const { resolveAgentPersona } = await import('./agent-persona.js');
  return resolveAgentPersona(role, workspaceRoot);
}