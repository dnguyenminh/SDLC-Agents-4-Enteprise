/**
 * SA4E-454 — Routing KB Persist module.
 * Distill routing decisions into KB lessons with dedup/supersede.
 * Fail-open: silently skip on error, log debug info.
 *
 * SA4E-454 review fixes: similarity is word-token JACCARD on
 * `situation + betterApproach` (the old unique-character overlap matched any
 * two English texts and deduped wrongly); a SUPERSEDES marker is attached ONLY
 * when an existing lesson has a SIMILAR situation (≥ 0.6) with a clearly
 * DIFFERENT better-approach (< 0.6) — and only among `routing,proven-pattern`
 * lessons; every KB call is bounded by a real `withTimeout`.
 */
import type { WorkerFindingsKbPort } from './worker-findings-kb-port.js';
import { debugLog } from '../../debug-logger.js';

export interface RoutingLessonInput {
  situation: string;
  wrongApproach: string;
  betterApproach: string;
  evidence: string;
  confidence: 'high' | 'medium' | 'low';
}

const KB_TIMEOUT_MS = 3000;
const DEDUP_JACCARD = 0.85;
const SITUATION_JACCARD = 0.6;
const APPROACH_DIFF_JACCARD = 0.6;
const PERSIST_TAGS = 'routing,strategy,proven-pattern';

/**
 * Persist a routing lesson to KB with dedup/supersede.
 * @param lesson - the lesson to persist
 * @param source - source identifier (e.g. tabId)
 * @param kb - KB port (fail-open when absent)
 * @returns the persisted (or existing deduped) lesson ID, undefined if skipped
 */
export async function persistRoutingLesson(
  lesson: RoutingLessonInput,
  source: string,
  kb?: WorkerFindingsKbPort,
): Promise<string | undefined> {
  if (!kb) {
    debugLog('[RoutingPersist] skipped — no KB available');
    return undefined;
  }
  const content = formatLessonForKb(lesson);
  try {
    const existingId = await checkExistingLesson(kb, lesson);
    if (existingId) {
      debugLog(`[RoutingPersist] deduped — lesson similar to ${existingId}`);
      return existingId;
    }
    const conflictId = await checkConflictLesson(kb, lesson);
    const finalContent = conflictId ? `[SUPERSEDES #${conflictId}] ${content}` : content;
    const response = await withTimeout(
      kb.callTool('mem_ingest', { content: finalContent, type: 'LESSON_LEARNED', source, tags: PERSIST_TAGS }),
      KB_TIMEOUT_MS,
    );
    const lessonId = parseLessonId(response);
    debugLog(`[RoutingPersist] persisted id=${lessonId}${conflictId ? ` (supersedes #${conflictId})` : ''}`);
    return lessonId;
  } catch (err) {
    debugLog(`[RoutingPersist] failed: ${(err as Error)?.message ?? err}`);
    return undefined;
  }
}

/** Race a promise against a real timeout (timer always cleared in finally). */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`KB timeout after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Format lesson for KB storage (the canonical line labels). */
function formatLessonForKb(lesson: RoutingLessonInput): string {
  return `Situation: ${lesson.situation}\nWrong Approach: ${lesson.wrongApproach}\nBetter Approach: ${lesson.betterApproach}\nEvidence: ${lesson.evidence}\nConfidence: ${lesson.confidence}`;
}

/** Search the routing lessons tagged with the SAME tag set. */
async function searchRoutingLessons(kb: WorkerFindingsKbPort, query: string, limit: number): Promise<Record<string, unknown>[]> {
  try {
    const response = await withTimeout(
      kb.callTool('mem_search', { query, type: 'LESSON_LEARNED', tags: 'routing,proven-pattern', limit }),
      KB_TIMEOUT_MS,
    );
    const parsed: unknown = JSON.parse(response);
    return Array.isArray(parsed) ? parsed.filter((e): e is Record<string, unknown> => !!e && typeof e === 'object') : [];
  } catch {
    return []; // fail-open
  }
}

/** Skip when a near-identical lesson already exists (Jaccard ≥ 0.85). */
async function checkExistingLesson(kb: WorkerFindingsKbPort, lesson: RoutingLessonInput): Promise<string | undefined> {
  const entries = await searchRoutingLessons(kb, lesson.situation.slice(0, 100), 3);
  for (const entry of entries) {
    const existing = lessonFieldsOf(String(entry.content ?? ''));
    const sim = jaccard(`${lesson.situation} ${lesson.betterApproach}`, `${existing.situation} ${existing.betterApproach}`);
    if (sim >= DEDUP_JACCARD) return entry.id === undefined ? undefined : String(entry.id);
  }
  return undefined;
}

/**
 * Supersede ONLY a real contradiction: same situation (≥ 0.6) with a clearly
 * different better-approach (< 0.6) among routing,proven-pattern lessons.
 */
async function checkConflictLesson(kb: WorkerFindingsKbPort, lesson: RoutingLessonInput): Promise<string | undefined> {
  const entries = await searchRoutingLessons(kb, lesson.situation, 5);
  for (const entry of entries) {
    if (entry.id === undefined) continue;
    const existing = lessonFieldsOf(String(entry.content ?? ''));
    const sameSituation = jaccard(lesson.situation, existing.situation) >= SITUATION_JACCARD;
    const approachDiffers = jaccard(lesson.betterApproach, existing.betterApproach) < APPROACH_DIFF_JACCARD;
    if (sameSituation && approachDiffers) return String(entry.id);
  }
  return undefined;
}

/** Extract the Situation / Better Approach lines from a stored lesson text. */
function lessonFieldsOf(text: string): { situation: string; betterApproach: string } {
  return { situation: extractField(text, 'Situation'), betterApproach: extractField(text, 'Better Approach') };
}

/** The value of `Label: value` on the first matching line ('' when absent). */
function extractField(text: string, label: string): string {
  const line = String(text ?? '').split('\n').find((l) => l.startsWith(`${label}:`));
  return line ? line.slice(label.length + 1).trim() : '';
}

/**
 * SA4E-454 fix: word-token Jaccard similarity — lowercase, split on anything
 * that is not a unicode letter/number, drop empty tokens.
 */
function jaccard(a: string, b: string): number {
  const ta = tokenize(a);
  const tb = tokenize(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let intersection = 0;
  for (const token of ta) if (tb.has(token)) intersection++;
  return intersection / (ta.size + tb.size - intersection);
}

/** Lowercase word tokens of a text (unicode letters/numbers only). */
function tokenize(text: string): Set<string> {
  const words = String(text ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 0);
  return new Set(words);
}

/** Parse the KB ingest reply for the stored entry ID. */
function parseLessonId(response: string): string | undefined {
  try {
    const parsed = JSON.parse(response) as { id?: unknown; entryId?: unknown };
    if (typeof parsed?.id === 'string' || typeof parsed?.id === 'number') return String(parsed.id);
    if (typeof parsed?.entryId === 'string' || typeof parsed?.entryId === 'number') return String(parsed.entryId);
    return undefined;
  } catch {
    return undefined;
  }
}
