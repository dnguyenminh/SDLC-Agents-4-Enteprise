import * as fs from 'fs';
import * as path from 'path';
import { logger } from '../logger';
import { detectModelTier, type ModelTier } from './model-tier';
import { compressPrompt } from './prompt-compressor';
import { withLanguagePolicy } from './language-policy';
import { readTemplateFile } from './prompt-template-scan';
import { normalizeAgentRole } from './role-normalize';
import { RoleScopeFilter } from './role-scope';
import type { PromptTemplateService } from './prompt-template.service';

export type AgentRole = 'SM' | 'BA' | 'SA' | 'DEV' | 'QA' | 'DevOps' | 'UI' | 'Security';
export type PromptMode = 'append' | 'replace';

export const ALLOWED_ROLES: AgentRole[] = ['SM', 'BA', 'SA', 'DEV', 'QA', 'DevOps', 'UI', 'Security'];

// Agent prompts are loaded dynamically from extension/src/pi-agent/prompts/*.md
// Previously hardcoded AGENT_PROMPTS moved to file templates for SA4E-371.
// AGENT_PROMPTS is re-exported for backward compatibility with existing tests.
// If prompt files are missing (e.g., not packaged in vsix), fallback to DEFAULT_AGENT_PROMPT
// to ensure graceful degradation and avoid turn explosion.

export const DEFAULT_AGENT_PROMPT = 'SDLC Agent – complete the assigned SDLC phase task and enforce quality gates.';

export const AGENT_PROMPTS: Record<AgentRole, string> = {
  SM: '',
  BA: '',
  SA: '',
  DEV: '',
  QA: '',
  DevOps: '',
  UI: '',
  Security: '',
};

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export function validateAgentRole(role: unknown): asserts role is AgentRole {
  if (resolveAgentRole(role) === null) {
    throw new ValidationError(`Invalid agentRole '${String(role)}'. Allowed: ${ALLOWED_ROLES.join(', ')}`);
  }
}

/**
 * SA4E-445 item 2 — resolve a role id onto its canonical AgentRole.
 * `'dev-agent' | 'dev' | 'DEV'` → `'DEV'`; `'devops-agent'` → `'DevOps'`.
 * Returns null for genuinely foreign roles (fail-open callers keep BR-07).
 */
export function resolveAgentRole(role: unknown): AgentRole | null {
  if (typeof role !== 'string') return null;
  const canonical = normalizeAgentRole(role) as AgentRole;
  return ALLOWED_ROLES.includes(canonical) ? canonical : null;
}

export function validatePromptMode(mode: unknown): asserts mode is PromptMode {
  if (mode !== 'append' && mode !== 'replace') {
    throw new ValidationError(`Invalid promptMode '${mode}'. Must be 'append' or 'replace'`);
  }
}

export interface ResourceLoaderBaseOptions {
  cwd: string;
  agentDir: string;
}

export interface ConfiguredResourceLoaderOptions extends ResourceLoaderBaseOptions {
  systemPromptOverride?: string;
  appendSystemPromptOverride?: string[];
  skillsOverride?: (skills: unknown[]) => unknown[];
}

/**
 * SA4E-445 — resolve the role-prompt directory.
 *
 * `tsc` compiles to out/pi-agent/ but the prompts ship under
 * src/pi-agent/prompts/ (see .vscodeignore). Without this fallback
 * getSystemPromptForRole() always missed the files and returned
 * DEFAULT_AGENT_PROMPT, so prompts/*.md were dead code.
 */
function resolvePromptsDir(): string {
  const bundled = path.join(__dirname, 'prompts');
  if (fs.existsSync(bundled)) return bundled;
  const source = path.join(__dirname, '..', '..', 'src', 'pi-agent', 'prompts');
  return fs.existsSync(source) ? source : bundled;
}

const PROMPTS_DIR = resolvePromptsDir();

export function getSystemPromptForRole(role: AgentRole): string {
  const filePath = path.join(PROMPTS_DIR, `${role}.md`);
  try {
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, 'utf-8').trim();
      // SA4E-445 fix #6: the role prompt carries the LANGUAGE POLICY (internal
      // layer = English, presentation layer = the user's language). Applied
      // HERE — the single choke point both `selectPrompt` and the session host
      // read from — so no caller can miss it.
      return content ? withLanguagePolicy(content) : DEFAULT_AGENT_PROMPT;
    }
  } catch (err) {
    logger.warn('Failed to load role prompt from file, falling back to default', { role, error: err });
  }
  // Fallback for missing files – preserves previous behavior
  return DEFAULT_AGENT_PROMPT;
}

// Initialize AGENT_PROMPTS for backward compatibility with tests
// Populate with actual prompts, fallback to DEFAULT_AGENT_PROMPT if file missing
for (const role of ALLOWED_ROLES) {
  AGENT_PROMPTS[role] = getSystemPromptForRole(role);
}

/**
 * Append workspace SYSTEM.md content to the prompt (Story 3 — replace mode keeps project context).
 *
 * SEC-326-01 — workspace-trust gate + size cap + symlink containment:
 * - `trusted === false` (untrusted workspace, mirrors WorkspaceTrustGuard
 *   policy) → workspace SYSTEM.md is SKIPPED (prompt-poisoning surface);
 * - SYSTEM.md larger than {@link SYSTEM_MD_MAX_BYTES} → skipped (sync-freeze DoS);
 * - symlink escaping the workspace → skipped;
 * - loaded bytes are audit-logged (provenance).
 */
export const SYSTEM_MD_MAX_BYTES = 65_536; // 64 KB

export function appendSystemMd(prompt: string, cwd: string, trusted = true): string {
  if (trusted === false) return prompt; // SEC-326-01: skip untrusted workspace content
  const content = readTemplateFile(path.join(cwd, 'SYSTEM.md'), cwd, SYSTEM_MD_MAX_BYTES)?.trim();
  if (!content) return prompt;
  logger.debug('SYSTEM.md loaded', { bytes: Buffer.byteLength(content, 'utf-8') });
  return `${prompt}\n\n${content}`;
}

export interface SelectPromptOptions {
  promptMode?: PromptMode;
  cwd?: string;
  /** SEC-326-01 — trusted-workspace flag; `false` skips workspace SYSTEM.md. */
  trusted?: boolean;
  templateService?: Pick<PromptTemplateService, 'getPromptForTier'>;
  templateName?: string;
}

function rolePromptFor(role: string): string {
  const canonical = resolveAgentRole(role);
  if (canonical) return getSystemPromptForRole(canonical);
  logger.warn(`ROLE_MISMATCH '${role}' → default prompt`);
  return DEFAULT_AGENT_PROMPT;
}

function withTierTemplate(prompt: string, tier: ModelTier | null, options?: SelectPromptOptions): string {
  let base = prompt;
  if (tier === 'small') {
    base = compressPrompt(base);
    logger.debug('Compressed role prompt for small model', { tier });
  }
  if (!options?.templateService || !options.templateName) return base;
  try {
    const tpl = options.templateService.getPromptForTier(options.templateName, tier);
    return `${base}\n\n${tpl.promptContent}`;
  } catch {
    return base;
  }
}

/**
 * Select prompt for a model tier + role (FSD 12.2).
 * Small tier → compressed role prompt + compressed template variant;
 * unknown tier → full variant; unknown role → ROLE_MISMATCH → default prompt.
 */
export function selectPrompt(modelId: string, role: string, options?: SelectPromptOptions): string {
  const tier = detectModelTier(modelId);
  let prompt = withTierTemplate(rolePromptFor(role), tier, options);
  if (options?.promptMode === 'replace' && options?.cwd) {
    prompt = appendSystemMd(prompt, options.cwd, options.trusted);
  }
  return prompt;
}

function applyPromptOverride(
  options: ConfiguredResourceLoaderOptions,
  role: AgentRole,
  mode: PromptMode,
  modelId?: string
): void {
  let prompt = getSystemPromptForRole(role);
  const tier = modelId ? detectModelTier(modelId) : null;
  if (tier === 'small') {
    prompt = compressPrompt(prompt);
    logger.debug('Compressed role prompt for small model', { role, modelId });
  }
  if (mode === 'replace') {
    options.systemPromptOverride = prompt;
    options.appendSystemPromptOverride = []; // prevent APPEND_SYSTEM.md
    logger.debug('Prompt override mode REPLACE', { role, prompt });
  } else {
    options.appendSystemPromptOverride = [prompt];
    logger.debug('Prompt override mode APPEND', { role });
  }
}

function applySkillsOverride(
  options: ConfiguredResourceLoaderOptions,
  role: AgentRole,
  skillsFilter?: 'all' | 'phase'
): void {
  if (!skillsFilter) return;
  options.skillsOverride = (skills) => {
    if (skillsFilter === 'all') return skills;
    const scope = new RoleScopeFilter();
    return skills.filter((s: any) => scope.isAllowed(role, String(s?.id ?? '')));
  };
}

/**
 * Build DefaultResourceLoader options with system prompt and skills overrides based on agent role.
 * For replace mode, appendSystemPromptOverride returns [] to avoid APPEND_SYSTEM.md contamination.
 */
export function buildResourceLoaderOptions(
  base: ResourceLoaderBaseOptions,
  agentRole: string,
  promptMode: string,
  skillsFilter?: 'all' | 'phase',
  modelId?: string
): ConfiguredResourceLoaderOptions {
  // SA4E-445 item 2: role ids (`dev-agent`) resolve to their canonical key.
  const canonical = resolveAgentRole(agentRole);
  if (canonical === null) {
    throw new ValidationError(`Invalid agentRole '${agentRole}'. Allowed: ${ALLOWED_ROLES.join(', ')}`);
  }
  validatePromptMode(promptMode);

  const options: ConfiguredResourceLoaderOptions = {
    cwd: base.cwd,
    agentDir: base.agentDir,
  };
  applyPromptOverride(options, canonical, promptMode as PromptMode, modelId);
  applySkillsOverride(options, canonical, skillsFilter);
  return options;
}

/**
 * Simulate session creation with configured prompt.
 * In production this delegates to Pi SDK createAgentSession.
 */
export function simulateAgentSession(options: ConfiguredResourceLoaderOptions, agentRole: AgentRole) {
  const systemPrompt = options.systemPromptOverride ?? (options.appendSystemPromptOverride?.join('\n') ?? '');
  return {
    systemPrompt,
    resourceLoaderOptions: options,
    agentRole,
  };
}
