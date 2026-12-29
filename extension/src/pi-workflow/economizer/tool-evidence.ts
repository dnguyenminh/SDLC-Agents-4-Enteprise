/**
 * Tool evidence (SA4E-445 B2).
 *
 * Port of TokenEconomizer `tokeneconomizer/toolprune/stage.py`: an agent's tool
 * definitions are re-sent, and billed, on EVERY request, whether or not a
 * repository's work ever calls them. The evidence path learns which loaded tools
 * go unused and proposes dropping them.
 *
 * The rule, ported from the plugin's defaults:
 *   * a tool is proposed once it stayed unused through `evidence` PROMPTS across
 *     at least `minSessions` sessions, OR
 *   * once it stayed unused through `sessions` consecutive sessions;
 *   * a PROTECTED tool, or one EVER seen in use, is never proposed;
 *   * the evidence accrues even while pruning is off, so switching it on later
 *     starts from what was already seen.
 *
 * The unit here is the PROMPT (one model request) and the SESSION (one chat
 * turn), exactly as in TokenEconomizer.
 *
 * One deliberate refinement: the evidence is scoped by ROLE as well as by
 * repository. A tool the BA role never calls (jira_*) but the DEV role calls
 * every day must not be pruned for DEV — so each role keeps its own counters.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { logger } from '../../logger.js';
import { CORE_FILE_TOOLS, CORE_ENGINE_TOOLS, DISCOVERY_TOOLS, SMALL_TIER_CODE_INTEL_TOOLS } from '../../pi-agent/tool-loadout.js';

/** The plugin's default evidence thresholds (TokenEconomizer `config.py`). */
export const DEFAULT_EVIDENCE = 10;
export const DEFAULT_MIN_SESSIONS = 2;
export const DEFAULT_SESSIONS = 5;

/** Options of the evidence store. */
export interface ToolEvidenceOptions {
  workspaceRoot: string;
  /** The pipeline role the evidence is scoped to. */
  role?: string;
  /** Prompts a never-used tool must stay unused through. */
  evidence?: number;
  /** Minimum sessions for the prompt-evidence rule. */
  minSessions?: number;
  /** Consecutive unused sessions that exclude a tool outright. */
  sessions?: number;
  /** Extra tools that are never excluded (on top of the built-in protected set). */
  protectedTools?: readonly string[];
}

/** The counters of one role. */
export interface RoleEvidence {
  usedTools: string[];
  unusedPromptStreak: Record<string, number>;
  unusedSessionStreak: Record<string, number>;
  sessionsLoaded: Record<string, number>;
}

/** The persisted evidence state. */
export interface ToolEvidenceState {
  roles: Record<string, RoleEvidence>;
}

/** Tools that are never excluded: the work surface, the discovery pair, code intel. */
export const BUILTIN_PROTECTED_TOOLS: readonly string[] = [
  ...CORE_FILE_TOOLS,
  ...DISCOVERY_TOOLS,
  ...CORE_ENGINE_TOOLS,
  ...SMALL_TIER_CODE_INTEL_TOOLS,
];

/** Absolute path of the persisted evidence state. */
export function toolEvidencePath(workspaceRoot: string): string {
  return path.join(workspaceRoot, '.code-intel', 'economizer', 'tool-evidence.json');
}

/** An empty counter set for one role. */
function emptyRoleEvidence(): RoleEvidence {
  return { usedTools: [], unusedPromptStreak: {}, unusedSessionStreak: {}, sessionsLoaded: {} };
}

/**
 * The learned evidence of one repository and role.
 *
 * One instance per workspace; it owns the persistence so every reader and
 * writer sees the same state.
 */
export class ToolEvidenceStore {
  private readonly usedTools = new Set<string>();
  private readonly unusedPromptStreak = new Map<string, number>();
  private readonly unusedSessionStreak = new Map<string, number>();
  private readonly sessionsLoaded = new Map<string, number>();
  private readonly protectedTools: Set<string>;
  private readonly evidence: number;
  private readonly minSessions: number;
  private readonly sessions: number;
  private readonly usedThisSession = new Set<string>();
  private readonly role: string;
  private promptsThisSession = 0;

  constructor(private readonly opts: ToolEvidenceOptions) {
    this.evidence = opts.evidence ?? DEFAULT_EVIDENCE;
    this.minSessions = opts.minSessions ?? DEFAULT_MIN_SESSIONS;
    this.sessions = opts.sessions ?? DEFAULT_SESSIONS;
    this.protectedTools = new Set([...BUILTIN_PROTECTED_TOOLS, ...(opts.protectedTools ?? [])]);
    this.role = (opts.role || 'default').toUpperCase();
    this.restore();
  }

  /** Builds a store for a workspace, restoring the persisted state. */
  static load(opts: ToolEvidenceOptions): ToolEvidenceStore {
    return new ToolEvidenceStore(opts);
  }

  /** The tools that must NOT be excluded. */
  isProtected(name: string): boolean {
    return this.protectedTools.has(name) || this.usedTools.has(name);
  }

  /** The tools that may be dropped from a loadout (on the EVIDENCE, never on a guess). */
  exclusions(candidates: readonly string[]): string[] {
    return candidates.filter((name) => this.qualifies(name));
  }

  /** Whether one tool has enough evidence to be dropped. */
  qualifies(name: string): boolean {
    if (this.isProtected(name)) return false;
    const promptRule =
      (this.unusedPromptStreak.get(name) ?? 0) >= this.evidence &&
      (this.sessionsLoaded.get(name) ?? 0) >= this.minSessions;
    const sessionRule = (this.unusedSessionStreak.get(name) ?? 0) >= this.sessions;
    return promptRule || sessionRule;
  }

  /** Records that a prompt happened in this session. */
  notePrompt(): void {
    this.promptsThisSession += 1;
  }

  /** Records that a tool was called. */
  noteUsage(toolName: string): void {
    if (!toolName) return;
    this.usedTools.add(toolName);
    this.usedThisSession.add(toolName);
  }

  /** Closes the session: updates the streaks and persists the state. */
  endSession(loadedTools: readonly string[]): void {
    for (const tool of loadedTools) this.closeTool(tool);
    this.promptsThisSession = 0;
    this.usedThisSession.clear();
    this.persist();
  }

  /** Updates the streaks of one tool for the session that just ended. */
  private closeTool(tool: string): void {
    if (this.usedThisSession.has(tool)) {
      this.unusedPromptStreak.set(tool, 0);
      this.unusedSessionStreak.set(tool, 0);
      return;
    }
    this.unusedPromptStreak.set(tool, (this.unusedPromptStreak.get(tool) ?? 0) + this.promptsThisSession);
    this.unusedSessionStreak.set(tool, (this.unusedSessionStreak.get(tool) ?? 0) + 1);
    this.sessionsLoaded.set(tool, (this.sessionsLoaded.get(tool) ?? 0) + 1);
  }

  /** The persisted state (for tests and diagnostics). */
  toJSON(): ToolEvidenceState {
    return {
      roles: {
        [this.role]: {
          usedTools: [...this.usedTools],
          unusedPromptStreak: Object.fromEntries(this.unusedPromptStreak),
          unusedSessionStreak: Object.fromEntries(this.unusedSessionStreak),
          sessionsLoaded: Object.fromEntries(this.sessionsLoaded),
        },
      },
    };
  }

  /** Restores this role's counters from the persisted state. */
  private restore(): void {
    try {
      const file = toolEvidencePath(this.opts.workspaceRoot);
      if (!fs.existsSync(file)) return;
      const state = JSON.parse(fs.readFileSync(file, 'utf8')) as ToolEvidenceState;
      const role = state.roles?.[this.role];
      if (!role) return;
      for (const name of role.usedTools ?? []) this.usedTools.add(name);
      for (const [name, n] of Object.entries(role.unusedPromptStreak ?? {})) this.unusedPromptStreak.set(name, n);
      for (const [name, n] of Object.entries(role.unusedSessionStreak ?? {})) this.unusedSessionStreak.set(name, n);
      for (const [name, n] of Object.entries(role.sessionsLoaded ?? {})) this.sessionsLoaded.set(name, n);
    } catch (err) {
      logger.warn('ECONOMIZER_TOOL_EVIDENCE_READ_FAILED', { error: err instanceof Error ? err.message : String(err) });
    }
  }

  /** Persists this role's counters, keeping the other roles' counters. */
  private persist(): void {
    const file = toolEvidencePath(this.opts.workspaceRoot);
    try {
      const existing = this.readAllRoles(file);
      existing[this.role] = this.toJSON().roles[this.role];
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ roles: existing }, null, 2), 'utf8');
    } catch (err) {
      logger.warn('ECONOMIZER_TOOL_EVIDENCE_WRITE_FAILED', { error: err instanceof Error ? err.message : String(err) });
    }
  }

  /** Reads every role's counters from disk (other roles are preserved on write). */
  private readAllRoles(file: string): Record<string, RoleEvidence> {
    try {
      if (!fs.existsSync(file)) return {};
      const state = JSON.parse(fs.readFileSync(file, 'utf8')) as ToolEvidenceState;
      return state.roles ?? {};
    } catch {
      return {};
    }
  }
}
