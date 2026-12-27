/**
 * SA4E-454 dot 8.5 Muc 2 — the REAL DEEP COMPACTION of the Pi SDK — Helpers.
 */
import { compactionSectionSkeleton } from '../../shared/compaction-sections.js';
import { isPlaceholderBullet, parseCompactionSummary } from '../peer/models/compaction-summary-parse.js';
import type { CompactionSections } from '../peer/models/compaction-sections.js';
import { getAgentPersonaDigestSync } from '../peer/agent-persona-digest.js';
import { proportionalCompactionMaxOutputTokens, usableFromNCtx } from '../../pi-agent/proportional-budget.js';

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

/** Serialise ONE message (content may be any pi-ai block array). */
export function serializeMsg(m: PrepMsg): string {
  const c = m.content;
  const text = typeof c === 'string' ? c : JSON.stringify(c ?? '');
  return `${(m.role ?? 'user').toUpperCase()}: ${text}`;
}

/** The whole conversation the compaction is about to drop (previous summary first). */
export function conversationText(prep: Preparation): string {
  const parts = [
    prep.previousSummary ? `[PREVIOUS SUMMARY]\n${prep.previousSummary}` : '',
    ...(prep.messagesToSummarize ?? []).map(serializeMsg),
    ...(prep.turnPrefixMessages ?? []).map(serializeMsg),
  ].filter(Boolean);
  return parts.join('\n\n');
}

/** Build the role boundaries section from the agent persona digest. */
export function buildRoleBoundariesSection(role: string | undefined, workspaceRoot: string | undefined): string {
  if (!role || !workspaceRoot) return '';
  const personaDigest = getAgentPersonaDigestSync(workspaceRoot, role);
  if (!personaDigest?.hardConstraints?.length) return '';
  const lines = personaDigest.hardConstraints.map((c: string) => `- ${c}`);
  return ['## Role Boundaries (HARD CONSTRAINTS — MUST SURVIVE COMPACTION)', ...lines, ''].join('\n');
}

/** Extract the original user goal from the conversation (first user message, bounded). */
export function extractOriginalUserGoal(text: string): string {
  const lines = text.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('USER:') || trimmed.startsWith('User:')) {
      return trimmed.replace(/^USER:\s*/i, '').trim().slice(0, 300);
    }
  }
  return '';
}

/** The deep prompt (the 9-section frame + the anti-placeholder rules + immutable anchors). */
export function deepPrompt(text: string, originalUserGoal: string, roleBoundaries: string): string {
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
export function renderSections(s: CompactionSections): string {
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

const MAX_APPENDED_FILE_OPS = 15;
const DEFAULT_MAX_SUMMARY_CHARS = 4_000;

/** Append compact, deduplicated file ops (prevents ballooning across compaction cycles). */
export function appendFileOps(summary: string, prep: { fileOps?: { read?: Set<string>; edited?: Set<string> } }): string {
  const reads = [...(prep.fileOps?.read ?? [])].filter((f) => f && !summary.includes(f)).slice(-MAX_APPENDED_FILE_OPS);
  const edits = [...(prep.fileOps?.edited ?? [])].filter((f) => f && !summary.includes(f)).slice(-MAX_APPENDED_FILE_OPS);
  if (reads.length === 0 && edits.length === 0) return summary;
  const lines = [
    ...(reads.length ? [`- read (already inspected — do not re-read): ${reads.join(', ')}`] : []),
    ...(edits.length ? [`- edited: ${edits.join(', ')}`] : []),
  ];
  return `${summary}\n${lines.join('\n')}`;
}

/** Cap summary size so repeated compactions never eat the entire context window. */
export function capSummaryLength(summary: string, maxChars = DEFAULT_MAX_SUMMARY_CHARS): string {
  if (!(maxChars > 0) || summary.length <= maxChars) return summary;
  const tailBudget = Math.min(600, Math.floor(maxChars * 0.25));
  const headBudget = Math.max(0, maxChars - tailBudget - 32);
  return `${summary.slice(0, headBudget)}\n...[summary truncated]...\n${summary.slice(-tailBudget)}`;
}

/** Post-check: drop echoed placeholders, deduplicate file ops, and cap total length. */
export function postCheckSummary(
  raw: string,
  prep: { fileOps?: { read?: Set<string>; edited?: Set<string> } },
  maxChars = DEFAULT_MAX_SUMMARY_CHARS,
): string {
  const cleaned = (raw ?? '').split('\n').filter((l) => !isPlaceholderBullet(l)).join('\n');
  const parsed = parseCompactionSummary(cleaned);
  const hasContent = Object.values(parsed.sections).some((b) => b.length > 0);
  const body = hasContent ? renderSections(parsed.sections) : cleaned.trim();
  const cappedBody = capSummaryLength(body, Math.max(800, maxChars - 600));
  return capSummaryLength(appendFileOps(cappedBody, prep), maxChars);
}