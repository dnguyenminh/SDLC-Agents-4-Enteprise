/**
 * CHAT-LOOP-CONT — stream-loop auto-continuation builders (pure, no imports).
 *
 * Root cause this serves (UAT: the "thinking block stops halfway" bug): a
 * degenerating stream prints the same fragment over and over until the model
 * hits the OUTPUT token limit (`finish_reason: "length"`), which settles the
 * turn SILENTLY — the thinking block just ends mid-sentence with no error and
 * no continuation. Degeneration is what burns the output budget fast, which
 * is why the stop always lands inside a repetition spiral.
 *
 * The fix contract (user decision): on a detected stream loop the degenerate
 * generation is ABORTED and ONE fresh continuation message is sent to the
 * SAME session — the turn CONTINUES instead of stopping. The continuation is
 * anchored on the model's own last coherent reasoning (monitor.uniqueTail) so
 * it resumes instead of restarting, and it explicitly forbids repeating the
 * loop. Bounded: at most `maxContinues` attempts per user turn (setting
 * `sdlcAgents.chat.streamLoopMaxContinues`, default 1); when exhausted the
 * turn ends with a VISIBLE stop notice — never a silent cut.
 */

/** Which streamed surface degenerated. */
export type StreamLoopKind = 'thinking' | 'answer';

export const DEFAULT_STREAM_LOOP_MAX_CONTINUES = 3;

/** Normalize a raw setting value into a safe attempt budget (>= 0, floored). */
export function normalizeStreamLoopMaxContinues(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_STREAM_LOOP_MAX_CONTINUES;
  return Math.min(Math.floor(n), 5);
}

/**
 * Markdown notice streamed to the webview between the aborted stream and the
 * continuation turn (`exhausted=true` when the continuation budget is spent —
 * the turn really ends here, visibly).
 */
export function buildLoopNoticeText(kind: StreamLoopKind, exhausted: boolean): string {
  const where = kind === 'thinking' ? 'Thinking' : 'Answer';
  return exhausted
    ? `_(⏹ ${where} loop detected — auto-continuation limit reached; stopped here. Narrow the request and retry.)_`
    : `_(↻ ${where} loop detected — auto-continuing with a fresh message…)_`;
}

/**
 * The continuation message sent to the SAME session after a loop abort.
 * `anchor` is the model's own last coherent reasoning (monitor.uniqueTail) —
 * it lets the model resume from where it stood, and the explicit "do NOT
 * repeat" instruction is what breaks the loop.
 */
/**
 * SA4E-445 #2 — re-anchor the ORIGINAL user request in every continuation
 * prompt. After a trip/compaction the model only sees tool output + evidence,
 * so without this it can lose the task (observed: the model answered a
 * fabricated question instead of the user's review request).
 */
export function taskAnchorLine(originalTask?: string): string {
  const t = (originalTask ?? '').trim();
  if (!t) return '';
  return `[ORIGINAL USER REQUEST — stay on this task]\n${t.slice(0, 500)}`;
}

function withTaskAnchor(lines: string[], originalTask?: string): string[] {
  const anchor = taskAnchorLine(originalTask);
  return anchor ? [anchor, '', ...lines] : lines;
}

export function buildLoopContinuationPrompt(kind: StreamLoopKind, anchor: string, originalTask?: string): string {
  const where = kind === 'thinking' ? 'reasoning' : 'answer';
  const trimmed = (anchor || '').trim();
  return withTaskAnchor([
    '[SYSTEM NOTE] Your previous response was interrupted because it fell into a repetition loop',
    '(the same fragment was printed over and over). Last coherent point of your ' + where + ':',
    '"""',
    trimmed.length > 0 ? trimmed : '(nothing coherent captured — restart this step concisely)',
    '"""',
    `Do NOT repeat that ${where}. Do NOT summarize or stop prematurely. If you were searching for missing files, STOP looking for them immediately. Proceed by taking the next concrete diagnostic action on REAL source code: run compiler/test diagnostics via shell/sandbox_exec (e.g. 'npx tsc --noEmit', 'npm test'), or use 'code_search' / 'get_repo_map' on actual source code under src/, backend/, or extension/.`,
  ], originalTask).join('\n');
}

export const DEFAULT_BATCH_CONTINUATION_MAX = 5;
export const MAX_BATCH_CONTINUATION_CEILING = 8;

export function normalizeBatchContinuationMax(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_BATCH_CONTINUATION_MAX;
  return Math.min(Math.floor(n), MAX_BATCH_CONTINUATION_CEILING);
}

export function buildBatchNoticeText(): string {
  return '_(📦 Batch exploration checkpoint — saving evidence & continuing next batch…)_';
}

export function buildBatchContinuationPrompt(
  evidenceSummary: string,
  batchIndex: number,
  maxBatches?: number,
  originalTask?: string
): string {
  const summaryPart = evidenceSummary.trim().length > 0
    ? `\n### Accumulated Evidence So Far:\n${evidenceSummary.trim()}\n`
    : '';
  const batchLabel = maxBatches ? `[Batch ${batchIndex + 1} of ${maxBatches}]` : `[Batch ${batchIndex + 1}]`;
  return withTaskAnchor([
    `[SYSTEM NOTE: BATCH CONTINUATION] ${batchLabel}`,
    'Previous exploration batch reached the per-turn tool budget (25 tool calls checkpoint).',
    'Evidence and findings from the previous batch have been saved to the Session Evidence Store.',
    summaryPart,
    'Do NOT stop or terminate the analysis yet. Proceed to continue scanning the REMAINING unscanned areas of the workspace (e.g. advance to the next module, scan frontend after backend, inspect tests, check configs, verify compilation/diagnostics).',
    'Continue systematic exploration and record any further concrete defects, violations, or findings.',
  ], originalTask).filter(Boolean).join('\n');
}

