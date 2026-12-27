/**
 * Team-shared Repo Boundary persistence via the existing KB (`mem_search` / `mem_ingest`).
 * Zero project-specific config files and zero local IDE settings:
 *   - First run auto-detects universal signals (gitattributes + bulk-import churn)
 *     and stores a `repo-boundary,auto-detected` entry in the project KB.
 *   - Any team member confirming/overriding in chat writes `repo-boundary,confirmed`,
 *     which takes precedence for the entire team across all IDEs & sessions.
 */
import type { AgentTool } from '@earendil-works/pi-agent-core';
import {
  emptyBoundaryRules,
  mergeBoundaryRules,
  normalizePrefix,
  type RepoBoundaryRules,
} from './repo-boundary-detector.js';

export const REPO_BOUNDARY_TAG = 'repo-boundary';
export const REPO_BOUNDARY_MARKER = 'REPO_BOUNDARY_JSON:';
const CACHE_TTL_MS = 5 * 60 * 1000;

interface CacheEntry { expiresAt: number; rules: RepoBoundaryRules; hasKbEntry: boolean }
const cache = new Map<string, CacheEntry>();

function extractText(result: unknown): string {
  const r = result as { content?: Array<{ type?: string; text?: string }> } | undefined;
  return (r?.content ?? []).filter((c) => c?.type === 'text' && typeof c.text === 'string').map((c) => c.text!).join('\n');
}

function findBridgeTool(bridgeTools: AgentTool[] | undefined, name: string): AgentTool | undefined {
  return (bridgeTools ?? []).find((t) => t.name === name);
}

/** Parse one or more `REPO_BOUNDARY_JSON:{...}` payloads from KB search text. */
export function parseBoundaryFromKbText(text: string): { rules: RepoBoundaryRules; found: boolean } {
  if (!text || !text.includes(REPO_BOUNDARY_MARKER)) {
    return { rules: emptyBoundaryRules('local-detected'), found: false };
  }
  let merged = emptyBoundaryRules('kb-auto');
  let found = false;
  for (const line of text.split(/\r?\n/)) {
    const idx = line.indexOf(REPO_BOUNDARY_MARKER);
    if (idx === -1) continue;
    const rawJson = line.slice(idx + REPO_BOUNDARY_MARKER.length).trim();
    try {
      const parsed = JSON.parse(rawJson) as {
        confirmedActive?: string[];
        confirmedVendored?: string[];
        autoVendored?: string[];
        gitattributesVendored?: string[];
        status?: string;
      };
      found = true;
      const isConfirmed = parsed.status === 'confirmed';
      merged = mergeBoundaryRules(merged, {
        confirmedActive: isConfirmed ? (parsed.confirmedActive ?? []) : [],
        confirmedVendored: isConfirmed ? (parsed.confirmedVendored ?? []) : [],
        autoVendored: parsed.autoVendored ?? [],
        gitattributesVendored: parsed.gitattributesVendored ?? [],
        source: isConfirmed ? 'kb-confirmed' : 'kb-auto',
      });
    } catch {
      // ignore malformed line
    }
  }
  return { rules: merged, found };
}

export function formatBoundaryForKb(
  rules: RepoBoundaryRules,
  status: 'auto-detected' | 'confirmed',
): string {
  const payload = {
    status,
    confirmedActive: rules.confirmedActive.map(normalizePrefix),
    confirmedVendored: rules.confirmedVendored.map(normalizePrefix),
    autoVendored: rules.autoVendored.map(normalizePrefix),
    gitattributesVendored: rules.gitattributesVendored.map(normalizePrefix),
  };
  return [
    `Repository boundary classification (${status}) — shared team knowledge for audit_loc and code refactoring.`,
    `Edit or replace this KB entry to override which directories are active source vs vendored/third-party.`,
    `${REPO_BOUNDARY_MARKER}${JSON.stringify(payload)}`,
  ].join('\n');
}

export async function loadRepoBoundaryFromKb(
  workspaceRoot: string,
  bridgeTools?: AgentTool[],
): Promise<{ rules: RepoBoundaryRules; hasKbEntry: boolean }> {
  const now = Date.now();
  const cached = cache.get(workspaceRoot);
  if (cached && cached.expiresAt > now) {
    return { rules: cached.rules, hasKbEntry: cached.hasKbEntry };
  }
  const searchTool = findBridgeTool(bridgeTools, 'mem_search');
  if (!searchTool) return { rules: emptyBoundaryRules('local-detected'), hasKbEntry: false };
  try {
    const res = await searchTool.execute('repo-boundary-load', {
      query: 'REPO_BOUNDARY_JSON repo-boundary active source vendored',
      detail: true,
      limit: 5,
    });
    const { rules, found } = parseBoundaryFromKbText(extractText(res));
    cache.set(workspaceRoot, { expiresAt: now + CACHE_TTL_MS, rules, hasKbEntry: found });
    return { rules, hasKbEntry: found };
  } catch {
    return { rules: emptyBoundaryRules('local-detected'), hasKbEntry: false };
  }
}

/**
 * Fail-open background ingest of auto-detected boundary hypothesis into KB.
 * Never overwrites an existing KB entry (confirmed or auto-detected).
 */
export async function persistAutoBoundaryToKb(
  workspaceRoot: string,
  rules: RepoBoundaryRules,
  bridgeTools?: AgentTool[],
): Promise<boolean> {
  if (rules.autoVendored.length === 0 && rules.gitattributesVendored.length === 0) return false;
  const ingestTool = findBridgeTool(bridgeTools, 'mem_ingest');
  if (!ingestTool) return false;
  try {
    await ingestTool.execute('repo-boundary-save', {
      content: formatBoundaryForKb(rules, 'auto-detected'),
      type: 'ARCHITECTURE',
      source: 'harness/repo-boundary',
      tags: `${REPO_BOUNDARY_TAG},auto-detected`,
    });
    cache.set(workspaceRoot, { expiresAt: Date.now() + CACHE_TTL_MS, rules: { ...rules, source: 'kb-auto' }, hasKbEntry: true });
    return true;
  } catch {
    return false;
  }
}

export function clearRepoBoundaryCache(workspaceRoot?: string): void {
  if (workspaceRoot) cache.delete(workspaceRoot);
  else cache.clear();
}
