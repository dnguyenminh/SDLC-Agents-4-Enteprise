/**
 * SA4E-454 Part A — Dynamic Agent Catalog.
 * Reads all `.code-intel/agents/*.md` definitions using the real Kiro YAML
 * frontmatter (`name`, `label`, `phase`, `capabilities`, `advertise`) with
 * mtime/size caching and safe fallback to KNOWN_AGENT_ROLES.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parsePersonaFromContent, type AgentPersonaInfo } from './agent-persona.js';
import { debugLog } from '../../debug-logger.js';

export type AgentCatalogEntry = AgentPersonaInfo & { phase?: string };

interface FileStatEntry {
  mtime: number;
  size: number;
}

interface AgentCatalogCache {
  workspaceRoot: string;
  entries: AgentCatalogEntry[];
  fileStats: Map<string, FileStatEntry>;
}

let catalogCache: AgentCatalogCache | null = null;

/** Fallback roles when no `.code-intel/agents/*.md` directory is available. */
export const KNOWN_AGENT_ROLES: AgentCatalogEntry[] = [
  { id: 'ba-agent', name: 'ba-agent', role: 'ba-agent', label: 'Business Analyst', capabilities: ['requirements', 'brd', 'fsd'] },
  { id: 'ta-agent', name: 'ta-agent', role: 'ta-agent', label: 'Technical Architect', capabilities: ['api', 'spec', 'fsd'] },
  { id: 'sa-agent', name: 'sa-agent', role: 'sa-agent', label: 'Solution Architect', capabilities: ['architecture', 'design', 'tdd'] },
  { id: 'dev-agent', name: 'dev-agent', role: 'dev-agent', label: 'Developer', capabilities: ['implementation', 'coding', 'bugfix'] },
  { id: 'qa-agent', name: 'qa-agent', role: 'qa-agent', label: 'QA Engineer', capabilities: ['testing', 'verification', 'review'] },
  { id: 'security-agent', name: 'security-agent', role: 'security-agent', label: 'Security Reviewer', capabilities: ['security', 'owasp', 'audit'] },
  { id: 'devops-agent', name: 'devops-agent', role: 'devops-agent', label: 'DevOps Engineer', capabilities: ['devops', 'cicd', 'deploy'] },
  { id: 'ui-agent', name: 'ui-agent', role: 'ui-agent', label: 'UI/UX Designer', capabilities: ['ui', 'ux', 'wireframe'] },
  { id: 'sm-agent', name: 'sm-agent', role: 'sm-agent', label: 'Scrum Master', capabilities: ['orchestration', 'pipeline', 'coordination'] },
];

/** Candidate agent directories in priority order (`.code-intel` first). */
function catalogDirOf(workspaceRoot: string): string | undefined {
  const candidates = [
    path.join(workspaceRoot, '.code-intel', 'agents'),
    path.join(workspaceRoot, '.agents', 'agents'),
    path.join(workspaceRoot, 'agents'),
  ];
  return candidates.find((d) => fs.existsSync(d));
}

/** Check whether the cached directory snapshot still matches disk. */
function isCacheValid(dir: string, cache: AgentCatalogCache): boolean {
  let files: string[];
  try {
    files = listAgentFiles(dir);
  } catch {
    return false;
  }
  if (files.length !== cache.fileStats.size) return false;
  for (const rel of files) {
    const prev = cache.fileStats.get(rel);
    if (!prev) return false;
    try {
      const st = fs.statSync(path.join(dir, rel));
      if (st.mtimeMs !== prev.mtime || st.size !== prev.size) return false;
    } catch {
      return false;
    }
  }
  return true;
}

/** List .md agent files (flat *.md or nested dir/agent.md). */
function listAgentFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.md')) {
      out.push(entry.name);
    } else if (entry.isDirectory()) {
      const nested = path.join(dir, entry.name, 'agent.md');
      if (fs.existsSync(nested)) out.push(path.join(entry.name, 'agent.md'));
    }
  }
  return out.sort();
}

/** Extract frontmatter block normalized to LF, or empty string when absent. */
function extractFrontmatter(content: string): string {
  const norm = content.replace(/\r\n/g, '\n');
  if (!norm.startsWith('---')) return '';
  const end = norm.indexOf('\n---', 3);
  return end === -1 ? '' : norm.slice(3, end);
}

/** Extract a quoted/single-line/folded frontmatter field (`advertise` or `description`). */
function extractTextField(fm: string, key: string): string | undefined {
  const re = new RegExp(`^${key}:\\s*(.*)$`, 'm');
  const m = fm.match(re);
  if (!m) return undefined;
  const raw = m[1].trim();
  if (!raw || raw === '>' || raw === '|') {
    const lines = fm.slice((m.index ?? 0) + m[0].length).split('\n');
    const collected: string[] = [];
    for (const line of lines.slice(1)) {
      if (!/^\s+/.test(line)) break;
      collected.push(line.trim());
    }
    return collected.join(' ').trim() || undefined;
  }
  return raw.replace(/^["']|["']$/g, '').trim() || undefined;
}

/** Parse one agent markdown file into a catalog entry (never throws). */
function parseCatalogEntry(rel: string, content: string): AgentCatalogEntry {
  const fallbackId = path.basename(rel) === 'agent.md'
    ? path.basename(path.dirname(rel))
    : rel.replace(/\.md$/i, '');
  const base = parsePersonaFromContent(fallbackId, content);
  const fm = extractFrontmatter(content);
  const phase = extractTextField(fm, 'phase');
  const advertise = extractTextField(fm, 'advertise') ?? extractTextField(fm, 'description') ?? base.advertise;
  const id = base.name || fallbackId;
  return { ...base, id, name: base.name || fallbackId, role: base.role || id, phase, advertise };
}

/** Load all agent definitions from workspace (cached by mtime/size, fail-open). */
export function loadAgentCatalog(workspaceRoot: string): AgentCatalogEntry[] {
  if (!workspaceRoot) return [...KNOWN_AGENT_ROLES];
  const dir = catalogDirOf(workspaceRoot);
  if (!dir) return [...KNOWN_AGENT_ROLES];
  if (catalogCache && catalogCache.workspaceRoot === workspaceRoot && isCacheValid(dir, catalogCache)) {
    return catalogCache.entries;
  }
  const entries: AgentCatalogEntry[] = [];
  const fileStats = new Map<string, FileStatEntry>();
  try {
    for (const rel of listAgentFiles(dir)) {
      try {
        const full = path.join(dir, rel);
        const st = fs.statSync(full);
        const content = fs.readFileSync(full, 'utf8');
        entries.push(parseCatalogEntry(rel, content));
        fileStats.set(rel, { mtime: st.mtimeMs, size: st.size });
      } catch (err) {
        debugLog(`[AgentCatalog] skipped ${rel}: ${(err as Error)?.message ?? err}`);
      }
    }
  } catch (err) {
    debugLog(`[AgentCatalog] failed to read ${dir}: ${(err as Error)?.message ?? err}`);
    return [...KNOWN_AGENT_ROLES];
  }
  if (entries.length === 0) return [...KNOWN_AGENT_ROLES];
  catalogCache = { workspaceRoot, entries, fileStats };
  return entries;
}

/** Format catalog entries cleanly within an accumulated token budget. */
export function formatAgentCatalog(entries: AgentCatalogEntry[], budgetTokens: number): string {
  if (!entries || entries.length === 0 || budgetTokens <= 0) return '';
  const lines: string[] = [];
  let usedTokens = 0;
  for (const entry of entries) {
    const phase = entry.phase ?? entry.role;
    const capStr = entry.capabilities?.length ? ` [capabilities: ${entry.capabilities.slice(0, 6).join(', ')}]` : '';
    const advStr = entry.advertise ? ` — ${entry.advertise}` : '';
    const line = `- ${entry.id} (${entry.label ?? entry.name}, phase=${phase}):${advStr}${capStr}`;
    const lineTokens = estimateTokens(`${line}\n`);
    if (usedTokens + lineTokens > budgetTokens) break;
    lines.push(line);
    usedTokens += lineTokens;
  }
  return lines.length > 0 ? `${lines.join('\n')}\n` : '';
}

/** Estimate tokens using 4:1 char:token ratio. */
function estimateTokens(text: string): number {
  return text ? Math.ceil(text.length / 4) : 0;
}

/** Invalidate cached catalog (called by the `.code-intel/agents` watcher). */
export function invalidateAgentCatalogCache(): void {
  catalogCache = null;
}
