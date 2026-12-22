// SA4E-454 Part A: Dynamic Agent Catalog
// Reads agent definitions from workspace directory, falls back to known roles.

import * as path from 'path';
import * as fs from 'fs';
import type { AgentPersonaInfo } from './agent-persona.js';

/**
 * Load agent catalog from workspace directory.
 * Looks in .code-intel/agents/, .agents/agents/, or agents/ (Group C convention).
 * Falls back to KNOWN_AGENT_ROLES if no files found.
 */
export function loadAgentCatalog(workspaceRoot: string): AgentPersonaInfo[] {
  const possibleRoots = [
    path.join(workspaceRoot, '.code-intel', 'agents'),
    path.join(workspaceRoot, '.agents', 'agents'),
    path.join(workspaceRoot, 'agents'),
  ];

  const entries: AgentPersonaInfo[] = [];

  for (const root of possibleRoots) {
    try {
      if (!fs.existsSync(root)) continue;

      const files = fs.readdirSync(root).filter(f => f.endsWith('.md') || f.endsWith('.ts'));

      for (const file of files) {
        try {
          const content = fs.readFileSync(path.join(root, file), 'utf8');
          const label = extractLabel(content);
          const role = extractRole(content);
          if (label) {
            entries.push({
              id: file.replace(/\.[^./]*$/, ''),
              name: label,
              role: role || 'agent',
              capabilities: [],
            });
          }
        } catch { /* skip unreadable files */ }
      }
    } catch { /* skip root access errors */ }
  }

  if (entries.length === 0) {
    return KNOWN_AGENT_ROLES.map(r => ({ ...r }));
  }

  return entries;
}

/** Extract human-readable label from agent file content. */
function extractLabel(content: string): string | undefined {
  const m = content.match(/^label:\s*["']?([^"'\r\n]+)["']?/m);
  if (m) return m[1].trim();

  const lines = content.split('\n').filter(l => l.trim());
  if (lines.length > 0) {
    const clean = lines[0].replace(/^---[\s\S]*?---/, '').replace(/^#+\s*/, '');
    if (clean && clean.length > 0 && clean.length <= 40) return clean;
  }
  return undefined;
}

/** Extract role name from agent file content. */
function extractRole(content: string): string | undefined {
  const m = content.match(/^role:\s*["']?([^"'\r\n]+)["']?/m);
  if (m) return m[1].trim();

  const lower = content.toLowerCase();
  if (lower.includes('ba') || lower.includes('business')) return 'ba-agent';
  if (lower.includes('ta') || lower.includes('api') || lower.includes('spec')) return 'ta-agent';
  if (lower.includes('sa') || lower.includes('arch') || lower.includes('design')) return 'sa-agent';
  if (lower.includes('dev') || lower.includes('code')) return 'dev-agent';
  if (lower.includes('qa') || lower.includes('test') || lower.includes('verify')) return 'qa-agent';
  if (lower.includes('devops') || lower.includes('ci') || lower.includes('deploy')) return 'devops-agent';
  if (lower.includes('ui') || lower.includes('wireframe') || lower.includes('ux')) return 'ui-agent';
  return undefined;
}

/** Format catalog entries within token budget. */
export function formatAgentCatalog(entries: AgentPersonaInfo[], budgetTokens: number): string {
  if (!entries || entries.length === 0 || budgetTokens <= 0) return '';

  const lines: string[] = [];
  let usedTokens = estimateTokens('- [placeholder]');

  for (const entry of entries) {
    const desc = entry.capabilities && entry.capabilities.length > 0
      ? entry.capabilities.slice(0, 3).join(', ')
      : entry.name;
    const line = `- ${entry.name}: ${desc}`;
    const lineTokens = estimateTokens(line);
    if (usedTokens + lineTokens > budgetTokens) break;
    lines.push(line);
    usedTokens += lineTokens;
  }

  return lines.length > 0 ? lines.join('\n') + '\n' : '';
}

/** Estimate tokens using 4:1 char:token ratio. */
function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

/** Fallback catalog when workspace has no agent files. */
export const KNOWN_AGENT_ROLES: AgentPersonaInfo[] = [
  { id: 'ba', name: 'ba-agent', role: 'ba-agent', capabilities: [] },
  { id: 'ta', name: 'ta-agent', role: 'ta-agent', capabilities: [] },
  { id: 'sa', name: 'sa-agent', role: 'sa-agent', capabilities: [] },
  { id: 'dev', name: 'dev-agent', role: 'dev-agent', capabilities: [] },
  { id: 'qa', name: 'qa-agent', role: 'qa-agent', capabilities: [] },
];

/** Type alias used in strategy-decider-prompt.ts */
export type AgentCatalogEntry = AgentPersonaInfo;
