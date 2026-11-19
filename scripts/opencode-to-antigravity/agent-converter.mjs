const ROLE_MAP = {
  'sm-agent': 'Scrum Master Coordinator',
  'ba-agent': 'Business Analyst',
  'ta-agent': 'Technical Architect',
  'sa-agent': 'Solution Architect',
  'qa-agent': 'QA Engineer',
  'dev-agent': 'Software Developer',
  'devops-agent': 'DevOps Engineer',
  'ui-agent': 'UI/UX Designer',
  'security-agent': 'Security Auditor',
};

const BASE_TOOLS = [
  'read_file',
  'edit_file',
  'write_file',
  'run_command',
  'manage_task',
  'search_web',
];

const ANTIGRAVITY_TOOL_USAGE_SECTION = `## 🛠️ Tool Usage (Antigravity)

Antigravity built-in tools are called directly by name:

| Need | Tool |
|---|---|
| Read files | \`read_file\` |
| Create or overwrite files | \`write_file\` |
| Edit files | \`edit_file\` |
| Run shell commands (find, grep, git, build, test) | \`run_command\` + \`manage_task\` |
| Delegate to another agent | \`invoke_subagent\` (+ \`send_message\`, \`manage_subagents\`) |
| Ask user structured questions | \`ask_question\` |
| Search the web | \`search_web\` |
| Load a skill | Read the skill's \`SKILL.md\` via \`read_file\` (skills are auto-discovered in \`<skills>\`) |

### MCP tools

The code-intelligence MCP server is configured via \`mcp_config.json\` (bundled in this plugin or in \`~/.gemini/config/mcp_config.json\`). Use the exact MCP tool names exposed in your current session; never invent a server prefix.

Core capabilities: \`mem_search\`, \`mem_ingest\`, \`mem_ingest_file\`, \`mem_get\`, \`code_search\`, \`get_curated_context\`, \`stream_write_file\`, \`embed_image\`, \`drawio_auto_layout\`, \`drawio_export_png\`, \`orchestration_status\`, \`agent_log\`, \`find_tools\`, \`execute_dynamic_tool\`.

Nested tools (Jira, DOCX/XLSX export, draw.io CLI, database, browser) use the 2-step pattern:

1. Call \`find_tools\` with a semantic query.
2. Call \`execute_dynamic_tool\` with \`toolName\` and an \`arguments\` object (\`arguments\` MUST be an object, never a JSON string).

If native MCP tools are unavailable in a subagent session, use the HTTP JSON-RPC fallback documented in the \`mcp-fallback-http\` skill.

### Skill Loading
Antigravity auto-discovers skills from this plugin and workspace in \`<skills>\`. Read the matching \`SKILL.md\` with \`read_file\` before starting work on a phase or specialized workflow.`;

const ANTIGRAVITY_MCP_FOOTER = `## 🔌 MCP Dynamic Tools

Khi cần năng lực chuyên biệt (semantic search, drawio export, memory, doc export...) mà tool tĩnh không đáp ứng, dùng MCP server \`code-intel\` đã cấu hình trong \`mcp_config.json\`:
1. Gọi \`find_tools\` để khám phá tên tool chính xác.
2. Gọi \`execute_dynamic_tool\` với \`toolName\` + \`arguments\` object (KHÔNG truyền JSON string).
Nếu MCP native không khả dụng trong phiên subagent, dùng fallback HTTP theo skill \`mcp-fallback-http\`. Chi tiết xem thêm \`AGENTS.md\` (Dynamic Tools) hoặc skill \`mcp-tools-reference\`.`;

export function parseFrontmatter(raw) {
  const normalized = raw.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return { meta: {}, body: normalized };
  }
  const endIdx = normalized.indexOf('\n---\n', 4);
  if (endIdx === -1) return { meta: {}, body: normalized };
  const fmText = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 5);
  return { meta: parseSimpleYaml(fmText), body };
}

function parseSimpleYaml(text) {
  const meta = { permission: {} };
  let inPermission = false;
  for (const line of text.split('\n')) {
    if (/^permission:\s*$/.test(line)) {
      inPermission = true;
      continue;
    }
    if (inPermission && /^\s+\S/.test(line)) {
      const m = line.trim().match(/^([^:]+):\s*(.+)$/);
      if (m) meta.permission[m[1].trim()] = m[2].trim();
      continue;
    }
    inPermission = false;
    const m = line.match(/^([^:]+):\s*(.+)$/);
    if (m) meta[m[1].trim()] = m[2].trim().replace(/^['"]|['"]$/g, '');
  }
  return meta;
}

function resolveTools(agentName, fmPerm, opencodeAgentCfg) {
  const tools = [...BASE_TOOLS];
  const cfgPerm = opencodeAgentCfg?.permission || {};
  const allowTask = fmPerm.task === 'allow' || cfgPerm.task === 'allow';
  if (allowTask) {
    tools.push('invoke_subagent', 'send_message', 'manage_subagents');
  }
  if (fmPerm.question === 'allow' || agentName === 'sm-agent') {
    tools.push('ask_question');
  }
  return tools;
}

function buildFrontmatter(agentName, meta, opencodeAgentCfg) {
  const description = meta.description || `${agentName} SDLC agent`;
  const isMain = meta.mode === 'all' || meta.mode === 'primary';
  const tools = resolveTools(agentName, meta.permission || {}, opencodeAgentCfg);
  const safeDesc = description.includes(':') ? `"${description.replace(/"/g, '\\"')}"` : description;
  return [
    '---',
    `name: ${agentName}`,
    `description: ${safeDesc}`,
    'subagent: true',
    `mainAgent: ${isMain}`,
    `tools: [${tools.join(', ')}]`,
    '---',
  ].join('\n');
}

function replaceToolUsageSection(body) {
  const pattern = /## 🛠️ Tool Usage \(OpenCode\)[\s\S]*?(?=\n---\n)/;
  if (!pattern.test(body)) return body;
  return body.replace(pattern, ANTIGRAVITY_TOOL_USAGE_SECTION);
}

function replaceMcpFooter(body) {
  const pattern = /## 🔌 MCP Dynamic Tools[\s\S]*?(?=\n---(?:\n|$))/;
  if (!pattern.test(body)) return body;
  return body.replace(pattern, ANTIGRAVITY_MCP_FOOTER);
}

function convertTaskCalls(body) {
  let out = body
    .replace(/via the Task tool \(task\(\.\.\.\)\)/g, 'via `invoke_subagent`')
    .replace(/### If Task tool is unavailable or fails:/g, '### If `invoke_subagent` is unavailable or fails:')
    .replace(/use the Task tool to invoke/g, 'use `invoke_subagent` to invoke');

  out = out.replace(
    /(\btask\(\s*\n)(\s*)subagent_type:\s*"([^"]+)",\s*\n(\s*)prompt:/g,
    (_, _open, indent, agent, pIndent) => {
      const role = ROLE_MAP[agent] || agent;
      return `invoke_subagent(\n${indent}TypeName: "${agent}",\n${indent}Role: "${role}",\n${pIndent}Prompt:`;
    },
  );
  return out;
}

function convertSkillAndPathRefs(body) {
  return body
    .replace(/Cac skill du an \(quy trinh SDLC\) - goi qua skill\(name: '<slug>'\) khi lien quan:/g,
      'Các skill dự án (quy trình SDLC) — đọc `SKILL.md` tương ứng qua `read_file` khi liên quan:')
    .replace(/`skill\(name:\s*"([^"]+)"\)`/g, 'read skill `$1` (`SKILL.md`)')
    .replace(/skill\(name:\s*"([^"]+)"\)/g, 'read skill `$1` (`SKILL.md`)')
    .replace(/`\.opencode\/rules\/sdlc\/drawio\.md`/g, 'the `drawio` / `drawio-diagrams` skill (`SKILL.md`)')
    .replace(/`\.opencode\/rules\/code-intel-dynamic-tools\.md`/g, '`AGENTS.md` (Dynamic Tools) / `mcp-tools-reference` skill')
    .replace(/glob\("documents\/\{TICKET\}\/diagrams\/\*"\)/g, 'list files in `documents/{TICKET}/diagrams/` via `run_command`');
}

export function convertAgentMarkdown(agentName, rawContent, opencodeAgentCfg) {
  const { meta, body } = parseFrontmatter(rawContent);
  const frontmatter = buildFrontmatter(agentName, meta, opencodeAgentCfg);
  let converted = replaceToolUsageSection(body);
  converted = replaceMcpFooter(converted);
  converted = convertTaskCalls(converted);
  converted = convertSkillAndPathRefs(converted);
  return `${frontmatter}\n${converted}`;
}
