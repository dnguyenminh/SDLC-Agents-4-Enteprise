/**
 * SA4E-445 — the HEURISTIC structured handoff of the pi-agent summarizer.
 *
 * (Split out of `summarizer.ts` — the model, the prompt and the heuristic
 * handoff are three concerns; the repo standard keeps every file inside
 * 200 lines and every function inside 20 SLOC.)
 *
 * THE HEURISTIC (no LLM): the classifier regexes decide which sentence
 * belongs to which bucket of the 7-section frame. The buckets are the SAME
 * frame the LLM fills (`shared/compaction-sections.ts`) ⇒ the two paths
 * produce the same shape.
 */
import type { SessionMessage } from './session-compactor';

/** SA4E-445 — per-section caps keep the structured summary compact (net token win). */
const ITEM_MAX_CHARS = 160;
const MAX_ITEMS_PER_SECTION = 4;
const MAX_FILES = 12;
const OBJECTIVE_MAX_CHARS = 220;

/** SA4E-445 — sentence classifiers for the structured handoff (heuristic, no LLM). */
const RE_CONSTRAINT = /\b(must|should|never|required|avoid|don't|do not|ensure|only if|keep|make sure|always)\b/i;
const RE_DECISION = /\b(decided|chose|choose|will use|approach|we'll use|instead|going with|opt for|prefer|settled on)\b/i;
const RE_COMPLETED = /\b(done|fixed|completed|implemented|passed|resolved|deployed|added|removed|✅)\b/i;
const RE_BLOCKED = /\b(error|failed|blocked|cannot|unable|exception|timeout|❌|broken)\b/i;
const RE_NEXT = /\b(next|then|will|need to|todo|plan to|continue|follow up|remaining)\b/i;
const RE_FILE = /(?:[\w.@-]+[\/\\])+[\w.@-]+|[\w-]+\.(?:ts|tsx|js|jsx|py|kt|kts|java|md|json|ya?ml|css|html|sql|go|rs)\b/g;

export interface StructuredHandoff {
  /** What the user ultimately wants (objective). */
  objective: string;
  /** Constraints the user stated (must / never / required / avoid...). */
  requirements: string[];
  /** Choices the assistant made (decided / chose / will use...). */
  decisions: string[];
  /** Work already finished (done / fixed / completed...). */
  completed: string[];
  /** Work in flight / current task. */
  active: string[];
  /** Blockers (error / failed / blocked...). */
  blocked: string[];
  /** What to do next. */
  nextMove: string[];
  /** Files referenced across the conversation. */
  relevantFiles: string[];
  /** Misc critical facts (errors, decisions, constraints). */
  importantContext: string[];
}

/** SA4E-445 — split a message into trimmed sentences/lines. */
export function splitSentences(text: string): string[] {
  return (text ?? '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/^[\s\-*•#>]+/, '').trim())
    .filter((s) => s.length > 0);
}

/** Truncate a text at a char budget (the ellipsis marks the cut). */
export function truncate(text: string | undefined, max: number): string {
  const trimmed = (text ?? '').trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max)}…`;
}

/** Push a sentence into a bucket (the bucket has its own cap). */
function push(into: string[], sentence: string): void {
  if (into.length < MAX_ITEMS_PER_SECTION) into.push(truncate(sentence, ITEM_MAX_CHARS));
}

/** Dedupe a bucket (and cap it again). */
function dedupe(items: string[]): string[] {
  return [...new Set(items)].slice(0, MAX_ITEMS_PER_SECTION);
}

/** The buckets the scan of the message window collects. */
interface Buckets {
  requirements: string[];
  decisions: string[];
  completed: string[];
  blocked: string[];
  nextMove: string[];
  files: Set<string>;
}

/** The empty buckets of the scan. */
function emptyBuckets(): Buckets {
  return {
    requirements: [], decisions: [], completed: [], blocked: [], nextMove: [],
    files: new Set<string>(),
  };
}

/** Scan the message window (the classifiers decide the bucket of a sentence). */
function scanMessages(messages: SessionMessage[]): Buckets {
  const buckets = emptyBuckets();
  for (const msg of messages) {
    const role = msg.role;
    for (const sentence of splitSentences(msg.content)) {
      for (const f of sentence.match(RE_FILE) ?? []) buckets.files.add(f.replace(/\\/g, '/'));
      if (role === 'user' && RE_CONSTRAINT.test(sentence)) push(buckets.requirements, sentence);
      else if (role === 'assistant' && RE_DECISION.test(sentence)) push(buckets.decisions, sentence);
      if (RE_COMPLETED.test(sentence)) push(buckets.completed, sentence);
      if (RE_BLOCKED.test(sentence)) push(buckets.blocked, sentence);
      if (RE_NEXT.test(sentence)) push(buckets.nextMove, sentence);
    }
  }
  return buckets;
}

/** SA4E-445 — build a structured handoff from the message window (heuristic). */
export function buildStructuredHandoff(messages: SessionMessage[]): StructuredHandoff {
  const buckets = scanMessages(messages);
  const firstUser = messages.find((m) => m.role === 'user')?.content ?? '';
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant')?.content ?? '';
  const nextMove = buckets.nextMove.length
    ? dedupe(buckets.nextMove)
    : (lastAssistant ? [truncate(lastAssistant, ITEM_MAX_CHARS)] : []);
  return {
    objective: truncate(firstUser, OBJECTIVE_MAX_CHARS),
    requirements: dedupe(buckets.requirements),
    decisions: dedupe(buckets.decisions),
    completed: dedupe(buckets.completed),
    active: lastUser ? [truncate(lastUser, ITEM_MAX_CHARS)] : [],
    blocked: dedupe(buckets.blocked),
    nextMove,
    relevantFiles: [...buckets.files].slice(0, MAX_FILES),
    importantContext: dedupe([...buckets.decisions.slice(0, 2), ...buckets.blocked.slice(0, 2)]),
  };
}

/** SA4E-445 — render the structured handoff as compact markdown. */
export function renderStructuredHandoff(s: StructuredHandoff): string {
  const bullets = (items: string[]): string => (items.length > 0 ? items.map((i) => `- ${i}`).join('\n') : '- (none)');
  return [
    '[compaction] STRUCTURED HANDOFF',
    `## Objective\n${s.objective || '(not captured)'}`,
    `## Requirements\n${bullets(s.requirements)}`,
    `## Decisions\n${bullets(s.decisions)}`,
    `## Work State`,
    `### Completed\n${bullets(s.completed)}`,
    `### Active\n${bullets(s.active)}`,
    `### Blocked\n${bullets(s.blocked)}`,
    `## Next Move\n${bullets(s.nextMove)}`,
    `## Relevant Files\n${bullets(s.relevantFiles)}`,
    `## Important Context\n${bullets(s.importantContext)}`,
  ].join('\n');
}
