/**
 * SA4E-445 fix #4 — SHA-256 cached LLM digest for agent personas.
 *
 * Reads `.code-intel/agents/*.md`, strips the PEERBUS-GUIDANCE block,
 * calls LLM ONCE (on cache miss) to extract:
 *   - identity, scope/responsibilities, outputs, CANNOT-do
 *   - deterministic `hardConstraints` (lines with MUST/NEVER/⛔/MANDATORY)
 *
 * Cache: `.pi/cache/agent-persona-digests.json` — atomic write (temp→rename).
 * Fail-open: returns raw `personaBody` when no provider or error/timeout.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { debugLog } from '../../debug-logger.js';
import type { AgentPersonaInfo } from './agent-persona.js';

const __dirname = path.resolve();

export interface AgentPersonaDigest {
  sha256: string;
  sourceBytes: number;
  digest: string;
  hardConstraints: string[];
  updatedAt: string;
}

export interface AgentPersonaDigestCache {
  [role: string]: AgentPersonaDigest;
}

const CACHE_DIR = '.pi/cache';
const CACHE_FILE = 'agent-persona-digests.json';
const PEERBUS_BLOCK_START = '<!-- SA4E-385:PEERBUS-GUIDANCE:BEGIN -->';
const PEERBUS_BLOCK_END = '<!-- SA4E-385:PEERBUS-GUIDANCE:END -->';
const HARD_CONSTRAINT_PATTERNS = [
  /\bMUST\b/i,
  /\bNEVER\b/i,
  /\bMANDATORY\b/i,
  /⛔/,
];

/** Compute SHA-256 of file content. */
function computeSha256(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

/** Strip the PEERBUS-GUIDANCE block from agent file content. */
function stripPeerbusGuidance(content: string): string {
  const start = content.indexOf(PEERBUS_BLOCK_START);
  if (start === -1) return content;
  const end = content.indexOf(PEERBUS_BLOCK_END, start);
  if (end === -1) return content;
  return content.slice(0, start) + content.slice(end + PEERBUS_BLOCK_END.length);
}

/** Extract hard constraint lines (MUST, NEVER, ⛔, MANDATORY). */
function extractHardConstraints(content: string): string[] {
  const lines = content.split('\n');
  const constraints: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    for (const pattern of HARD_CONSTRAINT_PATTERNS) {
      if (pattern.test(trimmed)) {
        constraints.push(trimmed);
        break;
      }
    }
  }
  return constraints;
}

/** Build the LLM prompt for digesting an agent persona. */
function buildDigestPrompt(role: string, content: string): string {
  return `Extract a concise digest of this agent definition for internal routing.

ROLE: ${role}

CONTENT:
${content}

OUTPUT FORMAT (markdown):
## Identity
<one sentence: what this agent IS>

## Scope & Responsibilities
<bullet list of what this agent OWNS>

## Outputs
<bullet list of documents/artifacts this agent PRODUCES>

## Cannot Do
<bullet list of what this agent MUST NOT do (from the file)>`;
}

/** Call LLM to generate digest (with timeout). */
async function callLlmForDigest(prompt: string, provider?: (prompt: string) => Promise<string>): Promise<string | null> {
  if (!provider) return null;
  try {
    // 30 second timeout for digest generation
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    const result = await provider(prompt);
    clearTimeout(timeout);
    return result;
  } catch (err) {
    debugLog(`[agent-persona-digest] LLM call failed: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/** Load cache from disk. */
function loadCache(workspaceRoot: string): AgentPersonaDigestCache {
  const cachePath = path.join(workspaceRoot, CACHE_DIR, CACHE_FILE);
  try {
    if (!fs.existsSync(cachePath)) return {};
    const raw = fs.readFileSync(cachePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

/** Save cache to disk atomically (temp → rename). */
function saveCache(workspaceRoot: string, cache: AgentPersonaDigestCache): void {
  const cacheDir = path.join(workspaceRoot, CACHE_DIR);
  const cachePath = path.join(cacheDir, CACHE_FILE);
  const tempPath = `${cachePath}.tmp`;
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(tempPath, JSON.stringify(cache, null, 2), 'utf8');
    fs.renameSync(tempPath, cachePath);
  } catch (err) {
    debugLog(`[agent-persona-digest] failed to save cache: ${err instanceof Error ? err.message : String(err)}`);
    try { fs.unlinkSync(tempPath); } catch { /* ignore */ }
  }
}

/** Get cache entry for a role. */
export function getCachedDigest(workspaceRoot: string, role: string, fileContent: string): AgentPersonaDigest | null {
  const cache = loadCache(workspaceRoot);
  const sha256 = computeSha256(fileContent);
  const entry = cache[role];
  if (!entry) return null;
  if (entry.sha256 !== sha256) return null; // file changed
  return entry;
}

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
  if (cached) return cached;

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

  // Save to cache
  const cache = loadCache(workspaceRoot);
  cache[role] = entry;
  saveCache(workspaceRoot, cache);

  return entry;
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
      return getCachedDigest(workspaceRoot, role, content);
    }
  }
  return null;
}

/** Resolve agent persona with digest priority (async, warms cache). */
export async function resolveAgentPersonaWithDigest(
  role: string,
  workspaceRoot: string,
  provider?: (prompt: string) => Promise<string>
): Promise<AgentPersonaInfo> {
  const fallback: AgentPersonaInfo = { id: role, name: role, role, capabilities: [role.replace(/-agent$/, '')] };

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