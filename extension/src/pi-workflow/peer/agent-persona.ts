/**
 * Agent persona resolution (extracted from tab-tools.ts, Group C): reads an agent definition file and returns
 * its identity, capabilities and persona body. Also exposes `label` / `outputDoc` for responsibility profiles.
 *
 * SA4E-445 fix #4: added async `resolveAgentPersonaWithDigest` that uses SHA-256
 * cached LLM digest for the persona body (0 token on cache hit).
 */
import * as fs from 'node:fs';
import { parseAgentMarkdown } from '../../pi-agent/declarative-agent-spec.js';
import * as path from 'node:path';
import { debugLog } from '../../debug-logger.js';

export interface AgentPersonaInfo {
  id: string;
  name: string;
  role: string;
  capabilities: string[];
  advertise?: string;
  model?: string;
  /** Group C: human label from the agent file (absent for security/sm/ui). */
  label?: string;
  /** Group C: primary output document name from the agent file (absent for security/sm/ui). */
  outputDoc?: string;
  /** SA4E-445 item 1: markdown body after the YAML frontmatter (the specialty system prompt). */
  personaBody?: string;
  declaredTools?: string[];
  delegation?: boolean;
  accessMode?: 'read-only' | 'write';
  doneCriteria?: string[];
  checks?: string[];
  stopRules?: string[];
  maxLoopAdjustRetries?: number;
}

/** SA4E-445 item 1: the markdown body AFTER the YAML frontmatter (persona). */
export function extractPersonaBody(content: string): string {
  const normalized = content.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---')) return normalized.trim();
  const end = normalized.indexOf('\n---', 3);
  if (end === -1) return normalized.trim();
  const after = normalized.indexOf('\n', end + 1);
  return (after === -1 ? '' : normalized.slice(after + 1)).trim();
}

/** First captured value of a `key: value` frontmatter line, quotes stripped. */
function frontLine(content: string, key: string): string | undefined {
  const m = content.match(new RegExp(`^${key}:\\s*["']?([^"'\\r\\n]+)["']?`, 'm'));
  return m ? m[1].trim() : undefined;
}

function parseCapabilities(content: string, role: string): string[] {
  const capMatch = content.match(/^capabilities:\s*\[?([^\]\r\n]+)\]?/m);
  if (!capMatch) return [role.replace(/-agent$/, '')];
  return capMatch[1].split(',').map((c) => c.replace(/['"]/g, '').trim().toLowerCase()).filter(Boolean);
}

export function parsePersonaFromContent(role: string, content: string): AgentPersonaInfo {
  const decl = parseAgentMarkdown(content);
  return {
    id: role,
    name: frontLine(content, 'name') ?? role,
    role: frontLine(content, 'role') ?? role,
    capabilities: parseCapabilities(content, role),
    advertise: frontLine(content, 'advertise'),
    model: frontLine(content, 'model'),
    label: frontLine(content, 'label'),
    outputDoc: frontLine(content, 'outputDoc'),
    personaBody: extractPersonaBody(content) || undefined,
    declaredTools: decl.tools ? [...decl.tools] : undefined,
    delegation: decl.delegation,
    accessMode: decl.accessMode,
    doneCriteria: decl.doneCriteria ? [...decl.doneCriteria] : undefined,
    checks: decl.checks ? [...decl.checks] : undefined,
    stopRules: decl.stopRules ? [...decl.stopRules] : undefined,
    maxLoopAdjustRetries: decl.maxLoopAdjustRetries,
  };
}

/** Candidate agent files in resolution order (`.code-intel`, `.kiro`, `.agents`). */
export function agentFileCandidates(workspaceRoot: string, role: string): string[] {
  return [
    path.join(workspaceRoot, '.code-intel', 'agents', `${role}.md`),
    path.join(workspaceRoot, '.kiro', 'agents', `${role}.md`),
    path.join(workspaceRoot, '.agents', 'agents', role, 'agent.md'),
  ];
}

/** First existing agent file for `role`, or undefined. */
export function findAgentFile(workspaceRoot: string, role: string): string | undefined {
  return agentFileCandidates(workspaceRoot, role).find((f) => fs.existsSync(f));
}

/**
 * SA4E-445 U5 — a role the model INVENTED (`security-audit`, `sec-review`)
 * maps to the real agent definition.
 *
 * UAT 2026-11-28 (msg[165]): `peer_spawn_parallel` spawned four workers with
 * `role: "security-audit"`. There is no `.agents/agents/security-audit/`
 * directory, so `resolveAgentPersona` returned an EMPTY fallback and all four
 * workers ran without the security-agent specialty prompt.
 */
const ROLE_ALIASES: ReadonlyArray<readonly [RegExp, string]> = [
  // `devops` MUST be matched before `dev` (`^dev` would swallow it).
  [/^devops|deploy|ci|infra/i, 'devops-agent'],
  [/^sec|audit|pentest|vuln/i, 'security-agent'],
  [/^qa|test|verify/i, 'qa-agent'],
  [/^dev|code|impl|fix/i, 'dev-agent'],
  [/^sa|arch|design/i, 'sa-agent'],
  [/^ta\b|tech/i, 'ta-agent'],
  [/^ba\b|req/i, 'ba-agent'],
  [/^ui|ux/i, 'ui-agent'],
];

/** Normalise a free-form role into a REAL agent id (unchanged when unknown). */
export function normalizeRoleAlias(role: string): string {
  const key = (role ?? '').trim();
  const hit = ROLE_ALIASES.find(([re]) => re.test(key));
  return hit ? hit[1] : key;
}

/** The agent file of a role: the role itself first, then its normalised alias. */
function personaFileOf(workspaceRoot: string, role: string): { file: string; role: string } | undefined {
  const direct = findAgentFile(workspaceRoot, role);
  if (direct) return { file: direct, role };
  const alias = normalizeRoleAlias(role);
  if (!alias || alias === role) return undefined;
  const file = findAgentFile(workspaceRoot, alias);
  return file ? { file, role: alias } : undefined;
}

export function resolveAgentPersona(role: string, workspaceRoot?: string): AgentPersonaInfo {
  const fallback = { id: role, name: role, role, capabilities: [role.replace(/-agent$/, '')] };
  if (!workspaceRoot) return fallback;
  try {
    const hit = personaFileOf(workspaceRoot, role);
    if (hit) return parsePersonaFromContent(hit.role, fs.readFileSync(hit.file, 'utf8'));
  } catch (err) {
    debugLog(`[agent-persona] ${role}: could not read agent file (${(err as { code?: string }).code ?? 'error'}); using fallback`);
  }
  return fallback;
}

/**
 * SA4E-445 fix #4 — async resolution with SHA-256 cached LLM digest.
 *
 * On cache hit: returns persona with LLM digest as personaBody (0 token LLM).
 * On cache miss: calls LLM ONCE to generate digest, caches it, returns it.
 * Fail-open: returns sync resolution result if LLM unavailable/error.
 */
export async function resolveAgentPersonaWithDigest(
  role: string,
  workspaceRoot: string,
  provider?: (prompt: string) => Promise<string>
): Promise<AgentPersonaInfo> {
  const { resolveAgentPersonaWithDigest: impl } = await import('./agent-persona-digest.js');
  return impl(role, workspaceRoot, provider);
}
