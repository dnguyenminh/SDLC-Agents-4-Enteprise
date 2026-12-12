/**
 * SA4E-445 Vòng 6.2.2 (HM6) — the MERGE of the host lines + the LLM lines.
 *
 * THE RULE (requirement A): the FIVE host-grounded sections are NEVER
 * replaced by the LLM. The host line comes FIRST (it is the truth the host
 * can prove) and the LLM line is APPENDED (it only adds depth).
 *
 * THE ONE EXCEPTION: `Next Move`. The host line is the CONTRACT of the turn
 * ("do NOT call any more tools") — a constraint, not a fact ⇒ it must be
 * the LAST line, so nothing the model wrote can be read after it as a
 * command to continue.
 *
 * THE DEDUPE: the same line (normalised: trimmed, lower-cased, spaces
 * collapsed) is shown once — the host line and the LLM line often repeat.
 */
import type { CompactionSections } from './models/compaction-sections.js';

/** The normalised key of a line (the dedupe key). */
function keyOf(line: string): string {
  return line.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Merge the host lines + the LLM lines (the host first, no duplicates).
 *
 * @param host - The grounded lines of the host.
 * @param llm - The lines the LLM wrote.
 * @returns The merged lines (the host first).
 */
export function mergeLines(host: readonly string[], llm: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const line of [...host, ...llm]) {
    const text = (line ?? '').trim();
    if (!text) continue;
    const key = keyOf(text);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

/**
 * The LLM lines of a work-state bucket, LABELLED (`Completed: …`).
 *
 * @param label - The label of the bucket.
 * @param items - The lines the LLM wrote for that bucket.
 * @returns The labelled lines.
 */
export function labelledLines(label: string, items: readonly string[]): string[] {
  const out: string[] = [];
  for (const item of items) {
    const text = (item ?? '').trim();
    if (text) out.push(`${label}: ${text}`);
  }
  return out;
}

/**
 * The work-state lines of the LLM (`completed` / `active` / `blocked`).
 *
 * @param llm - The seven sections of the digest.
 * @returns The labelled lines of the three work-state buckets.
 */
export function llmWorkState(llm: CompactionSections): string[] {
  return [
    ...labelledLines('Completed', llm.completed),
    ...labelledLines('Active', llm.active),
    ...labelledLines('Blocked', llm.blocked),
  ];
}
