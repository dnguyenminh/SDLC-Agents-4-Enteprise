/**
 * SA4E-445 — the SCANNER of the Real-LLM E2E watcher.
 *
 * It turns ONE transcript record into the observations of the progress log
 * (the milestones + the failures). The patterns are the SAME ones the gate
 * uses (`scripts/uat/live-e2e-gate-checks.mjs`) ⇒ the progress log and the
 * verdict can never disagree about what a failure is.
 */
import type { Observation } from './live-e2e-watcher-types.js';

/** The marker of a compacted `mem_search` result. */
export const MEM_COMPACT_MARKER = '[MEM_SEARCH COMPACTED]';

/** The environment-level failures (the endpoint died). */
const ENV_FAILURE = /500\s+proxy|fetch failed|ECONNREFUSED/i;
/** The context-overflow failure (the model window was wrong). */
const OVERFLOW = /exceed_context_size_error/i;
/** The HTTP-level rejection (400). */
const HTTP_400 = /(?:"code"\s*:\s*400|\b400:\s*\{|HTTP\s+400|status(?:Code)?\s*[:=]\s*400)/i;
/** The tools whose appearance is a pipeline milestone. */
const TRACKED_TOOLS = ['mem_search', 'mem_ingest', 'mem_get', 'worker_findings_recall', 'submit_finding'];

/** ONE transcript record (only the fields the scanner reads). */
export interface ScanRecord {
  timestamp?: unknown;
  message?: { content?: unknown; errorMessage?: string };
}

/** The text of the content blocks of ONE message. */
export function textOfContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((b) => (typeof (b as { text?: unknown })?.text === 'string' ? (b as { text: string }).text : ''))
    .join(' ');
}

/** The error text of ONE message (the SDK keeps it beside the content). */
export function errorTextOf(message: ScanRecord['message']): string {
  return `${message?.errorMessage ?? ''} ${textOfContent(message?.content)}`;
}

/**
 * Is this transcript a member of THIS run?
 *
 * A worker carries the literal "from coordinator tab: <coordTabId>"; the
 * coordinator carries the "[AUTO-DELEGATION]" marker AND the prompt of THIS
 * run. The transcripts of the OLD runs are NEVER part of the log of THIS run.
 *
 * WHY the prompt key: the "[AUTO-DELEGATION]" marker alone also matches the
 * transcripts of the other runs of the same day — the prompt is what makes
 * the coordinator of THIS run unambiguous.
 */
export function isRunMember(head: string, coordTabId: string, promptKey = ''): boolean {
  if (head.includes(coordTabId)) return true;
  if (!head.includes('[AUTO-DELEGATION]')) return false;
  return promptKey ? head.includes(promptKey) : true;
}

/** The tracked tool names used in ONE message. */
function toolNamesOf(content: unknown): string[] {
  if (!Array.isArray(content)) return [];
  return content
    .map((b) => String((b as { name?: unknown })?.name ?? ''))
    .filter((n) => TRACKED_TOOLS.includes(n));
}

/** The tool-use observations of ONE message. */
function toolObservations(content: unknown, file: string, at: number): Observation[] {
  return toolNamesOf(content).map((name) => ({ at, kind: 'tool:use', detail: name, meta: { file } }));
}

/** The mem_search compaction observation of ONE message (empty when not compacted). */
function compactionObservations(content: unknown, file: string, at: number): Observation[] {
  if (!textOfContent(content).includes(MEM_COMPACT_MARKER)) return [];
  return [{ at, kind: 'mem:compacted', detail: 'mem_search result compacted', meta: { file } }];
}

/** The failure observation of ONE message (empty when the message is healthy). */
function errorObservations(message: ScanRecord['message'], file: string, at: number): Observation[] {
  const text = errorTextOf(message);
  if (!ENV_FAILURE.test(text) && !OVERFLOW.test(text) && !HTTP_400.test(text)) return [];
  return [{ at, kind: 'error', detail: text.slice(0, 300), meta: { file } }];
}

/** The observations of ONE transcript record. */
export function scanRecord(rec: ScanRecord, file: string): Observation[] {
  if (!rec?.message) return [];
  const at = Date.parse(String(rec.timestamp ?? '')) || Date.now();
  const content = rec.message.content;
  return [
    ...toolObservations(content, file, at),
    ...compactionObservations(content, file, at),
    ...errorObservations(rec.message, file, at),
  ];
}
