/**
 * SA4E-454 — Routing KB Recall module.
 * Recall routing lessons from KB before deciding strategy.
 * Fail-open: returns [] on any error (KB offline, timeout, parse fail).
 *
 * SA4E-454 review fixes: the KB call is bounded by a REAL `withTimeout`
 * (Promise.race + clearTimeout in finally — the old AbortController was never
 * wired into the call and its timer leaked on throw), and the token budget is
 * ACCUMULATED across lessons (Σ tokens ≤ budgetTokens — the old per-lesson
 * filter could overshoot the budget many times over).
 */
import type { WorkerFindingsKbPort } from './worker-findings-kb-port.js';
import { debugLog } from '../../debug-logger.js';

/** A routing lesson retrieved from KB. */
export interface RoutingLesson {
  id?: string;
  type: 'LESSON_LEARNED';
  content: string;
  tags: string[];
  summary?: string;
  source?: string;
}

const KB_TIMEOUT_MS = 3000;
const RECALL_LIMIT = 5;

/**
 * Recall routing lessons from KB before the strategy decision.
 * @param task - the user task/message
 * @param history - optional conversation history for context
 * @param budgetTokens - total token budget for the injected lessons
 * @param kb - KB port (fail-open when absent)
 * @returns lessons (empty when KB unavailable/error/timeout)
 */
export async function recallRoutingLessons(
  task: string,
  history?: ReadonlyArray<{ role: string; content: string }>,
  budgetTokens?: number,
  kb?: WorkerFindingsKbPort,
): Promise<RoutingLesson[]> {
  if (!kb) return [];
  const recentContext = history && history.length > 0
    ? history.slice(-3).map((h) => h.content).join(' ')
    : '';
  const query = `routing strategy ${task} ${recentContext}`.trim().replace(/\s+/g, ' ');
  try {
    const response = await withTimeout(
      kb.callTool('mem_search', {
        query,
        type: 'LESSON_LEARNED',
        tags: 'routing,proven-pattern',
        limit: RECALL_LIMIT,
        detail: true,
      }),
      KB_TIMEOUT_MS,
    );
    const lessons = parseKbResponse(response);
    return withinBudget(lessons, budgetTokens);
  } catch (err) {
    debugLog(`[RoutingKB] recall failed: ${(err as Error)?.message ?? err}`);
    return [];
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

/**
 * SA4E-454 fix: keep lessons while the ACCUMULATED token cost stays within
 * the budget — the total injected text never exceeds `budgetTokens`.
 * A lesson that does not fit is skipped (a smaller later one may still fit).
 */
function withinBudget(lessons: RoutingLesson[], budgetTokens?: number): RoutingLesson[] {
  if (!budgetTokens || budgetTokens <= 0) return lessons;
  const selected: RoutingLesson[] = [];
  let usedTokens = 0;
  for (const lesson of lessons) {
    const cost = estimateTokens(lesson.content);
    if (usedTokens + cost > budgetTokens) continue;
    selected.push(lesson);
    usedTokens += cost;
  }
  return selected;
}

/** Parse KB response (JSON array, single object, or plain text) into lessons. */
function parseKbResponse(response: string): RoutingLesson[] {
  try {
    const parsed = JSON.parse(response);
    if (Array.isArray(parsed)) return parsed.map(toLesson);
    if (parsed && typeof parsed === 'object' && typeof parsed.content === 'string') return [toLesson(parsed)];
  } catch {
    if (response && response.trim().length > 0) {
      return [{ type: 'LESSON_LEARNED', content: response.trim(), tags: ['routing', 'proven-pattern'] }];
    }
  }
  return [];
}

/** Coerce one raw KB entry into a RoutingLesson (never throws). */
function toLesson(item: Record<string, unknown>): RoutingLesson {
  const rawTags = item.tags;
  return {
    id: typeof item.id === 'string' || typeof item.id === 'number' ? String(item.id) : undefined,
    type: 'LESSON_LEARNED',
    content: typeof item.content === 'string' ? item.content : JSON.stringify(item),
    tags: Array.isArray(rawTags) ? rawTags.map(String) : typeof rawTags === 'string' ? rawTags.split(',') : [],
    summary: typeof item.summary === 'string' ? item.summary : undefined,
    source: typeof item.source === 'string' ? item.source : undefined,
  };
}

/** Estimate tokens using the 4:1 char:token ratio. */
function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

/** Format lessons for prompt injection. */
export function formatRoutingLessons(lessons: RoutingLesson[]): string {
  if (!lessons || lessons.length === 0) return '';
  const entries = lessons.map((l) => `- ${l.content}`).join('\n');
  return `Routing precedents from KB:\n${entries}\n`;
}
