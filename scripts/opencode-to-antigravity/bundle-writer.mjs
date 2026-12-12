import fs from 'fs';
import path from 'path';

export function buildMcpConfig(opencodeConfig) {
  const mcpServers = {};
  const source = opencodeConfig?.mcp || opencodeConfig?.mcpServers || {};
  for (const [name, cfg] of Object.entries(source)) {
    if (!cfg || typeof cfg !== 'object') continue;
    const entry = {};
    if (cfg.url) entry.url = cfg.url;
    if (cfg.headers) entry.headers = cfg.headers;
    if (cfg.command) entry.command = cfg.command;
    if (cfg.args) entry.args = cfg.args;
    if (cfg.env) entry.env = cfg.env;
    if (cfg.cwd) entry.cwd = cfg.cwd;
    if (Object.keys(entry).length > 0) mcpServers[name] = entry;
  }
  return { mcpServers };
}

export function buildPluginManifest(pluginName) {
  return {
    name: pluginName,
    displayName: 'SDLC Agents 4 Enterprise',
    version: '1.0.0',
    description:
      'Multi-agent SDLC pipeline (SM, BA, TA, SA, QA, DEV, DevOps, UI, Security) with SDLC skills and code-intel MCP integration, converted from OpenCode.',
    suggestedPrompts: [
      'Use sm-agent to check status and resume the SDLC pipeline for a Jira ticket',
      'Use sm-agent to create BRD, FSD, and TDD for a new Jira ticket',
      'Use security-agent to audit recent changes for OWASP Top 10 vulnerabilities',
    ],
  };
}

export function buildPluginReadme(pluginName, agentNames, skillCount, mcpNames) {
  return [
    `# ${pluginName} — SDLC Agents 4 Enterprise (Antigravity Plugin)`,
    '',
    'Converted automatically from OpenCode (`.opencode/agents/`, `.opencode/skills/`, `opencode.json`).',
    '',
    '## Included Components',
    '',
    `- **Agents (${agentNames.length})**: ${agentNames.map((a) => `\`${a}\``).join(', ')}`,
    `- **Skills (${skillCount})**: SDLC phase workflows, quality gates, diagrams, Jira, and architecture patterns`,
    `- **MCP Servers (${mcpNames.length})**: ${mcpNames.map((m) => `\`${m}\``).join(', ') || 'none'}`,
    '',
    '## Re-sync from OpenCode',
    '',
    '```bash',
    'node scripts/convert-opencode-to-antigravity.mjs',
    '```',
    '',
  ].join('\n');
}

function ensureSkillFrontmatter(skillName, raw) {
  const normalized = raw.replace(/\r\n/g, '\n');
  if (normalized.startsWith('---\n')) {
    const endIdx = normalized.indexOf('\n---\n', 4);
    if (endIdx !== -1) {
      const fm = normalized.slice(4, endIdx);
      const hasName = /^name:\s*\S+/m.test(fm);
      const hasDesc = /^description:\s*\S+/m.test(fm);
      if (hasName && hasDesc) return normalized;
      const patched = [
        hasName ? null : `name: ${skillName}`,
        hasDesc ? null : `description: ${skillName} skill`,
        fm,
      ].filter(Boolean).join('\n');
      return `---\n${patched}\n---\n${normalized.slice(endIdx + 5)}`;
    }
  }
  return `---\nname: ${skillName}\ndescription: ${skillName} SDLC skill\n---\n\n${normalized}`;
}

function copyDirRecursive(srcDir, dstDir, skillName) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, dstPath, skillName);
    } else if (entry.name === 'SKILL.md') {
      const raw = fs.readFileSync(srcPath, 'utf8');
      fs.writeFileSync(dstPath, ensureSkillFrontmatter(skillName, raw), 'utf8');
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

export function copySkills(srcSkillsDir, dstSkillsDir, dryRun) {
  if (!fs.existsSync(srcSkillsDir)) return [];
  const copied = [];
  for (const entry of fs.readdirSync(srcSkillsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const skillFile = path.join(srcSkillsDir, entry.name, 'SKILL.md');
    if (!fs.existsSync(skillFile)) continue;
    copied.push(entry.name);
    if (!dryRun) {
      copyDirRecursive(
        path.join(srcSkillsDir, entry.name),
        path.join(dstSkillsDir, entry.name),
        entry.name,
      );
    }
  }
  return copied;
}

export function writeJson(filePath, obj, dryRun) {
  if (dryRun) return;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(obj, null, 2)}\n`, 'utf8');
}
