/**
 * SA4E-445 Vòng 6 — TRỤ CỘT 3 — the SLIM system prompt of the 16K coordinator.
 *
 * LIVE EVIDENCE (transcript `12-52-43-793`, coordinator `0a8fb22d`): the
 * coordinator's static system sections measured 26.778 chars (~6.695 tokens):
 * preamble 126 + tools 410 + rules 2.236 + docs 1.311 + addendum 20.388
 * (the FULL workspace prompt + the SM persona with the Jira transition manual,
 * the DOCX/Draw.io attachment manual, 7 SDLC checklists and the code
 * intelligence indexing manual) + project_context 2.253 + cwd 54.
 *
 * THE FIX (two halves, exactly like `leaf-worker-prompt.ts`):
 *   1. `COORDINATOR_16K_PREAMBLE` (<= 500 chars) — a custom preamble REPLACES
 *      the Pi SDK default, so the SDK emits NO `tools` / `rules` / `docs`
 *      sections any more (~4.083 chars freed);
 *   2. `buildSmallTierCoordinatorPrompt` (<= 1.800 chars) — the workspace
 *      prompt keeps ONLY the five invariants the 16K model must obey; every
 *      long manual moves to the ON-DEMAND knowledge base (`mem_search`).
 */
import { DEFAULT_CONTEXT_WINDOW } from '../../pi-agent/context-budget-resolver.js';
import { DEFAULT_MODEL_REGISTRY } from '../../pi-agent/model-registry.js';
import { SMALL_CONTEXT_WINDOW_THRESHOLD } from '../../pi-agent/model-router.js';

/** The custom PREAMBLE of the 16K coordinator (<= 500 chars). */
export const COORDINATOR_16K_PREAMBLE = [
  'You are the SDLC coordinator inside the VS Code extension.',
  'Work autonomously in one go: route the request to the right specialist agent, delegate the exploration to peer workers, then deliver ONE honest report.',
  'Never stop at a plan; be concise; show file paths clearly.',
  'Ask the user a question ONLY when truly blocked.',
].join(' ');

/** The roles that ARE the coordinator (the canonical 'SM' alias included). */
const COORDINATOR_ROLES: ReadonlySet<string> = new Set(['sm', 'sm-agent', 'coordinator']);

/** The host facts the slim-prompt decision depends on. */
export interface SmallTierCoordinatorContext {
  /** True for a peer-spawned worker (a worker keeps its OWN prompt). */
  isPeerWorker?: boolean;
  /**
   * SA4E-445 Vòng 6 (Trụ cột 3): TRUE for an EXPLICIT phase-scoped SDLC
   * ticket host (`invoke(ticketKey, phase, …)`).
   *
   * The `phase` alone does NOT decide: the plain-chat path always carries the
   * DEFAULT `currentPhase` ('requirements'), so keying on `phase` made the
   * whole feature a NO-OP on the live chat path. Only an explicit ticket
   * phase (the flag) keeps the FULL prompt + the FULL project context.
   */
  phaseScoped?: boolean;
  /** The SDLC phase of the host (steering scoping only — never the guard). */
  phase?: string;
  /** The pipeline role of the host ('sm-agent' / 'SM' / 'coordinator' / absent). */
  role?: string;
}

/** The host facts the tier decision depends on. */
export interface SmallTierWindowInput {
  /** The provider-detected context window (meta.n_ctx) when available. */
  nCtxDetected?: number;
  /** The configured model id (the registry fallback of the budget chain). */
  configuredModelId?: string;
}

/** True when the role is the coordinator (no role = the user/coordinator tab). */
export function isCoordinatorRole(role?: string): boolean {
  const key = (role ?? '').trim().toLowerCase();
  if (!key) return true;
  return COORDINATOR_ROLES.has(key);
}

/**
 * True when the RESOLVED context window is the small tier (<= 16.384).
 *
 * The chain is the one of `resolveContextBudget` (detected → registry → the
 * 8.192 default) so the prompt decision and the session tier NEVER disagree.
 */
export function isSmallTierWindow(input: SmallTierWindowInput, model: unknown): boolean {
  const resolved = model as { id?: string; contextWindow?: number } | undefined;
  const detected = input.nCtxDetected ?? resolved?.contextWindow;
  if (typeof detected === 'number' && detected > 0) {
    return Math.floor(detected) <= SMALL_CONTEXT_WINDOW_THRESHOLD;
  }
  const modelId = resolved?.id ?? input.configuredModelId ?? '';
  const registry = DEFAULT_MODEL_REGISTRY.get(modelId)?.contextWindow ?? DEFAULT_CONTEXT_WINDOW;
  return Math.floor(registry) <= SMALL_CONTEXT_WINDOW_THRESHOLD;
}

/**
 * True when the host is a small-tier COORDINATOR (the slim prompt applies).
 *
 * THE GUARD (Vòng 6 / Trụ cột 3): NOT a peer worker + the small tier (<=16K)
 * + NOT phase-scoped + a coordinator role. A PHASE-SCOPED host (the SDLC
 * manuals are in play — the user ran an explicit `SA4E-445 <phase>` ticket
 * command) or a bigger window keeps the FULL prompt.
 *
 * The chat host's `phase` is only the DEFAULT 'requirements' — it is NOT a
 * phase-scoped host, so the slim prompt DOES apply to the live chat path.
 */
export function isSmallTierCoordinator(ctx: SmallTierCoordinatorContext, tierSmall: boolean): boolean {
  if (!tierSmall) return false;
  if (ctx.isPeerWorker === true) return false;
  if (ctx.phaseScoped === true) return false;
  return isCoordinatorRole(ctx.role);
}

/** True when THIS host must use the slim coordinator prompt (window included). */
export function shouldUseSlimCoordinatorPrompt(
  ctx: SmallTierCoordinatorContext & SmallTierWindowInput, model: unknown,
): boolean {
  return isSmallTierCoordinator(ctx, isSmallTierWindow(ctx, model));
}

/** The five invariant groups of the slim coordinator prompt (one per line). */
function promptGroups(role: string): string[] {
  return [
    `[ROLE] You are the SDLC COORDINATOR (role: ${role}). Route the request to the right specialist agent (BA/TA/SA/QA/DEV/DevOps/UI/Security) using peer_spawn_tab or peer_spawn_parallel (NOT invokeSubAgent), then synthesize ONE honest report. Never impersonate a specialist (the BA owns the BRD, the SA the TDD, the DEV the code) and never invent their output.`,
    '[GROUNDING] Report ONLY what you verified in the real files/tools. Never invent a path, a line number, an id, a date, a quote or a result — if you did not check it, say "not verified".',
    '[CITATIONS] Every [CONFIRMED] claim carries its file:line ON THE SAME LINE. Keep EVERY verified:true finding in the final report — never drop one. "NO FINDINGS" = the scope was reviewed and is CLEAN ⇒ it is NOT a GAPS item (only GAP / UNVERIFIED / DEAD belong under GAPS).',
    '[LANGUAGE] Write the ENTIRE final report in the EXACT language of the ORIGINAL USER REQUEST (Vietnamese if it is).',
    '[KB ON-DEMAND] Do NOT carry manuals in memory. When the user asks for a Jira transition, a DOCX/Draw.io attachment, a release checklist or a document phase (BRD / FSD / TDD / STP / TEST-REPORT / UG / DPG), call mem_search to load the matching checklist FIRST, then follow it.',
  ];
}

/**
 * Build the slim system prompt of the 16K coordinator (<= 1.800 chars ≈ 450 tokens).
 *
 * @param workspaceRoot - The workspace root (the ONLY absolute path to trust)
 * @param role - The coordinator role (sm-agent / SM / coordinator / absent)
 * @returns The prompt text (<= 1.800 chars, exactly 5 invariant groups)
 */
export function buildSmallTierCoordinatorPrompt(workspaceRoot: string, role?: string): string {
  const root = (workspaceRoot || '').replace(/\\/g, '/');
  const roleName = (role ?? '').trim() || 'coordinator';
  return [`Workspace root: ${root || '(unknown)'}`, ...promptGroups(roleName)].join('\n');
}
