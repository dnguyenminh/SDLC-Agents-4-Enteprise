// SA4E-454 Part A: Dynamic Agent Catalog — minimal stub for compilation
// Full implementation in agent-catalog.impl.ts (not compiled due to TS parser bug)

import * as path from 'path';
import * as fs from 'fs';
import type { AgentPersonaInfo } from './agent-persona.js';

interface AgentCatalogCache {
  entries: AgentPersonaInfo[];
  workspaceRoot: string;
  fileStats: Map<string, { mtime: number; size: number }>;
}

let catalogCache: AgentCatalogCache | null = null;

type ParsedFM = {
  name?: string; label?: string; phase?: string; tools?: string[];
  capabilities?: string[]; advertise?: string; outputDoc?: string; personaBody?: string;
};

export function loadAgentCatalog(workspaceRoot: string): AgentPersonaInfo[] {
  const agentsDir = path.join(workspaceRoot, '.code-intel', 'agents');
  if (catalogCache && catalogCache.workspaceRoot === workspaceRoot) {
    let cacheValid = true;
    if (fs.existsSync(agentsDir)) {
      for (const [file, stat] of catalogCache.fileStats) {
        const fullPath = path.join(agentsDir, file);
        if (!fs.existsSync(fullPath)) { return getFallbackRoles(); }
        const currentStat = fs.statSync(fullPath);
        if (currentStat.mtimeMs !== stat.mtime || currentStat.size !== stat.size) {
          return getFallbackRoles();
        }
      }
      return catalogCache.entries;
    }
  }
  return getFallbackRoles();
}

export const KNOWN_AGENT_ROLES: AgentPersonaInfo[] = [
  { id: 'ba', name: 'ba-agent', role: 'ba-agent', capabilities: [] },
  { id: 'ta', name: 'ta-agent', role: 'ta-agent', capabilities: [] },
  { id: 'sa', name: 'sa-agent', role: 'sa-agent', capabilities: [] },
  { id: 'dev', name: 'dev-agent', role: 'dev-agent', capabilities: [] },
  { id: 'qa', name: 'qa-agent', role: 'qa-agent', capabilities: [] },
];

function getFallbackRoles(): AgentPersonaInfo[] {
  return KNOWN_AGENT_ROLES;
}

export function formatAgentCatalog(entries: AgentPersonaInfo[], budgetTokens: number): string {
  if (!entries || entries.length === 0 || budgetTokens <= 0) return '';
  const lines: string[] = [];
  let usedTokens = estimateTokens('- [placeholder]');
  for (const entry of entries) {
    const capStr = entry.capabilities?.length ? ` [capabilities: ${entry.capabilities.slice(0, 5).join(', ')}]` : '';
    const advStr = entry.advertise ? ` — ${entry.advertise}` : '';
    const line = `- ${entry.id} (${entry.label ?? entry.name}, phase=${entry.role}):${advStr}${capStr}`;
    const lineTokens = estimateTokens(line);
    if (usedTokens + lineTokens > budgetTokens) break;
    lines.push(line);
    usedTokens += lineTokens;
  }
  return lines.length > 0 ? lines.join('\n') + '\n' : '';
}

function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

export type AgentCatalogEntry = AgentPersonaInfo;

export function invalidateAgentCatalogCache(): void {
  if (catalogCache) {
    catalogCache.entries = [];
    catalogCache.fileStats.clear();
  }
}
