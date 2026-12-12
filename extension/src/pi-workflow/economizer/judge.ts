/**
 * The paid judge and the redirect writer (SA4E-445 B1).
 *
 * Port of TokenEconomizer `tokeneconomizer/loopguard/judge.py`. Both read the
 * same leakage-safe digest of the agent's recent actions (commands, searches,
 * edited file basenames, error signatures — never file contents or the task
 * text). The judge decides stuck-versus-productive when the FREE gate is open;
 * the writer turns the redirect from a count template into one that names the
 * pattern it sees.
 *
 * Every call reports its effective-token cost so the caller can charge it to
 * the ledger, and every failure falls back to the free path — a broken judge
 * must never break a turn.
 */
import type { JudgeRunner, JudgeVerdict } from './models.js';

/** The system prompt of the stuck judge. */
export const STUCK_JUDGE_SYSTEM =
  'You monitor an AI coding agent that is partway through ONE task in a software repo. ' +
  'A cheap heuristic flagged its recent process as a possible UNPRODUCTIVE LOOP. Read ' +
  'the leakage-safe digest of its RECENT actions and judge whether it is genuinely ' +
  'STUCK — repeating the same kind of edit/test/failure with no progress toward green ' +
  'tests, unlikely to recover if it keeps going the same way — versus still making ' +
  'real progress (changing failures, narrowing the problem, exploring new hypotheses).\n\n' +
  'Judge ONLY the workflow from the digest; do NOT infer the task\'s solution or which ' +
  'lines to change. Favor SPARING (stuck=false) when there is any sign of progress; ' +
  'only return stuck=true with high confidence for a clear, repetitive dead-end.\n' +
  'Return ONLY a JSON object: {"stuck": bool, "confidence": <0.0-1.0>, ' +
  '"reason": "<short leakage-safe justification>"}.';

/** The system prompt of the redirect writer. */
export const NUDGE_WRITER_SYSTEM =
  'An AI coding agent is stuck in a REPETITIVE, UNPRODUCTIVE loop partway through one ' +
  'task in a software repo. You are given a leakage-safe digest of its RECENT ACTIONS ' +
  'only (tool names, shell commands, searched patterns, edited file BASENAMES, and ' +
  'error SIGNATURES — never file contents or the task description). Write a SHORT ' +
  'redirect (2-4 sentences) addressed to the agent that: (1) names the specific ' +
  'repetitive pattern you actually see in the digest (e.g. re-editing the same file, ' +
  're-running the same test to the same failure); (2) proposes a MATERIALLY DIFFERENT ' +
  'next step (a different file/root-cause to consider, re-reading the failing test\'s ' +
  'expectation, verifying a new hypothesis before editing again).\n' +
  'HARD CONSTRAINTS: Do NOT tell it to stop, give up, or reduce effort — only redirect. ' +
  'Do NOT infer the task\'s solution, name specific line numbers to change, or reference ' +
  'any code/identifier you cannot see in the digest. Output ONLY the redirect as plain ' +
  'text — no preamble, no JSON, no headings.';

/** Extracts the first JSON object found in a model reply. */
export function parseJsonObject(raw: string): Record<string, unknown> | undefined {
  const match = /\{[\s\S]*\}/.exec(raw ?? '');
  if (!match) return undefined;
  try {
    const parsed = JSON.parse(match[0]) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The sampled stuck judge.
 * `stuck = null` on any failure — the caller treats null/ambiguous by sparing
 * the turn (the FREE gate and the hard backstop still apply).
 */
export async function llmStuckJudge(digest: string, runner?: JudgeRunner): Promise<JudgeVerdict> {
  if (!runner || !digest) return { stuck: null, confidence: 0, reason: 'no-runner', tokens: 0 };
  const prompt = `${STUCK_JUDGE_SYSTEM}\n\nRecent process digest:\n${digest}\n\nReturn the JSON verdict:`;
  let raw = '';
  let tokens = 0;
  try {
    const result = await runner(prompt);
    raw = result.raw ?? '';
    tokens = result.tokens ?? 0;
  } catch (err) {
    const reason = `runner-error:${err instanceof Error ? err.message : String(err)}`.slice(0, 60);
    return { stuck: null, confidence: 0, reason, tokens: 0 };
  }
  return parseVerdict(raw, tokens);
}

/** Parses the judge's JSON reply into a verdict. */
export function parseVerdict(raw: string, tokens: number): JudgeVerdict {
  const verdict: JudgeVerdict = { stuck: null, confidence: 0, reason: '', tokens };
  const obj = parseJsonObject(raw);
  if (!obj) return verdict;
  if (obj.stuck !== undefined && obj.stuck !== null) verdict.stuck = Boolean(obj.stuck);
  const confidence = Number(obj.confidence ?? 0);
  verdict.confidence = Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0;
  verdict.reason = String(obj.reason ?? '').slice(0, 160);
  return verdict;
}

/**
 * The sampled redirect writer. On any failure it returns an empty text, so
 * the caller falls back to the free `nudgeText` template.
 */
export async function llmNudgeWriter(
  digest: string,
  runner?: JudgeRunner,
): Promise<{ text: string; tokens: number }> {
  if (!runner || !digest) return { text: '', tokens: 0 };
  const prompt = `${NUDGE_WRITER_SYSTEM}\n\nRecent process digest:\n${digest}\n\nWrite the redirect:`;
  try {
    const result = await runner(prompt);
    const text = (result.raw ?? '').trim();
    if (!text) return { text: '', tokens: result.tokens ?? 0 };
    return { text: text.slice(0, 1200), tokens: result.tokens ?? 0 };
  } catch {
    return { text: '', tokens: 0 };
  }
}
