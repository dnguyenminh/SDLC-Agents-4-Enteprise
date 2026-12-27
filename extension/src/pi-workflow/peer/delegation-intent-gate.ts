/**
 * SA4E-454 — the DETERMINISTIC intent pre-filter of the auto-delegation.
 *
 * WHY: the Harness v2 turns auto-delegation ON at EVERY context window, so
 * the gate must not fire on every message. This module is the 0 ms, LLM-FREE
 * pre-filter that answers ONE question: does the task carry a COORDINATION /
 * REVIEW / AUDIT / MULTI-SCOPE intent?
 *
 *   - TRUE  → the task asks for a team, a sweep, a review or a defect hunt
 *              across many units ⇒ the strategy decider is worth its call.
 *   - FALSE → a plain Q&A ("explain the Observer pattern", "ask one question",
 *              a greeting) ⇒ Direct Mode with ZERO overhead.
 *
 * A bare "review" is NOT enough — the intent must be MULTI-SCOPE (a breadth
 * marker: the whole tree, many files, a repository, a sweep …). A task that
 * is phrased as a QUESTION stays Direct unless it also names a wide scope.
 */

/** Normalise the task: lowercase + strip the Vietnamese diacritics. */
function normalizeTask(task: string): string {
  if (typeof task !== 'string') return '';
  return task
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The task asks for a TEAM / a parallel effort. */
const COORDINATION_RE = /\b(phoi hop|phoi-hop|coordination|team|parallel|song song|chia task|chia nhieu|delegate|nhiieu worker|multi[- ]?agent)\b/;

/** The task names a WIDE scope (the whole tree, many files, a repository…). */
const BREADTH_RE = /\b(toan bo|tat ca|toan he thong|toan dien|da pham vi|pham vi|quyet|quet|all|every|across|multi|nhieu|cac file|cac module|cac thu muc|theo file|theo thu muc|tung file|tung module|repository|repo|project|workspace|codebase|end[- ]to[- ]end|e2e|full)\b/;

/** The task is phrased as a QUESTION (a Q&A stays Direct). */
const QUESTION_RE = /\b(giai thich|explain|la gi|define|dinh nghia|nghia la|hoi|ask|khac nhau|difference|lam sao|co \w+ khong)\b|\?\s*$/;

/** The task points at ONE concrete thing ("review code này" — no multi-scope). */
const SINGLE_SCOPE_RE = /\b(nay|this|these|those|here)\b/;

/** The task asks for a deep review (inherently multi-scope). */
const DEEP_REVIEW_RE = /\b(audit|doi chieu|kiem toan|compliance)\b/;

/** The task asks for a review / a defect hunt. */
const REVIEW_RE = /\b(review|kiem tra|check|soat lop|soat loi|tim loi|tim bug|phat hien loi|hien loi|bug|defect|smell|regression|phan tich|danh gia|fix|sua loi)\b/;

/** The task names AT LEAST ONE unit of work (a file, a module, a directory…). */
const SCOPE_HINT_RE = /\b(file|module|src|backend|frontend|extension|server|client|thu muc|folder|directory|service|component|package|class|function|method|api|code|script|tests?)\b/;

/**
 * Does the task need the delegation check? DETERMINISTIC, 0 ms, no LLM.
 * @param task - The raw user request of the turn.
 */
export function needsDelegationCheck(task: string): boolean {
  const t = normalizeTask(task);
  if (!t) return false;
  if (COORDINATION_RE.test(t)) return true;
  if (BREADTH_RE.test(t)) return true;
  if (QUESTION_RE.test(t)) return false;
  if (DEEP_REVIEW_RE.test(t)) return true;
  if (SINGLE_SCOPE_RE.test(t)) return false;
  return REVIEW_RE.test(t) && SCOPE_HINT_RE.test(t);
}
