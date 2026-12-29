/**
 * SA4E-488 — Declarative Agent Specification Parser & Enforcer.
 *
 * Drives tool loadout, delegation boundaries, and compact (<=32K) prompt
 * digests directly from user-authored agent files (`.code-intel/agents/*.md`)
 * with zero hardcoded role names (`SM`, `BA`, `SA`, `DEV`, ...).
 */

import { isDiscoveryTool } from './extensions/tool-definitions.js';

/** Canonical symbolic groups accepted in agent frontmatter `tools: [...]`. */
const READ_GROUP_TOOLS: ReadonlySet<string> = new Set([
  'read', 'grep', 'find', 'ls', 'get_workspace_info', 'read_method', 'read_code_block',
]);
const WRITE_GROUP_TOOLS: ReadonlySet<string> = new Set(['write', 'edit']);
const SHELL_GROUP_TOOLS: ReadonlySet<string> = new Set(['bash', 'powershell', 'sandbox_exec', 'shell', 'exec']);

const HARD_RULE_RE = /\b(MUST|NEVER|MANDATORY|REQUIRED|DO NOT)\b|⛔/i;
const DEFAULT_DIGEST_MAX_CHARS = 1800;

export interface DeclarativeAgentSpec {
  readonly name?: string;
  readonly tools?: readonly string[];
  readonly capabilities?: readonly string[];
  readonly advertise?: string;
  readonly delegation?: boolean;
  readonly accessMode?: 'read-only' | 'write';
  /** Declarative verifiable completion criteria (`doneCriteria: [...]`). */
  readonly doneCriteria?: readonly string[];
  /** Declarative real verification checks (`checks: [...]`). */
  readonly checks?: readonly string[];
  /** Declarative stop conditions (`stopRules: [...]`). */
  readonly stopRules?: readonly string[];
  /** Optional numeric retry cap for declarative loop Adjust follow-ups. */
  readonly maxLoopAdjustRetries?: number;
  readonly body: string;
}

export interface LoopCheckEvaluation {
  readonly done: boolean;
  readonly missing: readonly string[];
}

function parseYamlArray(raw: string): string[] {
  const inner = raw.trim().replace(/^\[/, '').replace(/\]$/, '');
  if (!inner.trim()) return [];
  return inner
    .split(',')
    .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
}

/** Parse YAML frontmatter + body from a user-authored agent markdown file. */
export function parseAgentMarkdown(markdown: string): DeclarativeAgentSpec {
  const text = (markdown ?? '').replace(/\r\n/g, '\n');
  const match = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) return { body: text.trim() };

  const [, header, body] = match;
  let name: string | undefined;
  let tools: string[] | undefined;
  let capabilities: string[] | undefined;
  let advertise: string | undefined;
  let delegation: boolean | undefined;
  let accessMode: 'read-only' | 'write' | undefined;
  let doneCriteria: string[] | undefined;
  let checks: string[] | undefined;
  let stopRules: string[] | undefined;
  let maxLoopAdjustRetries: number | undefined;

  for (const line of header.split('\n')) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_-]*):\s*(.*)$/);
    if (!m) continue;
    const key = m[1].trim();
    const val = m[2].trim();
    if (key === 'name' && val) name = val.replace(/^['"]|['"]$/g, '');
    else if (key === 'tools' && val.startsWith('[')) tools = parseYamlArray(val);
    else if (key === 'capabilities' && val.startsWith('[')) capabilities = parseYamlArray(val);
    else if (key === 'advertise' && val) advertise = val.replace(/^['"]|['"]$/g, '');
    else if (key === 'delegation') delegation = val.toLowerCase() === 'true' ? true : val.toLowerCase() === 'false' ? false : undefined;
    else if (key === 'doneCriteria' && val.startsWith('[')) doneCriteria = parseYamlArray(val);
    else if (key === 'checks' && val.startsWith('[')) checks = parseYamlArray(val);
    else if (key === 'stopRules' && val.startsWith('[')) stopRules = parseYamlArray(val);
    else if (key === 'maxLoopAdjustRetries') {
      const n = Number.parseInt(val, 10);
      if (Number.isFinite(n) && n >= 0) maxLoopAdjustRetries = n;
    }
    else if (key === 'accessMode') {
      const clean = val.replace(/^['"]|['"]$/g, '').toLowerCase();
      if (clean === 'read-only' || clean === 'write') accessMode = clean;
    }
  }
  return { name, tools, capabilities, advertise, delegation, accessMode, doneCriteria, checks, stopRules, maxLoopAdjustRetries, body: body.trim() };
}

function toolMatchesDeclaredEntry(toolName: string, entry: string): boolean {
  const token = entry.trim().toLowerCase();
  if (!token) return false;
  if (token === '*') return true;
  if (token === 'read') return READ_GROUP_TOOLS.has(toolName);
  if (token === 'write') return WRITE_GROUP_TOOLS.has(toolName);
  if (token === 'shell') return SHELL_GROUP_TOOLS.has(toolName);
  if (token === 'peer' || token === 'delegate') return toolName.startsWith('peer_');
  if (token === '@mcp') return isDiscoveryTool(toolName) || (!READ_GROUP_TOOLS.has(toolName) && !WRITE_GROUP_TOOLS.has(toolName) && !SHELL_GROUP_TOOLS.has(toolName) && !toolName.startsWith('peer_'));
  if (token.endsWith('*')) return toolName.toLowerCase().startsWith(token.slice(0, -1));
  return toolName.toLowerCase() === token;
}

/**
 * Filter a tool loadout purely from an agent's declared `tools` list and
 * optional `delegation` flag. Absent/empty `declaredTools` fails open.
 */
export function filterLoadoutByDeclaredTools(
  loadout: readonly string[],
  declaredTools?: readonly string[],
  delegation?: boolean,
): string[] {
  let out = [...loadout];
  if (delegation === false) {
    out = out.filter((t) => !t.startsWith('peer_'));
  }
  if (!declaredTools || declaredTools.length === 0) return out;
  return out.filter((tool) => {
    if (delegation === true && tool.startsWith('peer_')) return true;
    return declaredTools.some((entry) => toolMatchesDeclaredEntry(tool, entry));
  });
}

function normalizeCheckToken(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ').replace(/^(?:npx|pnpm\s+exec|npm\s+exec)\s+/, '');
}

/**
 * Evaluate declarative loop completion against real verified check outputs
 * (never trusts unverified LLM opinions). Normalizes runner prefixes such as
 * `npx ` so `npx tsc --noEmit` satisfies `checks: ["tsc --noEmit"]`.
 */
export function evaluateLoopCompletion(
  requiredChecks: readonly string[],
  passedChecks: readonly string[],
): LoopCheckEvaluation {
  const passed = new Set<string>();
  for (const c of passedChecks) {
    const exact = c.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!exact) continue;
    passed.add(exact);
    passed.add(normalizeCheckToken(exact));
  }
  const missing = requiredChecks
    .map((c) => c.trim())
    .filter((c) => {
      if (!c) return false;
      const exact = c.toLowerCase().replace(/\s+/g, ' ');
      return !passed.has(exact) && !passed.has(normalizeCheckToken(exact));
    });
  return { done: missing.length === 0, missing };
}

/** Format the compact declarative `[LOOP CONTRACT]` lines (role-agnostic). */
export function buildLoopContractSection(spec: DeclarativeAgentSpec): string[] {
  const out = ['[LOOP CONTRACT]'];
  out.push(
    spec.doneCriteria?.length
      ? `* Goal: ${spec.doneCriteria.join('; ')}`
      : '* Goal: define verifiable done criteria before acting.',
  );
  out.push(
    spec.checks?.length
      ? `* Check: ${spec.checks.join('; ')}`
      : '* Check: verify outcomes with real tool/test output before reporting done.',
  );
  out.push(
    spec.stopRules?.length
      ? `* Stop: ${spec.stopRules.join('; ')}`
      : '* Stop: only when checks pass, budget is exhausted, or blocked (ask user).',
  );
  return out;
}

/**
 * Digest a user-authored agent prompt into a compact system prompt for smaller
 * context windows (<=32K), preserving its identity, loop contract, and hard
 * constraints instead of replacing it with hardcoded role prose.
 */
export function buildDeclarativePromptDigest(
  personaMarkdown: string,
  opts: {
    workspaceRoot: string; role?: string; maxChars?: number;
    declaredTools?: readonly string[]; delegation?: boolean;
    doneCriteria?: readonly string[]; checks?: readonly string[]; stopRules?: readonly string[];
  },
): string {
  const maxChars = opts.maxChars ?? DEFAULT_DIGEST_MAX_CHARS;
  const parsed = parseAgentMarkdown(personaMarkdown);
  const spec: DeclarativeAgentSpec = {
    ...parsed,
    tools: opts.declaredTools ?? parsed.tools,
    delegation: opts.delegation ?? parsed.delegation,
    doneCriteria: opts.doneCriteria ?? parsed.doneCriteria,
    checks: opts.checks ?? parsed.checks,
    stopRules: opts.stopRules ?? parsed.stopRules,
  };
  const root = (opts.workspaceRoot || '').replace(/\\/g, '/');
  const lines: string[] = [
    `Workspace root: ${root || '(unknown)'}`,
    `[AGENT] ${spec.name || opts.role || 'custom-agent'}${spec.advertise ? ` — ${spec.advertise}` : ''}`,
  ];
  if (spec.capabilities && spec.capabilities.length > 0) {
    lines.push(`[CAPABILITIES] ${spec.capabilities.join(', ')}`);
  }
  if (spec.tools && spec.tools.length > 0) {
    lines.push(`[TOOLS] ${spec.tools.join(', ')}`);
  }
  if (spec.delegation !== undefined) {
    lines.push(`[DELEGATION] ${spec.delegation ? 'enabled' : 'disabled'}`);
  }
  lines.push(...buildLoopContractSection(spec));
  const constraints = spec.body
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && (HARD_RULE_RE.test(l) || l.startsWith('# ')))
    .slice(0, 12);
  if (constraints.length > 0) {
    lines.push('[AGENT RULES]');
    for (const c of constraints) {
      const next = [...lines, c].join('\n');
      if (next.length > maxChars) break;
      lines.push(c);
    }
  }
  const result = lines.join('\n');
  return result.length <= maxChars ? result : result.slice(0, maxChars).trimEnd();
}
