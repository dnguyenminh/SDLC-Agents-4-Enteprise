/**
 * SA4E-421 (Wave 4) — Extension-local Scratchpad Format & Score-Based Eviction.
 * Pure TS port of backend/src/engine/scratchpad/{scratchpad,eviction}.ts.
 */

export const EVICTION_AGE_WEIGHT = 200;
export const EVICTION_REFERENCE_CREDIT = 1000;
export const EVICTION_THRESHOLD = 0.75;
export const EVICTION_TARGET = 0.7;

export interface ScratchpadItem { location: string; note: string; }
export interface Scratchpad { goal: string; deadEnds: ScratchpadItem[]; facts: ScratchpadItem[]; plan: string; }

export class ScratchpadError extends Error {
  constructor(public readonly reason: string) {
    super(`SCRATCHPAD_REQUIRED: ${reason}`);
    this.name = 'ScratchpadError';
  }
}

export interface EvictionItem {
  toolCallId: string;
  role: 'tool' | 'assistant' | 'user';
  content: string;
  ageTurns: number;
  tokenCount?: number;
  evidenceIds?: string[];
  referencedInLastThought?: boolean;
  inUse?: boolean;
  exempt?: boolean;
  evicted?: boolean;
}

export interface BatchEvictOptions {
  threshold?: number;
  target?: number;
  exemptEvidenceIds?: ReadonlySet<string>;
  estimateTokens?: (text: string) => number;
}

export interface BatchEvictResult {
  messages: EvictionItem[];
  evictedToolCallIds: string[];
  exemptedToolCallIds: string[];
  tokensBefore: number;
  tokensAfter: number;
  batchTriggered: boolean;
}

const SECTIONS = ['Goal', 'DeadEnds', 'Facts', 'Plan'] as const;
const EVIDENCE_REF_RE = /(?:\b(?:evidence|chunk):|\bRESULT_ID:\s*)([A-Za-z0-9._:-]+)/gi;

export const estimateScratchpadTokens = (text: string): number => Math.ceil((text ?? '').length / 4);
export const tombstoneText = (toolCallId: string): string => `[evicted tool_call_id=${toolCallId}]`;
export const isEvictedTombstone = (text: string, toolCallId?: string): boolean =>
  text.trim().startsWith(`[evicted tool_call_id=${toolCallId ?? ''}`);

interface ResultEnvelope { status?: unknown; filePath?: unknown; startLine?: unknown; endLine?: unknown }
function resultEnvelope(content: string): ResultEnvelope {
  try {
    const value = JSON.parse(content) as unknown;
    return value && typeof value === 'object' ? value as ResultEnvelope : {};
  } catch { return {}; }
}

/** Render an eviction without making a successful read look like a failure. */
export function tombstoneTextFor(item: Pick<EvictionItem, 'toolCallId' | 'content'>): string {
  const envelope = resultEnvelope(item.content);
  if (envelope.status !== 'ok') return tombstoneText(item.toolCallId);
  const { filePath, startLine, endLine } = envelope;
  if (typeof filePath === 'string' && Number.isFinite(startLine) && Number.isFinite(endLine)) {
    return `[evicted tool_call_id=${item.toolCallId} — OK: already read ${filePath}:${startLine}-${endLine} earlier; content moved to TempKB to save context, NOT a read failure or abort]`;
  }
  return `[evicted tool_call_id=${item.toolCallId} — OK: earlier tool output moved to TempKB to save context, NOT an error]`;
}

export const tombstoneTokens = (toolCallId: string, tokenFn = estimateScratchpadTokens): number =>
  tokenFn(tombstoneText(toolCallId));

function sectionValue(body: string, label: string): string | null {
  const re = new RegExp(`\\*\\s*${label}\\s*:\\s*([\\s\\S]*?)(?=\\n\\*\\s*(?:Goal|DeadEnds|Facts|Plan)\\s*:|</scratchpad>|$)`, 'i');
  const m = body.match(re);
  return m ? m[1].trim() : null;
}

function parseItems(value: string | null): ScratchpadItem[] {
  if (!value) return [];
  return value.split(';').map((p) => p.trim()).filter(Boolean).map((part) => {
    const arrow = part.indexOf('->');
    return arrow === -1 ? { location: part, note: '' } : { location: part.slice(0, arrow).trim(), note: part.slice(arrow + 2).trim() };
  });
}

/** Parse a `<scratchpad>...</scratchpad>` block; throws ScratchpadError when malformed. */
export function parseScratchpad(text: string): Scratchpad {
  const block = text.match(/<scratchpad>([\s\S]*?)<\/scratchpad>/i);
  if (!block) throw new ScratchpadError('block <scratchpad> ... </scratchpad> not found');
  const body = block[1];
  const missing = SECTIONS.filter((s) => sectionValue(body, s) === null);
  if (missing.length > 0) throw new ScratchpadError(`missing sections: ${missing.join(', ')}`);
  const goal = sectionValue(body, 'Goal') ?? '';
  if (goal.split(/[.!?]+(?:\s+|$)/).filter((s) => s.trim()).length > 1) {
    throw new ScratchpadError('Goal must be a single sentence');
  }
  return {
    goal,
    deadEnds: parseItems(sectionValue(body, 'DeadEnds')),
    facts: parseItems(sectionValue(body, 'Facts')),
    plan: sectionValue(body, 'Plan') ?? '',
  };
}

/** Render a Scratchpad back to canonical text (round-trip safe). */
export function renderScratchpad(sp: Scratchpad): string {
  const fmt = (list: ScratchpadItem[]) =>
    list.length === 0 ? 'none' : list.map((i) => `${i.location} -> ${i.note}`).join('; ');
  return ['<scratchpad>', `* Goal: ${sp.goal}`, `* DeadEnds: ${fmt(sp.deadEnds)}`, `* Facts: ${fmt(sp.facts)}`, `* Plan: ${sp.plan}`, '</scratchpad>'].join('\n');
}

/** Assert the assistant text preceding a tool call ends with a valid `<scratchpad>` block. */
export function assertScratchpadBeforeToolCall(assistantMessage: string): void {
  const tail = assistantMessage.trimEnd();
  if (!/<scratchpad>[\s\S]*?<\/scratchpad>\s*$/i.test(tail)) {
    throw new ScratchpadError('no scratchpad block at the end of the message preceding a tool call');
  }
  parseScratchpad(tail);
}

/** Extract evidence IDs (`evidence:<id>`, `chunk:<id>`, `RESULT_ID:<id>`) referenced in scratchpad. */
export function referencedEvidenceIds(sp: Scratchpad | string): Set<string> {
  const text = typeof sp === 'string' ? sp : renderScratchpad(sp);
  const ids = new Set<string>();
  const re = new RegExp(EVIDENCE_REF_RE.source, EVIDENCE_REF_RE.flags);
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) ids.add(m[1]);
  return ids;
}

function itemTokens(item: EvictionItem, tokenFn = estimateScratchpadTokens): number {
  return item.evicted ? tokenFn(item.content) : (item.tokenCount ?? tokenFn(item.content));
}

/** S_evict = (Age_in_Turns * 200) + Token_Count - (Is_Referenced ? 1000 : 0). */
export function evictionScore(item: EvictionItem, exempt = false, tokenFn = estimateScratchpadTokens): number {
  if (exempt || item.exempt || item.inUse || item.evicted) return Number.NEGATIVE_INFINITY;
  const refCredit = item.referencedInLastThought ? EVICTION_REFERENCE_CREDIT : 0;
  return item.ageTurns * EVICTION_AGE_WEIGHT + itemTokens(item, tokenFn) - refCredit;
}

function isExempt(item: EvictionItem, exemptIds?: ReadonlySet<string>): boolean {
  if (item.role !== 'tool' || item.inUse || item.exempt || item.evicted) return true;
  return !!exemptIds && (exemptIds.has(item.toolCallId) || (item.evidenceIds ?? []).some((id) => exemptIds.has(id)));
}

function rankEvictable(items: ReadonlyArray<EvictionItem>, exemptIds: ReadonlySet<string> | undefined, tokenFn: (t: string) => number) {
  return items
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => !isExempt(item, exemptIds))
    .map(({ item, idx }) => ({ item, idx, score: evictionScore(item, false, tokenFn) }))
    .sort((a, b) => b.score - a.score);
}

/** Batch-evict highest-score tool items at >threshold (75%) down to <=target (70%). */
export function batchEvict(items: ReadonlyArray<EvictionItem>, budgetTokens: number, opts: BatchEvictOptions = {}): BatchEvictResult {
  const threshold = opts.threshold ?? EVICTION_THRESHOLD, target = opts.target ?? EVICTION_TARGET;
  const tokenFn = opts.estimateTokens ?? estimateScratchpadTokens;
  const sum = (arr: ReadonlyArray<EvictionItem>) => arr.reduce((s, it) => s + itemTokens(it, tokenFn), 0);
  const tokensBefore = sum(items);
  const exempted = items.filter((m) => m.role === 'tool' && isExempt(m, opts.exemptEvidenceIds)).map((m) => m.toolCallId);
  if (tokensBefore <= budgetTokens * threshold) {
    return { messages: [...items], evictedToolCallIds: [], exemptedToolCallIds: exempted, tokensBefore, tokensAfter: tokensBefore, batchTriggered: false };
  }
  const out = [...items];
  const evictedToolCallIds: string[] = [];
  let current = tokensBefore;
  for (const { item, idx } of rankEvictable(items, opts.exemptEvidenceIds, tokenFn)) {
    if (current <= budgetTokens * target) break;
    const tomb = tombstoneTextFor(item);
    const tombTok = tokenFn(tomb);
    current -= itemTokens(out[idx], tokenFn) - tombTok;
    out[idx] = { ...out[idx], content: tomb, tokenCount: tombTok, evicted: true };
    evictedToolCallIds.push(item.toolCallId);
  }
  return { messages: out, evictedToolCallIds, exemptedToolCallIds: exempted, tokensBefore, tokensAfter: sum(out), batchTriggered: true };
}
