/**
 * SA4E-454 dot 8.5 Muc 2 — the REAL DEEP COMPACTION of the Pi SDK.
 *
 * THE DEFECT (live `dfbfb54d`, 12/12 qwen-text 32K): the SDK default settings
 * triggered at ~50% and KEPT 20K recent tokens, so compaction never shrank
 * anything; workers died at 35–58% context with a placeholder digest.
 *
 * THE FIX — an extension on the OFFICIAL SDK hook `session_before_compact`:
 * it serialises EVERYTHING about to be dropped, folds it when it exceeds 80%
 * of the window, and asks the compact LLM for the SEVEN-SECTION summary.
 * Fail-open: any error/empty reply returns `undefined` so the SDK's own
 * default compaction runs instead (the session can never break).
 *
 * SA4E-445 FIX #8: The compaction now anchors the summary with two immutable fields:
 *   1. ORIGINAL USER GOAL (IMMUTABLE) — the original user request that started the turn
 *   2. ROLE BOUNDARIES (HARD CONSTRAINTS) — the agent's CANNOT-do / MUST / NEVER rules
 * These anchors are injected at the TOP of the compaction prompt and MUST survive
 * every compaction cycle so the coordinator never forgets the original task or
 * the role boundaries.
 */
import type { InlineExtension } from '@earendil-works/pi-coding-agent';
import { proportionalCompactionMaxOutputTokens, usableFromNCtx } from '../../pi-agent/proportional-budget.js';
import { compactionSectionSkeleton } from '../../shared/compaction-sections.js';
import { foldThinking } from '../peer/worker-compaction-rolling-fold.js';
import { isPlaceholderBullet, parseCompactionSummary } from '../peer/models/compaction-summary-parse.js';
import type { CompactionSections } from '../peer/models/compaction-sections.js';
import { getAgentPersonaDigestSync } from '../peer/agent-persona-digest.js';

export const DEEP_COMPACTION_EXTENSION_NAME = 'sa4e-deep-compaction';
export const DEEP_COMPACTION_TIMEOUT_MS = 60_000;

/** One conversation message of the preparation payload (the pi-ai shape). */
interface PrepMsg { role?: string; content?: unknown }
/** The `session_before_compact` preparation payload (the SDK shape). */
interface Preparation {
  messagesToSummarize?: PrepMsg[];
  turnPrefixMessages?: PrepMsg[];
  firstKeptEntryId?: string;
  tokensBefore?: number;
  previousSummary?: string;
  fileOps?: { read?: Set<string>; edited?: Set<string> };
}
/** A narrow copy of `SessionHostLlm` (the digest writer). */
interface CompactionLlm {
  chat(messages: Array<{ role: string; content: string }>, options?: { maxTokens?: number; signal?: AbortSignal; disableThinking?: boolean }): Promise<string>;
}
/** The options of the extension (the budget + the digest LLM + the static). */
export interface DeepCompactionOptions {
  nCtx?: number; llm?: CompactionLlm;
  /** dot 8.6 Muc 2: the static prefix — the digest budget derives from usable − static. */
  estimatedStaticTokens?: number;
  /** SA4E-445 FIX #8: the original user goal (immutable anchor for the compaction). */
  originalUserGoal?: string;
  /** SA4E-445 FIX #8: the role of the agent (to fetch hardConstraints from agent-persona-digest). */
  role?: string;
  /** SA4E-445 FIX #8: the workspace root (to load agent persona digest from disk). */
  workspaceRoot?: string;
}

/** Serialise ONE message (content may be any pi-ai block array). */
function serializeMsg(m: PrepMsg): string {
  const c = m.content;
  const text = typeof c === 'string' ? c : JSON.stringify(c ?? '');
  return `${(m.role ?? 'user').toUpperCase()}: ${text}`;
}

/** The whole conversation the compaction is about to drop (previous summary first). */
function conversationText(prep: Preparation): string {
  const parts = [
    prep.previousSummary ? `[PREVIOUS SUMMARY]\n${prep.previousSummary}` : '',
    ...(prep.messagesToSummarize ?? []).map(serializeMsg),
    ...(prep.turnPrefixMessages ?? []).map(serializeMsg),
  ].filter(Boolean);
  return parts.join('\n\n');
}

/** Build the role boundaries section from the agent persona digest. */
function buildRoleBoundariesSection(role: string | undefined, workspaceRoot: string | undefined): string {
  if (!role || !workspaceRoot) return '';
  const personaDigest = getAgentPersonaDigestSync(workspaceRoot, role);
  if (!personaDigest?.hardConstraints?.length) return '';
  const lines = personaDigest.hardConstraints.map((c: string) => `- ${c}`);
  return ['## Role Boundaries (HARD CONSTRAINTS — MUST SURVIVE COMPACTION)', ...lines, ''].join('\n');
}

/** Extract the original user goal from the conversation (first user message). */
function extractOriginalUserGoal(text: string): string {
  const lines = text.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('USER:') || trimmed.startsWith('User:')) {
      return trimmed.replace(/^USER:\s*/i, '').trim();
    }
  }
  return '';
}

/** The deep prompt (the 9-section frame + the anti-placeholder rules + immutable anchors). */
function deepPrompt(text: string, originalUserGoal: string, roleBoundaries: string): string {
  const sections = [
    'You are compacting the WHOLE conversation of a coding agent before its context is dropped.',
    'Preserve everything the next turn needs: REAL file:line citations, technical decisions, unfinished work, concrete next steps.',
    '',
    '!!! IMMUTABLE ANCHORS — THESE MUST SURVIVE EVERY COMPACTION CYCLE !!!',
  ];
  if (originalUserGoal) sections.push(`## Original User Goal (IMMUTABLE)\n${originalUserGoal}\n`);
  if (roleBoundaries) sections.push(roleBoundaries);
  sections.push('');
  sections.push('Reply with EXACTLY these 9 sections and nothing else:');
  sections.push(...compactionSectionSkeleton());
  sections.push('## Role Boundaries');
  sections.push('- (hard constraints from agent persona digest: CANNOT-do / MUST / NEVER / MANDATORY)');
  sections.push('');
  sections.push('- NEVER echo a placeholder or a parenthesised template line — every line carries a REAL fact from the conversation (a bare "(...)" line is dropped by the parser)');
  sections.push('- keep REAL file paths with line numbers exactly as they appear; never invent a path');
  sections.push('- "## Next Move" must state the CONCRETE next action(s) the agent was about to take');
  sections.push('- no preamble, no closing remarks, no code blocks');
  sections.push('');
  sections.push('CONVERSATION:');
  sections.push(text);
  return sections.join('\n');
}

/** Render the parsed sections back to the 7-section markdown (post-check). */
function renderSections(s: CompactionSections): string {
  const bullet = (items: readonly string[]) => items.map((i) => `- ${i}`).join('\n');
  return [
    `## Objective\n${bullet(s.objective)}`,
    `## Requirements\n${bullet(s.requirements)}`,
    `## Decisions\n${bullet(s.decisions)}`,
    `## Work State\n### Completed\n${bullet(s.completed)}\n### Active\n${bullet(s.active)}\n### Blocked\n${bullet(s.blocked)}`,
    `## Next Move\n${bullet(s.nextMove)}`,
    `## Relevant Files\n${bullet(s.relevantFiles)}`,
    `## Important Context\n${bullet(s.importantContext)}`,
  ].join('\n');
}

/** Append the REAL file ops to `## Relevant Files` when the summary lacks them. */
function appendFileOps(summary: string, prep: Preparation): string {
  const reads = [...(prep.fileOps?.read ?? [])];
  const edits = [...(prep.fileOps?.edited ?? [])];
  const missing = [...reads, ...edits].filter((f) => f && !summary.includes(f));
  if (missing.length === 0) return summary;
  const lines = [
    ...(reads.length ? [`- read (from this conversation): ${reads.join(', ')}`] : []),
    ...(edits.length ? [`- edited: ${edits.join(', ')}`] : []),
    ...missing.map((f) => `- ${f}`),
  ];
  return `${summary}\n${lines.join('\n')}`;
}

/** Post-check: drop every echoed placeholder line, keep the 7 sections real. */
export function postCheckSummary(raw: string, prep: Preparation): string {
  const cleaned = (raw ?? '').split('\n').filter((l) => !isPlaceholderBullet(l)).join('\n');
  const parsed = parseCompactionSummary(cleaned);
  const hasContent = Object.values(parsed.sections).some((b) => b.length > 0);
  const body = hasContent ? renderSections(parsed.sections) : cleaned.trim();
  return appendFileOps(body, prep);
}

/** One bounded digest call (timeout + maxTokens + anti-rumination). */
async function deepSummary(text: string, prep: Preparation, llm: CompactionLlm, nCtx: number,
  dynamicBudget: number, signal: AbortSignal, originalUserGoal: string, roleBoundaries: string): Promise<string | undefined> {
  const raw = await llm.chat(
    [
      { role: 'system', content: 'You compress coding-agent conversations. Output ONLY the 9 markdown sections.' },
      { role: 'user', content: deepPrompt(text, originalUserGoal, roleBoundaries) },
    ],
    { maxTokens: proportionalCompactionMaxOutputTokens(usableFromNCtx(nCtx), dynamicBudget), signal, disableThinking: true },
  );
  const summary = postCheckSummary(raw ?? '', prep);
  return summary.trim().length >= 80 ? summary : undefined;
}

/** The fold+summarise pipeline (fail-open: `undefined` ⇒ the SDK default runs). */
async function deepCompactionResult(prep: Preparation, opts: DeepCompactionOptions, signal: AbortSignal): Promise<{ summary: string; tokensBefore?: number; firstKeptEntryId?: string } | undefined> {
  const nCtx = opts.nCtx ?? 0;
  if (!opts.llm || !(nCtx > 0)) return undefined;
  let text = conversationText(prep);
  const budget80 = Math.floor(usableFromNCtx(nCtx) * 0.80 * 3.5);
  if (text.length > budget80) {
    const folded = await foldThinking({ llm: opts.llm as never, thinking: text, nCtx });
    if (folded.failed) return undefined;
    text = folded.text;
  }
  try {
    // dot 8.6 Muc 2: the digest budget derives from the DYNAMIC window (usable − static).
    const usable = usableFromNCtx(nCtx);
    const staticTokens = Math.max(0, opts.estimatedStaticTokens ?? 0);
    const dynamicBudget = staticTokens > 0 ? Math.max(4_000, usable - staticTokens) : usable;

    // SA4E-445 FIX #8: extract original user goal and role boundaries
    const originalUserGoal = opts.originalUserGoal ?? extractOriginalUserGoal(conversationText(prep));
    const roleBoundaries = buildRoleBoundariesSection(opts.role, opts.workspaceRoot);

    return await withTimeout(deepSummary(text, prep, opts.llm, nCtx, dynamicBudget, signal, originalUserGoal, roleBoundaries), signal);
  } catch {
    return undefined;
  }
}

/** The wrapped digest result (the `{ summary }` envelope of the pipeline). */
interface DeepSummary { summary: string }


/** Reject when the overall signal aborted (the SDK aborted the compaction). */
function withTimeout(p: Promise<string | undefined>, signal: AbortSignal): Promise<DeepSummary | undefined> {
  return Promise.race([
    p.then((s) => (s ? { summary: s } : undefined)),
    new Promise<undefined>((resolve) => {
      const t = setTimeout(() => resolve(undefined), DEEP_COMPACTION_TIMEOUT_MS);
      signal.addEventListener('abort', () => { clearTimeout(t); resolve(undefined); }, { once: true });
    }),
  ]);
}

/** The `session_before_compact` handler (the SDK contract, fail-open). */
async function beforeCompactHandler(event: unknown, opts: DeepCompactionOptions): Promise<unknown> {
  const prep = (event as { preparation?: Preparation }).preparation ?? {};
  const sig = (event as { signal?: AbortSignal }).signal ?? new AbortController().signal;
  const res = await deepCompactionResult(prep, opts, sig);
  if (!res) return undefined; // fail-open: the SDK default compaction runs
  return {
    compaction: {
      summary: res.summary,
      firstKeptEntryId: prep.firstKeptEntryId,
      tokensBefore: prep.tokensBefore,
      details: { readFiles: [...(prep.fileOps?.read ?? [])], modifiedFiles: [...(prep.fileOps?.edited ?? [])] },
    },
  };
}

/** The deep-compaction extension on the OFFICIAL `session_before_compact` hook. */
export function deepCompactionExtension(opts: DeepCompactionOptions): InlineExtension {
  return {
    name: DEEP_COMPACTION_EXTENSION_NAME,
    hidden: true,
    factory: (pi) => {
      // The SDK RUNS this hook (agent-session.js emits `session_before_compact`
      // through the extension runner); its `.d.ts` union just lags behind.
      const hooks = pi as unknown as {
        on: (event: string, handler: (event: unknown) => Promise<unknown>) => void;
      };
      hooks.on('session_before_compact', (event) => beforeCompactHandler(event, opts));
    },
  };
}