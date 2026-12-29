/**
 * ChatStateManager — filesystem helpers for agents / steering / skills info.
 * Pure fs helpers extracted from ChatStateManager; behavior and log strings
 * are preserved exactly.
 */

import { debugLog } from "../../debug-logger";

import { parseAgentMarkdown } from '../../pi-agent/declarative-agent-spec';

export interface AgentInfo {
  id: string;
  name: string;
  description: string;
  role?: string;
  phase?: string;
  model?: string;
  /** SA4E-391 peer collaboration: structured capability tags (frontmatter
   *  `capabilities: [a, b]` or `capabilities: a, b`) — peers filter on these. */
  capabilities?: string[];
  /** SA4E-391 peer collaboration: free-form "what I do / ask me for …" blurb
   *  (frontmatter `advertise`) peers read to choose the right collaborator. */
  advertise?: string;
  declaredTools?: string[];
  delegation?: boolean;
  accessMode?: 'read-only' | 'write';
  doneCriteria?: string[];
  checks?: string[];
  stopRules?: string[];
  maxLoopAdjustRetries?: number;
  personaBody: string;
}
export interface SkillInfo { id: string; label: string; description: string }

/** Simple YAML frontmatter field extractor — line-by-line, no full YAML parse (F06: safe, no ReDoS). */
function extractYamlField(yaml: string, key: string): string | undefined {
  const pattern = new RegExp(`^${key}\\s*:\\s*(.+)$`, 'm');
  const m = yaml.match(pattern);
  if (!m) return undefined;
  return stripQuotes(m[1].trim());
}

function stripQuotes(value: string): string {
  return value.replace(/^["']|["']$/g, '');
}

/** Truncate a string to a safe max length. */
function truncate(value: string, maxLen: number): string {
  return value.length > maxLen ? value.slice(0, maxLen) : value;
}

/**
 * SA4E-391: parse the `capabilities` frontmatter into a string tag list.
 * Accepts both inline-array (`capabilities: [design, review]`) and
 * comma-list (`capabilities: design, review`) forms. Tags are lowercased,
 * trimmed, de-quoted, de-duplicated and capped (DoS-safe, no full YAML parse).
 */
function parseCapabilitiesField(yaml: string): string[] | undefined {
  const raw = extractYamlField(yaml, 'capabilities');
  if (!raw) return undefined;
  const inner = raw.replace(/^\[|\]$/g, ''); // strip surrounding [ ] if present
  const tags: string[] = [];
  for (const part of inner.split(',')) {
    const tag = stripQuotes(part.trim()).toLowerCase();
    if (tag && !tags.includes(tag)) tags.push(tag);
    if (tags.length >= 20) break; // cap — never let a file balloon the schema
  }
  return tags.length > 0 ? tags : undefined;
}

/** Extract name + description + extended fields from agent frontmatter (v2, backward compatible). */
export function parseAgentFrontmatter(content: string, fallbackId: string): AgentInfo {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  let yaml = '';
  let body = content;
  if (match) {
    yaml = match[1];
    body = content.slice(match[0].length);
  }
  const name = extractYamlField(yaml, 'name') ?? extractYamlField(yaml, 'label') ?? fallbackId;
  const description = truncate(extractYamlField(yaml, 'description') ?? '', 80);
  const role = extractYamlField(yaml, 'role');
  const phase = extractYamlField(yaml, 'phase');
  const model = extractYamlField(yaml, 'model');
  // SA4E-391 peer collaboration: capability tags + a free-form advertise blurb.
  const capabilities = parseCapabilitiesField(yaml);
  const advertise = truncate(extractYamlField(yaml, 'advertise') ?? '', 300) || undefined;
  const personaBody = body.trimStart();
  const decl = parseAgentMarkdown(content);
  return {
    id: fallbackId, name, description, role, phase, model, capabilities, advertise,
    declaredTools: decl.tools ? [...decl.tools] : undefined,
    delegation: decl.delegation,
    accessMode: decl.accessMode,
    doneCriteria: decl.doneCriteria ? [...decl.doneCriteria] : undefined,
    checks: decl.checks ? [...decl.checks] : undefined,
    stopRules: decl.stopRules ? [...decl.stopRules] : undefined,
    maxLoopAdjustRetries: decl.maxLoopAdjustRetries,
    personaBody,
  };
}

/** Read a steering file and decide whether its frontmatter inclusion is auto-injected. */
export function shouldIncludeSteeringFile(fullPath: string, validInclusions: Set<string>): boolean {
  try {
    const fs = require("fs");
    const content: string = fs.readFileSync(fullPath, "utf-8");
    const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!fmMatch) { return false; }
    const inclusionMatch = fmMatch[1].match(/^inclusion\s*:\s*["']?(\w+)["']?\s*$/m);
    if (!inclusionMatch) { return false; }
    return validInclusions.has(inclusionMatch[1].toLowerCase());
  } catch (err) {
    console.debug("[ChatStateManager] shouldIncludeSteeringFile failed: " + (err as Error).message);
    return false;
  }
}

/** List steering .md files under dir (recursively) as base-relative POSIX paths. */
export function getSteeringFilesRecursive(dir: string, baseDir: string): string[] {
  const fs = require("fs");
  const path = require("path");
  const results: string[] = [];
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        results.push(...getSteeringFilesRecursive(fullPath, baseDir));
      } else if (entry.name.endsWith(".md")) {
        results.push(path.relative(baseDir, fullPath).replace(/\\/g, "/"));
      }
    }
  } catch (err) {
    console.debug(`[ChatStateManager] getSteeringFilesRecursive failed (non-fatal): ${(err as Error).message}`);
  }
  return results;
}

/** List agent .md files under dir (recursively) as absolute paths. */
export function getAgentFilesRecursive(dir: string): string[] {
  const fs = require("fs");
  const path = require("path");
  const results: string[] = [];
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        results.push(...getAgentFilesRecursive(fullPath));
      } else if (entry.name.endsWith(".md")) {
        results.push(fullPath);
      }
    }
  } catch (err) {
    console.debug(`[ChatStateManager] getAgentFilesRecursive failed (non-fatal): ${(err as Error).message}`);
  }
  return results;
}

/** Read .code-intel/steering rules (name + file) whose inclusion is auto-injected. */
export function collectSteeringRules(workspaceRoot: string): Array<{ name: string; file: string }> {
  const fs = require("fs");
  const path = require("path");
  const steeringDir = path.join(workspaceRoot, ".code-intel", "steering");
  const rules: Array<{ name: string; file: string }> = [];
  const autoInjectInclusions = new Set(["always", "auto"]);

  if (!fs.existsSync(steeringDir)) { return rules; }

  const files = getSteeringFilesRecursive(steeringDir, steeringDir);
  for (const file of files) {
    if (shouldIncludeSteeringFile(path.join(steeringDir, file), autoInjectInclusions)) {
      const name = path.basename(file, ".md").replace(/-/g, " ");
      rules.push({ name, file });
    }
  }
  return rules;
}

/** Read agent .md files from .code-intel/agents and parse their frontmatter (v2).
 * Fail-safe: invalid/unreadable files are skipped with a diagnostic log; discovery
 * continues with remaining files (BR-04, F06).
 */
export function readAgentInfos(workspaceRoot: string): AgentInfo[] {
  const fs = require("fs");
  const path = require("path");
  const agentsDir = path.join(workspaceRoot, ".code-intel", "agents");
  if (!fs.existsSync(agentsDir)) { return []; }

  const agents: AgentInfo[] = [];
  const files = fs.readdirSync(agentsDir).filter((f: string) => f.endsWith(".md"));

  for (const file of files) {
    const id = path.basename(file, ".md");
    const filePath = path.join(agentsDir, file);
    let content: string;
    try {
      content = fs.readFileSync(filePath, "utf-8");
    } catch (err) {
      console.debug(`[ChatStateManager] readAgentInfos: cannot read ${filePath}: ${(err as Error).message}`);
      continue;
    }
    try {
      const meta = parseAgentFrontmatter(content, id);
      agents.push({ ...meta, id });
    } catch (err) {
      console.debug(`[ChatStateManager] readAgentInfos: parse failed for ${filePath}, skipping: ${(err as Error).message}`);
    }
  }
  return agents;
}

/** Read one skill's description from its SKILL.md (empty when absent/unparsable). */
function readSkillDescription(skillFile: string): string {
  const fs = require("fs");
  if (!fs.existsSync(skillFile)) { return ""; }
  const content = fs.readFileSync(skillFile, "utf-8");
  const m = content.match(/description:\s*["']([^"']+)["']/);
  return m ? m[1] : "";
}

/** Read skill descriptions from .code-intel/skills/<id>/SKILL.md. */
export function readSkillInfos(workspaceRoot: string): SkillInfo[] {
  const fs = require("fs");
  const path = require("path");
  const skillsDir = path.join(workspaceRoot, ".code-intel", "skills");
  if (!fs.existsSync(skillsDir)) {
    debugLog("[ChatStateManager] skills dir not found: " + skillsDir);
    return [];
  }
  const skills: SkillInfo[] = [];
  const entries = fs.readdirSync(skillsDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const skillId = entry.name;
    const description = readSkillDescription(path.join(skillsDir, skillId, "SKILL.md"));
    skills.push({ id: skillId, label: skillId, description });
  }
  return skills;
}
